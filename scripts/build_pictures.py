#!/usr/bin/env python3
"""Build pictures.json, the hub's year of paintings. Standard library only.

    python3 scripts/build_pictures.py          fetch, choose, check every image, write
    python3 scripts/build_pictures.py --check  only check that pictures.json is complete

Run by hand, about once a year: the page picks the day's painting from the
finished list, so nothing has to be fetched daily and nothing can break
overnight. picture.js does the picking and the drawing.

WHERE IT COMES FROM. The Art Institute of Chicago and the Cleveland Museum of
Art. Only pictures each museum marks as public domain / CC0. Cleveland's words
are CC0 too; Chicago's descriptions are CC BY 4.0, so the page credits them.
Descriptions are cut to their first few sentences, never reworded.
"""
import concurrent.futures as cf, html, json, random, re, sys, urllib.parse, urllib.request
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "pictures.json"
UA = "Mozilla/5.0 (compatible; hub-picture-of-the-day)"
WANT = 366
FIRST_FAMOUS = 60          # the best-known ones come round first
SHORT, LONG = 140, 430     # characters of description to aim for
# Not over breakfast.
GRIM = re.compile(r"\b(rape[ds]?|raping|enslaved|slaves?|slavery|lynch\w*|massacre\w*|behead\w*|decapitat\w*|tortur\w*|suicide|syphilis|corpse|martyr\w*|flay\w*|crucifi\w*)\b", re.I)
SEP = re.compile(r"(?<!\bSt)(?<!\bDr)(?<!\bMr)(?<!\bMrs)(?<!\bMs)(?<!\bJr)(?<!\bSr)(?<!\bca)(?<!\bc)(?<!\bno)(?<!\bNo)(?<!\bvs)(?<![A-Z])[.!?][\"'”’)]*\s+(?=[\"'“‘(]?[A-Z0-9])")


def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=50) as r:
        return json.load(r)


def clean(text):
    text = re.sub(r"</p>\s*<p>|<br\s*/?>", " ", str(text or ""))
    text = re.sub(r"\s*--+\s*", " – ", html.unescape(re.sub(r"<[^>]+>", "", text)))
    return re.sub(r"\s+", " ", text).strip()


def opening(text):
    """The first whole sentences, up to LONG characters; "" if that won't work."""
    text, end = clean(text), 0
    for m in list(SEP.finditer(text)) + [None]:
        stop = len(text) if m is None else m.end()
        if stop > LONG:
            break
        end = stop
    out = text[:end].strip()
    return out if len(out) >= SHORT and out[-1] in ".!?\"'”’)" else ""


def chicago():
    fields = "id,title,artist_title,artist_display,date_display,image_id,description,short_description,thumbnail"
    base = ("https://api.artic.edu/api/v1/artworks/search?query[bool][must][0][term][is_public_domain]=true"
            "&query[bool][must][1][term][artwork_type_id]=1&query[bool][must][2][exists][field]=description"
            f"&limit=100&fields={fields}&page=")
    for page in pages([base + str(p) for p in range(1, 9)]):
        for x in page.get("data", []):
            t = x.get("thumbnail") or {}
            yield {
                "title": clean(x["title"]), "artist": clean(x.get("artist_title")) or "Artist unknown", "date": clean(x.get("date_display")),
                "text": opening(x.get("short_description")) or opening(x.get("description")),
                "image": f"https://www.artic.edu/iiif/2/{x['image_id']}/full/843,/0/default.jpg" if x.get("image_id") else "",
                "w": t.get("width") or 0, "h": t.get("height") or 0, "alt": clean(t.get("alt_text")),
                "url": f"https://www.artic.edu/artworks/{x['id']}", "from": "chicago", "fame": x.get("_score") or 0,
            }


