// =============================================================================
// trophies.js — the round trophies.
//
// Every trophy is worked out per 50,000-point round. While a round is being
// played its holder is provisional ("so far"); once the round is won the
// holder is final and goes on the honours board. Past rounds are worked out
// the same way from the same hands, so the board is full from the start.
//
// Pure: no page code, no network, no clock of its own. It is handed the model
// that data.js built, a round's boundaries, the bridge problems' answer log
// (or null) and the time, and returns plain objects. Run in Node by
// scripts/test_trophies.mjs.
// =============================================================================

import { PLAYERS, classOf, fmtDate, fmtNum } from "./data.js?v=20261206c";
import { replay, dayOf } from "./srs.js?v=20261206c";

// ---- Every threshold, in one place ------------------------------------------
export const RULES = {
  /** The Desert: a hand counts while the player held FEWER than this many HCP. */
  DESERT_BELOW_HCP: 10,

  /** Icarus: the declaring pair held at least this many HCP between them... */
  ICARUS_MIN_HCP: 30,
  /** ...and bid at least this level (a slam), or a doubled or redoubled game. */
  ICARUS_SLAM_LEVEL: 6,

  /** Houdini: a doubled or redoubled game or slam made with FEWER than this... */
  HOUDINI_GAME_BELOW_HCP: 23,
  /** ...or a doubled or redoubled part-score made with FEWER than this. */
  HOUDINI_PART_BELOW_HCP: 19,

  /** The Geoffrey: scoring hands a player needs in the round to qualify. */
  GEOFFREY_MIN_HANDS: 20,

  /** Teacher's Pet: the answer log's first day. Rounds that ended before it
   *  have no holder. */
  LOG_BEGAN: "2026-11-28",

  /** Trophies that don't count towards the Victor Ludorum. */
  NOT_FOR_VICTOR: ["icarus"],
};

/** Names, and the one line under each that says what it is for. Victor
 *  Ludorum first: this is the order they are shown in. */
export const TROPHIES = [
  { key: "victor", name: "Victor Ludorum", blurb: "Most trophies in the round. Icarus doesn't count." },
  { key: "desert", name: "The Desert", blurb: "Longest run of hands with fewer than 10 points." },
  { key: "icarus", name: "Icarus", blurb: "Booby prize: 30 points or more between you, a slam or a doubled game bid, and down it went." },
  { key: "houdini", name: "Houdini", blurb: "A doubled contract made on next to nothing." },
  { key: "phoenix", name: "Phoenix", blurb: "How far behind the round's winner once was, at the end of a night." },
  { key: "geoffrey", name: "The Geoffrey", blurb: "Biggest share of points from part-scores. After Boycott, blocking his way to 50,000." },
  { key: "alchemist", name: "The Alchemist", blurb: "Best efficiency: most points won per high card point held." },
  { key: "teacher", name: "Teacher's Pet", blurb: "Longest run of days with bridge problems answered and no review left due." },
];

const DAY_MS = 86400000;
const SUITS = { clubs: "♣", diamonds: "♦", hearts: "♥", spades: "♠", "no trumps": "NT", notrumps: "NT", nt: "NT" };
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const isDoubled = (d) => /^(re)?double/i.test(String(d || "").trim());

/** Plain-text contract: "6♣", "3NT*" (doubled), "4♥**" (redoubled). */
function contractText(level, suit, doubled) {
  const d = String(doubled || "").trim().toLowerCase();
  const mark = d.startsWith("redouble") ? "**" : d.startsWith("double") ? "*" : "";
  return `${level}${SUITS[String(suit).toLowerCase()] || suit}${mark}`;
}

/** "3 Oct 26", or "3 Oct 26 to 10 Oct 26" when the two days differ. */
function spanText(from, to) {
  const a = fmtDate(from), b = fmtDate(to);
  return a === b ? a : `${a} to ${b}`;
}

/** The players with the highest score, or none if nobody has one above zero. */
function leadersOf(scoreOf) {
  const scored = PLAYERS.filter((p) => scoreOf(p) > 0);
  if (!scored.length) return [];
  const best = Math.max(...scored.map(scoreOf));
  return scored.filter((p) => scoreOf(p) === best);
}

// =============================================================================
// Rounds
// =============================================================================

/**
 * Every round the model knows about, oldest first, as boundaries:
 *   { label, startMs, endMs, won, current, winners, target, ... }
 * startMs and endMs are session days (midnight), both inclusive. A round that
 * has been won ends on the night it was won, because the round runs to the end
 * of that night; a round still being played has no end yet.
 */
