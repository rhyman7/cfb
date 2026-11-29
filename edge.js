// The +EDGE look on This Week's Matchups and the matchup page (Nov 29, 2026; Ryan approved the
// mockup "+EDGE look and feel" the same day). A page is in the look when its site-bar.js tag has
// data-look="edge" (site-bar.js puts the class "edge-look" on <html>). Everything here is screen
// only and display only: it reads the files the page already reads, plus the value board's
// docs/data.json for each game's win chance and its prices at every line. Nothing is worked out
// here beyond averages, ranks across the teams and turning a probability into fair odds.
// The file is the same on the NFL and CFB sites except the EG_LG block just below, which is where
// the two sites' data differ (how a game names its teams, injuries, the starting quarterback).
const EG_LG = {
  slate: "/fb-value-board/docs/cfb/data.json",   // the value board's full file: win chance, prices, alt lines
  // one side of a schedule game: the team's stats (null for a team outside FBS), its label, colour key, record, final score
  side(g, key) {
    const x = g[key], t = x.key ? DATA.teams[x.key] || null : null;
    return { t, abbr: x.abbr || x.name, ck: x.name, name: x.name, rank: x.rank || null, record: x.record || "", score: g.completed ? x.score : null };
  },
  ck: t => t.team,                                     // a team's key in teamcolors.js (its name)
  nick: t => t.team,
  final: g => !!g.completed,
  start: g => new Date(g.start),
  timeTbd: g => !!g.timeTbd,
  where: (g, started) => [g.venue, g.tv, g.indoor === true ? "Indoors" : !started && WX[g.id] && WX[g.id].temp != null ? `${WX[g.id].temp}°${WX[g.id].wind != null ? `, ${WX[g.id].wind} mph wind` : ""}` : null, g.note],
  slateId: g => { const bg = boardGame(g); return bg ? bg.id : null; },   // the board's feed is keyed by ESPN id
  boardUrl: g => { const bg = boardGame(g); return bg ? boardGameUrl(bg) : VB_ROOT + "cfb/"; },
  games: t => (DATA.teamGames && DATA.teamGames[t.team]) || [],
  qb: (g, key) => g[key].qb,                            // the header's quarterback
  out: r => { const e = r && injOf(r.log); return !!(e && e.s === "O"); },
  injTag: r => (r ? injTag(r.log) : ""),
};
const EDGE = document.documentElement.classList.contains("edge-look");

/* ---------------- small helpers ---------------- */
function egOrd(n) { const s = ["th", "st", "nd", "rd"], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }
function egTeamCount() { return Object.keys(DATA.teams).length; }
// Rank badge. For a pool that isn't 32 the colour follows the share of the pool.
function egRank(r, colour) {
  if (r == null) return "";
  const n = egTeamCount();
  const k = n === 32 ? r : Math.max(1, Math.min(32, Math.round(((r - 1) / Math.max(1, n - 1)) * 31) + 1));
  return `<span class="wgb-rank" data-rank="${k}"${colour ? ` style="--rc:${colour}"` : ""}>${egOrd(r)}</span>`;
}
// A team chip: label, and the team's key in teamcolors.js (the label when not given).
function egChip(label, cls, key) {
  return `<span class="wgb-chip ${cls || ""}" style="${teamVars(key || label)};--tc-on:var(--tc-on2)">${escapeHtml(label)}</span>`;
}
function egTChip(t, cls) { return egChip(t.abbr, cls, EG_LG.ck(t)); }
function egNick(t) { return EG_LG.nick(t); }
function egNorm(n) { return String(n || "").toLowerCase().replace(/\b(jr|sr|ii|iii|iv|v)\b\.?/g, "").replace(/[^a-z]/g, ""); }
function egFair(p) {
  if (!(p > 0 && p < 1)) return "–";
  return p >= 0.5 ? MINUS + Math.round((100 * p) / (1 - p)) : "+" + Math.round((100 * (1 - p)) / p);
}
function egOdds(o) { return o == null ? "–" : o > 0 ? "+" + o : MINUS + Math.abs(o); }
function egPct(p, d) { return (p * 100).toFixed(d == null ? 1 : d) + "%"; }
function egSigned(x, d) { return (x > 0 ? "+" : x < 0 ? MINUS : "") + Math.abs(x).toFixed(d == null ? 1 : d); }
function egLineTxt(x) { return x === 0 ? "PK" : (x > 0 ? "+" : MINUS) + Math.abs(x); }

/* ---------------- the value board's full file ---------------- */
let EG_SLATE = null;   // { [game id]: the board's game } for this week
async function egLoadSlate() {
  if (EG_SLATE) return EG_SLATE;
  try {
    const r = await fetch(EG_LG.slate, { cache: "no-cache" });
    const d = r.ok ? await r.json() : null;
    const out = {};
    if (d && d.slate && Array.isArray(d.slate.games)) d.slate.games.forEach(x => { if (x && x.id) out[x.id] = x; });
    EG_SLATE = out;
  } catch (e) { EG_SLATE = {}; }
  return EG_SLATE;
}
function egSlateGame(g) { const id = EG_SLATE && weekMode() === "current" ? EG_LG.slateId(g) : null; return id ? EG_SLATE[id] || null : null; }

