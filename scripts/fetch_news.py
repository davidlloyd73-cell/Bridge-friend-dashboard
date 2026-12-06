#!/usr/bin/env python3
"""Fetch the hub's RSS feeds into news.json. Standard library only.

Run by .github/workflows/news.yml every few hours; safe to run by hand.
A feed that fails is tried once more, then skipped, and the previous items for its window are kept
so one bad publisher never empties a panel.
"""
import gzip, json, re, sys, time, urllib.request, html
import xml.etree.ElementTree as ET
from email.utils import parsedate_to_datetime
from datetime import datetime, timezone
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "news.json"
PER_FEED = 12    # stories read from each feed, before the filters and the choosing
PER_WINDOW = 4   # headlines shown in each window
DOOM_SAMPLE = 12 # newest Doom Desk stories the Doom-o-meter reads, shown or not
RETRY_WAIT = 5   # seconds before the second and last try at a feed that failed
PER_SOURCE = 2   # at most this many of them from one publisher, when others have stories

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
        r"trial\w*|regulators?|lawsuit|court|outbreak|ebola|cholera|measles|"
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
    try:
        root = ET.fromstring(body)
    except ET.ParseError as e:
        # Say what came back: an error page or a challenge reads very differently from a broken feed.
        raise ValueError(f"{e}; got {r.status} {r.headers.get('Content-Type')}, {len(body)} bytes starting "
                         + " ".join(body[:300].decode("utf-8", "replace").split())) from None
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


# Words too common to say two headlines are about the same thing.
COMMON = set("""about after again amid been being first from have here into just last more most over says
    than that their there these they this what when where which while will with would your year years
    review london best news""".split())


def key_words(title):
    return {w for w in re.findall(r"[a-z0-9]+", title.lower()) if len(w) > 3 and w not in COMMON}


def same_story(a, b):
    """Two publishers on one event: the same link, or headlines sharing at
    least three telling words that make up half of the shorter one."""
    if a["url"] == b["url"]:
        return True
    wa, wb = key_words(a["title"]), key_words(b["title"])
    shared = wa & wb
    return len(shared) >= 3 and 2 * len(shared) >= min(len(wa), len(wb))


def one_each(win, items, shown):
    """Drop stories an earlier window already shows, and all but the newest
    telling of a story within this one."""
    kept = []
    for it in sorted(items, key=lambda i: i["date"] or "", reverse=True):
        twin = next((o for o in shown + kept if same_story(it, o)), None)
        if twin is None:
            kept.append(it)
        else:
            print(f"dup  {win:8} {it['source']}: {it['title'][:60]!r} = {twin['source']}: {twin['title'][:60]!r}")
    return kept


def pick(items, room=PER_WINDOW):
    """The newest `room` stories, no publisher taking more than PER_SOURCE
    unless the others can't fill the space."""
    items = sorted(items, key=lambda i: i["date"] or "", reverse=True)
    count, chosen = {}, []
    for it in items:
        if count.get(it["source"], 0) < PER_SOURCE:
            count[it["source"]] = count.get(it["source"], 0) + 1
            chosen.append(it)
    chosen = chosen[:room]
    chosen += [i for i in items if i not in chosen][:room - len(chosen)]
    return sorted(chosen, key=lambda i: i["date"] or "", reverse=True)


def choose(win, items):
    """One window's stories after its SKIP and PREFER filters: preferred
    subjects first, the rest only topping the window up."""
    if win in SKIP:
        items = [i for i in items if not SKIP[win].search(i["title"])]
    if win not in PREFER:
        return pick(items)
    wanted = [i for i in items if PREFER[win].search(i["title"] + " " + i["summary"])]
    first = pick(wanted)
    return first + pick([i for i in items if i not in wanted], PER_WINDOW - len(first))


def main():
    old, sample = {}, []
    if OUT.exists():
        try:
            was = json.loads(OUT.read_text())
            old, sample = was.get("windows", {}), was.get("doom_sample", [])
        except ValueError:
            pass
    result, failures, shown = {}, 0, []
    for win, feeds in WINDOWS.items():
        items = []
        for source, url in feeds:
            try:
                try:
                    got = fetch(source, url)
                except Exception as e:  # publishers hiccup: one more go before giving up
                    print(f"retry {win:8} {source}: {e}", file=sys.stderr)
                    time.sleep(RETRY_WAIT)
                    got = fetch(source, url)
                items += got[:PER_FEED]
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
        chosen = choose(win, one_each(win, unique, shown))
        shown += chosen
        result[win] = chosen or old.get(win, [])
        if win == "doom" and unique:
            # Four headlines are too few to take a temperature from, so the
            # meter gets the text of the newest dozen.
            top = sorted(unique, key=lambda i: i["date"] or "", reverse=True)[:DOOM_SAMPLE]
            sample = [(i["title"] + " " + i["summary"]).strip() for i in top]
    out = {"updated": datetime.now(timezone.utc).isoformat(timespec="seconds"),
           "windows": result, "doom_sample": sample}
    OUT.write_text(json.dumps(out, indent=1, ensure_ascii=False) + "\n")
    print(f"wrote {OUT.name}; {failures} feed failure(s)")


if __name__ == "__main__":
    main()
