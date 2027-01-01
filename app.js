// =============================================================================
// app.js — render and poll the Bridge Friends sheet for the main dashboard.
// Vanilla JS module. Chart.js is loaded globally from the CDN (window.Chart).
// You normally never need to edit this file — settings live in config.js.
// Fetch/parse/compute logic lives in data.js (shared with race.js).
// =============================================================================

import { celebrate } from "./celebrations.js?v=20270101a";
import { buildRecap, nightLines } from "./recap.js?v=20270101a";
import { initCommentator } from "./commentator.js?v=20270101a";
import { nightCheck, newIssueAlerts } from "./nightcheck.js?v=20270101a";
import { CONFIG } from "./config.js?v=20270101a";
import { allTrophies } from "./trophies.js?v=20270101a";
import { isConfigured, readLogRows } from "./puzzle-log.js?v=20270101a";
import {
  PLAYERS, COLORS, colorHex, COL, fmtNum, fmtDate, fmtClock, escapeHtml,
  fetchRows, buildModel, parseUKDate,
  ROUND, ROUND_START, verifyRound,
} from "./data.js?v=20270101a";

// ---- Polling / backoff state ----
let pollTimer = null;
let lastSignature = null;       // change-detection: rowCount + newest timestamp
let lastGoodModel = null;       // last successfully parsed model (kept on error)
let consecutiveErrors = 0;
let backoffUntil = 0;           // epoch ms; don't fetch before this on errors

// ---- Chart instances (created lazily) ----
let chartAllTime = null;
let chartRound = null;

// ---- Chart magnification ----
// Four players who play as partners finish close together, and on an axis that
// spans the whole history those lines sit on top of one another. Magnifying
// narrows the view to the last few sessions and fits the axis to just those
// scores, which is what actually separates them — a taller chart alone only
// scales a 6%-of-height gap to 12%.
const ZOOM_SESSIONS = 10;
const chartZoom = { alltime: false, round: false };

// Whether the Sheet check list is expanded (it starts folded away).
let auditOpen = false;

// How many of a player's latest sessions the form sparkline shows.
const FORM_SESSIONS = 8;

// ---- The bridge problems' answer log (for the Teacher's Pet trophy) ----
// undefined = not read yet, null = switched off or unreadable, else its rows.
// Read in the background and never waited for: the scoreboard draws without it.
let answerLog = isConfigured(CONFIG) ? undefined : null;
let answerLogAt = 0;
const ANSWER_LOG_EVERY_MS = 10 * 60 * 1000;

// ---- Sort state for the standings tables ----
let sortState = { key: "grand", dir: "desc" };
let sortRoundState = { key: "roundTotal", dir: "desc" };

// =============================================================================
// Rendering
// =============================================================================

const $ = (sel) => document.querySelector(sel);

const SUIT_SYMBOL = {
  clubs: "♣", diamonds: "♦", hearts: "♥", spades: "♠",
  "no trumps": "NT", notrumps: "NT", nt: "NT",
};
function suitDisplay(suit) {
  const key = suit.toLowerCase();
  const sym = SUIT_SYMBOL[key] || suit;
  const red = key === "hearts" || key === "diamonds";
  return { sym, red };
}

/** Doubling mark: "*" for Doubled, "**" for Redoubled, "" otherwise. */
function doubleMark(doubled) {
  const d = String(doubled || "").toLowerCase();
  if (d.startsWith("redouble")) return "**";
  if (d.startsWith("double")) return "*";
  return "";
}

/** Full contract as HTML (e.g. 3NT*, 4♥). Returns "—" when there's no contract. */
function contractHtml(h) {
  if (!h.hasContract) return "—";
  const { sym, red } = suitDisplay(h.suit);
  return `${h.level}<span class="${red ? "lh-suit-red" : ""}">${sym}</span>${doubleMark(h.doubled)}`;
}

/** Made/needed result as HTML, or "" when there's no contract. */
function resultHtmlFor(h) {
  if (!h.hasContract || h.resultDiff === null) return "";
  return h.resultDiff >= 0
    ? `<span class="lh-result-made">Made${h.resultDiff > 0 ? " +" + h.resultDiff : ""}</span>`
    : `<span class="lh-result-down">Down ${Math.abs(h.resultDiff)}</span>`;
}

// ---- Headline strip + form sparklines -------------------------------------

/**
 * Names for the front of a sentence: "Hamish", "Hamish and Caroline",
 * "Hamish, Caroline and David".
 */
function nameList(names) {
  const n = names.map(escapeHtml);
  return n.length < 2 ? n.join("") : `${n.slice(0, -1).join(", ")} and ${n[n.length - 1]}`;
}

/** Who is out in front on `totals`, and by how much. Null when nobody has scored. */
function leadOf(totals) {
  const ranked = [...PLAYERS].sort((a, b) => totals[b] - totals[a]);
  const top = totals[ranked[0]];
  if (top === 0) return null;
  const leaders = ranked.filter((p) => totals[p] === top);
  const next = ranked.find((p) => totals[p] < top);
  return { leaders, top, margin: next === undefined ? 0 : top - totals[next] };
}

function headlineItem(label, body) {
  return `<div class="headline-item"><span class="headline-label">${label}</span><span class="headline-body">${body}</span></div>`;
}

function leadSentence(lead) {
  const who = nameList(lead.leaders);
  if (lead.leaders.length > 1) return `<b>${who}</b> are level at the top on <b>${fmtNum(lead.top)}</b>`;
  return lead.margin
    ? `<b>${who}</b> leads by <b>${fmtNum(lead.margin)}</b>`
    : `<b>${who}</b> leads on <b>${fmtNum(lead.top)}</b>`;
}

function renderHeadline(m) {
  const el = $("#headline");
  if (!el) return;
  const items = [];

  const tonight = m.latestSession ? leadOf(m.latestSession.perPlayer) : null;
  items.push(headlineItem("Tonight",
    tonight ? leadSentence(tonight) : '<span class="muted">No scores yet</span>'));

  // Once the round is won, the champion replaces the running leader: hands
  // played after the finish still add up, but they can't change who won.
  const round = leadOf(m.roundTotal);
  if (!m.finish) {
    items.push(headlineItem(ROUND.LABEL,
      round ? leadSentence(round) : '<span class="muted">Not started</span>'));
  }

  // Before and during the first night of a new round, still give the last round's winner a
  // mention; after that the race page's Honours keeps the record.
  const last = (m.pastRounds || []).at(-1);
  if (last && (m.sessionsRound || []).length <= 1) {
    items.push(headlineItem(`${last.label} champion`,
      `🏆 <b>${last.winners.map(escapeHtml).join(" &amp; ")}</b> <span class="muted">&middot; first to ${fmtNum(last.target)}</span>`));
  }

  if (m.finish) {
    const f = m.finish;
    items.push(headlineItem(`${ROUND.LABEL} champion`,
      `🏆 <b>${f.winners.map(escapeHtml).join(" &amp; ")}</b> <span class="muted">&middot; first to ${fmtNum(ROUND.TARGET)}, hand ${escapeHtml(f.handNo)}, ${escapeHtml(f.sessionLabel)} &middot; the next round starts next session</span>`));
  } else if (round) {
    const pct = Math.min(100, Math.round((round.top / ROUND.TARGET) * 100));
    const pace = m.pace && m.pace[round.leaders[0]];
    const when = pace
      ? ` <span class="muted">&middot; on pace to finish</span> <b>${escapeHtml(pace.label)}</b>`
      : "";
    items.push(headlineItem("To the finish",
      `<b>${fmtNum(round.top)}</b> of ${fmtNum(ROUND.TARGET)} <span class="muted">(${pct}%)</span>${when}`));
  }
  el.innerHTML = items.join("");
}

/**
 * A player's last few session scores as a tiny line, with a dashed zero line
 * so a run of losing nights reads as sitting below it. The final point is
 * dotted: that is "how they did last time". Fewer than two sessions is not a
 * trend, so draws nothing.
 */
function sparkline(scores, color) {
  const pts = scores.slice(-FORM_SESSIONS);
  if (pts.length < 2) return "";
  const W = 100, H = 28, pad = 3;
  const lo = Math.min(0, ...pts), hi = Math.max(0, ...pts);
  const span = hi - lo || 1;
  const x = (i) => pad + (i * (W - 2 * pad)) / (pts.length - 1);
  const y = (v) => pad + ((hi - v) * (H - 2 * pad)) / span;
  const line = pts.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const last = pts.length - 1;
  const desc = `Last ${pts.length} sessions: ${pts.map(fmtNum).join(", ")}`;
  return `
    <svg class="spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${escapeHtml(desc)}">
      <title>${escapeHtml(desc)}</title>
      <line class="spark-zero" x1="0" x2="${W}" y1="${y(0).toFixed(1)}" y2="${y(0).toFixed(1)}"/>
      <polyline points="${line}" fill="none" style="stroke:${color}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
      <circle cx="${x(last).toFixed(1)}" cy="${y(pts[last]).toFixed(1)}" r="2.2" style="fill:${color}"/>
    </svg>`;
}

function formHtml(sessions, p) {
  const svg = sparkline(sessions.map((s) => s.perPlayer[p]), COLORS[p]);
  return svg ? `<div class="form" title="Session scores, oldest to newest">${svg}<span class="form-label">Form</span></div>` : "";
}

