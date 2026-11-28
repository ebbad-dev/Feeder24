"""Unified FEEDER-24 inference backend: validate folder -> per-window cleaning -> Task A/B -> Task C optimisation -> replay report -> CSVs.

No retraining, no manual steps.  Each window is processed independently (no cross-window history leakage)."""
import hashlib, json, platform, sys, time
from pathlib import Path
import numpy as np, pandas as pd
import joblib, sklearn

from . import core, data, features
from .optimization.planner import plan_day
from .optimization.replay import replay

REQUIRED = {
    "meter_readings.csv": ["window_id", "feeder_id", "ts", "load", "voltage_kv"],
    "shedding_log.csv": ["window_id", "feeder_id", "date", "start_time", "end_time"],
    "trip_log.csv": ["window_id", "feeder_id", "trip_time", "restored_time"],
    "weather.csv": ["window_id", "ts_local", "temp_c", "humidity", "wind_kmh", "rain_mm", "cloud_pct"],
    "station_supply.csv": ["window_id", "grid_station", "date", "hour", "available_mw"],
    "task_a_rows.csv": ["row_id", "window_id", "feeder_id", "date", "block", "complaints_24h"],
    "task_b_rows.csv": ["row_id", "window_id", "feeder_id", "date", "hour"],
}
SHARED = {"feeders.csv": ["feeder_id", "grid_station", "category", "critical", "capacity_mw", "transformer_age_years", "loss_band", "priority_weight", "commissioned"],
          "calendar.csv": ["date", "is_holiday", "ramadan"]}


class InputError(Exception):
    pass


def validate_input_folder(test_dir, shared_dir):
    """Fail BEFORE inference on missing files/columns, duplicate keys or inconsistent references. Returns a report dict."""
    test_dir, shared_dir = Path(test_dir), Path(shared_dir); errors, warnings, info = [], [], {}
    tabs = {}
    for folder, spec in [(test_dir, REQUIRED), (shared_dir, SHARED)]:
        for fn, cols in spec.items():
            p = folder / fn
            if not p.exists():
                errors.append(f"missing required file: {p}"); continue
            df = pd.read_csv(p, dtype=str, keep_default_na=False, na_values=[""])
            miss = [c for c in cols if c not in df.columns]
            if miss:
                errors.append(f"{fn}: missing columns {miss}")
            tabs[fn] = df
    if errors:
        raise InputError("; ".join(errors))
    feeders = set(tabs["feeders.csv"]["feeder_id"]); stations = set(tabs["feeders.csv"]["grid_station"])
    if tabs["feeders.csv"]["feeder_id"].duplicated().any():
        errors.append("feeders.csv: duplicate feeder_id")
    for fn in ["task_a_rows.csv", "task_b_rows.csv"]:
        t = tabs[fn]
        if t["row_id"].duplicated().any():
            errors.append(f"{fn}: duplicate row_id")
        bad = set(t["feeder_id"]) - feeders
        if bad:
            errors.append(f"{fn}: unknown feeder_id {sorted(bad)[:5]}")
    for fn in ["meter_readings.csv", "shedding_log.csv", "trip_log.csv"]:
        bad = set(tabs[fn]["feeder_id"]) - feeders
        if bad:
            errors.append(f"{fn}: unknown feeder_id {sorted(bad)[:5]}")
    bad = set(tabs["station_supply.csv"]["grid_station"]) - stations
    if bad:
        errors.append(f"station_supply.csv: unknown station {sorted(bad)}")
    wins = sorted(set(tabs["task_b_rows.csv"]["window_id"]), key=lambda x: int(x))
    info["windows"] = len(wins)
    for wid in wins:
        d = tabs["task_b_rows.csv"].query("window_id == @wid")["date"].unique()
        if len(d) != 1:
            errors.append(f"window {wid}: task_b_rows has {len(d)} target dates (expected 1)")
        s = tabs["station_supply.csv"].query("window_id == @wid")
        if s.groupby("grid_station")["hour"].nunique().min() < 24 if len(s) else True:
            errors.append(f"window {wid}: station_supply incomplete (needs 24 hours for every station)")
        if wid not in set(tabs["meter_readings.csv"]["window_id"]):
            warnings.append(f"window {wid}: no meter history")
    if tabs["station_supply.csv"].duplicated(["window_id", "grid_station", "hour"]).any():
        errors.append("station_supply.csv: duplicate (window, station, hour)")
    for fn in ["meter_readings.csv", "weather.csv"]:
        for col in {"meter_readings.csv": ["load", "voltage_kv"], "weather.csv": ["temp_c", "humidity"]}[fn]:
            bad = pd.to_numeric(tabs[fn][col], errors="coerce").isna().sum()
            if bad:
                warnings.append(f"{fn}: {int(bad)} non-numeric/missing values in {col}")
    info["rows"] = {fn: int(len(t)) for fn, t in tabs.items()}
    if errors:
        raise InputError("; ".join(errors))
    return {"ok": True, "warnings": warnings, **info}


