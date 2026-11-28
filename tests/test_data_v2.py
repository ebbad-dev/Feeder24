"""v2 data-layer tests: interval union of shed/trip, capped trip recency (7-day availability contract)."""
import sys
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
from feeder24 import core, data  # noqa: E402

T = pd.Timestamp


def _shed(rows):
    return pd.DataFrame(rows, columns=["feeder_id", "start_dt", "end_dt"])


def _trip(rows):
    return pd.DataFrame(rows, columns=["feeder_id", "trip_time_dt", "restored_time_dt"])


def _mins(shed, trip):
    m = data.union_off_minutes(_shed(shed), _trip(trip))
    return {(f, str(h)[11:16]): v for (f, h), v in m.items()}


def test_shed_only():
    assert _mins([("F1", T("2026-01-01 10:00"), T("2026-01-01 12:00"))], []) == {("F1", "10:00"): 60, ("F1", "11:00"): 60}


def test_trip_only_restored_inside_hour():
    assert _mins([], [("F1", T("2026-01-01 10:15"), T("2026-01-01 10:45"))]) == {("F1", "10:00"): 30}


def test_shed_overlapping_trip_is_union_not_sum():
    m = _mins([("F1", T("2026-01-01 10:00"), T("2026-01-01 10:40"))], [("F1", T("2026-01-01 10:20"), T("2026-01-01 10:50"))])
    assert m == {("F1", "10:00"): 50}                       # union 10:00-10:50, not 40+30=70


def test_multiple_overlaps_and_disjoint():
    m = _mins([("F1", T("2026-01-01 10:00"), T("2026-01-01 10:10")), ("F1", T("2026-01-01 10:30"), T("2026-01-01 10:40"))],
              [("F1", T("2026-01-01 10:05"), T("2026-01-01 10:35")), ("F2", T("2026-01-01 10:05"), T("2026-01-01 10:35"))])
    assert m == {("F1", "10:00"): 40, ("F2", "10:00"): 30}


def test_cross_midnight_and_missing_restoration():
    shed = core.parse_shedding(pd.DataFrame({"feeder_id": ["F1"], "date": ["01/01/2026"], "start_time": ["23:30"], "end_time": ["00:30"]}))
    m = data.union_off_minutes(shed[["feeder_id", "start_dt", "end_dt"]], _trip([("F1", T("2026-01-02 05:00"), pd.NaT)]))
    assert dict(m.items()) == {("F1", T("2026-01-01 23:00")): 30, ("F1", T("2026-01-02 00:00")): 30}   # NaT restoration dropped


def test_off_minutes_never_exceed_union():
    rng = np.random.default_rng(0); rows = []
    for _ in range(200):
        s = T("2026-01-01") + pd.Timedelta(minutes=int(rng.integers(0, 600))); rows.append(("F1", s, s + pd.Timedelta(minutes=int(rng.integers(1, 120)))))
    m = data.union_off_minutes(_shed(rows[:100]), _trip(rows[100:]))
    assert (m <= 60).all() and (m >= 0).all()
    merged = data.merge_intervals(pd.DataFrame(rows, columns=["feeder_id", "start", "end"]))
    assert abs(m.sum() - (merged["end"] - merged["start"]).dt.total_seconds().sum() / 60) < 1e-6


def test_days_since_trip_capped_to_history():
    XA = pd.read_pickle(ROOT / "data" / "processed" / "XA_train.pkl")
    assert XA["days_since_trip"].between(1, 8).all() and XA["days_since_trip"].notna().all()
    assert ((XA["days_since_trip"] == 8) == (XA["trip_in_7d"] == 0)).all()
