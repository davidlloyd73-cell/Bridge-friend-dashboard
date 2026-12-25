// =============================================================================
// closing.js — What's on, closing soon: London exhibitions and shows in the
// order they finish. The dates are in closing.json (scripts/fetch_closing.py);
// this picks the ones ending within six weeks and flags the last two.
// =============================================================================
(function (root) {
  "use strict";
  var AHEAD = 42, LAST = 14, STALE = 10, FIRST = 5; // days, days, days, rows before "Show more"

  var num = function (iso) { return Date.parse(iso + "T00:00:00Z") / 864e5; };

  /** Today in London, as 2026-12-25. */
  function londonToday(now) {
    var p = {};
    new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" })
      .formatToParts(now).forEach(function (x) { p[x.type] = x.value; });
    return p.year + "-" + p.month + "-" + p.day;
  }

  /** What to list today: { art: [...], stage: [...] }, soonest to close first. */
  function choose(data, today) {
    var out = { art: [], stage: [] }, seen = {}, t = num(today);
    var fresh = function (checked) { return checked && t - num(checked) <= STALE; };
    function add(kind, x) {
      var left = num(x.ends) - t;
      var key = kind + x.title.toLowerCase().replace(/[^a-z0-9]/g, "");
      if (!(left >= 0 && left <= AHEAD) || seen[key] || !/^https:\/\//.test(x.url)) return;
      seen[key] = true;
      out[kind].push({ title: x.title, venue: x.venue, ends: x.ends, url: x.url, free: !!x.free, left: left, last: left <= LAST });
    }
    var places = data.places || {}, shows = data.shows || {};
    Object.keys(places).forEach(function (k) {
      if (fresh(places[k].checked)) places[k].items.forEach(function (x) { add(places[k].kind, x); });
    });
    (data.byhand || []).forEach(function (x) { add(x.kind || "art", x); });
    Object.keys(shows).forEach(function (url) {
      var s = shows[url];
      if (!s.ends || s.kids || !fresh(s.checked)) return;
      // Already running (or about to), and a proper run rather than a night or two.
      if (s.starts && (num(s.starts) - t > 3 || num(s.ends) - num(s.starts) < 4)) return;
      add("stage", { title: s.title, venue: s.venue, ends: s.ends, url: url });
    });
    ["art", "stage"].forEach(function (k) {
      out[k].sort(function (a, b) { return a.left - b.left || a.title.localeCompare(b.title); });
    });
    return out;
  }

  function when(x) {
    if (x.left === 0) return "Last day today";
    if (x.left === 1) return "Ends tomorrow";
    return "Until " + new Date(x.ends + "T12:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).replace(",", "");
  }

  root.HubClosing = { choose: choose, when: when, londonToday: londonToday };
  if (!root.document) return; // the tests only want the choosing

  var box = document.getElementById("closing"), open = { art: false, stage: false }, data = null;
  function make(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text) n.textContent = text;
    return n;
  }
  function row(x) {
    var li = make("li"), a = make("a", "", x.title), meta = make("span", "meta");
    a.href = x.url; a.target = "_blank"; a.rel = "noopener";
    meta.append(make("b", x.last ? "clo-last" : "", when(x)), " · " + x.venue + (x.free ? " · Free" : ""));
    li.append(a, meta);
    return li;
  }
  function section(kind, name, list) {
    var ul = make("ul", "news"), parts = [make("h3", "sub", name), ul], part = make("div", "clo-part");
    ul.id = "clo-" + kind;
    if (!list.length) ul.append(make("li", "muted", "Nothing we know of ends in the next six weeks."));
    list.slice(0, open[kind] ? list.length : FIRST).forEach(function (x) { ul.append(row(x)); });
    if (list.length > FIRST) {
      var b = make("button", "clo-more", open[kind] ? "Show fewer" : "Show " + (list.length - FIRST) + " more");
      b.type = "button";
      b.setAttribute("aria-expanded", open[kind]);
      b.setAttribute("aria-controls", ul.id);
      b.setAttribute("aria-label", b.textContent + " " + name.toLowerCase());
      b.onclick = function () { open[kind] = !open[kind]; draw(); document.querySelector("#clo-" + kind + " + .clo-more").focus(); };
      parts.push(b);
    }
    part.append.apply(part, parts);
    return part;
  }
  var ALSO = [["Royal Academy", "https://www.royalacademy.org.uk/exhibitions-and-events"], ["British Museum", "https://www.britishmuseum.org/exhibitions-events"],
    ["National Portrait Gallery", "https://www.npg.org.uk/whatson/exhibitions"], ["Dulwich", "https://www.dulwichpicturegallery.org.uk/whats-on/"],
    ["Hayward", "https://www.southbankcentre.co.uk/whats-on/"], ["Courtauld", "https://courtauld.ac.uk/whats-on/"]];
  function draw() {
    var got = choose(data, londonToday(new Date()));
    var note = make("p", "clo-note", "Dates can change, so check before you go. Not everything is listed, and children's shows are left out. See also: ");
    ALSO.forEach(function (v, i) {
      var a = make("a", "", v[0]);
      a.href = v[1]; a.target = "_blank"; a.rel = "noopener";
      note.append(i ? ", " : "", a);
    });
    note.append(".");
    box.replaceChildren(section("art", "Exhibitions", got.art), section("stage", "Theatre", got.stage), note);
  }
  function load() {
    fetch("closing.json?t=" + Date.now())
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (d) { data = d; draw(); })
      .catch(function () { if (!data) box.replaceChildren(make("p", "muted", "The list couldn't be loaded. Try again later.")); });
  }
  load();
  setInterval(load, 3 * 36e5);
})(typeof window === "undefined" ? globalThis : window);
