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


def _copy_with(fresh, name, fn):
    d = fresh / name; d.mkdir(exist_ok=True)
    for f in (fresh / "test").glob("*.csv"):
        fn(f.name, pd.read_csv(f, dtype=str)).to_csv(d / f.name, index=False)
    return d


def _same_window(run_full, run_other, wid):
    """Window `wid` predictions (A prob/flag, B demand, C shed) identical between two runs."""
    rows_a = pd.read_csv(RAW / "test" / "task_a_rows.csv").query("window_id == @wid")["row_id"]
    rows_b = pd.read_csv(RAW / "test" / "task_b_rows.csv").query("window_id == @wid")["row_id"]
    for k, rows, col in [(0, rows_a, "trip_prob"), (0, rows_a, "trip_flag"), (1, rows_b, "demand_mw"), (2, rows_b, "shed")]:
        x, y = run_full[k].set_index("row_id").loc[rows, col].values, run_other[k].set_index("row_id").loc[rows, col].values
        assert np.array_equal(x, y), (wid, col)


def test_shuffled_row_order_does_not_change_outputs(run1, fresh):
    d = _copy_with(fresh, "shuf", lambda n, t: t.sample(frac=1.0, random_state=1) if not n.startswith("sample_") else t)
    r = run_pipeline(d, fresh, ROOT / "models", fresh / "out_shuf", log=lambda *_: None)
    for wid in range(15):
        _same_window(run1, r, wid)


def test_changing_unrelated_window_does_not_change_window_0(run1, fresh):
    def perturb(n, t):
        if "window_id" in t and n == "meter_readings.csv":
            m = t["window_id"] != "0"; t.loc[m, "load"] = (pd.to_numeric(t.loc[m, "load"], errors="coerce") * 3).astype(str)
        if n == "trip_log.csv":
            extra = t[t["window_id"] == "1"].copy(); extra["window_id"] = "1"; t = pd.concat([t, extra, extra])
        return t
    r = run_pipeline(_copy_with(fresh, "pert", perturb), fresh, ROOT / "models", fresh / "out_pert", log=lambda *_: None)
    _same_window(run1, r, 0)


def test_single_window_alone_matches_full_run(run1, fresh):
    d = _copy_with(fresh, "solo", lambda n, t: t[t["window_id"] == "3"] if "window_id" in t else t[t["row_id"].isin(
        pd.read_csv(RAW / "test" / n.replace("sample_submission_", "task_").replace(".csv", "_rows.csv"), dtype=str).query("window_id == '3'")["row_id"])])
    r = run_pipeline(d, fresh, ROOT / "models", fresh / "out_solo", log=lambda *_: None)
    _same_window(run1, r, 3)


def test_target_day_trips_and_shedding_are_ignored(run1, fresh):
    day = pd.read_csv(RAW / "test" / "task_b_rows.csv").query("window_id == 2")["date"].iloc[0]
    d0 = pd.Timestamp(day)
    def inject(n, t):
        if n == "trip_log.csv":
            return pd.concat([t, pd.DataFrame({"window_id": "2", "feeder_id": "F07", "trip_time": [f"{day} 0{h}:10" for h in range(1, 6)],
                                               "restored_time": [f"{day} 0{h}:50" for h in range(1, 6)]})])
        if n == "shedding_log.csv":
            return pd.concat([t, pd.DataFrame({"window_id": "2", "feeder_id": "F07", "date": [d0.strftime("%d/%m/%Y")], "start_time": ["10:00"], "end_time": ["15:00"]})])
        return t
    r = run_pipeline(_copy_with(fresh, "inj", inject), fresh, ROOT / "models", fresh / "out_inj", log=lambda *_: None)
    _same_window(run1, r, 2)
