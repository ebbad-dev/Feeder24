# MODEL CARD: FEEDER-24 (Technoverse 5.0)
*Generated from `reports/*.json` and `outputs/final/run_manifest.json`. Validation numbers are chronological; Task C numbers are PROXY validation (see limitations).*

## Data and preparation
- Training: 2025-03-01 to 2026-06-30, 40 feeders / 5 stations; 459,432 feeder-hours after commissioning dates. Test: 15 windows (7 history days + 1 target day).
- Meter `ts` is UTC, shifted +5 h to PKT (daily peak then falls at 20:00). Duplicate meter rows removed (2,273 train / 495 test).
- kW meters: 7 feeders (F04, F05, F13, F15, F24, F26, F33) report in kW during one continuous period each; every reading inside is divided by 1000 (38,514 readings).
- Shedding entries that cross midnight (1,078 train / 302 test) get +1 day on the end time. F40 is only generated from its commissioning date.
- Hour classes (never turning missing into zero): clean 384,447; fully off 28,092; partly off 21,193; first hour back 16,735; missing reading 4,742; zero while logged on 4,223.
- Task B target = demand on **clean** hours only (fully on, not the first hour after an outage, reading > 0). Censored hours are not fabricated.
- Leakage control: `complaints_24h` in training is per block and includes the block itself (AUC 0.884 same block vs 0.623 next block); test is a 00:00 snapshot. Training uses the previous day's 18-24 block value (lineage verified: the block value is the 24 h count ending at block end, so previous-day block 3 = the 00:00 snapshot). `days_since_trip` is capped to the 7-day window (sentinel 8 + `trip_in_7d` flag) in training AND inference (v1 looked back up to 128 days in training only). Shed and trip minutes are combined as an interval union (v1 added overlaps). All features use only the 7 days before the target day (tests/test_pipeline.py injects target-day rows and proves outputs are unchanged).

## Validation design
Three rolling origins (fit on data before 2026-04-01 / 05-01 / 06-01, validate the following month). Never random splits; never the scoreboard.

## Task A: trip risk
- Model: XGBoost (400 trees, depth 4, lr 0.05, subsample 0.8), 27 features, config `task_a_xgb`. Compared: HGB, XGB, HGB+XGB blend (blend tied XGB: AUC 0.7931 vs 0.7928), ExtraTrees, RandomForest; extra voltage/volatility/network features added nothing and were dropped.
- Pooled out-of-sample: ROC-AUC **0.7919**, PR-AUC 0.3373, F1 **0.3517**, precision 0.3719, recall 0.3337, Brier 0.0565. Per origin ROC-AUC: 2026-04-01: 0.7419, 2026-05-01: 0.7961, 2026-06-01: 0.7959.
- **Cut-off 0.22** chosen on pooled out-of-sample predictions and frozen before any submission (F1 within 0.005 of best for cut-offs 0.18-0.23). Probabilities are well calibrated by decile (see `reports/task_a_metrics.json`).

## Task B: demand forecast
- Model: HistGradientBoosting (lr 0.08, 500 iter, 63 leaves), 24 features (same-hour 7-day median/mean, previous day, weekly level and shape, hourly forecast weather, calendar, feeder facts); predictions clipped at 0.
- Pooled out-of-sample on clean hours: RMSE **0.4777 MW**, MAE 0.2845, R2 0.9331, bias 0.0391 MW. Per origin RMSE: 2026-04-01: 0.4085, 2026-05-01: 0.4740, 2026-06-01: 0.5485. Baseline (7-day same-hour median) RMSE 1.02.
- Tested without material gain (within +-1%): multi-day lags, relative-scale target, XGBoost. **Known weakness: under-prediction of the top-5% demand hours (bias -0.3356 MW)**; the Task C scenario library contains this bias.

## Task C: shedding plan
- Exact six-rule replay simulator (`optimization/replay.py`, 15 hand-calculated tests). Interpretations: breaker-lost hours count as "off" for rules 5/6; an overload hour breaks the pickup streak.
- Planner (v2): per station, **beam search over hours** (width 32; action = any subset of non-critical feeders; the exact expected replay cost over 16 demand scenarios accrues hour by hour, so partial plans are ranked exactly), followed by local-search polish. Scenarios = forecast x real/forecast ratio matrices of a random Apr-Jun day (91 days, out-of-sample Task B errors, preserving cross-feeder correlation). Rules 5/6 are priced, never banned; critical feeders are never shed. Station decomposition is exact (tested). Task C is an optimisation policy on top of the Task B forecast, not a separately trained model.
- Simulator verification: an independent slow reference implementation written from the rule text matches `replay()` on 300 random multi-station instances under both rule-5/6 interpretations; beam + local search reaches the **exhaustive optimum** on all enumerated tiny instances (v1 local search: 46% mean gap).
- **Proxy / scenario-based validation** (30 held-out June days x 3 supply profiles = 90 cases; real demand = observed clean load; supply = test-file supply/forecast ratio profile x real station demand; NOT a historical replay): mean cost per day: no shed 17875; old greedy (2% margin) 4209; v1 planner 2198; **v2 beam planner (submitted) 1586** (91.1% below no-shed, 28% below v1); K=8 variant 1754 (K=8, faster, previous submission); perfect-demand beam lower bound 595. Overload station-hours per day: 69.8 / 13.47 / 2.99 / 2.49.

## Size and run time
Models: task_a_model.pkl 0.648 MB, task_b_model.pkl 3.639 MB, task_c_residual_library.npy 0.35 MB. Full 15-window pipeline (validation, cleaning, A, B, optimiser, replay report, CSVs): **129.61 s** (Python 3.14.6, scikit-learn 1.9.1, 8 logical cores). Training: A ~3 s per fit, B ~25 s per fit.

## Limitations
Historical supply and the true demand of shed hours are not in the training files, so Task C validation is a labelled proxy, not a historical replay score. Task B forecast error and the peak-hour bias remain the main driver of Task C cost (perfect-demand bound 595 vs 1586). Target-day weather in test is a forecast (about 2x the hourly noise of observed weather) while training used observed weather; noise-augmented training was tested for Task B and gave no gain. Trip prevalence is seasonal (3.4%-9.8% by month); the test covers Jul-Oct. The v2 data fixes cannot show a validation gain because historical validation used the same uncapped features; their benefit is train/test consistency. The runtime exceeds the PRD's 10 s objective because the optimiser evaluates scenario plans. Task A F1 is modest (~0.35) because trips are rare (5.3%) and weakly predictable; ROC-AUC is the stronger metric.
