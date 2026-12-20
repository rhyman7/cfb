"""Build the Weekly Matchup Report: who is set up for a good game, and who is not, in every
game of the current week, plus rankings across the slate (Best Overall Matchups with its record,
Most Likely to Score a TD, Highest Floors) and, when a team is coming off a bye, the Coming Off a Bye page
(data.json's byeTrends). The stats come from data/data.json and data/epa.json; the player
projections, matchup lifts and touchdown chances come from the value board's feed
(rhyman7/fb-value-board, docs/feed/<league>.json) when a checkout of it is next to this repo or
passed in (build_packets.py --value-board). Without the feed the report falls back to ranking each
player's matchup by the raw yards his opponent allows at his position.

The same file runs in both dashboards (rhyman7/cfb and rhyman7/nfl); it detects the league
from the shape of data.json.

Writes (into --out, default pdf/):
  report.html          the report, ready for headless Chrome (landscape letter)
  report-games.json    the game ids in report order, for build_packets.py
In the college postseason (week 20) there are two reports, Bowls and Playoff, each with only its own
games and teams: the first with games is report.*, the second report-playoff.* (Dec 18, 2026).
With --pdf it also renders report.pdf (needs playwright + chromium).

Run from the repo root:  python scripts/build_report.py [--pdf] [--out DIR]
"""
import argparse
import html
import json
import math
import re
import statistics as st
import subprocess
import sys
from datetime import datetime, timezone
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parent.parent
ET = ZoneInfo("America/New_York")
E = html.escape
MINUS = "−"
# injury designations that keep a player out of the picks (Q stays in, tagged)
INJ_OUT = {"O": "out", "D": "doubtful", "IR": "on IR", "PUP": "on PUP", "SUSP": "suspended"}
INJ_CODE = {"out": "O", "doubtful": "D", "questionable": "Q", "injured reserve": "IR", "physically unable to perform": "PUP",
            "pup": "PUP", "suspension": "SUSP", "suspended": "SUSP"}
FONT_LINK = '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,400..800&display=swap">'


# ---------------------------------------------------------------- formatting
# NFL playoff weeks (19-22) and the college postseason (20) by name, as the sites show them
NFL_ROUNDS = {19: "Wild Card", 20: "Divisional", 21: "Conference", 22: "Super Bowl"}


# The college postseason is two reports, like the site's two tabs (Ryan, Dec 18, 2026): Bowls and
# Playoff. Each holds only its own games and its own teams' players; nothing is shared between them.
CFB_POST_WEEK = 20
PARTS = {"bowls": "Bowls", "playoff": "Playoff"}


def week_label(league, week, part=None):
    if league == "nfl" and week in NFL_ROUNDS:
        return NFL_ROUNDS[week]
    if league == "cfb" and week == CFB_POST_WEEK:
        return PARTS.get(part, "Bowls & Playoff")
    return f"Week {week}"


def part_games(games, part):
    """The games of one postseason report. A Playoff game joins once both of its teams are set."""
    if part is None:
        return list(games)
    out = []
    for g in games:
        mine = "bowls" if g.get("round") in (None, "Bowl") else "playoff"
        if mine == part and not (g["away"].get("tbd") or g["home"].get("tbd")):
            out.append(g)
    return out


def report_parts(D):
    """[None] for an ordinary week (one report). For the college postseason, the parts with a game to print."""
    if not (D.league == "cfb" and D.week == CFB_POST_WEEK):
        return [None]
    return [p for p in PARTS if part_games(D.games, p)] or [None]


def is_playoff(league, week, part=None):
    """A playoff report: the season-record pages (every team's past picks) are left out of it."""
    return part == "playoff" or (league == "nfl" and week in NFL_ROUNDS)


def num(x):
    return f"{x:.2f}".rstrip("0").rstrip(".")


def half_up(x):
    return num(float(Decimal(str(x)).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP)))


def norm_name(n):  # same as normName() in the NFL site's common.js
    return re.sub(r"[^a-z]", "", re.sub(r"\b(jr|sr|ii|iii|iv|v)\b\.?", "", str(n or "").lower()))


def vb_norm(n):  # same as vbNorm() in the sites' JS and nflmodel/dashfeed.norm on the value board
    s = re.sub(r"[^a-z ]", "", str(n or "").lower().replace("-", " "))
    return " ".join(w for w in s.split() if w not in {"jr", "sr", "ii", "iii", "iv", "v"})


def load_feed(vb, league, season, week):
    """The value board's feed for this league and week, or None. The board moves on to the next week
    before this week's last game, so its last feed for the week it left (`<league>_prev.json`) is
    tried second (Nov 14, 2026)."""
    for name in (f"{league}.json", f"{league}_prev.json"):
        try:
            f = json.loads((Path(vb) / "docs" / "feed" / name).read_text(encoding="utf-8"))
        except Exception:
            continue
        if f.get("season") == season and f.get("week") == week and f.get("players"):
            return f
    return None


def load_tracker(vb, league, season):
    """The value board's TD scorer tracker (docs/feed/td_tracker_<league>.json), or None."""
    try:
        t = json.loads((Path(vb) / "docs" / "feed" / f"td_tracker_{league}.json").read_text(encoding="utf-8"))
    except Exception:
        return None
    return t if t.get("season") == season and t.get("weeks") else None


# Highest Floors: each list is (position, the value board's floor key, heading)
FLOOR_LISTS = [("QB", "pass", "QB passing yards"), ("QB", "rush", "QB rushing yards"),
               ("RB", "rush", "RB rushing yards"), ("RB", "rr", "RB rushing + receiving yards"),
               ("WR", "rec", "WR receiving yards"), ("TE", "rec", "TE receiving yards")]
FLOOR_N = 15


def load_floors(vb, league, season, week, teams, strict=False):
    """The value board's every-game floors (players[].floor in docs/data.json, docs/cfb/data.json)
    for this week's players, as {(pos, key): [rows]} with the FLOOR_N highest first, or None.
    Players the board has ruled out (its teams' out lists, or an Out/Doubtful/IR status) are left out."""
    try:
        d = json.loads((Path(vb) / "docs" / ("cfb/data.json" if league == "cfb" else "data.json")).read_text(encoding="utf-8"))
    except Exception:
        return None
    if (d.get("meta") or {}).get("season") != season:
        return None
    P = (d.get("players") or {}).get("players") or []
    pre = f"{season}_{int(week):02d}_"
    outs = {(t.get("team"), vb_norm(o.get("name"))) for t in (d["players"].get("teams") or []) for o in (t.get("out") or [])}

    def ruled_out(p):
        if str(p.get("status") or "").lower().startswith(("out", "doubtful", "injured reserve", "ir", "suspend")):
            return True
        w = str(p.get("name") or "").split()
        short = vb_norm(w[0][:1] + " " + " ".join(w[1:])) if len(w) > 1 else None   # the college out lists say "H. Hendrix"
        return (p.get("team"), vb_norm(p.get("name"))) in outs or (p.get("team"), short) in outs

    week_ps = [p for p in P if str(p.get("game") or "").startswith(pre) and p.get("floor")]
    mine = [p for p in week_ps if p.get("team") in teams]
    # the board's team codes should match the report's; if none do, use the whole week. A postseason
    # part (strict) never falls back: its lists hold its own teams or nothing.
    week_ps = mine if strict else (mine or week_ps)
    # quarterbacks: only each team's projected starter (most projected pass attempts), as the report's listed QB
    qb1 = {}
    for p in week_ps:
        if p.get("pos") == "QB" and not ruled_out(p):
            att = (p.get("proj") or {}).get("pass_att") or 0
            if att > 0 and att > qb1.get(p["team"], (None, 0))[1]:
                qb1[p["team"]] = (p["name"], att)
    out, dropped = {}, 0
    for pos, key, _ in FLOOR_LISTS:
        rows = []
        for p in week_ps:
            f = (p.get("floor") or {}).get(key)
            if p.get("pos") != pos or not f or f.get("floor") is None:
                continue
            if ruled_out(p):
                dropped += 1
                continue
            if pos == "QB" and qb1.get(p["team"], (None,))[0] != p["name"]:
                continue
            rows.append(dict(name=p["name"], team=p["team"], floor=f["floor"], g=f.get("g"), avg=f.get("avg") or 0))
        rows.sort(key=lambda r: (-r["floor"], -r["avg"], r["name"]))
        out[(pos, key)] = rows[:FLOOR_N]
    print(f"  report: floors for {len(week_ps)} players; {dropped} ruled-out entries left out")
    return out if any(out.values()) else None


def american(x):
    return "—" if x is None else (f"+{x:.0f}" if x > 0 else f"{x:.0f}")


def money(x):
    return f"+${x:,.2f}" if x > 0 else (f"−${-x:,.2f}" if x < 0 else "$0.00")


def tracker_html(T, league_name, week):
    """The Touchdown tracker page: last finished week's top 10 as cards (board chance, DraftKings and
    FanDuel prices, the result) and the season as rows of dots."""
    done = [w for w in T["weeks"] if w["complete"] and w["week"] < week]
    if not done:
        return ""
    last, top = done[-1], T.get("top", 10)
    cards = []
    for p in last["players"]:
        hit = bool(p["scored"])
        def bk(b, lab):
            v = p.get(b)
            return f'<span class="{"tk-best" if p.get("best") == {"dk": "draftkings", "fd": "fanduel"}[b] else ""}">{lab} {american(v)}</span>' if v is not None else ""
        odds = " ".join(x for x in (bk("dk", "DK"), bk("fd", "FD")) if x) or '<span class="dimc">no price</span>'
        ret = f'<div class="tk-ret {"w" if (p.get("ret10") or 0) > 0 else ""}">$10 → {money(p["ret10"])}</div>' if p.get("ret10") is not None else ""
        cards.append(f'<div class="tk-card{" hit" if hit else ""}"><div class="tk-rank">{p["rank"]}</div>'
                     f'<div class="tk-main"><div class="tk-name">{E(p["name"])}</div><div class="tk-meta">{E(p["team"])} {E(p["pos"])} vs {E(p["opp"])}</div>'
                     f'<div class="tk-odds">{odds}</div></div>'
                     f'<div class="tk-side"><div class="tk-pct">{p["chance"] * 100:.0f}%</div><div class="tk-res">{"✓ TD" if hit else "No TD"}</div>{ret}</div></div>')
    order = [c for i in range(5) for c in (cards[i:i + 1] + cards[i + 5:i + 6])]   # 1-5 down the left, 6-10 down the right
    rows = "".join(
        f'<div class="tk-row"><div class="tk-wk">{E(w.get("round") or "Week " + str(w["week"]))}</div><div class="tk-dots">'
        + "".join(f'<i class="{"on" if q["scored"] else ""}"></i>' for q in w["players"])
        + f'</div><div class="tk-sum"><b>{w["scored"]}</b> of {len(w["players"])} <span>exp {w["expected"]:.1f}</span></div></div>'
        for w in done)
    S, a, b = T["season_total"], T["spots_1_5"], T["spots_6_10"]
    pct = lambda x: f'{100 * x["scored"] / x["players"]:.0f}%' if x["players"] else "—"
    epct = lambda x: f'{100 * x["expected"] / x["players"]:.0f}%' if x["players"] else "—"
    bets = (f'<div class="tk-chip"><b>{money(S["net10"])}</b><div>$10 on each priced pick, at the better of DraftKings and FanDuel ({S["bets"]} bets)</div></div>'
            if S.get("bets") else "")
    rebuilt = [w["week"] for w in done if w.get("source") == "rebuilt"]
    note = ("Each dot is one spot on that week's list, left to right from #1 to #10; green means he scored a rushing or receiving touchdown. "
            "\"Expected\" adds up the board's chances. Prices are each book's anytime-TD odds before kickoff; the better one is bold. "
            + (f"Weeks {rebuilt[0]}–{rebuilt[-1]} are rebuilt from the board's projections (the chances weren't saved then)." if rebuilt else ""))
    return f'''<section class="tdsec tk" id="tdtracker">
  <div class="kicker">{league_name} · Touchdown tracker</div>
  <h1 class="h1s">Last week's top {top}: {last["scored"]} scored</h1>
  <p class="lede">How the {top} likeliest scorers on the Week {last["week"]} list did, and every week this season.</p>
  <div class="tk-grid">
    <div><div class="tk-sec">Week {last["week"]} · ranked by the board's TD chance</div><div class="tk-cards">{"".join(order)}</div></div>
    <div><div class="tk-sec">Season</div>
      <div class="tk-score"><div class="tk-big">{S["scored"]}<small> / {S["players"]}</small></div><div class="tk-exp">scored<br>expected {S["expected"]:.1f}</div></div>
      {rows}
      <div class="tk-chips"><div class="tk-chip"><b>{pct(a)}</b><div>Spots 1–5 scored (expected {epct(a)})</div></div>
      <div class="tk-chip"><b>{pct(b)}</b><div>Spots 6–10 scored (expected {epct(b)})</div></div>{bets}</div>
      <p class="tk-note">{note}</p>
    </div>
  </div>
</section>'''


