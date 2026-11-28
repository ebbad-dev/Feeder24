"""FEEDER-24 MVP (command-line). Runs the trained models on any folder laid out like data/test.

Usage (from the Tecnoverse_Final folder):
    ..\\.venv\\Scripts\\python.exe app\\run_mvp.py --test data\\raw\\test --out outputs
    ..\\.venv\\Scripts\\python.exe app\\run_mvp.py --test <new_folder> --station GS2 --day 2026-07-16 --out outputs

Writes to --out: submission_a.csv, submission_b.csv, submission_c.csv, detail_forecast_risk_plan.csv and
report_<station>_<day>.html (forecast, trip risk and shedding plan an engineer can read).
"""
import argparse, base64, io, sys
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
from feeder24.inference import run_pipeline  # noqa: E402


def fig_to_html(fig):
    buf = io.BytesIO(); fig.savefig(buf, format="png", dpi=110, bbox_inches="tight"); plt.close(fig)
    return f'<img src="data:image/png;base64,{base64.b64encode(buf.getvalue()).decode()}" style="max-width:100%">'


def station_day_report(detail, station, day, out_path):
    d = detail[(detail["grid_station"] == station) & (detail["date_d"].astype(str).str[:10] == day)].copy()
    if d.empty:
        raise SystemExit(f"No rows for station {station} on {day}. Available days: {sorted(detail['date_d'].astype(str).str[:10].unique())}")
    d["served"] = d["pred"] * (1 - d["shed"]) * d["pickup_mult"]      # includes pickup surge of returning feeders (replay-derived)
    hourly = d.groupby("hour").agg(forecast=("pred", "sum"), served=("served", "sum"), available=("available_mw", "first"),
                                   feeders_shed=("shed", "sum"))
    fig, ax = plt.subplots(figsize=(10, 4))
    ax.plot(hourly.index, hourly["forecast"], "o-", label="forecast demand (all feeders)")
    ax.plot(hourly.index, hourly["served"], "s-", label="load after plan incl. pickup")
    ax.step(hourly.index, hourly["available"], where="mid", color="k", lw=2, label="available supply")
    ax.set_xlabel("hour (PKT)"); ax.set_ylabel("MW"); ax.set_title(f"{station} on {day}: demand vs supply"); ax.legend(); ax.grid(alpha=.3)
    chart = fig_to_html(fig)
    plan = d.pivot_table(index="feeder_id", columns="hour", values="shed", aggfunc="max").fillna(0).astype(int)
    plan_html = plan.replace({1: "OFF", 0: ""}).to_html(classes="plan")
    risk = d.groupby(["feeder_id", "block"])["trip_prob"].first().unstack("block").rename(columns={0: "00-06", 1: "06-12", 2: "12-18", 3: "18-24"})
    risk_html = risk.style.format("{:.1%}").background_gradient(cmap="Reds", vmin=0, vmax=0.5).to_html()
    fc = d.pivot_table(index="feeder_id", columns="hour", values="pred").round(2).to_html()
    html = f"""<!doctype html><html><head><meta charset="utf-8"><title>FEEDER-24 {station} {day}</title>
<style>body{{font-family:Segoe UI,Arial;margin:20px;color:#222}} table{{border-collapse:collapse;font-size:12px}}
td,th{{border:1px solid #ccc;padding:3px 6px;text-align:center}} .plan td{{color:#b00;font-weight:bold}} h2{{color:#0b3d91}}</style></head><body>
<h1>FEEDER-24 control-room report: {station}, {day}</h1>
<p>Hours with shedding: {int((hourly['feeders_shed'] > 0).sum())} of 24 · feeder-hours shed: {int(hourly['feeders_shed'].sum())} ·
peak forecast {hourly['forecast'].max():.2f} MW · minimum supply {hourly['available'].min():.2f} MW</p>
<h2>1. Demand forecast vs supply</h2>{chart}
<h2>2. Shedding plan (OFF = switch the feeder off for that hour)</h2>{plan_html}
<h2>3. Trip risk per 6-hour block (probability of at least one unplanned trip)</h2>{risk_html}
<h2>4. Forecast demand per feeder and hour (MW)</h2>{fc}
</body></html>"""
    out_path.write_text(html, encoding="utf-8")


def main():
    ap = argparse.ArgumentParser(description="FEEDER-24 MVP")
    ap.add_argument("--test", default=str(ROOT / "data" / "raw" / "test"), help="folder laid out like data/test")
    ap.add_argument("--shared", default=str(ROOT / "data" / "raw"), help="folder with feeders.csv and calendar.csv")
    ap.add_argument("--models", default=str(ROOT / "models"))
    ap.add_argument("--out", default=str(ROOT / "outputs"))
    ap.add_argument("--station", default=None, help="grid station for the report, e.g. GS1")
    ap.add_argument("--day", default=None, help="target day for the report, YYYY-MM-DD")
    a = ap.parse_args()
    sub_a, sub_b, sub_c, detail, _ = run_pipeline(a.test, a.shared, a.models, a.out)
    station = a.station or sorted(detail["grid_station"].unique())[0]
    day = a.day or sorted(detail["date_d"].astype(str).str[:10].unique())[0]
    out_html = Path(a.out) / f"report_{station}_{day}.html"
    station_day_report(detail, station, day, out_html)
    print(f"report written: {out_html}")
    print(f"submissions written to {a.out}: submission_a.csv ({len(sub_a)} rows), submission_b.csv ({len(sub_b)}), submission_c.csv ({len(sub_c)})")


if __name__ == "__main__":
    main()
