"""Bowl and playoff reports hold only their own games and teams (Ryan, Dec 18, 2026).

The college postseason (week 20) is two reports, Bowls and Playoff, and neither holds a game or a
player of the other. A Playoff game joins its report once both teams are set. Playoff reports
(college, and the NFL's playoff weeks) leave out the season-record pages, which list every team's
past picks. scripts/build_report.py is the same file in rhyman7/nfl and rhyman7/cfb; keep this
test the same in both.

Run: python -m pytest tests -q (no network: forecasts and the value board feed are off).
"""
import copy
import json
import re
import shutil
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import build_report as br  # noqa: E402

NO_FEED = Path("/nonexistent-value-board")
RECORD_PAGES = ('id="bestrecord"', 'id="bestladder"', 'id="tdtracker"')


def game(gid, rnd, away="AAA", home="HHH", tbd=False):
    return dict(id=gid, round=rnd, away=dict(abbr=away, tbd=tbd), home=dict(abbr=home, tbd=False))


def test_a_game_is_in_one_report_only():
    games = [game("b1", "Bowl"), game("p1", "First Round"), game("p2", "Quarterfinal", tbd=True), game("b2", None)]
    assert [g["id"] for g in br.part_games(games, "bowls")] == ["b1", "b2"]
    assert [g["id"] for g in br.part_games(games, "playoff")] == ["p1"]   # p2 waits for its second team
    assert [g["id"] for g in br.part_games(games, None)] == ["b1", "p1", "p2", "b2"]


def test_which_reports_a_week_has():
    both = [game("b1", "Bowl"), game("p1", "Semifinal")]
    D = lambda league, week, games: SimpleNamespace(league=league, week=week, games=games)
    assert br.report_parts(D("cfb", 20, both)) == ["bowls", "playoff"]
    assert br.report_parts(D("cfb", 20, both[1:])) == ["playoff"]      # the bowls are over
    assert br.report_parts(D("cfb", 20, both[:1])) == ["bowls"]
    assert br.report_parts(D("cfb", 20, [])) == [None]
    assert br.report_parts(D("cfb", 12, both)) == [None]               # an ordinary week: one report
    assert br.report_parts(D("nfl", 20, both)) == [None]               # the NFL's week 20 is the Divisional round


def test_names_and_playoff_rule():
    assert br.week_label("cfb", 20, "bowls") == "Bowls"
    assert br.week_label("cfb", 20, "playoff") == "Playoff"
    assert br.week_label("cfb", 20) == "Bowls & Playoff"
    assert br.week_label("nfl", 19) == "Wild Card" and br.week_label("cfb", 7) == "Week 7"
    assert br.is_playoff("cfb", 20, "playoff") and not br.is_playoff("cfb", 20, "bowls")
    assert br.is_playoff("nfl", 19) and br.is_playoff("nfl", 22) and not br.is_playoff("nfl", 18)
    assert not br.is_playoff("cfb", 20)


def copy_repo(tmp_path, d):
    """A copy of the repo to build in (build() also writes data/best_overall.json), with `d` as its data."""
    root = tmp_path / "repo"
    shutil.copytree(ROOT, root, ignore=shutil.ignore_patterns(".git", "pdf", "node_modules", "__pycache__"))
    (root / "data" / "data.json").write_text(json.dumps(d), encoding="utf-8")
    return root


def team_tags(html_text):
    """The team of every player tag in the report (<span class="tag">TEAM POS</span>)."""
    return {t.rsplit(" ", 1)[0] for t in re.findall(r'<span class="tag">([^<]+)</span>', html_text) if " " in t}


def test_college_postseason_reports_are_separate(tmp_path):
    d = json.loads((ROOT / "data" / "data.json").read_text(encoding="utf-8"))
    if "weekGames" not in d:
        pytest.skip("college only")
    d = copy.deepcopy(d)
    rows = [g for g in d["weekGames"] if not g.get("completed") and g["away"].get("key") and g["home"].get("key")]
    if len(rows) < 4:
        pytest.skip("fewer than four unplayed games in the data")
    # make this week a postseason week: half bowls, half Playoff, and one Playoff game missing a team
    d["currentWeek"] = 20
    half = len(rows) // 2
    for i, g in enumerate(rows):
        g["week"], g["round"] = 20, "Bowl" if i < half else "First Round"
    waiting = rows[-1]
    waiting["round"], waiting["away"] = "Quarterfinal", dict(name="TBD", key=None, abbr="TBD", tbd=True)
    bowls, playoff = rows[:half], rows[half:-1]
    root, out = copy_repo(tmp_path, d), tmp_path / "out"
    assert br.report_parts(br.Data(d)) == ["bowls", "playoff"]

    _, b_ids, b_title = br.build(root=root, out=out, vb=NO_FEED, wx_fetch=False, part="bowls", name="report")
    _, p_ids, p_title = br.build(root=root, out=out, vb=NO_FEED, wx_fetch=False, part="playoff", name="report-playoff")
    assert (b_title, p_title) == ("CFB Bowls Matchup Report", "CFB Playoff Matchup Report")
    assert b_ids == [g["id"] for g in bowls] and p_ids == [g["id"] for g in playoff]
    assert waiting["id"] not in b_ids + p_ids

    b_html = (out / "report.html").read_text(encoding="utf-8")
    p_html = (out / "report-playoff.html").read_text(encoding="utf-8")
    abbr = lambda gs: {g[s]["abbr"] for g in gs for s in ("away", "home")}
    assert team_tags(p_html) and team_tags(p_html) <= abbr(playoff)     # only Playoff teams' players
    # the Bowls report keeps the season-record pages (earlier weeks' picks, any team); everything else is bowl teams
    b_week = re.sub(r'<section class="tdsec tk.*?</section>', "", b_html, flags=re.S)
    assert team_tags(b_week) and team_tags(b_week) <= abbr(bowls)
    for g in bowls:
        assert f'id="g{g["id"]}"' in b_html and f'id="g{g["id"]}"' not in p_html
    for g in playoff:
        assert f'id="g{g["id"]}"' in p_html and f'id="g{g["id"]}"' not in b_html
    for page in RECORD_PAGES:
        assert page not in p_html, page
    assert 'id="best"' in p_html and 'id="td"' in p_html


def test_nfl_playoff_week_leaves_out_the_record_pages(tmp_path):
    d = json.loads((ROOT / "data" / "data.json").read_text(encoding="utf-8"))
    if "weekGames" in d:
        pytest.skip("NFL only")
    if not br.Data(d).games:
        pytest.skip("no unplayed game in the data")
    d = copy.deepcopy(d)
    d["schedule"]["week"] = 19
    root, out = copy_repo(tmp_path, d), tmp_path / "out"
    _, _, title = br.build(root=root, out=out, vb=NO_FEED, wx_fetch=False)
    html_text = (out / "report.html").read_text(encoding="utf-8")
    assert title == "NFL Wild Card Matchup Report"
    for page in RECORD_PAGES:
        assert page not in html_text, page
    assert 'id="best"' in html_text and 'id="td"' in html_text