function renderLatestHand(m) {
  const el = $("#latest-hand");
  const h = m.latestHand;
  if (!h) { el.innerHTML = '<p class="muted">No hands recorded yet.</p>'; return; }

  const contract = h.hasContract ? `<span class="lh-contract">${contractHtml(h)}</span>` : "—";
  const resultHtml = resultHtmlFor(h);

  const declColor = COLORS[h.declarer] || COLORS.Unknown;
  const sideLabel = h.partner
    ? `<span style="color:${declColor};font-weight:700">${escapeHtml(h.declarer)}</span> &amp; ${escapeHtml(h.partner)}`
    : `<span style="color:${declColor};font-weight:700">${escapeHtml(h.declarer)}</span> <span class="muted small">(partner unknown)</span>`;

  el.innerHTML = `
    <div class="lh-top">
      <span class="lh-hand-no">Hand #${escapeHtml(h.handNo)}</span>
      ${contract}
      ${resultHtml}
      <span class="muted">${escapeHtml(h.dateLabel)}</span>
    </div>
    <div class="lh-grid">
      <div class="lh-cell"><div class="k">Declaring side</div><div class="v">${sideLabel}</div></div>
      <div class="lh-cell"><div class="k">Tricks</div><div class="v">${h.hasContract ? `made ${h.tricksMade} / needed ${h.tricksNeeded}` : "—"}</div></div>
      <div class="lh-cell"><div class="k">Declaring side points</div><div class="v">${fmtNum(h.declScore)}</div></div>
      <div class="lh-cell"><div class="k">Defending side points</div><div class="v">${fmtNum(h.defScore)}</div></div>
    </div>`;
}

/**
 * A session that carried on past midnight covers two calendar dates but is
 * shown under the first. Say when it finished, so the second date isn't just
 * silently missing from the dashboard.
 */
function lateFinishNote(session) {
  return session && session.ranPastMidnight
    ? ` · ran to ${fmtClock(session.lastTsMs)} the next morning`
    : "";
}

/**
 * The points a hand actually earned, and who earned them.
 *
 * A bridge hand always pays one side or the other, but the row names only the
 * declaring pair — so showing their score alone reports a failed contract as a
 * bare "0" and leaves the penalty the defenders took nowhere on the page. When
 * the points went the other way, name the pair that got them.
 */
function pointsHtml(h) {
  if (h.declScore > 0 || h.defScore <= 0) return fmtNum(h.declScore);
  const to = (h.defenders && h.defenders.length)
    ? h.defenders.map(escapeHtml).join(" &amp; ")
    : "defenders";
  // Note first, number last: the cell is right-aligned, so keeping the figure
  // in final position leaves the Points column reading as one straight column
  // of numbers however many hands went down.
  return `<span class="points-to">→ ${to}</span>${fmtNum(h.defScore)}`;
}

/**
 * Standings positions for one night: highest points first, equal scores
 * sharing a place (so two on 4,000 are both 2nd and the next is 4th). Ties
 * fall back to the fixed player order, which keeps the cards from swapping
 * about between refreshes when nothing has actually changed.
 */
function sessionPositions(perPlayer) {
  const ranked = [...PLAYERS].sort((a, b) => {
    const d = perPlayer[b] - perPlayer[a];
    return d !== 0 ? d : PLAYERS.indexOf(a) - PLAYERS.indexOf(b);
  });
  const place = new Map();
  ranked.forEach((p, i) => {
    const prev = i > 0 ? ranked[i - 1] : null;
    place.set(p, prev !== null && perPlayer[p] === perPlayer[prev] ? place.get(prev) : i + 1);
  });
  return { ranked, place };
}

const ORDINALS = ["", "1st", "2nd", "3rd", "4th"];

/**
 * Mark the extremes of a set of values: lowest gets `low`, highest gets `high`,
 * ties sharing the mark. Nothing is marked when a value is missing or all four
 * are level, because then there is no one to single out.
 */
function extremeMarks(values) {
  const nums = Object.values(values).filter((v) => typeof v === "number");
  if (nums.length !== PLAYERS.length) return () => "";
  const lo = Math.min(...nums), hi = Math.max(...nums);
  if (lo === hi) return () => "";
  return (p) => (values[p] === lo ? " low" : values[p] === hi ? " high" : "");
}

/**
 * The night's four totals, built like the round standings cards: the session
 * score large, then the two figures that explain it — efficiency (points per
 * HCP dealt) and the Whinge Factor (the HCP you were dealt in the first
 * place), the latter marked green when you were dealt the most and red when
 * you were dealt the least, exactly as in the High card points panel.
 *
 * The cards are ordered by the night's standings rather than by the fixed
 * player order used elsewhere, so the position is readable off the row itself.
 */
function sessionCardsHtml(m) {
  const per = m.latestSession.perPlayer;
  const { ranked, place } = sessionPositions(per);
  const whinge = {};
  PLAYERS.forEach((p) => (whinge[p] = m.hcpSession[p].sum));
  const whingeMark = extremeMarks(whinge);
  // A trophy only when someone is actually out in front: nobody has scored
  // yet, or the top place is shared, and there is no single leader to crown.
  const outright = PLAYERS.filter((q) => place.get(q) === 1);
  const leader = (outright.length === 1 && per[outright[0]] !== 0) ? outright[0] : null;

  return ranked.map((p) => {
    const leads = p === leader;
    const eff = m.efficiencySession[p];
    return `
      <div class="pcard ${leads ? "leader" : ""}" style="--pc:${COLORS[p]}">
        ${leads ? '<span class="medal" title="Leading tonight">🏆</span>' : ""}
        <div class="name">
          <span class="swatch"></span>${escapeHtml(p)}
          <span class="pos" title="Position tonight">${ORDINALS[place.get(p)]}</span>
        </div>
        <div class="big">${fmtNum(per[p])}</div>
        <div class="sub">
          <span>Eff: <b>${eff === null ? "—" : eff}</b></span>
          <span title="HCP dealt to ${escapeHtml(p)} tonight">Whinge: <b class="whinge${whingeMark(p)}">${fmtNum(whinge[p])}</b></span>
        </div>
      </div>`;
  }).join("");
}

function renderThisSession(m) {
  const meta = $("#this-session-meta");
  const totalsEl = $("#session-totals");
  const body = $("#session-hands-body");
  if (!m.latestSession) {
    meta.textContent = "";
    totalsEl.innerHTML = "";
    body.innerHTML = `<tr><td colspan="5" class="muted">No session data yet.</td></tr>`;
    return;
  }

  const hands = m.latestSessionHands || [];
  meta.textContent = `${m.latestSession.label} · ${hands.length} hand${hands.length === 1 ? "" : "s"} played`
    + lateFinishNote(m.latestSession);

  // Per-player session totals as cards, in the order they finished the night.
  totalsEl.innerHTML = sessionCardsHtml(m);

  // Cards or skill, and the turning point: one line each under the cards.
  const nl = nightLines(m);
  const insights = $("#night-insights");
  if (insights) {
    insights.innerHTML = [
      nl.turn && `<li><span aria-hidden="true">⏱️</span> <b>Turning point:</b> ${escapeHtml(nl.turn)}</li>`,
      nl.cards && `<li title="Points scored against what the same HCP typically scores, all-time. One night is a small sample."><span aria-hidden="true">🃏</span> <b>${escapeHtml(nl.cards.split(": ")[0])}:</b> ${escapeHtml(nl.cards.split(": ").slice(1).join(": "))}</li>`,
    ].filter(Boolean).join("");
    insights.hidden = !insights.innerHTML;
  }

  // Hand-by-hand rows (newest hand first).
  body.innerHTML = [...hands].reverse().map((h) => {
    const declColor = COLORS[h.declarer] || COLORS.Unknown;
    const side = h.partner
      ? `<span style="color:${declColor};font-weight:600">${escapeHtml(h.declarer)}</span> &amp; ${escapeHtml(h.partner)}`
      : `<span style="color:${declColor};font-weight:600">${escapeHtml(h.declarer)}</span>`;
    const tricks = h.hasContract ? `<span class="muted small">(${h.tricksMade}/${h.tricksNeeded})</span>` : "";
    const result = resultHtmlFor(h) || "—";
    return `
      <tr>
        <td class="num">${escapeHtml(h.handNo)}</td>
        <td>${side}</td>
        <td>${contractHtml(h)}</td>
        <td>${result} ${tricks}</td>
        <td class="num">${pointsHtml(h)}</td>
      </tr>`;
  }).join("");
}

/**
 * How often each player has been declarer: this session large, all-time and
 * that player's share of every declared hand underneath, then how many of
 * those contracts they made — tonight as a count, all-time as a success rate. Fewest in red and
 * most in green on both, so whoever never gets the contract stands out.
 */
function renderDeclarer(m) {
  const el = $("#declarer-cards");
  if (!el) return;
  const sess = m.declarerSession, all = m.declarerAll;
  const sessTotal = PLAYERS.reduce((a, p) => a + sess[p], 0);
  const allTotal = PLAYERS.reduce((a, p) => a + all[p], 0);
  const sessMark = sessTotal ? extremeMarks(sess) : () => "";
  const allMark = extremeMarks(all);
  // Success rate: contracts made out of contracts declared with a result logged.
  const pct = (r) => (r.of ? Math.round((r.made / r.of) * 100) : null);
  const rateAll = {};
  PLAYERS.forEach((p) => (rateAll[p] = pct(m.declarerMadeAll[p])));
  const rateMark = extremeMarks(rateAll);

  el.innerHTML = PLAYERS.map((p) => {
    const share = allTotal ? Math.round((all[p] / allTotal) * 100) : 0;
    const ms = m.declarerMadeSession[p], ma = m.declarerMadeAll[p];
    return `
      <div class="pcard" style="--pc:${COLORS[p]}">
        <div class="name"><span class="swatch"></span>${escapeHtml(p)}</div>
        <div class="big decl${sessMark(p)}" title="Hands ${escapeHtml(p)} declared this session">${fmtNum(sess[p])}</div>
        <div class="sub">
          <span>All-time: <b class="decl${allMark(p)}">${fmtNum(all[p])}</b></span>
          <span>Share: <b>${share}%</b></span>
        </div>
        <div class="sub">
          <span title="Contracts ${escapeHtml(p)} made this session, of those declared">Made: <b>${ms.made}/${ms.of}</b></span>
          <span title="${ma.made} of ${ma.of} contracts made, all-time">Success: <b class="decl${rateMark(p)}">${rateAll[p] === null ? "—" : rateAll[p] + "%"}</b></span>
        </div>
      </div>`;
  }).join("");

  $("#declarer-meta").textContent = m.latestSession
    ? `${m.latestSession.label} · ${sessTotal} declared hand${sessTotal === 1 ? "" : "s"} · ${fmtNum(allTotal)} all-time`
    : "";
}

