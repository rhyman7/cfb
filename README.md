# CFB Matchup Dashboard

**Live site: https://rhyman7.github.io/cfb/**

College football version of the [NFL Matchup Dashboard](https://github.com/rhyman7/nfl):
a static GitHub Pages site showing a side-by-side offense/defense breakdown for
any two **FBS** teams — record, SoS/SRS/OSRS/DSRS, rush/pass yards-per-game
gauges with FBS rank, TD and points per game, top passers/rushers/receivers,
and how each defense performs against RBs, receiving RBs, TEs and WRs.

## Pages

- **`index.html` — This week's games.** The current week's slate grouped by
  day (live games first, finished games last), with kickoff time, TV, venue, records and AP Top 25 ranks. Filter
  by conference, Top 25, or team name. Click a game to open its matchup.
  The slate is a board with one row per game: both teams (a block in the
  team's color, record and conference), the spread, the total, implied team
  totals and the venue, in fixed columns so the lines read straight down. A
  spread or total that has moved shows what it opened at underneath, and the
  venue line carries the game-time forecast (see below). Once a game starts,
  scores join the teams and the implied column shows the game's status.
  Team colors come from `teamcolors.js` (every FBS and FCS team's primary and
  secondary color, from ESPN's team list); the type is Archivo, loaded from
  Google Fonts. A team's block is lettered in its secondary color: as listed
  when it can be read on the primary (3:1 for the big lettering, 4.5:1 for the
  small lines). A lighter secondary that falls short is nudged lighter in the
  same hue; a black secondary, or one too dark to read on the primary, is set
  in white. Lettering is never black.
- **`matchup.html?game=<ESPN game id>` — One game.** A game header (records,
  AP rank, QB, SRS, kickoff, venue, indoors/outdoors, spread, O/U), a Head to
  Head section comparing each offense with the other defense (FBS ranks, with
  an edge called when one side is at least one FBS standard deviation better), then both teams' full stat cards. The header shows the kickoff forecast
  (outdoor games) between the venue and the spread/O-U, and uses the same
  current ESPN line as the slate. Prints
  on two landscape pages.
  Non-FBS opponents show a short note instead of stats.
- **`print.html` — Print all.** Every game this week (or `?games=<ids>`), two
  landscape pages per matchup, and brings up the print dialog. No button links to
  it anymore; the PDF build uses it for the packets' printed matchups, so keep it.
  Each matchup page still has its own Print Matchup button.
- **`epa.html` — EPA** (with `epa.js`), linked left of Weekly Edges.
  Opponent-adjusted EPA: pick a game from the dropdown for Head to Head panels
  (adjusted EPA / play, pass and rush EPA, early-down pass EPA, success rate, ranked
  among FBS teams, edge at one standard deviation) and both teams' cards (raw vs. adjusted rank, QB
  EPA / dropback, pace, neutral pass rate, regression flags). Below that: the EPA line
  and total against the current market for every game, a sortable ratings table for
  every FBS team, and a walk-forward check against closing lines. **Print all** prints
  every game (one landscape page each), then the board and the ratings; **Download PDF**
  is `pdf/epa.pdf`, built by the **Build PDFs** workflow (`scripts/build_pdfs.py`)
  whenever the data or the page changes, and shown only when it's for the week on the
  page. The ratings are `data/epa.json`, written by `scripts/build_data.py` with
  `scripts/epa_ratings.py`: garbage time dropped by score (a lead over 43/37/27/21 points
  in quarters 1–4), FCS opponents pooled into one team, a ridge regression on offense,
  defense and home field (2.5 points; none at neutral sites).
- **`epa-explained.html` — EPA Explained**, linked right of EPA: what EPA is, why it
  beats yards and points, what "adjusted" means here (score-based garbage time, FCS pooled),
  how to read every part of the EPA page, and its limits. Its example uses the current #1 FBS
  team in net EPA from `data/epa.json`; the rest is static.
- **`edges.html` — Weekly Edges.** A game board for the week's games sorted
  by kickoff (current spread and O/U, implied team totals, line move since the
  week's first update, and the net EPA edge: which team's offense EPA/play minus
  defense EPA/play allowed is better, and by how much), with conference and
  Top 25 filters. Below it, prop tables (QB pass yds, RB rush yds, WR
  rec yds, TE rec yds) list regulars (at least half the team's games) in
  FBS-vs-FBS games whose value board projection is above their season average:
  the average, what the opponent allows (raw, with its rank, as context), the
  board's projection and the gain over the average, top 10 by projection.
  "new role" marks a projection 1.5 times the average or more. Names open the game log.
- **`ratings.html` — Ratings explained.** Plain-language definitions of SoS,
  OSRS, DSRS and SRS, how to use them in a matchup, and how this site
  calculates them. Its example uses the current top-SRS team from
  `data/data.json`; the rest of the page is static. Linked from the main
  page's top nav.
- **Game packets** — on This Week's Matchups, **Print Packets / Save Packets** puts a
  checkbox beside each game (with Select all); the Print/Save button at the bottom then asks
  which of six reports to include: the four per-game parts below, plus the Weekly Matchup
  Report's two whole-week rankings (Best Overall Matchups, Likeliest TD Scorers), added once
  at the end. **Print All / Save All** includes all six. Each matchup page has
  **Print packet / Save packet** for that game. A
  packet is four parts back to back: the game's Weekly Matchup Report page (good and tough
  spots, from `scripts/build_report.py`), the printed matchup, the EPA matchup page and the
  value board's matchup (rhyman7/fb-value-board). `scripts/build_packets.py` builds the source
  PDFs and `pdf/packets.json` in the **Build PDFs** workflow; `packets.js` stitches the pages
  together in the browser (pdf-lib, `vendor/`). The buttons show once the packets are for the
  week on the page; a game the value board doesn't model gets a three-part packet.

**Player game logs.** On every team card, each player name in the Passing,
Rushing and Receiving tables is clickable. Hovering (on a computer) shows a
tooltip with that player's week-by-week stats for that table and the opponent;
clicking or tapping opens a panel with the full game log (result, then the
passing, rushing and receiving columns the player has stats in). The tooltip's **Rnk** column is the opponent's rank against the player's position coming into that week (vs WR, TE, receiving RB, rushing RB, or pass defense for a quarterback), not its rank now; see CONVENTIONS.md. A **Long** column shows the longest reception that game for WRs and TEs and the longest rush for RBs (hover popup only). The last row is this week's opponent with its rank coming into this week. Close it with
Esc, the ✕ button or a click outside. On phones a tap opens the panel directly
and wide tables scroll sideways inside it. Neither shows up when printing. A log
only includes games played for the team on that card, so it matches the table
averages. The logs live in `gameLogs` in `data/data.json`, keyed
`ABBR|athlete_id`; each player row carries a `log` key pointing to its entry,
and zero-value stats are left out of each game. The ESPN box scores have no
targets, so the log table shows receptions, yards, TDs and Y/R; targets from
play-by-play are in the log data for the prop check.

**Team games and box scores.** FBS team names in the matchup header and on every
team card are clickable. Hovering (on a computer) shows the team's games this
season: week, opponent, result, and the team's high passer, rusher and receiver by
yards. Clicking or tapping opens a panel with the same list; pick a game to see
its box score (scoring by quarter, team stats, every passer, rusher and receiver,
scoring plays), which the browser fetches from ESPN using the game's id. If ESPN
can't be reached the panel says so and links to the game on ESPN. The lists live
in `teamGames` in `data/data.json`, keyed by team name, one compact line per team.

**Defense by game.** Hovering the Defense **Pass Yds/G** dial on a team card (tap on a
phone) shows every game this season: the quarterbacks the defense faced, their
completions/attempts and passing yards, and the team total (net passing yards, sacks taken
off, which is what the dial averages). The **Rush Yds/G** dial shows the rushing yards
allowed in each game; hover or tap a game for a second popup with the opponent's running
backs (carries and yards), the other rushers, and a "Sacks and team runs" line when the box
score's sacks make the team total differ. The data is `allowed` on each `teamGames` entry
({pass, rush, passers: [{n, pos, yds, cmp, att}], rushers: [{n, pos, yds, car, td, g}], receivers: [{n, pos, yds, rec, td, g}]}; `g` is the Defense vs position group ("RB", "TE", "WR") behind the Defense vs position popups), from the
ESPN team and player box scores. The Passing table's **Pass Yds / Comp** column is passing yards per
completion (`ypc`).

**Week strip.** Just left of the search box, the top bar lists every regular-season
week, then the postseason as two tabs, **Bowls** and **Playoff** (week 20 in the data; the
Playoff tab groups its games by round), right-aligned so the last week sits beside the search. The current week is
outlined and the week on screen is filled in. A finished week (`index.html?week=N`)
shows that week's games with final scores, and each team's record and AP rank going
into it; a row opens `matchup.html?game=<id>` with the game header and the full box
score from ESPN, and nothing else. A later week shows the schedule so far (kickoff, TV,
venue, records and any line) as plain rows that don't open anything. The conference,
Top 25 and team filters work on every week. The stats, Head to Head, Weekly Edges and
Print all stay on the current week. When the bar is too narrow for one row the page
names shorten, then the strip and search drop to a second row; on phones the strip
scrolls sideways. The weeks (and each week's game ids, so a matchup link finds its week)
come from `data/season.json` and each week's games from `data/weeks/<N>.json` (same shape
as `weekGames`); the site decides what is past or upcoming from `currentWeek` in
`data.json`.

**Player search.** Every page's top bar has a search box: type two letters,
pick a player (name, position, team; arrow keys and Enter work) and his game
log opens.

**Prop check.** The game log panel has a prop tool: pick a stat (pass yds,
pass TD, completions, pass attempts, INTs, rush yds, carries, rush TD, rec
yds, receptions, targets, rush + rec yds, pass + rush yds, any TD), type a
line, and it shows "Over X: N of M games (P%)", pushes, the average, the last
3 results and each game marked O/U. The line starts just under his season
average. Only stats that fit the player's position and stats are offered.
Under it is what this week's opponent allows for that stat, from its defense
and Def vs Position numbers. Each player row carries `pos` (from
`cfb_rosters`, or `game_rosters` for players it's missing). Targets come
from play-by-play (`tgt` in the logs), since the box scores don't have them;
play-by-play receptions match the box score in about 97% of player-games.

**Betting Trends.** The matchup page shows each team's record
against the spread (overall, as favorite, as underdog, home, away) and
over/under, plus a game-by-game list, from each completed game's cfbfastR
consensus line rounded to the half point (the same lines the site shows).
Percentages leave out pushes; neutral-site games count toward overall, Fav
and Dog but not Home or Away. Games without a line (all FBS-vs-FCS games) are
skipped. The data is `betting` on each team. It's left out of printouts.

**Implied totals and line movement.** The matchup header, the week
board and Weekly Edges show implied team totals from the current spread and
O/U: favorite = (total + spread) ÷ 2. Each week game carries `lineOpen`, the
consensus line from the week's first build; the build keeps it when it reruns
for the same week, and the pages show "Line move since <day>: spread A → B ·
O/U X → Y" by comparing it with the latest build's consensus line (same
source at both ends, so a difference between ESPN and the consensus never
shows up as a move).

**Rush yards per attempt.** Head to Head has a Rush Yds / Att row under Rush
Yds / G: each offense's season rushing yards divided by its rushing attempts
against what the other defense has allowed per attempt, from the team box
scores (which count sacks as rushes, the way college stats do). Offense rank
1 = highest; defense rank 1 = lowest allowed. The data is `rushYpa` in each
team's `offense` and `defense`; the row is left out if the data doesn't have it.

**Pass yards per completion.** Head to Head has a Pass Yds / Comp row under Pass
Yds / G: passing yards before sacks divided by completions for the offense, and
the same for what the defense has allowed (`passYdsComp` on each team's `offense`
and `defense`); the row is left out if the data doesn't have it.

**EPA and success rate.** Head to Head adds EPA per play and success rate
(share of plays with positive EPA) for each offense and defense, from
cfbfastR play-by-play: run and pass plays (sacks count as pass plays) in
completed regular-season games, leaving out QB kneels and plays wiped out by
a penalty. Offense rank 1 = highest; defense rank 1 = lowest allowed. The
data is `eff` on each team. These rows print with the rest of Head to Head.

**Starting QBs.** On every daily run the update checks who is expected to start at
quarterback this week for every FBS team playing (news after its last game: injuries,
benchings, named starters) and writes `overrides/qb_starters.json`. `scripts/build_data.py`
uses it, while its `week` matches the coming week, for the QB in the game header (this
week and later unplayed weeks) and on the EPA page, with that QB's own EPA per dropback.
Without it, a team's QB is its leading passer in its most recent game. The College Value Board
(rhyman7/fb-value-board) reads the same file for its game model and projections.

**Injury tags.** College football has no official injury report (cfbfastR
only has an Active/Inactive flag on past game rosters), so the tags come from
each team's Covers.com injury page, read in the daily update (WEEKLY_PROMPT.md
step 7) and matched to the site's players by `scripts/injuries.py`, which
writes `data/injuries.json`. A listed player gets a superscript after his name
everywhere his name appears (team-card tables, usage, Weekly Edges prop
tables, the search list, the game-log tooltip and panel, and the QB in the
matchup header): **O** out, **D** doubtful, **Q** questionable, **P**
probable. Hover it for the injury, source and date. A dimmed tag means Covers
listed him before a game he has since played in, so the listing may be old.
Each team card also has an **Injury report** listing everyone on the team's
Covers page, including linemen and defenders who aren't in the stat tables
(screen only). News items the daily run confirms (a QB ruled out, say) can
override Covers and name their source. Teams don't have to report injuries,
so the list is never complete. Referee tendencies and fantasy points aren't
on this site.

**Live scores.** On game days the slate and matchup pages fetch live
scores straight from ESPN's public site API in the viewer's browser
(`live.js`): the slate shows scores, quarter/clock, possession and a "Live
now" group; the matchup page adds a box score (line score, team stats,
player stats, scoring plays) under the game header. Both refresh every 30
seconds while a game is live and do nothing before the pre-game window. The
box score is left out of the printout. The feed is unofficial, so if it fails
the pages fall back to the weekly data and show a short note.

