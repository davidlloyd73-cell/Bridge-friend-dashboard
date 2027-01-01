// =============================================================================
// puzzle-ui.js — draws the hub's "Bridge problem" window from bridge-puzzle.js.
// One problem at a time: answer it (a bid from the bidding box, or a card from
// your hand), see whether you were right and why, then "Next problem".
//
// hub.html?p=<number> opens that problem number, so anyone can say "problem
// 4821 looks wrong" and it can be reproduced exactly.
// =============================================================================

import {
  makeProblem, legalBids, bidText, parseCard, cardId, rankStr, SYM, SEAT_NAME,
  TYPES,
} from "./bridge-puzzle.js?v=20270101a";
import { CONFIG } from "./config.js?v=20270101a";
import * as srs from "./srs.js?v=20270101a";
import { createLog } from "./puzzle-log.js?v=20270101a";

const STORE = "bridgePuzzleStreak";
const K_PLAYER = "bridgePuzzlePlayer";
const K_RULEMAP = "bridgePuzzleRuleMap";
// The rule map is rebuilt whenever the site version changes (this file's ?v=).
const MAP_VERSION = new URL(import.meta.url).search || "dev";
const RED = new Set([1, 2]); // diamonds, hearts

function h(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

/** Like h(), but hearts and diamonds in the text (the symbol and any rank or
 *  word that follows directly) come out red, as on the cards. */
function rich(tag, cls, text) {
  const n = h(tag, cls);
  String(text).split(/([♥♦](?:10|[AKQJ2-9])?)/).forEach((part, i) => {
    if (part) n.appendChild(i % 2 ? h("span", "pz-red", part) : document.createTextNode(part));
  });
  return n;
}

/** A call or card label with a red suit symbol where needed. */
function label(text, strain) {
  const span = h("span", RED.has(strain) ? "pz-red" : null, text);
  return span;
}
function callNode(call) {
  if (call === "P") return h("span", "pz-pass", "Pass");
  if (call === "X") return h("span", "pz-dbl", "Dbl");
  const strain = "CDHSN".indexOf(call[1]);
  return label(bidText(call), strain);
}

/** The first trick laid out as at the table: North at the top, you (South)
 *  at the bottom, the winning card ringed. For declarer problems that say
 *  which cards were played (p.played). */
function trickTable(pl) {
  const box = h("div", "pz-table");
  box.setAttribute("role", "img");
  const win = pl.you > pl.dummy ? "S" : "N";
  const seats = [["N", "North · dummy", pl.dummy], ["W", "West · led", pl.lead], ["E", "East", pl.east], ["S", "South · you", pl.you]];
  box.setAttribute("aria-label", "The first trick: " + seats.map(([, name, r]) => `${name} ${SYM[pl.suit]}${rankStr(r)}`).join(", "));
  seats.forEach(([k, name, r]) => {
    const cell = h("div", `pz-seatcell pz-at-${k}${k === win ? " pz-won" : ""}`);
    cell.appendChild(h("span", "pz-seatname", name));
    cell.appendChild(h("span", "pz-played" + (RED.has(pl.suit) ? " pz-red" : ""), `${SYM[pl.suit]}${rankStr(r)}`));
    if (k === win) cell.appendChild(h("span", "pz-wontag", "wins"));
    box.appendChild(cell);
  });
  box.appendChild(h("div", "pz-felt", "Trick 1"));
  return box;
}

// ---- Streak (this device only; storage can be unavailable) ----------------
function readStreak() {
  try { return JSON.parse(localStorage.getItem(STORE)) || { run: 0, best: 0, right: 0, tried: 0 }; }
  catch { return { run: 0, best: 0, right: 0, tried: 0 }; }
}
function saveStreak(s) { try { localStorage.setItem(STORE, JSON.stringify(s)); } catch { /* private mode */ } }

// ---- Pieces -----------------------------------------------------------------
const who = (p, seat) => (seat === p.you ? "You" : seat === (p.you + 2) % 4 ? "Partner" : seat === p.dummySeat ? "Dummy" : "");

function auctionTable(p) {
  const t = h("table", "pz-auction");
  const head = h("tr");
  for (let seat = 0; seat < 4; seat++) {
    const th = h("th");
    th.appendChild(h("span", "pz-seat", SEAT_NAME[seat]));
    const tag = who(p, seat);
    if (tag) th.appendChild(h("span", "pz-who", tag));
    if (seat === p.dealer) th.appendChild(h("span", "pz-dealer", "Dealer"));
    if (seat === p.you) th.classList.add("pz-me");
    head.appendChild(th);
  }
  const thead = h("thead"); thead.appendChild(head); t.appendChild(thead);
  const body = h("tbody");
  const cells = Array(p.dealer).fill(null).concat(p.calls);
  if (p.kind === "bid") cells.push("?");
  for (let i = 0; i < cells.length; i += 4) {
    const tr = h("tr");
    for (let j = 0; j < 4; j++) {
      const td = h("td");
      const c = cells[i + j];
      if (c === "?") { td.className = "pz-ask"; td.textContent = "?"; }
      else if (c) td.appendChild(callNode(c));
      tr.appendChild(td);
    }
    body.appendChild(tr);
  }
  t.appendChild(body);
  return t;
}

/** A hand by suit. In a card-play problem the cards are buttons. */
function handBlock(title, hand, opts = {}) {
  const box = h("div", "pz-hand");
  box.appendChild(h("div", "pz-hand-title", `${title} · ${hand.hcp} pts`));
  [3, 2, 1, 0].forEach((s) => {
    const row = h("div", "pz-suit");
    row.appendChild(label(SYM[s], s)).classList.add("pz-sym");
    const cards = h("span", "pz-cards");
    if (!hand.suits[s].length) cards.appendChild(h("span", "pz-void", "—"));
    hand.suits[s].forEach((r) => {
      if (opts.onPick) {
        const b = h("button", "pz-card" + (RED.has(s) ? " pz-red" : ""), rankStr(r));
        b.type = "button";
        b.dataset.card = cardId(s, r);
        b.setAttribute("aria-label", `${rankStr(r)} of ${["clubs", "diamonds", "hearts", "spades"][s]}`);
        if (opts.follow !== undefined && s !== opts.follow) b.disabled = true; // must follow suit
        b.addEventListener("click", () => opts.onPick(cardId(s, r)));
        cards.appendChild(b);
      } else {
        cards.appendChild(h("span", "pz-rank", rankStr(r)));
      }
    });
    row.appendChild(cards);
    box.appendChild(row);
  });
  return box;
}

/** Declarer problems: just the one suit, dummy above you, every card tappable. */
function suitBlock(p, onPick) {
  const box = h("div", "pz-suitplay");
  [["Dummy (North)", p.dummyCards, "D"], ["You (South)", p.youCards, "Y"]].forEach(([title, cards, who]) => {
    const row = h("div", "pz-hand");
    row.appendChild(h("div", "pz-hand-title", title));
    const line = h("div", "pz-suit");
    line.appendChild(label(SYM[p.suit], p.suit)).classList.add("pz-sym");
    const wrap = h("span", "pz-cards");
    cards.forEach((r) => {
      const b = h("button", "pz-card" + (RED.has(p.suit) ? " pz-red" : ""), rankStr(r));
      b.type = "button";
      b.dataset.card = `${who}:${r}`;
      b.setAttribute("aria-label", `${rankStr(r)} from ${who === "Y" ? "your hand" : "dummy"}`);
      if (p.leadFrom && p.leadFrom !== who) b.disabled = true; // on lead in the other hand
      b.addEventListener("click", () => onPick(`${who}:${r}`));
      wrap.appendChild(b);
    });
    line.appendChild(wrap);
    row.appendChild(line);
    box.appendChild(row);
  });
  return box;
}

function biddingBox(p, onPick) {
  const legal = new Set(legalBids(p.calls));
  const box = h("div", "pz-box");
  box.setAttribute("role", "group");
  box.setAttribute("aria-label", "Bidding box");
  for (let level = 1; level <= 7; level++) {
    const row = h("div", "pz-box-row");
    let any = false;
    for (let s = 0; s <= 4; s++) {
      const call = `${level}${"CDHSN"[s]}`;
      const b = h("button", "pz-bid");
      b.type = "button";
      b.dataset.call = call;
      b.appendChild(label(`${level}${SYM[s]}`, s));
      if (!legal.has(call)) b.disabled = true; else any = true;
      b.addEventListener("click", () => onPick(call));
      row.appendChild(b);
    }
    if (any) box.appendChild(row);
  }
  const row = h("div", "pz-box-calls");
  const pass = h("button", "pz-bid pz-bid-pass", "Pass");
  pass.type = "button";
  pass.dataset.call = "P";
  pass.addEventListener("click", () => onPick("P"));
  row.appendChild(pass);
  const dbl = h("button", "pz-bid pz-bid-dbl", "Double");
  dbl.type = "button";
  dbl.dataset.call = "X";
  if (!legal.has("X")) dbl.disabled = true;
  dbl.addEventListener("click", () => onPick("X"));
  row.appendChild(dbl);
  box.appendChild(row);
  return box;
}

function answerText(p, a) {
  if (p.kind === "bid") return bidText(a);
  if (p.kind === "choice") return `${a}${p.unit || ""}`;
  if (p.kind === "suit") {
    const [who, r] = a.split(":");
    return `${SYM[p.suit]}${rankStr(Number(r))} from ${who === "Y" ? "your hand" : "dummy"}`;
  }
  const c = parseCard(a);
  return `${SYM[c.s]}${rankStr(c.r)}`;
}

// ---- Which rule each type of problem tests (worked out once per version) ------
function loadRuleMap() {
  try {
    const c = JSON.parse(localStorage.getItem(K_RULEMAP));
    if (c && c.v === MAP_VERSION && c.map && Object.keys(c.map).length) return c.map;
  } catch { /* fall through and rebuild */ }
  const map = srs.buildRuleMap(makeProblem, TYPES);
  try { localStorage.setItem(K_RULEMAP, JSON.stringify({ v: MAP_VERSION, map })); } catch { /* private mode */ }
  return map;
}

const REASON = {
  again: "Back again: you missed this rule a few problems ago",
  due: "Due for review",
  replay: "The hand you missed last time, once more",
  new: "A rule you haven't met yet",
  practice: "Nothing due, so practice on your trickiest rule",
  link: "Opened from a link",
};

// ---- The window ----------------------------------------------------------------
export function initPuzzle(host, meta) {
  if (!host) return;
  initPopOut(host);

  const players = CONFIG.PLAYERS;
  const store = (() => { try { return window.localStorage; } catch { return null; } })()
    || { getItem: () => null, setItem: () => {} };
  const log = createLog({ config: CONFIG, storage: store, fetchFn: (...a) => fetch(...a) });
  const session = srs.newSession();
  const ruleMap = loadRuleMap();
  let player = (() => { const p = store.getItem(K_PLAYER); return players.includes(p) ? p : null; })();

  // "Playing as …" and the counts sit above the problem; progress goes below it.
  const bar = h("div", "pz-bar");
  host.before(bar);
  const panels = h("div", "pz-panels");
  const mine = h("details", "pz-panel");
  mine.appendChild(h("summary", null, "My progress"));
  const mineBody = h("div", "pz-panel-body");
  mine.appendChild(mineBody);
  const group = h("details", "pz-panel");
  group.appendChild(h("summary", null, "The four of us"));
  const groupBody = h("div", "pz-panel-body");
  group.appendChild(groupBody);
  panels.appendChild(mine);
  panels.appendChild(group);
  host.after(panels);

  // A problem number in the address (hub.html?p=4821, or ?p=…&t=type for one
  // dealt for a rule) opens that exact problem first.
  const q = new URLSearchParams(location.search);
  let fromUrl = Number(q.get("p"));
  const urlType = q.get("t");
  if (!Number.isInteger(fromUrl) || fromUrl <= 0) fromUrl = 0;

  const today = () => srs.dayOf(Date.now());
  const history = () => srs.replay(log.rows(), player);
  const newSeed = () => 1 + Math.floor(Math.random() * 999999);

  function setPlayer(name) {
    player = name;
    try { store.setItem(K_PLAYER, name); } catch { /* private mode */ }
    session.n = 0; session.requeue = []; session.recent = [];
    paintBar(); paintPanels(); next();
  }

  function askWho() {
    player = null;
    paintBar(); paintPanels();
    host.textContent = "";
    if (meta) meta.textContent = "";
    host.appendChild(h("p", "pz-question", "Who's playing?"));
    host.appendChild(h("p", "pz-hint muted", "So the problems you find hard come back to you. Asked once on this device."));
    const row = h("div", "pz-who-row");
    players.forEach((name) => {
      const b = h("button", "pz-who-btn", name);
      b.type = "button";
      b.addEventListener("click", () => setPlayer(name));
      row.appendChild(b);
    });
    host.appendChild(row);
  }

  function paintBar() {
    bar.textContent = "";
    if (!player) return;
    const who = h("p", "pz-playing");
    who.appendChild(document.createTextNode("Playing as "));
    who.appendChild(h("strong", null, player));
    who.appendChild(document.createTextNode(" · "));
    const change = h("button", "pz-link", "Change");
    change.type = "button";
    change.addEventListener("click", askWho);
    who.appendChild(change);
    bar.appendChild(who);
    const s = srs.summary(history(), today(), ruleMap);
    bar.appendChild(h("p", "pz-counts", `Due today: ${s.due} · New: ${s.newLeft} · Learnt: ${s.learnt}`));
    const st = log.status();
    let note = "";
    if (!st.saved) note = "This browser won't keep your answers (private mode?), so progress lasts only until the page is closed.";
    else if (!st.shared) note = "Saved on this device only: the shared log isn't set up yet.";
    else if (st.pending) note = `${st.pending} answer${st.pending === 1 ? "" : "s"} waiting to reach the shared log.`;
    if (note) bar.appendChild(h("p", "pz-note muted", note));
  }

  function table(headings, rows) {
    const wrap = h("div", "pz-table-wrap");
    const t = h("table", "pz-table");
    const tr = h("tr");
    headings.forEach((x) => tr.appendChild(h("th", null, x)));
    const thead = h("thead"); thead.appendChild(tr); t.appendChild(thead);
    const body = h("tbody");
    rows.forEach((cells) => {
      const r = h("tr");
      cells.forEach((c) => r.appendChild(h("td", null, c)));
      body.appendChild(r);
    });
    t.appendChild(body);
    wrap.appendChild(t);
    return wrap;
  }
  const pct = (right, tried) => (tried ? `${Math.round((100 * right) / tried)}% (${right}/${tried})` : "–");

  function paintPanels() {
    panels.hidden = !player;
    if (!player) return;
    const day = today();
    const list = srs.progressList(history());
    mineBody.textContent = "";
    if (!list.length) mineBody.appendChild(h("p", "muted", "Nothing yet. Answer a problem and it will show up here."));
    else {
      mineBody.appendChild(h("p", "pz-note muted", `Weakest first. Steps run 0 to ${srs.LADDER_DAYS.length - 1}; a rule is learnt from step ${srs.LEARNT_STEP}.`));
      mineBody.appendChild(table(["Rule", "Step", "Right", "Next"],
        list.map((st) => [st.rule, String(st.step), pct(st.right, st.tried), srs.dayLabel(st.dueDay, day)])));
    }
    groupBody.textContent = "";
    const g = srs.groupTable(log.rows(), players);
    groupBody.appendChild(table(["Player", "Answered", "Right", "Learnt", "Working on"],
      g.map((x) => [x.player, String(x.answered), pct(x.right, x.answered), String(x.learnt), x.weakest || (x.answered ? "Nothing sticking out" : "Not started")])));
    if (!log.shared) groupBody.appendChild(h("p", "pz-note muted", "Only answers given on this device are shown until the shared log is set up."));
  }

  /** Choose and deal the next problem for the current player. */
  function next() {
    let p = null, reason = "";
    if (fromUrl) {
      p = srs.dealByNumber(fromUrl, urlType, makeProblem, TYPES);
      reason = "link";
      fromUrl = 0;
    } else {
      const plan = srs.pickNext({ hist: history(), today: today(), session, ruleMap });
      reason = plan.reason;
      if (plan.reason === "replay") p = srs.dealByNumber(plan.seed, plan.type, makeProblem, TYPES);
      else if (plan.rule) p = srs.dealForRule(plan.rule, ruleMap, makeProblem);
      // A logged hand that no longer deals the same rule (the problems have
      // changed since) is not worth replaying: fall back to its rule.
      if (plan.reason === "replay" && (!p || p.card !== plan.rule)) p = srs.dealForRule(plan.rule, ruleMap, makeProblem);
    }
    if (!p) { p = makeProblem(newSeed()); reason = ""; }
    show(p, reason);
  }

  function show(p, reason) {
    host.textContent = "";
    if (!p) { host.appendChild(h("p", "muted", "Couldn't deal a problem. Try again.")); return; }
    const typed = p.seed >= srs.TYPED_SEED_MIN;
    if (meta) {
      meta.textContent = `Problem ${p.seed}${typed ? ` (${p.type})` : ""} · ${p.tag}`;
      meta.title = `Reopen with hub.html?p=${p.seed}${typed ? `&t=${p.type}` : ""}`;
    }
    const shownAt = Date.now();
    if (REASON[reason]) host.appendChild(h("p", "pz-reason", REASON[reason]));

    const q = rich("p", "pz-question", p.kind === "bid" ? "What do you bid?" : p.question);
    host.appendChild(q);

    if (p.contract) host.appendChild(h("p", "pz-contract", `Contract: ${p.contract}. You are ${p.kind === "suit" ? "declarer" : SEAT_NAME[p.you]}.`));
    if (p.calls) host.appendChild(auctionTable(p));

    let answered = false;
    const pickCard = (id) => answer(id);
    if (p.kind === "choice") {
      const opts = h("div", "pz-options");
      p.options.forEach((o) => {
        const b = rich("button", "pz-opt", `${o}${p.unit || ""}`);
        b.type = "button";
        b.dataset.opt = o;
        b.addEventListener("click", () => answer(o));
        opts.appendChild(b);
      });
      if (p.played) host.appendChild(trickTable(p.played));
      if (p.hand) {
        const hands = h("div", "pz-hands");
        if (p.dummyHand) hands.appendChild(handBlock("Dummy (North)", p.dummyHand));
        hands.appendChild(handBlock(p.dummyHand ? "Your hand (South)" : "Your hand", p.hand));
        host.appendChild(hands);
        if (p.note) host.appendChild(h("p", "pz-hint muted", p.note));
      }
      host.appendChild(opts);
    } else if (p.kind === "suit") {
      host.appendChild(suitBlock(p, pickCard));
    } else {
      const hands = h("div", "pz-hands");
      if (p.dummyHand) hands.appendChild(handBlock(`Dummy (${SEAT_NAME[p.dummySeat]})`, p.dummyHand));
      hands.appendChild(handBlock(`Your hand (${SEAT_NAME[p.you]})`, p.hand,
        p.kind === "play" ? { onPick: pickCard, follow: p.follow } : {}));
      host.appendChild(hands);
    }

    if (p.trick) {
      const tr = h("p", "pz-trick");
      tr.appendChild(document.createTextNode("This trick: "));
      p.trick.forEach((t, i) => {
        const c = parseCard(t.card);
        if (i) tr.appendChild(document.createTextNode(", "));
        const role = t.seat === p.dummySeat ? " (dummy)" : t.seat === p.declarer ? " (declarer)" : t.seat === (p.you + 2) % 4 ? " (partner)" : "";
        tr.appendChild(document.createTextNode(`${SEAT_NAME[t.seat]}${role} `));
        tr.appendChild(label(`${SYM[c.s]}${rankStr(c.r)}`, c.s));
      });
      tr.appendChild(document.createTextNode(", you ?"));
      host.appendChild(tr);
    }

    if (p.kind === "bid") host.appendChild(biddingBox(p, (c) => answer(c)));
    else if (p.kind !== "choice") host.appendChild(h("p", "pz-hint muted", p.kind === "suit" ? (p.leadFrom ? `Tap the card you'd lead from ${p.leadFrom === "Y" ? "your hand" : "dummy"}.` : "Tap the card you'd play first, from either hand.") : p.follow !== undefined ? "Tap a card in your hand (you must follow suit)." : "Tap a card in your hand."));

    const fb = h("div", "pz-feedback");
    fb.setAttribute("aria-live", "polite");
    host.appendChild(fb);

    function answer(choice) {
      if (answered) return;
      answered = true;
      const right = p.answers.includes(choice);
      const st = readStreak();
      st.tried += 1;
      if (right) { st.right += 1; st.run += 1; st.best = Math.max(st.best, st.run); } else st.run = 0;
      saveStreak(st);

      // The log: one row per answer, and the schedule is whatever replaying it gives.
      const day = today();
      const prev = history().rules.get(p.card);
      const before = prev ? { ...prev } : null;
      const now = Date.now();
      log.add({
        ts: now, player, rule: p.card, type: p.type, seed: p.seed, correct: right,
        answer: String(choice), secs: Math.round((now - shownAt) / 100) / 10,
      });
      srs.noteAnswer(session, p.card, right);
      const after = history().rules.get(p.card);

      host.querySelectorAll("button.pz-bid, button.pz-card, button.pz-opt").forEach((b) => {
        const v = b.dataset.call || b.dataset.card || b.dataset.opt;
        if (v === choice) b.classList.add(right ? "pz-right" : "pz-wrong");
        if (v === p.best) b.classList.add("pz-right");
        b.disabled = true;
      });

      fb.textContent = "";
      fb.className = "pz-feedback " + (right ? "is-right" : "is-wrong");
      const verdict = right
        ? (p.answers.length > 1 && choice !== p.best ? `✓ Right (${answerText(p, p.best)} is the usual card).` : "✓ Right.")
        : `✗ Not this time: the answer is ${answerText(p, p.best)}.`;
      fb.appendChild(rich("p", "pz-verdict", verdict));
      fb.appendChild(rich("p", "pz-why", p.why));
      fb.appendChild(h("p", "pz-source", p.card + (/^(Card \d|Conventions)/.test(p.card) ? " (Andrew Robson flip chart)" : /^Tip /.test(p.card) ? " (Andrew Robson, Bridge: A Pack of Do's and Don'ts)" : "")));
      if (after) fb.appendChild(h("p", "pz-back", srs.comeBackText(before, after, right, day)));
      const row = h("div", "pz-next-row");
      const nextBtn = h("button", "pz-next", "Next problem →");
      nextBtn.type = "button";
      nextBtn.addEventListener("click", next);
      row.appendChild(nextBtn);
      row.appendChild(h("span", "pz-streak muted", `Streak ${st.run} · best ${st.best} · ${st.right}/${st.tried} right on this device`));
      fb.appendChild(row);
      paintBar(); paintPanels();
      nextBtn.focus({ preventScroll: true });
      if (log.shared) setTimeout(refresh, 20000); // by then the row should have landed
    }
  }

  // ---- Keeping in step with the shared log (never in the way of a problem) ----
  let syncing = false, lastSync = 0;
  async function refresh() {
    if (!log.shared || syncing || Date.now() - lastSync < 15000) return;
    syncing = true; lastSync = Date.now();
    try { await log.sync(); } finally { syncing = false; }
    paintBar(); paintPanels();
  }
  if (log.shared) {
    refresh();
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
  }

  if (player) { paintBar(); paintPanels(); next(); } else askWho();
}

// ---- Pop-out -----------------------------------------------------------------
// Click anywhere in the Bridge problem window and it lifts out of the page and
// grows, with the rest of the hub dimmed behind it. That first click only opens
// it: it never counts as an answer. Close with the button, Esc, or a click on
// the dimmed page. A same-sized placeholder keeps the hub from reshuffling.
function initPopOut(host) {
  const win = host.closest(".win-puzzle");
  const head = win && win.querySelector(".win-head");
  if (!win || !head) return;

  const toggle = h("button", "pz-pop-toggle");
  toggle.type = "button";
  head.appendChild(toggle);

  const backdrop = h("div", "pz-backdrop");
  const holder = h("div", "pz-placeholder");
  holder.setAttribute("aria-hidden", "true");
  let open = false;

  function paint() {
    toggle.textContent = open ? "✕ Close" : "⤢ Bigger";
    toggle.setAttribute("aria-label", open ? "Close the large bridge problem" : "Show the bridge problem larger");
    toggle.setAttribute("aria-expanded", String(open));
  }

  function setOpen(next) {
    if (next === open) return;
    open = next;
    if (open) {
      holder.style.height = `${win.offsetHeight}px`;
      win.after(holder);
      document.body.appendChild(backdrop);
      win.classList.add("is-popped");
      win.setAttribute("role", "dialog");
      win.setAttribute("aria-modal", "true");
      document.documentElement.classList.add("pz-noscroll");
      win.scrollTop = 0;
    } else {
      win.classList.remove("is-popped");
      win.removeAttribute("role");
      win.removeAttribute("aria-modal");
      document.documentElement.classList.remove("pz-noscroll");
      backdrop.remove();
      holder.remove();
    }
    paint();
  }

  // Capture phase, so the opening click is swallowed before a bid or card sees it.
  win.addEventListener("click", (e) => {
    if (e.target.closest(".pz-pop-toggle")) {
      e.stopPropagation();
      setOpen(!open);
      return;
    }
    if (!open) {
      e.stopPropagation();
      e.preventDefault();
      setOpen(true);
    }
  }, true);
  backdrop.addEventListener("click", () => setOpen(false));
  document.addEventListener("keydown", (e) => { if (open && e.key === "Escape") { setOpen(false); toggle.focus(); } });
  paint();
}