function renderPlayerCards(m) {
  const el = $("#player-cards");
  const ranked = [...PLAYERS].sort((a, b) => m.grand[b] - m.grand[a]);
  const leader = ranked[0];
  const sessTotals = m.latestSession ? m.latestSession.perPlayer : null;

  el.innerHTML = ranked.map((p) => {
    const isLeader = p === leader && m.grand[p] > 0;
    const sess = sessTotals ? sessTotals[p] : 0;
    return `
      <div class="pcard ${isLeader ? "leader" : ""}" style="--pc:${COLORS[p]}">
        ${isLeader ? '<span class="medal" title="Leader">🏆</span>' : ""}
        <div class="name"><span class="swatch"></span>${escapeHtml(p)}</div>
        <div class="big">${fmtNum(m.grand[p])}</div>
        <div class="sub"><span>This session: <b>${fmtNum(sess)}</b></span><span>Eff: <b>${m.efficiency[p]}</b></span></div>
        ${formHtml(m.sessions, p)}
      </div>`;
  }).join("");

  $("#session-label").textContent = m.latestSession
    ? `Latest session: ${m.latestSession.label}`
    : "";
}

function renderTable(m) {
  const body = $("#standings-body");
  const sessTotals = m.latestSession ? m.latestSession.perPlayer : null;

  let rows = PLAYERS.map((p) => ({
    player: p,
    grand: m.grand[p],
    roundTotal: m.roundTotal[p],
    session: sessTotals ? sessTotals[p] : 0,
    efficiency: m.efficiency[p],
  }));

  // Rank is always by grand total (independent of current sort).
  const byGrand = [...rows].sort((a, b) => b.grand - a.grand);
  const rankOf = new Map(byGrand.map((r, i) => [r.player, i + 1]));

  const dir = sortState.dir === "asc" ? 1 : -1;
  rows.sort((a, b) => {
    if (sortState.key === "player") return a.player.localeCompare(b.player) * dir;
    if (sortState.key === "rank") return (rankOf.get(a.player) - rankOf.get(b.player)) * dir;
    return (a[sortState.key] - b[sortState.key]) * dir;
  });

  body.innerHTML = rows.map((r) => `
    <tr>
      <td class="num">${rankOf.get(r.player)}</td>
      <td class="player-cell"><span class="swatch" style="background:${COLORS[r.player]}"></span>${escapeHtml(r.player)}</td>
      <td class="num">${fmtNum(r.grand)}</td>
      <td class="num">${fmtNum(r.roundTotal)}</td>
      <td class="num">${fmtNum(r.session)}</td>
      <td class="num">${r.efficiency}</td>
    </tr>`).join("");

  // Update header sort indicators.
  document.querySelectorAll("#standings-table th.sortable").forEach((th) => {
    const key = th.dataset.sort;
    if (key === sortState.key) {
      th.classList.add("active");
      th.setAttribute("aria-sort", sortState.dir === "asc" ? "ascending" : "descending");
    } else {
      th.classList.remove("active");
      th.removeAttribute("aria-sort");
    }
  });
}

/** Work out the trophies and hang them on the model, so the panel, the recap
 *  and the toasts all read the same ones. A fault here must never take the
 *  scoreboard down with it: the trophies just go missing. */
function attachTrophies(m) {
  try {
    m.trophies = allTrophies(m, { log: answerLog || null, logPending: answerLog === undefined, now: Date.now() });
  } catch (err) {
    m.trophies = null;
    // eslint-disable-next-line no-console
    console.warn("[trophies]", err);
  }
}

/** Fetch the answer log in the background, then redraw the trophies. */
function loadAnswerLog() {
  if (!isConfigured(CONFIG) || Date.now() - answerLogAt < ANSWER_LOG_EVERY_MS) return;
  answerLogAt = Date.now();
  readLogRows({ config: CONFIG, fetchFn: (...a) => fetch(...a) })
    .then((rows) => { answerLog = rows || answerLog || null; }, () => { answerLog = answerLog || null; })
    .then(() => {
      if (!lastGoodModel) return;
      attachTrophies(lastGoodModel);
      renderTrophies(lastGoodModel);
    });
}

/** The small trophy beside the round's efficiency leader (The Alchemist). */
function alchemistIcon(m, p) {
  const t = m.trophies && m.trophies.current.by.alchemist;
  if (!t || !t.holders.includes(p)) return "";
  const what = `The Alchemist: best efficiency in ${ROUND.LABEL}${t.provisional ? " so far" : ""}`;
  return ` <img class="trophy-icon" src="art/trophy-512.webp?v=20270101a" width="512" height="570" alt="${escapeHtml(what)}" title="${escapeHtml(what)}">`;
}

/** The Trophies panel on the Round tab: one card per trophy, Victor Ludorum first. */
function renderTrophies(m) {
  const el = $("#trophies-grid");
  if (!el) return;
  const cur = m.trophies && m.trophies.current;
  if (!cur) {
    el.innerHTML = `<p class="muted">The trophies can't be worked out just now.</p>`;
    $("#trophies-meta").textContent = "";
    return;
  }
  const one = (p) => `<span style="color:${COLORS[p] || COLORS.Unknown};font-weight:600">${escapeHtml(p)}</span>`;
  el.innerHTML = cur.list.map((t) => {
    const held = t.holders.length > 0;
    const who = held ? t.holders.map(one).join(" &amp; ")
      : `<span class="muted">${t.unavailable ? "Not available" : t.pending ? "Checking…" : t.provisional ? "Not yet earned" : "Not awarded"}</span>`;
    const art = t.key === "victor"
      ? `<img class="trophy-art" src="art/trophy-512.webp?v=20270101a" width="512" height="570" alt="">` : "";
    return `
      <div class="record trophy-card${t.key === "victor" ? " trophy-victor" : ""}${t.key === "icarus" ? " trophy-booby" : ""}">
        ${art}
        <div class="record-label">${escapeHtml(t.name)}${held && t.provisional ? ' <span class="so-far">so far</span>' : ""}</div>
        <div class="trophy-blurb muted small">${escapeHtml(t.blurb)}</div>
        <div class="record-big">${held ? escapeHtml(t.value) : "—"}</div>
        <div class="record-who">${who}</div>
        <div class="record-detail muted small">${escapeHtml(t.unavailable ? "The answer log is switched off or can't be read" : t.detail)}</div>
      </div>`;
  }).join("");
  $("#trophies-meta").textContent = cur.round.won
    ? `${ROUND.LABEL} is won: these are final`
    : `${ROUND.LABEL} so far: settled when the round is won`;
}

function renderRoundCards(m) {
  const el = $("#player-cards-2026");
  const ranked = [...PLAYERS].sort((a, b) => m.roundTotal[b] - m.roundTotal[a]);
  const top = m.roundTotal[ranked[0]]; // shared after a new round's first hand
  const sessTotals = m.latestRoundSession ? m.latestRoundSession.perPlayer : null;

  el.innerHTML = ranked.map((p) => {
    const isLeader = top > 0 && m.roundTotal[p] === top;
    const sess = sessTotals ? sessTotals[p] : 0;
    return `
      <div class="pcard ${isLeader ? "leader" : ""}" style="--pc:${COLORS[p]}">
        ${isLeader ? `<span class="medal" title="${escapeHtml(ROUND.LABEL)} leader">🏆</span>` : ""}
        <div class="name"><span class="swatch"></span>${escapeHtml(p)}</div>
        <div class="big">${fmtNum(m.roundTotal[p])}</div>
        <div class="sub"><span>This session: <b>${fmtNum(sess)}</b></span><span>Eff: <b>${m.efficiencyRound[p]}</b>${alchemistIcon(m, p)}</span></div>
        ${formHtml(m.sessionsRound, p)}
      </div>`;
  }).join("");

  $("#session-2026-label").textContent = m.latestRoundSession
    ? `Latest ${ROUND.LABEL} session: ${m.latestRoundSession.label}`
    : `No ${ROUND.LABEL} sessions yet`;
}

