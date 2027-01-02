// Game breakdown: the plain-English read of one matchup, built in the browser from data the page
// already loads (data.json, epa.json, the value board's feed, the injury tags).
// The same file runs on the NFL and CFB sites; only the LG block below differs between them.
// Panels: the game in plain English, ratings line vs the market, where the game is decided,
// luck check, recent form, schedule spot, season series, model and injuries.
// Screen only: the section is `no-print`, so printed matchups, packets and PDFs are unchanged.
const LG = {
  name: "CFB",
  pool: "FBS",
  marginSD: 16,        // spread of final margins around the closing line, in points
  pyExp: 2.37,         // Pythagorean exponent for football
  close: 8,            // a one-score game: decided by this many points or fewer
  luckWins: 1.5,       // flag a record this many wins off its scoring margin
  gapPts: 3,           // ratings and market "agree" inside this many points
  formPts: 10,         // flag a last-3 run this far from the season's game rating
  shortRest: 5,        // days off that count as a short week
  hfa: 2.5,            // home field, used only when epa.json has not loaded
  team: (g, side) => (g[side] && g[side].key ? DATA.teams[g[side].key] || null : null),
  key: t => t.team,                                   // the team-color key
  games: t => (DATA.teamGames && DATA.teamGames[t.team]) || [],
  qb: (g, side) => (g[side] && g[side].qb) || null,
  rest: () => null,                                   // the college data has no days-off field
  week: g => g.week,
  boardUrl: (g, bg) => boardGameUrl(bg),
};

/* ---------------- small helpers ---------------- */

const BK_OUT = typeof INJ_OUT !== "undefined" ? INJ_OUT : ["O", "IR", "PUP", "SUSP"];
function bkCdf(z) {
  // Abramowitz-Stegun 7.1.26
  const t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-z * z / 2);
  return z >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}
const bkWin = homeMargin => bkCdf(homeMargin / LG.marginSD);
const bkPct = p => Math.round(p * 100) + "%";
const bkNum = v => typeof v === "number" && isFinite(v);
function bkMean(v) { return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; }
function bkSd(v) { const m = bkMean(v); return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, v.length - 1)) || 1; }
function bkLg(get) { return Object.values(DATA.teams).map(t => { try { return get(t); } catch (e) { return null; } }).filter(bkNum); }
function bkSgn(v, d) { const a = Math.abs(v).toFixed(d == null ? 1 : d); return (+a === 0 ? "" : v > 0 ? "+" : MINUS) + a; }
function bkPts(v) { const a = Math.abs(v).toFixed(1); return `${a} point${a === "1.0" ? "" : "s"}`; }
function bkName(t) { return `<b class="tc" style="${teamVars(LG.key(t))}">${escapeHtml(t.abbr)}</b>`; }
function bkSlab(t) { return `<span class="pace-team">${slabHtml(t.abbr, LG.key(t))}</span>`; }
function bkFav(homeMargin, a, h) {
  if (Math.abs(homeMargin) < 0.05) return "Pick'em";
  return `${(homeMargin > 0 ? h : a).abbr} ${MINUS}${Math.abs(homeMargin).toFixed(1)}`;
}
const bkNorm = n => String(n || "").toLowerCase().replace(/\b(jr|sr|ii|iii|iv|v)\b\.?/g, "").replace(/[^a-z]/g, "");
let BK_ABBR = null;
function bkByAbbr(abbr) {
  if (!BK_ABBR) { BK_ABBR = {}; for (const t of Object.values(DATA.teams)) BK_ABBR[t.abbr] = t; }
  return BK_ABBR[abbr] || null;
}
// One finished game from a team's list: its own points, the opponent's, and where it was played.
function bkGames(t, beforeWeek) {
  return LG.games(t).map(e => {
    const m = /^([WLT])\s+(\d+)-(\d+)/.exec(e.res || "");
    if (!m) return null;
    const hi = Math.max(+m[2], +m[3]), lo = Math.min(+m[2], +m[3]);
    const pts = m[1] === "L" ? lo : hi, opp = m[1] === "L" ? hi : lo;
    return { w: e.w, opp: e.opp, at: !!e.at, n: !!e.n, pts, oppPts: opp, margin: pts - opp };
  }).filter(e => e && (beforeWeek == null || e.w < beforeWeek));
}

/* ---------------- the EPA ratings (data/epa.json, the EPA page's file) ---------------- */

let BK_EPA = null;
async function bkLoadEpa() {
  try {
    const r = await fetch("data/epa.json", { cache: "no-cache" });
    const e = r.ok ? await r.json() : null;
    if (e && e.season === DATA.season && e.teams && e.model && e.league) BK_EPA = e;
  } catch (e) { /* the ratings rows are left out */ }
  return BK_EPA;
}
const bkHfa = g => (g.neutral ? 0 : BK_EPA ? BK_EPA.model.hfa : LG.hfa);