def _num(df, cols):
    return df.assign(**{c: pd.to_numeric(df[c]) for c in cols})


def run_pipeline(test_dir, shared_dir, models_dir, out_dir, log=print):
    t_start = time.perf_counter(); test_dir, shared_dir, models_dir, out_dir = map(Path, (test_dir, shared_dir, models_dir, out_dir))
    out_dir.mkdir(parents=True, exist_ok=True)
    pre = validate_input_folder(test_dir, shared_dir); log(f"input validated: {pre['windows']} windows, warnings: {len(pre['warnings'])}")
    T = core.load_folder(test_dir)
    feeders = pd.read_csv(shared_dir / "feeders.csv", dtype=str).assign(
        critical=lambda d: d["critical"].astype(int), priority_weight=lambda d: d["priority_weight"].astype(float),
        capacity_mw=lambda d: d["capacity_mw"].astype(float), transformer_age_years=lambda d: d["transformer_age_years"].astype(int))
    cal = pd.read_csv(shared_dir / "calendar.csv", dtype=str).assign(date_d=lambda d: pd.to_datetime(d["date"]), is_holiday=lambda d: d["is_holiday"].astype(int),
                                                                       ramadan=lambda d: d["ramadan"].astype(int))[["date_d", "is_holiday", "ramadan"]]
    static = feeders[["feeder_id", "grid_station", "category", "critical", "capacity_mw", "transformer_age_years", "loss_band", "priority_weight"]]
    cap = feeders.set_index("feeder_id")["capacity_mw"]; fids = feeders["feeder_id"].tolist()
    stations = sorted(feeders["grid_station"].unique()); sidx = feeders["grid_station"].map({s: i for i, s in enumerate(stations)}).values
    w, crit = feeders["priority_weight"].values, feeders["critical"].values
    A = joblib.load(models_dir / "task_a_model.pkl"); B = joblib.load(models_dir / "task_b_model.pkl")
    C = json.loads((models_dir / "task_c_config.json").read_text()); lib = np.load(models_dir / "task_c_residual_library.npy")
    meter_all = core.parse_meter(T["meter_readings.csv"]); shed_all = core.parse_shedding(T["shedding_log.csv"]); trips_all = core.parse_trips(T["trip_log.csv"])
    a_rows_all = T["task_a_rows.csv"].assign(row_id=lambda d: d["row_id"].astype(int), block=lambda d: d["block"].astype(int), date_d=lambda d: pd.to_datetime(d["date"]),
                                             complaints_00=lambda d: d["complaints_24h"].astype(int))
    b_rows_all = T["task_b_rows.csv"].assign(row_id=lambda d: d["row_id"].astype(int), hour=lambda d: d["hour"].astype(int), date_d=lambda d: pd.to_datetime(d["date"]))
    supply_all = T["station_supply.csv"].assign(available_mw=lambda d: d["available_mw"].astype(float), hour=lambda d: d["hour"].astype(int))
    wins = sorted(b_rows_all["window_id"].unique(), key=int)
    subs_a, subs_b, subs_c, details, dq, costs, sthr = [], [], [], [], {}, [], []
    for wid in wins:
        sel = lambda df: df[df["window_id"] == wid]
        ar, br = sel(a_rows_all), sel(b_rows_all); day = br["date_d"].iloc[0]
        meter, shed, trips = sel(meter_all), sel(shed_all), sel(trips_all); wx = sel(T["weather.csv"])
        mclean = data.clean_meter(meter)
        hist = data.build_history(mclean, shed, trips, feeders, day - pd.Timedelta(days=7), day - pd.Timedelta(hours=1))
        hist = hist[hist["ts_pkt"] < day]                                         # nothing from the target day, ever
        assert hist["ts_pkt"].max() < day, "history leaks into the target day"
        q = data.quality_summary(hist); q.update({"meter_rows": int(len(meter)), "duplicates_removed": int(len(meter) - len(mclean)), "target_day": str(day.date())})
        dq[str(wid)] = q
        XA = features.build_a(A["feature_set"], ar[["row_id", "window_id", "feeder_id", "date_d", "block", "complaints_00"]], hist, trips, wx, cap, cal, static)
        pa = A["model"].predict(XA)
        subs_a.append(pd.DataFrame({"row_id": XA["row_id"].values, "trip_prob": np.round(pa, 6), "trip_flag": (pa >= A["cutoff"]).astype(int)}))
        XB = features.build_b(B["feature_set"], br[["row_id", "window_id", "feeder_id", "date_d", "hour"]], hist, wx, cal, static)
        XB["pred"] = B["model"].predict(XB)
        subs_b.append(pd.DataFrame({"row_id": XB["row_id"].values, "demand_mw": np.round(XB["pred"].values, 4)}))
        Dhat = XB.pivot_table(index="feeder_id", columns="hour", values="pred").reindex(fids).reindex(columns=range(24)).values
        sp = sel(supply_all); supply = np.vstack([sp[sp["grid_station"] == s].set_index("hour")["available_mw"].reindex(range(24)).values for s in stations])
        plan = plan_day(Dhat, supply, sidx, w, crit, lib, n_scen=C["n_scenarios"], seed=C["seed"], max_iter=C["max_iter"], beam_width=int(C.get("beam_width", 0)))
        r = replay(Dhat, plan, supply, sidx, w, crit); r0 = replay(Dhat, np.zeros_like(plan), supply, sidx, w, crit)
        costs.append({"window_id": wid, "target_day": str(day.date()), "forecast_cost_plan": r.total, "forecast_cost_no_shed": r0.total, **{f"plan_{k}": v for k, v in r.parts.items()}, **r.counts})
        for si, s in enumerate(stations):
            for h in range(24):
                sthr.append({"window_id": wid, "grid_station": s, "hour": h, "available_mw": supply[si, h], "forecast_draw_incl_pickup_mw": r.draw[si, h],
                             "breaker_under_forecast": bool(r.breaker[si, h]), "feeders_shed": int(r.planned_off[sidx == si, h].sum())})
        pm = pd.DataFrame(plan, index=fids, columns=range(24)).stack().rename("shed").rename_axis(["feeder_id", "hour"]).reset_index()
        pk = pd.DataFrame(r.pickup_mult, index=fids, columns=range(24)).stack().rename("pickup_mult").rename_axis(["feeder_id", "hour"]).reset_index()
        subs_c.append(br[["row_id", "feeder_id", "hour"]].merge(pm, on=["feeder_id", "hour"], how="left")[["row_id", "shed"]])
        d = XB[["feeder_id", "grid_station", "date_d", "hour", "pred"]].merge(pm, on=["feeder_id", "hour"]).merge(pk, on=["feeder_id", "hour"]).assign(window_id=str(wid), block=lambda x: x["hour"] // 6)
        d = d.merge(XA[["feeder_id", "block"]].assign(trip_prob=pa), on=["feeder_id", "block"], how="left")
        d = d.merge(sp[["grid_station", "hour", "available_mw"]], on=["grid_station", "hour"], how="left"); details.append(d)
        log(f"window {wid}: day {day.date()} | forecast replay cost {r.total:.0f} (no shed {r0.total:.0f}) | overload station-hours {r.counts['overload_station_hours']}")
    sub_a = pd.concat(subs_a).sort_values("row_id").reset_index(drop=True); sub_b = pd.concat(subs_b).sort_values("row_id").reset_index(drop=True)
    sub_c = pd.concat(subs_c).sort_values("row_id").reset_index(drop=True); sub_c["shed"] = sub_c["shed"].fillna(0).astype(int)
    validate_submissions(sub_a, sub_b, sub_c, T, feeders)
    sub_a.to_csv(out_dir / "submission_a.csv", index=False); sub_b.to_csv(out_dir / "submission_b.csv", index=False); sub_c.to_csv(out_dir / "submission_c.csv", index=False)
    pd.concat(details).to_csv(out_dir / "detail_forecast_risk_plan.csv", index=False)
    pd.DataFrame(costs).to_csv(out_dir / "task_c_cost_breakdown.csv", index=False); pd.DataFrame(sthr).to_csv(out_dir / "task_c_station_hour_report.csv", index=False)
    (out_dir / "data_quality_report.json").write_text(json.dumps({"preflight": pre, "windows": dq}, indent=1))
    elapsed = time.perf_counter() - t_start
    manifest = {"elapsed_s": round(elapsed, 2), "python": sys.version.split()[0], "platform": platform.platform(), "sklearn": sklearn.__version__, "pandas": pd.__version__,
                "numpy": np.__version__, "test_dir": str(test_dir), "outputs": {n: hashlib.sha256((out_dir / n).read_bytes()).hexdigest()[:16] for n in ["submission_a.csv", "submission_b.csv", "submission_c.csv"]},
                "row_counts": {"a": len(sub_a), "b": len(sub_b), "c": len(sub_c)}, "task_a_cutoff": A["cutoff"], "task_c": C,
                "model_files_mb": {p.name: round(p.stat().st_size / 1e6, 3) for p in models_dir.glob("*") if p.is_file()}}
    (out_dir / "run_manifest.json").write_text(json.dumps(manifest, indent=1)); log(f"done in {elapsed:.1f}s")
    return sub_a, sub_b, sub_c, pd.concat(details), manifest


def validate_submissions(sub_a, sub_b, sub_c, T, feeders):
    ra, rb = T["task_a_rows.csv"], T["task_b_rows.csv"]
    for name, sub, rows, cols in [("A", sub_a, ra, ["row_id", "trip_prob", "trip_flag"]), ("B", sub_b, rb, ["row_id", "demand_mw"]), ("C", sub_c, rb, ["row_id", "shed"])]:
        assert list(sub.columns) == cols, (name, list(sub.columns))
        assert len(sub) == len(rows) and set(sub["row_id"]) == set(rows["row_id"].astype(int)) and not sub["row_id"].duplicated().any(), f"{name}: row coverage"
        assert np.isfinite(sub.drop(columns="row_id").to_numpy(dtype=float)).all(), f"{name}: non-finite values"
    assert sub_a["trip_prob"].between(0, 1).all() and set(sub_a["trip_flag"]) <= {0, 1}
    assert (sub_b["demand_mw"] >= 0).all() and set(sub_c["shed"]) <= {0, 1}
    crit_ids = set(feeders.loc[feeders["critical"] == 1, "feeder_id"])
    shed_crit = rb.assign(row_id=lambda d: d["row_id"].astype(int)).merge(sub_c, on="row_id").query("shed == 1 and feeder_id in @crit_ids")
    assert shed_crit.empty, "intentional shed of a critical feeder"
