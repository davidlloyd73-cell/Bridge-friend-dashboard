// =============================================================================
// year.js — the sums behind the Year in review (review.html). Pure: takes the
// sheet's rows and a year, returns plain facts. No DOM, so it can be tested
// alone (scripts/test_year.mjs).
//
// It feeds only that year's rows to the dashboard's own buildModel, so a total
// here can't disagree with the dashboard. A night belongs to the year it began
// in: hands after midnight on New Year's Eve still count for the old year.
// =============================================================================

import { PLAYERS, COL, buildModel, classOf, fmtNum } from "./data.js?v=20261225e";

const SUITS = { clubs: "♣", diamonds: "♦", hearts: "♥", spades: "♠", "no trumps": "NT", notrumps: "NT", nt: "NT" };
const MIN_NIGHT_HANDS = 8; // the same bar as the Records panel for a full night

/** "Doubled", "Redoubled", and the "yes" that somebody occasionally types. */
const isDoubled = (d) => /^((re)?double|y)/i.test(String(d || "").trim());
/** "6♣ doubled" */
export function contractText(h) {
  if (!(h.level > 0)) return "";
  const re = /^redouble/i.test(String(h.doubled || "").trim());
  return `${h.level}${SUITS[String(h.suit).toLowerCase()] || " " + h.suit}${re ? " redoubled" : isDoubled(h.doubled) ? " doubled" : ""}`;
}
/** What this result pays the side that won it: [not vulnerable, vulnerable]. */
function pays(h, dbl) {
  const s = SUITS[String(h.suit).toLowerCase()], trick = s === "♣" || s === "♦" ? 20 : 30, n = Math.abs(h.resultDiff);
  if (h.resultDiff < 0) {
    return dbl ? [n < 3 ? 200 * n - 100 : 300 * n - 400, 300 * n - 100] : [50 * n, 100 * n];
  }
  const below = (h.level * trick + (s === "NT" ? 10 : 0)) * (dbl ? 2 : 1);
  return [0, 1].map((vul) => below + n * (dbl ? (vul ? 200 : 100) : trick) + (dbl ? 50 : 0) +
    (below < 100 ? 50 : vul ? 500 : 300) + (h.level === 7 ? (vul ? 1500 : 1000) : h.level === 6 ? (vul ? 750 : 500) : 0));
}
/** The form's Doubled box is optional and sometimes missed. If the score is
 *  exactly what the contract pays doubled, and can't be had undoubled, treat it
 *  as doubled (on this page only). Any other odd score is just a typing slip. */