# ---------------------------------------------------------------- Best Overall record
# data/best_overall.json keeps every week's Best Overall Matchups list as it stood at each team's
# kickoff, and what each pick then did against his own season average (his main yardage stat).
# The yardstick: other regulars beat their own average about 41% of the time, in both leagues
# (every week from Week 4, NFL 2013-2025 and college 2017-2025; Project doc
# claude/best-overall-matchups-analysis-2026-11-14.md).
BEST_BAR = 41
# The ladder a pick is shown and graded on: the books post no rushing + receiving ladder, so a back's is rushing yards.
LADDER_STAT = {"pass": ("pass_yds", "Pass yds", ("pYds",)), "scrim": ("rush_yds", "Rush yds", ("rYds",)), "rec": ("rec_yds", "Rec yds", ("recYds",))}
RUNG_NAMES = ("Main line", "1 rung down", "2 rungs down", "3 rungs down")
# Backtest of the rebuilt lists on DraftKings/FanDuel closing ladders (Project doc
# claude/best-overall-lower-rungs-check-2026-11-14.md): per rung (typical price, hit %, needed %, return %,
# other regulars' return %), then by position (picks, return at the main line, return two rungs down).
# `boost` (Project doc claude/best-overall-boosts-on-rungs-2026-11-14.md): per rung, the return with a 30% and a
# 50% profit boost, the boost that brings the return to zero, and the same for other regulars; `pos_be` is that
# break-even boost by position at the main line and two rungs down. None = profitable with no boost.
LADDER_BACKTEST = {
    "nfl": dict(span="2025", n=218, rungs=((-112, 45.6, 52.9, -13.7, -7.9), (-150, 54.6, 60.6, -9.5, -8.0), (-264, 67.1, 73.0, -8.1, -5.4), (-437, 76.0, 81.9, -7.2, -4.2)),
                pos=(("QB", 6, 57.6, 22.6), ("RB", 91, -14.8, -14.3), ("WR", 51, -5.3, -2.8), ("TE", 70, -24.3, -6.7)),
                boost=((-1.5, 6.7, 34, 18), (1.2, 8.4, 27, 22), (-0.7, 4.3, 33, 21), (-2.1, 1.2, 43, 23)),
                pos_be=(("QB", None, None), ("RB", 37, 63), ("WR", 12, 10), ("TE", 68, 27))),
    "cfb": dict(span="2024–2025", n=133, rungs=((-112, 53.4, 52.9, 0.9, -13.1), (-144, 55.8, 59.0, -6.1, -11.2), (-220, 64.8, 69.1, -6.6, -9.7), (-340, 76.5, 77.6, -1.7, -8.5)),
                pos=(("QB", 16, 41.5, 11.5), ("RB", 68, -8.3, -10.2), ("WR", 29, -2.2, -3.7), ("TE", 20, 3.9, -10.2)),
                boost=((15.1, 24.6, None, 32), (5.3, 13.0, 16, 32), (2.0, 7.7, 23, 36), (4.9, 9.3, 8, 44)),
                pos_be=(("QB", None, None), ("RB", 19, 36), ("WR", 5, 12), ("TE", None, 37))),
}


def odds_txt(p):
    return f'{"+" if p > 0 else MINUS}{abs(int(p))}'


def dec_odds(p):
    return 1 + p / 100 if p > 0 else 1 + 100 / (-p)


def ladder_row(c):
    """The row under a Best Overall pick: his ladder at each book, main line first, then the rungs below it."""
    lad = c.get("lad")
    if not lad:
        return ""
    books = "".join(f'<span class="ladb"><b>{lab}</b> ' + " · ".join(f'{num(l)} <i>{odds_txt(p)}</i>' for l, p in lad[b]) + '</span>'
                    for b, lab in (("dk", "DK"), ("fd", "FD")) if lad.get(b))
    return f'<tr class="lad"><td></td><td colspan="4"><span class="ladl">{LADDER_STAT[c["kind"]][1]} ladder</span>{books}</td></tr>'
BEST_ROWS = 32   # rows of the last week's list that fit the record page
BEST_YDS = {"pass": ("pYds",), "scrim": ("rYds", "recYds"), "rec": ("recYds",)}


def load_best_log(root, league, season):
    try:
        j = json.loads((Path(root) / "data" / "best_overall.json").read_text(encoding="utf-8"))
        if j.get("season") == season and j.get("league") == league and isinstance(j.get("weeks"), dict):
            return j
    except Exception:
        pass
    return dict(league=league, season=season, weeks={})


# College postseason (week 20; Ryan, Dec 20, 2026; Project doc claude/plan-bowls-out-of-record-2026-12-20.md):
# a pick is kept per game, keyed "TEAM|ESPN game id", so a Playoff team's later round no longer
# overwrites its earlier pick, and graded from the value board's frozen week-20 box scores
# (docs/cfb/archive/<season>_w20.json "actuals"), because the dashboard's game logs stop at the
# regular season. Each pick carries its `round`; a bowl pick also `bowl: 1`. Bowl picks are graded
# but left out of every Best Overall record (college bowls never count; Playoff games do).
POST_STATS = {"pYds": "pass_yds", "rYds": "rush_yds", "recYds": "rec_yds"}


def postseason(D):
    return D.league == "cfb" and D.week == CFB_POST_WEEK


def load_post_box(vb, league, season):
    """{"final": {ESPN game id}, "box": {(game id, athlete id): {pYds, rYds, recYds}}} from the value
    board's frozen college week-20 archive, or None when it isn't there."""
    if league != "cfb" or not vb:
        return None
    try:
        a = json.loads((Path(vb) / "docs" / "cfb" / "archive" / f"{season}_w{CFB_POST_WEEK}.json").read_text(encoding="utf-8"))
    except Exception:
        return None
    games, final, box = a.get("games") or {}, set(), {}
    for key, ps in (a.get("actuals") or {}).items():
        gid = str((games.get(key) or {}).get("game_id") or "")
        if not gid:
            continue
        final.add(gid)
        for aid, s in (ps or {}).items():
            box[(gid, str(aid))] = {f: s.get(v, 0) or 0 for f, v in POST_STATS.items()}
    return {"final": final, "box": box}


def _post_rekey(picks, D):
    """Week-20 picks logged before Dec 20, 2026 were keyed by team only. Give each the game it was
    logged for: the team's first week-20 game kicking off after the pick was written."""
    ab_games = {}
    for g in D.d.get("weekGames") or []:
        for s in ("away", "home"):
            side = g.get(s)
            ab = side.get("abbr") if isinstance(side, dict) else (D.T.get(side) or {}).get("abbr")
            if ab:
                ab_games.setdefault(ab, []).append(g)
    for ab in [k for k in picks if "|" not in k]:
        k = picks[ab]
        gs = sorted((g for g in ab_games.get(ab, []) if str(g.get("start", "")) >= str(k.get("at", "")).replace("Z", "")), key=lambda g: g["start"])
        if gs:
            g = gs[0]
            picks[f'{ab}|{g["id"]}'] = dict(picks.pop(ab), gid=str(g["id"]), round=g.get("round"), **({"bowl": 1} if g.get("round") == "Bowl" else {}))


def counts(k):
    """False for a pick that never counts toward a record: a college bowl pick (Dec 20, 2026)."""
    return not k.get("bowl")


def best_log_update(log, D, top, board, now=None, post=None):
    """Record this build's list for every team that hasn't kicked off; a team whose game has started
    keeps the pick it had at kickoff. Then grade any earlier pick whose game is in the data. In the
    college postseason a pick is kept per game and graded from `post` (load_post_box)."""
    now = now or datetime.now(timezone.utc)
    picks = log["weeks"].setdefault(str(D.week), {}).setdefault("picks", {})
    if postseason(D):
        _post_rekey(picks, D)
    cur = {c["team"]: (i, c) for i, (c, x) in enumerate(top, 1)}
    for g in D.games:
        try:
            ko = datetime.fromisoformat(str(g["start"]).replace("Z", "+00:00"))
            ko = ko if ko.tzinfo else ko.replace(tzinfo=timezone.utc)
        except Exception:
            continue
        if ko <= now:
            continue
        for s, o in (("away", "home"), ("home", "away")):
            ab = g[s]["abbr"]
            slot = f'{ab}|{g["id"]}' if postseason(D) else ab
            if ab not in cur:
                picks.pop(slot, None)
                continue
            i, c = cur[ab]
            # his average from his own game log, so the grade doesn't depend on which of the team's tables list him
            # (a quarterback's is his per-start average, already worked out for the list)
            gl = [sum(x.get(f, 0) or 0 for f in BEST_YDS[c["kind"]]) for x in D.GL.get(c["log"], []) if x.get("w", 0) < D.week]
            picks[slot] = dict(rk=i, name=c["name"], pos=c["pos"], opp=g[o]["abbr"], log=c["log"], kind=c["kind"],
                             avg=round(sum(gl) / len(gl), 1) if gl and c["kind"] != "pass" else round(c["avg"], 1), proj=round(c["proj"], 1) if board and c.get("proj") else None,
                             v="board" if board else "rank", at=now.strftime("%Y-%m-%dT%H:%MZ"))
            if postseason(D):
                picks[slot].update(gid=str(g["id"]), round=g.get("round"), **({"bowl": 1} if g.get("round") == "Bowl" else {}))
            if c.get("lad"):
                picks[slot]["lad"] = c["lad"]
    for wk, w in log["weeks"].items():
        for ab, k in w.get("picks", {}).items():
            if k.get("res"):
                continue
            if k.get("gid"):    # college postseason: the value board's box score for that game
                if not post or k["gid"] not in post["final"]:
                    continue
                e = post["box"].get((k["gid"], str(k["log"]).split("|")[-1]))
                if e is None:
                    k["res"] = "dnp"
                else:
                    k["y"] = sum(e.get(f, 0) or 0 for f in BEST_YDS[k["kind"]])
                    k["ly"] = sum(e.get(f, 0) or 0 for f in LADDER_STAT[k["kind"]][2])
                    k["res"] = "beat" if k["y"] > k["avg"] else "miss"
                continue
            key = D.by_abbr.get(ab)
            if not key or not any(x.get("w") == int(wk) for x in D.team_games(key)):
                continue   # his team's game isn't in the data yet
            e = next((x for x in D.GL.get(k["log"], []) if x.get("w") == int(wk)), None)
            if e is None:
                k["res"] = "dnp"
            else:
                k["y"] = sum(e.get(f, 0) or 0 for f in BEST_YDS[k["kind"]])
                k["ly"] = sum(e.get(f, 0) or 0 for f in LADDER_STAT[k["kind"]][2])   # the stat his ladder is on
                k["res"] = "beat" if k["y"] > k["avg"] else "miss"
    return log


def ladder_stats(picks):
    """Per rung 0-3: picks, hit rate, break-even rate and flat-bet return on overs. A pick's books are averaged."""
    out = []
    for r in range(4):
        hit = need = ret = n = prof = loss = 0
        for k in picks:
            rows = [(k["ly"] > b[r][0], dec_odds(b[r][1])) for b in (k.get("lad") or {}).values() if len(b) > r and k["ly"] != b[r][0]]
            if not rows:
                continue
            n += 1
            hit += sum(h for h, d in rows) / len(rows)
            need += sum(1 / d for h, d in rows) / len(rows)
            ret += sum((d - 1) if h else -1 for h, d in rows) / len(rows)
            prof += sum((d - 1) for h, d in rows if h) / len(rows)   # a profit boost multiplies this
            loss += sum(1 for h, d in rows if not h) / len(rows)
        out.append(dict(n=n, hit=100 * hit / n, need=100 * need / n, ret=100 * ret / n, b30=100 * (prof * 1.3 - loss) / n, b50=100 * (prof * 1.5 - loss) / n,
                        be=(100 * (loss / prof - 1) if prof > 0 else float("inf"))) if n else dict(n=0))
    return out


def best_track_html(log, top, league_name):
    """How this week's picks did in the earlier weeks they made the list. Only those weeks count: a week
    he was not on the list is not in his numbers."""
    frac = lambda h, n: "—" if not n else f'{int(h) if float(h).is_integer() else (str(int(h)) if int(h) else "") + "½"} of {n}'
    past = {}
    for wk, w in sorted(log["weeks"].items(), key=lambda kv: int(kv[0])):
        for k in w.get("picks", {}).values():
            if k.get("res") in ("beat", "miss") and counts(k):
                past.setdefault(k["log"], []).append((int(wk), k))
    rows, tot = "", dict(n=0, avg=0, pn=0, pb=0, r=[[0, 0] for _ in range(4)])
    for i, (c, x) in enumerate(top, 1):
        who = f'<td class="n">{i}</td><td><b>{E(c["name"])}</b> <span class="tag">{E(c["team"])} {c["pos"]}</span></td>'
        ps = past.get(c["log"], [])
        if not ps:
            rows += f'<tr>{who}<td colspan="7" class="bo-first">First time on the list this season</td></tr>'
            continue
        pj = [k for _, k in ps if k.get("proj")]
        rung = []
        for r in range(4):
            hs = []
            for _, k in ps:
                b = [k["ly"] > lad[r][0] for lad in (k.get("lad") or {}).values() if len(lad) > r and "ly" in k and k["ly"] != lad[r][0]]
                if b:
                    hs.append(sum(b) / len(b))
            rung.append((sum(hs), len(hs)))
            tot["r"][r][0] += sum(hs); tot["r"][r][1] += len(hs)
        nb, pb = sum(k["res"] == "beat" for _, k in ps), sum(k["y"] > k["proj"] for k in pj)
        tot["n"] += len(ps); tot["avg"] += nb; tot["pn"] += len(pj); tot["pb"] += pb
        rows += (f'<tr>{who}<td>{", ".join(str(wk) for wk, _ in ps)}</td><td class="r"><b>{frac(nb, len(ps))}</b></td><td class="r">{frac(pb, len(pj))}</td>'
                 + "".join(f'<td class="r">{frac(h, n)}</td>' for h, n in rung) + '</tr>')
    if not tot["n"]:
        return ""
    rows += (f'<tr class="bo-tot"><td></td><td><b>All of this week\'s picks</b></td><td></td><td class="r"><b>{frac(tot["avg"], tot["n"])}</b></td><td class="r"><b>{frac(tot["pb"], tot["pn"])}</b></td>'
             + "".join(f'<td class="r"><b>{frac(round(h * 2) / 2, n)}</b></td>' for h, n in tot["r"]) + '</tr>')
    return f'''<section class="tdsec bo" id="besttrack">
  <div class="kicker">{league_name} · Best Overall Matchups</div>
  <h1 class="h1s">How this week's picks did when they made the list</h1>
  <p class="lede">Each player's record in the earlier weeks he was on this list, and only those weeks: against his own average going in, against the value board's projection, and as an over at the main line and one to three rungs below it.</p>
  <table class="tdt bo-tr{" bo-long" if len(top) > 16 else ""}"><thead><tr><th></th><th>Player</th><th>Weeks listed</th><th class="r">Beat his average</th><th class="r">Beat the projection</th><th class="r">Over main line</th><th class="r">1 rung down</th><th class="r">2 rungs down</th><th class="r">3 rungs down</th></tr></thead><tbody>{rows}</tbody></table>
  <p class="tk-note">Graded on his main yardage stat (passing for quarterbacks, rushing + receiving for backs, receiving for wide receivers and tight ends) for the average and the projection, and on his ladder stat for the rungs (a back's is rushing yards). A half is a rung he cleared at one book and not the other. A dash means no ladder was posted for him that week. A few weeks is not a record: read these as a log, not a rate.</p>
</section>'''


