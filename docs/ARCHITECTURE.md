# Architecture
```
app/cli.py | app/run_mvp.py | app/streamlit_app.py   -> all call feeder24.inference.run_pipeline (identical outputs, verified byte-for-byte)
src/feeder24/
  core.py                 legacy loaders/parsers + feature builders (A: 27 features, B: 24) + old greedy planner (kept as baseline)
  data.py                 canonical cleaning: kW detection, dedupe, dense feeder-hour history with outage state, hour classes
  features.py             build_a / build_b: ONE feature path for training and inference; candidate extensions (tested, not adopted)
  models.py               config-driven TaskModel (imputer+one-hot -> HGB/XGB/ExtraTrees, optional blend / relative target)
  inference.py            validate_input_folder -> per-window cleaning -> A/B -> optimise -> replay -> CSVs + diagnostics + manifest
  optimization/replay.py  authoritative six-rule simulator        optimization/planner.py  scenario-based exact-cost local search
  training/               prepare, train_a, train_b, rolling_forecasts_b, build_task_c, validate_c, experiments, make_model_card
configs/ task_a*.json task_b.json     models/ task_a_model.pkl task_b_model.pkl task_c_config.json task_c_residual_library.npy
tests/  test_replay.py (15)  test_planner.py (3)  test_pipeline.py (10: integration, determinism, leakage, window independence, malformed input)
```
Reproduce: `python -m feeder24.training.prepare` -> `train_a task_a_xgb` -> `train_b task_b` -> `build_task_c <rolling> 8 30` -> `python app/cli.py`. Seeds fixed (42). Model files are trusted build artifacts; never load uploaded pickles.
