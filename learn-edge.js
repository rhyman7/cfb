// The +EDGE look on How to read matchups (Nov 30, 2026; Ryan approved the Learn mockup the same day).
// Screen only and display only. The page walks through the matchup page as it looks in the +EDGE
// look, one step at a time: each step shows that part of the page for this week's game (drawn by
// the same edge.js and breakdown.js code as the matchup page) with numbered notes beside it.
// The old section-by-section walkthrough (#learn and the Game breakdown notes) stays in the page,
// word for word: on screen it folds behind "The full walkthrough"; print shows it as before.
// The same file on the NFL and CFB sites. how-to-read.js calls lsDraw(g) after it draws a game.
const LS_ON = document.documentElement.classList.contains("edge-look");
const LS = { step: 0, g: null, steps: [], timers: [] };

// [title, what it is, notes]; a note is [name, text, selector to pin in the picture (optional)]
function lsSteps(g) {
  const old = (sel) => document.querySelector(sel);
  const fromOld = (ol) => ol ? [...ol.querySelectorAll(":scope > li")].map(li => [li.querySelector("b") ? li.querySelector("b").innerHTML : "", li.querySelector("p") ? li.querySelector("p").innerHTML : "", null]) : [];
  const gloss = [...document.querySelectorAll("#learn-breakdown .learn-gloss > div")].map(d => [d.querySelector("b").innerHTML, d.querySelector("span").innerHTML, "h4"]);
  return [
    ["Game header", "Who's playing, where, and what the betting market expects", fromOld(old("#learn-1 .learn-notes")), "head"],
    ["Overview", "The game breakdown: the page read for you", gloss, "overview"],
    ["Matchup", "Each offense against the defense it faces", [
      ["Number and rank", `Each row is the season value and its rank out of ${egTeamCount()} teams. The badge runs from green near the top to red near the bottom; for a defense, 1st is usually the fewest allowed.`, ".wgb-ovd .wgb-rank", "after"],
      ["The bars", "Each side's bar grows from the middle line with its rank: longer means better, and the side with the better rank on that row is lit up.", ".wgb-ovd-bars"],
      ["Season, L10, L5, L3", "Switch the points and yards rows to the last 10, 5 or 3 games, averaged from each game and ranked across every team. Short runs are small samples.", ".eg-period"],
      ["Swap", "Turns the matchup around: the other offense against this defense.", ".eg-swap"],
    ], "ovd"],
    ["Players", "Who matters on each side this week", [
      ["Who is listed", "Each team's quarterback (the expected starter), its lead running back and its top three receivers by yards per game. Players listed Out are left off.", ".eg-pl-g"],
      ["The coloured line", "The matchup: the other defense's rank against his position. Great and Good mean that defense gives up a lot to his position; Tough means it gives up little.", ".eg-mu"],
      ["Per game", "His season averages.", ".eg-pl-st"],
      ["Tap a player", "His game log opens, with a bar chart and a line you can slide to see how often he went over it.", null],
    ], "players"],
    ["Usage", "Who gets the ball", [
      ["Target share", "Each receiver's share of the team's targets this season, for players still with the team. The middle of the ring is the top one.", ".eg-usage svg"],
      ["Targets and Carries", "Switch to carry share to see how the running backs split the work.", ".eg-kind"],
      ["More detail", "Last-3-game shares and snap counts are in Full team stats, under More on this game.", null],
    ], "usage"],
    ["+EDGE prices", "What the value board's chances are worth at every line", [
      ["Model chance", "The value board's chance for that side: to win, to cover, or for the total to go over or under.", ".wgb-kv b"],
      ["Fair odds", "That chance as a price with no margin. When the market pays more than this, the bet has positive EV at the board's number.", ".wgb-kv b:nth-of-type(2)"],
      ["Market and EV per $1", "The posted price, and what each $1 bet returns on average, record-adjusted: it counts only the share of the model's edge that has shown up in graded bets. Green is positive. Model claims is the model's own number, before that.", ".wgb-kv b:nth-of-type(4)"],
      ["Step through the lines", "Tap another spread or total: Model chance and Fair odds follow. Market and EV per $1 show only at the posted line.", ".eg-ladder"],
      ["The verdict", "Whether the value board has a stake on this game. A side it only tracks says so, with no stake. The link opens the board.", ".eg-verdict"],
    ], "prices"],
    ["More on this game", "Head to head, pace and trends, team cards", [
      ["Head to head", "Every stat for both sides, with pace and betting trends: the full tables, folded under a header.", ".eg-fold:nth-child(1)"],
      ["Full team stats", "Both teams' cards, player tables, usage and defense against each position.", ".eg-fold:nth-child(2)"],
      ["Folded, not gone", "Everything the page had before is still there under these headers, and the printed matchup is the full page. The full walkthrough below explains every one of those sections.", null],
    ], "more"],
  ];
}