function renderRoundTable(m) {
  const body = $("#standings-2026-body");
  const sessTotals = m.latestRoundSession ? m.latestRoundSession.perPlayer : null;

  let rows = PLAYERS.map((p) => ({
    player: p,
    roundTotal: m.roundTotal[p],
    session: sessTotals ? sessTotals[p] : 0,
    efficiency: m.efficiencyRound[p],
  }));

  // Rank is always by round total (independent of current sort).
  const byRound = [...rows].sort((a, b) => b.roundTotal - a.roundTotal);
  const rankOf = new Map(byRound.map((r, i) => [r.player, i + 1]));

  const dir = sortRoundState.dir === "asc" ? 1 : -1;
  rows.sort((a, b) => {
    if (sortRoundState.key === "player") return a.player.localeCompare(b.player) * dir;
    if (sortRoundState.key === "rank") return (rankOf.get(a.player) - rankOf.get(b.player)) * dir;
    return (a[sortRoundState.key] - b[sortRoundState.key]) * dir;
  });

  body.innerHTML = rows.map((r) => `
    <tr>
      <td class="num">${rankOf.get(r.player)}</td>
      <td class="player-cell"><span class="swatch" style="background:${COLORS[r.player]}"></span>${escapeHtml(r.player)}</td>
      <td class="num">${fmtNum(r.roundTotal)}</td>
      <td class="num">${fmtNum(r.session)}</td>
      <td class="num">${r.efficiency}${alchemistIcon(m, r.player)}</td>
    </tr>`).join("");

  // Update header sort indicators.
  document.querySelectorAll("#standings-2026-table th.sortable").forEach((th) => {
    const key = th.dataset.sort;
    if (key === sortRoundState.key) {
      th.classList.add("active");
      th.setAttribute("aria-sort", sortRoundState.dir === "asc" ? "ascending" : "descending");
    } else {
      th.classList.remove("active");
      th.removeAttribute("aria-sort");
    }
  });
}

/** One decimal place, or an em-dash when there's nothing to average. */
function fmtAvg(n) {
  return n === null || n === undefined ? "—" : n.toFixed(1);
}

/**
 * High card points hand by hand for the latest session, with each player's
 * ongoing average, highest and lowest underneath. The four columns of any one
 * hand come from a single deck, so they must total 40 — which makes the Total
 * column a live check on the data as well as a stat.
 */
function renderHcp(m) {
  const headRow = $("#hcp-head-row");
  const body = $("#hcp-body");
  const foot = $("#hcp-foot");
  const meta = $("#hcp-meta");
  if (!headRow) return;
  const cols = PLAYERS.length + 2; // Hand + players + Total

  headRow.innerHTML =
    `<th class="num">Hand</th>` +
    PLAYERS.map((p) => `<th class="num"><span class="swatch" style="background:${COLORS[p]}"></span>${escapeHtml(p)}</th>`).join("") +
    `<th class="num">Total</th>`;

  const hands = m.latestSessionHcp || [];
  meta.textContent = m.latestSession
    ? `${m.latestSession.label} · ${hands.length} hand${hands.length === 1 ? "" : "s"}`
      + lateFinishNote(m.latestSession)
    : "";

  if (!hands.length) {
    body.innerHTML = `<tr><td colspan="${cols}" class="muted">No hands recorded yet.</td></tr>`;
    foot.innerHTML = "";
    return;
  }

  body.innerHTML = hands.map((h) => {
    const cells = PLAYERS.map((p) => {
      const v = h.per[p];
      if (v === null) return `<td class="num muted">·</td>`;
      // Two submissions from one player on this hand number. data.js keeps
      // whichever makes the hand total 40; say so rather than hiding the clash.
      const clash = (h.clashes || []).includes(p);
      return clash
        ? `<td class="num hcp-clash" title="${escapeHtml(p)} submitted this hand number twice with different points. The value shown is the one that makes the hand total 40 — worth correcting in the sheet.">${v}<span class="hcp-mark">+</span></td>`
        : `<td class="num">${v}</td>`;
    }).join("");
    const off = h.complete && h.total !== 40;
    const totalCell = off
      ? `<td class="num hcp-off" title="Four hands from one deck should total 40 HCP — check this hand's entries">${h.total} ⚠</td>`
      : `<td class="num${h.complete ? "" : " muted"}">${h.total}${h.complete ? "" : ` <span class="small">(partial)</span>`}</td>`;
    return `<tr><td class="num">${escapeHtml(h.handNo)}</td>${cells}${totalCell}</tr>`;
  }).join("");

  // Totals and averages both come from whole decks, so their Total column still
  // means something (40 per hand, and ~40 respectively) — but each needs its own
  // formatting. Summing a highest or a lowest would be meaningless, so those
  // cells stay blank.
  const sumOf = (vals, fmt = fmtAvg) => {
    const nums = vals.filter((v) => typeof v === "number");
    return nums.length === PLAYERS.length ? fmt(nums.reduce((a, b) => a + b, 0)) : "";
  };

  // Two blocks of the same three statistics: this session, then all sessions.
  // Averages carry a row total (the four come from one deck, so they sum to
  // ~40); summing highest or lowest would be meaningless, so those stay blank.
  const block = (stats, scope, showHands) => [
    {
      label: `${scope} avg`,
      value: (p) => (stats[p].hands ? stats[p].avg : null),
      show: (p) => fmtAvg(stats[p].hands ? stats[p].avg : null),
      title: (p) => (showHands ? `${stats[p].hands} hands recorded` : ""),
      totals: true,
      strong: showHands,
    },
    {
      label: `${scope} highest`,
      show: (p) => (stats[p].max === null ? "—" : stats[p].max),
      title: (p) => stats[p].maxAt,
    },
    {
      label: `${scope} lowest`,
      show: (p) => (stats[p].min === null ? "—" : stats[p].min),
      title: (p) => stats[p].minAt,
    },
  ];

  // Total HCP dealt to each player over the session — the first thing the
  // block answers, before the shape of it (average, highest, lowest). Every
  // hand deals one deck's 40 points four ways, so the row total should read
  // 40 x hands played; anything less means a hand wasn't logged in full.
  const sessionTotalRow = {
    label: "Whinge Factor",
    value: (p) => m.hcpSession[p].sum,
    show: (p) => fmtNum(m.hcpSession[p].sum),
    title: (p) => `${m.hcpSession[p].hands} of ${hands.length} hands logged`,
    totals: true,
    sumFmt: fmtNum,
    totalTitle: `Every hand deals 40 HCP, so ${hands.length} hand${hands.length === 1 ? "" : "s"} should total ${fmtNum(hands.length * 40)}`,
    strong: true,
    rank: true,
  };

  const footRows = [
    sessionTotalRow,
    ...block(m.hcpSession, "This session", false),
    ...block(m.hcpStats, "Ongoing", true).map((r, i) => (i === 0 ? { ...r, rule: true } : r)),
  ];

  // On a ranked row (the Whinge Factor), mark whoever was dealt least in red and
  // whoever was dealt most in green — ties share the mark. When all four are
  // level there is nothing to single out, so nothing is coloured. Only rows with
  // a value() are ranked: the highest/lowest rows below carry show() alone.
  const rankOf = (spec) => {
    if (!spec.rank) return () => "";
    const vals = PLAYERS.map(spec.value).filter((v) => typeof v === "number");
    if (vals.length !== PLAYERS.length) return () => "";
    const lo = Math.min(...vals), hi = Math.max(...vals);
    if (lo === hi) return () => "";
    return (p) => {
      const v = spec.value(p);
      if (v === lo) return " hcp-low";
      if (v === hi) return " hcp-high";
      return "";
    };
  };

  foot.innerHTML = footRows.map((spec) => {
    const rank = rankOf(spec);
    return `
    <tr class="${[spec.strong ? "hcp-strong" : "", spec.rule ? "hcp-rule" : ""].filter(Boolean).join(" ")}">
      <th scope="row">${spec.label}</th>
      ${PLAYERS.map((p) => {
        const t = spec.title(p);
        return `<td class="num${rank(p)}"${t ? ` title="${escapeHtml(t)}"` : ""}>${spec.show(p)}</td>`;
      }).join("")}
      <td class="num muted"${spec.totals && spec.totalTitle ? ` title="${escapeHtml(spec.totalTitle)}"` : ""}>${spec.totals ? sumOf(PLAYERS.map(spec.value), spec.sumFmt) : ""}</td>
    </tr>`;
  }).join("");
}

/**
 * Every hand in the whole record that doesn't look right, so the sheet can be
 * corrected in one pass. Hidden entirely when there's nothing to fix.
 */
