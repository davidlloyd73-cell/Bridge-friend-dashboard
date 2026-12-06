#!/usr/bin/env python3
"""Fetch the hub's RSS feeds into news.json. Standard library only.

Run by .github/workflows/news.yml every few hours; safe to run by hand.
A feed that fails is skipped, and the previous items for its window are kept
so one bad publisher never empties a panel.
"""
import gzip, json, re, sys, time, urllib.request, html
import xml.etree.ElementTree as ET
from email.utils import parsedate_to_datetime
from datetime import datetime, timezone
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "news.json"
PER_WINDOW = 12

# Per-window headline filters: Deadline and Variety mix TV in with the films.
SKIP = {
    "film": re.compile(r"\b(season \d+|series|sitcom|showrunner|renewed|streamer)\b", re.I),
    # Staying well is for four fit seventy-year-olds: no maternity or children's
    # health, no NHS politics, no drug-trial or outbreak news.
    "well": re.compile(
        r"\b(pregnan\w*|maternity|midwi\w*|bab(y|ies)|toddlers?|infants?|child(ren)?|kids?|teen\w*|"
        r"school\w*|parent\w*|ivf|fertility|periods?|"
        r"nhs|strikes?|ministers?|streeting|government|labour|tory|tories|mps?|inquiry|scandal|"
        r"waiting lists?|trusts?|resident doctors?|junior doctors?|funding|pharmac\w*|shortages?|"
        r"trials?|regulators?|lawsuit|court|outbreak|ebola|cholera|measles|"
        r"trump|rfk|kennedy|medicaid|fda|cdc)\b", re.I),
    # The Guardian files letters and obituaries under gardens too.
    "garden": re.compile(r"\b(letters?|obituar\w*)\b", re.I),
}

# Staying well again: stories on these subjects go first, and the rest only top
# the window up when there are too few of them.
PREFER = {
    "well": re.compile(
        r"\b(exercis\w*|walk\w*|steps|fitness|strength\w*|muscles?|balance|falls?|yoga|pilates|"
        r"swim\w*|cycl\w*|stretch\w*|sleep\w*|insomnia|naps?|diet\w*|eat\w*|foods?|protein|fibre|"
        r"vitamins?|supplements?|alcohol|drink\w*|coffee|tea|weight|memory|brain|dementia|"
        r"alzheimer\w*|cognit\w*|heart|blood pressure|cholesterol|stroke|bones?|joints?|knees?|"
        r"hips?|backs?|arthritis|osteoporosis|hearing|eyes?|eyesight|vision|teeth|"
        r"age?ing|older|longevity|retire\w*|lonel\w*|friend\w*|mood|stress|happ\w*|habits?)\b", re.I),
}
PREFER_MIN = 6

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
        ("Jay Rayner", "https://www.ft.com/jay-rayner?format=rss"),
        ("Hot Dinners", "https://www.hot-dinners.com/Gastroblog/Latest-news/feed/rss"),
    ],
    "well": [
        ("The Guardian", "https://www.theguardian.com/lifeandstyle/health-and-wellbeing/rss"),
        ("The Guardian", "https://www.theguardian.com/lifeandstyle/fitness/rss"),
        ("BBC News", "https://feeds.bbci.co.uk/news/health/rss.xml"),
        ("The Conversation", "https://theconversation.com/uk/health/articles.atom"),
    ],
    "travel": [
        ("The Guardian", "https://www.theguardian.com/travel/uk/rss"),
        ("The Guardian", "https://www.theguardian.com/travel/europe/rss"),
        ("The Independent", "https://www.independent.co.uk/travel/rss"),
    ],
    "garden": [
        ("The Guardian", "https://www.theguardian.com/lifeandstyle/gardens/rss"),
        ("The Middle-Sized Garden", "https://www.themiddlesizedgarden.co.uk/feed/"),
        ("The English Garden", "https://www.theenglishgarden.co.uk/feed/"),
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
        body = r.read()
    if body[:2] == b"\x1f\x8b":  # The Independent gzips its feed whether asked to or not.
        body = gzip.decompress(body)
    root = ET.fromstring(body)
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


def choose(win, items):
    """One window's stories, newest first, after its SKIP and PREFER filters."""
    if win in SKIP:
        items = [i for i in items if not SKIP[win].search(i["title"])]
    items = sorted(items, key=lambda i: i["date"] or "", reverse=True)
    if win in PREFER:
        wanted = [i for i in items if PREFER[win].search(i["title"] + " " + i["summary"])]
        if len(wanted) >= PREFER_MIN:
            items = wanted
        else:
            items = wanted + [i for i in items if i not in wanted]
    return items[:PER_WINDOW]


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
        result[win] = choose(win, unique) or old.get(win, [])
    out = {"updated": datetime.now(timezone.utc).isoformat(timespec="seconds"), "windows": result}
    OUT.write_text(json.dumps(out, indent=1, ensure_ascii=False) + "\n")
    print(f"wrote {OUT.name}; {failures} feed failure(s)")


if __name__ == "__main__":
    main()
