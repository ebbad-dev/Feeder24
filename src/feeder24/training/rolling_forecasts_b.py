"""Out-of-sample Task B forecasts for EVERY feeder-hour of Apr-Jun 2026 (each month predicted by a model fitted on strictly earlier
clean data).  `demand` is the observed clean load where it exists (NaN where the hour was shed/tripped/missing).
Feeds the Task C residual library and validation.   Usage: python -m feeder24.training.rolling_forecasts_b [config_name]"""
import sys, time
from pathlib import Path
import numpy as np, pandas as pd
ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "src"))
from feeder24 import core, features, models  # noqa: E402
from feeder24.training import prepare  # noqa: E402

PROC = ROOT / "data" / "processed"
ORIGINS = [("2026-04-01", "2026-05-01"), ("2026-05-01", "2026-06-01"), ("2026-06-01", "2026-07-01")]


def get_xb(feature_set):
    XB = pd.read_pickle(PROC / "XB_train.pkl"); XB["hour"] = XB["hour"].astype(int)
    if feature_set != "base24":
        XB = features.add_b_lags(XB, pd.read_pickle(PROC / "hist_train.pkl"))
    return XB, [c for c in XB.columns if c not in models.NON_FEATURES]


def full_grid_features(feature_set, hist, days):
    feeders, cal, static = prepare.load_shared()
    weather = pd.read_csv(prepare.RAW / "train" / "weather.csv", dtype=str)
    grid = pd.MultiIndex.from_product([feeders["feeder_id"], days, range(24)], names=["feeder_id", "date_d", "hour"]).to_frame(index=False)
    XG = core.build_b_features(grid, hist, weather, cal, static); XG["hour"] = XG["hour"].astype(int)
    if feature_set != "base24":
        XG = features.add_b_lags(XG, hist)
    real = hist[hist["clean"]].assign(date_d=lambda d: d["ts_pkt"].dt.normalize())[["feeder_id", "date_d", "hour", "load_mw"]].rename(columns={"load_mw": "demand"})
    return XG.merge(real, on=["feeder_id", "date_d", "hour"], how="left")


def main(name="task_b"):
    cfg = models.load_config(name); XB, feats = get_xb(cfg["feature_set"])
    hist = pd.read_pickle(PROC / "hist_train.pkl")
    XG = full_grid_features(cfg["feature_set"], hist, pd.date_range("2026-04-01", "2026-06-30"))
    parts = []
    for a, b in ORIGINS:
        fit = XB["date_d"] < a
        t0 = time.perf_counter(); m = models.TaskModel(cfg, "b", feats).fit(XB[fit], XB.loc[fit, "demand"])
        v = XG[(XG["date_d"] >= a) & (XG["date_d"] < b)].copy(); v["pred"] = m.predict(v); v["origin"] = a
        parts.append(v[["feeder_id", "date_d", "hour", "demand", "pred", "origin"]])
        ok = v["demand"].notna(); rm = float(np.sqrt(((v.loc[ok, "demand"] - v.loc[ok, "pred"]) ** 2).mean()))
        print(f"origin {a}: fit {time.perf_counter()-t0:.0f}s | RMSE {rm:.4f} on {int(ok.sum())} clean hours of {len(v)} grid hours", flush=True)
    out = pd.concat(parts); out.to_pickle(PROC / f"b_rolling_{cfg['name']}.pkl"); print("saved", len(out), "rows")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "task_b")
