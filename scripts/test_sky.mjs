// Tonight's sky (sky.js), checked against other people's sums:
//   planets and Moon   NASA JPL Horizons, from central London
//   sunrise, moonrise  US Naval Observatory (to the minute, UTC)
//   Space Station      wheretheiss.at, from the same orbit, up to 4 days on
// Run with:  node scripts/test_sky.mjs
import { readFileSync } from "node:fs";
import vm from "node:vm";

const ctx = vm.createContext({ Intl, Date, Math });
vm.runInContext(readFileSync(new URL("../sky.js", import.meta.url), "utf8"), ctx);
const K = ctx.HubSky;
let n = 0, failed = 0;
const near = (name, got, want, within) => {
  n++;
  if (got === null || !(Math.abs(got - want) <= within)) { failed++; console.log(`FAIL  ${name}: got ${got}, wanted ${want} (within ${within})`); }
};
const same = (name, got, want) => { n++; if (got !== want) { failed++; console.log(`FAIL  ${name}: got ${got}, wanted ${want}`); } };
const T = (s) => Date.parse(s + "Z"), MINUTE = 6e4;

const WHEN = ["2026-12-25T18:00", "2027-04-10T21:00", "2027-09-20T03:00"];
const NASA = { // [direction, height] at each time
  Mercury: [[257.064, -21.580], [323.020, -33.360], [33.706, -45.054]],
  Venus: [[302.868, -39.674], [337.686, -42.150], [44.071, -31.874]],
  Mars: [[24.288, -24.502], [194.989, 54.804], [6.971, -54.231]],
  Jupiter: [[35.829, -18.356], [202.844, 53.488], [61.029, -11.585]],
  Saturn: [[174.427, 39.305], [311.855, -22.284], [205.190, 43.677]],
  Moon: [[55.895, 1.563], [284.352, 22.152], [183.879, 59.374]],
};
for (const [p, list] of Object.entries(NASA)) list.forEach(([az, alt], i) => {
  const h = K.look(p, T(WHEN[i]));
  near(`${p} direction ${WHEN[i]}`, h.az, az, 0.1); near(`${p} height ${WHEN[i]}`, h.alt, alt, 0.1);
});

for (const [day, rise, set] of [["2026-12-25", "08:05", "15:56"], ["2027-03-21", "06:02", "18:15"], ["2027-06-21", "03:43", "20:21"], ["2027-10-03", "06:04", "17:34"]]) {
  near(`sunrise ${day}`, K.night(T(day + "T01:00")).sunrise, T(`${day}T${rise}`), 1.6 * MINUTE);
  near(`sunset ${day}`, K.night(T(day + "T12:00")).sunset, T(`${day}T${set}`), 1.6 * MINUTE);
}
const xmas = K.moon(K.night(T("2026-12-25T12:00")));
near("moonrise", xmas.rise, T("2026-12-25T17:40"), 2.6 * MINUTE);
near("moonset", K.moon(K.night(T("2027-10-03T12:00"))).set, T("2027-10-03T18:28"), 2.6 * MINUTE);
same("phase after full", xmas.name, "Waning gibbous");
near("full moon", K.moon(K.night(T("2027-03-21T12:00"))).full, T("2027-03-22T10:44"), 15 * MINUTE);

// After midnight it is still the same night; at breakfast it is the next one.
same("one night, before and after midnight", Math.round(K.night(T("2026-12-25T20:00")).sunset / MINUTE), Math.round(K.night(T("2026-12-26T04:00")).sunset / MINUTE));
near("midsummer never gets fully dark but still has a night", K.night(T("2027-06-21T12:00")).sunrise, T("2027-06-22T03:43"), 2 * MINUTE);
for (let d = 0; d < 366; d += 5) { // every kind of night gives sensible answers
  const at = T("2027-01-01T12:00") + d * 864e5, night = K.night(at), up = K.planets(night), m = K.moon(night);
  n++;
  if (!(night.sunset < night.sunrise && m.full > at && m.fresh > at && up.every((p) => p.from <= p.best.t && p.best.t <= p.to))) { failed++; console.log("FAIL  a sensible night on", new Date(at)); }
}

const o = K.readOrbit("1 25544U 98067A   26358.73547471  .00006471  00000+0  12131-3 0  9990", "2 25544  51.6325  76.9731 0006649 163.5751 196.5455 15.49982212601296");
for (const [s, lat, lon] of [[1798199676, -48.359, 98.233], [1798225415, 22.109, -147.129], [1798269539, 41.305, 0.869], [1798313663, 51.571, 134.896], [1798357787, 45.9, -94.803], [1798401911, 28.737, 49.558], [1798446035, 7.28, -157.129], [1798490159, -15.042, -2.002], [1798534283, -35.506, 149.156]]) {
  const q = K.station(o, s * 1000), D = 180 / Math.PI, flat = Math.atan(Math.tan(lat / D) * 0.99330562) * D; // its latitude allows for the squashed Earth
  const east = ((Math.atan2(q[1], q[0]) * D - K.gmst(s * 1000) - lon) % 360 + 540) % 360 - 180, north = Math.asin(q[2] / Math.hypot(...q)) * D - flat;
  near(`Space Station at ${s}, km out`, Math.hypot(east * Math.cos(flat / D), north) * 118, 0, 40); // 40 km is five seconds
}
const pass = K.nextPass(o, T("2026-12-25T12:00"), 5);
near("next pass", pass.from, T("2026-12-26T05:41"), 1.1 * MINUTE);
for (const s of [7, 13, 22]) near("its best height doesn't depend on when you ask", K.nextPass(o, T("2026-12-25T12:00") + s * 1000, 5).top, pass.top, 2.5); // one five-second step
near("it comes out of shadow already high", pass.first, 63, 2);
same("a pass is in the dark and well up", pass.top >= 20 && K.look("Sun", pass.from).alt < -6 && K.look("Sun", pass.to).alt < -6, true);
same("no pass is found in no time", K.nextPass(o, T("2026-12-25T12:00"), 0), null);
const saved = JSON.parse(readFileSync(new URL("../iss.json", import.meta.url), "utf8")), now = K.readOrbit(saved.line1, saved.line2);
same("the saved orbit reads properly", now.epoch > T("2026-12-01T00:00") && now.n > 15 && now.n < 16.5, true);

console.log(failed ? `${failed} FAILED` : `ALL PASS (${n} checks)`);
process.exit(failed ? 1 : 0);