function renderAudit(m) {
  const section = $("#audit-section");
  if (!section) return;
  const a = m.hcpAudit;
  const issues = a.offTotal.length + a.missingOne.length + a.missingMore.length;

  // Tucked away by default: a one-line note says how many hands need fixing
  // and opens the full list on request. The open/closed state survives refreshes.
  const toggle = $("#audit-toggle");
  if (!issues) {
    section.hidden = true;
    if (toggle) toggle.hidden = true;
    return;
  }
  section.hidden = !auditOpen;
  if (toggle) {
    toggle.hidden = false;
    toggle.setAttribute("aria-expanded", String(auditOpen));
    toggle.textContent = `${auditOpen ? "Hide" : "Show"} sheet check — ${issues} hand${issues === 1 ? "" : "s"} need fixing`;
  }

  $("#audit-head-row").innerHTML =
    `<th class="num">Hand</th><th>Date</th>` +
    PLAYERS.map((p) => `<th class="num"><span class="swatch" style="background:${COLORS[p]}"></span>${escapeHtml(p)}</th>`).join("") +
    `<th class="num">Total</th><th>What's wrong</th>`;

  $("#audit-meta").textContent =
    `${issues} of ${a.handsChecked} hands · checked all sessions`;

  const bits = [];
  if (a.offTotal.length) bits.push(`<b>${a.offTotal.length}</b> don't total 40`);
  if (a.missingOne.length) bits.push(`<b>${a.missingOne.length}</b> missing one entry`);
  if (a.missingMore.length) bits.push(`<b>${a.missingMore.length}</b> missing several`);
  if (a.clashes.length) bits.push(`<b>${a.clashes.length}</b> duplicate hand numbers`);
  $("#audit-summary").innerHTML = bits.join(" · ");

  // One list, newest first, so a session's problems sit together.
  const rows = [...a.offTotal, ...a.missingOne, ...a.missingMore]
    .sort((x, y) => (y.date ? y.date.getTime() : 0) - (x.date ? x.date.getTime() : 0));

  $("#audit-body").innerHTML = rows.map((h) => {
    const cells = PLAYERS.map((p) => {
      const v = h.per[p];
      if (v !== undefined) {
        const clash = h.clashes.includes(p);
        return `<td class="num${clash ? " hcp-clash" : ""}">${v}${clash ? '<span class="hcp-mark">+</span>' : ""}</td>`;
      }
      // Suggested value for the empty seat — shown, never counted.
      return h.inferred !== null && h.missingPlayer === p
        ? `<td class="num audit-fill" title="Not logged. The other three total ${h.total}, so this seat must have held ${h.inferred}.">${h.inferred}?</td>`
        : `<td class="num muted">·</td>`;
    }).join("");

    const diff = h.total - 40;
    const verdict = h.complete
      ? `<td class="num hcp-off">${h.total} <span class="small">(${diff > 0 ? "+" : ""}${diff})</span></td>`
      : `<td class="num muted">${h.total}</td>`;

    const note = h.complete
      ? "One of these four is wrong"
      : h.inferred !== null
        ? `${escapeHtml(h.missingPlayer)} not logged — must be ${h.inferred}`
        : `${PLAYERS.length - h.loggedCount} not logged`;

    return `<tr>
      <td class="num">${escapeHtml(h.handNo)}</td>
      <td class="audit-date">${escapeHtml(h.label)}</td>
      ${cells}${verdict}
      <td class="audit-note muted">${note}</td>
    </tr>`;
  }).join("");
}

/**
 * All-time efficiency: how many points each player won per high-card point they
 * were dealt, alongside the raw HCP those points came from. Ranked by
 * efficiency — the whole point of the panel — so it is not sortable.
 */
function renderEfficiencyTable(m) {
  const body = $("#efficiency-body");
  if (!body) return;

  const rows = PLAYERS
    .map((p) => ({
      player: p,
      hcp: m.hcpTotal[p],
      perHand: m.hcpPerHand[p],
      efficiency: m.efficiency[p],
    }))
    .sort((a, b) => b.efficiency - a.efficiency);

  body.innerHTML = rows.map((r, i) => `
    <tr>
      <td class="num">${i + 1}</td>
      <td class="player-cell"><span class="swatch" style="background:${COLORS[r.player]}"></span>${escapeHtml(r.player)}</td>
      <td class="num">${fmtNum(r.hcp)}</td>
      <td class="num">${r.perHand.toFixed(1)}</td>
      <td class="num">${r.efficiency}</td>
    </tr>`).join("");
}

function renderMiniRound(m) {
  const el = $("#mini-2026");
  const ranked = [...PLAYERS].sort((a, b) => m.roundTotal[b] - m.roundTotal[a]);
  const top = m.roundTotal[ranked[0]];
  el.innerHTML = ranked.map((p) => `
    <span class="mini-pill">
      <span class="swatch" style="background:${COLORS[p]}"></span>
      ${top > 0 && m.roundTotal[p] === top ? "🏆 " : ""}${escapeHtml(p)} <b>${fmtNum(m.roundTotal[p])}</b>
    </span>`).join("");
}

// ---- Charts ----
function lineDatasets(series) {
  return PLAYERS.map((p) => ({
    label: p,
    data: series[p],
    borderColor: colorHex(p),
    backgroundColor: colorHex(p),
    borderWidth: 2.5,
    pointRadius: 2,
    pointHoverRadius: 5,
    tension: 0.2,
    fill: false,
  }));
}

/**
 * Read a design token off :root. Chart.js draws to canvas and cannot resolve a
 * CSS custom property itself, so anything it paints has to be handed a resolved
 * value. Reading them here rather than hardcoding keeps tokens.css the single
 * source of truth — restyle there and the charts follow.
 */
function token(name, fallback) {
  if (typeof getComputedStyle === "undefined") return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

function chartOptions() {
  // On the navy ground Chart.js's default grey axes and grid are all but
  // invisible, so tick, grid and legend colours are set explicitly.
  const inkSoft = token("--ink-soft", "#C3CCD8");
  const ink = token("--ink", "#F2EFE9");
  const line = token("--line", "#24405C");
  const mono = token("--font-mono", "ui-monospace, Menlo, monospace");
  const body = token("--font-body", "Georgia, serif");
  return {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: "index", intersect: false },
    plugins: {
      legend: {
        position: "top",
        labels: {
          usePointStyle: true, boxWidth: 8, padding: 16,
          color: ink,
          font: { family: body, size: 13 },
        },
      },
      tooltip: {
        callbacks: { label: (c) => `${c.dataset.label}: ${fmtNum(c.parsed.y)}` },
        titleFont: { family: body },
        bodyFont: { family: mono },
      },
    },
    scales: {
      y: {
        beginAtZero: true,
        ticks: { callback: (v) => fmtNum(v), color: inkSoft, font: { family: mono, size: 11 } },
        grid: { color: line },
        border: { color: line },
      },
      x: {
        ticks: {
          maxRotation: 0, autoSkip: true, maxTicksLimit: 10,
          color: inkSoft, font: { family: mono, size: 11 },
        },
        grid: { color: line },
        border: { color: line },
      },
    },
  };
}

// The round chart keeps blank slots to the RIGHT of the last session so the
// lines have somewhere to climb into — real points only, never a forecast.
// MIN_SLOTS keeps the axis from being two columns wide early in a round;
// LOOKAHEAD keeps a little room ahead once the round is well under way.
const ROUND_CHART_MIN_SLOTS = 12;
const ROUND_CHART_LOOKAHEAD = 4;

/**
 * The round series padded with empty future slots. Padding is `null`, which
 * Chart.js skips entirely — no point is drawn and (with spanGaps off) no line
 * is extended into the blank space, so nothing here implies a prediction.
 */
function paddedRoundSeries(m) {
  const played = m.raceRound.labels.length;
  const slots = Math.max(ROUND_CHART_MIN_SLOTS, played + ROUND_CHART_LOOKAHEAD);
  const blanks = Math.max(0, slots - played);
  const series = {};
  PLAYERS.forEach((p) => {
    series[p] = (m.raceRound.series[p] || []).concat(new Array(blanks).fill(null));
  });
  return { labels: m.raceRound.labels.concat(new Array(blanks).fill("")), series };
}

/**
 * Top of the round chart's y-axis. Normally the target itself, so the height of
 * every line reads directly as "how far towards 50,000". If someone goes past
 * the target we grow the axis in whole tick steps rather than clip their line.
 */
function roundYMax(m) {
  const target = ROUND.TARGET;
  const step = target / 5;
  const highest = Math.max(0, ...PLAYERS.map((p) => {
    const s = m.raceRound.series[p];
    return s && s.length ? s[s.length - 1] : 0;
  }));
  return highest > target ? Math.ceil(highest / step) * step : target;
}

/**
 * The round chart is a race to a fixed finish, so its y-axis is anchored to
 * CONFIG.ROUND.TARGET instead of auto-scaling to the data. That makes each
 * point readable as progress towards the target, and keeps the shape of the
 * race honest as the round goes on (an auto-scaled axis re-zooms every session
 * and makes a 3,000-point lead look identical to a 30,000-point one).
 */
function roundChartOptions(m) {
  const target = ROUND.TARGET;
  const o = chartOptions();
  o.scales.y.max = roundYMax(m);
  o.scales.y.ticks.stepSize = target / 5;

  // The x-axis is mostly blank padding, and autoSkip spaces ticks evenly across
  // ALL slots — which silently drops real session labels in favour of empty
  // ones. Show every tick while the axis is short (the padding renders as
  // nothing anyway) and only hand back to autoSkip once a round is long enough
  // for the labels to actually crowd.
  const slots = Math.max(ROUND_CHART_MIN_SLOTS, m.raceRound.labels.length + ROUND_CHART_LOOKAHEAD);
  o.scales.x.ticks.autoSkip = slots > 16;
  // The gridline at the target is the finish line — gold and heavier than the
  // recessive grid, matching the dashed gold finish line on the race page, so
  // the top of the chart reads as a goal rather than a bound.
  const grid = token("--line", "#24405C");
  const finish = token("--gold", "#D4A24C");
  o.scales.y.grid = {
    color: (c) => (c.tick && c.tick.value === target ? finish : grid),
    lineWidth: (c) => (c.tick && c.tick.value === target ? 2 : 1),
  };
  o.plugins.tooltip.callbacks.label = (c) =>
    `${c.dataset.label}: ${fmtNum(c.parsed.y)} · ${Math.round((c.parsed.y / target) * 100)}% of ${fmtNum(target)}`;
  return o;
}

/** The last `n` columns of a labels/series pair (or all of it, if shorter). */
function tailWindow(labels, series, n) {
  const from = Math.max(0, labels.length - n);
  const out = {};
  PLAYERS.forEach((p) => (out[p] = (series[p] || []).slice(from)));
  return { labels: labels.slice(from), series: out };
}

/**
 * An axis fitted to the values actually plotted, with a little air top and
 * bottom. Only used when magnified: it exaggerates every gap, which is the
 * point, and why the magnified state says so on the page.
 */