def cleveland():
    fields = "title,creation_date,creators,description,url,images,share_license_status,department,is_highlight"
    base = ("https://openaccess-api.clevelandart.org/api/artworks/?type=Painting&has_image=1&cc0=1&currently_on_view=1"
            f"&limit=100&fields={fields}&skip=")
    for page in pages([base + str(s) for s in range(0, 500, 100)]):
        for x in page.get("data", []):
            web = (x.get("images") or {}).get("web") or {}
            # Medieval there is mostly single book pages, which are hard to enjoy small.
            if x.get("share_license_status") != "CC0" or "Medieval" in (x.get("department") or ""):
                continue
            who = [c["name"] for c in x.get("creators") or [] if c.get("role") == "artist" and c.get("name") and not c.get("qualifier")]
            yield {
                "title": clean(x["title"]), "artist": clean(who[0]) if who else "Artist unknown", "date": clean(x.get("creation_date")),
                "text": opening(x.get("description")), "image": web.get("url") or "",
                "w": int(web.get("width") or 0), "h": int(web.get("height") or 0), "alt": "",
                "url": x["url"], "from": "cleveland", "fame": 1 if x.get("is_highlight") else 0,
            }


def pages(urls):
    with cf.ThreadPoolExecutor(5) as ex:
        return list(ex.map(get, urls))


def good(p):
    return (p["text"] and p["image"] and p["title"] and p["w"] and p["h"] and 0.6 <= p["w"] / p["h"] <= 2
            and not GRIM.search(p["text"] + " " + p["title"]))


def loads(p):
    """Does the image really arrive, as an image, for a visitor to the site?"""
    try:
        req = urllib.request.Request(p["image"], headers={"User-Agent": UA, "Referer": "https://davidlloyd73-cell.github.io/"})
        with urllib.request.urlopen(req, timeout=25) as r:
            return r.headers.get_content_type().startswith("image/") and len(r.read(2048)) > 1000
    except Exception:
        return False


def arrange(chi, cle):
    """Famous first, then the rest, shuffled the same way every time, with no
    artist twice in any ten days and no more than a few by one hand in all."""
    rng = random.Random(2027)
    chi.sort(key=lambda p: -p["fame"]); cle.sort(key=lambda p: -p["fame"])
    famous = chi[:FIRST_FAMOUS * 2 // 3] + cle[:FIRST_FAMOUS // 3]
    rest = [p for p in chi + cle if p not in famous]
    rng.shuffle(famous); rng.shuffle(rest)
    queue, out, count = famous + rest, [], {}
    while queue and len(out) < WANT + 40:      # spares, in case some images don't load
        recent = {p["artist"] for p in out[-9:]} - {"Artist unknown"}
        i = next((i for i, p in enumerate(queue) if p["artist"] not in recent), None)
        if i is None:
            break
        p = queue.pop(i)
        if p["artist"] == "Artist unknown" or count.get(p["artist"], 0) < 9:
            count[p["artist"]] = count.get(p["artist"], 0) + 1
            out.append(p)
    return out


def check():
    d = json.loads(OUT.read_text())["pictures"]
    bad = [p.get("title") for p in d if not all(p.get(k) for k in ("title", "artist", "text", "image", "w", "h", "url", "from"))]
    if bad or len(d) < 300 or len({p["image"] for p in d}) != len(d):
        sys.exit(f"pictures.json: {len(d)} pictures, incomplete or repeated: {bad}")
    print(f"pictures.json: {len(d)} pictures, all complete.")


def main():
    if "--check" in sys.argv:
        return check()
    seen, chi, cle = set(), [], []
    for p in list(chicago()) + list(cleveland()):
        if good(p) and p["image"] not in seen:
            seen.add(p["image"])
            (chi if p["from"] == "chicago" else cle).append(p)
    print(f"{len(chi)} suitable from Chicago, {len(cle)} from Cleveland")
    chosen = arrange(chi, cle)
    with cf.ThreadPoolExecutor(8) as ex:
        ok = list(ex.map(loads, chosen))
    print(f"{ok.count(False)} of {len(ok)} images did not load and were dropped")
    final = [{k: v for k, v in p.items() if k != "fame"} for p, fine in zip(chosen, ok) if fine][:WANT]
    if len(final) < 300:
        sys.exit("Too few pictures: pictures.json left as it was.")
    OUT.write_text(json.dumps({"pictures": final}, ensure_ascii=False, separators=(",", ":")).replace('{"title"', '\n{"title"') + "\n")
    check()


if __name__ == "__main__":
    main()
