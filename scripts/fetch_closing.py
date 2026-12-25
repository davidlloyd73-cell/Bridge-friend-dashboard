#!/usr/bin/env python3
"""London exhibitions and shows with their closing dates, into closing.json.
Standard library only.

Run by .github/workflows/news.yml; safe to run by hand. Only the title, place,
dates, whether it is free and a link are kept: no descriptions or pictures.

  Galleries and the National Theatre: one or two pages each, about once a day.
  Other theatres: Official London Theatre has a page per show, which says either
  "Closing" (a real last night) or "Booking Until" (tickets on sale so far, not
  an ending). Pages are read slowly, at most PER_RUN a run: new shows first,
  those ending soon daily, the rest weekly.
  closing-byhand.json: venues that turn robots away. Please don't work round that.

A place that can't be read, or gives nothing, keeps what it had and its old
"checked" date; closing.js drops it once that is ten days old. Always ends well,
so it can't stop the rest of the news run.
"""
import html, json, re, sys, time, urllib.request
from datetime import date, datetime, timedelta, timezone
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urljoin

ROOT = Path(__file__).resolve().parent.parent
OUT, BY_HAND = ROOT / "closing.json", ROOT / "closing-byhand.json"
UA = "Mozilla/5.0 (compatible; hub-whats-on; about once a day)"
PER_RUN, PAUSE, TIME_LIMIT = 40, 1.0, 150  # pages, seconds between them, seconds in all
MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split()
DAY = r"(?:\w+day,? )?(\d{1,2}) ([A-Z][a-z]+) (20\d\d)"


def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=25) as r:
        return r.read().decode("utf-8", "replace")


def iso(m):
    """The date a DAY match found, as 2027-01-31."""
    d, month, y = m.groups()[-3:]
    return date(int(y), MONTHS.index(month[:3].lower()) + 1, int(d)).isoformat()


class Lines(HTMLParser):
    """A page as lines of text, with each link's address on a line as [address]."""
    def __init__(self):
        super().__init__()
        self.out, self.skip = [], 0

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style", "svg"):
            self.skip += 1
        self.out.append("\n[%s]\n" % (dict(attrs).get("href") or "") if tag == "a" else "" if tag in ("span", "em", "i", "b", "strong") else "\n")

    def handle_endtag(self, tag):
        if tag in ("script", "style", "svg"):
            self.skip = max(0, self.skip - 1)
        elif tag in ("a", "p", "div", "h2", "h3", "li", "time"):
            self.out.append("\n")

    def handle_data(self, data):
        if not self.skip:
            self.out.append(data.replace("\n", " "))


def lines(page):
    p = Lines()
    p.feed(page)
    return [x for x in (re.sub(r"\s+", " ", x).strip() for x in "".join(p.out).split("\n")) if x]


def cards(page):
    """(address, lines up to the next link) for each link."""
    found = []
    for x in lines(page):
        if x.startswith("[") and x.endswith("]"):
            found.append((x[1:-1], []))
        elif found:
            found[-1][1].append(x)
    return found


def item(title, venue, ends, url, free=False):
    return {"title": title, "venue": venue, "ends": ends, "url": url, **({"free": True} if free else {})}


def national_gallery(page):
    for href, t in cards(page):
        if href.startswith("/exhibitions/") and "Exhibition" in t[:2]:
            i = t.index("Exhibition")
            m = next(filter(None, (re.fullmatch("Until " + DAY, x) for x in t[i + 2:i + 4])), None)
            if m:
                yield item(t[i + 1], "National Gallery", iso(m), urljoin("https://www.nationalgallery.org.uk", href), "Free" in t[:i])


def tate(page):
    # Each card: its link, "Exhibitions", sometimes a series name, the title, ... "Until 3 Jan 2027".
    for part in re.split(r'(?=<a href="(?:https://www\.tate\.org\.uk)?/whats-on/tate-)', page)[1:]:
        link = re.match(r'<a href="(?:https://www\.tate\.org\.uk)?(/whats-on/tate-(modern|britain)/[^"/]+)"', part)
        title = re.search(r'event-card-text__title[^>]*>(.*?)</h\d>', part, re.S)
        text = lines(part[:part.find("</a>")] if "Until " in part[:part.find("</a>")] else part)
        until = next(filter(None, (re.fullmatch("Until " + DAY, x) for x in text)), None)
        if link and title and until and "Exhibitions" in text:
            yield item("".join(lines(title[1])), "Tate " + link[2].title(), iso(until),
                       "https://www.tate.org.uk" + link[1], "Free" in text)


def v_and_a(page):
    for href, t in cards(page):
        for i, x in enumerate(t):
            m = re.fullmatch("Closes " + DAY, x)
            if m and i > 1 and t[i - 2] in ("Exhibition", "Display") and href.startswith("/exhibitions/"):
                after = t[i + 1:i + 3]
                if after and "V&A" in after[0]:
                    yield item(t[i - 1], after[0], iso(m), "https://www.vam.ac.uk" + href, "Free" in after)


def design_museum(page):
    for href, t in cards(page):
        m = t and re.fullmatch(r"([\w ]+): Until " + DAY, t[0])
        if m and href.startswith("/exhibitions-and-displays/") and len(t) > 1:
            yield item(t[1], "Design Museum", iso(m), "https://designmuseum.org" + href, m[1].startswith("Free"))


def national_theatre(page):
    # Only its own three theatres: further down are tours, New York and cinemas.
    home = page[page.index("At the South Bank"):page.index("West End, on tour")]
    title = url = None
    for href, t in cards(home):
        if "/productions/" in href and t and not t[0].startswith("Dates & tickets"):
            title, url = t[0], href
        for x in t:
            m = re.fullmatch("Until " + DAY, x)
            if m and title:
                yield item(title, "National Theatre", iso(m), url)
                title = None