def best_ladder_html(log, league, league_name):
    """Best Overall on the ladder: the live record by rung, and the backtest it should be read against."""
    pct = lambda x: f"{x:.1f}%"
    sg = lambda x: f'{"+" if x >= 0 else MINUS}{abs(x):.1f}%'
    be = lambda x: "None" if x is None or x <= 0 else "No wins yet" if x == float("inf") else f"{x:.0f}%"
    graded = [k for w in log["weeks"].values() for k in w.get("picks", {}).values() if k.get("res") in ("beat", "miss") and k.get("lad") and "ly" in k and counts(k)]
    wks = sorted(int(wk) for wk, w in log["weeks"].items() if any(k.get("res") in ("beat", "miss") and k.get("lad") and "ly" in k and counts(k) for k in w.get("picks", {}).values()))
    if graded:
        st = ladder_stats(graded)
        live = "".join(f'<tr><td><b>{RUNG_NAMES[r]}</b></td><td class="r">{v["n"]}</td><td class="r">{pct(v["hit"])}</td><td class="r">{pct(v["need"])}</td><td class="r"><b>{sg(v["ret"])}</b></td></tr>'
                       for r, v in enumerate(st) if v["n"])
        liveb = "".join(f'<tr><td><b>{RUNG_NAMES[r]}</b></td><td class="r">{sg(v["b30"])}</td><td class="r">{sg(v["b50"])}</td><td class="r"><b>{be(v["be"])}</b></td></tr>'
                        for r, v in enumerate(st) if v["n"])
        bypos = ""
        for pos in ("QB", "RB", "WR", "TE"):
            ps = ladder_stats([k for k in graded if (k["pos"] if k["pos"] != "FB" else "RB") == pos])
            if ps[0]["n"]:
                bypos += (f'<tr><td><b>{pos}</b></td><td class="r">{ps[0]["n"]}</td><td class="r">{pct(ps[0]["hit"])}</td><td class="r">{sg(ps[0]["ret"])}</td>'
                          f'<td class="r">{pct(ps[2]["hit"]) if ps[2]["n"] else "—"}</td><td class="r">{sg(ps[2]["ret"]) if ps[2]["n"] else "—"}</td></tr>')
        live_html = (f'<table class="tdt bo-l"><thead><tr><th>Rung</th><th class="r">Picks</th><th class="r">Hit</th><th class="r">Needed</th><th class="r">Return</th></tr></thead><tbody>{live}</tbody></table>'
                     f'<table class="tdt bo-l"><thead><tr><th>With a profit boost</th><th class="r">30% boost</th><th class="r">50% boost</th><th class="r">Boost to break even</th></tr></thead><tbody>{liveb}</tbody></table>'
                     f'<table class="tdt bo-l"><thead><tr><th>Position</th><th class="r">Picks</th><th class="r">Main: hit</th><th class="r">Return</th><th class="r">2 down: hit</th><th class="r">Return</th></tr></thead><tbody>{bypos}</tbody></table>'
                     f'<p class="tk-note">Week{"s" if len(wks) > 1 else ""} {wks[0]}{"–" + str(wks[-1]) if len(wks) > 1 else ""}: picks that had a ladder at DraftKings or FanDuel when they were logged. With this few picks the returns swing widely from week to week.</p>')
    else:
        live_html = '<p class="tk-note">No graded picks with a ladder yet. Each pick\'s ladder is saved when the list is built and graded once his game is in the data.</p>'
    T = LADDER_BACKTEST[league]
    price = lambda p: f'{"+" if p > 0 else MINUS}{abs(p)}'
    bt = "".join(f'<tr><td><b>{RUNG_NAMES[r]}</b></td><td class="r">{price(a)}</td><td class="r">{pct(h)}</td><td class="r">{pct(nd)}</td><td class="r"><b>{sg(rt)}</b></td><td class="r">{sg(o)}</td></tr>'
                 for r, (a, h, nd, rt, o) in enumerate(T["rungs"]))
    pbe = {pos: (m, t2) for pos, m, t2 in T["pos_be"]}
    bp = "".join(f'<tr><td><b>{pos}</b></td><td class="r">{n}</td><td class="r">{sg(m)}</td><td class="r">{sg(t2)}</td><td class="r">{be(pbe[pos][0])}</td><td class="r">{be(pbe[pos][1])}</td></tr>' for pos, n, m, t2 in T["pos"])
    bb = "".join(f'<tr><td><b>{RUNG_NAMES[r]}</b></td><td class="r">{sg(a)}</td><td class="r">{sg(b)}</td><td class="r"><b>{be(c)}</b></td><td class="r">{be(o)}</td></tr>' for r, (a, b, c, o) in enumerate(T["boost"]))
    return f'''<section class="tdsec tk bo" id="bestladder">
  <div class="kicker">{league_name} · Best Overall on the ladder</div>
  <h1 class="h1s">Lower rungs win more often, not more money</h1>
  <p class="lede">How Best Overall picks do as overs at the main line and one to three rungs below it at DraftKings and FanDuel. "Needed" is the break-even rate at the posted prices; return is a flat bet on every over, then the same bets with a profit boost.</p>
  <div class="tk-grid">
    <div><div class="tk-sec">This season, as logged</div>{live_html}</div>
    <div><div class="tk-sec">Backtest · {T["span"]} closing ladders · {T["n"]} picks</div>
      <table class="tdt bo-l"><thead><tr><th>Rung</th><th class="r">Price</th><th class="r">Hit</th><th class="r">Needed</th><th class="r">Return</th><th class="r">Other regulars</th></tr></thead><tbody>{bt}</tbody></table>
      <table class="tdt bo-l"><thead><tr><th>With a profit boost</th><th class="r">30% boost</th><th class="r">50% boost</th><th class="r">Boost to break even</th><th class="r">Other regulars</th></tr></thead><tbody>{bb}</tbody></table>
      <table class="tdt bo-l"><thead><tr><th>Position</th><th class="r">Picks</th><th class="r">Return, main</th><th class="r">Return, 2 down</th><th class="r">Break-even boost, main</th><th class="r">2 down</th></tr></thead><tbody>{bp}</tbody></table>
      <p class="tk-note">At every rung the price moves at least as far as the hit rate. Quarterbacks are the only winning group, on very few picks. A back is graded on his rushing-yards ladder: the books post none for rushing + receiving, which is what the list picks him on. Closing prices; a player's two books are averaged. <b>Boosts:</b> a profit boost multiplies the profit on a win, so it does the most at the main line and the least on the low rungs, where there is little profit to multiply. "Boost to break even" is the size at which a flat bet on every pick returns zero ("None" means the bets were ahead with no boost); a boost's minimum-odds rule or stake cap is not counted.</p>
    </div>
  </div>
</section>'''


def best_record_html(log, league_name, week):
    """The Best Overall record page: the last graded week's list with what each pick did, and the season."""
    done = []
    for wk, w in sorted(log["weeks"].items(), key=lambda kv: int(kv[0])):
        ps = sorted(((ab, k) for ab, k in w.get("picks", {}).items() if counts(k)), key=lambda kv: kv[1]["rk"])
        if int(wk) < week and ps and all(k.get("res") for _, k in ps):
            done.append((int(wk), w, ps))
    if not done:
        return ""
    graded = [k for _, _, ps in done for _, k in ps if k["res"] != "dnp"]
    if not graded:
        return ""
    rate = lambda ks: f'{100 * sum(k["res"] == "beat" for k in ks) / len(ks):.0f}%' if ks else "—"
    tot = lambda ks, f="y": sum(k[f] for k in ks) / sum(k["avg"] for k in ks) - 1
    sgn = lambda x: f'{"+" if x >= 0 else MINUS}{abs(x) * 100:.0f}%'
    lw, lwk, lps = done[-1]
    body = "".join(
        f'<tr class="{k["res"]}"><td class="n">{k["rk"]}</td><td><b>{E(k["name"])}</b> <span class="tag">{E(ab.split("|")[0])} {k["pos"]}</span></td><td>{E(k["opp"])}</td>'
        f'<td class="r">{num(k["avg"])}</td><td class="r">{num(round(k["proj"])) if k.get("proj") else "—"}</td>'
        + (f'<td class="r"><b>{num(k["y"])}</b></td><td class="bo-res">{"✓ Beat it" if k["res"] == "beat" else "Under"}</td>' if k["res"] != "dnp"
           else '<td class="r">—</td><td class="bo-res">Did not play</td>') + '</tr>'
        for ab, k in lps[:BEST_ROWS])
    more = (f'<p class="tk-note">Plus {len(lps) - BEST_ROWS} more lower on the list ({sum(k["res"] == "beat" for _, k in lps[BEST_ROWS:])} beat their average). '
            f'A week runs past {"15" if league_name == "NFL" else "22"} because the list is redrawn as games finish and projections move, and each team\'s pick is taken at its own kickoff.</p>') if len(lps) > BEST_ROWS else ""
    rows = ""
    for wk, w, ps in done:
        g = [k for _, k in ps if k["res"] != "dnp"]
        vs = {k["v"] for _, k in ps}
        rows += (f'<div class="tk-row"><div class="tk-wk">Week {wk}</div><div class="tk-dots bo-dots">'
                 + "".join(f'<i class="{"on" if k["res"] == "beat" else "na" if k["res"] == "dnp" else ""}"></i>' for _, k in ps)
                 + f'</div><div class="tk-sum"><b>{sum(k["res"] == "beat" for k in g)}</b> of {len(g)}'
                 + (f' <span>{"fallback" if vs == {"rank"} else "part fallback"}</span>' if "rank" in vs else "") + '</div></div>')
    bd, fb = [k for k in graded if k["v"] == "board"], [k for k in graded if k["v"] == "rank"]
    bp = [k for k in bd if k.get("proj")]
    chips = (f'<div class="tk-chip"><b>{rate(bd)}</b><div>Value board version ({len(bd)} picks)</div></div>'
             f'<div class="tk-chip"><b>{rate(fb)}</b><div>Fallback version, by defense rank ({len(fb)} picks)</div></div>') if fb else \
            ("" if bp else f'<div class="tk-chip"><b>{sgn(tot(graded))}</b><div>Their total yards against their averages</div></div>')
    if bp:
        chips += (f'<div class="tk-chip"><b>{sgn(tot(bp))}</b><div>What the value board\'s picks did against their averages; the board projected '
                  f'{sgn(tot(bp, "proj"))}.' + (f' All {len(graded)} picks: {sgn(tot(graded))}.' if fb else "") + '</div></div>')
    printed = [wk for wk, w, _ in done if w.get("source") == "printed"]
    rebuilt = [wk for wk, w, _ in done if w.get("source") == "rebuilt"]
    span = lambda ws: f"Week{'s' if len(ws) > 1 else ''} {ws[0]}{'–' + str(ws[-1]) if len(ws) > 1 else ''} {'were' if len(ws) > 1 else 'was'}"
    dnp = sum(k["res"] == "dnp" for _, _, ps in done for _, k in ps)
    note = (f"Each pick is the list as it stood at his team's kickoff, graded on his main yardage stat (passing for quarterbacks, rushing + receiving for backs, "
            f"receiving for wide receivers and tight ends) against his per-game average going in. Each dot is one spot on that week's list, from #1; green means he beat his average"
            + (f", a dashed dot did not play ({dnp} this season, not counted)" if dnp else "") + ". "
            f"The bar is about {BEST_BAR}%, not 50%: that is how often every other regular beats his own average. "
            + (f"{span(printed)} read back from the printed reports. " if printed else "")
            + (f"{span(rebuilt)} rebuilt with today's rules (the value board version, with backs' receiving yards counted) from the stats and board projections as they stood before each kickoff. " if rebuilt else "")
            + ("Fallback weeks ranked the list by how soft the defense is, because the value board's projections weren't there when the report was built." if fb else ""))
    nb = sum(k["res"] == "beat" for k in graded)
    return f'''<section class="tdsec tk bo" id="bestrecord">
  <div class="kicker">{league_name} · Best Overall record</div>
  <h1 class="h1s">{nb} of {len(graded)} have beaten their average</h1>
  <p class="lede">How each week's Best Overall list did against the players' own season averages. Other regulars beat theirs about {BEST_BAR}% of the time.</p>
  <div class="tk-grid">
    <div><div class="tk-sec">Week {lw} list · {sum(k["res"] == "beat" for _, k in lps)} of {sum(k["res"] != "dnp" for _, k in lps)} beat their average</div>
      <table class="tdt bo-t{" bo-xl" if len(lps) > 23 else " bo-long" if len(lps) > 16 else ""}"><thead><tr><th></th><th>Player</th><th>Opp</th><th class="r">His avg</th><th class="r">Board</th><th class="r">Actual</th><th></th></tr></thead><tbody>{body}</tbody></table>{more}</div>
    <div><div class="tk-sec">Season</div>
      <div class="tk-score"><div class="tk-big">{rate(graded)}</div><div class="tk-exp">beat their own average<br>{nb} of {len(graded)} picks · the bar is about {BEST_BAR}%</div></div>
      {rows}
      <div class="tk-chips">{chips}</div>
      <p class="tk-note">{note}</p>
    </div>
  </div>
</section>'''


def clip(x, a, b):
    return max(a, min(b, x))


def tg(x):
    return "no TDs" if float(num(x)) == 0 else f"{num(x)} TD{'' if float(num(x)) == 1 else 's'}/G"


def art(x):
    return "an" if num(x).startswith(("8", "11", "18")) else "a"