export function roundsOf(m) {
  const past = (m.pastRounds || []).map((r) => ({
    label: r.label, startMs: r.start ? r.start.getTime() : Infinity, endMs: r.sessionMs,
    won: true, current: false, winners: r.winners, target: r.target,
    handNo: r.handNo, sessionLabel: r.sessionLabel, finalTotals: r.finalTotals,
  }));
  const f = m.finish;
  const current = {
    label: m.roundLabel, startMs: m.roundStart ? m.roundStart.getTime() : Infinity,
    endMs: f ? f.sessionMs : Infinity,
    won: !!f, current: true, winners: f ? f.winners : [],
    handNo: f ? f.handNo : "", sessionLabel: f ? f.sessionLabel : "", finalTotals: { ...m.roundTotal },
  };
  return [...past, current];
}

/** The round's hands in the order they were played, each with its rows and
 *  the de-duplicated HCP the High card points panel uses. */
function handsOf(m, round) {
  const hcp = new Map((m.handHcp || []).map((h) => [h.key, h.per]));
  const hands = new Map();
  m.records.forEach((r) => {
    if (!PLAYERS.includes(r.player) || !r.sessionDate) return;
    const ms = r.sessionDate.getTime();
    if (ms < round.startMs || ms > round.endMs) return;
    const key = `${r.sessionKey}|${r.hand}`;
    if (!hands.has(key)) {
      hands.set(key, { key, sessionMs: ms, date: r.sessionDate, handNo: r.hand, firstTsMs: Infinity, rows: [], per: hcp.get(key) || {} });
    }
    const h = hands.get(key);
    if (r.tsMs) h.firstTsMs = Math.min(h.firstTsMs, r.tsMs);
    h.rows.push(r);
  });
  // The same order the finish line is judged in (data.js findFinish): by
  // night, then by when the hand was first logged, then by hand number.
  const no = (h) => { const n = parseInt(h.handNo, 10); return Number.isFinite(n) ? n : Infinity; };
  return [...hands.values()].sort((a, b) =>
    a.sessionMs - b.sessionMs || a.firstTsMs - b.firstTsMs || no(a) - no(b));
}

// =============================================================================
// The trophies
// =============================================================================

/** 1. The Desert: longest unbroken run of hands under 10 HCP. A hand whose
 *  HCP the player did not log ends the run. */
function desert(hands) {
  const best = {};
  PLAYERS.forEach((p) => {
    best[p] = { n: 0, from: null, to: null };
    let run = 0, from = null;
    hands.forEach((h) => {
      const v = h.per[p];
      if (v === undefined || v >= RULES.DESERT_BELOW_HCP) { run = 0; return; }
      if (!run) from = h.date;
      run += 1;
      if (run > best[p].n) best[p] = { n: run, from, to: h.date };
    });
  });
  const holders = leadersOf((p) => best[p].n);
  if (!holders.length) return { holders, value: "", detail: "Nobody has logged a hand under 10 points yet" };
  const b = best[holders[0]];
  return {
    holders, value: plural(b.n, "hand"), runs: best,
    detail: holders.map((p) => (holders.length > 1 ? `${p}: ` : "") + spanText(best[p].from, best[p].to)).join(" · "),
  };
}

/**
 * The hands Icarus and Houdini are made of. Only whole hands (four seats, two
 * a side) with a contract and a result logged, and both declaring partners'
 * HCP logged: without those there is no telling what the pair held.
 */
function dramas(m, hands) {
  const whole = new Map((m.wholeHands || []).map((h) => [h.key, h]));
  const icarus = [], houdini = [];
  hands.forEach((h) => {
    const w = whole.get(h.key), d = m.declarerByHand && m.declarerByHand.get(h.key);
    if (!w || !d || d.made === null || !(d.level > 0)) return;
    const pair = w.decl.map((r) => r.player);
    if (!pair.includes(d.player)) return;
    const a = h.per[pair[0]], b = h.per[pair[1]];
    if (a === undefined || b === undefined) return;
    const hcp = a + b, kind = classOf(d.level, d.suit), dbl = isDoubled(d.doubled);
    const ev = {
      pair, hcp, kind, doubled: dbl, made: d.made, handNo: h.handNo, date: h.date,
      contract: contractText(d.level, d.suit, d.doubled), by: d.tricks - (d.level + 6),
    };
    const ambitious = d.level >= RULES.ICARUS_SLAM_LEVEL || (dbl && kind === "game");
    if (!d.made && ambitious && hcp >= RULES.ICARUS_MIN_HCP) icarus.push(ev);
    const limit = kind === "part" ? RULES.HOUDINI_PART_BELOW_HCP : RULES.HOUDINI_GAME_BELOW_HCP;
    if (d.made && dbl && hcp < limit) houdini.push(ev);
  });
  return { icarus, houdini };
}

