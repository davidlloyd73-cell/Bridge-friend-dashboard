// =============================================================================
// xmas.js — the Christmas makeover. Temporary: it switches itself off after
// Twelfth Night (the end of 5 January 2027), and from then on this file does
// nothing at all. To take it down for good, delete this file and the one
// <script src="xmas.js"> line in index.html, hub.html, race.html and go.html.
//
// Two things, both decoration only (nothing here reads or changes a score):
//   1. Fairy lights along the top of every section. Pure CSS on ::before and
//      ::after, so they survive the pages rewriting their own contents.
//   2. Sleighs rushing across the screen, Santa at the reins with his sack,
//      and now and then a Santa on foot hauling one along the bottom.
//      Clicks pass straight through them. A small button (bottom left) stops
//      and restarts them; the choice is remembered on this device.
//
// People who have asked their device for less motion get the lights, still,
// and no sleighs. Inside the hub's Bridge window only the lights show: the
// hub's own sleighs already fly over it.
//
// To look at it out of season, add ?xmas=1 to the address (?xmas=0 hides it).
// =============================================================================
(function () {
  var ENDS = new Date(2027, 0, 6);            // midnight after Twelfth Night
  var KEY = "bridge-xmas-sleighs";
  var force = /[?&]xmas=([01])/.exec(location.search);
  if (force ? force[1] === "0" : new Date() >= ENDS) return;

  var root = document.documentElement;
  root.classList.add("xmas");

  // --- Fairy lights ---------------------------------------------------------
  // A scalloped wire with a bulb at the bottom of each swag: red, gold, green,
  // blue. Two layers carry alternate bulbs and fade in opposite phase, which
  // reads as twinkling. :where() keeps the position rule weak, so the popped-up
  // bridge problem (position: fixed) still wins.
  var SECTIONS = ".panel, .win, .headline, .action";
  var wire = "radial-gradient(ellipse 12.5px 6px at 12px 1px, transparent 0 78%, #2f6b45 80% 97%, transparent 100%)";
  function bulb(x, colour) {
    return "radial-gradient(circle at " + x + "px 10px, " + colour + " 0 3.4px, transparent 4.4px)";
  }
  var css =
    "html.xmas :where(" + SECTIONS + "){position:relative}" +
    "html.xmas :is(" + SECTIONS + ")::before,html.xmas :is(" + SECTIONS + ")::after{" +
      "content:'';position:absolute;left:12px;right:12px;top:-3px;height:15px;pointer-events:none;" +
      "background-repeat:repeat-x;background-size:96px 15px,96px 15px,24px 15px;" +
      "filter:drop-shadow(0 0 3px rgba(255,232,160,.75));animation:xmas-twinkle 1.4s ease-in-out infinite alternate}" +
    "html.xmas :is(" + SECTIONS + ")::before{background-image:" + bulb(12, "#ff4b4b") + "," + bulb(60, "#35d07f") + "," + wire + "}" +
    "html.xmas :is(" + SECTIONS + ")::after{background-image:" + bulb(36, "#ffc93c") + "," + bulb(84, "#58a6ff") + "," + wire + ";animation-delay:-1.4s}" +
    "html.xmas .headline:empty::before,html.xmas .headline:empty::after{content:none}" +
    "@keyframes xmas-twinkle{from{opacity:1}to{opacity:.3}}" +
    ".xmas-sky{position:fixed;inset:0;overflow:hidden;pointer-events:none;z-index:800}" +
    ".xmas-flyer{position:absolute;left:0;top:0;will-change:transform}" +
    ".xmas-flyer svg{display:block;overflow:visible;animation:xmas-bob .7s ease-in-out infinite alternate}" +
    ".xmas-flyer.is-left svg{scale:-1 1}" +
    ".xmas-legs-a,.xmas-legs-b{transform-box:fill-box;transform-origin:50% 0;animation:xmas-gallop .32s ease-in-out infinite alternate}" +
    ".xmas-legs-b{animation-direction:alternate-reverse}" +
    "@keyframes xmas-bob{from{translate:0 -4px}to{translate:0 4px}}" +
    "@keyframes xmas-gallop{from{rotate:-16deg}to{rotate:16deg}}" +
    ".xmas-toggle{position:fixed;left:10px;bottom:10px;z-index:801;font:600 .8rem/1 system-ui,sans-serif;" +
      "padding:8px 12px;border-radius:999px;border:1px solid rgba(255,255,255,.35);cursor:pointer;" +
      "background:#a3201d;color:#fff;box-shadow:0 2px 8px rgba(0,0,0,.35);opacity:.9}" +
    ".xmas-toggle:hover,.xmas-toggle:focus-visible{opacity:1}" +
    ".xmas-toggle[aria-pressed='false']{background:#44505c}" +
    "@media (prefers-reduced-motion:reduce){html.xmas :is(" + SECTIONS + ")::before,html.xmas :is(" + SECTIONS + ")::after{animation:none}}" +
    "@media print{html.xmas :is(" + SECTIONS + ")::before,html.xmas :is(" + SECTIONS + ")::after,.xmas-sky,.xmas-toggle{display:none}}";
  var style = document.createElement("style");
  style.textContent = css;
  document.head.appendChild(style);

  // --- Sleighs --------------------------------------------------------------
  var framed = window.self !== window.top;
  var calm = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (framed || calm || !Element.prototype.animate) return;

  // One reindeer, drawn facing right around (0, 0) and moved into place.
  function deer(x, y, lead) {
    return '<g transform="translate(' + x + " " + y + ')">' +
      '<g class="xmas-legs-a" stroke="#7a5230" stroke-width="3" stroke-linecap="round"><path d="M10 50 L20 63 M-12 50 L-22 63"/></g>' +
      '<g class="xmas-legs-b" stroke="#6a4526" stroke-width="3" stroke-linecap="round"><path d="M7 50 L12 65 M-9 50 L-15 65"/></g>' +
      '<ellipse cx="0" cy="45" rx="18" ry="8" fill="#9c6b3f"/>' +
      '<path d="M-17 42 l-5 -4" stroke="#9c6b3f" stroke-width="3" stroke-linecap="round"/>' +
      '<path d="M13 43 L23 31" stroke="#9c6b3f" stroke-width="7" stroke-linecap="round"/>' +
      '<path d="M15 40 L20 34" stroke="#c62828" stroke-width="8"/>' +
      '<circle cx="17" cy="41" r="1.8" fill="#ffc93c"/>' +
      '<ellipse cx="26" cy="29" rx="6.5" ry="4.8" fill="#9c6b3f"/>' +
      '<path d="M21 26 l-3 -3" stroke="#9c6b3f" stroke-width="3" stroke-linecap="round"/>' +
      '<path d="M23 25 l-3 -10 m1.5 5 l-5 -2 M26 25 l4 -10 m-2 5 l5 -1" stroke="#5e3d1e" stroke-width="1.6" fill="none" stroke-linecap="round"/>' +
      '<circle cx="27" cy="28" r="1" fill="#1b1b1b"/>' +
      '<circle cx="32.5" cy="30" r="2.2" fill="' + (lead ? "#ff2d2d" : "#3a2716") + '"/>' +
      "</g>";
  }
  // Santa's head and shoulders, around his chin at (0, 0), facing right.
  var SANTA_HEAD =
    '<circle cx="2" cy="-8" r="7" fill="#f6c9a8"/>' +
    '<path d="M-6 -7 Q-3 10 6 4 Q10 0 9 -6 Q3 -2 -6 -7Z" fill="#fff"/>' +
    '<path d="M-6 -11 Q0 -26 13 -19 L9 -12 Z" fill="#d32f2f"/>' +
    '<path d="M-6 -11 L9 -12" stroke="#fff" stroke-width="3.4" stroke-linecap="round"/>' +
    '<circle cx="14" cy="-19" r="3" fill="#fff"/>' +
    '<circle cx="5" cy="-9" r="1" fill="#1b1b1b"/>';
  // A bulging sack around (0, 0), presents poking out of the top.
  var SACK =
    '<rect x="-9" y="-27" width="9" height="9" fill="#2e9d5b" transform="rotate(-12 -5 -22)"/>' +
    '<rect x="1" y="-29" width="9" height="10" fill="#ffc93c" transform="rotate(10 5 -24)"/>' +
    '<path d="M-10 -18 Q-22 -4 -17 10 Q-10 20 6 18 Q19 14 17 -2 Q16 -14 8 -19 Q0 -15 -10 -18Z" fill="#8d5a2b"/>' +
    '<path d="M-10 -18 Q0 -14 8 -19" stroke="#5e3d1e" stroke-width="2" fill="none"/>' +
    '<path d="M-12 2 Q-4 8 4 4" stroke="#7a4c22" stroke-width="1.5" fill="none"/>';

  var SLEIGH =
    '<svg viewBox="0 0 270 90" width="270" height="90" aria-hidden="true">' +
    '<path d="M98 42 L176 44 M98 42 L232 38" stroke="#5e3d1e" stroke-width="1.2" fill="none"/>' +
    deer(170, 4, false) + deer(226, -2, true) +
    '<g transform="translate(40 34)">' + SACK + "</g>" +
    // Santa: body, arm to the reins, mitten, head.
    '<ellipse cx="76" cy="44" rx="12" ry="14" fill="#d32f2f"/>' +
    '<path d="M70 50 L86 50" stroke="#1b1b1b" stroke-width="3"/>' +
    '<path d="M78 40 L96 42" stroke="#d32f2f" stroke-width="6" stroke-linecap="round"/>' +
    '<circle cx="98" cy="42" r="3.4" fill="#fff"/>' +
    '<g transform="translate(76 30)">' + SANTA_HEAD + "</g>" +
    // The sleigh itself, in front of his legs and the bottom of the sack.
    '<path d="M16 36 C18 60 26 66 42 66 L96 66 C112 66 118 52 116 38 L107 38 C108 48 102 52 94 52 L46 52 C36 52 30 46 28 36 Z" fill="#b71c1c" stroke="#ffc93c" stroke-width="1.6"/>' +
    '<path d="M40 66 L40 78 M90 66 L90 78" stroke="#ffc93c" stroke-width="2.4"/>' +
    '<path d="M20 78 L104 78 C118 78 123 68 116 62" stroke="#ffc93c" stroke-width="3" fill="none" stroke-linecap="round"/>' +
    "</svg>";

  var WALKER =
    '<svg viewBox="0 0 100 90" width="100" height="90" aria-hidden="true">' +
    '<g transform="translate(26 50) scale(1.25)">' + SACK + "</g>" +
    '<g class="xmas-legs-a" stroke="#1b1b1b" stroke-width="6" stroke-linecap="round"><path d="M66 66 L66 84"/></g>' +
    '<g class="xmas-legs-b" stroke="#1b1b1b" stroke-width="6" stroke-linecap="round"><path d="M66 66 L66 84"/></g>' +
    '<ellipse cx="66" cy="54" rx="12" ry="15" fill="#d32f2f" transform="rotate(14 66 54)"/>' +
    '<path d="M57 60 L77 60" stroke="#1b1b1b" stroke-width="3"/>' +
    '<path d="M66 46 L44 36" stroke="#d32f2f" stroke-width="6" stroke-linecap="round"/>' +
    '<circle cx="43" cy="35" r="3.6" fill="#fff"/>' +
    '<g transform="translate(72 40)">' + SANTA_HEAD + "</g>" +
    "</svg>";

  function on() { try { return localStorage.getItem(KEY) !== "off"; } catch (e) { return true; } }
  function rnd(a, b) { return a + Math.random() * (b - a); }

  var sky = null, button = null, timer = null, flying = 0;

  function launch() {
    var w = window.innerWidth, h = window.innerHeight;
    var small = w < 640;
    if (flying >= (small ? 4 : 8)) return;
    var walker = Math.random() < 0.18;
    var left = Math.random() < 0.5;                       // travelling right to left
    var size = walker ? rnd(0.7, 1) : rnd(0.45, 1.05) * (small ? 0.7 : 1);
    var width = (walker ? 100 : 270) * size, height = 90 * size;
    var el = document.createElement("div");
    el.className = "xmas-flyer" + (left ? " is-left" : "");
    el.innerHTML = walker ? WALKER : SLEIGH;
    var svg = el.firstChild;
    svg.setAttribute("width", width);
    svg.setAttribute("height", height);
    var x0 = left ? w + 20 : -width - 20, x1 = left ? -width - 20 : w + 20;
    var y0, y1, ym, ms;
    if (walker) {
      y0 = y1 = ym = h - height - 2;
      ms = rnd(11000, 16000) * Math.max(0.6, w / 1200);
    } else {
      y0 = rnd(0, h - height);
      y1 = Math.min(h - height, Math.max(0, y0 + rnd(-0.25, 0.25) * h));
      ym = (y0 + y1) / 2 - rnd(10, 0.14 * h);             // a swoop up through the middle
      ms = rnd(3200, 7500) * Math.max(0.6, w / 1200) / (0.6 + size * 0.5);
    }
    sky.appendChild(el);
    flying++;
    var flight = el.animate([
      { transform: "translate(" + x0 + "px," + y0 + "px)" },
      { transform: "translate(" + (x0 + x1) / 2 + "px," + ym + "px)" },
      { transform: "translate(" + x1 + "px," + y1 + "px)" }
    ], { duration: ms, easing: "linear", fill: "forwards" });
    flight.onfinish = flight.oncancel = function () {
      if (el.parentNode) { el.parentNode.removeChild(el); flying--; }
    };
  }

  function tick() {
    if (!document.hidden) launch();
    timer = setTimeout(tick, rnd(700, 2300));
  }
  function start() {
    if (timer) return;
    sky.hidden = false;
    launch(); launch();
    tick();
  }
  function stop() {
    clearTimeout(timer); timer = null;
    sky.hidden = true;
    sky.textContent = ""; flying = 0;
  }
  function sync() {
    var going = on();
    button.setAttribute("aria-pressed", going ? "true" : "false");
    button.textContent = going ? "🎅 Sleighs: on" : "🎅 Sleighs: off";
    button.title = going ? "Stop the sleighs" : "Bring back the sleighs";
    if (going) start(); else stop();
  }

  function begin() {
    sky = document.createElement("div");
    sky.className = "xmas-sky";
    sky.setAttribute("aria-hidden", "true");
    button = document.createElement("button");
    button.type = "button";
    button.className = "xmas-toggle";
    button.addEventListener("click", function () {
      try { localStorage.setItem(KEY, on() ? "off" : "on"); } catch (e) { /* not remembered */ }
      sync();
    });
    document.body.appendChild(sky);
    document.body.appendChild(button);
    sync();
  }
  if (document.body) begin(); else document.addEventListener("DOMContentLoaded", begin);
})();
