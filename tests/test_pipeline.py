"""Integration, robustness and leakage tests for the unified pipeline (runs the real models on a FRESH COPY of data/raw/test)."""
import shutil, sys
from pathlib import Path
import numpy as np, pandas as pd, pytest
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
from feeder24.inference import run_pipeline, validate_input_folder, InputError  # noqa: E402

RAW = ROOT / "data" / "raw"


@pytest.fixture(scope="module")
def fresh(tmp_path_factory):
    base = tmp_path_factory.mktemp("fresh"); shutil.copytree(RAW / "test", base / "test"); shutil.copy(RAW / "feeders.csv", base); shutil.copy(RAW / "calendar.csv", base)
    return base


@pytest.fixture(scope="module")
def run1(fresh):
    return run_pipeline(fresh / "test", fresh, ROOT / "models", fresh / "out1", log=lambda *_: None)


def test_row_counts_schema_and_critical_rule(run1, fresh):
    a, b, c, _, man = run1
    assert (len(a), len(b), len(c)) == (2400, 14400, 14400)
    for n, cols in [("a", ["row_id", "trip_prob", "trip_flag"]), ("b", ["row_id", "demand_mw"]), ("c", ["row_id", "shed"])]:
        s = pd.read_csv(fresh / "out1" / f"submission_{n}.csv"); smp = pd.read_csv(fresh / "test" / f"sample_submission_{n}.csv")
        assert list(s.columns) == cols == list(smp.columns) and (s.row_id.values == smp.row_id.values).all() and not s.isna().any().any()
    assert man["row_counts"] == {"a": 2400, "b": 14400, "c": 14400}


def test_deterministic_repeat_run(run1, fresh):
    run_pipeline(fresh / "test", fresh, ROOT / "models", fresh / "out2", log=lambda *_: None)
    for n in "abc":
        assert (fresh / "out1" / f"submission_{n}.csv").read_bytes() == (fresh / "out2" / f"submission_{n}.csv").read_bytes()


def test_no_leakage_from_target_day_rows(run1, fresh):
    """Injecting absurd meter rows ON the target day of window 0 must not change any output."""
    m = pd.read_csv(fresh / "test" / "meter_readings.csv", dtype=str)
    day = pd.read_csv(fresh / "test" / "task_b_rows.csv").query("window_id == 0")["date"].iloc[0]
    fake = pd.DataFrame({"window_id": "0", "feeder_id": "F01", "ts": [f"{day} {h:02d}:00:00" for h in range(24)], "load": "99.0", "voltage_kv": "11.0"})
    (fresh / "leak").mkdir(exist_ok=True)
    for f in (fresh / "test").glob("*.csv"):
        shutil.copy(f, fresh / "leak" / f.name)
    pd.concat([m, fake]).to_csv(fresh / "leak" / "meter_readings.csv", index=False)
    run_pipeline(fresh / "leak", fresh, ROOT / "models", fresh / "out_leak", log=lambda *_: None)
    for n in "abc":
        assert (fresh / "out1" / f"submission_{n}.csv").read_bytes() == (fresh / "out_leak" / f"submission_{n}.csv").read_bytes()


def test_windows_are_independent(run1, fresh):
    """Dropping every other window must leave the remaining windows' predictions unchanged."""
    keep = {str(i) for i in range(0, 15, 2)}; d = fresh / "half"; d.mkdir(exist_ok=True)
    for f in (fresh / "test").glob("*.csv"):
        t = pd.read_csv(f, dtype=str)
        (t[t["window_id"].isin(keep)] if "window_id" in t else t).to_csv(d / f.name, index=False)
    a, b, c, _, _ = run_pipeline(d, fresh, ROOT / "models", fresh / "out_half", log=lambda *_: None)
    full_a, full_b = run1[0].set_index("row_id"), run1[1].set_index("row_id")
    assert np.allclose(full_a.loc[a.row_id, "trip_prob"].values, a["trip_prob"].values) and np.allclose(full_b.loc[b.row_id, "demand_mw"].values, b["demand_mw"].values)


@pytest.mark.parametrize("breakage", ["missing_file", "missing_column", "dup_rowid", "unknown_feeder", "incomplete_supply"])
def test_malformed_inputs_fail_clearly(fresh, breakage, tmp_path):
    d = tmp_path / "t"; shutil.copytree(fresh / "test", d)
    if breakage == "missing_file":
        (d / "weather.csv").unlink()
    elif breakage == "missing_column":
        t = pd.read_csv(d / "meter_readings.csv"); t.drop(columns="voltage_kv").to_csv(d / "meter_readings.csv", index=False)
    elif breakage == "dup_rowid":
        t = pd.read_csv(d / "task_b_rows.csv"); t.loc[1, "row_id"] = t.loc[0, "row_id"]; t.to_csv(d / "task_b_rows.csv", index=False)
    elif breakage == "unknown_feeder":
        t = pd.read_csv(d / "task_a_rows.csv"); t.loc[0, "feeder_id"] = "F99"; t.to_csv(d / "task_a_rows.csv", index=False)
    elif breakage == "incomplete_supply":
        t = pd.read_csv(d / "station_supply.csv"); t.iloc[1:].to_csv(d / "station_supply.csv", index=False)
    with pytest.raises(InputError):
        validate_input_folder(d, fresh)


def test_valid_folder_passes_preflight(fresh):
    assert validate_input_folder(fresh / "test", fresh)["ok"]
