// =============================================================================
// config.js  —  EDIT THIS FILE (it's the only one you normally need to touch)
// =============================================================================
//
// 1) PASTE YOUR GOOGLE SHEETS API KEY BELOW (replace PASTE_YOUR_API_KEY_HERE).
//
//    How to get one (full step-by-step is in README.md):
//      • https://console.cloud.google.com/  → create a project
//      • APIs & Services → Library → "Google Sheets API" → Enable
//      • APIs & Services → Credentials → Create credentials → API key
//      • Copy the key and paste it between the quotes below.
//
// 2) SECURITY REMINDER (please do this):
//    A Sheets API key in a static website IS VISIBLE to anyone who visits the
//    page. That is ACCEPTABLE here because the sheet only holds non-sensitive
//    bridge scores. To limit abuse of the key anyway:
//      • In Google Cloud → Credentials → "Edit API key":
//          - Under "API restrictions": restrict the key to **Google Sheets API** only.
//          - (Optional) Under "Application restrictions" → "HTTP referrers",
//            add your GitHub Pages domain so only your site can use the key, e.g.
//                https://davidlloyd73-cell.github.io/*
//
// 3) MAKE THE SHEET READABLE BY THE KEY:
//    An API key can only read sheets shared as "Anyone with the link → Viewer".
//    In the Sheet: Share → General access → "Anyone with the link" → Viewer.
//
// =============================================================================

