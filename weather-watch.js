/* Weather watch (Jan 1, 2027; Ryan's call): the games with wind or rain in the forecast, in one panel
   under the controls row on This Week's Matchups and under the sport buttons on the home page.
   The same file in rhyman7/nfl, rhyman7/cfb and rhyman7.github.io: change all three together.
   Information only: it reads the Open-Meteo forecast the page already loads, and nothing here
   reaches the model, a pick or a stake.

   Wind:  10+ mph at the hour nearest kickoff (where the value boards start counting wind; 15+ amber).
   Rain:  a 50%+ chance in any hour from kickoff through three hours later, or 2+ mm of rain or any
          snow over those four hours (the boards' "wet game", WET_RAIN and WET_SNOW).
   A college game with no kickoff time yet uses the day's highest wind and chance.

   wwRead(forecast, start, tbd)  one Open-Meteo location -> {wind, gust, pop, mm, snow}, or null
   wwDraw(host, games)           games: {label, start: Date, tbd, href, outdoor, w}, not started ones
                                 only are used; w is wwRead's answer, null when there is no forecast */
var WW_WIND = 10, WW_WINDY = 15, WW_POP = 50, WW_MM = 2, WW_HOURS = 4, WW_SHOW = 6;
var WW_HOURLY = "wind_gusts_10m,precipitation,snowfall";      // added to the page's own hourly list

function wwRead(f, start, tbd) {
  if (!f || !f.hourly) return null;
  var i;
  if (tbd) {
    i = f.daily && f.daily.time ? f.daily.time.indexOf(start.toLocaleDateString("en-CA", { timeZone: "America/New_York" })) : -1;
    return i < 0 || f.daily.wind_speed_10m_max[i] == null ? null :
      { wind: Math.round(f.daily.wind_speed_10m_max[i]), gust: null, pop: f.daily.precipitation_probability_max[i], mm: 0, snow: 0 };
  }
  var h = f.hourly;
  i = (h.time || []).indexOf(new Date(Math.round(start.getTime() / 36e5) * 36e5).toISOString().slice(0, 16));
  if (i < 0 || h.wind_speed_10m[i] == null) return null;
  var part = function (k) { return (h[k] || []).slice(i, i + WW_HOURS).filter(function (x) { return x != null; }); };
  var sum = function (a) { return a.reduce(function (s, x) { return s + x; }, 0); }, pops = part("precipitation_probability");
  return { wind: Math.round(h.wind_speed_10m[i]), gust: h.wind_gusts_10m && h.wind_gusts_10m[i] != null ? Math.round(h.wind_gusts_10m[i]) : null,
    pop: pops.length ? Math.max.apply(null, pops) : null, mm: sum(part("precipitation")), snow: sum(part("snowfall")) };
}
function wwWet(w) { return w.pop >= WW_POP || w.mm >= WW_MM || w.snow > 0; }