function lsPin(n) { return `<span class="lm lm-in ls-pin" aria-hidden="true">${n}</span>`; }

// Build the step pictures for game g. The live sections are drawn into their own hosts (the ids
// edge.js draws into), made fresh for each game so no click handler is added twice.
function lsBuild(g) {
  LS.timers.forEach(clearTimeout); LS.timers = [];
  const away = EG_LG.side(g, "away").t, home = EG_LG.side(g, "home").t;
  const host = document.getElementById("ls-pics");
  const head = document.querySelector("#learn-1 .learn-ex");
  host.innerHTML = `
    <div data-p="head" class="ls-p"></div>
    <div data-p="overview" class="ls-p"><section class="m-breakdown ls-bk"></section></div>
    <div data-p="ovd" class="ls-p"><section id="eg-ovd" class="wgb-panel eg-sec"></section></div>
    <div data-p="players" class="ls-p"><section id="eg-players" class="wgb-panel eg-sec"></section></div>
    <div data-p="usage" class="ls-p"><section id="eg-usage" class="wgb-panel eg-sec"></section></div>
    <div data-p="prices" class="ls-p"><section id="eg-prices" class="wgb-panel eg-sec"></section><p class="ls-none" hidden>The matchup page shows +EDGE prices before kickoff, once the value board has priced the game. This game has none to show: pick another game, or come back before the next kickoff.</p></div>
    <div data-p="more" class="ls-p"><section class="wgb-panel eg-sec"><h2 class="wgb-panel-h">More on this game <small>Tap a header to open it</small></h2>
      <div><button type="button" class="eg-fold" aria-expanded="false" tabindex="-1"><span>Head to head</span><small>Every stat, both sides, pace and betting trends</small></button><button type="button" class="eg-fold" aria-expanded="false" tabindex="-1"><span>Full team stats</span><small>Both teams' cards, players and usage</small></button></div></section></div>`;
  // the header: the old walkthrough's own picture of it, with its numbered markers (ids dropped)
  if (head) {
    const c = head.cloneNode(true);
    c.querySelectorAll("[id]").forEach(el => el.removeAttribute("id"));
    host.querySelector('[data-p="head"]').append(c);
  }
  const bk = host.querySelector(".ls-bk");
  let sig = null;
  const drawBk = () => {
    if (LS.g !== g || typeof renderBreakdown !== "function") return;
    let html = ""; try { html = renderBreakdown(g); } catch (e) { html = ""; }
    if (html === sig) return;
    sig = html;
    bk.innerHTML = html || `<p class="eg-note">The breakdown isn't available for this game yet.</p>`;
    bk.querySelectorAll("details[data-bk]").forEach(d => { if (d.dataset.bk !== "quick" && d.dataset.bk !== "line") d.removeAttribute("open"); });
    lsPins();
  };
  drawBk();
  if (typeof bkLoadEpa === "function") bkLoadEpa().then(drawBk, () => {});
  [1500, 4000, 9000].forEach(ms => LS.timers.push(setTimeout(drawBk, ms)));
  if (away && home) {
    try { egOvd(away, home); } catch (e) { /* the step says what the section is */ }
    try { egPlayers(g, away, home); } catch (e) { /* as above */ }
    try { egUsage(away, home); } catch (e) { /* as above */ }
    egLoadSlate().then(() => {
      if (LS.g !== g) return;
      try { egPrices(g, away, home); } catch (e) { document.getElementById("eg-prices").hidden = true; }
      const box = document.getElementById("eg-prices");
      if (box) box.nextElementSibling.hidden = !box.hidden;
      lsPins();
    }, () => { const box = document.getElementById("eg-prices"); if (box) { box.hidden = true; box.nextElementSibling.hidden = false; } });
  }
  // the price ladders and the Matchup switches redraw their section: put the pins back
  host.addEventListener("click", () => setTimeout(lsPins, 0));
}

// Numbered markers on the live sections (the header's come with the old walkthrough's picture)
function lsPins() {
  LS.steps.forEach((s, i) => {
    const pane = document.querySelector(`#ls-pics [data-p="${s[3]}"]`);
    if (!pane || s[3] === "head") return;
    pane.querySelectorAll(".ls-pin").forEach(p => p.remove());
    s[2].forEach((n, j) => {
      let el = null;
      if (n[2] === "h4") {   // the breakdown: the panel heading, flag or bold word that starts with the note's name
        const key = n[0].replace(/<[^>]+>/g, "").toLowerCase().split(" and ")[0];
        el = [...pane.querySelectorAll("h4, .bk-flag, .bet-note b")].find(h => h.textContent.trim().toLowerCase().startsWith(key));
      }
      else if (n[2]) el = pane.querySelector(n[2]);
      if (el) el.insertAdjacentHTML(el.tagName === "svg" || n[3] === "after" ? "afterend" : "beforeend", " " + lsPin(j + 1));
    });
  });
}

