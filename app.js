let DATA = null;
// What other scripts need from data.json: for the PDF buttons (packets.js) the week it is for and whether
// it has the bye table; for ratings.html and learn-explain.js the file itself (`data`), read only. loadData() fills it from the copy it has just loaded, so packets.js doesn't download the
// file a second time (second review F40, Dec 29, 2026). Rejected if data.json can't be loaded.
let _dataReady, _dataFailed;
const DATA_READY = new Promise((ok, no) => { _dataReady = ok; _dataFailed = no; });
DATA_READY.catch(() => {});   // a page with no PDF buttons never reads it

// The week strip. data.json is always this week (stats and games). The slate and the
// matchup page can show another week: its games come from data/weeks/<N>.json and replace
// DATA.weekGames / DATA.currentWeek, while the teams stay as they are in data.json.
let SEASON = null;      // data/season.json: { season, weeks: [{ week, games, from, to, ids }] }
let LIVE_WEEK = null;   // the week data.json is for
let VIEW_WEEK = null;   // the week this page is showing
let WEEK_MISSING = false;   // the chosen week's file couldn't be loaded
let INJ = null;         // data/injuries.json (Covers.com injury designations), when it loads

// "current", "past" (finished: scores and box scores) or "upcoming" (schedule only).
function weekMode() {
  return VIEW_WEEK == null || VIEW_WEEK === LIVE_WEEK ? "current" : VIEW_WEEK < LIVE_WEEK ? "past" : "upcoming";
}
function weekHref(week, set) {
  const q = [week === LIVE_WEEK ? "" : `week=${week}`, week === POST_WEEK && set === "playoff" ? "set=playoff" : ""].filter(Boolean);
  return "index.html" + (q.length ? "?" + q.join("&") : "");
}
// Week 20 is the postseason (scripts/build_data.py POSTSEASON_WEEK, the value board's number too).
// The site shows it as two tabs: Bowls (?set absent) and Playoff (?set=playoff), the playoff
// grouped by round. A game's `round` is "Bowl" or the playoff round; null in the regular season.
const POST_WEEK = 20;
function isPlayoff(g) { return !!(g && g.round && g.round !== "Bowl"); }
function viewSet() { return new URLSearchParams(location.search).get("set") === "playoff" ? "playoff" : "bowls"; }
function gameSet(g) { return isPlayoff(g) ? "playoff" : "bowls"; }
// "Week 7", or for week 20 "Bowls" / "Playoff" (no set: "Bowls & Playoff")
function weekName(w, set) {
  if (w !== POST_WEEK) return `Week ${w}`;
  return set === "playoff" ? "Playoff" : set === "bowls" ? "Bowls" : "Bowls & Playoff";
}
// The week a link asks for: ?week=N on the slate, or the week a matchup's game id belongs to.
function wantedWeek() {
  const params = new URLSearchParams(location.search);
  let w = null;
  if (PAGE === "week") w = parseInt(params.get("week"), 10);
  else if (PAGE === "matchup" && SEASON) {
    const id = params.get("game");
    const hit = !(DATA.weekGames || []).some(g => g.id === id) && SEASON.weeks.find(x => (x.ids || []).includes(id));
    w = hit ? hit.week : null;
  }
  return Number.isFinite(w) ? w : null;
}

// Which page this is: "week" (index.html), "matchup" (matchup.html), "edges" (edges.html),
// "printall" (print.html), "ratings" (ratings.html), "epa" (epa.html, with epa.js) or "learn"
const PAGE = document.body.dataset.page || "";
const teamCards = document.getElementById("teamCards");

init();

async function init() {
  try {
    const [res, season, inj] = await Promise.all([
      fetch("data/data.json", { cache: "no-store" }),
      fetch("data/season.json", { cache: "no-cache" }).then(r => (r.ok ? r.json() : null)).catch(() => null),
      fetch("data/injuries.json", { cache: "no-cache" }).then(r => (r.ok ? r.json() : null)).catch(() => null),
    ]);
    DATA = await res.json();
    SEASON = season && season.season === DATA.season && Array.isArray(season.weeks) ? season : null;
    try { applyInjuries(inj); } catch (e) { INJ = null; /* the tags are optional */ }
  } catch (err) {
    _dataFailed(err);
    document.getElementById("app").innerHTML =
      `<div class="empty-note">Couldn't load data/data.json. Run scripts/build_data.py first.</div>`;
    return;
  }
  // `data` is the loaded file itself, for a script that only reads it (ratings.html and learn-explain.js read teams)
  _dataReady({ week: DATA.currentWeek != null ? DATA.currentWeek : (DATA.schedule || {}).week, byeTrends: !!DATA.byeTrends, data: DATA });
  LIVE_WEEK = VIEW_WEEK = DATA.currentWeek || null;
  DATA.liveGames = DATA.weekGames || [];
  const want = wantedWeek();
  if (want != null && LIVE_WEEK != null && want !== LIVE_WEEK && SEASON && SEASON.weeks.some(w => w.week === want)) {
    VIEW_WEEK = DATA.currentWeek = want;
    try {
      const r = await fetch(`data/weeks/${want}.json`, { cache: "no-cache" });
      const wk = r.ok ? await r.json() : null;
      if (!wk || wk.season !== DATA.season || !Array.isArray(wk.weekGames)) throw new Error("no week file");
      DATA.weekGames = wk.weekGames;
    } catch (e) {
      WEEK_MISSING = true;
      DATA.weekGames = [];
    }
  }
  await Promise.all([loadBoard(), loadAdjEpa(), loadCapped()]);
  setMeta();
  try { initPlayerSearch(); } catch (e) { /* search is optional */ }
  try { initWeekNav(); } catch (e) { /* so is the week strip */ }
  try { if (typeof phoneBarSearchReady === "function") phoneBarSearchReady(); } catch (e) { /* the search button is optional */ }
  if (PAGE === "week") initWeek();
  else if (PAGE === "matchup") initMatchup();
  else if (PAGE === "printall") initPrintAll();
  else if (PAGE === "edges") initEdges();
  else if (PAGE === "ratings") { /* static page: only the player search */ }
  else if (PAGE === "epa") { if (typeof initEpa === "function") initEpa(); }
  else if (PAGE === "learn") { if (typeof initLearn === "function") initLearn(); }
}

// ---------------- The value board (rhyman7/fb-value-board) ----------------
// The board publishes a small feed for this site (docs/feed/cfb.json), keyed by the ESPN game id:
// each game's projected line and total and the bets it flags, and each player's projection.
// Same site, so it loads directly. Missing or for another week: everything it feeds just hides.
// The board moves on to the next week before this week's last game, so its last feed for the week
// it left (cfb_prev.json) is tried second. That one is frozen at the board's last build of the
// week, so the bets it flagged then are dropped (their prices are old); the projections stay.
const VB_ROOT = "/fb-value-board/docs/";
let BOARD = null;
async function loadBoard() {
  for (const name of ["cfb.json", "cfb_prev.json"]) {
    try {
      const r = await fetch(VB_ROOT + "feed/" + name, { cache: "no-cache" });
      const b = r.ok ? await r.json() : null;
      if (!(b && b.season === DATA.season && b.week === LIVE_WEEK)) continue;
      if (name !== "cfb.json") {
        b.prev = true;
        Object.values(b.games || {}).forEach(g => { g.bets = []; });
      }
      BOARD = b;
      return;
    } catch (e) { /* the board is optional */ }
  }
}
function vbNorm(name) {
  return String(name).toLowerCase().replace(/-/g, " ").replace(/[^a-z ]/g, "").split(/\s+/)
    .filter(w => w && !["jr", "sr", "ii", "iii", "iv", "v"].includes(w)).join(" ");
}
function boardGame(g) { return BOARD && weekMode() === "current" && g ? BOARD.games[String(g.id)] || null : null; }
function boardPlayer(abbr, name) { return BOARD ? BOARD.players[`${abbr}|${vbNorm(name)}`] || null : null; }
// The board's game page (how the spread is built, every book's price), not its copy of this matchup.
function boardGameUrl(bg) { return `${VB_ROOT}cfb/#${encodeURIComponent(bg.id)}`; }
const PARLAY_URL = VB_ROOT + "parlays.html";
// "OHIO −11.7": the board's projected margin as a spread, favorite first.
function boardSpreadText(g, bg) {
  if (!bg || bg.margin == null) return "";
  if (Math.abs(bg.margin) < 0.05) return "Pick'em";
  return `${(bg.margin > 0 ? g.home : g.away).abbr} ${MINUS}${Math.abs(bg.margin).toFixed(1)}`;
}
function boardBetText(b) {
  return `${b.pick.replace(/ -(?=\d)/, " " + MINUS)}${b.odds != null ? ` (${b.odds > 0 ? "+" : MINUS}${Math.abs(b.odds)})` : ""}`;
}
// What the board does with a side it flags (its feed's `stake` and `held`; Outstanding tracker L21): only a side with
// a stake is on the bet sheet. The words are the board's own; a feed built before those fields says neither.
function boardBetWord(b) {
  if (b.stake > 0) return "Bet sheet";
  return b.held ? "Tracked, no stake" : b.stake == null ? "Flagged on the board" : b.tier === "model" ? "Model lean, no stake" : "No stake";
}
function boardBetsHtml(bets) {
  return bets.map(b => `<span class="${b.stake > 0 ? "vb-bet" : "vb-none"}">${escapeHtml(boardBetWord(b))}: ${escapeHtml(boardBetText(b))}</span>`).join(" ");
}
// Big-play-capped yards (data/capped.json, scripts/capped.py): each player's yards with every
// completion, catch and run counted at no more than the league's 97.5th percentile, as a share of
// his actual yards. Shown under Yds/G on the team cards; amber when the drop is in the league's top 10%.
let CAPPED = null;
async function loadCapped() {
  try {
    const r = await fetch("data/capped.json", { cache: "no-cache" });
    const c = r.ok ? await r.json() : null;
    if (c && c.season === DATA.season && c.players) CAPPED = c;
  } catch (e) { /* the column is optional */ }
}
const CAP_KIND = { passing: "pass", rushing: "rush", receiving: "rec" };
function cappedCell(r, kind) {
  const k = CAP_KIND[kind], share = CAPPED && r.log && CAPPED.players[r.log] ? CAPPED.players[r.log][k] : null;
  if (share == null || typeof r.ydsG !== "number") return "";
  const v = Math.round(r.ydsG * share * 10) / 10, drop = 1 - share;
  const games = DATA.gameLogs && DATA.gameLogs[r.log] ? DATA.gameLogs[r.log].length : 0;
  const amber = games >= 4 && CAPPED.amber && CAPPED.amber[k] != null && drop >= CAPPED.amber[k] && drop > 0;
  const cut = k === "rush" ? CAPPED.cut.rush : CAPPED.cut.catch;
  const tip = `${v} yds/G with every ${k === "rush" ? "run" : k === "pass" ? "completion" : "catch"} counted at no more than ${cut} yards`
    + (drop > 0 ? ` (${Math.round(drop * 100)}% lower)` : " (no long plays to cap)")
    + (amber ? ". Amber: long plays carry more of his average than for 90% of FBS regulars." : ".");
  return `<span class="capd${amber ? " amber" : ""}" title="${escapeHtml(tip)}">${dispNum(v.toFixed(1))}</span>`;
}

// Opponent-adjusted EPA (data/epa.json, the EPA page's ratings) for Head to Head.
async function loadAdjEpa() {
  try {
    const r = await fetch("data/epa.json", { cache: "no-cache" });
    const e = r.ok ? await r.json() : null;
    if (!e || e.season !== DATA.season || !e.teams) return;
    for (const [name, t] of Object.entries(DATA.teams)) if (e.teams[name]) t.adj = e.teams[name];
  } catch (e) { /* Head to Head falls back to raw EPA */ }
}

// ---------------- Injury tags ----------------
// data/injuries.json comes from the conferences' official availability reports where a team has
// one (data/availability.json, the Fetch availability Action; INJ.reports[team] says which report)
// and otherwise from each team's Covers.com injury page (read in the daily update), matched to
// players by scripts/injuries.py: players[log key] = { s: O|D|Q|P, status, injury, date, src,
// note: "Knee · Covers, Oct 17" or "SEC availability report, Game Day (Nov 7)", stale?,
// playedSince? }. A "stale" entry is one the player has recorded stats since; it shows dimmed.
// Rows get r.inj so other scripts can read it.
const INJ_ORDER = { O: 0, D: 1, Q: 2, P: 3 };
function applyInjuries(inj) {
  if (!inj || inj.season !== DATA.season || !inj.players) return;
  INJ = inj;
  for (const t of Object.values(DATA.teams))
    for (const tab of ["passing", "rushing", "receiving"])
      for (const r of t[tab] || []) if (r.log && inj.players[r.log]) r.inj = inj.players[r.log];
}
function injOf(log) { return (INJ && log && INJ.players[log]) || null; }
function injTitle(e) {
  return `${e.status}: ${e.note}` + (e.stale
    ? `. He has played since (Week ${e.playedSince}), so this listing may be out of date.` : "");
}
function injTag(log) {
  const e = injOf(log);
  return e ? `<sup class="inj inj-${e.s}${e.stale ? " inj-stale" : ""}" title="${escapeHtml(injTitle(e))}">${e.s}</sup>` : "";
}
function injLine(log, cls) {
  const e = injOf(log);
  return e ? `<div class="${cls}${e.stale ? " inj-stale-line" : ""}">${escapeHtml(injTitle(e))}</div>` : "";
}
// The QB named in weekGames, as a passing row of his team (for the header's tag).
function qbLog(teamName, qb) {
  const t = teamName && DATA.teams[teamName];
  const r = t && qb && (t.passing || []).find(p => p.player === qb);
  return r ? r.log : null;
}
function shortDate(iso) {
  const d = iso ? new Date(iso + "T12:00:00") : null;
  return d && !isNaN(d) ? d.toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "";
}
// Every designation on the team's Covers page, including players not in the stat tables.
function injuryReport(t) {
  if (!INJ || !(INJ.checked || {})[t.team]) return "";
  const all = Object.values(INJ.players).filter(e => e.team === t.team)
    .concat((INJ.unmatched || []).filter(e => e.team === t.team))
    .sort((a, b) => INJ_ORDER[a.s] - INJ_ORDER[b.s] || (a.stale ? 1 : 0) - (b.stale ? 1 : 0) || (a.player || a.name).localeCompare(b.player || b.name));
  const groups = ["O", "D", "Q", "P"].map(s => {
    const list = all.filter(e => e.s === s);
    if (!list.length) return "";
    return `<p><span class="inj inj-${s}">${s}</span> <b>${{ O: "Out", D: "Doubtful", Q: "Questionable", P: "Probable" }[s]}</b>: ${list.map(e =>
      `<span class="inj-who${e.stale ? " inj-stale-line" : ""}" title="${escapeHtml(injTitle(e))}">${escapeHtml(e.player || e.name)} <span class="rk">${escapeHtml([e.pos, e.injury ? e.injury.toLowerCase() : ""].filter(Boolean).join(", "))}${e.stale ? ", may be old" : ""}</span></span>`).join(", ")}</p>`;
  }).join("");
  return `<div class="inj-report no-print">
    <h4>Injury report</h4>
    ${groups || `<p class="rk">No players listed.</p>`}
    <p class="bet-note">${injurySourceNote(t, all)} Hover a name (or open a player's game log) for the designation and date; "may be old" means he has played since he was listed.</p>
  </div>`;
}
// Where a team's tags come from: its conference's official availability report (power-conference
// teams in conference-game weeks, data/availability.json) or its Covers.com page.
function injurySourceNote(t, all) {
  const rep = (INJ.reports || {})[t.team];
  if (rep) {
    return `From the ${escapeHtml(rep.conf)}'s official availability report (${escapeHtml(rep.report)} report, posted ${escapeHtml(shortDate(rep.published))}) for ${escapeHtml(rep.opponent ? "the game " + rep.opponent : "this week's conference game")}. Players not listed are available; the report says status only, not the injury.${all.some(e => e.src === "Covers") ? " Season-long outs from Covers.com are kept." : ""}`;
  }
  return `From the team's Covers.com injury page, checked ${escapeHtml(shortDate(INJ.checked[t.team]))}${all.some(e => e.src !== "Covers") ? ", plus news reports where noted" : ""}. Non-conference and most Group of Five games have no official report, so this is incomplete.`;
}

// One week's link on the strip, or for week 20 two: Bowls and Playoff. `sel` is the set shown
// ("bowls" / "playoff") when this week is the one on screen, else null.
function weekTabs(w, state, sel, dates, what) {
  const tab = (set, label, pre) => {
    const on = sel != null && (w.week !== POST_WEEK || sel === set);
    return `<a href="${weekHref(w.week, set)}" class="wk ${state}${w.week === POST_WEEK ? " wk-post" : ""}${on ? " sel" : ""}"${on ? ' aria-current="page"' : ""} title="${escapeHtml(`${weekName(w.week, set)}${dates}: ${what}`)}">${pre ? `<span class="wk-pre">${pre}</span>` : ""}${label}</a>`;
  };
  if (w.week !== POST_WEEK) return tab(null, w.week, "Week ");
  return tab("bowls", "Bowls") + tab("playoff", "Playoff");
}

// A page on the shared frame (a #pageControls row under its title; rhyman7.github.io's DESIGN.md)
// has no header row of its own, so the week control is built into that row: on a computer a
// stepper (previous week, a list of every week, next week), on a phone the week strip.
function initWeekPicker(host) {
  if (!SEASON || LIVE_WEEK == null || host.querySelector(".weekbox")) return;
  const page = document.body.dataset.page;
  const shown = page === "week" || page === "matchup" ? VIEW_WEEK : null;
  const cur = shown != null ? shown : LIVE_WEEK;
  // week 20 is two stops, Bowls then Playoff; a stop is "N" or "20p"
  const shownSet = page === "matchup" ? gameSet((DATA.weekGames || []).find(g => g.id === new URLSearchParams(location.search).get("game"))) : viewSet();
  const stops = [].concat(...SEASON.weeks.map(w => w.week === POST_WEEK ? [String(w.week), w.week + "p"] : [String(w.week)]));
  const stopOf = (w, set) => w === POST_WEEK && set === "playoff" ? w + "p" : String(w);
  const stopWeek = st => parseInt(st, 10), stopSet = st => (st.endsWith("p") ? "playoff" : "bowls");
  const stopHref = st => weekHref(stopWeek(st), stopSet(st));
  const stopName = st => weekName(stopWeek(st), stopSet(st));
  const curStop = stopOf(cur, shownSet);
  const day = d => new Date(d + "T12:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric" });
  const what = w => (w === LIVE_WEEK ? "this week" : w < LIVE_WEEK ? "final scores" : "schedule");
  const at = stops.indexOf(curStop), prev = at > 0 ? stops[at - 1] : null, next = at >= 0 && at < stops.length - 1 ? stops[at + 1] : null;
  const arrow = d => `<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"></path></svg>`;
  const step = (st, label, d) => st == null
    ? `<span class="wp-step off" aria-hidden="true">${arrow(d)}</span>`
    : `<a class="wp-step" href="${stopHref(st)}" aria-label="${label} week, ${stopName(st)}" title="${stopName(st)}: ${what(stopWeek(st))}">${arrow(d)}</a>`;
  const box = document.createElement("div");
  box.className = "weekbox no-print";
  box.innerHTML = `<div class="weekpick" role="group" aria-label="Week">${step(prev, "Previous", "M15 5l-7 7 7 7")}<select class="wp-sel" aria-label="Week">${
    stops.map(st => `<option value="${st}"${st === curStop ? " selected" : ""}>${stopName(st)}${stopWeek(st) === LIVE_WEEK ? " (now)" : ""}</option>`).join("")
  }</select>${step(next, "Next", "M9 5l7 7-7 7")}</div>` +
    `<div class="weeknav" role="navigation" aria-label="Weeks">` + SEASON.weeks.map(w => {
      const state = w.week === LIVE_WEEK ? "now" : w.week < LIVE_WEEK ? "past" : "next";
      const dates = w.from && w.to ? `, ${w.from === w.to ? day(w.from) : day(w.from) + " to " + day(w.to)}` : "";
      return weekTabs(w, state, shown === w.week ? shownSet : null, dates, what(w.week));
    }).join("") + `</div>`;
  // where it goes: the page's own slot, else after the back link, else first in the row
  const slot = host.querySelector(":scope > .week-slot"), back = host.querySelector(":scope > .back-link");
  if (slot) slot.replaceWith(box); else if (back) back.insertAdjacentElement("afterend", box); else host.insertAdjacentElement("afterbegin", box);
  const sel = box.querySelector(".wp-sel");
  sel.addEventListener("change", () => { location.href = stopHref(sel.value); });
  window.addEventListener("pageshow", () => { sel.value = curStop; });   // back from another week: show this one again
  // the phone strip scrolls sideways and starts on the week in view
  const strip = box.querySelector(".weeknav"), focus = strip.querySelector(".sel") || strip.querySelector(".now");
  const fit = () => { if (focus && strip.clientWidth) strip.scrollLeft = focus.offsetLeft - strip.offsetLeft - (strip.clientWidth - focus.offsetWidth) / 2; };
  fit();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);
  window.addEventListener("resize", fit);
}

