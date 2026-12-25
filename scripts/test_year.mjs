// Year in review (year.js): the right hands are counted and everyone gets a card.
// Run with:  node scripts/test_year.mjs
import { readFileSync } from "node:fs";

const V = readFileSync(new URL("../review.html", import.meta.url), "utf8").match(/review\.js\?v=([0-9a-z]+)/)[1];
const { buildYear, yearText, contractText } = await import(`../year.js?v=${V}`);

let passed = 0, failed = 0;
const check = (name, got, want) => {
  if (JSON.stringify(got) === JSON.stringify(want)) passed++;
  else { failed++; console.log(`FAIL  ${name}: got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`); }
};

const P = ["David", "Vivienne", "Hamish", "Caroline"];
const rows = [["header"]];
/** One hand: `decl` and `partner` bid `level suit`, took `tricks`; the winners each score `pts`. */
function hand(date, time, no, decl, partner, level, suit, tricks, pts, dbl = "") {
  const made = tricks >= level + 6;
  P.forEach((p) => {
    const side = p === decl || p === partner;
    rows.push([`${date} ${time}`, date, no, p, 10, side ? "Yes" : "No", side ? decl : "", side ? level : "",
      side ? suit : "", side ? tricks : "", side ? dbl : "", side === made ? pts : 0]);
  });
}
hand("30/12/2025", "20:00:00", 1, "Hamish", "Caroline", 7, "Spades", 13, 9999);   // last year: never counted
for (let i = 0; i < 8; i++) hand("10/01/2026", `20:${10 + i}:00`, 2 + i, "David", "Vivienne", 1, "Clubs", 7, 70);
hand("31/12/2026", "23:30:00", 10, "Hamish", "Caroline", 6, "Clubs", 12, 1370);
hand("01/01/2027", "00:40:00", 11, "Vivienne", "David", 5, "Diamonds", 8, 800, "yes"); // still New Year's Eve
hand("08/01/2027", "20:00:00", 12, "David", "Caroline", 3, "No Trumps", 9, 5555);  // next year: never counted

const y = buildYear(rows, 2026, new Date(2027, 0, 9));
const total = Object.fromEntries(y.standings.map((s) => [s.p, s.total]));
check("totals", [total.David, total.Vivienne, total.Hamish, total.Caroline], [560, 560, 2170, 2170]);
check("hands and nights", [y.hands, y.nights], [10, 2]);
check("biggest hand", [y.triumph.score, y.triumph.hands[0].declarer], [1370, "Hamish"]);
check("costliest hand", [y.disaster.score, y.disaster.hands[0].declarer, y.disaster.hands[0].resultDiff], [800, "Vivienne", -3]);
check("longest run without a point", y.drought, { n: 8, who: ["Hamish", "Caroline"] });
check("slams", y.slams, { bid: 1, made: 1, twelve: 1, twelveBid: 1 });
check("a month nobody played", y.months[5].who, []);
check("everyone has an award", P.every((p) => y.awards[p]?.title && y.awards[p].text), true);
check("everyone has a resolution", P.every((p) => y.resolutions[p]?.title && y.resolutions[p].text), true);
check("logged as doubled", contractText(y.disaster.hands[0]), "5♦ doubled");
check("a possible undoubled score is left alone", contractText(y.triumph.hands[0]), "6♣");
// The Doubled box left blank, but the score is only possible doubled.
hand("05/06/2026", "20:00:00", 20, "Vivienne", "David", 6, "Clubs", 12, 1540);
hand("05/06/2026", "20:10:00", 21, "Vivienne", "Caroline", 4, "Hearts", 6, 1100);
const z = buildYear(rows, 2026, new Date(2027, 0, 9));
hand("05/06/2026", "20:20:00", 22, "Vivienne", "Caroline", 7, "Hearts", 13, 4000);
const slip = buildYear(rows, 2026, new Date(2027, 0, 9));
check("a typing slip is not a double", contractText(slip.triumph.hands[0]), "7♥");
check("missed double, made", contractText(z.triumph.hands[0]), "6♣ doubled");
check("missed double, down", contractText(z.disaster.hands[0]), "4♥ doubled");
const text = yearText(y, "https://example.org");
check("message names everyone, with no gaps", P.every((p) => text.includes(p)) && !/undefined|NaN|null/.test(text), true);
check("the year is over", y.over, true);
check("but not on New Year's Eve", buildYear(rows, 2026, new Date(2026, 11, 31, 23)).over, false);
check("a year with no hands", buildYear(rows, 2019), null);

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
