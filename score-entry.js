// =============================================================================
// score-entry.js — the logic behind enter.html, the site's own "Add a hand".
//
// Pure: no DOM, no network. enter.js does the page and the sending; this file
// works out what to suggest, what to check and exactly what to send, so all of
// it can be tested (scripts/test_entry.mjs).
//
// The hand still goes to the SAME Google Form as before, so the spreadsheet,
// the dashboard and every total carry on unchanged. One row per player per
// hand, as now: everyone enters their own seat (only they know their points).
//
// The Form has four sections and a branch:
//   1  Hand number, Player
//   2  Point count, "Did your team win the Auction?"  — No jumps to 4
//   3  Declarer, level, suit, tricks made, doubled
//   4  Points scored
// A direct post has to say which sections were "seen" (pageHistory), or Google
// may refuse it. The refusal is invisible (no-cors), which is why enter.js only
// ever says "on the scoresheet" after reading the row back.
// =============================================================================

export const SUITS = ["Clubs", "Diamonds", "Hearts", "Spades", "No Trumps"];
export const SUIT_SYMBOL = { Clubs: "♣", Diamonds: "♦", Hearts: "♥", Spades: "♠", "No Trumps": "NT" };
export const DOUBLED = ["No", "Doubled", "Redoubled"];
const MAX_HCP = 37; // the most high-card points one hand can hold

const int = (v) => (String(v ?? "").trim() !== "" && /^-?\d+$/.test(String(v).trim()) ? Number(v) : null);

/** The new row's fields, tidied. Blank contract fields when the side didn't win. */
export function cleanEntry(e) {
  const won = e.won === "Yes" ? "Yes" : e.won === "No" ? "No" : "";
  const out = {
    hand: int(e.hand), player: e.player || "", hcp: int(e.hcp), won,
    declarer: "", level: null, suit: "", tricks: null, doubled: "", score: int(e.score),
  };
  if (won === "Yes") {
    out.declarer = e.declarer || "";
    out.level = int(e.level);
    out.suit = SUITS.includes(e.suit) ? e.suit : "";
    out.tricks = int(e.tricks);
    out.doubled = DOUBLED.includes(e.doubled) ? e.doubled : "No";
  }
  return out;
}

/**
 * Problems with an entry. `errors` stop it being sent (the Form would refuse
 * or the sheet would be wrong); `warnings` are worth a second look but can be
 * sent anyway. `partner` (on this hand, if known) sharpens the checks.
 */
export function checkEntry(raw, { players, partner = null } = {}) {
  const e = cleanEntry(raw);
  const errors = [], warnings = [];
  if (!players.includes(e.player)) errors.push("Choose who you are.");
  if (e.hand === null || e.hand < 1) errors.push("Enter the hand number.");
  if (e.hcp === null) errors.push("Enter your points (HCP).");
  else if (e.hcp < 0 || e.hcp > MAX_HCP) errors.push(`Your points must be between 0 and ${MAX_HCP}.`);
  if (!e.won) errors.push("Say whether your side won the auction.");
  if (e.won === "Yes") {
    if (!players.includes(e.declarer)) errors.push("Choose the declarer.");
    if (e.level === null || e.level < 1 || e.level > 7) errors.push("Choose the contract level (1–7).");
    if (!e.suit) errors.push("Choose the suit.");
    if (e.tricks === null || e.tricks < 1 || e.tricks > 13) errors.push("Enter the tricks made (1–13).");
  }
  if (e.score === null) errors.push("Enter the points you scored (0 if none).");
  else if (e.score < 0) errors.push("Points scored can't be negative: enter 0 when the other side scored.");
  if (errors.length) return { ok: false, errors, warnings, entry: e };

  if (e.score % 10 !== 0) warnings.push(`${e.score} isn't a multiple of 10. Is that right?`);
  if (e.won === "Yes") {
    const sideOk = e.declarer === e.player || (partner && e.declarer === partner);
    if (partner && !sideOk) warnings.push(`${e.declarer} isn't on your side this hand (you're with ${partner}). Did your side really win the auction?`);
    const made = e.tricks >= e.level + 6;
    if (made && e.score === 0) warnings.push(`${e.level}${SUIT_SYMBOL[e.suit]} made with ${e.tricks} tricks, but you scored 0?`);
    if (!made && e.score > 0) warnings.push(`${e.level}${SUIT_SYMBOL[e.suit]} needs ${e.level + 6} tricks and made ${e.tricks}, so it went down. The declaring side normally scores 0.`);
  }
  if (e.hcp > 25) warnings.push(`${e.hcp} points is a huge hand. Is that right?`);
  return { ok: true, errors, warnings, entry: e };
}