// The week strip in the top bar, just left of the player search: one link per week,
// ending at the season's last week. Finished weeks open their scores, later weeks their schedule.
function initWeekNav() {
  const host = document.getElementById("pageControls");
  if (host) { initWeekPicker(host); return; }
  const nav = document.querySelector(".topbar .topnav");
  if (!nav || !SEASON || LIVE_WEEK == null || nav.querySelector(".weeknav")) return;
  const page = document.body.dataset.page;
  const shown = page === "week" || page === "matchup" ? VIEW_WEEK : null;
  const day = d => new Date(d + "T12:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric" });
  const el = document.createElement("div");
  el.className = "weeknav no-print";
  el.setAttribute("role", "navigation");
  el.setAttribute("aria-label", "Weeks");
  const shownSet = page === "matchup" ? gameSet((DATA.weekGames || []).find(g => g.id === new URLSearchParams(location.search).get("game"))) : viewSet();
  el.innerHTML = `<span class="wk-label">Week</span>` + SEASON.weeks.map(w => {
    const state = w.week === LIVE_WEEK ? "now" : w.week < LIVE_WEEK ? "past" : "next";
    const what = state === "now" ? "this week" : state === "past" ? "final scores" : "schedule";
    const dates = w.from && w.to ? `, ${w.from === w.to ? day(w.from) : day(w.from) + " to " + day(w.to)}` : "";
    return weekTabs(w, state, shown === w.week ? shownSet : null, dates, what);
  }).join("");
  // the strip and the search box travel together, so the last week stays beside the search
  const tools = document.createElement("div");
  tools.className = "navtools";
  tools.appendChild(el);
  const search = nav.querySelector(".psearch");
  if (search) tools.appendChild(search);
  nav.appendChild(tools);
  // "This Week's Matchups" is only the page on screen when the board shows this week
  if (page === "week" && VIEW_WEEK !== LIVE_WEEK) nav.querySelectorAll(":scope > a.active").forEach(a => a.classList.remove("active"));

  // Keep everything on one row when it can be: if the strip had to drop to a second row,
  // try the short page names. On phones the strip scrolls sideways, starting on the week in view.
  const first = nav.querySelector(":scope > a");
  const dropped = () => !!first && tools.offsetTop > first.offsetTop + 8;
  const focus = el.querySelector(".sel") || el.querySelector(".now");
  const fit = () => {
    nav.classList.remove("nav-tight");
    if (dropped()) {
      nav.classList.add("nav-tight");
      if (dropped()) nav.classList.remove("nav-tight");
    }
    if (focus) el.scrollLeft = focus.offsetLeft - (el.clientWidth - focus.offsetWidth) / 2;
  };
  fit();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);
  window.addEventListener("resize", fit);
  el.addEventListener("wheel", e => {
    if (el.scrollWidth <= el.clientWidth || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
    el.scrollLeft += e.deltaY;
    e.preventDefault();
  }, { passive: false });
}

function setMeta() {
  const lastUpdated = document.getElementById("lastUpdated");
  const gen = new Date(DATA.generatedAt);
  if (lastUpdated) {
    lastUpdated.textContent = "Data as of " + gen.toLocaleDateString(undefined, {
      year: "numeric", month: "short", day: "numeric"
    }) + " " + gen.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }) +
      (DATA.throughWeek ? ", stats through Week " + DATA.throughWeek : "");
  }
  const src = document.getElementById("sourceNote");
  if (src && DATA.source) {
    src.textContent = "Source: " + DATA.source + "." +
      (DATA.pollName ? " Rankings: " + DATA.pollName + "." : "");
  }
}

// Live game state from ESPN, filled in by live.js: { [gameId]: {state, detail, away, home, ...} }
const LIVE = {};
function liveFor(g) { return LIVE[g.id] || null; }

// Latest betting line from ESPN (live.js) and kickoff forecast (weather.js), filled in after load.
const LINES = {};   // { [gameId]: { details: "UGA -7.5", total: 52.5 } }
const WX = {};      // { [gameId]: { icon, text, temp, pop, wind, daily } } or { indoor: true }

const MINUS = "\u2212";   // a real minus sign for the numbers on the page
function dispNum(v) { return String(v).replace("-", MINUS); }

function rankTag(rank) {
  return rank ? `<span class="ap-rank" title="${escapeHtml(DATA.pollName || "AP Top 25")}">#${rank}</span>` : "";
}

/* ---------------- Week slate (index.html) ---------------- */

function initWeek() {
  const post = DATA.currentWeek === POST_WEEK, set = viewSet();
  const games = (DATA.weekGames || []).filter(g => !post || gameSet(g) === set);
  const mode = weekMode(), count = `${games.length} game${games.length === 1 ? "" : "s"}`;
  document.getElementById("weekTitle").textContent =
    post ? (set === "playoff" ? "College Football Playoff" : "College bowl games")
    : DATA.currentWeek ? `College matchups, Week ${DATA.currentWeek}` : "College matchups, this week";
  if (post) document.title = `${set === "playoff" ? "College Football Playoff" : "College bowl games"} · +EDGE`;
  // index.html?week=N (week strip): a finished week's final scores, where each row opens
  // that game's box score, or a later week's schedule as plain rows
  document.getElementById("weekSub").textContent =
    mode === "past" ? `${count}, final scores. Pick a game for its box score.`
    : mode === "upcoming" ? (games.length ? `${count} on the schedule. Full matchups open when ${post ? "the bowls are" : `Week ${DATA.currentWeek} is`} the current week.` : "")
    : `${count}. Pick a game to see both teams' stats, injuries and the betting line. Stats run through Week ${DATA.throughWeek}${post ? " (regular season)" : ""}.`;
  if (mode !== "current" && !post) {
    document.title = `College matchups, Week ${DATA.currentWeek} · +EDGE`;
  }
  if (!games.length) {
    document.getElementById("gameList").innerHTML = mode === "current" ? `<div class="empty-note">No games this week.</div>`
      : WEEK_MISSING ? `<div class="empty-note">Week ${DATA.currentWeek} isn't available right now. <a href="index.html">See this week's games</a>.</div>`
      // e.g. conference championship week before the teams are known
      : `<div class="empty-note">Week ${DATA.currentWeek}'s matchups aren't set yet. <a href="index.html">See this week's games</a>.</div>`;
    return;
  }

  const confSel = document.getElementById("confFilter");
  const confs = new Set();
  games.forEach(g => [g.away, g.home].forEach(s => s.conference && confs.add(s.conference)));
  confSel.innerHTML = `<option value="">Conferences</option>` +
    [...confs].sort().map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("");

  const rankedOnly = document.getElementById("rankedOnly");
  const search = document.getElementById("teamSearch");
  [confSel, rankedOnly, search].forEach(el => el.addEventListener("input", () => renderWeek(games)));
  renderWeek(games);
  // the +EDGE cards show the value board's win chance: draw again once its file is in
  if (typeof EDGE !== "undefined" && EDGE && typeof egLoadSlate === "function") egLoadSlate().then(() => renderWeek(games));
  // Weather watch: every game on the tab, whatever the filters; drawn once the forecast is in
  let wxIn = false;
  const watch = () => {
    if (!wxIn || typeof wwDraw !== "function") return;
    wwDraw(document.getElementById("weatherWatch"), games.filter(g => !g.completed && !["in", "post"].includes((liveFor(g) || {}).state)).map(g => ({
      label: `${g.away.abbr || g.away.name} ${g.neutral ? "vs" : "at"} ${g.home.abbr || g.home.name}`, start: new Date(g.start), tbd: !!g.timeTbd, outdoor: g.indoor !== true,
      href: mode === "upcoming" ? null : `matchup.html?game=${encodeURIComponent(g.id)}`, w: WATCH[g.id] || null })));
  };
  if (typeof startLiveWeek === "function") startLiveWeek(games, () => { renderWeek(games); watch(); });
  if (typeof startWeather === "function") startWeather(games, () => renderWeek(games)).then(() => { wxIn = true; watch(); });
}

function renderWeek(games) {
  const conf = document.getElementById("confFilter").value;
  const ranked = document.getElementById("rankedOnly").checked;
  const q = document.getElementById("teamSearch").value.trim().toLowerCase();
  const list = document.getElementById("gameList");

  const shown = games.filter(g => {
    const sides = [g.away, g.home];
    if (conf && !sides.some(s => s.conference === conf)) return false;
    if (ranked && !sides.some(s => s.rank)) return false;
    if (q && !sides.some(s => s.name.toLowerCase().includes(q))) return false;
    return true;
  });

  if (!shown.length) {
    list.innerHTML = `<div class="empty-note">No games match those filters.</div>`;
    return;
  }

  // live games get their own group at the top
  const groups = [];
  const live = shown.filter(g => (liveFor(g) || {}).state === "in");
  // finished games go to a Final group at the bottom, so the next games are on top
  // (not when every game is over: then the week keeps its day and time groups)
  let finals = shown.filter(g => !live.includes(g) && (g.completed || (liveFor(g) || {}).state === "post"));
  if (finals.length === shown.length - live.length) finals = [];
  finals.sort((a, b) => a.start.localeCompare(b.start) || a.id.localeCompare(b.id));
  if (shown.every(isPlayoff)) return renderPlayoff(shown, live, finals, list);
  if (live.length) groups.push({ label: "Live now", live: true, games: live });
  // Thursday/Friday games are grouped by day; every other day is split by kickoff hour.
  const byLabel = new Map();
  shown.filter(g => !live.includes(g) && !finals.includes(g)).forEach(g => {
    const d = new Date(g.start);
    let label = d.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
    const dow = d.getDay();
    if (dow !== 4 && dow !== 5) {
      if (g.timeTbd) {
        label += ", time TBD";
      } else {
        const hour = new Date(d);
        hour.setMinutes(0, 0, 0);
        label += ", " + hour.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
      }
    }
    let grp = byLabel.get(label);
    if (!grp) { byLabel.set(label, grp = { label, timed: dow !== 4 && dow !== 5 && !g.timeTbd, games: [] }); groups.push(grp); }
    grp.games.push(g);
  });
  // exact: every game in the group kicks off at the time in its label, so rows needn't repeat it
  groups.forEach(grp => {
    const starts = grp.games.map(g => new Date(g.start).getTime());
    grp.exact = !!grp.timed && starts.every(t => t === starts[0]) && new Date(starts[0]).getMinutes() === 0;
  });
  if (finals.length) groups.push({ label: "Final", final: true, games: finals });

  const rows = `
    <div class="board-cols" aria-hidden="true"><span>Away</span><span></span><span>Home</span><span>Spread</span><span>Total</span><span>Implied score</span><span>Where</span></div>`
    + groups.map(grp => `
    <section class="day-group">
      <h2 class="day-label">${grp.live ? '<span class="live-dot"></span>' : ""}${escapeHtml(grp.label)}${grp.games.length > 1 ? ` <span class="day-count">${grp.games.length} games</span>` : ""}</h2>
      ${grp.games.map(g => gameRow(g, grp)).join("")}
    </section>`).join("");
  if (typeof EDGE !== "undefined" && EDGE && typeof egGameCard === "function") {
    // the +EDGE look (edge.js): one card per game, grouped by day, live games first. The cards are
    // screen only; the rows above still print, so paper is unchanged. Finals stay last.
    const days = [];
    groups.forEach(grp => {
      const day = grp.live || grp.final ? null : new Date(grp.games[0].start).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
      const last = days[days.length - 1];
      if (!grp.live && !grp.final && last && !last.live && !last.final && last.day === day) last.games = last.games.concat(grp.games);
      else days.push({ live: grp.live, final: grp.final, day, label: grp.live || grp.final ? grp.label : day, games: grp.games.slice() });
    });
    list.innerHTML = `<div class="eg-cards-wrap">` + days.map(grp => `
    <section class="day-group">
      <h2 class="day-label">${grp.live ? '<span class="live-dot"></span>' : ""}${escapeHtml(grp.label)}${grp.games.length > 1 ? ` <span class="day-count">${grp.games.length} games</span>` : ""}</h2>
      <div class="eg-cards">${grp.games.map(g => egGameCard(g)).join("")}</div>
    </section>`).join("") + `</div><div class="eg-print-only">${rows}</div>`;
    return;
  }
  list.innerHTML = rows;
}

// A postseason game's name: the bowl ("Union Home Mortgage Gasparilla Bowl") or the playoff game
// ("College Football Playoff Quarterfinal at the Rose Bowl ...")
function postName(g) { return g.note || (isPlayoff(g) ? `College Football Playoff ${g.round}` : "Bowl game"); }

// The Playoff tab: one group per round in bracket order (games by kickoff inside it), live games
// first, finished games last (finals: [] when every game is over). Rows and +EDGE cards as on any
// other slate.
const PLAYOFF_ORDER = ["First Round", "Quarterfinal", "Semifinal", "National Championship", "Playoff"];
function renderPlayoff(shown, live, finals, list) {
  const day = d => new Date(d).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  const groups = live.length ? [{ label: "Live now", live: true, games: live }] : [];
  PLAYOFF_ORDER.forEach(r => {
    const gs = shown.filter(g => g.round === r && !live.includes(g) && !finals.includes(g)).sort((a, b) => a.start.localeCompare(b.start) || a.id.localeCompare(b.id));
    if (!gs.length) return;
    const a = day(gs[0].start), b = day(gs[gs.length - 1].start);
    groups.push({ label: `${r === "Quarterfinal" || r === "Semifinal" ? r + "s" : r} · ${a === b ? a : a + " to " + b}`, games: gs });
  });
  if (finals.length) groups.push({ label: "Final", final: true, games: finals });
  const head = grp => `<h2 class="day-label">${grp.live ? '<span class="live-dot"></span>' : ""}${escapeHtml(grp.label)}${grp.games.length > 1 ? ` <span class="day-count">${grp.games.length} games</span>` : ""}</h2>`;
  const rows = `
    <div class="board-cols" aria-hidden="true"><span>Away</span><span></span><span>Home</span><span>Spread</span><span>Total</span><span>Implied score</span><span>Where</span></div>`
    + groups.map(grp => `<section class="day-group">${head(grp)}${grp.games.map(g => gameRow(g, grp)).join("")}</section>`).join("");
  if (typeof EDGE !== "undefined" && EDGE && typeof egGameCard === "function") {
    list.innerHTML = `<div class="eg-cards-wrap">` + groups.map(grp =>
      `<section class="day-group">${head(grp)}<div class="eg-cards">${grp.games.map(g => egGameCard(g)).join("")}</div></section>`).join("")
      + `</div><div class="eg-print-only">${rows}</div>`;
    return;
  }
  list.innerHTML = rows;
}

