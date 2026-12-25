#!/usr/bin/env python3
"""The date reader (fetch_closing.py) against pieces of the real pages, cut down.
Run with:  python3 scripts/test_closing.py"""
import sys
from datetime import datetime, timezone
import fetch_closing as f

failed = 0


def check(name, got, want):
    global failed
    if got != want:
        failed += 1
        print(f"FAIL  {name}: got {got}, wanted {want}")


short = lambda items: [(i["title"], i["venue"], i["ends"], i.get("free", False)) for i in items]

check("National Gallery", short(f.national_gallery('''
<a href="/exhibitions/renoir-and-love"></a><a href="/membership">Become<br>a Member</a><div>Renoir and Love</div><div>Until 31 January 2027</div>
<a href="/exhibitions/renoir-and-love"><span>£</span><p>Exhibition</p><h2>Renoir and Love</h2><div>Until 31 January 2027</div></a>
<a href="/exhibitions/y"><div>Free</div><p>Exhibition</p><h2>Shonibare &amp; Gainsborough</h2><div>Until 7 February 2027</div></a>
<a href="/exhibitions/z"><div>Free</div><p>Exhibition</p><h2>Not open yet</h2><div>4 March – 30 May 2027</div></a>''')),
      [("Renoir and Love", "National Gallery", "2027-01-31", False), ("Shonibare & Gainsborough", "National Gallery", "2027-02-07", True)])

card = '''<div><a href="https://www.tate.org.uk/whats-on/tate-%s"><p class="x">%s</p><p class="event-card-text__surtitle">Commission</p>
<h2 class="a event-card-text__title">%s</h2><div>Tate</div><p>%s</p><p>%s</p></a></div>'''
check("Tate", short(f.tate(
    card % ("britain/the-90s", "Exhibitions", "The 90<span>s</span>: Art and Fashion", "Until 14 Feb 2027", "Free for Members")
    + card % ("britain/zineb", "Exhibitions", "Zineb Sedira", "Until 17 Jan 2027", "Free")
    + card % ("modern/tours", "Tours", "A tour", "Until 17 Jan 2027", "Free")
    + card % ("modern/le-parc/relaxed", "Exhibitions", "Relaxed Hours", "Until 17 Jan 2027", "Free")
    + card % ("modern/later", "Exhibitions", "No end date", "Every third Tuesday until 20 Apr 2027", "Free"))),
      [("The 90s: Art and Fashion", "Tate Britain", "2027-02-14", False), ("Zineb Sedira", "Tate Britain", "2027-01-17", True)])

va = '<li><a href="%s"><p>%s</p><h3>%s</h3><p>%s</p><p>V&amp;A East Museum</p><p>%s</p></a></li>'
check("V&A", short(f.v_and_a(
    va % ("/exhibitions/b", "Exhibition", "The Music is Black", "Closes Sunday, 10 January 2027", "£22.50")
    + va % ("/exhibitions/f", "Display", "Freddie Mercury", "Closes Sunday, 17 January 2027", "Free")
    + va % ("/season/x", "Season", "Christmas 2026", "Closes Wednesday, 6 January 2027", "Free")
    + va % ("/exhibitions/p", "Exhibition", "Punk to Pop", "Opens Saturday, 13 March 2027", "£20"))),
      [("The Music is Black", "V&A East Museum", "2027-01-10", False), ("Freddie Mercury", "V&A East Museum", "2027-01-17", True)])

dm = '<a href="/exhibitions-and-displays/%s"><figure></figure></a><time>%s</time><h2>%s</h2>'
check("Design Museum", short(f.design_museum(
    dm % ("w", "Book now: Until 31 January 2027", "Wildwood") + dm % ("p", "Free display: Until 21 January 2027", "PLATFORM")
    + dm % ("o", "Free display: Until October 2027", "A Matter of Land"))),
      [("Wildwood", "Design Museum", "2027-01-31", False), ("PLATFORM", "Design Museum", "2027-01-21", True)])

nt = '<a href="https://www.nationaltheatre.org.uk/productions/%s/"></a><h3><a href="https://www.nationaltheatre.org.uk/productions/%s/">%s</a></h3><div>%s</div>'
check("National Theatre: its own stages only", short(f.national_theatre(
    "<h2>At the South Bank</h2>" + nt % ("c", "c", "Cloud 9", "Until 13 January 2027") + nt % ("s", "s", "Samira", "4 February — 13 March 2027")
    + "<h2>West End, on tour and in New York</h2>" + nt % ("l", "l", "Little Voice on tour", "Until 20 March 2027"))),
      [("Cloud 9", "National Theatre", "2027-01-13", False)])

page = '''"text":"X is playing at Prince Edward Theatre in London. Your" <div class="item booking-until"><svg></svg>
<span class='h4'>%s</span> <p>02/01/2027</p></div> data-cal='{&quot;dates&quot;:{&quot;2026-12-27&quot;:1,&quot;2027-01-02&quot;:1}}' '''
check("a show that is closing", f.show(page % "Closing"), {"venue": "Prince Edward Theatre", "starts": "2026-12-27", "ends": "2027-01-02"})
check("closing, with tickets sold elsewhere", f.show((page % "Closing").split("data-cal")[0]), {"venue": "Prince Edward Theatre", "ends": "2027-01-02"})
check("booking until isn't closing", f.show(page % "Booking Until"), {})
check("list of shows", f.listing('<article data-name="Oh, Mary&#039;s" data-genres="Plays"> <a href="https://officiallondontheatre.com/show/m-1/" class="l"></a>'
                                     '<article data-name="Stick Man" data-genres="Children&#039;s,Family"> <a href="https://officiallondontheatre.com/show/s-2/">'),
      {"https://officiallondontheatre.com/show/m-1/": {"title": "Oh, Mary's"}, "https://officiallondontheatre.com/show/s-2/": {"title": "Stick Man", "kids": True}})

now = datetime(2026, 12, 25, 12, tzinfo=timezone.utc)
check("which pages to read, and in what order", f.due({
    "week-old": {"checked": "2026-12-18"}, "recent": {"checked": "2026-12-20"}, "new": {},
    "ending": {"checked": "2026-12-24", "ends": "2027-01-02"}, "ending, read today": {"checked": "2026-12-25", "ends": "2027-01-02"}}, now),
      ["new", "ending", "week-old"])
print(f"{failed} FAILED" if failed else "All passed.")
sys.exit(1 if failed else 0)