function fittedY(series) {
  const vals = [];
  PLAYERS.forEach((p) => (series[p] || []).forEach((v) => {
    if (typeof v === "number" && Number.isFinite(v)) vals.push(v);
  }));
  if (!vals.length) return null;
  const lo = Math.min(...vals), hi = Math.max(...vals);
  if (hi === lo) return null;
  const pad = (hi - lo) * 0.08;
  // Scores are cumulative and never negative, so don't let the padding open a
  // stretch of axis below zero that no line could ever reach.
  return { min: lo >= 0 ? Math.max(0, lo - pad) : lo - pad, max: hi + pad };
}

/** What the all-time chart should plot, normal or magnified. */
function allTimeView(m) {
  if (!chartZoom.alltime) {
    return {
      labels: m.allTime.labels, series: m.allTime.series,
      y: { beginAtZero: true, min: undefined, max: undefined },
    };
  }
  const w = tailWindow(m.allTime.labels, m.allTime.series, ZOOM_SESSIONS);
  const f = fittedY(w.series);
  return {
    labels: w.labels, series: w.series,
    y: { beginAtZero: false, min: f ? f.min : undefined, max: f ? f.max : undefined },
  };
}

/**
 * What the round chart should plot. Normally the padded series on an axis
 * pinned to the target, so height reads as progress. Magnified, the blank
 * look-ahead slots go (there is nothing to climb into when you are reading the
 * recent past) and the axis fits the scores, which drops the 50,000 ceiling.
 */
function roundView(m) {
  if (!chartZoom.round) {
    const padded = paddedRoundSeries(m);
    return {
      labels: padded.labels, series: padded.series,
      y: { beginAtZero: true, min: undefined, max: roundYMax(m) },
      tickStep: ROUND.TARGET / 5,
    };
  }
  const w = tailWindow(m.raceRound.labels, m.raceRound.series, ZOOM_SESSIONS);
  const f = fittedY(w.series);
  return {
    labels: w.labels, series: w.series,
    y: { beginAtZero: false, min: f ? f.min : undefined, max: f ? f.max : undefined },
    tickStep: undefined,
  };
}

/**
 * The two magnifiable charts. Each pairs the clickable box with its chart
 * instance and the line of text under it, so one toggle serves both.
 */
const ZOOMABLE = {
  alltime: { box: "#box-alltime", hint: "#hint-alltime", chart: () => chartAllTime },
  round:   { box: "#box-2026",    hint: "#hint-2026",    chart: () => chartRound },
};

/**
 * Magnify a chart, or put it back. Magnified, the panel widens past the reading
 * column and roughly doubles in height, and the chart narrows to the last few
 * sessions on a fitted axis.
 *
 * The note under the chart changes with it, because a fitted axis makes every
 * gap look bigger than it is: a reader who missed the click still needs to know
 * the scale is no longer the full one.
 */
function toggleChartZoom(key) {
  const z = ZOOMABLE[key];
  if (!z) return;
  chartZoom[key] = !chartZoom[key];
  const on = chartZoom[key];
  const box = $(z.box);

  box.classList.toggle("expanded", on);
  box.closest(".panel").classList.toggle("chart-expanded", on);
  box.setAttribute("aria-expanded", String(on));
  box.title = on ? "Click to shrink" : "Click to magnify";
  $(z.hint).textContent = on
    ? `Magnified: last ${ZOOM_SESSIONS} sessions, and the scale starts at the lowest score shown rather than at zero — so the gaps look wider here than they really are. Click the chart to go back.`
    : "Click the chart to magnify it.";
  $(z.hint).classList.toggle("chart-hint-on", on);

  if (lastGoodModel) renderCharts(lastGoodModel);
  // The box just changed size; Chart.js redraws on its own, but not until its
  // resize observer fires, which leaves a frame of stretched canvas.
  const chart = z.chart();
  if (chart) chart.resize();
  if (on) box.scrollIntoView({ behavior: "smooth", block: "center" });
}

/**
 * True when a click landed on the legend, which Chart.js draws on the same
 * canvas and uses to show and hide players. Toggling a player off should not
 * also magnify the chart.
 */
function clickedLegend(chart, evt) {
  const l = chart && chart.legend;
  if (!l) return false;
  const r = chart.canvas.getBoundingClientRect();
  const x = evt.clientX - r.left, y = evt.clientY - r.top;
  return x >= l.left && x <= l.right && y >= l.top && y <= l.bottom;
}

function renderCharts(m) {
  if (typeof window.Chart === "undefined") return; // CDN not ready yet
  // All-time — no finish line to aim at, so the axis is the data's own.
  const at = allTimeView(m);
  if (!chartAllTime) {
    chartAllTime = new Chart($("#chart-alltime"), {
      type: "line",
      data: { labels: at.labels, datasets: lineDatasets(at.series) },
      options: chartOptions(),
    });
  }
  chartAllTime.data.labels = at.labels;
  chartAllTime.data.datasets.forEach((ds) => (ds.data = at.series[ds.label]));
  Object.assign(chartAllTime.options.scales.y, at.y);
  chartAllTime.update();

  // Current round — axis pinned to the target unless magnified.
  const rv = roundView(m);
  if (!chartRound) {
    chartRound = new Chart($("#chart-2026"), {
      type: "line",
      data: { labels: rv.labels, datasets: lineDatasets(rv.series) },
      options: roundChartOptions(m),
    });
  }
  chartRound.data.labels = rv.labels;
  chartRound.data.datasets.forEach((ds) => (ds.data = rv.series[ds.label]));
  Object.assign(chartRound.options.scales.y, rv.y);
  chartRound.options.scales.y.ticks.stepSize = rv.tickStep;
  chartRound.update();
}

/**
 * Stamp the round's name onto the static markup. Everything that used to read
 * "2026" in a heading, column header, tooltip or footnote is written from
 * CONFIG.ROUND.LABEL here, so a new round needs no HTML edits.
 */
function renderRoundLabels() {
  const L = ROUND.LABEL;
  const set = (sel, text) => { const el = $(sel); if (el) el.textContent = text; };

  set("#tabbtn-round", L);
  set("#players-2026-title", `${L} Standings`);
  set("#race2026-title", `${L} race — to ${fmtNum(ROUND.TARGET)}`);
  set("#th-round-total", `${L} total`);
  set("#th-round-total-alltime", `${L} total`);
  set("#standings-2026-note",
    `${L} sessions only (from ${fmtDate(ROUND_START)}). Click a column header to sort. ` +
    `Efficiency = ${L} score ÷ ${L} HCP dealt.`);

  const canvas = $("#chart-2026");
  if (canvas) {
    canvas.setAttribute("aria-label",
      `${L} cumulative score line chart, scaled from 0 to the ${fmtNum(ROUND.TARGET)} target`);
  }
}

/** "Hamish & Caroline", each in their own colour. */
function pairHtml(a, b) {
  const one = (p) => `<span style="color:${COLORS[p]};font-weight:600">${escapeHtml(p)}</span>`;
  return `${one(a)} &amp; ${one(b)}`;
}

function renderPartnerships(m) {
  const body = $("#partners-body");
  if (!body) return;
  const rows = m.partnerships.filter((q) => q.hands > 0).map((q) => ({
    ...q, rate: q.wins / q.hands, avg: Math.round(q.points / q.hands),
  })).sort((x, y) => y.rate - x.rate);
  const rates = rows.map((q) => q.rate);
  const hi = Math.max(...rates), lo = Math.min(...rates);
  body.innerHTML = rows.map((q) => {
    const cls = hi === lo ? "" : q.rate === hi ? "good" : q.rate === lo ? "bad" : "";
    const pct = Math.round(q.rate * 100);
    return `
      <tr>
        <td>${pairHtml(q.a, q.b)}</td>
        <td class="num">${fmtNum(q.hands)}</td>
        <td class="num"><b class="${cls}">${pct}%</b></td>
        <td class="partner-bar-col"><span class="partner-bar" aria-hidden="true"><i style="width:${pct}%;background:linear-gradient(90deg,${COLORS[q.a]},${COLORS[q.b]})"></i></span></td>
        <td class="num">${fmtNum(q.avg)}</td>
      </tr>`;
  }).join("") || `<tr><td colspan="5" class="muted">No hands yet.</td></tr>`;
  const total = Math.round(m.partnerships.reduce((a, q) => a + q.hands, 0) / 2);
  $("#partners-meta").textContent = `${fmtNum(total)} hands`;
}

function recordCard(label, big, who, detail) {
  return `
    <div class="record">
      <div class="record-label">${label}</div>
      <div class="record-big">${big}</div>
      <div class="record-who">${who}</div>
      <div class="record-detail muted small">${detail}</div>
    </div>`;
}