/* ---------------- This Week's Matchups: game cards ---------------- */
// One card per game: status and time, both teams with the score (once it starts) or their side of
// the spread, then the +EDGE strip (the board's win chance and line) and where it is played.
function egGameCard(g) {
  const L = liveFor(g);
  const isLive = !!L && L.state === "in";
  const final = EG_LG.final(g);
  const done = final || (!!L && L.state === "post");
  const started = isLive || done;
  const mode = weekMode();
  const ln = lineFor(g);
  const A = EG_LG.side(g, "away"), H = EG_LG.side(g, "home");
  const side = key => {
    const S = key === "away" ? A : H, O = key === "away" ? H : A;
    let right = "";
    if (started || final) {
      const sc = final ? S.score : L && L[key] ? L[key].score : null;
      const oc = final ? O.score : L && L[key === "away" ? "home" : "away"] ? L[key === "away" ? "home" : "away"].score : null;
      if (sc != null) right = `<span class="eg-score${done && oc != null && sc < oc ? " lost" : ""}">${sc}</span>`;
    } else if (ln && (ln.pick || ln.fav)) {
      right = `<span>${ln.pick ? "PK" : ln.fav === key ? MINUS + ln.spread : "+" + ln.spread}</span>`;
    }
    const poss = isLive && L.possession === key ? ` <span class="poss" title="Has the ball">●</span>` : "";
    return `<div class="eg-team" style="${teamVars(S.ck)}">${egChip(S.abbr, "", S.ck)}<div class="eg-tn"><b>${S.rank ? `<span class="eg-ap">#${S.rank}</span> ` : ""}${escapeHtml(S.name)}${poss}</b><small>${escapeHtml(S.record || "")}</small></div>${right}</div>`;
  };
  let status;
  if (isLive) status = `<b class="eg-live"><span class="live-dot"></span>${escapeHtml(L.detail || "Live")}</b>`;
  else if (done) status = `<b>${escapeHtml((L && L.state === "post" && L.detail) || "Final")}</b>`;
  else status = `<b>${EG_LG.timeTbd(g) ? "Time TBD" : EG_LG.start(g).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}</b>`;

  // the +EDGE strip: the board's win chance and line, before kickoff, this week only
  let strip = "";
  const sg = !started ? egSlateGame(g) : null, bg = !started ? boardGame(g) : null;
  if (sg && sg.win && sg.win.adj != null) {
    const hw = sg.win.adj, aw = 1 - hw;
    strip = `<div class="eg-strip"><div class="eg-row"><span>+EDGE win chance</span><span><b>${escapeHtml(A.abbr)} ${egPct(aw, 0)}</b> · <b>${escapeHtml(H.abbr)} ${egPct(hw, 0)}</b></span></div>
      <div class="wgb-split" aria-hidden="true"><i style="width:${(aw * 100).toFixed(1)}%;background:var(--a)"></i><i style="flex:1;background:var(--h)"></i></div>
      <div class="eg-row"><span>${bg ? `+EDGE line <b>${escapeHtml(boardSpreadText(g, bg))}</b>` : ""}</span><span>${ln && ln.total != null ? `Total <b>${ln.total}</b>` : ""}</span></div></div>`;
    strip = strip.replace("var(--a)", egBar(A.ck)).replace("var(--h)", egBar(H.ck));
  } else if (!started && ln && ln.total != null) {
    strip = `<div class="eg-strip"><div class="eg-row"><span>${bg ? `+EDGE line <b>${escapeHtml(boardSpreadText(g, bg))}</b>` : "Market line"}</span><span>Total <b>${ln.total}</b></span></div></div>`;
  }
  const where = EG_LG.where(g, started).filter(Boolean).join(" · ");
  const opens = !(mode === "upcoming" && !started);
  const tag = opens ? "a" : "div";
  return `<${tag} class="eg-card${isLive ? " live" : ""}"${opens ? ` href="matchup.html?game=${encodeURIComponent(g.id)}"` : ""}>
    <div class="eg-top">${status}${opens ? `<span>${done ? "Box score" : "Matchup"} ›</span>` : ""}</div>
    ${side("away")}${side("home")}${strip}
    ${where ? `<div class="eg-where">${escapeHtml(where)}</div>` : ""}
  </${tag}>`;
}
// A team's colour for a bar on navy: its readable ink, so a near-black primary shows.
function egBar(key) { return teamColors(key).ink; }

/* ---------------- The matchup page ---------------- */
const EG_SECTIONS = [["breakdown", "Overview"], ["eg-ovd", "Matchup"], ["eg-players", "Players"], ["eg-usage", "Usage"], ["eg-prices", "+EDGE prices"], ["eg-more", "More"]];