function kickoff(g) {
  const L = liveFor(g);
  if (L && L.state === "in") return L.detail || "Live";
  if (L && L.state === "post") return L.detail || "Final";
  if (g.completed) return "Final";
  if (g.timeTbd) return "TBD";
  return new Date(g.start).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

// One team in a board row: its block, name and record, and its score once the game is on.
function rowTeam(g, sideKey) {
  const s = g[sideKey], otherKey = sideKey === "away" ? "home" : "away", other = g[otherKey];
  const L = liveFor(g);
  let score = g.completed ? s.score : null, otherScore = g.completed ? other.score : null, done = g.completed;
  if (L && (L.state === "in" || L.state === "post") && L[sideKey]) {
    score = L[sideKey].score; otherScore = L[otherKey] ? L[otherKey].score : null; done = L.state === "post";
  }
  const lost = done && score != null && otherScore != null && score < otherScore;
  const poss = L && L.state === "in" && L.possession === sideKey ? `<span class="poss" title="Has the ball">●</span>` : "";
  const sub = [s.record, s.conference].filter(Boolean).join(", ");
  return `<div class="gr-team ${sideKey}${lost ? " lost" : ""}">
    ${slabHtml(s.abbr || s.name, s.name)}
    <div class="gr-tx"><div class="gr-name">${rankTag(s.rank)}${escapeHtml(s.name)}${poss}</div><div class="gr-sub">${escapeHtml(sub)}</div></div>
    ${score != null ? `<span class="gr-score">${score}</span>` : ""}
  </div>`;
}

// One game on the board: both teams, the current spread and total (with what they opened
// at when they have moved), implied team totals, and when and where it is played. Once the
// game starts, scores join the teams and the implied column shows the game's status.
function gameRow(g, grp) {
  const L = liveFor(g);
  const isLive = !!L && L.state === "in";
  const done = !!g.completed || (!!L && L.state === "post");
  const started = isLive || done;
  const mode = weekMode();
  const ln = lineFor(g), it = impliedTotals(g), mv = started || mode !== "current" ? null : lineMove(g);
  const spread = spreadText(g) || "—";
  const total = ln && ln.total != null ? ln.total : "—";

  let status;
  if (isLive) {
    status = `<div class="gr-big"><span class="live-badge">Live</span> ${escapeHtml(L.detail || "")}</div>` +
      (L.downDistance ? `<div class="gr-sub game-sit">${escapeHtml(L.downDistance)}</div>` : "");
  } else if (done) {
    status = `<div class="gr-big">${escapeHtml((L && L.state === "post" && L.detail) || "Final")}</div>`;
  } else {
    status = it ? `<span class="imp-pre">Implied </span>${escapeHtml(g.away.abbr)} ${it.away}, ${escapeHtml(g.home.abbr)} ${it.home}` : "";
    const bg = boardGame(g);   // the value board's projected line and any bet it flags
    if (bg) status += `<div class="gr-board">Board <b>${escapeHtml(boardSpreadText(g, bg))}</b>, ${bg.total.toFixed(1)}`
      + (bg.bets.length ? " " + boardBetsHtml(bg.bets) : "") + `</div>`;
  }
  // a later week's games are just listed; this week's and finished ones open the game
  const open = mode === "upcoming" && !started ? `<div class="game-row upcoming">`
    : `<a class="game-row${isLive ? " live" : ""}${done ? " done" : ""}" href="matchup.html?game=${encodeURIComponent(g.id)}">`;

  // second line under the stadium: the city, kickoff time (when the group's label doesn't
  // give it) and TV, then the forecast (outdoor games, before kickoff) or "Indoors"
  const bits = [[g.city, g.neutral ? "neutral site" : null].filter(Boolean).join(", ")];
  const time = !started && !(grp && grp.exact) ? kickoff(g) : "";
  bits.push(time && g.tv ? `${time} on ${g.tv}` : time || g.tv || "");
  if (g.indoor === true) bits.push("Indoors");
  else if (!started && WX[g.id]) {
    const w = WX[g.id];
    bits.push([w.daily ? `${w.temp}° high` : `${w.temp}°`, w.pop != null ? `${w.pop}% rain` : null, w.wind != null ? `${w.wind} mph wind` : null].filter(Boolean).join(", "));
  }

  return `${open}
    ${rowTeam(g, "away")}
    <div class="gr-at">${g.neutral ? "vs" : "at"}</div>
    ${rowTeam(g, "home")}
    <div class="gr-spread"><div class="gr-big">${escapeHtml(spread)}</div>${mv && mv.spread ? `<div class="gr-sub gr-move">opened ${escapeHtml(mv.spread)}</div>` : ""}</div>
    <div class="gr-total"><div class="gr-big"><span class="ou-pre">O/U </span>${total}</div>${mv && mv.total != null ? `<div class="gr-sub gr-move">opened ${mv.total}</div>` : ""}</div>
    <div class="gr-implied">${status}</div>
    <div class="gr-where"><div>${escapeHtml(g.venue || "")}</div><div class="gr-sub">${escapeHtml(bits.filter(Boolean).join(". "))}</div>${g.note ? `<div class="gr-sub gr-note">${escapeHtml(g.note)}</div>` : ""}</div>
  </${open.startsWith("<a") ? "a" : "div"}>`;
}

// Current line for a card: ESPN's (live.js) when it names one of the two teams,
// otherwise the weekly line from data.json. Spread is a positive number of points
// the favorite gives; fav is "away" or "home".
function lineFor(g) {
  let fav = null, spread = null, pick = false;
  const cur = LINES[g.id];
  if (cur && cur.details) {
    if (/^(even|pk|pick)/i.test(cur.details)) pick = true;
    else {
      const m = cur.details.match(/^(.+?)\s+-(\d+(?:\.\d+)?)$/);
      if (m) {
        const ab = m[1].trim().toUpperCase();
        if (ab === String(g.away.abbr || "").toUpperCase()) fav = "away";
        else if (ab === String(g.home.abbr || "").toUpperCase()) fav = "home";
        if (fav) spread = parseFloat(m[2]);
      }
    }
  }
  if (!pick && !fav && g.spread != null) {
    if (g.spread === 0) pick = true;
    else { fav = g.spread < 0 ? "home" : "away"; spread = Math.abs(g.spread); }
  }
  const total = cur && cur.total != null ? cur.total : (g.total || null);
  if (!pick && !fav && total == null) return null;
  return { fav, spread, pick, total };
}

/* ---------------- Single matchup (matchup.html) ---------------- */

function initMatchup() {
  const params = new URLSearchParams(location.search);
  const id = params.get("game");
  const g = (DATA.weekGames || []).find(x => x.id === id);
  const head = document.getElementById("matchupHeader");
  document.getElementById("printBothBtn").addEventListener("click", () => window.print());
  const mode = weekMode();
  if (mode !== "current") {
    const back = document.querySelector(".back-link");
    const bg = (DATA.weekGames || []).find(x => x.id === id);
    back.href = weekHref(VIEW_WEEK, gameSet(bg));
    back.textContent = `${weekName(VIEW_WEEK, gameSet(bg))} games`;
    document.getElementById("printBothBtn").hidden = true;   // printing is for this week's matchups
    document.body.classList.remove("mprint");
  }

  if (!g) {
    head.innerHTML = `<div class="empty-note">That game isn't on ${mode === "current" ? "this week's schedule anymore" : "the Week " + VIEW_WEEK + " schedule"}. <a href="index.html">See this week's matchups</a>.</div>`;
    teamCards.innerHTML = "";
    return;
  }

  const tag = s => `${s.rank ? "#" + s.rank + " " : ""}${s.abbr || s.name}`;
  document.title = `${tag(g.away)} ${g.neutral ? "vs" : "@"} ${tag(g.home)}${mode === "current" ? "" : ", " + weekName(VIEW_WEEK, gameSet(g))} · College · +EDGE`;
  // the page title names the game by school (the header under it has the records and ranks)
  const pageTitle = document.getElementById("pageTitle");
  if (pageTitle) pageTitle.textContent = `${g.away.name} ${g.neutral ? "vs" : "at"} ${g.home.name}, ${g.round ? postName(g) : "Week " + (g.week || VIEW_WEEK)}`;

  if (mode !== "current") {
    // another week (week strip): the game header, then the box score (finished) or a pointer
    // back (not played yet). The stats live on this week's matchups.
    const team = s => (s.key ? DATA.teams[s.key] : null) || null;
    head.innerHTML = renderHero(g, team(g.away), team(g.home));
    document.getElementById("edges").innerHTML = mode === "past" ? ""
      : `<div class="empty-note">The full matchup opens when ${VIEW_WEEK === POST_WEEK ? "the bowls are" : `Week ${VIEW_WEEK} is`} the current week.</div>`;
    teamCards.innerHTML = "";
    if (mode === "past" && typeof startLiveMatchup === "function") startLiveMatchup(g);
    return;
  }
  if (g.away.tbd || g.home.tbd) {
    // a playoff game whose teams aren't both set yet: the header and a note, no stats
    const team = s => (s.key ? DATA.teams[s.key] : null) || null;
    head.innerHTML = renderHero(g, team(g.away), team(g.home));
    document.getElementById("edges").innerHTML =
      `<div class="empty-note">The full matchup opens once both teams are set (the earlier round decides the TBD side). <a href="${weekHref(POST_WEEK, "playoff")}">See the playoff</a>.</div>`;
    teamCards.innerHTML = "";
    return;
  }

  const parts = renderMatchupParts(g);
  head.innerHTML = parts.head;
  if (typeof startLiveMatchup === "function") startLiveMatchup(g);
  // Fill the forecast and the current line into the header in place (live.js may be updating it too).
  const refreshExtras = () => { refreshHero(g); try { if (typeof drawBreakdown === "function") drawBreakdown(g); } catch (e) { /* optional */ } };
  if (typeof refreshLines === "function" && DATA.currentWeek) refreshLines(new Set([g.id]), refreshExtras);
  if (typeof startWeather === "function") startWeather([g], refreshExtras);
  document.getElementById("edges").innerHTML = parts.edges;
  teamCards.innerHTML = parts.cards;
  try { if (typeof startBreakdown === "function") startBreakdown(g); } catch (e) { /* the page works without the breakdown */ }
  // The +EDGE look (edge.js) lays the page out as sections with jump chips, so it has no phone tabs.
  if (typeof EDGE !== "undefined" && EDGE && typeof initEdgeGame === "function") {
    try { initEdgeGame(g).catch(() => { /* the full page still shows */ }); } catch (e) { /* the full page still shows */ }
  } else {
    try { if (typeof initPhoneMatchup === "function") initPhoneMatchup(); } catch (e) { /* the full page still shows */ }
  }
}

// Header, Head to Head and team cards for one game (used by the matchup page and Print all).
function renderMatchupParts(g) {
  const away = g.away.key ? DATA.teams[g.away.key] : null;
  const home = g.home.key ? DATA.teams[g.home.key] : null;
  let edges;
  if (away && home) {
    const n = Object.keys(DATA.teams).length;
    edges = `
      <h3 class="section-title">Head to head</h3>
      <div class="edge-grid">
        ${edgePanel(away, home)}
        ${edgePanel(home, away)}
      </div>
      ${pacePanel(away, home)}
      <p class="edge-key">Longer bar, better rank. Ranks are out of ${n} FBS teams. The edge goes to whichever side is better by at least one FBS standard deviation (so it counts how big the gap is, not just rank spots).${hasAdj() ? " Adj. rows are adjusted for the offenses and defenses each team has faced, as on the EPA page; the per-game rows are not, so a soft or hard schedule shows in them." : ""} INT compares interceptions thrown by the offense with interceptions made by the defense.${hasRushYpa() ? " Rush Yds / Att is season rushing yards divided by rushing attempts, with sacks counted as rushes the way college box scores do." : ""}${hasEff() ? " EPA / play (expected points added per play) and Success % (share of plays with positive EPA) use every run and pass play from cfbfastR play-by-play; for a defense they're what it allowed, so lower is better." : ""}${hasSitu() ? "<span class=\"edge-key-x\"> A red zone trip is a drive that ran a play inside the 20: RZ trips / G is how many a team makes (or allows) per game, Red zone TD % is the share that ended in a touchdown, and Pts / RZ trip is the points per trip at 7 for a touchdown and 3 for a field goal. Explosive % counts passes of 20+ yards and runs of 10+ per play. Sack rate is per pass play; havoc rate is plays with a tackle for loss, sack, interception, fumble or pass breakup, per play. For both, lower is better for an offense and higher for a defense.</span>" : ""}</p>`;
  } else {
    const other = away ? g.home : g.away;
    edges = `<h3 class="section-title">Head to head</h3>
      <div class="empty-note">No head-to-head comparison: ${escapeHtml(other.name)} isn't an FBS team, so its stats aren't tracked.</div>`;
  }
  const cards = `<h3 class="section-title">Full team stats</h3>` + [g.away, g.home]
    .map(s => s.key && DATA.teams[s.key] ? renderTeamCard(DATA.teams[s.key], s.qb) : nonFbsCard(s)).join("");
  return { head: renderHero(g, away, home), edges: edges + renderBetting(away, home), cards };
}

/* ---------------- Print all (print.html) ---------------- */

async function initPrintAll() {
  const all = DATA.weekGames || [];
  const ids = (new URLSearchParams(location.search).get("games") || "").split(",").filter(Boolean);
  const games = ids.length ? ids.map(id => all.find(g => g.id === id)).filter(Boolean) : all;
  const wrap = document.getElementById("printAll");
  const status = document.getElementById("printStatus");
  document.title = `${weekName(DATA.currentWeek, null)} matchups (${games.length}) · CFB Matchups`;

  if (!games.length) {
    status.textContent = "No games to print.";
    return;
  }
  // kickoff forecast for outdoor games (the header's info bar), waited for up to 8 seconds
  if (typeof startWeather === "function") {
    await Promise.race([startWeather(games, () => {}), new Promise(r => setTimeout(r, 8000))]).catch(() => {});
  }
  wrap.innerHTML = games.map(g => {
    const p = renderMatchupParts(g);
    return `<section class="print-matchup">
      <div class="matchup-header m-head">${p.head}</div>
      <div class="m-edges">${p.edges}</div>
      <div class="m-cards">${p.cards}</div>
    </section>`;
  }).join("");
  // per-team Print buttons don't belong on this page
  wrap.querySelectorAll(".print-btn-single").forEach(b => b.remove());

  const n = games.length;
  status.textContent = `${n} matchup${n === 1 ? "" : "s"} ready, ${2 * n} landscape pages (two per matchup)`;
  const btn = document.getElementById("printAllBtn");
  btn.disabled = false;
  btn.addEventListener("click", () => window.print());
  // open the print dialog automatically once everything has laid out
  if (new URLSearchParams(location.search).get("auto") !== "0") {
    requestAnimationFrame(() => setTimeout(() => window.print(), 400));
  }
}

// Spread is from the home team's side: negative = home favored.
function fmtSpread(g) {
  if (g.spread === null || g.spread === undefined) return null;
  if (g.spread === 0) return "Pick'em";
  const fav = g.spread < 0 ? g.home : g.away;
  return `${fav.abbr || fav.name} ${MINUS}${Math.abs(g.spread)}`;
}

function renderHero(g, away, home) {
  const final = g.completed && g.away.score != null && g.home.score != null;
  const d = new Date(g.start);
  const day = d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
  const time = final ? "Final" : g.timeTbd ? "Time TBD"
    : d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit", timeZoneName: "short" });
  const facts = [
    `${day}, ${time}`,
    [g.venue, g.city].filter(Boolean).join(", "),
  ].filter(Boolean).map(f => `<span>${escapeHtml(f)}</span>`);
  facts.push(`<span class="hero-wx" id="heroWx">${escapeHtml(heroWxText(g))}</span>`);
  if (g.neutral) facts.push(`<span>Neutral site</span>`);
  if (g.conferenceGame) facts.push(`<span>Conference game</span>`);
  if (g.tv) facts.push(`<span>TV: ${escapeHtml(g.tv)}</span>`);
  const line = spreadText(g), total = heroTotalText(g), imp = impliedText(g), move = lineMoveText(g);

  return `
  <div class="mh-week${g.note ? " has-note" : ""}">${g.round ? escapeHtml(postName(g)) : `Week ${g.week}${g.note ? ", " + escapeHtml(g.note) : ""}`}</div>
  <div class="game-hero">
    ${heroTeam(g.away, away, g.neutral ? "Team 1" : "Away", final ? g.away.score : null, final ? g.home.score : null, "away")}
    <div class="hero-mid">
      <div class="hero-live" id="heroLive" hidden></div>
      <div class="hero-line" id="heroLine"${line ? "" : " hidden"}>${escapeHtml(line)}</div>
      <div class="hero-total" id="heroTotal"${total ? "" : " hidden"}>${escapeHtml(total)}</div>
      <div class="hero-info hero-implied" id="heroImplied"${imp ? "" : " hidden"}>${escapeHtml(imp)}</div>
      <div class="hero-info hero-move" id="heroMove"${move ? "" : " hidden"}>${escapeHtml(move)}</div>
    </div>
    ${heroTeam(g.home, home, g.neutral ? "Team 2" : "Home", final ? g.home.score : null, final ? g.away.score : null, "home")}
  </div>
  <div class="hero-facts">${facts.join("")}</div>
  ${heroBoard(g, final)}`;
}

// The value board's view of this game, under the header: its projected line and total next to
// the market's, any bet it flags, and links to the game on the board and to the parlay tool.
function heroBoard(g, final) {
  const bg = boardGame(g);
  if (!bg || final) return "";
  const gap = bg.mkt_spread != null ? bg.margin - bg.mkt_spread : null;
  const lean = gap == null || Math.abs(gap) < 0.5 ? "" : ` (${(gap > 0 ? g.home : g.away).abbr} side by ${Math.abs(gap).toFixed(1)})`;
  const bets = bg.bets.length
    ? (bg.bets.some(b => b.stake > 0) ? "" : `<span class="vb-none">No bet.</span> `) + boardBetsHtml(bg.bets)
    : `<span class="vb-none">Not on the bet sheet</span>`;
  return `<div class="hero-board">
    <span class="vb-lbl">Value board</span>
    <span>Line <b>${escapeHtml(boardSpreadText(g, bg))}</b>${escapeHtml(lean)}</span>
    <span>Total <b>${bg.total.toFixed(1)}</b></span>
    ${bets}
    <span class="vb-links"><a href="${boardGameUrl(bg)}">Open on the value board</a> · <a href="${PARLAY_URL}">Parlay tool</a></span>
  </div>`;
}

// Fill the current line and the forecast into a header that is already on the page.
function refreshHero(g) {
  for (const [id, fn] of [["heroLine", spreadText], ["heroTotal", heroTotalText], ["heroImplied", impliedText], ["heroMove", lineMoveText]]) {
    const el = document.getElementById(id);
    if (el) { const t = fn(g); el.textContent = t || ""; el.hidden = !t; }
  }
  const wx = document.getElementById("heroWx");
  if (wx) wx.textContent = heroWxText(g);
}

// The current spread as "UGA −7.5" / "Pick'em" and the current total as "Total 52.5" (see lineFor).
function spreadText(g) {
  const ln = lineFor(g);
  if (!ln) return "";
  const favSide = ln.fav ? g[ln.fav] : null;
  return ln.pick ? "Pick'em" : favSide ? `${favSide.abbr || favSide.name} ${MINUS}${ln.spread}` : "";
}
function heroTotalText(g) {
  const ln = lineFor(g);
  return ln && ln.total != null ? `Total ${ln.total}` : "";
}

// The roof-or-forecast slot under the game header: an indoor game just says so; an
// outdoor game shows the forecast once it has loaded.
function heroWxText(g) {
  if (g.indoor === true) return "Dome";
  const w = g.completed ? null : WX[g.id];
  if (!w) return g.indoor === false ? "Outdoors" : "";
  return [w.text, w.daily ? `high ${w.temp}°` : `${w.temp}° at kickoff`,
    w.pop != null ? `${w.pop}% chance of rain` : null, w.wind != null ? `wind ${w.wind} mph` : null]
    .filter(Boolean).join(", ");
}

function heroTeam(s, t, side, score, otherScore, sideKey) {
  // the rating is this week's, so another week's header (week strip) leaves it out
  const rec = escapeHtml([[s.record, s.conference].filter(Boolean).join(", "), t && weekMode() === "current" ? `SRS ${dispNum(t.record.srs)}` : null].filter(Boolean).join(", "))
    + (s.qb ? `. ${escapeHtml(s.qb)}${weekMode() === "past" ? "" : injTag(qbLog(t && t.team, s.qb))} at QB` : "");
  const lost = score !== null && otherScore !== null && score < otherScore;
  return `
    <div class="hero-team" data-side="${sideKey}" style="${teamVars(s.name)}">
      <div class="hero-side">${side}</div>
      <div class="hero-name">${rankTag(s.rank)}${t ? teamLink(t) : escapeHtml(s.name)}</div>
      <div class="hero-score${lost ? " lost" : ""}"${score === null ? " hidden" : ""}>${score === null ? "" : score}</div>
      <div class="hero-rec">${rec}</div>
    </div>`;
}

// How far a value sits from the FBS average, in standard deviations, signed so better is positive.
// Head to Head names the side with the better league rank on every row (Even only when the two
// ranks are equal). The bar turns team color only when that side is also at least EDGE_SD better
// after this scaling, so a big edge still stands out by the size of the gap, not just rank spots.
// Same rule on the NFL and CFB sites.
const EDGE_SD = 1.0;
function zScore(getter, value, higherIsBetter) {
  const all = Object.values(DATA.teams).map(getter).filter(v => typeof v === "number");
  const m = all.reduce((a, b) => a + b, 0) / all.length;
  const sd = Math.sqrt(all.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, all.length - 1)) || 1;
  return (higherIsBetter ? 1 : -1) * (value - m) / sd;
}

// Rank a value among all FBS teams. higherIsBetter decides direction; ties share the lower rank.
function leagueRank(getter, value, higherIsBetter) {
  const all = Object.values(DATA.teams).map(getter);
  return 1 + all.filter(v => (higherIsBetter ? v > value : v < value)).length;
}

// Season rushing yards / rushing attempts, from the team box scores (which count sacks as
// rushes); for a defense it's what opponents averaged. Shown once the data carries it.
const RUSH_YPA_ROW = ["Rush Yds / Att", t => t.offense.rushYpa, t => t.defense.rushYpa, true, false, v => v.toFixed(2)];
function hasRushYpa() {
  return Object.values(DATA.teams).every(t => typeof t.offense.rushYpa === "number" && typeof t.defense.rushYpa === "number");
}

const PASS_COMP_ROW = ["Pass Yds / Comp", t => t.offense.passYdsComp, t => t.defense.passYdsComp, true, false, v => v.toFixed(2)];
function hasPassComp() {
  return Object.values(DATA.teams).every(t => typeof t.offense.passYdsComp === "number" && typeof t.defense.passYdsComp === "number");
}

const EDGE_ROWS = [
  // label, offense getter, defense getter, offense higher-better, defense higher-better, number format
  ["Points / G", t => t.offense.ppg, t => t.defense.papg, true, false],
  ["Rush Yds / G", t => t.offense.rushYdsG, t => t.defense.rushYdsG, true, false],
  RUSH_YPA_ROW,
  ["Pass Yds / G", t => t.offense.passYdsG, t => t.defense.passYdsG, true, false],
  ["INT / G", t => t.offense.int, t => t.defense.int, false, true],
];
// Touchdowns per game: few per game, so noisy; on screen only, under their own label.
const TD_GROUP = ["Touchdowns (per game)", [
  ["Rush TD / G", t => t.offense.rushTdG, t => t.defense.rushTdG, true, false],
  ["Pass TD / G", t => t.offense.passTdG, t => t.defense.passTdG, true, false],
]];

