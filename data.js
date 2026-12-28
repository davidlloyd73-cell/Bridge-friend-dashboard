// =============================================================================
// data.js — single source of truth for fetching, parsing, and computing the
// Bridge Friends sheet model. Imported by BOTH app.js (main dashboard) and
// race.js (race-to-50000 page) so the two pages never disagree on totals.
// =============================================================================

import { CONFIG } from "./config.js?v=20261228b";

// ---- Fixed players & their signature colours -------------------------------
// COLORS holds CSS custom-property references, not hex, so every inline style
// follows the light/dark theme with no re-render. The actual values live in
// tokens.css (--c-david … --c-unknown), once per theme. Chart.js draws to a
// canvas and can't read a custom property, so charts call colorHex() instead,
// which resolves the live value (and falls back to the dark-theme hex).
export const PLAYERS = CONFIG.PLAYERS; // ["David","Vivienne","Hamish","Caroline"]
export const COLORS = {
  David: "var(--c-david)",
  Vivienne: "var(--c-vivienne)",
  Hamish: "var(--c-hamish)",
  Caroline: "var(--c-caroline)",
  Unknown: "var(--c-unknown)",
};
const DARK_HEX = {
  David: "#D4A24C", Vivienne: "#2AA198", Hamish: "#E08A4B", Caroline: "#A98BC7", Unknown: "#8898AC",
};
/** The player's colour as a literal hex for the current theme (for canvas drawing). */
export function colorHex(name) {
  const key = DARK_HEX[name] ? name : "Unknown";
  try {
    const v = getComputedStyle(document.documentElement).getPropertyValue(`--c-${key.toLowerCase()}`).trim();
    if (v) return v;
  } catch (e) { /* no DOM (tests): fall through */ }
  return DARK_HEX[key];
}

// Column indices for the raw "Form responses 1" tab, range A:L.
export const COL = {
  TIMESTAMP: 0, // A  dd/mm/yyyy HH:MM:SS
  DATE: 1,      // B  dd/mm/yyyy   (session date)
  HAND: 2,      // C  hand number
  PLAYER: 3,    // D  player name
  HCP: 4,       // E  point count of hand (high-card points)
  WON_AUCTION: 5, // F  Yes/No
  DECLARER: 6,  // G  declarer name or blank
  CONTRACT_LEVEL: 7, // H  bid level 1-7 (blank for defenders)
  SUIT: 8,      // I  Clubs/Diamonds/Hearts/Spades/No Trumps
  TRICKS_MADE: 9, // J  tricks actually won
  DOUBLED: 10,  // K  blank / Doubled / Redoubled
  SCORE: 11,    // L  points scored by that player for the hand
};

// =============================================================================
// Utilities
// =============================================================================

/** Safe number parser: blanks/undefined -> 0, strips commas & spaces. */
export function num(v) {
  if (v === null || v === undefined) return 0;
  const s = String(v).trim().replace(/,/g, "");
  if (s === "") return 0;
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : 0;
}

/** Normalise a player name to one of the fixed four, else "Unknown". */
export function normPlayer(v) {
  const s = String(v ?? "").trim();
  const hit = PLAYERS.find((p) => p.toLowerCase() === s.toLowerCase());
  return hit || "Unknown";
}

// A Google Sheets date "serial": days since 30 Dec 1899. The Form sometimes
// writes a real date VALUE into column B rather than text, and if that cell's
// number format is plain the Sheets API hands us the bare serial ("46242")
// instead of "08/08/2026". Range guard = 1954-2064, which is comfortably wider
// than any bridge session and still excludes hand numbers, scores and HCP.
const SERIAL_EPOCH = { y: 1899, m: 11, d: 30 };
const SERIAL_MIN = 20000;
const SERIAL_MAX = 60000;

/**
 * Parse a UK date string "dd/mm/yyyy" (optionally with " HH:MM:SS") into a Date.
 * Also accepts a Google Sheets date serial number (see above). Never interprets
 * as US mm/dd. Returns null if unparseable.
 */
export function parseUKDate(v) {
  if (v === null || v === undefined) return null;
  const str = String(v).trim();
  if (str === "") return null;

  // Bare number => Sheets serial. Built with the same local-midnight semantics
  // as the dd/mm/yyyy branch below, so both spellings of one day compare equal.
  if (/^\d+(\.\d+)?$/.test(str)) {
    const n = parseFloat(str);
    if (!Number.isFinite(n) || n < SERIAL_MIN || n > SERIAL_MAX) return null;
    const days = Math.floor(n);
    const d = new Date(SERIAL_EPOCH.y, SERIAL_EPOCH.m, SERIAL_EPOCH.d + days);
    // Fractional part = time of day.
    const ms = Math.round((n - days) * 24 * 60 * 60 * 1000);
    if (ms) d.setTime(d.getTime() + ms);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  const [datePart, timePart] = str.split(/\s+/, 2);
  const m = datePart.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/);
  if (!m) return null;
  let [, dd, mm, yyyy] = m;
  dd = parseInt(dd, 10);
  mm = parseInt(mm, 10);
  yyyy = parseInt(yyyy, 10);
  if (yyyy < 100) yyyy += 2000;
  let hh = 0, mi = 0, ss = 0;
  if (timePart) {
    const t = timePart.split(":");
    hh = parseInt(t[0], 10) || 0;
    mi = parseInt(t[1], 10) || 0;
    ss = parseInt(t[2], 10) || 0;
  }
  const d = new Date(yyyy, mm - 1, dd, hh, mi, ss);
  return Number.isNaN(d.getTime()) ? null : d;
}

// ---- The current round (see CONFIG.ROUND in config.js) ----------------------
// Parsed once here so the record-level and session-level filters can never
// drift apart. parseUKDate with no time part gives 00:00 local, which is
// exactly the "inclusive from the start of that day" semantics we want.
// ROUND starts as config.js says, then moves forward on its own: once a round
// has been won and a later night has hands in it, that night opens the next
// round (see rollRounds). ROUND, ROUND_START and ROUND_START_MS are live
// bindings, so every page that imports them sees the round buildModel settled
// on. buildModel resets them to config.js first, so each build starts clean.
const BASE_ROUND = { ...CONFIG.ROUND };
export const ROUND = { ...CONFIG.ROUND };
export let ROUND_START = parseUKDate(CONFIG.ROUND.START);
// Fail CLOSED if START is unparseable: an empty round is obviously wrong at a
// glance, whereas failing open would sweep every session into the round, push
// all four totals past TARGET and have the race page crown a false champion.
export let ROUND_START_MS = ROUND_START ? ROUND_START.getTime() : Infinity;

function setRound(label, start) {
  ROUND.LABEL = label;
  ROUND_START = start;
  ROUND_START_MS = start ? start.getTime() : Infinity;
  ROUND.START = start
    ? `${String(start.getDate()).padStart(2, "0")}/${String(start.getMonth() + 1).padStart(2, "0")}/${start.getFullYear()}`
    : BASE_ROUND.START;
}

/** "Round 2" -> "Round 3". A label with no number just gets "(next)". */
function nextRoundLabel(label) {
  const m = /^(.*?)(\d+)(\D*)$/.exec(label);
  return m ? `${m[1]}${Number(m[2]) + 1}${m[3]}` : `${label} (next)`;
}

/**
 * Is this date inside the current round? Null/unparseable dates are never in
 * the round (the model deliberately tolerates a "(no date)" session).
 *
 * Always ask this about a row's SESSION day, never its raw form date, so a
 * night that runs past midnight falls wholly inside the round or wholly
 * outside it — never half in, with the session's chart point and the round
 * totals disagreeing about the same hands.
 */
export function inRound(date) {
  return !!date && date.getTime() >= ROUND_START_MS;
}

/**
 * Stable per-day identity for a Date, e.g. "2026-08-08". Used as the session
 * key so grouping never depends on how the cell happened to be typed.
 */
