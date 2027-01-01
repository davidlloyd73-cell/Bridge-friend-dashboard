// =============================================================================
// enter.js — runs enter.html, the site's own "Add a hand" page.
//
// The thinking is in score-entry.js (tested); this file is the page: reading
// the sheet, filling in what's already known, and sending.
//
// Sending is guarded three ways, because a row sent twice is counted twice:
//   1. Practice unless CONFIG.SCORE_FORM.LIVE is true, and always practice on
//      this computer (localhost) unless the address ends ?live=1.
//   2. Just before sending, the sheet is read again: if this player already has
//      a row for this hand tonight, nothing is sent.
//   3. Google's reply can't be read (no-cors), so "✓ on the scoresheet" only
//      appears once the row has been read back. Until then the page holds the
//      entry and won't send it again by itself.
// A half-filled entry survives a refresh or a trip to the dashboard tab.
// =============================================================================

import { CONFIG } from "./config.js?v=20270101a";
import { fetchRows, buildModel, fmtNum, fmtClock } from "./data.js?v=20270101a";
import * as S from "./score-entry.js?v=20270101a";

const F = CONFIG.SCORE_FORM;
const PLAYERS = CONFIG.PLAYERS;
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
const params = new URLSearchParams(location.search);
const LIVE = Boolean(F && F.LIVE) && !params.has("practice") && (!LOCAL || params.get("live") === "1");
// On this computer only: read scores from a local copy instead of Google
// (the API key only answers the real site). enter.html?fixture=.fixture-rows.json
const FIXTURE = LOCAL ? params.get("fixture") : null;
const readSheet = FIXTURE
  ? () => fetch(FIXTURE, { cache: "no-store" }).then((r) => r.json()).then((d) => d.values || [])
  : fetchRows;
const POST_URL = `https://docs.google.com/forms/d/e/${F.FORM_ID}/formResponse`;

const K = { player: "bridge-entry-player", draft: "bridge-entry-draft", pending: "bridge-entry-pending", practice: "bridge-entry-practice" };
const store = {
  get(k, area = localStorage) { try { return JSON.parse(area.getItem(k)); } catch { return null; } },
  set(k, v, area = localStorage) { try { area.setItem(k, JSON.stringify(v)); } catch { /* not kept */ } },
  del(k, area = localStorage) { try { area.removeItem(k); } catch { /* fine */ } },
};

const $ = (s) => document.querySelector(s);
const FIELDS = ["hand", "hcp", "won", "declarer", "level", "suit", "tricks", "doubled", "score"];

let player = store.get(K.player);
// draft.v = the values; draft.mine = fields the player set themselves (never overwritten).
// A draft left from an earlier night is dropped (6 hours untouched).
let draft = store.get(K.draft);
if (!draft || !draft.v || Date.now() - (draft.at || 0) > 6 * 3600 * 1000) draft = { v: {}, mine: {} };
let sheetRows = null;           // the sheet as last read (with header)
let practiceRows = store.get(K.practice, sessionStorage) || [];
let model = null;
let busy = false;
let confirmWarnings = false;    // warnings shown once; the next tap sends anyway

// ---------------------------------------------------------------------------
// Reading the sheet
// ---------------------------------------------------------------------------
const allRows = () => (sheetRows ? [...sheetRows, ...practiceRows] : null);
const records = () => (model ? model.records : []);

async function load(quiet = false) {
  if (!quiet) $("#board-status").textContent = "Updating…";
  try {
    sheetRows = await readSheet();
    model = buildModel(allRows(), new Date());
    $("#board-status").textContent = `updated ${fmtClock(Date.now())}`;
  } catch (err) {
    $("#board-status").textContent = "can't reach the scoresheet";
    console.warn("[enter] sheet read failed:", err);
  }
  renderBoard();
  if (player) { autofill(); renderForm(); }
  await checkPending();
}

