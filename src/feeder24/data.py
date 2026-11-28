"""Canonical data layer: one cleaning path shared by training and inference.

Distinguishes, per feeder-hour (never silently turning missing into zero):
  clean            fully on, reading > 0, not the first hour after a full outage  -> trustworthy demand sample
  fully_off        shed/trip covers the whole hour (meter reads ~0)               -> censored demand
  partly_off       shed/trip covers part of the hour                              -> censored demand
  first_hour_back  first hour after a full outage (pickup surge)                  -> distorted demand
  missing_reading  no meter row for the hour                                      -> unknown
  zero_unexplained fully on per the logs but meter reads 0                        -> link drop / unlogged outage
Hours before a feeder's commissioning date are not generated at all.
"""
import numpy as np
import pandas as pd

from .core import PKT_OFFSET, minutes_off_per_hour


def merge_intervals(events):
    """Union of overlapping [start, end) intervals per feeder.  events: columns feeder_id, start, end (rows with missing end dropped)."""
    ev = events.assign(start=pd.to_datetime(events["start"]), end=pd.to_datetime(events["end"]))
    ev = ev.dropna(subset=["start", "end"]).sort_values(["feeder_id", "start"])
    ev = ev[ev["end"] > ev["start"]]
    if ev.empty:
        return ev[["feeder_id", "start", "end"]]
    run_end = ev.groupby("feeder_id")["end"].cummax()
    new_grp = (ev["start"] > run_end.groupby(ev["feeder_id"]).shift(1)) | (ev["feeder_id"] != ev["feeder_id"].shift(1))
    gid = new_grp.cumsum()
    return ev.groupby(gid).agg(feeder_id=("feeder_id", "first"), start=("start", "min"), end=("end", "max")).reset_index(drop=True)


def union_off_minutes(shed_parsed, trips_parsed):
    """Minutes per feeder-hour covered by the UNION of planned shedding and unplanned trips (never double counts overlaps)."""
    ev = pd.concat([shed_parsed[["feeder_id", "start_dt", "end_dt"]].set_axis(["feeder_id", "start", "end"], axis=1),
                    trips_parsed[["feeder_id", "trip_time_dt", "restored_time_dt"]].set_axis(["feeder_id", "start", "end"], axis=1)])
    return minutes_off_per_hour(merge_intervals(ev), "start", "end")


def detect_kw_periods(meter, threshold=100.0, min_hours=24):
    """Per-feeder [first, last] timestamp of readings > `threshold` (impossible in MW for an 11 kV feeder).
    Everything inside that period is kW.  Returns DataFrame indexed by feeder_id (empty if none)."""
    big = meter[meter["load"] > threshold]
    g = big.groupby("feeder_id")["ts_pkt"].agg(["min", "max", "size"])
    return g[g["size"] >= min_hours].rename(columns={"min": "first_kw", "max": "last_kw", "size": "n_big"})


def clean_meter(meter_parsed, kw_periods=None, threshold=100.0):
    """De-duplicate, drop unparsable rows and convert kW to MW.
    A reading is converted if it lies inside its feeder's kW period OR is above `threshold`."""
    keys = ["window_id", "feeder_id"] if "window_id" in meter_parsed else ["feeder_id"]
    m = meter_parsed.dropna(subset=["ts_utc", "load"]).drop_duplicates(keys + ["ts_utc"]).copy()
    if kw_periods is None:
        kw_periods = detect_kw_periods(m, threshold)
    in_period = pd.Series(False, index=m.index)
    for fid, row in kw_periods.iterrows():
        in_period |= (m["feeder_id"] == fid) & m["ts_pkt"].between(row["first_kw"], row["last_kw"])
    m["kw_converted"] = in_period | (m["load"] > threshold)
    m["load_mw"] = np.where(m["kw_converted"], m["load"] / 1000.0, m["load"])
    m["voltage_kv"] = pd.to_numeric(m["voltage_kv"], errors="coerce")
    return m


def build_history(meter_clean, shed_parsed, trips_parsed, feeders, start, end):
    """Dense feeder x hour table on [start, end] (inclusive hours), with outage minutes taken from the logs.

    Previous-hour outage state is computed on the dense grid, so a missing reading does not hide a logged outage."""
    hours = pd.date_range(pd.Timestamp(start).floor("h"), pd.Timestamp(end).floor("h"), freq="h")
    grid = pd.MultiIndex.from_product([feeders["feeder_id"], hours], names=["feeder_id", "ts_pkt"]).to_frame(index=False)
    comm = pd.to_datetime(feeders.set_index("feeder_id")["commissioned"])
    grid = grid[grid["ts_pkt"] >= grid["feeder_id"].map(comm)]
    keep = ["feeder_id", "ts_pkt", "load_mw"] + (["voltage_kv"] if "voltage_kv" in meter_clean else []) + (["kw_converted"] if "kw_converted" in meter_clean else [])
    h = grid.merge(meter_clean[keep].drop_duplicates(["feeder_id", "ts_pkt"]), on=["feeder_id", "ts_pkt"], how="left")
    for name, ev, s, e in [("shed_min", shed_parsed, "start_dt", "end_dt"), ("trip_min", trips_parsed, "trip_time_dt", "restored_time_dt")]:
        mins = minutes_off_per_hour(ev, s, e).rename(name).reset_index()
        h = h.merge(mins, on=["feeder_id", "ts_pkt"], how="left")
    h[["shed_min", "trip_min"]] = h[["shed_min", "trip_min"]].fillna(0.0)
    h = h.merge(union_off_minutes(shed_parsed, trips_parsed).rename("off_min").reset_index(), on=["feeder_id", "ts_pkt"], how="left")
    h["off_min"] = h["off_min"].fillna(0.0).clip(upper=60)          # interval union of shed and trip (v2; v1 added them)
    h = h.sort_values(["feeder_id", "ts_pkt"]).reset_index(drop=True)
    h["prev_off_min"] = h.groupby("feeder_id")["off_min"].shift(1).fillna(0.0)
    status = np.select(
        [h["load_mw"].isna(), h["off_min"] >= 60, h["off_min"] > 0, h["prev_off_min"] >= 60, h["load_mw"] <= 0],
        ["missing_reading", "fully_off", "partly_off", "first_hour_back", "zero_unexplained"], default="clean")
    h["status"] = status
    h["clean"] = h["status"] == "clean"
    h["hour"] = h["ts_pkt"].dt.hour
    return h


def quality_summary(hist):
    """Machine-readable counts for data_quality_report.json."""
    s = hist["status"].value_counts()
    return {"feeder_hours": int(len(hist)), **{f"status_{k}": int(v) for k, v in s.items()},
            "clean_share": float(hist["clean"].mean()), "kw_converted_hours": int(hist["kw_converted"].fillna(False).astype(bool).sum()) if "kw_converted" in hist else 0}