# Tate's own list is complete but often too slow; the visitor pages have the main shows.
TATE = "https://www.tate.org.uk/whats-on?gallery_group=tate-%s&event_type=exhibition"
PLACES = {
    "National Gallery": ("art", national_gallery, ["https://www.nationalgallery.org.uk/exhibitions"]),
    "Tate Modern": ("art", tate, ["https://www.tate.org.uk/visit/tate-modern", TATE % "modern"]),
    "Tate Britain": ("art", tate, ["https://www.tate.org.uk/visit/tate-britain", TATE % "britain"]),
    "V&A": ("art", v_and_a, ["https://www.vam.ac.uk/whatson?type=exhibition"]),
    "Design Museum": ("art", design_museum, ["https://designmuseum.org/exhibitions"]),
    "National Theatre": ("stage", national_theatre, ["https://www.nationaltheatre.org.uk/whats-on/"]),
}
THEATRES = "https://officiallondontheatre.com/theatre-tickets/"


def listing(page):
    """Every show on Official London Theatre: {address: {title, and kids if it is a children's show}}."""
    found = {}
    for m in re.finditer(r'data-name="([^"]*)"([^>]*)>\s*<a href="(https://officiallondontheatre\.com/show/[^"]+)"', page):
        found[m[3]] = {"title": html.unescape(m[1]), **({"kids": True} if "Children's" in html.unescape(m[2]) else {})}
    return found


def show(page):
    """One show's page: where, next performance, and the last night if it is a real one."""
    page = html.unescape(page)
    when = re.search(r"booking-until\">.*?<span class='h4'>([^<]+)</span>\s*<p>(\d\d)/(\d\d)/(20\d\d)</p>", page, re.S)
    if not when:
        return {}
    where = re.search(r"is playing at ([^\"<]+?) in London", page)
    days = sorted(set(re.findall(r'"(20\d\d-\d\d-\d\d)":', page)))
    if when[1].strip() != "Closing" or not where:
        return {}
    # No nights listed: tickets are sold elsewhere, so the start isn't known.
    return {"venue": where[1], **({"starts": days[0]} if days else {}), "ends": f"{when[4]}-{when[3]}-{when[2]}"}


def due(shows, now):
    """Addresses worth reading this time, most useful first."""
    day = now.date()
    def rank(url):
        s = shows[url]
        if not s.get("checked"):
            return (0, "")
        age = (day - date.fromisoformat(s["checked"])).days
        soon = s.get("ends") and s["ends"] <= (day + timedelta(days=45)).isoformat()
        return (1, s["checked"]) if soon and age >= 1 else (2, s["checked"]) if age >= 7 else None
    return sorted((u for u in shows if rank(u)), key=rank)


def main():
    began, now = time.monotonic(), datetime.now(timezone.utc)
    today = now.date().isoformat()
    try:
        old = json.loads(OUT.read_text())
    except (OSError, ValueError):
        old = {}
    places, shows = old.get("places", {}), old.get("shows", {})

    for name, (kind, read, urls) in PLACES.items():
        if places.get(name, {}).get("checked") == today:
            continue
        try:
            found, missed = {}, None
            for url in urls:
                try:
                    for it in read(get(url)):
                        found.setdefault(it["url"], it)
                except Exception as err:
                    missed = err
            if missed and not found:
                raise missed
            if missed:  # part of the place read: keep what else we knew
                print(f"{name}: one page not read: {missed}")
                for it in places.get(name, {}).get("items", []):
                    found.setdefault(it["url"], it)
            if not found:
                raise ValueError("no dates found on the page")
            places[name] = {"kind": kind, "checked": today, "items": sorted(found.values(), key=lambda i: i["ends"])}
            print(f"{name}: {len(found)}")
        except Exception as err:
            print(f"{name}: NOT READ, keeping what we had: {err}")

    try:
        now_on = listing(get(THEATRES))
        if len(now_on) < 40:
            raise ValueError(f"only {len(now_on)} shows listed")
        shows = {u: {**{k: v for k, v in shows.get(u, {}).items() if k != "kids"}, **s} for u, s in now_on.items()}
        todo, read, bad = due(shows, now), 0, 0
        for url in todo[:PER_RUN]:
            if time.monotonic() - began > TIME_LIMIT or bad >= 4:
                break
            time.sleep(PAUSE)
            try:
                new = show(get(url))
                was = shows[url]
                # The page only lists nights to come, so remember the first we ever saw.
                if new and was.get("starts"):
                    new["starts"] = min(new.get("starts", was["starts"]), was["starts"])
                shows[url] = {k: was[k] for k in ("title", "kids") if k in was} | new | {"checked": today}
                read += 1
            except Exception as err:
                bad += 1
                print("  not read:", url, err)
        print(f"Theatres: {len(shows)} listed, {read} read, {max(0, len(todo) - read)} left for next time, "
              f"{sum('ends' in s for s in shows.values())} with a last night")
    except Exception as err:
        print("Theatres: NOT READ, keeping what we had:", err)

    try:
        by_hand = json.loads(BY_HAND.read_text())["items"]
    except (OSError, ValueError, KeyError) as err:
        print("closing-byhand.json not used:", err)
        by_hand = old.get("byhand", [])
    new = {"places": places, "shows": shows, "byhand": by_hand}
    if new != old:
        OUT.write_text(json.dumps(new, indent=1, ensure_ascii=False) + "\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
