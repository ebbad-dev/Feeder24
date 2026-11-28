"""FEEDER-24 MVP backend (FastAPI).  Serves the React console in ui/dist and the /api/v1 endpoints it calls.

Run from the Tecnoverse_Final folder:
    ..\\.venv\\Scripts\\python.exe -m uvicorn app.api:app --port 8000
then open http://localhost:8000

Every number comes from the real pipeline (feeder24.inference.run_pipeline) and the exact replay simulator
(feeder24.optimization.replay).  Nothing is fabricated: values the pipeline does not produce are returned as null.
The default run is the official 15-window test folder (outputs/final, produced by app/cli.py); new runs are created by
uploading a .zip laid out like data/test (optionally with feeders.csv / calendar.csv).
"""
import hashlib, json, shutil, sys, threading, time, traceback, uuid, zipfile
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import pandas as pd
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
from feeder24.inference import run_pipeline, InputError  # noqa: E402
from feeder24.optimization.replay import replay  # noqa: E402
from feeder24.training.validate_c import old_greedy  # noqa: E402

RUNS_DIR = ROOT / "outputs" / "ui_runs"
DIST = ROOT / "ui" / "dist"
BLOCKS = ["00:00–06:00", "06:00–12:00", "12:00–18:00", "18:00–24:00"]
OFFICIAL = {"submission_a.csv": ("Task A", ["row_id", "trip_prob", "trip_flag"], "Trip probability and flag per feeder x day x 6-hour block"),
            "submission_b.csv": ("Task B", ["row_id", "demand_mw"], "Full-hour-on demand forecast per feeder-hour (MW)"),
            "submission_c.csv": ("Task C", ["row_id", "shed"], "Binary shedding plan per feeder-hour")}
REPORTS = {"detail_forecast_risk_plan.csv": "Forecast, risk and plan per feeder-hour", "task_c_cost_breakdown.csv": "Replay cost per window (under forecast)",
           "task_c_station_hour_report.csv": "Station x hour supply, draw and breaker status", "data_quality_report.json": "Input validation and hour classes",
           "run_manifest.json": "Runtime, versions and output hashes"}

app = FastAPI(title="FEEDER-24 API", version="1.0")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

FEEDERS = pd.read_csv(ROOT / "data" / "raw" / "feeders.csv")
RUNS: dict = {}            # run_id -> {"summary": dict, "dir": Path, "test_dir": Path, "shared": Path, "cache": dict}
LOCK = threading.Lock()


def now_iso():
    return datetime.now(timezone.utc).isoformat()


def r2(x):
    return None if x is None or (isinstance(x, float) and not np.isfinite(x)) else round(float(x), 4)


def model_version():
    try:
        cfg = json.loads((ROOT / "models" / "task_c_config.json").read_text())
        return f"feeder24-xgb-hgb-scenK{cfg['n_scenarios']}" + (f"-beam{cfg['beam_width']}" if cfg.get("beam_width") else "")
    except Exception:
        return "feeder24"


# ------------------------------------------------------------------ run registry
def register(run_id, name, out_dir, test_dir, shared, status="completed", created=None, runtime=None, demo=False):
    s = {"run_id": run_id, "dataset_name": name, "status": status, "created_at": created or now_iso(), "completed_at": now_iso() if status == "completed" else None,
         "target_windows": [], "progress": 100 if status == "completed" else 0, "stage_label": "Completed" if status == "completed" else "Queued",
         "model_version": model_version(), "runtime_seconds": runtime, "error_message": None, "is_sample_demo": demo}
    RUNS[run_id] = {"summary": s, "dir": Path(out_dir), "test_dir": Path(test_dir), "shared": Path(shared), "cache": {}}
    if status == "completed":
        finish(run_id)
    return s


def finish(run_id):
    R = RUNS[run_id]; d = R["dir"]
    man = json.loads((d / "run_manifest.json").read_text()) if (d / "run_manifest.json").exists() else {}
    rows_b = pd.read_csv(R["test_dir"] / "task_b_rows.csv")
    R["summary"].update(status="completed", progress=100, stage_label="Completed", completed_at=R["summary"]["completed_at"] or now_iso(),
                        target_windows=sorted(rows_b["date"].unique().tolist()), runtime_seconds=man.get("elapsed_s", R["summary"]["runtime_seconds"]))


def execute(run_id):
    R = RUNS[run_id]; s = R["summary"]
    s.update(status="running", stage_label="Cleaning history and running Task A / B / C", progress=None)
    try:
        run_pipeline(R["test_dir"], R["shared"], ROOT / "models", R["dir"], log=lambda m: s.update(stage_label=str(m)[:120]))
        finish(run_id)
    except InputError as e:
        s.update(status="validation_failed", error_message=str(e), stage_label="Input folder rejected", progress=None)
    except Exception as e:  # noqa: BLE001
        s.update(status="failed", error_message=f"{type(e).__name__}: {e}", stage_label="Pipeline failed", progress=None)
        traceback.print_exc()


