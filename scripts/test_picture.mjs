// Picture of the day (picture.js, pictures.json): the right one, on the right day.
// Run with:  node scripts/test_picture.mjs
import { readFileSync } from "node:fs";
import vm from "node:vm";

const ctx = vm.createContext({ Intl, Date });
vm.runInContext(readFileSync(new URL("../picture.js", import.meta.url), "utf8"), ctx);
const { londonDay, pick } = ctx.HubPicture;
const at = (iso, n = 366) => pick(londonDay(new Date(iso)), n);
let failed = 0, n = 0;
const check = (name, got, want) => { n++; if (got !== want) { failed++; console.log(`FAIL  ${name}: got ${got}, wanted ${want}`); } };

check("first day", at("2026-12-25T12:00:00Z"), 0);
check("the same all day", at("2026-12-25T23:59:00Z"), 0);
check("changes at midnight", at("2026-12-26T00:01:00Z"), 1);
check("in summer, midnight is London's, not Greenwich's", at("2027-06-30T23:30:00Z") - at("2027-06-30T22:30:00Z"), 1);
check("no day skipped when the clocks change", at("2027-03-29T12:00:00Z") - at("2027-03-27T12:00:00Z"), 2);
check("starts again after the last", at("2026-12-28T12:00:00Z", 3), 0);
check("a device with an old date still gets a picture", at("2026-12-24T12:00:00Z", 3), 2);
const { pictures } = JSON.parse(readFileSync(new URL("../pictures.json", import.meta.url), "utf8"));
check("only the two museums we credit", pictures.every((p) => ["chicago", "cleveland"].includes(p.from)), true);
check("every address is secure", pictures.every((p) => p.image.startsWith("https://") && p.url.startsWith("https://")), true);
console.log(failed ? `${failed} FAILED` : `${n} tests passed.`);
process.exit(failed ? 1 : 0);
