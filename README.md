# FEEDER-24 (Technoverse 5.0 ML)
Trip risk (A), demand forecast (B) and an exact-replay-optimised shedding plan (C) for 40 feeders / 5 stations.
## Run (from this folder)
```powershell
..\.venv\Scripts\python.exe app\cli.py --test data\raw\test --out outputs\final        # 3 submissions + diagnostics, ~45 s
..\.venv\Scripts\python.exe app\run_mvp.py --out outputs\mvp --station GS2 --day 2026-07-16   # + HTML report
..\.venv\Scripts\python.exe -m streamlit run app\streamlit_app.py                          # web page
..\.venv\Scripts\python.exe -m pytest tests -q                                             # 28 tests
```
Any folder laid out like `data/test` works (`--test <folder>`, `--shared <folder with feeders.csv, calendar.csv>`); it is validated first and every window is processed independently. Outputs: `submission_a/b/c.csv`, `data_quality_report.json`, `run_manifest.json`, `task_c_cost_breakdown.csv`, `task_c_station_hour_report.csv`, `detail_forecast_risk_plan.csv`.
Retrain: see docs/ARCHITECTURE.md. Documents: MODEL_CARD.md, docs/*, `requirements.lock`. Original prototype kept in `baseline_v0/`.
