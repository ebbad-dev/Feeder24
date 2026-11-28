# FEEDER-24 (Technoverse 5.0 ML)
Trip risk (A), demand forecast (B) and an exact-replay-optimised shedding plan (C) for 40 feeders / 5 stations.
## MVP console (React UI + FastAPI, real models)
Double-click `run_ui.bat` (or run `..\.venv\Scripts\python.exe -m uvicorn app.api:app --port 8000`) and open http://localhost:8000/workspace.
First launch builds the UI (`ui/`, needs Node 18+). The default run shows the official 15 test windows (`outputs/final`); **Data & Runs -> upload a .zip**
of any folder laid out like `data/test` to run the full pipeline on new data (~45 s). Every number on screen comes from `run_pipeline` and the exact
replay simulator (`app/api.py`); nothing is sample/demo data. The UI source came from `feeder24.zip` (AI Studio) and is wired to the live API.

## Run (from this folder)
```powershell
..\.venv\Scripts\python.exe app\cli.py --test data\raw\test --out outputs\final        # 3 submissions + diagnostics, ~45 s
..\.venv\Scripts\python.exe app\run_mvp.py --out outputs\mvp --station GS2 --day 2026-07-16   # + HTML report
..\.venv\Scripts\python.exe -m streamlit run app\streamlit_app.py                          # web page
..\.venv\Scripts\python.exe -m pytest tests -q                                             # 28 tests
```
Any folder laid out like `data/test` works (`--test <folder>`, `--shared <folder with feeders.csv, calendar.csv>`); it is validated first and every window is processed independently. Outputs: `submission_a/b/c.csv`, `data_quality_report.json`, `run_manifest.json`, `task_c_cost_breakdown.csv`, `task_c_station_hour_report.csv`, `detail_forecast_risk_plan.csv`.
Retrain: see docs/ARCHITECTURE.md. Documents: MODEL_CARD.md, docs/*, `requirements.lock`. Original prototype kept in `baseline_v0/`.
