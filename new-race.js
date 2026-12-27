// =============================================================================
// new-race.js — the "new race starts tonight" pop-up. For one night only: it
// shows from 5pm on Monday 28 December 2026 until 5am the next morning (when a
// night of bridge ends, see config.js), and from then on this file does nothing.
// To take it down for good, delete this file and the one <script> line for it in
// index.html, hub.html, race.html, review.html and go.html.
//
// It comes up once on each device; closing it is remembered. A page already
// open at 5pm shows it then. Inside the hub's Bridge window it stays quiet,
// because the hub shows its own.
//
// To look at it on another day, add ?newrace=1 to the address (?newrace=0 hides
// it). A preview isn't remembered, so it doesn't use up the real one.
// =============================================================================
(function () {
  // UK time is the same as UTC in December.
  var STARTS = Date.UTC(2026, 11, 28, 17), ENDS = Date.UTC(2026, 11, 29, 5);
  var KEY = "bridge-new-race-3";
  var force = /[?&]newrace=([01])/.exec(location.search);
  if (window.self !== window.top || (force && force[1] === "0")) return;
  var preview = !!force;

  function seen() { try { return localStorage.getItem(KEY) === "1"; } catch (e) { return false; } }
  function remember() { if (!preview) try { localStorage.setItem(KEY, "1"); } catch (e) { /* shows again */ } }

  var CSS =
    ".new-race{box-sizing:border-box;width:min(460px,calc(100vw - 32px));max-height:calc(100vh - 32px);overflow:auto;" +
      "margin:auto;padding:24px 24px 26px;text-align:center;color:var(--ink);background:var(--navy-800);" +
      "border:2px solid var(--gold);border-radius:var(--radius-lg);box-shadow:var(--shadow);" +
      "font-family:var(--font-body);font-size:1.05rem;line-height:1.5}" +
    ".new-race::backdrop{background:rgba(4,12,22,.72)}" +
    ".new-race[open]{animation:new-race-in .35s ease-out}" +
    "@keyframes new-race-in{from{opacity:0;transform:translateY(16px)}to{opacity:1;transform:none}}" +
    ".new-race img{display:block;width:104px;height:auto;margin:0 auto 10px}" +
    ".new-race h2{margin:0 0 10px;font:600 1.75rem/1.15 var(--font-display);color:var(--gold);text-wrap:balance}" +
    ".new-race p{margin:0 0 12px}" +
    ".new-race .new-race-last{color:var(--ink-soft);font-size:.98rem}" +
    ".new-race-actions{display:flex;flex-wrap:wrap;gap:10px;justify-content:center;margin-top:18px}" +
    ".new-race-actions a,.new-race-actions button{font:600 1rem/1.2 var(--font-body);min-height:44px;padding:11px 20px;" +
      "border-radius:999px;cursor:pointer;text-decoration:none;box-sizing:border-box;" +
      "border:1px solid var(--line);background:var(--navy-700);color:var(--ink)}" +
    ".new-race-actions button{background:var(--gold);border-color:var(--gold);color:var(--navy-900)}" +
    ".new-race :focus-visible{outline:2px solid var(--teal);outline-offset:3px}" +
    "@media (prefers-reduced-motion:reduce){.new-race[open]{animation:none}}" +
    "@media print{.new-race{display:none}}";

  function show() {
    var style = document.createElement("style");
    style.textContent = CSS;
    document.head.appendChild(style);
    var box = document.createElement("dialog");
    box.className = "new-race";
    box.setAttribute("aria-labelledby", "new-race-title");
    box.innerHTML =
      '<img src="art/trophy-512.webp?v=20261227a" width="512" height="570" alt="">' +
      '<h2 id="new-race-title">A new race starts tonight</h2>' +
      "<p>This is Round 3. Everyone is back to nought, and the first to 50,000 wins.</p>" +
      '<p class="new-race-last">David won Round 2 on the last hand of the night, with 50,070. ' +
        "Caroline finished on 48,960, Hamish on 46,190 and Vivienne on 42,978.</p>" +
      '<div class="new-race-actions"><button type="button" autofocus>Let\'s play</button>' +
        '<a href="race.html">See the race</a></div>';
    document.body.appendChild(box);
    box.addEventListener("close", function () { remember(); box.remove(); });
    box.querySelector("button").addEventListener("click", function () { box.close(); });
    box.querySelector("a").addEventListener("click", remember);
    // A click on the dimmed page around the box closes it too.
    box.addEventListener("click", function (e) {
      var r = box.getBoundingClientRect();
      if (e.target === box && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) box.close();
    });
    box.showModal();
  }

  if (preview) return show();
  function check() {
    var now = Date.now();
    if (now >= ENDS || seen()) return clearInterval(timer);
    if (now >= STARTS) { clearInterval(timer); show(); }
  }
  var timer = Date.now() < ENDS ? setInterval(check, 30000) : 0;
  check();
})();