// ---------------------------------------------------------------------------
// The scores at the top
// ---------------------------------------------------------------------------
function renderBoard() {
  const grid = $("#board");
  grid.textContent = "";
  const tonight = model ? S.tonightRecords(model.records) : [];
  const per = {}; PLAYERS.forEach((p) => (per[p] = 0));
  tonight.forEach((r) => { if (r.player in per) per[r.player] += r.score; });
  $("#board-title").textContent = tonight.length ? "Tonight" : "Tonight (no hands yet)";
  const label = model ? model.roundLabel : "Round";
  PLAYERS.forEach((p) => {
    const d = document.createElement("div");
    d.className = "p";
    d.style.setProperty("--pc", `var(--c-${p.toLowerCase()})`);
    const n = document.createElement("div"); n.className = "n"; n.textContent = p;
    const v = document.createElement("div"); v.className = "v"; v.textContent = model ? fmtNum(per[p]) : "–";
    const r = document.createElement("div"); r.className = "r";
    r.textContent = model ? `${label.replace("Round ", "R")} ${fmtNum(model.roundTotal[p] || 0)}` : "";
    d.append(n, v, r);
    grid.append(d);
  });
  const hand = S.cleanEntry(draft.v).hand;
  const prog = $("#hand-progress");
  if (model && hand) {
    const pr = S.handProgress(model.records, hand, PLAYERS);
    prog.textContent = !pr.in.length ? `Hand ${hand}: nobody has entered it yet.`
      : !pr.waiting.length ? `Hand ${hand}: all four in ✓`
      : `Hand ${hand}: waiting for ${pr.waiting.join(", ")}.`;
  } else prog.textContent = "";
}

// ---------------------------------------------------------------------------
// Filling in what's already known (never over the player's own answers)
// ---------------------------------------------------------------------------
let autoFrom = [];
let autoKeys = new Set();

function autofill() {
  const recs = records();
  // The hand number follows the sheet only until the player starts filling in.
  if (!Object.keys(draft.mine).length) {
    const h = S.suggestHand(recs, player);
    if (h) draft.v.hand = h;
  }
  // Clear everything the player didn't set themselves, so nothing filled in
  // for one hand (even before a refresh) carries into another.
  FIELDS.forEach((k) => { if (k !== "hand" && !draft.mine[k]) delete draft.v[k]; });
  autoKeys = new Set(); autoFrom = [];
  const hand = S.cleanEntry(draft.v).hand;
  if (hand) {
    const partner = S.partnerFor(recs, hand, player, PLAYERS);
    const pre = S.prefill(recs, hand, player, partner);
    Object.entries(pre.values).forEach(([k, val]) => {
      if (!draft.mine[k] && val !== null && val !== undefined && val !== "") { draft.v[k] = val; autoKeys.add(k); }
    });
    autoFrom = pre.from;
  }
  // Tricks made defaults to "just made" once a level is chosen.
  if (draft.v.level && !draft.mine.tricks && !draft.v.tricks) { draft.v.tricks = Number(draft.v.level) + 6; autoKeys.add("tricks"); }
  if (draft.v.won === "Yes" && !draft.v.doubled) draft.v.doubled = "No";
  saveDraft();
}

function saveDraft() { draft.at = Date.now(); store.set(K.draft, draft); }

// ---------------------------------------------------------------------------
// The form
// ---------------------------------------------------------------------------
function nameButtons(box, onPick) {
  box.textContent = "";
  PLAYERS.forEach((p) => {
    const b = document.createElement("button");
    b.type = "button"; b.dataset.value = p; b.textContent = p;
    if (onPick) b.addEventListener("click", () => onPick(p));
    box.append(b);
  });
}

function renderForm() {
  $("#as-name").textContent = player;
  ["hand", "hcp", "tricks", "score"].forEach((k) => {
    const el = $(`#f-${k}`);
    const val = draft.v[k] ?? "";
    if (document.activeElement !== el) el.value = val;
    el.classList.toggle("auto", autoKeys.has(k) && !draft.mine[k]);
  });
  document.querySelectorAll("[data-group]").forEach((g) => {
    const k = g.dataset.group;
    g.querySelectorAll("button").forEach((b) => {
      b.setAttribute("aria-pressed", String(String(draft.v[k] ?? "") === b.dataset.value));
      b.classList.toggle("auto", autoKeys.has(k) && !draft.mine[k]);
    });
  });
  $("#contract").hidden = draft.v.won !== "Yes";
  const note = $("#filled-note");
  const filled = [...autoKeys].filter((k) => k !== "hand" && !draft.mine[k]);
  note.hidden = !filled.length || !autoFrom.length;
  if (!note.hidden) note.textContent = `Filled in from ${autoFrom.join(" and ")}'s entry — check, then send.`;
  renderBoard();
}

function setField(k, val) {
  draft.v[k] = val;
  draft.mine[k] = true;
  confirmWarnings = false;
  hideProblems();
  if (k === "hand") autofill();
  if (k === "level" && !draft.mine.tricks) { draft.v.tricks = Number(val) + 6; autoKeys.add("tricks"); }
  if (k === "won" && val === "Yes" && !draft.v.doubled) draft.v.doubled = "No";
  saveDraft();
  renderForm();
}