/** The Form post for a checked entry: field names and values, in Form order. */
export function formBody(entry, form) {
  const E = form.ENTRY, e = cleanEntry(entry);
  const pairs = [
    [E.hand, String(e.hand)],
    [E.player, e.player],
    [E.hcp, String(e.hcp)],
    [E.won, e.won],
  ];
  if (e.won === "Yes") {
    pairs.push([E.declarer, e.declarer], [E.level, String(e.level)], [E.suit, e.suit],
      [E.tricks, String(e.tricks)], [E.doubled, e.doubled]);
  }
  pairs.push([E.score, String(e.score)]);
  // Which sections the "respondent" went through: the No answer skips section 3.
  pairs.push(["pageHistory", e.won === "Yes" ? "0,1,2,3" : "0,1,3"]);
  return pairs;
}

// ---------------------------------------------------------------------------
// Reading tonight's rows (the `records` data.js builds) to suggest answers.
// ---------------------------------------------------------------------------

const QUIET_MS = 10 * 3600 * 1000; // a session counts as "tonight" for 10 hours after its last hand

/** Tonight's records, or [] if nothing has been logged recently. */
export function tonightRecords(records, now = Date.now()) {
  if (!records.length) return [];
  const last = records.reduce((a, r) => (r.tsMs > a.tsMs ? r : a), records[0]);
  if (now - last.tsMs > QUIET_MS) return [];
  return records.filter((r) => r.sessionKey === last.sessionKey);
}

/** Group records by hand number (as text, as the sheet holds it). */
function byHand(recs) {
  const m = new Map();
  recs.forEach((r) => { if (!m.has(r.hand)) m.set(r.hand, []); m.get(r.hand).push(r); });
  return m;
}

/**
 * The hand number to offer this player. Hands carry a running number (979,
 * 980 …), not a nightly one. The first hand tonight after this player's last
 * entry that they haven't entered yet (so if someone has raced ahead to 980,
 * a player still on 979 is offered 979); if there's none, the next new hand.
 * With nothing logged tonight, the next after the newest hand ever logged.
 */
export function suggestHand(records, player, now = Date.now()) {
  if (!records.length) return 1;
  const tonight = tonightRecords(records, now);
  const pool0 = tonight.length ? tonight : records.slice(-40);
  // Tonight's run of numbers, ignoring a stray typo far from the rest.
  const nos = pool0.map((r) => int(r.hand)).filter((x) => x !== null).sort((a, b) => a - b);
  if (!nos.length) return null;
  const median = nos[Math.floor(nos.length / 2)];
  const run = [...new Set(nos.filter((x) => Math.abs(x - median) <= 40))];
  const top = Math.max(...run);
  if (!tonight.length) return top + 1;
  const mine = new Set(tonight.filter((r) => r.player === player).map((r) => int(r.hand)));
  const last = mine.size ? Math.max(...[...mine].filter((x) => run.includes(x)), -Infinity) : -Infinity;
  const open = run.filter((x) => x > last && !mine.has(x));
  if (!open.length) return top + 1;
  return mine.size ? Math.min(...open) : Math.max(...open);
}

/** This player's existing row for that hand tonight, if any (a double entry). */
export function findDuplicate(records, hand, player, now = Date.now()) {
  const h = String(hand);
  return tonightRecords(records, now).find((r) => r.hand === h && r.player === player) || null;
}

/**
 * Who this player partners on a given hand. Partners change every four hands
 * (each Chicago round), so this is worked out per hand:
 *   1. from the others' entries for this very hand (partners give the same
 *      Yes/No to "won the auction", opponents the opposite);
 *   2. failing that, from the whole hands in the same round of four, counted
 *      from tonight's first hand.
 * Returns null when it can't be told.
 */
