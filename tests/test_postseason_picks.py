"""College postseason Best Overall picks (Dec 20, 2026): kept per game, graded from the value board's
week-20 box scores, and bowl picks left out of every record. Same file in rhyman7/nfl and rhyman7/cfb."""
import json
import sys
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import build_report as R  # noqa: E402


def test_playoff_round_all_eras():
    import pytest
    pytest.importorskip("pandas")      # the NFL repo's smoke test runs without pandas
    import build_data as BD
    if not hasattr(BD, "postseason_round"):    # the NFL site has no college postseason
        return
    r = lambda note: BD.postseason_round({"season_type": 3, "notes_headline": note})
    assert r("College Football Playoff First Round Game") == "First Round"
    assert r("Chick-fil-A Peach Bowl - CFP Semifinal") == "Semifinal"
    assert r("CFP National Championship Pres. by AT&T") == "National Championship"
    assert r("Myrtle Beach Bowl") == "Bowl"
    assert BD.postseason_round({"season_type": 2, "notes_headline": "SEC Championship"}) is None


def _D(games, week_games):
    T = {"Indiana": {"abbr": "IU"}, "BYU": {"abbr": "BYU"}, "Tulsa": {"abbr": "TLSA"}, "Kennesaw State": {"abbr": "KENN"}}
    return SimpleNamespace(league="cfb", week=20, games=games, d={"weekGames": week_games}, T=T,
                           by_abbr={t["abbr"]: n for n, t in T.items()}, GL={}, team_games=lambda key: [])


def _side(abbr):
    return {"abbr": abbr}


def test_picks_per_game_and_bowls_left_out(tmp_path):
    now = datetime(2026, 12, 18, 12, tzinfo=timezone.utc)
    wg = [{"id": "1", "start": "2026-12-15T22:30Z", "away": _side("KENN"), "home": _side("TLSA"), "round": "Bowl"},
          {"id": "2", "start": "2026-12-19T01:00Z", "away": _side("IU"), "home": _side("BYU"), "round": "First Round"},
          {"id": "3", "start": "2027-01-01T20:00Z", "away": _side("IU"), "home": _side("BYU"), "round": "Quarterfinal"}]
    # an old team-keyed pick (before Dec 20) for the bowl
    log = {"league": "cfb", "season": 2026, "weeks": {"20": {"picks": {
        "TLSA": dict(rk=1, name="A", pos="RB", opp="KENN", log="TLSA|11", kind="scrim", avg=50.0, proj=None, v="board", at="2026-12-15T20:00Z")}}}}
    top = [({"team": "IU", "name": "B", "pos": "QB", "log": "IU|22", "kind": "pass", "avg": 200.0, "proj": 210.0}, None)]
    D = _D([{"id": "2", "start": "2026-12-19T01:00Z", "away": _side("IU"), "home": _side("BYU"), "round": "First Round"},
            {"id": "3", "start": "2027-01-01T20:00Z", "away": _side("IU"), "home": _side("BYU"), "round": "Quarterfinal"}], wg)
    post = {"final": {"1", "2"}, "box": {("1", "11"): {"pYds": 0, "rYds": 70, "recYds": 5}, ("2", "22"): {"pYds": 250, "rYds": 10, "recYds": 0}}}
    R.best_log_update(log, D, top, True, now=now, post=None)
    picks = log["weeks"]["20"]["picks"]
    assert set(picks) == {"TLSA|1", "IU|2", "IU|3"}, picks
    assert picks["TLSA|1"]["bowl"] == 1 and picks["TLSA|1"]["round"] == "Bowl"
    assert picks["IU|2"]["round"] == "First Round" and "bowl" not in picks["IU|2"]
    # after the first round: its pick stays, the quarterfinal keeps its own; both finals grade from the box
    R.best_log_update(log, D, top, True, now=datetime(2026, 12, 20, tzinfo=timezone.utc), post=post)
    assert picks["IU|2"]["res"] == "beat" and picks["IU|2"]["y"] == 250
    assert picks["TLSA|1"]["res"] == "beat" and picks["TLSA|1"]["y"] == 75
    assert "res" not in picks["IU|3"]
    # the records count the Playoff pick only
    past = R.best_track_html(log, [({"team": "IU", "name": "B", "pos": "QB", "log": "IU|22"}, None),
                                   ({"team": "TLSA", "name": "A", "pos": "RB", "log": "TLSA|11"}, None)], "CFB")
    assert "First time on the list" in past     # A's only pick is a bowl pick: not counted
    assert R.counts(picks["IU|2"]) and not R.counts(picks["TLSA|1"])


def test_load_post_box(tmp_path):
    a = {"games": {"2026_20_IU_BYU": {"game_id": 401874295}},
         "actuals": {"2026_20_IU_BYU": {"22": {"pass_yds": 250.0, "rush_yds": 10.0, "rec_yds": 0.0}}}}
    p = tmp_path / "docs" / "cfb" / "archive"
    p.mkdir(parents=True)
    (p / "2026_w20.json").write_text(json.dumps(a))
    b = R.load_post_box(tmp_path, "cfb", 2026)
    assert b["final"] == {"401874295"} and b["box"][("401874295", "22")] == {"pYds": 250.0, "rYds": 10.0, "recYds": 0.0}
    assert R.load_post_box(tmp_path, "nfl", 2026) is None