export const CONFIG = {
  // The Google Sheet that is fed by the Google Form (4 submissions per hand).
  SHEET_ID: "1QdWqUcw3ykjQVaY7kCdEtVthWS5ACqNi3TuXTMRpm5w",

  // <-- YOUR API KEY (restrict it to the Google Sheets API in Google Cloud):
  API_KEY: "AIzaSyDg1fLon3J9D7eStEx4Bz0nCQvENN-QCR8",

  // The raw form-data tab and the columns to read. Do NOT point this at a
  // pivot/dashboard tab — those can be restructured. A:L is the raw form data.
  // The tab is named "Form responses 1" (note: it must be URL-encoded when
  // building the request; app.js handles that for you).
  RANGE: "Form responses 1!A:L",

  // How often (milliseconds) to re-check the sheet for new hands. 60000 = 60s.
  REFRESH_MS: 60000,

  // Give up on a request after this long (milliseconds) and report it.
  //
  // A stalled request is NOT an error: fetch() simply never settles, so without
  // this the page waits forever showing "Loading…" and looks like it has
  // crashed. Google can leave a spreadsheet unresponsive for minutes at a time
  // (heavy edits, a big paste, or a blip at their end) while the rest of the
  // Sheets API answers normally. Capping the wait turns that into a visible
  // "couldn't reach the sheet, retrying" with the usual backoff behind it.
  // A healthy read of the full sheet takes well under a second.
  FETCH_TIMEOUT_MS: 15000,

  // Footer "Add a hand" button links here.
  FORM_URL: "https://forms.gle/CbhLPMDwWYKDZpAr8",

  // The four fixed players. Anything else is bucketed into "Unknown".
  PLAYERS: ["David", "Vivienne", "Hamish", "Caroline"],

  // ---------------------------------------------------------------------------
  // THE CURRENT ROUND (the "Race to 50,000").
  //
  // Everything round-scoped — the standings cards/table, the round chart and the
  // whole race page — is derived from these three values. Nothing anywhere is
  // tied to a calendar year, so starting a fresh round is a one-line edit here:
  //   • LABEL  — shown in headings, column headers and footnotes ("Round 3").
  //   • START  — dd/mm/yyyy, INCLUSIVE. The first session of the round; sessions
  //              dated on or after this day count, everything earlier does not.
  //   • TARGET — points needed to win the round.
  // The all-time totals and the all-time chart are unaffected by this block.
  //
  // THE NEXT ROUND STARTS BY ITSELF. House rules: the first player to reach
  // TARGET wins, the round runs to the end of that night, and the next round
  // ("Round 3", same TARGET) starts with the next night that has hands. So you
  // don't need to edit this block between rounds. It only says where the
  // counting starts; later rounds follow from the scores. Set AUTO_NEXT to
  // false to stop that and change rounds by hand here instead.
  // ---------------------------------------------------------------------------
  ROUND: {
    LABEL: "Round 2",
    START: "10/07/2026",
    TARGET: 50000,
    AUTO_NEXT: true,
  },

  // ---------------------------------------------------------------------------
  // WHEN ONE SESSION ENDS AND THE NEXT BEGINS.
  //
  // A session is a night of bridge, not a calendar day. Play that carries on
  // past midnight is still the same night, but the form's date rolls over — so
  // without this the evening would be split into two sessions on the dashboard,
  // and at 00:01 "This session" would reset to a single hand.
  //
  // NIGHT_ENDS_AT_HOUR is the hour (0-23, local time) at which a new session
  // day starts. At 5, a hand logged at 01:30 on Sunday belongs to Saturday
  // night's session; one logged at 05:30 starts Sunday's own session. Set it to
  // 0 to go back to plain calendar days.
  //
  // Only the clock decides this, never the form's date box: a hand is moved
  // back a day only when its submission time says it was played in the small
  // hours AND the evening before actually has hands to join. Entering a hand
  // the next afternoon still files it under the date you typed.
  // ---------------------------------------------------------------------------
  //
  // NEXT_SESSION (optional) is the date of the next night we plan to play,
  // dd/mm/yyyy. The "on pace to finish" guess uses it instead of assuming the
  // usual gap between sessions, and if the round has been won the next round
  // opens at 0 on that day, before the first hand is in. Leave it as "" when the date isn't known. An
  // old date does no harm: once that day has passed, or we have played on or
  // after it, it is ignored.
  SESSION: {
    NIGHT_ENDS_AT_HOUR: 5,
    NEXT_SESSION: "28/12/2026",
  },

  // ---------------------------------------------------------------------------
  // THE BRIDGE PROBLEMS' ANSWER LOG (spaced repetition on the hub page).
  //
  // Every answered problem is posted to a second Google Form, which drops it
  // into its own tab of the same spreadsheet; the hub reads that tab back with
  // the API key above. README.md ("Spaced repetition") has the step-by-step for
  // making the Form and finding these values.
  //
  //   • FORM_ID — the long id in the Form's PUBLIC address:
  //       https://docs.google.com/forms/d/e/THIS_PART/viewform
  //   • ENTRY   — one "entry.123456789" id per question, in the Form's order.
  //   • RANGE   — the responses tab and its nine columns (A = Google's own
  //               Timestamp, then the eight questions).
  //
  // LEAVE FORM_ID EMPTY and the problems still work: answers are then kept on
  // each device only, and the page says so.
  // ---------------------------------------------------------------------------
  PUZZLE_LOG: {
    FORM_ID: "1FAIpQLScaFKvmfOtmC_Uvu2XpQf87wFw6ExzzGKOCpSjkOF8JR5w-Nw",
    ENTRY: {
      player: "entry.1386943146",   // 1. Player
      at: "entry.1434688897",       // 2. Answered at
      rule: "entry.565252532",      // 3. Rule
      type: "entry.1939086238",     // 4. Type
      seed: "entry.1373635053",     // 5. Seed
      correct: "entry.976740897",   // 6. Correct
      answer: "entry.1928100596",   // 7. Answer
      secs: "entry.559831364",      // 8. Seconds
    },
    RANGE: "Puzzle log!A:I",
  },

  // ---------------------------------------------------------------------------
  // THE SITE'S OWN "ADD A HAND" PAGE (enter.html).
  //
  // It posts to the SAME Google Form as FORM_URL above, so the sheet, the
  // dashboard and the totals are unchanged. These are that Form's ids: the long
  // one from its address (…/forms/d/e/THIS_PART/viewform) and one "entry.N" per
  // question. If anyone edits the Form's questions these can go stale, and
  // the page will then say "not on the scoresheet" rather than "✓".
  //
  //   • LIVE — false = practice: nothing is sent, a pretend row is added on the
  //     page only. Only set true once a test against a copy of the Form has
  //     shown rows arriving. (Running from this computer, localhost, is always
  //     practice unless the address ends ?live=1.)
  // ---------------------------------------------------------------------------
  SCORE_FORM: {
    LIVE: false,
    FORM_ID: "1FAIpQLSdtBN0V00g4awbqJ4yPdHRrU4-BrOScOPjCNYjnu3whnkgABA",
    ENTRY: {
      hand: "entry.592149045",       // Hand Number
      player: "entry.1459534124",    // Player
      hcp: "entry.229247448",        // Point count of hand
      won: "entry.208953191",        // Did your team win the Auction?  (No skips to Score)
      declarer: "entry.1891506045",  // Declarer
      level: "entry.1376192831",     // How Many Tricks did you contract to make?
      suit: "entry.2098569453",      // In what Suit?
      tricks: "entry.101692534",     // How Many Tricks did you make?
      doubled: "entry.664888293",    // Doubled (optional)
      score: "entry.1029553177",     // Now Many Points did you score?
    },
  },
};
