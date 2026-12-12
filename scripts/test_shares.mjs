// Shares to think about: when the window moves on to the next pair.
//   node scripts/test_shares.mjs
import assert from "node:assert/strict";
import { sessionDay, latestSession, onShow } from "../shares-turn.js";

let n = 0;
const test = (name, fn) => { fn(); n += 1; console.log("ok  " + name); };

test("a hand in the evening belongs to that night", () => {
  assert.equal(sessionDay("05/12/2026 23:16:06", 5), "2026-12-05");
});
test("a hand after midnight belongs to the night before", () => {
  assert.equal(sessionDay("06/12/2026 01:30:00", 5), "2026-12-05");
  assert.equal(sessionDay("01/01/2027 00:10:00", 5), "2026-12-31");
});
test("a hand after the night ends starts a new day", () => {
  assert.equal(sessionDay("06/12/2026 05:00:00", 5), "2026-12-06");
});
test("anything that is not a form timestamp is ignored", () => {
  for (const bad of ["Timestamp", "8/8/26", "24/5/2026", "", null, undefined, 46361]) {
    assert.equal(sessionDay(bad, 5), null);
  }
});
test("the newest night wins, whatever the order of the rows", () => {
  assert.equal(latestSession(["Timestamp", "12/12/2026 20:00:00", "05/12/2026 23:16:06", "8/8/26"], 5), "2026-12-12");
  assert.equal(latestSession([], 5), null);
  assert.equal(latestSession(undefined, 5), null);
});

const share = (name, market, price, extra = {}) =>
  ({ market, symbol: name.toUpperCase(), name, currency: "USD", price, ...extra });
const data = () => ({
  week: "2026-12-07", session: "2026-12-05",
  picks: [share("Old UK", "UK", 110, { picked_price: 100, shown: "2026-12-07" }),
          share("Old US", "US", 45, { picked_price: 50, shown: "2026-12-07" })],
  next: [share("New UK", "UK", 200), share("New US", "US", 300)],
  past: [{ name: "Older", market: "UK", change: 1 }],
});

test("no new night: the pair on show stays", () => {
  const d = data();
  assert.equal(onShow(d, "2026-12-05"), d);
  assert.equal(onShow(d, "2026-11-28"), d);
  assert.equal(onShow(d, null), d);
  assert.equal(onShow(null, "2026-12-12"), null);
});
test("a new night of bridge brings on the next pair at once", () => {
  const d = data();
  const v = onShow(d, "2026-12-12");
  assert.deepEqual(v.picks.map((p) => p.name), ["New UK", "New US"]);
  assert.deepEqual(v.picks.map((p) => p.shown), ["2026-12-12", "2026-12-12"]);
  assert.deepEqual(v.picks.map((p) => p.picked_price), [200, 300]);
  assert.equal(v.session, "2026-12-12");
});
test("the outgoing pair joins the earlier ones with how it did", () => {
  const v = onShow(data(), "2026-12-12");
  assert.deepEqual(v.past.map((q) => q.name), ["Old UK", "Old US", "Older"]);
  assert.equal(v.past[0].change, 10);
  assert.equal(v.past[1].change, -10);
  assert.equal(v.past[0].shown, "2026-12-07");
});
test("the earlier list is kept short", () => {
  const d = data();
  d.past = Array.from({ length: 6 }, (_, i) => ({ name: "P" + i, change: 0 }));
  assert.equal(onShow(d, "2026-12-12").past.length, 6);
});
test("share.json itself is never altered", () => {
  const d = data(), before = JSON.stringify(d);
  onShow(d, "2026-12-12");
  assert.equal(JSON.stringify(d), before);
});
test("with no next pair waiting, or no known night, nothing moves", () => {
  const a = data(); a.next = [];
  assert.equal(onShow(a, "2026-12-12"), a);
  const b = data(); b.session = "";
  assert.equal(onShow(b, "2026-12-12"), b);
});

console.log("\n" + n + " tests passed.");
