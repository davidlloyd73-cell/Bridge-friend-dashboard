# Bridge Friends — Live Dashboard

A single-page, self-refreshing scoreboard for our 4-player virtual bridge game
(**David, Vivienne, Hamish, Caroline**). It reads **live** from the Google Sheet
that your Google Form feeds, and re-renders itself automatically — once it's
live you never have to touch it.

**Live URL (after you turn on GitHub Pages):**
👉 https://davidlloyd73-cell.github.io/Bridge-friend-dashboard/

- No build step, no server, no frameworks — just static HTML/CSS/JS.
- Polls the sheet every 60 seconds and only re-draws when something changed.
- Two line charts (all-time race + current-round race) via Chart.js from a CDN.
- Click either chart to magnify it: the panel widens and doubles in height, and
  the view narrows to the last 10 sessions on an axis fitted to those scores —
  which is what actually separates four players finishing close together.
  Click again (or press Escape) to go back.

---

## 🟢 One-time setup (David does this once)

You only need to do **three** things. Steps 1–2 are in Google; step 3 is on GitHub.

### 1. Get a Google Sheets API key

1. Go to **https://console.cloud.google.com/** and sign in.
2. Top bar → **Select a project** → **New Project** → give it any name (e.g.
   "Bridge Dashboard") → **Create**. Make sure that project is selected.
3. Left menu → **APIs & Services → Library**. Search **"Google Sheets API"**,
   click it, then click **Enable**.
4. Left menu → **APIs & Services → Credentials** → **+ Create credentials** →
   **API key**. A key like `AIzaSy...` appears. **Copy it.**
5. (Recommended) Click **Edit API key** on that key:
   - **API restrictions** → choose **Restrict key** → tick **Google Sheets API** → **Save**.
   - (Optional, extra safety) **Application restrictions → HTTP referrers** →
     add `https://davidlloyd73-cell.github.io/*` so only your site can use the key.

### 2. Paste the key into `config.js`

Open **`config.js`** in this repo (GitHub lets you edit it in the browser:
open the file → pencil icon). Find this line:

```js
API_KEY: "PASTE_YOUR_API_KEY_HERE",
```

Replace `PASTE_YOUR_API_KEY_HERE` with your key (keep the quotes), then commit.
That's the **only** value you normally ever need to change.

### 3. Make the sheet readable by the key

An API key can only read a sheet that's shared publicly for viewing. In the
Google Sheet:

> **Share** → under **General access** choose **"Anyone with the link"** →
> set the role to **Viewer** → **Done**.