function renderRecords(m) {
  const el = $("#records-grid");
  if (!el) return;
  const r = m.recordBook;
  const one = (p) => `<span style="color:${COLORS[p]};font-weight:600">${escapeHtml(p)}</span>`;
  const cards = [];

  if (r.bigHand) {
    const h = r.bigHand.hand;
    const side = r.bigHand.side;
    cards.push(recordCard("Biggest hand", fmtNum(r.bigHand.score),
      side.length === 2 ? pairHtml(side[0], side[1]) : side.map(one).join(""),
      `${contractHtml(h)} &middot; hand ${escapeHtml(h.handNo)}, ${escapeHtml(h.dateLabel)}`));
  }
  if (r.bestNight) cards.push(recordCard("Best night", fmtNum(r.bestNight.v), one(r.bestNight.p), escapeHtml(r.bestNight.s.label)));
  if (r.worstNight) cards.push(recordCard("Worst night", fmtNum(r.worstNight.v), one(r.worstNight.p), escapeHtml(r.worstNight.s.label)));
  if (r.margin) cards.push(recordCard("Widest win", fmtNum(r.margin.margin), one(r.margin.p),
    `over ${escapeHtml(r.margin.second)}, ${escapeHtml(r.margin.s.label)}`));
  if (r.nightStreak) cards.push(recordCard("Winning streak", `${r.nightStreak.n} nights`, one(r.nightStreak.p),
    r.nightStreak.ongoing ? "still going" : `ended ${escapeHtml(r.nightStreak.endLabel)}`));
  if (r.madeStreak && r.madeStreak.n) cards.push(recordCard("Contracts in a row", `${r.madeStreak.n} made`, one(r.madeStreak.p),
    r.madeStreak.ongoing ? "still going" : "as declarer"));
  if (r.slams && r.slams.n) cards.push(recordCard("Slams made", String(r.slams.n), one(r.slams.p),
    PLAYERS.filter((p) => p !== r.slams.p && r.slams.all[p]).map((p) => `${escapeHtml(p)} ${r.slams.all[p]}`).join(" &middot; ") || "all-time"));
  if (r.strongest) cards.push(recordCard("Strongest hand", `${r.strongest.hcp} HCP`, one(r.strongest.p), escapeHtml(r.strongest.at)));

  el.innerHTML = cards.join("");
  $("#records-meta").textContent = `${m.sessions.length} sessions on record`;
}

// The charts bake their colours in when built, so a theme change rebuilds them.
window.addEventListener("themechange", () => {
  if (chartAllTime) { chartAllTime.destroy(); chartAllTime = null; }
  if (chartRound) { chartRound.destroy(); chartRound = null; }
  if (lastGoodModel) renderCharts(lastGoodModel);
});

// Charts drawn while their pane was hidden have no size to measure; they are
// told to re-measure when their tab opens.
window.addEventListener("tabchange", () => {
  [chartAllTime, chartRound].forEach((c) => { if (c) c.resize(); });
});

const CONTRACT_ROWS = [
  ["part", "Part-score"], ["game", "Game"], ["slam", "Small slam"], ["grand", "Grand slam"], ["doubled", "Doubled"],
];

/**
 * How each kind of contract fares: made out of bid, overall and per declarer.
 * A rate is marked best (green) / worst (red) among the players only where
 * at least five of that kind were declared — a 1-from-1 is not a record.
 */
function renderContracts(m) {
  const head = $("#contracts-head"), body = $("#contracts-body");
  if (!head || !body) return;
  head.innerHTML = `<tr><th>Contract</th><th class="num">Everyone</th>${PLAYERS.map((p) =>
    `<th class="num"><span class="swatch" style="background:${COLORS[p]}"></span>${escapeHtml(p)}</th>`).join("")}</tr>`;
  const cell = (t) => t.of
    ? `<b>${Math.round((t.made / t.of) * 100)}%</b> <span class="muted small">${t.made}/${t.of}</span>`
    : `<span class="muted">—</span>`;
  body.innerHTML = CONTRACT_ROWS.map(([key, label]) => {
    const rates = PLAYERS.map((p) => m.contracts.byPlayer[p][key]).map((t) => (t.of >= 5 ? t.made / t.of : null));
    const known = rates.filter((r) => r !== null);
    const hi = Math.max(...known), lo = Math.min(...known);
    const cells = PLAYERS.map((p, i) => {
      const cls = known.length < 3 || hi === lo || rates[i] === null ? "" : rates[i] === hi ? "good" : rates[i] === lo ? "bad" : "";
      return `<td class="num ${cls}">${cell(m.contracts.byPlayer[p][key])}</td>`;
    }).join("");
    return `<tr><td>${label}</td><td class="num">${cell(m.contracts.all[key])}</td>${cells}</tr>`;
  }).join("");
  // Each declarer's most-declared denomination.
  const fav = PLAYERS.map((p) => {
    const s = m.contracts.byPlayer[p].suits;
    const top = Object.keys(s).sort((x, y) => s[y] - s[x])[0];
    if (!top) return `<td class="num muted">—</td>`;
    const { sym, red } = suitDisplay(top);
    return `<td class="num"><span class="${red ? "lh-suit-red" : ""}">${escapeHtml(sym)}</span> <span class="muted small">${s[top]}</span></td>`;
  }).join("");
  body.innerHTML += `<tr><td>Favourite</td><td class="num muted">—</td>${fav}</tr>`;
}

/**
 * Luck versus skill. Expected points are what a hand of that strength scores
 * on average across everyone's rows; above expected means more got out of the
 * cards than the average player with the same HCP.
 */
function renderLuck(m) {
  const body = $("#luck-body");
  if (!body) return;
  const rows = PLAYERS.map((p) => ({ p, ...m.luck[p] })).sort((x, y) => y.diffPerHand - x.diffPerHand);
  const sign = (n) => (n > 0 ? "+" : n < 0 ? "−" : "") + fmtNum(Math.abs(n));
  body.innerHTML = rows.map((r, i) => {
    const per = r.hands ? r.actual / r.hands : 0, exp = r.hands ? r.expected / r.hands : 0;
    const cls = Math.round(r.diffPerHand) > 0 ? "good" : Math.round(r.diffPerHand) < 0 ? "bad" : "";
    return `
      <tr>
        <td class="num">${i + 1}</td>
        <td class="player-cell"><span class="swatch" style="background:${COLORS[r.p]}"></span>${escapeHtml(r.p)}</td>
        <td class="num">${r.avgHcp.toFixed(1)}</td>
        <td class="num">${fmtNum(exp)}</td>
        <td class="num">${fmtNum(per)}</td>
        <td class="num"><b class="${cls}">${sign(r.diffPerHand)}</b></td>
        <td class="num muted">${sign(r.diff)}</td>
      </tr>`;
  }).join("");
}

// ---- Quirks: one card per player of character stats ------------------------
// The titles themselves come from the model (data.js), shared with the recap.
const signed = (n) => (n > 0 ? "+" : n < 0 ? "−" : "") + fmtNum(Math.abs(Math.round(n)));

function renderQuirks(m) {
  const el = $("#quirks-grid");
  if (!el) return;
  const { bidding, defence, owl, nemesis, titles: t } = m.quirks;

  el.innerHTML = PLAYERS.map((p) => {
    const b = bidding[p], d = defence[p], o = owl[p], n = nemesis[p];
    const bidTag = p === t.safe ? "🐢 Plays it safe" : p === t.moon ? "🚀 Bids the moon" : "⚖️ Middle of the road";
    const bidLine = b.of
      ? `${b.overPerMade === null ? "—" : "+" + b.overPerMade.toFixed(1)} overtricks when made · ${Math.round(b.downRate * 100)}% go down`
      : "No contracts declared yet";
    const wallTag = p === t.wall ? "🧱 The Wall" : "🛡️ Defender";
    const wallLine = d.of ? `Beats ${Math.round(d.rate * 100)}% of contracts (${d.set}/${d.of})` : "No defence logged yet";
    const owlTag = t.owls.includes(p) ? "🦉 Night owl" : t.faders.includes(p) ? "😴 Fades late" : "🕯️ Steady all night";
    const owlLine = o.shift === null ? "Not enough finished nights"
      : `First half ${fmtNum(Math.round(o.earlyAvg))} · second half ${fmtNum(Math.round(o.lateAvg))} a hand`;
    const rivalLine = n
      ? `<div class="quirk-tag">😈 Nemesis: <b style="color:${COLORS[n.nemesis.o]}">${escapeHtml(n.nemesis.o)}</b></div>
         <div class="quirk-detail">${signed(n.nemesis.perHand)} a hand against them</div>
         <div class="quirk-tag">🎯 Favourite victim: <b style="color:${COLORS[n.victim.o]}">${escapeHtml(n.victim.o)}</b></div>
         <div class="quirk-detail">${signed(n.victim.perHand)} a hand against them</div>`
      : `<div class="quirk-detail">No whole hands yet</div>`;
    return `
      <div class="pcard quirk-card" style="--pc:${COLORS[p]}">
        <div class="name"><span class="swatch"></span>${escapeHtml(p)}</div>
        <div class="quirk"><div class="quirk-label">Bidding</div><div class="quirk-tag">${bidTag}</div><div class="quirk-detail">${bidLine}</div></div>
        <div class="quirk"><div class="quirk-label">Defence</div><div class="quirk-tag">${wallTag}</div><div class="quirk-detail">${wallLine}</div></div>
        <div class="quirk"><div class="quirk-label">Late night</div><div class="quirk-tag">${owlTag}</div><div class="quirk-detail">${owlLine}</div></div>
        <div class="quirk"><div class="quirk-label">Rivals</div>${rivalLine}</div>
      </div>`;
  }).join("");
}

/** Tonight's check (nightcheck.js): this session's slips, or hidden if none. */
let lastNightCheck = null;
function renderNightCheck(m) {
  const el = $("#night-check");
  if (!el) return null;
  const nc = nightCheck(m);
  lastNightCheck = nc;
  if (!nc || !nc.issues.length) { el.hidden = true; return nc; }
  el.hidden = false;
  el.classList.toggle("has-serious", nc.serious > 0);
  const minor = nc.issues.length - nc.serious;
  $("#night-check-summary").textContent = `${nc.label}: ${[
    nc.serious ? `${nc.serious} entr${nc.serious === 1 ? "y problem" : "y problems"} that change the scores` : "",
    minor ? `${minor} contract disagreement${minor === 1 ? "" : "s"}` : "",
  ].filter(Boolean).join(" and ")}.`;
  $("#night-check-list").innerHTML = nc.issues.map((i) =>
    `<li class="nc-${i.severity}"><span class="nc-badge">${i.severity === "serious" ? "Fix" : "Check"}</span> ${escapeHtml(i.text)}</li>`).join("");
  return nc;
}

