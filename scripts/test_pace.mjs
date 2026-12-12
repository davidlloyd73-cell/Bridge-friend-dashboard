// "On pace to finish": the guess at when a player reaches the round's target.
//   node scripts/test_pace.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const VERSION = readFileSync(new URL("../index.html", import.meta.url), "utf8").match(/app\.js\?v=([0-9a-z]+)/)[1];
const { projectFinish } = await import(`../data.js?v=${VERSION}`);

let n = 0;
const test = (name, fn) => { fn(); n += 1; console.log("ok  " + name); };
const day = (d, m = 12, y = 2026, h = 0) => new Date(y, m - 1, d, h);
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

// Ten sessions, a week apart, last played Saturday 5 Dec. 4,800 a session.
const round = (extra) => projectFinish({
  total: 48000, sessions: 10, first: day(3, 10), last: day(5), target: 50000, now: day(5, 12, 2026, 23), ...extra,
});

test("under one session's worth to go: home next session, not a date between sessions", () => {
  const p = round();
  assert.equal(p.sessionsLeft, 1);
  assert.equal(p.label, "next session");
  assert.equal(p.short, "next session");
  assert.equal(iso(p.date), "2026-12-12");            // one usual gap after the last night
});
test("the date is never in the past, however long since we played", () => {
  for (const d of [6, 10, 12, 13, 20, 28]) {
    const p = round({ now: day(d, 12, 2026, 15) });
    assert.ok(p.date.getTime() >= day(d).getTime(), `on ${d} Dec it said ${iso(p.date)}`);
  }
  assert.equal(iso(round({ now: day(20) }).date), "2026-12-20");   // overdue: today at the earliest
});
test("a known next session is used instead of the guess", () => {
  const p = round({ now: day(12), nextKnown: day(14) });
  assert.equal(iso(p.date), "2026-12-14");
  assert.equal(p.label, "next session, 14 Dec");
  assert.equal(p.short, "14 Dec");
  assert.equal(p.nextKnown, true);
});
test("a known date that has passed, or that we have already played on, is ignored", () => {
  const stale = round({ now: day(16), nextKnown: day(14) });
  assert.equal(stale.nextKnown, false);
  assert.equal(iso(stale.date), "2026-12-16");
  const played = projectFinish({ total: 48000, sessions: 10, first: day(12, 10), last: day(14), target: 50000, now: day(14, 12, 2026, 22), nextKnown: day(14) });
  assert.equal(played.nextKnown, false);
  assert.equal(iso(played.date), "2026-12-21");
});
test("several sessions to go: whole sessions, at the usual gap after the next one", () => {
  const p = round({ total: 38000 });                   // 3,800 a session, 12,000 to go
  assert.equal(p.sessionsLeft, 4);
  assert.equal(iso(p.date), "2027-01-02");            // 12 Dec, then three more weeks
  assert.equal(p.label, "around 2 Jan");
  assert.equal(p.short, "~2 Jan");
});
test("several to go with a known next session: counted on from that night", () => {
  const p = round({ total: 38000, now: day(12), nextKnown: day(14) });
  assert.equal(iso(p.date), "2027-01-04");
  assert.equal(p.label, "around 4 Jan");
});
test("exactly one session's worth to go is one session, a little more is two", () => {
  assert.equal(round({ total: 45000 }).sessionsLeft, 2);          // 4,500 a session, 5,000 to go
  assert.equal(projectFinish({ total: 40000, sessions: 4, first: day(14, 11), last: day(5), target: 50000, now: day(5) }).sessionsLeft, 1);
});
test("already there: nothing left to project", () => {
  const p = round({ total: 51000 });
  assert.equal(p.sessionsLeft, 0);
});
test("no positive average, or too little to go on: no guess at all", () => {
  assert.equal(round({ total: 0 }), null);
  assert.equal(round({ total: -500 }), null);
  assert.equal(projectFinish({ total: 900, sessions: 1, first: day(5), last: day(5), target: 50000, now: day(5) }), null);
});
test("two nights running do not make a gap of nought days", () => {
  const p = projectFinish({ total: 3000, sessions: 3, first: day(4), last: day(5), target: 50000, now: day(5) });
  assert.ok(p.date.getTime() > day(5).getTime());
});

console.log("\n" + n + " tests passed.");
