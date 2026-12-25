#!/usr/bin/env python3
"""Save the Space Station's current orbit to iss.json. Standard library only.

Run by .github/workflows/news.yml; safe to run by hand. The orbit is the usual
two-line set, from CelesTrak or, failing that, wheretheiss.at. sky.js works out
the passes over London from it. A set stays good for days, so a new one is only
fetched when the saved one is about a day old. If anything fails, the old one is
left as it is (sky.js stops giving pass times once it is five days old).
"""
import json, sys, urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "iss.json"
UA = "Mozilla/5.0 (compatible; hub-tonights-sky; about once a day)"


def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=30) as r:
        return r.read().decode("utf-8", "replace")


def celestrak():
    lines = [x.rstrip() for x in get("https://celestrak.org/NORAD/elements/gp.php?CATNR=25544&FORMAT=TLE").splitlines()]
    return next(x for x in lines if x.startswith("1 25544")), next(x for x in lines if x.startswith("2 25544"))


def wheretheiss():
    d = json.loads(get("https://api.wheretheiss.at/v1/satellites/25544/tles"))
    return d["line1"], d["line2"]


def sound(line):
    """Each line ends in a check digit: the sum of its digits, a minus counting 1."""
    return len(line) == 69 and sum(int(c) if c.isdigit() else c == "-" for c in line[:68]) % 10 == int(line[68])


def epoch(line1):
    return datetime(2000 + int(line1[18:20]), 1, 1, tzinfo=timezone.utc) + timedelta(days=float(line1[20:32]) - 1)


def main():
    now = datetime.now(timezone.utc)
    try:
        saved = epoch(json.loads(OUT.read_text())["line1"])
    except (OSError, ValueError, KeyError):
        saved = None
    if saved and now - saved < timedelta(hours=20):
        print("iss.json is recent enough:", saved.isoformat(timespec="minutes"))
        return 0
    for source in (celestrak, wheretheiss):
        try:
            one, two = source()
            if not (sound(one) and sound(two)):
                raise ValueError("the check digits are wrong")
            if saved and epoch(one) <= saved:
                raise ValueError("nothing newer than we have")
            OUT.write_text(json.dumps({"line1": one, "line2": two}, indent=1) + "\n")
            print("Space Station orbit of", epoch(one).isoformat(timespec="minutes"), "from", source.__name__)
            return 0
        except Exception as err:  # try the next source; keep the old orbit if none works
            print(source.__name__, "not used:", err, file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