export function dayKey(d) {
  if (!d) return null;
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Midnight on the day before `d`, as a fresh Date. */
function previousDay(d) {
  const out = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  out.setDate(out.getDate() - 1);
  return out;
}

// ---- Sessions run past midnight (see CONFIG.SESSION in config.js) -----------
// A session is a night of bridge, not a calendar day: play that carries on past
// midnight is the same night, but the form's date rolls over with the clock.
export const NIGHT_ENDS_AT_HOUR = Number(CONFIG.SESSION?.NIGHT_ENDS_AT_HOUR) || 0;

/** Was this hand submitted in the small hours, before the night is called? */
function isSmallHours(ts) {
  return !!ts && ts.getHours() < NIGHT_ENDS_AT_HOUR;
}

/**
 * Which night a hand belongs to, as a Date at midnight on the session's own
 * day. Normally that's simply the date on the form. It rolls back one day only
 * when BOTH of these hold:
 *
 *   • the submission time says the hand was played in the small hours of the
 *     very day the form names — so the clock and the date box agree that this
 *     is the new day, which is exactly what the midnight rollover looks like;
 *   • the evening before actually has hands to join.
 *
 * Both guards matter. The first leaves a hand entered the next afternoon under
 * the date that was typed, and leaves a hand played at 23:50 but submitted at
 * 00:05 alone (the form still said the earlier day, so it was never split).
 * The second keeps this strictly a merge: a session that genuinely begins after
 * midnight keeps its own date rather than being filed under an empty evening.
 */
function sessionDayFor(date, ts, eveningDays) {
  if (!date) return null;
  const merges =
    isSmallHours(ts) &&
    dayKey(ts) === dayKey(date) &&
    eveningDays.has(dayKey(previousDay(date)));
  return merges ? previousDay(date) : new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/** Wall-clock label for an epoch-ms instant, e.g. "01:35". */
export function fmtClock(ms) {
  if (!ms) return "?";
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, "0");
  return `${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Short, friendly date label for chart axes & headings, e.g. "7 Jun 25". */
export function fmtDate(d) {
  if (!d) return "?";
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "2-digit" });
}

/** Format a number with thousands separators. */
export function fmtNum(n) {
  return Math.round(n).toLocaleString("en-GB");
}

export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
  ));
}

// =============================================================================
// Fetch
// =============================================================================

export function buildUrl() {
  const range = encodeURIComponent(CONFIG.RANGE);
  return `https://sheets.googleapis.com/v4/spreadsheets/${CONFIG.SHEET_ID}/values/${range}?key=${CONFIG.API_KEY}&majorDimension=ROWS`;
}

export async function fetchRows() {
  if (CONFIG.API_KEY === "PASTE_YOUR_API_KEY_HERE" || !CONFIG.API_KEY) {
    throw new Error("No API key set — edit config.js and paste your Google Sheets API key.");
  }

  // Bound the wait. A hung request never rejects on its own, so without the
  // abort the caller's catch never runs, no banner appears and the page sits on
  // "Loading…" indefinitely. See CONFIG.FETCH_TIMEOUT_MS.
  const timeoutMs = CONFIG.FETCH_TIMEOUT_MS || 15000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let res;
  try {
    res = await fetch(buildUrl(), { cache: "no-store", signal: controller.signal });
  } catch (err) {
    // Distinguish "Google never answered" from "the network is down", because
    // they need different responses from whoever is looking at the dashboard.
    if (err && err.name === "AbortError") {
      throw new Error(
        `The sheet didn't respond within ${Math.round(timeoutMs / 1000)}s. ` +
        `Google may be busy with it — this usually clears on its own.`
      );
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok) {
    let detail = "";
    try { detail = (await res.json())?.error?.message || ""; } catch { /* ignore */ }
    throw new Error(`Sheets API ${res.status}${detail ? ": " + detail : ""}`);
  }
  const data = await res.json();
  return Array.isArray(data.values) ? data.values : [];
}

// =============================================================================
// Parse + compute
// =============================================================================

/**
 * Turn the raw value rows into a structured model with all computed stats.
 * `rows` includes the header row at index 0.
 */
/**
 * Collapse records into one HCP entry per (session, hand, player).
 *
 * The Form has no way to stop the same player submitting a hand number twice,
 * and it happens: ~29 times so far a player has two rows on one hand number
 * carrying DIFFERENT HCP and scores, ten minutes apart — a mistyped hand
 * number rather than a genuine re-submission. Left alone that player is
 * counted twice for the hand, so their average is computed over more hands
 * than were played.
 *
 * Which of the two is right is decided by the deck, not by a guess: one pack
 * holds exactly 40 HCP, so where the other three seats are known there is only
 * one value that can complete the hand. If exactly one candidate makes the hand
 * total 40 it wins; otherwise the earliest submission is kept. Either way the
 * clash is recorded so the table can flag it rather than quietly picking a side.
 */
const DECK_HCP = 40;

function buildHandHcp(records) {
  const byHand = new Map(); // `${sessionKey}|${hand}` -> hand entry
  records.forEach((rec) => {
    if (!rec.hasHcp || !PLAYERS.includes(rec.player)) return;
    const key = `${rec.sessionKey}|${rec.hand}`;
    if (!byHand.has(key)) {
      byHand.set(key, {
        key,
        sessionKey: rec.sessionKey,
        handNo: rec.hand,
        date: rec.date,
        cands: {},
        clashes: [],
        firstTsMs: rec.tsMs || Infinity,
      });
    }
    const h = byHand.get(key);
    h.firstTsMs = Math.min(h.firstTsMs, rec.tsMs || Infinity);
    (h.cands[rec.player] ||= []).push({ hcp: rec.hcp, tsMs: rec.tsMs || Infinity });
  });

  return [...byHand.values()].map((h) => {
    h.per = {};
    // Seats with a single submission are settled; note the ones that aren't.
    PLAYERS.forEach((p) => {
      const c = h.cands[p];
      if (!c) return;
      if (c.length === 1) h.per[p] = c[0].hcp;
      else h.clashes.push(p);
    });

    h.clashes.forEach((p) => {
      const c = [...h.cands[p]].sort((a, b) => a.tsMs - b.tsMs);
      // Only solvable when this is the one unsettled seat and the rest are in.
      const settled = PLAYERS.filter((q) => h.per[q] !== undefined);
      const needed = DECK_HCP - settled.reduce((sum, q) => sum + h.per[q], 0);
      const fits = h.clashes.length === 1 && settled.length === PLAYERS.length - 1
        ? c.filter((x) => x.hcp === needed)
        : [];
      h.per[p] = fits.length === 1 ? fits[0].hcp : c[0].hcp;
      if (fits.length === 1) h.resolvedByDeck = true;
    });

    delete h.cands;
    return h;
  });
}

/**
 * Per-player HCP summary over a list of hand entries: hands counted, average,
 * highest and lowest, plus which hand each extreme came from. Driven by the
 * deduplicated hands above, so the summary and the on-screen grid can never
 * count a hand differently.
 */
function summariseHcp(handEntries) {
  const out = {};
  PLAYERS.forEach((p) => {
    out[p] = { sum: 0, hands: 0, avg: 0, max: null, min: null, maxAt: "", minAt: "" };
  });

  handEntries.forEach((h) => {
    PLAYERS.forEach((p) => {
      const v = h.per[p];
      if (v === undefined) return;
      const st = out[p];
      st.sum += v;
      st.hands += 1;
      const at = `hand ${h.handNo || "?"}, ${fmtDate(h.date)}`;
      if (st.max === null || v > st.max) { st.max = v; st.maxAt = at; }
      if (st.min === null || v < st.min) { st.min = v; st.minAt = at; }
    });
  });

  PLAYERS.forEach((p) => {
    const st = out[p];
    st.avg = st.hands > 0 ? st.sum / st.hands : 0;
  });
  return out;
}

/** Order hands by hand number, falling back to first-seen timestamp. */
function compareHands(a, b) {
  const an = parseInt(a.handNo, 10), bn = parseInt(b.handNo, 10);
  if (Number.isFinite(an) && Number.isFinite(bn) && an !== bn) return an - bn;
  return a.firstTsMs - b.firstTsMs;
}

/**
 * Who reached the round's target first. House rule: first to cross wins, on
 * the exact hand it happens; hands played afterwards can't take it away.
 *
 * Walks the round's hands in playing order: by session, then by when the hand
 * was first logged (a typed hand number can be wrong, the form's clock can't),
 * then by hand number. All four entries for a hand go in together, so partners
 * who both cross on one hand aren't split by who filled in the form first.
 * When several players cross on the same hand, the higher total wins; an exact
 * tie is shared. Returns null while nobody has reached the target.
 */
function findFinish(records) {
  const hands = new Map();
  records.forEach((rec) => {
    if (!rec.inRound || !PLAYERS.includes(rec.player)) return;
    const key = `${rec.sessionKey}|${rec.hand}`;
    if (!hands.has(key)) {
      hands.set(key, {
        sessionMs: rec.sessionDate ? rec.sessionDate.getTime() : 0,
        sessionLabel: fmtDate(rec.sessionDate), handNo: rec.hand,
        firstTsMs: Infinity, rows: [],
      });
    }
    const h = hands.get(key);
    if (rec.tsMs) h.firstTsMs = Math.min(h.firstTsMs, rec.tsMs);
    h.rows.push(rec);
  });
  const ordered = [...hands.values()].sort((a, b) =>
    a.sessionMs - b.sessionMs || a.firstTsMs - b.firstTsMs || compareHands(a, b));

  const running = {};
  PLAYERS.forEach((p) => (running[p] = 0));
  for (const h of ordered) {
    h.rows.forEach((r) => { running[r.player] += r.score; });
    const home = PLAYERS.filter((p) => running[p] >= ROUND.TARGET);
    if (!home.length) continue;
    const best = Math.max(...home.map((p) => running[p]));
    return {
      winners: home.filter((p) => running[p] === best),
      handNo: h.handNo,
      sessionLabel: h.sessionLabel,
      sessionMs: h.sessionMs,
      tsMs: Number.isFinite(h.firstTsMs) ? h.firstTsMs : 0,
      totalsAtLine: { ...running },
      ranked: [...PLAYERS].sort((a, b) => running[b] - running[a]),
    };
  }
  return null;
}

/**
 * Close every round that has been won and start the next one. House rules:
 * the first player to reach the target wins, but the round runs to the end of
 * that night, so every hand that night counts towards its final standings.
 * The next round (same target, next number) starts with the next night that
 * has hands, or as soon as the day config.js gives as NEXT_SESSION arrives,
 * so the pages are ready for the new round before its first hand is logged.
 * Until one of those happens, the won round stays current.
 *
 * Sets ROUND / ROUND_START to the current round and marks each record's
 * inRound for it. Returns the rounds closed along the way, oldest first.
 * CONFIG.ROUND.AUTO_NEXT = false turns this off (rounds then change only when
 * config.js is edited).
 */
function rollRounds(records, now) {
  setRound(BASE_ROUND.LABEL, parseUKDate(BASE_ROUND.START));
  const mark = () => records.forEach((r) => { r.inRound = inRound(r.sessionDate); });
  mark();
  const past = [];
  const planned = parseUKDate(CONFIG.SESSION?.NEXT_SESSION);
  const plannedMs = planned && planned.getTime() <= now.getTime() ? planned.getTime() : -Infinity;
  if (BASE_ROUND.AUTO_NEXT === false || !ROUND_START) return past;

  for (let guard = 0; guard < 100; guard++) {
    const f = findFinish(records);
    if (!f) break;
    const later = records
      .filter((r) => r.sessionDate && r.sessionDate.getTime() > f.sessionMs)
      .map((r) => r.sessionDate.getTime());
    // No later hands yet: open the next round anyway if its night has come.
    if (!later.length && plannedMs > f.sessionMs) later.push(plannedMs);
    if (!later.length) break; // won, but still the latest night: the round runs on

    const finalTotals = {};
    PLAYERS.forEach((p) => (finalTotals[p] = 0));
    records.forEach((r) => {
      if (r.inRound && r.player in finalTotals && r.sessionDate.getTime() <= f.sessionMs) {
        finalTotals[r.player] += r.score;
      }
    });
    past.push({ label: ROUND.LABEL, start: ROUND_START, target: ROUND.TARGET, ...f, finalTotals });

    setRound(nextRoundLabel(ROUND.LABEL), new Date(Math.min(...later)));
    mark();
  }
  return past;
}

/**
 * What kind of contract this is: "part", "game" (3NT, 4 of a major, 5 of a
 * minor, and anything higher short of a slam), "slam" (6) or "grand" (7).
 * Shared with trophies.js so the two can't disagree about what a game is.
 */
export function classOf(level, suit) {
  if (level >= 7) return "grand";
  if (level === 6) return "slam";
  const s = String(suit).toLowerCase();
  const major = s === "hearts" || s === "spades";
  const nt = s === "no trumps" || s === "notrumps" || s === "nt";
  return (nt ? level >= 3 : major ? level >= 4 : level >= 5) ? "game" : "part";
}

/**
 * When would a player reach the target, at the round's rhythm so far?
 *
 * A round can only be won on a night we play, so this counts whole sessions:
 * at the average points per session so far, how many more nights are needed
 * (rounded up), and when those nights are likely to fall. The next night is
 * taken to be one average gap after the last one, but never a day that has
 * already gone by: if we are overdue, the next night is today at the earliest.
 * The nights after it follow at the average gap. So the date can never be in
 * the past, and it moves on by itself while nobody is playing.
 *
 * If config.js names the next session (SESSION.NEXT_SESSION) and that day has
 * not passed and is after the last night played, it is used instead of a guess.
 *
 * Returns null when there is no positive average to project from. Otherwise:
 *   perSession    average points a session so far
 *   sessionsLeft  whole sessions still needed (0 once the target is reached)
 *   date          the night the target would be reached
 *   nextKnown     true when the next session's date came from config.js
 *   label         "next session" / "next session, 14 Dec" / "around 20 Dec"
 *   short         the same for a narrow table cell: "next session" / "14 Dec" / "~20 Dec"
 */
export function projectFinish({ total, sessions, first, last, target, now = new Date(), nextKnown = null }) {
  if (!(sessions >= 2) || !first || !last) return null;
  const avg = total / sessions;
  if (!(avg > 0)) return null;
  const DAY = 86400000;
  const midnight = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const plusDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const lastDay = midnight(last), today = midnight(now);
  const gapDays = Math.max(1, Math.round((lastDay.getTime() - midnight(first).getTime()) / (sessions - 1) / DAY));
  const sessionsLeft = Math.ceil(Math.max(0, target - total) / avg);
  if (sessionsLeft === 0) {
    return { perSession: avg, sessionsLeft: 0, date: lastDay, nextKnown: false, label: "now", short: "now" };
  }
  const known = nextKnown && midnight(nextKnown);
  const useKnown = !!known && known.getTime() >= today.getTime() && known.getTime() > lastDay.getTime();
  const guess = plusDays(lastDay, gapDays);
  const next = useKnown ? known : (guess.getTime() < today.getTime() ? today : guess);
  const date = plusDays(next, (sessionsLeft - 1) * gapDays);
  const dm = date.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  let label, short;
  if (sessionsLeft === 1) {
    label = useKnown ? `next session, ${dm}` : "next session";
    short = useKnown ? dm : "next session";
  } else {
    label = `around ${dm}`;
    short = `~${dm}`;
  }
  return { perSession: avg, sessionsLeft, date, nextKnown: useKnown, label, short };
}

export function buildModel(rows, now = new Date()) {
  // Drop the header row; ignore fully-empty rows.
  const dataRows = rows.slice(1).filter((r) => r && r.length && String(r[COL.PLAYER] ?? "").trim() !== "");

  // Which days hold a session of their own, i.e. have at least one hand from
  // outside the small hours. Needed before any row can be assigned, because a
  // small-hours hand only rolls back onto an evening that actually happened.
  const eveningDays = new Set();
  dataRows.forEach((r) => {
    const date = parseUKDate(r[COL.DATE]);
    if (date && !isSmallHours(parseUKDate(r[COL.TIMESTAMP]))) eveningDays.add(dayKey(date));
  });

  const records = dataRows.map((r, i) => {
    const ts = parseUKDate(r[COL.TIMESTAMP]);
    const date = parseUKDate(r[COL.DATE]);
    // The night this hand belongs to — the same as `date` unless play carried
    // on past midnight, in which case it rolls back onto the evening before.
    const sessionDate = sessionDayFor(date, ts, eveningDays);
    return {
      idx: i,
      ts,
      tsMs: ts ? ts.getTime() : 0,
      rawDate: String(r[COL.DATE] ?? "").trim(),
      date,
      // The session's own day. Everything session-scoped keys off this rather
      // than `date`, which stays the raw form date of this individual hand.
      sessionDate,
      year: sessionDate ? sessionDate.getFullYear() : null,
      hand: String(r[COL.HAND] ?? "").trim(),
      player: normPlayer(r[COL.PLAYER]),
      hcp: num(r[COL.HCP]),
      // Distinguish "logged 0 HCP" (legitimate — a yarborough) from "never
      // logged". num() turns a blank cell into 0, which would otherwise sink
      // the player's minimum to a 0 they never actually held.
      hasHcp: String(r[COL.HCP] ?? "").trim() !== "",
      wonAuction: /^y/i.test(String(r[COL.WON_AUCTION] ?? "").trim()),
      declarer: normPlayer(r[COL.DECLARER]),
      declarerRaw: String(r[COL.DECLARER] ?? "").trim(),
      level: num(r[COL.CONTRACT_LEVEL]),
      suit: String(r[COL.SUIT] ?? "").trim(),
      tricksMade: num(r[COL.TRICKS_MADE]),
      doubled: String(r[COL.DOUBLED] ?? "").trim(),
      score: num(r[COL.SCORE]),
      inRound: false, // set by rollRounds once the current round is known
      // Which session this row belongs to. Derived from the parsed day so it
      // survives column B being written as text on one row and as a Sheets
      // date serial on the next, and rolled back over midnight so a night that
      // runs late stays one session.
      sessionKey: dayKey(sessionDate) || String(r[COL.DATE] ?? "").trim() || "(no date)",
    };
  });

  // Settle which round is current before anything round-scoped is counted.
  const pastRounds = rollRounds(records, now);

  // ---- Per-player totals (all-time + current round) ----
  // handsPlayed counts this player's rows: the sheet holds one row per player
  // per hand, so a row IS a hand from that player's seat.
  const grand = {}, roundTotal = {}, hcpTotal = {}, hcpRound = {}, handsPlayed = {};
  PLAYERS.forEach((p) => {
    grand[p] = 0; roundTotal[p] = 0; hcpTotal[p] = 0; hcpRound[p] = 0; handsPlayed[p] = 0;
  });

  records.forEach((rec) => {
    if (!(rec.player in grand)) return; // skip "Unknown" from leaderboard maths
    grand[rec.player] += rec.score;
    hcpTotal[rec.player] += rec.hcp;
    handsPlayed[rec.player] += 1;
    if (rec.inRound) { roundTotal[rec.player] += rec.score; hcpRound[rec.player] += rec.hcp; }
  });

  // ---- Per-player HCP distribution ----------------------------------------
  // A deck holds 40 HCP shared four ways, so over enough hands every player's
  // average should converge on 10. Rows where HCP was never logged are skipped
  // entirely rather than counted as a zero.
  //
  // Computed twice from the same function — once over every hand ("ongoing")
  // and once over the latest session — so the two scopes can never drift apart.
  const handHcp = buildHandHcp(records);
  const hcpStats = summariseHcp(handHcp);

  // efficiency  = points won per high-card point held (rounded, as before)
  // hcpPerHand  = the average strength of the hands you were dealt. Taken from
  //   hcpStats so the Efficiency panel and the HCP panel can never disagree:
  //   both divide by hands whose HCP was actually recorded, not by every row.
  const efficiency = {}, efficiencyRound = {}, hcpPerHand = {};
  PLAYERS.forEach((p) => {
    efficiency[p] = hcpTotal[p] > 0 ? Math.round(grand[p] / hcpTotal[p]) : 0;
    efficiencyRound[p] = hcpRound[p] > 0 ? Math.round(roundTotal[p] / hcpRound[p]) : 0;
    hcpPerHand[p] = hcpStats[p].avg;
  });

  // ---- Sessions: group by calendar day, ordered ascending by real date ----
  // Keyed on the PARSED day, not the raw cell text, so one session can't split
  // in two when column B holds the same day spelled differently ("08/08/2026"
  // in some rows, the serial "46242" in others).
  const sessionMap = new Map(); // key = yyyy-mm-dd -> { date, label, perPlayer{} }
  records.forEach((rec) => {
    const key = rec.sessionKey;
    if (!sessionMap.has(key)) {
      const per = {}; PLAYERS.forEach((p) => (per[p] = 0));
      // Dated by the session's own day, never by whichever of its rows happens
      // to come first in the sheet — otherwise a night that ran past midnight
      // could be keyed to one day and labelled with the next.
      sessionMap.set(key, {
        key, date: rec.sessionDate, label: fmtDate(rec.sessionDate),
        perPlayer: per, year: rec.year, ranPastMidnight: false, lastTsMs: 0,
      });
    }
    const s = sessionMap.get(key);
    if (rec.player in s.perPlayer) s.perPlayer[rec.player] += rec.score;
    s.lastTsMs = Math.max(s.lastTsMs, rec.tsMs || 0);
    // Did this night cross midnight? True when a hand's own date is past the
    // session's day — worth surfacing, so a merged session is visibly merged
    // rather than quietly missing from the list of dates played.
    if (rec.date && dayKey(rec.date) !== key) s.ranPastMidnight = true;
  });

  const sessions = [...sessionMap.values()].sort((a, b) => {
    const at = a.date ? a.date.getTime() : 0;
    const bt = b.date ? b.date.getTime() : 0;
    return at - bt;
  });

  // ---- Cumulative series (all-time + current round) ----
  function cumulative(sessionList) {
    const running = {}; PLAYERS.forEach((p) => (running[p] = 0));
    const labels = [];
    const series = {}; PLAYERS.forEach((p) => (series[p] = []));
    sessionList.forEach((s) => {
      labels.push(s.label);
      PLAYERS.forEach((p) => {
        running[p] += s.perPlayer[p];
        series[p].push(running[p]);
      });
    });
    return { labels, series };
  }
  const allTime = cumulative(sessions);
  const sessionsRound = sessions.filter((s) => inRound(s.date));
  const raceRound = cumulative(sessionsRound);
  const latestRoundSession = sessionsRound.length ? sessionsRound[sessionsRound.length - 1] : null;

  // ---- Pace: when would each player reach the target at the round's rhythm? --
  // See projectFinish below. A guess, labelled as one on screen. Needs three
  // sessions to mean anything, and a positive average.
  const pace = {};
  PLAYERS.forEach((p) => (pace[p] = null));
  const firstRound = sessionsRound[0], lastRound = sessionsRound[sessionsRound.length - 1];
  if (sessionsRound.length >= 3 && firstRound.date && lastRound.date) {
    PLAYERS.forEach((p) => {
      pace[p] = projectFinish({
        total: raceRound.series[p][sessionsRound.length - 1],
        sessions: sessionsRound.length,
        first: firstRound.date, last: lastRound.date,
        target: ROUND.TARGET, now,
        nextKnown: parseUKDate(CONFIG.SESSION?.NEXT_SESSION),
      });
    });
  }

  // ---- Milestones: who passed each 10,000 first, and when ------------------
  // Judged at session level: the first session at the end of which a player's
  // running total stood at or past the mark. Where two players first cross in
  // the same session, the higher total at that point goes first.
  const milestones = [];
  const MILESTONE_STEP = 10000;
  const marks = [];
  for (let v = MILESTONE_STEP; v < ROUND.TARGET; v += MILESTONE_STEP) marks.push(v);
  marks.push(ROUND.TARGET);
  marks.forEach((value) => {
    const per = {};
    PLAYERS.forEach((p) => {
      const i = raceRound.series[p].findIndex((t) => t >= value);
      per[p] = i < 0 ? null : { idx: i, label: sessionsRound[i].label, total: raceRound.series[p][i] };
    });
    const reached = PLAYERS.filter((p) => per[p]);
    reached.sort((a, b) => per[a].idx - per[b].idx || per[b].total - per[a].total);
    milestones.push({ value, per, first: reached[0] || null });
  });

  const finish = findFinish(records);
  // The finish line is decided hand by hand, not session by session: two
  // players can both pass the target on the same night, and the one who got
  // there first wins even if the other ends the night higher.
  const finalMark = milestones[milestones.length - 1];
  if (finish && finalMark && finalMark.value === ROUND.TARGET) finalMark.first = finish.winners[0];

  // ---- Latest hand (newest timestamp) ----
  let latestRec = null;
  records.forEach((rec) => {
    if (!latestRec || rec.tsMs > latestRec.tsMs) latestRec = rec;
  });

  // All rows belonging to the latest hand = same session + same hand number.
  let latestHand = null;
  if (latestRec) {
    const handRows = records.filter(
      (r) => r.sessionKey === latestRec.sessionKey && r.hand === latestRec.hand
    );
    latestHand = summariseHand(handRows, latestRec);
  }

  // The latest *session* is the date of the newest-timestamp row.
  const latestSessionKey = latestRec ? latestRec.sessionKey : null;
  const latestSession = sessionMap.get(latestSessionKey) || null;

  // Hand-by-hand breakdown for the latest session: group that session's rows by
  // hand number, summarise each, and order by hand number (then timestamp).
  let latestSessionHands = [];
  let latestSessionHcp = [];
  if (latestRec) {
    const sessRows = records.filter((r) => r.sessionKey === latestSessionKey);
    const byHand = new Map();
    sessRows.forEach((r) => {
      if (!byHand.has(r.hand)) byHand.set(r.hand, []);
      byHand.get(r.hand).push(r);
    });

    latestSessionHands = [...byHand.values()]
      .map((rows) => {
        const s = summariseHand(rows, rows[0]);
        s.firstTsMs = Math.min(...rows.map((x) => x.tsMs || Infinity));
        return s;
      })
      .sort(compareHands);

    // HCP grid for the same session, taken from the deduplicated hands so it
    // shows exactly the values the summary rows are computed from.
    latestSessionHcp = handHcp
      .filter((h) => h.sessionKey === latestSessionKey)
      .map((h) => {
        const per = {};
        PLAYERS.forEach((p) => (per[p] = h.per[p] === undefined ? null : h.per[p]));
        const logged = PLAYERS.map((p) => per[p]).filter((v) => v !== null);
        return {
          handNo: h.handNo,
          per,
          clashes: h.clashes,
          total: logged.reduce((a, b) => a + b, 0),
          complete: logged.length === PLAYERS.length,
          firstTsMs: h.firstTsMs,
        };
      })
      .sort(compareHands);
  }

  // Same summary restricted to the latest session, shown alongside the ongoing
  // figures so a good or bad night reads against the long-run baseline.
  const hcpSession = summariseHcp(
    latestSessionKey ? handHcp.filter((h) => h.sessionKey === latestSessionKey) : []
  );

  // Efficiency for the night alone, on exactly the same definition as the
  // all-time and round figures: points won per HCP dealt. The divisor is the
  // session's own Whinge Factor, so the two numbers on a session card are
  // read off the same denominator. Null — not zero — on a night whose HCP
  // wasn't logged, because "no HCP recorded" is not an efficiency of nothing.
  const efficiencySession = {};
  PLAYERS.forEach((p) => {
    const hcp = hcpSession[p].sum;
    const pts = latestSession ? latestSession.perPlayer[p] : 0;
    efficiencySession[p] = hcp > 0 ? Math.round(pts / hcp) : null;
  });

  // ---- Declarer counts: who has played the hand, this session and all-time --
  // One count per HAND, not per row: both declaring partners name the declarer
  // in column G, so counting rows would credit each contract twice. The
  // declarer's own row wins if the pair disagree; otherwise the commonest name.
  // A hand nobody named a declarer on (passed out, or G left blank) counts for
  // no one rather than being guessed.
  const declarerByHand = new Map(); // `${sessionKey}|${hand}` -> { player, made }
  const namedOn = new Map();
  records.forEach((rec) => {
    if (!PLAYERS.includes(rec.declarer)) return;
    const key = `${rec.sessionKey}|${rec.hand}`;
    if (!namedOn.has(key)) namedOn.set(key, []);
    namedOn.get(key).push(rec);
  });
  namedOn.forEach((rows, key) => {
    const own = rows.find((r) => r.player === r.declarer);
    let player = own ? own.declarer : null;
    if (!player) {
      const tally = {};
      rows.forEach((r) => (tally[r.declarer] = (tally[r.declarer] || 0) + 1));
      player = Object.keys(tally).sort((a, b) => tally[b] - tally[a])[0];
    }
    // Did the contract make? Read off the declarer's own row where there is
    // one, else a partner's row naming the same declarer. Null — not "down" —
    // when the contract or tricks weren't logged: a blank tricks cell reads as
    // 0, and nobody really takes no tricks at all.
    const src = [own, ...rows.filter((r) => r.declarer === player)]
      .find((r) => r && r.level > 0 && r.tricksMade > 0);
    const made = src ? src.tricksMade >= src.level + 6 : null;
    declarerByHand.set(key, {
      player, made,
      level: src ? src.level : 0, suit: src ? src.suit : "", doubled: src ? src.doubled : "",
      tricks: src ? src.tricksMade : 0,
    });
  });

  // For each player: hands declared, and of those with a result logged, how
  // many made — this session and all-time.
  const declarerAll = {}, declarerSession = {}, declarerMadeAll = {}, declarerMadeSession = {};
  PLAYERS.forEach((p) => {
    declarerAll[p] = 0; declarerSession[p] = 0;
    declarerMadeAll[p] = { made: 0, of: 0 }; declarerMadeSession[p] = { made: 0, of: 0 };
  });
  declarerByHand.forEach(({ player: p, made }, key) => {
    const inSession = latestSessionKey && key.startsWith(`${latestSessionKey}|`);
    declarerAll[p] += 1;
    if (inSession) declarerSession[p] += 1;
    if (made === null) return;
    declarerMadeAll[p].of += 1; declarerMadeAll[p].made += made ? 1 : 0;
    if (inSession) { declarerMadeSession[p].of += 1; declarerMadeSession[p].made += made ? 1 : 0; }
  });


  // ---- Hands, as four-seat units ------------------------------------------
  // Partnerships and records both need a hand with its sides sorted out. Only
  // hands with exactly four rows, one per player, and two seats on each side
  // are used: anything else (a stray fifth submission, a missing seat) can't
  // be split into pairs without guessing, and the Sheet check panel is where
  // those get fixed.
  const handRows = new Map();
  records.forEach((rec) => {
    if (!PLAYERS.includes(rec.player)) return;
    const key = `${rec.sessionKey}|${rec.hand}`;
    if (!handRows.has(key)) handRows.set(key, []);
    handRows.get(key).push(rec);
  });
  const wholeHands = [];
  handRows.forEach((rows, key) => {
    if (rows.length !== PLAYERS.length) return;
    if (new Set(rows.map((r) => r.player)).size !== PLAYERS.length) return;
    const decl = rows.filter((r) => r.wonAuction), def = rows.filter((r) => !r.wonAuction);
    if (decl.length !== 2 || def.length !== 2) return;
    wholeHands.push({ key, rows, decl, def, summary: summariseHand(rows, rows[0]) });
  });

  // ---- Partnerships: every pairing, over every whole hand ------------------
  // Each hand puts two pairs at the table, so it counts once for each. A pair
  // WINS a hand when its side scored more than the other; a hand where neither
  // side scored (passed out) is no one's win and is left out.
  const partnerships = [];
  PLAYERS.forEach((a, i) => PLAYERS.slice(i + 1).forEach((b) => {
    partnerships.push({ a, b, hands: 0, wins: 0, points: 0 });
  }));
  const pairOf = (x, y) => partnerships.find((q) => (q.a === x && q.b === y) || (q.a === y && q.b === x));
  wholeHands.forEach(({ decl, def }) => {
    const ds = decl[0].score, fs = def[0].score;
    if (ds === fs) return;
    [[decl, ds, fs], [def, fs, ds]].forEach(([side, mine, theirs]) => {
      const pr = pairOf(side[0].player, side[1].player);
      pr.hands += 1; pr.points += mine; if (mine > theirs) pr.wins += 1;
    });
  });


  // ---- Contracts: how each kind of contract fares ----------------------------
  // Only contracts with a result logged count (made is null otherwise). Game is
  // the bonus threshold: 3NT, 4 of a major, 5 of a minor; below that is a
  // part-score; 6 is a small slam and 7 a grand slam.
  const CLASSES = ["part", "game", "slam", "grand"];
  const tally = () => {
    const t = { doubled: { of: 0, made: 0 }, suits: {} };
    CLASSES.forEach((c) => (t[c] = { of: 0, made: 0 }));
    return t;
  };
  const contracts = { all: tally(), byPlayer: {} };
  PLAYERS.forEach((p) => (contracts.byPlayer[p] = tally()));
  declarerByHand.forEach(({ player: p, made, level, suit, doubled }) => {
    if (made === null || !(level > 0)) return;
    const c = classOf(level, suit);
    const isDoubled = /^(re)?double/i.test(String(doubled || "").trim());
    [contracts.all, contracts.byPlayer[p]].forEach((t) => {
      t[c].of += 1; t[c].made += made ? 1 : 0;
      if (isDoubled) { t.doubled.of += 1; t.doubled.made += made ? 1 : 0; }
    });
    const den = String(suit).toLowerCase();
    contracts.byPlayer[p].suits[den] = (contracts.byPlayer[p].suits[den] || 0) + 1;
  });

  // ---- Luck versus skill -----------------------------------------------------
  // What a hand with this many HCP typically scores, over everyone's rows, and
  // how each player's actual scores compare. Above expected means getting more
  // out of the cards than the average player does with the same strength.
  // Their partner's cards matter too and aren't known per seat, so this is a
  // guide, not a verdict. HCP is banded in twos (<=5, 6-7, ... >=16).
  const bandOf = (h) => Math.min(8, Math.max(2, Math.floor(h / 2)));
  const bandSum = {}, bandN = {};
  records.forEach((r) => {
    if (!r.hasHcp || !PLAYERS.includes(r.player)) return;
    const b = bandOf(r.hcp);
    bandSum[b] = (bandSum[b] || 0) + r.score;
    bandN[b] = (bandN[b] || 0) + 1;
  });
  const luck = {};
  PLAYERS.forEach((p) => (luck[p] = { hands: 0, hcp: 0, actual: 0, expected: 0 }));
  records.forEach((r) => {
    if (!r.hasHcp || !luck[r.player]) return;
    const l = luck[r.player], b = bandOf(r.hcp);
    l.hands += 1; l.hcp += r.hcp; l.actual += r.score; l.expected += bandSum[b] / bandN[b];
  });
  PLAYERS.forEach((p) => {
    const l = luck[p];
    l.avgHcp = l.hands ? l.hcp / l.hands : 0;
    l.diff = l.actual - l.expected;
    l.diffPerHand = l.hands ? l.diff / l.hands : 0;
  });
  const luckBands = Object.keys(bandN).map(Number).sort((a, b) => a - b)
    .map((b) => ({ band: b, hands: bandN[b], avg: bandSum[b] / bandN[b] }));

  // ---- The night: cards or skill, and the turning point -----------------------
  // Tonight's points against what the same cards typically score (the same
  // all-time HCP bands as the luck table), so a win can be read as cards or
  // play. One night is a small sample: a guide, not a verdict.
  const night = { vsCards: {}, leader: null, leadSince: null, leadSinceNth: 0, hands: 0, wire: false, neverBehind: false, leadChanges: 0 };
  PLAYERS.forEach((p) => (night.vsCards[p] = { hands: 0, actual: 0, expected: 0, diff: 0 }));
  const tonightRows = latestSessionKey ? records.filter((r) => r.sessionKey === latestSessionKey) : [];
  tonightRows.forEach((r) => {
    const v = night.vsCards[r.player];
    if (!v || !r.hasHcp) return;
    const b = bandOf(r.hcp);
    v.hands += 1; v.actual += r.score; v.expected += bandSum[b] / bandN[b];
  });
  PLAYERS.forEach((p) => (night.vsCards[p].diff = night.vsCards[p].actual - night.vsCards[p].expected));

  // Running totals hand by hand: who leads outright after each, how often the
  // lead changed hands, and the hand from which tonight's leader stayed ahead.
  const runTot = {}; PLAYERS.forEach((p) => (runTot[p] = 0));
  let prevLeader = null;
  const leaders = latestSessionHands.map((h) => {
    tonightRows.filter((r) => r.hand === h.handNo && runTot[r.player] !== undefined)
      .forEach((r) => (runTot[r.player] += r.score));
    const v = PLAYERS.map((p) => [p, runTot[p]]).sort((x, y) => y[1] - x[1]);
    const lead = v[0][1] > v[1][1] ? v[0][0] : null;
    if (lead && prevLeader && lead !== prevLeader) night.leadChanges += 1;
    if (lead) prevLeader = lead;
    return { handNo: h.handNo, lead, top: v[0][1], tot: { ...runTot } };
  });
  const last = leaders[leaders.length - 1];
  if (last && last.lead) {
    let i = leaders.length - 1;
    while (i > 0 && leaders[i - 1].lead === last.lead) i -= 1;
    night.leader = last.lead;
    night.leadSince = leaders[i].handNo;
    night.leadSinceNth = i + 1; // the nth hand of the night, which reads better than a sheet hand number
    night.hands = leaders.length;
    night.wire = i === 0;
    night.neverBehind = leaders.every((x) => x.tot[last.lead] === x.top);
  }

  // ---- Records -------------------------------------------------------------
  const handsIn = new Map(); // sessionKey -> distinct hands
  records.forEach((r) => {
    if (!handsIn.has(r.sessionKey)) handsIn.set(r.sessionKey, new Set());
    handsIn.get(r.sessionKey).add(r.hand);
  });
  // A night still being played would put a half-finished total in "worst",
  // so the newest session only counts once it has been quiet for a while.
  const MIN_NIGHT_HANDS = 8, QUIET_MS = 6 * 3600 * 1000;
  const settled = (s) => (handsIn.get(s.key) || new Set()).size >= MIN_NIGHT_HANDS &&
    !(s === latestSession && Date.now() - s.lastTsMs < QUIET_MS);
  const fullNights = sessions.filter((s) => (handsIn.get(s.key) || new Set()).size >= MIN_NIGHT_HANDS);
  const doneNights = sessions.filter(settled);
  const holders = (list, val, best) => {
    let top = null;
    list.forEach((x) => { if (top === null || (best ? val(x) > val(top) : val(x) < val(top))) top = x; });
    return top;
  };

  const records_ = {};
  // Biggest single hand: the points a side was paid, to whichever side took them.
  let bigHand = null;
  wholeHands.forEach(({ summary: h }) => {
    const declWon = h.declScore >= h.defScore;
    const score = declWon ? h.declScore : h.defScore;
    if (!bigHand || score > bigHand.score) {
      bigHand = {
        score, hand: h,
        side: declWon ? [h.declarer, h.partner].filter(Boolean) : h.defenders,
      };
    }
  });
  records_.bigHand = bigHand;

  // Best and worst nights for one player, and the widest margin of victory.
  const nightRows = [];
  fullNights.forEach((s) => PLAYERS.forEach((p) => nightRows.push({ p, s, v: s.perPlayer[p] })));
  records_.bestNight = holders(nightRows, (x) => x.v, true);
  records_.worstNight = holders(nightRows.filter((x) => settled(x.s)), (x) => x.v, false);
  let margin = null;
  doneNights.forEach((s) => {
    const v = PLAYERS.map((p) => [p, s.perPlayer[p]]).sort((x, y) => y[1] - x[1]);
    const m2 = v[0][1] - v[1][1];
    if (!margin || m2 > margin.margin) margin = { margin: m2, p: v[0][0], s, second: v[1][0] };
  });
  records_.margin = margin;

  // Longest run of outright nightly wins. A shared top score breaks the run:
  // nobody won that night.
  const winnerOf = (s) => {
    const v = PLAYERS.map((p) => [p, s.perPlayer[p]]).sort((x, y) => y[1] - x[1]);
    return v[0][1] > v[1][1] ? v[0][0] : null;
  };
  let nightStreak = null, runP = null, run = 0;
  doneNights.forEach((s, i) => {
    const w = winnerOf(s);
    run = w && w === runP ? run + 1 : (w ? 1 : 0);
    runP = w;
    if (w && (!nightStreak || run > nightStreak.n)) nightStreak = { p: w, n: run, endLabel: s.label, ongoing: false };
    if (nightStreak && nightStreak.p === w && nightStreak.endLabel === s.label) {
      nightStreak.ongoing = i === doneNights.length - 1;
    }
  });
  records_.nightStreak = nightStreak;

  // Longest run of contracts made, per declarer, in the order they were played.
  const played = [...declarerByHand.entries()].map(([key, v]) => {
    const [sk, hand] = [key.slice(0, key.indexOf("|")), key.slice(key.indexOf("|") + 1)];
    return { sk, hand: parseInt(hand, 10), ...v };
  }).sort((x, y) => (x.sk < y.sk ? -1 : x.sk > y.sk ? 1 : x.hand - y.hand));
  const runNow = {}, runBest = {};
  PLAYERS.forEach((p) => { runNow[p] = 0; runBest[p] = 0; });
  played.forEach(({ player: p, made }) => {
    if (made === null) return;
    runNow[p] = made ? runNow[p] + 1 : 0;
    runBest[p] = Math.max(runBest[p], runNow[p]);
  });
  const madeLeader = PLAYERS.reduce((a, b) => (runBest[b] > runBest[a] ? b : a));
  records_.madeStreak = { p: madeLeader, n: runBest[madeLeader], ongoing: runNow[madeLeader] === runBest[madeLeader] };

  // Slams (level 6 or 7) made, per declarer.
  const slams = {}; PLAYERS.forEach((p) => (slams[p] = 0));
  played.forEach(({ player: p, made, level }) => { if (made && level >= 6) slams[p] += 1; });
  const slamLeader = PLAYERS.reduce((a, b) => (slams[b] > slams[a] ? b : a));
  records_.slams = { p: slamLeader, n: slams[slamLeader], all: slams };

  // The strongest hand ever dealt, from the same deduplicated HCP the panel uses.
  const dealt = PLAYERS.filter((p) => hcpStats[p].max !== null)
    .reduce((a, b) => (a === null || hcpStats[b].max > hcpStats[a].max ? b : a), null);
  records_.strongest = dealt ? { p: dealt, hcp: hcpStats[dealt].max, at: hcpStats[dealt].maxAt } : null;

  // ---- Quirks: the character stats ------------------------------------------
  // Bidding style: tricks taken against tricks contracted, per declarer. More
  // than needed on average = cautious (leaves tricks on the table); short of
  // the contract = greedy. Only contracts with a result logged.
  const bidding = {};
  PLAYERS.forEach((p) => (bidding[p] = { of: 0, made: 0, over: 0, down: 0, under: 0, net: 0 }));
  declarerByHand.forEach(({ player: p, made, level, tricks }) => {
    if (made === null) return;
    const b = bidding[p], diff = tricks - (level + 6);
    b.of += 1; b.net += diff;
    if (made) { b.made += 1; b.over += diff; } else { b.down += 1; b.under -= diff; }
  });
  PLAYERS.forEach((p) => {
    const b = bidding[p];
    b.overPerMade = b.made ? b.over / b.made : null;
    b.downRate = b.of ? b.down / b.of : null;
    b.netPerHand = b.of ? b.net / b.of : null;
  });

  // The Wall: on defence, how often the opponents' contract was beaten. Whole
  // hands only, so both defenders are known.
  const defence = {};
  PLAYERS.forEach((p) => (defence[p] = { of: 0, set: 0 }));
  wholeHands.forEach(({ key, def }) => {
    const d = declarerByHand.get(key);
    if (!d || d.made === null) return;
    def.forEach((r) => { defence[r.player].of += 1; if (!d.made) defence[r.player].set += 1; });
  });
  PLAYERS.forEach((p) => (defence[p].rate = defence[p].of ? defence[p].set / defence[p].of : null));

  // Night owl or fader: points per hand in the first half of each finished
  // night against the second half, by hand order. Halves rather than a clock
  // time because nights start at different times. An odd middle hand is
  // left out so both halves are the same length.
  const owl = {};
  PLAYERS.forEach((p) => (owl[p] = { early: 0, earlyN: 0, late: 0, lateN: 0 }));
  doneNights.forEach((s) => {
    const order = [...handsIn.get(s.key)].sort((x, y) => parseInt(x, 10) - parseInt(y, 10));
    const half = Math.floor(order.length / 2);
    const early = new Set(order.slice(0, half)), late = new Set(order.slice(order.length - half));
    records.forEach((r) => {
      if (r.sessionKey !== s.key || !owl[r.player]) return;
      if (early.has(r.hand)) { owl[r.player].early += r.score; owl[r.player].earlyN += 1; }
      else if (late.has(r.hand)) { owl[r.player].late += r.score; owl[r.player].lateN += 1; }
    });
  });
  PLAYERS.forEach((p) => {
    const o = owl[p];
    o.earlyAvg = o.earlyN ? o.early / o.earlyN : null;
    o.lateAvg = o.lateN ? o.late / o.lateN : null;
    o.shift = o.earlyAvg !== null && o.lateAvg !== null ? o.lateAvg - o.earlyAvg : null;
  });

  // Nemesis and favourite victim: average net points per hand (your side's
  // score minus theirs) on hands where a given player sat against you. The
  // opponent who leaves you worst off is your nemesis.
  const rivals = {};
  PLAYERS.forEach((p) => {
    rivals[p] = {};
    PLAYERS.filter((o) => o !== p).forEach((o) => (rivals[p][o] = { hands: 0, net: 0 }));
  });
  wholeHands.forEach(({ decl, def }) => {
    const ds = decl[0].score, fs = def[0].score;
    [[decl, def, ds - fs], [def, decl, fs - ds]].forEach(([mine, theirs, net]) => {
      mine.forEach((m2) => theirs.forEach((t) => {
        const x = rivals[m2.player][t.player];
        x.hands += 1; x.net += net;
      }));
    });
  });
  const nemesis = {};
  PLAYERS.forEach((p) => {
    const opp = Object.entries(rivals[p]).filter(([, x]) => x.hands)
      .map(([o, x]) => ({ o, hands: x.hands, perHand: x.net / x.hands }))
      .sort((x, y) => x.perHand - y.perHand);
    nemesis[p] = opp.length ? { nemesis: opp[0], victim: opp[opp.length - 1], all: opp } : null;
  });
  // Titles, worked out once here so the panel and the WhatsApp recap agree.
  // Bidding and defence are relative (top and bottom of the four, once there
  // is enough to go on); late-night form needs a real gap of OWL_GAP points a
  // hand, so nobody is called a fader over a few points' noise.
  const OWL_GAP = 15;
  const rankBy = (obj, key, min) => PLAYERS.filter((p) => obj[p].of >= min && obj[p][key] !== null)
    .sort((a, b) => obj[b][key] - obj[a][key]);
  const bidRank = rankBy(bidding, "netPerHand", 10);
  const wallRank = rankBy(defence, "rate", 20);
  const victimCount = {};
  PLAYERS.forEach((p) => { if (nemesis[p]) victimCount[nemesis[p].victim.o] = (victimCount[nemesis[p].victim.o] || 0) + 1; });
  const titles = {
    safe: bidRank.length > 1 ? bidRank[0] : null,
    moon: bidRank.length > 1 ? bidRank[bidRank.length - 1] : null,
    wall: wallRank.length > 1 ? wallRank[0] : null,
    owls: PLAYERS.filter((p) => owl[p].shift !== null && owl[p].shift >= OWL_GAP),
    faders: PLAYERS.filter((p) => owl[p].shift !== null && owl[p].shift <= -OWL_GAP),
    victimCount,
  };
  const quirks = { bidding, defence, owl, nemesis, titles, OWL_GAP };

  // ---- Sheet audit: every hand in the record that doesn't look right -------
  // Three faults, all fixable in the Google Sheet:
  //   offTotal   — four seats logged but they don't sum to 40, so at least one
  //                number is wrong and we can't tell which.
  //   missingOne — exactly one seat unlogged. That one IS recoverable: the deck
  //                forces it to 40 minus the other three. Reported as a
  //                suggestion only — never fed back into the stats, which stay
  //                strictly what was actually logged.
  //   clashes    — one player submitted the same hand number twice.
  const audited = handHcp.map((h) => {
    const logged = PLAYERS.filter((p) => h.per[p] !== undefined);
    const total = logged.reduce((s, p) => s + h.per[p], 0);
    const missing = PLAYERS.filter((p) => h.per[p] === undefined);
    const inferred = DECK_HCP - total;
    return {
      handNo: h.handNo,
      date: h.date,
      label: fmtDate(h.date),
      per: h.per,
      clashes: h.clashes,
      total,
      loggedCount: logged.length,
      complete: logged.length === PLAYERS.length,
      missingPlayer: missing.length === 1 ? missing[0] : null,
      // Only offer a value that could actually be a bridge hand.
      inferred: missing.length === 1 && inferred >= 0 && inferred <= 37 ? inferred : null,
    };
  });

  const newestFirst = (a, b) => (b.date ? b.date.getTime() : 0) - (a.date ? a.date.getTime() : 0);
  const hcpAudit = {
    offTotal: audited.filter((h) => h.complete && h.total !== DECK_HCP).sort(newestFirst),
    missingOne: audited.filter((h) => h.loggedCount === PLAYERS.length - 1).sort(newestFirst),
    missingMore: audited.filter((h) => h.loggedCount < PLAYERS.length - 1).sort(newestFirst),
    clashes: audited.filter((h) => h.clashes.length).sort(newestFirst),
    handsChecked: audited.length,
  };

  // Kept for callers that only want the clash list.
  const hcpClashes = hcpAudit.clashes.map((h) => ({
    handNo: h.handNo, date: h.date, label: h.label, players: h.clashes,
  }));

  return {
    records, grand, roundTotal, hcpTotal, hcpRound, efficiency, efficiencyRound,
    efficiencySession, declarerAll, declarerSession, declarerMadeAll, declarerMadeSession,
    night, partnerships, recordBook: records_, pace, milestones, finish, pastRounds,
    roundLabel: ROUND.LABEL, roundStart: ROUND_START, contracts, luck, luckBands, quirks,
    handsPlayed, hcpPerHand, hcpStats, hcpSession, hcpClashes, hcpAudit,
    sessions, allTime, sessionsRound, raceRound, latestRoundSession,
    // Hand-level pieces for trophies.js: the de-duplicated HCP per hand, the
    // four-seat hands with their sides, and each hand's contract and result.
    handHcp, wholeHands, declarerByHand,
    latestHand, latestSession, latestSessionHands, latestSessionHcp,
    rowCount: records.length,
    newestTsMs: latestRec ? latestRec.tsMs : 0,
    fetchedAt: new Date(),
  };
}

// =============================================================================
// Verification — shared by both pages.
//
// Proves the round scoping is doing what config.js says it should:
//   1) every player's round total == the sum of column L over their rows dated
//      on or after CONFIG.ROUND.START (recomputed from the raw records here,
//      NOT read back from the field we're checking);
//   2) the round's session list starts on CONFIG.ROUND.START and contains
//      nothing dated earlier.
// Both checks read the date from config, never a hard-coded year or day, so
// they keep working unchanged for the next round.
// =============================================================================
export function verifyRound(m) {
  /* eslint-disable no-console */
  console.groupCollapsed(
    `%c${ROUND.LABEL} — round scoping verification (start ${ROUND.START}, target ${fmtNum(ROUND.TARGET)})`,
    "font-weight:bold"
  );

  // ---- 1) Per-player round total vs. raw column-L sum ----
  let allMatch = true;
  console.table(PLAYERS.map((p) => {
    const sumOfColumnL = m.records
      .filter((r) => r.player === p && r.sessionDate && r.sessionDate.getTime() >= ROUND_START_MS)
      .reduce((sum, r) => sum + r.score, 0);
    const ok = sumOfColumnL === m.roundTotal[p];
    if (!ok) allMatch = false;
    return {
      player: p,
      roundTotal: m.roundTotal[p],
      sumOfColumnL,
      gapToTarget: Math.max(0, ROUND.TARGET - m.roundTotal[p]),
      check: ok ? "✓ match" : "✗ MISMATCH",
    };
  }));
  console.log(allMatch
    ? `✓ Every round total equals the sum of column L for that player's rows whose SESSION falls on/after ${ROUND.START}.`
    : "✗ At least one round total does NOT match the raw column-L sum — investigate.");

  // ---- 1b) Nights that ran past midnight ----
  // Each of these was two sessions on two calendar days until the small-hours
  // hands were rolled back onto the evening they belong to. Listed so the
  // merging is visible and checkable rather than silent.
  const merged = m.sessions.filter((s) => s.ranPastMidnight);
  console.log(`Sessions that ran past midnight — ${merged.length} of ${m.sessions.length}` +
    ` (a new session day starts at ${String(NIGHT_ENDS_AT_HOUR).padStart(2, "0")}:00):`);
  if (merged.length) {
    console.table(merged.map((s) => {
      const rows = m.records.filter((r) => r.sessionKey === s.key);
      const days = [...new Set(rows.map((r) => r.rawDate).filter(Boolean))];
      return {
        session: s.label,
        hands: new Set(rows.map((r) => r.hand)).size,
        "form dates merged": days.join(" + "),
        "latest hand at": fmtClock(Math.max(...rows.map((r) => r.tsMs || 0))),
      };
    }));
  }

  // ---- 2) The sessions that make up the round ----
  const roundSessions = m.sessionsRound || [];
  console.log(`Sessions in ${ROUND.LABEL} — ${roundSessions.length} in total:`);
  console.table(roundSessions.map((s, i) => ({
    "#": i + 1,
    date: s.key,
    label: s.label,
    ...Object.fromEntries(PLAYERS.map((p) => [p, s.perPlayer[p]])),
  })));

  const first = roundSessions[0] || null;
  const firstIsStart = !!first && !!first.date && first.date.getTime() === ROUND_START_MS;
  console.log(firstIsStart
    ? `✓ First session of the round is ${first.label} — the configured start (${ROUND.START}).`
    : `✗ First session is ${first ? first.label : "(none)"} — expected the ${ROUND.START} session.`);

  const noneBefore = roundSessions.every((s) => s.date && s.date.getTime() >= ROUND_START_MS);
  console.log(noneBefore
    ? `✓ No session dated before ${ROUND.START} appears in the round.`
    : `✗ A session dated before ${ROUND.START} leaked into the round.`);

  const excluded = m.sessions.filter((s) => !roundSessions.includes(s));
  console.log(`Excluded (pre-round) sessions — ${excluded.length}:`, excluded.map((s) => s.label));

  // ---- 3) Undated rows. These belong to NO session, so they are invisible on
  //         both charts and count towards no round — exactly the failure mode
  //         where a hand is entered but the graph never moves. Never silent.
  const undated = m.records.filter((r) => !r.date);
  if (undated.length) {
    console.warn(
      `⚠ ${undated.length} row(s) have an unreadable date in column B and are excluded ` +
      `from every session, chart and round total. Raw values seen: ` +
      `${[...new Set(undated.map((r) => JSON.stringify(r.rawDate)))].join(", ")}`
    );
    console.table(undated.map((r) => ({
      hand: r.hand, player: r.player, columnB: r.rawDate, score: r.score,
    })));
  } else {
    console.log("✓ Every row has a readable date — no hands stranded off the charts.");
  }

  console.groupEnd();
  return { allMatch, firstIsStart, noneBefore, roundSessions, excluded };
  /* eslint-enable no-console */
}

/** Build the "latest hand" summary from the rows of a single hand. */
export function summariseHand(handRows, fallbackRec) {
  // Declaring side = players who said they won the auction (F = Yes).
  const declaringRows = handRows.filter((r) => r.wonAuction);
  const defendingRows = handRows.filter((r) => !r.wonAuction);

  // The declarer's own row carries the contract details (G names a player).
  const declarerRow =
    handRows.find((r) => r.declarerRaw && r.declarer !== "Unknown" && r.player === r.declarer) ||
    handRows.find((r) => r.declarerRaw) ||
    declaringRows[0] || fallbackRec;

  const declarerName = (declarerRow && declarerRow.declarer !== "Unknown")
    ? declarerRow.declarer
    : (declarerRow ? declarerRow.player : "?");

  // Partner = the other player on the declaring side who isn't the declarer.
  let partner = null;
  const declSidePlayers = [...new Set(declaringRows.map((r) => r.player))];
  const partners = declSidePlayers.filter((p) => p !== declarerName && p !== "Unknown");
  if (partners.length === 1) partner = partners[0];
  // If ambiguous (0 or >1 candidates) we leave partner null and show declarer only.

  // Every player on a side logs the SAME per-player score, so show a single
  // representative value (not the sum of both partners). Prefer the declarer's
  // own row for the declaring side; fall back to any side member.
  const declScore = (declarerRow && declarerRow.wonAuction)
    ? declarerRow.score
    : (declaringRows[0] ? declaringRows[0].score : 0);
  const defScore = defendingRows[0] ? defendingRows[0].score : 0;

  // The defending pair, named, so a hand that went down can say who actually
  // took the points rather than just showing the declarers' nil.
  const defenders = [...new Set(defendingRows.map((r) => r.player))].filter((p) => p !== "Unknown");

  const level = declarerRow ? declarerRow.level : 0;
  const suit = declarerRow ? declarerRow.suit : "";
  const doubled = declarerRow ? declarerRow.doubled : "";
  const tricksMade = declarerRow ? declarerRow.tricksMade : 0;
  const tricksNeeded = level > 0 ? level + 6 : 0;
  const resultDiff = tricksNeeded > 0 ? tricksMade - tricksNeeded : null;

  return {
    handNo: (declarerRow && declarerRow.hand) || (fallbackRec && fallbackRec.hand) || "?",
    dateLabel: fmtDate(declarerRow ? declarerRow.date : (fallbackRec && fallbackRec.date)),
    declarer: declarerName,
    partner,
    level, suit, doubled,
    tricksNeeded, tricksMade, resultDiff,
    declScore, defScore, defenders,
    hasContract: level > 0,
  };
}