/**
 * Who holds a trophy counted in hands: most hands, then the tie-break on the
 * pair's combined HCP (highest for Icarus, lowest for Houdini). Both partners
 * are credited for each hand, so a pair with one hand between them share it.
 */
function mostHands(events, sign, none, describe) {
  const count = {}, extreme = {};
  PLAYERS.forEach((p) => { count[p] = 0; extreme[p] = null; });
  events.forEach((e) => e.pair.forEach((p) => {
    count[p] += 1;
    if (extreme[p] === null || sign * e.hcp > sign * extreme[p].hcp ||
        (e.hcp === extreme[p].hcp && Math.abs(e.by) > Math.abs(extreme[p].by))) extreme[p] = e;
  }));
  const most = leadersOf((p) => count[p]);
  if (!most.length) return { holders: [], value: "", detail: none, events, counts: count };
  const top = Math.max(...most.map((p) => sign * extreme[p].hcp));
  const holders = most.filter((p) => sign * extreme[p].hcp === top);
  return {
    holders, value: plural(count[holders[0]], "hand"), events, counts: count,
    detail: describe(extreme[holders[0]]),
  };
}

/** 2. Icarus (a booby prize). */
function icarus(events) {
  return mostHands(events, 1, "Nobody has flown too close to the sun yet", (e) =>
    `Worst: ${e.contract} with ${e.hcp} HCP, ${-e.by} down, ${fmtDate(e.date)} (${e.pair.join(" & ")})`);
}

/** 3. Houdini. */
function houdini(events) {
  return mostHands(events, -1, "No escapes yet", (e) =>
    `Best: ${e.contract} made on ${e.hcp} HCP, ${fmtDate(e.date)} (${e.pair.join(" & ")})`);
}

/** Points per player over the round's rows, and the nights they came on. */
function tally(hands) {
  const totals = {}, hcp = {}, nights = new Map();
  PLAYERS.forEach((p) => { totals[p] = 0; hcp[p] = 0; });
  hands.forEach((h) => {
    if (!nights.has(h.sessionMs)) {
      const per = {}; PLAYERS.forEach((p) => (per[p] = 0));
      nights.set(h.sessionMs, { ms: h.sessionMs, date: h.date, per });
    }
    h.rows.forEach((r) => {
      totals[r.player] += r.score;
      hcp[r.player] += r.hcp;
      nights.get(h.sessionMs).per[r.player] += r.score;
    });
  });
  return { totals, hcp, nights: [...nights.values()].sort((a, b) => a.ms - b.ms) };
}

/** 4. Phoenix: for the winner (or, in a live round, whoever leads), the widest
 *  gap to the leader at the end of any night of the round. */
function phoenix(round, t) {
  const risen = round.won ? round.winners : leadersOf((p) => t.totals[p]);
  const running = {}, worst = {};
  PLAYERS.forEach((p) => { running[p] = 0; worst[p] = { gap: 0 }; });
  t.nights.forEach((n) => {
    PLAYERS.forEach((p) => (running[p] += n.per[p]));
    const top = Math.max(...PLAYERS.map((p) => running[p]));
    const ahead = PLAYERS.filter((p) => running[p] === top);
    risen.forEach((p) => {
      const gap = top - running[p];
      if (gap > worst[p].gap) worst[p] = { gap, date: n.date, ahead };
    });
  });
  const deepest = Math.max(0, ...risen.map((p) => worst[p].gap));
  if (!deepest) {
    const who = risen.join(" & ");
    return {
      holders: [], value: "",
      detail: !risen.length ? "Nobody leads yet"
        : round.won ? `${who} ${risen.length > 1 ? "were" : "was"} never behind at the end of a night`
        : `${who} ${risen.length > 1 ? "have" : "has"} not been behind at the end of a night`,
    };
  }
  const holders = risen.filter((p) => worst[p].gap === deepest);
  const w = worst[holders[0]];
  return { holders, value: fmtNum(deepest), gap: deepest, detail: `behind ${w.ahead.join(" & ")} after ${fmtDate(w.date)}` };
}