function renderAll(m) {
  renderRoundLabels(); // the round can move on between refreshes
  renderNightCheck(m);
  renderHeadline(m);
  renderLatestHand(m);
  renderThisSession(m);
  renderDeclarer(m);
  renderHcp(m);
  renderAudit(m);
  renderRoundCards(m);
  renderRoundTable(m);
  renderTrophies(m);
  renderPlayerCards(m);
  renderTable(m);
  renderEfficiencyTable(m);
  renderPartnerships(m);
  renderContracts(m);
  renderLuck(m);
  renderRecords(m);
  renderQuirks(m);
  renderMiniRound(m);
  renderCharts(m);
  $("#last-updated").textContent = "Updated " + m.fetchedAt.toLocaleTimeString("en-GB");
}

// =============================================================================
// Verification: print a one-off sanity report to the console.
// =============================================================================
function logVerification(m) {
  /* eslint-disable no-console */
  console.groupCollapsed("%cBridge Friends — data verification", "font-weight:bold");
  console.log("Total data rows:", m.rowCount);
  console.log("Distinct sessions:", m.sessions.length);
  console.table(PLAYERS.map((p) => ({
    player: p,
    grandTotal: m.grand[p],
    roundTotal: m.roundTotal[p],
    totalHCP: m.hcpTotal[p],
    efficiency: m.efficiency[p],
  })));
  if (m.sessions.length) {
    console.log("Earliest session:", m.sessions[0].label, "(expect ~June 2025)");
    console.log("Latest session:", m.sessions[m.sessions.length - 1].label);
  }
  console.log("Latest hand:", m.latestHand);
  const totals = PLAYERS.map((p) => m.grand[p]);
  const max = Math.max(...totals), min = Math.min(...totals.filter((t) => t > 0), 0);
  if (max > 0 && min > 0 && max / min > 5) {
    console.warn("⚠ Grand totals look lopsided (max/min > 5×). Double-check column parsing (Score = column L).");
  } else {
    console.log("✓ Grand totals look like four numbers in the same ballpark.");
  }
  console.groupEnd();
  verifyRound(m);
  /* eslint-enable no-console */
}
let verificationLogged = false;

// =============================================================================
// Refresh / polling loop
// =============================================================================

function setSpinner(on) { $("#spinner").hidden = !on; }
function setError(msg) {
  const el = $("#error-banner");
  if (msg) { el.hidden = false; el.textContent = msg; }
  else { el.hidden = true; el.textContent = ""; }
}

async function refresh({ manual = false } = {}) {
  if (!manual && Date.now() < backoffUntil) return; // politely backing off
  setSpinner(true);
  try {
    const rows = await fetchRows();
    const newestTs = rows.length > 1
      ? Math.max(...rows.slice(1).map((r) => {
          const d = parseUKDate(r[COL.TIMESTAMP]); return d ? d.getTime() : 0;
        }))
      : 0;
    // The day is part of it: a planned night can open a new round with no new hands.
    const signature = `${rows.length}|${newestTs}|${new Date().toDateString()}`;

    consecutiveErrors = 0;
    backoffUntil = 0;
    setError(null);

    if (signature !== lastSignature || manual) {
      const model = buildModel(rows);
      attachTrophies(model);
      lastSignature = signature;
      const before = lastGoodModel;   // null on first load: nothing to celebrate yet
      lastGoodModel = model;
      const ncBefore = lastNightCheck;
      renderAll(model);
      showToast([...newIssueAlerts(before ? ncBefore : null, lastNightCheck), ...celebrate(before, model)].slice(0, 4));
      if (!verificationLogged) { logVerification(model); verificationLogged = true; }
    } else {
      // Data unchanged — just refresh the "updated" stamp. Tonight's check
      // still re-runs: a hand that was mid-entry a few minutes ago may now
      // count as finished (or the session may have aged out).
      $("#last-updated").textContent = "Updated " + new Date().toLocaleTimeString("en-GB");
      if (lastGoodModel) renderNightCheck(lastGoodModel);
    }
  } catch (err) {
    consecutiveErrors += 1;
    // Polite exponential backoff, capped at ~10 minutes.
    const backoffMs = Math.min(CONFIG.REFRESH_MS * Math.pow(2, consecutiveErrors), 10 * 60 * 1000);
    backoffUntil = Date.now() + backoffMs;
    const retryIn = Math.round(backoffMs / 1000);
    const note = lastGoodModel
      ? `Couldn't reach the sheet, retrying in ${retryIn}s… (showing last good data)`
      : `Couldn't load the sheet: ${err.message} Retrying in ${retryIn}s.`;
    setError(note);
    // Never leave the header reading "Loading…" once we know it isn't loading.
    if (!lastGoodModel) $("#last-updated").textContent = "No data yet";
    // eslint-disable-next-line no-console
    console.warn("[refresh]", err.message, "— next try in", retryIn, "s");
  } finally {
    setSpinner(false);
  }
  // After the scores, and not waited for: the answer log only feeds one trophy.
  loadAnswerLog();
}

function startPolling() {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = setInterval(() => refresh(), CONFIG.REFRESH_MS);
}

// =============================================================================
// Wire up the page
// =============================================================================
let toastTimer = null;
/** A short-lived banner for good news. Click it, or wait, and it goes away. */
function showToast(messages) {
  if (!messages.length) return;
  let el = $("#toast");
  if (!el) {
    el = document.createElement("div");
    el.id = "toast";
    el.className = "toast";
    el.setAttribute("role", "status");
    el.setAttribute("aria-live", "polite");
    el.addEventListener("click", () => { el.hidden = true; });
    document.body.appendChild(el);
  }
  el.innerHTML = messages.map((t) => `<p>${escapeHtml(t)}</p>`).join("");
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 14000);
}

/** Copy text to the clipboard; falls back to a hidden textarea where the async API is blocked. */
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (e) {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.cssText = "position:fixed;opacity:0";
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch (err) { ok = false; }
    ta.remove();
    return ok;
  }
}

function init() {
  // The site's own entry page once it is live; the Google Form until then
  // (with the new page offered as practice alongside it).
  const addLink = $("#add-hand-link");
  const entryLive = Boolean(CONFIG.SCORE_FORM && CONFIG.SCORE_FORM.LIVE);
  addLink.href = entryLive ? "enter.html" : CONFIG.FORM_URL;
  if (entryLive) addLink.removeAttribute("target");
  const tryIt = $("#try-entry-link");
  if (tryIt) tryIt.hidden = entryLive;
  renderRoundLabels();

  const toggle = $("#audit-toggle");
  if (toggle) toggle.addEventListener("click", () => {
    auditOpen = !auditOpen;
    if (lastGoodModel) renderAudit(lastGoodModel);
  });

  const recap = $("#copy-recap");
  if (recap) recap.addEventListener("click", async () => {
    if (!lastGoodModel) return;
    const url = location.origin + location.pathname;
    const ok = await copyText(buildRecap(lastGoodModel, url));
    recap.textContent = ok ? "✓ Copied — paste into WhatsApp" : "Couldn't copy";
    setTimeout(() => { recap.textContent = "📋 Copy recap"; }, 2500);
  });

  initCommentator({
    button: $("#state-of-play"),
    host: $("#commentator"),
    getModel: () => lastGoodModel,
  });

  // Sortable table headers.
  document.querySelectorAll("#standings-table th.sortable").forEach((th) => {
    th.addEventListener("click", () => {
      const key = th.dataset.sort;
      if (sortState.key === key) {
        sortState.dir = sortState.dir === "asc" ? "desc" : "asc";
      } else {
        sortState.key = key;
        // Default to descending for numeric columns, ascending for names/rank.
        sortState.dir = (key === "player" || key === "rank") ? "asc" : "desc";
      }
      if (lastGoodModel) renderTable(lastGoodModel);
    });
  });

  // Sortable headers for the round standings table.
  document.querySelectorAll("#standings-2026-table th.sortable").forEach((th) => {
    th.addEventListener("click", () => {
      const key = th.dataset.sort;
      if (sortRoundState.key === key) {
        sortRoundState.dir = sortRoundState.dir === "asc" ? "desc" : "asc";
      } else {
        sortRoundState.key = key;
        sortRoundState.dir = (key === "player" || key === "rank") ? "asc" : "desc";
      }
      if (lastGoodModel) renderRoundTable(lastGoodModel);
    });
  });

  // Click (or Enter/Space) a chart to magnify it, and again to put it back.
  Object.entries(ZOOMABLE).forEach(([key, z]) => {
    const box = $(z.box);
    if (!box) return;
    box.addEventListener("click", (e) => {
      if (clickedLegend(z.chart(), e)) return;
      toggleChartZoom(key);
    });
    box.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault(); // Space would otherwise scroll the page
      toggleChartZoom(key);
    });
  });

  // Escape closes whichever chart is magnified.
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    Object.keys(ZOOMABLE).forEach((key) => { if (chartZoom[key]) toggleChartZoom(key); });
  });

  // Manual refresh button.
  $("#refresh-now").addEventListener("click", () => refresh({ manual: true }));

  // First load + start polling.
  refresh({ manual: true }).then(startPolling);
}

// Only boot the UI in a browser. (In Node — e.g. tests — `document` is absent,
// so we skip init and just expose the pure functions below.)
if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
}

// Exported for unit testing (no effect in the browser). Re-exported from
// data.js, which is now the single source of truth for parsing/computing.
export { buildModel, parseUKDate } from "./data.js?v=20270101a";