/* ---------------- the numbers ---------------- */

// Ratings line: the EPA page's projection (project() in epa.js, _project() in scripts/epa_ratings.py).
function bkRatings(g, a, h) {
  if (!BK_EPA) return null;
  const A = BK_EPA.teams[a.team], H = BK_EPA.teams[h.team], M = BK_EPA.model, lg = BK_EPA.league;
  if (!A || !H) return null;
  const pace = (H.ppg + A.ppg) / 2;
  const hEpa = H.o + A.d, aEpa = A.o + H.d;
  const site = bkHfa(g);
  const homeMargin = site + M.kMargin * (hEpa - aEpa) * pace;
  const total = 2 * lg.pts + M.kTotal * (hEpa + aEpa) * pace;
  return { pace, lgPace: lg.ppg, homeMargin, neutralMargin: homeMargin - site, total, site,
    homePts: (total + homeMargin) / 2, awayPts: (total - homeMargin) / 2, to: { a: A.to, h: H.to } };
}
// Market line from the page's current spread: points the home team is favored by.
function bkMarket(g) {
  const ln = lineFor(g);
  if (!ln) return null;
  const homeMargin = ln.pick ? 0 : ln.fav === "home" ? ln.spread : ln.fav === "away" ? -ln.spread : null;
  return { homeMargin, total: ln.total == null ? null : ln.total };
}

// label, plain words, what the offense does, what the defense allows, lower-is-better for the offense, decimals
const BK_FACTORS = [
  ["Pass EPA / play", "passing efficiency", t => t.eff.off.passEpa, t => t.eff.def.passEpa, false, 2],
  ["Rush EPA / play", "rushing efficiency", t => t.eff.off.rushEpa, t => t.eff.def.rushEpa, false, 2],
  ["Success rate %", "success rate", t => t.eff.off.sr, t => t.eff.def.sr, false, 1],
  ["Explosive plays %", "explosive plays", t => t.situ.off.explosive.v, t => t.situ.def.explosive.v, false, 1],
  ["3rd down %", "third downs", t => t.situ.off.third.v, t => t.situ.def.third.v, false, 1],
  ["Red zone TD %", "red zone touchdowns", t => t.situ.off.rzTd.v, t => t.situ.def.rzTd.v, false, 1],
  ["Sack rate %", "sacks", t => t.situ.off.sackRate.v, t => t.situ.def.sackRate.v, true, 1],
  ["Havoc rate %", "negative plays (havoc)", t => t.situ.off.havoc.v, t => t.situ.def.havoc.v, true, 1],
];
// Expected number when this offense meets this defense: offense + what the defense allows − league average.
function bkFactorRows(o, d) {
  const rows = [];
  for (const [label, plain, og, dg, low, dec] of BK_FACTORS) {
    let ov, dv;
    try { ov = og(o); dv = dg(d); } catch (e) { continue; }
    const all = bkLg(og);
    if (!bkNum(ov) || !bkNum(dv) || all.length < 8) continue;
    const lg = bkMean(all), exp = ov + dv - lg;
    const edge = (low ? -1 : 1) * (exp - lg) / bkSd(all);   // in league standard deviations, + favors the offense
    rows.push({ label, plain, ov, dv, exp, lg, edge, dec, epa: dec === 2 });
  }
  return rows;
}
const bkFmt = (x, v) => (x.epa ? bkSgn(v, 2) : v.toFixed(x.dec));

// Record against the record the points suggest, one-score games, fumble recoveries.
function bkLuck(t, week) {
  const gs = bkGames(t, week);
  const pf = gs.reduce((s, e) => s + e.pts, 0), pa = gs.reduce((s, e) => s + e.oppPts, 0), n = gs.length;
  const py = n && pf + pa ? pf ** LG.pyExp / (pf ** LG.pyExp + pa ** LG.pyExp) : null;
  const w = gs.filter(e => e.margin > 0).length, l = gs.filter(e => e.margin < 0).length;
  const close = gs.filter(e => Math.abs(e.margin) <= LG.close && e.margin !== 0);
  const cw = close.filter(e => e.margin > 0).length;
  const f = t.situ && t.situ.fum && t.situ.fum.n ? t.situ.fum : null;
  const rz = (() => { try { return t.situ.off.rzTd.v; } catch (e) { return null; } })();
  const rzAll = bkLg(x => x.situ.off.rzTd.v);
  return { n, w, l, expW: py == null ? null : py * n, diff: py == null ? null : w + (n - w - l) / 2 - py * n,
    cw, cl: close.length - cw, fum: f, fumPct: f ? f.rec / f.n * 100 : null,
    rz, rzZ: bkNum(rz) && rzAll.length > 8 ? (rz - bkMean(rzAll)) / bkSd(rzAll) : null, rzLg: bkMean(rzAll) };
}

