"""Model definitions shared by training, rolling-origin validation and inference (one source of truth, config-driven)."""
import json
from pathlib import Path
import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import HistGradientBoostingClassifier, HistGradientBoostingRegressor, ExtraTreesClassifier
from sklearn.impute import SimpleImputer
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder
import xgboost as xgb

ROOT = Path(__file__).resolve().parents[2]
CAT = ["grid_station", "category", "loss_band"]
NON_FEATURES = {"feeder_id", "date_d", "trip", "demand", "row_id", "window_id"}


def load_config(name):
    return json.loads((ROOT / "configs" / f"{name}.json").read_text())


def _prep(num_cols):
    return ColumnTransformer([("num", SimpleImputer(strategy="median"), num_cols),
                              ("cat", OneHotEncoder(handle_unknown="ignore", sparse_output=False), CAT)])


def _estimator(kind, params, task):
    if kind == "hgb":
        return (HistGradientBoostingClassifier if task == "a" else HistGradientBoostingRegressor)(random_state=42, **params)
    if kind == "xgb":
        return (xgb.XGBClassifier(n_jobs=-1, eval_metric="logloss", **{"random_state": 42, **params}) if task == "a"
                else xgb.XGBRegressor(n_jobs=-1, random_state=42, **params))
    if kind == "logreg":          # scaled inside the pipeline (fit-fold statistics only)
        from sklearn.linear_model import LogisticRegression
        from sklearn.preprocessing import StandardScaler
        return Pipeline([("sc", StandardScaler()), ("lr", LogisticRegression(max_iter=2000, **params))])
    if kind == "extratrees":
        return ExtraTreesClassifier(n_jobs=-1, random_state=42, **params)
    raise ValueError(kind)


class TaskModel:
    """Pipeline(imputer+one-hot -> estimator) with optional relative target (Task B) and an ensemble of members."""

    def __init__(self, cfg, task, features):
        self.cfg, self.task, self.features = cfg, task, list(features)
        self.num = [c for c in self.features if c not in CAT]
        self.members = [Pipeline([("prep", _prep(self.num)), ("m", _estimator(m["kind"], m["params"], task))]) for m in cfg["members"]]
        self.relative = bool(cfg.get("relative_target", False))
        self.fill_level = None

    def _level(self, X):
        lv = X["lag_level7"].astype(float)
        return lv.fillna(self.fill_level if self.fill_level is not None else lv.median())

    def fit(self, X, y):
        Xf = X[self.features]
        if self.relative:
            self.fill_level = float(X["lag_level7"].astype(float).median()); lv = self._level(X).values
            for m in self.members:
                m.fit(Xf, np.asarray(y) / lv, m__sample_weight=lv ** 2)       # weights keep the loss = MSE in MW
        else:
            for m in self.members:
                m.fit(Xf, y)
        return self

    def predict(self, X):
        Xf = X[self.features]
        if self.task == "a":
            return np.mean([m.predict_proba(Xf)[:, 1] for m in self.members], axis=0)
        p = np.mean([m.predict(Xf) for m in self.members], axis=0)
        if self.relative:
            p = p * self._level(X).values
        return np.clip(p, 0, None)
