"""FEEDER-24 control-room app (Streamlit). Same pipeline as app/run_mvp.py: loads models/*.pkl, no retraining.

Run from the Tecnoverse_Final folder:
    ..\\.venv\\Scripts\\python.exe -m streamlit run app\\streamlit_app.py
"""
import sys
from pathlib import Path

import pandas as pd
import streamlit as st

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
from feeder24.inference import run_pipeline, InputError  # noqa: E402

st.set_page_config(page_title="FEEDER-24 control room", layout="wide")
st.title("FEEDER-24 - next-day forecast, trip risk and shedding plan")

with st.sidebar:
    st.header("1. Input folder")
    test_dir = st.text_input("Folder laid out like data/test", str(ROOT / "data" / "raw" / "test"))
    shared_dir = st.text_input("Folder with feeders.csv and calendar.csv", str(ROOT / "data" / "raw"))
    run_clicked = st.button("Run models", type="primary")

if run_clicked:
    logs = []
    with st.spinner("Cleaning history and running the three models..."):
        out_dir = ROOT / "outputs" / "app_run"
        try:
            sub_a, sub_b, sub_c, detail, _ = run_pipeline(test_dir, shared_dir, ROOT / "models", out_dir, log=logs.append)
        except InputError as e:
            st.error(f"Input folder rejected: {e}"); st.stop()
    st.session_state.update(sub_a=sub_a, sub_b=sub_b, sub_c=sub_c, detail=detail, logs=logs)

if "detail" not in st.session_state:
    st.info("Choose the input folder in the sidebar and press **Run models**.")
    st.stop()

detail = st.session_state["detail"].copy()
detail["day"] = detail["date_d"].astype(str).str[:10]
with st.expander("Run log", expanded=False):
    st.text("\n".join(st.session_state["logs"]))

c1, c2 = st.columns(2)
station = c1.selectbox("Grid station", sorted(detail["grid_station"].unique()))
day = c2.selectbox("Target day", sorted(detail["day"].unique()))
d = detail[(detail["grid_station"] == station) & (detail["day"] == day)].copy()
d["served"] = d["pred"] * (1 - d["shed"]) * d["pickup_mult"]   # pickup surge included

hourly = d.groupby("hour").agg(forecast_MW=("pred", "sum"), served_after_plan_MW=("served", "sum"),
                               available_MW=("available_mw", "first"), feeders_off=("shed", "sum"))
m1, m2, m3, m4 = st.columns(4)
m1.metric("Peak forecast (MW)", f"{hourly['forecast_MW'].max():.2f}")
m2.metric("Lowest supply (MW)", f"{hourly['available_MW'].min():.2f}")
m3.metric("Hours with shedding", int((hourly["feeders_off"] > 0).sum()))
m4.metric("Feeder-hours shed", int(hourly["feeders_off"].sum()))

over = hourly[hourly["served_after_plan_MW"] > hourly["available_MW"] + 1e-9]
if len(over):
    st.warning(f"Residual overload under the forecast in {len(over)} hour(s): {list(over.index)} - the station breaker would open (see task_c_station_hour_report.csv).")
else:
    st.success("No station overload under the forecast (pickup included).")
st.subheader("Demand forecast vs available supply")
st.line_chart(hourly[["forecast_MW", "served_after_plan_MW", "available_MW"]])

st.subheader("Shedding plan (OFF = switch off for that hour)")
plan = d.pivot_table(index="feeder_id", columns="hour", values="shed", aggfunc="max").fillna(0).astype(int)
st.dataframe(plan.replace({1: "OFF", 0: ""}), width="stretch")

st.subheader("Trip risk per 6-hour block")
risk = d.groupby(["feeder_id", "block"])["trip_prob"].first().unstack("block")
risk.columns = ["00-06", "06-12", "12-18", "18-24"][: len(risk.columns)]
st.dataframe(risk.style.format("{:.1%}").background_gradient(cmap="Reds", vmin=0, vmax=0.5), width="stretch")

st.subheader("Forecast demand per feeder and hour (MW)")
st.dataframe(d.pivot_table(index="feeder_id", columns="hour", values="pred").round(2), width="stretch")

st.subheader("Download submissions (all windows)")
b1, b2, b3 = st.columns(3)
b1.download_button("submission_a.csv", st.session_state["sub_a"].to_csv(index=False), "submission_a.csv", "text/csv")
b2.download_button("submission_b.csv", st.session_state["sub_b"].to_csv(index=False), "submission_b.csv", "text/csv")
b3.download_button("submission_c.csv", st.session_state["sub_c"].to_csv(index=False), "submission_c.csv", "text/csv")

