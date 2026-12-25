// =============================================================================
// review.js — draws the Year in review (review.html). All the sums are in
// year.js. It reads the live sheet once when opened, so if we play again before
// the year is out it is up to date next time somebody looks.
// =============================================================================

import { COLORS, fetchRows, escapeHtml, fmtNum } from "./data.js?v=20261225a";
import { buildYear, yearText, contractText, dayText, andList, champions } from "./year.js?v=20261225a";

const YEAR = 2026; // next December: change this, and the "2026" in review.html and index.html

const $ = (s) => document.querySelector(s);
const deck = $("#deck"), nav = $("#nav"), status = $("#status");
const name = (p) => `<b style="color:${COLORS[p] || COLORS.Unknown}">${escapeHtml(p)}</b>`;
const names = (l) => andList(l.map(name));
const big = (n) => `<p class="big mono">${n}</p>`;
const slide = (icon, title, body, cls = "") => ({ icon, title, body, cls });

function handLine(h, what) {
  const partner = h.partner ? ` with ${name(h.partner)}` : "";
  return `<li>${name(h.declarer)}${partner}: <b>${escapeHtml(contractText(h))}</b>, ${what(h)} <span class="when">${dayText(h.date)}</span></li>`;
}
const cards = (y, set) => `<ul class="awards">${y.standings.map(({ p }) => `
  <li style="--pc:${COLORS[p]}"><span class="ic" aria-hidden="true">${set[p].icon}</span>
    <div>${name(p)}<strong>${escapeHtml(set[p].title)}</strong><span>${escapeHtml(set[p].text)}</span></div></li>`).join("")}</ul>`;

function slides(y) {
  const out = [], champs = champions(y), [first, second] = y.standings;
  const soFar = y.over ? "" : `<p class="note">Scores up to ${dayText(y.lastPlayed)}. If we play again before New Year, this updates itself.</p>`;

  out.push(slide("🎉", `Our ${y.year} in bridge`, `
    <dl class="counts"><div><dt>nights</dt><dd class="mono">${y.nights}</dd></div>
      <div><dt>hands</dt><dd class="mono">${fmtNum(y.hands)}</dd></div>
      <div><dt>points between us</dt><dd class="mono">${fmtNum(y.points)}</dd></div></dl>
    <p>Four friends, one owl, and quite a few contracts that looked better in the bidding.</p>${soFar}`, "cover"));

  const won = y.rounds.map((r) => `${names(r.winners)} also won ${escapeHtml(r.label)}.`).join(" ");
  out.push(slide("🏆", y.over ? "Champion of the year" : "Leading the year", `
    <p class="hero">${names(champs)}</p>
    ${champs.length === 1 ? `<p>${fmtNum(first.total - second.total)} points clear of ${name(second.p)}. ${won}</p>` : `<p>Level on points. ${won}</p>`}
    <ol class="board">${y.standings.map((s) => `<li>${name(s.p)}<span class="mono">${fmtNum(s.total)}</span>
      <small>${s.nights} night${s.nights === 1 ? "" : "s"} won</small></li>`).join("")}</ol>
    <p class="note">${y.leadChanges ? `The lead changed hands ${y.leadChanges} time${y.leadChanges === 1 ? "" : "s"}; ${escapeHtml(y.leader)} has been in front since ${dayText(y.leadSince)}.` : `${escapeHtml(y.leader || "")} led from start to finish.`}</p>`));

  out.push(slide("🗓️", "Month by month", `<p>Whoever scored most that month.</p>
    <ol class="months">${y.months.map((x) => {
      const mon = new Date(y.year, x.month, 1).toLocaleDateString("en-GB", { month: "short" });
      return `<li style="--pc:${x.who.length === 1 ? COLORS[x.who[0]] : "var(--line)"}"><small>${mon}</small>${
        x.who.length ? `${names(x.who)}<span class="mono">${fmtNum(x.total)}</span>` : `<span class="note">no bridge</span>`}</li>`;
    }).join("")}</ol>`));

  if (y.pairs.length > 1) {
    const [top] = y.pairs, last = y.pairs[y.pairs.length - 1];
    out.push(slide("🤝", "Best partnership", `
      <p class="hero">${name(top.a)} &amp; ${name(top.b)}</p>
      <p>${top.perHand} points a hand together. ${name(last.a)} and ${name(last.b)} have the most room to grow.</p>
      <table class="pairs"><thead><tr><th>Pair</th><th>Points<br>a hand</th><th>Hands<br>won</th></tr></thead><tbody>
      ${y.pairs.map((q) => `<tr><td>${name(q.a)} &amp; ${name(q.b)}</td><td class="num">${q.perHand}</td><td class="num">${q.winPct}%</td></tr>`).join("")}</tbody></table>`));
  }
  if (y.triumph) {
    out.push(slide("💥", "Biggest hand", `${big(fmtNum(y.triumph.score))}
      <ul class="hands">${y.triumph.hands.map((h) => handLine(h, (x) => (x.resultDiff ? `made with ${x.resultDiff} to spare` : "made exactly"))).join("")}</ul>
      ${y.strongest ? `<p>The strongest hand anyone was dealt was ${name(y.strongest.p)}&rsquo;s ${y.strongest.hcp} points.</p>` : ""}`));
  }
  if (y.disaster) {
    out.push(slide("🙈", "Let us never speak of it again", `${big(fmtNum(y.disaster.score))}
      <p>points handed to the other side in one go.</p>
      <ul class="hands">${y.disaster.hands.map((h) => handLine(h, (x) => `${-x.resultDiff} down`)).join("")}</ul>`));
  }
  if (y.bestNight && y.worstNight) {
    out.push(slide("🌗", "Best night, worst night", `<div class="duo">
      <div><small>Best</small>${name(y.bestNight.p)}${big(fmtNum(y.bestNight.score))}<small>${dayText(y.bestNight.date)}</small></div>
      <div><small>Worst</small>${name(y.worstNight.p)}${big(fmtNum(y.worstNight.score))}<small>${dayText(y.worstNight.date)}</small></div></div>
      ${y.margin ? `<p>Biggest win: ${name(y.margin.p)}, ${fmtNum(y.margin.by)} ahead of ${name(y.margin.second)} on ${dayText(y.margin.date)}.</p>` : ""}`));
  }
  out.push(slide("🎢", "Hot and cold", `<ul class="facts">
    ${y.nightStreak ? `<li><b class="mono">${y.nightStreak.n}</b><span>nights won in a row by ${name(y.nightStreak.p)}</span></li>` : ""}
    <li><b class="mono">${y.madeStreak.n}</b><span>contracts made in a row by ${name(y.madeStreak.p)}</span></li>
    <li><b class="mono">${y.drought.n}</b><span>hands in a row without a single point: ${names(y.drought.who)}</span></li></ul>`));

  if (y.slams.twelve) {
    out.push(slide("🚀", "The slams that got away", `<p>We took twelve tricks or more on</p>${big(y.slams.twelve)}
      <p>hands, and had bid the slam on <b>${y.slams.twelveBid}</b> of them.</p>
      <p>In all we bid ${y.slams.bid} slams and made ${y.slams.made}. Some of the others were lucky, but not all.</p>`));
  }
  out.push(slide("🎖️", "The awards", cards(y, y.awards)));
  out.push(slide("📝", `Resolutions for ${y.year + 1}`, cards(y, y.resolutions)));
  out.push(slide("🥂", `Here's to ${y.year + 1}`, `<p class="hero">Happy New Year!</p>
    <p>Thank you for ${fmtNum(y.hands)} hands of bridge. Same table, same owl, next year.</p>
    <p><button class="btn primary" id="copy">📋 Copy for WhatsApp</button></p>
    <p><button class="btn" id="again">↺ From the start</button> <a class="btn" href="index.html">Back to the scores</a></p>`, "cover"));
  return out;
}

