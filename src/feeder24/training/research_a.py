"""Task A research harness (v2).  Usage:  python -m feeder24.training.research_a [stage]

Protocol (frozen in reports/validation_manifest.json):
  * 10 monthly rolling origins; fit on every target day before the origin, validate the following calendar month.
  * SELECTION folds = origins 2025-09 .. 2026-03 (7 folds): all model / feature / hyper-parameter / threshold choices.
  * HOLDOUT folds  = origins 2026-04 .. 2026-06 (3 folds): touched once, only to confirm the selected candidate vs the baseline.
  * Threshold for F1 is chosen on pooled SELECTION out-of-fold predictions (never on the fold being scored when reporting nested F1).
  * Uncertainty: paired bootstrap over target DAYS (all feeders/blocks of a day resampled together).
"""
import json, sys, time, warnings, hashlib, subprocess
from pathlib import Path
import numpy as np, pandas as pd
warnings.filterwarnings("ignore")
ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "src"))
from sklearn.metrics import roc_auc_score, average_precision_score, f1_score, brier_score_loss, log_loss  # noqa: E402
from feeder24 import models  # noqa: E402

PROC, EXP = ROOT / "data" / "processed", ROOT / "reports" / "experiments"
SEL = [f"{y}-{m:02d}-01" for y, m in [(2025, 9), (2025, 10), (2025, 11), (2025, 12), (2026, 1), (2026, 2), (2026, 3)]]
HOLD = ["2026-04-01", "2026-05-01", "2026-06-01"]
CUTS = np.round(np.arange(0.03, 0.80, 0.01), 2)


def git_commit():
    try:
        return subprocess.check_output(["git", "rev-parse", "--short", "HEAD"], cwd=ROOT, text=True).strip()
    except Exception:
        return "unknown"


def folds(origins):
    return [(o, str((pd.Timestamp(o) + pd.offsets.MonthBegin(1)).date())) for o in origins]


def add_v2_extras(XA):
    """Extra Task A features computed ONLY from columns that already obey the 7-day contract (no new history access)."""
    X = XA.copy()
    X["util_peak_7d"] = X["rel_max_7d"]
    X["trips_x_relmax"] = X["trips_day_7d"] * X["rel_max_7d"]
    X["complaints_x_trips1d"] = X["complaints_00"] * X["trips_1d"]
    X["age_x_util"] = X["transformer_age_years"] * X["rel_mean_7d"]
    X["temp_x_util"] = X["temp_max"] * X["rel_same_block_7d"]
    X["is_weekend"] = (X["dow"] >= 5).astype(int)
    return X


def smoothed_rate(fit, val, alpha=20.0):
    """Hierarchical baseline: feeder x block trip rate shrunk to the block rate (fit-period only)."""
    gb = fit.groupby("block")["trip"].mean()
    fb = fit.groupby(["feeder_id", "block"])["trip"].agg(["sum", "count"])
    prior = gb.reindex(fb.index.get_level_values("block")).values
    rate = (fb["sum"] + alpha * prior) / (fb["count"] + alpha)
    return val.join(rate.rename("r"), on=["feeder_id", "block"])["r"].fillna(val["block"].map(gb)).values


def evaluate(oos, cut):
    y, p = oos["y"].values, oos["p"].values
    return {"ROC_AUC": roc_auc_score(y, p), "PR_AUC": average_precision_score(y, p), "F1": f1_score(y, p >= cut),
            "precision": float(((p >= cut) & (y == 1)).sum() / max((p >= cut).sum(), 1)), "recall": float(((p >= cut) & (y == 1)).sum() / max(y.sum(), 1)),
            "brier": brier_score_loss(y, p), "logloss": log_loss(y, np.clip(p, 1e-6, 1 - 1e-6)), "flag_rate": float((p >= cut).mean())}


def best_cut(oos):
    f = [f1_score(oos["y"], oos["p"] >= c) for c in CUTS]
    return float(CUTS[int(np.argmax(f))]), float(max(f))


