"""Task B: rolling-origin forecasts (also the Task C residual source), error analysis, final fit + artifact.
Usage: python -m feeder24.training.train_b [config_name]"""
import json, sys, warnings
from pathlib import Path
import numpy as np, pandas as pd
import joblib, sklearn
warnings.filterwarnings("ignore")
ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "src"))
from feeder24 import models  # noqa: E402
from feeder24.training import rolling_forecasts_b as rf  # noqa: E402

PROC = ROOT / "data" / "processed"


def err(y, p):
    e = p - y
    return {"RMSE": float(np.sqrt(np.mean(e ** 2))), "MAE": float(np.mean(np.abs(e))), "R2": float(1 - np.sum(e ** 2) / np.sum((y - y.mean()) ** 2)), "bias_MW": float(e.mean()), "n": int(len(y))}


def main(name="task_b"):
    cfg = models.load_config(name); rf.main(name)
    roll = pd.read_pickle(PROC / f"b_rolling_{cfg['name']}.pkl"); ok = roll.dropna(subset=["demand"]).copy()
    feeders = pd.read_csv(rf.prepare.RAW / "feeders.csv")[["feeder_id", "grid_station"]]; ok = ok.merge(feeders, on="feeder_id")
    ok["dow"] = ok["date_d"].dt.dayofweek; ok["level"] = pd.qcut(ok["demand"], 4, labels=["q1_low", "q2", "q3", "q4_high"])
    rep = {"config": cfg["name"], "feature_set": cfg["feature_set"], "pooled": err(ok["demand"].values, ok["pred"].values),
           "per_origin": {o: err(g["demand"].values, g["pred"].values) for o, g in ok.groupby("origin")}}
    for by in ["grid_station", "hour", "dow", "level"]:
        rep[f"by_{by}"] = {str(k): err(g["demand"].values, g["pred"].values) for k, g in ok.groupby(by, observed=True)}
    worst = ok.groupby("feeder_id").apply(lambda g: err(g["demand"].values, g["pred"].values)["RMSE"], include_groups=False).sort_values(ascending=False)
    rep["worst_feeders_rmse"] = worst.head(5).round(4).to_dict()
    top = ok[ok["demand"] >= ok["demand"].quantile(0.95)]; rep["top5pct_demand"] = err(top["demand"].values, top["pred"].values)
    (ROOT / "reports" / "task_b_metrics.json").write_text(json.dumps(rep, indent=1))
    print("pooled", {k: round(v, 4) for k, v in rep["pooled"].items()}, "| bias on top-5% demand hours:", round(rep["top5pct_demand"]["bias_MW"], 4))
    XB, feats = rf.get_xb(cfg["feature_set"])
    final = models.TaskModel(cfg, "b", feats).fit(XB, XB["demand"])
    joblib.dump({"model": final, "feature_set": cfg["feature_set"], "config": cfg, "sklearn": sklearn.__version__, "trained_rows": int(len(XB)),
                 "trained_through": str(XB["date_d"].max().date())}, ROOT / "models" / "task_b_model.pkl")
    print("saved models/task_b_model.pkl")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "task_b")
