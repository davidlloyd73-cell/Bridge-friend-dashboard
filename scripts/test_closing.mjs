// What's on, closing soon (closing.js): what is listed, and on which day.
// Run with:  node scripts/test_closing.mjs
import { readFileSync } from "node:fs";
import vm from "node:vm";

const ctx = vm.createContext({ Intl, Date });
vm.runInContext(readFileSync(new URL("../closing.js", import.meta.url), "utf8"), ctx);
const { choose, when, londonToday } = ctx.HubClosing;
let failed = 0, n = 0;
const check = (name, got, want) => { n++; if (JSON.stringify(got) !== JSON.stringify(want)) { failed++; console.log(`FAIL  ${name}: got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`); } };

const art = (title, ends, more) => ({ title, venue: "V", ends, url: "https://x.org/" + title, ...more });
const run = (title, starts, ends, checked = "2026-12-25") => ({ title, venue: "T", starts, ends, checked });
const data = {
  places: {
    A: { kind: "art", checked: "2026-12-25", items: [art("Later", "2027-02-05"), art("TooFar", "2027-02-06"), art("Today", "2026-12-25"), art("Gone", "2026-12-24"), art("Frida", "2027-01-03", { free: true }), art("Bad", "2027-01-03", { url: "javascript:1" })] },
    B: { kind: "art", checked: "2026-12-14", items: [art("Stale", "2027-01-03")] },
    C: { kind: "art", checked: "2026-12-15", items: [art("JustFresh", "2027-01-08"), art("frida!", "2027-01-03")] },
    N: { kind: "stage", checked: "2026-12-25", items: [art("Cloud 9", "2027-01-13")] },
  },
  byhand: [art("Korea", "2027-01-31"), art("Woods", "2027-01-09", { kind: "stage" })],
  shows: {
    "https://o/1": run("Beetlejuice", "2026-12-27", "2027-01-02"),
    "https://o/2": run("Not started", "2027-01-05", "2027-01-20"),
    "https://o/3": run("One night", "2026-12-28", "2026-12-28"),
    "https://o/4": { title: "Mormon", checked: "2026-12-25" },
    "https://o/5": run("Cloud 9", "2026-11-01", "2027-01-13"),
    "https://o/7": { title: "Totoro", venue: "T", ends: "2027-01-03", checked: "2026-12-25" },
    "https://o/8": { ...run("Stick Man", "2026-12-01", "2027-01-03"), kids: true },
    "https://o/6": run("Old news", "2026-12-01", "2027-01-02", "2026-12-10"),
  },
};
const titles = (day, k) => choose(data, day)[k].map((x) => x.title);
check("exhibitions, soonest first", titles("2026-12-25", "art"), ["Today", "Frida", "JustFresh", "Korea", "Later"]);
check("theatre: real endings of real runs, each once", titles("2026-12-25", "stage"), ["Beetlejuice", "Totoro", "Woods", "Cloud 9"]);
check("gone the day after it closes", titles("2026-12-26", "art").includes("Today"), false);
check("on its last day", when(choose(data, "2027-01-02").stage[0]), "Last day today");
check("the day before", when(choose(data, "2027-01-01").stage[0]), "Ends tomorrow");
check("otherwise the date", when(choose(data, "2026-12-25").art[1]), "Until Sun 3 Jan");
check("two weeks left is flagged, 15 days isn't", ["2026-12-25", "2026-12-24"].map((d) => choose(data, d).art.find((x) => x.title === "JustFresh").last), [true, false]);
check("free is passed on", choose(data, "2026-12-25").art[1].free, true);
check("everything drops out if the robot stops, bar the list kept by hand", choose(data, "2027-01-06").art.map((x) => x.title), ["Korea"]);
check("nothing at all is fine", choose({}, "2026-12-25"), { art: [], stage: [] });
check("the day is London's", [londonToday(new Date("2027-06-30T23:30:00Z")), londonToday(new Date("2026-12-25T23:59:00Z"))], ["2027-07-01", "2026-12-25"]);
console.log(failed ? `${failed} FAILED` : `${n} tests passed.`);
process.exit(failed ? 1 : 0);
