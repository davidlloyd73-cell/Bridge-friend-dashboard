#!/usr/bin/env python3
"""How the site has grown, into growth.json. Standard library and git only.

    python3 scripts/site_growth.py

Run by .github/workflows/news.yml (which checks out the whole history for it);
safe to run by hand. Reads the git history once and writes, for the hub's
"How this site has grown" window:

  points         [date, lines of code] at the end of each day something changed
  lines          lines of code today
  changes        changes made by people (the news robot's refreshes don't count)
  pull_requests  pull requests merged
  started        the day of the first change

"Lines of code" means the pages, styles, scripts, tests and workflows (CODE
below). Data files, pictures and the README are not counted.
"""
import json, re, subprocess, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "growth.json"
CODE = (".html", ".css", ".js", ".mjs", ".py", ".yml")
ROBOTS = ("news-bot",)
PR = re.compile(r"\(#(\d+)\)\s*$|^Merge pull request #(\d+)")


def history():
    """Every change, oldest first: (date, author, subject, lines added less lines removed)."""
    log = subprocess.run(
        ["git", "log", "--reverse", "--no-renames", "--numstat", "--date=short",
         "--format=%x01%ad%x02%an%x02%s"],
        cwd=ROOT, capture_output=True, text=True, check=True).stdout
    for chunk in log.split("\x01")[1:]:
        head, _, body = chunk.partition("\n")
        day, author, subject = head.split("\x02", 2)
        net = 0
        for line in body.splitlines():
            parts = line.split("\t")
            if len(parts) == 3 and parts[0].isdigit() and parts[2].endswith(CODE):
                net += int(parts[0]) - int(parts[1])
        yield day, author, subject, net


def measure(changes):
    lines, count, prs, by_day = 0, 0, set(), {}
    started = ""
    for day, author, subject, net in changes:
        started = started or day
        lines += net
        if author not in ROBOTS:
            count += 1
            m = PR.search(subject)
            if m:
                prs.add(m.group(1) or m.group(2))
        if net or day not in by_day:
            by_day[day] = lines
    # A day only earns a point if the count moved (or it is the first or last).
    days = sorted(by_day)
    points = [[d, by_day[d]] for i, d in enumerate(days)
              if i in (0, len(days) - 1) or by_day[d] != by_day[days[i - 1]]]
    return {"started": started, "lines": lines, "changes": count,
            "pull_requests": len(prs), "points": points}


def main():
    try:
        new = measure(history())
    except Exception as err:  # no git, or a shallow copy: keep what we had
        print("Growth not measured:", err, file=sys.stderr)
        return 0
    if len(new["points"]) < 2:
        print("Growth not measured: the history here is too short (a shallow checkout?)", file=sys.stderr)
        return 0
    try:
        old = json.loads(OUT.read_text())
    except (OSError, ValueError):
        old = {}
    # A shallow or partial history would show the site shrinking: never accept that.
    if old.get("changes", 0) > new["changes"]:
        print("Growth not measured: fewer changes than last time (%d < %d)" % (new["changes"], old["changes"]), file=sys.stderr)
        return 0
    if {k: old.get(k) for k in new} == new:
        print("growth.json already up to date: %d lines" % new["lines"])
        return 0
    OUT.write_text(json.dumps(new, ensure_ascii=False, separators=(",", ":")) + "\n")
    print("Site growth: %d lines of code, %d changes, %d pull requests since %s" % (
        new["lines"], new["changes"], new["pull_requests"], new["started"]))
    return 0


if __name__ == "__main__":
    sys.exit(main())