// EPA / play and success rate, from play-by-play (t.eff); shown when every team has them.
const EFF_ROWS = [
  ["EPA / play", t => t.eff.off.epa, t => t.eff.def.epa, true, false, v => v.toFixed(3)],
  ["Success %", t => t.eff.off.sr, t => t.eff.def.sr, true, false, v => v.toFixed(1)],
];
function hasEff() { return Object.values(DATA.teams).every(t => t.eff); }
// The same, adjusted for the offenses and defenses each team has faced (data/epa.json).
const f3 = v => (v >= 0 ? "+" : "") + v.toFixed(3);
const ADJ_ROWS = [
  ["EPA / play, adj.", t => t.adj.off.adj, t => t.adj.def.adj, true, false, f3],
  ["Pass EPA, adj.", t => t.adj.off.pass, t => t.adj.def.pass, true, false, f3],
  ["Rush EPA, adj.", t => t.adj.off.rush, t => t.adj.def.rush, true, false, f3],
  ["Success %", t => t.eff.off.sr, t => t.eff.def.sr, true, false, v => v.toFixed(1)],
];
function hasAdj() { return Object.values(DATA.teams).every(t => t.adj && t.adj.off && t.adj.def && t.eff); }
// Finishing drives, big plays and pass rush (t.situ, from scripts/situational.py), in labeled
// groups under the rows above. A row is shown only when every team has the number.
const sv = (side, key) => t => t.situ && t.situ[side][key] ? t.situ[side][key].v : null;
const SITU_GROUPS = [
  ["Finishing drives", [
    ["RZ trips / G", sv("off", "rzTripsG"), sv("def", "rzTripsG"), true, false, v => v.toFixed(1)],
    ["Red zone TD %", sv("off", "rzTd"), sv("def", "rzTd"), true, false, v => v.toFixed(1)],
    ["Pts / RZ trip", sv("off", "rzPts"), sv("def", "rzPts"), true, false, v => v.toFixed(2)],
    ["3rd down %", sv("off", "third"), sv("def", "third"), true, false, v => v.toFixed(1)],
  ]],
  ["Big plays", [
    ["Explosive %", sv("off", "explosive"), sv("def", "explosive"), true, false, v => v.toFixed(1)],
  ]],
  ["Pass rush and havoc", [
    ["Sack rate %", sv("off", "sackRate"), sv("def", "sackRate"), false, true, v => v.toFixed(1)],
    ["Havoc rate %", sv("off", "havoc"), sv("def", "havoc"), false, true, v => v.toFixed(1)],
  ]],
];
function hasSitu() { return Object.values(DATA.teams).every(t => t.situ); }
function edgeRows() {
  const base = hasRushYpa() ? EDGE_ROWS.slice() : EDGE_ROWS.filter(r => r !== RUSH_YPA_ROW);
  if (hasPassComp()) base.splice(base.findIndex(r => r[0] === "Pass Yds / G") + 1, 0, PASS_COMP_ROW);
  const rows = hasAdj() ? base.slice(0, 1).concat(ADJ_ROWS, base.slice(1))
    : hasEff() ? base.slice(0, 1).concat(EFF_ROWS, base.slice(1)) : base.slice();
  rows.push(TD_GROUP[0], ...TD_GROUP[1]);
  if (hasSitu()) {
    const teams = Object.values(DATA.teams);
    for (const [group, list] of SITU_GROUPS) {
      const ok = list.filter(([, og, dg]) => teams.every(t => og(t) != null && dg(t) != null));
      if (ok.length) rows.push(group, ...ok);
    }
  }
  return rows;
}

// One offense against the other defense, stat by stat. Each side's bar grows from the
// middle with its FBS rank (longer = better); a side with a big edge shows in its color.
function edgePanel(offTeam, defTeam) {
  const n = Object.keys(DATA.teams).length;
  const ov = teamVars(offTeam.team), dv = teamVars(defTeam.team);
  const oa = escapeHtml(offTeam.abbr), da = escapeHtml(defTeam.abbr);
  let extra = false;  // rows after the first group label are the newer ones; print leaves them out
  const rows = edgeRows().map(row => {
    if (typeof row === "string") { extra = true; return `<div class="tape-group">${escapeHtml(row)}</div>`; }
    const [label, offGet, defGet, offHi, defHi, fmt] = row;
    const o = offGet(offTeam), d = defGet(defTeam);
    const or = leagueRank(offGet, o, offHi), dr = leagueRank(defGet, d, defHi);
    const gap = zScore(offGet, o, offHi) - zScore(defGet, d, defHi);
    const side = or < dr ? "off" : dr < or ? "def" : "";   // better rank gets the edge; Even only on a tie
    const big = gap >= EDGE_SD ? "off" : gap <= -EDGE_SD ? "def" : "";   // colored bar: big edges only
    const w = r => Math.round(((n + 1 - r) / n) * 100);
    const edge = side === "off" ? `<b class="tc" style="${ov}">${oa}</b>`
      : side === "def" ? `<b class="tc" style="${dv}">${da}</b>` : `<span class="even">Even</span>`;
    return `<div class="tape${extra ? " tape-x" : ""}">
      <span class="lbl">${label}</span>
      <span class="num"><b>${dispNum(fmt ? fmt(o) : o)}</b> <span class="rk">#${or}</span></span>
      <span class="tl"><i class="tb${side === "off" && big === "off" ? " on" : ""}" style="width:${w(or)}%;${ov}"></i></span>
      <span class="tr"><i class="tb${side === "def" && big === "def" ? " on" : ""}" style="width:${w(dr)}%;${dv}"></i></span>
      <span><b>${dispNum(fmt ? fmt(d) : d)}</b> <span class="rk">#${dr}</span></span>
      <span class="num edge">${edge}</span>
    </div>`;
  }).join("");

  return `
  <div class="edge-panel">
    <h4><span class="tc" style="${ov}">${oa} offense</span> against <span class="tc" style="${dv}">${da} defense</span></h4>
    <div class="tape tape-h"><span></span><span class="num">${oa} offense</span><span></span><span></span><span>${da} defense</span><span class="num">Edge</span></div>
    ${rows}
  </div>`;
}

// Pace and tendency for both teams (t.pace): plays per game and early-down pass rate,
// with combined plays compared with the FBS average.
function pacePanel(a, h) {
  if (!a || !h || !a.pace || !h.pace || !a.pace.ppg || !h.pace.ppg) return "";
  const teams = Object.values(DATA.teams).filter(t => t.pace && t.pace.ppg);
  const lg = 2 * teams.reduce((s, t) => s + t.pace.ppg.v, 0) / teams.length;
  const both = a.pace.ppg.v + h.pace.ppg.v;
  const cell = (x, unit) => x ? `<b>${dispNum(x.v.toFixed(1))}${unit || ""}</b> <span class="rk">#${x.rank}</span>` : "—";
  const row = t => `<tr>
      <td><span class="pace-team">${slabHtml(t.abbr, t.team)} ${teamLink(t)}</span></td>
      <td class="num">${cell(t.pace.ppg)}</td>
      <td class="num">${cell(t.pace.edp, "%")}</td>
    </tr>`;
  return `<div class="pace-panel">
    <div class="pace-head">
      <h4>Pace and tendency</h4>
      <span class="pace-sum">Both teams combined: <b>${both.toFixed(1)} plays per game</b> (FBS average ${lg.toFixed(1)})</span>
    </div>
    <div class="pace-scroll"><table>
      <thead><tr><th>Team</th><th class="num">Plays / G</th><th class="num">Early-down pass rate</th></tr></thead>
      <tbody>${row(a)}${row(h)}</tbody>
    </table></div>
    <p class="bet-note">Plays are runs and passes (sacks count as passes). Early-down pass rate = share of 1st- and 2nd-down plays that were passes. Rank 1 = most plays, most pass-heavy.</p>
  </div>`;
}

// Usage block in a team card (t.usage): target share with the last three games, and carry share.
function usageBlock(t) {
  const u = t.usage;
  if (!u || !u.targets || !u.targets.length) return "";
  const name = (r, kind) => r.log && DATA.gameLogs && DATA.gameLogs[r.log]
    ? `<span class="pn"><button type="button" class="plink" data-log="${escapeHtml(r.log)}" data-kind="${kind}" data-pos="" data-name="${escapeHtml(r.player)}">${escapeHtml(r.player)}</button>${injTag(r.log)}</span>`
    : escapeHtml(r.player) + injTag(r.log);
  const trend = r => {
    const d = r.ts3 - r.ts;
    const cls = d >= 2 ? "up" : d <= -2 ? "down" : "";
    return `<span class="trend ${cls}">${cls === "up" ? "↑ " : cls === "down" ? "↓ " : ""}${r.ts3.toFixed(1)}%</span>`;
  };
  const rows = u.targets.map(r => `<tr>
      <td>${name(r, "receiving")}</td>
      <td class="num"><span class="share"><i style="width:${Math.min(100, Math.round(r.ts / 40 * 100))}%"></i></span><b>${r.ts.toFixed(1)}%</b></td>
      <td class="num">${trend(r)}</td>
    </tr>`).join("");
  const carries = (u.carries || []).map(c => `<span class="usage-chip">${name(c, "rushing")} <b>${c.cs.toFixed(1)}%</b></span>`).join("");
  return `<div class="usage-block">
    <h4>Usage</h4>
    <div class="table-block"><table>
      <thead><tr><th>Player</th><th class="num">Target share</th><th class="num" title="Target share over the team's last three games">Last 3</th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div>
    ${carries ? `<div class="usage-carries"><span class="lbl">Carry share</span>${carries}</div>` : ""}
    <p class="bet-note">Target share = share of team targets, from play-by-play; Last 3 = the same over the last three games (arrow when it moved 2 points or more). College data has no snap counts.</p>
  </div>`;
}

function nonFbsCard(s) {
  return `<div class="team-card" data-team="${escapeHtml(s.name)}" style="${teamVars(s.name)}">
    <div class="team-card-header">
      <div class="team-name-block">
        ${slabHtml(s.abbr || s.name, s.name)}
        <h2>${escapeHtml(s.name)}</h2>
        <div class="record"><b>${escapeHtml(s.record || "")}</b> <span class="conf">${escapeHtml(s.conference || "FCS")}</span></div>
      </div>
    </div>
    <div class="empty-note">Stats are only tracked for FBS teams, so there's no breakdown for ${escapeHtml(s.name)}.</div>
  </div>`;
}

/* ---------------- Team cards (matchup page and print) ---------------- */


// A starter who joined mid-season has no stats in his new team's tables, so the matchup card adds
// his rows from his old team's tables, tagged "with ABBR" (Nov 16, 2026; same as the NFL site).
function newQbRows(t, qb) {
  const out = { passing: null, rushing: null };
  const nn = n => String(n || "").toLowerCase().replace(/\b(jr|sr|ii|iii|iv|v)\b\.?/g, "").replace(/[^a-z]/g, "");
  if (!qb || (t.passing || []).some(r => nn(r.player) === nn(qb))) return out;
  for (const o of Object.values(DATA.teams)) {
    if (o === t) continue;
    for (const k of ["passing", "rushing"]) {
      const r = (o[k] || []).find(x => nn(x.player) === nn(qb));
      if (r && !out[k]) out[k] = { ...r, from: o.abbr };
    }
  }
  return out;
}

function renderTeamCard(t, qb) {
  if (!t) return "";
  const nq = newQbRows(t, qb);
  const addQb = (rows, r) => r ? [r, ...(rows || [])] : rows;
  const avg = DATA.leagueAverage;
  const gr = DATA.gaugeRanges;
  const pop = kind => (dpHas(t) ? { team: t.team, kind } : null);

  return `
  <div class="team-card" data-team="${escapeHtml(t.team)}" style="${teamVars(t.team)}">
    <div class="team-card-header">
      <div class="team-name-block">
        ${slabHtml(t.abbr, t.team)}
        <h2>${rankTag(t.apRank)}${teamLink(t)}</h2>
        <div class="record"><b>${t.record.w}-${t.record.l}${t.record.t ? "-" + t.record.t : ""}</b>${t.conference ? ` <span class="conf">${escapeHtml(t.conference)}</span>` : ""}</div>
      </div>
      <div class="rating-badges">
        ${badge("SoS", t.record.sos)}
        ${badge("OSRS", t.record.osrs)}
        ${badge("DSRS", t.record.dsrs)}
        ${badge("SRS", t.record.srs)}
      </div>
      <button class="print-btn print-btn-single no-print" type="button" onclick="printOneTeam('${escapeHtml(t.team).replace(/'/g, "\\'")}')">Print</button>
    </div>

    <div class="stat-columns">
      <div class="stat-col offense">
        <h3>Offense</h3>
        <div class="gauges">
          ${gaugeBlock("Rush Yds/G", t.offense.rushYdsG, gr.offRushYdsG, t.offense.rushYdsGRank)}
          ${gaugeBlock("Pass Yds/G", t.offense.passYdsG, gr.offPassYdsG, t.offense.passYdsGRank)}
        </div>
        <div class="mini-stats">
          ${miniStat("Rush TD/G", t.offense.rushTdG, avg.rushTdG)}
          ${miniStat("Pass TD/G", t.offense.passTdG, avg.passTdG)}
          ${miniStat("PPG", t.offense.ppg, avg.ppg)}
        </div>
      </div>

      <div class="center-col">
        <div class="rank-line">
          <div class="lbl">Run game</div>
          <div class="val">${fmtRank(t.offense.rushYdsGRank)} <span>off</span> / ${fmtRank(t.defense.rushYdsGRank)} <span>def</span></div>
        </div>
        <div class="rank-line">
          <div class="lbl">Pass game</div>
          <div class="val">${fmtRank(t.offense.passYdsGRank)} <span>off</span> / ${fmtRank(t.defense.passYdsGRank)} <span>def</span></div>
        </div>
      </div>

      <div class="stat-col defense">
        <h3>Defense</h3>
        <div class="gauges">
          ${gaugeBlock("Rush Yds/G", t.defense.rushYdsG, gr.defRushYdsG, t.defense.rushYdsGRank, pop("rush"))}
          ${gaugeBlock("Pass Yds/G", t.defense.passYdsG, gr.defPassYdsG, t.defense.passYdsGRank, pop("pass"))}
        </div>
        <div class="mini-stats">
          ${miniStat("Rush TD/G", t.defense.rushTdG, avg.rushTdG)}
          ${miniStat("Pass TD/G", t.defense.passTdG, avg.passTdG)}
          ${miniStat("PA/G", t.defense.papg, avg.ppg)}
        </div>
      </div>
    </div>

    <div class="tables-row">
      ${playerTable("Passing", withAvgC(addQb(t.passing, nq.passing)), [
        ["Player", "player", "text"],
        ["Yds/G", "ydsG", "num"],
        ["TD", "td", "num"],
        ["Int", "int", "num"],
        ["Cmp/G", "cmp", "num"],
        ["Pass<br>Yds /<br>Comp", "ypc", "num"],
      ], t.abbr)}
      ${playerTable("Rushing", addQb(t.rushing, nq.rushing), [
        ["Player", "player", "text"],
        ["Yds/G", "ydsG", "num"],
        ["TD", "td", "num"],
        ["Y/A", "ya", "num"],
        ["A/G", "ag", "num"],
      ], t.abbr)}
      ${playerTable("Receiving", t.receiving, [
        ["Player", "player", "text"],
        ["Yds/G", "ydsG", "num"],
        ["TD", "td", "num"],
        ["Y/R", "yr", "num"],
        ["Rec/G", "rec", "num"],
      ], t.abbr)}
    </div>

    ${injuryReport(t)}

    ${usageBlock(t)}

    <div class="defpos-row">
      ${defPosBlock("Defense vs RB", t.defVsPosition.rb, dpPosHas(t) ? { team: t.team, kind: "rb" } : null)}
      ${defPosBlock("Defense vs receiving RB", t.defVsPosition.recRb, dpPosHas(t) ? { team: t.team, kind: "recRb" } : null)}
      ${defPosBlock("Defense vs TE", t.defVsPosition.te, dpPosHas(t) ? { team: t.team, kind: "te" } : null)}
      ${defPosBlock("Defense vs WR", t.defVsPosition.wr, dpPosHas(t) ? { team: t.team, kind: "wr" } : null)}
    </div>
  </div>`;
}

function badge(label, value) {
  const cls = value > 0 ? "pos" : value < 0 ? "neg" : "";
  return `<div class="badge"><span class="label">${label}</span><span class="value ${cls}">${dispNum(value)}</span></div>`;
}

function miniStat(label, value, avg) {
  return `<div class="mini-stat">
    <div class="val">${value}</div>
    <div class="lbl">${label}</div>
    <div class="avg">avg ${avg}</div>
  </div>`;
}

function fmtRank(r) {
  if (r === null || r === undefined) return "—";
  return "#" + r;
}

// pop = { team, kind: "rb" | "recRb" | "te" | "wr" } makes the block open its game-by-game popup (dpPosHtml)
function defPosBlock(title, d, pop) {
  if (!d) return `<div class="defpos-block"><h4>${title}</h4><div class="empty-note">No data</div></div>`;
  const open = pop ? ` dpop" data-team="${escapeHtml(pop.team)}" data-kind="${pop.kind}" tabindex="0" role="button" aria-haspopup="dialog" aria-expanded="false" aria-label="${title}, ${d.yds} yards a game: show it game by game` : "";
  return `<div class="defpos-block${open}">
    <h4>${title}</h4>
    <div class="defpos-stats">
      <div class="item"><div class="val">${fmtRank(d.rank)}</div><div class="lbl">rank</div></div>
      <div class="item"><div class="val">${d.yds}</div><div class="lbl">yds/G</div></div>
      <div class="item"><div class="val">${d.td}</div><div class="lbl">TD/G</div></div>
    </div>
  </div>`;
}

// Pass Yds / Comp = passing yards per completion: the data's ypc, or season yards ÷ completions
// worked out from the per-game numbers (data built before ypc was added)
function withAvgC(rows) {
  return (rows || []).map(r => r.ypc != null ? r : { ...r, ypc: r.cmp > 0 ? Math.round((10 * r.ydsG) / r.cmp) / 10 : null });
}

// Position after the player's name in the Rushing and Receiving tables (Passing is all QBs)
const posTag = (r, kind) => (kind !== "passing" && r.pos ? ` <span class="pt-pos">${escapeHtml(r.pos)}</span>` : "")
  + (r.from ? ` <span class="pt-pos pt-from" title="Season stats with ${escapeHtml(r.from)}; starting here">with ${escapeHtml(r.from)}</span>` : "");

// Typical (the value board's feed, `t`): the model's 50/50 yardage for the player this week. Shown
// after Yds/G in the current week when the board has it for anyone in the table; otherwise the
// column is left out. Display only (Nov 18, 2026).
const TYPICAL_STAT = { passing: "pass_yds", rushing: "rush_yds", receiving: "rec_yds" };
const TYPICAL_TITLE = "The value board's 50/50 number for him this week: he is as likely to finish above it as below it. Its projection is an average and sits a little higher.";
function typicalOf(abbr, r, kind) {
  if (!abbr || !BOARD || weekMode() !== "current" || !TYPICAL_STAT[kind]) return null;
  const bp = boardPlayer(abbr, r.player);
  const v = bp && bp.t ? bp.t[TYPICAL_STAT[kind]] : null;
  return v == null ? null : v;
}

