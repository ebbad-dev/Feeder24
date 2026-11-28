"""Task B research harness (v2).  Usage:  python -m feeder24.training.research_b [screen|holdout]

Same frozen fold protocol as research_a (SELECTION = 7 monthly origins 2025-09..2026-03, HOLDOUT = 2026-04..06).
Test-contract fidelity: every VALIDATION row gets forecast-like target-hour weather (observed + iid noise, sigma from
reports/forecast_noise_estimate.json) because in data/test the target day's weather is a forecast.
Candidates may train on clean observed weather or on forecast-like weather (noise augmentation).
Uncertainty: paired bootstrap over target days of the RMSE difference.
"""
import json, sys, time, warnings
from pathlib import Path
import numpy as np, pandas as pd
warnings.filterwarnings("ignore")
ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "src"))
from feeder24 import core, features, models  # noqa: E402
from feeder24.training import prepare  # noqa: E402
from feeder24.training.research_a import SEL, HOLD, folds, git_commit, log_rows  # noqa: E402

PROC, EXP = ROOT / "data" / "processed", ROOT / "reports" / "experiments"
SIGMA = json.loads((ROOT / "reports" / "forecast_noise_estimate.json").read_text())["sigma"]


def hgb(**kw):
    p = {"learning_rate": 0.08, "max_iter": 500, "max_leaf_nodes": 63, "min_samples_leaf": 40, "l2_regularization": 1.0}; p.update(kw)
    return {"name": "hgb", "members": [{"kind": "hgb", "params": p}]}


def xgbr(**kw):
    p = {"n_estimators": 600, "learning_rate": 0.05, "max_depth": 8, "subsample": 0.8, "colsample_bytree": 0.8, "min_child_weight": 20}; p.update(kw)
    return {"name": "xgb", "members": [{"kind": "xgb", "params": p}]}


def tables():
    XB = pd.read_pickle(PROC / "XB_train.pkl"); hist = pd.read_pickle(PROC / "hist_train.pkl")
    wx = core.load_folder(prepare.RAW / "train")["weather.csv"]
    noisy = {s: features.replace_target_weather_b(XB, features.forecast_like(wx, SIGMA, seed=s)) for s in (1, 2)}   # 1 = train aug, 2 = validation
    base = [c for c in XB.columns if c not in models.NON_FEATURES]
    return XB, noisy, hist, base


def err(y, p):
    e = p - y
    hi = y >= np.quantile(y, 0.95)
    return {"RMSE": float(np.sqrt(np.mean(e ** 2))), "MAE": float(np.mean(np.abs(e))), "R2": float(1 - np.sum(e ** 2) / np.sum((y - y.mean()) ** 2)),
            "bias": float(e.mean()), "under_rate": float((e < 0).mean()), "top5_bias": float(e[hi].mean()), "top5_RMSE": float(np.sqrt(np.mean(e[hi] ** 2)))}


def run(name, Xtrain, Xval, feats, spec, origins):
    parts = []; t0 = time.perf_counter()
    for a, b in folds(origins):
        fit = Xtrain[Xtrain["date_d"] < a]; val = Xval[(Xval["date_d"] >= a) & (Xval["date_d"] < b)]
        p = models.TaskModel(spec, "b", feats).fit(fit, fit["demand"]).predict(val)
        parts.append(val[["feeder_id", "grid_station", "date_d", "hour", "demand"]].assign(p=p, origin=a))
        print(f"  {name} fold {a} RMSE {np.sqrt(np.mean((p - val['demand'].values) ** 2)):.4f}", flush=True)
    return pd.concat(parts).reset_index(drop=True), time.perf_counter() - t0


def boot_rmse_diff(a, b, n=500, seed=0):
    rng = np.random.default_rng(seed); d = a["date_d"].values; days = np.unique(d); idx = {x: np.where(d == x)[0] for x in days}
    ea, eb = (a["p"] - a["demand"]).values ** 2, (b["p"] - b["demand"]).values ** 2; out = []
    for _ in range(n):
        s = np.concatenate([idx[x] for x in rng.choice(days, len(days))]); out.append(np.sqrt(eb[s].mean()) - np.sqrt(ea[s].mean()))
    return [round(float(np.mean(out)), 5), round(float(np.percentile(out, 2.5)), 5), round(float(np.percentile(out, 97.5)), 5)]


