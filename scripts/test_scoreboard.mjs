// Smoke test for the scoreboard (index.html + app.js + data.js).
//
// It does not test every statistic. It answers one question: given a small,
// known set of hands, does the page start, read them, add them up correctly and
// draw every section without an error? That is the failure the four of us would
// actually notice on a bridge evening.
//
// No browser and no network: a stand-in page and a stand-in Google Sheet.
// Run with:  node scripts/test_scoreboard.mjs

import { readFileSync } from "node:fs";

const VERSION = readFileSync(new URL("../index.html", import.meta.url), "utf8").match(/app\.js\?v=([0-9a-z]+)/)[1];
const HTML = readFileSync(new URL("../index.html", import.meta.url), "utf8");

let passed = 0, failed = 0;
function check(name, ok, detail = "") {
  if (ok) passed++;
  else { failed++; console.log(`FAIL  ${name}${detail ? "  — " + detail : ""}`); }
}

// ---------------------------------------------------------------- known hands
// Three evenings, the four players, every hand logged by all four. Scores are
// made up but each hand sums the way a real one does (two win, two lose).
const PLAYERS = ["David", "Vivienne", "Hamish", "Caroline"];
const HEADER = ["Timestamp", "Date", "Hand Number", "Player", "Point count of hand", "Did your team win the Auction?",
  "Declarer", "How Many Tricks did you contract to make?", "In what Suit?", "How Many Tricks did you make?",
  "Doubled(optional Question)", "Now Many Points did you score?"];
const SUITS = ["Spades", "Hearts", "No Trumps", "Clubs", "Diamonds"];
const today = new Date();
const uk = (d) => `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;

function makeRows() {
  const rows = [HEADER];
  const expect = Object.fromEntries(PLAYERS.map((p) => [p, 0]));
  let hand = 0;
  for (const daysAgo of [14, 7, 0]) {
    const day = new Date(today.getFullYear(), today.getMonth(), today.getDate() - daysAgo);
    for (let h = 0; h < 6; h++) {
      hand++;
      const declarer = PLAYERS[hand % 4], partner = PLAYERS[(hand + 2) % 4];
      const level = 1 + (hand % 4), made = hand % 3 !== 0, score = made ? 100 + 20 * hand : 50 * (1 + (hand % 2));
      const hcp = [12, 9, 11, 8].map((x, i) => x + ((hand + i) % 3) - 1);       // always 40 in total
      hcp[3] = 40 - hcp[0] - hcp[1] - hcp[2];
      PLAYERS.forEach((p, i) => {
        const side = p === declarer || p === partner;
        const pts = side === made ? score : 0;
        expect[p] += pts;
        rows.push([`${uk(day)} 20:${String(10 + h * 5).padStart(2, "0")}:${String(10 + i).padStart(2, "0")}`, uk(day), hand, p, hcp[i],
          side ? "Yes" : "No", side ? declarer : "", side ? level : "", side ? SUITS[hand % 5] : "",
          side ? (made ? 6 + level : 5 + level) : "", "", pts]);
      });
    }
  }
  return { rows, expect, hands: hand };
}
const { rows, expect, hands } = makeRows();

// ---------------------------------------------------------------- 1. the sums
const data = await import(`../data.js?v=${VERSION}`);
const model = data.buildModel(rows);

check("every row is read", model.rowCount === rows.length - 1, `${model.rowCount} of ${rows.length - 1}`);
for (const p of PLAYERS) {
  check(`${p}'s all-time total`, model.grand[p] === expect[p], `page ${model.grand[p]}, by hand ${expect[p]}`);
  check(`${p} played every hand`, model.handsPlayed[p] === hands, `${model.handsPlayed[p]} of ${hands}`);
}
check("three sessions found", model.sessions.length === 3, String(model.sessions.length));
check("latest hand is the last one", model.latestHand && Number(model.latestHand.handNo) === hands, String(model.latestHand && model.latestHand.handNo));
check("no point-count clashes in clean data", model.hcpAudit.clashes.length === 0, String(model.hcpAudit.clashes.length));
check("an empty sheet does not crash", (() => { try { return data.buildModel([HEADER]).rowCount === 0; } catch (e) { return false; } })());
check("a ragged row does not crash", (() => { try { data.buildModel([...rows, ["x"], [], ["01/01/2026 10:00:00", "", "", "Nobody"]]); return true; } catch (e) { return false; } })());