function playerTable(title, rows, cols, abbr) {
  if (!rows || rows.length === 0) {
    return `<div class="table-block"><h4>${title}</h4><div class="empty-note">No data</div></div>`;
  }
  const kind = title.toLowerCase();
  const capOn = !!CAPPED && kind in CAP_KIND;
  const hasTyp = rows.some(r => typicalOf(abbr, r, kind) != null);
  if (hasTyp) {
    const i = cols.findIndex(c => c[1] === "ydsG");
    cols = [...cols.slice(0, i + 1), [`<span title="${escapeHtml(TYPICAL_TITLE)}">Typical</span>`, "__typical", "num"], ...cols.slice(i + 1)];
  }
  const head = cols.map(([label, key, type]) => `<th class="${type === "num" ? "num" : ""}">${label}${capOn && key === "ydsG" ? `<span class="capd-h" title="Yards per game with every long play counted at no more than the FBS 97.5th percentile">Capped</span>` : ""}</th>`).join("");
  const body = rows.map(r => {
    const cells = cols.map(([, key, type]) => {
      if (key === "__typical") { const v = typicalOf(abbr, r, kind); return `<td class="num typ">${v == null ? "—" : Math.round(v)}</td>`; }
      const txt = escapeHtml(type === "num" ? dispNum(r[key] ?? "—") : String(r[key] ?? "—"));
      const val = key === "player" && r.log && DATA.gameLogs && DATA.gameLogs[r.log]
        ? `<span class="pn"><button type="button" class="plink" data-log="${escapeHtml(r.log)}" data-kind="${kind}" data-pos="${escapeHtml(r.pos || "")}" data-name="${txt}">${txt}</button>${posTag(r, kind)}${injTag(r.log)}</span>`
        : txt + (key === "player" ? posTag(r, kind) + injTag(r.log) : "");
      return `<td class="${type === "num" ? "num" : ""}">${val}${capOn && key === "ydsG" ? cappedCell(r, kind) : ""}</td>`;
    }).join("");
    return `<tr>${cells}</tr>`;
  }).join("");
  return `<div class="table-block${hasTyp ? " has-typ" : ""}">
    <h4>${title}</h4>
    <table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>
  </div>`;
}

// --- Gauge (SVG semicircle) ---
// pop = { team, kind: "pass" | "rush" } makes the dial open the Defense game popup (dpPassHtml / dpRushHtml)
function gaugeBlock(label, value, range, rank, pop) {
  const svg = gaugeSvg(value, range.min, range.max);
  const open = pop ? ` dpop" data-team="${escapeHtml(pop.team)}" data-kind="${pop.kind}" tabindex="0" role="button" aria-haspopup="dialog" aria-expanded="false" aria-label="${label} allowed, ${value}: show it game by game` : "";
  return `<div class="gauge-block${open}">
    ${svg}
    <div class="gauge-value">${value}</div>
    <div class="gauge-label">${label}</div>
    <div class="gauge-rank">${fmtRank(rank)} in FBS</div>
  </div>`;
}

function gaugeSvg(value, min, max) {
  const clamped = Math.max(min, Math.min(max, value));
  const pct = (clamped - min) / (max - min || 1);
  const angle = 180 * pct; // 0 = left (min), 180 = right (max)

  const cx = 60, cy = 58, r = 46;
  const startAngle = 180; // left
  const endAngle = 180 - angle; // sweep toward right as pct increases

  const toXY = (deg) => {
    const rad = (deg * Math.PI) / 180;
    return [cx + r * Math.cos(rad), cy - r * Math.sin(rad)];
  };

  const [sx, sy] = toXY(180);
  const [ex, ey] = toXY(180 - angle);
  const largeArc = angle > 180 ? 1 : 0;

  const arcPath = `M ${sx.toFixed(2)} ${sy.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${ex.toFixed(2)} ${ey.toFixed(2)}`;

  // needle
  const needleAngleDeg = 180 - angle;
  const needleRad = (needleAngleDeg * Math.PI) / 180;
  const nx = cx + (r - 6) * Math.cos(needleRad);
  const ny = cy - (r - 6) * Math.sin(needleRad);

  return `
  <svg viewBox="0 0 120 66" width="120" height="66" aria-hidden="true">
    <path class="g-track" d="M ${cx - r} ${cy} A ${r} ${r} 0 1 1 ${cx + r} ${cy}" fill="none" stroke-width="8"/>
    <path class="g-arc" d="${arcPath}" fill="none" stroke-width="8"/>
    <line class="g-needle" x1="${cx}" y1="${cy}" x2="${nx.toFixed(2)}" y2="${ny.toFixed(2)}" stroke-width="2"/>
    <circle class="g-hub" cx="${cx}" cy="${cy}" r="3.5"/>
  </svg>`;
}

function printOneTeam(teamName) {
  document.body.classList.add("print-single");
  const cards = document.querySelectorAll(".team-card");
  cards.forEach(c => {
    if (c.dataset.team !== teamName) c.classList.add("print-hide");
  });
  window.print();
}

window.addEventListener("afterprint", () => {
  document.querySelectorAll(".team-card.print-hide").forEach(c => c.classList.remove("print-hide"));
  document.body.classList.remove("print-single");
});

/* ---------------- Player game logs: hover tooltip + click panel ---------------- */
// DATA.gameLogs["ABBR|athlete_id"] = [{ w, opp, at, res, cmp, att, pYds, pTd, int, car, rYds,
// rTd, rec, recYds, recTd }], one entry per game played for that team; stats left out are 0,
// and "at" is only present (true) for road games.

const LOG_GROUPS = {
  passing: [["C/Att", e => `${e.cmp || 0}/${e.att || 0}`], ["Yds", e => e.pYds || 0], ["TD", e => e.pTd || 0], ["Int", e => e.int || 0]],
  rushing: [["Att", e => e.car || 0], ["Yds", e => e.rYds || 0], ["TD", e => e.rTd || 0],
    ["Y/A", e => e.car ? ((e.rYds || 0) / e.car).toFixed(1) : "—"]],
  receiving: [["Rec", e => e.rec || 0], ["Yds", e => e.recYds || 0], ["TD", e => e.recTd || 0],
    ["Y/R", e => e.rec ? ((e.recYds || 0) / e.rec).toFixed(1) : "—"]],
};
const GROUP_LABEL = { passing: "Passing", rushing: "Rushing", receiving: "Receiving" };
const hasGroup = {
  passing: e => e.att > 0,
  rushing: e => e.car > 0 || !!e.rYds || !!e.rTd,
  receiving: e => e.rec > 0 || !!e.recYds || !!e.recTd,
};

function oppText(e) { return `${e.at ? "@" : "vs"} ${e.opp}`; }
function teamOfLog(key) {
  const abbr = key.split("|")[0];
  return Object.values(DATA.teams).find(t => t.abbr === abbr) || null;
}
function gamesText(n) { return `${n} game${n === 1 ? "" : "s"}`; }

// Rnk column in the hover popup: where the opponent's defense ranked against the player's position
// COMING INTO that week (yds/G allowed in its games before week w), not where it ranks now.
// Passing popups get the pass defense rank (allowed.pass, the Pass Yds/G dial's number).
// Same per-game lines and the same ranking rule as defVsPosition (ties share the lower number),
// so with every game counted it gives the blocks' ranks. No rank before a defense's first game.
const RANK_INTO = {};
function logRankKind(kind, pos) {
  const P = (pos || "").toUpperCase(), rb = P === "RB" || P === "FB";
  if (kind === "passing") return "pass";   // pass defense rank (pass yds/G allowed, the Defense dial's number)
  if (kind === "rushing") return rb ? "rb" : null;
  if (kind === "receiving") return P === "TE" ? "te" : rb ? "recRb" : P === "WR" ? "wr" : null;
  return null;
}
function rankInto(oppAbbr, week, rk) {
  const id = rk + "|" + week;
  if (!RANK_INTO[id]) {
    const c = DP_POS[rk], rows = [];
    for (const t of Object.values(DATA.teams)) {
      const gs = dpGames(t).filter(e => e.w < week);
      if (!gs.length || gs.some(e => !e.allowed || (c && !e.allowed[c.list]))) continue;
      rows.push([t.abbr, gs.reduce((s, e) => s + (c ? dpSum(dpPosLines(e, c), "yds") : e.allowed.pass || 0), 0) / gs.length]);
    }
    const m = RANK_INTO[id] = {};
    for (const [a, v] of rows) m[a] = 1 + rows.filter(x => x[1] < v - 1e-9).length;
  }
  return RANK_INTO[id][oppAbbr] || null;
}
const RANK_WHO = { pass: "pass defense rank (pass yds/G)", rb: "rank vs RBs (rush yds/G)", recRb: "rank vs RBs (rec yds/G)", te: "rank vs TEs (rec yds/G)", wr: "rank vs WRs (rec yds/G)" };

// This week's game for the team in a log key, for the popup's last row: { w, at, opp } or null.
function nextGameOf(key) {
  const team = teamOfLog(key), g = team && weekGameFor(team.team);
  if (!g || !LIVE_WEEK) return null;
  const away = g.away.key === team.team, o = away ? g.home : g.away;
  return { w: LIVE_WEEK, at: away && !g.neutral, opp: o.abbr || o.name };
}
// The popup's "this week" row: the coming opponent and its rank coming into this week (the number
// the Defense vs position block shows now; a dash for a non-FBS opponent). Left out once the game
// is in the player's log.
function nextRowHtml(nx, rk, log, span) {
  if (!nx || !rk || log.some(e => e.w >= nx.w)) return "";
  return `<tr class="ptip-next"><td>${nx.w}</td><td>${escapeHtml(oppText(nx))}</td><td class="num rnk">${rankInto(nx.opp, nx.w, rk) || "—"}</td><td colspan="${span}" class="ptip-next-note">This week</td></tr>`;
}