/** 5. The Geoffrey: share of round points from part-scores declared and made. */
function geoffrey(m, hands, t) {
  const part = {}, partHands = {}, scoring = {};
  PLAYERS.forEach((p) => { part[p] = 0; partHands[p] = 0; scoring[p] = 0; });
  hands.forEach((h) => {
    const d = m.declarerByHand && m.declarerByHand.get(h.key);
    const madePart = !!d && d.made === true && d.level > 0 && classOf(d.level, d.suit) === "part";
    h.rows.forEach((r) => {
      if (r.score > 0) scoring[r.player] += 1;
      if (madePart && r.wonAuction && r.score > 0) { part[r.player] += r.score; partHands[r.player] += 1; }
    });
  });
  const share = {};
  PLAYERS.forEach((p) => {
    share[p] = scoring[p] >= RULES.GEOFFREY_MIN_HANDS && t.totals[p] > 0 ? part[p] / t.totals[p] : null;
  });
  const holders = leadersOf((p) => share[p] || 0);
  if (!holders.length) {
    const any = PLAYERS.some((p) => share[p] !== null);
    return {
      holders, value: "", shares: share, scoring,
      detail: any ? "No part-scores made yet" : `Needs ${RULES.GEOFFREY_MIN_HANDS} scoring hands in the round`,
    };
  }
  const p = holders[0];
  return {
    holders, value: `${Math.round(share[p] * 100)}%`, shares: share, scoring,
    detail: `${fmtNum(part[p])} of ${fmtNum(t.totals[p])} points from ${plural(partHands[p], "part-score")} made`,
  };
}

/** 6. The Alchemist: the round's efficiency leader, decided on the unrounded
 *  figure (round points ÷ round HCP), because the rounded ones often tie. */
function alchemist(t) {
  const ratio = {};
  PLAYERS.forEach((p) => (ratio[p] = t.hcp[p] > 0 ? t.totals[p] / t.hcp[p] : 0));
  const holders = leadersOf((p) => ratio[p]);
  if (!holders.length) return { holders, value: "", detail: "No points yet", ratios: ratio };
  const next = PLAYERS.filter((p) => !holders.includes(p) && ratio[p] > 0).sort((a, b) => ratio[b] - ratio[a])[0];
  return {
    holders, value: String(Math.round(ratio[holders[0]])), ratios: ratio,
    detail: `${ratio[holders[0]].toFixed(2)} points per HCP` + (next ? `, ahead of ${next} on ${ratio[next].toFixed(2)}` : ""),
  };
}

/** A session day (midnight) as one of srs.js's day numbers. Taken at noon so
 *  the 4am day boundary can't push it onto the day before. */
const srsDay = (ms) => dayOf(ms + 12 * 3600000);
/** An srs.js day number back into a date. */
const dateOfDay = (day) => { const d = new Date(day * DAY_MS); return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()); };

/**
 * 7. Teacher's Pet: longest run of days, inside the round's dates, on which a
 * player answered at least one bridge problem and ended the day with no review
 * still due. The state at the end of each day comes from replaying the log up
 * to that day with srs.js, exactly as the hub does.
 *
 *   answered, nothing left due   the run grows
 *   a review still due           the run ends (whether or not they answered)
 *   nothing due and no answers   neither: the run waits
 *
 * A day that isn't over yet can add to a run but can't end one.
 */
