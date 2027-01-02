/* Stat radars on the matchup page (+EDGE look; Master tracker M40, Dec 17, 2026; mockup approved by Ryan).
   The same file on the NFL and CFB sites: every difference between the two sites' data is picked by
   which field exists (expPass on the NFL, explosive on CFB; rushYdsAtt or rushYpa), never by a site flag.

   Two cards in <section id="eg-radar">, both screen only:
   - Matchup: one team's offense against the other's defense, passing or rushing, as percentile ranks among
     every team in DATA.teams (100 = 1st). A defense is ranked by what it allows, so higher is always better;
     sack rate is flipped for the offense. Radar or table.
   - Player: one player's per-game numbers as percentiles among his position in DATA.teams' Passing (QB),
     Rushing (RB/FB) or Receiving (WR, TE) tables. The radar needs 3+ games (his game log); below that
     the card shows the table only. Radar or table.
   Display only: it reads data.json and nothing else; no model or betting logic. */

const RADAR_SETS = {
  pass: [
    ["EPA/play", t => t.eff && t.eff.off.epa, t => t.eff && t.eff.def.epa, 1, v => (v >= 0 ? "+" : "") + v.toFixed(3)],
    ["Success rate", t => t.eff && t.eff.off.sr, t => t.eff && t.eff.def.sr, 1, v => v.toFixed(1) + "%"],
    ["Pass EPA", t => t.eff && t.eff.off.passEpa, t => t.eff && t.eff.def.passEpa, 1, v => (v >= 0 ? "+" : "") + v.toFixed(3)],
    ["Pass yds/G", t => t.offense.passYdsG, t => t.defense.passYdsG, 1, v => v.toFixed(1)],
    ["Yds/comp", t => t.offense.passYdsComp, t => t.defense.passYdsComp, 1, v => v.toFixed(2)],
    [t => (radarSitu(t, "off", "expPass") != null ? "Explosive pass" : "Explosive"), t => radarSitu(t, "off", "expPass", "explosive"), t => radarSitu(t, "def", "expPass", "explosive"), 1, v => v.toFixed(1) + "%"],
    ["3rd down", t => radarSitu(t, "off", "third"), t => radarSitu(t, "def", "third"), 1, v => v.toFixed(1) + "%"],
    ["Sack rate", t => radarSitu(t, "off", "sackRate"), t => radarSitu(t, "def", "sackRate"), -1, v => v.toFixed(1) + "%"],
  ],
  rush: [
    ["EPA/play", t => t.eff && t.eff.off.epa, t => t.eff && t.eff.def.epa, 1, v => (v >= 0 ? "+" : "") + v.toFixed(3)],
    ["Success rate", t => t.eff && t.eff.off.sr, t => t.eff && t.eff.def.sr, 1, v => v.toFixed(1) + "%"],
    ["Rush EPA", t => t.eff && t.eff.off.rushEpa, t => t.eff && t.eff.def.rushEpa, 1, v => (v >= 0 ? "+" : "") + v.toFixed(3)],
    ["Rush yds/G", t => t.offense.rushYdsG, t => t.defense.rushYdsG, 1, v => v.toFixed(1)],
    ["Yds/carry", t => radarFirst(t.offense.rushYdsAtt, t.offense.rushYpa), t => radarFirst(t.defense.rushYdsAtt, t.defense.rushYpa), 1, v => v.toFixed(2)],
    ["Rush TD/G", t => t.offense.rushTdG, t => t.defense.rushTdG, 1, v => v.toFixed(2)],
    [t => (radarSitu(t, "off", "expRush") != null ? "Explosive run" : "Explosive"), t => radarSitu(t, "off", "expRush", "explosive"), t => radarSitu(t, "def", "expRush", "explosive"), 1, v => v.toFixed(1) + "%"],
    ["3rd down", t => radarSitu(t, "off", "third"), t => radarSitu(t, "def", "third"), 1, v => v.toFixed(1) + "%"],
  ],
};
// players: [label, key, 1 = higher is better / -1 = lower, format]
const RADAR_PLAYER = {
  QB: { table: "passing", pool: p => p.pos === "QB", name: "quarterbacks", stats: [
    ["Yds/G", "ydsG", 1, v => v.toFixed(1)], ["TD/G", "td", 1, v => v.toFixed(2)], ["Int/G", "int", -1, v => v.toFixed(2)],
    ["Cmp/G", "cmp", 1, v => v.toFixed(1)], ["Yds/comp", "ypc", 1, v => v.toFixed(1)]] },
  RB: { table: "rushing", pool: p => p.pos === "RB" || p.pos === "FB", name: "running backs", stats: [
    ["Yds/G", "ydsG", 1, v => v.toFixed(1)], ["Carries/G", "ag", 1, v => v.toFixed(1)], ["Yds/carry", "ya", 1, v => v.toFixed(1)],
    ["TD/G", "td", 1, v => v.toFixed(2)], ["Carry share", "cs", 1, v => v.toFixed(1) + "%"]] },
  WR: { table: "receiving", pool: p => p.pos === "WR", name: "wide receivers", stats: null },
  TE: { table: "receiving", pool: p => p.pos === "TE", name: "tight ends", stats: null },
};
RADAR_PLAYER.WR.stats = RADAR_PLAYER.TE.stats = [
  ["Yds/G", "ydsG", 1, v => v.toFixed(1)], ["Rec/G", "rec", 1, v => v.toFixed(2)], ["TD/G", "td", 1, v => v.toFixed(2)],
  ["Yds/rec", "yr", 1, v => v.toFixed(1)], ["Tgt share", "ts", 1, v => v.toFixed(1) + "%"], ["Tgt share L3", "ts3", 1, v => v.toFixed(1) + "%"]];
