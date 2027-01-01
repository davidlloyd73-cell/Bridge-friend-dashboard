// The site's own "Add a hand" page: what it suggests, what it checks, and
// exactly what it would post to the Google Form.
//   node scripts/test_entry.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const VERSION = readFileSync(new URL("../index.html", import.meta.url), "utf8").match(/app\.js\?v=([0-9a-z]+)/)[1];
const { CONFIG } = await import(`../config.js?v=${VERSION}`);
const data = await import(`../data.js?v=${VERSION}`);
const S = await import(`../score-entry.js?v=${VERSION}`);

let n = 0;
const test = (name, fn) => { fn(); n += 1; console.log("ok  " + name); };
const PLAYERS = CONFIG.PLAYERS;
const F = CONFIG.SCORE_FORM;

// Rows as the Form writes them (A:L). 28 Dec: Hamish & Vivienne v David & Caroline.
const row = (time, hand, player, hcp, won, decl, lvl, suit, tricks, dbl, score) =>
  [`28/12/2026 ${time}`, "28/12/2026", String(hand), player, String(hcp), won, decl, lvl, suit, tricks, dbl, String(score)];
const NIGHT = [
  ["header"],
  row("22:33:09", 978, "David", 13, "No", "", "", "", "", "", 200),
  row("22:33:24", 978, "Hamish", 10, "Yes", "Vivienne", "4", "Spades", "8", "No", 0),
  row("22:33:40", 978, "Caroline", 10, "No", "", "", "", "", "", 200),
  row("22:34:25", 978, "Vivienne", 7, "Yes", "Vivienne", "4", "Spades", "8", "", 0),
  row("22:45:16", 979, "David", 8, "No", "", "", "", "", "", 200),
  row("22:45:19", 979, "Caroline", 7, "No", "", "", "", "", "", 200),
  row("22:46:25", 979, "Hamish", 15, "Yes", "Vivienne", "4", "Spades", "8", "No", 0),
];
const NOW = new Date(2026, 11, 28, 22, 50).getTime();
const recs = (rows = NIGHT) => data.buildModel(rows, new Date(NOW)).records;

test("the config matches the live Form's questions", () => {
  assert.equal(F.LIVE, false, "keep practice mode until a test Form has proved the post");
  assert.equal(Object.keys(F.ENTRY).length, 10);
  Object.values(F.ENTRY).forEach((id) => assert.match(id, /^entry\.\d+$/));
});

test("a No answer skips section 3 of the Form", () => {
  const body = S.formBody({ hand: 980, player: "David", hcp: 12, won: "No", declarer: "Hamish", level: 3, score: 0 }, F);
  assert.deepEqual(body, [
    [F.ENTRY.hand, "980"], [F.ENTRY.player, "David"], [F.ENTRY.hcp, "12"], [F.ENTRY.won, "No"],
    [F.ENTRY.score, "0"], ["pageHistory", "0,1,3"],
  ]);
});

test("a Yes answer sends the contract, using the Form's exact wording", () => {
  const body = new Map(S.formBody({ hand: "980", player: "David", hcp: "14", won: "Yes", declarer: "Caroline",
    level: "3", suit: "No Trumps", tricks: "9", doubled: "", score: "400" }, F));
  assert.equal(body.get(F.ENTRY.suit), "No Trumps");
  assert.equal(body.get(F.ENTRY.doubled), "No");
  assert.equal(body.get(F.ENTRY.level), "3");
  assert.equal(body.get(F.ENTRY.tricks), "9");
  assert.equal(body.get("pageHistory"), "0,1,2,3");
});

test("missing or impossible answers stop the send", () => {
  const c = S.checkEntry({ player: "David" }, { players: PLAYERS });
  assert.equal(c.ok, false);
  assert.equal(c.errors.length, 4);
  assert.equal(S.checkEntry({ player: "David", hand: 1, hcp: 38, won: "No", score: 0 }, { players: PLAYERS }).ok, false);
  assert.equal(S.checkEntry({ player: "David", hand: 1, hcp: 10, won: "No", score: -50 }, { players: PLAYERS }).ok, false);
  assert.equal(S.checkEntry({ player: "David", hand: 1, hcp: 10, won: "Yes", score: 50 }, { players: PLAYERS }).errors.length, 4);
  assert.equal(S.checkEntry({ player: "Pudding", hand: 1, hcp: 10, won: "No", score: 0 }, { players: PLAYERS }).ok, false);
});

