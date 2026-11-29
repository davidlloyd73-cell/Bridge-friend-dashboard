#!/usr/bin/env python3
"""Keep private, dated copies of the bridge scores and the puzzle answers.

    python3 scripts/backup_sheets.py              take a backup now
    python3 scripts/backup_sheets.py --status     when was the last good one?
    python3 scripts/backup_sheets.py --verify     re-check the newest snapshot on disk
    python3 scripts/backup_sheets.py --install    run it automatically (macOS launchd)
    python3 scripts/backup_sheets.py --uninstall  stop running it automatically

Snapshots go to ~/Bridge-backups (outside this repository, readable only by
you), one folder per backup, named by date and time. Each holds:

    scores.csv / scores.json           the "Form responses 1" tab
    puzzle-log.csv / puzzle-log.json   the "Puzzle log" tab
    workbook.xlsx                      the whole spreadsheet (when Google allows)
    manifest.json                      row counts and checksums

How it stays safe:
  * everything is downloaded into a hidden working folder and checked first;
    only a backup that passes is given its dated name, so a failed download
    never touches an earlier snapshot;
  * a sheet that has suddenly lost a tenth of its rows is refused (that is
    what an accident looks like), unless you pass --allow-shrink;
  * snapshots older than 12 months are removed, but only after a new good one
    exists, and never the newest.

Standard library only, and written for the Python that ships with macOS.
"""
import csv
import datetime
import hashlib
import io
import json
import os
import pathlib
import re
import shutil
import subprocess
import sys
import time
import urllib.parse
import urllib.request

REPO = pathlib.Path(__file__).resolve().parent.parent
DEST = pathlib.Path(os.environ.get("BRIDGE_BACKUP_DIR") or pathlib.Path.home() / "Bridge-backups")
API = os.environ.get("BRIDGE_BACKUP_API") or "https://sheets.googleapis.com"   # overridden only to rehearse a failure
SITE = "https://davidlloyd73-cell.github.io/Bridge-friend-dashboard/"          # the key only answers for the site
KEEP_DAYS = 365
DUE_AFTER_DAYS = 6.5          # --if-due: weekly, with a little slack
SHRINK_LIMIT = 0.9            # refuse a tab with fewer than 90% of last time's rows
LABEL = "com.bridgefriends.backup"
PLIST = pathlib.Path.home() / "Library" / "LaunchAgents" / (LABEL + ".plist")
SNAPSHOT = re.compile(r"^\d{4}-\d{2}-\d{2}_\d{4}$")


class BackupError(Exception):
    pass


# ---------------------------------------------------------------- the two tabs

def is_number(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool)


TABS = [
    {
        "name": "scores", "what": "bridge scores", "columns": 12, "min_rows": 1,
        "header": {0: "Timestamp", 1: "Date", 3: "Player"},
        # hand number and score are numbers on (almost) every real row
        "row_ok": lambda r: len(r) >= 12 and is_number(r[2]) and is_number(r[11]) and str(r[3]).strip() != "",
    },
    {
        "name": "puzzle-log", "what": "puzzle learning records", "columns": 9, "min_rows": 0,
        "header": {0: "Timestamp", 1: "Player", 3: "Rule"},
        "row_ok": lambda r: len(r) >= 7 and is_number(r[2]) and str(r[1]).strip() != "",
    },
]


def site_config():
    """Sheet id, key and the two ranges, read from config.js so they live in one place."""
    text = (REPO / "config.js").read_text(encoding="utf-8")
    one = lambda pat: re.search(pat, text).group(1)
    ranges = re.findall(r'^\s*RANGE:\s*"([^"]+)"', text, re.M)
    if len(ranges) != 2:
        raise BackupError("config.js should name two ranges (scores, puzzle log); found %d" % len(ranges))
    return {
        "sheet": one(r'SHEET_ID:\s*"([^"]+)"'),
        "key": one(r'API_KEY:\s*"([^"]+)"'),
        "ranges": {"scores": ranges[0], "puzzle-log": ranges[1]},
    }


