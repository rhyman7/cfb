// The +EDGE look on EPA explained and Ratings explained (Nov 30, 2026; Ryan approved the Learn mockup
// the same day). Screen only and display only: every word of the page stays where it is and prints
// as before. On screen this adds jump chips, a drawing of the worked play, where every team sits this
// week, a two-team picker for the rough point spread, and folds for the longer reading.
// It reads the files the pages already read (data/epa.json, data/data.json). The same file on the NFL
// and CFB sites except the LX_LG block just below.
const LX_LG = {
  avg: "an average FBS team",
  ck: (name, abbr) => name,                 // a team's key in teamcolors.js (its name)
  short: name => String(name),
  abbr: {},                                 // data/epa.json has no abbreviations: its teams get a colour square, not a chip
};
(function () {
  "use strict";
  if (!document.documentElement.classList.contains("edge-look")) return;
  const PAGE = document.body.dataset.page;
  const M = "−";
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const sgn = (v, d) => (v > 0 ? "+" : v < 0 ? M : "") + Math.abs(v).toFixed(d);
  const key = (name, abbr) => LX_LG.ck(name, abbr || LX_LG.abbr[name]);
  const ink = (name, abbr) => (typeof teamColors === "function" ? teamColors(key(name, abbr)).ink : "#9ba3b8");
  const chip = (name, abbr) => typeof teamVars === "function" && abbr
    ? `<span class="wgb-chip sm" style="${teamVars(key(name, abbr))};--tc-on:var(--tc-on2)">${esc(abbr)}</span>`
    : `<span class="lx-sw" style="background:${ink(name, abbr)}"></span>`;
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const getJSON = u => fetch(u, { cache: "no-cache" }).then(r => (r.ok ? r.json() : Promise.reject()));
  // data.json from the page's loader when the page has one (app.js's DATA_READY), so it is downloaded once
  // (second review F40, Dec 29, 2026); a page without the loader (EPA explained) fetches it as before.
  const dataJSON = () => (typeof DATA_READY !== "undefined" ? DATA_READY.then(x => x.data) : getJSON("data/data.json"));

  // A fold: a header button before the first section; the sections hide on screen until it opens.
  function fold(sections, label, sub) {
    sections = sections.filter(Boolean);
    if (!sections.length) return null;
    const b = el("button", "ls-fold lx-fold no-print", `<span>${label}</span><small>${sub}</small>`);
    b.type = "button"; b.setAttribute("aria-expanded", "false");
    sections[0].before(b);
    const set = open => { b.setAttribute("aria-expanded", String(open)); sections.forEach(s => s.classList.toggle("ls-shut", !open)); };
    b.addEventListener("click", () => set(b.getAttribute("aria-expanded") !== "true"));
    b.lxOpen = () => set(true);
    sections.forEach(s => { s.lxFold = b; });
    set(false);
    return b;
  }
  // a link to a folded section opens its fold first
  function openFor(id) {
    const t = id && document.getElementById(id);
    const s = t && (t.lxFold ? t : t.closest && [...document.querySelectorAll(".ls-shut")].find(x => x.contains(t)));
    if (s && s.lxFold) s.lxFold.lxOpen();
    return t;
  }
  function chips(toc, extra) {
    if (!toc) return;
    toc.classList.add("lx-chips");
    extra.forEach(([after, href, text]) => {
      const a = el("a", "lx-add", esc(text)); a.href = href;
      const ref = after ? toc.querySelector(`a[href="${after}"]`) : null;
      if (ref) ref.after(a); else toc.append(a);
    });
    toc.addEventListener("click", e => {
      const a = e.target.closest("a"); if (!a) return;
      const t = openFor(a.getAttribute("href").slice(1));
      if (t) { e.preventDefault(); t.scrollIntoView({ behavior: "smooth", block: "start" }); history.replaceState(null, "", a.getAttribute("href")); }
      toc.querySelectorAll("a").forEach(x => x.toggleAttribute("aria-current", x === a));
    });
    const first = toc.querySelector("a"); if (first) first.setAttribute("aria-current", "");
  }

  // Every team on one line: dots placed by value, stacked so none overlap, the best ringed.
  // rows: [{ name, abbr, v, rank }]; better: true when a higher v is better
  function strip(rows, better, lab) {
    const vs = rows.map(r => r.v), lo = Math.min(...vs), hi = Math.max(...vs), span = hi - lo || 1;
    const x = v => 3 + 94 * ((better ? v - lo : hi - v) / span);
    const lanes = [], gap = rows.length > 40 ? 1.2 : 2.4;
    const dots = rows.slice().sort((a, b) => x(a.v) - x(b.v)).map(r => {
      const px = x(r.v);
      let lane = lanes.findIndex(last => px - last >= gap);
      if (lane < 0) { lane = lanes.length; lanes.push(px); } else lanes[lane] = px;
      return { r, px, lane };
    });
    const n = Math.max(1, lanes.length), h = 14 + n * 11;
    const top = rows.slice().sort((a, b) => a.rank - b.rank)[0];
    const zero = lo < 0 && hi > 0 ? x(0) : null;
    return `<div class="lx-strip"><div class="lx-ends"><span>${lab[0]}</span>${zero != null ? `<span>${lab[1]}</span>` : ""}<span>${lab[2]}</span></div>
      <div class="lx-line" style="height:${h}px">${zero != null ? `<i class="lx-zero" style="left:${zero.toFixed(2)}%"></i>` : ""}
      ${dots.map(d => `<span class="lx-dot${d.r === top ? " top" : ""}" style="left:${d.px.toFixed(2)}%;top:${6 + d.lane * 11}px;background:${ink(d.r.name, d.r.abbr)}" title="${esc(d.r.name)} ${esc(d.r.label)}"></span>`).join("")}</div></div>`;
  }

  /* ================= EPA explained ================= */
  function epaPage() {
    const art = document.querySelector("article.rx");
    if (!art) return;
    // the worked play, drawn on a field (the numbers are the page's own)
    const ex = document.querySelector("#basics .example.three");
    const play = ex && ex.closest(".section");
    if (play) {
      play.id = play.id || "oneplay";
      play.classList.add("lx-play");
      const v = [...ex.querySelectorAll(".val")].map(s => s.textContent.trim());
      const from = 25, to = 45;   // own 25 to own 45, as the text says
      const fx = yd => 8 + 84 * (yd / 100);
      const field = el("div", "lx-field no-print", `
        <span class="ez l">Own end zone</span><span class="ez r">Their end zone</span>
        ${[10, 20, 30, 40, 50, 60, 70, 80, 90].map(y => `<i style="left:${fx(y)}%"></i><b style="left:${fx(y)}%">${y <= 50 ? y : 100 - y}</b>`).join("")}
        <span class="run" style="left:${fx(from)}%;width:${fx(to) - fx(from)}%"></span>
        <span class="mk" style="left:${fx(from)}%"><em>${esc(v[0] || "")}</em></span>
        <span class="mk to" style="left:${fx(to)}%"><em>${esc(v[1] || "")}</em></span>
        <span class="gain" style="left:${(fx(from) + fx(to)) / 2}%">+${to - from} yards</span>`);
      field.setAttribute("aria-hidden", "true");
      ex.before(field);
    }
    // the Why list as cards
    const why = document.querySelector("#why ul"); if (why) why.classList.add("lx-why");
    // where every team sits this week (after Why)
    const wk = el("section", "section lx-week no-print");
    wk.id = "lx-week"; wk.hidden = true;
    (document.getElementById("why") || art.lastElementChild).after(wk);
    getJSON("data/epa.json").then(e => {
      const names = Object.keys(e.teams || {});
      if (!names.length) return;
      let side = "o";
      const draw = () => {
        const rows = names.map(n => { const t = e.teams[n], v = side === "o" ? t.off.adj : t.def.adj, rank = side === "o" ? t.rk.o_adj : t.rk.d_adj;
          return { name: n, abbr: LX_LG.abbr[n], v, rank, label: `${sgn(v, 3)} (#${rank})` }; });
        const best = rows.find(r => r.rank === 1) || rows[0], worst = rows.slice().sort((a, b) => b.rank - a.rank)[0];
        const word = side === "o" ? "offense" : "defense";
        wk.innerHTML = `<div class="lx-h"><h3>Where every team sits this week</h3><small>Adjusted EPA per play, through Week ${esc(e.throughWeek)}</small></div>
          <div class="wgb-seg lx-seg" role="group" aria-label="Side"><button type="button" data-s="o" aria-pressed="${side === "o"}">Offenses</button><button type="button" data-s="d" aria-pressed="${side === "d"}">Defenses</button></div>
          ${strip(rows, side === "o", [`Worse ${word}`, "average", `Better ${word}`])}
          <div class="lx-nums"><div><span>Best ${word}</span><b>${chip(best.name, best.abbr)}${esc(LX_LG.short(best.name))} ${sgn(best.v, 3)}</b></div><div><span>Worst ${word}</span><b>${chip(worst.name, worst.abbr)}${esc(LX_LG.short(worst.name))} ${sgn(worst.v, 3)}</b></div></div>
          <p class="read">${side === "o" ? "For an offense, a positive number is good." : "For a defense, a negative number is good, because opponents gained less than expected."} Each dot is one team; hover for its number and rank. Ranks always run #1 = best. The <a href="epa.html">EPA page</a> has every team's card.</p>`;
      };
      wk.addEventListener("click", ev => { const b = ev.target.closest(".lx-seg button"); if (b) { side = b.dataset.s; draw(); } });
      draw();
      wk.hidden = false;
    }).catch(() => { /* the page stands without it */ });
    chips(document.querySelector(".rx .toc"), [["#basics", "#oneplay", "One play"], ["#why", "#lx-week", "This week"]]);
    fold([document.getElementById("adjusted")], 'What "adjusted" means on this site', "Garbage time, opponents, pass and run, pulled toward average");
    fold([document.getElementById("header")], "Reading a game on the EPA page", "The header, the panels, the team cards");
    fold([document.getElementById("routine"), document.getElementById("limits")], "A routine, and the limits", "What to check for any game, and what EPA can't tell you");
    if (location.hash) { const t = openFor(location.hash.slice(1)); if (t) setTimeout(() => t.scrollIntoView(), 0); }
  }

  /* ================= Ratings explained ================= */
  function ratingsPage() {
    const art = document.querySelector("article.rx");
    if (!art) return;
    art.classList.add("lx-ratings");
    const cards = [...art.querySelectorAll(":scope > .card")];
    if (cards.length) { const g = el("div", "lx-cards"); cards[0].before(g); cards.forEach(c => g.append(c)); }
    const secs = [...art.querySelectorAll(":scope > .section")];
    // the last section (where the numbers come from) folds, under its own heading
    const use = secs.find(s => /Using them/.test(s.textContent)), from = secs[secs.length - 1];
    if (from && from !== use && from.id !== "exampleWrap") fold([from], esc(from.querySelector("h3") ? from.querySelector("h3").textContent : "Where these numbers come from"), "How SRS, OSRS, DSRS and SoS are worked out, and when to trust them");
    dataJSON().then(d => {
      const T = Object.keys(d.teams || {}).map(n => ({ name: n, abbr: d.teams[n].abbr, r: d.teams[n].record })).filter(t => t.r && typeof t.r.srs === "number");
      if (!T.length) return;
      T.sort((a, b) => b.r.srs - a.r.srs);
      T.forEach((t, i) => { t.rank = i + 1; });
      // the example: SRS as offense plus defense, drawn
      const wrap = document.getElementById("exampleWrap"), grid = document.getElementById("exampleGrid");
      if (wrap && grid) {
        const t = T[0], r = t.r, mx = Math.max(Math.abs(r.osrs), Math.abs(r.dsrs), Math.abs(r.srs), 1);
        const row = (lab, v, cls) => `<div class="lx-bar${cls ? " " + cls : ""}"><span>${lab}</span><div><i style="${v >= 0 ? "left:50%" : `right:50%`};width:${(50 * Math.abs(v) / mx).toFixed(1)}%;background:${cls ? "var(--wgb-accent)" : ink(t.name, t.abbr)}"></i></div><b>${sgn(v, 1)}</b></div>`;
        const pic = el("div", "lx-ex no-print", `${row("Offense (OSRS)", r.osrs)}${row("Defense (DSRS)", r.dsrs)}${row("= SRS", r.srs, "sum")}`);
        grid.after(pic);
      }
      // every team on one line
      const all = el("section", "section lx-all no-print");
      const ends = Math.ceil(Math.max(Math.abs(T[0].r.srs), Math.abs(T[T.length - 1].r.srs)));
      all.innerHTML = `<div class="lx-h"><h3>All ${T.length} teams</h3><small>SRS, points per game against ${esc(LX_LG.avg)}</small></div>
        ${strip(T.map(t => ({ name: t.name, abbr: t.abbr, v: t.r.srs, rank: t.rank, label: `${sgn(t.r.srs, 1)} (#${t.rank})` })), true, [M + ends, "0 = average", "+" + ends])}
        <div class="lx-top">${T.slice(0, 3).map(t => `<span>${t.rank}. ${chip(t.name, t.abbr)} ${sgn(t.r.srs, 1)}</span>`).join("")}<span>…</span><span>${T.length}. ${chip(T[T.length - 1].name, T[T.length - 1].abbr)} ${sgn(T[T.length - 1].r.srs, 1)}</span></div>`;
      (wrap || art.lastElementChild).after(all);
      // the rough point spread, with any two teams
      if (use) {
        const byName = T.slice().sort((a, b) => a.name.localeCompare(b.name));
        const opts = sel => byName.map(t => `<option value="${esc(t.name)}"${t.name === sel ? " selected" : ""}>${esc(t.name)}</option>`).join("");
        const tr = el("div", "lx-try no-print", `<div class="lx-pick"><select id="lxA" aria-label="First team">${opts(T[0].name)}</select><span>vs</span><select id="lxB" aria-label="Second team">${opts(T[Math.floor(T.length / 2)].name)}</select></div><div class="lx-out" aria-live="polite"></div>`);
        const ul = use.querySelector("ul");
        if (ul) ul.after(tr); else use.append(tr);
        const find = n => T.find(t => t.name === n);
        const calc = () => {
          const a = find(tr.querySelector("#lxA").value), b = find(tr.querySelector("#lxB").value);
          if (!a || !b) return;
          const diff = a.r.srs - b.r.srs, fav = diff >= 0 ? a : b;
          tr.querySelector(".lx-out").innerHTML = `<div class="lx-sum">${chip(a.name, a.abbr)}<b>${sgn(a.r.srs, 1)}</b><span>${M}</span>${chip(b.name, b.abbr)}<b>${sgn(b.r.srs, 1)}</b><span>=</span><b class="lx-res">${Math.abs(diff).toFixed(1)}</b></div>
            <small>${a === b ? "The same team: pick another." : Math.abs(diff) < 0.05 ? "Even on a neutral field, before home field." : `${esc(fav.name)} by about this much on a neutral field, before home field.`}</small>`;
        };
        tr.addEventListener("change", calc);
        calc();
      }
    }).catch(() => { /* the definitions stand on their own */ });
  }

  if (PAGE === "epaexplained") epaPage();
  else if (PAGE === "ratings") ratingsPage();
})();