// Game rating: the margin plus the opponent's rating (SRS), with home field taken out.
function bkForm(t, week, hfa) {
  const list = bkGames(t, week).map(e => {
    const opp = bkByAbbr(e.opp);
    if (!opp || !opp.record || !bkNum(opp.record.srs)) return null;
    return { ...e, rating: e.margin + opp.record.srs + (e.n ? 0 : e.at ? hfa : -hfa) };
  }).filter(Boolean);
  const last = k => (list.length >= k + 1 ? bkMean(list.slice(-k).map(x => x.rating)) : null);
  return { list, all: bkMean(list.map(x => x.rating)), l5: last(5), l3: last(3) };
}

function bkSpot(t, g, side, week) {
  const before = bkGames(t, week);
  const last = before[before.length - 1] || null;
  const rest = LG.rest(g, side);
  const bye = !!last && (last.w < week - 1 || (bkNum(rest) && rest >= 13));
  const awayNow = side === "away";
  let run = 0;
  if (!g.neutral) { for (let i = before.length - 1; i >= 0 && !before[i].n && before[i].at === awayNow; i--) run++; run += 1; }
  return { rest: bkNum(rest) ? rest : null, bye, short: bkNum(rest) && rest <= LG.shortRest, run, kind: g.neutral ? null : awayNow ? "road" : "home", last };
}

// The quarterback: the listed starter against the passer behind most of the team's yards.
function bkQb(g, t, side) {
  let starter = null;
  try { starter = LG.qb(g, side) || null; } catch (e) { starter = null; }
  const rows = (t.passing || []).filter(r => !r.from).map(r => ({ r, yds: (r.ydsG || 0) * (((DATA.gameLogs || {})[r.log] || []).length || 1) }));
  const tot = rows.reduce((s, x) => s + x.yds, 0);
  const lead = rows.slice().sort((x, y) => y.yds - x.yds)[0] || null;
  const same = (x, y) => { const a = bkNorm(x), b = bkNorm(y); return !!a && !!b && (a === b || a.endsWith(b) || b.endsWith(a)); };
  const changed = !!starter && !!lead && tot > 0 && lead.yds / tot >= 0.5 && !same(starter, lead.r.player);
  const inj = lead && lead.r.inj && lead.r.inj.s ? lead.r.inj : null;
  return { starter, lead: lead ? lead.r.player : null, share: lead && tot ? lead.yds / tot : null, changed, inj };
}
function bkInjLabel(inj) {
  if (!inj) return "";
  const lab = (typeof INJ_LABEL !== "undefined" && INJ_LABEL[inj.s]) || inj.s;
  const note = String(inj.note || "").split("\u00b7")[0].trim().toLowerCase();
  return `${String(lab).toLowerCase()}${note && note !== String(lab).toLowerCase() ? ", " + note : ""}`;
}
function bkOut(t) {
  const seen = new Set(), out = [];
  for (const tab of ["passing", "rushing", "receiving"]) for (const r of t[tab] || []) {
    if (!r.inj || !BK_OUT.includes(r.inj.s) || seen.has(r.player)) continue;
    seen.add(r.player); out.push(r.player);
  }
  return out;
}

/* ---------------- render ---------------- */

function bkPanel(key, title, sum, body, cls) {
  return `<details class="bk-panel${cls ? " " + cls : ""}" data-bk="${key}" open>
    <summary><h4>${title}</h4><span class="bk-sum">${sum || ""}</span></summary>
    ${body}
  </details>`;
}
const bkFlag = (text, kind) => `<span class="bk-flag${kind ? " " + kind : ""}">${text}</span>`;

