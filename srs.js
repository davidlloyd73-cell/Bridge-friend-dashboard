// =============================================================================
// srs.js — spaced repetition for the hub's bridge problems.
//
// Pure logic: no page code, no storage, no network. Everything here can be run
// in Node (scripts/test_srs.mjs).
//
// WHAT IS BEING LEARNT is a RULE: a problem's `card` string, such as
// "Card 9 · Overcalling suits (SQOT)". A review of a rule is a freshly dealt
// hand that tests it, not the same hand again.
//
// THE LOG IS THE ONLY SOURCE OF TRUTH. One row per answered problem:
//   { ts, player, rule, type, seed, correct, answer, secs }
// (ts = when it was answered, in milliseconds). A player's schedule is rebuilt
// from scratch by replaying their rows in time order, so two devices that have
// read the same log always agree.
// =============================================================================

// ---- Tune these -------------------------------------------------------------

/** The Leitner ladder: days until a rule comes back, by step. A right answer
 *  moves up one step, a wrong answer drops back to step 0 (same session). */
export const LADDER_DAYS = [0, 1, 3, 7, 16, 35, 90];

/** A rule counts as "learnt" from this step up (step 4 = the 16-day interval). */
export const LEARNT_STEP = 4;

/** At most this many never-seen rules are introduced to a player in one day. */
export const NEW_PER_DAY = 5;

/** After a wrong answer the rule returns after this many other problems. */
export const REQUEUE_GAP = [3, 5];

/** Share of card-play problems when there is a free choice (same as the
 *  PLAY_SHARE in bridge-puzzle.js: about seven bidding to three card play). */
export const PLAY_SHARE = 0.3;

/** A "day" starts at this hour, local time, so a problem answered at half past
 *  midnight still belongs to the evening before. */
export const DAY_STARTS_AT_HOUR = 4;

/** Problem numbers from here up were dealt for a chosen rule, and need their
 *  type key as well as the number to be dealt again (hub.html?p=N&t=type). */
export const TYPED_SEED_MIN = 1000000;
const TYPED_SEED_MAX = 9999999;

const DAY_MS = 86400000;
const MAX_STEP = LADDER_DAYS.length - 1;

// ---- Days -------------------------------------------------------------------

/** The local calendar day a moment falls in, as a whole number of days. */
export function dayOf(ts) {
  const d = new Date(ts - DAY_STARTS_AT_HOUR * 3600000);
  return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS);
}

/** "today", "tomorrow", or a short date, for a day number from dayOf(). */
export function dayLabel(day, today) {
  if (day <= today) return "today";
  if (day === today + 1) return "tomorrow";
  const d = new Date(day * DAY_MS);
  const wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getUTCDay()];
  const mo = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getUTCMonth()];
  return `${wd} ${d.getUTCDate()} ${mo}`;
}

// ---- Log rows ---------------------------------------------------------------

/** What makes a row the same row wherever it is read from. */
export const rowKey = (r) => `${r.player}|${r.ts}|${r.seed}`;

/** Tidy one row; null if it can't be used. */
export function cleanRow(r) {
  if (!r) return null;
  let ts = r.ts;
  if (typeof ts === "string") ts = /^\d+(\.\d+)?$/.test(ts.trim()) ? Number(ts) : Date.parse(ts);
  const player = String(r.player ?? "").trim();
  const rule = String(r.rule ?? "").trim();
  if (!Number.isFinite(ts) || ts <= 0 || !player || !rule) return null;
  const c = r.correct;
  const correct = c === true || /^(yes|y|true|1)$/i.test(String(c).trim());
  return {
    ts: Math.round(ts), player, rule,
    type: String(r.type ?? "").trim(),
    seed: Number(r.seed) || 0,
    correct,
    answer: String(r.answer ?? ""),
    secs: Number(r.secs) || 0,
  };
}