// Long column in the hover popup only (not the full game log): the longest catch for WRs and TEs in
// receiving popups, the longest rush for RBs and FBs in rushing popups. rLng / recLng come from the
// build; a game with carries or catches but no number had a long of 0 (zeros are left out of the
// file). Data built before the field existed shows a dash.
let HAS_LONG = null;
function popupLongCol(kind, pos) {
  if (HAS_LONG === null) HAS_LONG = !!(DATA.gameLogs && Object.values(DATA.gameLogs).some(l => l.some(e => "rLng" in e || "recLng" in e)));
  const P = (pos || "").toUpperCase();
  if (kind === "receiving" && (P === "WR" || P === "TE"))
    return ["Long", e => e.rec && HAS_LONG ? (e.recLng || 0) : "—", "Longest reception that game"];
  if (kind === "rushing" && (P === "RB" || P === "FB"))
    return ["Long", e => e.car && HAS_LONG ? (e.rLng || 0) : "—", "Longest rush that game"];
  return null;
}
function tooltipHtml(name, kind, log, key, pos) {
  if (pos === undefined && key) pos = (playerIndex()[key] || {}).pos;
  const lc = popupLongCol(kind, pos);
  const cols = (LOG_GROUPS[kind] || []).concat(lc ? [lc] : []);
  const rk = logRankKind(kind, pos);
  const head = `<th>Wk</th><th>Opp</th>${rk ? `<th class="num" title="Opponent's ${RANK_WHO[rk]} coming into that week">Rnk</th>` : ""}${cols.map(([l, , t]) => `<th class="num"${t ? ` title="${t}"` : ""}>${l}</th>`).join("")}`;
  const body = log.map(e => `<tr><td>${e.w}</td><td>${escapeHtml(oppText(e))}</td>${rk ? `<td class="num rnk">${rankInto(e.opp, e.w, rk) || "—"}</td>` : ""}${cols.map(([, f]) => `<td class="num">${f(e)}</td>`).join("")}</tr>`).join("")
    + nextRowHtml(key ? nextGameOf(key) : null, rk, log, cols.length);
  return `<div class="ptip-head"><b>${name}</b><span>${GROUP_LABEL[kind] || ""}, ${gamesText(log.length)}</span></div>
    ${injLine(key, "ptip-inj")}
    <table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>
    ${rk ? `<div class="ptip-foot ptip-rnk">Rnk = the opponent's FBS ${RANK_WHO[rk]} coming into that week. #1 allows the fewest; a dash = not FBS or no games yet.</div>` : ""}
    <div class="ptip-foot">Click for full game log and prop check</div>`;
}

function panelHtml(name, key, log, kind, pos) {
  const t = teamOfLog(key);
  const groups = ["passing", "rushing", "receiving"].filter(g => log.some(hasGroup[g]));
  if (kind && LOG_GROUPS[kind] && !groups.includes(kind)) groups.push(kind);
  const gh = groups.map(g => `<th colspan="${LOG_GROUPS[g].length}" class="grp gstart">${GROUP_LABEL[g]}</th>`).join("");
  const sub = groups.map(g => LOG_GROUPS[g].map(([l], i) => `<th class="num${i === 0 ? " gstart" : ""}">${l}</th>`).join("")).join("");
  const body = log.map(e => {
    const rc = e.res && e.res[0] === "W" ? "pos" : e.res && e.res[0] === "L" ? "neg" : "";
    return `<tr>
    <td>${e.w}</td><td>${escapeHtml(oppText(e))}</td><td class="res ${rc}">${escapeHtml(e.res || "")}</td>
    ${groups.map(g => LOG_GROUPS[g].map(([, f], i) => `<td class="num${i === 0 ? " gstart" : ""}">${f(e)}</td>`).join("")).join("")}<td class="num prop-cell gstart"></td></tr>`;
  }).join("");
  return `<div class="plog-card" role="dialog" aria-modal="true" aria-labelledby="plogTitle">
    <div class="plog-top">
      <div>
        <h3 id="plogTitle">${name}${injTag(key)}</h3>
        <div class="plog-sub">${pos ? escapeHtml(pos) + ", " : ""}${t ? escapeHtml(t.team) + ", " : ""}${gamesText(log.length)}</div>
        ${injLine(key, "plog-inj")}
      </div>
      <button type="button" class="plog-close" aria-label="Close">✕</button>
    </div>
    <div class="plog-scroll">
      <table>
        <thead>
          <tr><th colspan="3"></th>${gh}<th class="grp gstart">Prop</th></tr>
          <tr><th>Wk</th><th>Opp</th><th>Result</th>${sub}<th class="num gstart prop-head"></th></tr>
        </thead>
        <tbody>${body}</tbody>
      </table>
    </div>
    ${propToolHtml(groups, kind, pos)}
    <div class="plog-note">Regular-season games played for ${t ? escapeHtml(t.team) : "this team"} only.</div>
  </div>`;
}

(function setupPlayerLogs() {
  const canHover = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  let tip = null, panel = null, lastFocus = null, quiet = false;

  function hideTip() { if (tip) tip.hidden = true; }
  function showTip(btn) {
    const log = DATA && DATA.gameLogs && DATA.gameLogs[btn.dataset.log];
    if (!log || (panel && !panel.hidden)) return;
    if (!tip) { tip = document.createElement("div"); tip.className = "ptip no-print"; document.body.appendChild(tip); }
    tip.innerHTML = tooltipHtml(escapeHtml(btn.dataset.name), btn.dataset.kind, log, btn.dataset.log);
    tip.hidden = false;
    // next to the name: to its right if it fits, otherwise below (or above near the bottom)
    const r = btn.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
    const vw = window.innerWidth, vh = window.innerHeight;
    let left, top;
    if (r.right + 10 + w <= vw - 8) {
      left = r.right + 10;
      top = Math.min(r.top - 8, vh - h - 8);
    } else {
      left = Math.min(r.left, vw - w - 8);
      top = r.bottom + 6 + h > vh - 8 ? r.top - h - 6 : r.bottom + 6;
    }
    tip.style.left = Math.max(8, left) + "px";
    tip.style.top = Math.max(8, top) + "px";
  }
  function closePanel() {
    if (!panel || panel.hidden) return;
    panel.hidden = true;
    document.body.classList.remove("plog-open");
    if (lastFocus) { quiet = true; lastFocus.focus(); quiet = false; }
  }
  function openPanel(btn) {
    const log = DATA && DATA.gameLogs && DATA.gameLogs[btn.dataset.log];
    if (!log) return;
    hideTip();
    if (!panel) {
      panel = document.createElement("div");
      panel.className = "plog no-print";
      panel.addEventListener("click", e => { if (e.target === panel || e.target.closest(".plog-close")) closePanel(); });
      document.body.appendChild(panel);
    }
    lastFocus = btn;
    const pos = btn.dataset.pos || "";
    panel.innerHTML = panelHtml(escapeHtml(btn.dataset.name), btn.dataset.log, log, btn.dataset.kind, pos);
    const card = panel.querySelector(".plog-card");
    const statSel = card.querySelector(".prop-stat"), ctx = card.querySelector(".prop-ctx");
    const refresh = () => { updateProp(card, log); ctx.innerHTML = oppContext(btn.dataset.log, statSel.value, pos); };
    statSel.addEventListener("change", refresh);
    card.querySelector(".prop-line").addEventListener("input", () => updateProp(card, log));
    refresh();
    panel.hidden = false;
    document.body.classList.add("plog-open");
    panel.querySelector(".plog-close").focus();
  }

  // Used by the player search: open a player's log without a table button.
  window.openPlayerLog = (p, returnFocus) => openPanel({
    dataset: { log: p.key, name: p.name, kind: p.kind, pos: p.pos },
    focus: () => returnFocus && returnFocus.focus(),
  });

  document.addEventListener("click", e => {
    const btn = e.target.closest && e.target.closest(".plink");
    if (btn) openPanel(btn);
  });
  document.addEventListener("keydown", e => { if (e.key === "Escape") { closePanel(); hideTip(); } });
  if (canHover) {
    document.addEventListener("mouseover", e => {
      const btn = e.target.closest && e.target.closest(".plink");
      if (btn) showTip(btn);
    });
    document.addEventListener("mouseout", e => {
      const btn = e.target.closest && e.target.closest(".plink");
      if (btn && !btn.contains(e.relatedTarget)) hideTip();
    });
    document.addEventListener("focusin", e => { const b = e.target.closest && e.target.closest(".plink"); if (b && !quiet) showTip(b); });
    document.addEventListener("focusout", e => { if (e.target.closest && e.target.closest(".plink")) hideTip(); });
  }
  window.addEventListener("scroll", hideTip, { passive: true });
  window.addEventListener("beforeprint", () => { hideTip(); closePanel(); });
})();

/* ---------------- Implied team totals and line movement ---------------- */

// Implied totals from the current spread and O/U (see lineFor): favorite = (total + spread) / 2.
function impliedTotals(g) {
  const ln = lineFor(g);
  if (!ln || ln.total == null || (!ln.pick && !ln.fav)) return null;
  const half = ln.pick ? 0 : ln.spread / 2;
  const fav = ln.total / 2 + half, dog = ln.total / 2 - half;
  const away = ln.fav === "away" ? fav : ln.fav === "home" ? dog : fav;
  const home = ln.fav === "home" ? fav : ln.fav === "away" ? dog : fav;
  return { away: +away.toFixed(1), home: +home.toFixed(1) };
}
function impliedText(g) {
  if (g.completed) return "";
  const it = impliedTotals(g);
  return it ? `Implied ${g.away.abbr} ${it.away}, ${g.home.abbr} ${it.home}` : "";
}

// Weekly consensus spread (home side, negative = home favored) as "ABBR −7" / "PK".
function spreadLabel(g, homeSpread) {
  if (homeSpread == null) return "—";
  if (homeSpread === 0) return "PK";
  return homeSpread < 0 ? `${g.home.abbr} ${MINUS}${-homeSpread}` : `${g.away.abbr} ${MINUS}${homeSpread}`;
}
// Line movement: the consensus line at this week's first build (g.lineOpen) against the
// consensus line at the latest build (g.spread / g.total), so both ends come from the same source.
// { when: "Tue", spread: what the spread opened at if it has moved (else null), total: likewise }.
function lineMove(g) {
  const o = g.lineOpen;
  if (!o || g.completed) return null;
  const hasSpread = o.spread != null && g.spread != null, hasTotal = o.total != null && g.total != null;
  if (!hasSpread && !hasTotal) return null;  // no line to compare
  const when = o.at ? new Date(o.at + "T12:00:00").toLocaleDateString(undefined, { weekday: "short" }) : "earlier";
  return {
    when,
    spread: hasSpread && Math.abs(o.spread - g.spread) >= 0.5 ? spreadLabel(g, o.spread) : null,
    total: hasTotal && Math.abs(o.total - g.total) >= 0.5 ? o.total : null,
  };
}
function lineMoveBits(m) {
  return [m.spread ? `spread opened ${m.spread}` : null, m.total != null ? `total opened ${m.total}` : null].filter(Boolean);
}
function lineMoveText(g) {
  const m = lineMove(g);
  if (!m) return "";
  const bits = lineMoveBits(m);
  return bits.length ? `Since ${m.when}: ${bits.join(", ")}` : `No line move since ${m.when}`;
}

/* ---------------- Betting trends (ATS and over/under) ---------------- */
// t.betting = { ats, fav, dog, home, away: {w,l,p}, ou: {o,u,p}, games: [{ w, opp, at, line, score, ats, total, ou }] }
// line is the team's own line from the cfbfastR matchup line (negative = favored).

// Collapsed by default: a team's record against the spread over a few games doesn't predict the
// next one (the closing line already prices what's behind it), so it's there to look up, not lead.
function renderBetting(a, b) {
  const teams = [a, b].filter(t => t && t.betting);
  if (!teams.length) return "";
  return `<details class="bet-section bet-fold no-print">
    <summary><h3 class="section-title">Betting trends</h3><span class="bet-fold-note">ATS and over/under records, game by game. Show</span></summary>
    <p class="edge-key bet-caution">A record against the spread over a handful of games doesn't predict the next one: the closing line already prices what's behind it. Use these to look up results, not to pick sides.</p>
    <div class="edge-grid">${teams.map(bettingPanel).join("")}</div>
    <p class="edge-key">Against the spread (ATS) and over/under records use each completed game's consensus line from the cfbfastR matchup lines, rounded to the half point. W-L-P = wins, losses and pushes; percentages leave out pushes. Neutral-site games count in ATS, Fav and Dog but not Home or Away. Games against FCS teams have no line and are left out.</p>
  </details>`;
}

function fmtLine(x) {
  if (x === null || x === undefined) return "—";
  return x === 0 ? "PK" : x > 0 ? `+${x}` : `${x}`;
}
function wlp(r) { return `${r.w}-${r.l}${r.p ? "-" + r.p : ""}`; }
function pctOf(n, d, what) { return `<span class="rk">${d ? Math.round((100 * n) / d) + "%" + (what || "") : ""}</span>`; }
function resTag(r) { return `<span class="tag ${r === "O" ? "W" : r === "U" ? "L" : r}">${r}</span>`; }

function bettingPanel(t) {
  const b = t.betting;
  const chip = (label, r) => `<div class="bet-chip"><span class="lbl">${label}</span><b>${wlp(r)}</b>${pctOf(r.w, r.w + r.l)}</div>`;
  const ouChip = `<div class="bet-chip"><span class="lbl">Over/under</span><b>${b.ou.o}-${b.ou.u}${b.ou.p ? "-" + b.ou.p : ""}</b>${pctOf(b.ou.o, b.ou.o + b.ou.u, " over")}</div>`;
  const rows = b.games.slice().reverse().map(g => `<tr>
    <td>${g.w}</td><td>${g.at ? "@" : "vs"} ${escapeHtml(g.opp)}</td><td class="num">${dispNum(fmtLine(g.line))}</td>
    <td class="num">${escapeHtml(g.score)}</td><td class="num">${resTag(g.ats)}</td>
    <td class="num">${g.total != null ? g.total : "—"}</td><td class="num">${g.ou ? resTag(g.ou) : "—"}</td></tr>`).join("");
  return `<div class="edge-panel bet-panel" style="${teamVars(t.team)}">
    <h4>${rankTag(t.apRank)}${escapeHtml(t.team)}</h4>
    <div class="bet-chips">${chip("ATS", b.ats)}${chip("Favorite", b.fav)}${chip("Underdog", b.dog)}${chip("Home", b.home)}${chip("Away", b.away)}${ouChip}</div>
    ${b.games.length ? `<table class="edge-table bet-table">
      <thead><tr><th>Wk</th><th>Opp</th><th class="num">Line</th><th class="num">Score</th><th class="num">ATS</th><th class="num">Total</th><th class="num">O/U</th></tr></thead>
      <tbody>${rows}</tbody></table>` : `<div class="empty-note">No games with a line yet.</div>`}
  </div>`;
}

/* ---------------- Prop check (inside the game log panel) ---------------- */

// [key, label, group, value in one game]. group decides which players get the option.
const PROP_STATS = [
  ["pYds", "Pass Yds", "passing", e => e.pYds || 0],
  ["pTd", "Pass TD", "passing", e => e.pTd || 0],
  ["cmp", "Completions", "passing", e => e.cmp || 0],
  ["att", "Pass Attempts", "passing", e => e.att || 0],
  ["int", "Interceptions", "passing", e => e.int || 0],
  ["rYds", "Rush Yds", "rushing", e => e.rYds || 0],
  ["car", "Carries", "rushing", e => e.car || 0],
  ["rTd", "Rush TD", "rushing", e => e.rTd || 0],
  ["recYds", "Rec Yds", "receiving", e => e.recYds || 0],
  ["rec", "Receptions", "receiving", e => e.rec || 0],
  ["tgt", "Targets", "targets", e => e.tgt || 0],
  ["rrYds", "Rush + Rec Yds", "rushrec", e => (e.rYds || 0) + (e.recYds || 0)],
  ["prYds", "Pass + Rush Yds", "passrush", e => (e.pYds || 0) + (e.rYds || 0)],
  ["tds", "Any TD (rush/rec)", "anytd", e => (e.rTd || 0) + (e.recTd || 0)],
];
const DEFAULT_PROP = { passing: "pYds", rushing: "rYds", receiving: "recYds" };

function propOptions(groups) {
  const has = g => groups.includes(g);
  return PROP_STATS.filter(([, , grp]) => has(grp)
    || (grp === "targets" && has("receiving") && DATA.hasTargets)
    || (grp === "rushrec" && has("rushing") && has("receiving"))
    || (grp === "passrush" && has("passing") && has("rushing"))
    || (grp === "anytd" && (has("rushing") || has("receiving"))));
}

// Stat groups a prop can use for this position (plus the table the player was opened from),
// so a QB's one trick-play catch doesn't add receiving props.
const PROP_GROUPS_BY_POS = { QB: ["passing", "rushing"], RB: ["rushing", "receiving"], FB: ["rushing", "receiving"],
  WR: ["receiving", "rushing"], TE: ["receiving", "rushing"] };
function propGroups(groups, pos, kind) {
  const ok = PROP_GROUPS_BY_POS[(pos || "").toUpperCase()];
  return ok ? groups.filter(g => ok.includes(g) || g === kind) : groups;
}

function propToolHtml(groups, kind, pos) {
  const opts = propOptions(propGroups(groups, pos, kind));
  if (!opts.length) return "";
  const def = DEFAULT_PROP[kind] && opts.some(o => o[0] === DEFAULT_PROP[kind]) ? DEFAULT_PROP[kind] : opts[0][0];
  return `<div class="prop-tool">
    <div class="prop-inputs">
      <label>Prop <select class="prop-stat">${opts.map(([k, l]) => `<option value="${k}"${k === def ? " selected" : ""}>${l}</option>`).join("")}</select></label>
      <label>Line <input class="prop-line" type="number" inputmode="decimal" step="0.5" min="0"></label>
    </div>
    <div class="prop-result" aria-live="polite"></div>
    <div class="prop-ctx"></div>
  </div>`;
}

// A line just under the season average: the highest x.5 below it.
function suggestLine(avg) {
  let x = Math.floor(avg - 0.5) + 0.5;
  if (x >= avg) x -= 1;
  return Math.max(0.5, x);
}

function updateProp(card, log) {
  const sel = card.querySelector(".prop-stat");
  if (!sel) return;
  const key = sel.value;
  const stat = PROP_STATS.find(s => s[0] === key);
  const lineEl = card.querySelector(".prop-line");
  const vals = log.map(stat[3]);
  const avg = vals.reduce((a, v) => a + v, 0) / (vals.length || 1);
  if (lineEl.dataset.stat !== key) {  // new stat: suggest a line just under the season average
    lineEl.value = suggestLine(avg);
    lineEl.dataset.stat = key;
  }
  const line = parseFloat(lineEl.value);
  const rows = card.querySelectorAll(".plog-scroll tbody tr");
  let over = 0, under = 0, push = 0;
  vals.forEach((v, i) => {
    const r = isNaN(line) ? "" : v > line ? "O" : v < line ? "U" : "P";
    if (r === "O") over++; else if (r === "U") under++; else if (r === "P") push++;
    const cell = rows[i] && rows[i].querySelector(".prop-cell");
    if (cell) cell.innerHTML = `${v}${r ? " " + resTag(r) : ""}`;
    if (rows[i]) { rows[i].classList.toggle("prop-over", r === "O"); rows[i].classList.toggle("prop-under", r === "U"); }
  });
  card.querySelector(".prop-head").textContent = stat[1];
  const res = card.querySelector(".prop-result");
  if (isNaN(line)) { res.textContent = "Enter a line to see how often he's cleared it."; return; }
  const n = over + under;
  const last = vals.slice(-3).map(v => (v > line ? "O" : v < line ? "U" : "P"));
  res.innerHTML = `Over ${line}: <b>${over} of ${vals.length} game${vals.length === 1 ? "" : "s"}</b>${n ? ` (${Math.round((100 * over) / n)}%)` : ""}`
    + `${push ? `, ${push} push${push === 1 ? "" : "es"}` : ""}. Avg ${avg.toFixed(1)}.`
    + ` Last ${last.length}: ${last.map(resTag).join(" ")}`;
}

// This week's game for an FBS team (by team name), or null.
function weekGameFor(teamName) {
  return (DATA.liveGames || DATA.weekGames || []).find(g => g.away.key === teamName || g.home.key === teamName) || null;
}

// What this week's opponent allows for the chosen stat, from its defense and Def vs Position numbers.
function oppContext(logKey, statKey, pos) {
  const team = teamOfLog(logKey);
  if (!team) return "";
  const g = weekGameFor(team.team);
  if (!g) return `${escapeHtml(team.abbr)} has no game in ${weekName(LIVE_WEEK || DATA.currentWeek, null)}.`;
  const isAway = g.away.key === team.team;
  const oppSide = isAway ? g.home : g.away;
  const where = `${isAway && !g.neutral ? "@" : "vs"} ${escapeHtml(oppSide.abbr)}`;
  const opp = oppSide.key ? DATA.teams[oppSide.key] : null;
  if (!opp) return `Next: ${where}. ${escapeHtml(oppSide.name)} isn't FBS, so there are no defensive numbers for it.`;
  const n = Object.keys(DATA.teams).length;
  const d = opp.defense, dv = opp.defVsPosition;
  const P = (pos || "").toUpperCase();
  const isRb = P === "RB" || P === "FB";
  const rk = (getter, v, hi) => leagueRank(getter, v, !!hi);
  const dvp = k => dv && dv[k];
  const recKey = P === "TE" ? "te" : isRb ? "recRb" : P === "WR" ? "wr" : null;
  const recLbl = { te: "TEs", recRb: "RBs", wr: "WRs" }[recKey];
  let what, note = `Ranks out of ${n} FBS teams; #1 = allows the fewest.`;
  switch (statKey) {
    case "pYds": case "cmp": case "att":
      what = `${d.passYdsG} pass yds/G (#${d.passYdsGRank})`; break;
    case "pTd":
      what = `${d.passTdG} pass TD/G (#${rk(t => t.defense.passTdG, d.passTdG)})`; break;
    case "int":
      what = `${d.int} INT/G made (#${rk(t => t.defense.int, d.int, true)})`;
      note = `Rank out of ${n} FBS teams; #1 = most interceptions.`; break;
    case "prYds":
      what = `${d.passYdsG} pass yds/G (#${d.passYdsGRank}) and ${d.rushYdsG} rush yds/G (#${d.rushYdsGRank})`; break;
    case "rYds": case "car":
      what = isRb && dvp("rb") ? `${dv.rb.yds} rush yds/G to RBs (#${dv.rb.rank})` : `${d.rushYdsG} rush yds/G (#${d.rushYdsGRank})`; break;
    case "rTd":
      what = isRb && dvp("rb") ? `${dv.rb.td} rush TD/G to RBs (#${rk(t => t.defVsPosition.rb ? t.defVsPosition.rb.td : 0, dv.rb.td)})`
        : `${d.rushTdG} rush TD/G (#${rk(t => t.defense.rushTdG, d.rushTdG)})`; break;
    case "rrYds":
      what = isRb && dvp("rb") && dvp("recRb") ? `${dv.rb.yds} rush + ${dv.recRb.yds} rec yds/G to RBs (#${dv.rb.rank} / #${dv.recRb.rank})`
        : `${d.rushYdsG} rush yds/G (#${d.rushYdsGRank}) and ${d.passYdsG} pass yds/G (#${d.passYdsGRank})`; break;
    case "tds": {
      const ks = isRb ? ["rb", "recRb"] : recKey ? [recKey] : [];
      if (ks.length && ks.every(dvp)) {
        const v = +ks.reduce((a, k) => a + dv[k].td, 0).toFixed(2);
        const get = t => ks.reduce((a, k) => a + (t.defVsPosition[k] ? t.defVsPosition[k].td : 0), 0);
        what = `${v} ${isRb ? "rush + rec" : "rec"} TD/G to ${isRb ? "RBs" : recLbl} (#${rk(get, get(opp))})`;
      } else what = `${d.rushTdG} rush TD/G and ${d.passTdG} pass TD/G`;
      break;
    }
    default:  // recYds, rec, tgt
      what = recKey && dvp(recKey) ? `${dv[recKey].yds} rec yds/G to ${recLbl} (#${dv[recKey].rank})` : `${d.passYdsG} pass yds/G (#${d.passYdsGRank})`;
  }
  return `Next: ${where}. ${escapeHtml(opp.abbr)} allows ${what}. <span class="rk">${note}</span>`;
}

/* ---------------- Player search (top bar, every page) ---------------- */

let PLAYER_INDEX = null;  // log key -> { key, name, pos, team, abbr, kind }
const PRIMARY_KIND = { QB: "passing", RB: "rushing", FB: "rushing", WR: "receiving", TE: "receiving" };
function playerIndex() {
  if (PLAYER_INDEX) return PLAYER_INDEX;
  PLAYER_INDEX = {};
  for (const t of Object.values(DATA.teams)) {
    for (const kind of ["passing", "rushing", "receiving"]) {
      for (const r of t[kind] || []) {
        if (!r.log || !DATA.gameLogs[r.log]) continue;
        const p = PLAYER_INDEX[r.log];
        if (!p) PLAYER_INDEX[r.log] = { key: r.log, name: r.player, pos: r.pos || "", team: t.team, abbr: t.abbr, kind };
        else if (PRIMARY_KIND[p.pos] === kind) p.kind = kind;
      }
    }
  }
  return PLAYER_INDEX;
}

function initPlayerSearch() {
  const host = document.getElementById("pageControls");   // a page on the shared frame: the controls row under its title
  const bar = host || document.querySelector(".topbar");
  if (!bar || bar.querySelector(".psearch") || !DATA.gameLogs) return;
  const wrap = document.createElement("div");
  wrap.className = "psearch no-print";
  wrap.innerHTML = `<input type="search" placeholder="Search players" aria-label="Search players" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="psearchList">
    <ul class="psearch-list" id="psearchList" role="listbox" hidden></ul>`;
  const spacer = host && host.querySelector(":scope > .wgb-spacer");
  if (spacer) spacer.insertAdjacentElement("beforebegin", wrap);
  else (bar.querySelector(".topnav") || bar).appendChild(wrap);
  const input = wrap.querySelector("input"), list = wrap.querySelector("ul");
  let hits = [], active = -1;
  const norm = x => x.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[.'’-]/g, "");
  const close = () => { list.hidden = true; input.setAttribute("aria-expanded", "false"); input.removeAttribute("aria-activedescendant"); active = -1; };
  const render = () => {
    list.innerHTML = hits.map((p, i) => `<li role="option" id="ps-opt-${i}" data-i="${i}" class="${i === active ? "active" : ""}" aria-selected="${i === active}">
      <span class="ps-name">${escapeHtml(p.name)}${injTag(p.key)}</span><span class="ps-meta">${escapeHtml([p.pos, p.abbr].filter(Boolean).join(", "))}</span></li>`).join("")
      || `<li class="ps-empty">No players found</li>`;
    list.hidden = false; input.setAttribute("aria-expanded", "true");
    if (active >= 0) {
      input.setAttribute("aria-activedescendant", `ps-opt-${active}`);
      const li = list.querySelector(`[data-i="${active}"]`);
      if (li) li.scrollIntoView({ block: "nearest" });
    }
  };
  const pick = i => {
    const p = hits[i];
    if (!p) return;
    close(); input.value = "";
    if (window.openPlayerLog) window.openPlayerLog(p, input);
  };
  input.addEventListener("input", () => {
    const q = norm(input.value.trim());
    if (q.length < 2) { close(); return; }
    const score = p => { const n = norm(p.name); return n.startsWith(q) ? 0 : n.split(" ").some(w => w.startsWith(q)) ? 1 : n.includes(q) ? 2 : 9; };
    hits = Object.values(playerIndex()).map(p => [score(p), p]).filter(([s]) => s < 9)
      .sort((a, b) => a[0] - b[0] || a[1].name.localeCompare(b[1].name)).slice(0, 10).map(([, p]) => p);
    active = hits.length ? 0 : -1;
    render();
  });
  input.addEventListener("keydown", e => {
    if (list.hidden) return;
    if (e.key === "ArrowDown") { active = Math.min(hits.length - 1, active + 1); render(); e.preventDefault(); }
    else if (e.key === "ArrowUp") { active = Math.max(0, active - 1); render(); e.preventDefault(); }
    else if (e.key === "Enter") { pick(active); e.preventDefault(); }
    else if (e.key === "Escape") { close(); e.stopPropagation(); }
  });
  list.addEventListener("mousedown", e => { const li = e.target.closest("li[data-i]"); if (li) { e.preventDefault(); pick(+li.dataset.i); } });
  input.addEventListener("blur", () => setTimeout(close, 120));
}

/* ---------------- Weekly Edges (edges.html) ---------------- */

function initEdges() {
  const all = (DATA.weekGames || []).slice().sort((a, b) => new Date(a.start) - new Date(b.start) || a.id.localeCompare(b.id));
  document.getElementById("edgesTitle").textContent = DATA.currentWeek ? `College weekly edges, ${weekName(DATA.currentWeek, null)}` : "College weekly edges";
  document.getElementById("edgesSub").textContent =
    `Every game's line, pace and matchup numbers on one board, then the players projected above their average. ${all.length} game${all.length === 1 ? "" : "s"}. Team stats through Week ${DATA.throughWeek}.`;
  const confSel = document.getElementById("confFilter"), ranked = document.getElementById("rankedOnly");
  const confs = new Set();
  all.forEach(g => [g.away, g.home].forEach(s => s.conference && confs.add(s.conference)));
  confSel.innerHTML = `<option value="">Conferences</option>` +
    [...confs].sort().map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("");
  const draw = () => {
    const conf = confSel.value, top = ranked.checked;
    const shown = all.filter(g => (!conf || [g.away, g.home].some(s => s.conference === conf)) && (!top || [g.away, g.home].some(s => s.rank)));
    document.getElementById("gameBoard").innerHTML = gameBoard(shown);
    document.getElementById("propBoards").innerHTML = propBoards(shown);
    document.getElementById("boardCount").textContent = shown.length === all.length ? "" : `${shown.length} of ${all.length} games shown`;
  };
  [confSel, ranked].forEach(el => el.addEventListener("input", draw));
  draw();
  if (typeof refreshLines === "function" && DATA.currentWeek) refreshLines(new Set(all.map(g => g.id)), draw);
}

function netEpa(t) { return t && t.eff ? t.eff.off.epa - t.eff.def.epa : null; }

function gameBoard(games) {
  if (!games.length) {
    if (typeof egEdgeBoard === "function") { try { egEdgeBoard([]); } catch (e) { /* the note still shows */ } }
    return `<div class="empty-note">No games match those filters.</div>`;
  }
  const model = [];   // the same numbers for the +EDGE look's game cards (edge.js)
  const rows = games.map(g => {
    const a = g.away.key ? DATA.teams[g.away.key] : null, h = g.home.key ? DATA.teams[g.home.key] : null;
    const ln = lineFor(g), it = impliedTotals(g);
    const spread = !ln ? "—" : ln.pick ? "PK" : ln.fav ? `${g[ln.fav].abbr} ${MINUS}${ln.spread}` : "—";
    const m = lineMove(g);
    const move = !m ? "—" : lineMoveBits(m).join(", ") || `None since ${m.when}`;
    const na = netEpa(a), nh = netEpa(h);
    let epa = `<span class="rk">—</span>`;
    if (na != null && nh != null) {
      const better = na >= nh ? g.away : g.home;
      epa = `${escapeHtml(better.abbr)} <b>+${Math.abs(na - nh).toFixed(2)}</b>`;
    }
    const d = new Date(g.start);
    const when = g.completed ? "Final" : d.toLocaleDateString(undefined, { weekday: "short" }) + " " +
      (g.timeTbd ? "TBD" : d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }));
    const side = s => `${rankTag(s.rank)}${slabHtml(s.abbr || s.name, s.name)}`;
    const paced = hasPace() && a && h && a.pace && h.pace && a.pace.ppg && h.pace.ppg;
    const both = paced ? a.pace.ppg.v + h.pace.ppg.v : null;
    const edp = t => t && t.pace && t.pace.edp ? `${t.pace.edp.v.toFixed(1)}%` : "—";
    const card = (s, t, pts) => ({ abbr: s.abbr || s.name, ck: s.name, name: s.name, rec: t ? recordText(t) : (s.record || ""), rank: s.rank || null,
      pts: it && !g.completed ? pts : null, pr: hasPace() ? edp(t) : null });
    model.push({ id: g.id, url: `matchup.html?game=${encodeURIComponent(g.id)}`, when, final: !!g.completed,
      day: g.completed ? "Final" : d.toLocaleDateString(undefined, { weekday: "long" }), at: g.neutral ? "vs" : "@",
      away: card(g.away, a, it ? it.away : null), home: card(g.home, h, it ? it.home : null),
      spread, total: ln && ln.total != null ? ln.total : null, move: m ? lineMoveBits(m).join(", ") : "",
      epa: na != null && nh != null ? { abbr: (na >= nh ? g.away : g.home).abbr, gap: Math.abs(na - nh) } : null,
      pace: both == null ? null : { v: both, d: both - leaguePlays() }, prLabel: "Early pass %", ref: "" });
    return `<tr>
      <td>${escapeHtml(when)}</td>
      <td><a class="board-link" href="matchup.html?game=${encodeURIComponent(g.id)}">${side(g.away)} <span class="board-at">${g.neutral ? "vs" : "at"}</span> ${side(g.home)}</a></td>
      <td class="num">${escapeHtml(spread)}</td>
      <td class="num">${ln && ln.total != null ? ln.total : "—"}</td>
      <td class="num">${it && !g.completed ? `${escapeHtml(g.away.abbr)} ${it.away}, ${escapeHtml(g.home.abbr)} ${it.home}` : "—"}</td>
      <td class="move">${escapeHtml(move)}</td>
      <td class="num">${epa}</td>
      ${paceCells(a, h, g)}
    </tr>`;
  }).join("");
  if (typeof egEdgeBoard === "function") { try { egEdgeBoard(model); } catch (e) { /* the table still shows */ } }
  return `<table class="board-table">
    <thead><tr><th>Kickoff</th><th>Game</th><th class="num">Spread</th><th class="num">O/U</th><th class="num">Implied</th><th>Line move</th><th class="num" title="Offense EPA/play minus defense EPA/play allowed; the better team and the gap between them">Net EPA edge</th>${hasPace() ? `<th class="num" title="Both teams' plays per game added together; the colored figure is the difference from the FBS average of ${leaguePlays().toFixed(1)}">Plays / G</th><th class="num" title="Share of 1st- and 2nd-down plays that were passes">Early pass %</th>` : ""}</tr></thead>
    <tbody>${rows}</tbody></table>`;
}