const RADAR_MIN_GAMES = 3;

function radarFirst(...xs) { for (const x of xs) if (typeof x === "number" && isFinite(x)) return x; return null; }
function radarSitu(t, side, ...keys) {
  const s = t.situ && t.situ[side];
  if (!s) return null;
  for (const k of keys) { const x = s[k]; const v = x && typeof x === "object" ? x.v : x; if (typeof v === "number" && isFinite(v)) return v; }
  return null;
}
// rank (1 = best) and percentile (100 = 1st) of value v among vals; dir 1 = higher is better
function radarRank(vals, v, dir) {
  const xs = vals.filter(x => typeof x === "number" && isFinite(x));
  if (typeof v !== "number" || !isFinite(v) || xs.length < 2) return null;
  const rank = 1 + xs.filter(x => (dir > 0 ? x > v : x < v)).length;
  return { rank, n: xs.length, pct: Math.round(((xs.length - rank) / (xs.length - 1)) * 100) };
}
const radarTag = p => (p >= 75 ? "hi" : p <= 25 ? "lo" : "mid");
function radarEsc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
function radarRgba(hex, a) { const m = /^#?([0-9a-f]{6})$/i.exec(hex || ""); const n = m ? parseInt(m[1], 16) : 0x8a8f98; return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`; }

// one radar inside host: series [{v:[pct...], line, fill, width}], labels, pick(seriesIndex, spoke) -> tip text
function radarDraw(host, series, labels, pick) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "rd-svg");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", "Radar chart of percentile ranks; the table view has every number.");
  const tip = document.createElement("div");
  tip.className = "rd-tip";
  tip.textContent = "Tap or hover a point for its number and rank.";
  host.append(svg, tip);
  const draw = () => {
    const w = svg.clientWidth || 320, R = Math.max(60, Math.min(w / 2 - 74, 150)), h = Math.round(R * 2.36 + 20), cx = w / 2, cy = h / 2, n = labels.length;
    svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
    svg.style.height = h + "px";
    const pt = (i, v) => { const a = -Math.PI / 2 + (i * 2 * Math.PI) / n; return [cx + Math.cos(a) * R * v / 100, cy + Math.sin(a) * R * v / 100]; };
    let s = "";
    [25, 50, 75, 100].forEach(k => { s += `<polygon points="${labels.map((_, i) => pt(i, k).join(",")).join(" ")}" fill="none" class="rd-ring"/>`; });
    labels.forEach((l, i) => {
      const [x, y] = pt(i, 100), [lx, ly] = pt(i, 118);
      s += `<line x1="${cx}" y1="${cy}" x2="${x}" y2="${y}" class="rd-ring"/><text x="${lx}" y="${ly}" class="rd-lab" text-anchor="${Math.abs(lx - cx) < 8 ? "middle" : lx > cx ? "start" : "end"}" dominant-baseline="middle">${radarEsc(l)}</text>`;
    });
    series.forEach(se => { s += `<polygon points="${se.v.map((v, i) => pt(i, Math.max(v == null ? 0 : v, 3)).join(",")).join(" ")}" fill="${se.fill}" stroke="${se.line}" stroke-width="${se.width}"/>`; });
    series.forEach((se, k) => se.v.forEach((v, i) => {
      if (v == null) return;
      const [x, y] = pt(i, Math.max(v, 3));
      s += `<circle cx="${x}" cy="${y}" r="10" fill="transparent" data-s="${k}" data-i="${i}" tabindex="0" class="rd-hit"/><circle cx="${x}" cy="${y}" r="3.2" fill="${se.line}" pointer-events="none"/>`;
    }));
    svg.innerHTML = s;
  };
  const ro = new ResizeObserver(draw);
  ro.observe(svg);
  const onPick = e => { const c = e.target.closest && e.target.closest("circle[data-i]"); if (c) tip.textContent = pick(+c.dataset.s, +c.dataset.i); };
  svg.addEventListener("pointerover", onPick);
  svg.addEventListener("click", onPick);
  svg.addEventListener("focusin", onPick);
}