/** Several lists of rows into one: no duplicates, oldest first. */
export function mergeRows(...lists) {
  const seen = new Map();
  for (const list of lists) for (const raw of list || []) {
    const r = cleanRow(raw);
    if (r && !seen.has(rowKey(r))) seen.set(rowKey(r), r);
  }
  return [...seen.values()].sort((a, b) => a.ts - b.ts || (rowKey(a) < rowKey(b) ? -1 : 1));
}

/** The Form's response tab (a grid with a header row) into rows. Columns are
 *  found by their header, so reordering them in the sheet does no harm. */
export function parseSheetRows(values) {
  if (!Array.isArray(values) || values.length < 2) return [];
  const head = values[0].map((h) => String(h ?? "").trim().toLowerCase());
  const col = (...names) => { for (const n of names) { const i = head.indexOf(n); if (i >= 0) return i; } return -1; };
  const c = {
    player: col("player"), ts: col("answered at", "answered"), rule: col("rule"), type: col("type"),
    seed: col("seed"), correct: col("correct"), answer: col("answer"), secs: col("seconds", "secs"),
  };
  if (c.player < 0 || c.ts < 0 || c.rule < 0) return [];
  const out = [];
  for (const v of values.slice(1)) {
    const r = cleanRow({
      player: v[c.player], ts: v[c.ts], rule: v[c.rule], type: v[c.type], seed: v[c.seed],
      correct: v[c.correct], answer: v[c.answer], secs: v[c.secs],
    });
    if (r) out.push(r);
  }
  return out;
}

// ---- Replaying a player's log -----------------------------------------------

/**
 * Rebuild one player's schedule from the log.
 * Returns { rules: Map(rule → state), lastWrong, seedCount, answered, right }.
 * A rule's state: { rule, step, dueDay, right, tried, firstDay, lastTs }.
 *
 * Right answer when the rule is due: up one step, due again after that step's
 * interval. Right answer BEFORE it is due (a stray ?p= link, or extra practice):
 * counted, but the step and the due date stay put, so a rule can't be rushed up
 * the ladder in one sitting. Wrong answer, whenever: back to step 0, due now.
 */
export function replay(rows, player) {
  const mine = rows.filter((r) => r.player === player).sort((a, b) => a.ts - b.ts);
  const rules = new Map();
  const seedCount = new Map();
  let lastWrong = null, right = 0;
  for (const r of mine) {
    const day = dayOf(r.ts);
    let st = rules.get(r.rule);
    if (!st) { st = { rule: r.rule, step: 0, dueDay: day, right: 0, tried: 0, firstDay: day, lastTs: r.ts }; rules.set(r.rule, st); }
    st.tried += 1;
    st.lastTs = r.ts;
    if (r.correct) {
      st.right += 1; right += 1;
      if (st.dueDay <= day) {
        st.step = Math.min(st.step + 1, MAX_STEP);
        st.dueDay = day + LADDER_DAYS[st.step];
      }
    } else {
      st.step = 0;
      st.dueDay = day;
      lastWrong = { seed: r.seed, type: r.type, rule: r.rule, ts: r.ts };
    }
    const sk = `${r.seed}|${r.type}`;
    seedCount.set(sk, (seedCount.get(sk) || 0) + 1);
  }
  return { rules, lastWrong, seedCount, answered: mine.length, right };
}

/** The three numbers shown above the problem. */
export function summary(hist, today, ruleMap) {
  let due = 0, learnt = 0, newToday = 0;
  for (const st of hist.rules.values()) {
    if (st.dueDay <= today) due += 1;
    if (st.step >= LEARNT_STEP) learnt += 1;
    if (st.firstDay === today) newToday += 1;
  }
  const unseen = Object.keys(ruleMap).filter((r) => !hist.rules.has(r)).length;
  return { due, learnt, newToday, unseen, newLeft: Math.min(unseen, Math.max(0, NEW_PER_DAY - newToday)) };
}

const rate = (st) => (st.tried ? st.right / st.tried : 0);