export function partnerFor(records, hand, player, players, now = Date.now()) {
  const tonight = tonightRecords(records, now);
  const hands = byHand(tonight);
  const h = int(hand);
  const others = (hands.get(String(hand)) || []).filter((r) => r.player !== player);
  const uniq = new Map(others.map((r) => [r.player, r]));
  const rs = [...uniq.values()];
  if (rs.length === 3) {
    const yes = rs.filter((r) => r.wonAuction), no = rs.filter((r) => !r.wonAuction);
    if (yes.length === 1 && no.length === 2) return yes[0].player;
    if (no.length === 1 && yes.length === 2) return no[0].player;
  }
  if (rs.length === 2 && rs[0].wonAuction === rs[1].wonAuction) {
    const third = players.filter((p) => p !== player && !uniq.has(p));
    if (third.length === 1) return third[0];
  }
  // The round of four this hand sits in.
  const nos = [...hands.keys()].map(int).filter((x) => x !== null).sort((a, b) => a - b);
  if (h === null || !nos.length) return null;
  const median = nos[Math.floor(nos.length / 2)];
  const first = Math.min(...nos.filter((x) => Math.abs(x - median) <= 40));
  if (h < first) return null;
  const start = first + 4 * Math.floor((h - first) / 4);
  const count = {};
  for (let k = start; k < start + 4; k += 1) {
    if (k === h) continue;
    const rows = hands.get(String(k)) || [];
    const me = rows.find((r) => r.player === player);
    if (!me || rows.length !== 4) continue;
    const same = rows.filter((r) => r !== me && r.wonAuction === me.wonAuction);
    if (same.length === 1) count[same[0].player] = (count[same[0].player] || 0) + 1;
  }
  const best = Object.entries(count).sort((x, y) => y[1] - x[1])[0];
  return best ? best[0] : null;
}

/**
 * Answers the others have already given for this hand, to fill in. The
 * contract comes from anyone on the declaring side; whether this player's side
 * won comes from the declarer and this hand's partner; the score from the
 * partner's row (partners score the same), or 0 if the other side scored.
 * Returns only what is known; `from` says whose rows it came from.
 */
export function prefill(records, hand, player, partner, now = Date.now()) {
  const rows = tonightRecords(records, now).filter((r) => r.hand === String(hand) && r.player !== player);
  const out = {}, from = new Set();
  const decl = rows.find((r) => r.wonAuction && r.declarer && r.level);
  if (decl) {
    Object.assign(out, {
      declarer: decl.declarer, level: decl.level, suit: decl.suit,
      tricks: decl.tricksMade, doubled: DOUBLED.includes(decl.doubled) ? decl.doubled : "No",
    });
    from.add(decl.player);
    if (decl.declarer === player) out.won = "Yes";
    else if (partner) out.won = decl.declarer === partner ? "Yes" : "No";
  }
  const p = partner && rows.find((r) => r.player === partner);
  if (p) {
    out.won = p.wonAuction ? "Yes" : "No";
    out.score = p.score;
    from.add(p.player);
  } else if (partner) {
    const opp = rows.filter((r) => r.player !== partner);
    if (opp.some((r) => r.score > 0)) { out.score = 0; opp.forEach((r) => from.add(r.player)); }
  }
  if (out.won === "No") ["declarer", "level", "suit", "tricks", "doubled"].forEach((k) => delete out[k]);
  return { values: out, from: [...from] };
}

/** Who has (and hasn't) logged a hand tonight. */
export function handProgress(records, hand, players, now = Date.now()) {
  const rows = tonightRecords(records, now).filter((r) => r.hand === String(hand));
  const inNames = players.filter((p) => rows.some((r) => r.player === p));
  return { in: inNames, waiting: players.filter((p) => !inNames.includes(p)) };
}

/**
 * A sheet row (A:L, as the Form fills it) for an entry, as of `when`. Used for
 * practice mode, where nothing is sent but the totals on the page still move.
 */
export function practiceRow(entry, when = new Date()) {
  const e = cleanEntry(entry);
  const p2 = (n) => String(n).padStart(2, "0");
  const d = `${p2(when.getDate())}/${p2(when.getMonth() + 1)}/${when.getFullYear()}`;
  const t = `${p2(when.getHours())}:${p2(when.getMinutes())}:${p2(when.getSeconds())}`;
  return [`${d} ${t}`, d, String(e.hand), e.player, String(e.hcp), e.won,
    e.won === "Yes" ? e.declarer : "", e.won === "Yes" ? String(e.level) : "", e.won === "Yes" ? e.suit : "",
    e.won === "Yes" ? String(e.tricks) : "", e.won === "Yes" ? e.doubled : "", String(e.score)];
}
