"""Task C proxy validation on held-out June 2026 days using the EXACT replay simulator.

LABEL: this is a PROXY / scenario validation, not a historical replay score.  Historical station supply and the true demand of
shed hours are not in the training files, so:
  * real demand  = observed clean load; hours that were shed/tripped/missing are filled with the out-of-sample forecast;
  * supply       = ratio profile (supply / forecast station demand, per station-hour) taken from a random TEST window's
                   station_supply.csv, multiplied by the day's real station demand.  Only the supply FILE is used, no test labels.
  * error library= forecast/real ratio matrices from Apr-May (earlier than the validation days).
Usage: python -m feeder24.training.validate_c [rolling_pickle_name] [n_profiles]"""
import json, sys, time
from pathlib import Path
import numpy as np, pandas as pd
from joblib import Parallel, delayed
ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "src"))
from feeder24 import core  # noqa: E402
from feeder24.optimization.replay import replay  # noqa: E402
from feeder24.optimization.planner import plan_day  # noqa: E402

RAW, PROC = ROOT / "data" / "raw", ROOT / "data" / "processed"


def context():
    f = pd.read_csv(RAW / "feeders.csv"); stations = sorted(f["grid_station"].unique())
    return {"fids": f["feeder_id"].tolist(), "stations": stations, "sidx": f["grid_station"].map({s: i for i, s in enumerate(stations)}).values,
            "w": f["priority_weight"].values.astype(float), "crit": f["critical"].values.astype(int), "fmeta": f.set_index("feeder_id")[["grid_station", "critical", "priority_weight"]]}


def day_matrices(roll, fids, days):
    P = roll.pivot_table(index=["date_d", "feeder_id"], columns="hour", values="pred"); R = roll.pivot_table(index=["date_d", "feeder_id"], columns="hour", values="demand")
    pred = np.stack([P.loc[d].reindex(fids).reindex(columns=range(24)).values for d in days]); real = np.stack([R.loc[d].reindex(fids).reindex(columns=range(24)).values for d in days])
    return pred, real


def ratio_library(pred, real):
    ratio = real / np.maximum(pred, 1e-6)
    fill = np.nanmedian(ratio, axis=2, keepdims=True); fill = np.where(np.isfinite(fill), fill, 1.0)        # feeder-day median where hours unobserved
    return np.where(np.isfinite(ratio), ratio, fill)


def supply_profiles(ctx):
    sup = pd.read_csv(RAW / "test" / "station_supply.csv"); rows = pd.read_csv(RAW / "test" / "task_b_rows.csv")
    b = pd.read_csv(ROOT / "baseline_v0" / "submissions" / "submission_b_v2.csv")
    rows = rows.assign(pred=b["demand_mw"].values).merge(pd.read_csv(RAW / "feeders.csv")[["feeder_id", "grid_station"]], on="feeder_id")
    st_sum = rows.groupby(["window_id", "grid_station", "hour"])["pred"].sum()
    prof = []
    for wid in sorted(sup["window_id"].unique()):
        a = np.vstack([sup[(sup.window_id == wid) & (sup.grid_station == s)].set_index("hour")["available_mw"].reindex(range(24)).values /
                       st_sum.loc[wid, s].reindex(range(24)).values for s in ctx["stations"]])
        prof.append(a)
    return np.array(prof)                                                         # (n_windows, S, 24)


def old_greedy(Dhat, supply, ctx, margin=0.02):
    avail = {s: supply[i] for i, s in enumerate(ctx["stations"])}
    return core.plan_shedding(Dhat, avail, ctx["fmeta"], ctx["fids"], margin)


def score(plan, D, supply, ctx):
    r = replay(D, plan, supply, ctx["sidx"], ctx["w"], ctx["crit"])
    return {"cost": r.total, **r.parts, **r.counts}


def one_case(i, Dhat, Dreal, supply, lib, ctx, variants):
    out = []
    for name, kw in variants.items():
        t0 = time.perf_counter()
        if name == "no_shed":
            plan = np.zeros_like(Dhat, int)
        elif name == "old_greedy_m2":
            plan = old_greedy(Dhat, supply, ctx)
        elif name.startswith("oracle_real_demand"):
            plan = plan_day(Dreal, supply, ctx["sidx"], ctx["w"], ctx["crit"], np.ones((1,) + Dhat.shape), n_scen=1, **kw)
        else:
            plan = plan_day(Dhat, supply, ctx["sidx"], ctx["w"], ctx["crit"], lib, seed=i, **kw)
        out.append({"case": i, "variant": name, "secs": time.perf_counter() - t0, **score(plan, Dreal, supply, ctx)})
    return out