// ---------------------------------------------------------------- 2. the page
// A stand-in for the browser: every element the page asks for exists and
// remembers what was written to it. Enough for app.js to start and draw.
const made = new Map();
const errors = [];
function element(key) {
  const el = {
    key, innerHTML: "", textContent: "", hidden: false, value: "", checked: false, dataset: {}, style: { setProperty() {} },
    children: [], clientWidth: 800, clientHeight: 400,
    classList: { add() {}, remove() {}, toggle() { return false; }, contains() { return false; } },
    addEventListener() {}, removeEventListener() {}, setAttribute() {}, removeAttribute() {}, getAttribute() { return null; },
    appendChild(c) { return c; }, append() {}, remove() {}, focus() {}, scrollIntoView() {}, closest() { return null; },
    querySelector(s) { return lookup(key + " " + s); }, querySelectorAll() { return []; },
    getBoundingClientRect() { return { top: 0, left: 0, width: 800, height: 400, right: 800, bottom: 400 }; },
    getContext() { return new Proxy({}, { get: () => () => ({}) }); },
  };
  return el;
}
function lookup(sel) {
  if (!made.has(sel)) made.set(sel, element(sel));
  return made.get(sel);
}
const charts = [];
class Chart {
  constructor(ctx, cfg) { this.config = cfg; this.data = cfg.data; this.options = cfg.options || {}; this.legend = { legendItems: [] }; charts.push(this); }
  update() {} destroy() {} resize() {} isDatasetVisible() { return true; } setDatasetVisibility() {}
  getElementsAtEventForMode() { return []; }
}
Chart.defaults = new Proxy({}, { get: (t, k) => (k in t ? t[k] : (t[k] = new Proxy({}, { get: (u, j) => (j in u ? u[j] : (u[j] = {})) }))) });
Chart.register = () => {};

const store = new Map();
const storage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
globalThis.document = {
  readyState: "complete", hidden: false, body: element("body"), documentElement: element("html"),
  querySelector: lookup, getElementById: (id) => lookup("#" + id), querySelectorAll: () => [],
  createElement: (t) => element("new:" + t), addEventListener() {}, removeEventListener() {},
};
globalThis.window = globalThis;
globalThis.Chart = Chart;
globalThis.localStorage = storage;
globalThis.sessionStorage = storage;
globalThis.getComputedStyle = () => ({ getPropertyValue: () => "" });
globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, addListener() {} });
globalThis.addEventListener = () => {};
globalThis.requestAnimationFrame = (f) => setTimeout(f, 0);
if (!globalThis.location) globalThis.location = { search: "", hash: "", href: "https://example.test/" };
let sheetReads = 0, logReads = 0;
globalThis.fetch = async (url) => {
  // The bridge problems' answer log (for the Teacher's Pet trophy) is down
  // tonight. The scoreboard must draw anyway.
  if (decodeURIComponent(String(url)).includes("Puzzle log")) { logReads++; throw new Error("the answer log is unreachable"); }
  if (String(url).includes("sheets.googleapis.com")) { sheetReads++; return { ok: true, status: 200, json: async () => ({ values: rows }) }; }
  throw new Error("unexpected request in a test: " + url);
};
const realSetInterval = globalThis.setInterval;
globalThis.setInterval = () => 0;            // no polling: the test must end
process.on("unhandledRejection", (e) => errors.push("unhandled: " + (e && e.stack || e)));
const warn = console.warn, log = console.log, group = console.groupCollapsed, groupEnd = console.groupEnd, table = console.table, info = console.info;
const quiet = () => {};
console.warn = (...a) => errors.push("warn: " + a.join(" "));
console.error = (...a) => errors.push("error: " + a.join(" "));
console.groupCollapsed = console.group = console.groupEnd = console.table = console.info = quiet;
console.log = quiet;