function lsShow(i) {
  LS.step = Math.max(0, Math.min(LS.steps.length - 1, i));
  const s = LS.steps[LS.step];
  document.querySelectorAll("#ls-chips button").forEach((b, j) => b.setAttribute("aria-pressed", String(j === LS.step)));
  document.querySelectorAll("#ls-pics .ls-p").forEach(p => { p.hidden = p.dataset.p !== s[3]; });
  document.getElementById("ls-pic-h").innerHTML = `<h2><span class="ls-n">${LS.step + 1}</span>${escapeHtml(s[0])}</h2><small>${escapeHtml(s[1])}</small>`;
  const last = LS.step === LS.steps.length - 1;
  document.getElementById("ls-notes").innerHTML = `<div class="ls-h"><h2>What each part means</h2><small>Step ${LS.step + 1} of ${LS.steps.length}</small></div>
    <ol class="learn-notes">${s[2].map((n, j) => `<li><span class="lm">${j + 1}</span><div><b>${n[0]}</b><p>${n[1]}</p></div></li>`).join("")}</ol>
    ${last ? `<button type="button" class="ls-btn" data-open-all>Open the full walkthrough</button>` : ""}
    <div class="ls-nav"><button type="button" class="ls-btn" data-d="-1"${LS.step ? "" : " disabled"}>‹ Back</button>${last
      ? `<a class="ls-btn on" href="${document.getElementById("learnOpen").getAttribute("href")}">Open this matchup ›</a>`
      : `<button type="button" class="ls-btn on" data-d="1">Next: ${escapeHtml(LS.steps[LS.step + 1][0])} ›</button>`}</div>`;
  const chip = document.querySelectorAll("#ls-chips button")[LS.step];
  if (chip) chip.parentNode.scrollLeft = chip.offsetLeft - 16;
}

function lsDraw(g, keep) {
  if (!LS_ON || !g) return;
  const root = document.getElementById("ls-htr");
  if (!root) return;
  const same = LS.g && LS.g.id === g.id;
  LS.g = g;
  LS.steps = lsSteps(g);
  if (!root.dataset.ready) {
    root.dataset.ready = "1";
    root.hidden = false;
    document.getElementById("ls-chips").innerHTML = LS.steps.map((s, i) => `<button type="button" aria-pressed="false" data-i="${i}"><span class="ls-n">${i + 1}</span>${escapeHtml(s[0])}</button>`).join("");
    document.getElementById("ls-chips").addEventListener("click", e => { const b = e.target.closest("button"); if (b) lsShow(+b.dataset.i); });
    document.getElementById("ls-notes").addEventListener("click", e => {
      const b = e.target.closest("button"); if (!b) return;
      if (b.dataset.d) { lsShow(LS.step + +b.dataset.d); document.getElementById("ls-htr").scrollIntoView({ block: "start", behavior: "smooth" }); }
      if (b.hasAttribute("data-open-all")) lsFold(true);
    });
    const fold = document.getElementById("ls-fold");
    fold.hidden = false;
    fold.addEventListener("click", () => lsFold(fold.getAttribute("aria-expanded") !== "true"));
    lsFold(false);
  }
  if (!(keep && same)) lsBuild(g);
  else {   // the line updated: redraw the header picture only
    const head = document.querySelector("#learn-1 .learn-ex"), pane = document.querySelector('#ls-pics [data-p="head"]');
    if (head && pane) { const c = head.cloneNode(true); c.querySelectorAll("[id]").forEach(el => el.removeAttribute("id")); pane.replaceChildren(c); }
  }
  lsShow(same ? LS.step : 0);
  lsPins();
}

// The old walkthrough: folded on screen, there in print
function lsFold(open) {
  const fold = document.getElementById("ls-fold");
  fold.setAttribute("aria-expanded", String(open));
  ["learn", "learn-breakdown"].forEach(id => { const el = document.getElementById(id); if (el) el.classList.toggle("ls-shut", !open); });
  const jump = document.querySelector(".learn-jump"); if (jump) jump.classList.toggle("ls-shut", !open);
  if (open) fold.scrollIntoView({ behavior: "smooth", block: "start" });
}