# ---------------------------------------------------------------- downloading

def get(url, tries=3, wait=20):
    last = None
    for n in range(tries):
        try:
            req = urllib.request.Request(url, headers={"Referer": SITE, "User-Agent": "bridge-backup"})
            with urllib.request.urlopen(req, timeout=60) as res:
                return res.read()
        except Exception as err:   # offline, Google busy, refused
            last = err
            if n + 1 < tries:
                time.sleep(wait)
    raise BackupError("download failed after %d tries: %s" % (tries, last))


def fetch_tab(cfg, rng):
    url = "%s/v4/spreadsheets/%s/values/%s?key=%s&majorDimension=ROWS&valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=FORMATTED_STRING" % (
        API, cfg["sheet"], urllib.parse.quote(rng, safe=""), cfg["key"])
    try:
        data = json.loads(get(url).decode("utf-8"))
    except ValueError as err:
        raise BackupError("Google's reply for %s was not readable: %s" % (rng, err))
    values = data.get("values")
    if not isinstance(values, list) or not values:
        raise BackupError("Google returned no rows at all for %s" % rng)
    return values


# ---------------------------------------------------------------- checking

def check_tab(tab, values, previous_rows, allow_shrink):
    header, rows = values[0], [r for r in values[1:] if any(str(c).strip() for c in r)]
    for col, want in tab["header"].items():
        got = header[col] if col < len(header) else "(missing)"
        if got != want:
            raise BackupError("%s: column %d should be headed %r but is %r" % (tab["name"], col + 1, want, got))
    if len(rows) < tab["min_rows"]:
        raise BackupError("%s: no rows" % tab["name"])
    good = sum(1 for r in rows if tab["row_ok"](r))
    if rows and good < 0.9 * len(rows):
        raise BackupError("%s: only %d of %d rows look like real entries" % (tab["name"], good, len(rows)))
    if previous_rows and previous_rows >= 20 and len(rows) < SHRINK_LIMIT * previous_rows and not allow_shrink:
        raise BackupError(
            "%s: %d rows, but the last backup had %d. Rows may have been deleted by accident. "
            "Nothing was saved over the earlier backups. If the loss is intended, run again with --allow-shrink."
            % (tab["name"], len(rows), previous_rows))
    return len(rows)


def to_csv(values, width):
    out = io.StringIO()
    w = csv.writer(out, lineterminator="\n")
    for r in values:
        w.writerow(list(r) + [""] * (width - len(r)))
    return out.getvalue()


def cell(v):
    return "" if v is None else str(v)


def check_csv_file(path, values, width):
    """Read the file back from disk and compare it, cell for cell, with what Google sent."""
    with open(path, newline="", encoding="utf-8") as f:
        back = list(csv.reader(f))
    if len(back) != len(values):
        raise BackupError("%s: wrote %d lines but read back %d" % (path.name, len(values), len(back)))
    for i, (a, b) in enumerate(zip(back, values)):
        if a != [cell(c) for c in list(b) + [""] * (width - len(b))]:
            raise BackupError("%s: line %d does not match what was downloaded" % (path.name, i + 1))


