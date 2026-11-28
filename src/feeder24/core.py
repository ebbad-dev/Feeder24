"""FEEDER-24 inference pipeline (Technoverse 5.0).

Takes any folder laid out like data/test (window_id columns, same files) plus the shared files
(feeders.csv, calendar.csv) and produces submission_a.csv, submission_b.csv, submission_c.csv
using the models trained in notebooks/main.ipynb (models/*.pkl). No retraining, no hand edits.
The functions are the same ones used in the notebook (copied from the validated cells).
"""
from pathlib import Path
import time
import joblib
import numpy as np
import pandas as pd

PKT_OFFSET = pd.Timedelta(hours=5)        # meter ts is UTC; everything else is Pakistan time (verified: peak at 20:00 PKT)


# ---------------------------------------------------------------- loading & parsing
def load_folder(folder: Path) -> dict:
    return {str(p.relative_to(folder)).replace("\\", "/"): pd.read_csv(p, dtype=str, keep_default_na=False, na_values=[""])
            for p in sorted(Path(folder).rglob("*.csv"))}


def parse_meter(df):
    out = df.copy()
    out["ts_utc"] = pd.to_datetime(out["ts"], format="%Y-%m-%d %H:%M:%S", errors="coerce")
    out["ts_pkt"] = out["ts_utc"] + PKT_OFFSET
    out["load"] = pd.to_numeric(out["load"], errors="coerce")
    return out


def parse_shedding(df):
    out = df.copy()
    out["start_dt"] = pd.to_datetime(out["date"] + " " + out["start_time"], format="%d/%m/%Y %H:%M", errors="coerce")
    out["end_dt"] = pd.to_datetime(out["date"] + " " + out["end_time"], format="%d/%m/%Y %H:%M", errors="coerce")
    out.loc[out["end_dt"] <= out["start_dt"], "end_dt"] += pd.Timedelta(days=1)          # entries crossing midnight
    return out


def parse_trips(df):
    out = df.copy()
    for c in ["trip_time", "restored_time"]:
        out[c + "_dt"] = pd.to_datetime(out[c], format="%Y-%m-%d %H:%M", errors="coerce")
    return out


def clean_meter_generic(meter_parsed):
    """Dedupe + kW check without hard-coded dates: a feeder-window whose typical non-zero reading is >100 is in kW."""
    keys = ["window_id", "feeder_id"] if "window_id" in meter_parsed else ["feeder_id"]
    m = meter_parsed.dropna(subset=["ts_utc", "load"]).drop_duplicates(keys + ["ts_utc"]).copy()
    med = m[m["load"] > 0].groupby(keys)["load"].median().rename("med_nz")
    m = m.join(med, on=keys)
    m["load_mw"] = np.where((m["med_nz"] > 100) | (m["load"] > 100), m["load"] / 1000.0, m["load"])
    return m.drop(columns="med_nz")


def minutes_off_per_hour(events, start_col, end_col):
    ev = events[["feeder_id", start_col, end_col]].dropna().copy()
    if ev.empty:
        return pd.Series(dtype=float, index=pd.MultiIndex.from_arrays([[], []], names=["feeder_id", "ts_pkt"]))
    ev["hour"] = [pd.date_range(s.floor("h"), (e - pd.Timedelta(minutes=1)).floor("h"), freq="h") for s, e in zip(ev[start_col], ev[end_col])]
    ev = ev.explode("hour")
    ov_start = ev[[start_col]].assign(h=ev["hour"]).max(axis=1)
    ov_end = pd.concat([ev[end_col], ev["hour"] + pd.Timedelta(hours=1)], axis=1).min(axis=1)
    ev["minutes"] = (ov_end - ov_start).dt.total_seconds() / 60
    return ev.groupby(["feeder_id", "hour"])["minutes"].sum().clip(upper=60).rename_axis(["feeder_id", "ts_pkt"])