function withDouble(h) {
  if (h.resultDiff === null || isDoubled(h.doubled)) return h;
  const score = h.resultDiff < 0 ? h.defScore : h.declScore;
  return pays(h, true).includes(score) && !pays(h, false).includes(score) ? { ...h, doubled: "Doubled" } : h;
}
/** "24 January" */
export const dayText = (d) => (d ? d.toLocaleDateString("en-GB", { day: "numeric", month: "long" }) : "");
export const andList = (l) => (l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} and ${l[l.length - 1]}`);
const plural = (n, one, many = one + "s") => `${fmtNum(n)} ${n === 1 ? one : many}`;
const pct = (n, of) => Math.round((n / of) * 100);

/** Everyone who shares the best value, with that value. Nulls are left out. */
function best(value, low = false) {
  const known = PLAYERS.map((p) => [p, value(p)]).filter(([, v]) => v !== null && Number.isFinite(v));
  if (!known.length) return { who: [], v: null };
  const v = (low ? Math.min : Math.max)(...known.map((x) => x[1]));
  return { who: known.filter((x) => x[1] === v).map((x) => x[0]), v };
}

/**
 * One card each. `cards` is a list in order of preference, each naming the
 * player(s) it fits; whoever fits the fewest chooses first, so nobody is left
 * out just because a friend tops several lists. `spare(p)` covers anyone left.
 */
function oneEach(cards, spare) {
  const out = {}, used = new Set();
  const fits = (p) => cards.filter((c) => c.who.includes(p));
  [...PLAYERS].sort((a, b) => fits(a).length - fits(b).length).forEach((p) => {
    const c = fits(p).find((x) => !used.has(x));
    if (c) used.add(c);
    out[p] = c ? { icon: c.icon, title: c.title, text: c.text(p) } : spare(p);
  });
  return out;
}

export function buildYear(rows, year, now = new Date()) {
  const full = buildModel(rows, now);
  // buildModel numbers its records over the non-empty rows, in sheet order.
  const dataRows = rows.slice(1).filter((r) => r && r.length && String(r[COL.PLAYER] ?? "").trim() !== "");
  const mine = dataRows.filter((r, i) => full.records[i].year === year);
  if (!mine.length) return null;
  const rounds = [
    ...full.pastRounds.map((r) => ({ label: r.label, winners: r.winners, ms: r.sessionMs })),
    ...(full.finish ? [{ label: full.roundLabel, winners: full.finish.winners, ms: full.finish.sessionMs }] : []),
  ].filter((r) => new Date(r.ms).getFullYear() === year);

  const m = buildModel([rows[0], ...mine], now);
  const known = m.records.filter((r) => PLAYERS.includes(r.player));

  // ---- Nights ----
  const handsIn = {};
  known.forEach((r) => (handsIn[r.sessionKey] ||= new Set()).add(r.hand));
  const nightsWon = {}; PLAYERS.forEach((p) => (nightsWon[p] = 0));
  m.sessions.filter((s) => handsIn[s.key]?.size >= MIN_NIGHT_HANDS).forEach((s) => {
    const w = best((p) => s.perPlayer[p]).who;
    if (w.length === 1) nightsWon[w[0]] += 1; // a shared top score is no one's win
  });

  // ---- Standings, and how the lead moved night by night ----
  const standings = [...PLAYERS].sort((a, b) => m.grand[b] - m.grand[a])
    .map((p) => ({ p, total: m.grand[p], nights: nightsWon[p] }));
  let leader = null, leadChanges = 0, since = null;
  m.sessions.forEach((s, i) => {
    const w = best((p) => m.allTime.series[p][i]).who;
    if (w.length !== 1 || w[0] === leader) return;
    if (leader) leadChanges += 1;
    leader = w[0]; since = s.date;
  });

  // ---- Month by month: most points that month ----
  const months = Array.from({ length: 12 }, (_, i) => {
    const per = {}; PLAYERS.forEach((p) => (per[p] = 0));
    const list = m.sessions.filter((s) => s.date && s.date.getMonth() === i);
    list.forEach((s) => PLAYERS.forEach((p) => (per[p] += s.perPlayer[p])));
    const top = best((p) => per[p]);
    return { month: i, nights: list.length, who: list.length ? top.who : [], total: list.length ? top.v : 0 };
  });

  // ---- Partnerships, best first by points a hand ----
  const pairs = m.partnerships.filter((q) => q.hands).map((q) => ({
    a: q.a, b: q.b, hands: q.hands, perHand: Math.round(q.points / q.hands), winPct: pct(q.wins, q.hands),
  })).sort((x, y) => y.perHand - x.perHand);

  // ---- Hands: the biggest, and the costliest contract (ties are all kept) ----
  const whole = m.wholeHands.map((h) => ({ ...withDouble({ ...h.summary, doubled: h.summary.doubled || (h.rows.find((r) => isDoubled(r.doubled)) || {}).doubled }), date: h.rows[0].sessionDate }));
  const topOf = (list, value) => {
    const v = Math.max(0, ...list.map(value));
    return v > 0 ? { score: v, hands: list.filter((h) => value(h) === v) } : null;
  };
  const triumph = topOf(whole.filter((h) => h.resultDiff !== null && h.resultDiff >= 0), (h) => h.declScore);
  const disaster = topOf(whole.filter((h) => h.resultDiff !== null && h.resultDiff < 0 && h.tricksMade > 0), (h) => h.defScore);

  // ---- Longest run of hands without a point, in playing order ----
  const drought = { n: 0, who: [] };
  PLAYERS.forEach((p) => {
    let run = 0, top = 0;
    known.filter((r) => r.player === p)
      .sort((a, b) => a.sessionDate - b.sessionDate || (parseInt(a.hand, 10) - parseInt(b.hand, 10)) || a.tsMs - b.tsMs)
      .forEach((r) => { run = r.score > 0 ? 0 : run + 1; top = Math.max(top, run); });
    if (top > drought.n) { drought.n = top; drought.who = [p]; } else if (top && top === drought.n) drought.who.push(p);
  });

  // A double counts if either partner ticked the box, or the score proves it.
  const doubledHands = new Set(known.filter((r) => isDoubled(r.doubled)).map((r) => `${r.sessionKey}|${r.hand}`));
  m.wholeHands.forEach((h) => { if (isDoubled(withDouble(h.summary).doubled)) doubledHands.add(h.key); });

  // ---- Declarers: slams, doubles, near misses, games left behind ----
  const d = {};
  PLAYERS.forEach((p) => (d[p] = { of: 0, slams: 0, slamsMade: 0, dbl: 0, dblMade: 0, oneOff: 0, part: 0, partGame: 0 }));
  const slams = { bid: 0, made: 0, twelve: 0, twelveBid: 0 };
  m.declarerByHand.forEach((h, key) => {
    if (h.made === null) return;
    const x = d[h.player], need = h.level + 6;
    x.of += 1;
    if (h.tricks === need - 1) x.oneOff += 1;
    if (doubledHands.has(key)) { x.dbl += 1; if (h.made) x.dblMade += 1; }
    if (h.tricks >= 12) { slams.twelve += 1; if (h.level >= 6) slams.twelveBid += 1; }
    if (h.level >= 6) { x.slams += 1; slams.bid += 1; if (h.made) { x.slamsMade += 1; slams.made += 1; } }
    if (classOf(h.level, h.suit) === "part") {
      x.part += 1;
      if (classOf(h.tricks - 6, h.suit) !== "part") x.partGame += 1; // same suit, enough tricks for game
    }
  });

  // ---- One award and one resolution each ----
  const { luck, quirks, recordBook: rb, hcpStats } = m;
  const bestNightOf = (p) => m.sessions.reduce((a, s) => (!a || s.perPlayer[p] > a.perPlayer[p] ? s : a), null);
  const slamTop = best((p) => d[p].slamsMade || null);
  const wallTop = best((p) => (quirks.defence[p].of >= 20 ? quirks.defence[p].rate : null));
  const cardsTop = best((p) => (luck[p].hands >= 20 && luck[p].diffPerHand > 0 ? luck[p].diffPerHand : null));
  const nightsTop = best((p) => nightsWon[p] || null);
  const awards = oneEach([
    { icon: "🎯", title: "Slam Hunter", who: slamTop.who, text: (p) => `Bid ${plural(d[p].slams, "slam")}, made ${d[p].slamsMade}. Nobody made more.` },
    { icon: "🧱", title: "The Wall", who: wallTop.who, text: (p) => `Beat ${pct(quirks.defence[p].set, quirks.defence[p].of)}% of the contracts defended, the best at the table.` },
    { icon: "🔥", title: "Hot Streak", who: rb.nightStreak && rb.nightStreak.n > 1 ? [rb.nightStreak.p] : [], text: () => `Won ${rb.nightStreak.n} nights in a row, the longest run of the year.` },
    { icon: "🧠", title: "Card Wizard", who: cardsTop.who, text: (p) => `Scored about ${fmtNum(Math.round(luck[p].diffPerHand))} points a hand more than those cards usually bring.` },
    { icon: "🌙", title: "Master of the Night", who: nightsTop.who, text: (p) => `Won ${plural(nightsWon[p], "night")}, more than anyone.` },
    { icon: "🛠️", title: "Safe Hands", who: rb.madeStreak.n > 1 ? [rb.madeStreak.p] : [], text: () => `Made ${rb.madeStreak.n} contracts in a row.` },
  ], (p) => {
    const s = bestNightOf(p);
    return { icon: "⭐", title: "Night to Remember", text: `Scored ${fmtNum(s.perPlayer[p])} on ${dayText(s.date)}, a personal best for the year.` };
  });

  const gap = (p) => quirks.owl[p].shift;
  const fade = best((p) => (gap(p) !== null && gap(p) <= -quirks.OWL_GAP ? gap(p) : null), true);
  const doubled = best((p) => (d[p].dbl >= 3 ? d[p].dblMade / d[p].dbl : null), true);
  const timid = best((p) => (d[p].part >= 10 && d[p].partGame ? d[p].partGame : null));
  const slamless = PLAYERS.filter((p) => d[p].of >= 20 && !d[p].slams);
  const near = best((p) => d[p].oneOff || null);
  const slow = best((p) => (gap(p) !== null && gap(p) >= 5 ? gap(p) : null));
  const halves = (p) => `${Math.round(quirks.owl[p].earlyAvg)} points a hand in the first half of the night, ${Math.round(quirks.owl[p].lateAvg)} in the second`;
  const resolutions = oneEach([
    { icon: "☕", title: "Strong coffee at half-time", who: fade.who, text: (p) => `${halves(p)}.` },
    { icon: "🏃", title: "Run when doubled", who: doubled.who, text: (p) => `Doubled ${plural(d[p].dbl, "time")}, made ${d[p].dblMade || "none"}.` },
    { icon: "🪜", title: "Bid one more", who: timid.who, text: (p) => `Took enough tricks for game in ${plural(d[p].partGame, "part-score")}.` },
    { icon: "🎯", title: "Bid a slam", who: slamless, text: (p) => `Played ${plural(d[p].of, "contract")} and not one of them was a slam.` },
    { icon: "🤏", title: "Find one more trick", who: near.who, text: (p) => `Went down by a single trick ${plural(d[p].oneOff, "time")}.` },
    { icon: "⏰", title: "Warm up before the first hand", who: slow.who, text: (p) => `${halves(p)}.` },
  ], (p) => ({ icon: "🥂", title: "More of the same", text: `${plural(d[p].of, "contract")} played, and nothing to nag about.` }));

  const night = (x) => (x ? { p: x.p, score: x.v, date: x.s.date } : null);
  return {
    year,
    over: now.getTime() >= new Date(year + 1, 0, 1, 5).getTime(), // New Year's Eve ends at 5am
    nights: m.sessions.length,
    hands: Math.round(known.length / PLAYERS.length),
    points: PLAYERS.reduce((s, p) => s + m.grand[p], 0),
    lastPlayed: m.sessions[m.sessions.length - 1].date,
    standings, leadChanges, leadSince: since, leader, rounds, months, pairs, triumph, disaster, drought, slams,
    bestNight: night(rb.bestNight), worstNight: night(rb.worstNight),
    margin: rb.margin ? { p: rb.margin.p, second: rb.margin.second, by: rb.margin.margin, date: rb.margin.s.date } : null,
    madeStreak: rb.madeStreak, nightStreak: rb.nightStreak,
    strongest: rb.strongest && { p: rb.strongest.p, hcp: hcpStats[rb.strongest.p].max },
    awards, resolutions,
  };
}

/** Champion(s): normally one name, more only on an exact tie. */
export const champions = (y) => y.standings.filter((s) => s.total === y.standings[0].total).map((s) => s.p);

/** The WhatsApp version (*bold* is WhatsApp's own markup). */
export function yearText(y, url) {
  const L = [`*Bridge Friends: ${y.year} in review*${y.over ? "" : " (so far)"}`,
    `${y.nights} nights · ${fmtNum(y.hands)} hands`, ""];
  y.standings.forEach((s, i) => L.push(`${["🥇", "🥈", "🥉", "4️⃣"][i]} ${s.p} ${fmtNum(s.total)}`));
  L.push("");
  if (y.pairs.length) L.push(`🤝 Best pair: ${y.pairs[0].a} & ${y.pairs[0].b}, ${y.pairs[0].perHand} points a hand`);
  if (y.triumph) {
    L.push(`💥 Biggest hand: ${fmtNum(y.triumph.score)}, ` +
      y.triumph.hands.map((h) => `${h.declarer}'s ${contractText(h)}`).join(" and "));
  }
  if (y.disaster) {
    L.push(`🙈 Costliest: ${fmtNum(y.disaster.score)}, ` +
      y.disaster.hands.map((h) => `${h.declarer}'s ${contractText(h)}, ${-h.resultDiff} down`).join(" and "));
  }
  if (y.bestNight) L.push(`🌟 Best night: ${y.bestNight.p}, ${fmtNum(y.bestNight.score)} on ${dayText(y.bestNight.date)}`);
  L.push("", "*Awards*");
  y.standings.forEach(({ p }) => L.push(`${y.awards[p].icon} ${p}: ${y.awards[p].title}`));
  L.push("", `*Resolutions for ${y.year + 1}*`);
  y.standings.forEach(({ p }) => L.push(`${y.resolutions[p].icon} ${p}: ${y.resolutions[p].title}`));
  if (url) L.push("", url);
  return L.join("\n");
}
