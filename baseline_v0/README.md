# FEEDER-24: Technoverse 5.0 (Machine Learning)

Next-day **demand forecast** (Task B), **trip risk** (Task A) and **shedding plan** (Task C) for 40 feeders on 5 grid stations.

| Path | What it is |
|---|---|
| `data/raw/` | organisers' files, never edited |
| `notebooks/main.ipynb` | full development: audit, cleaning, leakage checks, validation, model comparison, training |
| `models/` | `task_a_model.pkl`, `task_b_model.pkl`, `task_c_config.pkl` (written by the notebook) |
| `src/feeder24.py` | inference pipeline: the same functions as the notebook, applied to any folder laid out like `data/test` |
| `app/run_mvp.py` | **MVP (command line)**: writes the 3 submission CSVs plus an HTML report for a chosen station and day |
| `app/streamlit_app.py` | **MVP (web page)**: choose a folder, run, view forecast / risk / plan, download CSVs |
| `submissions/` | submission files from the notebook |
| `reports/` | data audit, experiment logs, Task C validation |
| `MODEL_CARD.md` | data preparation, validation, results, cut-off, safety margin, size and run time |

## Run the MVP (from this folder)
```powershell
# command line: CSVs + HTML report (about 5 s)
..\.venv\Scripts\python.exe app\run_mvp.py --test data\raw\test --out outputs --station GS2 --day 2026-07-16
# web page
..\.venv\Scripts\python.exe -m streamlit run app\streamlit_app.py
```
For a new folder, pass `--test <folder>`. It must have the same files and columns as `data/test`. The models are loaded from `models/`, with no retraining and no edits.

## Reproduce the models
Open `notebooks/main.ipynb` with the project `.venv` kernel and **Restart & Run All**. All random seeds are 42.
