"""scripts/build_data.board_lines (Dec 16, 2026): a game with no cfbfastR line takes the value board's
market line from its feed (+ = home favored, flipped to the site's - = home favored); a line cfbfastR has is
kept; a feed for another week, or none, changes nothing."""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import build_data as B  # noqa: E402


def games():
    return [{"id": "1", "spread": None, "total": None, "completed": False},
            {"id": "2", "spread": -3.5, "total": 50.5, "completed": False},
            {"id": "3", "spread": None, "total": None, "completed": True},
            {"id": "4", "spread": None, "total": None, "completed": False}]


def feed(tmp_path, week=20):
    p = tmp_path / "cfb.json"
    p.write_text(json.dumps({"season": 2026, "week": week, "games": {
        "1": {"mkt_spread": 2.5, "mkt_total": 66.5}, "2": {"mkt_spread": -7.0, "mkt_total": 40.0},
        "3": {"mkt_spread": 1.0, "mkt_total": 50.0}}}))
    return p


def test_fills_only_missing_lines_of_games_to_come(tmp_path):
    g, notes = games(), []
    assert B.board_lines(g, 2026, 20, notes, path=feed(tmp_path), url=None) == 1
    assert (g[0]["spread"], g[0]["total"], g[0]["lineSource"]) == (-2.5, 66.5, "board")   # home favored by 2.5
    assert (g[1]["spread"], g[1]["total"]) == (-3.5, 50.5) and "lineSource" not in g[1]    # cfbfastR's line kept
    assert g[2]["spread"] is None and g[3]["spread"] is None                                # played; not in the feed
    assert notes and "1 Week 20" in notes[0]


def test_feed_for_another_week_or_missing_changes_nothing(tmp_path):
    g = games()
    assert B.board_lines(g, 2026, 20, [], path=feed(tmp_path, week=19), url=None) == 0
    assert B.board_lines(g, 2026, 20, [], path=tmp_path / "none.json", url=None) == 0
    assert g[0]["spread"] is None
