#!/usr/bin/env python3
"""The site version (the ?v= on every script, stylesheet and import), in one command.

    python3 scripts/bump_version.py          move every reference to a new version
    python3 scripts/bump_version.py --check  fail if the references disagree

A version looks like 20261129c: the date, then a letter for the nth change that
day. Bumping picks today's date with "a", or the next letter if today's is
already in use. Only values of that shape are touched, so the ?v= on somebody
else's image address (the recipe picture) is left alone.
"""
import datetime
import pathlib
import re
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
VERSION = re.compile(r"(?<=\?v=)20\d{6}[a-z]\b")
TEXT = {".html", ".js", ".mjs", ".css", ".md", ".py", ".webmanifest"}
# Data the site fetches fresh, and this file's own examples.
SKIP = {"news.json", "recipe.json", "recipe-outlines.json", "scripts/bump_version.py"}


def files():
    out = subprocess.run(["git", "ls-files"], cwd=ROOT, capture_output=True, text=True, check=True).stdout
    for name in out.splitlines():
        p = ROOT / name
        if name not in SKIP and p.suffix in TEXT and p.is_file():
            yield name, p


def survey():
    """{version: [(file, count), ...]} across the site."""
    found = {}
    for name, p in files():
        hits = VERSION.findall(p.read_text(encoding="utf-8"))
        for v in set(hits):
            found.setdefault(v, []).append((name, hits.count(v)))
    return found


def next_version(current, today):
    stamp = today.strftime("%Y%m%d")
    if current[:8] != stamp:
        return stamp + "a"
    if current[8] == "z":
        sys.exit("Twenty-six versions in one day: give it a rest until tomorrow.")
    return stamp + chr(ord(current[8]) + 1)


def main():
    found = survey()
    if not found:
        sys.exit("No ?v= versions found. Is this the site folder?")
    total = lambda v: sum(n for _, n in found[v])
    current = max(found, key=total)

    if "--check" in sys.argv:
        if len(found) > 1:
            print(f"The site version should be {current} everywhere, but:")
            for v in sorted(found):
                if v != current:
                    for name, n in found[v]:
                        print(f"  {name} still says {v} ({n}x)")
            print("Run: python3 scripts/bump_version.py")
            sys.exit(1)
        print(f"Site version {current}: {total(current)} references, all agree.")
        return

    new = next_version(max(found), datetime.date.today())
    changed = 0
    for name, p in files():
        text = p.read_text(encoding="utf-8")
        fresh, n = VERSION.subn(new, text)
        if n:
            p.write_text(fresh, encoding="utf-8")
            changed += n
    print(f"{current} -> {new}: {changed} references in {len({n for v in found for n, _ in found[v]})} files.")


if __name__ == "__main__":
    main()
