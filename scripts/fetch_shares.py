#!/usr/bin/env python3
"""Pick the hub's two shares to think about into share.json. Standard library only.

    python3 scripts/fetch_shares.py              this week's pair, with prices
    python3 scripts/fetch_shares.py 2026-12-21   pretend it is that day
    python3 scripts/fetch_shares.py --check      check shares.json, fetch nothing

Run by .github/workflows/news.yml; safe to run by hand. One UK and one US share
at a time. A new pair comes up every Monday, and again whenever a new session of
bridge starts (the first hand logged on a new night, read from the scores sheet).
The words (what the company does, its story, the case for and against) are ours,
in shares.json.
This script adds the numbers: the price, the change over one and five years, the
year's high and low, and five years of weekly prices for the little chart. Prices
are refreshed once a day, from Yahoo Finance's public chart feed.

share.json also carries the pair that comes next, already priced, and the last
bridge night this script knew about. The page reads the sheet itself: if a newer
night has started it shows the next pair at once, without waiting up to three
hours for this script's next run to catch up.

Earlier pairs are kept in share.json's "past" with the price on the day each was
first shown, so the window can say how they have done since.

If prices can't be fetched, the words still go out and the next run tries again.
"""
import json, re, sys, time, urllib.parse, urllib.request
from datetime import datetime, date, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parent.parent
LIST = ROOT / "shares.json"
OUT = ROOT / "share.json"
UA = "Mozilla/5.0 (compatible; hub-shares-to-think-about; a few requests a day)"
SITE = "https://davidlloyd73-cell.github.io/Bridge-friend-dashboard/"
FIRST_TURN = 8      # where the list was when turns began: Legal & General and Nvidia
HOSTS = ("query1.finance.yahoo.com", "query2.finance.yahoo.com")
MARKETS = (("uk", "UK"), ("us", "US"))
WORDS = ("symbol", "name", "what", "story", "buy", "dont")
SPARK_POINTS = 66   # five years of weekly prices, thinned to about one a month
KEEP_PAST = 6       # three earlier weeks, two shares each


def chart(symbol, span, interval):
    """Yahoo's chart feed for one share → its first result, or raise."""
    last = None
    for host in HOSTS:
        url = "https://%s/v8/finance/chart/%s?range=%s&interval=%s" % (
            host, urllib.parse.quote(symbol), span, interval)
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=30) as r:
                return json.load(r)["chart"]["result"][0]
        except Exception as err:  # try the other host, then give up
            last = err
            time.sleep(1)
    raise RuntimeError("no prices for %s: %s" % (symbol, last))


def thin(points, keep):
    """About `keep` evenly spaced points, always including the first and last."""
    if len(points) <= keep:
        return points
    step = (len(points) - 1) / (keep - 1)
    return [points[round(i * step)] for i in range(keep)]


def numbers(result, now):
    """The figures the window shows, from a five-year weekly chart."""
    meta = result["meta"]
    closes = result["indicators"]["quote"][0]["close"]
    series = [(t, c) for t, c in zip(result["timestamp"], closes) if c]
    price = meta.get("regularMarketPrice") or series[-1][1]
    year_ago = now - 365 * 86400
    # The last weekly close on or before this day a year ago.
    before = [c for t, c in series if t <= year_ago]
    pct = lambda then: round((price / then - 1) * 100, 1) if then else None
    # Five years only if the feed really goes back that far (a newer listing doesn't).
    five = series[0][1] if series[0][0] <= now - 4.9 * 365 * 86400 else None
    day = lambda t: datetime.fromtimestamp(t, timezone.utc).date().isoformat()
    spark = [[day(t), round(c, 2)] for t, c in thin(series, SPARK_POINTS)]
    spark[-1] = [day(meta.get("regularMarketTime") or series[-1][0]), round(price, 2)]
    return {
        "currency": meta.get("currency") or "",
        "price": round(price, 2),
        "as_of": spark[-1][0],
        "change_1y": pct(before[-1] if before else None),
        "change_5y": pct(five),
        "high_52w": meta.get("fiftyTwoWeekHigh"),
        "low_52w": meta.get("fiftyTwoWeekLow"),
        "spark": spark,
    }


def latest(symbol):
    meta = chart(symbol, "5d", "1d")["meta"]
    return meta["regularMarketPrice"]


def monday(day):
    return day - timedelta(days=day.weekday())


