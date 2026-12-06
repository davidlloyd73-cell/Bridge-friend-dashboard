// =============================================================================
// puzzle-log.js — where the bridge problems' answers are kept.
//
// Every answered problem is one row (see srs.js). Rows are:
//   • WRITTEN by posting to a Google Form (CONFIG.PUZZLE_LOG), the same trick
//     the scores use: the Form drops each one into a tab of the spreadsheet;
//   • READ back from that tab through the Sheets API key.
//
// A browser can't be told whether a post to a Google Form arrived. So every row
// goes into a queue on this device FIRST, and leaves the queue only once it has
// been seen in a later read of the sheet. Until then it is posted again now and
// then; the sheet may collect the odd duplicate, which reading ignores.
//
// Nothing here ever makes a problem wait for the network: the page works from
// the queue plus the last copy of the sheet it managed to read.
//
// Until PUZZLE_LOG is filled in, the queue simply is the log (this device only).
//
// Storage and fetch are passed in, so this runs in Node for the tests.
// =============================================================================

import { mergeRows, parseSheetRows, rowKey, cleanRow } from "./srs.js?v=20261206d";

const K_QUEUE = "bridgePuzzleQueue";
const K_CACHE = "bridgePuzzleLogCache";
const FIELDS = ["player", "at", "rule", "type", "seed", "correct", "answer", "secs"];

/** Is the shared log set up? Needs the Form id, all eight entry ids and the tab. */
export function isConfigured(cfg) {
  const L = cfg && cfg.PUZZLE_LOG;
  return !!(L && L.FORM_ID && L.RANGE && L.ENTRY && FIELDS.every((f) => /^entry\.\d+$/.test(L.ENTRY[f] || "")));
}

/** Read the Form's response tab once. Throws if it can't be read. */
async function fetchSheetRows(config, fetchFn, timeoutMs) {
  const range = encodeURIComponent(config.PUZZLE_LOG.RANGE);
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${config.SHEET_ID}/values/${range}` +
    `?key=${config.API_KEY}&majorDimension=ROWS&valueRenderOption=UNFORMATTED_VALUE`;
  const ctl = typeof AbortController === "function" ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), timeoutMs) : null;
  try {
    const res = await fetchFn(url, { cache: "no-store", signal: ctl ? ctl.signal : undefined });
    if (!res.ok) throw new Error(`Sheets API ${res.status}`);
    const data = await res.json();
    return parseSheetRows(Array.isArray(data.values) ? data.values : []);
  } finally { if (timer) clearTimeout(timer); }
}

/**
 * A look at the shared log for pages that only read it (the scoreboard's
 * Teacher's Pet trophy). Resolves to the rows, oldest first, or to null when
 * the log isn't set up or can't be read. Never throws, never posts, and never
 * touches this device's queue, so it can't disturb the hub's own copy.
 */
export async function readLogRows({ config, fetchFn, timeoutMs = 15000 }) {
  if (!isConfigured(config)) return null;
  try { return mergeRows(await fetchSheetRows(config, fetchFn, timeoutMs)); }
  catch { return null; }
}

export function createLog({ config, storage, fetchFn, now = () => Date.now(), retryMs = 30000, timeoutMs = 15000 }) {
  const shared = isConfigured(config);
  const L = (config && config.PUZZLE_LOG) || {};

  const read = (key) => { try { return JSON.parse(storage.getItem(key)) || []; } catch { return []; } };
  const write = (key, val) => { try { storage.setItem(key, JSON.stringify(val)); return true; } catch { return false; } };

  // The queue holds { row, tried (ms of the last post, 0 = never) }.
  let queue = read(K_QUEUE).filter((q) => q && cleanRow(q.row));
  let cache = mergeRows(read(K_CACHE));
  let lastRead = 0, lastError = "", saved = true;
  const save = () => { saved = write(K_QUEUE, queue) && saved; };

  function post(item) {
    item.tried = now();
    const r = item.row, E = L.ENTRY;
    const body = new URLSearchParams();
    body.set(E.player, r.player);
    body.set(E.at, String(r.ts));
    body.set(E.rule, r.rule);
    body.set(E.type, r.type);
    body.set(E.seed, String(r.seed));
    body.set(E.correct, r.correct ? "Yes" : "No");
    body.set(E.answer, r.answer);
    body.set(E.secs, String(r.secs));
    // no-cors: the reply is unreadable by design, so success is only ever
    // established by reading the row back.
    return Promise.resolve()
      .then(() => fetchFn(`https://docs.google.com/forms/d/e/${L.FORM_ID}/formResponse`, { method: "POST", mode: "no-cors", body }))
      .catch(() => { /* offline: it stays queued */ });
  }

  const readSheet = () => fetchSheetRows(config, fetchFn, timeoutMs);

  return {
    shared,
    /** Every row known to this device, oldest first. */
    rows: () => mergeRows(cache, queue.map((q) => q.row)),
    /** Rows not yet seen in the sheet (in local-only mode: all of them). */
    pending: () => queue.length,
    status: () => ({ shared, pending: queue.length, lastRead, error: lastError, saved }),

    /** Record an answer. Returns straight away; the post happens behind it. */
    add(raw) {
      const row = cleanRow(raw);
      if (!row) return null;
      const item = { row, tried: 0 };
      queue.push(item);
      save();
      if (shared) post(item).then(save);
      return row;
    },

    /**
     * Read the sheet, drop queued rows that have arrived, post the rest again.
     * Resolves true if the rows this device knows about changed. Never throws.
     */
    async sync() {
      if (!shared) return false;
      let sheet;
      try { sheet = await readSheet(); lastError = ""; lastRead = now(); }
      catch (err) { lastError = String((err && err.message) || err); sheet = null; }
      let changed = false;
      if (sheet) {
        const before = cache.length;
        // Keep rows the sheet no longer shows only if they are still queued;
        // the sheet is the truth for everything else.
        cache = mergeRows(sheet);
        const have = new Set(cache.map(rowKey));
        const left = queue.filter((q) => !have.has(rowKey(q.row)));
        changed = cache.length !== before || left.length !== queue.length;
        queue = left;
        write(K_CACHE, cache);
      }
      // A few at a time, so a long local history doesn't go up in one burst.
      const due = queue.filter((q) => now() - (q.tried || 0) >= retryMs).slice(0, 20);
      await Promise.all(due.map(post));
      save();
      return changed;
    },
  };
}