// Pace (t.pace from the build): combined plays per game against the FBS average, and each
// team's early-down pass rate. Left out when the data predates it; "—" for non-FBS opponents.
function hasPace() { return Object.values(DATA.teams).some(t => t.pace && t.pace.ppg); }
function leaguePlays() {
  const ts = Object.values(DATA.teams).filter(t => t.pace && t.pace.ppg);
  return 2 * ts.reduce((s, t) => s + t.pace.ppg.v, 0) / (ts.length || 1);
}
function paceCells(a, h, g) {
  if (!hasPace()) return "";
  if (!a || !h || !a.pace || !h.pace || !a.pace.ppg || !h.pace.ppg) return `<td class="num"><span class="rk">—</span></td><td class="num"><span class="rk">—</span></td>`;
  const both = a.pace.ppg.v + h.pace.ppg.v, d = both - leaguePlays();
  const ep = t => t.pace.edp ? `${t.pace.edp.v.toFixed(1)}%` : "—";
  return `<td class="num">${both.toFixed(1)} <span class="trend ${d >= 0 ? "up" : "down"}">${d >= 0 ? "+" : MINUS}${Math.abs(d).toFixed(1)}</span></td>
      <td class="num proe-cell"><span class="rk">${escapeHtml(g.away.abbr)}</span> ${ep(a)}<br><span class="rk">${escapeHtml(g.home.abbr)}</span> ${ep(h)}</td>`;
}

// Target or carry share for a player in the prop tables (ts / ts3 on receiving rows, cs on rushing).
function shareCells(r, table) {
  if (table === "passing") return "";
  if (table === "rushing") return `<td class="num">${typeof r.cs === "number" ? r.cs.toFixed(1) + "%" : "—"}</td>`;
  if (typeof r.ts !== "number") return `<td class="num">—</td>`;
  const d = r.ts3 - r.ts, cls = d >= 2 ? "up" : d <= -2 ? "down" : "";
  return `<td class="num share-cell"><b>${r.ts.toFixed(1)}%</b><span class="trend ${cls}">${cls === "up" ? "↑" : cls === "down" ? "↓" : "L3"} ${r.ts3.toFixed(1)}</span></td>`;
}

// [title, player table, positions, stat group in the log, opponent-allowed getter, rank getter, what, board stat]
const PROP_BOARDS = [
  ["QB pass yds", "passing", ["QB"], "passing", t => t.defense.passYdsG, t => t.defense.passYdsGRank, "pass yds/G", "pass_yds"],
  ["RB rush yds", "rushing", ["RB", "FB"], "rushing", t => t.defVsPosition.rb && t.defVsPosition.rb.yds, t => t.defVsPosition.rb && t.defVsPosition.rb.rank, "rush yds/G to RBs", "rush_yds"],
  ["WR rec yds", "receiving", ["WR"], "receiving", t => t.defVsPosition.wr && t.defVsPosition.wr.yds, t => t.defVsPosition.wr && t.defVsPosition.wr.rank, "rec yds/G to WRs", "rec_yds"],
  ["TE rec yds", "receiving", ["TE"], "receiving", t => t.defVsPosition.te && t.defVsPosition.te.yds, t => t.defVsPosition.te && t.defVsPosition.te.rank, "rec yds/G to TEs", "rec_yds"],
];