function teacher(round, log, now) {
  if (!log) return { holders: [], value: "", detail: "not available", unavailable: true };
  const [y, mo, d] = RULES.LOG_BEGAN.split("-").map(Number);
  const began = Date.UTC(y, mo - 1, d) / DAY_MS;
  const today = dayOf(now);
  const first = Math.max(srsDay(round.startMs), began);
  const last = Math.min(Number.isFinite(round.endMs) ? srsDay(round.endMs) : today, today);
  if (!(first <= last)) {
    return { holders: [], value: "", detail: `The answer log began on ${fmtDate(dateOfDay(began))}` };
  }

  const best = {};
  PLAYERS.forEach((p) => {
    best[p] = { n: 0 };
    const mine = log
      .filter((r) => String(r.player).trim().toLowerCase() === p.toLowerCase())
      .map((r) => ({ ...r, player: p }))
      .sort((a, b) => a.ts - b.ts);
    if (!mine.length) return;
    let upTo = 0, run = 0, from = 0;
    for (let day = first; day <= last; day++) {
      const before = upTo;
      while (upTo < mine.length && dayOf(mine[upTo].ts) <= day) upTo += 1;
      // Rows from before the round still shape what is due; only today's
      // count as "answered today".
      let answered = false;
      for (let i = before; i < upTo; i++) if (dayOf(mine[i].ts) === day) { answered = true; break; }
      const hist = replay(mine.slice(0, upTo), p);
      let due = 0;
      hist.rules.forEach((st) => { if (st.dueDay <= day) due += 1; });
      if (due > 0) { if (day < today) run = 0; continue; }
      if (!answered) continue;
      if (!run) from = day;
      run += 1;
      if (run > best[p].n) best[p] = { n: run, from, to: day };
    }
  });
  const holders = leadersOf((p) => best[p].n);
  if (!holders.length) return { holders, value: "", detail: "Nobody has finished a day's problems yet", runs: best };
  return {
    holders, value: plural(best[holders[0]].n, "day"), runs: best,
    detail: holders.map((p) => (holders.length > 1 ? `${p}: ` : "") +
      spanText(dateOfDay(best[p].from), dateOfDay(best[p].to))).join(" · "),
  };
}

/** 8. Victor Ludorum: most trophies held. A shared trophy counts for each
 *  holder; Icarus doesn't count at all. */
function victor(list) {
  const counts = {};
  PLAYERS.forEach((p) => (counts[p] = 0));
  list.forEach((t) => {
    if (RULES.NOT_FOR_VICTOR.includes(t.key)) return;
    t.holders.forEach((p) => { if (p in counts) counts[p] += 1; });
  });
  const holders = leadersOf((p) => counts[p]);
  const order = [...PLAYERS].sort((a, b) => counts[b] - counts[a]);
  return {
    holders, counts, value: holders.length ? plural(counts[holders[0]], "trophy").replace("trophys", "trophies") : "",
    detail: holders.length ? order.map((p) => `${p} ${counts[p]}`).join(" · ") : "No trophies held yet",
  };
}

// =============================================================================
// Putting them together
// =============================================================================

/**
 * Every trophy for one round, Victor Ludorum first. Each is
 *   { key, name, blurb, holders: [players], value, detail, provisional }
 * An empty holders list means "not yet earned". Ties are shared.
 *
 * `round` comes from roundsOf(). `log` is the answer log's rows (srs.js rows),
 * or null when the log is switched off or can't be read: Teacher's Pet then
 * says "not available" and every other trophy carries on. `logPending` says
 * the log simply hasn't arrived yet. `now` is the time in milliseconds.
 */
export function roundTrophies(m, round, { log = null, logPending = false, now = Date.now() } = {}) {
  const hands = handsOf(m, round);
  const t = tally(hands);
  const ev = dramas(m, hands);
  const made = {
    desert: desert(hands),
    icarus: icarus(ev.icarus),
    houdini: houdini(ev.houdini),
    phoenix: phoenix(round, t),
    geoffrey: geoffrey(m, hands, t),
    alchemist: alchemist(t),
    teacher: logPending && !log
      ? { holders: [], value: "", detail: "Reading the answer log…", pending: true }
      : teacher(round, log, now),
  };
  const dress = (key, fields) => {
    const { name, blurb } = TROPHIES.find((x) => x.key === key);
    return { key, name, blurb, holders: [], value: "", detail: "", provisional: !round.won, ...fields };
  };
  const rest = TROPHIES.filter((x) => x.key !== "victor").map((x) => dress(x.key, made[x.key]));
  return [dress("victor", victor(rest)), ...rest];
}

/**
 * The trophies for every round the model knows about.
 * Returns { rounds, current, completed }: each entry is { round, list, by },
 * where `list` is roundTrophies() and `by` the same trophies keyed by name.
 * `rounds` is oldest first; `current` is the round being played; `completed`
 * is every round that has been won (the honours board), oldest first.
 */
export function allTrophies(m, opts = {}) {
  const rounds = roundsOf(m).map((round) => {
    const list = roundTrophies(m, round, opts);
    return { round, list, by: Object.fromEntries(list.map((t) => [t.key, t])) };
  });
  return {
    rounds,
    current: rounds[rounds.length - 1],
    completed: rounds.filter((r) => r.round.won),
  };
}