def main(roll_name="b_rolling_task_b_baseline_v0_reproduction", n_profiles=3, half="all", mode="v1"):
    ctx = context(); roll = pd.read_pickle(PROC / f"{roll_name}.pkl")
    days = sorted(roll["date_d"].unique()); lib_days = [d for d in days if d < pd.Timestamp("2026-06-01")]; val_days = [d for d in days if d >= pd.Timestamp("2026-06-01")]
    pred, real = day_matrices(roll, ctx["fids"], days); idx = {d: i for i, d in enumerate(days)}
    lib = ratio_library(pred[[idx[d] for d in lib_days]], real[[idx[d] for d in lib_days]])
    print(f"residual library: {len(lib_days)} days | ratio mean {np.nanmean(lib):.3f} p5 {np.nanpercentile(lib,5):.3f} p95 {np.nanpercentile(lib,95):.3f}")
    prof = supply_profiles(ctx); rng = np.random.default_rng(42)
    cases = []
    for d in val_days:
        Dhat = pred[idx[d]]; Dreal = np.where(np.isfinite(real[idx[d]]), real[idx[d]], Dhat)
        for _ in range(n_profiles):
            p = prof[rng.integers(len(prof))]; st_real = np.vstack([Dreal[ctx["sidx"] == s].sum(0) for s in range(len(ctx["stations"]))])
            cases.append((Dhat, Dreal, p * st_real))
    print(f"{len(val_days)} validation days x {n_profiles} supply profiles = {len(cases)} cases (proxy supply)")
    variants = {"no_shed": {}, "old_greedy_m2": {}, "planner_K8": {"n_scen": 8, "max_iter": 40}, "planner_K16": {"n_scen": 16, "max_iter": 40},
                "oracle_real_demand": {"max_iter": 40}}
    if mode == "v2":       # same cases (same seeds), production-v1 planner vs beam-search planners
        variants = {"no_shed": {}, "old_greedy_m2": {}, "planner_v1_K8_it30": {"n_scen": 8, "max_iter": 30},
                    "beam_K8_w32": {"n_scen": 8, "max_iter": 30, "beam_width": 32}, "beam_K16_w32": {"n_scen": 16, "max_iter": 30, "beam_width": 32},
                    "beam_K8_w96": {"n_scen": 8, "max_iter": 30, "beam_width": 96},
                    "oracle_real_demand": {"max_iter": 30}, "oracle_real_demand_beam": {"max_iter": 30, "beam_width": 96}}
    res = Parallel(n_jobs=-1)(delayed(one_case)(i, *c, lib, ctx, variants) for i, c in enumerate(cases))
    tag = "" if mode == "v1" else "_v2"
    df = pd.DataFrame([r for cs in res for r in cs]); df.to_csv(ROOT / "reports" / f"task_c_validation_proxy{tag}.csv", index=False)
    g = df.groupby("variant").agg(cost=("cost", "mean"), p90=("cost", lambda s: s.quantile(.9)), overload_sh=("overload_station_hours", "mean"),
                                  planned_shed_h=("planned_shed_hours", "mean"), crit_lost=("critical_lost_to_breaker", "mean"),
                                  daily_extra=("daily_extra_hours", "mean"), consec_extra=("consecutive_extra_hours", "mean"),
                                  pickup_fh=("pickup_feeder_hours", "mean"), secs=("secs", "mean"),
                                  std=("cost", "std"), worst=("cost", "max"), crit_pen=("critical_penalty", "mean"),
                                  daily_pen=("daily_penalty", "mean"), consec_pen=("consecutive_penalty", "mean"),
                                  unserved_overload=("unserved_overload", "mean")).round(2)
    base = g.loc["no_shed", "cost"]; g["vs_no_shed_%"] = (100 * (1 - g["cost"] / base)).round(1)
    print(g.sort_values("cost").to_string()); (ROOT / "reports" / f"task_c_validation_proxy{tag}_summary.json").write_text(g.reset_index().to_json(orient="records", indent=1))


if __name__ == "__main__":
    a = sys.argv[1:]
    main(a[0] if a else "b_rolling_task_b_baseline_v0_reproduction", int(a[1]) if len(a) > 1 else 3, "all", a[2] if len(a) > 2 else "v1")
