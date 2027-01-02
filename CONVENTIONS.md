# Conventions: CFB Matchup Dashboard

Read this before changing anything in this repo, and update it in the same pull request
whenever a convention changes. The sister site, [rhyman7/nfl](https://github.com/rhyman7/nfl),
has its own CONVENTIONS.md; the shared rules below are the same in both files.

- Live site: https://rhyman7.github.io/cfb/ (GitHub Pages, branch `main`, repo root).
  This repo, `rhyman7/cfb`, is what serves `/cfb/`. `rhyman7/cfb.github.io` is an empty
  placeholder and is not the site.
- Landing page: https://rhyman7.github.io/ (+EDGE, repo
  [rhyman7/rhyman7.github.io](https://github.com/rhyman7/rhyman7.github.io)), which links to both dashboards
- README.md describes every page and feature in detail; WEEKLY_PROMPT.md is the weekly
  data-update task's instructions; this file is the rules.

## How changes get made

- **Pull requests, merged by Ryan (Dec 18, 2026).** Don't push hand edits straight to `main`:
  `main` is the live site. Open a pull request (one topic per PR), run the checks in "Testing a
  change", and leave it for Ryan to merge: his merge is the approval. Tell him in a line or two
  what it changes, with the PR link, and say so if a check fails. The one exception is a
  scheduled task, which merges its own data-file pull requests under its task file once the
  checks pass. Until Dec 18, 2026 this bullet said "merge it yourself"; in practice Ryan merged,
  and bb-value-board's rule already said so.
- **Branches.** The repo deletes a pull request's branch when it merges (Settings, Nov 3,
  2026). For leftovers, run the **Delete merged branches** Action (`delete-merged-branches.yml`)
  by hand: dry run first (the default), then untick it. It only deletes branches with nothing
  that isn't on `main`, never one with an open pull request.
- **After merging**, confirm the Pages deploy for the merge commit succeeded and load the
  live pages you changed. If something broke, revert right away (a revert PR, merged the same
  way) and tell Ryan.
- **Both dashboards.** Design and feature changes go to both this site and the NFL site
  unless Ryan says otherwise. Open the matching PR in `rhyman7/nfl` too, and don't call
  the change finished until Ryan has merged both (wording fixed Dec 18, 2026, review item B4; it
  said "open and merge").
- **Ask first** if anything is unclear or a change could break the live site.
- **Keep the landing page in step.** If the look or the page names change, check that
  rhyman7.github.io still matches (same graphite palette, Archivo, same page names and order).
- **Out of scope here:** prediction and betting-model work belongs in rhyman7/fb-value-board (football) and
  rhyman7/bb-value-board (basketball); one claude.ai Project, "CFB/NFL Model", covers every repo.
  Not in this repo.
- **What does commit straight to `main`** (automated, not hand edits): the weekly data
  update (`data/`, plus this week's starting QBs in `overrides/qb_starters.json`; see WEEKLY_PROMPT.md) and the **Build PDFs** Action (`pdf/`).
  Everything else goes through a PR.
- **One other writer for `overrides/qb_starters.json`** (Ryan's call, Oct 24, 2026): the College
  Value Board's daily check (rhyman7/fb-value-board) may correct a single team's entry when news
  confirms its listed starter is out or a different starter is named for a game in the next 3
  days. It does that through a PR here that changes only those teams' entries (`source` ends
  "(Value Board check)") and nothing in `data/`, so the game headers pick it up on the daily
  update's next build. The daily update still rewrites the whole list each run; it sees the
  correction as the previous check.
- **Task merges are pre-approved (scheduled tasks only, Dec 18, 2026).** `.claude/settings.json` lets a
  scheduled task merge its own data-file PRs (`gh api -X PUT repos/rhyman7/cfb/pulls/<n>/merge`)
  without stopping to ask. A chat session does not use it: Ryan merges those. The checks above still decide whether a PR is merged. Keep it in
  step with the same file in `rhyman7/nfl` and `rhyman7/fb-value-board`.
- **Page not found (`404.html`, second review F48, Dec 30, 2026; Ryan's OK).** A copy of the home repo's `404.html` (rhyman7/rhyman7.github.io), word for word. GitHub Pages serves a project site's own copy for a wrong address under this site, and GitHub's plain page without one. Every path in it starts at the site root. Change the home repo's file first, then copy it to nfl, cfb, nba, cbb, fb-value-board, bb-value-board and prop-ladder (`docs/404.html` there). The smoke test loads it.

## Site structure

- Static site, no build step for the pages. Plain HTML, CSS and JavaScript; no framework,
  no bundler. Every page fetches `data/data.json` in the browser.
- Unlike the NFL site, almost all page logic is in **one file, `app.js`** (data loading,
  slate, matchup, Head to Head, team cards, game logs, search, week strip, Weekly Edges,
  Print all). It decides what to render from `<body data-page="…">`. Only the EPA
  page and How to Read have their own scripts, loaded after `app.js`.
- Pages:

  | Page | File | Scripts after `app.js` | `data-page` |
  |---|---|---|---|
  | This Week's Matchups | `index.html` | `live.js`, `weather.js` | `week` |
  | How to Read Matchups | `how-to-read.html` | `live.js`, `weather.js`, `how-to-read.js` | `learn` |
  | EPA | `epa.html` | `live.js`, `epa.js` | `epa` |
  | EPA Explained | `epa-explained.html` | (inline script only) | `epaexplained` |
  | Weekly Edges | `edges.html` | `live.js` | `edges` |
  | Ratings Explained | `ratings.html` | (plus an inline script) | `ratings` |
  | Matchup (one game) | `matchup.html?game=<ESPN game id>` | `live.js`, `weather.js` | `matchup` |
  | Print all | `print.html` | `live.js` | `printall` |

- Every page loads `style.css` and `teamcolors.js` first, then `app.js`. Put shared logic in
  `app.js` rather than copying it into a page script.
- Teams are keyed by **name** (as in `data.json` and `TEAM_COLORS`), not abbreviation.
  Game ids are ESPN ids.
- Escape anything from data before putting it in HTML (`escapeHtml()` in `app.js`).
- Wrap `localStorage` reads and writes in try/catch; the page has to work without it.
- Live scores, current lines (ESPN) and forecasts (Open-Meteo, with venue cities geocoded
  and cached in the browser) are fetched in the viewer's browser. If either service fails,
  the page leaves that part out or shows a short note and falls back to the weekly data.
  Never let a failed fetch break a page.
- Non-FBS opponents have no stats: show a short note instead of a team card.

## Nav and page names

- **The menu is the site bar's** (rhyman7.github.io's `site-bar.js`; since Nov 28, 2026 its
  sections are Matchups, Value Boards, Picks, Results, Learn). This site's pages sit under
  **Matchups** (This week | EPA | Weekly edges) and **Learn** (How to read matchups |
  EPA explained | Ratings explained). The links in each page's own top bar are only the fallback
  for when the site bar can't load; they keep the older order (This Week's Matchups | How to Read
  Matchups | EPA | EPA Explained | Weekly Edges | Ratings Explained).
- **Compare Any Two Teams was removed (Nov 29, 2026, Ryan's call).** `dashboard.html` and
  `initDashboard()` are gone, along with every link to them; don't add it back. The site bar's
  Matchups row no longer has Compare. `phonematchup.js` still has its Compare branch (no `#edges`
  on the page) and `style.css` its `body.m-compare` rules; nothing uses them now. Same on the NFL
  site.
- Each link has a full and a short label (`nav-full` / `nav-short`); the short ones show when
  the bar is narrow. The current page's link gets `class="active"`.
- **Site bar (Nov 20, 2026).** Every page loads +EDGE's site bar as the first
  thing in `<body>`: `<script src="/site-bar.js"></script>`. The script lives in
  rhyman7/rhyman7.github.io and writes the strip that links the hub, both matchup dashboards,
  both value boards, Parlays and the Weekly Review (Basketball as a side link). Change the bar
  there, not here; a new page gets the same line. It is hidden in print, and a page opened from
  disk or a local server simply has no bar.
  It replaced the top bar's own link to the other dashboard (`league-link`), whose CSS is still in
  `style.css` unused.
- The NFL site uses the same order and labels. Change both together.
- **The one-site bar (Nov 25, 2026).** Every page now loads the site bar as
  `<script src="/site-bar.js" data-shell="2"></script>`. Its second row carries this site's page
  links (in the order above, with a College / NFL switch), so the links in this site's own top bar
  are hidden once the shared bar is on the page (`html.wgb-shell-on`, last block of `style.css`).
  On a page not yet on the shared frame (see "The shared page frame") the site name, the week
  strip and the player search stay in the top bar. **The links stay in
  each page's markup** as the fallback when the shared bar can't load, and `class="active"` is
  still set on them. A new or renamed page is added here and to `SECTIONS` in rhyman7.github.io's
  `site-bar.js`. On a phone the shared bar's menu replaces this bar's menu button, except on This
  Week's Matchups, where the button stays as the way to the packets, with a print icon.
- **Phone top bar (Nov 25, 2026).** At 760px and under the page links fold into a menu button
  and the player search opens from a search button; the week strip stays on screen.
  `phonebar.js` (the same file as the NFL site's) builds the two buttons and is loaded on every
  page with a top bar, right after `</header>` (it does not need `app.js`); a new page gets the
  same line. The links are hidden only once it has run (`.has-phone-bar` on the top bar), so a
  page where it fails keeps its links. The menu always shows the full labels.

## The shared page frame (Nov 28, 2026)

Step 3 of the one-page-frame plan (CFB/NFL Model project doc `claude/plan-one-page-frame-2026-11-28.md`).
The rules and the styles are rhyman7.github.io's `DESIGN.md` and `/site.css`; read `DESIGN.md`
before changing a page's layout. **Every page is on the frame** (Nov 28, 2026: This Week's
Matchups and the matchup page first, then EPA, Weekly edges, How to read matchups, EPA
explained and Ratings explained). `print.html` is not: it is only the PDFs' source.

- **Markup of a page on the frame:** `<body data-frame="1">`; `<link rel="stylesheet"
  href="/site.css?v=…">` right after `style.css` (the site bar would add it anyway; the link stops
  the title showing unstyled for a moment, and its `?v=` is the one in `site-bar.js`);
  `<main id="app" class="wgb-page">`; first the title block (`wgb-title`: `wgb-eyebrow`
  "Stats · CFB" (Learn pages: "Learn · CFB"; Dec 12, 2026, the two-part site), the page's `h1.wgb-h1` such as "College matchups, Week 13", one sentence in `wgb-lede`; no "New here?"
  link, since the bar's Learn tab holds How to read matchups (Ryan's call, Dec 12, 2026)); then **one controls row**,
  `<div id="pageControls" class="wgb-controls page-controls no-print">`, holding everything that
  used to sit in the top bar's third row or beside the title.
- **No header row of its own on screen.** The page keeps its `<header class="topbar">` in the
  markup, hidden on screen once the site bar is on the page
  (`html.wgb-shell-on body[data-frame] .topbar`). **It still prints exactly as before**, so the
  packets, the two-page matchup print and the PDFs are unchanged. Don't remove it.
- **Week picker and player search** are built into `#pageControls` by `app.js`
  (`initWeekPicker()`, `initPlayerSearch()`) whenever the page has that row; a page without it
  gets the old week strip and search in its top bar. On a computer the week picker is a stepper
  (previous week, a list of every week, next week: `.weekpick`); on a phone it is the week strip
  Ryan approved on Nov 25 (`.weeknav`), now under the title. The search goes just before the row's
  `wgb-spacer`, so a page's buttons stay on the right.
- **On a phone** `phonebar.js` (`initPhoneControls()`) puts the search button, and on This Week's
  Matchups the print button for the packets, in the same row. On these pages `phonebar.js` is
  loaded **after `</main>`** (the row has to exist when it runs), not after `</header>`.
- **Titles:** sentence case, naming the page: "College matchups, Week 13"; a matchup is named by its teams and week.
  The matchup page's own "Week N" line above the header is hidden on screen (the title has it) and
  still prints. The matchup page's title block is `no-print`.
- **The site's own text size and line height are kept** inside the frame
  (`main.wgb-page { font-size: inherit; line-height: inherit }`), on screen and on paper.
- The frame's rules are the block "The shared page frame" at the end of `style.css`, identical
  on both sites. Buttons keep the `print-btn` class (the packets and print code look for it) and
  are sized to the design guide's 40px (44px on a phone) inside the row.
- **What goes in each page's controls row.** EPA: week picker, search, the status text, Print all
  and Download PDF (the row is also `.matchup-bar`). Weekly edges: its filters where it has them,
  week picker, search.
  How to read matchups: the game list, Pick another game, Open this matchup, week picker, search.
  EPA explained and Ratings explained have no row (they never had the week strip or the search).
  A `<span class="week-slot"></span>` in the row says where the week picker goes; without one it
  goes after the back link, or first.
- **Titles on the other pages:** "College EPA, Week N" and "College weekly edges, Week N" (set by the page
  script), "How to read matchups", "EPA explained", "Ratings
  explained". The explainers' title block took the article's heading and opening paragraph, and
  the article sits in the reading width (760px), left aligned.
- **EPA page:** the old "EPA" heading and paragraph in `.ep-intro` are hidden on screen (the title
  block says it) and **still print**. The title block on EPA is `no-print`, so Print all and the EPA PDF are
  unchanged.
- **Checks for a frame change:** before and after screenshots at 1280px and 390px; the printed
  matchup, `print.html` and the EPA print compared page by page against `main` (they must be
  identical); the phone week strip and matchup tabs; the smoke test (`smoke.json` looks for the
  title and the controls on every page).

## Look

- Graphite dark theme. Colors are CSS custom properties on `:root` in `style.css`
  (`--bg`, `--panel`, `--text`, …); use them rather than new hex values. `style.css` is kept
  close to the NFL site's; make the same visual change in both.
- Type is Archivo from Google Fonts, falling back to Helvetica Neue / Arial.
- Team colors carry the color. `TEAM_COLORS[team name] = [primary, secondary]` in
  `teamcolors.js` covers every FBS and FCS team, from ESPN's team list (`cfb_teams`: `color`
  and `alternate_color`). A few teams have no secondary listed; a team missing from the table
  gets a neutral block. `teamColors()` / `teamVars()` derive the readable versions and set
  `--tc`, `--tc-on`, `--tc-on2`, `--tc-on2s`, `--tc-ink`, `--tc-inkp` on the team's element. The color math
  is the same as the NFL site's; change it in both.
