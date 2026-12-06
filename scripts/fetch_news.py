#!/usr/bin/env python3
"""Fetch the hub's RSS feeds into news.json. Standard library only.

Run by .github/workflows/news.yml every few hours; safe to run by hand.
A feed that fails is skipped, and the previous items for its window are kept
so one bad publisher never empties a panel.
"""
import json, re, sys, time, urllib.request, html
import xml.etree.ElementTree as ET
from email.utils import parsedate_to_datetime
from datetime import datetime, timezone
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "news.json"
PER_WINDOW = 12

# Per-window headline filters: Deadline and Variety mix TV in with the films.
SKIP = {"film": re.compile(r"\b(season \d+|series|sitcom|showrunner|renewed|streamer)\b", re.I)}

WINDOWS = {
    "art": [
        ("The Guardian", "https://www.theguardian.com/artanddesign/art/rss"),
        ("Hyperallergic", "https://hyperallergic.com/rss/"),
        ("ARTnews", "https://www.artnews.com/feed/"),
        ("Artnet News", "https://news.artnet.com/feed"),
    ],
    "film": [
        ("The Guardian", "https://www.theguardian.com/film/rss"),
        ("Deadline", "https://deadline.com/feed/"),
        ("Variety", "https://variety.com/v/film/feed/"),
    ],
    "theatre": [
        ("The Guardian", "https://www.theguardian.com/stage/rss"),
        ("WhatsOnStage", "https://www.whatsonstage.com/news/feed/"),
    ],
    "music": [
        ("The Guardian", "https://www.theguardian.com/music/classicalmusicandopera/rss"),
        ("Slipped Disc", "https://slippedisc.com/feed/"),
    ],
    "food": [
        ("The Guardian", "https://www.theguardian.com/food/restaurants/rss"),
        ("Jay Rayner", "https://www.theguardian.com/profile/jayrayner/rss"),
        ("Eater London", "https://london.eater.com/rss/index.xml"),
        ("TRY Rayner FT", "https://www.ft.com/jay-rayner?format=rss"),
        ("TRY Rayner own site", "https://www.jayrayner.co.uk/feed/"),
        ("TRY Rayner own news", "https://www.jayrayner.co.uk/news/feed/"),
        ("TRY Grace Dent", "https://www.theguardian.com/profile/grace-dent/rss"),
        ("TRY Observer food", "https://observer.co.uk/food/rss"),
        ("TRY Eater London www", "https://www.eater.com/london/rss/index.xml"),
        ("TRY Hot Dinners feed", "https://www.hot-dinners.com/feed"),
        ("TRY Hot Dinners news", "https://www.hot-dinners.com/Gastroblog/Latest-news/feed/rss"),
        ("TRY Hot Dinners fmt", "https://www.hot-dinners.com/Gastroblog/Latest-news?format=feed&type=rss"),
        ("TRY Hardens", "https://www.hardens.com/uk-london/feed/"),
        ("TRY Hardens root", "https://www.hardens.com/feed/"),
        ("TRY Standard restaurants", "https://www.standard.co.uk/going-out/restaurants/rss"),
        ("TRY Standard going out", "https://www.standard.co.uk/going-out/rss"),
        ("TRY Time Out", "https://www.timeout.com/london/restaurants/rss"),
        ("TRY Andy Hayler", "https://www.andyhayler.com/rss"),
        ("TRY London On The Inside", "https://londontheinside.com/feed/"),
        ("TRY BigHospitality", "https://www.bighospitality.co.uk/arc/outboundfeeds/rss/"),
        ("TRY Good Food Guide", "https://www.thegoodfoodguide.co.uk/feed"),
    ],
    "doom": [
        ("The Guardian", "https://www.theguardian.com/technology/artificialintelligenceai/rss"),
        ("LessWrong", "https://www.lesswrong.com/feed.xml"),
        ("Alignment Forum", "https://www.alignmentforum.org/feed.xml"),
        ("Don't Worry About the Vase", "https://thezvi.wordpress.com/feed/"),
    ],
}

UA = "Mozilla/5.0 (compatible; bridge-hub-news/1.0)"


def local(tag):
    return tag.rsplit("}", 1)[-1]


def text_of(el):
    return html.unescape(re.sub(r"<[^>]+>", "", el.text or "")).strip() if el is not None else ""


def first(fields, *names):
    # Not `a or b`: an Element with no children is falsy even when it has text.
    for n in names:
        if fields.get(n) is not None:
            return fields[n]
    return None


def parse_date(s):
    if not s:
        return None
    try:
        d = parsedate_to_datetime(s)
    except (TypeError, ValueError):
        try:
            d = datetime.fromisoformat(s.replace("Z", "+00:00"))
        except ValueError:
            return None
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)


def fetch(source, url):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=20) as r:
        root = ET.fromstring(r.read())
    items, sample = [], None
    for node in root.iter():
        if local(node.tag) not in ("item", "entry"):
            continue
        f = {}
        for c in node:
            f.setdefault(local(c.tag), c)
        link = f.get("link")
        href = (link.get("href") or text_of(link)) if link is not None else ""
        title = text_of(f.get("title"))
        when = parse_date(text_of(first(f, "pubDate", "published", "updated", "date")))
        summary = text_of(first(f, "description", "summary"))
        if not (title and href.startswith("http")):
            sample = sample or node
            continue
        items.append({
            "title": title,
            "url": href,
            "source": source,
            "date": when.isoformat() if when else None,
            "summary": summary[:220].rsplit(" ", 1)[0] + "…" if len(summary) > 220 else summary,
        })
    if not items:
        # Say what came back, so an empty feed shows up in the log as a failure
        # with enough detail to see why nothing was usable.
        if sample is None:
            kids = sorted({local(c.tag) for c in root.iter()})[:15]
            raise ValueError(f"no items: root <{local(root.tag)}> holds {kids}")
        raise ValueError("no usable items; first is "
                         + " ".join(ET.tostring(sample, encoding="unicode")[:600].split()))
    return items


def main():
    old = {}
    if OUT.exists():
        try:
            old = json.loads(OUT.read_text()).get("windows", {})
        except ValueError:
            pass
    result, failures = {}, 0
    for win, feeds in WINDOWS.items():
        items = []
        for source, url in feeds:
            try:
                got = fetch(source, url)
                items += got[:PER_WINDOW]
                newest = max((i["date"] or "" for i in got), default="")[:10]
                print(f"ok   {win:8} {source}: {len(got)} (newest {newest or 'undated'})")
            except Exception as e:  # one bad feed must not sink the run
                failures += 1
                print(f"FAIL {win:8} {source}: {e}", file=sys.stderr)
        seen, unique = set(), []
        for it in items:
            if it["url"] not in seen:
                seen.add(it["url"])
                unique.append(it)
        if win in SKIP:
            unique = [i for i in unique if not SKIP[win].search(i["title"])]
        unique.sort(key=lambda i: i["date"] or "", reverse=True)
        result[win] = unique[:PER_WINDOW] or old.get(win, [])
    out = {"updated": datetime.now(timezone.utc).isoformat(timespec="seconds"), "windows": result}
    OUT.write_text(json.dumps(out, indent=1, ensure_ascii=False) + "\n")
    print(f"wrote {OUT.name}; {failures} feed failure(s)")


if __name__ == "__main__":
    main()