def sha(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


# ---------------------------------------------------------------- the folder

def snapshots():
    if not DEST.is_dir():
        return []
    return sorted(p for p in DEST.iterdir() if p.is_dir() and SNAPSHOT.match(p.name) and (p / "manifest.json").is_file())


def last_success():
    snaps = snapshots()
    if not snaps:
        return None
    try:
        return json.loads((snaps[-1] / "manifest.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def log(line):
    DEST.mkdir(parents=True, exist_ok=True)
    with open(DEST / "backup.log", "a", encoding="utf-8") as f:
        f.write("%s  %s\n" % (datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S"), line))


def notify(text):
    """A banner on the Mac, so an unattended failure is seen. Best effort."""
    try:
        subprocess.run(["/usr/bin/osascript", "-e",
                        'display notification %s with title "Bridge backup"' % json.dumps(text)],
                       timeout=10, capture_output=True)
    except Exception:
        pass


def prune(now):
    snaps = snapshots()
    removed = []
    for p in snaps[:-1]:                       # never the newest
        taken = datetime.datetime.strptime(p.name, "%Y-%m-%d_%H%M")
        if (now - taken).days > KEEP_DAYS:
            shutil.rmtree(p)
            removed.append(p.name)
    for p in DEST.glob(".working-*"):           # leftovers from a run that was cut short
        if p.is_dir() and time.time() - p.stat().st_mtime > 3600:
            shutil.rmtree(p, ignore_errors=True)
    return removed


RESTORE = """HOW TO GET THE BRIDGE DATA BACK
===============================

Each dated folder here is one complete backup:

  scores.csv        every hand ever entered (the "Form responses 1" tab)
  puzzle-log.csv    every bridge problem answered (the "Puzzle log" tab)
  workbook.xlsx     the whole spreadsheet as one file (not in every backup)
  manifest.json     how many rows each file should hold

The newest folder is the newest backup. Folders are kept for 12 months.

First, check the backup is sound
--------------------------------
In Terminal:

  python3 ~/Bridge-friend-dashboard/scripts/backup_sheets.py --verify

That re-reads the newest backup and confirms nothing has changed since it was
taken. To check an older one, add its folder name, e.g. --verify 2026-11-29_1432

A. Some rows were deleted or spoilt (the usual case)
----------------------------------------------------
1. Open the live Google spreadsheet.
2. File > Import > Upload, and choose scores.csv (or puzzle-log.csv) from
   the backup folder.
3. Import location: "Insert new sheet(s)". Leave the rest alone. Import.
   A new tab appears; nothing existing has changed yet.
4. Compare the new tab with the damaged one, copy the missing rows, and
   paste them at the bottom of the real tab ("Form responses 1" or
   "Puzzle log"). Order does not matter: the site sorts by date itself.
5. Delete the imported tab.
6. Open the scoreboard and check the totals and the number of hands.

Do NOT delete or rename the real tabs. The Google Forms write into them, and
the site reads them by name.

B. A whole tab has gone
-----------------------
1. Try Google first: File > Version history > See version history, pick a
   date before the damage, Restore this version. That keeps the Forms linked.
2. If that is not possible: import the csv as in A, steps 2 and 3, then rename
   the new tab to exactly "Form responses 1" or "Puzzle log". The site will
   read it again at once. New entries from the Form will land in a fresh
   tab ("Form responses 2"); in the Form, Responses > the three dots >
   Select destination for responses decides where they go.

C. The whole spreadsheet has gone
---------------------------------
1. Look in the Google Drive bin first (kept for 30 days).
2. Otherwise upload workbook.xlsx to Google Drive and open it with Google
   Sheets, share it as "Anyone with the link: Viewer", put its new id in
   config.js (SHEET_ID), and link both Forms to it. Ask Claude to do this
   with you; it is a job for two.

Things to know
--------------
* Dates in the csv are in the British form (29/11/2026 19:22:16). The
  spreadsheet must be set to United Kingdom (File > Settings) when you
  import, or days and months can swap. It is at present.
* A restore has been rehearsed on the files (they read back exactly as
  downloaded) but never carried out on the live spreadsheet.
* Take a fresh backup before you start, so the damaged state is kept too:
  python3 ~/Bridge-friend-dashboard/scripts/backup_sheets.py --allow-shrink
"""


# ---------------------------------------------------------------- commands

def backup(allow_shrink=False):
    cfg = site_config()
    now = datetime.datetime.now()
    DEST.mkdir(parents=True, exist_ok=True)
    os.chmod(DEST, 0o700)
    before = last_success() or {}
    work = DEST / (".working-%d" % os.getpid())
    if work.exists():
        shutil.rmtree(work)
    work.mkdir(mode=0o700)
    try:
        manifest = {"taken": now.isoformat(timespec="seconds"), "sheet": cfg["sheet"], "tabs": {}, "files": {}}
        for tab in TABS:
            values = fetch_tab(cfg, cfg["ranges"][tab["name"]])
            prev = ((before.get("tabs") or {}).get(tab["name"]) or {}).get("rows")
            rows = check_tab(tab, values, prev, allow_shrink)
            csv_path, json_path = work / (tab["name"] + ".csv"), work / (tab["name"] + ".json")
            with open(csv_path, "w", encoding="utf-8", newline="") as f:
                f.write(to_csv(values, tab["columns"]))
            json_path.write_text(json.dumps(values, ensure_ascii=False), encoding="utf-8")
            check_csv_file(csv_path, values, tab["columns"])
            if json.loads(json_path.read_text(encoding="utf-8")) != values:
                raise BackupError("%s.json does not match what was downloaded" % tab["name"])
            manifest["tabs"][tab["name"]] = {"range": cfg["ranges"][tab["name"]], "rows": rows,
                                             "first": cell(values[1][0]) if rows else "", "last": cell(values[-1][0]) if rows else ""}
            for p in (csv_path, json_path):
                manifest["files"][p.name] = sha(p)
        # The whole workbook is a convenience; the csv files are the backup.
        try:
            blob = get("https://docs.google.com/spreadsheets/d/%s/export?format=xlsx" % cfg["sheet"], tries=1)
            if blob[:2] != b"PK" or len(blob) < 10000:
                raise BackupError("not a spreadsheet file")
            (work / "workbook.xlsx").write_bytes(blob)
            manifest["files"]["workbook.xlsx"] = sha(work / "workbook.xlsx")
        except BackupError as err:
            manifest["workbook_note"] = "workbook.xlsx not saved: %s" % err
        (work / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
        for p in work.iterdir():
            os.chmod(p, 0o600)

        final = DEST / now.strftime("%Y-%m-%d_%H%M")
        if final.exists():                      # a second backup in the same minute
            raise BackupError("a backup named %s already exists; wait a minute and try again" % final.name)
        os.rename(work, final)                  # the one step that makes it count
    except BaseException:
        shutil.rmtree(work, ignore_errors=True)
        raise

    (DEST / "HOW-TO-RESTORE.txt").write_text(RESTORE, encoding="utf-8")
    removed = prune(now)
    t = manifest["tabs"]
    summary = "OK %s: %d score rows, %d puzzle rows%s%s" % (
        final.name, t["scores"]["rows"], t["puzzle-log"]["rows"],
        "" if "workbook.xlsx" in manifest["files"] else " (no workbook.xlsx)",
        ", removed %s" % ", ".join(removed) if removed else "")
    log(summary)
    print(summary)
    print("Saved in %s" % final)
    return final


def verify(name=None):
    snaps = snapshots()
    if not snaps:
        raise BackupError("there are no backups in %s yet" % DEST)
    snap = DEST / name if name else snaps[-1]
    if not (snap / "manifest.json").is_file():
        raise BackupError("no backup called %s" % snap.name)
    manifest = json.loads((snap / "manifest.json").read_text(encoding="utf-8"))
    for fname, want in manifest["files"].items():
        if not (snap / fname).is_file():
            raise BackupError("%s: %s is missing" % (snap.name, fname))
        if sha(snap / fname) != want:
            raise BackupError("%s: %s has changed since the backup was taken" % (snap.name, fname))
    for tab in TABS:
        values = json.loads((snap / (tab["name"] + ".json")).read_text(encoding="utf-8"))
        rows = check_tab(tab, values, None, True)
        check_csv_file(snap / (tab["name"] + ".csv"), values, tab["columns"])
        if rows != manifest["tabs"][tab["name"]]["rows"]:
            raise BackupError("%s: %s row count differs from the manifest" % (snap.name, tab["name"]))
        print("  %-11s %5d rows, %s to %s" % (tab["name"], rows, manifest["tabs"][tab["name"]]["first"], manifest["tabs"][tab["name"]]["last"]))
    print("%s is sound (%d files match their checksums)." % (snap.name, len(manifest["files"])))


def status():
    snaps = snapshots()
    if not snaps:
        print("No backups yet in %s" % DEST)
        return
    m = last_success()
    age = datetime.datetime.now() - datetime.datetime.fromisoformat(m["taken"])
    size = sum(f.stat().st_size for p in snaps for f in p.iterdir())
    print("Last good backup: %s (%.1f days ago)" % (snaps[-1].name, age.total_seconds() / 86400))
    print("  %d score rows, %d puzzle rows" % (m["tabs"]["scores"]["rows"], m["tabs"]["puzzle-log"]["rows"]))
    print("%d snapshot(s) in %s, oldest %s, %.1f MB in all" % (len(snaps), DEST, snaps[0].name, size / 1e6))
    print("Automatic weekly run: %s" % ("installed" if PLIST.is_file() else "NOT installed (run with --install)"))


def due():
    m = last_success()
    if not m:
        return True
    age = datetime.datetime.now() - datetime.datetime.fromisoformat(m["taken"])
    return age.total_seconds() >= DUE_AFTER_DAYS * 86400


def install():
    DEST.mkdir(parents=True, exist_ok=True)
    os.chmod(DEST, 0o700)
    # Checked every morning and at login; --if-due makes that one backup a week,
    # and means a week when the Mac was off is caught up the next time it is on.
    plist = """<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>%s</string>
  <key>ProgramArguments</key>
  <array>
    <string>/usr/bin/python3</string>
    <string>%s</string>
    <string>--if-due</string>
  </array>
  <key>StartCalendarInterval</key>
  <dict><key>Hour</key><integer>9</integer><key>Minute</key><integer>30</integer></dict>
  <key>RunAtLoad</key><true/>
  <key>StandardOutPath</key><string>%s</string>
  <key>StandardErrorPath</key><string>%s</string>
</dict>
</plist>
""" % (LABEL, pathlib.Path(__file__).resolve(), DEST / "launchd.log", DEST / "launchd.log")
    PLIST.parent.mkdir(parents=True, exist_ok=True)
    PLIST.write_text(plist, encoding="utf-8")
    domain = "gui/%d" % os.getuid()
    subprocess.run(["launchctl", "bootout", domain + "/" + LABEL], capture_output=True)
    r = subprocess.run(["launchctl", "bootstrap", domain, str(PLIST)], capture_output=True, text=True)
    if r.returncode != 0:
        raise BackupError("launchd would not load it: %s" % (r.stderr.strip() or r.stdout.strip()))
    print("Installed. A backup is taken once a week (checked daily at 09:30 and at login).")
    print("Schedule file: %s" % PLIST)


def uninstall():
    subprocess.run(["launchctl", "bootout", "gui/%d/%s" % (os.getuid(), LABEL)], capture_output=True)
    if PLIST.is_file():
        PLIST.unlink()
    print("The automatic backup is switched off. Existing backups are untouched.")


def main():
    args = sys.argv[1:]
    try:
        if "--status" in args:
            status()
        elif "--verify" in args:
            rest = [a for a in args if not a.startswith("--")]
            verify(rest[0] if rest else None)
        elif "--install" in args:
            install()
        elif "--uninstall" in args:
            uninstall()
        elif "--if-due" in args and not due():
            print("%s  not due yet" % datetime.datetime.now().strftime("%Y-%m-%d %H:%M"))
        else:
            backup(allow_shrink="--allow-shrink" in args)
    except Exception as err:   # anything at all: say so, log it, leave the old backups alone
        if not isinstance(err, BackupError):
            err = BackupError("unexpected problem (%s): %s" % (type(err).__name__, err))
        if not {"--status", "--verify", "--install", "--uninstall"} & set(args):
            log("FAILED: %s" % err)
            notify("This week's backup failed. See backup.log in Bridge-backups.")
        print("FAILED: %s" % err, file=sys.stderr)
        print("Earlier backups have not been touched.", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