function wireForm() {
  nameButtons($("#declarer-buttons"));
  document.querySelectorAll("[data-group]").forEach((g) => {
    g.addEventListener("click", (e) => {
      const b = e.target.closest("button[data-value]");
      if (b) setField(g.dataset.group, b.dataset.value);
    });
  });
  ["hand", "hcp", "tricks", "score"].forEach((k) => {
    const el = $(`#f-${k}`);
    el.addEventListener("input", () => {
      el.value = el.value.replace(/[^\d]/g, "");
      draft.v[k] = el.value; draft.mine[k] = true; confirmWarnings = false; hideProblems();
      saveDraft();
    });
    el.addEventListener("change", () => { if (k === "hand") { autofill(); } renderForm(); });
  });
  document.querySelectorAll("[data-step]").forEach((b) => b.addEventListener("click", () => {
    const k = b.dataset.step;
    const cur = Number(draft.v[k]) || (k === "tricks" ? 6 + (Number(draft.v.level) || 1) : 0);
    const lim = k === "tricks" ? [1, 13] : [1, 1e6];
    setField(k, Math.min(lim[1], Math.max(lim[0], cur + Number(b.dataset.by))));
  }));
  $("#entry").addEventListener("submit", (e) => { e.preventDefault(); send(); });
  $("#as-change").addEventListener("click", () => showPicker());
  $("#backup-link").href = CONFIG.FORM_URL;
  $("#practice-clear").addEventListener("click", () => {
    practiceRows = []; store.del(K.practice, sessionStorage);
    $("#practice-clear").hidden = true;
    if (sheetRows) model = buildModel(allRows(), new Date());
    autofill(); renderForm();
  });
}

function showPicker() {
  $("#main").hidden = true;
  $("#who-pick").hidden = false;
  nameButtons($("#who-buttons"), (p) => {
    if (p !== player) { draft = { v: {}, mine: {} }; saveDraft(); }
    player = p; store.set(K.player, p);
    $("#who-pick").hidden = true; $("#main").hidden = false;
    autofill(); renderForm();
  });
}

function showProblems(kind, items) {
  const box = $("#problems");
  box.className = `problems ${kind}`;
  box.textContent = "";
  if (kind === "warnings") {
    const p = document.createElement("p"); p.style.margin = "0 0 4px";
    p.textContent = "Worth a second look:"; box.append(p);
  }
  const ul = document.createElement("ul");
  items.forEach((t) => { const li = document.createElement("li"); li.textContent = t; ul.append(li); });
  box.append(ul);
  if (kind === "warnings") {
    const p = document.createElement("p"); p.style.margin = "4px 0 0";
    p.textContent = "Fix it, or press Send again to send it as it is."; box.append(p);
  }
  box.hidden = false;
}
function hideProblems() { $("#problems").hidden = true; }

function status(kind, text, action) {
  const box = $("#status");
  box.className = `status ${kind || ""}`;
  box.textContent = text;
  if (action) {
    const b = document.createElement("button");
    b.type = "button"; b.className = "link-btn"; b.textContent = action.label;
    b.addEventListener("click", action.run);
    box.append(document.createElement("br"), b);
  }
  box.hidden = false;
}

// ---------------------------------------------------------------------------
// Sending
// ---------------------------------------------------------------------------
function describe(e) {
  const c = e.won === "Yes" ? `, ${e.declarer} in ${e.level}${S.SUIT_SYMBOL[e.suit]}${e.doubled !== "No" ? (e.doubled === "Doubled" ? " X" : " XX") : ""}, ${e.tricks} tricks` : ", defending";
  return `hand ${e.hand}: ${e.hcp} HCP${c}, ${fmtNum(e.score)} points`;
}

function nextHand(entry) {
  draft = { v: {}, mine: {} };
  saveDraft();
  autoKeys = new Set();
  autofill(); renderForm();
  $("#f-hcp").focus({ preventScroll: true });
}