# ---------------------------------------------------------------- data, normalized for both leagues
class Data:
    def __init__(self, d):
        self.d = d
        self.T = d["teams"]
        self.GL = d.get("gameLogs", {})
        self.LA = d["leagueAverage"]
        self.NT = len(self.T)
        self.league = "cfb" if "weekGames" in d else "nfl"
        self.week = d["currentWeek"] if self.league == "cfb" else d["schedule"]["week"]
        self.through = d.get("throughWeek")
        self.by_abbr = {t["abbr"]: n for n, t in self.T.items()}
        self.games = self._games()
        self.POS_AVG = {k: st.mean(t["defVsPosition"][k]["td"] for t in self.T.values()) for k in ("rb", "recRb", "te", "wr")}
        self.inj, self.inj_src, self.inj_at = {}, None, None

    def load_injuries(self, path):
        """Injury designations from data/injuries.json, as {log key: {"s", "what"}}.
        CFB: players keyed by log key (scripts/injuries.py; stale entries and Probable are skipped).
        NFL: ESPN's shape, teams with injured players by name (scripts/fetch_espn_injuries.py)."""
        try:
            j = json.loads(Path(path).read_text(encoding="utf-8"))
        except Exception:
            return
        out = {}
        if isinstance(j.get("players"), dict):
            for k, e in j["players"].items():
                if e.get("s") in ("O", "D", "Q") and not e.get("stale"):
                    out[k] = dict(s=e["s"], what=e.get("injury") or "")
        elif isinstance(j.get("injuries"), list):
            by = {}
            for grp in j["injuries"]:
                for it in grp.get("injuries") or []:
                    s = INJ_CODE.get(str(it.get("status") or "").strip().lower())
                    nm = norm_name((it.get("athlete") or {}).get("displayName"))
                    det = it.get("details") or {}
                    if s and nm and grp.get("displayName"):
                        by[(grp["displayName"], nm)] = dict(s=s, what=det.get("type") if isinstance(det.get("type"), str) else "")
            for name, t in self.T.items():
                for sec in ("passing", "rushing", "receiving"):
                    for r in t[sec]:
                        e = by.get((name, norm_name(r["player"])))
                        if e:
                            out[r["log"]] = e
        else:
            return
        self.inj, self.inj_src, self.inj_at = out, j.get("source") or "injury report", j.get("generatedAt")

    def team_games(self, key):
        if self.league == "cfb":
            return self.d["teamGames"].get(key, [])
        return self.T[key].get("games", [])

    def _side(self, g, s):
        if self.league == "cfb":
            x = g[s]
            return dict(key=x.get("key") if x.get("key") in self.T else None, name=x["name"], abbr=x.get("abbr") or x["name"][:4].upper(),
                        rank=x.get("rank"), record=x.get("record") or "", qb=x.get("qb") or "", tbd=bool(x.get("tbd")))
        name = g[s]
        t = self.T.get(name)
        r = t["record"] if t else {}
        rec = f'{r.get("w", 0)}-{r.get("l", 0)}' + (f'-{r["t"]}' if r.get("t") else "") if t else ""
        return dict(key=name if t else None, name=name, abbr=t["abbr"] if t else name[:3].upper(), rank=None, record=rec,
                    qb=g.get(f"{s}Qb") or "")

    def _games(self):
        out = []
        if self.league == "cfb":
            src = [g for g in self.d["weekGames"] if not g.get("completed")]
            for g in src:
                out.append(dict(id=g["id"], start=g["start"], away=self._side(g, "away"), home=self._side(g, "home"),
                                spread=g.get("spread"), total=g.get("total"), lineOpen=g.get("lineOpen") or {},
                                venue=g.get("venue") or "", city=g.get("city") or "", indoor=bool(g.get("indoor")),
                                neutral=bool(g.get("neutral")), flag="Conference game" if g.get("conferenceGame") else "",
                                tv=g.get("tv") or "", round=g.get("round")))
        else:
            for g in self.d["schedule"]["games"]:
                if g.get("awayScore") is not None:
                    continue
                sp = g.get("spread")
                lo = g.get("lineOpen") or {}
                out.append(dict(id=g["id"], start=g["start"], away=self._side(g, "away"), home=self._side(g, "home"),
                                # the NFL file stores the spread with home favored positive; flip to the CFB convention
                                spread=None if sp is None else -sp, total=g.get("total"),
                                lineOpen=dict(spread=None if lo.get("spread") is None else -lo["spread"], total=lo.get("total"), at=lo.get("at")),
                                venue=g.get("stadium") or "", city=g.get("city") or "",
                                indoor=bool(g.get("indoor")) or g.get("roof") in ("dome", "closed"),
                                neutral=bool(g.get("neutral")), flag="Division game" if g.get("divisional") else "", tv="",
                                lat=g.get("lat"), lon=g.get("lon"), round=g.get("round")))
        return out


# ---------------------------------------------------------------- kickoff forecast
# Outdoor games get the kickoff-hour forecast from Open-Meteo (free, no key), the same source and
# wording as the sites' weather.js: "Partly cloudy, 48° at kickoff, 10% chance of rain, wind 12 mph".
# Best-effort: any failure leaves the game without a forecast. Indoor games are skipped.
WX_API = "https://api.open-meteo.com/v1/forecast"
WX_GEO = "https://geocoding-api.open-meteo.com/v1/search"


def wx_code(c):
    if c == 0: return "Clear"
    if c == 1: return "Mostly clear"
    if c == 2: return "Partly cloudy"
    if c == 3: return "Cloudy"
    if c in (45, 48): return "Fog"
    if 51 <= c <= 57: return "Drizzle"
    if 61 <= c <= 67 or 80 <= c <= 82: return "Rain"
    if 71 <= c <= 77 or c in (85, 86): return "Snow"
    if c >= 95: return "Thunderstorms"
    return "Forecast"


def _get_json(url, params):
    import urllib.parse
    import urllib.request
    with urllib.request.urlopen(url + "?" + urllib.parse.urlencode(params), timeout=20) as r:
        return json.loads(r.read().decode("utf-8"))


US_STATES = dict(AL="Alabama", AK="Alaska", AZ="Arizona", AR="Arkansas", CA="California", CO="Colorado", CT="Connecticut",
                 DE="Delaware", DC="District of Columbia", FL="Florida", GA="Georgia", HI="Hawaii", ID="Idaho", IL="Illinois",
                 IN="Indiana", IA="Iowa", KS="Kansas", KY="Kentucky", LA="Louisiana", ME="Maine", MD="Maryland",
                 MA="Massachusetts", MI="Michigan", MN="Minnesota", MS="Mississippi", MO="Missouri", MT="Montana",
                 NE="Nebraska", NV="Nevada", NH="New Hampshire", NJ="New Jersey", NM="New Mexico", NY="New York",
                 NC="North Carolina", ND="North Dakota", OH="Ohio", OK="Oklahoma", OR="Oregon", PA="Pennsylvania",
                 RI="Rhode Island", SC="South Carolina", SD="South Dakota", TN="Tennessee", TX="Texas", UT="Utah",
                 VT="Vermont", VA="Virginia", WA="Washington", WV="West Virginia", WI="Wisconsin", WY="Wyoming", PR="Puerto Rico")


def _geocode(city, fetch=None):  # "Blacksburg, VA" -> (lat, lon); same rule as the CFB site's wxGeocode()
    name, _, region = (x.strip() for x in city.partition(","))
    state = US_STATES.get(region.upper())
    params = {"name": name, "count": 10, "language": "en", "format": "json"}
    if state:
        params["countryCode"] = "US"
    hits = (fetch or _get_json)(WX_GEO, params).get("results") or []
    hit = next((h for h in hits if h.get("admin1") == state), None) if state else (hits[0] if hits else None)
    return (round(hit["latitude"], 3), round(hit["longitude"], 3)) if hit else None


def kickoff_wx(games, fetch=_get_json):
    """{game id: "Partly cloudy, 48° at kickoff, 10% chance of rain, wind 12 mph"} for outdoor games."""
    out, now = {}, datetime.now(timezone.utc)
    todo = []
    for g in games:
        if g.get("indoor") or not g.get("start"):
            continue
        t = datetime.fromisoformat(g["start"].replace("Z", "+00:00"))
        if not (now.timestamp() - 6 * 3600 < t.timestamp() < now.timestamp() + 15 * 86400):
            continue
        ll = (g.get("lat"), g.get("lon"))
        if None in ll:
            try:
                ll = _geocode(g["city"], fetch) if g.get("city") else None
            except Exception:
                ll = None
        if ll:
            todo.append((g, ll, t))
    places = list({ll for _, ll, _ in todo})
    fc = {}
    for i in range(0, len(places), 20):
        chunk = places[i:i + 20]
        try:
            body = fetch(WX_API, {"latitude": ",".join(str(p[0]) for p in chunk), "longitude": ",".join(str(p[1]) for p in chunk),
                                  "hourly": "temperature_2m,precipitation_probability,weather_code,wind_speed_10m",
                                  "temperature_unit": "fahrenheit", "wind_speed_unit": "mph", "timezone": "GMT", "forecast_days": 16})
        except Exception as e:
            print(f"  report: forecast lookup failed ({e})")
            continue
        body = body if isinstance(body, list) else [body]
        for p, b in zip(chunk, body):
            if b and b.get("hourly"):
                fc[p] = b["hourly"]
    for g, ll, t in todo:
        h = fc.get(ll)
        if not h:
            continue
        key = datetime.fromtimestamp(round(t.timestamp() / 3600) * 3600, timezone.utc).strftime("%Y-%m-%dT%H:%M")
        try:
            i = h["time"].index(key)
        except ValueError:
            continue
        if h["temperature_2m"][i] is None:
            continue
        pop, wind = h["precipitation_probability"][i], h["wind_speed_10m"][i]
        out[g["id"]] = ", ".join(x for x in [wx_code(h["weather_code"][i]), f'{round(h["temperature_2m"][i])}° at kickoff',
                                             f"{pop}% chance of rain" if pop is not None else None,
                                             f"wind {round(wind)} mph" if wind is not None else None] if x)
    print(f"  report: kickoff forecast for {len(out)} of {len(todo)} outdoor games")
    return out


# ---------------------------------------------------------------- analysis
# A player is a good spot when the board projects his main stat this much above his season average
# (LIFT_FULL = the most it counts for); the old rank-based thresholds on m (+0.25 good, -0.35/-0.40
# tough) then read as about +6% and -9% to -10%.
LIFT_FULL = 0.25
CAP_KIND = {"QB": "pass", "RB": "rush", "WR": "rec", "TE": "rec"}


