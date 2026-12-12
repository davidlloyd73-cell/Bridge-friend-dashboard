// shares-turn.js — when the hub's "Shares to think about" window moves on early.
//
// share.json (from scripts/fetch_shares.py) holds the pair on show, the pair
// that comes next, and the newest bridge night the robot knew about when it last
// ran. The robot only runs every three hours, so the page checks the scores
// sheet itself: if a newer night of bridge has started, it shows the next pair
// straight away and the robot catches up later. Pure logic, no page code.

/** A form timestamp ("05/12/2026 23:16:06") → its bridge night, "2026-12-05".
 *  Play after midnight (before nightEndsAt o'clock) counts as the night before. */
export function sessionDay(stamp, nightEndsAt = 0) {
  const m = /^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2}):(\d{2})$/.exec(String(stamp ?? "").trim());
  if (!m) return null;
  const t = new Date(Date.UTC(+m[3], +m[2] - 1, +m[1], +m[4] - nightEndsAt, +m[5], +m[6]));
  return Number.isNaN(t.getTime()) ? null : t.toISOString().slice(0, 10);
}

/** The newest bridge night among a column of timestamps, or null. */
export function latestSession(stamps, nightEndsAt = 0) {
  let best = null;
  for (const s of stamps || []) {
    const d = sessionDay(s, nightEndsAt);
    if (d && (!best || d > best)) best = d;
  }
  return best;
}

/** share.json as it should be shown, given the newest bridge night in the sheet.
 *  Unchanged unless that night is newer than the one share.json knows and a next
 *  pair is waiting; then next becomes the pair on show and today's pair joins
 *  the earlier ones. Never changes its argument. */
export function onShow(data, latest, keepPast = 6) {
  if (!data || !latest || !data.session || !(latest > data.session)) return data;
  if (!data.next || !data.next.length) return data;
  const gone = (data.picks || [])
    .filter((p) => p.picked_price && p.price != null)
    .map((p) => ({
      market: p.market, symbol: p.symbol, name: p.name, shown: p.shown || data.week || "",
      currency: p.currency || "", picked_price: p.picked_price, price: p.price,
      change: Math.round((p.price / p.picked_price - 1) * 1000) / 10,
    }));
  return {
    ...data,
    session: latest,
    picks: data.next.map((p) => ({ ...p, picked_price: p.price, shown: latest })),
    next: [],
    past: gone.concat(data.past || []).slice(0, keepPast),
  };
}

/** Ask the scores sheet for its timestamps column and return the newest bridge
 *  night, or null if the sheet can't be read in time. */
export async function fetchLatestSession(config, timeoutMs = 8000) {
  const tab = String(config.RANGE).split("!")[0].replace(/^'|'$/g, "");
  const url = "https://sheets.googleapis.com/v4/spreadsheets/" + config.SHEET_ID + "/values/" +
    encodeURIComponent("'" + tab + "'!A:A") + "?key=" + config.API_KEY + "&majorDimension=COLUMNS";
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), timeoutMs);
  try {
    const r = await fetch(url, { signal: stop.signal });
    if (!r.ok) return null;
    const d = await r.json();
    return latestSession((d.values || [])[0], Number(config.SESSION?.NIGHT_ENDS_AT_HOUR) || 0);
  } catch (e) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