async function send() {
  if (busy) return;
  const partner = S.partnerFor(records(), S.cleanEntry(draft.v).hand, player, PLAYERS);
  const check = S.checkEntry({ ...draft.v, player }, { players: PLAYERS, partner });
  if (!check.ok) { showProblems("errors", check.errors); return; }
  if (check.warnings.length && !confirmWarnings) { confirmWarnings = true; showProblems("warnings", check.warnings); return; }
  hideProblems();
  const e = check.entry;

  // Sent already and not yet seen on the sheet: never send it twice.
  const pend = store.get(K.pending);
  if (pend && pend.player === player && pend.entry.hand === e.hand) {
    status("bad", `Hand ${e.hand} has already been sent (${fmtClock(pend.at)}) and the page is waiting to see it on the scoresheet, so it wasn't sent again.`,
      { label: "Check again", run: () => confirmArrival(pend.entry, 3) });
    return;
  }

  busy = true; $("#send").disabled = true;
  status("", "Checking the scoresheet…");
  try {
    try {
      sheetRows = await readSheet();
      model = buildModel(allRows(), new Date());
    } catch (err) {
      status("bad", "Can't reach the scoresheet, so nothing was sent. Check the internet connection and press Send again. Your entry is kept.");
      return;
    }
    const dup = S.findDuplicate(records(), e.hand, player);
    if (dup) {
      status("bad", `You've already entered hand ${e.hand} (at ${fmtClock(dup.tsMs)}, ${dup.hcp} HCP, ${fmtNum(dup.score)} points), so this wasn't sent. Wrong hand number? Change it. Wrong entry? Fix it in the Google Sheet.`);
      renderBoard();
      return;
    }

    if (!LIVE) {
      practiceRows.push(S.practiceRow(e, new Date()));
      store.set(K.practice, practiceRows, sessionStorage);
      model = buildModel(allRows(), new Date());
      $("#practice-clear").hidden = false;
      status("ok", `Practice ✓ This would have sent ${describe(e)}. Nothing went to the scoresheet.`);
      console.info("[enter] practice — would post", S.formBody(e, F));
      nextHand(e);
      return;
    }

    store.set(K.pending, { entry: e, player, at: Date.now() });
    try {
      await fetch(POST_URL, { method: "POST", mode: "no-cors", body: new URLSearchParams(S.formBody(e, F)) });
    } catch {
      // The send may or may not have reached Google: look before doing anything else.
      status("", "The connection dropped while sending. Checking whether it got through…");
      await confirmArrival(e, 4);
      return;
    }
    status("", `Sent ${describe(e)}. Checking it has reached the scoresheet…`);
    await confirmArrival(e, 12);
  } finally {
    busy = false; $("#send").disabled = false;
  }
}

/** Read the sheet back until the row shows up (Google's own reply is unreadable). */
async function confirmArrival(e, tries) {
  let readOk = false;
  for (let i = 0; i < tries; i += 1) {
    await new Promise((r) => setTimeout(r, i === 0 ? 2500 : 4000));
    try {
      sheetRows = await readSheet();
      model = buildModel(allRows(), new Date());
      readOk = true;
    } catch { continue; }
    if (S.findDuplicate(records(), e.hand, player)) {
      store.del(K.pending);
      status("ok", `✓ Hand ${e.hand} is on the scoresheet.`);
      // Move on, unless the player has already started on another hand.
      if (S.cleanEntry(draft.v).hand === e.hand) nextHand(e);
      else renderBoard();
      return true;
    }
  }
  const pend = store.get(K.pending);
  // Rows normally show within seconds. Only once the sheet has been read and
  // the row has been missing for two minutes is a second send offered.
  if (readOk && pend && Date.now() - pend.at > 2 * 60000) {
    status("bad", `Hand ${e.hand} still isn't on the scoresheet, so it didn't get through.`,
      { label: "Send it again", run: () => { store.del(K.pending); send(); } });
    return false;
  }
  status("bad", `Hand ${e.hand} isn't showing on the scoresheet yet. Please don't send it again. Wait a minute, then check again. If it still isn't there, use the old Google Form below.`,
    { label: "Check again", run: () => confirmArrival(e, 3) });
  return false;
}

/** After a refresh mid-send: settle a send that hadn't been confirmed. */
async function checkPending() {
  const p = store.get(K.pending);
  if (!p || p.player !== player || busy) return;
  if (Date.now() - p.at > 30 * 60000) { store.del(K.pending); return; }
  if (S.findDuplicate(records(), p.entry.hand, player)) {
    store.del(K.pending);
    if (S.cleanEntry(draft.v).hand === p.entry.hand) nextHand(p.entry);
    return;
  }
  status("bad", `Hand ${p.entry.hand} was sent at ${fmtClock(p.at)} but isn't showing on the scoresheet yet. Please don't send it again yet.`,
    { label: "Check again", run: () => confirmArrival(p.entry, 3) });
}

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------
$("#practice-banner").hidden = LIVE;
$("#practice-clear").hidden = !practiceRows.length;
wireForm();
renderBoard();
if (player && PLAYERS.includes(player)) { $("#main").hidden = false; renderForm(); }
else { player = null; showPicker(); }
load();
setInterval(() => { if (!busy && !document.hidden) load(true); }, CONFIG.REFRESH_MS || 60000);
document.addEventListener("visibilitychange", () => { if (!document.hidden && !busy) load(true); });