class Report:
    def __init__(self, D, feed=None, epa=None, capped=None):
        self.D = D
        self.CAP = capped["players"] if capped and capped.get("players") else None
        self.AMBER = (capped or {}).get("amber") or {}
        self.F = feed["players"] if feed else None
        self.EPA = epa["teams"] if epa and epa.get("teams") else None
        self.T, self.GL, self.LA, self.NT, self.POS_AVG = D.T, D.GL, D.LA, D.NT, D.POS_AVG
        self._fit()

    def _fit(self):
        X, Y = [], []
        for g in self.D.games:
            a, h = g["away"]["key"], g["home"]["key"]
            if g["spread"] is None or g["total"] is None or not a or not h:
                continue
            ta, th = self.T[a], self.T[h]
            X += [(ta["offense"]["ppg"] + th["defense"]["papg"]) / 2, (th["offense"]["ppg"] + ta["defense"]["papg"]) / 2]
            Y += [g["total"] / 2 + g["spread"] / 2, g["total"] / 2 - g["spread"] / 2]
        self.est_a, self.est_b = 6.4, 0.70
        if len(X) >= 10:
            mx, my = sum(X) / len(X), sum(Y) / len(Y)
            sxx = sum((x - mx) ** 2 for x in X)
            if sxx > 0:
                self.est_b = sum((x - mx) * (y - my) for x, y in zip(X, Y)) / sxx
                self.est_a = my - self.est_b * mx

    def est_pts(self, t, o):
        return self.est_a + self.est_b * (t["offense"]["ppg"] + o["defense"]["papg"]) / 2

    @staticmethod
    def implied(g):
        if g["spread"] is None or g["total"] is None:
            return None
        return g["total"] / 2 + g["spread"] / 2, g["total"] / 2 - g["spread"] / 2  # away, home

    def m_of(self, rank):  # -1 (stingiest) .. +1 (softest)
        return (rank - (self.NT + 1) / 2) / ((self.NT - 1) / 2)

    def team_att(self):
        """Pass attempts by (team, week), summed over the team's listed passers' game logs."""
        if not hasattr(self, "_team_att"):
            self._team_att = {}
            for k, logs in self.GL.items():
                for x in logs:
                    if x.get("att"):
                        self._team_att[(k.split("|", 1)[0], x["w"])] = self._team_att.get((k.split("|", 1)[0], x["w"]), 0) + x["att"]
        return self._team_att

    def roster(self, key):
        t = self.T[key]
        tg_ = self.D.team_games(key)
        last_w = max((x["w"] for x in tg_), default=None)
        P = {}
        for sec in ("passing", "rushing", "receiving"):
            for row in t[sec]:
                p = P.setdefault(row["log"], dict(name=row["player"], pos=row["pos"], log=row["log"]))
                p[sec] = row
                if sec == "rushing" and row["pos"] == "QB":
                    p["pos"] = "QB"
        for p in P.values():
            logs = self.GL.get(p["log"], [])
            p["gp"] = len(logs)
            p["inj"] = self.D.inj.get(p["log"])
            p["active"] = bool(logs) and logs[-1]["w"] == last_w
            p["rtd"] = sum(x.get("rTd", 0) for x in logs)
            p["ctd"] = sum(x.get("recTd", 0) for x in logs)
            p["car"] = sum(x.get("car", 0) for x in logs) / max(1, len(logs))
            p["recg"] = sum(x.get("rec", 0) for x in logs) / max(1, len(logs))
            # the receiving table lists only the team's top receivers by yards, so most backs aren't in it:
            # take a back's catches and receiving yards from his own game log (Nov 14, 2026). Without this
            # his "scrimmage yds/G" was rushing only while the value board's projection counted both.
            # a quarterback's passing average counts his starts only (the games he threw at least half his
            # team's passes), as the value board's projection is for a start (Nov 14, 2026). Relief
            # appearances pulled a new starter's average down and overstated his lift.
            if p["pos"] == "QB" and "passing" in p and logs:
                st = [x for x in logs if x.get("att", 0) > 0 and x["att"] >= 0.5 * self.team_att().get((t["abbr"], x["w"]), 0)]
                p["starts"], p["startYdsG"] = len(st), (sum(x.get("pYds", 0) for x in st) / len(st) if st else None)
            if p["pos"] in ("RB", "FB") and "rushing" in p and "receiving" not in p and logs:
                p["receiving"] = dict(player=p["name"], pos=p["pos"], log=p["log"], rec=round(p["recg"], 2), fromlog=True,
                                      ydsG=round(sum(x.get("recYds", 0) for x in logs) / len(logs), 1), td=round(p["ctd"] / len(logs), 2))
        return P, len(tg_)

    def candidates(self, g, side):
        me, opp = g[side], g["home" if side == "away" else "away"]
        if not me["key"]:
            return [], [], [], []
        t = self.T[me["key"]]
        o = self.T[opp["key"]] if opp["key"] else None
        on, ab = opp["abbr"], me["abbr"]
        out, skipped, hurt, quest = [], [], [], []
        P, tgp = self.roster(me["key"])
        for p in P.values():
            pos, c = p["pos"], None
            if pos == "QB":
                if p["name"] != me["qb"] or "passing" not in p:
                    continue
                r, ru = p["passing"], p.get("rushing")
                legs = bool(ru) and ru["ydsG"] >= 30
                prod = (r["ydsG"] / 230 + r["td"] / 1.8) / 2 + (ru["ydsG"] / 150 if legs else 0)
                base = f'{num(r["ydsG"])} pass yds, {tg(r["td"])}' + (f' (+{num(ru["ydsG"])} rush)' if legs else "")
                if p["gp"] <= 2:
                    base += f' in {p["gp"]} gm'
                if o:
                    od = o["defense"]; rk = od["passYdsGRank"]
                    good = f'{base}; {on} is #{rk} vs the pass ({num(od["passYdsG"])} yds, {tg(od["passTdG"])} allowed).'
                    tough = f'{base}; {on} is #{rk} vs the pass ({num(od["passYdsG"])} yds/G, {num(od["int"])} INT/G).'
                c = dict(prod=prod, grp="pass", base=base)
            elif pos in ("RB", "FB"):
                r, rc = p.get("rushing"), p.get("receiving")
                if not r:
                    continue
                catches = bool(rc) and rc["rec"] >= 2.5
                prod = (r["ydsG"] / 60 + r["ag"] / 13) / 2 + (rc["rec"] / 12 if catches else 0)
                base = f'{num(r["ag"])} car, {num(r["ydsG"])} yds/G' + (f' + {num(rc["rec"])} rec' if catches else "")
                if o:
                    dv = o["defVsPosition"]; rk = dv["rb"]["rank"]
                    good = f'{base}; {on} is #{rk} vs backs ({num(dv["rb"]["yds"])} rush yds, {tg(dv["rb"]["td"])} allowed).'
                    tough = f'{base}; {on} is #{rk} vs backs ({num(dv["rb"]["yds"])} rush yds/G).'
                c = dict(prod=prod, grp="run", base=base)
            elif pos in ("WR", "TE"):
                r = p.get("receiving")
                if not r:
                    continue
                key = "wr" if pos == "WR" else "te"
                what = "WRs" if pos == "WR" else "TEs"
                prod = (r["ydsG"] / 60 + r["rec"] / 4.5) / 2 if pos == "WR" else (r["ydsG"] / 35 + r["rec"] / 3) / 2
                base = f'{num(r["rec"])} rec, {num(r["ydsG"])} yds/G' + (f', {tg(r["td"])}' if r["td"] >= 0.6 else "")
                if o:
                    dv = o["defVsPosition"]; rk = dv[key]["rank"]
                    good = f'{base}; {on} is #{rk} vs {what} ({num(dv[key]["yds"])} yds, {tg(dv[key]["td"])} allowed).'
                    tough = f'{base}; {on} is #{rk} vs {what} ({num(dv[key]["yds"])} yds/G).'
                c = dict(prod=prod, grp=key, base=base, yds=r["ydsG"], rec=r["rec"])
            if not c:
                continue
            inj = p["inj"]
            if inj and inj["s"] in INJ_OUT:  # won't play (or very unlikely): named in the game read instead
                if c["prod"] >= 0.6 and (p["active"] or c["prod"] >= 0.9):
                    hurt.append(f'{p["name"]} ({ab}, {INJ_OUT[inj["s"]]}' + (f', {inj["what"].lower()}' if inj["what"] else "") + ")")
                continue
            if inj and p["active"] and c["prod"] >= 0.6:
                quest.append(f'{p["name"]} ({ab}' + (f', {inj["what"].lower()}' if inj["what"] else "") + ")")
            c["inj"] = inj["s"] if inj else None
            if pos != "QB" and p["gp"] <= tgp - 2:
                c["base"] += f' ({p["gp"]} of {tgp} gms)'
            if o:
                c.update(m=self.m_of(rk), rk=rk,
                         good=good.replace("; ", f' ({p["gp"]} of {tgp} gms); ', 1) if pos != "QB" and p["gp"] <= tgp - 2 else good,
                         tough=tough.replace("; ", f' ({p["gp"]} of {tgp} gms); ', 1) if pos != "QB" and p["gp"] <= tgp - 2 else tough)
            else:  # opponent without stats on the dashboard (FCS): volume only
                c.update(m=0.0, rk=None, good=f'{c["base"]}; {on} has no stats on the dashboard.', tough="")
            # his main yardage stat (QB passing, backs rushing + receiving, WR/TE receiving) per game
            stat = {"QB": ("pass_yds",), "RB": ("rush_yds", "rec_yds"), "FB": ("rush_yds", "rec_yds")}.get(pos, ("rec_yds",))
            avg = sum((p.get(sec) or {}).get("ydsG", 0) for sec, st_ in (("passing", "pass_yds"), ("rushing", "rush_yds"), ("receiving", "rec_yds")) if st_ in stat)
            if pos == "QB" and p.get("startYdsG"):
                avg = p["startYdsG"]
            c.update(avg=avg, kind="pass" if pos == "QB" else "scrim" if pos in ("RB", "FB") else "rec", log=p["log"])
            if self.F is not None:   # the value board's projection against his season average
                bp = self.F.get(f"{ab}|{vb_norm(p['name'])}")
                proj = sum((bp or {}).get("p", {}).get(x, 0) for x in stat)
                c["lad"] = ((bp or {}).get("R") or {}).get(LADDER_STAT[c["kind"]][0])   # DK/FD main line and the next rungs down
                if not bp or proj <= 0 or avg <= 0:
                    continue   # the board doesn't project him (not playing, or not this role)
                lift = proj / avg - 1
                why_ = self.drivers(pos, self.GL.get(p["log"], []), bp, on, p["log"])
                what_ = "pass" if pos == "QB" else "scrimmage" if pos in ("RB", "FB") else "rec"
                # Typical: the board's 50/50 yardage (feed `t`), summed over the same stats as the projection
                tyv = [(bp.get("t") or {}).get(x) for x in stat if (bp.get("p") or {}).get(x)]
                typ = sum(tyv) if tyv and all(v is not None for v in tyv) else None
                c["typ"] = typ
                bt0 = f'board {num(round(proj))}' + (f', typical {num(round(typ))}' if typ is not None else '') + f' ({"+" if lift >= 0 else MINUS}{abs(lift) * 100:.0f}%)'
                bt = bt0 + (f": {'; '.join(why_)}" if why_ else "")
                c["mx"] = bt0 + (f": {why_[0]}" if why_ and why_[0][0].isdigit() or why_ and why_[0].startswith("rushing") else "")   # Best Overall's shorter cell
                head_ = f"{num(round(avg, 1))} {what_} yds/G" + (f' ({p["gp"]} of {tgp} gms)' if pos != "QB" and p["gp"] <= tgp - 2 else "") \
                        + (f' in {p["starts"]} start{"s" if p["starts"] != 1 else ""}' if pos == "QB" and p.get("startYdsG") and p["starts"] < p["gp"] else "")
                c.update(m=clip(lift / LIFT_FULL, -1, 1), lift=lift, proj=proj, board=True,
                         good=f"{head_}; {bt}.", tough=f"{head_}; {bt}.")
                if not o:
                    c["rk"] = None
            c.update(name=p["name"], team=ab, pos=pos, gp=p["gp"], tgp=tgp)
            if not p["active"] or p["gp"] < 2:
                if c["prod"] >= 0.9 and not p["active"]:
                    skipped.append(f'{p["name"]} ({ab})')
                continue
            out.append(c)
        return out, skipped, hurt, quest

    @staticmethod
    def take(pool, n, cap):
        res, per = [], {}
        for c in pool:
            if per.get(c["team"], 0) >= cap:
                continue
            res.append(c)
            per[c["team"]] = per.get(c["team"], 0) + 1
            if len(res) == n:
                break
        return res

    def pick(self, g):
        cands, skipped, hurt, quest = [], [], [], []
        for side in ("away", "home"):
            c, s, h, q = self.candidates(g, side)
            cands += c
            skipped += s
            hurt += h
            quest += q
        NT = self.NT
        stats = [c for c in cands if c["rk"] is not None]
        nostat = [c for c in cands if c["rk"] is None]
        gpool = sorted([c for c in stats if (c["m"] >= 0.25 and c["prod"] >= 0.6)
                        or (self.F is None and c["pos"] == "TE" and c["rk"] >= NT - max(2, NT // 10) and c.get("yds", 0) >= 20 and c.get("rec", 0) >= 2)],
                       key=lambda c: -c["prod"] * (0.5 + c["m"]))
        for c in gpool:
            c["gs"] = c["prod"] * (0.5 + c["m"])
        good = self.take(gpool, 5, 3)
        for c in good:
            c["text"] = ("Sleeper: " if c["pos"] == "TE" and c["prod"] < 0.6 else "") + c["good"]
        if nostat:  # FCS opponent: the FBS side's top producers
            for c in self.take(sorted(nostat, key=lambda c: -c["prod"]), 5 - len(good), 3):
                c["text"] = c["good"]; c["gs"] = 0; good.append(c)
        if len(good) < 3:
            vol = sorted([c for c in stats if c not in good and c["m"] >= -0.25 and c["prod"] >= 1.0], key=lambda c: -c["prod"])
            for c in self.take(vol, 3 - len(good), 2):
                c["text"] = "Volume: " + c["good"]; c["gs"] = 0; good.append(c)
        if len(good) < 2:
            rest = sorted([c for c in stats if c not in good and c["prod"] >= 0.9], key=lambda c: -c["prod"] * (1.2 + c["m"]))
            for c in self.take(rest, 2 - len(good), 1):
                c["text"] = "Best bet: " + c["good"]; c["gs"] = 0; good.append(c)
        tough_cut = -0.4 if NT > 60 else -0.35
        tpool = sorted([c for c in stats if c["m"] <= tough_cut and c["prod"] >= (1.0 if c["pos"] == "TE" else 0.8) and c not in good],
                       key=lambda c: -c["prod"] * (0.5 - c["m"]))
        extra_te = [c for c in tpool if c["pos"] == "TE"][1:]
        tough = self.take([c for c in tpool if c not in extra_te], 4, 3)
        for c in tough:
            c["text"] = c["tough"] + (" Volume keeps him in play." if c["prod"] >= 1.3 and c["pos"] != "QB" and not c.get("board") else "")
        seen = {}
        for c in good:
            k = (c["team"], c["grp"])
            if k in seen and not c["text"].startswith(("Sleeper", "Volume", "Best")) and c["rk"] is not None:
                c["text"] = f'{c["base"]}; same matchup as {seen[k]}.'
            else:
                seen.setdefault(k, c["name"])
        return good, tough, skipped, hurt, quest

    def td_rows(self, g):
        rows = []
        imp = self.implied(g)
        for i, side in enumerate(("away", "home")):
            me, opp = g[side], g["home" if side == "away" else "away"]
            if not me["key"]:
                continue
            t = self.T[me["key"]]
            o = self.T[opp["key"]] if opp["key"] else None
            pts = imp[i] if imp else (self.est_pts(t, o) if o else t["offense"]["ppg"])
            script = clip(pts / self.LA["ppg"], 0.6, 1.5)
            P, _ = self.roster(me["key"])
            for p in P.values():
                pos = p["pos"]
                if not p["active"] or p["gp"] < 2 or (p["inj"] and p["inj"]["s"] in INJ_OUT):
                    continue
                if pos == "QB":
                    if p["name"] != me["qb"]:
                        continue
                    tds, share = p["rtd"], 1.0
                    mr = o["defense"]["rushTdG"] / self.LA["rushTdG"] if o else 1.0
                    mc = 1.0
                    allowed = f'{tg(o["defense"]["rushTdG"]).replace("/G", "/G (all rushers)")}' if o else "no stats"
                    usage = True
                elif pos in ("RB", "FB"):
                    tds = p["rtd"] + p["ctd"]; share = (p["rtd"] + 0.5) / (tds + 1)
                    if o:
                        dv = o["defVsPosition"]
                        mr, mc = dv["rb"]["td"] / self.POS_AVG["rb"], dv["recRb"]["td"] / max(self.POS_AVG["recRb"], 0.01)
                        allowed = f'{tg(dv["rb"]["td"])} rushing to backs'
                    else:
                        mr = mc = 1.0; allowed = "no stats"
                    usage = p["car"] + p["recg"] >= (9 if self.D.league == "cfb" else 10)
                elif pos in ("WR", "TE"):
                    key = "wr" if pos == "WR" else "te"
                    tds = p["rtd"] + p["ctd"]; share = (p["rtd"] + 0.05) / (tds + 1)
                    mr = 1.0
                    if o:
                        mc = o["defVsPosition"][key]["td"] / self.POS_AVG[key]
                        allowed = f'{tg(o["defVsPosition"][key]["td"])} to {"WRs" if pos == "WR" else "TEs"}'
                    else:
                        mc = 1.0; allowed = "no stats"
                    usage = p["recg"] >= ((3 if pos == "WR" else 2) if self.D.league == "cfb" else (3.5 if pos == "WR" else 3))
                else:
                    continue
                if not usage or tds == 0:
                    continue
                lam = (tds + 0.6) / (p["gp"] + 2) * (share * clip(mr, 0.6, 1.6) + (1 - share) * clip(mc, 0.6, 1.6)) * script
                ptd = None
                if self.F is not None:   # the value board's chance of a rushing or receiving TD
                    bp = self.F.get(f"{me['abbr']}|{vb_norm(p['name'])}")
                    if not bp:
                        continue   # the board doesn't project him
                    ptd = bp.get("td")
                    if ptd is not None:   # a feed from before Nov 2026 has no TD chances: keep the estimate
                        lam = ptd
                split = f'{p["rtd"]} rush, {p["ctd"]} rec' if p["rtd"] and p["ctd"] else ("rushing" if p["rtd"] else "receiving")
                rows.append(dict(lam=lam, name=p["name"], team=me["abbr"], pos=pos, tds=tds, gp=p["gp"], split=split,
                                 oab=opp["abbr"], allowed=allowed, pts=pts, est=imp is None, gid=g["id"],
                                 inj=p["inj"]["s"] if p["inj"] else None, ptd=ptd))
        return sorted(rows, key=lambda r: -r["lam"])

    # volume and yards-per-play behind a projection: (board volume key, log volume key, log yards key,
    # volume unit, per-play unit, board yards stat, defense factor key, defense text)
    DRIVERS = {
        "QB": ("pass_att", "att", "pYds", "att", "yds/att", "pass_yds", "ypa", "per attempt"),
        "RB": ("carries", "car", "rYds", "carries", "yds/carry", "rush_yds", "ypc", "per carry"),
        "WR": ("targets", "tgt", "recYds", "tgt", "yds/tgt", "rec_yds", "ypt", "per target to WRs"),
        "TE": ("targets", "tgt", "recYds", "tgt", "yds/tgt", "rec_yds", "ypt", "per target to TEs"),
    }

    def drivers(self, pos, logs, bp, opp, log_key=None):
        """Why the board's number differs from his average: projected volume and yards per play
        against his own so far (and capped at the league's 97.5th percentile per play, when long plays carry 5% or more of it), the
        books' line, and the opponent when the board's defense factor moves him 5% or more."""
        key = "RB" if pos == "FB" else pos
        if key not in self.DRIVERS or not logs:
            return []
        bv, lv, ly, vu, eu, stat, fk, ftxt = self.DRIVERS[key]
        if self.D.league == "cfb" and key in ("WR", "TE"):   # college: catches and yards per catch, no position factor
            bv, lv, vu, eu, fk = "receptions", "rec", "rec", "yds/catch", None
        vol = [(g.get(lv) or 0, g.get(ly) or 0) for g in logs]
        tv, ty = sum(v for v, _ in vol), sum(y for _, y in vol)
        bvol, byds = bp["p"].get(bv), bp["p"].get(stat)
        out = []
        if tv > 0 and bvol and byds:
            his_v, his_e, b_e = tv / len(logs), ty / tv, byds / bvol
            wo = ""
            share = self.CAP.get(log_key, {}).get(CAP_KIND[key]) if self.CAP else None
            if share is not None and share <= 0.95:   # long plays capped at the league's 97.5th percentile (data/capped.json)
                wo = f"; {his_e * share:.1f} capped"
            out.append(("rushing " if key == "RB" else "") + f"{bvol:.1f} {vu} (his {his_v:.1f}), {b_e:.1f} {eu} (his {his_e:.1f}{wo})")
        ln = (bp.get("L") or {}).get(stat)
        if ln:
            out.append(f'line {num(ln["L"])}')
        f = (bp.get("f") or {}).get(fk) if fk else None
        if f is not None and abs(f - 1) >= 0.05:
            out.append(f'{opp} allows {abs(f - 1) * 100:.0f}% {"more" if f > 1 else "fewer"} {ftxt}')
        return out

    def amber_rows(self, g):
        """The players the matchup pages color amber (common.js cappedCell): in the team card's
        Passing, Rushing or Receiving table, 4+ games, and a capped drop at or above the league's
        90th-percentile line for that table (data/capped.json). [(name, team, kind, yds/G, capped)]."""
        if not self.CAP or not self.AMBER:
            return []
        out = []
        for side in ("away", "home"):
            k = g[side]["key"]
            if not k:
                continue
            for sec, kind, word in (("passing", "pass", "pass"), ("rushing", "rush", "rush"), ("receiving", "rec", "rec")):
                for r in self.T[k].get(sec) or []:
                    inj = self.D.inj.get(r.get("log"))
                    if inj and inj["s"] in INJ_OUT:   # out/doubtful: not playing, so not a play this week
                        continue
                    if sec == "passing" and g[side].get("qb") and r["player"] != g[side]["qb"]:
                        continue   # only the listed starter's passing
                    share = (self.CAP.get(r.get("log")) or {}).get(kind)
                    cut = self.AMBER.get(kind)
                    if share is None or cut is None or len(self.GL.get(r.get("log"), [])) < 4:
                        continue
                    drop = 1 - share
                    if drop > 0 and drop >= cut:
                        out.append((r["player"], g[side]["abbr"], word, r["ydsG"], round(r["ydsG"] * share, 1)))
        return sorted(out, key=lambda a: -(a[3] - a[4]))

    def _z(self, side, key, v):
        vals = [t[side][key] for t in self.EPA.values() if t.get(side, {}).get(key) is not None]
        m = st.mean(vals)
        return (v - m) / (st.stdev(vals) or 1)

    def _epa_read(self, s, a, h):
        """Biggest edge and hardest going from adjusted pass and run EPA: the gap between an offense
        and the other defense in league standard deviations, called at 1 (the sites' Head to Head rule)."""
        units = []
        for x, y in ((a, h), (h, a)):
            X, Y = self.EPA[x], self.EPA[y]
            for key, word in (("pass", "passing"), ("rush", "running")):
                gap = self._z("off", key, X["off"][key]) + self._z("def", key, Y["def"][key])   # a defense: higher allowed is worse
                units.append((gap, x, y, key, word))
        units.sort(key=lambda u: -u[0])
        dw = lambda w: "run" if w == "running" else "pass"
        rk = lambda t, k: self.EPA[t]["rk"].get(k)
        best, worst = units[0], units[-1]
        if best[0] >= 1:
            s.append(f'Biggest edge: {best[1]}\'s {best[4]} game (#{rk(best[1], "o_" + best[3])} in adjusted EPA) against the #{rk(best[2], "d_" + best[3])} {dw(best[4])} defense.')
        else:
            s.append("Neither offense has a clear edge in adjusted EPA.")
        if worst[0] <= -1:
            s.append(f'Hardest going: {worst[1]}\'s {worst[4]} game (#{rk(worst[1], "o_" + worst[3])}) against the #{rk(worst[2], "d_" + worst[3])} {dw(worst[4])} defense.')

    def game_read(self, g, skipped, hurt=(), quest=()):
        s = []
        if g["spread"] is not None and g["total"] is not None:
            if g["spread"] == 0:
                s.append(f'Pick\'em with a total of {num(g["total"])}.')
            else:
                fav = (g["home"] if g["spread"] < 0 else g["away"])["name"]
                s.append(f'{fav} is {art(abs(g["spread"]))} {num(abs(g["spread"]))}-point favorite and the total is {num(g["total"])}.')
        else:
            s.append("No betting line in the data yet.")
        a, h = g["away"]["key"], g["home"]["key"]
        if a and h and self.EPA and a in self.EPA and h in self.EPA:
            self._epa_read(s, a, h)
        elif a and h:
            A, H = self.T[a], self.T[h]
            units = []
            for t, o in ((A, H), (H, A)):
                for kind, ok, word in (("rushYdsG", "rushYdsGRank", "running"), ("passYdsG", "passYdsGRank", "passing")):
                    units.append((o["defense"][ok] - t["offense"][ok], t, o, kind, ok, word))
            units.sort(key=lambda u: -u[0])
            best, worst = units[0], units[-1]
            dw = lambda w: "run" if w == "running" else "pass"
            edge_min, hard_min = (20, -30) if self.NT > 60 else (6, -10)
            if best[0] >= edge_min:
                s.append(f'Biggest edge: {best[1]["team"]}\'s {best[5]} game (#{best[1]["offense"][best[4]]}, {num(best[1]["offense"][best[3]])} yds/G) against the #{best[2]["defense"][best[4]]} {dw(best[5])} defense.')
            else:
                s.append("Neither offense has a clear edge on paper.")
            if worst[0] < hard_min:
                s.append(f'Hardest going: {worst[1]["team"]}\'s {worst[5]} game (#{worst[1]["offense"][worst[4]]}) against the #{worst[2]["defense"][worst[4]]} {dw(worst[5])} defense.')
        else:
            missing = g["away"] if not a else g["home"]
            s.append(f'{missing["name"]} has no stats on the dashboard, so only the other side\'s producers are listed.')
        for side in ("away", "home"):
            k = g[side]["key"]
            if not k or not g[side]["qb"]:
                continue
            t = self.T[k]
            top = max(t["passing"], key=lambda p: p["ydsG"] * len(self.GL.get(p["log"], [])))
            if top["player"] != g[side]["qb"]:
                s.append(f'{t.get("team", k)} has {g[side]["qb"]} listed at QB; {top["player"]} has thrown for most of its yards.')
        if hurt:
            s.append("Left out with injuries: " + ", ".join(hurt) + ".")
        if quest:
            s.append("Questionable: " + ", ".join(quest) + ".")
        if skipped:
            s.append("Left out because they missed their team's last game: " + ", ".join(skipped) + ".")
        return " ".join(s)


# ---------------------------------------------------------------- html
def team_colors(root, league):
    js = (root / "teamcolors.js").read_text(encoding="utf-8") + (
        "\nconst o={};for(const k of Object.keys(TEAM_COLORS)){const c=teamColors(k);o[k]={bg:c.bg,on2:c.on2}};console.log(JSON.stringify(o));")
    try:
        return json.loads(subprocess.run(["node", "-e", js], capture_output=True, text=True, check=True).stdout)
    except Exception:
        return {}


def bye_page(d, D, games, COL, league_name):
    """The Coming Off a Bye page (one landscape page, after Highest Floors): this week's teams off a
    bye with the matching historical record, post-bye records by split for this season, the last 10
    seasons and since 2002, and this season's post-bye games. From data.json's byeTrends (NFL:
    scripts/bye_trends.py). Returns "" (page left out) without byeTrends for this week or when no
    team is off a bye."""
    B = d.get("byeTrends") or {}
    tw = B.get("thisWeek") or {}
    if B.get("season") != d.get("season") or tw.get("week") != D.week or not tw.get("teams"):
        return ""
    S, P = B["splits"], B["periods"]
    by_id = {g["id"]: g for g in games}
    raw = {g["id"]: g for g in (d.get("schedule") or {}).get("games", [])}

    def slab(abbr):
        c = COL.get(abbr) or {"bg": "#3A3F47", "on2": "#F2F1EE"}
        return f'<span class="slab sm" style="background:{c["bg"]};color:{c["on2"]}">{E(abbr)}</span>'

    def ln(x):
        return "PK" if x == 0 else ("+" if x > 0 else MINUS) + num(abs(x))

    def pct(a, b):
        return f"{a / (a + b):.3f}".lstrip("0") if a + b else "—"

    def su(r):
        return f'{r["w"]}-{r["l"]}' + (f'-{r["t"]}' if r["t"] else "")

    def ats(r):
        return f'{r["aw"]}-{r["al"]}' + (f'-{r["ap"]}' if r["ap"] else "")

    def cell(r):
        if not (r["w"] + r["l"] + r["t"]):
            return '<td class="r dimc">—</td><td class="r dimc">—</td>'
        return (f'<td class="r">{su(r)} <span class="dimc">{pct(r["w"], r["l"])}</span></td>'
                f'<td class="r"><b>{ats(r)}</b> <span class="dimc">{pct(r["aw"], r["al"])}</span></td>')

    all_lab = next(p["label"] for p in P if p["key"] == "all")
    cards = []
    for x in sorted(tw["teams"], key=lambda x: (by_id[x["id"]]["start"], x["team"]) if x["id"] in by_id else ("~", "")):
        g = by_id.get(x["id"])
        if not g:
            continue
        side = "home" if g["home"]["abbr"] == x["team"] else "away"
        us, them = g[side], g["away" if side == "home" else "home"]
        line = None if g["spread"] is None else (g["spread"] if side == "home" else -g["spread"])
        if x.get("oppBye"):
            key, what = "both", "Post-bye teams facing another team off a bye"
        else:
            fd = None if not line else ("fav" if line < 0 else "dog")
            hr = None if g["neutral"] else ("home" if side == "home" else "road")
            key = "_".join(k for k in (fd, hr) if k) or "rested"
            what = "Post-bye " + {"fav": "favorites", "dog": "underdogs", None: "teams"}[fd] + \
                   {"home": " at home", "road": " on the road", None: ""}[hr]
        r = S[key]["all"]
        rest = (raw.get(x["id"]) or {}).get(f'{"away" if side == "home" else "home"}Rest')
        dt = datetime.fromisoformat(g["start"].replace("Z", "+00:00")).astimezone(ET)
        sub = (f'{E(them["abbr"])} on {rest} days\' rest · ' if rest else "") + f'{dt.strftime("%a")} {dt.strftime("%I:%M %p").lstrip("0")} ET'
        cards.append(
            f'<div class="bycard">{slab(us["abbr"])}<div><div class="tname">{E(us["abbr"])} {"vs" if side == "home" or g["neutral"] else "at"} {E(them["abbr"])}'
            f' <span class="bln">{ln(line) if line is not None else "no line yet"}</span></div><div class="sub2">{sub}</div>'
            f'<div class="sub2">{what}, {all_lab}: <b>{ats(r)} ATS</b> ({pct(r["aw"], r["al"])}), {su(r)} SU</div></div></div>')
    if not cards:
        return ""

    rows = [("All teams off a bye", "all"), ("Opponent not off a bye", "rested"), ("Both teams off a bye", "both"),
            ("As favorite", "fav"), ("As underdog", "dog"), ("At home", "home"), ("On the road", "road")]
    head = "".join(f'<th class="r" colspan="2">{E(p["label"])}</th>' for p in P)
    sub = '<th class="r">SU</th><th class="r">ATS</th>' * len(P)
    body = "".join(f'<tr{" class=sep" if i == 3 else ""}><td><b>{lab}</b></td>' + "".join(cell(S[k][p["key"]]) for p in P) + "</tr>"
                   for i, (lab, k) in enumerate(rows))
    res = {"W": ("cw", "Covered"), "L": ("cl", "Missed"), "P": ("", "Push")}
    log = "".join(
        f'<tr><td class="n">{x["w"]}</td><td>{slab(x["team"])}</td><td>{"vs" if x["home"] or x.get("neutral") else "at"} {E(x["opp"])}</td>'
        f'<td class="r">{ln(x["line"])}</td><td class="r">{x["pf"]}-{x["pa"]} {"W" if x["pf"] > x["pa"] else "L" if x["pf"] < x["pa"] else "T"}</td>'
        f'<td class="r"><b class="{res[x["ats"]][0]}">{res[x["ats"]][1]}</b></td></tr>' for x in B.get("games") or []) \
        or '<tr><td></td><td colspan="5" class="dimc">No post-bye games yet this season.</td></tr>'
    season = d.get("season", "")
    return f'''<section class="tdsec" id="bye">
  <div class="kicker">{league_name} {week_label(D.league, D.week)} · {season}</div>
  <h1 class="h1s">Coming Off a Bye</h1>
  <p class="lede">How teams do in their first game after a bye week, straight up and against the spread: this season so far, the last 10 seasons and since {B["since"]}. Regular season only, against nflverse closing lines. Information, not a bet.</p>
  <div class="bygrid"><div>
    <h2 class="bysec">Off a bye this week</h2>
    <div class="bycards">{"".join(cards)}</div>
    <h2 class="bysec">Records</h2>
    <table class="tdt byt"><thead><tr><th></th>{head}</tr><tr><th></th>{sub}</tr></thead><tbody>{body}</tbody></table>
    <p class="bynote">SU: straight up (win-loss), ATS: against the spread (win-loss-push), each with its winning percentage. The favorite, underdog, home and road rows leave out games where both teams were off a bye; neutral-site games count in the totals only. This week's cards use the same records since {B["since"]} for the team's spot.</p>
  </div><div>
    <h2 class="bysec">{season} post-bye games</h2>
    <table class="tdt byl"><thead><tr><th>Wk</th><th>Team</th><th>Opponent</th><th class="r">Line</th><th class="r">Score</th><th class="r">ATS</th></tr></thead><tbody>{log}</tbody></table>
  </div></div>
</section>'''


def build(root=ROOT, out=None, font_css=None, vb=None, wx_fetch=_get_json, part=None, name="report"):
    """Write <name>.html and <name>-games.json into `out`; return (path, game ids, title).
    `part` ("bowls" or "playoff", from report_parts()) builds one of the college postseason's two reports."""
    out = Path(out or root / "pdf")
    out.mkdir(parents=True, exist_ok=True)
    d = json.loads((root / "data" / "data.json").read_text(encoding="utf-8"))
    D = Data(d)
    D.games = part_games(D.games, part)
    playoff = is_playoff(D.league, D.week, part)
    D.load_injuries(root / "data" / "injuries.json")
    feed = load_feed(vb or Path(root).parent / "fb-value-board", D.league, d.get("season"), D.week)
    tracker = load_tracker(vb or Path(root).parent / "fb-value-board", D.league, d.get("season"))
    try:
        epa = json.loads((root / "data" / "epa.json").read_text(encoding="utf-8"))
        epa = epa if epa.get("season") == d.get("season") else None
    except Exception:
        epa = None
    try:
        cap = json.loads((root / "data" / "capped.json").read_text(encoding="utf-8"))
        cap = cap if cap.get("season") == d.get("season") else None
    except Exception:
        cap = None
    if feed:   # the value board's projected starter beats the schedule's listed QB (stale when a starter goes on IR)
        by_team = {}
        for k, v in feed["players"].items():
            if v.get("pos") == "QB" and (v.get("p") or {}).get("pass_att", 0) > 0:
                t = k.split("|", 1)[0]
                if t not in by_team or v["p"]["pass_att"] > by_team[t]["p"]["pass_att"]:
                    by_team[t] = v
        for g in D.games:
            for side in ("away", "home"):
                b = by_team.get(g[side]["abbr"])
                if b and b["n"] != g[side]["qb"]:
                    print(f"  report: {g[side]['abbr']} QB {g[side]['qb'] or 'n/a'} -> {b['n']} (value board's projected starter)")
                    g[side]["qb"] = b["n"]
    if feed and D.league == "nfl":
        # The opener, as on the NFL site (openFor() in common.js): the value board's first line for the
        # game when it is older than the dashboard's first price of the week (Nov 16, 2026). The board
        # stores + = home favored; the report's NFL games use the CFB sign (- = home favored).
        for g in D.games:
            o = ((feed.get("games") or {}).get(g["id"]) or {}).get("open") or {}
            lo = g["lineOpen"] or {}
            if o.get("at") and (not lo.get("at") or o["at"] < lo["at"]):
                g["lineOpen"] = dict(spread=None if o.get("spread") is None else -o["spread"], total=o.get("total"), at=o["at"])
    if feed:
        # No line in the dashboard's file (cfbfastR has none for bowls, Dec 2026): use the value board's market
        # line (its feed's mkt_spread / mkt_total, the line the board prices against; + = home favored, so
        # flipped to the report's - = home favored). Lines the dashboard has are never replaced.
        for g in D.games:
            fg = (feed.get("games") or {}).get(str(g["id"])) or {}
            if g.get("spread") is None and fg.get("mkt_spread") is not None:
                g["spread"] = -fg["mkt_spread"]
            if g.get("total") is None and fg.get("mkt_total") is not None:
                g["total"] = fg["mkt_total"]
    R = Report(D, feed, epa, cap)
    floors = load_floors(vb or Path(root).parent / "fb-value-board", D.league, d.get("season"), D.week,
                         {g[s]["abbr"] for g in D.games for s in ("away", "home")}, strict=part is not None)
    print(f"  report: value board feed {'used' if feed else 'not found, raw matchups'}; adjusted EPA {'used' if epa else 'not found'}")
    COL = team_colors(root, D.league)
    WX = kickoff_wx(D.games, wx_fetch) if wx_fetch is not False else {}
    L = D.league.upper()
    games = D.games
    NG = len(games)
    WL = week_label(D.league, D.week, part)
    title_txt = f"{L} {WL} Matchup Report"

    def vs(g):
        return "vs" if g["neutral"] else "@"

    def label(x):
        return (f'#{x["rank"]} ' if x["rank"] else "") + x["abbr"]

    def gtitle(g):
        return f'{label(g["away"])} {vs(g)} {label(g["home"])}'

    def when(g):
        dt = datetime.fromisoformat(g["start"].replace("Z", "+00:00")).astimezone(ET)
        return dt, f'{dt.strftime("%A")}, {dt.strftime("%b")} {dt.day}', f'{dt.strftime("%I:%M %p").lstrip("0")} ET'

    def spread_txt(g, sp=None):
        sp = g["spread"] if sp is None else sp
        if sp == 0:
            return "Pick'em"
        return f'{(g["home"] if sp < 0 else g["away"])["abbr"]} {MINUS}{num(abs(sp))}'

    def slab(x):
        c = COL.get(x["abbr"]) or COL.get(x["key"] or "") or COL.get(x["name"]) or {"bg": "#3A3F47", "on2": "#F2F1EE"}
        return f'<span class="slab" style="background:{c["bg"]};color:{c["on2"]}">{E(x["abbr"])}</span>'

    def team_html(x):
        rk = f'<span class="rk">#{x["rank"]}</span> ' if x["rank"] else ""
        if x["key"]:
            t = D.T[x["key"]]
            sub = f'{x["record"]}, {num(t["offense"]["ppg"])} PPG, {num(t["defense"]["papg"])} PA/G'
        else:
            sub = f'{x["record"]}{", " if x["record"] else ""}no stats on the dashboard'
        return f'<div class="team">{slab(x)}<div><div class="tname">{rk}{E(x["name"])}</div><div class="sub">{E(sub)}</div></div></div>'

    def strip(g):
        imp = R.implied(g)
        lo = g["lineOpen"] or {}
        if imp:
            mv_s = f'<div class="sub move">opened {spread_txt(g, lo["spread"])}</div>' if lo.get("spread") not in (None, g["spread"]) else ""
            mv_t = f'<div class="sub move">opened {num(lo["total"])}</div>' if lo.get("total") not in (None, g["total"]) else ""
            cells = (f'<div class="cell"><div class="lbl">Spread</div><div class="big">{spread_txt(g)}</div>{mv_s}</div>'
                     f'<div class="cell"><div class="lbl">Total</div><div class="big">{num(g["total"])}</div>{mv_t}</div>'
                     f'<div class="cell"><div class="lbl">Implied score</div><div class="imp">{g["away"]["abbr"]} {half_up(imp[0])}, {g["home"]["abbr"]} {half_up(imp[1])}</div></div>')
        else:
            cells = ('<div class="cell"><div class="lbl">Spread</div><div class="big dim">—</div></div>'
                     '<div class="cell"><div class="lbl">Total</div><div class="big dim">—</div></div>'
                     '<div class="cell"><div class="lbl">Implied score</div><div class="imp dim">No line yet</div></div>')
        bits = [g["city"]] + (["Indoors"] if g["indoor"] else []) + (["Neutral site"] if g["neutral"] else []) + ([g["flag"]] if g["flag"] else [])
        w = WX.get(g["id"])
        return (f'<div class="strip">{team_html(g["away"])}<div class="at">{vs(g)}</div>{team_html(g["home"])}{cells}'
                f'<div class="cell where"><div class="stad">{E(g["venue"])}</div><div class="sub">{E(". ".join(b for b in bits if b))}</div>'
                + (f'<div class="sub wx">{E(w)}</div>' if w else "") + '</div></div>')

    def itag(c):
        return f' <span class="inj">{E(c["inj"])}</span>' if c.get("inj") else ""

    def bullets(items, empty, amb=frozenset()):
        if not items:
            return f'<li class="none"><div class="why">{empty}</div></li>'
        mark = lambda c: ' <span class="amb" title="Long plays carry more of his average than for 90% of regulars">▲</span>' if (c["name"], c["team"]) in amb else ""
        return "".join(f'<li>{bo_name(c["name"], c["team"], "pl")}{bo_chip(c["name"], c["team"])}{mark(c)}{itag(c)} <span class="tag">{E(c["team"])} {c["pos"]}</span><div class="why">{E(c["text"])}</div></li>' for c in items)

    G = []
    for i, g in enumerate(games, 1):
        good, tough, skipped, hurt, quest = R.pick(g)
        read = R.game_read(g, skipped, hurt, quest)
        if len(read) > 350 and len(good) + len(tough) > 5:   # keep a long game read on one page
            good = good[:4] if len(good) >= len(tough) else good
            tough = tough[:3] if len(good) + len(tough) > 7 else tough
        G.append(dict(g=g, n=i, good=good, tough=tough, read=read, td=R.td_rows(g), amb=R.amber_rows(g)))

    # Best Overall Matchups: one per team, players who have played nearly every game
    allgood = sorted([(c, x) for x in G for c in x["good"] if c.get("gs", 0) > 0 and c["gp"] >= c["tgp"] - 1], key=lambda cx: -cx[0]["gs"])
    TOPN = 22 if L == "CFB" else 15
    top, seen = [], set()
    for c, x in allgood:
        if c["team"] in seen:
            continue
        seen.add(c["team"]); top.append((c, x))
        if len(top) == TOPN:
            break
    # Players on the Best Overall list get a green name wherever they appear in the report (Nov 15, 2026)
    best_rank = {(c["name"], c["team"]): i for i, (c, x) in enumerate(top, 1)}
    best_norm = {(vb_norm(c["name"]), c["team"]): i for i, (c, x) in enumerate(top, 1)}

    def bo_name(name, team, cls="", tag="span"):
        i = best_rank.get((name, team)) or best_norm.get((vb_norm(name), team))
        k = " ".join(([cls] if cls else []) + (["bo"] if i else []))
        attrs = (f' class="{k}"' if k else "") + (f' title="Best Overall Matchups #{i}"' if i else "")
        return f'<{tag}{attrs}>{E(name)}</{tag}>'

    def bo_chip(name, team):
        i = best_rank.get((name, team))
        return f' <span class="bochip">Best Overall #{i}</span>' if i else ""

    alltd = sorted([dict(r, x=x) for x in G for r in x["td"]], key=lambda r: -r["lam"])
    TDN = 40 if L == "CFB" else 20
    # Touchdown watch marks the players on the Most Likely to Score a TD list (green, with their rank), not Best Overall (Nov 15, 2026)
    td_rank = {(r["name"], r["team"]): i for i, r in enumerate(alltd[:TDN], 1)}

    def td_name(r):
        i = td_rank.get((r["name"], r["team"]))
        if not i:
            return f'<b>{E(r["name"])}</b>'
        return f'<b class="bo" title="Most Likely to Score a TD #{i}">{E(r["name"])}</b> <span class="bochip">TD List #{i}</span>'

    cards = []
    for x in G:
        g = x["g"]
        ambset = frozenset((a[0], a[1]) for a in x["amb"])
        amb = ("; ".join(f'{bo_name(a[0], a[1], tag="b")} <span class="tag">{E(a[1])}</span> {a[2]} {num(a[3])} → {num(a[4])}' for a in x["amb"][:6])
               + (f"; and {len(x['amb']) - 6} more" if len(x["amb"]) > 6 else ""))
        _, day, tm = when(g)
        tv = f' · {g["tv"]}' if g["tv"] else ""
        tdw = "; ".join(f'{td_name(r)}{itag(r)} <span class="tag">{E(r["team"])} {r["pos"]}</span> '
                        + (f'{r["ptd"] * 100:.0f}% chance, ' if r.get("ptd") is not None else "")
                        + f'{r["tds"]} TD{"s" if r["tds"] != 1 else ""} in {r["gp"]} games' for r in x["td"][:3]) or "No one qualifies."
        cards.append(f'''<section class="game" id="g{E(g["id"])}" data-game="{E(g["id"])}">
  <div class="eyebrow"><span class="gno">Game {x["n"]} of {NG}</span><h2 class="gtitle">{E(gtitle(g))}</h2><span class="gwhen">{day} · {tm}{tv}</span></div>
  {strip(g)}
  <div class="body">
    <p class="read"><b>Game read.</b> {E(x["read"])} <span class="qbs">Listed QBs: {E(g["away"]["qb"] or "n/a")} ({E(g["away"]["abbr"])}), {E(g["home"]["qb"] or "n/a")} ({E(g["home"]["abbr"])}).</span></p>
    <div class="cols">
      <div class="col good"><h3>Good spots</h3><ul>{bullets(x["good"], "No soft matchups here.", ambset)}</ul></div>
      <div class="col tough"><h3>Tough spots</h3><ul>{bullets(x["tough"], "None stand out. The value board has no main producer here well under his average." if R.F is not None else "None stand out. No main producer here faces a top defense against his position.", ambset)}</ul></div>
    </div>
    <p class="tdw"><span class="tdl">Touchdown watch</span> {tdw}</p>{f"""
    <p class="tdw ambw"><span class="tdl ambl">▲ Long plays</span> {amb} <span class="dim">(yds/G, then capped: every long play counted at the league's 97.5th percentile)</span></p>""" if amb else ""}
  </div></section>''')

    top_rows = "".join(
        f'<tr{" class=haslad" if c.get("lad") else ""}><td class="n">{i}</td><td><b>{E(c["name"])}</b>{itag(c)} <span class="tag">{E(c["team"])} {c["pos"]}</span></td>'
        f'<td><a href="#g{E(x["g"]["id"])}">{E(gtitle(x["g"]))}</a></td><td>{E(c["good"].split("; ", 1)[0])}</td><td>{E(c.get("mx") or c["good"].split("; ", 1)[1])}</td></tr>'
        + ladder_row(c)
        for i, (c, x) in enumerate(top, 1))
    any_lad = any(c.get("lad") for c, x in top)

    best_log = best_log_update(load_best_log(root, D.league, d.get("season")), D, top, R.F is not None,
                               post=load_post_box(vb or Path(root).parent / "fb-value-board", D.league, d.get("season")))
    (Path(root) / "data" / "best_overall.json").write_text(json.dumps(best_log, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")


    def td_table(rows, start):
        body = "".join(
            f'<tr><td class="n">{i}</td><td>{bo_name(r["name"], r["team"], tag="b")}{itag(r)} <span class="tag">{E(r["team"])} {r["pos"]}</span></td>'
            f'<td><a href="#g{E(r["gid"])}">{E(gtitle(r["x"]["g"]))}</a></td><td>{r["tds"]} in {r["gp"]} ({r["split"]})</td>'
            f'<td>{E(r["oab"])} allows {E(r["allowed"] if r.get("ptd") is None else r["allowed"].replace(" rushing to backs", " to RBs").replace(" (all rushers)", ""))}</td>'
            + (f'<td class="r"><b>{r["ptd"] * 100:.0f}%</b></td>' if r.get("ptd") is not None   # the board's chance already counts team points
               else f'<td class="r">{half_up(r["pts"])}{" est." if r["est"] else ""}</td>') + '</tr>'
            for i, r in enumerate(rows, start))
        last = '<th class="r">TD chance</th>' if any(r.get("ptd") is not None for r in rows) else '<th class="r">Team pts</th>'
        return f'<table class="tdt"><thead><tr><th></th><th>Player</th><th>Game</th><th>TDs so far</th><th>Opponent</th>{last}</tr></thead><tbody>{body}</tbody></table>'

    league_name = "College football" if L == "CFB" else "NFL"
    half = TDN // 2 if L == "CFB" else TDN
    NTD = min(TDN, len(alltd))   # a playoff slate can have fewer scorers than the list holds
    td_html = f'''<section class="tdsec" id="td">
  <div class="kicker">{league_name} {WL} · {d.get("season", "")}</div>
  <h1 class="h1s">Most Likely to Score a TD</h1>
  <p class="lede">{f"The {NTD} likeliest rushing or receiving TD scorers across all {NG} games, by the value board's anytime-TD chance (passing TDs don't count). Each game page lists its top three under Touchdown watch." if R.F is not None else f'The {NTD} players with the best chance of a rushing or receiving touchdown, ranked across all {NG} games. Passing TDs do not count for quarterbacks. Each game page lists its own top three under "Touchdown watch".'}</p>
  {td_table(alltd[:half], 1)}
</section>''' + (f'''
<section class="tdsec">
  <h2 class="h2s">Most Likely to Score a TD, continued</h2>
  {td_table(alltd[half:TDN], half + 1)}
</section>''' if half < NTD else "")
    fb_note = "" if R.F is not None else (
        '<p class="tdw ambw bo-fb"><span class="tdl ambl">Fallback version</span> The value board\'s projections weren\'t available for this build, '
        "so this list is ranked by how soft the opposing defense is. That version has little record of finding players who beat their average "
        f"(about 44% against {BEST_BAR}% for other regulars); the value board version runs about 56%.</p>")
    best_html = f'''<section class="tdsec" id="best">
  <div class="kicker">{league_name} {WL} · {d.get("season", "")}</div>
  <h1 class="h1s">Best Overall Matchups</h1>
  <p class="lede">The strongest good spots across all {NG} games, ranked by production times {"how far the value board projects him above his season average" if R.F is not None else "how soft the opposing defense is at his position"}. One player per team, and only players who have played nearly every game.{" Under each player is his ladder at DraftKings and FanDuel: the main line, then the next three rungs down, with the price on the over." if any_lad else ""}</p>
  {fb_note}
  <table class="tdt"><thead><tr><th></th><th>Player</th><th>Game</th><th>Production</th><th>Matchup</th></tr></thead><tbody>{top_rows}</tbody></table>
</section>'''

    # Highest Floors: two pages, three lists side by side on each
    def floor_table(pos, key, head):
        rows = floors.get((pos, key)) or []
        body = "".join(f'<tr><td class="n">{i}</td><td>{bo_name(r["name"], r["team"], tag="b")}</td><td>{E(r["team"])}</td>'
                       f'<td class="r"><b>{r["floor"]}</b></td><td class="r dimc">{r["g"]}</td></tr>' for i, r in enumerate(rows, 1)) \
            or '<tr><td></td><td colspan="4" class="dimc">No one qualifies.</td></tr>'
        return (f'<div class="flcol"><h3 class="flh">{E(head)}</h3><table class="tdt flt"><thead><tr><th></th><th>Player</th><th>Team</th>'
                f'<th class="r">Floor</th><th class="r">Games</th></tr></thead><tbody>{body}</tbody></table></div>')
    floors_html = (f'''<section class="tdsec flsec" id="floors">
  <div class="kicker">{league_name} {WL} · {d.get("season", "")}</div>
  <h1 class="h1s">Highest Floors</h1>
  <p class="lede">{f"The {FLOOR_N} highest" if all(len(floors.get((p_, k_)) or []) >= FLOOR_N for p_, k_, _ in FLOOR_LISTS) else f"The highest (up to {FLOOR_N})"} every-game floors at each position across {"these" if part else "this week's"} games, from the value board: the yards he has reached in every game he has played this season (current team only, a quarterback's starts only, injury-shortened games left out; 3+ games). Players the board has ruled out are left out. Games: how many games the floor covers. Information, not a bet.</p>
  <div class="flgrid">{"".join(floor_table(*x) for x in FLOOR_LISTS[:3])}</div>
</section>
<section class="tdsec flsec">
  <h2 class="h2s">Highest Floors, continued</h2>
  <div class="flgrid">{"".join(floor_table(*x) for x in FLOOR_LISTS[3:])}</div>
</section>''') if floors else ""
    print(f"  report: Highest Floors {'added' if floors else 'left out (no value board floors for this week)'}")
    bye_html = bye_page(d, D, games, COL, league_name)
    print(f"  report: Coming Off a Bye {'added' if bye_html else 'left out (no byeTrends for this week, or no team off a bye)'}")

    third = math.ceil(NG / 3) if NG > 20 else NG
    def idx_table(rows):
        body = "".join(
            f'<tr><td class="n">{x["n"]}</td><td><a href="#g{E(x["g"]["id"])}"><b>{E(gtitle(x["g"]))}</b></a></td><td>{when(x["g"])[1][:3]} {when(x["g"])[2].replace(" ET", "")}</td>'
            f'<td>{spread_txt(x["g"]) if x["g"]["spread"] is not None else "<span class=dimc>no line</span>"}</td><td class="r">{num(x["g"]["total"]) if x["g"]["total"] is not None else ""}</td></tr>'
            for x in rows)
        return f'<table class="toc"><thead><tr><th></th><th>Game</th><th>Kickoff (ET)</th><th>Spread</th><th class="r">Total</th></tr></thead><tbody>{body}</tbody></table>'
    chunks = [G[i:i + third] for i in range(0, NG, third)] if NG else []
    index_html = f'<section class="idx" id="index"><h2 class="h2s">Games covered</h2><div class="idxgrid">{"".join(idx_table(c) for c in chunks)}</div></section>'

    nlines = sum(g["spread"] is not None for g in games)
    gen = datetime.fromisoformat(d["generatedAt"]).astimezone(ET) if d.get("generatedAt") else None
    if D.inj_src:
        try:
            ia = datetime.fromisoformat(D.inj_at.replace("Z", "+00:00")).astimezone(ET)
            ia = f', as of {ia.strftime("%b")} {ia.day}, {ia.strftime("%I:%M %p").lstrip("0")} ET'
        except Exception:
            ia = ""
        inj_note = (f'<li><b>Injuries.</b> Source: {E(D.inj_src)}{ia}. '
                    "Players listed out, doubtful, on IR or suspended are left out of the picks and named in the game read; "
                    "questionable players stay in, tagged Q. Players who missed their team's last game are also left out. "
                    "Schedule strength is not adjusted for.</li>")
    else:
        inj_note = ("<li><b>No injury data.</b> Players who missed their team's last game are left out and named in the game read. "
                    "Schedule strength is not adjusted for.</li>")
    scope_txt = {"bowls": f"all {NG} bowl games still to play", "playoff": f"the {NG} Playoff game{'' if NG == 1 else 's'} with both teams set"}.get(
        part, f"all {NG} games of {WL}")
    part_note = {
        "bowls": "<li><b>Bowls only.</b> Only bowl games and players on bowl teams. The Playoff has its own report.</li>",
        "playoff": "<li><b>Playoff only.</b> Only Playoff games with both teams set, and only players on those teams. The bowls have their own report. "
                   "The season-record pages (Best Overall record, Best Overall on the ladder, Touchdown tracker) are left out.</li>",
    }.get(part, "<li><b>Playoffs.</b> Only this round's teams. The season-record pages (Best Overall record, Best Overall on the ladder, "
                "Touchdown tracker) are left out of playoff reports.</li>" if playoff else "")
    def _d(g):
        dt = when(g)[0]; return f'{dt.strftime("%A")}, {dt.strftime("%b")} {dt.day}'
    rng = f"{_d(games[0])} through {_d(games[-1])}" if games else ""
    site = "rhyman7.github.io/cfb" if L == "CFB" else "rhyman7.github.io/nfl"
    css = (root / "scripts" / "report.css").read_text(encoding="utf-8")
    doc = f'''<!doctype html><html lang="en"><head><meta charset="utf-8"><title>{E(title_txt)}</title>
{font_css or FONT_LINK}
<style>{css}</style></head><body>
<header class="cover">
  <div class="kicker">{league_name} {WL} · {d.get("season", "")}</div>
  <h1>{E(title_txt)}</h1>
  <p class="lede">Who is set up for a good game, and who is not, in {scope_txt}{", from " + rng if rng else ""}. After the game pages come {"three rankings" if floors else "two rankings"} across the whole slate: the best overall matchups, the players most likely to score a touchdown{" and the highest every-game floors at each position" if floors else ""}{", then how teams coming off a bye week have done" if bye_html else ""}.</p>
  <div class="notes"><h2>How to read this</h2><ul>
    <li><b>Method.</b> Each player's per-game production is compared with how the opposing defense ranks against his position (backs, receivers, tight ends) and against the pass. Ranks are out of {D.NT}; #1 is the stingiest defense.</li>
    <li><b>Source.</b> Every number comes from the {L} dashboard ({site}), with stats through Week {D.through}{f" and lines as of {gen.strftime('%b')} {gen.day}" if gen else ""}. The report is built automatically after each data update.</li>
    <li><b>Lines.</b> {"Every game has a spread and total in the data." if nlines == NG else f"{nlines} of the {NG} games have a spread and total so far; the rest show No line yet, and their team points in the TD ranking are estimates (est.)."}</li>
    {inj_note}
    {part_note}
    <li><b>Green names.</b> Players on this week's Best Overall Matchups list are highlighted in green wherever they appear in the report, with their spot on the list beside them under Good spots. Under Touchdown watch, green marks players on the Most Likely to Score a TD list instead, with their spot on that list.</li>
  </ul></div>
</header>
{index_html}
{"".join(cards)}
{best_html}
{best_track_html(best_log, top, league_name)}
{"" if playoff else best_record_html(best_log, league_name, D.week)}
{"" if playoff else best_ladder_html(best_log, D.league, league_name)}
{td_html}
{tracker_html(tracker, league_name, D.week) if tracker and not playoff else ""}
{floors_html}
{bye_html}
</body></html>'''
    (out / f"{name}.html").write_text(doc, encoding="utf-8")
    ids = [g["id"] for g in games]
    (out / f"{name}-games.json").write_text(json.dumps({"league": D.league, "week": D.week, "season": d.get("season"), "part": part, "games": ids, "title": title_txt}, indent=1), encoding="utf-8")
    return out / f"{name}.html", ids, title_txt


def render_pdf(html_path, pdf_path, footer, browser=None):
    """Render report.html to a landscape-letter PDF. Pass an open Playwright browser to reuse it."""
    def go(b):
        pg = b.new_page()
        pg.goto(Path(html_path).resolve().as_uri(), wait_until="networkidle", timeout=60000)
        pg.evaluate("document.fonts.ready")
        pg.pdf(path=str(pdf_path), width="11in", height="8.5in", print_background=True, prefer_css_page_size=True, outline=True, tagged=True,
               display_header_footer=True, header_template="<span></span>",
               footer_template=f'<div style="font-size:7px;color:#777;width:100%;padding:0 0.55in;display:flex;justify-content:space-between;font-family:sans-serif"><span>{E(footer)}</span><span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>')
        pg.close()
    if browser is not None:
        return go(browser)
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        b = p.chromium.launch()
        go(b)
        b.close()


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=str(ROOT / "pdf"))
    ap.add_argument("--pdf", action="store_true")
    ap.add_argument("--font-css", default=None, help="replacement <link>/<style> for the Archivo font (offline builds)")
    a = ap.parse_args()
    # one report, or the college postseason's two: report.* first, then report-<part>.*
    for i, part in enumerate(report_parts(Data(json.loads((ROOT / "data" / "data.json").read_text(encoding="utf-8"))))):
        name = "report" if i == 0 else f"report-{part}"
        path, ids, title = build(ROOT, a.out, a.font_css, part=part, name=name)
        print(f"wrote {path} ({len(ids)} games)")
        if a.pdf:
            render_pdf(path, Path(a.out) / f"{name}.pdf", title)
            print("wrote", Path(a.out) / f"{name}.pdf")
