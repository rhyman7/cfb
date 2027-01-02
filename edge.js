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
  where: (g, started) => [g.venue, g.tv, g.indoor === true ? "Indoors" : !started && WX[g.id] && WX[g.id].temp != null ? `${WX[g.id].temp}°${WX[g.id].pop != null ? `, ${WX[g.id].pop}% rain` : ""}${WX[g.id].wind != null ? `, ${WX[g.id].wind} mph wind` : ""}` : null, g.note],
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
    const bars = egBars(A.ck, H.ck);
    strip = strip.replace("var(--a)", bars[0]).replace("var(--h)", bars[1]);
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
// The two sides of a win-chance bar must be told apart (Dec 12, 2026: HOU and WAS both came out dark
// red). When the two inks are too close, the home side takes its other colour, made readable on the
// card; if that is still close, a neutral grey.
function egBars(akey, hkey) {
  const a = egBar(akey);
  let h = egBar(hkey);
  if (egClose(a, h)) {
    const pair = TEAM_COLORS[hkey] || [], other = pair[1] ? tcReadable(pair[1], TC_PANEL, 3, 1) : null;
    h = other && !egClose(a, other) ? other : "#9ba3b8";
  }
  return [a, h];
}
function egClose(x, y) {
  const rgb = c => { const m = /^#?([0-9a-f]{6})$/i.exec(c || ""); const n = m ? parseInt(m[1], 16) : 0; return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
  const p = rgb(x), q = rgb(y);
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < 90;
}

/* ---------------- The matchup page ---------------- */
const EG_SECTIONS = [["breakdown", "Overview"], ["eg-ovd", "Matchup"], ["eg-radar", "Radars"], ["eg-players", "Players"], ["eg-usage", "Usage"], ["eg-prices", "+EDGE prices"], ["eg-more", "More"]];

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
    <section id="eg-radar" class="wgb-panel eg-sec"></section>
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
  try { if (typeof egRadar === "function") egRadar(g, away, home); else document.getElementById("eg-radar").hidden = true; } catch (e) { document.getElementById("eg-radar").hidden = true; }   // radar.js (M40)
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

/* ---- +EDGE prices: Model chance, Fair odds and EV per $1, with lines you can step through ---- */
// From the value board's game: its probability for each side at the posted line (the same number
// as its bet list), the price the market posts there and EV per $1 at that price; at other lines,
// its probability from the board's alternate-line table (the market-adjusted projection column,
// which equals the bet list's probability at the posted line). Fair odds are that probability with
// no margin. The verdict under the cards is the board's bet sheet (its feed), as in the header.
// EV per $1 is the board's record-adjusted one (`ev_rec`), the number the board itself leads with; the model's own claim
// sits under it in grey, as there (Outstanding tracker L21).
const egEv = b => (b.ev_rec != null ? b.ev_rec : b.ev);
const egEvTxt = v => `${v >= 0 ? "+" : MINUS}${Math.abs(v * 100).toFixed(1)}%`;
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
      <div class="wgb-kv"><span>Model chance</span><b>${egPct(p)}</b><span>Fair odds</span><b>${egFair(p)}</b>
        ${posted && b ? `<span>Market</span><b>${egOdds(b.odds)}</b><span>EV per $1</span><b class="${egEv(b) >= 0 ? "wgb-good" : "wgb-bad"}">${egEvTxt(egEv(b))}</b>${b.ev_rec != null ? `<span>Model claims</span><b class="eg-dim">${egEvTxt(b.ev)}</b>` : ""}` : `<span>Market</span><b class="eg-dim">not posted</b>`}</div></div>`;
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
    const on = flagged.filter(b => b.stake > 0), off = flagged.filter(b => !(b.stake > 0));
    const verdict = (on.length ? `<b>On the bet sheet: ${on.map(b => escapeHtml(boardBetText(b))).join(", ")}.</b>`
      : off.length ? `<b>No bet on this game.</b>` : `<b>No bet on this game.</b> The value board's bet sheet has none of these sides.`)
      + off.map(b => ` ${escapeHtml(boardBetWord(b))}: ${escapeHtml(boardBetText(b))}.`).join("");
    box.innerHTML = `<h2 class="wgb-panel-h">+EDGE prices <small>Model vs market</small></h2>${html}
      <div class="eg-verdict">${verdict} <a href="${EG_LG.boardUrl(g)}">Open on the value board</a></div>
      <p class="eg-note">Step through the lines: Model chance and Fair odds follow. Market and EV per $1 show at the posted line, where there is a price. EV per $1 is record-adjusted, the number the value board leads with: it counts only the share of the model's edge that has shown up in graded bets. Not betting advice.</p>`;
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

/* ================= EPA page (epa.js calls egEpaDraw at the end of drawGame) ================= */
// Screen only, from the page's own EPA ratings, games and lines (epa.js: EPA, GAMES, CUR, SITE,
// project, favText, epaEdgeRows, choose). The tables, the print copies and the PDF are untouched;
// on screen the line table and the ratings table fold under the new pieces.
let EG_EPA = null;   // { ball: team key with the ball, mode: "side" | "total", all: false }
function egRankOf(r, n, flip) {   // a rank badge out of n; flip colours it from the other side's view
  if (r == null) return "";
  const g = flip ? n + 1 - r : r;
  const k = n === 32 ? g : Math.max(1, Math.min(32, Math.round(((g - 1) / Math.max(1, n - 1)) * 31) + 1));
  return `<span class="wgb-rank" data-rank="${k}">${egOrd(r)}</span>`;
}
function egKChip(k, cls) { return `<span class="wgb-chip ${cls || ""}" style="${SITE.vars(k)};--tc-on:var(--tc-on2)">${SITE.esc(SITE.abbr(k))}</span>`; }
function egVarOf(style, name) { const m = new RegExp("--" + name + ":([^;]+)").exec(style); return m ? m[1].trim() : null; }
function egEpaShort(k) { const n = SITE.name(k); return SITE.league === "NFL" ? String(n).split(" ").pop() : n; }

function egEpaSetup() {
  if (EG_EPA) return;
  EG_EPA = { ball: null, mode: "side", all: false, game: null };
  document.body.classList.add("eg-on");
  const screen = document.querySelector(".ep-screen");
  const board = document.getElementById("epaBoard").closest("section");
  const league = document.getElementById("epaLeague").closest("section");
  // tiles in place of the facts line
  const facts = document.createElement("div");
  facts.className = "wgb-tiles eg-tiles no-print";
  facts.id = "eg-epa-tiles";
  document.getElementById("pageControls").after(facts);
  // jump chips
  const jump = document.createElement("nav");
  jump.className = "wgb-jump eg-jump no-print";
  jump.setAttribute("aria-label", "Jump to");
  jump.innerHTML = [["eg-h2h", "Head to head"], ["eg-gaps", "Line vs market"], ["eg-map", "Team map"], ["eg-ratings", "Ratings"]]
    .map(([id, l]) => `<a href="#${id}">${l}</a>`).join("");
  facts.after(jump);
  jump.addEventListener("click", e => {
    const a = e.target.closest("a"); if (!a) return;
    e.preventDefault();
    const el = document.getElementById(a.getAttribute("href").slice(1));
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
    jump.querySelectorAll("a").forEach(x => x.toggleAttribute("aria-current", x === a));
  });
  // head to head: the game header, the two meters and offense vs defense, with the line gaps beside it
  screen.id = "eg-h2h";
  screen.classList.add("eg-epa");
  const grid = document.createElement("div");
  grid.className = "eg-epa-grid";
  grid.innerHTML = `<div class="eg-epa-main"><div id="eg-epa-head"></div><div class="eg-meters" id="eg-meters"></div>
      <section class="wgb-panel eg-sec" id="eg-epa-ovd"></section></div>
    <section class="wgb-panel eg-sec eg-epa-rail" id="eg-gaps"></section>`;
  const game = document.getElementById("epaGame");
  game.before(grid);
  grid.querySelector(".eg-epa-main").appendChild(game);
  // the team map and the two folds
  const map = document.createElement("section");
  map.className = "wgb-panel eg-sec no-print";
  map.id = "eg-map";
  map.innerHTML = `<h2 class="wgb-panel-h">Every team on one map <small>Adjusted EPA per play</small></h2>
    <p class="eg-note eg-lede">Right is a better offense, up is a better defense. The dashed lines are the league average; the green corner is good both ways.</p>
    <div class="eg-scat" id="eg-scat"></div>
    <div id="eg-ratings" class="eg-folds"><button type="button" class="eg-fold" aria-expanded="false" data-fold="league"><span>EPA ratings, every team</span><small>The sortable table with the shift columns and regression flags</small></button></div>`;
  league.before(map);
  league.classList.add("eg-shut");
  board.classList.add("eg-shut");
  const folds = { league, board };
  document.addEventListener("click", e => {
    const b = e.target.closest("[data-fold]"); if (!b) return;
    const s = folds[b.dataset.fold], open = b.getAttribute("aria-expanded") !== "true";
    b.setAttribute("aria-expanded", open);
    s.classList.toggle("eg-shut", !open);
    if (open) s.scrollIntoView({ behavior: "smooth", block: "start" });
  });
  grid.addEventListener("click", e => {
    const sw = e.target.closest(".eg-swap, [data-ball]");
    if (sw) { const x = GAMES[CUR]; EG_EPA.ball = sw.dataset.ball || (EG_EPA.ball === x.away ? x.home : x.away); egEpaOvd(); return; }
    const m = e.target.closest("[data-gm]");
    if (m) { EG_EPA.mode = m.dataset.gm; egEpaGaps(); return; }
    if (e.target.closest(".eg-gap-all")) { EG_EPA.all = !EG_EPA.all; egEpaGaps(); return; }
    const r = e.target.closest("[data-gi]");
    if (r) { choose(+r.dataset.gi); document.getElementById("eg-h2h").scrollIntoView({ behavior: "smooth", block: "start" }); }
  });
  if (window.ResizeObserver) { let w = 0; new ResizeObserver(en => { const nw = Math.round(en[0].contentRect.width); if (nw !== w) { w = nw; egEpaMap(); } }).observe(document.getElementById("eg-scat")); }
  // the picker: team chips on the buttons (NFL); the dropdown (college) stays as it is
  document.querySelectorAll("#epaPicker button[data-i]").forEach(b => {
    const x = GAMES[+b.dataset.i];
    if (x) b.innerHTML = `${egKChip(x.away, "sm")}<span class="eg-at">${x.neutral ? "vs" : "@"}</span>${egKChip(x.home, "sm")}`;
  });
}

function egEpaDraw() {
  if (!EDGE || !GAMES.length) return;
  egEpaSetup();
  const x = GAMES[CUR];
  if (EG_EPA.game !== x.id) { EG_EPA.game = x.id; EG_EPA.ball = x.away; }
  egEpaTiles(); egEpaHead(); egEpaOvd(); egEpaGaps(); egEpaMap();
}
function egEpaTiles() {
  const L = EPA.league;
  document.getElementById("eg-epa-tiles").innerHTML = [
    ["Plays used", EPA.playsUsed.toLocaleString(), `of ${EPA.playsAll.toLocaleString()} · ${EPA.gamesUsed} games`],
    ["League EPA / play", sg(L.epa, 3), `ratings through Week ${EPA.throughWeek}`],
    ["Pass / run", sg(L.pass, 3), `run ${sg(L.rush, 3)}`],
  ].map(([l, v, n]) => `<div class="wgb-tile"><div class="wgb-tile-label">${l}</div><div class="wgb-tile-value">${v}</div><div class="wgb-tile-note">${n}</div></div>`).join("");
}
function egEpaHead() {
  const x = GAMES[CUR], T = EPA.teams, p = project(x);
  const side = (k, home) => `<a class="eg-mh-side${home ? " r" : ""}" href="${SITE.matchupUrl(x)}">${egKChip(k)}<span class="eg-mh-nm"><b>${SITE.esc(egEpaShort(k))}</b><small>${x.neutral ? "Neutral" : home ? "Home" : "Away"} · ${T[k].rec} · Net EPA ${egOrd(T[k].rk.net)}</small></span></a>`;
  const head = document.getElementById("eg-epa-head");
  head.className = "eg-mh";
  head.style.cssText = `--ta:${egVarOf(SITE.vars(x.away), "tc-ink") || "#28324f"};--tb:${egVarOf(SITE.vars(x.home), "tc-ink") || "#28324f"}`;
  head.innerHTML = `${side(x.away, false)}<span class="eg-mh-mid">${x.final ? "Final" : x.start.toLocaleDateString(undefined, { weekday: "short" })}<br>${x.neutral ? "vs" : "@"}</span>${side(x.home, true)}`;
  const track = (lo, hi, ev, mv, zero) => {
    const X = v => (((Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo)) * 100).toFixed(2);
    return `<div class="eg-trk" aria-hidden="true">${zero ? `<i class="z" style="left:${X(0)}%"></i>` : ""}<i class="rl"></i>${mv == null ? "" : `<i class="sp" style="left:${X(Math.min(ev, mv))}%;width:${(X(Math.max(ev, mv)) - X(Math.min(ev, mv))).toFixed(2)}%"></i><i class="mk" style="left:${X(mv)}%"></i>`}<i class="ep" style="left:${X(ev)}%"></i></div>`;
  };
  const span = Math.max(10, Math.ceil(Math.max(Math.abs(p.margin), Math.abs(p.line || 0)) + 3));
  const sideGap = p.gap == null ? "No market line yet" : `Gap ${Math.abs(p.gap).toFixed(1)} toward ${SITE.esc(SITE.abbr(p.gap > 0 ? x.home : x.away))}`;
  const totGap = p.totalGap == null ? "No market total yet" : `Gap ${Math.abs(p.totalGap).toFixed(1)} ${p.totalGap > 0 ? "Over" : "Under"}`;
  const tlo = Math.min(p.total, p.totalLine || p.total) - 8, thi = Math.max(p.total, p.totalLine || p.total) + 8;
  document.getElementById("eg-meters").innerHTML = `
    <div class="eg-meter"><div class="eg-meter-top"><span>Side</span><span class="eg-tag${p.gap != null && Math.abs(p.gap) >= 3 ? " eg-warn" : ""}">${sideGap}</span></div>
      <div class="eg-meter-nums"><div><small>EPA line</small><b class="eg-pos">${favText(x, p.margin)}</b></div><div><small>Market</small><b>${p.line == null ? "—" : favText(x, p.line)}</b></div></div>
      ${track(-span, span, p.margin, p.line, true)}<div class="eg-meter-top eg-ends"><span>${SITE.esc(SITE.abbr(x.away))} by ${span}</span><span>${SITE.esc(SITE.abbr(x.home))} by ${span}</span></div></div>
    <div class="eg-meter"><div class="eg-meter-top"><span>Total</span><span class="eg-tag${p.totalGap != null && Math.abs(p.totalGap) >= 3 ? " eg-warn" : ""}">${totGap}</span></div>
      <div class="eg-meter-nums"><div><small>EPA total</small><b class="eg-pos">${half(p.total).toFixed(1)}</b></div><div><small>Market</small><b>${p.totalLine == null ? "—" : p.totalLine}</b></div></div>
      ${track(tlo, thi, p.total, p.totalLine, false)}<div class="eg-meter-top eg-ends"><span>${Math.round(tlo)}</span><span>${Math.round(thi)}</span></div></div>`;
}
function egEpaOvd() {
  const x = GAMES[CUR], o = EG_EPA.ball, d = o === x.away ? x.home : x.away, n = EPA.teamCount;
  const w = r => (r == null ? 0 : ((n + 1 - r) / n) * 100).toFixed(0);
  const rows = epaEdgeRows(o, d);
  document.getElementById("eg-epa-ovd").innerHTML = `<h2 class="wgb-panel-h">Offense vs defense <small>Adjusted for opponents</small></h2>
    <div class="eg-ovd-top">
      <div class="wgb-seg eg-ball" role="group" aria-label="Who has the ball">${[x.away, x.home].map(k => `<button type="button" data-ball="${SITE.esc(k)}" aria-pressed="${k === o}">${SITE.esc(SITE.abbr(k))} ball</button>`).join("")}</div>
      <span></span><button type="button" class="eg-swap" aria-label="Swap sides: show the other offense">⇄</button>
    </div>
    <div class="eg-ovd-top"><div class="eg-ovd-side">${egKChip(o, "sm")}<span>${SITE.esc(egEpaShort(o))} offense</span></div><span></span>
      <div class="eg-ovd-side r"><span>${SITE.esc(egEpaShort(d))} defense</span>${egKChip(d, "sm")}</div></div>
    ${rows.map(r => {
      const offOn = r.side === "off" && r.big === "off", defOn = r.side === "def" && r.big === "def";
      const edge = r.side ? `<em>Edge ${SITE.esc(SITE.abbr(r.side === "off" ? o : d))}</em>` : `<em class="eg-even">Even</em>`;
      return `<div class="wgb-ovd"><div class="wgb-ovd-l">${egRankOf(r.or, n)}<span>${r.ov == null ? "—" : r.fmt(r.ov)}</span></div><div class="wgb-ovd-lab">${r.lbl}${edge}</div><div class="wgb-ovd-r"><span>${r.dv == null ? "—" : r.fmt(r.dv)}</span>${egRankOf(r.dr, n)}</div>
        <div class="wgb-ovd-bars" aria-hidden="true"><i style="--w:${w(r.or)}%"${offOn ? ' class="wgb-on"' : ""}></i><i style="--w:${w(r.dr)}%"${defOn ? ' class="wgb-on"' : ""}></i></div></div>`;
    }).join("")}
    <p class="eg-note">Longer bar, better rank out of ${n}. The edge goes to the better rank; the bar lights up when the gap is at least one league standard deviation. Early-down pass is EPA on 1st- and 2nd-down passes. For a defense, lower is better. Garbage time, kneels and spikes are left out.</p>`;
}
function egEpaGaps() {
  const box = document.getElementById("eg-gaps"), side = EG_EPA.mode === "side";
  const rows = GAMES.map((x, i) => ({ x, i, p: project(x) })).filter(r => (side ? r.p.gap : r.p.totalGap) != null);
  rows.sort((a, b) => Math.abs(side ? b.p.gap : b.p.totalGap) - Math.abs(side ? a.p.gap : a.p.totalGap));
  const lim = 16, shown = EG_EPA.all ? rows : rows.slice(0, lim);
  const vals = rows.flatMap(r => side ? [r.p.margin, r.p.line] : [r.p.total, r.p.totalLine]);
  let lo = side ? Math.min(-10, ...vals) : Math.min(...vals) - 2, hi = side ? Math.max(10, ...vals) : Math.max(...vals) + 2;
  if (side) { const m = Math.ceil(Math.max(-lo, hi)); lo = -m; hi = m; } else { lo = Math.floor(lo); hi = Math.ceil(hi); }
  const X = v => (((v - lo) / (hi - lo)) * 100).toFixed(2);
  const body = shown.map(({ x, i, p }) => {
    const ev = side ? p.margin : p.total, mv = side ? p.line : p.totalLine, gap = side ? p.gap : p.totalGap;
    const lean = side ? SITE.abbr(gap > 0 ? x.home : x.away) : gap > 0 ? "Over" : gap < 0 ? "Under" : "Even";
    return `<button type="button" class="eg-gap-row${i === CUR ? " on" : ""}" data-gi="${i}"><span class="gm">${SITE.esc(SITE.abbr(x.away))} ${x.neutral ? "vs" : "@"} ${SITE.esc(SITE.abbr(x.home))}</span>
      <span class="eg-trk sm" aria-hidden="true">${side ? `<i class="z" style="left:${X(0)}%"></i>` : ""}<i class="rl"></i><i class="sp${Math.abs(gap) >= 3 ? " hot" : ""}" style="left:${X(Math.min(ev, mv))}%;width:${(X(Math.max(ev, mv)) - X(Math.min(ev, mv))).toFixed(2)}%"></i><i class="mk" style="left:${X(mv)}%"></i><i class="ep" style="left:${X(ev)}%"></i></span>
      <span class="gp">${Math.abs(gap).toFixed(1)}<small>${SITE.esc(lean)}</small></span></button>`;
  }).join("");
  box.innerHTML = `<h2 class="wgb-panel-h">EPA line vs the market</h2>
    <div class="wgb-seg eg-gm" role="group" aria-label="Market"><button type="button" data-gm="side" aria-pressed="${side}">Sides</button><button type="button" data-gm="total" aria-pressed="${!side}">Totals</button></div>
    <p class="eg-note eg-lede">Biggest gaps first. A big gap is not a bet: more often the market knows something the ratings can't see, like an injury or the weather. Tap a game to open it above.</p>
    <div class="eg-legend"><span><i class="eg-k-mk"></i>Market</span><span><i class="eg-k-ep"></i>EPA line</span></div>
    ${rows.length ? `<div class="eg-gap-list">${body}</div>
    <div class="eg-gap-axis"><span>${side ? "Away by " + -lo : lo}</span>${side ? "<span>Even</span>" : ""}<span>${side ? "Home by " + hi : hi}</span></div>` : `<p class="eg-note">No market lines yet this week.</p>`}
    ${rows.length > lim ? `<button type="button" class="eg-gap-all wgb-btn">${EG_EPA.all ? "Show the biggest " + lim : "Show all " + rows.length + " games"}</button>` : ""}
    <div class="eg-folds"><button type="button" class="eg-fold" aria-expanded="${!document.getElementById("epaBoard").closest("section").classList.contains("eg-shut")}" data-fold="board"><span>The table, with every number</span><small>EPA line, market and both gaps for every game</small></button></div>`;
}
function egEpaMap() {
  const el = document.getElementById("eg-scat");
  if (!el || !EG_EPA) return;
  const T = EPA.teams, keys = Object.keys(T), many = keys.length > 40;
  const W = Math.max(300, el.clientWidth || 640), phone = W < 600, H = phone ? 400 : 480;
  const pL = 46, pR = 14, pT = 14, pB = 40;
  const xs = keys.map(k => T[k].off.adj), ys = keys.map(k => T[k].def.adj);
  const pad = (a, b) => [a - (b - a) * 0.06, b + (b - a) * 0.06];
  const [x0, x1] = pad(Math.min(...xs), Math.max(...xs)), [y0, y1] = pad(Math.min(...ys), Math.max(...ys));
  const X = v => pL + ((v - x0) / (x1 - x0)) * (W - pL - pR);
  const Y = v => pT + ((v - y0) / (y1 - y0)) * (H - pT - pB);   // lower EPA allowed is better, so it sits higher
  const lg = EPA.league.epa, x = GAMES[CUR], pick = new Set([x.away, x.home]);
  const ticks = (a, b) => { const st = (b - a) > 0.3 ? 0.1 : 0.05, out = []; for (let v = Math.ceil(a / st) * st; v <= b + 1e-9; v += st) out.push(+v.toFixed(2)); return out; };
  let s = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Every team by offense and defense EPA per play">`;
  s += `<rect x="${X(lg)}" y="${pT}" width="${Math.max(0, W - pR - X(lg))}" height="${Math.max(0, Y(lg) - pT)}" fill="rgba(129,243,147,.07)"/>`;
  ticks(x0, x1).forEach(v => { s += `<line x1="${X(v)}" x2="${X(v)}" y1="${pT}" y2="${H - pB}" stroke="#1a2340"/><text x="${X(v)}" y="${H - pB + 16}" fill="#9ba3b8" font-size="11" text-anchor="middle">${sg(v, 2)}</text>`; });
  ticks(y0, y1).forEach(v => { s += `<line x1="${pL}" x2="${W - pR}" y1="${Y(v)}" y2="${Y(v)}" stroke="#1a2340"/><text x="${pL - 7}" y="${Y(v) + 4}" fill="#9ba3b8" font-size="11" text-anchor="end">${sg(v, 2)}</text>`; });
  s += `<line x1="${X(lg)}" x2="${X(lg)}" y1="${pT}" y2="${H - pB}" stroke="#3a4569" stroke-dasharray="4 4"/><line x1="${pL}" x2="${W - pR}" y1="${Y(lg)}" y2="${Y(lg)}" stroke="#3a4569" stroke-dasharray="4 4"/>`;
  s += `<text x="${W - pR - 6}" y="${pT + 16}" fill="#81f393" font-size="12" font-weight="700" text-anchor="end">Good both ways</text>`;
  s += `<text x="${pL + 6}" y="${H - pB - 8}" fill="#ff8a8a" font-size="12" font-weight="700">Struggling both ways</text>`;
  s += `<text x="${(pL + W - pR) / 2}" y="${H - 6}" fill="#9ba3b8" font-size="11.5" text-anchor="middle">Offense, adjusted EPA per play →</text>`;
  s += `<text transform="translate(12 ${(pT + H - pB) / 2}) rotate(-90)" fill="#9ba3b8" font-size="11.5" text-anchor="middle">Defense, better ↑</text>`;
  const bw = phone ? 28 : 34, bh = phone ? 17 : 20;
  const order = keys.slice().sort((a, b) => (pick.has(a) ? 1 : 0) - (pick.has(b) ? 1 : 0));   // the picked game's teams on top
  order.forEach(k => {
    const v = SITE.vars(k), fill = egVarOf(v, "tc") || "#3a4569", on = egVarOf(v, "tc-on2") || "#fff", cx = X(T[k].off.adj), cy = Y(T[k].def.adj), hi = pick.has(k);
    const label = SITE.esc(SITE.abbr(k)), tip = `<title>${SITE.esc(SITE.name(k))}: offense ${sg(T[k].off.adj, 3)}, defense ${sg(T[k].def.adj, 3)}</title>`;
    if (many && !hi) { s += `<circle cx="${cx}" cy="${cy}" r="4.5" fill="${fill}" stroke="#0a0f1e" stroke-width="1">${tip}</circle>`; return; }
    const w = Math.max(bw, label.length * 7 + 10);
    s += `<g>${tip}<rect x="${cx - w / 2}" y="${cy - bh / 2}" width="${w}" height="${bh}" rx="5" fill="${fill}" stroke="${hi ? "#81f393" : "#0a0f1e"}" stroke-width="${hi ? 2.5 : 1.5}"/><text x="${cx}" y="${cy + (phone ? 4 : 4.5)}" text-anchor="middle" font-size="${phone ? 10 : 11.5}" font-weight="700" fill="${on}">${label}</text></g>`;
  });
  el.innerHTML = s + "</svg>" + (many ? `<p class="eg-note">Each dot is a team; the two teams in the game above are labelled.</p>` : "");
}

/* ================= Weekly edges (the page's gameBoard and propBoards hand over their rows) ================= */
// Game cards and player cards on screen; the page's tables stay as they are (and print), folded on screen.
function egEdgesSetup() {
  if (document.getElementById("eg-board")) return;
  document.body.classList.add("eg-on");
  const gb = document.getElementById("gameBoard"), pb = document.getElementById("propBoards");
  const keyOf = el => { let p = el.nextElementSibling; while (p && !p.classList.contains("edge-key")) p = p.nextElementSibling; return p; };
  const jump = document.createElement("nav");
  jump.className = "wgb-jump eg-jump no-print";
  jump.setAttribute("aria-label", "Jump to");
  jump.innerHTML = `<a href="#eg-board">Game board</a><a href="#eg-props">Prop matchups</a>`;
  document.getElementById("pageControls").after(jump);
  jump.addEventListener("click", e => {
    const a = e.target.closest("a"); if (!a) return;
    e.preventDefault();
    const el = document.getElementById(a.getAttribute("href").slice(1));
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
    jump.querySelectorAll("a").forEach(x => x.toggleAttribute("aria-current", x === a));
  });
  const b = document.createElement("section");
  b.id = "eg-board"; b.className = "eg-sec no-print"; b.hidden = true;
  b.innerHTML = `<div class="eg-gb" id="eg-gb"></div><div class="eg-folds"><button type="button" class="eg-fold" aria-expanded="false" data-efold="board"><span>The game board as a table</span><small>Every column, with the notes on how each number is worked out</small></button></div>`;
  gb.before(b);
  const p = document.createElement("section");
  p.id = "eg-props"; p.className = "eg-sec no-print"; p.hidden = true;
  p.innerHTML = `<div id="eg-pc"></div><div class="eg-folds"><button type="button" class="eg-fold" aria-expanded="false" data-efold="props"><span>The full prop tables</span><small>Every position, with how Board, Opp allows and the line are worked out</small></button></div>`;
  const pIntro = pb.previousElementSibling && pb.previousElementSibling.classList.contains("edge-key") ? pb.previousElementSibling : null;
  (pIntro || pb).before(p);
  const folds = { board: [gb, keyOf(gb)], props: [pb, pIntro] };
  document.addEventListener("click", e => {
    const t = e.target.closest("[data-efold]"); if (!t) return;
    const open = t.getAttribute("aria-expanded") !== "true";
    t.setAttribute("aria-expanded", open);
    folds[t.dataset.efold].forEach(el => el && el.classList.toggle("eg-shut", !open));
    if (open) folds[t.dataset.efold][0].scrollIntoView({ behavior: "smooth", block: "start" });
  });
  EG_EDGES.folds = folds;
  p.addEventListener("click", e => { const t = e.target.closest("[data-pk]"); if (t) { EG_EDGES.pk = +t.dataset.pk; egEdgeProps(EG_EDGES.props); } });
}
const EG_EDGES = { pk: 0, props: null, folds: null };
function egEdgeShut(which, on) {
  const btn = document.querySelector(`[data-efold="${which}"]`);
  if (btn && btn.getAttribute("aria-expanded") === "true") return;   // the reader opened it
  (EG_EDGES.folds[which] || []).forEach(el => el && el.classList.toggle("eg-shut", on));
}
function egEdgeBoard(games) {
  if (!EDGE) return;
  egEdgesSetup();
  const box = document.getElementById("eg-board");
  box.hidden = !games.length;
  egEdgeShut("board", !!games.length);
  let html = "", day = null;
  games.forEach(g => {
    if (g.day !== day) { day = g.day; html += `<div class="eg-day">${escapeHtml(day)}</div>`; }
    const team = s => `<div class="eg-team" style="${teamVars(s.ck)}">${egChip(s.abbr, "", s.ck)}<span class="eg-tn"><b>${s.rank ? `<span class="eg-ap">${s.rank}</span> ` : ""}${escapeHtml(s.name)}</b><small>${escapeHtml(s.rec || "")}</small></span><span class="eg-pts">${s.pts == null ? "—" : s.pts}</span></div>`;
    const pw = g.pace ? Math.min(50, (Math.abs(g.pace.d) / 9) * 50).toFixed(1) : 0;
    const pd = g.pace ? Math.round(g.pace.d * 10) / 10 : 0;
    html += `<a class="eg-card eg-gcard" href="${g.url}">
      <div class="eg-top"><b>${escapeHtml(g.when)}</b><span>Implied points</span></div>
      ${team(g.away)}${team(g.home)}
      <div class="eg-cells">
        <div><small>Spread</small><b>${escapeHtml(g.spread)}</b></div>
        <div><small>O/U</small><b>${g.total == null ? "—" : g.total}</b></div>
        <div><small>EPA edge</small><b>${g.epa ? `${escapeHtml(g.epa.abbr)} <em class="${g.epa.gap >= 0.1 ? "eg-pos" : "eg-dim"}">+${g.epa.gap.toFixed(2)}</em>` : "—"}</b></div>
        <div><small>Pace</small>${g.pace ? `<b>${g.pace.v.toFixed(1)} <em class="${pd > 0 ? "eg-pos" : pd < 0 ? "eg-neg" : "eg-dim"}">${egSigned(pd)}</em></b><span class="eg-pace"><i style="${g.pace.d >= 0 ? "left" : "right"}:50%;width:${pw}%;background:${g.pace.d >= 0 ? "#81f393" : "#ff6b6b"}"></i><b></b></span>` : "<b>—</b>"}</div>
      </div>
      <div class="eg-gfoot">${g.move ? `<span class="eg-tag eg-warn">↕ ${escapeHtml(g.move)}</span>` : ""}${g.away.pr != null ? `<span class="eg-tag">${escapeHtml(g.prLabel)} ${escapeHtml(g.away.abbr)} ${escapeHtml(g.away.pr)} · ${escapeHtml(g.home.abbr)} ${escapeHtml(g.home.pr)}</span>` : ""}${g.ref ? `<span class="eg-tag">Ref ${escapeHtml(g.ref)}</span>` : ""}</div>
    </a>`;
  });
  document.getElementById("eg-gb").innerHTML = html;
}
function egEdgeProps(boards, priced) {
  if (!EDGE) return;
  egEdgesSetup();
  if (priced != null) EG_EDGES.priced = priced;
  EG_EDGES.props = boards;
  const list = boards.filter(b => b.rows.length), box = document.getElementById("eg-props");
  box.hidden = !list.length;
  egEdgeShut("props", !!list.length);
  if (!list.length) return;
  if (EG_EDGES.pk >= list.length) EG_EDGES.pk = 0;
  const B = list[EG_EDGES.pk];
  const card = r => {
    const vsA = r.proj - r.avg, vsL = r.line == null ? null : r.proj - r.line;
    const vals = [r.avg, r.proj].concat(r.line == null ? [] : [r.line]);
    let lo = Math.min(...vals), hi = Math.max(...vals);
    const pad = Math.max(6, (hi - lo) * 0.25); lo = Math.max(0, lo - pad); hi += pad;
    const X = v => (((v - lo) / (hi - lo)) * 100);
    const under = vsL != null && vsL < 0;
    let la = X(r.avg), ll = r.line == null ? null : X(r.line);
    if (ll != null && Math.abs(la - ll) < 22) { if (la < ll) { la -= 9; ll += 9; } else { la += 9; ll -= 9; } }
    const cl = v => Math.max(8, Math.min(92, v)).toFixed(1);
    const sh = r.share ? `${r.share.s.toFixed(1)}% of ${r.shareKind}${r.share.l3 != null && Math.abs(r.share.l3 - r.share.s) >= 2 ? ` <span class="${r.share.l3 > r.share.s ? "eg-pos" : "eg-neg"}">${r.share.l3 > r.share.s ? "↑" : "↓"}${r.share.l3.toFixed(1)} last 3</span>` : ""}` : "";
    return `<article class="eg-pc" style="${teamVars(r.team.ck)}">
      <div class="eg-pc-top">${egChip(r.team.abbr, "", r.team.ck)}<span class="eg-pc-who"><b><button type="button" class="plink" data-log="${escapeHtml(r.log)}" data-kind="${r.kind}" data-pos="${escapeHtml(r.pos)}" data-name="${escapeHtml(r.name)}">${escapeHtml(r.name)}</button>${r.inj || ""}</b>
        <small>${escapeHtml(r.team.abbr)} ${r.at ? "@" : "vs"} ${escapeHtml(r.opp.abbr)}${r.proj >= 1.5 * r.avg ? ` · <span class="eg-tag eg-good">New role</span>` : ""}</small></span>
        <span class="eg-pc-big"><b>${r.proj.toFixed(1)}</b><small>Board</small></span></div>
      <div class="eg-pc-mid"><div class="eg-opp">${egChip(r.opp.abbr, "sm", r.opp.ck)}<span>${escapeHtml(r.opp.abbr)} allows <b>${r.allowed == null ? "—" : r.allowed}</b> ${escapeHtml(B.what)}</span>${r.rank == null ? "" : egRankOf(r.rank, B.n, true)}</div>
        <div class="eg-nl" aria-hidden="true"><i class="rl"></i><i class="sp${vsA < 0 ? " neg" : ""}" style="left:${X(Math.min(r.avg, r.proj)).toFixed(1)}%;width:${Math.abs(X(r.proj) - X(r.avg)).toFixed(1)}%"></i>
          <i class="avg" style="left:${X(r.avg).toFixed(1)}%"></i>${r.line == null ? "" : `<i class="ln" style="left:${X(r.line).toFixed(1)}%"></i>`}<i class="bd${under ? " under" : ""}" style="left:${X(r.proj).toFixed(1)}%"></i>
          <span class="lab hi${under ? " under" : ""}" style="left:${cl(X(r.proj))}%">${r.proj.toFixed(1)}</span><span class="lab" style="left:${cl(la)}%">Avg ${r.avg}</span>${ll == null ? "" : `<span class="lab ln" style="left:${cl(ll)}%">Line ${r.line}</span>`}</div></div>
      <div class="eg-pc-foot"><span class="eg-tag ${vsA >= 0 ? "eg-good" : "eg-bad"}">${egSigned(vsA)} vs avg</span>${EG_EDGES.priced ? (vsL == null ? `<span class="eg-tag">No line yet</span>` : `<span class="eg-tag ${vsL >= 0 ? "eg-good" : "eg-bad"}">${egSigned(vsL)} vs line</span>`) : ""}${sh ? `<span class="eg-sh">${sh}</span>` : ""}</div>
    </article>`;
  };
  document.getElementById("eg-pc").innerHTML = `<div class="wgb-seg eg-pk" role="group" aria-label="Market">${list.map((b, i) => `<button type="button" data-pk="${i}" aria-pressed="${i === EG_EDGES.pk}">${escapeHtml(b.title)}</button>`).join("")}</div>
    <div class="eg-key"><span><i class="eg-k-avg"></i>Season average</span>${EG_EDGES.priced ? `<span><i class="eg-k-ln"></i>Books' line</span>` : ""}<span><i class="eg-k-ep"></i>Board projection</span><span>${egRankOf(B.n, B.n, true)} Defense rank on the matchup: green is a soft spot</span></div>
    <div class="eg-pcs">${B.rows.map(card).join("")}</div>`;
}