async function initEdgeGame(g) {
  document.body.classList.add("eg-on");
  const away = EG_LG.side(g, "away").t, home = EG_LG.side(g, "home").t;
  if (!away || !home) return;   // a game against a team the site doesn't track: the page as before
  const bd = document.getElementById("breakdown");
  // the new sections go between the breakdown and Head to head; Head to head and the team cards
  // stay where they are (they print) and fold behind "More on this game" headers on screen
  const wrap = document.createElement("div");
  wrap.className = "eg-wrap no-print";
  wrap.innerHTML = `
    <section id="eg-ovd" class="wgb-panel eg-sec"></section>
    <section id="eg-players" class="wgb-panel eg-sec"></section>
    <section id="eg-usage" class="wgb-panel eg-sec"></section>
    <section id="eg-prices" class="wgb-panel eg-sec" hidden></section>
    <section id="eg-more" class="wgb-panel eg-sec">
      <h2 class="wgb-panel-h">More on this game <small>Tap a header to open it</small></h2>
      <div id="eg-folds"></div>
    </section>`;
  bd.after(wrap);

  const jump = document.createElement("nav");
  jump.className = "wgb-jump eg-jump no-print";
  jump.setAttribute("aria-label", "Jump to");
  document.getElementById("boxscore").after(jump);
  const drawJump = () => {
    jump.innerHTML = EG_SECTIONS.filter(([id]) => { const el = document.getElementById(id); return el && !el.hidden; })
      .map(([id, label]) => `<a href="#${id}">${label}</a>`).join("");
  };
  drawJump();
  // the breakdown and the prices show up after their files load: keep the chips in step
  new MutationObserver(drawJump).observe(bd, { attributes: true, attributeFilter: ["hidden"] });
  jump.addEventListener("click", e => {
    const a = e.target.closest("a"); if (!a) return;
    e.preventDefault();
    const el = document.getElementById(a.getAttribute("href").slice(1));
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
    jump.querySelectorAll("a").forEach(x => x.toggleAttribute("aria-current", x === a));
  });

  egFolds();
  try { egOvd(away, home); } catch (e) { document.getElementById("eg-ovd").hidden = true; }
  try { egPlayers(g, away, home); } catch (e) { document.getElementById("eg-players").hidden = true; }
  try { egUsage(away, home); } catch (e) { document.getElementById("eg-usage").hidden = true; }
  drawJump();
  await egLoadSlate();
  try { egPrices(g, away, home); } catch (e) { document.getElementById("eg-prices").hidden = true; }
  drawJump();
}

