// Tests for srs.js and puzzle-log.js. Run from the repo root:  node scripts/test_srs.mjs
import * as srs from "../srs.js";
import { makeProblem, TYPES } from "../bridge-puzzle.js";
import { createLog, isConfigured } from "../puzzle-log.js";

let fails = 0, passes = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? passes++ : fails++;
  if (!ok) console.log(`FAIL ${name}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
};
const ok = (name, cond) => eq(name, !!cond, true);

// Midday on a given day of November 2026 (local time, so no time-zone traps).
const at = (dayOfMonth, hour = 12, min = 0) => new Date(2026, 10, dayOfMonth, hour, min).getTime();
const D0 = srs.dayOf(at(1));
let n = 0;
const row = (player, rule, day, correct, extra = {}) => ({ ts: at(day, 12, n++ % 50), player, rule, type: "open", seed: 1000 + n, correct, answer: "1S", secs: 5, ...extra });
// A fixed sequence of "random" numbers.
const seq = (...xs) => { let i = 0; return () => xs[i++ % xs.length]; };

// ---- The ladder -------------------------------------------------------------
eq("ladder is the agreed one", srs.LADDER_DAYS, [0, 1, 3, 7, 16, 35, 90]);
eq("a day starts at 4am: 01:30 belongs to the evening before", srs.dayOf(at(2, 1, 30)), D0);
eq("... and 04:30 is the new day", srs.dayOf(at(2, 4, 30)), D0 + 1);

// ---- Replaying a log ----------------------------------------------------------
{
  // Right on day 1 → step 1, due day 2. Right on day 2 → step 2, due day 5.
  // Right on day 5 → step 3, due day 12.
  const rows = [row("David", "R1", 1, true), row("David", "R1", 2, true), row("David", "R1", 5, true)];
  const st = srs.replay(rows, "David").rules.get("R1");
  eq("three right answers on time → step 3", st.step, 3);
  eq("... due 7 days after the last", st.dueDay - D0, 4 + 7);
  eq("... 3 of 3", [st.right, st.tried], [3, 3]);

  const shuffled = [rows[2], rows[0], rows[1]];
  eq("replay sorts by time, so row order doesn't matter", srs.replay(shuffled, "David").rules.get("R1"), st);
}
{
  const rows = [row("David", "R1", 1, true), row("David", "R1", 2, true), row("David", "R1", 5, false)];
  const st = srs.replay(rows, "David").rules.get("R1");
  eq("a wrong answer resets to step 0", st.step, 0);
  eq("... and is due at once", st.dueDay - D0, 4);
  const again = srs.replay([...rows, row("David", "R1", 5, true)], "David").rules.get("R1");
  eq("right after the reset → step 1, due tomorrow", [again.step, again.dueDay - D0], [1, 5]);
}
{
  // Right twice on the same day: the second is early and must not climb.
  const rows = [row("David", "R1", 1, true), row("David", "R1", 1, true), row("David", "R1", 1, true)];
  const st = srs.replay(rows, "David").rules.get("R1");
  eq("early right answers don't climb the ladder", [st.step, st.dueDay - D0], [1, 1]);
  eq("... but still count", [st.right, st.tried], [3, 3]);
}
{
  const rows = [];
  let day = 1;
  for (const gap of [1, 3, 7, 16, 35, 90, 90]) { rows.push(row("David", "R1", day, true)); day += gap; }
  const st = srs.replay(rows, "David").rules.get("R1");
  eq("the top step is 6 and stays there", st.step, 6);
  eq("... due 90 days on", st.dueDay - srs.dayOf(rows[rows.length - 1].ts), 90);
}

// ---- Two players never mix ---------------------------------------------------
{
  const rows = [row("David", "R1", 1, false), row("Vivienne", "R1", 1, true), row("Vivienne", "R2", 1, true), row("David", "R1", 1, false)];
  const d = srs.replay(rows, "David"), v = srs.replay(rows, "Vivienne");
  eq("David sees only his rule", [...d.rules.keys()], ["R1"]);
  eq("David's R1: 0 of 2, step 0", [d.rules.get("R1").right, d.rules.get("R1").tried, d.rules.get("R1").step], [0, 2, 0]);
  eq("Vivienne's R1: 1 of 1, step 1", [v.rules.get("R1").right, v.rules.get("R1").tried, v.rules.get("R1").step], [1, 1, 1]);
  eq("Vivienne has two rules", v.rules.size, 2);
  eq("Hamish has nothing", srs.replay(rows, "Hamish").answered, 0);
  const g = srs.groupTable(rows, ["David", "Vivienne", "Hamish", "Caroline"]);
  eq("group table: answered", g.map((x) => x.answered), [2, 2, 0, 0]);
  eq("group table: David's weakest rule", g[0].weakest, "R1");
  eq("group table: nothing weak for a clean sheet", g[1].weakest, null);
}

// ---- The picker's priority order -----------------------------------------------
const MAP = {};
for (const r of ["R1", "R2", "R3", "R4", "R5", "R6", "R7", "R8"]) MAP[r] = { kind: "bid", w: 1, types: { open: 10 }, eg: { open: 1 } };
MAP.P1 = { kind: "play", w: 1, types: { third: 10 }, eg: { third: 1 } };
const pick = (rows, day, session = srs.newSession(), rand = seq(0.5), map = MAP) =>
  srs.pickNext({ hist: srs.replay(rows, "David"), today: D0 + day - 1, session, ruleMap: map, rand });
{
  // R1 due since day 2, R2 due since day 4, on day 6. A wrong hand from day 3 is
  // also waiting, and there are unseen rules.
  const rows = [
    row("David", "R1", 1, true),                       // due day 2
    row("David", "R2", 1, true), row("David", "R2", 2, true), // step 2, due day 5
    row("David", "R3", 3, false, { seed: 777 }),       // wrong: due day 3, and the last wrong hand
  ];
  eq("(a) most overdue rule first", pick(rows, 6), { reason: "due", rule: "R1" });
  const r2 = [...rows, row("David", "R1", 6, true)];
  eq("(a) then the next most overdue", pick(r2, 6), { reason: "due", rule: "R3" });
  const r3 = [...r2, row("David", "R3", 6, true)];
  eq("(a) then the last due rule", pick(r3, 6), { reason: "due", rule: "R2" });
  const r4 = [...r3, row("David", "R2", 6, true)];
  eq("(b) nothing due: yesterday's missed hand, the exact one", pick(r4, 6), { reason: "replay", rule: "R3", seed: 777, type: "open" });
  const r5 = [...r4, row("David", "R3", 6, true, { seed: 777 })];
  eq("(b) only once: after replaying it, on to (c) a new rule", pick(r5, 6).reason, "new");
  ok("(c) the new rule is one never met", !["R1", "R2", "R3"].includes(pick(r5, 6).rule));
  eq("(b) not on the day of the miss itself", pick([row("David", "R3", 3, false, { seed: 777 }), row("David", "R3", 3, true)], 3).reason, "new");
}
{
  // Everything met, nothing due → the lowest success rate.
  const small = { R1: MAP.R1, R2: MAP.R2 };
  const rows = [
    row("David", "R1", 1, true), row("David", "R1", 1, true),
    row("David", "R2", 1, false), row("David", "R2", 1, true),
  ];
  eq("(d) nothing due and nothing new: the weakest rule", pick(rows, 1, srs.newSession(), seq(0.5), small), { reason: "practice", rule: "R2" });
  eq("nothing at all to go on: random", srs.pickNext({ hist: srs.replay([], "David"), today: D0, session: srs.newSession(), ruleMap: {}, rand: seq(0.5) }).reason, "random");
}
{
  // Mix of bidding and card play when the choice is free: a low roll asks for card play.
  eq("new rule: a roll under 0.3 picks card play", pick([], 1, srs.newSession(), seq(0.1, 0.5)).rule, "P1");
  ok("new rule: a higher roll picks bidding", pick([], 1, srs.newSession(), seq(0.9, 0.5)).rule.startsWith("R"));
}

// ---- The new-rule daily cap ------------------------------------------------------
{
  const rows = [];
  const metToday = [];
  for (let i = 0; i < 12; i++) {
    const p = pick(rows, 1);
    if (p.reason !== "new") break;
    metToday.push(p.rule);
    rows.push(row("David", p.rule, 1, true));
  }
  eq("at most five new rules in a day", metToday.length, srs.NEW_PER_DAY);
  eq("... all different", new Set(metToday).size, 5);
  eq("... then practice, not a sixth", pick(rows, 1).reason, "practice");
  eq("summary: none left today", srs.summary(srs.replay(rows, "David"), D0, MAP).newLeft, 0);
  eq("summary: five due tomorrow", srs.summary(srs.replay(rows, "David"), D0 + 1, MAP).due, 5);
  // Next day the five are due first; once cleared, new rules flow again.
  eq("next day: reviews come before new rules", pick(rows, 2).reason, "due");
  const day2 = [...rows, ...metToday.map((r) => row("David", r, 2, true))];
  eq("next day, reviews done: a new rule again", pick(day2, 2).reason, "new");
  eq("summary: new left on day 2", srs.summary(srs.replay(day2, "David"), D0 + 1, MAP).newLeft, 4);
}

// ---- A wrong answer comes back within the sitting -----------------------------------
for (const roll of [0, 0.5, 0.99]) {
  const session = srs.newSession();
  const rows = [];
  const gap = 3 + Math.floor(roll * 3);
  // Answer R1 wrongly, then keep taking whatever the picker offers.
  rows.push(row("David", "R1", 1, false));
  srs.noteAnswer(session, "R1", false, seq(roll));
  let others = 0, back = -1;
  for (let i = 0; i < 12; i++) {
    const p = srs.pickNext({ hist: srs.replay(rows, "David"), today: D0, session, ruleMap: MAP, rand: seq(0.5) });
    if (p.rule === "R1") { back = others; eq(`gap ${gap}: it returns marked "again"`, p.reason, "again"); break; }
    others++;
    rows.push(row("David", p.rule, 1, true));
    srs.noteAnswer(session, p.rule, true, seq(0.5));
  }
  eq(`a missed rule returns after ${gap} other problems`, back, gap);
}
{
  // Missed again on its return → booked again; got right → not booked.
  const s = srs.newSession();
  srs.noteAnswer(s, "R1", false, seq(0));
  eq("booked after a miss", s.requeue.length, 1);
  srs.noteAnswer(s, "R1", true, seq(0));
  eq("cleared when got right", s.requeue.length, 0);
}
eq("come-back text: wrong", srs.comeBackText(null, { dueDay: D0 }, false, D0), "You'll see this rule again in a few problems.");
eq("come-back text: first right", srs.comeBackText(null, { dueDay: D0 + 1 }, true, D0), "You'll see this rule again tomorrow.");
eq("come-back text: step 2", srs.comeBackText({ dueDay: D0, tried: 2 }, { dueDay: D0 + 3 }, true, D0), "You'll see this rule again in 3 days.");
ok("come-back text: early practice says so", srs.comeBackText({ dueDay: D0 + 3, tried: 2 }, { dueDay: D0 + 3 }, true, D0).startsWith("Extra practice"));

// ---- Rows in and out of the sheet --------------------------------------------------
{
  const grid = [
    ["Timestamp", "Player", "Answered at", "Rule", "Type", "Seed", "Correct", "Answer", "Seconds"],
    [46350.5, "David", 1795867530123, "Card 9 · Overcalling suits (SQOT)", "overcall", 4821, "Yes", "1S", 7.5],
    [46350.6, "Vivienne", "1795867540000", "Card 1 · Opening when balanced", "open", "1234567", "No", "1N", "12"],
    [46350.7, "", 1795867550000, "x", "open", 1, "Yes", "", 1],     // no player: dropped
    [46350.8, "David", "rubbish", "x", "open", 1, "Yes", "", 1],    // no time: dropped
  ];
  const rows = srs.parseSheetRows(grid);
  eq("sheet rows: two good ones", rows.length, 2);
  eq("sheet rows: a number comes through whole", rows[0], { ts: 1795867530123, player: "David", rule: "Card 9 · Overcalling suits (SQOT)", type: "overcall", seed: 4821, correct: true, answer: "1S", secs: 7.5 });
  eq("sheet rows: text numbers and No", [rows[1].ts, rows[1].seed, rows[1].correct, rows[1].secs], [1795867540000, 1234567, false, 12]);
  eq("merge drops duplicates and sorts", srs.mergeRows([rows[1], rows[0]], [rows[0]]).map((r) => r.player), ["David", "Vivienne"]);
  eq("no header, no rows", srs.parseSheetRows([["a", "b"], [1, 2]]), []);
}

// ---- Every rule can be dealt ---------------------------------------------------------
const t0 = Date.now();
const ruleMap = srs.buildRuleMap(makeProblem, TYPES);
const buildMs = Date.now() - t0;
const rules = Object.keys(ruleMap);
{
  // Every rule that turns up in ordinary dealing must be in the map.
  const seen = new Set();
  for (let seed = 1; seed <= 20000; seed++) seen.add(makeProblem(seed).card);
  const missing = [...seen].filter((r) => !ruleMap[r]);
  eq("the rule map covers every rule that ordinary dealing produces", missing, []);
  eq("every type appears under some rule", TYPES.map((t) => t.key).filter((k) => !rules.some((r) => ruleMap[r].types[k])), []);
  eq("the map is the same every time it is built", JSON.stringify(srs.buildRuleMap(makeProblem, TYPES)) === JSON.stringify(ruleMap), true);
  let worst = 0;
  for (const rule of rules) {
    for (let i = 0; i < 5; i++) {
      const t1 = Date.now();
      const p = srs.dealForRule(rule, ruleMap, makeProblem);
      worst = Math.max(worst, Date.now() - t1);
      if (!p || p.card !== rule) { fails++; console.log("FAIL can't deal", rule); break; }
      if (p.seed < srs.TYPED_SEED_MIN) { fails++; console.log("FAIL dealt number not in the typed range", rule, p.seed); break; }
      const again = srs.dealByNumber(p.seed, p.type, makeProblem, TYPES);
      if (JSON.stringify(again) !== JSON.stringify(p)) { fails++; console.log("FAIL dealt hand not reproducible", rule, p.seed, p.type); break; }
      passes++;
    }
  }
  const plain = makeProblem(4821);
  eq("hub.html?p=4821 is still the same problem", JSON.stringify(srs.dealByNumber(4821, null, makeProblem, TYPES)), JSON.stringify(plain));
  eq("... even with a stray type on a plain number", JSON.stringify(srs.dealByNumber(4821, "ltc", makeProblem, TYPES)), JSON.stringify(plain));
  const kinds = rules.reduce((o, r) => { o[ruleMap[r].kind] = (o[ruleMap[r].kind] || 0) + 1; return o; }, {});
  console.log(`\n${rules.length} rules (${JSON.stringify(kinds)}); map built in ${buildMs} ms; slowest deal for a rule ${worst} ms.`);
}

// ---- The log: queue first, drop only when read back --------------------------------------
function fakeStorage() { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), m }; }
const CFG = {
  SHEET_ID: "sheet", API_KEY: "key",
  PUZZLE_LOG: { FORM_ID: "form", RANGE: "Puzzle log!A:I", ENTRY: { player: "entry.1", at: "entry.2", rule: "entry.3", type: "entry.4", seed: "entry.5", correct: "entry.6", answer: "entry.7", secs: "entry.8" } },
};
const HEAD = ["Timestamp", "Player", "Answered at", "Rule", "Type", "Seed", "Correct", "Answer", "Seconds"];
eq("empty PUZZLE_LOG is not configured", isConfigured({ PUZZLE_LOG: { FORM_ID: "", ENTRY: {}, RANGE: "x" } }), false);
eq("a filled one is", isConfigured(CFG), true);
eq("one missing entry id is not", isConfigured({ ...CFG, PUZZLE_LOG: { ...CFG.PUZZLE_LOG, ENTRY: { ...CFG.PUZZLE_LOG.ENTRY, secs: "" } } }), false);
await (async () => {
  // Local only: nothing is fetched, and the rows survive a reload.
  const storage = fakeStorage();
  let calls = 0;
  const local = createLog({ config: { PUZZLE_LOG: { FORM_ID: "" } }, storage, fetchFn: async () => { calls++; } });
  local.add({ ts: 1000, player: "David", rule: "R1", type: "open", seed: 5, correct: true, answer: "1S", secs: 3 });
  eq("local only: sync does nothing", await local.sync(), false);
  eq("local only: no network at all", calls, 0);
  const reload = createLog({ config: { PUZZLE_LOG: { FORM_ID: "" } }, storage, fetchFn: async () => { calls++; } });
  eq("local only: the row is still there after a reload", reload.rows().length, 1);

  // Shared: the sheet is a list the fake Form appends to (when it is "online").
  const sheet = [HEAD];
  let online = true, posts = 0, clock = 100000;
  const fetchFn = async (url, opts) => {
    if (!online) throw new Error("offline");
    if (url.includes("formResponse")) {
      posts++;
      const b = opts.body;
      eq("posted without CORS", opts.mode, "no-cors");
      sheet.push([1, b.get("entry.1"), Number(b.get("entry.2")), b.get("entry.3"), b.get("entry.4"), Number(b.get("entry.5")), b.get("entry.6"), b.get("entry.7"), Number(b.get("entry.8"))]);
      return { ok: false, type: "opaque" };
    }
    return { ok: true, json: async () => ({ values: sheet }) };
  };
  const st2 = fakeStorage();
  const mk = () => createLog({ config: CFG, storage: st2, fetchFn, now: () => clock, retryMs: 30000 });
  let log = mk();
  online = false;
  log.add({ ts: 2000, player: "David", rule: "R1", type: "open", seed: 6, correct: false, answer: "1N", secs: 4 });
  await new Promise((r) => setTimeout(r, 5));
  eq("offline: the row is queued and usable", [log.pending(), log.rows().length], [1, 1]);
  eq("offline: sync fails quietly", await log.sync(), false);
  ok("offline: the error is noted", log.status().error);
  eq("offline: still queued", log.pending(), 1);

  // Reload while offline, then come back online: the queue is retried.
  log = mk();
  eq("after a reload the queued row is still there", log.pending(), 1);
  online = true; clock += 60000;
  await log.sync();
  eq("back online: the queued row is posted again", posts, 1);
  eq("... but stays queued until it is read back", log.pending(), 1);
  eq("the next read confirms it and empties the queue", [await log.sync(), log.pending()], [true, 0]);
  eq("the row is now known from the sheet", log.rows().map((r) => r.seed), [6]);

  // A second device, another player: both see both, schedules stay apart.
  const other = createLog({ config: CFG, storage: fakeStorage(), fetchFn, now: () => clock });
  other.add({ ts: 3000, player: "Vivienne", rule: "R1", type: "open", seed: 7, correct: true, answer: "1S", secs: 2 });
  await new Promise((r) => setTimeout(r, 5));
  await other.sync(); await log.sync();
  eq("two devices read the same log", [log.rows().length, other.rows().length], [2, 2]);
  eq("David's R1 is at step 0", srs.replay(log.rows(), "David").rules.get("R1").step, 0);
  eq("Vivienne's R1 is at step 1", srs.replay(log.rows(), "Vivienne").rules.get("R1").step, 1);

  // A row posted twice shows up once.
  sheet.push(sheet[1].slice());
  await log.sync();
  eq("a duplicate in the sheet is ignored", log.rows().length, 2);

  // Storage that refuses to save: still works in memory, and says so.
  const broken = createLog({ config: { PUZZLE_LOG: {} }, storage: { getItem: () => { throw new Error("no"); }, setItem: () => { throw new Error("no"); } }, fetchFn });
  broken.add({ ts: 4000, player: "David", rule: "R1", type: "open", seed: 8, correct: true, answer: "1S", secs: 1 });
  eq("no storage: the row is kept in memory", broken.rows().length, 1);
  eq("no storage: and the log says it isn't saved", broken.status().saved, false);
})();

console.log(fails ? `\n${fails} FAILED, ${passes} passed` : `\nALL PASS (${passes} checks)`);
process.exit(fails ? 1 : 0);
