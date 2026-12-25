// =============================================================================
// arrange.js — hide or reorder the hub's windows. The Arrange button opens a
// list: arrows move a window, the switch shows or hides it. The choice is kept
// on this device only (localStorage), so everyone has their own hub.
//
// A window is known by its heading's id ("h-art"), so a new window added to
// hub.html joins in by itself, in its usual place and showing. Plain script,
// run at the end of <body>, so the page is in order before it is first seen.
// =============================================================================
(function (root) {
  "use strict";
  var KEY = "hub-windows";

  /** Fit a saved choice to the windows that exist now. Unknown names are
   *  dropped; a window the choice has never met goes after its usual neighbour. */
  function settle(saved, all) {
    var s = saved && typeof saved === "object" ? saved : {};
    var list = function (v) {
      return (Array.isArray(v) ? v : []).filter(function (k, i, a) { return all.indexOf(k) >= 0 && a.indexOf(k) === i; });
    };
    var order = list(s.order);
    all.forEach(function (k, i) {
      if (order.indexOf(k) >= 0) return;
      order.splice(i ? order.indexOf(all[i - 1]) + 1 : 0, 0, k);
    });
    return { order: order, hidden: list(s.hidden) };
  }
  root.HubArrange = { settle: settle };
  if (!root.document) return; // the tests only want settle()

  var grid = document.querySelector(".hub-grid"), host = document.querySelector(".header-status");
  var wins = {}, all = [];
  Array.prototype.forEach.call(grid.querySelectorAll(":scope > .win"), function (w) {
    var k = w.getAttribute("aria-labelledby");
    wins[k] = w; all.push(k);
  });
  var name = function (k) { return document.getElementById(k).textContent.trim(); };

  function read() { try { return JSON.parse(localStorage.getItem(KEY)); } catch (e) { return null; } }
  function save() {
    try {
      if (state.order.join() === all.join() && !state.hidden.length) localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, JSON.stringify(state));
    } catch (e) { /* private mode: lasts until the page closes */ }
  }
  var state = settle(read(), all);

  function make(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text) n.textContent = text;
    if (tag === "button") n.type = "button";
    return n;
  }

  // Moving an iframe reloads it, so the scoreboard stays put in the page and
  // everything else is placed before or after it.
  var STILL = "h-bridge";
  var empty = make("p", "muted arr-empty", "Every window is hidden. Press Arrange to bring some back.");
  empty.hidden = true;
  grid.appendChild(empty);
  function apply() {
    var still = wins[STILL], at = state.order.indexOf(STILL);
    state.order.forEach(function (k, i) {
      wins[k].hidden = state.hidden.indexOf(k) >= 0;
      if (k !== STILL) grid.insertBefore(wins[k], still && i < at ? still : empty);
    });
    empty.hidden = state.hidden.length < all.length;
    open.textContent = "⚙ Arrange" + (state.hidden.length ? " (" + state.hidden.length + " hidden)" : "");
  }

  // ---- The button and its list ----
  var open = make("button", "arr-btn"), box = make("dialog", "arr"), rows = make("ol", "arr-list");
  var title = make("h2", "", "Arrange the hub"), said = make("p", "arr-said");
  title.id = "arr-title";
  box.setAttribute("aria-labelledby", "arr-title");
  said.setAttribute("role", "status");
  var foot = make("div", "arr-foot"), reset = make("button", "arr-btn", "Put everything back"), done = make("button", "arr-btn arr-done", "Done");
  foot.append(reset, done);
  box.append(title, make("p", "muted", "Your choices stay on this device. Nobody else's hub changes."), rows, said, foot);

  function draw() {
    rows.textContent = "";
    state.order.forEach(function (k, i) {
      var li = make("li"), off = state.hidden.indexOf(k) >= 0;
      if (off) li.className = "is-off";
      li.dataset.key = k;
      var label = make("label"), tick = make("input");
      tick.type = "checkbox"; tick.checked = !off;
      tick.addEventListener("change", function () {
        state.hidden = state.hidden.filter(function (x) { return x !== k; });
        if (!tick.checked) state.hidden.push(k);
        li.className = tick.checked ? "" : "is-off";
        save(); apply();
      });
      label.append(tick, make("span", "", name(k)));
      li.append(label);
      [["up", -1, "↑"], ["down", 1, "↓"]].forEach(function (d) {
        var b = make("button", "arr-move", d[2]);
        b.dataset.dir = d[0];
        b.setAttribute("aria-label", "Move " + name(k) + " " + d[0]);
        b.disabled = !state.order[i + d[1]];
        b.addEventListener("click", function () { move(k, d[1], d[0]); });
        li.append(b);
      });
      rows.append(li);
    });
  }
  function move(k, by, dir) {
    var i = state.order.indexOf(k), top = rows.scrollTop;
    state.order.splice(i, 1);
    state.order.splice(i + by, 0, k);
    save(); apply(); draw();
    // Keep hold of the same window, so it can be moved again straight away.
    rows.scrollTop = top;
    var li = rows.children[i + by], b = li.querySelector('[data-dir="' + dir + '"]');
    if (b.disabled) b = li.querySelector(".arr-move:not(:disabled)");
    if (b) b.focus();
    said.textContent = name(k) + ": number " + (i + by + 1) + " of " + all.length;
  }

  open.addEventListener("click", function () { said.textContent = ""; draw(); box.showModal(); });
  done.addEventListener("click", function () { box.close(); });
  box.addEventListener("click", function (e) { if (e.target === box) box.close(); }); // the dimmed area outside
  reset.addEventListener("click", function () {
    state = settle(null, all);
    save(); apply(); draw();
    said.textContent = "Everything is back where it started.";
  });

  apply();
  host.appendChild(open);
  document.body.appendChild(box);
})(typeof window === "undefined" ? globalThis : window);