function egRadar(g, away, home) {
  const box = document.getElementById("eg-radar");
  if (!box) return;
  const teams = Object.values(DATA.teams || {});
  if (teams.length < 4 || !away.eff || !home.eff) { box.hidden = true; return; }
  const st = { off: away, kind: "pass", mview: "radar", pview: "radar", player: null };
  const side = (t, k) => (EG_LG && EG_LG.ck ? EG_LG.ck(t) : t.abbr);
  const colorOf = t => { try { return teamColors(side(t)); } catch (e) { return { bg: "#8a8f98", ink: "#c9ccd2" }; } };

  // every player on either team the cards can show, with his position group
  const players = [];
  [away, home].forEach(t => {
    const seen = new Set();
    const add = (list, grp, max) => (list || []).filter(p => RADAR_PLAYER[grp].pool(p)).slice(0, max)
      .forEach(p => { if (!seen.has(p.log + grp)) { seen.add(p.log + grp); players.push({ t, p, grp }); } });
    add(t.passing, "QB", 1); add(t.rushing, "RB", 2); add(t.receiving, "WR", 3); add(t.receiving, "TE", 1);
  });
  if (players.length) st.player = players.find(x => x.t === away && x.grp !== "QB") || players[0];

  const matchupRows = () => {
    const def = st.off === away ? home : away;
    return RADAR_SETS[st.kind].map(([lab, fo, fd, dir, fmt]) => {
      const label = typeof lab === "function" ? lab(st.off) : lab;
      const ov = fo(st.off), dv = fd(def);
      const o = radarRank(teams.map(fo), ov, dir), d = radarRank(teams.map(fd), dv, -dir);
      return { label, ov, dv, o, d, fmt, flip: dir < 0 };
    }).filter(r => r.o && r.d);
  };
  const playerRows = x => {
    const cfg = RADAR_PLAYER[x.grp];
    const pool = teams.flatMap(t => (t[cfg.table] || []).filter(cfg.pool));
    return cfg.stats.map(([label, key, dir, fmt]) => ({ label, v: x.p[key], r: radarRank(pool.map(p => p[key]), x.p[key], dir), fmt, flip: dir < 0 }))
      .filter(r => r.r);
  };
  const gamesOf = p => ((DATA.gameLogs || {})[p.log] || []).length;
  const seg = (cls, label, items, cur) => `<div class="wgb-seg ${cls}" role="group" aria-label="${label}">${items.map(([k, t]) => `<button type="button" data-k="${k}" aria-pressed="${k === cur}">${radarEsc(t)}</button>`).join("")}</div>`;

  const draw = () => {
    const def = st.off === away ? home : away, oc = colorOf(st.off);
    const rows = matchupRows();
    const px = st.player, prow = px ? playerRows(px) : [], pg = px ? gamesOf(px.p) : 0, cfg = px ? RADAR_PLAYER[px.grp] : null;
    const pRadar = px && pg >= RADAR_MIN_GAMES && prow.length >= 3;
    const pview = pRadar ? st.pview : "table";
    box.innerHTML = `<h2 class="wgb-panel-h">Stat radars <small>Percentile ranks, season through Week ${radarEsc(DATA.throughWeek)}</small></h2>
      <div class="rd-cards">
        <div class="rd-card">
          <div class="rd-head"><b>${radarEsc(egNick(st.off))} ${st.kind === "pass" ? "passing" : "rushing"} offense vs ${radarEsc(egNick(def))} defense</b></div>
          <div class="rd-ctl">${seg("rd-off", "Offense", [["away", egNick(away) + " offense"], ["home", egNick(home) + " offense"]], st.off === away ? "away" : "home")}
            ${seg("rd-kind", "Kind", [["pass", "Passing"], ["rush", "Rushing"]], st.kind)}
            ${seg("rd-mview", "Show", [["radar", "Radar"], ["table", "Table"]], st.mview)}</div>
          <div class="rd-body" id="rd-m"></div>
          <p class="rd-leg"><span><i style="background:${radarRgba(oc.bg, 0.5)};border-color:${oc.ink}"></i>${radarEsc(egNick(st.off))} offense</span><span><i class="rd-def"></i>${radarEsc(egNick(def))} defense</span></p>
          <p class="eg-note">Percentile among all ${teams.length} teams (100 = 1st). A defense is ranked by what it allows, so higher is a better defense${rows.some(r => r.flip) ? "; sack rate is flipped for the offense (fewer is better)" : ""}. Where the offense's shape is outside the defense's, the offense has the edge.</p>
        </div>
        <div class="rd-card">
          ${px ? `<div class="rd-head"><b>${radarEsc(px.p.player)}</b> <span class="rd-sub">${radarEsc(px.p.pos)} · ${radarEsc(px.t.abbr)} · ${pg} ${pg === 1 ? "game" : "games"}</span></div>
          <div class="rd-ctl"><label class="rd-pick"><select id="rd-player" aria-label="Player">${players.map((x, i) => `<option value="${i}"${x === px ? " selected" : ""}>${radarEsc(x.t.abbr)} · ${radarEsc(x.p.player)} (${radarEsc(x.p.pos)})</option>`).join("")}</select></label>
            ${pRadar ? seg("rd-pview", "Show", [["radar", "Radar"], ["table", "Table"]], pview) : ""}</div>
          <div class="rd-body" id="rd-p"></div>
          <p class="eg-note">Per game, percentile among ${cfg.name} in every team's ${cfg.table === "passing" ? "Passing" : cfg.table === "rushing" ? "Rushing" : "Receiving"} table (100 = 1st)${prow.some(r => r.flip) ? "; interceptions are flipped (fewer is better)" : ""}. ${pRadar ? "" : `The radar needs ${RADAR_MIN_GAMES}+ games; this is the table only. `}Tags: <span class="rd-t hi">75+</span> <span class="rd-t mid">26-74</span> <span class="rd-t lo">≤25</span></p>`
          : `<p class="eg-note">No player tables yet.</p>`}
        </div>
      </div>`;
    const mb = box.querySelector("#rd-m");
    if (st.mview === "radar") {
      radarDraw(mb, [
        { v: rows.map(r => r.d.pct), line: "var(--rd-def)", fill: "var(--rd-def-fill)", width: 1.2 },
        { v: rows.map(r => r.o.pct), line: oc.ink, fill: radarRgba(oc.bg, 0.45), width: 2 }],
        rows.map(r => r.label),
        (k, i) => { const r = rows[i]; return k === 0 ? `${egNick(def)} defense, ${r.label}: allows ${r.fmt(r.dv)}, ranks ${r.d.rank} of ${r.d.n}, percentile ${r.d.pct}` : `${egNick(st.off)} offense, ${r.label}: ${r.fmt(r.ov)}, ranks ${r.o.rank} of ${r.o.n}, percentile ${r.o.pct}`; });
    } else {
      mb.innerHTML = `<table class="rd-table"><thead><tr><th>Stat</th><th>${radarEsc(st.off.abbr)} off</th><th>${radarEsc(def.abbr)} def</th><th>Edge</th></tr></thead><tbody>${rows.map(r => `<tr><td>${radarEsc(r.label)}${r.flip ? " *" : ""}</td><td>${r.fmt(r.ov)} <span class="rd-t ${radarTag(r.o.pct)}">#${r.o.rank}</span></td><td>${r.fmt(r.dv)} <span class="rd-t ${radarTag(r.d.pct)}">#${r.d.rank}</span></td><td class="rd-dim">${r.o.pct === r.d.pct ? "Even" : (r.o.pct > r.d.pct ? radarEsc(st.off.abbr) : radarEsc(def.abbr)) + " +" + Math.abs(r.o.pct - r.d.pct)}</td></tr>`).join("")}</tbody></table>
        ${rows.some(r => r.flip) ? `<p class="eg-note">* Lower is better for the offense.</p>` : ""}<p class="eg-note">Edge is the gap in percentile points.</p>`;
    }
    const pb = box.querySelector("#rd-p");
    if (pb && px) {
      if (pview === "radar") {
        radarDraw(pb, [{ v: prow.map(r => r.r.pct), line: "var(--rd-player)", fill: "var(--rd-player-fill)", width: 2 }], prow.map(r => r.label),
          (k, i) => { const r = prow[i]; return `${r.label}: ${r.fmt(r.v)}, ranks ${r.r.rank} of ${r.r.n} ${cfg.name}, percentile ${r.r.pct}`; });
      } else {
        pb.innerHTML = `<table class="rd-table"><thead><tr><th>Stat</th><th>Per game</th><th>Rank</th></tr></thead><tbody>${prow.map(r => `<tr><td>${radarEsc(r.label)}${r.flip ? " *" : ""}</td><td>${r.fmt(r.v)} <span class="rd-t ${radarTag(r.r.pct)}">${r.r.pct}</span></td><td>${r.r.rank} of ${r.r.n}</td></tr>`).join("")}</tbody></table>`;
      }
    }
  };
  box.addEventListener("click", e => {
    const b = e.target.closest(".wgb-seg button"); if (!b) return;
    const grp = b.parentElement.classList;
    if (grp.contains("rd-off")) st.off = b.dataset.k === "away" ? away : home;
    else if (grp.contains("rd-kind")) st.kind = b.dataset.k;
    else if (grp.contains("rd-mview")) st.mview = b.dataset.k;
    else if (grp.contains("rd-pview")) st.pview = b.dataset.k;
    draw();
  });
  box.addEventListener("change", e => { if (e.target.id === "rd-player") { st.player = players[+e.target.value]; draw(); } });
  draw();
}