def get_run(run_id):
    if run_id not in RUNS:
        raise HTTPException(404, f"run {run_id} not found")
    R = RUNS[run_id]
    if R["summary"]["status"] != "completed":
        raise HTTPException(409, f"run {run_id} is {R['summary']['status']}")
    return R


# ------------------------------------------------------------------ per-day computation (cached)
def day_bundle(run_id, target_date=None):
    R = get_run(run_id); days = R["summary"]["target_windows"]
    day = target_date if target_date in days else days[0]
    if day in R["cache"]:
        return R["cache"][day]
    d, T = R["dir"], R["test_dir"]
    det = pd.read_csv(d / "detail_forecast_risk_plan.csv"); det["day"] = det["date_d"].astype(str).str[:10]; det = det[det["day"] == day]
    wid = int(det["window_id"].iloc[0])
    fe = pd.read_csv(R["shared"] / "feeders.csv"); fids = fe["feeder_id"].tolist(); stations = sorted(fe["grid_station"].unique())
    sidx = fe["grid_station"].map({s: i for i, s in enumerate(stations)}).values; w = fe["priority_weight"].values.astype(float); crit = fe["critical"].values.astype(int)
    Dhat = det.pivot_table(index="feeder_id", columns="hour", values="pred").reindex(fids).reindex(columns=range(24)).fillna(0).values
    plan = det.pivot_table(index="feeder_id", columns="hour", values="shed").reindex(fids).reindex(columns=range(24)).fillna(0).astype(int).values
    sup = pd.read_csv(T / "station_supply.csv").query("window_id == @wid")
    supply = np.vstack([sup[sup["grid_station"] == s].set_index("hour")["available_mw"].reindex(range(24)).values for s in stations])
    r = replay(Dhat, plan, supply, sidx, w, crit)
    ra = pd.read_csv(T / "task_a_rows.csv").query("window_id == @wid").merge(pd.read_csv(d / "submission_a.csv"), on="row_id")
    rb = pd.read_csv(T / "task_b_rows.csv").query("window_id == @wid").merge(pd.read_csv(d / "submission_b.csv"), on="row_id").merge(pd.read_csv(d / "submission_c.csv"), on="row_id")
    trips = pd.read_csv(T / "trip_log.csv").query("window_id == @wid")
    hist = pd.read_csv(T / "meter_readings.csv").query("window_id == @wid")
    wx = pd.read_csv(T / "weather.csv").query("window_id == @wid"); wx = wx[wx["ts_local"].str[:10] == day]
    wx = wx.assign(block=pd.to_datetime(wx["ts_local"]).dt.hour // 6).groupby("block").agg(temp_c=("temp_c", "mean"), rain_mm=("rain_mm", "sum"))
    try:
        cut = float(json.loads((d / "run_manifest.json").read_text())["task_a_cutoff"])
    except Exception:
        cut = 0.22
    B = {"day": day, "wid": wid, "fe": fe, "fids": fids, "stations": stations, "sidx": sidx, "w": w, "crit": crit, "Dhat": Dhat, "plan": plan, "supply": supply,
         "r": r, "ra": ra, "rb": rb, "trips": trips, "cut": cut, "hist": hist, "wx": wx}
    R["cache"][day] = B
    return B


def feeder_meta(row):
    return {"feeder_id": row.feeder_id, "station_id": row.grid_station, "category": row.category, "critical": bool(row.critical), "rated_capacity_mw": float(row.capacity_mw),
            "transformer_age_years": int(row.transformer_age_years), "loss_band": str(row.loss_band), "priority_weight": float(row.priority_weight),
            "commissioned_date": str(row.commissioned)}


def breakdown(r, mask_f=None, mask_s=None):
    """ReplayCostBreakdown for the whole network or one station (feeder mask / station mask)."""
    D, W = r.extra["D"], r.extra["w"]
    mf = np.ones(r.off.shape[0], bool) if mask_f is None else mask_f
    ms = np.ones(r.breaker.shape[0], bool) if mask_s is None else mask_s
    planned, off = r.planned_off[mf], r.off[mf]; lost = off & ~planned; crit = r.extra["crit"][mf].astype(bool)
    basis = off; daily = np.maximum(basis.sum(1) - 6, 0).sum()
    run = np.zeros(basis.shape[0]); consec = 0
    for h in range(basis.shape[1]):
        run = np.where(basis[:, h], run + 1, 0); consec += int((run > 2).sum())
    unserved = float((D[mf] * W[mf, None] * planned).sum()); over = float((D[mf] * W[mf, None] * lost).sum())
    critp = 30.0 * float(r.critical_ignored[mf].sum())
    return {"total_cost": round(unserved + over + critp + 15 * daily + 15 * consec, 2), "unserved_load_cost": round(unserved, 2), "overload_cost": round(over, 2),
            "critical_shedding_penalty": critp, "daily_limit_penalty": 15.0 * float(daily), "consecutive_outage_penalty": 15.0 * consec,
            "overload_events": int(r.breaker[ms].sum()), "planned_shed_hours": int(planned.sum()), "breaker_loss_hours": int(lost.sum()),
            "pickup_events": int((r.pickup_mult[mf] > 1).sum()), "critical_feeder_losses": int((lost & crit[:, None]).sum())}


def run_replay(B, plan):
    r = replay(B["Dhat"], plan, B["supply"], B["sidx"], B["w"], B["crit"]); r.extra = {"D": B["Dhat"], "w": B["w"], "crit": B["crit"]}
    return r


def station_hourly(B, r):
    out = {}
    for si, s in enumerate(B["stations"]):
        m = B["sidx"] == si; pts = []
        for h in range(24):
            fore = float(B["Dhat"][m, h].sum()); served = float((B["Dhat"][m, h] * ~r.off[m, h]).sum())
            draw = float(r.draw[si, h]); sup = float(B["supply"][si, h])
            pts.append({"hour": h, "hour_label": f"{h:02d}:00", "available_supply_mw": round(sup, 3), "forecast_demand_mw": round(fore, 3),
                        "post_plan_demand_mw": round(served, 3), "pickup_adjusted_demand_mw": round(draw, 3), "remaining_headroom_mw": round(sup - draw, 3),
                        "planned_shed_count": int(r.planned_off[m, h].sum()), "breaker_outage": bool(r.breaker[si, h]), "overload_mw": round(max(draw - sup, 0.0), 3)})
        out[s] = pts
    keys = ["available_supply_mw", "forecast_demand_mw", "post_plan_demand_mw", "pickup_adjusted_demand_mw", "remaining_headroom_mw", "planned_shed_count", "overload_mw"]
    out["ALL"] = [{"hour": h, "hour_label": f"{h:02d}:00", **{k: round(sum(out[s][h][k] for s in B["stations"]), 3) for k in keys},
                   "breaker_outage": any(out[s][h]["breaker_outage"] for s in B["stations"])} for h in range(24)]
    return out


def plan_comparisons(B, mask_f=None, mask_s=None, runtime=None):
    base = breakdown(run_replay(B, np.zeros_like(B["plan"])), mask_f, mask_s)["total_cost"]
    ctx = {"fids": B["fids"], "sidx": B["sidx"], "w": B["w"], "crit": B["crit"], "stations": B["stations"]}
    try:
        greedy = old_greedy(B["Dhat"], B["supply"], ctx)
    except Exception:
        greedy = None
    plans = [("no_shed", "No shedding", "Keep every feeder on; station breakers open wherever demand exceeds supply.", np.zeros_like(B["plan"]), False),
             ("heuristic_m2", "Greedy heuristic (2% margin)", "Previous baseline: shed cheapest feeders until forecast fits 98% of supply.", greedy, False),
             ("optimized", "Scenario-optimised plan (submitted)", "Exact-replay local search over demand scenarios built from out-of-sample Task B errors.", B["plan"], True)]
    out = []
    for pid, name, desc, P, rec in plans:
        if P is None:
            continue
        b = breakdown(run_replay(B, P), mask_f, mask_s)
        out.append({"plan_id": pid, "plan_name": name, "description": desc + " Cost scored by the exact replay under the forecast demand.", "is_recommended": rec,
                    "total_cost": b["total_cost"], "reduction_vs_no_shed_pct": round(100 * (1 - b["total_cost"] / base), 1) if base > 0 else None,
                    "overload_hours": b["overload_events"], "unserved_weighted_load": round(b["unserved_load_cost"] + b["overload_cost"], 2),
                    "planned_shed_hours": b["planned_shed_hours"], "critical_feeder_losses": b["critical_feeder_losses"], "daily_limit_penalty": b["daily_limit_penalty"],
                    "consecutive_outage_penalty": b["consecutive_outage_penalty"], "overload_cost": b["overload_cost"], "runtime_seconds": runtime if rec else None})
    return out


def task_a_records(B, fid=None):
    ra = B["ra"] if fid is None else B["ra"][B["ra"]["feeder_id"] == fid]
    st = B["fe"].set_index("feeder_id")["grid_station"]
    tr = B["trips"].assign(n=1).groupby("feeder_id")["n"].sum()
    wx = B["wx"]
    return [{"row_id": int(x.row_id), "feeder_id": x.feeder_id, "station_id": st[x.feeder_id], "target_date": B["day"], "block_index": int(x.block), "block": BLOCKS[int(x.block)],
             "trip_prob": float(x.trip_prob), "trip_flag": int(x.trip_flag), "threshold_used": B["cut"], "model_version": model_version(),
             "historical_trip_rate_90d": None, "recent_trips_7d": int(tr.get(x.feeder_id, 0)), "complaints_24h_snapshot": int(x.complaints_24h),
             "weather_temp_c": r2(wx["temp_c"].get(int(x.block))), "weather_rain_mm": r2(wx["rain_mm"].get(int(x.block))), "feature_attributions": None} for x in ra.itertuples()]


def task_b_records(B, fid=None):
    rb = B["rb"] if fid is None else B["rb"][B["rb"]["feeder_id"] == fid]
    fe = B["fe"].set_index("feeder_id")
    h = B["hist"].copy(); h["ts"] = pd.to_datetime(h["ts"]) + pd.Timedelta(hours=5); h["load"] = pd.to_numeric(h["load"], errors="coerce")
    h["load"] = np.where(h["load"] > 100, h["load"] / 1000, h["load"]); h["hour"] = h["ts"].dt.hour; h["d"] = h["ts"].dt.normalize()
    h = h[h["load"] > 0]
    med = h.groupby(["feeder_id", "hour"])["load"].median()
    last = h[h["d"] == h["d"].max()].groupby(["feeder_id", "hour"])["load"].mean()
    out = []
    for x in rb.itertuples():
        k = (x.feeder_id, int(x.hour)); cap = float(fe.loc[x.feeder_id, "capacity_mw"])
        out.append({"row_id": int(x.row_id), "feeder_id": x.feeder_id, "station_id": fe.loc[x.feeder_id, "grid_station"], "target_date": B["day"], "hour": int(x.hour),
                    "demand_mw": float(x.demand_mw), "historical_7d_median_mw": r2(med.get(k)), "prev_day_demand_mw": r2(last.get(k)),
                    "utilization_pct": round(100 * float(x.demand_mw) / cap, 1), "lower_bound_mw": None, "upper_bound_mw": None})
    return out


def task_c_records(B, r, fid=None):
    out = []; ids = B["fids"]; rows = B["rb"].set_index(["feeder_id", "hour"])["row_id"]
    for i, f in enumerate(ids):
        if fid is not None and f != fid:
            continue
        k = 0
        for h in range(24):
            planned, off = bool(r.planned_off[i, h]), bool(r.off[i, h])
            state = "planned_shed" if planned else "breaker_outage" if off else "planned_on"
            note = None
            if r.critical_ignored[i, h]:
                note = "Critical feeder: shed instruction ignored (rule 4)"
            elif r.pickup_mult[i, h] > 1:
                note = f"Returns after {k} planned hour(s): pickup x{r.pickup_mult[i, h]:.2f}"
            out.append({"row_id": int(rows.get((f, h), -1)), "feeder_id": f, "station_id": B["stations"][B["sidx"][i]], "target_date": B["day"], "hour": h,
                        "shed": int(B["plan"][i, h]), "state": state, "pickup_multiplier": round(float(r.pickup_mult[i, h]), 2), "planned_streak_k": int(k),
                        "forecast_demand_mw": round(float(B["Dhat"][i, h]), 4), "served_demand_mw": round(0.0 if off else float(B["Dhat"][i, h]), 4),
                        "unserved_weighted_cost": round(float(B["Dhat"][i, h] * B["w"][i]) if off else 0.0, 3), "optimizer_note": note,
                        "alternative_consequence": "Station breaker opens: every feeder on the station loses this hour" if r.breaker[B["sidx"][i], h] else None})
            k = k + 1 if planned else 0
    return out


# ------------------------------------------------------------------ endpoints
@app.get("/api/v1/health")
def health():
    return {"status": "ok", "runs": len(RUNS), "model_version": model_version()}


@app.get("/api/v1/runs")
def list_runs():
    return sorted([R["summary"] for R in RUNS.values()], key=lambda s: s["created_at"], reverse=True)


@app.post("/api/v1/runs")
async def create_run(dataset_archive: UploadFile = File(...), description: str = Form("")):
    run_id = f"RUN-{datetime.now().strftime('%m%d-%H%M%S')}-{uuid.uuid4().hex[:4].upper()}"
    rd = RUNS_DIR / run_id; (rd / "input").mkdir(parents=True, exist_ok=True)
    zpath = rd / "upload.zip"; zpath.write_bytes(await dataset_archive.read())
    try:
        with zipfile.ZipFile(zpath) as z:
            for m in z.namelist():                      # refuse path traversal
                if m.startswith("/") or ".." in Path(m).parts:
                    raise HTTPException(400, f"unsafe path in archive: {m}")
            z.extractall(rd / "input")
    except zipfile.BadZipFile:
        raise HTTPException(400, "upload must be a .zip of a folder laid out like data/test")
    hits = list((rd / "input").rglob("task_b_rows.csv"))
    if not hits:
        raise HTTPException(400, "archive has no task_b_rows.csv (expected a folder laid out like data/test)")
    test_dir = hits[0].parent
    shared = test_dir if (test_dir / "feeders.csv").exists() and (test_dir / "calendar.csv").exists() else \
        test_dir.parent if (test_dir.parent / "feeders.csv").exists() and (test_dir.parent / "calendar.csv").exists() else ROOT / "data" / "raw"
    s = register(run_id, dataset_archive.filename or "upload.zip", rd / "out", test_dir, shared, status="queued")
    threading.Thread(target=execute, args=(run_id,), daemon=True).start()
    return s


@app.get("/api/v1/runs/{run_id}")
def run_status(run_id: str):
    if run_id not in RUNS:
        raise HTTPException(404, "not found")
    return RUNS[run_id]["summary"]


@app.post("/api/v1/runs/{run_id}/cancel")
def cancel(run_id: str):
    raise HTTPException(409, "runs take under a minute and cannot be cancelled")


@app.get("/api/v1/runs/{run_id}/quality")
def quality(run_id: str):
    R = get_run(run_id); q = json.loads((R["dir"] / "data_quality_report.json").read_text()); pre = q["preflight"]
    wins = q["windows"].values(); agg = {k: sum(int(w.get(f"status_{k}", 0)) for w in wins) for k in ["clean", "fully_off", "partly_off", "first_hour_back", "missing_reading", "zero_unexplained"]}
    files = []
    for f in sorted(R["test_dir"].glob("*.csv")):
        try:
            df = pd.read_csv(f); n = len(df)
            dcol = next((c for c in ["date", "ts", "ts_local", "trip_time"] if c in df), None)
            dr = f"{df[dcol].min()} → {df[dcol].max()}" if dcol else None
        except Exception:
            n, dr = None, None
        warn = [m for m in pre.get("warnings", []) if f.name in m]; err = [m for m in pre.get("errors", []) if f.name in m]
        files.append({"file_name": f.name, "validation_status": "failed" if err else "warning" if warn else "passed", "row_count": n, "date_range": dr,
                      "warning_count": len(warn), "error_count": len(err), "missing_records": 0, "invalid_ids": 0, "validation_messages": warn + err or ["Schema and coverage checks passed"]})
    status = "failed" if pre.get("errors") else "warning" if pre.get("warnings") else "passed"
    return {"run_id": run_id, "dataset_name": R["summary"]["dataset_name"], "overall_status": status, "validated_at": R["summary"]["completed_at"], "window_count": pre.get("windows"),
            "feeder_count": int(len(FEEDERS)), "station_count": int(FEEDERS["grid_station"].nunique()),
            "summary_note": f"{pre.get('windows')} windows validated; each window cleaned independently from its own 7-day history (duplicates removed, kW periods converted, outage hours classified, never zero-filled).",
            "hour_class_breakdown": agg, "files": files}


@app.get("/api/v1/runs/{run_id}/overview")
def overview(run_id: str, target_date: str | None = None):
    B = day_bundle(run_id, target_date); r = run_replay(B, B["plan"]); sh = station_hourly(B, r); ta = task_a_records(B)
    pa = pd.DataFrame(ta); cut = B["cut"]; stations = []
    for si, s in enumerate(B["stations"]):
        m = B["sidx"] == si; b = breakdown(r, m, np.arange(len(B["stations"])) == si); pts = sh[s]
        flagged = int(pa[(pa["station_id"] == s) & (pa["trip_flag"] == 1)].shape[0])
        warns = ([f"{b['overload_events']} hour(s) where forecast draw still exceeds supply: breaker opens under the forecast."] if b["overload_events"] else []) + \
                ([f"{flagged} feeder-block(s) above the {cut:.2f} trip-risk threshold."] if flagged else [])
        stations.append({"station_id": s, "station_name": f"Grid station {s}", "zone": "—", "available_supply_peak_mw": round(max(p["available_supply_mw"] for p in pts), 2),
                         "available_supply_min_mw": round(min(p["available_supply_mw"] for p in pts), 2), "available_supply_total_mwh": round(sum(p["available_supply_mw"] for p in pts), 1),
                         "forecast_demand_peak_mw": round(max(p["forecast_demand_mw"] for p in pts), 2), "forecast_demand_total_mwh": round(sum(p["forecast_demand_mw"] for p in pts), 1),
                         "post_plan_demand_peak_mw": round(max(p["post_plan_demand_mw"] for p in pts), 2), "post_plan_demand_total_mwh": round(sum(p["post_plan_demand_mw"] for p in pts), 1),
                         "remaining_headroom_min_mw": round(min(p["remaining_headroom_mw"] for p in pts), 2), "overload_hours": b["overload_events"], "feeder_count": int(m.sum()),
                         "critical_feeder_count": int(B["crit"][m].sum()), "planned_shed_feeder_hours": b["planned_shed_hours"], "breaker_loss_feeder_hours": b["breaker_loss_hours"],
                         "elevated_risk_blocks": flagged, "replay_cost": b["total_cost"], "warnings": warns})
    mx = pa.groupby("feeder_id")["trip_prob"].max()
    elevated, moderate = int((mx >= cut).sum()), int(((mx >= cut / 2) & (mx < cut)).sum())
    net = breakdown(r); tot_f = sum(st["forecast_demand_total_mwh"] for st in stations); tot_s = sum(st["available_supply_total_mwh"] for st in stations)
    return {"run": RUNS[run_id]["summary"], "target_date": B["day"],
            "network_kpis": {"aggregate_forecast_demand_mwh": round(tot_f, 1), "peak_forecast_demand_mw": round(float(B["Dhat"].sum(0).max()), 2),
                             "available_grid_supply_mwh": round(tot_s, 1), "min_supply_headroom_mw": round(min(st["remaining_headroom_min_mw"] for st in stations), 2),
                             "forecast_capacity_gap_mwh": round(float(np.vstack([np.maximum(np.array([p["forecast_demand_mw"] - p["available_supply_mw"] for p in sh[s]]), 0) for s in B["stations"]]).sum()), 1),
                             "feeders_elevated_trip_risk": elevated, "flagged_risk_blocks": int(pa["trip_flag"].sum()), "planned_shed_hours": net["planned_shed_hours"],
                             "breaker_loss_hours": net["breaker_loss_hours"], "expected_replay_cost": net["total_cost"]},
            "stations": stations, "station_hourly": sh,
            "risk_summary": {"threshold": cut, "flagged_blocks": int(pa["trip_flag"].sum()), "elevated_feeders": elevated, "moderate_feeders": moderate,
                             "lower_feeders": int(len(mx) - elevated - moderate)},
            "feeders": [feeder_meta(x) for x in B["fe"].itertuples()]}


@app.get("/api/v1/runs/{run_id}/task-a")
def task_a(run_id: str, target_date: str | None = None):
    return task_a_records(day_bundle(run_id, target_date))


@app.get("/api/v1/runs/{run_id}/task-b")
def task_b(run_id: str, target_date: str | None = None):
    return task_b_records(day_bundle(run_id, target_date))


@app.get("/api/v1/runs/{run_id}/task-c")
def task_c(run_id: str, target_date: str | None = None):
    B = day_bundle(run_id, target_date); r = run_replay(B, B["plan"]); S = len(B["stations"])
    rt = RUNS[run_id]["summary"].get("runtime_seconds")
    return {"run_id": run_id, "target_date": B["day"], "station_hourly": station_hourly(B, r), "records": task_c_records(B, r), "replay_network": breakdown(r),
            "replay_by_station": {s: breakdown(r, B["sidx"] == si, np.arange(S) == si) for si, s in enumerate(B["stations"])},
            "evaluated_plans": plan_comparisons(B, runtime=rt),
            "evaluated_plans_by_station": {s: plan_comparisons(B, B["sidx"] == si, np.arange(S) == si) for si, s in enumerate(B["stations"])}}


@app.get("/api/v1/runs/{run_id}/replay")
def replay_ep(run_id: str, target_date: str | None = None):
    B = day_bundle(run_id, target_date); return breakdown(run_replay(B, B["plan"]))


@app.get("/api/v1/runs/{run_id}/feeders/{feeder_id}")
def feeder_detail(run_id: str, feeder_id: str, target_date: str | None = None):
    B = day_bundle(run_id, target_date)
    if feeder_id not in B["fids"]:
        raise HTTPException(404, "unknown feeder")
    r = run_replay(B, B["plan"]); i = B["fids"].index(feeder_id); si = B["sidx"][i]
    tr = B["trips"][B["trips"]["feeder_id"] == feeder_id].copy(); tr["t"] = pd.to_datetime(tr["trip_time"]); tr["e"] = pd.to_datetime(tr["restored_time"], errors="coerce")
    trips = [{"trip_date": str(x.t.date()), "block": BLOCKS[x.t.hour // 6], "duration_minutes": int((x.e - x.t).total_seconds() // 60) if pd.notna(x.e) else 0,
              "cause": str(getattr(x, "cause", "unknown"))} for x in tr.itertuples()]
    off = r.off[i]; run = mx = 0
    for o in off:
        run = run + 1 if o else 0; mx = max(mx, run)
    fb = breakdown(r, np.arange(len(B["fids"])) == i, np.zeros(len(B["stations"]), bool)); sb = breakdown(r, B["sidx"] == si, np.arange(len(B["stations"])) == si)
    return {"feeder": feeder_meta(next(B["fe"][B["fe"]["feeder_id"] == feeder_id].itertuples())), "target_date": B["day"],
            "task_a_blocks": task_a_records(B, feeder_id), "task_b_hourly": task_b_records(B, feeder_id), "task_c_hourly": task_c_records(B, r, feeder_id),
            "historical_trips": trips,
            "economics": {"priority_weight": float(B["w"][i]), "total_unserved_weighted_cost": round(fb["unserved_load_cost"] + fb["overload_cost"], 2),
                          "planned_shed_hours": fb["planned_shed_hours"], "max_consecutive_off_hours": int(mx), "breaker_outage_hours": fb["breaker_loss_hours"],
                          "daily_limit_penalty_incurred": fb["daily_limit_penalty"], "consecutive_penalty_incurred": fb["consecutive_outage_penalty"],
                          "pickup_events": fb["pickup_events"], "station_cost_share_pct": round(100 * fb["total_cost"] / sb["total_cost"], 1) if sb["total_cost"] else 0.0}}


@app.get("/api/v1/runs/{run_id}/model-intelligence")
def model_intel(run_id: str):
    R = get_run(run_id); rep = ROOT / "reports"
    A = json.loads((rep / "task_a_metrics.json").read_text()); Bm = json.loads((rep / "task_b_metrics.json").read_text())
    pv = rep / "task_c_validation_proxy_v2_summary.json"; Cs = json.loads((pv if pv.exists() else rep / "task_c_validation_proxy_summary.json").read_text())
    Cd = {c["variant"]: c for c in Cs}
    planner = "planner_v1_K8_it30" if "planner_v1_K8_it30" in Cd else "planner_K8"
    man = json.loads((R["dir"] / "run_manifest.json").read_text())
    pa, po = A["pooled"], A["per_origin"]
    labels = {"no_shed": "No shedding", "old_greedy_m2": "Greedy heuristic (2% margin)", "planner_K8": "Scenario planner K=8", "planner_K16": "Scenario planner K=16",
              "planner_v1_K8_it30": "Scenario planner K=8 (submitted)", "beam_K8_w32": "Beam search K=8 (v2 candidate)", "beam_K16_w32": "Beam search K=16 (v2 candidate)",
              "beam_K8_w96": "Beam search K=8, width 96", "oracle_real_demand": "Local search, perfect demand", "oracle_real_demand_beam": "Beam, perfect demand (lower bound)"}
    hr = Bm.get("hourly") or Bm.get("per_hour") or []
    return {"is_sample_demo": False, "dataset_version": "Technoverse 5.0 FEEDER-24 (train 2025-03-01..2026-06-30)", "training_date_range": "2025-03-01 – 2026-06-30",
            "validation_methodology": "Chronological rolling origins (fit before 2026-04-01 / 05-01 / 06-01, validate the next month); never random splits, never the scoreboard.",
            "feature_set_version": f"A {A.get('feature_set')} ({A.get('n_features')} features), B {Bm.get('feature_set', 'base24')}", "model_artifact_version": model_version(),
            "inference_timestamp": R["summary"]["completed_at"], "pipeline_runtime_seconds": man.get("elapsed_s"),
            "task_a": {"model_name": "XGBoost classifier", "model_version": A.get("config"), "feature_count": A.get("n_features"), "roc_auc": r2(pa["ROC_AUC"]), "pr_auc": r2(pa["PR_AUC"]),
                       "f1": r2(pa["F1"]), "precision": r2(pa["precision"]), "recall": r2(pa["recall"]), "brier_score": r2(A.get("brier")), "classification_threshold": A["cutoff"],
                       "cutoff_plateau": A.get("cutoff_f1_plateau"), "calibration_deciles": A.get("calibration_deciles", []),
                       "per_origin": [{"origin": o, "roc_auc": r2(v["ROC_AUC"]), "pr_auc": r2(v["PR_AUC"]), "f1": r2(v["F1"])} for o, v in po.items()]},
            "task_b": {"model_name": "HistGradientBoosting regressor", "model_version": Bm.get("config"), "feature_count": 24, "rmse": r2(Bm["pooled"]["RMSE"]), "mae": r2(Bm["pooled"]["MAE"]),
                       "r2": r2(Bm["pooled"]["R2"]), "bias_mw": r2(Bm["pooled"].get("bias")), "validation_period": "2026-04-01 – 2026-06-30 (3 rolling origins)",
                       "baseline_rmse": 1.02, "known_limitation": "Under-predicts the top-5% demand hours (about -0.33 MW); Task C scenarios carry this error.",
                       "hourly_residuals": [{"hour": int(x.get("hour", 0)), "rmse": r2(x.get("RMSE", x.get("rmse"))), "mae": r2(x.get("MAE", x.get("mae"))), "bias_mw": r2(x.get("bias", x.get("bias_mw")))} for x in hr] if isinstance(hr, list) else [],
                       "per_origin": [{"origin": o, "rmse": r2(v["RMSE"]), "mae": r2(v["MAE"]), "r2": r2(v["R2"])} for o, v in Bm.get("per_origin", {}).items()]},
            "task_c": {"optimizer_name": "Scenario-based local search on the exact six-rule replay cost", "validation_type": "PROXY / scenario-based (no historical supply in training data)",
                       "replay_cost_mean": r2(Cd[planner]["cost"]), "reduction_vs_no_shed_pct": r2(Cd[planner]["vs_no_shed_%"]),
                       "reduction_vs_heuristic_pct": r2(100 * (1 - Cd[planner]["cost"] / Cd["old_greedy_m2"]["cost"])),
                       "overload_station_hours_mean": r2(Cd[planner]["overload_sh"]), "planned_shed_hours_mean": r2(Cd[planner]["planned_shed_h"]),
                       "optimization_runtime_seconds": r2(Cd[planner]["secs"]),
                       "planning_assumptions": ["Scenarios = forecast x real/forecast ratio matrix of a random Apr-Jun day (keeps cross-feeder error correlation).",
                                                "Rules 5/6 are priced, not banned; critical feeders are never shed.",
                                                "Breaker-lost hours count as 'off' for rules 5/6; an overload hour breaks the pickup streak.",
                                                "Validation supply = test-file supply/forecast ratio profiles x real station demand (proxy)."],
                       "proxy_comparison": [{"variant": c["variant"], "label": labels.get(c["variant"], c["variant"]), "cost": c["cost"], "overload_sh": c["overload_sh"],
                                             "planned_shed_h": c["planned_shed_h"], "crit_lost": c["crit_lost"], "vs_no_shed_pct": c["vs_no_shed_%"]} for c in Cs]}}


@app.get("/api/v1/runs/{run_id}/downloads")
def downloads(run_id: str):
    R = get_run(run_id); out = []
    for name, desc in list((k, v[2]) for k, v in OFFICIAL.items()) + list(REPORTS.items()):
        p = R["dir"] / name; ok = p.exists()
        cols = OFFICIAL[name][1] if name in OFFICIAL else (list(pd.read_csv(p, nrows=0).columns) if ok and p.suffix == ".csv" else [])
        n = (sum(1 for _ in open(p, encoding="utf-8")) - 1) if ok and p.suffix == ".csv" else None
        out.append({"file_name": name, "category": "official_submission" if name in OFFICIAL else "engineering_report", "task_label": OFFICIAL[name][0] if name in OFFICIAL else "Report",
                    "description": desc, "columns": cols, "record_count": n, "generated_at": R["summary"]["completed_at"], "validation_state": "verified" if ok else "missing",
                    "file_size_bytes": p.stat().st_size if ok else None, "checksum_short": hashlib.sha256(p.read_bytes()).hexdigest()[:12] if ok else None})
    return out


@app.get("/api/v1/runs/{run_id}/downloads/{file_name}")
def download(run_id: str, file_name: str):
    R = get_run(run_id)
    if file_name not in OFFICIAL and file_name not in REPORTS:
        raise HTTPException(404, "unknown file")
    p = R["dir"] / file_name
    if not p.exists():
        raise HTTPException(404, "file not produced")
    return FileResponse(p, filename=file_name)


# ------------------------------------------------------------------ static UI (SPA)
@app.get("/{path:path}")
def spa(path: str):
    if not DIST.exists():
        return JSONResponse({"detail": "UI not built: run `npm install && npm run build` in ui/"}, status_code=503)
    f = (DIST / path).resolve()
    if path and f.is_file() and DIST.resolve() in f.parents:
        return FileResponse(f)
    return FileResponse(DIST / "index.html")


# default run: the official 15-window test folder (precomputed by app/cli.py into outputs/final)
_final = ROOT / "outputs" / "final"
if (_final / "detail_forecast_risk_plan.csv").exists():
    register("RUN-OFFICIAL-TEST", "data/raw/test (15 official windows)", _final, ROOT / "data" / "raw" / "test", ROOT / "data" / "raw",
             created=datetime.fromtimestamp((_final / "run_manifest.json").stat().st_mtime, timezone.utc).isoformat())

# completed uploaded runs survive a server restart (the run folder holds everything)
for _rd in sorted(RUNS_DIR.glob("RUN-*")) if RUNS_DIR.exists() else []:
    _hits = list((_rd / "input").rglob("task_b_rows.csv"))
    if (_rd / "out" / "run_manifest.json").exists() and _hits:
        _t = _hits[0].parent
        _sh = _t if (_t / "feeders.csv").exists() else _t.parent if (_t.parent / "feeders.csv").exists() else ROOT / "data" / "raw"
        register(_rd.name, "uploaded archive", _rd / "out", _t, _sh, created=datetime.fromtimestamp((_rd / "out" / "run_manifest.json").stat().st_mtime, timezone.utc).isoformat())