def pair(shares, turn):
    """The pair for a turn. The UK list is walked in order; the US list slips one
    place each time round, so the same two don't always come up together."""
    uk, us = shares["uk"], shares["us"]
    return [dict({f: uk[turn % len(uk)][f] for f in WORDS}, market="UK"),
            dict({f: us[(turn + turn // len(uk)) % len(us)][f] for f in WORDS}, market="US")]


def session_day(stamp, night_ends):
    """A form timestamp ("05/12/2026 23:16:06") → the bridge night it belongs to,
    as "2026-12-05". Play after midnight still counts as the night before."""
    try:
        when = datetime.strptime(str(stamp).strip(), "%d/%m/%Y %H:%M:%S")
    except ValueError:
        return None
    return (when - timedelta(hours=night_ends)).date().isoformat()


def latest_session():
    """The most recent bridge night in the scores sheet, or None if it can't be
    read. Sheet, key and tab come from config.js, as they do for the site; the
    key only answers requests that name the site, so this one does."""
    try:
        text = (ROOT / "config.js").read_text(encoding="utf-8")
        one = lambda pat: re.search(pat, text, re.M).group(1)
        tab = one(r'^\s*RANGE:\s*"([^"!]+)!').strip("'")
        hour = re.search(r"NIGHT_ENDS_AT_HOUR:\s*(\d+)", text)
        url = "https://sheets.googleapis.com/v4/spreadsheets/%s/values/%s?key=%s&majorDimension=COLUMNS" % (
            one(r'SHEET_ID:\s*"([^"]+)"'), urllib.parse.quote("'%s'!A:A" % tab, safe=""), one(r'API_KEY:\s*"([^"]+)"'))
        req = urllib.request.Request(url, headers={"Referer": SITE, "User-Agent": UA})
        with urllib.request.urlopen(req, timeout=30) as r:
            stamps = json.load(r)["values"][0]
        days = [d for d in (session_day(s, int(hour.group(1)) if hour else 0) for s in stamps) if d]
        return max(days) if days else None
    except Exception as err:
        print("Scores sheet not read:", err, file=sys.stderr)
        return None


def check(shares):
    """Complaints about shares.json, as a list of strings (empty when fine)."""
    bad, seen = [], set()
    for key, _ in MARKETS:
        entries = shares.get(key) or []
        if not entries:
            bad.append("no %s shares" % key)
        for e in entries:
            name = e.get("symbol") or "?"
            for field in WORDS:
                if not e.get(field):
                    bad.append("%s: missing %s" % (name, field))
            for side in ("buy", "dont"):
                if not 2 <= len(e.get(side) or []) <= 4:
                    bad.append("%s: %s should have two to four reasons" % (name, side))
            if name in seen:
                bad.append("%s: listed twice" % name)
            seen.add(name)
    return bad


def priced(words, old, now):
    """A share's words plus today's numbers → (entry, whether the prices came)."""
    p = dict(words, url="https://finance.yahoo.com/quote/" + urllib.parse.quote(words["symbol"]))
    try:
        p.update(numbers(chart(words["symbol"], "5y", "1wk"), now))
        return p, True
    except Exception as err:
        print("Prices not fetched:", err, file=sys.stderr)
        for k, v in (old or {}).items():  # yesterday's figures beat none
            p.setdefault(k, v)
        return p, False


def main():
    shares = json.loads(LIST.read_text())
    problems = check(shares)
    if problems:
        print("shares.json needs fixing:\n  " + "\n  ".join(problems), file=sys.stderr)
        return 1
    args = [a for a in sys.argv[1:] if a != "--check"]
    if "--check" in sys.argv:
        print("shares.json: %d UK and %d US shares, all complete." % (len(shares["uk"]), len(shares["us"])))
        return 0

    today = date.fromisoformat(args[0]) if args else datetime.now(ZoneInfo("Europe/London")).date()
    now = time.time() if not args else time.mktime(today.timetuple())
    week = monday(today).isoformat()
    try:
        old = json.loads(OUT.read_text())
    except (OSError, ValueError):
        old = {}
    known = {p["symbol"]: p for p in old.get("picks", []) + old.get("next", [])}

    # Whose turn is it? One step on for a new week, or for a new night of bridge.
    turn = old.get("turn", FIRST_TURN)
    session = latest_session() or old.get("session", "")
    new_week = bool(old.get("week")) and old["week"] != week
    new_night = bool(old.get("session")) and session > old["session"]
    moved_on = bool(old.get("picks")) and (new_week or new_night)
    if moved_on:
        turn += 1
    words, words_next = pair(shares, turn), pair(shares, turn + 1)

    # Priced today already, nothing has moved on, and the words haven't been edited.
    same = lambda ws, ps: [{f: p.get(f) for f in WORDS} for p in ps] == [{f: w[f] for f in WORDS} for w in ws]
    if (not moved_on and old.get("date") == today.isoformat() and old.get("session", "") == session
            and same(words, old.get("picks", [])) and same(words_next, old.get("next", []))):
        print("share.json already up to date:", ", ".join(w["name"] for w in words))
        return 0

    # Moving on: the outgoing pair joins the earlier ones, at the price first shown.
    past = list(old.get("past", []))
    if moved_on:
        gone = [{"market": p["market"], "symbol": p["symbol"], "name": p["name"],
                 "shown": p.get("shown") or old.get("week", ""), "currency": p.get("currency", ""),
                 "picked_price": p["picked_price"], "price": p.get("price"), "change": None}
                for p in old["picks"] if p.get("picked_price")]
        past = (gone + past)[:KEEP_PAST]
    # The day this pair came up: the bridge night that brought it, else the Monday.
    shown = (session if new_night else week) if moved_on else None

    complete = True
    picks, coming = [], []
    for ws, out in ((words, picks), (words_next, coming)):
        for w in ws:
            p, ok = priced(w, known.get(w["symbol"]), now)
            complete = complete and ok
            for k in ("picked_price", "shown"):
                p.pop(k, None)
            out.append(p)
    for p in picks:
        before = known.get(p["symbol"], {}) if not moved_on else {}
        p["picked_price"] = before.get("picked_price") or p.get("price")
        p["shown"] = before.get("shown") or shown or old.get("week") or week

    for q in past:
        try:
            q["price"] = round(latest(q["symbol"]), 2)
        except Exception as err:
            print("Earlier pick not repriced:", err, file=sys.stderr)
        if q.get("price") and q.get("picked_price"):
            q["change"] = round((q["price"] / q["picked_price"] - 1) * 100, 1)

    out = {
        "turn": turn,
        "week": week,
        # The newest bridge night this file knows about. A newer one in the sheet
        # tells the page to show "next" straight away.
        "session": session,
        # Left empty when a price is missing, so the next run tries again.
        "date": today.isoformat() if complete else "",
        "updated": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "written": shares.get("written", ""),
        "picks": picks,
        "next": coming,
        "past": past,
    }
    OUT.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
    print("Shares to think about:", ", ".join(p["name"] for p in picks),
          "| next:", ", ".join(p["name"] for p in coming),
          "| last bridge night:", session or "unknown",
          "" if complete else "(some prices missing)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