test("odd-looking entries are warned about but can still go", () => {
  const base = { player: "David", hand: 980, hcp: 12, won: "Yes", declarer: "David", level: 4, suit: "Hearts", doubled: "No" };
  const down = S.checkEntry({ ...base, tricks: 9, score: 420 }, { players: PLAYERS, partner: "Caroline" });
  assert.equal(down.ok, true);
  assert.match(down.warnings.join(), /went down/);
  const made = S.checkEntry({ ...base, tricks: 10, score: 0 }, { players: PLAYERS, partner: "Caroline" });
  assert.match(made.warnings.join(), /scored 0/);
  const side = S.checkEntry({ ...base, declarer: "Hamish", tricks: 10, score: 420 }, { players: PLAYERS, partner: "Caroline" });
  assert.match(side.warnings.join(), /isn't on your side/);
  const odd = S.checkEntry({ ...base, tricks: 10, score: 425 }, { players: PLAYERS, partner: "Caroline" });
  assert.match(odd.warnings.join(), /multiple of 10/);
  assert.deepEqual(S.checkEntry({ ...base, tricks: 10, score: 420 }, { players: PLAYERS, partner: "Caroline" }).warnings, []);
});

test("the hand number: the unfinished newest hand, else the next one", () => {
  const r = recs();
  assert.equal(S.suggestHand(r, "Vivienne", NOW), 979, "Vivienne hasn't logged 979 yet");
  assert.equal(S.suggestHand(r, "David", NOW), 980, "David has; he's on to the next");
});

test("someone racing ahead doesn't skip a hand you haven't entered", () => {
  const r = recs([...NIGHT, row("22:55:00", 980, "David", 9, "No", "", "", "", "", "", 0)]);
  assert.equal(S.suggestHand(r, "Vivienne", NOW + 600000), 979);
  assert.equal(S.suggestHand(r, "Caroline", NOW + 600000), 980);
  assert.equal(S.suggestHand(r, "David", NOW + 600000), 981);
});

test("the next night carries on the running number", () => {
  const tomorrow = new Date(2026, 11, 30, 19).getTime();
  assert.equal(S.suggestHand(recs(), "Vivienne", tomorrow), 980);
  assert.equal(S.suggestHand(recs(), "David", tomorrow), 980);
});

test("a stray typo far from tonight's run doesn't jump the number", () => {
  const r = recs([...NIGHT, row("22:47:00", 9790, "Vivienne", 10, "Yes", "Vivienne", "4", "Spades", "8", "", 0)]);
  assert.equal(S.suggestHand(r, "David", NOW + 60000), 980);
});

test("a second entry for the same hand is caught", () => {
  const r = recs();
  assert.equal(S.findDuplicate(r, 979, "David", NOW).hand, "979");
  assert.equal(S.findDuplicate(r, "979", "Vivienne", NOW), null);
  assert.equal(S.findDuplicate(r, 977, "David", NOW), null);
  // A different night with the same hand number isn't a duplicate.
  assert.equal(S.findDuplicate(r, 979, "David", new Date(2026, 11, 30, 19).getTime()), null);
});

test("the partner is read from the hand itself", () => {
  const r = recs();
  assert.equal(S.partnerFor(r, 979, "Vivienne", PLAYERS, NOW), "Hamish", "the odd one out of the other three");
  assert.equal(S.partnerFor(r, 979, "Caroline", PLAYERS, NOW), "David");
  assert.equal(S.partnerFor([], 979, "David", PLAYERS, NOW), null);
});

test("partners change every four hands (each Chicago round)", () => {
  // 976–979 Hamish & Vivienne v David & Caroline; 980 starts a new round.
  const H = (no, t, yes) => PLAYERS.map((p, i) => row(`${t}:0${i}`, no, p, 10, yes.includes(p) ? "Yes" : "No", yes.includes(p) ? yes[0] : "", yes.includes(p) ? "2" : "", yes.includes(p) ? "Clubs" : "", yes.includes(p) ? "8" : "", "", yes.includes(p) ? 90 : 0));
  const rows = [["header"],
    ...H(976, "22:00", ["Hamish", "Vivienne"]), ...H(977, "22:05", ["David", "Caroline"]),
    ...H(978, "22:10", ["Vivienne", "Hamish"]), ...H(979, "22:15", ["Caroline", "David"]),
    ...H(980, "22:20", ["David", "Vivienne"]), ...H(981, "22:25", ["Hamish", "Caroline"])];
  const r = recs(rows);
  const later = new Date(2026, 11, 28, 22, 40).getTime();
  // Hand 982 is in the new round: from 980–981, Vivienne partners David.
  assert.equal(S.partnerFor(r, 982, "Vivienne", PLAYERS, later), "David");
  assert.equal(S.partnerFor(r, 982, "Hamish", PLAYERS, later), "Caroline");
});

test("Vivienne's 979 is filled in from Hamish's entry", () => {
  const r = recs();
  const p = S.prefill(r, 979, "Vivienne", "Hamish", NOW);
  assert.deepEqual(p.values, { declarer: "Vivienne", level: 4, suit: "Spades", tricks: 8, doubled: "No", won: "Yes", score: 0 });
  assert.deepEqual(p.from, ["Hamish"]);
});

test("a defender gets 'No' and the score, but no contract", () => {
  const r = recs(NIGHT.slice(0, 7)); // 979 without Caroline
  const p = S.prefill(r, 979, "Caroline", "David", NOW);
  assert.deepEqual(p.values, { won: "No", score: 200 });
});

test("with only the other side in, the score is 0 when they scored", () => {
  const r = recs([...NIGHT, row("22:58:00", 980, "David", 9, "No", "", "", "", "", "", 100)]);
  const p = S.prefill(r, 980, "Hamish", "Vivienne", NOW + 600000);
  assert.deepEqual(p.values, { score: 0 });
});

test("progress of a hand", () => {
  assert.deepEqual(S.handProgress(recs(), 979, PLAYERS, NOW), { in: ["David", "Hamish", "Caroline"], waiting: ["Vivienne"] });
});

test("a practice row reads back like a real one", () => {
  const entry = { hand: 979, player: "Vivienne", hcp: 10, won: "Yes", declarer: "Vivienne", level: 4, suit: "Spades", tricks: 8, doubled: "No", score: 0 };
  const r = recs([...NIGHT, S.practiceRow(entry, new Date(NOW))]);
  const mine = r[r.length - 1];
  assert.equal(mine.player, "Vivienne");
  assert.equal(mine.hand, "979");
  assert.equal(mine.sessionKey, r[0].sessionKey);
  assert.equal(S.findDuplicate(r, 979, "Vivienne", NOW).hcp, 10);
  assert.equal(S.suggestHand(r, "Vivienne", NOW), 980);
});

console.log(`\n${n} tests passed`);
