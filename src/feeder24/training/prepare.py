"""Build the processed training tables from data/raw/train (deterministic).  Run:  python -m feeder24.training.prepare"""
import json, sys
from pathlib import Path
import numpy as np, pandas as pd

ROOT = Path(__file__).resolve().parents[3]
if str(ROOT / "src") not in sys.path:
    sys.path.insert(0, str(ROOT / "src"))
from feeder24 import core, data  # noqa: E402

RAW, PROC = ROOT / "data" / "raw", ROOT / "data" / "processed"


def load_shared():
    feeders = pd.read_csv(RAW / "feeders.csv", dtype=str).assign(
        critical=lambda d: d["critical"].astype(int), priority_weight=lambda d: d["priority_weight"].astype(float),
        capacity_mw=lambda d: d["capacity_mw"].astype(float), transformer_age_years=lambda d: d["transformer_age_years"].astype(int))
    cal = pd.read_csv(RAW / "calendar.csv", dtype=str).assign(
        date_d=lambda d: pd.to_datetime(d["date"]), is_holiday=lambda d: d["is_holiday"].astype(int),
        ramadan=lambda d: d["ramadan"].astype(int))[["date_d", "is_holiday", "ramadan"]]
    static = feeders[["feeder_id", "grid_station", "category", "critical", "capacity_mw", "transformer_age_years", "loss_band", "priority_weight"]]
    return feeders, cal, static


def build_train_tables():
    feeders, cal, static = load_shared()
    cap = feeders.set_index("feeder_id")["capacity_mw"]
    T = core.load_folder(RAW / "train")
    meter = core.parse_meter(T["meter_readings.csv"])
    kw = data.detect_kw_periods(meter.dropna(subset=["ts_utc", "load"]).drop_duplicates(["feeder_id", "ts_utc"]))
    mclean = data.clean_meter(meter, kw)
    shed, trips = core.parse_shedding(T["shedding_log.csv"]), core.parse_trips(T["trip_log.csv"])
    hist = data.build_history(mclean, shed, trips, feeders, mclean["ts_pkt"].min(), mclean["ts_pkt"].max())

    labels = T["task_a_labels.csv"].assign(date_d=lambda d: pd.to_datetime(d["date"]), block=lambda d: d["block"].astype(int),
                                           trip=lambda d: d["trip"].astype(int), complaints_24h=lambda d: d["complaints_24h"].astype(int))
    labels = labels.sort_values(["feeder_id", "date_d", "block"])
    prev_b3 = labels[labels["block"] == 3][["feeder_id", "date_d", "complaints_24h"]].assign(date_d=lambda d: d["date_d"] + pd.Timedelta(days=1))
    labels = labels.merge(prev_b3.rename(columns={"complaints_24h": "complaints_00"}), on=["feeder_id", "date_d"], how="left")   # leak-free snapshot

    XA = core.build_a_features(labels[["feeder_id", "date_d", "block", "complaints_00", "trip"]], hist, trips, T["weather.csv"], cap, cal, static)
    b_rows = hist[hist["clean"]][["feeder_id", "ts_pkt", "load_mw"]].rename(columns={"load_mw": "demand"})
    b_rows = b_rows.assign(date_d=b_rows["ts_pkt"].dt.normalize(), hour=b_rows["ts_pkt"].dt.hour).drop(columns="ts_pkt")
    b_rows = b_rows[b_rows["date_d"] >= b_rows["date_d"].min() + pd.Timedelta(days=7)]
    XB = core.build_b_features(b_rows, hist, T["weather.csv"], cal, static)
    return {"hist": hist, "XA": XA, "XB": XB, "kw": kw, "feeders": feeders, "cal": cal, "static": static, "trips": trips,
            "weather": T["weather.csv"]}


def main():
    PROC.mkdir(parents=True, exist_ok=True)
    t = build_train_tables()
    for k in ["hist", "XA", "XB"]:
        t[k].to_pickle(PROC / f"{k}_train.pkl")
    q = data.quality_summary(t["hist"])
    q.update({"kw_periods": {f: {"first": str(r.first_kw), "last": str(r.last_kw), "n": int(r.n_big)} for f, r in t["kw"].iterrows()},
              "XA_rows": int(len(t["XA"])), "XB_rows": int(len(t["XB"]))})
    (ROOT / "reports").mkdir(exist_ok=True)
    (ROOT / "reports" / "data_quality_report_train.json").write_text(json.dumps(q, indent=2))
    print(json.dumps({k: v for k, v in q.items() if k != "kw_periods"}, indent=1)); print("kW feeders:", sorted(q["kw_periods"]))


if __name__ == "__main__":
    main()
