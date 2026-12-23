// hub.js — fills the hub's news windows from news.json (written by
// scripts/fetch_news.py via the news.yml Action). Plain DOM, no dependencies.
(function () {
  "use strict";

  // Words that move the Doom Desk's needle, and the verdict for each band.
  var DOOM_WORDS = /\b(risk|extinction|existential|doom|catastroph\w*|superintelligen\w*|misalign\w*|takeover|bubble|collapse|unemployment|layoffs?|jobs?|deceptive|scheming|loss of control|arms race|p\(doom\))\b/gi;
  var VERDICTS = [
    [0.15, "Mild concern. Someone has probably written a strongly worded blog post."],
    [0.35, "Elevated. Several people on LessWrong have stopped sleeping."],
    [0.6, "High. Tea is being drunk nervously in Berkeley."],
    [1.01, "Severe. The paperclips are on order."]
  ];

  // The news windows: each is a key in news.json and a <ul id="news-KEY"> in
  // hub.html. The Doom Desk shows headlines only; the rest add a line of summary.
  var WINDOWS = ["art", "music", "film", "theatre", "food", "well", "travel", "garden", "doom"];

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text) n.textContent = text;
    return n;
  }

  function ago(iso) {
    if (!iso) return "";
    var mins = Math.max(0, Math.round((Date.now() - new Date(iso)) / 60000));
    if (mins < 60) return mins + "m ago";
    if (mins < 2880) return Math.round(mins / 60) + "h ago";
    return Math.round(mins / 1440) + "d ago";
  }

  function render(id, items, withBlurb) {
    var ul = document.getElementById(id);
    if (!ul) return;
    ul.textContent = "";
    if (!items || !items.length) { ul.appendChild(el("li", "muted", "Nothing to show right now.")); return; }
    items.forEach(function (it) {
      var li = el("li");
      var a = el("a", null, it.title);
      a.href = it.url; a.target = "_blank"; a.rel = "noopener";
      li.appendChild(a);
      li.appendChild(el("span", "meta", it.source + (it.date ? " · " + ago(it.date) : "")));
      if (withBlurb && it.summary) li.appendChild(el("span", "blurb", it.summary));
      ul.appendChild(li);
    });
  }

  // The meter reads the newest dozen Doom Desk stories (news.json's doom_sample),
  // not just the few shown; the shown ones stand in if the sample is missing.
  function doom(items, sample) {
    var texts = sample && sample.length ? sample
      : (items || []).map(function (i) { return i.title + " " + i.summary; });
    var hits = (texts.join(" ").match(DOOM_WORDS) || []).length;
    var score = Math.min(1, hits / Math.max(1, texts.length * 2.5));
    document.getElementById("doom-fill").style.width = Math.round(score * 100) + "%";
    var verdict = VERDICTS.filter(function (v) { return score < v[0]; })[0][1];
    document.getElementById("doom-read").textContent =
      "Doom-o-meter: " + Math.round(score * 100) + "%. " + verdict;
  }

  fetch("news.json?t=" + Date.now())
    .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(function (d) {
      var w = d.windows || {};
      WINDOWS.forEach(function (k) { render("news-" + k, w[k], k !== "doom"); });
      doom(w.doom, d.doom_sample);
      document.getElementById("hub-updated").textContent = "News updated " + ago(d.updated);
    })
    .catch(function () {
      document.getElementById("hub-updated").textContent = "Couldn't load the news just now.";
      WINDOWS.forEach(function (k) { render("news-" + k, [], false); });
    });

  // ---- London now: weather (Open-Meteo) and Tube status (TfL), both keyless --
  function wxIcon(c) {
    if (c === 0) return "\u2600\uFE0F";
    if (c <= 2) return "\uD83C\uDF24\uFE0F";
    if (c === 3) return "\u2601\uFE0F";
    if (c === 45 || c === 48) return "\uD83C\uDF2B\uFE0F";
    if (c >= 51 && c <= 57) return "\uD83C\uDF26\uFE0F";
    if ((c >= 61 && c <= 67) || (c >= 80 && c <= 82)) return "\uD83C\uDF27\uFE0F";
    if ((c >= 71 && c <= 77) || c === 85 || c === 86) return "\uD83C\uDF28\uFE0F";
    return "\u26C8\uFE0F";
  }

  function showWeather() {
    var host = document.getElementById("weather");
    fetch("https://api.open-meteo.com/v1/forecast?latitude=51.51&longitude=-0.13" +
      "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max" +
      "&timezone=Europe%2FLondon&forecast_days=3")
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (d) {
        host.textContent = "";
        d.daily.time.forEach(function (t, i) {
          var day = el("div", "day");
          var name = i === 0 ? "Today" : new Date(t + "T12:00").toLocaleDateString("en-GB", { weekday: "short" });
          day.appendChild(el("div", "d", name));
          day.appendChild(el("div", "ico", wxIcon(d.daily.weather_code[i])));
          day.appendChild(el("div", "t", Math.round(d.daily.temperature_2m_max[i]) + "\u00B0 / " + Math.round(d.daily.temperature_2m_min[i]) + "\u00B0"));
          day.appendChild(el("div", "d", d.daily.precipitation_probability_max[i] + "% rain"));
          host.appendChild(day);
        });
      })
      .catch(function () { host.textContent = ""; host.appendChild(el("p", "muted", "Weather unavailable.")); });
  }

  function showTube() {
    var host = document.getElementById("tube");
    fetch("https://api.tfl.gov.uk/Line/Mode/tube,elizabeth-line/Status")
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (lines) {
        var bad = lines.filter(function (l) { return l.lineStatuses[0].statusSeverity !== 10; });
        host.textContent = "";
        if (!bad.length) { host.appendChild(el("p", "tube-ok", "Good service on all lines.")); return; }
        bad.forEach(function (l) {
          var row = el("div", "tube-line");
          row.appendChild(el("span", null, l.name));
          row.appendChild(el("span", "st", l.lineStatuses[0].statusSeverityDescription));
          host.appendChild(row);
        });
        host.appendChild(el("p", "tube-note", "All other lines: good service."));
      })
      .catch(function () { host.textContent = ""; host.appendChild(el("p", "muted", "Tube status unavailable.")); });
  }

  showWeather();
  showTube();
  setInterval(showTube, 5 * 60 * 1000);

  // ---- Recipe of the day (recipe.json, from scripts/fetch_recipe.py) --------
  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text);
    }
    // Older browsers, and pages not served over https.
    return new Promise(function (resolve, reject) {
      var ta = document.createElement("textarea");
      ta.value = text; ta.setAttribute("readonly", "");
      ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy") ? resolve() : reject(new Error("copy refused")); }
      catch (e) { reject(e); }
      document.body.removeChild(ta);
    });
  }

  function recipe(r) {
    var box = document.getElementById("recipe");
    if (!box) return;
    box.textContent = "";
    if (!r || !r.name || !r.ingredients || !r.ingredients.length) {
      box.appendChild(el("p", "muted", "No recipe today. Try again later."));
      return;
    }
    var meta = document.getElementById("recipe-meta");
    if (meta) meta.textContent = r.category || "";

    var link = function (cls, text) {
      var a = el("a", cls, text);
      a.href = r.url; a.target = "_blank"; a.rel = "noopener";
      return a;
    };
    if (r.image) {
      var pic = link("recipe-pic");
      var img = document.createElement("img");
      img.src = r.image; img.alt = r.name; img.loading = "lazy";
      img.onerror = function () { pic.remove(); };
      pic.appendChild(img);
      box.appendChild(pic);
    }
    box.appendChild(el("h3", "recipe-name")).appendChild(link(null, r.name));

    var head = el("div", "recipe-row");
    head.appendChild(el("h4", "sub", "Ingredients"));
    var said = el("span", "recipe-said");
    said.setAttribute("aria-live", "polite");
    var list = r.ingredients.map(function (x) { return "- " + x; }).join("\n");
    var steps = r.outline && r.outline.length ? r.outline : null;
    // "Copy recipe" is the list plus our own short method and the way back to
    // his page. His method is never copied: it isn't on this page at all.
    var whole = r.name + "\n\nIngredients\n" + list +
      (steps ? "\n\nMethod in brief (our summary)\n" + steps.map(function (x, i) { return (i + 1) + ". " + x; }).join("\n") : "") +
      "\n\nFull method: " + r.url;
    var copier = function (label, cls, text) {
      var btn = el("button", cls, label);
      btn.type = "button";
      btn.addEventListener("click", function () {
        copyText(text).then(
          function () { said.textContent = "Copied"; btn.textContent = "✓ Copied"; },
          function () { said.textContent = "Couldn't copy. Press and hold the list instead."; }
        ).then(function () { setTimeout(function () { btn.textContent = label; said.textContent = ""; }, 2500); });
      });
      return btn;
    };
    var btns = el("div", "recipe-btns");
    btns.appendChild(copier("Copy list", "recipe-copy", r.name + "\n" + list));
    btns.appendChild(copier("Copy recipe", "recipe-copy recipe-copy-all", whole));
    head.appendChild(btns);
    box.appendChild(head);
    box.appendChild(said);
    var ul = el("ul", "recipe-ings");
    r.ingredients.forEach(function (x) { ul.appendChild(el("li", null, x)); });
    box.appendChild(ul);

    if (r.outline && r.outline.length) {
      box.appendChild(el("h4", "sub", "Method in brief"));
      var ol = el("ol", "recipe-steps");
      r.outline.forEach(function (x) { ol.appendChild(el("li", null, x)); });
      box.appendChild(ol);
      box.appendChild(el("p", "recipe-note", "Our own short summary. The full method, in his words, is on his site."));
    }
    box.appendChild(link("recipe-go", (r.outline && r.outline.length ? "Full method" : "Cook it: the method") + " on " + (r.source || "his site") + " →"));
    box.appendChild(el("p", "recipe-note", "Recipe by Ottolenghi. A new one each day."));
  }

  fetch("recipe.json?t=" + Date.now())
    .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(recipe)
    .catch(function () { recipe(null); });

  // ---- Shares to think about (share.json, from scripts/fetch_shares.py) -----
  // London prices arrive in pence; show pounds, which is how people think.
  function money(v, cur) {
    if (v == null) return "";
    var pence = cur === "GBp" || cur === "GBX";
    var n = pence ? v / 100 : v;
    var sym = pence || cur === "GBP" ? "£" : cur === "USD" ? "$" : cur === "EUR" ? "€" : "";
    return sym + n.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + (sym ? "" : " " + cur);
  }

  // "▲ 12.3% in a year": the arrow and the word carry the direction, not colour alone.
  function change(pct, label) {
    var s = el("span", "share-chg");
    if (Math.abs(pct) < 0.05) { s.textContent = "no change " + label; return s; }
    var up = pct >= 0;
    s.appendChild(el("span", up ? "up" : "down", up ? "▲" : "▼"));
    s.appendChild(document.createTextNode(" " + (up ? "up " : "down ") + Math.abs(pct).toFixed(1) + "% " + label));
    return s;
  }

  function monthYear(iso) {
    return new Date(iso + "T12:00").toLocaleDateString("en-GB", { month: "short", year: "numeric" });
  }
  function dayMonth(iso) {
    return new Date(iso + "T12:00").toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  }

  // The five-year line. Move a finger or the mouse along it to read any month.
  function spark(points, cur) {
    var SVG = "http://www.w3.org/2000/svg", W = 300, H = 64, PAD = 5;
    var vals = points.map(function (p) { return p[1]; });
    var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals), span = hi - lo || 1;
    var x = function (i) { return (i / (points.length - 1)) * W; };
    var y = function (v) { return PAD + (1 - (v - lo) / span) * (H - 2 * PAD); };
    var first = points[0], last = points[points.length - 1];
    var resting = monthYear(first[0]) + " " + money(first[1], cur) + " → now " + money(last[1], cur);

    var wrap = el("div", "share-spark");
    var svg = document.createElementNS(SVG, "svg");
    svg.setAttribute("viewBox", "0 0 " + W + " " + H);
    svg.setAttribute("preserveAspectRatio", "none");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "Share price over five years: " + resting);
    var line = document.createElementNS(SVG, "polyline");
    line.setAttribute("points", points.map(function (p, i) { return x(i).toFixed(1) + "," + y(p[1]).toFixed(1); }).join(" "));
    svg.appendChild(line);
    wrap.appendChild(svg);
    var rule = el("span", "share-rule"), dot = el("span", "share-dot");
    wrap.appendChild(rule); wrap.appendChild(dot);

    var read = el("p", "share-read", resting);
    var show = function (i) {
      var left = (x(i) / W * 100) + "%";
      rule.style.left = left; dot.style.left = left;
      dot.style.top = (y(points[i][1]) / H * 100) + "%";
      wrap.classList.add("on");
      read.textContent = monthYear(points[i][0]) + ": " + money(points[i][1], cur);
    };
    wrap.addEventListener("pointermove", function (e) {
      var box = wrap.getBoundingClientRect();
      var f = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width));
      show(Math.round(f * (points.length - 1)));
    });
    var rest = function () { wrap.classList.remove("on"); read.textContent = resting; };
    wrap.addEventListener("pointerleave", rest);
    wrap.addEventListener("pointercancel", rest);

    var frag = document.createDocumentFragment();
    frag.appendChild(wrap); frag.appendChild(read);
    return frag;
  }

  function reasons(title, cls, items) {
    var frag = document.createDocumentFragment();
    frag.appendChild(el("h4", "sub", title));
    var ul = el("ul", "share-why " + cls);
    (items || []).forEach(function (t) { ul.appendChild(el("li", null, t)); });
    frag.appendChild(ul);
    return frag;
  }

  function shareCard(p) {
    var card = el("article", "share");
    var head = el("h3", "share-name");
    head.appendChild(el("span", "share-mkt", p.market));
    var a = el("a", null, p.name);
    a.href = p.url; a.target = "_blank"; a.rel = "noopener";
    head.appendChild(a);
    card.appendChild(head);
    card.appendChild(el("p", "share-what", p.what));

    if (p.price != null) {
      var line = el("p", "share-price");
      line.appendChild(el("strong", null, money(p.price, p.currency)));
      if (p.change_1y != null) line.appendChild(change(p.change_1y, "in a year"));
      if (p.change_5y != null) line.appendChild(change(p.change_5y, "in five years"));
      card.appendChild(line);
      if (p.spark && p.spark.length > 2) card.appendChild(spark(p.spark, p.currency));
      if (p.low_52w != null && p.high_52w != null) {
        card.appendChild(el("p", "share-range", "This year's range: " + money(p.low_52w, p.currency) + " to " + money(p.high_52w, p.currency)));
      }
    } else {
      card.appendChild(el("p", "muted", "Price unavailable just now."));
    }

    card.appendChild(el("h4", "sub", "History"));
    card.appendChild(el("p", "share-story", p.story));
    card.appendChild(reasons("Why you might buy", "for", p.buy));
    card.appendChild(reasons("Why you might not", "against", p.dont));
    return card;
  }

  function shares(d) {
    var box = document.getElementById("shares");
    if (!box) return;
    box.textContent = "";
    if (!d || !d.picks || !d.picks.length) {
      box.appendChild(el("p", "muted", "No shares to show just now."));
      return;
    }
    var meta = document.getElementById("shares-meta");
    var since = d.picks[0].shown || d.week;
    if (meta && since) meta.textContent = "Since " + dayMonth(since);

    var pair = el("div", "share-pair");
    d.picks.forEach(function (p) { pair.appendChild(shareCard(p)); });
    box.appendChild(pair);

    var past = (d.past || []).filter(function (q) { return q.change != null; });
    if (past.length) {
      box.appendChild(el("h4", "sub", "Earlier pairs, and how they have done since"));
      var ul = el("ul", "share-past");
      past.forEach(function (q) {
        var li = el("li");
        li.appendChild(el("span", "share-mkt", q.market));
        li.appendChild(document.createTextNode(q.name + ", " + dayMonth(q.shown || q.week) + ": " +
          money(q.picked_price, q.currency) + " then, " + money(q.price, q.currency) + " now"));
        li.appendChild(change(q.change, ""));
        ul.appendChild(li);
      });
      box.appendChild(ul);
    }

    var asOf = d.picks.map(function (p) { return p.as_of; }).filter(Boolean).sort().pop();
    box.appendChild(el("p", "share-note",
      "Something to think about, not advice: do your own research, and shares can fall as well as rise. " +
      "A new pair every Monday, and whenever we sit down to a new session of bridge. Share prices only, before dividends" +
      (asOf ? ", as of " + dayMonth(asOf) : "") + ", from Yahoo Finance." +
      (d.written ? " The cases for and against were written in " + d.written + "." : "")));
  }

  // The pair moves on every Monday, and when a new night of bridge starts. The
  // robot that writes share.json runs only every three hours, so the page looks
  // at the scores sheet itself (shares-turn.js) and brings on the next pair at
  // once. If the sheet can't be read, share.json is shown as it is.
  var sharesShown = "";
  function loadShares() {
    var file = fetch("share.json?t=" + Date.now())
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); });
    var turn = Promise.all([import("./shares-turn.js?v=20261223b"), import("./config.js?v=20261223b")])
      .then(function (m) {
        return m[0].fetchLatestSession(m[1].CONFIG).then(function (latest) {
          return function (d) { return m[0].onShow(d, latest); };
        });
      })
      .catch(function () { return function (d) { return d; }; });
    Promise.all([file, turn])
      .then(function (got) {
        var d = got[1](got[0]);
        var sig = JSON.stringify(d);
        if (sig === sharesShown) return;   // nothing new: leave the window alone
        sharesShown = sig;
        shares(d);
      })
      .catch(function () { if (!sharesShown) shares(null); });
  }
  loadShares();
  setInterval(loadShares, 5 * 60 * 1000);

  // ---- How this site has grown (growth.json, from scripts/site_growth.py) ---
  // Lines of code against the calendar. The line is stepped, because the site
  // only grows on the days somebody changes it, and it starts from nought.
  function growthChart(points, today) {
    var SVG = "http://www.w3.org/2000/svg", W = 300, H = 110, PAD = 4;
    var ms = function (iso) { return new Date(iso + "T12:00").getTime(); };
    var t0 = ms(points[0][0]), t1 = Math.max(ms(today), ms(points[points.length - 1][0]));
    var top = Math.max.apply(null, points.map(function (p) { return p[1]; })) || 1;
    var x = function (t) { return ((t - t0) / (t1 - t0 || 1)) * W; };
    var y = function (v) { return PAD + (1 - v / top) * (H - 2 * PAD); };
    var last = points[points.length - 1];
    var resting = "Run a finger along the line to read any day.";

    var path = [];
    points.forEach(function (p, i) {
      var px = x(ms(p[0])).toFixed(1);
      if (i) path.push(px + "," + y(points[i - 1][1]).toFixed(1));   // along, then up
      path.push(px + "," + y(p[1]).toFixed(1));
    });
    path.push(W + "," + y(last[1]).toFixed(1));

    var wrap = el("div", "share-spark growth-chart");
    var svg = document.createElementNS(SVG, "svg");
    svg.setAttribute("viewBox", "0 0 " + W + " " + H);
    svg.setAttribute("preserveAspectRatio", "none");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "Lines of code over time: " + points[0][1].toLocaleString("en-GB") + " on " +
      dayMonth(points[0][0]) + ", " + last[1].toLocaleString("en-GB") + " now");
    var base = document.createElementNS(SVG, "line");
    base.setAttribute("class", "growth-base");
    base.setAttribute("x1", 0); base.setAttribute("x2", W);
    base.setAttribute("y1", y(0)); base.setAttribute("y2", y(0));
    svg.appendChild(base);
    var line = document.createElementNS(SVG, "polyline");
    line.setAttribute("points", path.join(" "));
    svg.appendChild(line);
    wrap.appendChild(svg);
    var rule = el("span", "share-rule"), dot = el("span", "share-dot");
    wrap.appendChild(rule); wrap.appendChild(dot);

    var read = el("p", "share-read", resting);
    wrap.addEventListener("pointermove", function (e) {
      var box = wrap.getBoundingClientRect();
      var f = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width));
      var t = t0 + f * (t1 - t0), at = points[0];
      points.forEach(function (p) { if (ms(p[0]) <= t) at = p; });   // the count as it stood that day
      var left = (f * 100) + "%";
      rule.style.left = left; dot.style.left = left;
      dot.style.top = (y(at[1]) / H * 100) + "%";
      wrap.classList.add("on");
      var d = new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
      read.textContent = d + ": " + at[1].toLocaleString("en-GB") + " lines";
    });
    var rest = function () { wrap.classList.remove("on"); read.textContent = resting; };
    wrap.addEventListener("pointerleave", rest);
    wrap.addEventListener("pointercancel", rest);

    var ends = el("p", "growth-ends");
    ends.appendChild(el("span", null, monthYear(points[0][0])));
    ends.appendChild(el("span", null, "today"));

    var frag = document.createDocumentFragment();
    frag.appendChild(wrap); frag.appendChild(ends); frag.appendChild(read);
    return frag;
  }

  function growth(d) {
    var box = document.getElementById("growth");
    if (!box) return;
    box.textContent = "";
    if (!d || !d.points || d.points.length < 2) {
      box.appendChild(el("p", "muted", "Nothing to show just now."));
      return;
    }
    var now = new Date();
    var today = now.getFullYear() + "-" + ("0" + (now.getMonth() + 1)).slice(-2) + "-" + ("0" + now.getDate()).slice(-2);
    var days = Math.max(1, Math.round((new Date(today + "T12:00") - new Date(d.started + "T12:00")) / 86400000));
    var meta = document.getElementById("growth-meta");
    if (meta) meta.textContent = "Since " + dayMonth(d.started);

    var hero = el("p", "growth-hero");
    hero.appendChild(el("strong", null, d.lines.toLocaleString("en-GB")));
    hero.appendChild(document.createTextNode(" lines of code"));
    box.appendChild(hero);
    box.appendChild(el("p", "growth-from", "Up from " + d.points[0][1].toLocaleString("en-GB") + " on day one."));
    box.appendChild(growthChart(d.points, today));

    var stats = el("dl", "growth-stats");
    [[d.pull_requests, "pull requests"], [d.changes, "changes"], [days, "days"]].forEach(function (s) {
      var cell = el("div");
      cell.appendChild(el("dt", null, s[1]));
      cell.appendChild(el("dd", null, Number(s[0]).toLocaleString("en-GB")));
      stats.appendChild(cell);
    });
    box.appendChild(stats);
    box.appendChild(el("p", "share-note",
      "Pages, styles, scripts and their tests. The data, the pictures and the news robot's refreshes are not counted. " +
      "A pull request is one finished piece of work; a change is one saved step."));
  }

  fetch("growth.json?t=" + Date.now())
    .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(growth)
    .catch(function () { growth(null); });
})();
