"""Chronological experiments for Tasks A and B at three rolling origins.  Usage:  python -m feeder24.training.experiments a|b
Origins: fit on data before the origin date, validate on the following ~30-61 days (never random splits)."""
import json, sys, time, warnings
from pathlib import Path
import numpy as np, pandas as pd
warnings.filterwarnings("ignore")
ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "src"))
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import HistGradientBoostingClassifier, HistGradientBoostingRegressor, ExtraTreesClassifier, RandomForestClassifier
from sklearn.impute import SimpleImputer
from sklearn.metrics import roc_auc_score, f1_score, average_precision_score, mean_squared_error, mean_absolute_error, r2_score
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder
import xgboost as xgb
from feeder24 import features
from feeder24.training import prepare

PROC = ROOT / "data" / "processed"
ORIGINS = [("2026-04-01", "2026-05-01"), ("2026-05-01", "2026-06-01"), ("2026-06-01", "2026-07-01")]   # (fit < a ; validate a <= d < b)
CAT = ["grid_station", "category", "loss_band"]


def pre(num):
    return ColumnTransformer([("num", SimpleImputer(strategy="median"), num), ("cat", OneHotEncoder(handle_unknown="ignore", sparse_output=False), CAT)])


def best_f1(y, p):
    cuts = np.round(np.arange(0.02, 0.95, 0.01), 2)
    f = [f1_score(y, (p >= c).astype(int)) for c in cuts]
    return float(max(f)), float(cuts[int(np.argmax(f))])


def exp_a():
    XA = pd.read_pickle(PROC / "XA_train.pkl"); hist = pd.read_pickle(PROC / "hist_train.pkl")
    feeders, cal, static = prepare.load_shared()
    trips = prepare.core.parse_trips(prepare.core.load_folder(prepare.RAW / "train")["trip_log.csv"])
    XA2 = features.add_a_extras(XA, hist, trips)
    base_feats = [c for c in XA.columns if c not in ["feeder_id", "date_d", "trip", "row_id", "window_id"]]
    new_feats = [c for c in XA2.columns if c not in XA.columns]
    print("A baseline features:", len(base_feats), "| extras:", new_feats)
    models = {
        "HGB (baseline params)": lambda: HistGradientBoostingClassifier(learning_rate=0.05, max_iter=300, min_samples_leaf=50, l2_regularization=1.0, random_state=42),
        "HGB slower+deeper": lambda: HistGradientBoostingClassifier(learning_rate=0.03, max_iter=500, max_leaf_nodes=15, min_samples_leaf=80, l2_regularization=3.0, random_state=42),
        "HGB shallow": lambda: HistGradientBoostingClassifier(learning_rate=0.04, max_iter=400, max_depth=4, min_samples_leaf=100, l2_regularization=2.0, random_state=42),
        "ExtraTrees": lambda: ExtraTreesClassifier(n_estimators=400, min_samples_leaf=20, max_features=0.5, n_jobs=-1, random_state=42),
        "RandomForest": lambda: RandomForestClassifier(n_estimators=400, min_samples_leaf=20, max_features=0.4, n_jobs=-1, random_state=42),
        "XGB": lambda: xgb.XGBClassifier(n_estimators=400, learning_rate=0.05, max_depth=4, subsample=0.8, colsample_bytree=0.8, min_child_weight=5, n_jobs=-1, random_state=42, eval_metric="logloss"),
    }
    rows = []
    for fs_name, X, feats in [("base27", XA, base_feats), ("base+extras", XA2, base_feats + new_feats)]:
        num = [c for c in feats if c not in CAT]
        for mname, mk in models.items():
            for a, b in ORIGINS:
                fit, val = X["date_d"] < a, (X["date_d"] >= a) & (X["date_d"] < b)
                p = Pipeline([("prep", pre(num)), ("m", mk())]).fit(X.loc[fit, feats], X.loc[fit, "trip"]).predict_proba(X.loc[val, feats])[:, 1]
                y = X.loc[val, "trip"].values; f1, cut = best_f1(y, p)
                rows.append({"features": fs_name, "model": mname, "origin": a, "ROC_AUC": roc_auc_score(y, p), "PR_AUC": average_precision_score(y, p), "F1": f1, "cut": cut})
            print(fs_name, mname, "done", flush=True)
    df = pd.DataFrame(rows); df.to_csv(ROOT / "reports" / "experiments_task_a.csv", index=False)
    print(df.groupby(["features", "model"])[["ROC_AUC", "PR_AUC", "F1"]].mean().round(4).sort_values("ROC_AUC", ascending=False).to_string())


def exp_b():
    XB = pd.read_pickle(PROC / "XB_train.pkl"); hist = pd.read_pickle(PROC / "hist_train.pkl")
    XB2 = features.add_b_lags(XB, hist)
    base_feats = [c for c in XB.columns if c not in ["feeder_id", "date_d", "demand", "row_id", "window_id"]]
    new_feats = [c for c in XB2.columns if c not in XB.columns]
    print("B baseline features:", len(base_feats), "| extras:", new_feats, flush=True)
    HGB = lambda: HistGradientBoostingRegressor(learning_rate=0.08, max_iter=500, max_leaf_nodes=63, min_samples_leaf=40, l2_regularization=1.0, random_state=42)
    rows = []
    def run(fs_name, X, feats, mname, make, rel=False):
        num = [c for c in feats if c not in CAT]
        for a, b in ORIGINS:
            fit, val = X["date_d"] < a, (X["date_d"] >= a) & (X["date_d"] < b)
            Xf, Xv = X.loc[fit, feats], X.loc[val, feats]
            t0 = time.perf_counter()
            if rel:        # relative target: demand / weekly level, fitted with weights level^2 so the loss is still MSE in MW
                lv = X.loc[fit, "lag_level7"].fillna(X.loc[fit, "lag_level7"].median())
                m = Pipeline([("prep", pre(num)), ("m", make())]); m.fit(Xf, X.loc[fit, "demand"] / lv, m__sample_weight=(lv ** 2).values)
                lvv = X.loc[val, "lag_level7"].fillna(X.loc[fit, "lag_level7"].median()); p = m.predict(Xv) * lvv.values
            else:
                m = Pipeline([("prep", pre(num)), ("m", make())]).fit(Xf, X.loc[fit, "demand"]); p = m.predict(Xv)
            y = X.loc[val, "demand"].values
            rows.append({"features": fs_name, "model": mname, "origin": a, "RMSE": float(np.sqrt(mean_squared_error(y, p))), "MAE": mean_absolute_error(y, p),
                         "R2": r2_score(y, p), "fit_s": time.perf_counter() - t0})
        print(fs_name, mname, "done", flush=True)
    run("base24", XB, base_feats, "HGB baseline", HGB)
    run("base+lags", XB2, base_feats + new_feats, "HGB", HGB)
    run("base+lags", XB2, base_feats + new_feats, "HGB relative-target", HGB, rel=True)
    run("base+lags", XB2, base_feats + new_feats, "XGB", lambda: xgb.XGBRegressor(n_estimators=600, learning_rate=0.08, max_depth=7, subsample=0.8, colsample_bytree=0.8, min_child_weight=10, n_jobs=-1, random_state=42))
    df = pd.DataFrame(rows); df.to_csv(ROOT / "reports" / "experiments_task_b.csv", index=False)
    print(df.groupby(["features", "model"])[["RMSE", "MAE", "R2", "fit_s"]].mean().round(4).sort_values("RMSE").to_string())


if __name__ == "__main__":
    {"a": exp_a, "b": exp_b}[sys.argv[1]]()