// ---- Moving between slides: swipe (the deck scrolls sideways), buttons, arrow keys ----
let at = 0, count = 0;
const calm = matchMedia("(prefers-reduced-motion: reduce)");
function mark(i) {
  at = i;
  $("#where").textContent = `${i + 1} of ${count}`;
  $("#prev").disabled = i === 0;
  $("#next").disabled = i === count - 1;
  // Slides off to the side shouldn't catch the Tab key or a screen reader.
  [...deck.children].forEach((el, n) => { el.inert = n !== i; });
}
function go(i) {
  const n = Math.max(0, Math.min(count - 1, i));
  mark(n);
  deck.scrollTo({ left: deck.children[n].offsetLeft - deck.children[0].offsetLeft, behavior: calm.matches ? "auto" : "smooth" });
  window.scrollTo({ top: 0 });
}
$("#prev").addEventListener("click", () => go(at - 1));
$("#next").addEventListener("click", () => go(at + 1));
document.addEventListener("keydown", (e) => {
  if (!count || e.altKey || e.ctrlKey || e.metaKey) return;
  if (e.key === "ArrowRight") { e.preventDefault(); go(at + 1); }
  if (e.key === "ArrowLeft") { e.preventDefault(); go(at - 1); }
});
let settle = null;
deck.addEventListener("scroll", () => {
  clearTimeout(settle);
  settle = setTimeout(() => {
    if (!count) return;
    const step = count > 1 ? deck.children[1].offsetLeft - deck.children[0].offsetLeft : 1;
    const i = Math.max(0, Math.min(count - 1, Math.round(deck.scrollLeft / step)));
    if (i !== at) mark(i);
  }, 120);
});

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch (e) {
    const ta = document.createElement("textarea");
    ta.value = text; ta.style.cssText = "position:fixed;opacity:0";
    document.body.appendChild(ta); ta.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch (err) { ok = false; }
    ta.remove();
    return ok;
  }
}

async function load() {
  status.hidden = false;
  status.textContent = "Adding up the year…";
  try {
    const y = buildYear(await fetchRows(), YEAR);
    if (!y) { status.textContent = `No hands logged in ${YEAR} yet.`; return; }
    const list = slides(y);
    deck.innerHTML = list.map((s, i) => `<section class="panel slide ${s.cls}" aria-label="${i + 1} of ${list.length}">
      <div class="icon" aria-hidden="true">${s.icon}</div><h2>${escapeHtml(s.title)}</h2>${s.body}</section>`).join("");
    count = list.length;
    status.hidden = true; deck.hidden = false; nav.hidden = false;
    mark(0);
    $("#again").addEventListener("click", () => go(0));
    $("#copy").addEventListener("click", async (e) => {
      const b = e.currentTarget, ok = await copyText(yearText(y, location.origin + location.pathname));
      b.textContent = ok ? "✓ Copied. Now paste into WhatsApp" : "Couldn't copy";
      setTimeout(() => { b.textContent = "📋 Copy for WhatsApp"; }, 2500);
    });
  } catch (err) {
    console.error("[review]", err);
    status.innerHTML = `Couldn't reach the scores just now. <button class="btn" id="retry">Try again</button>`;
    $("#retry").addEventListener("click", load);
  }
}
load();