def hourly_history(meter_clean, shed_parsed, trips_parsed):
    h = meter_clean[["feeder_id", "ts_pkt", "load_mw"]].copy()
    h = h.merge(minutes_off_per_hour(shed_parsed, "start_dt", "end_dt").rename("shed_min").reset_index(), on=["feeder_id", "ts_pkt"], how="left")
    h = h.merge(minutes_off_per_hour(trips_parsed, "trip_time_dt", "restored_time_dt").rename("trip_min").reset_index(), on=["feeder_id", "ts_pkt"], how="left")
    h[["shed_min", "trip_min"]] = h[["shed_min", "trip_min"]].fillna(0)
    h["off_min"] = (h["shed_min"] + h["trip_min"]).clip(upper=60)
    h = h.sort_values(["feeder_id", "ts_pkt"])
    prev_ts = h.groupby("feeder_id")["ts_pkt"].shift(1)
    prev_off = h.groupby("feeder_id")["off_min"].shift(1).where(prev_ts == h["ts_pkt"] - pd.Timedelta(hours=1), 0).fillna(0)
    h["clean"] = (h["off_min"] == 0) & (prev_off < 60) & (h["load_mw"] > 0)
    h["hour"] = h["ts_pkt"].dt.hour
    return h


# ---------------------------------------------------------------- Task A features
def weather_by_block(wx_raw):
    w = wx_raw.copy()
    w["ts"] = pd.to_datetime(w["ts_local"], format="%Y-%m-%d %H:%M")
    for c in ["temp_c", "humidity", "wind_kmh", "rain_mm", "cloud_pct"]:
        w[c] = pd.to_numeric(w[c])
    w["date_d"] = w["ts"].dt.normalize(); w["block"] = w["ts"].dt.hour // 6
    return w.groupby(["date_d", "block"]).agg(temp_mean=("temp_c", "mean"), temp_max=("temp_c", "max"), hum_mean=("humidity", "mean"),
                                              wind_max=("wind_kmh", "max"), rain_sum=("rain_mm", "sum"), cloud_mean=("cloud_pct", "mean")).reset_index()


