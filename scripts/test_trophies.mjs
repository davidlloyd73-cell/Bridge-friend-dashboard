// Tests for trophies.js (the round trophies). Run from the repo root:
//   node scripts/test_trophies.mjs
//
// Small hand-made evenings go through the real buildModel in data.js, so the
// trophies are tested on the same records the pages give them.

import { readFileSync } from "node:fs";

const VERSION = readFileSync(new URL("../index.html", import.meta.url), "utf8").match(/app\.js\?v=([0-9a-z]+)/)[1];
const { CONFIG } = await import(`../config.js?v=${VERSION}`);
const data = await import(`../data.js?v=${VERSION}`);
// The real next-session date would open a new round behind these made-up evenings.
CONFIG.SESSION.NEXT_SESSION = "";
const T = await import(`../trophies.js?v=${VERSION}`);
const srs = await import(`../srs.js?v=${VERSION}`);
const { readLogRows } = await import(`../puzzle-log.js?v=${VERSION}`);

let fails = 0, passes = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? passes++ : fails++;
  if (!ok) console.log(`FAIL ${name}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
};
const ok = (name, cond) => eq(name, !!cond, true);

// ---------------------------------------------------------------- making hands
const [D, V, H, C] = ["David", "Vivienne", "Hamish", "Caroline"];
const HEADER = ["Timestamp", "Date", "Hand Number", "Player", "Point count of hand", "Did your team win the Auction?",
  "Declarer", "How Many Tricks did you contract to make?", "In what Suit?", "How Many Tricks did you make?",
  "Doubled(optional Question)", "Now Many Points did you score?"];
const START = data.parseUKDate(CONFIG.ROUND.START);
const TARGET = CONFIG.ROUND.TARGET;
const uk = (d) => `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
/** The date `n` days into the round. */
const night = (n) => new Date(START.getFullYear(), START.getMonth(), START.getDate() + n);

/**
 * One hand as its four form rows. `pair` declares (first name is declarer);
 * `hcp` is [David, Vivienne, Hamish, Caroline], with null for "not logged";
 * `tricks` is what declarer took; `pts` goes to whichever side won the hand.
 */
let handNo = 0, clock = 0;
function hand({ day = 0, pair = [D, V], level = 1, suit = "Spades", tricks = null, doubled = "", hcp = [10, 10, 10, 10], pts = 100, contract = true }) {
  handNo += 1; clock += 1;
  const made = (tricks === null ? level + 6 : tricks) >= level + 6;
  const date = night(day);
  return [D, V, H, C].map((p, i) => {
    const side = pair.includes(p);
    const stamp = `${uk(date)} 20:${String(clock % 60).padStart(2, "0")}:${String(10 + i).padStart(2, "0")}`;
    return [stamp, uk(date), handNo, p, hcp[i] === null ? "" : hcp[i], side ? "Yes" : "No",
      side && contract ? pair[0] : "", side && contract ? level : "", side && contract ? suit : "",
      side && contract ? (tricks === null ? level + 6 : tricks) : "", side && contract ? doubled : "",
      side === made ? pts : 0];
  });
}
const model = (...hands) => data.buildModel([HEADER, ...hands.flat()]);
/** The current round's trophies, by key. */
const current = (m, opts = {}) => T.allTrophies(m, { now: night(200).getTime(), ...opts }).current.by;

// ---------------------------------------------------------------- the shape
{
  const m = model(hand({}));
  const all = T.allTrophies(m, { now: night(1).getTime() });
  eq("eight trophies, Victor Ludorum first", all.current.list.map((t) => t.key),
    ["victor", "desert", "icarus", "houdini", "phoenix", "geoffrey", "alchemist", "teacher"]);
  ok("each has key, name, holders, value, detail, provisional", all.current.list.every((t) =>
    t.key && t.name && t.blurb && Array.isArray(t.holders) && typeof t.value === "string" && typeof t.detail === "string" && typeof t.provisional === "boolean"));
  ok("a live round is provisional", all.current.list.every((t) => t.provisional));
  eq("no round has been won, so the honours board is empty", all.completed.length, 0);
  ok("every threshold is in RULES", ["DESERT_BELOW_HCP", "ICARUS_MIN_HCP", "ICARUS_SLAM_LEVEL", "HOUDINI_GAME_BELOW_HCP",
    "HOUDINI_PART_BELOW_HCP", "GEOFFREY_MIN_HANDS", "LOG_BEGAN", "NOT_FOR_VICTOR"].every((k) => k in T.RULES));
  eq("an empty sheet gives eight trophies nobody holds",
    T.allTrophies(data.buildModel([HEADER]), { now: night(1).getTime() }).current.list.map((t) => t.holders.length), [0, 0, 0, 0, 0, 0, 0, 0]);
}

// ---------------------------------------------------------------- 1. The Desert
{
  // David: 5, 9, (not logged), 4, 3, 2 → the unlogged hand ends the first run,
  // so his best is the three after it, not six. Vivienne has two, split by a 10.
  const m = model(
    hand({ hcp: [5, 9, 13, 13] }), hand({ hcp: [9, 9, 11, 11] }), hand({ hcp: [null, 10, 15, 15] }),
    hand({ hcp: [4, 12, 12, 12] }), hand({ day: 7, hcp: [3, 9, 14, 14] }), hand({ day: 7, hcp: [2, 12, 13, 13] }));
  const t = current(m).desert;
  eq("Desert: an unlogged hand ends the run", [t.holders, t.value], [[D], "3 hands"]);
  ok("Desert: the detail gives the dates it spanned", t.detail.includes(data.fmtDate(night(0))) && t.detail.includes(data.fmtDate(night(7))));
  eq("Desert: 9 counts and 10 does not", t.runs[V].n, 2);
}
{
  const m = model(hand({ hcp: [9, 9, 11, 11] }), hand({ hcp: [8, 8, 12, 12] }));
  eq("Desert: a tie is shared", current(m).desert.holders, [D, V]);
  eq("Desert: nobody under 10, nobody holds it", current(model(hand({}))).desert.holders, []);
}

// ---------------------------------------------------------------- 2. Icarus
// The declaring pair is David (hcp[0]) and Vivienne (hcp[1]).
const slamDown = (a, b, extra = {}) => hand({ level: 6, suit: "No Trumps", tricks: 10, hcp: [a, b, 40 - a - b, 0], pts: 100, ...extra });
const icarusOf = (...hands) => current(model(...hands)).icarus;
{
  eq("Icarus: a slam down with 29 between them does not count", icarusOf(slamDown(15, 14)).holders, []);
  eq("Icarus: ... with exactly 30 it does, and both partners are credited", icarusOf(slamDown(15, 15)).holders, [D, V]);
  eq("Icarus: ... and with 31", icarusOf(slamDown(16, 15)).holders, [D, V]);
  eq("Icarus: a slam that makes is no Icarus", icarusOf(slamDown(16, 16, { tricks: 12 })).holders, []);
  eq("Icarus: one partner's HCP not logged, no Icarus", icarusOf(hand({ level: 6, tricks: 10, hcp: [20, null, 5, 5] })).holders, []);
  eq("Icarus: a grand slam down counts", icarusOf(slamDown(17, 16, { level: 7, tricks: 12 })).holders, [D, V]);

  const game = (extra) => hand({ level: 4, suit: "Hearts", tricks: 8, hcp: [16, 14, 5, 5], ...extra });
  eq("Icarus: a doubled game down with 30 counts", icarusOf(game({ doubled: "Doubled" })).holders, [D, V]);
  eq("Icarus: ... and a redoubled one", icarusOf(game({ doubled: "Redoubled" })).holders, [D, V]);
  eq("Icarus: an undoubled game down does not", icarusOf(game({})).holders, []);
  eq("Icarus: a doubled part-score down does not", icarusOf(game({ level: 2, tricks: 6, doubled: "Doubled" })).holders, []);
  eq("Icarus: a doubled game down with 29 does not", icarusOf(game({ doubled: "Doubled", hcp: [15, 14, 6, 5] })).holders, []);

  // David has two (one with each partner); Vivienne and Hamish one each.
  const t = icarusOf(slamDown(15, 15), hand({ pair: [D, H], level: 6, tricks: 9, hcp: [18, 4, 16, 2] }));
  eq("Icarus: most hands holds it", [t.holders, t.value, t.counts], [[D], "2 hands", { David: 2, Vivienne: 1, Hamish: 1, Caroline: 0 }]);
  ok("Icarus: the detail is the worst one (the most points wasted)", t.detail.includes("34 HCP") && t.detail.includes("3 down") && t.detail.includes("6♠"));

  // One hand each for two pairs: the pair with more points takes it.
  eq("Icarus: level on hands, the higher combined HCP breaks the tie",
    icarusOf(slamDown(15, 15), hand({ pair: [H, C], level: 6, tricks: 11, hcp: [4, 4, 16, 16] })).holders, [H, C]);
}

// ---------------------------------------------------------------- 3. Houdini
const dblMade = (a, b, extra = {}) => hand({ level: 4, suit: "Spades", doubled: "Doubled", hcp: [a, b, 40 - a - b, 0], ...extra });
const houdiniOf = (...hands) => current(model(...hands)).houdini;
{
  eq("Houdini: a doubled game made on 23 does not count", houdiniOf(dblMade(12, 11)).holders, []);
  eq("Houdini: ... on 22 it does, and both partners are credited", houdiniOf(dblMade(11, 11)).holders, [D, V]);
  eq("Houdini: ... and on 21", houdiniOf(dblMade(11, 10)).holders, [D, V]);
  eq("Houdini: a doubled slam uses the game line", houdiniOf(dblMade(11, 11, { level: 6 })).holders, [D, V]);
  eq("Houdini: redoubled counts", houdiniOf(dblMade(11, 11, { doubled: "Redoubled" })).holders, [D, V]);
  eq("Houdini: not doubled, no Houdini", houdiniOf(dblMade(8, 8, { doubled: "" })).holders, []);
  eq("Houdini: doubled and down, no Houdini", houdiniOf(dblMade(8, 8, { tricks: 9 })).holders, []);
  eq("Houdini: one partner's HCP not logged, no Houdini", houdiniOf(hand({ level: 4, doubled: "Doubled", hcp: [8, null, 16, 16] })).holders, []);

  const part = (a, b) => dblMade(a, b, { level: 2 });
  eq("Houdini: a doubled part-score made on 19 does not count", houdiniOf(part(10, 9)).holders, []);
  eq("Houdini: ... on 18 it does", houdiniOf(part(9, 9)).holders, [D, V]);
  eq("Houdini: ... and on 17", houdiniOf(part(9, 8)).holders, [D, V]);
  eq("Houdini: 20 is enough for a game but not a part-score", [houdiniOf(dblMade(10, 10)).holders, houdiniOf(part(10, 10)).holders], [[D, V], []]);

  const t = houdiniOf(dblMade(11, 11), hand({ pair: [H, C], level: 4, doubled: "Doubled", hcp: [12, 12, 8, 8] }));
  eq("Houdini: level on hands, the lower combined HCP breaks the tie", t.holders, [H, C]);
  ok("Houdini: the detail is the best one", t.detail.includes("16 HCP") && t.detail.includes("4♠*"));
}

// ---------------------------------------------------------------- 4. Phoenix
{
  // Night 1 Hamish & Caroline 20,000. Night 2 David & Vivienne 30,000.
  // Night 3 David & Caroline 25,000: David is home on 55,000.
  const won = [hand({ day: 0, pair: [H, C], pts: 20000 }), hand({ day: 7, pair: [D, V], pts: 30000 }), hand({ day: 14, pair: [D, C], pts: 25000 })];
  const m = model(...won);
  eq("(the round is won by David)", m.finish && m.finish.winners, [D]);
  const t = current(m).phoenix;
  eq("Phoenix: the winner's widest gap at the end of a night", [t.holders, t.value, t.gap, t.provisional], [[D], "20,000", 20000, false]);
  ok("Phoenix: the detail names the leader and the night", t.detail.includes(H) && t.detail.includes(data.fmtDate(night(0))));
  ok("once the round is won every trophy is final", Object.values(current(m)).every((x) => !x.provisional));

  const never = model(hand({ day: 0, pair: [D, V], pts: 30000 }), hand({ day: 7, pair: [D, C], pts: 25000 }));
  eq("Phoenix: no holder if the winner was never behind", current(never).phoenix.holders, []);
  ok("Phoenix: ... and the card says so", current(never).phoenix.detail.includes("never behind"));

  const live = current(model(hand({ day: 0, pair: [H, C], pts: 2000 }), hand({ day: 7, pair: [D, V], pts: 3000 })));
  eq("Phoenix: in a live round it goes, provisionally, to whoever leads", [live.phoenix.holders, live.phoenix.value, live.phoenix.provisional], [[D, V], "2,000", true]);
}

// ---------------------------------------------------------------- 5. The Geoffrey
{
  const parts = (n) => Array.from({ length: n }, () => hand({ level: 1, pts: 80 }));
  eq("Geoffrey: 19 scoring hands is one short", current(model(...parts(19))).geoffrey.holders, []);
  ok("Geoffrey: ... and the card says what is needed", current(model(...parts(19))).geoffrey.detail.includes("20"));
  const t = current(model(...parts(20))).geoffrey;
  eq("Geoffrey: 20 scoring hands qualifies", [t.holders, t.value], [[D, V], "100%"]);

  // A hand with no contract logged counts in the total but not in the share:
  // 1,600 of 2,000. A made game on top counts in the total only as well.
  const blank = current(model(...parts(20), hand({ contract: false, pts: 400 }))).geoffrey;
  eq("Geoffrey: a hand with no contract counts in the total only", [blank.holders, blank.value], [[D, V], "80%"]);
  const game = current(model(...parts(20), hand({ level: 4, pts: 1600 }))).geoffrey;
  eq("Geoffrey: a made game is not a part-score", game.value, "50%");
  const down = current(model(...parts(20), hand({ pair: [H, C], level: 2, tricks: 6, pts: 400 }))).geoffrey;
  eq("Geoffrey: points taken in defence count in the total only", down.value, "80%");
}

// ---------------------------------------------------------------- 6. The Alchemist
{
  // Vivienne 100 ÷ 19 = 5.26 and Caroline 101 ÷ 19 = 5.32: both show as 5.
  const m = model(hand({ pair: [D, V], hcp: [12, 10, 9, 9], pts: 100 }), hand({ pair: [H, C], hcp: [9, 9, 12, 10], pts: 101 }));
  eq("(the rounded efficiencies tie)", [m.efficiencyRound[V], m.efficiencyRound[C]], [5, 5]);
  const t = current(m).alchemist;
  eq("Alchemist: decided on the unrounded value", [t.holders, t.value], [[C], "5"]);
  ok("Alchemist: the detail shows the unrounded figures", t.detail.includes("5.32") && t.detail.includes("5.26"));
  eq("Alchemist: the trophy's figure is the one already on the page", t.value, String(m.efficiencyRound[C]));
  const tie = current(model(hand({ pair: [D, V], hcp: [12, 10, 9, 9] }), hand({ pair: [H, C], hcp: [9, 9, 12, 10] }))).alchemist;
  eq("Alchemist: an exact tie is shared", tie.holders, [V, C]);
}

// ---------------------------------------------------------------- 7. Teacher's Pet
{
  // December 2026: the log began on 28 November, and the round is live.
  const at = (dayOfMonth, hour = 12, min = 0) => new Date(2026, 11, dayOfMonth, hour, min).getTime();
  let n = 0;
  const row = (player, rule, day, correct, hour = 12) => ({ ts: at(day, hour, n++ % 50), player, rule, type: "open", seed: 1000 + n, correct, answer: "1S", secs: 5 });
  const m = model(hand({}));
  const pet = (log, now = at(10)) => T.allTrophies(m, { log: srs.mergeRows(log), now }).current.by.teacher;

  // David: 1st R1 right (due the 2nd). 2nd R1 right (due the 5th). 3rd nothing
  // due and no answers: the run waits. 4th a new rule, right (due the 5th).
  // 5th he answers R2 but leaves R1 due: the run ends at three days.
  // 6th he clears R1: a new run of one.
  const david = [row(D, "R1", 1, true), row(D, "R1", 2, true), row(D, "R2", 4, true), row(D, "R2", 5, true), row(D, "R1", 6, true)];
  // Vivienne: wrong on the 1st and never puts it right that day; right on the 2nd.
  const viv = [row(V, "R1", 1, false), row(V, "R1", 2, true)];
  const t = pet([...david, ...viv]);
  eq("Teacher's Pet: a day off with nothing due neither extends nor breaks the run", [t.holders, t.value], [[D], "3 days"]);
  ok("Teacher's Pet: the detail gives the dates", t.detail.includes("1 Dec 26") && t.detail.includes("4 Dec 26"));
  eq("Teacher's Pet: a day left with a review due breaks it", [t.runs[D].from !== undefined, t.runs[V].n], [true, 1]);
  eq("Teacher's Pet: a player who never answers has no run", [t.runs[H].n, t.runs[C].n], [0, 0]);
  eq("Teacher's Pet: nobody answering, nobody holds it", pet([]).holders, []);

  // Wrong then right on the same day clears it; a late-night answer (01:30)
  // belongs to the evening before, as in srs.js.
  eq("Teacher's Pet: wrong then right the same day still counts", pet([row(H, "R1", 1, false), row(H, "R1", 1, true)]).holders, [H]);
  eq("Teacher's Pet: half past one in the morning is still the day before",
    pet([row(C, "R1", 1, true), row(C, "R1", 3, true, 1)]).runs[C], { n: 2, from: srs.dayOf(at(1)), to: srs.dayOf(at(2)) });

  // Today isn't over: a review still due today doesn't end the run yet.
  const open = [row(D, "R1", 8, true), row(D, "R1", 9, true)];           // R1 next due on the 12th
  const due9 = [row(D, "R1", 8, true), row(D, "R2", 8, true), row(D, "R1", 9, true)];   // R2 due on the 9th, not done
  eq("Teacher's Pet: a day in progress can't end a run", pet(due9, at(9, 18)).value, "1 day");
  eq("Teacher's Pet: ... but once it is over, it has", pet([...due9, row(D, "R1", 12, true), row(D, "R2", 12, true)], at(13)).runs[D], { n: 1, from: srs.dayOf(at(8)), to: srs.dayOf(at(8)) });
  eq("Teacher's Pet: two clean days in a row", pet(open).value, "2 days");

  // Answers from before the round's dates don't count towards it, and a round
  // that ended before the log began has no holder.
  const all = T.allTrophies(m, { log: srs.mergeRows(david), now: at(10) });
  const early = { ...all.current.round, endMs: new Date(2026, 9, 1).getTime(), won: true, winners: [D] };
  const old = T.roundTrophies(m, early, { log: srs.mergeRows(david), now: at(10) }).find((x) => x.key === "teacher");
  eq("Teacher's Pet: a round that ended before the log began has no holder", [old.holders, old.unavailable || false], [[], false]);
  const lateRound = { ...all.current.round, startMs: new Date(2026, 11, 4).getTime() };
  const late = T.roundTrophies(m, lateRound, { log: srs.mergeRows(david), now: at(10) }).find((x) => x.key === "teacher");
  eq("Teacher's Pet: only days inside the round's dates count", late.value, "1 day");

  // The log switched off, unreadable, or simply not here yet.
  const off = T.allTrophies(m, { log: null, now: at(10) }).current;
  eq("Teacher's Pet: no log, 'not available'", [off.by.teacher.holders, off.by.teacher.detail, off.by.teacher.unavailable], [[], "not available", true]);
  ok("... and every other trophy still works", off.list.length === 8 && off.by.alchemist.holders.length > 0);
  ok("Teacher's Pet: still waiting for the log says so", T.allTrophies(m, { log: null, logPending: true, now: at(10) }).current.by.teacher.pending);

  // Reading the log for the scoreboard never throws and never waits for ever.
  eq("reading the log: switched off gives null", await readLogRows({ config: { ...CONFIG, PUZZLE_LOG: { ...CONFIG.PUZZLE_LOG, FORM_ID: "" } }, fetchFn: () => { throw new Error("should not be called"); } }), null);
  eq("reading the log: a failed request gives null", await readLogRows({ config: CONFIG, fetchFn: async () => { throw new Error("offline"); } }), null);
  eq("reading the log: a refusal gives null", await readLogRows({ config: CONFIG, fetchFn: async () => ({ ok: false, status: 403, json: async () => ({}) }) }), null);
  const sheet = [["Timestamp", "Player", "Answered at", "Rule", "Type", "Seed", "Correct", "Answer", "Seconds"], [1, D, at(1), "R1", "open", 7, "Yes", "1S", 4]];
  const rows = await readLogRows({ config: CONFIG, fetchFn: async () => ({ ok: true, status: 200, json: async () => ({ values: sheet }) }) });
  eq("reading the log: rows come back ready to replay", [rows.length, rows[0].player, rows[0].correct], [1, D, true]);
}

// ---------------------------------------------------------------- 8. Victor Ludorum
{
  // David & Vivienne go down in a slam with 30 (Icarus, and nothing else).
  // Hamish holds the Desert (four hands of 9), Caroline the Alchemist (the same
  // points as Hamish from fewer HCP): one trophy each.
  const m = model(
    hand({ pair: [D, V], level: 6, tricks: 10, hcp: [15, 15, 9, 1], pts: 100 }),      // down: Hamish & Caroline +100
    hand({ pair: [D, V], level: 1, hcp: [11, 10, 9, 10], pts: 90 }),
    hand({ pair: [D, V], level: 1, hcp: [16, 15, 9, 0], pts: 90 }),
    hand({ pair: [H, C], level: 1, hcp: [11, 10, 9, 10], pts: 90 }));
  const by = current(m);
  eq("(Icarus is held by David & Vivienne)", by.icarus.holders, [D, V]);
  eq("(the Desert by Hamish, the Alchemist by Caroline, Phoenix by nobody)", [by.desert.holders, by.alchemist.holders, by.phoenix.holders], [[H], [C], []]);
  eq("Victor Ludorum: Icarus does not count", [by.victor.counts[D], by.victor.counts[V]], [0, 0]);
  eq("Victor Ludorum: a tie is shared", [by.victor.holders, by.victor.value], [[H, C], "1 trophy"]);
  ok("Victor Ludorum: each player's count is shown", [D, V, H, C].every((p) => by.victor.detail.includes(`${p} ${by.victor.counts[p]}`)));

  // A shared trophy counts for each holder.
  // (David & Vivienne share the Desert and the Alchemist: two each.)
  const shared = current(model(hand({ hcp: [9, 9, 11, 11] })));
  eq("Victor Ludorum: a shared trophy counts for each holder", [shared.desert.holders, shared.victor.counts[D], shared.victor.counts[V]], [[D, V], 2, 2]);
  eq("Victor Ludorum: nobody holding anything, nobody wins it", T.allTrophies(data.buildModel([HEADER]), { now: night(1).getTime() }).current.by.victor.holders, []);
}

// ---------------------------------------------------------------- past rounds
{
  // The Phoenix round again, then a later night, which closes it and opens the next.
  const round2 = [
    hand({ day: 0, pair: [H, C], pts: 20000, hcp: [9, 9, 11, 11] }), hand({ day: 0, pair: [H, C], level: 6, tricks: 11, hcp: [5, 5, 15, 15], pts: 50 }),
    hand({ day: 7, pair: [D, V], pts: 30000, hcp: [8, 12, 10, 10] }), hand({ day: 14, pair: [D, C], pts: 25000 }),
    hand({ day: 14, pair: [H, V], level: 4, doubled: "Doubled", hcp: [15, 10, 10, 5], pts: 790 }),      // after the line, same night: still counts
  ];
  const next = [hand({ day: 21, pair: [H, C], pts: 500, hcp: [3, 3, 17, 17] })];
  const more = [hand({ day: 28, pair: [D, V], pts: 700, hcp: [2, 2, 18, 18] }), hand({ day: 28, pair: [D, V], level: 6, tricks: 9, hcp: [16, 16, 4, 4], pts: 200 })];
  const now = night(300).getTime();

  const a = T.allTrophies(model(...round2, ...next), { now });
  eq("a won round followed by a new night is on the honours board", [a.completed.length, a.rounds.length, a.completed[0].round.winners], [1, 2, [D]]);
  ok("... and the round now in play is provisional", a.current.list.every((t) => t.provisional) && !a.completed[0].list.some((t) => t.provisional));
  eq("... with its holders final", [a.completed[0].by.phoenix.holders, a.completed[0].by.icarus.holders, a.completed[0].by.houdini.holders], [[D], [H, C], [V, H]]);
  eq("the new round starts from nothing: only its own hands count", [a.current.by.desert.value, a.current.by.icarus.holders], ["1 hand", []]);

  const again = T.allTrophies(model(...round2, ...next), { now });
  eq("a past round gives the same answer when recomputed", JSON.stringify(again.completed[0].list), JSON.stringify(a.completed[0].list));
  const later = T.allTrophies(model(...round2, ...next, ...more), { now: night(400).getTime() });
  eq("... and when more hands have been played since", JSON.stringify(later.completed[0].list), JSON.stringify(a.completed[0].list));
  eq("... while the round in play moves on", [later.current.by.desert.value, later.current.by.icarus.holders], ["2 hands", [D, V]]);

  // Won, but no later night yet: the round is still current, and already final.
  const justWon = T.allTrophies(model(...round2), { now });
  eq("a round just won is on the honours board at once", [justWon.completed.length, justWon.current.round.won, justWon.current.by.victor.provisional], [1, true, false]);
  eq("... with the same holders it will have once the next round starts",
    JSON.stringify(justWon.completed[0].list.map((t) => [t.key, t.holders, t.value])), JSON.stringify(a.completed[0].list.map((t) => [t.key, t.holders, t.value])));
  eq("TARGET is the 50,000 these rounds were built for", TARGET, 50000);
}

// ---------------------------------------------------------------- recap and toast
{
  const { buildRecap } = await import(`../recap.js?v=${VERSION}`);
  const { celebrate } = await import(`../celebrations.js?v=${VERSION}`);
  const now = night(300).getTime();
  const live = model(hand({ day: 0, pair: [H, C], pts: 2000, hcp: [9, 9, 11, 11] }));
  live.trophies = T.allTrophies(live, { now });
  const line = buildRecap(live, "").split("\n").find((l) => l.includes("Victor Ludorum"));
  ok("the recap names the provisional Victor Ludorum", line && line.includes("so far") && live.trophies.current.by.victor.holders.every((p) => line.includes(p)));
  ok("the recap still works with no trophies on the model", !buildRecap(model(hand({})), "").includes("Victor"));

  const before = model(hand({ day: 0, pair: [H, C], pts: 20000 }), hand({ day: 7, pair: [D, V], pts: 30000, hcp: [9, 12, 10, 9] }));
  const after = model(hand({ day: 0, pair: [H, C], pts: 20000 }), hand({ day: 7, pair: [D, V], pts: 30000, hcp: [9, 12, 10, 9] }), hand({ day: 14, pair: [D, C], pts: 25000 }));
  before.trophies = T.allTrophies(before, { now }); after.trophies = T.allTrophies(after, { now });
  const toast = celebrate(before, after).find((x) => x.includes("is won"));
  ok("winning the round announces the Victor Ludorum too", toast && toast.includes("Victor Ludorum: " + after.trophies.current.by.victor.holders.join(" & ")));
  delete after.trophies;
  ok("... and the toast still works without trophies", celebrate(before, after).some((x) => x.includes("is won") && !x.includes("Victor")));
}

console.log(fails ? `\n${fails} FAILED, ${passes} passed` : `ALL PASS (${passes} checks)`);
process.exit(fails ? 1 : 0);
