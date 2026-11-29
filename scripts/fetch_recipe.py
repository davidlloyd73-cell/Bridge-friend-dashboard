#!/usr/bin/env python3
"""Pick the hub's recipe of the day into recipe.json. Standard library only.

Run by .github/workflows/news.yml; safe to run by hand. One recipe a day from
ottolenghi.co.uk, the same one all day (the pick depends only on the date).

WHAT IS COPIED AND WHAT IS NOT. The recipes are Ottolenghi's copyright. This
takes the title, the picture's address, the category and the ingredients list
(a list of facts), and links to his page for the method. It deliberately does
NOT copy his method or his introduction. Where recipe-outlines.json has a short
outline of the method written in our own words, that is shown as well.

If anything fails, the previous recipe.json is left as it is.
"""
import hashlib, html, json, re, sys, urllib.request
from datetime import datetime, date
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "recipe.json"
OUTLINES = ROOT / "recipe-outlines.json"
SITE = "https://ottolenghi.co.uk"
SITEMAP = SITE + "/sitemap_metaobject_pages_1.xml"
PREFIX = SITE + "/pages/recipes/"
UA = "Mozilla/5.0 (compatible; hub-recipe-of-the-day; one page a day)"


def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read().decode("utf-8", "replace")


def recipe_slugs(sitemap_xml):
    """Every recipe page in the sitemap, as slugs, in a fixed shuffled order."""
    slugs = sorted(set(re.findall(re.escape(PREFIX) + r"([a-z0-9-]+)", sitemap_xml)))
    return sorted(slugs, key=lambda s: hashlib.sha1(s.encode()).hexdigest())


def pick(slugs, outlined, day):
    """Even days: one of the recipes we have an outline for (while it is still
    on the site). Odd days: any recipe. Each list is walked in order, so nothing
    repeats until the list has been round once."""
    have = [s for s in slugs if s in outlined]
    if have and day % 2 == 0:
        return have[(day // 2) % len(have)]
    return slugs[(day // 2) % len(slugs)]


def clean(text):
    return re.sub(r"\s+", " ", html.unescape(str(text or ""))).strip()


def parse_recipe(page):
    """The schema.org Recipe block of a recipe page → the fields we keep."""
    for block in re.findall(r'<script[^>]*application/ld\+json[^>]*>(.*?)</script>', page, re.S):
        # The site's own data is sometimes not quite valid: raw line breaks
        # inside strings, and a stray comma before a closing bracket.
        try:
            data = json.loads(block, strict=False)
        except ValueError:
            try:
                data = json.loads(re.sub(r",\s*([\]}])", r"\1", block), strict=False)
            except ValueError:
                continue
        items = data if isinstance(data, list) else data.get("@graph", [data])
        for it in items:
            if isinstance(it, dict) and it.get("@type") == "Recipe":
                image = it.get("image") or ""
                if isinstance(image, list):
                    image = image[0] if image else ""
                if image.startswith("//"):
                    image = "https:" + image
                ingredients = [clean(x) for x in (it.get("recipeIngredient") or []) if clean(x)]
                return {
                    "name": clean(it.get("name")),
                    "image": image,
                    "category": clean(it.get("recipeCategory")),
                    "ingredients": ingredients,
                }
    return None


def build(slug, page, outlines):
    r = parse_recipe(page)
    if not r or not r["name"] or not r["ingredients"]:
        return None
    o = outlines.get(slug) or {}
    r.update({
        "slug": slug,
        "url": PREFIX + slug,
        "source": "ottolenghi.co.uk",
        "outline": o.get("steps") or [],
        "note": o.get("note") or "",
    })
    return r


def main():
    today = datetime.now(ZoneInfo("Europe/London")).date()
    if len(sys.argv) > 1:
        today = date.fromisoformat(sys.argv[1])
    outlines = json.loads(OUTLINES.read_text()) if OUTLINES.exists() else {}
    try:
        old = json.loads(OUT.read_text())
    except (OSError, ValueError):
        old = {}
    try:
        slugs = recipe_slugs(get(SITEMAP))
        if not slugs:
            raise RuntimeError("no recipes found in the sitemap")
        day = today.toordinal()
        slug = pick(slugs, outlines, day)
        # Same day and same outline as already saved: nothing to do. (Checked
        # on the date alone, so a fallback pick isn't fetched again all day.)
        if old.get("date") == today.isoformat() and old.get("outline") == (outlines.get(old.get("slug")) or {}).get("steps", []):
            print("recipe.json already up to date:", old.get("slug"))
            return 0
        # If the day's page can't be read, try the next few in the list.
        recipe = None
        start = slugs.index(slug)
        for step in range(5):
            candidate = slug if step == 0 else slugs[(start + step) % len(slugs)]
            try:
                recipe = build(candidate, get(PREFIX + candidate), outlines)
            except Exception as err:
                print("Couldn't fetch", candidate, err, file=sys.stderr)
            if recipe:
                break
        if not recipe:
            raise RuntimeError("couldn't read a recipe starting from " + slug)
    except Exception as err:  # keep yesterday's rather than show nothing
        print("Recipe not refreshed:", err, file=sys.stderr)
        return 0
    recipe["date"] = today.isoformat()
    OUT.write_text(json.dumps(recipe, ensure_ascii=False, indent=1) + "\n")
    print("Recipe of the day:", recipe["name"], "(" + ("with" if recipe["outline"] else "no") + " outline)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