def candidates(XB, noisy, hist, base):
    nw = [c for c in base if c not in features.WX_COLS_B + ["temp_delta"]]
    lag_tr, lag_val = features.add_b_lags(noisy[1], hist), features.add_b_lags(noisy[2], hist)
    lagf = base + [c for c in lag_tr.columns if c not in XB.columns]
    return [("B-hgb-cleanwx", XB, noisy[2], base, hgb()),           # current production recipe, scored under the test contract
            ("B-hgb-noisywx", noisy[1], noisy[2], base, hgb()),
            ("B-hgb-noweather", XB, noisy[2], nw, hgb()),
            ("B-hgb-noisywx-lags", lag_tr, lag_val, lagf, hgb()),
            ("B-xgb-noisywx", noisy[1], noisy[2], base, xgbr()),
            ("B-hgb-noisywx-slow", noisy[1], noisy[2], base, hgb(learning_rate=0.05, max_iter=900, max_leaf_nodes=127, min_samples_leaf=80))]


def stage(origins, tag, names=None):
    EXP.mkdir(parents=True, exist_ok=True); XB, noisy, hist, base = tables(); rows, store = [], {}; commit = git_commit()
    for name, Xt, Xv, feats, spec in candidates(XB, noisy, hist, base):
        if names and name not in names:
            continue
        oos, sec = run(name, Xt, Xv, feats, spec, origins); store[name] = oos
        ev = err(oos["demand"].values, oos["p"].values)
        fold = oos.groupby("origin").apply(lambda g: np.sqrt(np.mean((g["p"] - g["demand"]) ** 2)))
        rows.append({"experiment_id": f"{name}-{tag}", "task": "B", "stage": tag, "model": spec["members"][0]["kind"], "n_features": len(feats),
                     "params": json.dumps(spec["members"][0]["params"]), "folds": f"{tag}({len(origins)})", **{k: round(v, 5) for k, v in ev.items()},
                     "fold_rmse_mean": round(fold.mean(), 5), "fold_rmse_std": round(fold.std(), 5), "fold_rmse_max": round(fold.max(), 5),
                     "fold_rmses": json.dumps(fold.round(4).to_dict()), "fit_seconds": round(sec, 1), "seed": 42, "git_commit": commit,
                     "val_weather": "forecast-like (contract)"})
        print(f"{name:24s} RMSE {ev['RMSE']:.4f} MAE {ev['MAE']:.4f} R2 {ev['R2']:.4f} top5 bias {ev['top5_bias']:.3f} folds {fold.mean():.4f}+-{fold.std():.4f} {sec:.0f}s", flush=True)
    names_ = list(store)
    if len(names_) >= 2 and "B-xgb-noisywx" in store and "B-hgb-noisywx" in store:
        bl = store["B-hgb-noisywx"].assign(p=(store["B-hgb-noisywx"]["p"] + store["B-xgb-noisywx"]["p"]) / 2); store["B-blend-hgb+xgb-noisywx"] = bl
        ev = err(bl["demand"].values, bl["p"].values); rows.append({"experiment_id": f"B-blend-{tag}", "task": "B", "stage": tag, "model": "blend", **{k: round(v, 5) for k, v in ev.items()}, "git_commit": commit})
        print(f"{'B-blend-hgb+xgb-noisywx':24s} RMSE {ev['RMSE']:.4f}", flush=True)
    log_rows(rows, EXP / "task_b_experiments.csv")
    ref = store.get("B-hgb-cleanwx")
    if ref is not None:
        cmp_ = {n: boot_rmse_diff(ref, o) for n, o in store.items() if n != "B-hgb-cleanwx"}
        (EXP / f"task_b_{tag}_paired.json").write_text(json.dumps({"RMSE_diff_vs_B-hgb-cleanwx_mean_ci95": cmp_}, indent=1)); print(json.dumps(cmp_, indent=1))
    pd.to_pickle(store, PROC / f"research_b_{tag}_oos.pkl")


if __name__ == "__main__":
    st = sys.argv[1] if len(sys.argv) > 1 else "screen"
    if st == "screen":
        stage(SEL, "SEL")
    else:
        stage(HOLD, "HOLD", names=sys.argv[2].split(",") if len(sys.argv) > 2 else None)