/** "My progress": every rule this player has met, weakest first. */
export function progressList(hist) {
  return [...hist.rules.values()].sort((a, b) => rate(a) - rate(b) || a.step - b.step || a.dueDay - b.dueDay || (a.rule < b.rule ? -1 : 1));
}

/** The group table: one line per player. */
export function groupTable(rows, players) {
  return players.map((player) => {
    const h = replay(rows, player);
    const tried = [...h.rules.values()].filter((st) => st.tried >= 2);
    const weakest = tried.sort((a, b) => rate(a) - rate(b) || b.tried - a.tried)[0];
    return {
      player, answered: h.answered, right: h.right,
      learnt: [...h.rules.values()].filter((st) => st.step >= LEARNT_STEP).length,
      weakest: weakest && rate(weakest) < 1 ? weakest.rule : null,
    };
  });
}

// ---- One sitting ------------------------------------------------------------

/** What the page remembers between problems until it is closed. */
export function newSession() { return { n: 0, requeue: [], recent: [] }; }

/** Tell the session a problem was answered. A wrong answer books the rule to
 *  come back after 3 to 5 other problems. */
export function noteAnswer(session, rule, correct, rand = Math.random) {
  session.n += 1;
  session.recent.push(rule);
  if (session.recent.length > 6) session.recent.shift();
  session.requeue = session.requeue.filter((q) => q.rule !== rule);
  if (!correct) {
    const [lo, hi] = REQUEUE_GAP;
    session.requeue.push({ rule, at: session.n + lo + Math.floor(rand() * (hi - lo + 1)) });
  }
}

// ---- Choosing the next problem ----------------------------------------------

function weighted(items, weightOf, rand) {
  const total = items.reduce((n, it) => n + weightOf(it), 0);
  let x = rand() * total;
  for (const it of items) { x -= weightOf(it); if (x <= 0) return it; }
  return items[items.length - 1];
}

/**
 * Decide what to deal next. In order:
 *   again    a rule answered wrongly earlier this sitting, once its gap is up
 *   due      a rule due or overdue, most overdue first
 *   replay   the exact hand the player last got wrong, once, on a later day
 *   new      a rule this player has never met (at most NEW_PER_DAY a day)
 *   practice nothing is due: the rule with the lowest success rate
 *   random   nothing to go on at all
 * Returns { reason, rule } or, for a replay, { reason, rule, seed, type }.
 */
export function pickNext({ hist, today, session, ruleMap, rand = Math.random }) {
  const known = (rule) => !!ruleMap[rule];
  const last = session.recent[session.recent.length - 1];
  const waiting = new Set(session.requeue.filter((q) => q.at > session.n).map((q) => q.rule));

  // again
  const ready = session.requeue
    .filter((q) => q.at <= session.n && known(q.rule) && hist.rules.get(q.rule)?.step === 0)
    .sort((a, b) => a.at - b.at)[0];
  if (ready) return { reason: "again", rule: ready.rule };

  // due
  let due = [...hist.rules.values()].filter((st) => st.dueDay <= today && known(st.rule) && !waiting.has(st.rule));
  if (due.length > 1) due = due.filter((st) => st.rule !== last);
  if (due.length) {
    const tie = new Map(due.map((st) => [st.rule, rand()]));
    due.sort((a, b) => a.dueDay - b.dueDay || a.step - b.step || tie.get(a.rule) - tie.get(b.rule));
    return { reason: "due", rule: due[0].rule };
  }

  // replay
  const lw = hist.lastWrong;
  if (lw && lw.seed && dayOf(lw.ts) < today && hist.seedCount.get(`${lw.seed}|${lw.type}`) === 1) {
    return { reason: "replay", rule: lw.rule, seed: lw.seed, type: lw.type };
  }

  const wantKind = rand() < PLAY_SHARE ? "play" : "bid";
  const ofKind = (list, kindOf) => { const k = list.filter((x) => kindOf(x) === wantKind); return k.length ? k : list; };

  // new
  const newToday = [...hist.rules.values()].filter((st) => st.firstDay === today).length;
  if (newToday < NEW_PER_DAY) {
    const unseen = Object.keys(ruleMap).filter((r) => !hist.rules.has(r));
    if (unseen.length) {
      const pool = ofKind(unseen, (r) => ruleMap[r].kind);
      return { reason: "new", rule: weighted(pool, (r) => ruleMap[r].w || 1, rand) };
    }
  }

  // practice
  let pool = [...hist.rules.values()].filter((st) => known(st.rule) && !waiting.has(st.rule));
  const fresh = pool.filter((st) => !session.recent.slice(-3).includes(st.rule));
  if (fresh.length) pool = fresh;
  if (pool.length) {
    pool = ofKind(pool, (st) => ruleMap[st.rule].kind);
    const tie = new Map(pool.map((st) => [st.rule, rand()]));
    pool.sort((a, b) => rate(a) - rate(b) || a.tried - b.tried || tie.get(a.rule) - tie.get(b.rule));
    return { reason: "practice", rule: pool[0].rule };
  }
  return { reason: "random", rule: null };
}