function wwDraw(host, games) {
  if (!host) return;
  var now = Date.now(), open = host.querySelector(".ww-more[aria-expanded=true]");
  games = games.filter(function (g) { return g.outdoor && g.start.getTime() > now; });
  host.hidden = !games.length;
  if (!games.length) { host.innerHTML = ""; return; }
  var known = games.filter(function (g) { return g.w; });
  var windy = known.filter(function (g) { return g.w.wind >= WW_WIND; }).sort(function (a, b) { return b.w.wind - a.w.wind || a.start - b.start; });
  var wet = known.filter(function (g) { return wwWet(g.w); }).sort(function (a, b) { return (b.w.pop || 0) - (a.w.pop || 0) || a.start - b.start; });
  var hit = known.filter(function (g) { return g.w.wind >= WW_WIND || wwWet(g.w); }).length, n = known.length, miss = games.length - n;
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
  var s = function (k) { return k + " outdoor game" + (k === 1 ? "" : "s"); };
  var far = games.every(function (g) { return g.start.getTime() > now + 15 * 864e5; });
  var sub = !n ? (far ? "These games are too far ahead for a forecast." : "The forecast isn't available right now.")
    : (hit ? hit + " of " + s(n) + (hit === 1 ? " has" : " have") + " wind or rain in the forecast." : "No wind or rain in the forecast for " + s(n) + ".")
      + (miss ? " No forecast yet for " + miss + "." : "");
  var when = function (g) {
    return g.start.toLocaleDateString(undefined, { weekday: "short" }) + " " + (g.tbd ? "TBD" : g.start.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }));
  };
  var col = function (title, list, val, none) {
    return '<div><div class="ww-t">' + title + "</div>" + (list.map(function (g, i) {
      var tag = g.href ? "a" : "div";
      return "<" + tag + ' class="ww-r' + (i >= WW_SHOW ? " ww-x" : "") + '"' + (g.href ? ' href="' + esc(g.href) + '"' : "") + "><b>" + esc(g.label) + "</b><span>" + esc(when(g)) + "</span>" + val(g.w) + "</" + tag + ">";
    }).join("") || '<div class="ww-n">' + none + "</div>") + "</div>";
  };
  var extra = Math.max(0, windy.length - WW_SHOW) + Math.max(0, wet.length - WW_SHOW);
  host.className = "ww no-print" + (open && extra ? " ww-all" : "");
  host.innerHTML = '<div class="ww-h"><h2>Weather watch</h2><span>' + sub + "</span></div>" + (hit ? '<div class="ww-g">' +
    col("Wind, " + WW_WIND + "+ mph at kickoff", windy, function (w) {
      return '<span class="ww-v' + (w.wind >= WW_WINDY ? " ww-hi" : "") + '">' + w.wind + " mph" + (w.gust != null && w.gust > w.wind ? ", gusts " + w.gust : "") + "</span>";
    }, "No games") +
    col("Rain or snow during the game", wet, function (w) {
      return '<span class="ww-v">' + (w.pop == null ? "" : w.pop + "% ") + (w.snow > 0 ? "snow" : "rain") + (w.snow > 0 || w.mm < WW_MM ? "" : ", " + (w.mm / 25.4).toFixed(1) + " in") + "</span>";
    }, "No games") + "</div>" : "") +
    (extra ? '<button type="button" class="ww-more" aria-expanded="' + !!open + '">' + (open ? "Show fewer" : "Show " + extra + " more") + "</button>" : "");
  var b = host.querySelector(".ww-more");
  if (b) b.addEventListener("click", function () {
    var on = host.classList.toggle("ww-all");
    b.setAttribute("aria-expanded", on); b.textContent = on ? "Show fewer" : "Show " + extra + " more";
  });
}

(function () {
  var st = document.createElement("style");
  st.textContent = "@media print{.ww{display:none!important}}" +
    ".ww[hidden]{display:none}.ww{background:var(--wgb-panel);border:1px solid var(--wgb-border);border-radius:var(--wgb-radius-card);margin:14px 0 18px;overflow:hidden;text-align:left}" +
    ".ww-h{display:flex;flex-wrap:wrap;gap:2px 10px;align-items:baseline;padding:11px 14px}.ww-h h2{margin:0;font-size:15px;line-height:1.4;color:var(--wgb-text)}.ww-h span{font-size:13px;color:var(--wgb-dim)}" +
    ".ww-g{display:grid;grid-template-columns:1fr 1fr;border-top:1px solid var(--wgb-border)}.ww-g>div{padding:10px 14px 8px;min-width:0}.ww-g>div+div{border-left:1px solid var(--wgb-hair)}" +
    ".ww-t{font-size:13px;font-weight:700;color:var(--wgb-dim);margin-bottom:2px}" +
    ".ww-r{display:grid;grid-template-columns:minmax(104px,auto) 1fr auto;gap:10px;align-items:center;min-height:34px;font-size:14px;color:var(--wgb-dim);text-decoration:none;border-top:1px solid var(--wgb-hair)}.ww-t+.ww-r{border-top:0}" +
    ".ww-r b,.ww-v{color:var(--wgb-text)}.ww-v{font-weight:700;font-variant-numeric:tabular-nums;text-align:right}.ww-v.ww-hi{color:#ffc266}a.ww-r:hover b{text-decoration:underline}a.ww-r:focus-visible,.ww-more:focus-visible{outline:2px solid var(--wgb-text);outline-offset:-2px}" +
    ".ww-n{font-size:14px;color:var(--wgb-dim);padding:6px 0}.ww-x{display:none}.ww-all .ww-x{display:grid}" +
    ".ww-more{width:100%;min-height:40px;background:none;border:0;border-top:1px solid var(--wgb-hair);color:var(--wgb-accent);font:inherit;font-size:14px;font-weight:700;cursor:pointer}" +
    "@media(max-width:760px){.ww-g{grid-template-columns:1fr}.ww-g>div+div{border-left:0;border-top:1px solid var(--wgb-border)}.ww-r{min-height:44px;grid-template-columns:minmax(96px,auto) 1fr auto;gap:8px}}";
  document.head.appendChild(st);
})();
