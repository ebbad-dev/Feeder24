"""Candidate feature extensions (v2).  All use ONLY information from before the target day (the 7-day history window)."""
import numpy as np
import pandas as pd

from . import core


def build_a(feature_set, rows, hist, trips, weather, cap, cal, static):
    """Single entry point for Task A features, used by training AND inference."""
    X = core.build_a_features(rows, hist, trips, weather, cap, cal, static)
    return add_a_extras(X, hist, trips) if feature_set != "base27" else X


def build_b(feature_set, rows, hist, weather, cal, static):
    """Single entry point for Task B features, used by training AND inference."""
    X = core.build_b_features(rows, hist, weather, cal, static)
    X["hour"] = X["hour"].astype(int)
    return add_b_lags(X, hist) if feature_set != "base24" else X


def add_b_lags(X, hist):
    """Task B: multi-day same-hour lags (2, 3, 7 days), relative-scale and utilisation features."""
    c = hist[hist["clean"]][["feeder_id", "ts_pkt", "load_mw"]]
    base = c.assign(date_d=c["ts_pkt"].dt.normalize(), hour=c["ts_pkt"].dt.hour)[["feeder_id", "date_d", "hour", "load_mw"]]
    X = X.copy()
    for k in (2, 3, 7):
        lag = base.assign(date_d=base["date_d"] + pd.Timedelta(days=k)).rename(columns={"load_mw": f"lag_{k}d_h"})
        X = X.merge(lag, on=["feeder_id", "date_d", "hour"], how="left")
    X["lag_7d_rel"] = X["lag_7d_h"] / X["lag_level7"]
    X["util7"] = X["lag_level7"] / X["capacity_mw"]
    X["lag_1d_rel"] = X["lag_1d_h"] / X["lag_level7"]
    hr = pd.to_numeric(X["hour"]).astype(float); temp = pd.to_numeric(X["temp_c"]).astype(float)
    X["temp_x_hour"] = temp * (1 + np.sin(2 * np.pi * (hr - 14) / 24))                   # afternoon/evening heat-load proxy
    return X


def add_a_extras(X, hist, trips):
    """Task A: voltage / volatility / network-wide context in the 7 days before the target day."""
    h = hist.copy(); h["date_d"] = h["ts_pkt"].dt.normalize()
    med = h[h["clean"]].groupby("feeder_id")["load_mw"].median()
    h["rel"] = np.where(h["clean"], h["load_mw"] / h["feeder_id"].map(med), np.nan)
    day = h.groupby(["feeder_id", "date_d"]).agg(v_mean=("voltage_kv", "mean"), v_min=("voltage_kv", "min"), rel_std=("rel", "std"),
                                                 zero_unexpl=("status", lambda s: (s == "zero_unexplained").sum())).reset_index()
    t = trips.assign(date_d=trips["trip_time_dt"].dt.normalize())
    net = t.groupby("date_d").size().rename("net_trips").reset_index()
    out = X.copy()
    parts = []
    for fid, g in day.groupby("feeder_id"):
        g = g.set_index("date_d").sort_index()
        r = pd.DataFrame({"v_mean_7d": g["v_mean"].rolling("7D", closed="left").mean(), "v_min_7d": g["v_min"].rolling("7D", closed="left").min(),
                          "rel_std_7d": g["rel_std"].rolling("7D", closed="left").mean(), "zero_unexpl_7d": g["zero_unexpl"].rolling("7D", closed="left").sum()})
        parts.append(r.assign(feeder_id=fid).reset_index())
    out = out.merge(pd.concat(parts), on=["feeder_id", "date_d"], how="left")
    alld = pd.DataFrame({"date_d": pd.date_range(min(net["date_d"].min(), out["date_d"].min()), max(net["date_d"].max(), out["date_d"].max()), freq="D")})
    alld = alld.merge(net, on="date_d", how="left").fillna({"net_trips": 0}).set_index("date_d")
    alld["net_trips_1d"] = alld["net_trips"].rolling("1D", closed="left").sum()
    alld["net_trips_7d"] = alld["net_trips"].rolling("7D", closed="left").sum()
    out = out.merge(alld[["net_trips_1d", "net_trips_7d"]].reset_index(), on="date_d", how="left")
    return out


WX_COLS_A = ["temp_mean", "temp_max", "hum_mean", "wind_max", "rain_sum", "cloud_mean"]
WX_COLS_B = ["temp_c", "humidity", "wind_kmh", "rain_mm", "cloud_pct"]


def forecast_like(wx_raw, sigma, seed=0):
    """Observed weather + iid hourly noise with the per-variable sigma estimated from the test files (reports/forecast_noise_estimate.json).
    Used ONLY for target-day weather in training/validation so the inputs match the test contract (target day = forecast)."""
    w = wx_raw.copy(); rng = np.random.default_rng(seed)
    for c, s in sigma.items():
        v = pd.to_numeric(w[c]) + rng.normal(0, s, len(w))
        lo, hi = (0, 100) if c in ("humidity", "cloud_pct") else (0, None) if c in ("wind_kmh", "rain_mm") else (None, None)
        w[c] = np.clip(v, lo, hi)
    return w


def replace_target_weather_a(XA, wx_fc):
    """Swap Task A target-block weather columns for ones built from forecast-like weather (history features untouched)."""
    nb = core.weather_by_block(wx_fc)
    return XA.drop(columns=WX_COLS_A).merge(nb, on=["date_d", "block"], how="left")


def replace_target_weather_b(XB, wx_fc):
    """Swap Task B target-hour weather columns (temp_mean7 = observed history stays)."""
    wh = core.weather_hourly(wx_fc)
    X = XB.drop(columns=WX_COLS_B).assign(ts_pkt=XB["date_d"] + pd.to_timedelta(XB["hour"].astype(int), unit="h")).merge(wh, on="ts_pkt", how="left")
    X["temp_delta"] = X["temp_c"] - X["temp_mean7"]
    return X.drop(columns="ts_pkt")
