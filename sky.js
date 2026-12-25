// =============================================================================
// sky.js — the hub's "Tonight's sky" over London: sunset, the Moon, which
// planets are up, and when the Space Station next goes over. Everything is
// worked out here from standard formulae (Paul Schlyter's "How to compute
// planetary positions", good to a small fraction of a degree); nothing is looked
// up except the Station's orbit (iss.json, from scripts/fetch_iss.py, because it
// drifts from day to day) and the cloud forecast. scripts/test_sky.mjs checks
// the sums against the US Naval Observatory and NASA.
//
// Times are epoch milliseconds throughout. Angles are degrees.
// =============================================================================
(function (root) {
  "use strict";
  var LAT = 51.5074, LON = -0.1278; // central London
  var MIN = 6e4, HOUR = 36e5, DAY = 864e5, R = Math.PI / 180;
  var sin = function (x) { return Math.sin(x * R); }, cos = function (x) { return Math.cos(x * R); };
  var atan2 = function (y, x) { return Math.atan2(y, x) / R; };
  var mod = function (x) { return ((x % 360) + 360) % 360; };
  var days = function (ms) { return ms / DAY + 2440587.5 - 2451543.5; }; // Schlyter's day number
  var gmst = function (ms) { return mod(280.46061837 + 360.98564736629 * (ms / DAY + 2440587.5 - 2451545)); };

  // ---- Where things are ----------------------------------------------------
  // [N, i, w, a, e, M], each with its change per day.
  var ORBITS = {
    Mercury: [[48.3313, 3.24587e-5], [7.0047, 5e-8], [29.1241, 1.01444e-5], [0.387098, 0], [0.205635, 5.59e-10], [168.6562, 4.0923344368]],
    Venus: [[76.6799, 2.4659e-5], [3.3946, 2.75e-8], [54.891, 1.38374e-5], [0.72333, 0], [0.006773, -1.302e-9], [48.0052, 1.6021302244]],
    Mars: [[49.5574, 2.11081e-5], [1.8497, -1.78e-8], [286.5016, 2.92961e-5], [1.523688, 0], [0.093405, 2.516e-9], [18.6021, 0.5240207766]],
    Jupiter: [[100.4542, 2.76854e-5], [1.303, -1.557e-7], [273.8777, 1.64505e-5], [5.20256, 0], [0.048498, 4.469e-9], [19.895, 0.0830853001]],
    Saturn: [[113.6634, 2.3898e-5], [2.4886, -1.081e-7], [339.3939, 2.97661e-5], [9.55475, 0], [0.055546, -9.499e-9], [316.967, 0.0334442282]],
    Moon: [[125.1228, -0.0529538083], [5.1454, 0], [318.0634, 0.1643573223], [60.2666, 0], [0.0549, 0], [115.3654, 13.0649929509]]
  };
  var PLANETS = ["Mercury", "Venus", "Mars", "Jupiter", "Saturn"];

  /** Position along an ellipse: [true anomaly, distance]. */
  function ellipse(a, e, M) {
    var E = M + e / R * sin(M) * (1 + e * cos(M));
    for (var k = 0; k < 6; k++) E -= (E - e / R * sin(E) - M) / (1 - e * cos(E));
    var x = a * (cos(E) - e), y = a * Math.sqrt(1 - e * e) * sin(E);
    return [atan2(y, x), Math.hypot(x, y)];
  }
  function sunAt(d) {
    var w = 282.9404 + 4.70935e-5 * d, M = mod(356.047 + 0.9856002585 * d);
    var p = ellipse(1, 0.016709 - 1.151e-9 * d, M);
    return { lon: mod(p[0] + w), r: p[1], M: M, L: mod(M + w) };
  }
  /** Ecliptic position: { lon, lat, r }, seen from the Sun (the Moon: from the Earth). */
  function orbit(name, d) {
    var o = ORBITS[name].map(function (x) { return x[0] + x[1] * d; });
    var N = o[0], i = o[1], w = o[2], M = mod(o[5]), p = ellipse(o[3], o[4], M), u = p[0] + w, r = p[1];
    var x = cos(N) * cos(u) - sin(N) * sin(u) * cos(i), y = sin(N) * cos(u) + cos(N) * sin(u) * cos(i), z = sin(u) * sin(i);
    var lon = atan2(y, x), lat = Math.asin(z) / R;
    if (name === "Moon") {
      var s = sunAt(d), D = N + w + M - s.L, F = w + M;
      lon += -1.274 * sin(M - 2 * D) + 0.658 * sin(2 * D) - 0.186 * sin(s.M) - 0.059 * sin(2 * M - 2 * D) - 0.057 * sin(M - 2 * D + s.M) +
        0.053 * sin(M + 2 * D) + 0.046 * sin(2 * D - s.M) + 0.041 * sin(M - s.M) - 0.035 * sin(D) - 0.031 * sin(M + s.M) -
        0.015 * sin(2 * F - 2 * D) + 0.011 * sin(M - 4 * D);
      lat += -0.173 * sin(F - 2 * D) - 0.055 * sin(M - F - 2 * D) - 0.046 * sin(M + F - 2 * D) + 0.033 * sin(F + 2 * D) + 0.017 * sin(2 * M + F);
      r += -0.58 * cos(M - 2 * D) - 0.46 * cos(2 * D);
    }
    if (name === "Jupiter" || name === "Saturn") {
      var J = 19.895 + 0.0830853001 * d, S = 316.967 + 0.0334442282 * d;
      if (name === "Jupiter") {
        lon += -0.332 * sin(2 * J - 5 * S - 67.6) - 0.056 * sin(2 * J - 2 * S + 21) + 0.042 * sin(3 * J - 5 * S + 21) -
          0.036 * sin(J - 2 * S) + 0.022 * cos(J - S) + 0.023 * sin(2 * J - 3 * S + 52) - 0.016 * sin(J - 5 * S - 69);
      } else {
        lon += 0.812 * sin(2 * J - 5 * S - 67.6) - 0.229 * cos(2 * J - 4 * S - 2) + 0.119 * sin(J - 2 * S - 3) +
          0.046 * sin(2 * J - 6 * S - 69) + 0.014 * sin(J - 3 * S + 32);
        lat += -0.02 * cos(2 * J - 4 * S - 2) + 0.018 * sin(2 * J - 6 * S - 49);
      }
    }
    return { lon: mod(lon), lat: lat, r: r };
  }
  /** Where "Sun", "Moon" or a planet stands from London: { alt, az }, az from north through east. */
  function look(name, ms) {
    var d = days(ms), s = sunAt(d), x, y, z;
    if (name === "Sun") { x = s.r * cos(s.lon); y = s.r * sin(s.lon); z = 0; }
    else {
      var o = orbit(name, d);
      x = o.r * cos(o.lon) * cos(o.lat); y = o.r * sin(o.lon) * cos(o.lat); z = o.r * sin(o.lat);
      if (name !== "Moon") { x += s.r * cos(s.lon); y += s.r * sin(s.lon); }
    }
    var ecl = 23.4393 - 3.563e-7 * d, ye = y * cos(ecl) - z * sin(ecl), ze = y * sin(ecl) + z * cos(ecl);
    var ra = atan2(ye, x), dec = atan2(ze, Math.hypot(x, ye)), H = gmst(ms) + LON - ra;
    var alt = Math.asin(sin(LAT) * sin(dec) + cos(LAT) * cos(dec) * cos(H)) / R;
    var az = mod(180 + atan2(sin(H), cos(H) * sin(LAT) - Math.tan(dec * R) * cos(LAT)));
    // The Moon is near enough that standing in London, not at the Earth's centre, matters.
    if (name === "Moon") alt -= Math.asin(cos(alt) / Math.hypot(x, y, z)) / R;
    return { alt: alt, az: az };
  }

  // ---- When things happen --------------------------------------------------
  var HORIZON = -0.833; // the top edge, allowing for the air bending the light
  /** First time after `from` that f goes up (dir 1) or down (-1) through zero, or null. */
  function crossing(f, from, to, dir, step) {
    var a = f(from);
    for (var t = from; t < to; t += step) {
      var b = f(t + step);
      if (dir > 0 ? a < 0 && b >= 0 : a >= 0 && b < 0) {
        var lo = t, hi = t + step;
        while (hi - lo > 1000) { var m = (lo + hi) / 2; if ((f(m) >= 0) === (dir > 0)) hi = m; else lo = m; }
        return hi;
      }
      a = b;
    }
    return null;
  }
  var above = function (name, h) { return function (t) { return look(name, t).alt - h; }; };

  /** The night to show: the one we are in, or else the one coming. */
  function night(now) {
    var rise = crossing(above("Sun", HORIZON), now, now + 1.1 * DAY, 1, 10 * MIN);
    var set = crossing(above("Sun", HORIZON), rise - 20 * HOUR, rise, -1, 10 * MIN);
    return { sunset: set, sunrise: rise, dark: crossing(above("Sun", -12), set, rise, -1, 10 * MIN), light: crossing(above("Sun", -12), rise - 12 * HOUR, rise, 1, 10 * MIN) };
  }

  var elong = function (ms) { var d = days(ms); return mod(orbit("Moon", d).lon - sunAt(d).lon); };
  function moon(n) {
    var mid = (n.sunset + n.sunrise) / 2, e = elong(mid), PRINCIPAL = [[0, "New moon"], [90, "First quarter"], [180, "Full moon"], [270, "Last quarter"], [360, "New moon"]];
    var name = e < 90 ? "Waxing crescent" : e < 180 ? "Waxing gibbous" : e < 270 ? "Waning gibbous" : "Waning crescent";
    PRINCIPAL.forEach(function (p) { if (Math.abs(e - p[0]) < 6.2) name = p[1]; }); // within half a day of it
    var until = function (deg) { return crossing(function (t) { return ((elong(t) - deg + 540) % 360) - 180; }, mid, mid + 31 * DAY, 1, 6 * HOUR); };
    return {
      elong: e, lit: (1 - cos(e)) / 2, name: name, up: look("Moon", n.sunset).alt > HORIZON,
      rise: crossing(above("Moon", HORIZON), n.sunset, n.sunrise, 1, 10 * MIN),
      set: crossing(above("Moon", HORIZON), n.sunset, n.sunrise, -1, 10 * MIN),
      full: until(180), fresh: until(0)
    };
  }

  /** Planets worth looking for: well clear of the rooftops while the sky is dark enough. */
  function planets(n) {
    return PLANETS.map(function (p) {
      var floor = p === "Mercury" ? 6 : 10, from = null, to = null, best = null;
      for (var t = n.sunset; t <= n.sunrise; t += 5 * MIN) {
        if (look("Sun", t).alt > -6) continue;
        var h = look(p, t);
        if (h.alt < floor) continue;
        if (from === null) from = t;
        to = t;
        if (!best || h.alt > best.alt) best = { t: t, alt: h.alt, az: h.az };
      }
      if (from === null || to - from < 20 * MIN) return null;
      return { name: p, from: from, to: to, best: best,
        dusk: look("Sun", from - 5 * MIN).alt > -6, dawn: look("Sun", to + 5 * MIN).alt > -6 };
    }).filter(Boolean);
  }

  // ---- The Space Station ---------------------------------------------------
  // A mean orbit carried forward, with the Earth's bulge turning it and the thin
  // air slowing it: within a few seconds over the days we use it for.
  var RE = 6378.137, MU = 398600.4418, J2 = 1.08262668e-3;
  function readOrbit(l1, l2) {
    var yy = Number(l1.slice(18, 20)), n = Number(l2.slice(52, 63)), inc = Number(l2.slice(8, 16)), e = Number("0." + l2.slice(26, 33).trim());
    var rad = n * 2 * Math.PI / 86400, a1 = Math.cbrt(MU / (rad * rad)), c = cos(inc);
    var k = 0.75 * J2 * (3 * c * c - 1) / Math.pow(1 - e * e, 1.5), d1 = k * Math.pow(RE / a1, 2);
    var a0 = a1 * (1 - d1 / 3 - d1 * d1 - 134 / 81 * d1 * d1 * d1), a = a0 / (1 - k * Math.pow(RE / a0, 2));
    var turn = J2 * Math.pow(RE / (a * (1 - e * e)), 2) * n * 360; // degrees a day
    return {
      epoch: Date.UTC(2000 + yy, 0, 1) + (Number(l1.slice(20, 32)) - 1) * DAY,
      n: n, slow: Number(l1.slice(33, 43)), inc: inc, e: e, a: a, node: Number(l2.slice(17, 25)), peri: Number(l2.slice(34, 42)), M: Number(l2.slice(43, 51)),
      nodeRate: -1.5 * turn * c, periRate: 0.75 * turn * (5 * c * c - 1)
    };
  }
  function station(o, ms) {
    var d = (ms - o.epoch) / DAY, p = ellipse(o.a, o.e, mod(o.M + 360 * (o.n * d + o.slow * d * d)));
    var u = p[0] + o.peri + o.periRate * d, N = o.node + o.nodeRate * d, r = p[1];
    return [r * (cos(N) * cos(u) - sin(N) * sin(u) * cos(o.inc)), r * (sin(N) * cos(u) + cos(N) * sin(u) * cos(o.inc)), r * sin(u) * sin(o.inc)];
  }
  /** Height and direction from London, and whether sunlight is on it. */
  function lookStation(o, ms) {
    var p = station(o, ms), th = gmst(ms) + LON, f = 1 / 298.257, C = 1 / Math.sqrt(1 - (2 * f - f * f) * sin(LAT) * sin(LAT));
    var q = [p[0] - RE * C * cos(LAT) * cos(th), p[1] - RE * C * cos(LAT) * sin(th), p[2] - RE * C * (1 - f) * (1 - f) * sin(LAT)];
    var south = sin(LAT) * cos(th) * q[0] + sin(LAT) * sin(th) * q[1] - cos(LAT) * q[2], east = -sin(th) * q[0] + cos(th) * q[1];
    var up = cos(LAT) * cos(th) * q[0] + cos(LAT) * sin(th) * q[1] + sin(LAT) * q[2];
    var d = days(ms), l = sunAt(d).lon, ecl = 23.4393 - 3.563e-7 * d, s = [cos(l), sin(l) * cos(ecl), sin(l) * sin(ecl)];
    var along = p[0] * s[0] + p[1] * s[1] + p[2] * s[2], off = Math.sqrt(Math.max(0, p[0] * p[0] + p[1] * p[1] + p[2] * p[2] - along * along));
    return { alt: atan2(up, Math.hypot(south, east)), az: mod(atan2(east, -south)), lit: along > 0 || off > RE };
  }
  /** The next good pass within `ahead` days: up, sunlit, and the sky dark. */
  function nextPass(o, now, ahead) {
    var seen = function (t) { var h = lookStation(o, t); return h.alt >= 10 && h.lit && look("Sun", t).alt < -6 ? h : null; };
    for (var t = now; t < now + ahead * DAY; t += 30000) {
      if (lookStation(o, t).alt < 10 || !seen(t)) continue;
      var a = t;
      while (a > now && seen(a - 5000)) a -= 5000;
      // From the very start: coming out of the Earth's shadow it can be at its highest straight away.
      var z = a, top = seen(a), first = top.alt;
      for (var h = top; h; h = seen(z + 5000)) { if (h.alt > top.alt) top = h; z += 5000; }
      if (top.alt >= 20 && z - a >= 60000) {
        return { from: a, to: z, top: top.alt, first: first, start: lookStation(o, a).az, end: lookStation(o, z).az, fades: !lookStation(o, z + 10000).lit };
      }
      t = z + 10 * MIN;
    }
    return null;
  }

  var compass = function (az) { return ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"][Math.round(az / 45) % 8]; };
  var height = function (alt) { return alt < 20 ? "low" : alt < 35 ? "a third of the way up" : alt < 55 ? "halfway up" : alt < 75 ? "high" : "almost overhead"; };

  root.HubSky = { look: look, night: night, moon: moon, planets: planets, readOrbit: readOrbit, station: station, gmst: gmst, nextPass: nextPass, compass: compass, height: height };
  if (!root.document) return; // the tests only want the sums

  // ---- The window ----------------------------------------------------------
  var box = document.getElementById("sky");
  if (!box) return;
  var orbitNow = null, orbitKnown = false, cloud = null;

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text) n.textContent = text;
    return n;
  }
  var fmt = function (o) { o.timeZone = "Europe/London"; var f = new Intl.DateTimeFormat("en-GB", o); return function (t) { return f.format(t); }; };
  // Clocks drop the seconds; round to the nearest minute instead.
  var hhmm = fmt({ hour: "2-digit", minute: "2-digit", hour12: false }), clock = function (t) { return hhmm(Math.round(t / MIN) * MIN); }, date = fmt({ day: "numeric", month: "long" }), dayKey = fmt({ dateStyle: "short" }), weekday = fmt({ weekday: "long" });
  var near = function (t) { return clock(Math.round(t / (5 * MIN)) * 5 * MIN); }; // "about", so to five minutes

  /** The Moon as it looks from Britain: lit on the right while it grows. */
  function moonPicture(e) {
    var r = 26, bulge = r * cos(e), growing = e < 180, NS = "http://www.w3.org/2000/svg";
    var svg = document.createElementNS(NS, "svg"), dark = document.createElementNS(NS, "circle"), lit = document.createElementNS(NS, "path");
    svg.setAttribute("viewBox", "-28 -28 56 56"); svg.setAttribute("class", "sky-moon"); svg.setAttribute("aria-hidden", "true");
    dark.setAttribute("r", r); dark.setAttribute("class", "sky-moon-dark");
    lit.setAttribute("class", "sky-moon-lit");
    // Down the bright edge, then back up the line between light and dark.
    lit.setAttribute("d", "M0 " + -r + "A" + r + " " + r + " 0 0 " + (growing ? 1 : 0) + " 0 " + r +
      "A" + Math.abs(bulge) + " " + r + " 0 0 " + ((bulge > 0) === growing ? 0 : 1) + " 0 " + -r + "Z");
    svg.append(dark, lit);
    return svg;
  }
  function cloudWords(n, now) {
    if (!cloud) return "";
    var from = Math.max(now, n.sunset), sum = 0, count = 0;
    cloud.time.forEach(function (t, i) {
      if (t * 1000 >= from - HOUR / 2 && t * 1000 <= Math.min(from + 5 * HOUR, n.sunrise) && cloud.cloud_cover[i] !== null) { sum += cloud.cloud_cover[i]; count++; }
    });
    if (!count) return "";
    var c = sum / count, when = from > n.sunset + 6 * HOUR ? "for the next few hours" : "this evening";
    return (c < 25 ? "✨ Clear skies " : c < 60 ? "🌤 Some cloud, with gaps, " : c < 85 ? "🌥 Mostly cloudy " : "☁️ Clouded over ") + when + ".";
  }
  function row(icon, name, text) {
    var li = el("li"), words = el("div");
    words.append(el("b", "", name), el("span", "", text));
    li.append(el("span", "sky-ico", icon), words);
    li.firstChild.setAttribute("aria-hidden", "true");
    return li;
  }
  function draw() {
    var now = Date.now(), n = night(now), m = moon(n), up = planets(n), list = el("ul", "sky-list");
    box.textContent = "";
    var verdict = cloudWords(n, now);
    if (verdict) box.append(el("p", "sky-verdict", verdict));
    box.append(el("p", "sky-sun", "Sunset " + clock(n.sunset) + (n.dark ? " · dark by " + near(n.dark) : "") + " · sunrise " + clock(n.sunrise)));

    var mo = el("div", "sky-moonrow"), words = el("div"), what = [];
    if (m.up) what.push("already up at sunset"); else if (m.rise) what.push("rises " + clock(m.rise));
    if (m.set) what.push("sets " + clock(m.set));
    var next = m.full < m.fresh ? "Full moon " + date(m.full) : "New moon " + date(m.fresh);
    words.append(el("b", "", m.name), el("span", "", Math.round(m.lit * 100) + "% lit" + (what.length ? ", " + what.join(", ") : ", not up tonight") + "."), el("span", "muted", "Next: " + next + "."));
    mo.append(moonPicture(m.elong), words);
    box.append(mo);

    var ICON = { Mercury: "☿", Venus: "♀", Mars: "♂", Jupiter: "♃", Saturn: "♄" };
    up.forEach(function (p) {
      var span = p.dusk && p.dawn ? "All night" : p.dusk ? "From dusk until " + near(p.to) : p.dawn ? "From " + near(p.from) + " until dawn" : near(p.from) + " to " + near(p.to);
      list.append(row(ICON[p.name] + "\uFE0E", p.name, span + ". Best about " + near(p.best.t) + ", " + height(p.best.alt) + " in the " + compass(p.best.az) + "."));
    });
    if (!up.length) list.append(row("🪐", "Planets", "None well placed tonight."));

    if (orbitKnown) {
      var fresh = orbitNow && now - orbitNow.epoch < 5 * DAY, pass = fresh && nextPass(orbitNow, now, 5), text;
      if (pass) {
        var today = dayKey(pass.from) === dayKey(now), soon = dayKey(pass.from) === dayKey(now + DAY);
        text = (today ? "Today" : soon ? "Tomorrow" : weekday(pass.from)) + " at " + clock(pass.from) + ", for " + Math.max(1, Math.round((pass.to - pass.from) / MIN)) + " min. " + (pass.top - pass.first < 8
          ? "It appears " + height(pass.first) + " in the " + compass(pass.start) + " and sinks towards the " + compass(pass.end)
          : "Look " + compass(pass.start) + "; it crosses to the " + compass(pass.end) + ", " + height(pass.top) + " at best") + (pass.fades ? ", then fades out" : "") + ".";
      } else text = fresh ? "No good view over London in the next five days." : "Pass times aren't available just now.";
      list.append(row("🛰", "Space Station", text));
    }
    box.append(list, el("p", "sky-note", "For London. The planets look like bright stars that don't twinkle; the Space Station is a steady bright light, moving."));
  }
  function getCloud() {
    fetch("https://api.open-meteo.com/v1/forecast?latitude=51.51&longitude=-0.13&hourly=cloud_cover&timeformat=unixtime&forecast_days=3")
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (d) { cloud = d.hourly; draw(); }).catch(function () { /* the sky still shows without it */ });
  }
  draw();
  getCloud();
  fetch("iss.json?t=" + Date.now())
    .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(function (d) { orbitNow = readOrbit(d.line1, d.line2); }).catch(function () { /* said in the window */ })
    .then(function () { orbitKnown = true; draw(); });
  setInterval(draw, 10 * MIN);
  setInterval(getCloud, HOUR);
})(typeof window === "undefined" ? globalThis : window);