def history_daily(hist_std, trips_parsed, cap):
    h = hist_std.copy(); h["date_d"] = h["ts_pkt"].dt.normalize(); h["block"] = h["ts_pkt"].dt.hour // 6
    h["rel"] = np.where(h["clean"], h["load_mw"] / h["feeder_id"].map(cap), np.nan)
    d = h.groupby(["feeder_id", "date_d"]).agg(shed_h=("shed_min", lambda s: s.sum() / 60), rel_mean=("rel", "mean"), rel_max=("rel", "max"))
    rb = h.groupby(["feeder_id", "date_d", "block"])["rel"].mean().unstack("block").reindex(columns=range(4)).add_prefix("rel_b")
    t = trips_parsed.assign(date_d=trips_parsed["trip_time_dt"].dt.normalize(), block=trips_parsed["trip_time_dt"].dt.hour // 6)
    tb = t.groupby(["feeder_id", "date_d", "block"]).size().unstack("block").reindex(columns=range(4)).add_prefix("trips_b")
    return d.join(rb).join(tb).reset_index()


def build_a_features(rows, hist_std, trips_parsed, wx_raw, cap, cal, feed_static):
    daily = history_daily(hist_std, trips_parsed, cap)
    targets = rows[["feeder_id", "date_d"]].drop_duplicates()
    allday = pd.concat([daily, targets[~targets.set_index(["feeder_id", "date_d"]).index.isin(daily.set_index(["feeder_id", "date_d"]).index)]])
    allday = allday.sort_values(["feeder_id", "date_d"]).reset_index(drop=True)
    tcols = [f"trips_b{b}" for b in range(4)]
    allday[tcols] = allday[tcols].fillna(0)
    allday["trips_day"] = allday[tcols].sum(axis=1)
    roll_cols = {"trips_day": "sum", "shed_h": "sum", "rel_mean": "mean", "rel_max": "max", **{c: "sum" for c in tcols},
                 **{f"rel_b{b}": "mean" for b in range(4)}}
    parts = []
    for fid, g in allday.groupby("feeder_id"):
        g = g.set_index("date_d")
        r = pd.DataFrame({f"{c}_7d": getattr(g[c].rolling("7D", closed="left"), how)() for c, how in roll_cols.items()})
        r["trips_1d"] = g["trips_day"].rolling("1D", closed="left").sum()
        dst = (g.index.to_series() - pd.Series(g.index.where(g["trips_day"] > 0), index=g.index).ffill().shift(1)).dt.days
        # v2: only a trip inside the 7-day history [d-7, d) is visible at test time -> cap; 8 = "no trip in the window" sentinel
        r["days_since_trip"] = dst.where(dst <= 7, 8).fillna(8)
        r["trip_in_7d"] = (dst <= 7).astype(int)
        parts.append(r.assign(feeder_id=fid).reset_index())
    hf = pd.concat(parts)
    X = rows.merge(hf, on=["feeder_id", "date_d"], how="left")
    X["trips_same_block_7d"] = np.choose(X["block"].values, [X[f"trips_b{b}_7d"].values for b in range(4)])
    X["rel_same_block_7d"] = np.choose(X["block"].values, [X[f"rel_b{b}_7d"].values for b in range(4)])
    X = X.drop(columns=[f"trips_b{b}_7d" for b in range(4)] + [f"rel_b{b}_7d" for b in range(4)])
    X = X.merge(weather_by_block(wx_raw), on=["date_d", "block"], how="left").merge(cal, on="date_d", how="left").merge(feed_static, on="feeder_id", how="left")
    X["dow"] = X["date_d"].dt.day_of_week; X["month"] = X["date_d"].dt.month
    return X


# ---------------------------------------------------------------- Task B features
def weather_hourly(wx_raw):
    w = wx_raw.copy()
    w["ts_pkt"] = pd.to_datetime(w["ts_local"], format="%Y-%m-%d %H:%M")
    for c in ["temp_c", "humidity", "wind_kmh", "rain_mm", "cloud_pct"]:
        w[c] = pd.to_numeric(w[c])
    return w[["ts_pkt", "temp_c", "humidity", "wind_kmh", "rain_mm", "cloud_pct"]].drop_duplicates("ts_pkt").sort_values("ts_pkt")


def build_b_features(rows, hist_std, wx_raw, cal, feed_static):
    h = hist_std[hist_std["clean"]].copy()
    h["date_d"] = h["ts_pkt"].dt.normalize(); h["hour"] = h["ts_pkt"].dt.hour
    mat = h.pivot_table(index=["feeder_id", "date_d"], columns="hour", values="load_mw", aggfunc="mean").reindex(columns=range(24))
    tgt_idx = pd.MultiIndex.from_frame(rows[["feeder_id", "date_d"]].drop_duplicates())
    mat = mat.reindex(mat.index.union(tgt_idx)).sort_index()
    parts_med, parts_last, parts_mean = [], [], []
    for fid, g in mat.groupby(level="feeder_id"):
        g = g.droplevel("feeder_id")
        med = g.rolling("7D", closed="left").median(); mean_all = g.rolling("7D", closed="left").mean()
        last = g.shift(1)
        last.loc[~g.index.to_series().diff().dt.days.eq(1).values] = np.nan
        for df_, store in [(med, parts_med), (last, parts_last), (mean_all, parts_mean)]:
            store.append(df_.assign(feeder_id=fid).set_index("feeder_id", append=True))

    def stack(parts, name):
        s = pd.concat(parts).stack(future_stack=True).rename(name)
        s.index = s.index.set_names(["date_d", "feeder_id", "hour"]); return s
    med_s, last_s, mean_s = stack(parts_med, "lag_med7_h"), stack(parts_last, "lag_1d_h"), stack(parts_mean, "lag_mean7_h")
    X = rows.join(med_s, on=["date_d", "feeder_id", "hour"]).join(last_s, on=["date_d", "feeder_id", "hour"]).join(mean_s, on=["date_d", "feeder_id", "hour"])
    day_level = X.groupby(["feeder_id", "date_d"])["lag_med7_h"].transform("mean")
    X["lag_level7"] = day_level
    X["lag_shape"] = X["lag_med7_h"] / day_level
    wxh = weather_hourly(wx_raw)
    X["ts_pkt"] = X["date_d"] + pd.to_timedelta(X["hour"], unit="h")
    X = X.merge(wxh, on="ts_pkt", how="left")
    wx_hist = wxh.set_index("ts_pkt")["temp_c"].rolling("7D", closed="left").mean()
    X = X.join(wx_hist.groupby(wx_hist.index.normalize()).first().rename("temp_mean7"), on="date_d")
    X["temp_delta"] = X["temp_c"] - X["temp_mean7"]
    X = X.merge(cal, on="date_d", how="left").merge(feed_static, on="feeder_id", how="left")
    X["dow"] = X["date_d"].dt.day_of_week; X["month"] = X["date_d"].dt.month
    return X.drop(columns=["ts_pkt"])


# ---------------------------------------------------------------- Task C planner + replay
def plan_shedding(Dhat, avail, fmeta, fids, margin):
    st = fmeta.loc[fids, "grid_station"].values; crit = fmeta.loc[fids, "critical"].values == 1
    w = fmeta.loc[fids, "priority_weight"].values
    S = np.zeros_like(Dhat, dtype=int); k = np.zeros(len(fids)); day_off = np.zeros(len(fids)); run = np.zeros(len(fids))
    for h in range(24):
        pick = np.where(k > 0, 1 + 0.12 * np.minimum(k, 3), 1.0)
        draw = Dhat[:, h] * pick
        for g in np.unique(st):
            m = np.where(st == g)[0]
            if g not in avail:
                continue
            excess = draw[m].sum() - avail[g][h] * (1 - margin)
            if excess <= 0:
                continue
            cand = [i for i in m if not crit[i] and run[i] < 2 and day_off[i] < 6]
            cand.sort(key=lambda i: (w[i], -Dhat[i, h]))
            chosen, saved = [], 0.0
            for i in cand:
                if saved >= excess:
                    break
                chosen.append(i); saved += draw[i]
            if saved >= excess:
                S[chosen, h] = 1
        shed_now = S[:, h] == 1
        k = np.where(shed_now, k + 1, 0); run = np.where(shed_now, run + 1, 0); day_off += shed_now
    return S


# ---------------------------------------------------------------- end-to-end run
def run(test_folder, shared_folder, models_folder, out_folder, log=print):
    t_start = time.perf_counter()
    test_folder, shared_folder, models_folder, out_folder = map(Path, (test_folder, shared_folder, models_folder, out_folder))
    out_folder.mkdir(parents=True, exist_ok=True)
    T = load_folder(test_folder)
    feeders = pd.read_csv(shared_folder / "feeders.csv", dtype=str).assign(
        critical=lambda d: d["critical"].astype(int), priority_weight=lambda d: d["priority_weight"].astype(float),
        capacity_mw=lambda d: d["capacity_mw"].astype(float), transformer_age_years=lambda d: d["transformer_age_years"].astype(int))
    cal = pd.read_csv(shared_folder / "calendar.csv", dtype=str).assign(
        date_d=lambda d: pd.to_datetime(d["date"]), is_holiday=lambda d: d["is_holiday"].astype(int), ramadan=lambda d: d["ramadan"].astype(int))[["date_d", "is_holiday", "ramadan"]]
    feed_static = feeders[["feeder_id", "grid_station", "category", "critical", "capacity_mw", "transformer_age_years", "loss_band", "priority_weight"]]
    cap = feeders.set_index("feeder_id")["capacity_mw"]
    fmeta = feeders.set_index("feeder_id")[["grid_station", "critical", "priority_weight"]]
    A = joblib.load(models_folder / "task_a_model.pkl"); B = joblib.load(models_folder / "task_b_model.pkl"); C = joblib.load(models_folder / "task_c_config.pkl")
    log(f"loaded {len(T)} files and 3 model files")

    meter = parse_meter(T["meter_readings.csv"]).assign(window_id=lambda d: d["window_id"].astype(int))
    shed = parse_shedding(T["shedding_log.csv"]); trips = parse_trips(T["trip_log.csv"])
    hist = hourly_history(clean_meter_generic(meter), shed, trips)
    log(f"history cleaned: {len(hist)} feeder-hours, {hist['clean'].mean():.1%} clean")

    a_rows = T["task_a_rows.csv"].assign(row_id=lambda d: d["row_id"].astype(int), block=lambda d: d["block"].astype(int),
                                         date_d=lambda d: pd.to_datetime(d["date"]), complaints_00=lambda d: d["complaints_24h"].astype(int))
    XA = build_a_features(a_rows[["row_id", "window_id", "feeder_id", "date_d", "block", "complaints_00"]],
                          hist[["feeder_id", "ts_pkt", "shed_min", "trip_min", "load_mw", "clean"]], trips, T["weather.csv"], cap, cal, feed_static)
    prob = np.mean([A["models"][n].predict_proba(XA[A["features"]])[:, 1] for n in A["members"]], axis=0)
    sub_a = pd.DataFrame({"row_id": XA["row_id"], "trip_prob": np.round(prob, 6), "trip_flag": (prob >= A["cutoff"]).astype(int)}).sort_values("row_id")
    sub_a.to_csv(out_folder / "submission_a.csv", index=False)
    log(f"Task A: {len(sub_a)} rows, cut-off {A['cutoff']}, flagged {sub_a['trip_flag'].mean():.1%}")

    b_rows = T["task_b_rows.csv"].assign(row_id=lambda d: d["row_id"].astype(int), hour=lambda d: d["hour"].astype(int),
                                         date_d=lambda d: pd.to_datetime(d["date"]))[["row_id", "window_id", "feeder_id", "date_d", "hour"]]
    XB = build_b_features(b_rows, hist[["feeder_id", "ts_pkt", "load_mw", "clean"]], T["weather.csv"], cal, feed_static)
    XB["pred"] = np.clip(B["model"].predict(XB[B["features"]]), 0, None)
    sub_b = XB[["row_id"]].assign(demand_mw=np.round(XB["pred"], 4)).sort_values("row_id")
    sub_b.to_csv(out_folder / "submission_b.csv", index=False)
    log(f"Task B: {len(sub_b)} rows, mean forecast {sub_b['demand_mw'].mean():.3f} MW")

    supply = T["station_supply.csv"].assign(available_mw=lambda d: d["available_mw"].astype(float), hour=lambda d: d["hour"].astype(int))
    fids = feeders["feeder_id"].tolist(); plans = []
    for wid, g in XB.groupby("window_id"):
        Dhat = g.pivot_table(index="feeder_id", columns="hour", values="pred").reindex(fids).reindex(columns=range(24)).fillna(0).values
        sw = supply[supply["window_id"].astype(str) == str(wid)]
        avail = {gs: sw[sw["grid_station"] == gs].set_index("hour")["available_mw"].reindex(range(24)).values for gs in sw["grid_station"].unique()}
        S = plan_shedding(Dhat, avail, fmeta, fids, C["margin"])
        plans.append(pd.DataFrame(S, index=fids, columns=range(24)).stack().rename("shed").rename_axis(["feeder_id", "hour"]).reset_index().assign(window_id=str(wid)))
    plan_df = pd.concat(plans)
    sub_c = b_rows.assign(window_id=lambda d: d["window_id"].astype(str)).merge(plan_df, on=["window_id", "feeder_id", "hour"], how="left")
    sub_c = sub_c[["row_id", "shed"]].fillna({"shed": 0}).astype({"shed": int}).sort_values("row_id")
    sub_c.to_csv(out_folder / "submission_c.csv", index=False)
    log(f"Task C: margin {C['margin']}, shed {sub_c['shed'].mean():.1%} of feeder-hours")

    # one tidy table for the report / app: forecast, risk and plan per feeder-hour
    detail = XB[["window_id", "feeder_id", "grid_station", "date_d", "hour", "pred"]].assign(window_id=lambda d: d["window_id"].astype(str)) \
        .merge(plan_df, on=["window_id", "feeder_id", "hour"], how="left") \
        .assign(block=lambda d: d["hour"] // 6) \
        .merge(XA[["window_id", "feeder_id", "block"]].assign(window_id=lambda d: d["window_id"].astype(str), trip_prob=prob),
               on=["window_id", "feeder_id", "block"], how="left") \
        .merge(supply.assign(window_id=lambda d: d["window_id"].astype(str))[["window_id", "grid_station", "hour", "available_mw"]],
               on=["window_id", "grid_station", "hour"], how="left")
    detail.to_csv(out_folder / "detail_forecast_risk_plan.csv", index=False)
    log(f"done in {time.perf_counter() - t_start:.1f}s")
    return sub_a, sub_b, sub_c, detail