def run_candidate(name, X, feats, spec, origins, val_transform=None):
    parts = []
    t0 = time.perf_counter()
    for a, b in folds(origins):
        fit, val = X[X["date_d"] < a], X[(X["date_d"] >= a) & (X["date_d"] < b)]
        if val_transform is not None:
            val = val_transform(val)
        if spec == "smoothed_rate":
            p = smoothed_rate(fit, val)
        else:
            p = models.TaskModel(spec, "a", feats).fit(fit, fit["trip"]).predict(val)
        parts.append(val[["feeder_id", "date_d", "block", "trip", "grid_station", "critical"]].rename(columns={"trip": "y"}).assign(p=p, origin=a))
    return pd.concat(parts), time.perf_counter() - t0


def boot_diff(a, b, metric, n=500, seed=0):
    """Paired bootstrap over target days of metric(b) - metric(a); a, b aligned frames with y, p, date_d."""
    rng = np.random.default_rng(seed); days = a["date_d"].unique(); idx = {d: np.where(a["date_d"].values == d)[0] for d in days}
    out = []
    for _ in range(n):
        s = np.concatenate([idx[d] for d in rng.choice(days, len(days))])
        out.append(metric(b["y"].values[s], b["p"].values[s]) - metric(a["y"].values[s], a["p"].values[s]))
    return float(np.mean(out)), float(np.percentile(out, 2.5)), float(np.percentile(out, 97.5))


def xgb(**kw):
    p = {"n_estimators": 400, "learning_rate": 0.05, "max_depth": 4, "subsample": 0.8, "colsample_bytree": 0.8, "min_child_weight": 5}; p.update(kw)
    return {"name": "xgb", "members": [{"kind": "xgb", "params": p}]}


def hgb(**kw):
    p = {"learning_rate": 0.05, "max_iter": 300, "min_samples_leaf": 50, "l2_regularization": 1.0}; p.update(kw)
    return {"name": "hgb", "members": [{"kind": "hgb", "params": p}]}


def load_sets():
    v2 = pd.read_pickle(PROC / "XA_train.pkl"); v1 = pd.read_pickle(PROC / "v1" / "XA_train.pkl")
    base = [c for c in v1.columns if c not in models.NON_FEATURES]
    sets = {"v1_leaky_recency": (v1, base), "v2_fixed": (v2, base + ["trip_in_7d"])}
    v2x = add_v2_extras(v2); sets["v2_fixed+extras"] = (v2x, base + ["trip_in_7d"] + [c for c in v2x.columns if c not in v2.columns])
    nc = [c for c in base if c != "complaints_00"]; sets["v2_no_complaints"] = (v2, nc + ["trip_in_7d"])
    nw = [c for c in base if c not in ["temp_mean", "temp_max", "hum_mean", "wind_max", "rain_sum", "cloud_mean"]]; sets["v2_no_weather"] = (v2, nw + ["trip_in_7d"])
    return sets


def log_rows(rows, path):
    df = pd.DataFrame(rows)
    if path.exists():
        df = pd.concat([pd.read_csv(path), df], ignore_index=True)
    df.to_csv(path, index=False)