function bkQuick(c) {
  const { g, a, h, r, m, qb } = c, bits = [];
  for (const [t, q] of [[a, qb.a], [h, qb.h]]) {
    if (!q.changed) continue;
    bits.push(`${bkFlag("Quarterback change", "neg")} ${bkName(t)} lists ${escapeHtml(q.starter)} to start. ${escapeHtml(q.lead)}${q.inj ? ` (${escapeHtml(bkInjLabel(q.inj))})` : ""} has ${Math.round(q.share * 100)}% of the team's passing yards this season, so read every ${escapeHtml(t.abbr)} offense number below with that in mind.`);
  }
  const anyQb = qb.a.changed || qb.h.changed;
  if (r) {
    const better = r.neutralMargin >= 0 ? h : a, worse = better === h ? a : h;
    bits.push(`On a neutral field the season ratings make ${bkName(better)} about <b>${bkPts(r.neutralMargin)}</b> better than ${bkName(worse)}${g.neutral ? `, and this game is at a neutral site: the ratings line is <b>${escapeHtml(bkFav(r.homeMargin, a, h))}</b>` : `; with home field (${r.site}) the ratings line is <b>${escapeHtml(bkFav(r.homeMargin, a, h))}</b>`}.`);
    if (m && m.homeMargin != null) {
      const gap = r.homeMargin - m.homeMargin, mk = escapeHtml(bkFav(m.homeMargin, a, h));
      if (Math.abs(gap) < LG.gapPts) bits.push(`The market (<b>${mk}</b>) agrees with the ratings within ${bkPts(gap)}.`);
      else bits.push(`The market has <b>${mk}</b>, so the ratings like ${bkName(gap > 0 ? h : a)} <b>${bkPts(gap)}</b> more than the market does. ${anyQb ? "The quarterback change is the likely reason, so this gap is not value." : "A gap that size usually means the market knows something the season numbers don't: an injury, a quarterback, a team that has changed. Find the reason before treating it as value."}`);
    }
    const paceWord = r.pace > r.lgPace + 1.5 ? "a faster game than usual" : r.pace < r.lgPace - 1.5 ? "a slower game than usual" : "an average pace";
    bits.push(`Expect ${paceWord}: about <b>${r.pace.toFixed(0)} plays</b> each (${LG.pool} average ${r.lgPace}). The ratings total is <b>${r.total.toFixed(1)}</b>${m && m.total != null ? ` against a market total of ${m.total}` : ""}.`);
  }
  for (const [o, d, rows] of [[a, h, c.fa], [h, a, c.fh]]) {
    const top = rows.slice().sort((x, y) => Math.abs(y.edge) - Math.abs(x.edge))[0];
    if (top && Math.abs(top.edge) >= 1) bits.push(`Biggest edge when ${bkName(o)} has the ball: <b>${escapeHtml(top.plain)}</b>, which favors the ${top.edge > 0 ? `${bkName(o)} offense` : `${bkName(d)} defense`} (expected ${bkFmt(top, top.exp)} against a ${LG.pool} average of ${bkFmt(top, top.lg)}).`);
  }
  const sa = c.sa, sh = c.sh;
  for (const [t, s] of [[a, sa], [h, sh]]) {
    if (s.short) bits.push(`${bkName(t)} are on a short week (${s.rest} days off).`);
    else if (s.bye) bits.push(`${bkName(t)} are coming off a bye${s.rest != null ? ` (${s.rest} days off)` : ""}.`);
  }
  for (const [t, L] of [[a, c.la], [h, c.lh]]) {
    if (L.diff != null && Math.abs(L.diff) >= LG.luckWins) bits.push(`The ${bkName(t)} record is about <b>${Math.abs(L.diff).toFixed(1)} wins ${L.diff > 0 ? "better" : "worse"}</b> than its scoring margin suggests (${L.cw}-${L.cl} in one-score games). Records like that tend to drift back toward the margin.`);
  }
  for (const [t, f] of [[a, c.ra], [h, c.rh]]) {
    if (f.l3 != null && f.all != null && Math.abs(f.l3 - f.all) >= LG.formPts) bits.push(`${bkName(t)} have played <b>${bkPts(f.l3 - f.all)} ${f.l3 > f.all ? "better" : "worse"}</b> over their last 3 games than their season average, adjusted for opponents. Three games is a small sample; check whether something real changed.`);
  }
  const few = Math.min(c.la.n, c.lh.n);
  if (few < 4) bits.push(`Early season: only ${few} game${few === 1 ? "" : "s"} played, so every number here can still move a lot.`);
  if (!bits.length) bits.push("Nothing stands out: the ratings, the market and the season numbers all tell about the same story.");
  return bkPanel("quick", "The game in plain English", "", `<ul class="bk-list">${bits.map(b => `<li>${b}</li>`).join("")}</ul>`, "bk-quick");
}

function bkLine(c) {
  const { g, a, h, r, m } = c;
  const row = (label, away, home, note) => `<tr><td class="lbl">${label}</td><td class="num">${away}</td><td class="num">${home}</td><td class="bk-note">${note || ""}</td></tr>`;
  const it = typeof impliedTotals === "function" ? impliedTotals(g) : null;
  const mWin = m && m.homeMargin != null ? bkWin(m.homeMargin) : null;
  const ml = p => (p >= 0.5 ? MINUS + Math.round(100 * p / (1 - p)) : "+" + Math.round(100 * (1 - p) / p));
  const bg = c.bg;
  const rows = [
    r ? row("Ratings score", r.awayPts.toFixed(1), r.homePts.toFixed(1), `${r.pace.toFixed(0)} plays each`) : "",
    it && bkNum(+it.away) && bkNum(+it.home) ? row("Market implied score", (+it.away).toFixed(1), (+it.home).toFixed(1), m && m.total != null ? `total ${m.total}` : "") : "",
    r ? row("Win chance, ratings", bkPct(1 - bkWin(r.homeMargin)), bkPct(bkWin(r.homeMargin)), "") : "",
    mWin != null ? row("Win chance, market spread", bkPct(1 - mWin), bkPct(mWin), `fair moneyline ${escapeHtml(mWin >= 0.5 ? h.abbr : a.abbr)} ${ml(Math.max(mWin, 1 - mWin))}`) : "",
    bg && bg.margin != null ? `<tr><td class="lbl">Value board model</td><td class="num" colspan="2"><b>${escapeHtml(bkFav(bg.margin, a, h))}</b>${bg.total != null ? `, total ${bg.total.toFixed(1)}` : ""}</td><td class="bk-note">counts quarterbacks and injuries</td></tr>` : "",
  ].join("");
  if (!rows) return "";
  const sum = r ? `${escapeHtml(bkFav(r.homeMargin, a, h))} by the ratings` : "";
  return bkPanel("line", "Ratings line vs the market", sum, `
    <div class="pace-scroll"><table class="bk-table">
      <thead><tr><th></th><th class="num">${escapeHtml(a.abbr)}</th><th class="num">${escapeHtml(h.abbr)}</th><th></th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div>
    <p class="bet-note">The ratings score plays each offense against the other defense (opponent-adjusted EPA per play, the same ratings as the <a href="epa.html">EPA page</a>) at the pace both teams usually play, then adds home field. Win chance turns a spread into a probability: final margins land within about ${LG.marginSD} points of the closing spread two times in three. Closing lines are the best public forecast there is; this site's ratings and model have not beaten them, so treat a gap as a question, not a bet.</p>`);
}

