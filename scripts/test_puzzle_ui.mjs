// Drives puzzle-ui.js in Node against a small stand-in for the browser's page,
// to check the whole flow: choosing a player, answering, the log, the counts,
// a missed rule coming back, and two devices sharing one log.
// It can't see layout or colours. Run from the repo root:  node scripts/test_puzzle_ui.mjs
let fails = 0, passes = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? passes++ : fails++;
  if (!ok) console.log(`FAIL ${name}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
};
const ok = (name, cond) => eq(name, !!cond, true);

// ---- A very small DOM ---------------------------------------------------------
class Node_ {
  constructor(tag) {
    this.tagName = tag; this.children = []; this.parent = null; this._text = ""; this.attrs = {}; this.dataset = {};
    this.listeners = []; this.className = ""; this.style = {}; this.disabled = false; this.hidden = false; this.offsetHeight = 100;
    const self = this;
    this.classList = {
      add: (c) => { if (!self.classList.contains(c)) self.className = (self.className + " " + c).trim(); },
      remove: (c) => { self.className = self.className.split(/\s+/).filter((x) => x && x !== c).join(" "); },
      contains: (c) => self.className.split(/\s+/).includes(c),
    };
  }
  get textContent() { return this.tagName === "#text" ? this._text : this.children.map((c) => c.textContent).join(""); }
  set textContent(v) { if (this.tagName === "#text") { this._text = String(v); return; } this.children.forEach((c) => (c.parent = null)); this.children = []; if (v !== "" && v != null) this.appendChild(new Node_("#text")).textContent = v; }
  appendChild(c) { c.remove(); c.parent = this; this.children.push(c); return c; }
  remove() { if (this.parent) { this.parent.children = this.parent.children.filter((x) => x !== this); this.parent = null; } }
  before(n) { n.remove(); const i = this.parent.children.indexOf(this); n.parent = this.parent; this.parent.children.splice(i, 0, n); }
  after(n) { n.remove(); const i = this.parent.children.indexOf(this); n.parent = this.parent; this.parent.children.splice(i + 1, 0, n); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  removeAttribute(k) { delete this.attrs[k]; }
  addEventListener(type, fn, capture) { this.listeners.push({ type, fn, capture: !!capture }); }
  focus() {}
  matches(sel) {
    return sel.split(",").some((s) => {
      const m = s.trim().match(/^([a-z0-9]*)((?:\.[\w-]+)*)$/i);
      if (!m) return false;
      if (m[1] && m[1] !== this.tagName) return false;
      return m[2].split(".").filter(Boolean).every((c) => this.classList.contains(c));
    });
  }
  closest(sel) { for (let n = this; n; n = n.parent) if (n.tagName !== "#text" && n.matches(sel)) return n; return null; }
  querySelectorAll(sel) { const out = []; const walk = (n) => n.children.forEach((c) => { if (c.tagName !== "#text" && c.matches(sel)) out.push(c); walk(c); }); walk(this); return out; }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  click() {
    if (this.disabled) return;
    const path = []; for (let n = this; n; n = n.parent) path.push(n);
    const ev = { target: this, stopped: false, stopPropagation() { this.stopped = true; }, preventDefault() {} };
    for (const n of [...path].reverse()) { for (const l of n.listeners) if (l.type === "click" && l.capture && !ev.stopped) l.fn(ev); if (ev.stopped) return; }
    for (const n of path) { for (const l of n.listeners) if (l.type === "click" && !l.capture && !ev.stopped) l.fn(ev); if (ev.stopped) return; }
  }
}
function fakeStorage() { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), m }; }

/** A fresh "device": its own page and storage. Returns handles for the test. */
let importCount = 0;
async function device({ storage = fakeStorage(), search = "", config = null, fetchFn = async () => { throw new Error("no network in this test"); } } = {}) {
  const body = new Node_("body"), html = new Node_("html");
  const win = body.appendChild(new Node_("section")); win.className = "win win-puzzle";
  const head = win.appendChild(new Node_("div")); head.className = "win-head";
  const meta = head.appendChild(new Node_("span"));
  const host = win.appendChild(new Node_("div")); host.className = "puzzle";
  globalThis.document = {
    createElement: (t) => new Node_(t), createTextNode: (t) => { const n = new Node_("#text"); n.textContent = t; return n; },
    body, documentElement: html, addEventListener() {}, hidden: false,
  };
  globalThis.window = { localStorage: storage, addEventListener() {} };
  globalThis.localStorage = storage;
  globalThis.location = { search };
  globalThis.fetch = fetchFn;
  // A fresh copy of the modules each time, so each device has its own state.
  const tag = `ui${++importCount}`;
  const cfgMod = await import(`../config.js?v=20261129a`);
  const saved = cfgMod.CONFIG.PUZZLE_LOG, savedSheet = cfgMod.CONFIG.SHEET_ID;
  // Never the real Form: a device is local-only unless the test hands it a
  // pretend log, whatever config.js says.
  cfgMod.CONFIG.PUZZLE_LOG = config ? config.PUZZLE_LOG : { FORM_ID: "", ENTRY: {}, RANGE: "" };
  if (config) cfgMod.CONFIG.SHEET_ID = config.SHEET_ID;
  const ui = await import(`../puzzle-ui.js?${tag}`);
  ui.initPuzzle(host, meta);
  cfgMod.CONFIG.PUZZLE_LOG = saved; cfgMod.CONFIG.SHEET_ID = savedSheet;
  const openPop = () => { if (!win.classList.contains("is-popped")) win.querySelector(".pz-pop-toggle").click(); };
  const d = {
    win, host, meta, storage,
    text: () => win.textContent,
    bar: () => (win.querySelector(".pz-bar") || { textContent: "" }).textContent,
    counts: () => (win.querySelector(".pz-counts") || { textContent: "" }).textContent,
    rule: () => (host.querySelector(".pz-source") || { textContent: "" }).textContent.replace(/ \(Andrew Robson.*$/, ""),
    reason: () => (host.querySelector(".pz-reason") || { textContent: "" }).textContent,
    choose: (name) => { openPop(); host.querySelectorAll(".pz-who-btn").find((b) => b.textContent === name).click(); },
    /** Answer the problem on screen, right or wrong. Returns the rule it tested. */
    answer(right) {
      openPop();
      const btns = host.querySelectorAll("button.pz-bid, button.pz-card, button.pz-opt").filter((b) => !b.disabled);
      // Find the right answer by trying: the page marks p.best with pz-right. We
      // can't read the answer beforehand, so use the queue to learn it instead.
      const before = JSON.parse(storage.getItem("bridgePuzzleQueue") || "[]").length;
      const want = d._answers();
      const pickBtn = btns.find((b) => want.includes(b.dataset.call || b.dataset.card || b.dataset.opt) === right);
      if (!pickBtn) return null; // e.g. every legal button is right
      pickBtn.click();
      const q = JSON.parse(storage.getItem("bridgePuzzleQueue") || "[]");
      if (q.length !== before + 1) { fails++; console.log("FAIL an answer did not add exactly one row"); }
      return d.rule();
    },
    next: () => host.querySelector(".pz-next").click(),
    _answers: () => d._problem().answers,
    _problem: () => null,
  };
  return d;
}

// The page doesn't expose the answer, so the test deals the same problem itself
// from the number shown in the corner.
const { makeProblem, TYPES } = await import("../bridge-puzzle.js");
const srs = await import("../srs.js");
function attachProblemReader(d) {
  d._problem = () => {
    const m = d.meta.textContent.match(/^Problem (\d+)(?: \(([\w]+)\))?/);
    return srs.dealByNumber(Number(m[1]), m[2] || null, makeProblem, TYPES);
  };
}
const queue = (st) => JSON.parse(st.getItem("bridgePuzzleQueue") || "[]").map((q) => q.row);

// ---- 1. First visit, local only -------------------------------------------------
{
  const d = await device(); attachProblemReader(d);
  ok("first visit asks who is playing", d.host.textContent.includes("Who's playing?"));
  eq("four name buttons", d.host.querySelectorAll(".pz-who-btn").map((b) => b.textContent), ["David", "Vivienne", "Hamish", "Caroline"]);
  eq("no problem number yet", d.meta.textContent, "");
  // The first click only opens the pop-out; it must not choose a name.
  d.host.querySelectorAll(".pz-who-btn")[0].click();
  ok("the click that opens the pop-out doesn't pick a player", d.host.textContent.includes("Who's playing?") && d.win.classList.contains("is-popped"));
  d.choose("Vivienne");
  ok("then shows 'Playing as Vivienne'", d.bar().includes("Playing as Vivienne"));
  ok("with a Change link", d.win.querySelector(".pz-link"));
  eq("the choice is remembered on the device", d.storage.getItem("bridgePuzzlePlayer"), "Vivienne");
  eq("counts start empty", d.counts(), "Due today: 0 · New: 5 · Learnt: 0");
  ok("says it is local only", d.bar().includes("Saved on this device only"));
  ok("a problem is dealt", /^Problem \d+/.test(d.meta.textContent));
  eq("the first problem is a new rule", d.reason(), "A rule you haven't met yet");

  // Answer it wrongly, then right answers until it comes back.
  const missed = d.answer(false);
  ok("answering shows the explanation", d.host.querySelector(".pz-why"));
  eq("and when the rule comes back", d.host.querySelector(".pz-back").textContent, "You'll see this rule again in a few problems.");
  ok("the streak line is still there", d.host.querySelector(".pz-streak").textContent.startsWith("Streak 0"));
  const row = queue(d.storage)[0];
  eq("the row has the player, rule and verdict", [row.player, row.rule, row.correct], ["Vivienne", missed, false]);
  ok("the row has type, seed, answer and seconds", row.type && row.seed > 0 && row.answer && row.secs >= 0 && row.ts > 0);
  eq("it counts as due", d.counts(), "Due today: 1 · New: 4 · Learnt: 0");

  let others = 0, came = false;
  for (let i = 0; i < 8 && !came; i++) {
    d.next();
    if (d._problem().card === missed) { came = true; eq("it is marked as back again", d.reason(), "Back again: you missed this rule a few problems ago"); break; }
    if (d.answer(true) === null) d.answer(false);
    others++;
  }
  ok("the missed rule comes back in the same sitting", came);
  ok(`... after 3 to 5 other problems (was ${others})`, others >= 3 && others <= 5);
  ok("... as a different hand", d._problem().seed !== row.seed);
  d.answer(true);
  eq("got right this time: back tomorrow", d.host.querySelector(".pz-back").textContent, "You'll see this rule again tomorrow.");

  // New rules stop at five a day.
  for (let i = 0; i < 12; i++) { d.next(); if (d.answer(true) === null) d.answer(false); }
  const rows = queue(d.storage);
  const firstSeen = new Set(rows.map((r) => r.rule));
  eq("no more than five rules met in the day", firstSeen.size, 5);
  ok("the counts show none left", d.counts().includes("New: 0"));
  ok("My progress lists the rules", d.win.querySelectorAll(".pz-panel")[0].textContent.includes(missed));
  ok("the group table lists all four", ["David", "Vivienne", "Hamish", "Caroline"].every((n) => d.win.querySelectorAll(".pz-panel")[1].textContent.includes(n)));

  // Reload the same device: not asked again, and the history is still there.
  const again = await device({ storage: d.storage }); attachProblemReader(again);
  ok("a reload doesn't ask again", again.bar().includes("Playing as Vivienne") && !again.host.textContent.includes("Who's playing?"));
  ok("and the history survived", again.counts().includes("New: 0"));

  // Change player on the same device: a clean slate for David.
  again.win.querySelector(".pz-pop-toggle").click();
  again.win.querySelector(".pz-link").click();
  ok("Change asks again", again.host.textContent.includes("Who's playing?"));
  again.choose("David");
  eq("David starts from nothing on Vivienne's device", again.counts(), "Due today: 0 · New: 5 · Learnt: 0");
  again.answer(true);
  eq("his answer is logged under his name", queue(again.storage).filter((r) => r.player === "David").length, 1);
  eq("and Vivienne's rows are untouched", queue(again.storage).filter((r) => r.player === "Vivienne").length, rows.length);
}

// ---- 2. hub.html?p=<number> still opens that exact problem, and is logged ------------
{
  const st = fakeStorage(); st.setItem("bridgePuzzlePlayer", "Hamish");
  const d = await device({ storage: st, search: "?p=4821" }); attachProblemReader(d);
  const p = makeProblem(4821);
  ok("?p=4821 opens problem 4821", d.meta.textContent.startsWith(`Problem 4821 · ${p.tag}`));
  eq("marked as from a link", d.reason(), "Opened from a link");
  d.answer(true);
  eq("and it is logged", queue(st).map((r) => [r.player, r.seed, r.rule, r.correct]), [["Hamish", 4821, p.card, true]]);
  d.next();
  ok("the next one is not 4821 again", !d.meta.textContent.startsWith("Problem 4821 "));

  // Asked who first? The linked problem still comes up once a name is chosen.
  const fresh = await device({ search: "?p=4821" });
  fresh.choose("Caroline");
  ok("?p= survives the who's-playing question", fresh.meta.textContent.startsWith("Problem 4821 "));
}

// ---- 3. Shared log: two devices, two names, one sheet ----------------------------------
{
  const HEAD = ["Timestamp", "Player", "Answered at", "Rule", "Type", "Seed", "Correct", "Answer", "Seconds"];
  const sheet = [HEAD];
  const fetchFn = async (url, opts) => {
    url = String(url);
    if (url.includes("formResponse")) {
      const b = opts.body;
      sheet.push([1, b.get("entry.1"), Number(b.get("entry.2")), b.get("entry.3"), b.get("entry.4"), Number(b.get("entry.5")), b.get("entry.6"), b.get("entry.7"), Number(b.get("entry.8"))]);
      return { ok: false, type: "opaque" };
    }
    if (url.includes("sheets.googleapis.com")) return { ok: true, json: async () => ({ values: sheet }) };
    throw new Error("unexpected fetch " + url);
  };
  const config = { SHEET_ID: "sheet", PUZZLE_LOG: { FORM_ID: "form", RANGE: "Puzzle log!A:I", ENTRY: { player: "entry.1", at: "entry.2", rule: "entry.3", type: "entry.4", seed: "entry.5", correct: "entry.6", answer: "entry.7", secs: "entry.8" } } };
  const tick = () => new Promise((r) => setTimeout(r, 20));

  const a = await device({ config, fetchFn }); attachProblemReader(a);
  a.choose("David");
  ok("shared mode doesn't say 'this device only'", !a.bar().includes("Saved on this device only"));
  const ruleA = a.answer(false);
  await tick();
  eq("David's answer reached the sheet", sheet.slice(1).map((r) => [r[1], r[3], r[6]]), [["David", ruleA, "No"]]);
  ok("it is shown as waiting until read back", a.bar().includes("1 answer waiting"));

  const b = await device({ config, fetchFn }); attachProblemReader(b);
  await tick();
  b.choose("Caroline");
  eq("Caroline, on another device, starts clean", b.counts(), "Due today: 0 · New: 5 · Learnt: 0");
  ok("but her group table already shows David's answer", /David1/.test(b.win.querySelectorAll(".pz-panel")[1].textContent));
  b.answer(true); b.next(); b.answer(true);
  await tick();
  eq("three rows in the sheet now", sheet.length - 1, 3);
  eq("Caroline's schedule: two rules, due tomorrow", b.counts(), "Due today: 0 · New: 3 · Learnt: 0");

  // David opens the page again later on his own device.
  const a2 = await device({ config, fetchFn, storage: a.storage }); attachProblemReader(a2);
  await tick();
  eq("David's counts are his own", a2.counts(), "Due today: 1 · New: 4 · Learnt: 0");
  ok("his queue has emptied now the row has been read back", !a2.bar().includes("waiting"));
  eq("nothing left in his queue", queue(a2.storage).length, 0);
  ok("the group table shows both", /David1/.test(a2.win.querySelectorAll(".pz-panel")[1].textContent) && /Caroline2/.test(a2.win.querySelectorAll(".pz-panel")[1].textContent));

  // Offline: answers are still taken and kept.
  const off = await device({ config, storage: a.storage, fetchFn: async () => { throw new TypeError("offline"); } }); attachProblemReader(off);
  await tick();
  ok("offline: a problem is still dealt", /^Problem \d+/.test(off.meta.textContent));
  eq("offline: the schedule comes from the last read", off.counts(), "Due today: 1 · New: 4 · Learnt: 0");
  off.answer(true);
  await tick();
  ok("offline: the answer waits in the queue", off.bar().includes("1 answer waiting"));
  eq("offline: nothing reached the sheet", sheet.length - 1, 3);
}

console.log(fails ? `\n${fails} FAILED, ${passes} passed` : `\nALL PASS (${passes} checks)`);
process.exit(fails ? 1 : 0);
