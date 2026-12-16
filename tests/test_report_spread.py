"""The matchup report prints the favored team with the line (open item D12, Dec 15, 2026).

Pins the spread sign in scripts/build_report.py, the same file in rhyman7/nfl and rhyman7/cfb
(keep this test the same in both). The dashboards store spreads with different signs:
  NFL  data/data.json schedule.games[].spread: + = home favored (nflverse spread_line)
  CFB  data/data.json weekGames[].spread:      - = home favored (the home team's line)
The report prints "<favored team> -<points>" (spread_txt). Basketball printed "MEM +8.5" for
MEM -8.5 (Antigravity F-01); H28 found football correct, and this keeps it so.

Run: python -m pytest tests -q (no network: forecasts and the value board feed are off).
"""
import copy
import json
import re
import shutil
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import build_report as br  # noqa: E402

MINUS = "−"
NO_FEED = Path("/nonexistent-value-board")


def upcoming(d):
    """(game, home favored?) for the upcoming games with a non-zero line, from the raw file."""
    if "weekGames" in d:  # college
        return [(g, g["spread"] < 0) for g in d["weekGames"]
                if not g.get("completed") and g.get("spread") not in (None, 0)]
    return [(g, g["spread"] > 0) for g in d["schedule"]["games"]
            if g.get("awayScore") is None and g.get("spread") not in (None, 0)]


def abbrs(d):
    """Each game's away and home abbreviations, as the report labels them."""
    return {g["id"]: (g["away"]["abbr"], g["home"]["abbr"]) for g in br.Data(d).games}


def spread_cell(html_text, gid):
    """The text of one game's Spread cell in report.html."""
    start = html_text.find(f'id="g{gid}"')
    assert start >= 0, f"game {gid} not in the report"
    m = re.search(r'<div class="lbl">Spread</div><div class="big">([^<]*)</div>', html_text[start:])
    assert m, f"no Spread cell for {gid}"
    return m.group(1)


def copy_repo(tmp_path):
    """A copy of the repo to build in: build() also writes data/best_overall.json."""
    root = tmp_path / "repo"
    shutil.copytree(ROOT, root, ignore=shutil.ignore_patterns(".git", "pdf", "node_modules", "__pycache__"))
    return root


def build(root, out):
    br.build(root=root, out=out, vb=NO_FEED, wx_fetch=False)
    return (Path(out) / "report.html").read_text(encoding="utf-8")


def check(d, html_text, games):
    names = abbrs(d)
    for g, home_fav in games:
        away, home = names[g["id"]]
        want = f"{home if home_fav else away} {MINUS}{br.num(abs(g['spread']))}"
        assert spread_cell(html_text, g["id"]) == want, g["id"]


def test_this_week_prints_the_favored_team(tmp_path):
    d = json.loads((ROOT / "data" / "data.json").read_text(encoding="utf-8"))
    games = upcoming(d)
    if not games:
        pytest.skip("no upcoming game with a line this week")
    check(d, build(copy_repo(tmp_path), tmp_path / "out"), games)


def test_flipping_the_stored_sign_flips_the_favorite(tmp_path):
    d = json.loads((ROOT / "data" / "data.json").read_text(encoding="utf-8"))
    games = upcoming(d)
    if not games:
        pytest.skip("no upcoming game with a line this week")
    root = copy_repo(tmp_path)
    flipped = copy.deepcopy(d)
    gid = games[0][0]["id"]
    rows = flipped["weekGames"] if "weekGames" in flipped else flipped["schedule"]["games"]
    for g in rows:
        if g["id"] == gid:
            g["spread"] = -g["spread"]
    (root / "data" / "data.json").write_text(json.dumps(flipped), encoding="utf-8")
    g = next(x for x in rows if x["id"] == gid)
    home_fav = (g["spread"] < 0) if "weekGames" in flipped else (g["spread"] > 0)
    assert home_fav != games[0][1]
    check(flipped, build(root, tmp_path / "out"), [(g, home_fav)])


def test_missing_line_comes_from_the_value_board_feed(tmp_path):
    """Dec 16, 2026: a game with no line in the dashboard's file (cfbfastR has none for bowls) takes the value
    board's market line from its feed (mkt_spread, + = home favored), and a line the file has is kept."""
    d = json.loads((ROOT / "data" / "data.json").read_text(encoding="utf-8"))
    games = upcoming(d)
    if len(games) < 2:
        pytest.skip("fewer than two upcoming games with a line this week")
    root = copy_repo(tmp_path)
    rows = d["weekGames"] if "weekGames" in d else d["schedule"]["games"]
    blank, keep = games[0][0]["id"], games[1][0]["id"]
    for g in rows:
        if g["id"] == blank:
            g["spread"], g["total"] = None, None
    (root / "data" / "data.json").write_text(json.dumps(d), encoding="utf-8")
    D = br.Data(d)
    feed = {"season": d.get("season"), "week": D.week, "players": {"ZZZ|nobody": {"pos": "WR"}},
            "games": {str(blank): {"mkt_spread": 7.0, "mkt_total": 50.5}, str(keep): {"mkt_spread": 30.0, "mkt_total": 99.5}}}
    vb = tmp_path / "vb"
    (vb / "docs" / "feed").mkdir(parents=True)
    league = "cfb" if "weekGames" in d else "nfl"
    (vb / "docs" / "feed" / f"{league}.json").write_text(json.dumps(feed), encoding="utf-8")
    br.build(root=root, out=tmp_path / "out", vb=vb, wx_fetch=False)
    html_text = (tmp_path / "out" / "report.html").read_text(encoding="utf-8")
    names = abbrs(d)
    assert spread_cell(html_text, blank) == f"{names[blank][1]} {MINUS}7"      # home favored by 7
    kept = games[1]
    away, home = names[keep]
    assert spread_cell(html_text, keep) == f"{home if kept[1] else away} {MINUS}{br.num(abs(kept[0]['spread']))}"