function bkFactors(c) {
  const { a, h } = c;
  const side = (o, d, rows, note) => `<div class="bk-sub">
      <h5>${bkName(o)} offense vs ${bkName(d)} defense${note ? " " + note : ""}</h5>
      <div class="pace-scroll"><table class="bk-table bk-factors">
        <thead><tr><th>Factor</th><th class="num">${escapeHtml(o.abbr)}</th><th class="num">${escapeHtml(d.abbr)} allows</th><th class="num">Expected</th><th class="num bk-avg">Avg</th><th>Edge</th></tr></thead>
        <tbody>${rows.map(x => {
          const fav = Math.abs(x.edge) < 0.25 ? `<span class="even">Even</span>` : x.edge > 0 ? bkName(o) : bkName(d);
          return `<tr><td>${x.label}</td><td class="num">${bkFmt(x, x.ov)}</td><td class="num">${bkFmt(x, x.dv)}</td><td class="num${Math.abs(x.edge) >= 1 ? " bk-strong" : ""}">${bkFmt(x, x.exp)}</td><td class="num bk-avg">${bkFmt(x, x.lg)}</td><td>${fav}</td></tr>`;
        }).join("")}</tbody>
      </table></div>
    </div>`;
  if (!c.fa.length && !c.fh.length) return "";
  const count = t => [[a, h, c.fa], [h, a, c.fh]].reduce((s, [o, d, rows]) => s + rows.filter(x => Math.abs(x.edge) >= 0.25 && (x.edge > 0 ? o : d) === t).length, 0);
  const qn = q => (q.changed ? bkFlag(`with ${escapeHtml(q.lead)}`, "neg") : "");
  return bkPanel("factors", "Where the game is decided", `${count(a)} edges ${escapeHtml(a.abbr)} · ${count(h)} ${escapeHtml(h.abbr)}`, `
    <p class="bk-lead">"Expected" is what to expect when this offense meets this defense: the offense's number plus what the defense allows, minus the ${LG.pool} average. Bold is a full standard deviation from average.</p>
    <div class="bk-two">${side(a, h, c.fa, qn(c.qb.a))}${side(h, a, c.fh, qn(c.qb.h))}</div>
    <p class="bet-note">Efficiency (EPA per play and success rate) carries over from week to week better than anything else here. Third down and red zone rates swing a lot on a few plays, so a team far from average on those usually moves back toward it.</p>`, "bk-wide");
}

