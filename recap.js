// =============================================================================
// recap.js — the "copy recap" text: a short summary of the latest session,
// written to paste straight into WhatsApp (*bold* is WhatsApp's own markup).
// Pure: takes the model, returns a string. No DOM, so it can be tested alone.
// =============================================================================

import { PLAYERS, ROUND, fmtNum } from "./data.js?v=20261205b";

const MEDALS = ["🥇", "🥈", "🥉", "4️⃣"];
const SUITS = { clubs: "♣", diamonds: "♦", hearts: "♥", spades: "♠", "no trumps": "NT", notrumps: "NT", nt: "NT" };

/** Plain-text contract: "6♣*", "3NT", "4♥**". */
function contractText(h) {
  if (!h.hasContract) return "";
  const d = String(h.doubled || "").toLowerCase();
  const mark = d.startsWith("redouble") ? "**" : d.startsWith("double") ? "*" : "";
  return `${h.level}${SUITS[String(h.suit).toLowerCase()] || h.suit}${mark}`;
}

/** Players ranked best first, with ties sharing a place. */
function ranking(totals) {
  const ranked = [...PLAYERS].sort((a, b) => totals[b] - totals[a] || PLAYERS.indexOf(a) - PLAYERS.indexOf(b));
  const place = {};
  ranked.forEach((p, i) => {
    place[p] = i > 0 && totals[p] === totals[ranked[i - 1]] ? place[ranked[i - 1]] : i;
  });
  return { ranked, place };
}

const ordinal = (n) => n + (n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th");
const signed10 = (n) => {
  const r = Math.round(n / 10) * 10;
  return (r > 0 ? "+" : r < 0 ? "−" : "") + fmtNum(Math.abs(r));
};

/**
 * Two one-line readings of tonight, shared by the This session panel and the
 * recap: who played above or below their cards, and when the leader took over.
 * Plain text, no markup. Either is "" when there is nothing to say yet.
 */
export function nightLines(m) {
  const n = m.night;
  if (!n || !m.latestSession) return { cards: "", turn: "" };
  const withHcp = PLAYERS.filter((p) => n.vsCards[p].hands > 0)
    .sort((a, b) => n.vsCards[b].diff - n.vsCards[a].diff);
  const cards = withHcp.length
    ? "Against their cards: " + withHcp.map((p) => `${p} ${signed10(n.vsCards[p].diff)}`).join(" · ")
    : "";
  let turn = "";
  if (n.leader && n.hands > 1) {
    turn = n.wire
      ? `${n.leader} led from the first hand`
      : `${n.leader} took the lead for good on the ${ordinal(n.leadSinceNth)} hand of ${n.hands}`;
    if (n.neverBehind && !n.wire) turn += " and was never behind";
    else if (n.leadChanges) turn += ` · ${n.leadChanges} lead change${n.leadChanges === 1 ? "" : "s"}`;
  } else if (n.hands > 1) {
    turn = "Level at the top";
  }
  return { cards, turn };
}

export function buildRecap(m, siteUrl) {
  const s = m.latestSession;
  if (!s) return "";
  const lines = [];
  const hands = m.latestSessionHands || [];

  lines.push(`*Bridge night — ${s.label}*`);
  const night = ranking(s.perPlayer);
  night.ranked.forEach((p) => lines.push(`${MEDALS[night.place[p]]} ${p} ${fmtNum(s.perPlayer[p])}`));

  const top = s.perPlayer[night.ranked[0]], next = s.perPlayer[night.ranked[1]];
  const winners = night.ranked.filter((p) => s.perPlayer[p] === top);
  lines.push("");
  lines.push(winners.length > 1
    ? `${hands.length} hands · ${winners.join(" and ")} level at the top`
    : `${hands.length} hands · ${winners[0]} won by ${fmtNum(top - next)}`);

  // The night's biggest single hand, to whichever side took the points.
  let big = null;
  hands.forEach((h) => {
    const declWon = h.declScore >= h.defScore;
    const score = declWon ? h.declScore : h.defScore;
    if (score > 0 && (!big || score > big.score)) {
      big = { score, h, side: declWon ? [h.declarer, h.partner].filter(Boolean) : h.defenders };
    }
  });
  if (big) {
    const c = contractText(big.h);
    lines.push(`Biggest hand: ${big.side.join(" & ")}${c ? ` ${c}` : ""}, ${fmtNum(big.score)} (hand ${big.h.handNo})`);
  }

  // Whinge Factor: the HCP you were dealt. Most dealt is the one to blame.
  const hcp = PLAYERS.map((p) => [p, m.hcpSession[p].sum]);
  const most = Math.max(...hcp.map((x) => x[1]));
  if (most > 0) {
    const who = hcp.filter((x) => x[1] === most).map((x) => x[0]);
    lines.push(`Best cards: ${who.join(" and ")} (${most} HCP dealt)`);
  }

  const nl = nightLines(m);
  if (nl.turn) lines.push(`Turning point: ${nl.turn}`);
  if (nl.cards) lines.push(nl.cards);

  const r = ranking(m.roundTotal);
  if (m.roundTotal[r.ranked[0]] > 0) {
    lines.push("");
    lines.push(`*${ROUND.LABEL}* — to ${fmtNum(ROUND.TARGET)}`);
    r.ranked.forEach((p) => lines.push(`${r.place[p] + 1}. ${p} ${fmtNum(m.roundTotal[p])}`));
    const lead = m.pace && m.pace[r.ranked[0]];
    if (m.finish) {
      const f = m.finish;
      lines.push(`🏆 ${f.winners.join(" & ")} first to ${fmtNum(ROUND.TARGET)} (hand ${f.handNo}, ${f.sessionLabel}): ${ROUND.LABEL} is won, and the next round starts next session`);
    } else if (lead) {
      lines.push(`${r.ranked[0]} on pace to finish about ${lead.date.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`);
    }
    // The round's trophies (trophies.js), hung on the model by the page.
    const vl = m.trophies && m.trophies.current.by.victor;
    if (vl && vl.holders.length) {
      lines.push(`🎖 Victor Ludorum${vl.provisional ? " so far" : ""}: ${vl.holders.join(" & ")} (${vl.value})`);
    }
  }

  // All-time quirk titles, as on the Players tab.
  const t = m.quirks && m.quirks.titles;
  if (t) {
    const q = [];
    if (t.wall) q.push(`🧱 The Wall: ${t.wall}`);
    if (t.moon) q.push(`🚀 Bids the moon: ${t.moon}`);
    if (t.safe) q.push(`🐢 Plays it safe: ${t.safe}`);
    if (t.owls.length) q.push(`🦉 Night owl: ${t.owls.join(" and ")}`);
    if (t.faders.length) q.push(`😴 Fades late: ${t.faders.join(" and ")}`);
    const [victim, n] = Object.entries(t.victimCount).sort((a, b) => b[1] - a[1])[0] || [];
    if (n >= 2) q.push(`🎯 Favourite victim of ${n}: ${victim}`);
    if (q.length) { lines.push(""); lines.push("*Quirks*"); q.forEach((x) => lines.push(x)); }
  }

  if (siteUrl) { lines.push(""); lines.push(siteUrl); }
  return lines.join("\n");
}