// Head to head (with pace and betting trends) and the full team cards fold on screen. They stay in
// place in the page, so printing is unchanged; only the screen hides them (edge.css, .eg-shut).
function egFolds() {
  const host = document.getElementById("eg-folds");
  const items = [
    ["edges", "Head to head", "Every stat, both sides, pace and betting trends"],
    ["teamCards", "Full team stats", "Both teams' cards, players and usage"],
  ];
  host.innerHTML = items.map(([id, label, sub]) => `<button type="button" class="eg-fold" aria-expanded="false" aria-controls="${id}"><span>${label}</span><small>${sub}</small></button>`).join("");
  items.forEach(([id]) => { const s = document.getElementById(id); if (s) s.classList.add("eg-shut"); });
  host.addEventListener("click", e => {
    const b = e.target.closest(".eg-fold"); if (!b) return;
    const s = document.getElementById(b.getAttribute("aria-controls"));
    const open = b.getAttribute("aria-expanded") !== "true";
    b.setAttribute("aria-expanded", open);
    if (s) {
      s.classList.toggle("eg-shut", !open);
      if (open) s.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  });
}

/* ---- Offense vs defense: Season, L3, L5, L10, and a swap ---- */
// Season rows come from the team cards' numbers and ranks. The last-N rows (points, rushing and
// passing yards) are averaged here from each game's score and the yards each defense allowed
// (the same `allowed` lines the Defense dials use), then ranked across every team.
let EG_GAMES = null;
function egGameLines() {
  if (EG_GAMES) return EG_GAMES;
  const byAbbr = {};
  Object.values(DATA.teams).forEach(t => { byAbbr[t.abbr] = t; });
  const out = {};
  Object.values(DATA.teams).forEach(t => {
    out[t.abbr] = EG_LG.games(t).filter(e => e.res && e.allowed).map(e => {
      const m = /^([WLT])\s+(\d+)-(\d+)/.exec(e.res);
      if (!m) return null;
      const a = +m[2], b = +m[3];
      const pf = m[1] === "W" ? Math.max(a, b) : m[1] === "L" ? Math.min(a, b) : a;
      const o = byAbbr[e.opp], oe = o && EG_LG.games(o).find(x => x.w === e.w && x.opp === t.abbr);
      return {
        w: e.w, pf, pa: a + b - pf, dRush: e.allowed.rush, dPass: e.allowed.pass,
        oRush: oe && oe.allowed ? oe.allowed.rush : null, oPass: oe && oe.allowed ? oe.allowed.pass : null,
      };
    }).filter(Boolean).sort((x, y) => x.w - y.w);
  });
  return (EG_GAMES = out);
}
const EG_PERIOD_ROWS = [
  ["Points / game", "pf", "pa"],
  ["Rush yds / game", "oRush", "dRush"],
  ["Pass yds / game", "oPass", "dPass"],
];
function egPeriodStats(n) {
  const lines = egGameLines(), stats = {};
  Object.entries(lines).forEach(([ab, list]) => {
    const last = list.slice(-n), avg = k => { const v = last.map(e => e[k]).filter(x => typeof x === "number"); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null; };
    stats[ab] = { games: last.length };
    EG_PERIOD_ROWS.forEach(([, ok, dk]) => { stats[ab][ok] = avg(ok); stats[ab][dk] = avg(dk); });
  });
  const rankOf = (k, ab, higher) => {
    const v = stats[ab][k]; if (v == null) return null;
    return 1 + Object.values(stats).filter(s => s[k] != null && (higher ? s[k] > v : s[k] < v)).length;
  };
  return { stats, rankOf };
}
function egSeasonRows(o, d) {
  const sv = (t, side, key) => t.situ && t.situ[side] && t.situ[side][key] ? t.situ[side][key] : null;
  const pct = x => x.toFixed(1) + "%";
  const rows = [
    ["Points / game", { v: o.offense.ppg, r: leagueRank(t => t.offense.ppg, o.offense.ppg, true) }, { v: d.defense.papg, r: leagueRank(t => t.defense.papg, d.defense.papg, false) }, x => x.toFixed(1)],
    ["Rush yds / game", { v: o.offense.rushYdsG, r: o.offense.rushYdsGRank }, { v: d.defense.rushYdsG, r: d.defense.rushYdsGRank }, x => x.toFixed(1)],
    ["Pass yds / game", { v: o.offense.passYdsG, r: o.offense.passYdsGRank }, { v: d.defense.passYdsG, r: d.defense.passYdsGRank }, x => x.toFixed(1)],
  ];
  if (o.eff && d.eff) {
    rows.push(["EPA / play", { v: o.eff.off.epa, r: o.eff.off.epaRank }, { v: d.eff.def.epa, r: d.eff.def.epaRank }, x => egSigned(x, 3)]);
    rows.push(["Success rate", { v: o.eff.off.sr, r: o.eff.off.srRank }, { v: d.eff.def.sr, r: d.eff.def.srRank }, pct]);
  }
  [["Explosive plays", "explosive"], ["Red zone TD %", "rzTd"], ["3rd down %", "third"], ["Sack rate", "sackRate"]].forEach(([label, key]) => {
    const a = sv(o, "off", key), b = sv(d, "def", key);
    if (a && b) rows.push([label, { v: a.v, r: a.rank }, { v: b.v, r: b.rank }, pct]);
  });
  return rows.filter(r => typeof r[1].v === "number" && typeof r[2].v === "number");
}
function egOvd(away, home) {
  const box = document.getElementById("eg-ovd");
  let period = "season", off = away;
  const draw = () => {
    const def = off === away ? home : away;
    let rows, note;
    if (period === "season") {
      rows = egSeasonRows(off, def);
      note = `Season through Week ${DATA.throughWeek}. Ranks of ${egTeamCount()}: 1st is the best for that unit (for a defense, usually the fewest allowed).`;
    } else {
      const n = +period.slice(1), P = egPeriodStats(n);
      const so = P.stats[off.abbr], sd = P.stats[def.abbr];
      rows = EG_PERIOD_ROWS.map(([label, ok, dk]) => [label, { v: so[ok], r: P.rankOf(ok, off.abbr, true) }, { v: sd[dk], r: P.rankOf(dk, def.abbr, false) }, x => x.toFixed(1)])
        .filter(r => typeof r[1].v === "number" && typeof r[2].v === "number");
      note = `Each team's last ${n} games (${off.abbr} ${so.games}, ${def.abbr} ${sd.games}), ranked against every team's last ${n}. EPA, success rate and the rest are season only.`;
    }
    const n = egTeamCount(), w = r => (r == null ? 0 : ((n + 1 - r) / n) * 100).toFixed(0);
    box.innerHTML = `<h2 class="wgb-panel-h">Offense vs defense <small>${period === "season" ? "Season" : "Last " + period.slice(1)}</small></h2>
      <div class="wgb-seg eg-period" role="group" aria-label="Games">${["L3", "L5", "L10", "Season"].map(p => `<button type="button" data-p="${p.toLowerCase()}" aria-pressed="${p.toLowerCase() === period}">${p}</button>`).join("")}</div>
      <div class="eg-ovd-top">
        <div class="eg-ovd-side">${egTChip(off, "sm")}<span>${escapeHtml(egNick(off))} offense</span></div>
        <button type="button" class="eg-swap" aria-label="Swap sides: show the other offense">⇄</button>
        <div class="eg-ovd-side r"><span>${escapeHtml(egNick(def))} defense</span>${egTChip(def, "sm")}</div>
      </div>
      ${rows.map(([label, a, b, f]) => {
        const offOn = a.r != null && b.r != null && a.r < b.r, defOn = a.r != null && b.r != null && b.r < a.r;
        return `<div class="wgb-ovd"><div class="wgb-ovd-l">${egRank(a.r)}<span>${dispNum(f(a.v))}</span></div><div class="wgb-ovd-lab">${label}</div><div class="wgb-ovd-r"><span>${dispNum(f(b.v))}</span>${egRank(b.r)}</div>
          <div class="wgb-ovd-bars" aria-hidden="true"><i style="--w:${w(a.r)}%"${offOn ? ' class="wgb-on"' : ""}></i><i style="--w:${w(b.r)}%"${defOn ? ' class="wgb-on"' : ""}></i></div></div>`;
      }).join("")}
      <div class="eg-adv" aria-hidden="true"><span>◂ Offense has the better rank</span><span>Defense has the better rank ▸</span></div>
      <p class="eg-note">${note}</p>`;
  };
  box.addEventListener("click", e => {
    const p = e.target.closest(".eg-period button");
    if (p) { period = p.dataset.p; draw(); return; }
    if (e.target.closest(".eg-swap")) { off = off === away ? home : away; draw(); }
  });
  draw();
}

/* ---- Players: cards coloured by matchup, opening the game log with the slidable line ---- */
// The matchup is the other defense's rank against the player's position (the Defense vs position
// blocks on the team cards; the pass defense for a quarterback). From the player's side a high
// rank (the defense allows a lot) is the easy matchup, so the colours run the other way.
function egTier(rank) {
  const n = egTeamCount(), s = (rank - 1) / Math.max(1, n - 1);   // 0 = allows the least
  return s >= 0.75 ? ["Great matchup", "var(--wgb-r1)"] : s >= 0.5 ? ["Good matchup", "var(--wgb-r2)"]
    : s >= 0.25 ? ["Neutral matchup", "var(--wgb-r3)"] : ["Tough matchup", "var(--wgb-r4)"];
}
function egOut(r) { return EG_LG.out(r); }
function egPlayers(g, away, home) {
  const box = document.getElementById("eg-players");
  const pick = t => {
    const qbName = EG_LG.qb(g, t === away ? "away" : "home");
    let qb = (t.passing || []).find(r => qbName && egNorm(r.player) === egNorm(qbName));
    if (!qb && qbName) { const nr = newQbRows(t, qbName); qb = nr.passing; }
    // the expected starter with no passing this season (a backup, or new to the league): his card, no numbers
    if (!qb && qbName) qb = { player: qbName, noStats: true };
    if (!qb) qb = (t.passing || []).find(r => !egOut(r));
    const rb = (t.rushing || []).filter(r => r.pos === "RB" && !egOut(r)).sort((a, b) => b.ydsG - a.ydsG)[0];
    const rec = (t.receiving || []).filter(r => (r.pos === "WR" || r.pos === "TE") && !egOut(r)).sort((a, b) => b.ydsG - a.ydsG).slice(0, 3);
    return { qb, rb, rec };
  };
  const A = pick(away), H = pick(home);
  const card = (r, t, kind) => {
    if (!r) return "";
    const opp = t === away ? home : away;
    const pos = kind === "passing" ? "QB" : r.pos || "";
    let rank = null, vs = "";
    const dv = opp.defVsPosition || {};
    if (kind === "passing") { rank = opp.defense.passYdsGRank; vs = "vs the pass"; }
    else if (pos === "RB") { rank = dv.rb && dv.rb.rank; vs = "vs RBs"; }
    else if (pos === "TE") { rank = dv.te && dv.te.rank; vs = "vs TEs"; }
    else if (pos === "WR") { rank = dv.wr && dv.wr.rank; vs = "vs WRs"; }
    const tier = rank ? egTier(rank) : null;
    const recRow = kind === "rushing" ? (t.receiving || []).find(x => x.log && x.log === r.log) : null;
    const stats = r.noStats ? [] : kind === "passing" ? [[r.ydsG.toFixed(0), "pass yds"], [r.td.toFixed(1), "pass TD"], [r.int.toFixed(1), "INT"]]
      : kind === "rushing" ? [[r.ydsG.toFixed(1), "rush yds"], [(r.ag || 0).toFixed(1), "carries"]].concat(recRow ? [[recRow.ydsG.toFixed(1), "rec yds"]] : [])
      : [[r.ydsG.toFixed(1), "rec yds"], [(r.rec || 0).toFixed(1), "catches"]].concat(r.ts != null ? [[r.ts.toFixed(1) + "%", "targets"]] : []);
    const ini = String(r.player).split(/\s+/).filter(w => /^[A-Z]/.test(w)).slice(0, 2).map(w => w[0]).join("");
    const canOpen = r.log && DATA.gameLogs && DATA.gameLogs[r.log];
    const tagName = canOpen ? "button" : "div";
    return `<${tagName}${canOpen ? ` type="button" data-log="${escapeHtml(r.log)}" data-kind="${kind}" data-pos="${escapeHtml(pos)}" data-name="${escapeHtml(r.player)}"` : ""} class="eg-pl">
      <span class="wgb-av" style="${teamVars(EG_LG.ck(t))};--tc-on:var(--tc-on2)">${escapeHtml(ini)}</span>
      <span class="eg-pl-who"><b>${escapeHtml(r.player)}${EG_LG.injTag(r)}</b><small>${escapeHtml(pos)} · ${escapeHtml(t.abbr)}${r.from ? ` (stats with ${escapeHtml(r.from)})` : ""}</small>
        ${tier ? `<span class="eg-mu" style="color:${tier[1]}">${tier[0]}</span><small>${escapeHtml(opp.abbr)} defense ${egOrd(rank)} ${vs}</small>` : ""}</span>
      <span class="eg-pl-st">${r.noStats ? `<small>No passing this season</small>` : ""}${stats.map(([v, l]) => `<span><b>${dispNum(v)}</b><small>${l}</small></span>`).join("")}</span>
    </${tagName}>`;
  };
  const group = (label, list) => { const h = list.join(""); return h ? `<div class="eg-pl-g">${label}</div><div class="eg-pl-grid">${h}</div>` : ""; };
  box.addEventListener("click", e => {
    const b = e.target.closest("button.eg-pl");
    if (b && typeof window.openPlayerLog === "function") window.openPlayerLog({ key: b.dataset.log, name: b.dataset.name, kind: b.dataset.kind, pos: b.dataset.pos }, b);
  });
  box.innerHTML = `<h2 class="wgb-panel-h">Players <small>Per game, season</small></h2>
    ${group("Quarterbacks", [card(A.qb, away, "passing"), card(H.qb, home, "passing")])}
    ${group("Running backs", [card(A.rb, away, "rushing"), card(H.rb, home, "rushing")])}
    ${group("Receivers", A.rec.map(r => card(r, away, "receiving")).concat(H.rec.map(r => card(r, home, "receiving"))))}
    <p class="eg-note">The coloured line is the matchup: the other defense's rank against his position, ${egOrd(1)} allows the least. Players listed Out are left off. Tap a player for his game log and a line you can slide.</p>`;
}

// The game log (common.js's player panel) gets a bar chart with a line you can drag. The line is
// the panel's own Line box, so the hit rate and the game rows follow it as before.
function egEnhanceLog(card) {
  if (!card || card.querySelector(".eg-chart")) return;
  const key = !!card.closest(".plog");
  const sel = card.querySelector(".prop-stat"), inp = card.querySelector(".prop-line");
  const tool = card.querySelector(".prop-tool");
  if (!sel || !inp || !tool || !key) return;
  const wrap = document.createElement("div");
  wrap.className = "eg-chart";
  tool.after(wrap);
  // the log the panel is showing: rebuild from its rows' order, via the open button's data
  const log = EG_OPEN_LOG;
  if (!log) { wrap.remove(); return; }
  const W = 320, Hh = 150, pad = 18;
  let vals = [], max = 1, dragging = false;
  const yOf = v => Hh - pad - (v / max) * (Hh - pad * 2);
  const vOf = y => Math.max(0, ((Hh - pad - y) / (Hh - pad * 2)) * max);
  const draw = () => {
    const stat = PROP_STATS.find(s => s[0] === sel.value);
    vals = log.map(stat[3]);
    max = Math.max(1, ...vals) * 1.15;
    const line = parseFloat(inp.value);
    const bw = (W - pad) / Math.max(1, vals.length);
    const bars = vals.map((v, i) => {
      const hit = !isNaN(line) && v > line, y = yOf(v);
      return `<rect x="${(pad + i * bw + bw * 0.15).toFixed(1)}" y="${y.toFixed(1)}" width="${(bw * 0.7).toFixed(1)}" height="${Math.max(1, Hh - pad - y).toFixed(1)}" rx="3" fill="${hit ? "var(--wgb-good)" : "#4a5578"}"/>`
        + (vals.length <= 18 ? `<text x="${(pad + i * bw + bw / 2).toFixed(1)}" y="${Hh - 4}" text-anchor="middle" font-size="9" fill="var(--wgb-dim)">${escapeHtml(log[i].opp)}</text>` : "");
    }).join("");
    const ly = isNaN(line) ? null : yOf(line);
    wrap.innerHTML = `<svg viewBox="0 0 ${W} ${Hh}" class="eg-chart-svg" role="img" aria-label="${escapeHtml(stat[1])} by game, with the line">${bars}
      ${ly == null ? "" : `<line x1="${pad}" x2="${W}" y1="${ly.toFixed(1)}" y2="${ly.toFixed(1)}" stroke="var(--wgb-text)" stroke-width="2" stroke-dasharray="5 4"/>
      <rect x="${W - 52}" y="${(ly - 11).toFixed(1)}" width="50" height="20" rx="10" fill="var(--wgb-text)"/><text x="${W - 27}" y="${(ly + 3.5).toFixed(1)}" text-anchor="middle" font-size="11" font-weight="700" fill="#0a0f1e">${line}</text>`}</svg>
      <label class="eg-slide"><span>Line</span><input type="range" min="0" max="${Math.ceil(max)}" step="0.5" value="${isNaN(line) ? 0 : line}" aria-label="Line"></label>
      <p class="eg-note">Drag on the chart or the slider. Green bars cleared the line.</p>`;
  };
  const setLine = v => {
    inp.value = String(Math.floor(v) + 0.5);   // half points, so a game never lands on the line
    inp.dispatchEvent(new Event("input", { bubbles: true }));
    draw();
  };
  const fromPointer = e => {
    const svg = wrap.querySelector("svg"); if (!svg) return;
    const r = svg.getBoundingClientRect();
    setLine(vOf(((e.clientY - r.top) / r.height) * Hh));
  };
  wrap.addEventListener("pointerdown", e => { if (!e.target.closest("svg")) return; dragging = true; wrap.setPointerCapture(e.pointerId); fromPointer(e); });
  wrap.addEventListener("pointermove", e => { if (dragging) fromPointer(e); });
  wrap.addEventListener("pointerup", () => { dragging = false; });
  wrap.addEventListener("input", e => { if (e.target.type === "range") setLine(+e.target.value); });
  sel.addEventListener("change", () => setTimeout(draw));
  inp.addEventListener("input", e => { if (e.isTrusted) draw(); });
  draw();
}
let EG_OPEN_LOG = null;
if (EDGE) {
  // remember which log the panel opened, then add the chart once the panel is drawn
  document.addEventListener("click", e => {
    const b = e.target.closest(".plink");
    if (b && b.dataset.log && DATA && DATA.gameLogs) EG_OPEN_LOG = DATA.gameLogs[b.dataset.log] || null;
  }, true);
  const wrapOpen = () => {
    if (typeof window.openPlayerLog !== "function" || window.openPlayerLog.egWrapped) return;
    const orig = window.openPlayerLog;
    window.openPlayerLog = (p, f) => { EG_OPEN_LOG = DATA && DATA.gameLogs ? DATA.gameLogs[p.key] || null : null; return orig(p, f); };
    window.openPlayerLog.egWrapped = true;
  };
  wrapOpen();
  new MutationObserver(() => {
    wrapOpen();
    const card = document.querySelector(".plog:not([hidden]) .plog-card");
    if (card) egEnhanceLog(card);
  }).observe(document.body, { childList: true, subtree: true });
}

/* ---- Usage: target share and carry share donuts ---- */
const EG_DONUT = ["#81f393", "#5ec8f2", "#b48cf2", "#f2b45a", "#f27fa8", "#3a4569"];
function egUsage(away, home) {
  const box = document.getElementById("eg-usage");
  let kind = "targets";
  const has = t => t.usage && t.usage.targets && t.usage.targets.length;
  if (!has(away) && !has(home)) { box.hidden = true; return; }
  const donut = t => {
    const src = kind === "targets" ? (t.usage.targets || []).map(r => [r.player, r.ts]) : (t.usage.carries || []).map(r => [r.player, r.cs]);
    const list = src.filter(x => typeof x[1] === "number").sort((a, b) => b[1] - a[1]).slice(0, 5);
    if (!list.length) return `<div class="eg-usage"><div class="eg-usage-team">${egTChip(t, "sm")}${escapeHtml(egNick(t))}</div><p class="eg-note">No ${kind === "targets" ? "target" : "carry"} shares yet.</p></div>`;
    const sum = list.reduce((s, x) => s + x[1], 0);
    if (sum < 99.5) list.push(["Everyone else", Math.max(0, 100 - sum)]);
    const r = 46, C = 2 * Math.PI * r;
    let off = 0;
    const arcs = list.map((x, i) => {
      const len = (C * x[1]) / 100, s = `<circle r="${r}" cx="60" cy="60" fill="none" stroke="${EG_DONUT[i]}" stroke-width="18" stroke-dasharray="${Math.max(0, len - 1.5).toFixed(2)} ${(C - len + 1.5).toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}" transform="rotate(-90 60 60)"/>`;
      off += len; return s;
    }).join("");
    return `<div class="eg-usage"><div class="eg-usage-team">${egTChip(t, "sm")}${escapeHtml(egNick(t))}</div>
      <svg viewBox="0 0 120 120" width="120" height="120" role="img" aria-label="${escapeHtml(t.team)} ${kind === "targets" ? "target" : "carry"} share">${arcs}
        <text x="60" y="58" text-anchor="middle" fill="var(--wgb-text)" font-size="17" font-weight="800">${list[0][1].toFixed(1)}%</text>
        <text x="60" y="74" text-anchor="middle" fill="var(--wgb-dim)" font-size="10">${kind === "targets" ? "top target" : "top back"}</text></svg>
      <table>${list.map((x, i) => `<tr><td><span class="eg-dot" style="background:${EG_DONUT[i]}"></span>${escapeHtml(i < 5 ? shortName(x[0]) : x[0])}</td><td>${x[1].toFixed(1)}%</td></tr>`).join("")}</table></div>`;
  };
  const draw = () => {
    box.innerHTML = `<h2 class="wgb-panel-h">${kind === "targets" ? "Target share" : "Carry share"} <small>Season</small></h2>
      <div class="wgb-seg eg-kind" role="group" aria-label="Usage"><button type="button" data-k="targets" aria-pressed="${kind === "targets"}">Targets</button><button type="button" data-k="carries" aria-pressed="${kind === "carries"}">Carries</button></div>
      <div class="eg-usage-pair">${donut(away)}${donut(home)}</div>
      <p class="eg-note">Share of the team's ${kind === "targets" ? "targets" : "carries"} this season, for players still with the team. Last-3-game shares and snap counts are in Full team stats.</p>`;
  };
  box.addEventListener("click", e => { const b = e.target.closest(".eg-kind button"); if (b) { kind = b.dataset.k; draw(); } });
  draw();
}

/* ---- +EDGE prices: True prob, Fair odds and EV per $1, with lines you can step through ---- */
// From the value board's game: its probability for each side at the posted line (the same number
// as its bet list), the price the market posts there and EV per $1 at that price; at other lines,
// its probability from the board's alternate-line table (the market-adjusted projection column,
// which equals the bet list's probability at the posted line). Fair odds are that probability with
// no margin. The verdict under the cards is the board's bet sheet (its feed), as in the header.
function egPrices(g, away, home) {
  const box = document.getElementById("eg-prices");
  const sg = egSlateGame(g);
  if (!sg || !sg.bets || !sg.market || EG_LG.final(g)) { box.hidden = true; return; }
  const bet = (market, side) => sg.bets.find(b => b.market === market && b.side === side) || null;
  const spAlts = ((sg.alts && sg.alts.spread) || []).filter(x => x.home_proj != null);
  const totAlts = ((sg.alts && sg.alts.total) || []).filter(x => x.over_proj != null);
  let sp = sg.market.spread, tot = sg.market.total;   // board convention: the line as the board lists it (home side is minus this)
  const near = (list, c, span) => list.filter(x => Math.abs(x.line - c) <= span);
  const sideCard = (chip, label, p, b, posted) => `<div class="wgb-price">
      <div class="wgb-price-who">${chip}<span>${label}</span></div>
      <div class="wgb-prob" aria-hidden="true"><i style="--p:${(p * 100).toFixed(1)}%"></i></div>
      <div class="wgb-kv"><span>True prob</span><b>${egPct(p)}</b><span>Fair odds</span><b>${egFair(p)}</b>
        ${posted && b ? `<span>Market</span><b>${egOdds(b.odds)}</b><span>EV per $1</span><b class="${b.ev >= 0 ? "wgb-good" : "wgb-bad"}">${b.ev >= 0 ? "+" : MINUS}${Math.abs(b.ev * 100).toFixed(1)}%</b>` : `<span>Market</span><b class="eg-dim">not posted</b>`}</div></div>`;
  const ouChip = t => `<span class="wgb-chip sm eg-ou">${t}</span>`;
  const draw = () => {
    let html = "";
    const mlA = bet("Moneyline", "away"), mlH = bet("Moneyline", "home");
    if (mlA && mlH) html += `<div class="eg-mkt">Moneyline</div><div class="wgb-pair">${sideCard(egTChip(away, "sm"), escapeHtml(away.abbr), mlA.prob, mlA, true)}${sideCard(egTChip(home, "sm"), escapeHtml(home.abbr), mlH.prob, mlH, true)}</div>`;
    const sRow = spAlts.find(x => Math.abs(x.line - sp) < 0.01);
    const sPosted = Math.abs(sp - sg.market.spread) < 0.01;
    if (sRow) {
      html += `<div class="eg-mkt">Spread</div><div class="wgb-pair">${sideCard(egTChip(away, "sm"), `${escapeHtml(away.abbr)} ${egLineTxt(sp)}`, sRow.away_proj, bet("Spread", "away"), sPosted)}${sideCard(egTChip(home, "sm"), `${escapeHtml(home.abbr)} ${egLineTxt(-sp)}`, sRow.home_proj, bet("Spread", "home"), sPosted)}</div>
        <div class="eg-ladder" data-l="sp" role="group" aria-label="Spread lines, ${escapeHtml(home.abbr)} side">${near(spAlts, sg.market.spread, 4).slice().sort((a, b) => b.line - a.line).map(x => `<button type="button" data-v="${x.line}" aria-pressed="${Math.abs(x.line - sp) < 0.01}">${escapeHtml(home.abbr)} ${egLineTxt(-x.line)}</button>`).join("")}</div>`;
    }
    const tRow = totAlts.find(x => Math.abs(x.line - tot) < 0.01);
    const tPosted = Math.abs(tot - sg.market.total) < 0.01;
    if (tRow) {
      html += `<div class="eg-mkt">Total</div><div class="wgb-pair">${sideCard(ouChip("O"), `Over ${tot}`, tRow.over_proj, bet("Total", "over"), tPosted)}${sideCard(ouChip("U"), `Under ${tot}`, tRow.under_proj, bet("Total", "under"), tPosted)}</div>
        <div class="eg-ladder" data-l="tot" role="group" aria-label="Total lines">${near(totAlts, sg.market.total, 4).map(x => `<button type="button" data-v="${x.line}" aria-pressed="${Math.abs(x.line - tot) < 0.01}">${x.line}</button>`).join("")}</div>`;
    }
    // the bet sheet is the value board's feed (the same list as the header's "Bet sheet"), so the two always agree
    const bg = boardGame(g), flagged = bg && bg.bets ? bg.bets : [];
    const verdict = flagged.length
      ? `<b>On the bet sheet: ${flagged.map(b => escapeHtml(boardBetText(b))).join(", ")}.</b>`
      : `<b>No bet on this game.</b> The value board's bet sheet has none of these sides.`;
    box.innerHTML = `<h2 class="wgb-panel-h">+EDGE prices <small>Model vs market</small></h2>${html}
      <div class="eg-verdict">${verdict} <a href="${EG_LG.boardUrl(g)}">Open on the value board</a></div>
      <p class="eg-note">Step through the lines: True prob and Fair odds follow. Market and EV per $1 show at the posted line, where there is a price. Not betting advice.</p>`;
    box.querySelectorAll(".eg-ladder").forEach(l => { const on = l.querySelector('[aria-pressed="true"]'); if (on) l.scrollLeft = on.offsetLeft - l.clientWidth / 2 + on.clientWidth / 2; });
  };
  box.addEventListener("click", e => {
    const b = e.target.closest(".eg-ladder button"); if (!b) return;
    if (b.parentNode.dataset.l === "sp") sp = +b.dataset.v; else tot = +b.dataset.v;
    draw();
  });
  box.hidden = false;
  draw();
}