function bkLuckPanel(c) {
  const { a, h, r } = c;
  const hasFum = !!(c.la.fum || c.lh.fum);
  const row = (t, L, to) => {
    const rec = L.diff == null ? "" : L.diff >= LG.luckWins ? bkFlag("lucky", "neg") : L.diff <= -LG.luckWins ? bkFlag("unlucky", "pos") : "";
    const tf = !bkNum(to) ? "" : to >= 5 ? bkFlag("likely to cool", "neg") : to <= -5 ? bkFlag("likely to improve", "pos") : "";
    const ff = !L.fum || L.fum.n < 10 ? "" : L.fumPct >= 60 ? bkFlag("lucky", "neg") : L.fumPct <= 40 ? bkFlag("unlucky", "pos") : "";
    const rf = L.rzZ == null ? "" : L.rzZ >= 1.5 ? bkFlag("hot", "neg") : L.rzZ <= -1.5 ? bkFlag("cold", "pos") : "";
    const ties = L.n - L.w - L.l;
    return `<tr>
      <td>${bkSlab(t)}</td>
      <td class="num" data-label="W-L">${L.w}-${L.l}${ties ? "-" + ties : ""}</td>
      <td class="num" data-label="Expected W-L">${L.expW != null ? `${L.expW.toFixed(1)}-${(L.n - L.expW).toFixed(1)}` : "—"} ${rec}</td>
      <td class="num" data-label="One-score games">${L.cw}-${L.cl}</td>
      ${r ? `<td class="num" data-label="Turnover margin">${bkNum(to) ? bkSgn(to, 0) : "—"} ${tf}</td>` : ""}
      ${hasFum ? `<td class="num" data-label="Fumbles recovered">${L.fum ? `${L.fumPct.toFixed(0)}% <span class="th-note">${L.fum.rec} of ${L.fum.n}</span>` : "—"} ${ff}</td>` : ""}
      <td class="num" data-label="Red zone TD %">${bkNum(L.rz) ? L.rz.toFixed(1) : "—"} ${rf}</td>
    </tr>`;
  };
  const flags = [[a, c.la], [h, c.lh]].filter(([, L]) => L.diff != null && Math.abs(L.diff) >= LG.luckWins).map(([t, L]) => bkFlag(`${escapeHtml(t.abbr)} ${L.diff > 0 ? "lucky" : "unlucky"}`, L.diff > 0 ? "neg" : "pos")).join(" ");
  return bkPanel("luck", "Luck check", flags || "No flags", `
    <div class="pace-scroll"><table class="bk-table bk-cards">
      <thead><tr><th>Team</th><th class="num">W-L</th><th class="num">Expected W-L</th><th class="num">One-score games</th>${r ? `<th class="num">Turnover margin</th>` : ""}${hasFum ? `<th class="num">Fumbles recovered</th>` : ""}<th class="num">Red zone TD %</th></tr></thead>
      <tbody>${row(a, c.la, r ? r.to.a : null)}${row(h, c.lh, r ? r.to.h : null)}</tbody>
    </table></div>
    <p class="bet-note"><b>Expected W-L</b> is the record a team "should" have from its points scored and allowed (the Pythagorean formula, exponent ${LG.pyExp}). One-score games are decided by ${LG.close} points or fewer.${hasFum ? ` <b>Fumbles recovered</b> is the share of every fumble in the team's games, by either side, that it came away with (run and pass plays); across the ${LG.pool} that is 50%, and which way the ball bounces is close to chance.` : ""} Close-game records, turnover margin${hasFum ? ", fumble recoveries" : ""} and red zone rates far from average tend not to last, so a flag means the record may flatter the team (red) or undersell it (green).${bkNum(c.la.rzLg) ? ` The ${LG.pool} red zone TD rate is ${c.la.rzLg.toFixed(1)}%.` : ""}</p>`, "bk-wide");
}

function bkFormPanel(c) {
  const { a, h } = c;
  const spark = (t, f) => {
    if (!f.list.length) return "";
    const n = f.list.length, bw = 16, W = n * bw, H = 46, mid = H / 2, max = Math.max(21, ...f.list.map(x => Math.abs(x.rating)));
    return `<svg class="bk-spark" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Game ratings for ${escapeHtml(t.team)}, ${n} games, oldest first">
      <line x1="0" y1="${mid}" x2="${W}" y2="${mid}" class="bk-axis"/>
      ${f.list.map((x, i) => {
        const hgt = Math.max(1, Math.abs(x.rating) / max * (mid - 2));
        return `<rect x="${i * bw + 2}" y="${(x.rating >= 0 ? mid - hgt : mid).toFixed(1)}" width="${bw - 4}" height="${hgt.toFixed(1)}" class="${x.rating >= 0 ? "bk-up" : "bk-dn"}"><title>Week ${x.w} ${x.n ? "vs" : x.at ? "@" : "vs"} ${escapeHtml(x.opp)}: margin ${bkSgn(x.margin, 0)}, game rating ${bkSgn(x.rating)}</title></rect>`;
      }).join("")}
    </svg>`;
  };
  const row = (t, f) => {
    const cls = v => (v == null || f.all == null ? "" : v - f.all >= LG.formPts / 2 ? "pos" : v - f.all <= -LG.formPts / 2 ? "neg" : "");
    return `<tr>
      <td>${bkSlab(t)}</td>
      <td class="num" data-label="Season"><b>${f.all == null ? "—" : bkSgn(f.all)}</b></td>
      <td class="num ${cls(f.l5)}" data-label="Last 5">${f.l5 == null ? "—" : bkSgn(f.l5)}</td>
      <td class="num ${cls(f.l3)}" data-label="Last 3">${f.l3 == null ? "—" : bkSgn(f.l3)}</td>
      <td class="bk-sparkcell" data-label="Every game, oldest to newest">${spark(t, f)}</td>
    </tr>`;
  };
  if (!c.ra.list.length && !c.rh.list.length) return "";
  const s = (t, f) => `${escapeHtml(t.abbr)} ${f.l3 == null ? "—" : bkSgn(f.l3)}`;
  return bkPanel("form", "Recent form, adjusted for opponents", `${s(a, c.ra)} · ${s(h, c.rh)} last 3`, `
    <div class="pace-scroll"><table class="bk-table bk-cards">
      <thead><tr><th>Team</th><th class="num">Season</th><th class="num">Last 5</th><th class="num">Last 3</th><th>Every game, oldest to newest</th></tr></thead>
      <tbody>${row(a, c.ra)}${row(h, c.rh)}</tbody>
    </table></div>
    <p class="bet-note">A <b>game rating</b> is the final margin plus the opponent's rating (SRS), with home field taken out, so beating a good team on the road counts for more than beating a bad one at home. Each bar is one game; hover for the details. Three games is a very small sample in football. Recent form matters most when something real changed, like a quarterback; otherwise the season ratings predict better.</p>`);
}

function bkSpotPanel(c) {
  const { g, a, h } = c;
  const line = (t, s) => {
    const bits = [];
    if (s.rest != null) bits.push(`${s.rest} day${s.rest === 1 ? "" : "s"} off`);
    if (s.short) bits.push(bkFlag("short week", "neg"));
    if (s.bye) bits.push(bkFlag("off a bye", "pos"));
    if (s.kind === "road") bits.push(s.run >= 2 ? `road game ${s.run} in a row` : "road game");
    if (s.kind === "home") bits.push(s.run >= 2 ? `home game ${s.run} in a row` : "home game");
    if (s.last) bits.push(`last game (Week ${s.last.w}): ${s.last.margin > 0 ? "beat" : s.last.margin < 0 ? "lost to" : "tied"} ${escapeHtml(s.last.opp)}${s.last.margin ? ` by ${Math.abs(s.last.margin)}` : ""}`);
    else bits.push("first game of the season");
    return `<li>${bkSlab(t)} <span>${bits.join(" · ")}</span></li>`;
  };
  const tag = [[a, c.sa], [h, c.sh]].map(([t, s]) => (s.short ? `${escapeHtml(t.abbr)} short week` : s.bye ? `${escapeHtml(t.abbr)} off a bye` : "")).filter(Boolean).join(" · ");
  return bkPanel("spot", "Schedule spot", tag || "Normal week for both", `
    <ul class="bk-spot">${line(a, c.sa)}${line(h, c.sh)}${g.neutral ? "<li><span>Neutral site: no home field in the ratings line.</span></li>" : ""}</ul>
    <p class="bet-note">Books know the schedule too, and a bye or a short week is usually in the line already. Treat this as context for the numbers above, not as an edge by itself.</p>`);
}

function bkSeriesPanel(c) {
  const { a, h } = c;
  const prev = bkGames(a, c.week).filter(e => e.opp === h.abbr);
  const one = e => `${e.margin >= 0 ? bkName(a) : bkName(h)} won ${Math.max(e.pts, e.oppPts)}-${Math.min(e.pts, e.oppPts)}`;
  const body = prev.length
    ? `<ul class="bk-spot">${prev.map(e => `<li><span>Week ${e.w}: ${one(e)}, ${e.n ? "neutral site" : e.at ? `at ${escapeHtml(h.abbr)}` : `at ${escapeHtml(a.abbr)}`}</span></li>`).join("")}</ul>`
    : `<p class="bk-none">They haven't played each other yet this season.</p>`;
  const last = prev[prev.length - 1];
  return bkPanel("series", "Season series", last ? `${escapeHtml((last.margin >= 0 ? a : h).abbr)} won ${Math.max(last.pts, last.oppPts)}-${Math.min(last.pts, last.oppPts)}` : "First meeting", `
    ${body}
    <p class="bet-note">One earlier meeting says less than the full season of ratings. A lopsided one can still show a matchup problem worth checking in the table above.</p>`);
}

function bkBoardPanel(c) {
  const { g, a, h, bg, qb } = c;
  const chip = (label, val) => `<div><span class="lbl">${label}</span><b>${val}</b></div>`;
  const outs = t => { const o = bkOut(t); return o.length ? escapeHtml(o.slice(0, 4).join(", ")) + (o.length > 4 ? ` +${o.length - 4} more` : "") : "nobody in the stat tables"; };
  const q = (t, x) => (x.starter ? chip(`${escapeHtml(t.abbr)} quarterback`, `${escapeHtml(x.starter)}${x.changed ? " " + bkFlag(`${escapeHtml(x.lead)}${x.inj ? " " + escapeHtml(bkInjLabel(x.inj).split(",")[0]) : " not starting"}`, "neg") : ""}`) : "");
  const bets = bg && Array.isArray(bg.bets) ? (bg.bets.length ? bg.bets.map(b => b.stake > 0 ? escapeHtml(boardBetText(b)) : `<span class="bk-small">${escapeHtml(boardBetWord(b))}: ${escapeHtml(boardBetText(b))}</span>`).join("; ") : "Not on the bet sheet") : null;
  const chips = [
    bg && bg.margin != null ? chip("Model line", escapeHtml(bkFav(bg.margin, a, h))) : "",
    bg && bg.total != null ? chip("Model total", bg.total.toFixed(1)) : "",
    bets != null ? chip("Bet sheet", bets) : "",
    q(a, qb.a), q(h, qb.h),
    chip(`${escapeHtml(a.abbr)} out`, `<span class="bk-small">${outs(a)}</span>`),
    chip(`${escapeHtml(h.abbr)} out`, `<span class="bk-small">${outs(h)}</span>`),
  ].join("");
  const sum = [qb.a, qb.h].filter(x => x.changed).map(x => bkFlag(`${escapeHtml(x.lead)} ${x.inj && BK_OUT.includes(x.inj.s) ? "out" : "not starting"}`, "neg")).join(" ") || (bg && bg.margin != null ? `Model ${escapeHtml(bkFav(bg.margin, a, h))}` : "");
  let url = null;
  try { url = bg ? LG.boardUrl(g, bg) : null; } catch (e) { url = null; }
  return bkPanel("board", `Model and injuries${bg ? ` <span class="th-note">from the value board</span>` : ""}`, sum, `
    <div class="bk-chips">${chips}</div>
    <p class="bet-note">${bg ? "The model adds quarterbacks and injuries to the team ratings, then leans on the market. It has not beaten the closing line, so it is a second opinion, not a pick. " : ""}"Out" lists players from this page's stat tables who are tagged out, on injured reserve or suspended; each team card has the full tags.${url ? ` <a href="${url}">Open on the value board</a>` : ""}</p>`);
}

// Everything the panels need, worked out once per draw.
function bkContext(g) {
  const a = LG.team(g, "away"), h = LG.team(g, "home");
  if (!a || !h) return null;
  const week = LG.week(g), hfa = BK_EPA ? BK_EPA.model.hfa : LG.hfa;
  let bg = null;
  try { bg = typeof boardGame === "function" ? boardGame(g) : null; } catch (e) { bg = null; }
  return { g, a, h, week, bg, r: bkRatings(g, a, h), m: bkMarket(g),
    fa: bkFactorRows(a, h), fh: bkFactorRows(h, a),
    la: bkLuck(a, week), lh: bkLuck(h, week), ra: bkForm(a, week, hfa), rh: bkForm(h, week, hfa),
    sa: bkSpot(a, g, "away", week), sh: bkSpot(h, g, "home", week),
    qb: { a: bkQb(g, a, "away"), h: bkQb(g, h, "home") } };
}
function renderBreakdown(g) {
  const c = bkContext(g);
  if (!c) return "";
  return `
  <h3 class="section-title">Game breakdown</h3>
  <p class="bk-intro">Everything here is worked out from the season's numbers. New to this? <a href="how-to-read.html#breakdown">How to Read Matchups</a> explains each piece.</p>
  <div class="bk-grid">${bkQuick(c)}${bkLine(c)}</div>
  ${bkFactors(c)}
  ${bkLuckPanel(c)}
  <div class="bk-grid">${bkFormPanel(c)}${bkSpotPanel(c)}</div>
  <div class="bk-grid">${bkSeriesPanel(c)}${bkBoardPanel(c)}</div>`;
}

// Draws the breakdown into #breakdown, and again only when something it is built on changes
// (the line, the value board's feed, the EPA file or the injury tags arriving).
const BK_PHONE = window.matchMedia("(max-width: 760px)");
// panels fold on a phone, and at every width in the +EDGE look (edge.js), where the page's own sections follow
const bkFolds = () => BK_PHONE.matches || (typeof EDGE !== "undefined" && EDGE);
let BK_SIG = null;
function drawBreakdown(g) {
  const el = document.getElementById("breakdown");
  if (!el || !g) return;
  let html = "";
  try { html = renderBreakdown(g); } catch (e) { html = ""; }   // a failure here never breaks the page
  if (html === BK_SIG) return;
  const first = BK_SIG == null;
  const shut = new Set([...el.querySelectorAll("details[data-bk]:not([open])")].map(d => d.dataset.bk));
  BK_SIG = html;
  el.innerHTML = html;
  el.hidden = !html;
  // on a phone (and in the +EDGE look) the first two panels start open and the rest folded; otherwise all are open
  el.querySelectorAll("details[data-bk]").forEach(d => {
    const k = d.dataset.bk;
    if (bkFolds() && (first ? k !== "quick" && k !== "line" : shut.has(k))) d.removeAttribute("open");
    d.addEventListener("toggle", () => { if (!bkFolds() && !d.open) d.open = true; });
  });
}
async function startBreakdown(g) {
  drawBreakdown(g);
  await bkLoadEpa();
  drawBreakdown(g);
  // the value board's feed and the injury tags load on their own; pick them up when they land
  [1500, 4000, 9000].forEach(ms => setTimeout(() => drawBreakdown(g), ms));
}