def stage_screen():
    """Feature-set ablation + model families on SELECTION folds."""
    EXP.mkdir(parents=True, exist_ok=True); sets = load_sets(); commit = git_commit(); rows, store = [], {}
    grid = [("v1_leaky_recency", "xgb_base", xgb()), ("v2_fixed", "xgb_base", xgb()), ("v2_fixed+extras", "xgb_base", xgb()),
            ("v2_no_complaints", "xgb_base", xgb()), ("v2_no_weather", "xgb_base", xgb()),
            ("v2_fixed", "hgb_base", hgb()), ("v2_fixed", "extratrees", {"name": "et", "members": [{"kind": "extratrees", "params": {"n_estimators": 400, "min_samples_leaf": 20, "max_features": 0.5}}]}),
            ("v2_fixed", "logreg", {"name": "lr", "members": [{"kind": "logreg", "params": {"C": 0.5}}]}),
            ("v2_fixed", "smoothed_rate", "smoothed_rate")]
    for fs, mname, spec in grid:
        X, feats = sets[fs]
        oos, sec = run_candidate(mname, X, feats, spec, SEL)
        cut, f1b = best_cut(oos); ev = evaluate(oos, cut)
        fold = oos.groupby("origin").apply(lambda g: roc_auc_score(g["y"], g["p"]))
        rows.append({"experiment_id": f"A-{fs}-{mname}", "task": "A", "stage": "screen", "feature_set": fs, "model": mname, "n_features": len(feats),
                     "params": json.dumps(spec if isinstance(spec, str) else spec["members"]), "folds": "SEL(7)", "cut": cut, **{k: round(v, 5) for k, v in ev.items()},
                     "fold_auc_mean": round(fold.mean(), 5), "fold_auc_std": round(fold.std(), 5), "fold_auc_min": round(fold.min(), 5), "fold_auc_max": round(fold.max(), 5),
                     "fold_aucs": json.dumps(fold.round(4).to_dict()), "fit_seconds": round(sec, 1), "seed": 42, "git_commit": commit})
        store[(fs, mname)] = oos
        print(f"{fs:18s} {mname:13s} AUC {ev['ROC_AUC']:.4f} (folds {fold.mean():.4f}+-{fold.std():.4f}, min {fold.min():.4f}) F1 {ev['F1']:.4f}@{cut} PR {ev['PR_AUC']:.4f} {sec:.0f}s", flush=True)
    log_rows(rows, EXP / "task_a_experiments.csv")
    ref = store[("v2_fixed", "xgb_base")].reset_index(drop=True); abl = []
    for (fs, mname), o in store.items():
        o = o.reset_index(drop=True)
        d, lo, hi = boot_diff(ref, o, roc_auc_score)
        abl.append({"comparison": f"{fs}/{mname} minus v2_fixed/xgb_base", "metric": "ROC_AUC", "mean_diff": round(d, 5), "ci95_low": round(lo, 5), "ci95_high": round(hi, 5)})
    pd.DataFrame(abl).to_csv(EXP / "feature_ablation.csv", index=False); print(pd.DataFrame(abl).to_string())
    pd.to_pickle(store, PROC / "research_a_screen_oos.pkl")


def stage_tune(n_trials=16, seed=0):
    """Randomised XGB / HGB search on SELECTION folds (feature set chosen in screen)."""
    fs = json.loads((EXP / "selected_candidates.json").read_text())["task_a_feature_set"] if (EXP / "selected_candidates.json").exists() else "v2_fixed"
    X, feats = load_sets()[fs]; rng = np.random.default_rng(seed); rows = []; commit = git_commit(); best = None
    for t in range(n_trials):
        kind = "xgb" if t % 4 != 3 else "hgb"
        if kind == "xgb":
            spec = xgb(n_estimators=int(rng.choice([300, 500, 800])), learning_rate=float(rng.choice([0.02, 0.03, 0.05])), max_depth=int(rng.choice([3, 4, 5, 6])),
                       subsample=float(rng.choice([0.7, 0.8, 0.9])), colsample_bytree=float(rng.choice([0.5, 0.7, 0.9])), min_child_weight=int(rng.choice([5, 20, 50])),
                       reg_lambda=float(rng.choice([1.0, 5.0, 20.0])))
        else:
            spec = hgb(learning_rate=float(rng.choice([0.03, 0.05])), max_iter=int(rng.choice([300, 500])), max_leaf_nodes=int(rng.choice([15, 31])),
                       min_samples_leaf=int(rng.choice([50, 100, 200])), l2_regularization=float(rng.choice([1.0, 5.0])))
        oos, sec = run_candidate(f"trial{t}", X, feats, spec, SEL)
        cut, _ = best_cut(oos); ev = evaluate(oos, cut); fold = oos.groupby("origin").apply(lambda g: roc_auc_score(g["y"], g["p"]))
        rows.append({"experiment_id": f"A-tune-{t}", "task": "A", "stage": "tune", "feature_set": fs, "model": kind, "n_features": len(feats),
                     "params": json.dumps(spec["members"][0]["params"]), "folds": "SEL(7)", "cut": cut, **{k: round(v, 5) for k, v in ev.items()},
                     "fold_auc_mean": round(fold.mean(), 5), "fold_auc_std": round(fold.std(), 5), "fold_auc_min": round(fold.min(), 5), "fold_auc_max": round(fold.max(), 5),
                     "fold_aucs": json.dumps(fold.round(4).to_dict()), "fit_seconds": round(sec, 1), "seed": 42, "git_commit": commit})
        print(f"trial {t} {kind} AUC {ev['ROC_AUC']:.4f} fold-mean {fold.mean():.4f} min {fold.min():.4f} F1 {ev['F1']:.4f} {sec:.0f}s {spec['members'][0]['params']}", flush=True)
    log_rows(rows, EXP / "task_a_experiments.csv")