- **Team-color blocks** (the matchup header scorebug, the team stats header, the week
  board's abbreviation blocks) are the primary color lettered in the team's **secondary**
  color (`--tc-on2` for the big lettering, `--tc-on2s` for the small lines), **never black**.
  Don't swap in `--tc-on` or a fixed color. `tcLetter()` in `teamcolors.js` decides it:
  the listed secondary when it reads (3:1 for big lettering, 4.5:1 for small lines and
  grays); a lighter secondary that falls short moves lighter in the same hue; a black
  secondary, or one darker than the block that can't be read on it, becomes **white**.
  **Exceptions (Ryan's call, Nov 28, 2026):** a team whose lettering still measures under 3 to 1
  on its block is listed in `TC_EXCEPT` in `teamcolors.js` as `[block, lettering]`: the pair
  swapped where the secondary is the dark one (a gold block whose black secondary left white
  letters becomes a black block with gold letters), otherwise the block a shade darker in its own
  hue under white letters. Never black lettering. The exceptions are **for the screen**: on paper
  a team keeps its listed pair (`--tcp…` from `teamVars()` and the last print rule in
  `style.css`), so printed pages did not change. Measure a new team's pair before adding it;
  DESIGN.md in rhyman7.github.io has the rule.
- Team color as text, bars and dials on the dark page uses `--tc-ink`; in print, `--tc-inkp`.
- Pages must work from phone width up: nothing cut off or overlapping, wide tables scroll
  sideways inside their container.
- **Phone layout (Nov 25, 2026).** Phone-only rules live in the last block of `style.css`,
  `@media screen and (max-width: 760px)`, the same block as the NFL site's. They must not change
  the desktop or printed page: compare both before and after (see "Testing a change"). On This
  Week's Matchups each game is a card (team blocks and names, Spread and Total labelled on the
  right, implied score and venue below), and Print packets / Save packets start from the print button;
  the two buttons come back on the page while games are being picked. The matchup page's phone layout is under "Matchup page".
- **Favicon:** the +E mark from the +EDGE logo as `favicon.ico` and `favicon-192.png` (browser tabs), and the full +EDGE tile as `apple-touch-icon.png` (the phone home-screen icon), all at the repo root. Ryan's call, Nov 28, 2026; they replaced the RH monogram. The drawings they are rendered from are in rhyman7.github.io `img/` (`edge-icon.svg`, `edge-app-icon*.svg`); redraw from those, never by enlarging a PNG. These are (the same three files in rhyman7/nfl, rhyman7/cfb, rhyman7.github.io and rhyman7/fb-value-board). Every page links all three in `<head>`, right after the viewport meta; a new page gets the same three lines.

## Other pages on a phone (Nov 25, 2026; 760px and under)

- **Wide tables as cards.** Weekly Edges' Game board and prop tables and EPA's "EPA line vs.
  the market" table show one card per row (`table.m-cards`). `phonebar.js` labels each cell
  from the table's header, so a new column is labelled automatically; the first column is the
  card's title. To give another table the same treatment, add its selector to `CARD_TABLES` in
  `phonebar.js`. More than 20 rows: the first 12 show, then a "Show all N" button.
- **EPA's all-teams table on a phone (Nov 26, 2026).** `#epaLeague` is in `CARD_TABLES`: one card
  per team, rank and team on the first line, the nine numbers under it. Its column headings
  stay as a strip of sort buttons. The rules are the last block of `style.css`.
- **Narrow phones (380px and under).** The matchup tabs' labels shrink a step so "Head to head"
  stays inside its tab.
- **Weekly Edges' prop tables** show one at a time, picked from chips built from each table's
  heading. **EPA's Head to head** shows one panel at a time with a switch.
- Phone-only; desktop and print must stay pixel-identical (see "Testing a change"). A very long
  page (EPA in print) has to be compared screen by screen, because a full-page capture shrinks
  the window to 1px and trips the phone code.

## Matchup page

- **A side the value board flags is a bet only when it has a stake (Jan 2, 2027; Outstanding tracker L21, mockup approved
  by Ryan).** The board's feed lists every flagged side with its `stake` and `held`. `boardBetWord()` in `app.js` gives the
  word, and the week list, the game header, the Overview panel and the +EDGE prices verdict all use it: "Bet sheet" (highlighted)
  with a stake; "Tracked, no stake" when a release rule holds it; "Model lean, no stake" for the model's opinion alone; "Flagged on
  the board" on a feed built before those fields. Never call a $0 side a bet or highlight it. On the +EDGE prices cards EV per $1 is
  the board's record-adjusted value (`ev_rec`), with the model's own number under it as "Model claims". The NFL and CFB sites
  change together.
- **Stat radars (Dec 17, 2026; Master tracker M40, mockup approved by Ryan).** `radar.js` (the
  same file on the NFL and CFB sites; every data difference is picked by which field exists, never
  by a site flag) draws `<section id="eg-radar">` in the +EDGE look, between Matchup and Players,
  with a **Radars** jump chip (`EG_SECTIONS` and `initEdgeGame()` in `edge.js`). Two cards, each
  Radar or Table:
  - **Matchup:** one team's offense (switch) against the other's defense, Passing or Rushing, as
    percentile ranks among every team in `DATA.teams` (100 = 1st; a defense ranked by what it allows,
    so higher is better; sack rate flipped for the offense). Spokes: `RADAR_SETS`.
  - **Player:** a pick list of both teams' top QB, two backs, three WRs and a TE; per-game
    percentiles among the same position in every team's Passing, Rushing or Receiving table
    (`RADAR_PLAYER`; interceptions flipped). The radar needs 3+ games in his game log
    (`RADAR_MIN_GAMES`), otherwise the table only. Percentile tags: 75+, 26-74, 25 and under.
  - The tap text takes the series in the order they are drawn: the defense is 0, the offense 1 (it had them swapped
    until Jan 2, 2027, Outstanding tracker L21).
  - Screen only (`no-print` wrap and a print rule in `edge.css`): printed matchups, packets and PDFs
    are unchanged. Display only: it reads `data.json`, no model or betting logic. A failure hides
    the section and never breaks the page.

- **Game breakdown (Nov 28, 2026).** `breakdown.js` and `breakdown.css` build the plain-English
  breakdown in `<section id="breakdown">`, above Head to Head (the first tab, **Breakdown**, on a
  phone, where the page now opens; the plain-English read and the line panel start open and the
  other panels fold to a row showing their headline). Eight panels, each a `<details data-bk>`:
  the game in plain English (only what stands out; a quarterback change goes first), ratings line
  vs the market (the EPA page's projection from `data/epa.json`, win chance from the spread, the
  value board's line), where the game is decided ("expected" = the offense's number + what the
  defense allows − the average, edge in standard deviations), luck check (record against the
  Pythagorean record, one-score games, turnover margin from `epa.json`, fumbles recovered, red
  zone TD %), recent form (game rating = margin + opponent SRS with home field taken out; season,
  last 5, last 3), schedule spot, season series, model and injuries. Rules:
  - **Both files are identical on the NFL and CFB sites except the `LG` block at the top of
    `breakdown.js`** (thresholds and the few places the two sites' data differ). Change both sites
    together.
  - **Screen only.** The section is `no-print`: printed matchups, packets and PDFs don't have it.
  - **Display only.** It reads `data.json`, `epa.json`, the value board's feed and the injury tags
    already on the page. No model or betting logic lives here.
  - It draws when the page does and again when the line, the EPA file, the board's feed or the
    injury tags arrive (`drawBreakdown()` redraws only when its output changes). A failure in it
    never breaks the page: the section just stays hidden.
  - A panel or row is left out when its numbers are missing (no `epa.json`, a team outside the
    data); the Fumbles recovered column shows once the data has `situ.fum`.
  - Every panel's note says how much weight it deserves, and nothing here is presented as a
    pick. How to Read Matchups has a "Game breakdown" section (`#breakdown`) explaining each
    panel; keep the two in step.
  - On a phone the luck and form tables show one block per team, each number labelled from its
    cell's `data-label`; a new column needs that attribute.
- **Fumbles recovered (`situ.fum`, Nov 28, 2026).** `scripts/situational.py` writes
  `situ.fum = {n, rec}` per team: `n` is every fumble on a run or pass play in the team's games,
  by either side, and `rec` is how many the team came away with (its own fumbles it kept plus
  the opponent's it took). Across all teams `rec` is half of `n`.

- **On a phone, added Nov 25, 2026 (later the same day).** A **Box score** tab appears first in
  the row, and the page opens on it, once the page is showing a box score (`live.js` un-hides
  `#boxscore` when the game is on or over); Trends keeps pace and betting trends. A player's
  game log shows the line tool first, then one block per game: week, opponent, result and the
  chosen stat against the line on the first row, every other number labelled under it.
  `phonebar.js` labels the log's cells when it opens, from the log's own two header rows, so a
  new log column is labelled automatically; the first three columns must stay Wk, Opp, Result
  and the last the prop cell.

- **On a phone (Nov 25, 2026; 760px and under).** The header puts the two team blocks side by
  side with the line in one strip under them. The rest of the page sits behind four tabs:
  **Head to head** (one offense-vs-defense panel at a time, with a switch), **Players** (one
  team; Passing, Rushing or Receiving, then the injury report), **Team stats** (one team:
  ratings, dials, usage, defense vs position) and **Trends** (box score, pace and tendency,
  betting trends). Print matchup and the packet buttons fold behind one button in the page's
  top row. `phonematchup.js` (the same file on both sites) does it: `app.js` calls
  `initPhoneMatchup()` after drawing this week's matchup; it builds the controls only at phone
  width, tags the sections the page already drew and sets `data-mtab` / `data-mside` /
  `data-mteam` on `<body>`; the last block of `style.css` shows one tab's sections. Nothing is
  re-rendered, so a new section added to the page must be given a tab in that CSS block or it
  shows on every tab. The sections are hidden only once the script has run
  (`body.m-phone-tabs`). A past or later week's game page has no tabs. On the Players tab each
  table row shows as a card (the script labels every cell from the table's own header, so a new
  column gets its label automatically; the first two columns must stay player, then yards per
  game) under a note of what the other team's defense allows to that position, read from the
  other team's card. On Team stats each dial shows as its number with a rank bar, and the Usage
  table drops its Pos column so it fits. A player's game log fills the screen. Plan and status:
  CFB/NFL Model project doc `claude/plan-phone-layout-matchups-2026-11-25.md`.

- Game header is a scorebug: each team's name on its block (with AP rank), the current line
  between them.
- **Info bar under the header:** kickoff, venue, then one slot (`heroWxText()` in `app.js`):
  - indoor games show only `Dome`;
  - outdoor games show the forecast itself (conditions, temperature at kickoff, or the day's
    high when there's no kickoff time yet, rain chance, wind), with **no "Forecast" label**.
- Head to Head's **Finishing drives** group (Nov 23, 2026): **RZ trips / G**, **Red zone TD %**, **Pts / RZ trip**, 3rd down %
  (`rzTripsG`, `rzTd`, `rzPts`, `third` in `situ.off` / `situ.def`, from `scripts/situational.py`), the same rows as the
  NFL site. A red zone trip is a drive that ran a play inside the 20; trips are per game played (defense: trips
  allowed, fewer is better) and points are 7 for a touchdown and 3 for a field goal. Ryan chose the red zone over the
  old inside-the-40 row (Pts / trip (40)) on Nov 23, 2026; `ptsTrip` and `trips` are still in the data but not shown.
  Labels stay short enough for one line in the label column. Each row is hidden until every team has the number.
- Head to Head has a **Pass Yds / Comp** row under Pass Yds / G (`passYdsComp` on `offense` and `defense`: season passing yards before sacks ÷ completions, 2 decimals; hidden until every team has it).
- Head to Head (matchup page and the EPA page's Head to head): FBS rank bars. The **Edge**
  column names the side with the **better FBS rank** on every row and says **Even only when
  the two ranks are tied**. The bar turns team color only for a big edge: that side is also at
  least 1 standard deviation of FBS better (`EDGE_SD` in `app.js`). How to read and EPA
  Explained describe the same rule; keep them in step. Same rule on the NFL site.
- Betting trends and the live box score are screen-only (left out of print).
- **Defense dial popups.** On every team card, the Defense **Pass Yds/G** and **Rush Yds/G**
  dials open a popup of this season's games (hover on a computer, tap on a phone, Enter from
  the keyboard). Passing: week, opponent, each quarterback faced with C/Att and yards, and the
  team total. Rushing: week, opponent, rushing yards allowed and the top running back;
  hovering or tapping a game opens a second popup with every running back, then the other
  rushers and a "Sacks and team runs" line (college box scores count sacks as runs), so the lines add up to the game's total. Data: `allowed` on each game in
  `teamGames` (`team_game_list()` in the build). The game totals must stay the same numbers the
  dials average; change both together. Popups are screen-only (`no-print`).
- **Defense vs position popups.** The four blocks under each team card (**Defense vs RB**,
  **vs receiving RB**, **vs TE**, **vs WR**) open the same kind of popup as the Defense dials
  (hover, tap or Enter): one row per completed game with week, opponent, carries or catches,
  yards, TDs and the top player at that position; hovering or tapping a game opens a second
  popup with every player at the position. Code: `DP_POS`, `dpPosHtml()` and
  `dpPosPlayersHtml()` in `app.js`, sharing `setupDefensePops()` with the dials. Data:
  `allowed.rushers` (`td`) and `allowed.receivers` (`n, pos, yds, rec, td`) on each game, where
  `g` ("RB", "TE", "WR") marks the group a line counts toward. The build sets `g` from the same
  positions it uses for `defVsPosition`, so the popup's per-game lines must keep adding up to
  the block's yds/G and TD/G; change both together. Screen-only (`no-print`).
- **Passing table columns:** Player, Yds/G, TD, Int, Cmp/G, **Pass Yds / Comp** (season passing yards
  per completion, the row's `ypc`; `withAvgC()` works it out for data built without it).
- **Rnk column in the player hover popup** (Nov 23, 2026): right of Opp, the opponent's FBS rank against the
  player's position **coming into that week** (yds/G allowed in its games before that week), never its rank now.
  Receiving popups: WR = vs WR, TE = vs TE, RB/FB = vs receiving RB; rushing popups: RB/FB = vs RB. Passing
  popups: the opponent's pass defense rank (pass yds/G allowed, `allowed.pass`, the Pass Yds/G dial's rank). Other
  positions have no column. A dash = no games yet or a non-FBS opponent. Code: `logRankKind()` and `rankInto()` in
  `app.js`, worked out in the browser from the same `allowed` lines and ranking rule as `defVsPosition`, so with
  every game counted it equals the blocks' ranks; change both together. Same column on the NFL site.
- **Long column in the player hover popup** (Nov 28, 2026): the last stat column is the longest play that game:
  **longest reception** in WR and TE receiving popups, **longest rush** in RB and FB rushing popups. Hover popup
  only; the click-through full game log and the other positions' popups don't have it. Data: `recLng` and `rLng`
  on each `gameLogs` entry, from ESPN's box score LONG (`longReception`, `longRushing`) in `build_data.py`; with
  one catch or carry it is that game's yards (ESPN's LONG never goes below 0). A long of 0 is left out of the file
  like other zeros. Code: `popupLongCol()` in `app.js`; data built before the field existed shows a dash. Same
  column on the NFL site.
- **This week's row in the player hover popup** (Nov 23, 2026): the popup's last row is the current week's game:
  week, opponent, that defense's Rnk coming into this week (the same number its Defense block shows now, bold) and
  "This week" across the stat columns. Left out on a bye, when the popup has no Rnk column, and once the game is in
  the player's log. Code: `nextGameOf()` and `nextRowHtml()`. Same row on the NFL site.
- **Position tags:** in the Rushing and Receiving tables each player's name is followed by his
  position (`posTag()`, class `pt-pos`, small and gray, from the row's `pos`). Passing has none
  (every row is a QB).
- **A starter new to the team** (Nov 16, 2026): when the header's QB (`qb`) has no row in his
  team's Passing table, `newQbRows()` finds his rows in another team's Passing and Rushing tables
  and puts them first, tagged "with ABBR" (`r.from`; season stats with his old team). Matchup
  page and print only. Same on the NFL site, which uses `heroQb()`.

## This Week's Matchups filters

- **Find a team**, the **Conferences** dropdown (first option "Conferences" = every game; same on Weekly Edges) and
  **Top 25 only**, left of the packet buttons. The NFL board has the same search and a
  Conferences dropdown (AFC/NFC and their divisions) in the same spot.

## Weather watch (Jan 1, 2027)

Ryan's call. A panel (`#weatherWatch`, `weather-watch.js`) under the controls row on This Week's Matchups listing the games with wind or
rain in the forecast, each row opening its matchup:

- **Wind:** 10+ mph at the hour nearest kickoff, as the value boards count wind, strongest first, with
  gusts; 15+ mph in amber. The number is rounded first, so it agrees with the game's card.
- **Rain or snow:** a 50%+ chance in any hour from kickoff through three hours later (Ryan's cutoff),
  or 2+ mm of rain or any snow over those four hours (the value board's wet game). It shows the highest
  hourly chance, so it can be above the card's, which is the kickoff hour's.
- Every outdoor game on the page that hasn't started, whatever the filters. The Bowls and Playoff tabs each list their own.
- Six rows a column, then "Show N more". No games to come: no panel. Nothing found, or no forecast: it says so.
- **Information only:** it never feeds the model, a pick or a stake. Screen only, never printed.
- `weather-watch.js` is the same file in rhyman7/nfl, rhyman7/cfb and rhyman7.github.io: change all
  three together. `weather.js` asks Open-Meteo for the extra fields in the call it already makes.

## Game order: finished games last (Dec 20, 2026)

- This Week's Matchups shows live games first ("Live now"), then the games still to play by
  kickoff, then a **Final** group with every finished game (by kickoff). A game is finished when
  ESPN's live feed says so (`state === "post"`) or the data file has its final score. It moves
  down as soon as the live feed marks it over. When every game shown is over (a past week), there
  is no Final group and the week keeps its day and time groups. The +EDGE cards and the printed
  rows use the same order. Ryan's call, Dec 20, 2026. Same rule on the CFB site (its Playoff tab
  too) and on both basketball sites: change all four together.

## Printing and PDFs

- **Kickoff forecast in the PDFs** (Nov 16, 2026): outdoor games show the kickoff-hour forecast
  (Open-Meteo, same wording as the site: "Partly cloudy, 45° at kickoff, 15% chance of rain, wind 11 mph")
  in the Weekly Matchup Report's game header (under the venue; `kickoff_wx()` in the shared
  `build_report.py`, fetched at build time, venue city geocoded like `wxGeocode()`) and in the printed matchup's info bar
  (`print.html` loads `weather.js`; `initPrintAll()` waits up to 8 seconds for `startWeather()`, which now returns a
  promise). Best-effort: a failed lookup leaves the forecast out, never fails the build. Every browser lookup
  in `weather.js` goes through `wxFetch()`, which gives up after 6 seconds, so a slow service can't stall
  the build's wait for the network to go quiet.
- Anything screen-only gets `class="no-print"`; print rules live in `@media print` in
  `style.css`.
- A matchup prints on **two landscape pages** (header, Head to Head and pace; then both team
  cards with usage). `print.html` is every game this week, two pages each (`?games=<ids>`
  for some). **It has no button anymore, but don't remove it**: the Build PDFs Action renders
  it into `pdf/matchups.pdf`, the packets' "Printed matchup".
- The **EPA page's quarterback line is this week's starter**: the build writes him into
  `data/epa.json` from `overrides/qb_starters.json` (`build_data.epa_ratings`). The shared part of
  `epa.js` also accepts a `SITE.qb` hook (Nov 25, 2026), which only the NFL site defines.
- The **EPA page always has both "Print all" and "Download PDF"** buttons (`epaPrintBtn`,
  `epaPdfBtn`). Print all is every game (one landscape page each), then the board, the
  ratings and the method; Download PDF is `pdf/epa.pdf`.
- `pdf/epa.pdf` is built by `scripts/build_pdfs.py` (headless Chromium via Playwright; the page runs in `America/New_York` with locale en-US, since GitHub's runners are on UTC, so kickoff times print in ET) in the
  **Build PDFs** Action, which runs when the data or a print layout changes, and daily after the
  college value board updates. `pdf/manifest.json` says which week it's for; the link only
  shows when it matches the week on the page. There are no per-game matchup PDFs (50+ games a
  week); the game packets below cover that. Don't hand-edit anything in `pdf/`.
- **Bowl and playoff reports are separate (Ryan, Dec 18, 2026).** The college postseason (week 20)
  is two Weekly Matchup Reports, like the site's two tabs: **Bowls** and **Playoff**. Each holds only
  its own games and only its own teams' players, in the game pages and in Best Overall Matchups,
  Likeliest TD Scorers and Highest Floors; nothing is shared. A Playoff game joins once both teams
  are set. Playoff reports (the college Playoff report and the NFL's Wild Card to Super Bowl weeks)
  **leave out the season-record pages** (Best Overall record, Best Overall on the ladder, Touchdown
  tracker), which list every team's past picks; the Bowls report and regular-season reports keep
  them. Stats stay regular season only. Code: `PARTS`, `part_games()`, `report_parts()` and
  `is_playoff()` in `scripts/build_report.py`. `build_packets.py` writes the first report with games
  as `pdf/report.pdf` and the second as `pdf/report-playoff.pdf`, and `packets.json` lists them
  under `sets` (title, report file, `slate` pages) with each game's `set`; `packets.js` takes a
  game's report page and the whole-week pages from its own set, so a packet printed from the Playoff
  tab holds only Playoff pages. Other weeks have one report and no `sets`. Tested in
  `tests/test_report_parts.py` (the same file in rhyman7/nfl and rhyman7/cfb).
- **Game packets** (`packets.js`, `scripts/build_report.py`, `scripts/build_packets.py`,
  `scripts/report.css`, `vendor/pdf-lib.min.js`). For every game, four parts back to back:
  the Weekly Matchup Report page, the printed matchup, the EPA matchup page and the value
  board's matchup. Each matchup page has **Print packet / Save packet** (that game's four parts).
  When the week has no unplayed games, `build_packets.py` logs it and exits cleanly, leaving the last packets as they are
  (Dec 14, 2026; the Build PDFs workflow used to fail every run on an empty slate).
- This Week's Matchups has only **Print packets / Save packets** (no Print all, Download PDF or
  report buttons). Pressing one puts a checkbox to the left of every game that has a packet
  (all unticked), **Select all** above the list (it ticks the games the filters show) and a
  **Print / Save** button at the bottom left, under the checkboxes. Ticks survive filtering
  and live redraws. That button opens a dialog listing eight reports, all unticked: the four
  per-game parts, then the report's four whole-week pages, **Best Overall Matchups**,
  **Likeliest TD Scorers** ("Most Likely to Score a TD" in the report, with the TD tracker after it),
  **Highest Floors** (Nov 7, 2026) and **Coming Off a Bye** (Nov 13, 2026), added once at the end.
  **Print / Save** builds the ticked reports for the ticked games; **Print All / Save All**
  builds all eight (leaving out any whole-week page that isn't in the week's files).
  `build_packets.py` records those pages in `packets.json` under `slate` (`best`, `td`, `floors`,
  `bye`), finding each by its heading; until a build has written one, its row is disabled.
- **Coming Off a Bye** (Nov 13, 2026) is **NFL only**: Ryan decided to leave it off the CFB
  report. It is built from `data.json`'s `byeTrends` (rhyman7/nfl `scripts/bye_trends.py`). This
  site's data has no `byeTrends`, so the shared `build_report.py` leaves the page out and
  `packets.js` doesn't list the row; the CFB dialog shows seven reports as before.
  `build_packets.py` writes `pdf/report.pdf`, `pdf/matchups.pdf`, `pdf/value-board.pdf` and
  `pdf/packets.json` (which pages of each file belong to each game); `packets.js` assembles the
  packet in the browser with pdf-lib, so each week's pages are stored once. The buttons only
  show when `packets.json` is for the week on the page. A part with no page for a game is left
  out of that packet and listed under `missing`.
- **Highest Floors** (the report's last two pages, Nov 7, 2026): the 15 highest every-game floors
  at each position among the week's games, read from the value board's `players[].floor` in
  `docs/data.json` / `docs/cfb/data.json` (a checkout next to this repo, as for the feed): QB
  passing, QB rushing, RB rushing, RB rushing + receiving, WR receiving, TE receiving, each with
  player, team, floor and games. Quarterbacks are each team's projected starter (most projected
  pass attempts); players the board has ruled out are left out. Without the board's floors for
  the week the pages are skipped and the packet row stays disabled.
- **Best Overall record** (the page after Best Overall Matchups, Nov 14, 2026; it travels with the
  Best Overall Matchups packet row). `build_report.py` keeps `data/best_overall.json`: each week's
  list as it stood at each team's kickoff (a team that has kicked off keeps its pick; teams yet to
  play are rewritten on every build), with the version that made it (`board` = value board lift,
  `rank` = the fallback by defense rank). Once a pick's game is in `data.json` it is graded on his
  main yardage stat (QB passing, backs rushing + receiving, WR/TE receiving) against his per-game
  average going in, taken from his own game log, and the result is frozen. The page shows the last
  graded week's list and the season; the bar it quotes (other regulars beat their own average
  about 41% of the time) is `BEST_BAR`, from the Project doc
  `claude/best-overall-matchups-analysis-2026-11-14.md`. The **Build PDFs** Action commits the file
  with `pdf/`; don't hand-edit it. **The records check (Outstanding tracker F34, Jan 2, 2027):** Build PDFs runs
  `scripts/records_check.py` right before it pushes, and the **Records check** Action on pull requests: a graded pick
  may not change or go, and its grade must fit the yards and average saved with it. If it stops, nothing is pushed
  and the run ends red. An approved correction (Ryan's dated decision) adds `data/corrections/<name>.json` in the same
  commit, with `files`, `decision` and `date`. Rules: `scripts/records_rules.py`; `records_check.py` is the same file
  in rhyman7/fb-value-board, bb-value-board, prop-ladder, nfl and cfb: change all five. Weeks before Nov 14, 2026 were read back from the printed
  reports, then on Nov 14, 2026 **rebuilt with the rules as they stand after the running-back fix**
  (`"source": "rebuilt"`): today's `build_report.py` run on `data/` and the value board's
  projections as they stood before each kickoff (the board's last same-week projections for a late
  game it had already moved past). The lists printed at the time are kept under each week's
  `printed`. A week holds more picks than the list's length because the list is redrawn as games
  finish and projections move, and each team's pick is taken at its own kickoff; the page's table
  shows the first `BEST_ROWS` (32). A new season starts a new file.
- **College postseason picks: per game, graded from the value board, bowls never count (Dec 20, 2026;
  Ryan; Project doc `claude/plan-bowls-out-of-record-2026-12-20.md`).** In week 20 a pick is kept per
  game, keyed `TEAM|ESPN game id`, so a Playoff team's later round no longer overwrites its earlier
  pick; each carries `gid` and `round`, and a bowl pick `bowl: 1`. Picks logged before (keyed by team)
  get the team's first week-20 game kicking off after the pick was written (`_post_rekey`). The
  dashboard's game logs stop at the regular season, so these picks grade from the value board's
  frozen week-20 box scores (`load_post_box`: `docs/cfb/archive/<season>_w20.json` "actuals", read from
  the value-board checkout the Build PDFs Action already makes). College bowls are graded but left out
  of every Best Overall record (`counts`: the track page, the record page, the ladder page); Playoff
  picks count, every round. A Playoff pick written over by its team's next round before this change
  was not recovered. `build_data.postseason_round` names a game a Playoff game when its note contains
  "College Football Playoff", "CFP" or "Semifinal" (the 4-team era's semifinals carry bowl names), not
  only when it starts "College Football Playoff". The NFL is unaffected (`postseason()` is college week
  20 only). Tests: `tests/test_postseason_picks.py` (same file in both repos).
- **Ladders on Best Overall** (Nov 14, 2026). The value board's feed carries each player's
  yardage ladders (`R`: per book the main line and the next three alternate overs below it).
  Under each Best Overall pick the report prints his ladder at DraftKings and FanDuel
  (`ladder_row`): passing yards for a quarterback, receiving yards for a WR/TE, and **rushing
  yards for a back**, since the books post no rushing + receiving ladder (`LADDER_STAT`). The
  record keeps the ladder with the pick (`lad`) and, once graded, his yards on that stat (`ly`).
  The **Best Overall on the ladder** page (after the record, same packet row) shows the live
  record by rung (picks, hit rate, break-even rate, flat return on overs; a pick's two books are
  averaged) next to the fixed backtest table `LADDER_BACKTEST` (Project doc
  `claude/best-overall-lower-rungs-check-2026-11-14.md`). Both sides also show the same bets with a
  **profit boost** (return at 30% and 50%, and the boost that brings the return to zero; a boost
  multiplies the profit on a win; backtest figures from
  `claude/best-overall-boosts-on-rungs-2026-11-14.md`). Ladders for NFL Weeks 8-10 and college
  Weeks 10-11 were added from the board's prop logs (latest pull before kickoff).
- **How this week's picks did when they made the list** (the page right after the list, same
  packet row; Nov 14, 2026). One row per pick on this week's list, from `data/best_overall.json`:
  the weeks he was listed, and in **those weeks only** how often he beat his average, beat the
  board's projection, and went over the main line and each of the three rungs below it. A week he
  was not on the list never counts (Ryan's rule). A player with no graded listing reads "First
  time on the list this season".
- **Green names for Best Overall picks** (Nov 15, 2026). A player on this week's Best Overall
  Matchups list has his name highlighted in green (`.bo`, the Good spots label's green) wherever
  he appears in the report: Good spots (with a **Best Overall #N** chip), Long plays,
  the TD list and Highest Floors (matched on name and team). The list is worked out before
  the game pages are written so they can mark it. The cover's How to read this explains it.
  **Touchdown watch is the exception**: there green marks players on the Most Likely to Score a
  TD list, with a **TD List #N** chip (`td_rank`), and Best Overall picks aren't marked unless
  they are on that list too.
- When the value board's feed isn't there at build time, Best Overall Matchups prints a
  **Fallback version** note (ranked by defense rank, which has little record of predicting who
  beats his average).
- **A back's receiving comes from his game log when he isn't in the receiving table** (Nov 14, 2026).
  The dashboard's receiving table lists only each team's top seven by yards, so most backs aren't
  in it. `build_report.py`'s `roster()` fills in his catches and receiving yards per game from his
  log, so "scrimmage yds/G" (and the catches part of his production) counts both, as the value
  board's projection does. Before this a back's lift was overstated by his receiving yards.
- **A quarterback's passing average in the report counts his starts only** (Nov 14, 2026): the
  games in which he threw at least half his team's passes (`roster()`, `team_att()`). The value
  board projects a start, so relief appearances overstated a new starter's lift. Shown as
  "156.3 pass yds/G in 6 starts" when it differs from his games played. Used for the lift and the
  Best Overall record; the production score still uses the passing table.
- **Late games read the board's previous-week feed** (Nov 14, 2026). The value board moves on to
  the next week before this week's last game, so `load_feed` tries `docs/feed/<league>.json`, then
  `docs/feed/<league>_prev.json` (the board's last feed for the week it left, written by
  `nflmodel/dashfeed.py`). The site's pages do the same (`loadBoard` in `app.js`), and drop the bets
  the old feed flagged, since their prices are from the board's last build of that week.
- The **Weekly Matchup Report** is rule-based and built from `data/data.json` plus the injury
  tags in `data/injuries.json` (good and tough spots per game, Best Overall Matchups, Most Likely
  to Score a TD). Players listed out, doubtful, IR, PUP or suspended are left out of the picks and
  named in the game read; questionable players stay in with a Q tag. It reads both files' shapes
  (NFL: ESPN's; CFB: `scripts/injuries.py`'s), and without the file it says there's no injury data. `build_report.py`,
  `build_packets.py` and `report.css` are **identical in both repos**; change them in both.
- The value board's pages come from a checkout of rhyman7/fb-value-board (its Matchups view,
  Print all). If that board's print layout or game ids change, check the packets still map
  every game (the Action log prints the counts and any missing parts).
- If you change the print layout, check the page count still comes out right.

## Cache busting

- After changing a CSS or JS file, bump its `?v=` value on the `<link>` / `<script>` tag in
  **every** HTML page that loads it. The value is the change time, `YYYYMMDDHHMM`
  (e.g. `app.js?v=202610162100`). Only bump the files you changed. `app.js` is on every page.

## Data

- **Source:** [sportsdataverse/cfbfastR-cfb-data](https://github.com/sportsdataverse/cfbfastR-cfb-data)
  (ESPN-derived parquet files, downloaded from raw.githubusercontent.com, no API key) and
  the season schedule CSV from `cfbfastR-cfb-raw` (upcoming games, AP ranks). The file list is
  `FILES` at the top of `scripts/build_data.py`. Lines: ESPN in the browser, the cfbfastR
  consensus line (rounded to the half point) in the weekly data.
- **Scope:** every FBS team. Stats: the current season's **regular season only** (ESPN season
  type 2, which includes conference championships and Army–Navy, excludes bowls and the CFP),
  completed games only. **Postseason** (Dec 14, 2026): bowls and the CFP (season type 3, ESPN
  week 1) are on the schedule as **week 20**, the value board's postseason number, so the site's
  week matches the board's feed. The site shows week 20 as two tabs, **Bowls** and **Playoff**
  (`?set=playoff`; the Playoff tab groups games by round). Each game has `round` ("Bowl" or the
  playoff round; null in the regular season). An unset playoff side is `{name: "TBD", tbd: true}`;
  its matchup page shows only the header. Live scores and lines ask ESPN for season type 3, week 1.
  Code: `POSTSEASON_WEEK`/`in_scope()` in `scripts/build_data.py`, `POST_WEEK`/`weekName()`/
  `weekTabs()`/`renderPlayoff()` in `app.js`, `espnWeekQuery()` in `live.js`.
  The Weekly Matchup Report for week 20 is two reports, "Bowls" and "Playoff" (`week_label()` and
  `report_parts()` in `scripts/build_report.py`, the same file as the nfl repo's; see "Bowl and playoff
  reports are separate" above). Stats are built from scratch each run.
- **Build:** `python scripts/build_data.py` from the repo root writes `data/data.json`,
  `data/epa.json` (via `scripts/epa_ratings.py`, when play-by-play downloads),
  `data/season.json` and the `data/weeks/<N>.json` that changed. `scripts/situational.py`
  is called from it. Run with the default `--out` so it can keep this week's `lineOpen`.
- **The data update is a daily scheduled task** (9:35 AM ET, August through the national championship in late January;
  widened from August–December on Dec 15, 2026 for the bowls and the CFP) following
  **WEEKLY_PROMPT.md**, which lists the steps and the checks before publishing: it rebuilds
  the data, refreshes the injury tags (`data/injuries.json`) and the starting-QB list, and
  reports injury, QB and weather news. **WEEKLY_PROMPT.md is the task's instructions** (Nov
  25, 2026): the scheduled task's own prompt only gets the repo, says to read that file and
  follow it, and lists the addresses it may fetch. So a change to what the task does is an
  ordinary pull request on WEEKLY_PROMPT.md; nobody retypes the task.
- **Web addresses in the task.** In scheduled runs WebFetch only opens an address that
  appears word for word in the conversation (the task text or a search result); an address
  built from a pattern, or one a subagent reads from a file, is refused with
  PROVENANCE_REQUIRED. So the task's prompt repeats every Covers team page as a full address
  (the list at the end of WEEKLY_PROMPT.md, which is the copy to edit and review), plus the
  two weather pages and the live `data/data.json`. **If a Covers address or a weather page
  changes, change it in WEEKLY_PROMPT.md and in the task's prompt**; nothing else in the
  prompt needs touching. The Value Boards daily check's prompt carries the same Covers list.
  In the run,
  the main session reads Covers itself (subagents only do web searches), and the weather
  comes from the cleatz page named in the task, not from built Open-Meteo addresses.
- **WEEKLY_PROMPT.md must match the site.** When a change adds, renames or removes a page, a
  data file or a `data.json` key, update WEEKLY_PROMPT.md in the same PR (its page list,
  "data.json shape" and checks). The task reads the file, so that is the whole change.
- `data.json` keys are read by the pages. Adding a key is fine; renaming or removing one
  needs `app.js` (and WEEKLY_PROMPT.md) updated in the same PR.
- `currentWeek` is the first regular-season week that still has an unplayed game.
- `scripts/epa_ratings.py` is **identical in both repos**. Change it in both, or not at all.
- **Injury tags** have two sources, official reports first. (1) The conferences'
  **availability reports**: the four power conferences for conference games (SEC, ACC, Big 12,
  Big Ten: Wednesday to Friday evenings and a Game Day report 90 minutes to two hours before
  kickoff), the MAC for every game and the American for conference games (a Game Day report three
  hours out); players not listed are available. The Mountain West publishes its own on themw.com
  and isn't read yet; the Pac-12, Sun Belt and CUSA publish none (Nov 2026). The **Fetch
  availability** Action (`fetch-availability.yml`, evenings Monday to Friday, hourly 3-6 pm ET
  Tuesday to Friday for weeknight Game Day reports, and hourly on Saturdays, Aug-Jan) runs `scripts/fetch_availability.py`, which reads all six leagues from the
  vendor app that serves them (app.hdintelligence.com, public JSON, no key; the MAC's "Miami" is
  renamed to the site's "Miami (OH)"), and since Dec 16, 2026 the College Football Playoff's own reports
  (organization `CFP`, read as conference `CFP`; every Playoff team reports three days out, daily, and
  90 minutes before kickoff; bowls outside the Playoff only where a conference reports them) into
  `data/availability.json`: each team's newest report while its game is still ahead, with the
  conference's own statuses ("Exempt" rows, deep-roster players exempt from reporting, dropped).
  The Action then runs `scripts/injuries.py` with no Covers files and commits both files. (2)
  **Covers.com** team injury pages for everyone else, read by the daily update with WebFetch
  (full addresses listed in WEEKLY_PROMPT.md; it skips teams with a live report). A run that reads at
  least one team always commits the file, even with no tag changed, and says so in its message when
  it could not publish with games still to play (Dec 21, 2026).
  `scripts/injuries.py` matches both to players and writes `data/injuries.json` (players keyed by
  `gameLogs` key, plus `unmatched` rows, a `checked` date per team and `reports`: which teams'
  tags come from which conference report). For a team with a live report it drops the Covers and
  news rows (except Covers rows that say out for the season, for a player the report doesn't
  list) and tags the report's players: Out O, Doubtful D, Questionable Q, Probable P, Game Time
  Decision Q, Out (1st Half) P. `app.js` loads it next to `data.json` and sets `r.inj` on
  player rows; if it fails to load, the page works without tags. Tags are superscripts
  (`sup.inj`, O/D/Q/P), dimmed when the player has played since his listing date; the team
  card's Injury report says which source it came from. Never hand-edit `data/availability.json`.
- **Not available for college:** referee tendencies and fantasy points. Don't add NFL
  features that depend on them without a source.

## Player props (later)

- Player prop odds are being tested on the NFL site first (The Odds API, free plan). This
  site has none yet. When they come here, follow the NFL repo's setup (an Action with the key
  as a repository secret, credit budget checked first) and update this section.

## Typical (Nov 18, 2026)

- **Typical** is the value board's 50/50 yardage for a player this week (its feed, `t`; built by
  `nflmodel/typical.py` in rhyman7/fb-value-board): he is as likely to finish above it as below
  it, and the board's projection, an average, sits a little higher. The label is "Typical"
  (Ryan's choice).
- **On screen:** the team card's Passing, Rushing and Receiving tables get a Typical column after
  Yds/G (`typicalOf` and `playerTable` in `app.js`) in the current week, whenever the board has it
  for anyone in the table. No feed, another week, or nobody with a number: the column is left
  out. The same tables print in the matchup PDFs and packets.
- **Weekly report:** wherever a player line says "board N", it reads "board N, typical M" (a
  back's is his rushing and receiving typicals added, like his projection).
- Display only. Same change on both dashboards.

## Testing a change

- **Report spread test (Dec 15, 2026, open item D12).** `python -m pytest tests -q` builds the
  matchup report (`scripts/build_report.py`) from a copy of this repo, with no network, and checks
  that every upcoming game's Spread cell names the favored team: the NFL file stores spreads
  + = home favored, the college file - = home favored, and the report prints "<favored> -<points>".
  It also flips one stored sign and checks the favorite flips. The Smoke test Action runs it first.
  `tests/test_report_spread.py` is the same file in rhyman7/nfl and rhyman7/cfb: change both.
- **Report lines from the value board (Dec 16, 2026).** When this site's data file has no spread or total
  for a game (cfbfastR posts none for bowls), `scripts/build_report.py` takes the value board feed's
  market line (`mkt_spread`, + = home favored, flipped; `mkt_total`) for the matchup report and the
  packets. A line the data file has is never replaced. The live pages are unchanged (they fill lines
  from ESPN). Tested in `tests/test_report_spread.py`.
- **Bowl lines in the data file (Dec 16, 2026).** cfbfastR's `matchup_line` has none for bowls, so
  `scripts/build_data.py` (`board_lines`) fills a this-week game's missing spread or total from the value
  board's feed (`docs/feed/cfb.json` from a checkout next to this repo, else
  https://rhyman7.github.io/fb-value-board/docs/feed/cfb.json; same season and week only; `mkt_spread`
  flipped to the home team's line). A cfbfastR line is never replaced; filled games carry
  `"lineSource": "board"` and the build notes say how many. The printed matchup page and the packets
  read the data file, so they show the line too. Tested in `tests/test_board_lines.py`.
- **One download of `data/data.json` (second review F40, Dec 29, 2026).** The PDF buttons
  (`packets.js`) need only the week `data.json` is for and whether it has the bye table. They take
  both from `DATA_READY`, a promise the page's loader (``init()` in `app.js``) fills from the copy it has just
  loaded; until F40 `packets.js` downloaded the whole file a second time on the slate and every
  matchup page. A script that needs something from `data.json` waits for the loader, it does not
  fetch the file again. `packets.js` is the same file in rhyman7/nfl and rhyman7/cfb. `DATA_READY` also carries the
  loaded file itself (`data`, read only): `ratings.html`'s example and `learn-explain.js` take the teams
  from it, so that page downloads the file once, not three times (same day). A page with no loader
  (EPA explained) still fetches what it needs.
- **Smoke test (added Nov 25, 2026).** `python scripts/smoke.py` loads the pages listed in
  `smoke.json` in headless Chromium, from this checkout, and fails on a script error, a missing
  script or stylesheet, a table with too few rows, or "undefined"/"NaN" showing on a page. The
  **Smoke test** Action (`smoke.yml`) runs it on every pull request and on `main` when a merge
  changes page code; data-only commits don't start it. A red run on a pull request means don't
  merge. If a page is added, renamed or removed, or an element it checks is renamed, update
  `smoke.json` in the same change. The counts are set for the season; out of season, lower any
  that an empty schedule would trip. The Weekly Edges prop tables pass with 1 row or their
  "feed isn't available" note (Dec 14, 2026): late in a week the value board's feed holds only
  the players still to play, and a playoff week has few games. `scripts/smoke.py` is the same file in rhyman7/nfl, rhyman7/cfb, rhyman7/nba, rhyman7/cbb, rhyman7/fb-value-board, rhyman7/bb-value-board and rhyman7.github.io: change it in all seven (second review F36, Dec 29, 2026: the three basketball repos added, and a `follow` may carry its own `follow` and be `optional`).
- Serve the repo root locally (`python -m http.server 8000`) and load the pages you touched at
  desktop and phone widths with no console errors. ESPN and Open-Meteo may be unreachable in a
  sandbox; the pages should still load. WEEKLY_PROMPT.md step 5 has a fuller page checklist.
- For a phone-layout change: screenshot the pages at 390px wide, and confirm the desktop (1280px)
  and print renderings are pixel-identical to `main`. How to Read opens a random game, so its
  height can differ between loads on its own.
- For anything touching print: print a matchup and the EPA page to PDF and check the page count.
- Do the same check on the NFL site for the matching change.

- **Value board link (Nov 26, 2026).** "Open on the value board" on a matchup opens the board's
  game page for that game (`#<board game id>`: how the spread is built and every book's price), not
  the board's copy of the matchup. The board's game page links back with "Full matchup on the
  dashboard".

## Browser tab titles (Nov 28, 2026)

One pattern on every page (one-page-frame step 7): "Page · League · +EDGE", in sentence
case, with the league's own home page as "League matchups · +EDGE". The titles set in
script (the week or day in view, a matchup's teams) follow it too. The printable pages
(`print.html` and the print title set in script) and the PDF report keep their own titles, so
nothing printed changes.

## The sweep, round 2 (Nov 28, 2026)

Ryan's choices (step 7 of the one-page-frame plan): labels and notes up to 13px, buttons and
controls to 44px on a phone, a Back to top button, and filters that stay in view. The rules are
the block "The sweep, round 2" near the end of `style.css`, identical on both dashboards, and
**screen only: every printed page was compared and is unchanged**.

- **No label or note under 13px.** The block lists the classes (the line under each game, flag
  text, key lines, captions, column heads, chart labels) with `!important`, because their own
  rules are spread through the file. A new label class under 13px should be added to that list.
  Numbers in dense tables (rank chips, W/L tags, capped values, trend arrows) keep their size.
- **On a phone, buttons and controls are 44px tall** (EPA game buttons and picker, sort buttons,
  Print). Player and team names inside tables are not changed.
- **On a computer the controls row under the title stays in view** while the page scrolls
  (`position: sticky`), except on How to read.
- **Back to top** comes from the shared `site-bar.js` (rhyman7/rhyman7.github.io), not this repo.

## The +EDGE look (Nov 29, 2026)

Step 3 of the +EDGE redesign (Ryan approved the mockup "+EDGE look and feel" on Nov 29). The
rules and shared pieces are rhyman7.github.io's `DESIGN.md` ("The +EDGE look") and `/site.css`.
This Week's Matchups, the matchup page, EPA and Weekly edges are in the look: their `site-bar.js`
tag has `data-look="edge"`, which puts `edge-look` on `<html>`. The other pages move later, one at
a time.
The NFL site has the same change; its `CONVENTIONS.md` section of the same name describes every
section, and this one only notes where college differs.

- **Files:** `edge.css` (identical on both sites) and `edge.js` (identical except the `EG_LG` block
  at the top: how a game names its teams, team colours by school name, `teamGames`, the header's
  `qb`, injuries from `injOf()`, the board game found through the feed's ESPN-id key). Change both
  sites together. `edge.js` loads after `teamcolors.js` and before `app.js`. Screen only and display only.
- **Paper is unchanged:** the matchups list draws the old rows as well (`.eg-print-only`), which
  print and come back while games are picked for packets. Checked by printing a matchup and This
  Week's Matchups to PDF against `main` (pixel for pixel).
- **Ranks are out of the FBS teams** (138 now). Rank badges take their colour from the share of
  the pool, so 1st to about 26th is green and the bottom fifth red; the matchup tiers are quarters
  of the pool.
- A game against a team outside FBS keeps the page as before (no new sections), since one side has
  no stats. The +EDGE strip and prices show only for games the value board covers.
- `breakdown.js` folds its panels at every width in the look (`bkFolds()`), as on the NFL site.
- **EPA and Weekly edges** (Nov 30): `epa.js`'s shared section and `edge.js` are the NFL's. With
  more than 40 teams the team map draws dots and labels only the picked game's two teams; the
  game picker stays the dropdown. Weekly edges' hooks are in `app.js` (`gameBoard()` and
  `propBoards()` hand their model to `egEdgeBoard()` and `egEdgeProps()`): team colours by school
  name, the AP rank beside the name, "Early pass %" for the pass tag, no referee, and no books'
  line on the player cards (`egEdgeProps(model, false)`), since college props aren't priced.
  Print both pages to PDF against `main` after a change.

## The +EDGE look on the Learn pages (Nov 30, 2026)

Ryan approved the Learn mockup on Nov 30. How to read matchups, EPA explained and Ratings explained
load the bar with `data-look="edge"`. Everything added is **screen only and display only**: every word
of each page stays in it, and print is pixel-identical to before (checked against main at Letter size).

- **Files:** `learn-edge.css` (identical on both sites; its `@media print` block hides the new pieces and
  keeps the page white), `learn-edge.js` (How to read; identical on both sites) and `learn-explain.js`
  (EPA explained and Ratings explained; identical except the `LX_LG` block at the top). Change them on
  both sites together.
- **How to read matchups** walks through the matchup page as it looks in the +EDGE look, in seven steps
  (Game header, Overview, Matchup, Players, Usage, +EDGE prices, More on this game), with numbered pins
  and notes beside each. The pictures are drawn by the matchup page's own code (`edge.js`, and
  `renderBreakdown` from `breakdown.js`), so they change when it does; `how-to-read.html` now loads
  `edge.css`, `breakdown.css`, `edge.js` and `breakdown.js` for that. The header step reuses the old
  walkthrough's header picture and notes; the Overview notes are the Game breakdown notes. The old
  section-by-section walkthrough stays in the page and prints as before; on screen it folds behind
  "The full walkthrough". `how-to-read.js` calls `lsDraw(g)` after it draws a game. The Game breakdown
  notes section's id is now `learn-breakdown`. If a matchup section is added, renamed or changes its
  classes, update the steps and pin selectors in `lsSteps()`.
- **"Model chance", not "True prob" (second review F48, Dec 29, 2026).** The +EDGE price cards and their "How to read" notes (`edge.js`, `learn-edge.js`) label the value board's chance "Model chance", the boards' word since B16. Same change in rhyman7/nfl.
- **EPA explained** gets jump chips (the page's own contents list, plus One play and This week), the
  worked play drawn on a field (from the numbers in the page), the Why list as cards, "Where every
  team sits this week" from `data/epa.json` (offenses or defenses), and folds for "adjusted", Reading a
  game, and the routine and limits. A link to a folded section opens it.
- **Ratings explained** gets the four definitions as cards, the example team's SRS drawn as offense plus
  defense, every team on one SRS line, a two-team picker for the rough point spread (from
  `data/data.json`), and the last section folded.

## The two-part site (Dec 12, 2026)

The site is split into Stats and Value Boards (rhyman7.github.io CONVENTIONS.md, "The two-part bar").
This dashboard is on the Stats side: its pages' eyebrows read "Stats · CFB" ("Learn · CFB" on the
explainers) and carry no "New here?" link. On This week's game cards the two sides of the +EDGE
win-chance bar must be told apart: `egBars()` in `edge.js` gives the home side its other colour (or
grey) when the two teams' bar colours are too close (`egClose`, RGB distance under 90). The cards'
numbers are unchanged.