// Each table lists the regulars the value board projects above their season average this week,
// biggest projection first. The board's projection already counts the opponent at a size that has held
// up in testing; a raw "allowed" split overstates it (and in college it mostly reflects the
// schedule), so it stays only as context. College props aren't priced, so there's no line here.
function propBoards(games) {
  if (!BOARD) return `<div class="empty-note">The value board's projections aren't available right now, so the prop tables are hidden. They come back once its feed for ${escapeHtml(weekName(LIVE_WEEK, null))} loads.</div>`;
  const opp = {};  // team name -> { t: opponent team, at }
  for (const g of games) {
    if (g.completed || !g.away.key || !g.home.key || !DATA.teams[g.away.key] || !DATA.teams[g.home.key]) continue;  // FBS vs FBS, not played yet
    opp[g.away.key] = { t: DATA.teams[g.home.key], at: !g.neutral };
    opp[g.home.key] = { t: DATA.teams[g.away.key], at: false };
  }
  const teams = Object.values(DATA.teams);
  const n = teams.length;
  const model = [];   // the same rows for the +EDGE look's player cards (edge.js); college props have no line
  const html = PROP_BOARDS.map(([title, table, positions, grp, allowed, allowedRank, what, stat]) => {
    const rows = [];
    for (const t of teams) {
      const o = opp[t.team];
      if (!o) continue;
      const teamGames = t.record.w + t.record.l + t.record.t;
      for (const r of t[table] || []) {
        if (!positions.includes((r.pos || "").toUpperCase())) continue;
        const log = DATA.gameLogs[r.log] || [];
        if (log.filter(hasGroup[grp]).length < teamGames / 2) continue;  // regulars only
        const bp = boardPlayer(t.abbr, r.player);
        const proj = bp && bp.p ? bp.p[stat] : null;
        if (proj == null || proj <= r.ydsG) continue;   // the board has him at or under his average, or not playing
        rows.push({ r, t, o, proj, d: proj - r.ydsG });
      }
    }
    rows.sort((x, y) => y.proj - x.proj);   // biggest projections first; "vs avg" says how unusual the week is
    model.push({ title, what, n, rows: rows.slice(0, 10).map(({ r, t, o, proj }) => ({
      name: r.player, log: r.log, kind: table, pos: r.pos || "", inj: injTag(r.log), team: { abbr: t.abbr, ck: t.team }, opp: { abbr: o.t.abbr, ck: o.t.team },
      at: o.at, avg: r.ydsG, allowed: allowed(o.t), rank: allowedRank(o.t), proj, line: null,
      share: table === "passing" ? null : table === "rushing" ? (typeof r.cs === "number" ? { s: r.cs } : null) : (typeof r.ts === "number" ? { s: r.ts, l3: r.ts3 } : null),
      shareKind: table === "rushing" ? "carries" : "targets" })) });
    const body = rows.slice(0, 10).map(({ r, t, o, proj, d }) => `<tr>
      <td><span class="pn"><button type="button" class="plink" data-log="${escapeHtml(r.log)}" data-kind="${table}" data-pos="${escapeHtml(r.pos || "")}" data-name="${escapeHtml(r.player)}">${escapeHtml(r.player)}</button>${injTag(r.log)}</span></td>
      <td>${escapeHtml(t.abbr)} ${o.at ? "@" : "vs"} ${escapeHtml(o.t.abbr)}</td>
      <td class="num">${r.ydsG}</td>
      <td class="num">${allowed(o.t) == null ? "—" : `${allowed(o.t)} <span class="rk">#${allowedRank(o.t)}</span>`}</td>
      <td class="num"><b>${proj.toFixed(1)}</b></td>
      <td class="num"><span class="tag W">+${d.toFixed(1)}</span>${proj >= 1.5 * r.ydsG ? `<div class="rk" title="Projected at 1.5 times his season average or more: usually a new starter or a bigger role">new role</div>` : ""}</td>
      ${shareCells(r, table)}
    </tr>`).join("");
    const shareHead = table === "passing" ? "" : table === "rushing" ? `<th class="num" title="Share of the team's carries">Carry %</th>`
      : `<th class="num" title="Share of the team's targets this season, with the last three games under it (arrow when it moved 2 points or more)">Tgt %</th>`;
    return `<div class="table-block">
      <h4>${escapeHtml(title)}</h4>
      ${body ? `<table><thead><tr><th>Player</th><th>Game</th><th class="num">Avg</th><th class="num" title="${escapeHtml(`Opponent allows ${what}, not adjusted for schedule; rank out of ${n}, #1 = fewest`)}">Opp allows</th><th class="num" title="The value board's projection for this game">Board</th><th class="num" title="Board projection minus his season average">vs avg</th>${shareHead}</tr></thead><tbody>${body}</tbody></table>`
        : `<div class="empty-note">The board has nobody above his average here this week.</div>`}
    </div>`;
  }).join("");
  if (typeof egEdgeProps === "function") { try { egEdgeProps(model, false); } catch (e) { /* the tables still show */ } }
  return html;
}

/* ---------------- Team games: hover tooltip + click panel with box scores ---------------- */
// DATA.teamGames[team name] = [{ w, opp, at, res, espnId, pass: { n, yds, td, cmp, att }, rush: { n, yds, td, car },
// rec: { n, yds, td, rec } }], one entry per completed game. pass / rush / rec are that
// team's leaders by yards in the game. The box score comes from ESPN (pastBoxScore in live.js).

// A team name that opens the team's game list. Plain text when the data has no games.
function teamGamesOf(t) { return (t && DATA.teamGames && DATA.teamGames[t.team]) || []; }
function recordText(t) { return `${t.record.w}-${t.record.l}${t.record.t ? "-" + t.record.t : ""}`; }
function teamLink(t) {
  const name = escapeHtml(t.team);
  return teamGamesOf(t).length ? `<button type="button" class="tlink" data-team="${name}">${name}</button>` : name;
}

function shortName(n) {
  const p = String(n).trim().split(/\s+/);
  return p.length > 1 ? `${p[0][0]}. ${p.slice(1).join(" ")}` : String(n);
}
const TG_LEADERS = [
  ["pass", "High passer", "Pass", l => `${l.cmp}/${l.att}`],
  ["rush", "High rusher", "Rush", l => `${l.car} car`],
  ["rec", "High receiver", "Rec", l => `${l.rec} rec`],
];
function resClass(res) { return res && res[0] === "W" ? "pos" : res && res[0] === "L" ? "neg" : ""; }

function teamTipHtml(t) {
  const body = teamGamesOf(t).map(e => `<tr><td>${e.w}</td><td>${escapeHtml(oppText(e))}</td>
    <td class="res ${resClass(e.res)}">${escapeHtml(e.res || "")}</td>
    ${TG_LEADERS.map(([k]) => `<td>${e[k] ? `${escapeHtml(shortName(e[k].n))} <b>${e[k].yds}</b>` : "—"}</td>`).join("")}</tr>`).join("");
  return `<div class="ptip-head"><b>${escapeHtml(t.team)}</b><span>${recordText(t)}</span></div>
    <table><thead><tr><th>Wk</th><th>Opp</th><th>Result</th>${TG_LEADERS.map(([, , l]) => `<th>${l}</th>`).join("")}</tr></thead><tbody>${body}</tbody></table>
    <div class="ptip-foot">Click for all games and box scores</div>`;
}

function teamGamesHtml(t) {
  const cell = (e, [k, label, , extra]) => {
    const l = e[k];
    if (!l) return `<td class="gstart tg-lead" data-label="${label}">—</td>`;
    return `<td class="gstart tg-lead" data-label="${label}"><div class="tg-name">${escapeHtml(l.n)}</div>
      <div class="tg-line">${extra(l)}, <b>${l.yds}</b> yds${l.td ? `, ${l.td} TD` : ""}</div></td>`;
  };
  const body = teamGamesOf(t).map((e, i) => `<tr class="tg-row" data-i="${i}">
    <td>${e.w}</td><td>${escapeHtml(oppText(e))}</td><td class="res ${resClass(e.res)}">${escapeHtml(e.res || "")}</td>
    ${TG_LEADERS.map(c => cell(e, c)).join("")}
    <td class="gstart tg-go"><button type="button" class="tg-open" data-i="${i}" aria-label="Box score, week ${e.w} ${escapeHtml(oppText(e))}">Box score</button></td></tr>`).join("");
  return `<table class="tg-table">
    <thead><tr><th>Wk</th><th>Opp</th><th>Result</th>${TG_LEADERS.map(([, l]) => `<th class="gstart">${l}</th>`).join("")}<th class="gstart"></th></tr></thead>
    <tbody>${body}</tbody></table>`;
}

(function setupTeamGames() {
  const canHover = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  let tip = null, panel = null, lastFocus = null, quiet = false, team = null, showing = 0;

  const teamOf = btn => (DATA && DATA.teams && DATA.teams[btn.dataset.team]) || null;
  function hideTip() { if (tip) tip.hidden = true; }
  function showTip(btn) {
    const t = teamOf(btn);
    if (!t || !teamGamesOf(t).length || (panel && !panel.hidden)) return;
    if (!tip) { tip = document.createElement("div"); tip.className = "ptip ttip no-print"; document.body.appendChild(tip); }
    tip.innerHTML = teamTipHtml(t);
    tip.hidden = false;
    const r = btn.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
    let left = r.left + r.width / 2 - w / 2, top = r.bottom + 6;
    if (left + w > window.innerWidth - 8) left = window.innerWidth - w - 8;
    if (top + h > window.innerHeight - 8) top = r.top - h - 6;
    tip.style.left = Math.max(8, left) + "px";
    tip.style.top = Math.max(8, top) + "px";
  }
  function closePanel() {
    if (!panel || panel.hidden) return;
    panel.hidden = true;
    showing++;
    document.body.classList.remove("plog-open");
    if (lastFocus) { quiet = true; lastFocus.focus(); quiet = false; }
  }
  function frame(title, sub, back, body, note) {
    panel.innerHTML = `<div class="plog-card tg-card" role="dialog" aria-modal="true" aria-labelledby="tgTitle">
      <div class="plog-top">
        <div>
          ${back ? `<button type="button" class="tg-back">All ${escapeHtml(team.team)} games</button>` : ""}
          <h3 id="tgTitle">${title}</h3>
          <div class="plog-sub">${sub}</div>
        </div>
        <button type="button" class="plog-close" aria-label="Close">✕</button>
      </div>
      <div class="plog-scroll tg-body">${body}</div>
      <div class="plog-note">${note}</div>
    </div>`;
    panel.querySelector(".tg-body").scrollTop = 0;
  }
  function showList(focusRow) {
    showing++;
    const n = teamGamesOf(team).length;
    frame(escapeHtml(team.team), `${recordText(team)}, ${n} game${n === 1 ? "" : "s"}. Pick a game to see its box score`, false,
      teamGamesHtml(team),
      `High passer, rusher and receiver are ${escapeHtml(team.abbr)}'s leaders by yards in each game. Completed games through Week ${DATA.throughWeek}.`);
    const target = focusRow != null && panel.querySelector(`.tg-open[data-i="${focusRow}"]`);
    (target || panel.querySelector(".plog-close")).focus();
  }
  function showBox(i) {
    const e = teamGamesOf(team)[i];
    if (!e) return;
    const mine = ++showing;
    const espn = e.espnId && typeof espnGameUrl === "function"
      ? ` <a href="${espnGameUrl(e.espnId)}" target="_blank" rel="noopener">Open this game on ESPN</a>` : "";
    frame(`Week ${e.w}, ${escapeHtml(team.abbr)} ${escapeHtml(oppText(e))}`,
      `<span class="res ${resClass(e.res)}">${escapeHtml(e.res || "")}</span>, ${escapeHtml(team.team)}`, true,
      `<div class="empty-note tg-wait">Loading the box score…</div>`, `Box score from ESPN.${espn}`);
    panel.querySelector(".tg-back").dataset.i = i;
    panel.querySelector(".tg-back").focus();
    const body = panel.querySelector(".tg-body");
    const fail = () => {
      if (mine !== showing) return;
      const leaders = TG_LEADERS.filter(([k]) => e[k]).map(([k, label, , extra]) =>
        `<li>${label}: <b>${escapeHtml(e[k].n)}</b>, ${extra(e[k])}, ${e[k].yds} yds${e[k].td ? `, ${e[k].td} TD` : ""}</li>`).join("");
      body.innerHTML = `<div class="empty-note">The box score for this game isn't available right now.${espn}</div>
        ${leaders ? `<ul class="tg-fallback">${leaders}</ul>` : ""}`;
    };
    if (!e.espnId || typeof pastBoxScore !== "function") { fail(); return; }
    pastBoxScore(e.espnId).then(html => { if (mine === showing) body.innerHTML = html; }, fail);
  }
  function openPanel(btn) {
    const t = teamOf(btn);
    if (!t || !teamGamesOf(t).length) return;
    hideTip();
    if (!panel) {
      panel = document.createElement("div");
      panel.className = "plog tgames no-print";
      panel.addEventListener("click", e => {
        if (e.target === panel || e.target.closest(".plog-close")) { closePanel(); return; }
        const back = e.target.closest(".tg-back");
        if (back) { showList(back.dataset.i); return; }
        const row = e.target.closest(".tg-row");
        if (row) showBox(+row.dataset.i);
      });
      document.body.appendChild(panel);
    }
    lastFocus = btn;
    team = t;
    panel.hidden = false;
    document.body.classList.add("plog-open");
    showList();
  }

  document.addEventListener("click", e => {
    const btn = e.target.closest(".tlink");
    if (btn) openPanel(btn);
  });
  document.addEventListener("keydown", e => { if (e.key === "Escape") { closePanel(); hideTip(); } });
  if (canHover) {
    document.addEventListener("mouseover", e => {
      const btn = e.target.closest(".tlink");
      if (btn) showTip(btn);
    });
    document.addEventListener("mouseout", e => {
      const btn = e.target.closest(".tlink");
      if (btn && !btn.contains(e.relatedTarget)) hideTip();
    });
    document.addEventListener("focusin", e => { const b = e.target.closest && e.target.closest(".tlink"); if (b && !quiet) showTip(b); });
    document.addEventListener("focusout", e => { if (e.target.closest && e.target.closest(".tlink")) hideTip(); });
  }
  window.addEventListener("scroll", hideTip, { passive: true });
})();

/* ---------------- Defense dial popups ---------------- */
// Hover (tap on a phone, or Enter on the focused dial) the Defense "Pass Yds/G" or
// "Rush Yds/G" dial on a team card for every game this season. Passing: the quarterbacks the
// defense faced, their passing yards and the team total. Rushing: the rushing yards allowed
// in each game; hover (or tap) a game for a second popup with the opponent's running backs,
// then everyone else who ran, so the lines add up to the game's total. Reads e.allowed =
// { pass, rush, passers: [{ n, pos, yds, cmp, att }], rushers: [{ n, pos, yds, car }] } on each
// of the team's games (team_game_list in the data build). Without it the dials stay plain.
const DP_LEAGUE = "FBS";
function dpGames(t) { return teamGamesOf(t); }
const DP_PASS_NOTE = "Team = the opponent's net passing yards (sack yards taken off), the number the dial averages, so it can be less than the passers' own yards. C/Att = completions/attempts.";
const DP_RUSH_NOTE = "Rush yds = the opponent's team rushing yards, the number the dial averages; college box scores count sacks as runs.";
const DP_DIFF_LABEL = "Sacks and team runs";

function dpHas(t) { return dpGames(t).some(e => e.allowed); }
const dpIsRb = x => /^(RB|FB|HB)$/i.test(x.pos || "");
const dpName = x => `${escapeHtml(x.n)}${x.pos && x.pos !== "QB" ? ` <span class="dp-pos">${escapeHtml(x.pos)}</span>` : ""}`;
const dpAvg = (t, k) => { const a = dpGames(t).filter(e => e.allowed); return a.length ? (a.reduce((s, e) => s + e.allowed[k], 0) / a.length).toFixed(1) : "—"; };

function dpPassHtml(t) {
  const body = dpGames(t).map(e => {
    const a = e.allowed, opp = escapeHtml(oppText(e));
    if (!a) return `<tr class="dp-g"><td>${e.w}</td><td>${opp}</td><td colspan="4" class="dp-dim">No box score</td></tr>`;
    const ps = a.passers.length ? a.passers : [null];
    const n = ps.length;
    return ps.map((p, i) => `<tr class="${i === 0 ? "dp-g" : "dp-more"}">
      ${i === 0 ? `<td rowspan="${n}">${e.w}</td><td rowspan="${n}">${opp}</td>` : ""}
      <td>${p ? dpName(p) : "—"}</td><td class="num dp-dim">${p ? `${p.cmp}/${p.att}` : ""}</td><td class="num">${p ? dispNum(p.yds) : ""}</td>
      ${i === 0 ? `<td rowspan="${n}" class="num"><b>${dispNum(a.pass)}</b></td>` : ""}</tr>`).join("");
  }).join("");
  return `<div class="ptip-head"><b>${escapeHtml(t.team)} pass defense</b><span>${dispNum(t.defense.passYdsG)} yds/G allowed, ${fmtRank(t.defense.passYdsGRank)} in ${DP_LEAGUE}</span></div>
    <table><thead><tr><th>Wk</th><th>Opp</th><th>Quarterback</th><th class="num">C/Att</th><th class="num">Yds</th><th class="num">Team</th></tr></thead>
    <tbody>${body}</tbody>
    <tfoot><tr><td colspan="5">Average per game</td><td class="num"><b>${dispNum(dpAvg(t, "pass"))}</b></td></tr></tfoot></table>
    <div class="ptip-foot">${DP_PASS_NOTE}</div>`;
}

function dpRushHtml(t, canHover) {
  const body = dpGames(t).map((e, i) => {
    const a = e.allowed, opp = escapeHtml(oppText(e));
    if (!a) return `<tr><td>${e.w}</td><td>${opp}</td><td colspan="2" class="dp-dim">No box score</td></tr>`;
    const rb = a.rushers.filter(dpIsRb)[0];
    return `<tr class="dp-row" data-i="${i}" tabindex="0" aria-label="Week ${e.w} ${opp}: ${a.rush} rushing yards allowed. Show running backs">
      <td>${e.w}</td><td>${opp}</td><td class="num"><b>${dispNum(a.rush)}</b></td>
      <td class="dp-dim">${rb ? `${escapeHtml(shortName(rb.n))} ${dispNum(rb.yds)}` : "—"}</td></tr>`;
  }).join("");
  return `<div class="ptip-head"><b>${escapeHtml(t.team)} run defense</b><span>${dispNum(t.defense.rushYdsG)} yds/G allowed, ${fmtRank(t.defense.rushYdsGRank)} in ${DP_LEAGUE}</span></div>
    <table><thead><tr><th>Wk</th><th>Opp</th><th class="num">Rush yds</th><th>Top RB</th></tr></thead>
    <tbody>${body}</tbody>
    <tfoot><tr><td colspan="2">Average per game</td><td class="num"><b>${dispNum(dpAvg(t, "rush"))}</b></td><td></td></tr></tfoot></table>
    <div class="ptip-foot">${canHover ? "Hover" : "Tap"} a game for the running backs. ${DP_RUSH_NOTE}</div>`;
}

function dpBacksHtml(t, e) {
  const a = e.allowed;
  const rbs = a.rushers.filter(dpIsRb), rest = a.rushers.filter(x => !dpIsRb(x));
  const row = x => `<tr><td>${dpName(x)}</td><td class="num">${x.car}</td><td class="num">${dispNum(x.yds)}</td></tr>`;
  const diff = a.rush - a.rushers.reduce((s, x) => s + x.yds, 0);
  return `<div class="ptip-head"><b>Week ${e.w}, ${escapeHtml(oppText(e))}</b><span>${dispNum(a.rush)} rush yds allowed</span></div>
    <table><thead><tr><th>Running back</th><th class="num">Car</th><th class="num">Yds</th></tr></thead>
    <tbody>${rbs.length ? rbs.map(row).join("") : `<tr><td colspan="3" class="dp-dim">No running back carries</td></tr>`}
    ${rest.length ? `<tr class="dp-sub"><td colspan="3">Other rushers</td></tr>${rest.map(row).join("")}` : ""}
    ${diff ? `<tr class="dp-more"><td class="dp-dim">${DP_DIFF_LABEL}</td><td></td><td class="num">${dispNum(diff)}</td></tr>` : ""}</tbody>
    <tfoot><tr><td colspan="2">Total</td><td class="num"><b>${dispNum(a.rush)}</b></td></tr></tfoot></table>`;
}

// Defense vs position blocks (Defense vs RB, vs receiving RB, vs TE, vs WR): the same popup,
// one row per game with what that position group did against this defense, and a second popup
// with the players. Reads allowed.rushers / allowed.receivers, where g ("RB", "TE", "WR") marks
// the group a line counts toward; the build sets g with the same positions it uses for
// defVsPosition, so the footer averages are the block's yds/G and TD/G.
const DP_POS = {
  rb:    { list: "rushers",   g: "RB", n: "car", nLabel: "Car", title: "vs running backs (rushing)", who: "Running back", plural: "running backs", stat: "rushing" },
  recRb: { list: "receivers", g: "RB", n: "rec", nLabel: "Rec", title: "vs running backs (receiving)", who: "Running back", plural: "running backs", stat: "receiving" },
  te:    { list: "receivers", g: "TE", n: "rec", nLabel: "Rec", title: "vs tight ends", who: "Tight end", plural: "tight ends", stat: "receiving" },
  wr:    { list: "receivers", g: "WR", n: "rec", nLabel: "Rec", title: "vs wide receivers", who: "Wide receiver", plural: "wide receivers", stat: "receiving" },
};
function dpPosHas(t) { return dpGames(t).some(e => e.allowed && e.allowed.receivers); }
function dpPosLines(e, c) { return ((e.allowed && e.allowed[c.list]) || []).filter(x => x.g === c.g); }
const dpSum = (xs, k) => xs.reduce((s, x) => s + (x[k] || 0), 0);

function dpPosHtml(t, kind, canHover) {
  const c = DP_POS[kind], d = t.defVsPosition[kind];
  const games = dpGames(t);
  let yds = 0, td = 0;
  const body = games.map((e, i) => {
    const opp = escapeHtml(oppText(e));
    if (!e.allowed || !e.allowed[c.list]) return `<tr><td>${e.w}</td><td>${opp}</td><td colspan="4" class="dp-dim">No box score</td></tr>`;
    const xs = dpPosLines(e, c), y = dpSum(xs, "yds"), tds = dpSum(xs, "td"), top = xs[0];
    yds += y; td += tds;
    return `<tr class="dp-row" data-i="${i}" tabindex="0" aria-label="Week ${e.w} ${opp}: ${y} ${c.stat} yards and ${tds} touchdowns by ${c.plural}. Show the players">
      <td>${e.w}</td><td>${opp}</td><td class="num dp-dim">${dpSum(xs, c.n)}</td><td class="num"><b>${dispNum(y)}</b></td><td class="num">${tds}</td>
      <td class="dp-dim">${top ? `${escapeHtml(shortName(top.n))} ${dispNum(top.yds)}` : "—"}</td></tr>`;
  }).join("");
  const n = games.length || 1;
  // the build and the browser can round a .x5 differently; show the block's own number when they agree
  const near = (a, b, tol) => Math.abs(a - b) < tol;
  return `<div class="ptip-head"><b>${escapeHtml(t.team)} defense ${c.title}</b><span>${dispNum(d.yds)} yds/G and ${d.td} TD/G allowed, ${fmtRank(d.rank)} in ${DP_LEAGUE}</span></div>
    <table><thead><tr><th>Wk</th><th>Opp</th><th class="num">${c.nLabel}</th><th class="num">Yds</th><th class="num">TD</th><th>Top ${kind === "te" ? "TE" : kind === "wr" ? "WR" : "RB"}</th></tr></thead>
    <tbody>${body}</tbody>
    <tfoot><tr><td colspan="3">Average per game</td><td class="num"><b>${dispNum(near(yds / n, d.yds, 0.06) ? d.yds : (yds / n).toFixed(1))}</b></td><td class="num"><b>${near(td / n, d.td, 0.006) ? d.td : (td / n).toFixed(2)}</b></td><td></td></tr></tfoot></table>
    <div class="ptip-foot">${canHover ? "Hover" : "Tap"} a game for the players. Yds and TD = ${c.stat} yards and touchdowns by the opponent's ${c.plural} in the game, the numbers the block averages.</div>`;
}

function dpPosPlayersHtml(t, e, kind) {
  const c = DP_POS[kind], xs = dpPosLines(e, c);
  const row = x => `<tr><td>${dpName(x)}</td><td class="num">${x[c.n]}</td><td class="num">${dispNum(x.yds)}</td><td class="num">${x.td || 0}</td></tr>`;
  return `<div class="ptip-head"><b>Week ${e.w}, ${escapeHtml(oppText(e))}</b><span>${dispNum(dpSum(xs, "yds"))} ${c.stat} yds by ${c.plural}</span></div>
    <table><thead><tr><th>${c.who}</th><th class="num">${c.nLabel}</th><th class="num">Yds</th><th class="num">TD</th></tr></thead>
    <tbody>${xs.length ? xs.map(row).join("") : `<tr><td colspan="4" class="dp-dim">None with a ${c.n === "car" ? "carry" : "catch"}</td></tr>`}</tbody>
    <tfoot><tr><td>Total</td><td class="num"><b>${dpSum(xs, c.n)}</b></td><td class="num"><b>${dispNum(dpSum(xs, "yds"))}</b></td><td class="num"><b>${dpSum(xs, "td")}</b></td></tr></tfoot></table>`;
}

(function setupDefensePops() {
  const canHover = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  let tip = null, tip2 = null, dial = null, team = null, kind = null, timer = 0, pinned = false, quiet = false, row = null;

  const dialTeam = d => (DATA && DATA.teams && DATA.teams[d.dataset.team]) || null;
  function make(cls) {
    const el = document.createElement("div");
    el.className = "ptip dtip no-print " + cls;
    el.hidden = true;
    document.body.appendChild(el);
    return el;
  }
  function place(el, r, side) {
    const w = el.offsetWidth, h = el.offsetHeight, W = window.innerWidth, Hh = window.innerHeight;
    let left, top;
    if (side) {                                   // beside the first popup, level with the row
      left = r.box.right + 6;
      if (left + w > W - 8) left = r.box.left - w - 6;
      top = r.row.top - 10;
      if (left < 8) { left = r.row.left; top = r.row.bottom + 4; if (top + h > Hh - 8) top = r.row.top - h - 4; }
    } else {
      left = r.left + r.width / 2 - w / 2;
      top = r.bottom + 6;
      if (top + h > Hh - 8) top = r.top - h - 6;
    }
    left = Math.min(left, W - w - 8);
    top = Math.min(top, Hh - h - 8);
    el.style.left = Math.max(8, left) + "px";
    el.style.top = Math.max(8, top) + "px";
  }
  function hideBacks() { row = null; if (tip2) tip2.hidden = true; if (tip) tip.querySelectorAll(".dp-row.on").forEach(r => r.classList.remove("on")); }
  // keep the popups next to the dial while the page scrolls; close them once it's off screen
  function follow() {
    if (!tip || tip.hidden || !dial) return;
    const r = dial.getBoundingClientRect();
    if (r.bottom < 0 || r.top > window.innerHeight) { hide(); return; }
    place(tip, r);
    if (row && tip2 && !tip2.hidden) place(tip2, { box: tip.getBoundingClientRect(), row: row.getBoundingClientRect() }, true);
  }
  function hide() {
    clearTimeout(timer);
    hideBacks();
    if (tip) tip.hidden = true;
    if (dial) dial.setAttribute("aria-expanded", "false");
    dial = null; team = null; pinned = false;
  }
  function later() { clearTimeout(timer); if (!pinned) timer = setTimeout(hide, 220); }
  function show(d, pin) {
    const t = dialTeam(d);
    if (!t || !(DP_POS[d.dataset.kind] ? dpPosHas(t) && t.defVsPosition && t.defVsPosition[d.dataset.kind] : dpHas(t))) return;
    clearTimeout(timer);
    if (d === dial && !tip.hidden) { pinned = pinned || pin; return; }
    hide();
    if (!tip) {
      tip = make("dtip-games");
      tip.addEventListener("mouseover", () => clearTimeout(timer));
      tip.addEventListener("mouseout", e => { if (!tip.contains(e.relatedTarget) && !(dial && dial.contains(e.relatedTarget))) later(); });
      tip.addEventListener("click", e => { const r = e.target.closest(".dp-row"); if (r) { pinned = true; showBacks(r); } });
      tip.addEventListener("keydown", e => {
        const r = e.target.closest(".dp-row");
        if (!r) return;
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); showBacks(r); }
        else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          const rows = [...tip.querySelectorAll(".dp-row")], i = rows.indexOf(r) + (e.key === "ArrowDown" ? 1 : -1);
          if (rows[i]) rows[i].focus();
        }
      });
      if (canHover) {
        tip.addEventListener("mouseover", e => { const r = e.target.closest(".dp-row"); if (r) showBacks(r); });
        tip.addEventListener("mouseleave", () => { if (!pinned) hideBacks(); });
      }
      tip.addEventListener("focusin", e => { const r = e.target.closest(".dp-row"); if (r) showBacks(r); });
    }
    dial = d; team = t; kind = d.dataset.kind; pinned = !!pin;
    tip.innerHTML = DP_POS[kind] ? dpPosHtml(t, kind, canHover) : kind === "rush" ? dpRushHtml(t, canHover) : dpPassHtml(t);
    tip.hidden = false;
    d.setAttribute("aria-expanded", "true");
    place(tip, d.getBoundingClientRect());
  }
  function showBacks(r) {
    const e = team && dpGames(team)[+r.dataset.i];
    if (!e || !e.allowed) return;
    if (!tip2) tip2 = make("dtip-backs");
    if (r === row && !tip2.hidden) return;
    row = r;
    tip.querySelectorAll(".dp-row.on").forEach(x => x.classList.remove("on"));
    r.classList.add("on");
    tip2.innerHTML = DP_POS[kind] ? dpPosPlayersHtml(team, e, kind) : dpBacksHtml(team, e);
    tip2.hidden = false;
    place(tip2, { box: tip.getBoundingClientRect(), row: r.getBoundingClientRect() }, true);
  }

  document.addEventListener("click", e => {
    const d = e.target.closest(".dpop");
    if (d) {
      if (d === dial && pinned) hide(); else show(d, true);
      return;
    }
    if (tip && !tip.hidden && !tip.contains(e.target)) hide();
  });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && tip && !tip.hidden) { const d = dial; hide(); if (d) { quiet = true; d.focus(); quiet = false; } return; }
    const d = e.target.closest && e.target.closest(".dpop");
    if (d && (e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      show(d, true);
      const first = tip && !tip.hidden && tip.querySelector(".dp-row");
      if (first) first.focus();
    }
  });
  if (canHover) {
    document.addEventListener("mouseover", e => { const d = e.target.closest(".dpop"); if (d) show(d, false); });
    document.addEventListener("mouseout", e => {
      const d = e.target.closest(".dpop");
      if (d && d === dial && !d.contains(e.relatedTarget) && !(tip && tip.contains(e.relatedTarget))) later();
    });
  }
  document.addEventListener("focusin", e => {
    const d = e.target.closest && e.target.closest(".dpop");
    if (d) { if (!quiet && d.matches(":focus-visible")) show(d, false); return; }   // keyboard focus; a tap opens on click
    if (tip && !tip.hidden && !tip.contains(e.target) && !pinned) hide();
  });
  window.addEventListener("scroll", follow, { passive: true });
  window.addEventListener("resize", () => { if (tip && !tip.hidden) hide(); });
})();

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