def stage_holdout(cand_json):
    """One-time confirmation on HOLDOUT folds: baseline (v1 config) vs selected candidate.  Threshold = frozen SELECTION threshold."""
    sel = json.loads(Path(cand_json).read_text()); sets = load_sets(); res = {}; frames = {}
    # baseline_v1_testlike: the v1 model fed what per-window test inference really gives it (only 7 days of history -> recency > 7 is NaN)
    testlike = lambda v: v.assign(days_since_trip=v["days_since_trip"].where(v["days_since_trip"] <= 7))
    for tag, fs, spec, cut, vt in [("baseline_v1", "v1_leaky_recency", xgb(), 0.22, None), ("baseline_v1_testlike", "v1_leaky_recency", xgb(), 0.22, testlike),
                                   ("selected", sel["task_a_feature_set"], sel["task_a_spec"], sel["task_a_cutoff"], None)]:
        X, feats = sets[fs]; oos, _ = run_candidate(tag, X, feats, spec, HOLD, vt); frames[tag] = oos.reset_index(drop=True)
        fold = {o: {"ROC_AUC": round(roc_auc_score(g["y"], g["p"]), 4), "F1": round(f1_score(g["y"], g["p"] >= cut), 4)} for o, g in oos.groupby("origin")}
        res[tag] = {"cutoff": cut, **{k: round(v, 5) for k, v in evaluate(oos, cut).items()}, "per_fold": fold}
    cs = res["selected"]["cutoff"]; res["paired_bootstrap_by_day_selected_minus"] = {}
    for base in ["baseline_v1", "baseline_v1_testlike"]:
        d, lo, hi = boot_diff(frames[base], frames["selected"], roc_auc_score)
        f1d = boot_diff(frames[base].assign(p=(frames[base]["p"] >= 0.22).astype(float)), frames["selected"].assign(p=(frames["selected"]["p"] >= cs).astype(float)),
                        lambda y, p: f1_score(y, p > 0.5))
        res["paired_bootstrap_by_day_selected_minus"][base] = {"ROC_AUC_diff_mean_ci95": [round(d, 5), round(lo, 5), round(hi, 5)], "F1_diff_mean_ci95": [round(x, 5) for x in f1d]}
    (EXP / "task_a_holdout.json").write_text(json.dumps(res, indent=1)); print(json.dumps(res, indent=1))
    pd.to_pickle(frames, PROC / "research_a_holdout_oos.pkl")


if __name__ == "__main__":
    st = sys.argv[1] if len(sys.argv) > 1 else "screen"
    {"screen": stage_screen, "tune": stage_tune}.get(st, lambda: stage_holdout(sys.argv[2]))()
