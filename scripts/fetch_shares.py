#!/usr/bin/env python3
"""Pick the hub's two shares to think about into share.json. Standard library only.

    python3 scripts/fetch_shares.py              this week's pair, with prices
    python3 scripts/fetch_shares.py 2026-12-21   pretend it is that day
    python3 scripts/fetch_shares.py --check      check shares.json, fetch nothing

Run by .github/workflows/news.yml; safe to run by hand. One UK and one US share
a week, changing on Monday (the pick depends only on the date). The words (what
the company does, its story, the case for and against) are ours, in shares.json.
This script adds the numbers: the price, the change over one and five years, the
year's high and low, and five years of weekly prices for the little chart. Prices
are refreshed once a day, from Yahoo Finance's public chart feed.

Earlier pairs are kept in share.json's "past" with the price on the day each was
first shown, so the window can say how they have done since.

If prices can't be fetched, the words still go out and the next run tries again.
"""
import json, sys, time, urllib.parse, urllib.request
from datetime import datetime, date, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parent.parent
LIST = ROOT / "shares.json"
OUT = ROOT / "share.json"
UA = "Mozilla/5.0 (compatible; hub-shares-to-think-about; a few requests a day)"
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


def pick(entries, week):
    """This week's entry: the list is walked in order, one a week."""
    return entries[(week.toordinal() // 7) % len(entries)]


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
    old_picks = {p["symbol"]: p for p in old.get("picks", [])}
    same_week = old.get("week") == week

    words = [dict({f: pick(shares[key], monday(today))[f] for f in WORDS}, market=label)
             for key, label in MARKETS]
    # Priced today already, and the words haven't been edited since: nothing to do.
    if same_week and old.get("date") == today.isoformat() and all(
            {f: old_picks.get(w["symbol"], {}).get(f) for f in WORDS} == {f: w[f] for f in WORDS}
            for w in words):
        print("share.json already up to date:", ", ".join(w["name"] for w in words))
        return 0

    # A new week: last week's pair joins the earlier ones, at the price first shown.
    past = list(old.get("past", []))
    if old.get("picks") and not same_week:
        moved = [{"market": p["market"], "symbol": p["symbol"], "name": p["name"],
                  "week": old["week"], "currency": p.get("currency", ""),
                  "picked_price": p["picked_price"], "price": p.get("price"),
                  "change": None}
                 for p in old["picks"] if p.get("picked_price")]
        past = (moved + past)[:KEEP_PAST]

    complete = True
    picks = []
    for w in words:
        p = dict(w, url="https://finance.yahoo.com/quote/" + urllib.parse.quote(w["symbol"]))
        try:
            p.update(numbers(chart(w["symbol"], "5y", "1wk"), now))
        except Exception as err:
            print("Prices not fetched:", err, file=sys.stderr)
            complete = False
            if same_week and w["symbol"] in old_picks:  # yesterday's figures beat none
                for k, v in old_picks[w["symbol"]].items():
                    p.setdefault(k, v)
        kept = old_picks.get(w["symbol"], {}).get("picked_price") if same_week else None
        p["picked_price"] = kept or p.get("price")
        picks.append(p)

    for q in past:
        try:
            q["price"] = round(latest(q["symbol"]), 2)
        except Exception as err:
            print("Earlier pick not repriced:", err, file=sys.stderr)
        if q.get("price") and q.get("picked_price"):
            q["change"] = round((q["price"] / q["picked_price"] - 1) * 100, 1)

    out = {
        "week": week,
        # Left empty when a price is missing, so the next run tries again.
        "date": today.isoformat() if complete else "",
        "updated": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "written": shares.get("written", ""),
        "picks": picks,
        "past": past,
    }
    OUT.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
    print("Shares to think about:", ", ".join(p["name"] for p in picks),
          "" if complete else "(some prices missing)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