(It's scores only, so this is fine.)

### 4. Turn on GitHub Pages

In this GitHub repository:

1. Click **Settings** (top of the repo).
2. In the left sidebar click **Pages**.
3. Under **Build and deployment → Source**, choose **Deploy from a branch**.
4. Under **Branch**, pick **`main`** and folder **`/ (root)`** → click **Save**.
5. Wait ~1 minute, then refresh the Pages settings page. It will show:
   **"Your site is live at https://davidlloyd73-cell.github.io/Bridge-friend-dashboard/"**

Open that URL — the dashboard is live. 🎉

---

## ✅ Test checklist (do this once after it's live)

1. Open the live URL on your phone and on a computer. You should see totals,
   the latest hand, the standings table, and two charts.
2. Open the Google Form (**https://forms.gle/CbhLPMDwWYKDZpAr8**) and submit a
   **test hand** (any player, any score).
3. Wait up to ~2 minutes (the page checks every 60s). The new hand should
   appear in **Latest hand** and the totals should tick up — **without you
   refreshing the page**. You can also click **↻ Refresh now** to force it.
4. (Optional) Open the browser's developer **Console** (F12). On first load the
   page prints a verification report: total rows, number of sessions, each
   player's grand total, and the latest hand. Use it to sanity-check the data.
5. If you submitted a junk test row, delete that row in the sheet; it'll vanish
   from the dashboard on the next refresh.

---

## 🧰 How the live update works (plain English)

- Every 60 seconds the page quietly asks Google for the contents of the
  **`Form responses 1`** tab (columns **A:L** — the raw form data).
- It compares the new data to the last data it saw (row count + newest
  timestamp). If nothing changed, it does nothing. If something changed, it
  recomputes every total and redraws the charts.
- If the internet hiccups or Google is briefly unreachable, the page keeps
  showing the **last good data**, shows a small "couldn't reach the sheet,
  retrying…" note, and backs off politely before trying again.

---

## 📁 Files

| File         | What it is |
|--------------|------------|
| `index.html` | Page structure (the Bridge dashboard; `hub.html` is the news hub) + the Chart.js CDN tag. |
| `styles.css` | Dashboard styling. Imports `tokens.css`; declares no colours of its own. |
| `bridge-puzzle.js` | The hub's **Bridge problem** window: deals a random hand and works out the answer from Andrew Robson's flip chart (cards 1–17, 19–26, plus the Conventions flipper's Losing Trick Count, Stayman, Weak Twos, Transfers and Coping with Intervention pages). House agreements: Acol 12–14 1NT, **Three Weak Twos** (so 20–22 unbalanced opens one of a suit; card 18's strong twos aren't used), **transfers** over 1NT/2NT, card 3's points line for raises, LTC for opener after a raise. Bidding, defence (leads, 2nd/3rd/4th hand, covering) and declarer "which card first?" problems. Hands the chart doesn't clearly settle are thrown away and re-dealt. Also signalling (card 26) and a doubled-scoring quiz (card 13). From Robson's book *Bridge: A Pack of Do's and Don'ts* (one tip per playing card): **Tip 2♣** (balanced or unbalanced? quiz, and opener's planned rebid — no-trumps with a balanced 15–16, a second suit with five-four, repeat a six-card suit) and **Tip 3♣** (higher ranking of two equal-length suits, except 1♥ with four-four in the majors); **Tip 4♣** (responder bids a suit wherever possible, no-trumps last; a 2♥ response to 1♠ needs five); **Tip 5♣** (cheaper of four-card suits, five-card suits from the top); **Tip 6♣** (3NT at once over 1NT with game values and a long minor); **Tip 7♣** (rescue 1NT with a weak hand and a long suit — the book bids the suit naturally, here it is a transfer); **Tip 8♣** (overcall on a good suit with 6–11 points, by SQOT); **Tip 9♣** (declarer in 3NT: set up the extra tricks before cashing top tricks — a built deal with both hands shown); **Tip 10♣** (lead high from the shorter length, low from the longer — L-L, Lowest-Longest; you're told which hand you're in, and a small solver checks the card really takes every trick and a wrong one blocks the suit). Pure logic, no page code. |
| `puzzle-ui.js` / `puzzle.css` | Draws that window: auction grid (N E S W, dealer and "You" marked), your hand by suit, a bidding box with only legal bids or clickable cards, then right/wrong with the reason and **Next problem**. `hub.html?p=<number>` reopens a problem by its number. |
| `srs.js` | **Spaced repetition** for the bridge problems: the Leitner ladder, replaying a player's log into a schedule, choosing the next problem, and dealing a hand for a chosen rule. Pure logic, no page code. See "Spaced repetition" below. |
| `puzzle-log.js` | The answer log behind it: queues every answer on the device, posts it to a Google Form, reads the Form's tab back, and drops a queued row only once it has been read back. |
| `scripts/test_srs.mjs` / `scripts/test_puzzle_ui.mjs` | Tests for the scheduling and the log, and a run of the whole problem window against a stand-in page (two players, two devices, offline). Run both with `node` after changing either file. |
| `scripts/test_scoreboard.mjs` | Smoke test for the scoreboard: feeds it a small known set of hands through a stand-in page and Sheet, and checks it starts, adds up correctly and draws every section. |
| `trophies.js` | The **round trophies**: who holds each one in the round being played and in every round already won. Pure logic, no page code; every threshold is in the `RULES` block at the top. See "Trophies" below. |
| `scripts/test_trophies.mjs` | Tests for the trophies, on small hand-made evenings: each threshold at, just above and just below the line, ties, a missing point count, the answer log switched off, and a past round giving the same answer every time. |
| `scripts/bump_version.py` | Moves the site version (`?v=`) on everywhere in one go. |
| `scripts/backup_sheets.py` | Weekly private backup of the scores and the puzzle answers to `~/Bridge-backups` (see Backups). |
| `scripts/test_puzzle.mjs` | Tests for the problems: the flip chart's own examples plus 20,000 generated problems. Run `node scripts/test_puzzle.mjs` after changing a rule. |
| `scripts/fetch_news.py` / `news.json` / `hub.js` | The hub's **news windows**: Art, Music, Film, Theatre, Eating out, **Staying well**, **Travel**, **Gardening** and the Doom Desk. Every three hours the news Action reads each window's feeds (the `WINDOWS` list at the top of `fetch_news.py`) and saves the newest four stories per window to `news.json`, no more than two of them from one publisher while the others have something to offer; `hub.js` draws them. A feed that fails is skipped, and a window with nothing new keeps what it had. A story is shown once: when two publishers cover the same event, or one article is filed under two subjects, the first window in the list keeps the newest telling and the others move on to their next story. The Doom Desk's Doom-o-meter reads the newest twelve stories (`doom_sample` in `news.json`), not just the four shown. **Staying well** is for the four of us, not for a doctor: `SKIP` drops maternity, children's health, NHS politics and drug-trial news, and `PREFER` puts exercise, sleep, diet, memory, joints, hearing and eyesight first. **Travel** is the Guardian's Britain and Europe pages and the Independent's travel desk. To add a window: a key and its feeds in `WINDOWS`, a `<section>` with `<ul id="news-KEY">` in `hub.html`, and the key in the `WINDOWS` list in `hub.js`. |
| `scripts/fetch_recipe.py` / `recipe.json` / `recipe-outlines.json` | The hub's **Ottolenghi today** window. Once a day the news Action picks one recipe from ottolenghi.co.uk (the same one all day) and saves its title, picture address, category and ingredients list to `recipe.json`, with a link to his page for the method. **His method and introduction are not copied: they are his copyright.** `recipe-outlines.json` holds short outlines of the method written in our own words for some recipes (keyed by the last part of the recipe's address); on even days the pick comes from those, on odd days from the whole site (about 650). To add an outline, read the recipe, write three to five short steps in your own words, and add it to that file. The "Copy list" button copies the ingredients for a shopping list. |
| `scripts/fetch_shares.py` / `share.json` / `shares.json` / `shares-turn.js` | The hub's **Shares to think about** window: one UK and one US share at a time. **A new pair comes up every Monday, and again whenever a new session of bridge starts** (the first hand logged on a new night). `shares.json` is the list (ten of each) with what each company does, its history, and reasons you might buy and might not, all in our own words. The UK list is walked in order and the US list slips one place each time round, so the same two don't always come up together. The news Action (every three hours) reads the scores sheet's timestamps to spot a new night, and once a day adds the numbers from Yahoo Finance's public chart feed to `share.json`: the price, the change over one and five years, the year's high and low, and five years of weekly prices for the little chart (run a finger along it to read any month). London prices arrive in pence and are shown in pounds. `share.json` also carries the pair that comes next, already priced, and the newest bridge night the Action knew about; the page checks the sheet itself (`shares-turn.js`, every five minutes) and if a newer night has begun it shows the next pair at once rather than waiting for the Action to catch up. Earlier pairs are kept with the price on the day each was first shown, so the window can say how they have done since. If prices or the sheet can't be read, what is there still shows and the next run tries again. **It is something to think about, not advice**, and the window says so. To add a share: copy an entry in `shares.json`, use Yahoo's symbol (London shares end `.L`), and run `python3 scripts/fetch_shares.py --check`. The cases date quickly: reread them every few months and update the `written` date. |
| `scripts/site_growth.py` / `growth.json` | The hub's **How this site has grown** window. The news Action reads the site's own history (it checks out all of it for this) and saves to `growth.json` the lines of code at the end of each day something changed, plus the number of pull requests merged and changes made. "Lines of code" is the pages, styles, scripts, tests and workflows; data files, pictures, this README and the news robot's refreshes are not counted. `hub.js` draws a stepped line from nought (the site only grows on days somebody changes it) that you can run a finger along. If the history can't be read, or looks shorter than last time, the file is left alone. |
| `nightcheck.js` | **Tonight's check** at the top of the Tonight tab: slips in the current session's entries, so they can be fixed while everyone's still at the table. "Fix" (changes the scores): a missing or doubled entry, a mistyped hand number (with a suggested correction, e.g. 696 → 896), or points that don't pair up (partners score the same; only one side scores). "Check": partners disagree on the contract or tricks. Hands still being entered (last entry under 4 minutes ago) are left alone; the panel disappears 18 hours after the session. A new "Fix" pops up a notice too. |
| `enter.html`, `enter.js`, `enter.css`, `score-entry.js` | **Add a hand**, on the site itself, built for the slim window beside the card table, with tonight's scores on the same page. It posts to the same Google Form, so the sheet and totals are unchanged. It remembers who you are and suggests the hand number. It fills in what partner or opponents have already entered for that hand (partners change every four hands), and checks the entry before sending: missing answers, a second entry for the same hand, and odd scores. It shows ✓ only once the row has been read back from the sheet. `CONFIG.SCORE_FORM.LIVE` is false (practice: nothing is sent) until a test against a copy of the Form has passed. On this computer it is always practice unless `?live=1`, and `?fixture=<file>` reads a local copy of the scores. Tests: `scripts/test_entry.mjs`. |
| `art/` | Cartoon artwork made for this site with OpenAI's image model (21 Nov 2026): the Bridge page banner (`banner-*.webp`, a painting of the four players made from a photo of them, hidden inside the hub's window), the Kibitzer owl badge on the hub's Bridge problem box (`kibitzer-256.webp`), and the trophy shown on the Race page when a round is won (`trophy-512.webp`). Originals are in David's Downloads. |
| `switch.css` | The big **♠ Bridge \| 📰 Hub** switch at the top of `index.html` and `hub.html`. The page you're on is lit gold; tap the other half to go there. It hides itself when the dashboard is shown inside the hub's Bridge window, so you never see two. |
| `arrange.js` | The hub's **⚙ Arrange** button: hide windows or move them up and down. Kept on each device only. A new window in `hub.html` joins in by itself, as long as its heading has its own `id`. |
| `picture.js` / `pictures.json` / `scripts/build_pictures.py` | The hub's **Picture of the day**: 366 paintings from the Art Institute of Chicago and the Cleveland Museum of Art, all public domain or CC0, with the opening of the museum's own description. The date picks the painting, so nothing is fetched daily; the list goes round again after a year. Run `python3 scripts/build_pictures.py` to choose a fresh year (change the `2027` in it for a different order). Chicago's words are CC BY 4.0, so keep the credit line. |
| `sky.js` / `iss.json` / `scripts/fetch_iss.py` | The hub's **Tonight's sky**: sunset, the Moon, the planets worth looking for and the next good Space Station pass over London, all worked out on the page. The news Action refreshes the Station's orbit about once a day; pass times stop showing if it is more than five days old. The cloud forecast is Open-Meteo's. |
| `closing.js` / `closing.json` / `closing-byhand.json` / `scripts/fetch_closing.py` | The hub's **What's on, closing soon**: London exhibitions and shows ending within six weeks, soonest first, the last two weeks in red. The news Action reads the National Gallery, both London Tates, the V&A, the Design Museum and the National Theatre about once a day, and Official London Theatre's show pages a few at a time (only shows it marks "Closing"; "Booking Until" isn't an ending; children's shows are left out). Only titles, places, dates and links are kept. A place that can't be read keeps its last dates for ten days, then drops out. **`closing-byhand.json` is the part that doesn't update itself**: the Royal Academy, British Museum, National Portrait Gallery and Dulwich turn robots away, so add their exhibitions there by hand, checking each date in two places. |
| `new-race.js` | The **new race pop-up**, for the night of 28 December 2026 only (5pm to 5am), once per device. Preview it with `?newrace=1`. It does nothing after that night and can be deleted, with its line in the five pages. |
| `tokens.css` | **All design tokens** — the navy/teal/gold palette, player colours, shadow, radius and the three font stacks. Shared by both pages; edit a colour here and both follow. |
| `app.js`     | Fetches the sheet, parses it defensively, computes all the stats, renders, and runs the 60-second polling loop. |
| `config.js`  | **The file you edit.** API key, sheet ID, range, refresh interval, form link, the current **round**, and when one **night** of play ends. |
| `data.js`    | Shared fetch/parse/compute — used by both `app.js` and `race.js` so the two pages can't disagree. |
| `commentator.js` | The **🎙 State of play** button on the Tonight tab: a cartoon owl ("The Kibitzer") reads out who won the last hand, who leads tonight and who is allowed to whinge (fewest HCP dealt). Uses the browser's built-in speech — no key, no AI service, nothing leaves the page; if the device can't speak, the speech bubble steps through the same sentences silently. The owl is animated: its beak moves only while a sentence is being said, a wing lifts at each new sentence, and it looks pleased for good news and glum for the whinge. With "reduce motion" switched on, the swaying and waving stop but the beak and expressions stay. |
| `race.html` / `race.js` / `race.css` | The live "Race to 50,000" page. |
| `review.html` / `review.js` / `review.css` / `year.js` | The **Year in review**: slides to flick through, with a WhatsApp copy button. `year.js` does the sums by giving `buildModel` only that year's hands. For next year, change `YEAR` in `review.js` and the "2026" in `review.html` and the link in `index.html`. |
| `README.md`  | This file. |

### 🏆 Who wins the round, and when the next one starts

House rules (agreed 21 Nov 2026):

1. **First to reach the target wins**, on the exact hand it happens. Someone
   who overtakes later that night doesn't take it away.
2. **The round runs to the end of that night.** Every hand that night still
   counts towards the round's final standings.
3. **The next round starts by itself** with the next night that has hands, or
   at the start of the day given as `NEXT_SESSION` in `config.js`, if that is
   filled in (so the pages are at nought before the first hand):
   "Round 2" becomes "Round 3", with the same target. Nobody needs to edit
   `config.js`.

How "first" is decided:

- Hands are taken in the order they were played: by night, then by when the
  hand was first logged on the form (so a mistyped hand number can't reorder
  them), then by hand number.
- All four entries for a hand count together, so partners who cross on the
  same hand aren't split by who filled in the form first. If two players cross
  on the same hand, the higher total wins, and an exact tie is a shared win.
- A hand played after midnight still belongs to the evening it started (see
  *Sessions that run past midnight*), so it never opens a new round on its own.

This is all worked out in one place, `data.js` (`findFinish` and
`rollRounds`), which gives every page `model.finish` (the current round's
winner, if any), `model.pastRounds` (each finished round's winner, winning
hand and final standings) and the current `ROUND`. The race page (banner and
**Honours** list), the dashboard headline, the 50,000 milestone, the
celebration toasts and the WhatsApp recap all read those, so they can't
disagree. The browser console on the race page lists every finished round.

### 🏅 Trophies

Eight trophies are awarded for each 50,000-point round. While the round is
being played the holder is provisional and marked **so far**; when the round is
won the holders are final. They show in the **Trophies** panel on the Round
tab, and on the **Honours board** on the Race page, which lists the round in
play and then every round that has been won. A tie is shared. The recap names
the Victor Ludorum, and so does the notice when a round is won.

| Trophy | Goes to |
|--------|---------|
| **Victor Ludorum** | Whoever holds the most trophies. A shared trophy counts for each holder. Icarus doesn't count. |
| **The Desert** | The longest unbroken run of hands, in the order played, holding **fewer than 10** HCP. A hand whose HCP that player didn't log ends the run. |
| **Icarus** (booby prize) | Most hands where the declaring pair held **30 or more** HCP between them, bid a slam (6 or 7) or a doubled or redoubled game, and went down. Both partners are credited. Level on hands: the higher combined HCP. |
| **Houdini** | Most doubled or redoubled contracts made with the declaring pair holding **fewer than 23** HCP (game or slam) or **fewer than 19** (part-score). Both partners are credited. Level on hands: the lower combined HCP. |
| **Phoenix** | The round's winner, for the widest gap between their running total and the leader's at the end of any night. Nobody, if the winner was never behind. In a live round it is shown for whoever leads. |
| **The Geoffrey** | The highest share of a player's round points that came from part-scores their side declared and made. Needs **20** scoring hands (hands on which that player scored) in the round. After Boycott. |
| **The Alchemist** | The round's efficiency leader, decided on the unrounded figure (round points ÷ round HCP), because the rounded ones often tie. The Efficiency figures themselves are unchanged; the leader gets a small trophy beside theirs. |
| **Teacher's Pet** | The longest run of days, inside the round's dates, on which a player answered at least one bridge problem and ended the day with no review still due. A day with nothing due and no answers neither adds to a run nor ends it. |

Things worth knowing:

- **Where the numbers live.** Every threshold above is in the `RULES` block at
  the top of `trophies.js` (`DESERT_BELOW_HCP`, `ICARUS_MIN_HCP`,
  `ICARUS_SLAM_LEVEL`, `HOUDINI_GAME_BELOW_HCP`, `HOUDINI_PART_BELOW_HCP`,
  `GEOFFREY_MIN_HANDS`, `LOG_BEGAN`, `NOT_FOR_VICTOR`). Change one there, run
  `node scripts/test_trophies.mjs` (the tests state the current lines, so they
  need the same change), and bump the site version.
- **Icarus and Houdini need both partners' HCP** for the hand, and a hand with
  all four entries, a contract and a result. A hand missing any of those is
  left out, never guessed. HCP is the same de-duplicated figure the High card
  points panel shows.
- **A round's dates** run from its first night to the night it was won. The
  round runs to the end of that night, so hands played after the winning hand
  that night still count towards its trophies.
- **Teacher's Pet reads the bridge problems' answer log** (see "Spaced
  repetition"), replayed with `srs.js`, with the same 4am day boundary. The log
  began on 28 November 2026, so a round that ended before then has no holder.
  The log is read in the background after the scores: if it is switched off or
  can't be read, this one trophy says "Not available" and everything else
  carries on. Answers still waiting on a device to be sent aren't counted until
  they arrive.
- **Past rounds** come from the rounds the site has closed by itself (see "Who
  wins the round" above), so they start from the round named in `config.js`.
  Rounds before that one aren't on the board.

### 🏁 Starting a new round

The race is **not** tied to a calendar year. Everything round-scoped — the round
standings cards and table, the round chart, and the whole race page — comes from
one block in `config.js`:

```js
ROUND: {
  LABEL: "Round 2",        // shown in headings, column headers and footnotes
  START: "10/07/2026",     // dd/mm/yyyy, INCLUSIVE — the first session of the round
  TARGET: 50000,           // points needed to win
  AUTO_NEXT: true,         // start the next round by itself once this one is won
},
```

You normally **don't** need to touch this: each round starts by itself (see
above), and `START` only has to mark where the counting begins. Edit it by
hand only to change the target, rename the rounds, or restart the counting
from a particular night (set `AUTO_NEXT: false` to turn the automatic rounds
off). If you do, change those values — nothing else. All-time
totals and the all-time chart are unaffected. Open the browser console
afterwards: a **"round scoping verification"** group prints each player's round
total next to the raw column-L sum, plus the list of sessions in the round, so
you can confirm the new start date took effect.

(The Race page's title and heading follow `TARGET` too: `race.js` sets them when
the page loads.)

### 🌙 Sessions that run past midnight

A session is a **night** of bridge, not a calendar day. When play carries on past
midnight the form's date rolls over with the clock, which used to split one
evening into two sessions — two rows on the standings, two points on the chart,
and "This session" resetting to a single hand at 00:01.

One value in `config.js` decides where one night ends and the next begins:

```js
SESSION: {
  NIGHT_ENDS_AT_HOUR: 5,   // 0-23, local time
},
```

At `5`, a hand logged at 01:30 on Sunday belongs to **Saturday** night's session;
one logged at 05:30 starts Sunday's own session. Set it to `0` for plain calendar
days (the old behaviour).

A hand only moves back a day when **both** of these hold, so this can never
quietly relabel something else:

* its submission time (column A) says it was played in the small hours of the
  very day the form's date box (column B) names — that agreement is exactly what
  the midnight rollover looks like; **and**
* the evening before actually has hands to join.

So a hand typed in the next afternoon stays on the date you gave it, a hand
played at 23:50 but submitted at 00:05 was never split in the first place, and a
game that genuinely begins after midnight keeps its own date.

The merged session is shown under the evening it **started**, with a note saying
when it finished ("ran to 01:35 the next morning") so the second date isn't
silently missing. The browser console's **"round scoping verification"** group
lists every session that ran past midnight, the form dates it merged, and its
last hand's time.

One consequence worth knowing: a round boundary now cuts between whole nights.
If `ROUND.START` is a Monday and you played Sunday evening into the small hours
of Monday, those small-hours hands belong to Sunday's session and sit **outside**
the round — where before they would have counted. The verification group flags it
if the round's first session isn't the date you configured.

### ♻️ Cache-busting

Every script, stylesheet and import carries the same `?v=` value (the site
version, e.g. `20261129d`), so browsers fetch fresh copies after a change. When
you change anything, move them all on together with one command:

```
python3 scripts/bump_version.py
```

It picks today's date plus a letter and rewrites every reference (about forty,
across the HTML, CSS, JS and one test). Never edit them by hand: a single one
left behind leaves browsers running an old file. `python3
scripts/bump_version.py --check` confirms they all agree, and the automatic
tests run that check on every change.

### ✅ Automatic tests

`.github/workflows/tests.yml` runs on every push and pull request: the seven
test files in `scripts/` (including the scoreboard smoke test and the trophies), a syntax check of every script, a check that the data
files are valid, and the site-version check above. A red cross on GitHub means
something broke; nothing is blocked, it is a warning to look.

### Player colours
David = **blue**, Vivienne = **green**, Hamish = **orange**, Caroline =
**purple**. To change them, edit the `--c-*` variables at the top of
`tokens.css` (`--c-david` … `--c-unknown`) **and** the matching hex values in the
`COLORS` object near the top of `data.js` — Chart.js draws to canvas and cannot
read a CSS custom property, so those two lists are kept in step by hand.

---

## 🧠 Spaced repetition for the bridge problems

The hub's Bridge problem box remembers what each of you finds hard and brings
it back at growing intervals.

**How it works**

- The first time on a device it asks who is playing (David, Vivienne, Hamish or
  Caroline) and remembers. "Change" next to "Playing as …" switches player.
  There are no passwords.
- What is being learnt is a **rule**: the line under each explanation, such as
  "Card 9 · Overcalling suits (SQOT)". A review is a freshly dealt hand that
  tests the rule, not the same hand again.
- Each rule climbs a ladder: back in the same sitting, then after **1, 3, 7, 16,
  35 and 90 days**. A right answer when the rule is due moves it up a step. A
  wrong answer sends it back to the bottom, and it returns after three to five
  other problems. A right answer before a rule is due counts in the score but
  doesn't move it, so a rule can't be rushed up the ladder in one evening.
- The next problem is chosen in this order: a rule missed earlier in the
  sitting; rules that are due, most overdue first; the exact hand you last got
  wrong, once, on a later day; a rule you have never met (at most five new ones
  a day); and if nothing is due, your weakest rule.
- "Due today · New · Learnt" sits above the problem ("learnt" is step 4, the
  16-day interval, or higher). **My progress** and **The four of us** are under it.
- A day runs from 4am to 4am, so a problem after midnight belongs to the evening.
- `hub.html?p=4821` still opens problem 4821 exactly, and answering it counts.
  Hands dealt for a chosen rule have seven-digit numbers and show their type,
  e.g. "Problem 3141592 (ltc)"; reopen one with `hub.html?p=3141592&t=ltc`.

To tune it, edit the constants at the top of `srs.js` (`LADDER_DAYS`,
`LEARNT_STEP`, `NEW_PER_DAY`, `REQUEUE_GAP`).

**Where the answers are kept**

Every answer is one row: when, who, the rule, the problem type and number,
right or wrong, the answer given and the seconds taken. A player's schedule is
rebuilt from those rows every time, so the log is the only record.

Until the Form below exists, rows are kept **on each device only** and the page
says so. Once `PUZZLE_LOG` in `config.js` is filled in, each row is also posted
to a Google Form and read back from its tab of the scores spreadsheet, so a
player's schedule follows them from phone to laptop and the group table covers
everyone. Rows already saved on a device are sent up the first time it loads
after that.

A web page cannot be told whether a post to a Google Form arrived. So each row
is queued on the device first, and leaves the queue only when it turns up in a
later read of the sheet; until then it is posted again every so often. The sheet
may therefore collect the odd duplicate row, which the page ignores. Problems
never wait for the network: offline, the page works from the queue and the last
copy of the sheet it read.

Like the scores, this tab can be read by anyone with the sheet link, and anyone
with the Form link could post rows to it.

**Setting up the Form (once, by hand)**

1. Go to <https://forms.google.com> and start a **Blank form**. Title it
   `Bridge puzzle log`.
2. Open **Settings**. Under *Responses*: "Collect email addresses" → **Do not
   collect**; "Limit to 1 response" → **off**. Make sure the form does not
   require signing in.
3. Add **eight questions**, each of type **Short answer**, none marked
   Required, with exactly these titles in this order:
   1. `Player`
   2. `Answered at`
   3. `Rule`
   4. `Type`
   5. `Seed`
   6. `Correct`
   7. `Answer`
   8. `Seconds`
4. Open the form's **Responses** tab → **Link to Sheets** → **Select existing
   spreadsheet** → choose the bridge scores spreadsheet. Google adds a new tab
   (named something like "Form responses 2") with the columns `Timestamp`,
   `Player`, `Answered at`, … `Seconds`. Leave row 1 as it is.
5. **Rename that tab** to `Puzzle log` (double-click the tab's name at the
   bottom of the sheet). If you prefer another name, put it in `RANGE` instead.
6. **Publish** the form (the button top right) so that anyone with the link can
   respond, and copy its link without shortening it. It looks like
   `https://docs.google.com/forms/d/e/1FAIpQLS…long…/viewform`. The part between
   `/e/` and `/viewform` is the **FORM_ID**.
7. Find the eight **entry ids**: in the form editor click the three dots (⋮) →
   **Pre-fill form** (older forms: "Get pre-filled link"). Type `1` in the
   first box, `2` in the second, and so on to `8`, click **Get link**, then
   **Copy link**, and paste it somewhere you can read it. It ends like
   `…&entry.1234567890=1&entry.987654321=2&…`. The id whose value is `1` is
   Player, `2` is Answered at, and so on.
8. Put them in `config.js`:

   ```js
   PUZZLE_LOG: {
     FORM_ID: "1FAIpQLS…",
     ENTRY: {
       player: "entry.1234567890",
       at: "entry.987654321",
       rule: "entry.…", type: "entry.…", seed: "entry.…",
       correct: "entry.…", answer: "entry.…", secs: "entry.…",
     },
     RANGE: "Puzzle log!A:I",
   },
   ```

   Then bump the `?v=` value everywhere (see Cache-busting) and push.
9. Check it: answer one problem on the live hub page. Within a few seconds a
   row should appear in the `Puzzle log` tab, and after about twenty seconds (or
   on the next load) the "1 answer waiting to reach the shared log" note should
   go. If the note never goes, the row is not being read back: check the tab
   name in `RANGE` and that the eight column headings match the titles above.

---

## 💾 Backups

The scores and the puzzle answers live only in the Google spreadsheet, so a
copy of both tabs is taken once a week to a private folder on David's Mac
mini: `~/Bridge-backups`, outside this repository and readable only by him.
Nothing is published.

| To do this | Type this in Terminal |
|---|---|
| Take a backup now | `python3 ~/Bridge-friend-dashboard/scripts/backup_sheets.py` |
| See when the last good one was | `python3 ~/Bridge-friend-dashboard/scripts/backup_sheets.py --status` |
| Check the newest backup is intact | `python3 ~/Bridge-friend-dashboard/scripts/backup_sheets.py --verify` |
| Switch the weekly run on / off | the same with `--install` / `--uninstall` |

- **What is kept:** one dated folder per backup with `scores.csv`,
  `puzzle-log.csv`, the same as `.json`, the whole workbook as `.xlsx`, and a
  `manifest.json` of row counts and checksums. Folders are kept for 12 months.
- **Checked before it counts:** the download goes to a hidden working folder;
  the headings, the rows and the files as written to disk are all checked, and
  only then is the folder given its dated name. A failed or doubtful download
  leaves every earlier backup exactly as it was, writes a line in
  `backup.log`, and puts a notice on the Mac's screen.
- **A shrunken sheet is refused:** if a tab has lost more than a tenth of its
  rows since the last backup, that is treated as an accident, not saved. If the
  loss was intended, run it once with `--allow-shrink`.
- **The schedule:** macOS launchd (`~/Library/LaunchAgents/com.bridgefriends.backup.plist`)
  looks every morning at 09:30 and at login, and takes a backup when the last
  good one is about a week old. A week when the Mac was off is caught up the
  next time it is on.
- **Getting data back:** the steps are in `~/Bridge-backups/HOW-TO-RESTORE.txt`
  (rewritten by every backup, so it is always beside the files).
- **Another Mac:** clone this repository to `~/Bridge-friend-dashboard` and run
  `--install` there. The backup itself lives only on the machine that took it.

## 🖥️ Running it locally (optional, for tinkering)

Because `app.js` uses ES modules, open it through a tiny web server rather than
double-clicking the file:

```bash
python3 -m http.server 8000
# then visit http://localhost:8000
```

You'll still need a valid API key in `config.js` for data to load.

---

## 🔐 A note on the API key

The key lives in `config.js`, which is part of a public static site, so anyone
who views the page can read it. **That's acceptable here** because the sheet
only contains non-sensitive bridge scores, and the sheet is shared read-only.
Restricting the key to the Google Sheets API (step 1.5) means a copied key can't
be used for anything else, and the optional HTTP-referrer restriction means it
only works from your own site.