/** One line for under the explanation: when this rule comes back. */
export function comeBackText(before, after, correct, today) {
  if (!correct) return "You'll see this rule again in a few problems.";
  if (before && before.dueDay > today && before.tried > 0) {
    return `Extra practice: this rule wasn't due yet, so it stays where it was and comes back ${dayLabel(after.dueDay, today)}.`;
  }
  const days = after.dueDay - today;
  if (days <= 1) return "You'll see this rule again tomorrow.";
  return `You'll see this rule again in ${days} days.`;
}

// ---- From a rule to a hand --------------------------------------------------

/**
 * Which problem types test which rule, found by dealing a fixed set of
 * problems of every type (the same on every device, so everyone's map agrees).
 * Returns { rule: { kind, w, types: { key: count }, eg: { key: seed } } }.
 */
export function buildRuleMap(makeProblem, TYPES, perType = 250) {
  const map = {};
  TYPES.forEach((t, ti) => {
    for (let i = 0; i < perType; i++) {
      const seed = 5000000 + ti * 10000 + i;
      const p = makeProblem(seed, t.key);
      if (!p || !p.card) continue;
      const m = map[p.card] || (map[p.card] = { kind: t.kind, w: 0, types: {}, eg: {} });
      m.types[t.key] = (m.types[t.key] || 0) + 1;
      if (!(t.key in m.eg)) m.eg[t.key] = seed;
      m.w += t.w / perType;
    }
  });
  return map;
}

/**
 * Deal a fresh hand that tests `rule`: new problem numbers of a type that tests
 * it, until the hand's rule matches. Falls back to the sample hand found when
 * the map was built, so a known rule can always be dealt.
 */
export function dealForRule(rule, ruleMap, makeProblem, rand = Math.random) {
  const m = ruleMap[rule];
  if (!m) return null;
  const all = Object.entries(m.types);
  const most = Math.max(...all.map(([, n]) => n));
  // Don't go looking in a type that only rarely produces this rule if another
  // type produces it readily.
  const good = all.filter(([, n]) => n >= most / 10);
  const [type] = weighted(good, ([, n]) => n, rand);
  for (let i = 0; i < 4000; i++) {
    const seed = TYPED_SEED_MIN + Math.floor(rand() * (TYPED_SEED_MAX - TYPED_SEED_MIN + 1));
    const p = makeProblem(seed, type);
    if (p && p.card === rule) return p;
  }
  return makeProblem(m.eg[type], type);
}

/** Deal problem number `seed` again. Numbers from TYPED_SEED_MIN up need the
 *  type they were dealt as; plain numbers are dealt exactly as they always were. */
export function dealByNumber(seed, type, makeProblem, TYPES) {
  if (seed >= TYPED_SEED_MIN && type && TYPES.some((t) => t.key === type)) return makeProblem(seed, type);
  return makeProblem(seed);
}
