"""Reproduce the PRD's Task C claim on the SUBMITTED baseline plan, using the exact replay simulator.
Real demand on the target day is unknown, so the Task B forecast stands in for it (clearly a proxy, not the hidden score)."""
import sys, json
from pathlib import Path
import numpy as np, pandas as pd
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
from feeder24.optimization.replay import replay, ReplayConfig

RAW = ROOT / "data" / "raw"
feeders = pd.read_csv(RAW / "feeders.csv"); fids = feeders["feeder_id"].tolist()
stations = sorted(feeders["grid_station"].unique()); sidx = feeders["grid_station"].map({s: i for i, s in enumerate(stations)}).values
w = feeders["priority_weight"].values; crit = feeders["critical"].values
rows = pd.read_csv(RAW / "test" / "task_b_rows.csv")
supply = pd.read_csv(RAW / "test" / "station_supply.csv")
base = ROOT / "baseline_v0" / "submissions"
b = pd.read_csv(base / "submission_b_v2.csv"); c = pd.read_csv(base / "submission_c_v2.csv")
rows = rows.assign(pred=b["demand_mw"].values, shed=c["shed"].values)

res = []
for wid, g in rows.groupby("window_id"):
    D = g.pivot_table(index="feeder_id", columns="hour", values="pred").reindex(fids).values
    P = g.pivot_table(index="feeder_id", columns="hour", values="shed").reindex(fids).fillna(0).astype(int).values
    sp = supply[supply["window_id"] == wid]
    A = np.vstack([sp[sp["grid_station"] == s].set_index("hour")["available_mw"].reindex(range(24)).values for s in stations])
    r0 = replay(D, np.zeros_like(P), A, sidx, w, crit); r1 = replay(D, P, A, sidx, w, crit)
    res.append({"window": wid, "no_shed_cost": r0.total, "baseline_cost": r1.total, "no_shed_overload_sh": r0.counts["overload_station_hours"],
                "baseline_overload_sh": r1.counts["overload_station_hours"], "baseline_planned_shed_h": r1.counts["planned_shed_hours"],
                "baseline_daily_extra": r1.counts["daily_extra_hours"], "baseline_consec_extra": r1.counts["consecutive_extra_hours"],
                "crit_lost": r1.counts["critical_lost_to_breaker"], "unserved_wmw": r1.counts["unserved_weighted_mw"]})
df = pd.DataFrame(res)
print(df.round(1).to_string(index=False))
tot = df.drop(columns="window").sum()
print("\nTOTAL over 15 windows (forecast used as 'real' demand):")
print(tot.round(1).to_string())
print(f"\noverloaded station-hours under baseline plan: {int(tot['baseline_overload_sh'])} of {15*5*24} (PRD audit said 142 of 1800)")
print(f"cost reduction vs no-shed: {100*(1-tot['baseline_cost']/tot['no_shed_cost']):.1f}%")