let bootError = null;
try { await import(`../app.js?v=${VERSION}`); } catch (e) { bootError = e; }
await new Promise((r) => setTimeout(r, 200));     // let the first read and draw finish

console.log = log; console.warn = warn; console.groupCollapsed = group; console.groupEnd = groupEnd; console.table = table; console.info = info;
globalThis.setInterval = realSetInterval;

check("the page starts", !bootError, bootError ? String(bootError.stack || bootError) : "");
check("it reads the sheet once", sheetReads === 1, String(sheetReads));
check("nothing went wrong while drawing", errors.length === 0, errors.slice(0, 3).join(" | "));
check("no error banner is showing", !made.has("#error") || made.get("#error").hidden !== false || made.get("#error").textContent === "",
  made.has("#error") ? made.get("#error").textContent : "");
const stamp = made.get("#last-updated");
check("the 'Updated' time is set (the draw ran to the end)", !!stamp && /^Updated /.test(stamp.textContent), stamp ? stamp.textContent : "never asked for");

// Every section the page draws into should exist in index.html and not be empty.
const ids = [...made.keys()].filter((k) => /^#[\w-]+$/.test(k)).map((k) => k.slice(1));
const missing = ids.filter((id) => !new RegExp(`id=["']${id}["']`).test(HTML));
check("every element the script uses exists in index.html", missing.length === 0, missing.join(", "));
const drawn = ids.filter((id) => made.get("#" + id).innerHTML.length > 0);
check("the page drew at least ten sections", drawn.length >= 10, `${drawn.length}: ${drawn.join(", ")}`);
const everything = drawn.map((id) => made.get("#" + id).innerHTML).join("\n");
for (const p of PLAYERS) check(`${p} appears on the page`, everything.includes(p));
const fmt = (n) => n.toLocaleString("en-GB");
for (const p of PLAYERS) check(`${p}'s total (${fmt(expect[p])}) is shown`, everything.includes(fmt(expect[p])) || everything.includes(String(expect[p])));
check("nothing on the page reads undefined or NaN", !/\b(undefined|NaN)\b/.test(everything.replace(/<[^>]*>/g, " ")),
  (everything.replace(/<[^>]*>/g, " ").match(/.{0,40}\b(undefined|NaN)\b.{0,20}/) || [""])[0]);
check("the charts were drawn", charts.length >= 1, String(charts.length));

// The trophies: drawn from the scores alone, with the answer log unreachable.
const trophies = made.has("#trophies-grid") ? made.get("#trophies-grid").innerHTML : "";
check("the answer log was asked for, in the background", logReads === 1, String(logReads));
check("the Trophies panel is drawn", /Victor Ludorum/.test(trophies) && /The Desert/.test(trophies) && /The Geoffrey/.test(trophies));
check("... all eight of them", (trophies.match(/class="record trophy-card/g) || []).length === 8, String((trophies.match(/class="record trophy-card/g) || []).length));
check("Teacher's Pet reads 'Not available' when the log can't be read", /Teacher&#39;s Pet[\s\S]*Not available/.test(trophies));
check("the round is live, so holders are marked 'so far'", /so far/.test(trophies));
check("the efficiency leader has the small trophy beside the figure", /trophy-icon/.test(made.get("#player-cards-2026").innerHTML) && /trophy-icon/.test(made.get("#standings-2026-body").innerHTML));

console.log(failed ? `\n${failed} FAILED, ${passed} passed` : `ALL PASS (${passed} checks)`);
process.exit(failed ? 1 : 0);
