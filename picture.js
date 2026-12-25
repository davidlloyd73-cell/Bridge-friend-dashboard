// =============================================================================
// picture.js — the hub's "Picture of the day". One painting a day, the same for
// everyone, changing at midnight in London. The list is pictures.json, built
// once a year by scripts/build_pictures.py; the day only decides which one
// shows, so there is nothing to fetch daily. After the last picture the list
// starts again.
// =============================================================================
(function (root) {
  "use strict";
  var FIRST_DAY = Date.UTC(2026, 11, 25) / 864e5; // the day picture number 0 was shown

  /** Days since 1970 by the calendar in London, whatever the device's own clock zone. */
  function londonDay(now) {
    var p = {};
    new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", year: "numeric", month: "numeric", day: "numeric" })
      .formatToParts(now).forEach(function (x) { p[x.type] = Number(x.value); });
    return Date.UTC(p.year, p.month - 1, p.day) / 864e5;
  }
  function pick(day, count) { return (((day - FIRST_DAY) % count) + count) % count; }
  root.HubPicture = { londonDay: londonDay, pick: pick };
  if (!root.document) return; // the tests only want the sums

  var MUSEUM = {
    chicago: { name: "Art Institute of Chicago", words: "Words: Art Institute of Chicago (CC BY 4.0), shortened." },
    cleveland: { name: "Cleveland Museum of Art", words: "Words: Cleveland Museum of Art, shortened." }
  };
  var box = document.getElementById("picture"), list = null, shown = null;
  if (!box) return;

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text) n.textContent = text;
    return n;
  }
  function sorry() { box.textContent = ""; box.appendChild(el("p", "muted", "No picture just now. Try again later.")); }

  // ---- The painting on its own, as large as the screen allows ----
  // Click anywhere, or press Escape, to go back.
  var big = document.createElement("dialog");
  big.className = "pic-big";
  document.body.appendChild(big);
  big.addEventListener("click", function () { big.close(); });
  function enlarge(p, small) {
    big.textContent = "";
    big.setAttribute("aria-label", p.title);
    var img = document.createElement("img"), close = el("button", "pic-close", "✕ Close");
    close.type = "button";
    img.alt = small.alt;
    img.src = small.src;             // already here, so it opens at once
    // Fill the space without changing the shape.
    img.style.aspectRatio = p.w + " / " + p.h;
    img.style.width = "min(100%, calc((100dvh - 112px) * " + (p.w / p.h).toFixed(4) + "))";
    // Chicago offers a sharper copy: swap it in once it has arrived.
    if (p.from === "chicago" && p.w >= 1686) {
      var sharp = new Image();
      sharp.onload = function () { img.src = sharp.src; };
      sharp.src = p.image.replace("/full/843,/", "/full/1686,/");
    }
    big.appendChild(close);
    big.appendChild(img);
    big.appendChild(el("p", "pic-cap", p.title + " · " + p.artist + (p.date ? ", " + p.date : "")));
    big.showModal();
  }

  function draw(i, tries) {
    var p = list[i], m = MUSEUM[p.from];
    var link = function (cls, text) {
      var a = el("a", cls, text);
      a.href = p.url; a.target = "_blank"; a.rel = "noopener";
      return a;
    };
    box.textContent = "";
    var frame = el("button", "pic-frame"), img = document.createElement("img");
    img.alt = p.alt || p.title + ", by " + p.artist;
    img.width = p.w; img.height = p.h; // the shape is known, so nothing jumps as it loads
    // A museum can move a file: show the next painting instead of a broken one.
    img.onerror = function () { if (tries < 3) draw((i + 1) % list.length, tries + 1); else sorry(); };
    img.src = p.image;
    frame.type = "button";
    frame.setAttribute("aria-label", "Show larger: " + img.alt);
    frame.addEventListener("click", function () { enlarge(p, img); });
    frame.appendChild(img);
    var side = el("div", "pic-side");
    side.appendChild(el("h3", "pic-name", p.title));
    side.appendChild(el("p", "pic-who", p.artist + (p.date ? ", " + p.date : "")));
    side.appendChild(el("p", "pic-text", p.text));
    side.appendChild(link("recipe-go", "See it at the " + m.name + " →"));
    side.appendChild(el("p", "recipe-note", m.words + " A new one each day."));
    box.appendChild(frame);
    box.appendChild(side);
  }
  function show() {
    var day = londonDay(new Date());
    if (!list || day === shown) return;
    shown = day;
    draw(pick(day, list.length), 0);
  }

  fetch("pictures.json?v=20261225d")
    .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(function (d) { list = d.pictures; show(); })
    .catch(sorry);
  setInterval(show, 5 * 60 * 1000); // for a page left open past midnight
})(typeof window === "undefined" ? globalThis : window);
