// Arranging the hub's windows (arrange.js): a saved choice always fits the page.
// Run with:  node scripts/test_arrange.mjs
import { readFileSync } from "node:fs";
import vm from "node:vm";

const ctx = vm.createContext({});
vm.runInContext(readFileSync(new URL("../arrange.js", import.meta.url), "utf8"), ctx);
const settle = (saved, all) => JSON.stringify(ctx.HubArrange.settle(saved, all));
let failed = 0, n = 0;
function check(name, got, order, hidden = []) {
  n++;
  const want = JSON.stringify({ order, hidden });
  if (got !== want) { failed++; console.log(`FAIL  ${name}: got ${got}, wanted ${want}`); }
}
const all = ["a", "b", "c", "d"];
check("nothing saved", settle(null, all), all);
check("a saved order and a hidden window", settle({ order: ["d", "a", "c", "b"], hidden: ["c"] }, all), ["d", "a", "c", "b"], ["c"]);
check("a new window goes after its usual neighbour, showing", settle({ order: ["d", "b", "a"], hidden: ["d"] }, all), ["d", "b", "c", "a"], ["d"]);
check("a new first window goes first", settle({ order: ["c", "b", "d"] }, all), ["a", "c", "b", "d"]);
check("a window since removed is forgotten", settle({ order: ["x", "d", "c", "b", "a"], hidden: ["x"] }, all), ["d", "c", "b", "a"]);
check("doubles are dropped", settle({ order: ["b", "b", "a", "c", "d"], hidden: ["a", "a"] }, all), ["b", "a", "c", "d"], ["a"]);
check("rubbish is ignored", settle({ order: "abc", hidden: 7 }, all), all);

// Every window in hub.html needs a heading id of its own, or it can't be remembered.
const html = readFileSync(new URL("../hub.html", import.meta.url), "utf8");
const keys = [...html.matchAll(/<section class="win[^>]*>/g)].map((m) => (m[0].match(/aria-labelledby="([^"]+)"/) || [])[1]);
n++;
if (!keys.length || new Set(keys).size !== keys.length || !keys.every((k) => k && html.includes(`id="${k}"`))) {
  failed++; console.log("FAIL  hub.html windows must each have their own heading id:", keys.join(", "));
}
console.log(failed ? `${failed} FAILED` : `${n} tests passed.`);
process.exit(failed ? 1 : 0);
