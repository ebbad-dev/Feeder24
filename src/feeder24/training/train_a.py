"""Task A: chronological validation (3 rolling origins), cut-off selection on pooled out-of-sample predictions, subgroup + calibration
diagnostics, final fit on all training data, artifact + metrics.   Usage: python -m feeder24.training.train_a [config_name]"""
import json, sys, time, warnings
from pathlib import Path
import numpy as np, pandas as pd
import joblib, sklearn
warnings.filterwarnings("ignore")
ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "src"))
from sklearn.metrics import roc_auc_score, average_precision_score, f1_score, precision_score, recall_score, confusion_matrix, brier_score_loss
from feeder24 import core, features, models  # noqa: E402
from feeder24.training import prepare  # noqa: E402

PROC = ROOT / "data" / "processed"
ORIGINS = [("2026-04-01", "2026-05-01"), ("2026-05-01", "2026-06-01"), ("2026-06-01", "2026-07-01")]


def load_xa(feature_set):
    XA = pd.read_pickle(PROC / "XA_train.pkl")
    if feature_set != "base27":
        trips = core.parse_trips(core.load_folder(prepare.RAW / "train")["trip_log.csv"])
        XA = features.add_a_extras(XA, pd.read_pickle(PROC / "hist_train.pkl"), trips)
    return XA, [c for c in XA.columns if c not in models.NON_FEATURES]


def metrics_at(y, p, cut):
    pred = (p >= cut).astype(int); tn, fp, fn, tp = confusion_matrix(y, pred, labels=[0, 1]).ravel()
    return {"ROC_AUC": roc_auc_score(y, p), "PR_AUC": average_precision_score(y, p), "F1": f1_score(y, pred), "precision": precision_score(y, pred, zero_division=0),
            "recall": recall_score(y, pred), "tn": int(tn), "fp": int(fp), "fn": int(fn), "tp": int(tp), "n": int(len(y)), "trip_rate": float(np.mean(y))}


def subgroup(df, by):
    rows = []
    for k, g in df.groupby(by):
        if g["y"].nunique() == 2 and len(g) >= 100:
            rows.append({by: str(k), "n": len(g), "trip_rate": round(g["y"].mean(), 4), "ROC_AUC": round(roc_auc_score(g["y"], g["p"]), 4)})
    return rows


def main(name="task_a"):
    cfg = models.load_config(name); XA, feats = load_xa(cfg["feature_set"]); parts = []
    for a, b in ORIGINS:
        fit, val = XA["date_d"] < a, (XA["date_d"] >= a) & (XA["date_d"] < b)
        t0 = time.perf_counter(); m = models.TaskModel(cfg, "a", feats).fit(XA[fit], XA.loc[fit, "trip"])
        v = XA.loc[val, ["feeder_id", "date_d", "block", "trip", "grid_station", "category", "critical"]].assign(p=m.predict(XA[val]), origin=a)
        parts.append(v); print(f"origin {a}: fit {time.perf_counter()-t0:.1f}s AUC {roc_auc_score(v.trip, v.p):.4f}", flush=True)
    oos = pd.concat(parts).rename(columns={"trip": "y"})
    cuts = np.round(np.arange(0.02, 0.95, 0.01), 2); f1c = np.array([f1_score(oos["y"], (oos["p"] >= c).astype(int)) for c in cuts])
    cut = float(cuts[int(np.argmax(f1c))])
    plateau = cuts[f1c >= f1c.max() - 0.005]                                      # stability: cut-offs within 0.005 F1 of the best
    per_origin = {o: metrics_at(g["y"], g["p"], cut) for o, g in oos.groupby("origin")}
    rep = {"config": cfg["name"], "feature_set": cfg["feature_set"], "n_features": len(feats), "cutoff": cut, "cutoff_f1_plateau": [float(plateau.min()), float(plateau.max())],
           "pooled": metrics_at(oos["y"], oos["p"], cut), "per_origin": per_origin, "brier": float(brier_score_loss(oos["y"], oos["p"])),
           "calibration_deciles": [{"bin": int(i), "mean_pred": round(float(g["p"].mean()), 4), "actual_rate": round(float(g["y"].mean()), 4)}
                                   for i, g in oos.groupby(pd.qcut(oos["p"], 10, duplicates="drop", labels=False))],
           "subgroups": {k: subgroup(oos.assign(block=oos["block"].astype(str), critical=oos["critical"].astype(str)), k)
                         for k in ["block", "grid_station", "category", "critical", "feeder_id"]}}
    (ROOT / "reports" / "task_a_metrics.json").write_text(json.dumps(rep, indent=1))
    print(f"cut-off {cut} (F1 plateau {plateau.min()}-{plateau.max()}) | pooled AUC {rep['pooled']['ROC_AUC']:.4f} F1 {rep['pooled']['F1']:.4f}")
    final = models.TaskModel(cfg, "a", feats).fit(XA, XA["trip"])
    joblib.dump({"model": final, "cutoff": cut, "feature_set": cfg["feature_set"], "config": cfg, "sklearn": sklearn.__version__, "trained_rows": int(len(XA)),
                 "trained_through": str(XA["date_d"].max().date())}, ROOT / "models" / "task_a_model.pkl")
    print("saved models/task_a_model.pkl")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "task_a")