**Lines and forecast on the slate.** On page load the slate asks ESPN's
scoreboard for each game's current spread and O/U; games without ESPN odds
keep the weekly consensus line from `data/data.json`. The forecast comes from
[Open-Meteo](https://open-meteo.com/) (free, no key) in the viewer's browser
(`weather.js`): each venue city is geocoded once and cached in the browser,
then the hour nearest kickoff is shown (temperature, chance of rain, wind), or
the day's high for games with no kickoff time yet. Indoor stadiums show
"Indoors". Forecasts only reach 16 days out, and if either service is down
the card simply leaves that part out.

The "current week" is the first week that still has an unplayed game
(week 20, the postseason, once the regular season is over), so after Monday's rebuild the slate shows the coming week.
AP ranks come from ESPN's schedule (each team's current poll rank on its
next game, so teams on a bye are covered).

## Scope

- All FBS teams (138 in 2026)
- Stats: 2026 **regular season** only (bowls/CFP excluded), completed games only.
  The schedule also has the postseason (bowls and the CFP) as week 20, shown as the
  Bowls and Playoff tabs; their results don't feed the stats

## Data source

[`sportsdataverse/cfbfastR-cfb-data`](https://github.com/sportsdataverse/cfbfastR-cfb-data)
— ESPN-derived game box scores committed as parquet files and refreshed several
times a day. The build script downloads them straight from
`raw.githubusercontent.com`, so no API key is needed.

Files used (`cfb/…/<name>_2026.parquet`): `cfb_schedule`, `team_box`,
`player_box`, `cfb_teams`, `cfb_rosters`, `cfb_matchup_line` (consensus
spread and O/U, rounded to the half point), `play_by_play` (EPA, success
rate, targets) and `game_rosters` (positions for players `cfb_rosters` is
missing; on 2026-09-29 the source's `cfb_rosters` briefly covered only 4
teams). `play_by_play` and `game_rosters` are optional: if either can't be
downloaded, the build prints a note and leaves out EPA / targets, or uses
`cfb_rosters` alone. The upcoming schedule and AP ranks
come from the sibling repo
[`sportsdataverse/cfbfastR-cfb-raw`](https://github.com/sportsdataverse/cfbfastR-cfb-raw)
(`cfb/schedules/csv/cfb_schedule_2026.csv`).

## Weekly update

A weekly scheduled task (Mondays 7:47 AM ET, after the new AP poll and the weekend's final stats reach the data source) runs:

```bash
pip install -r requirements.txt
python scripts/build_data.py
git add data && git commit -m "Weekly data update" && git push
```

The build writes `data/data.json` plus `data/season.json` and `data/weeks/<N>.json` for the
week strip (it only rewrites the weeks that changed), so commit the whole `data` folder.

Run the build with the default `--out` (the repo's `data/data.json`) so it can
keep this week's `lineOpen`. Because `lineOpen` is set at the week's first
build, line moves only show up after a later rebuild in the same week.

GitHub Pages redeploys within a minute or two of the push.

Run the same commands yourself any time to refresh manually, and preview with
`python -m http.server 8000` → http://localhost:8000.

## How the numbers are derived

- **Record / PPG / PA/G** — from final scores of regular-season games,
  including games against FCS opponents.
- **Offense/Defense Yds/G & ranks** — team box score rushing yards and net
  passing yards per game (defense = what opponents gained). Rank 1 = most
  yards on offense, fewest allowed on defense, among all FBS teams.
- **Rush Yds/Att** — team box score rushing yards divided by rushing attempts
  over the season (not an average of each game's figure); defense = what
  opponents gained per attempt.
- **Rush/Pass TD/G** — summed from player box scores.
- **SRS / OSRS / DSRS** — least-squares Simple Rating System on points, using
  FBS-vs-FBS games only (no home-field term, light regularization so early
  weeks stay stable). SRS = OSRS + DSRS. **SoS** = average SRS of FBS opponents.
  Expect these to be noisy for the first several weeks.
- **Player tables** — top 6 passers/rushers and 7 receivers per team, sorted
  by yards per game played; players who have appeared in fewer than half the
  team's games are listed after the regulars.
- **Def vs position** — per game, yards and TDs the defense allowed to
  opposing RBs (rushing), RBs (receiving), TEs and WRs, using roster positions
  (FB counted as RB). Rank 1 = fewest yards allowed.
- **Game logs** — one entry per regular-season game the player appears in
  for that team (any of passing, rushing or receiving), with week, opponent
  abbreviation (`@` for road games; neutral sites show `vs`) and final score.
- **Betting, EPA, lineOpen** — see the feature notes above. Everything is built
  from scratch from the current season's files each run except `lineOpen`,
  which is carried over from the existing `data/data.json` for the same week.
- **League averages** — mean across FBS teams of Rush TD/G, Pass TD/G and PPG.

### Finishing drives, big plays, pass rush, pace and usage

Built by `scripts/situational.py` (called from `build_data.py`, from the play-by-play file) into
each team's `situ`, `pace` and `usage` keys, plus `ts`/`ts3` on receiving rows and `cs` on
rushing rows.

- **Head to head** gains three groups under the existing rows: Finishing drives (red zone trips per
  game, red zone TD %, points per red zone trip at 7 per TD and 3 per FG, 3rd down %), Big plays (explosive %: passes of 20+ yards
  and runs of 10+) and Pass rush and havoc (sack rate per pass play; havoc rate = tackles for loss,
  sacks, interceptions, fumbles and pass breakups per play). Same bars and edge rule as the rows above.
- **Pace and tendency** under Head to head: plays per game and early-down pass rate.
- **Usage** in each team card: target share with the last three games, and carry share. College
  data has no snap counts.
- **Weekly Edges**: combined plays per game and early-down pass rate on the game board; Tgt % (with
  the last three games) on the receiving prop tables and Carry % on RB rush yds.

Printouts include them: each matchup prints on two landscape pages (header, Head to Head and pace on the first; both team cards with usage on the second).

### How to Read Matchups (`how-to-read.html`)

Linked left of EPA. Walks through every section of a matchup page (game header, Head to Head,
pace, betting trends, team card, player tables and game logs, usage, defense vs position) using
one FBS-vs-FBS game from this week, with numbered markers on the real components and notes
written from that game's numbers (`how-to-read.js`; `app.js` calls `initLearn()` on this page).
It opens on a random game; the Game picker and "Pick another game" switch games, and
`?game=<id>` opens a given one. Nothing extra to build: it reads `data/data.json`.

**The value board on the dashboard (Nov 2026).** The pages read a small feed from the value
board (rhyman7/fb-value-board, `docs/feed/cfb.json`, same site, so no extra requests to
other domains): each game's projected line and total and the bets on its Bet sheet, and each
player's projection. The week board shows the board's line under the implied score
(with any bet-sheet pick), the matchup header has a "Value board" strip with links to the game
on the board and to the parlay tool (hidden in print), and Weekly Edges builds its prop tables
from the player projections. If the feed is missing or for another week, those pieces hide.

**Head to Head rows and the edge rule (Nov 2026).** EPA / play, Pass EPA and Rush EPA are the
opponent-adjusted ratings from `data/epa.json` (the EPA page's), loaded with the data; Success %
and the per-game rows are raw. Touchdowns per game sit in their own on-screen group. An edge is
called when one side is at least one league standard deviation better than the other (each value
scaled by the whole league's spread), so the size of the gap counts, not rank spots; the EPA page,
How to Read and EPA Explained use the same rule.

**Capped yards (Nov 2026).** On the team cards, the Passing, Rushing and Receiving tables show a
second number under Yds/G: the same yards per game with every completion, catch and run counted at
no more than the league's 97.5th percentile for that kind of play this season (NFL: about 40 yards
on a catch, 18 on a run; college: about 44 and 24). It turns amber when the drop is in the league's
top 10% (regulars with 4+ games), meaning a few long plays carry much of the average. The build
writes `data/capped.json` (`scripts/capped.py`) from play-by-play next to `data/epa.json`. The
Weekly Matchup Report uses it too ("4.5 yds/carry (his 5.8; 4.7 capped)"), and lists each game's
amber players on a "▲ Long plays" line, leaving out anyone Out, Doubtful, on IR, PUP or suspended,
and any passer who isn't the listed starting QB. Why a cap and not the
median or a standard-deviation rule: on NFL play-by-play 2023-2025, first-half capped yards per carry
predicted second-half yards per carry a little better than the plain average (0.365 against 0.342
correlation), receivers showed no difference, and the median did much worse (0.24 and 0.19).

**Betting trends collapsed (Nov 2026).** The matchup page's Betting trends start collapsed, with a
caution: a few games of ATS record don't predict the next one, since the closing line already prices
what's behind it.

## Game breakdown (Nov 28, 2026)

Every matchup page opens with a **Game breakdown** (the first tab on a phone): a plain-English
read of what stands out, the ratings line against the market with win chances, each offense
against the other defense with the number to expect when they meet, a luck check (record against
scoring margin, one-score games, turnover margin, fumbles recovered, red zone rate), recent form
adjusted for opponents, the schedule spot, the season series, and the value board's model with
both quarterbacks and who is out. It is built in the browser by `breakdown.js` from data the page
already loads, is screen-only (not in printed matchups, packets or PDFs) and changes no model or
bet. How to Read Matchups explains each panel; CONVENTIONS.md has the rules.
