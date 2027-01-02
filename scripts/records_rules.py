"""What scripts/records_check.py checks in this repo: the Best Overall Matchups record (Outstanding tracker
F34, Jan 2, 2027), the one record kept here. A new append-only log or results file gets a line in RECORDS in
the same pull request, and a line in CHECKS if it is graded."""
from __future__ import annotations

import datetime as dt

F = "data/best_overall.json"
GRADE = ("y", "ly", "res")


def _best(d: dict, now: dt.datetime) -> dict:
    """A graded pick is final: what was picked, his average, his ladder and the grade. Picks still to be
    graded are the build's to change until kickoff (best_log_update keeps the pick a started game had)."""
    return {f"{d.get('season')} week {wk} {team}": k for wk, w in (d.get("weeks") or {}).items()
            for team, k in (w.get("picks") or {}).items() if k.get("res")}


# (glob, kind, rule). The rule says which rows are final.
RECORDS = [(F, "json", _best), ("data/corrections/*.json", "json", lambda d, now: d)]


def best_grades(t) -> list[str]:
    """Each grade follows from the yards saved beside it and his average; a did-not-play has no yards."""
    out = []
    for wk, w in ((t.json(F) or {}).get("weeks") or {}).items():
        for team, k in (w.get("picks") or {}).items():
            res = k.get("res")
            if res and (any(x in k for x in ("y", "ly")) if res == "dnp" else
                        "y" not in k or res != ("beat" if k["y"] > k["avg"] else "miss")):
                out.append(f"{F}: grade doesn't fit, week {wk} {team} {k.get('name')} ({k.get('y')} yards, average {k.get('avg')}, {res})")
    return out


CHECKS = [("Best Overall grades", best_grades)]
