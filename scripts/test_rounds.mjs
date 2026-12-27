// One round ending and the next beginning: when the won round gives way, and
// that nothing from it leaks into the new one.
//   node scripts/test_rounds.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const VERSION = readFileSync(new URL("../index.html", import.meta.url), "utf8").match(/app\.js\?v=([0-9a-z]+)/)[1];
const { CONFIG } = await import(`../config.js?v=${VERSION}`);
const data = await import(`../data.js?v=${VERSION}`);
const { celebrate } = await import(`../celebrations.js?v=${VERSION}`);

let n = 0;
const test = (name, fn) => { fn(); n += 1; console.log("ok  " + name); };
const PLAYERS = ["David", "Vivienne", "Hamish", "Caroline"];
const hand = (date, no, pts, time = "20:00:00") => PLAYERS.map((p, i) =>
  [`${date} ${time}`, date, no, p, 10, i < 2 ? "Yes" : "No", i < 2 ? "David" : "", i < 2 ? 4 : "", i < 2 ? "Spades" : "", i < 2 ? 10 : "", "", pts[i]]);
const WON = [["header"], ...hand("07/12/2026", 1, [30000, 20000, 0, 0]), ...hand("14/12/2026", 2, [21000, 20000, 0, 0])];
const FIRST = hand("28/12/2026", 3, [420, 420, 0, 0]);
const at = (d, h = 12) => new Date(2026, 11, d, h);
const build = (rows, now, next) => { CONFIG.SESSION.NEXT_SESSION = next; return data.buildModel(rows, now); };

test("a won round stays up until its next night", () => {
  for (const next of ["", "14/12/2026", "28/12/2026"]) {
    const m = build(WON, at(27, 23), next);
    assert.equal(m.roundLabel, "Round 2");
    assert.deepEqual(m.finish.winners, ["David"]);
  }
});
test("on the planned day the new round is open, at nought, before a hand is played", () => {
  const m = build(WON, at(28, 0), "28/12/2026");
  assert.equal(m.roundLabel, "Round 3");
  assert.equal(data.ROUND.START, "28/12/2026");
  assert.equal(m.finish, null);
  assert.deepEqual(m.roundTotal, { David: 0, Vivienne: 0, Hamish: 0, Caroline: 0 });
  assert.equal(m.sessionsRound.length, 0);
  assert.equal(m.pastRounds.length, 1);
  assert.equal(m.pastRounds[0].finalTotals.David, 51000);
  assert.equal(m.grand.David, 51000);                 // all-time is untouched
});
test("without a planned date, or with an old one, it waits for the first hand", () => {
  for (const next of ["", "14/12/2026"]) {
    assert.equal(build(WON, at(28, 20), next).roundLabel, "Round 2");
    assert.equal(build([...WON, ...FIRST], at(28, 20), next).roundLabel, "Round 3");
  }
});
test("the first hand counts for the new round only", () => {
  const m = build([...WON, ...FIRST], at(28, 20), "28/12/2026");
  assert.deepEqual(m.roundTotal, { David: 420, Vivienne: 420, Hamish: 0, Caroline: 0 });
  assert.equal(m.pastRounds.length, 1);
  assert.equal(m.grand.David, 51420);
});
test("if the planned night slips, the round starts on the night actually played", () => {
  const m = build([...WON, ...hand("30/12/2026", 3, [420, 420, 0, 0])], at(30, 20), "28/12/2026");
  assert.equal(m.roundLabel, "Round 3");
  assert.equal(data.ROUND.START, "30/12/2026");
});
test("a round nobody has won is not cut short by the planned date", () => {
  const m = build(WON.slice(0, 5), at(28, 20), "28/12/2026");
  assert.equal(m.roundLabel, "Round 2");
  assert.equal(m.roundTotal.David, 30000);
});
test("the first hand is announced, whether or not the round was already open", () => {
  for (const next of ["", "28/12/2026"]) {
    const before = build(WON, at(28, 19), next), after = build([...WON, ...FIRST], at(28, 20), next);
    assert.equal(celebrate(before, after).filter((t) => t.includes("Round 3 is under way")).length, 1);
    const later = build([...WON, ...FIRST, ...hand("28/12/2026", 4, [0, 0, 100, 100], "20:10:00")], at(28, 21), next);
    assert.ok(!celebrate(after, later).some((t) => t.includes("under way")));
  }
});
console.log(`ALL PASS (${n} tests)`);
