"""The Best Overall record's rules (scripts/records_rules.py, Outstanding tracker F34). The same file in
rhyman7/nfl and rhyman7/cfb."""
import datetime as dt
import sys
from pathlib import Path
from types import SimpleNamespace

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import records_check as K  # noqa: E402
import records_rules as R  # noqa: E402

NOW = dt.datetime(2027, 1, 2, tzinfo=dt.timezone.utc)


def doc(**picks):
    return {"season": 2026, "weeks": {"17": {"picks": picks}}}


def rewrites(a, b):
    return K.json_rewrites(a, b, lambda d: R._best(d, NOW))


def test_a_graded_pick_is_final_and_an_open_one_is_not():
    done, todo = {"name": "A", "avg": 50, "y": 60, "ly": 60, "res": "beat"}, {"name": "B", "avg": 40}
    assert rewrites(doc(X=done, Y=todo), doc(X=done, Y={"name": "C", "avg": 30})) == []
    assert rewrites(doc(X=done, Y=todo), doc(X=done)) == []
    assert rewrites(doc(X=done), doc(X=dict(done, avg=61, res="miss"))) == ["changed: 2026 week 17 X"]
    assert rewrites(doc(X=done), {"season": 2026, "weeks": {}}) == ["deleted: 2026 week 17 X"]      # a log that could not be read


def test_grades_fit_their_yards():
    check = lambda **p: R.best_grades(SimpleNamespace(json=lambda path: doc(**p)))
    assert check(X={"avg": 50, "y": 60, "res": "beat"}, Y={"avg": 50, "y": 50, "res": "miss"}, Z={"avg": 50, "res": "dnp"}, W={"avg": 9}) == []
    assert len(check(X={"avg": 50, "y": 40, "res": "beat"}, Y={"avg": 50, "res": "miss"}, Z={"avg": 50, "y": 3, "res": "dnp"})) == 3
