# MODEL CARD: FEEDER-24 (Technoverse 5.0)
*Generated from `reports/*.json` and `outputs/final/run_manifest.json`. Validation numbers are chronological; Task C numbers are PROXY validation (see limitations).*

## Data and preparation
- Training: 2025-03-01 to 2026-06-30, 40 feeders / 5 stations; 459,432 feeder-hours after commissioning dates. Test: 15 windows (7 history days + 1 target day).
- Meter `ts` is UTC, shifted +5 h to PKT (daily peak then falls at 20:00). Duplicate meter rows removed (2,273 train / 495 test).
- kW meters: 7 feeders (F04, F05, F13, F15, F24, F26, F33) report in kW during one continuous period each; every reading inside is divided by 1000 (38,514 readings).
- Shedding entries that cross midnight (1,078 train / 302 test) get +1 day on the end time. F40 is only generated from its commissioning date.
- Hour classes (never turning missing into zero): clean 384,417; fully off 28,162; partly off 21,123; first hour back 16,766; missing reading 4,742; zero while logged on 4,222.
- Task B target = demand on **clean** hours only (fully on, not the first hour after an outage, reading > 0). Censored hours are not fabricated.
- Leakage control: `complaints_24h` in training is per block and includes the block itself (AUC 0.884 same block vs 0.623 next block); test is a 00:00 snapshot. Training uses the previous day's 18-24 block value. All features use only the 7 days before the target day (tests/test_pipeline.py injects target-day rows and proves outputs are unchanged).

## Validation design
Three rolling origins (fit on data before 2026-04-01 / 05-01 / 06-01, validate the following month). Never random splits; never the scoreboard.

## Task A: trip risk
- Model: XGBoost (400 trees, depth 4, lr 0.05, subsample 0.8), 27 features, config `task_a_xgb`. Compared: HGB, XGB, HGB+XGB blend (blend tied XGB: AUC 0.7931 vs 0.7928), ExtraTrees, RandomForest; extra voltage/volatility/network features added nothing and were dropped.
- Pooled out-of-sample: ROC-AUC **0.7928**, PR-AUC 0.3392, F1 **0.3539**, precision 0.3709, recall 0.3385, Brier 0.0564. Per origin ROC-AUC: 2026-04-01: 0.7391, 2026-05-01: 0.7957, 2026-06-01: 0.8002.
- **Cut-off 0.22** chosen on pooled out-of-sample predictions and frozen before any submission (F1 within 0.005 of best for cut-offs 0.21-0.27). Probabilities are well calibrated by decile (see `reports/task_a_metrics.json`).

## Task B: demand forecast
- Model: HistGradientBoosting (lr 0.08, 500 iter, 63 leaves), 24 features (same-hour 7-day median/mean, previous day, weekly level and shape, hourly forecast weather, calendar, feeder facts); predictions clipped at 0.
- Pooled out-of-sample on clean hours: RMSE **0.4778 MW**, MAE 0.2853, R2 0.933, bias 0.0442 MW. Per origin RMSE: 2026-04-01: 0.4067, 2026-05-01: 0.4739, 2026-06-01: 0.5505. Baseline (7-day same-hour median) RMSE 1.02.
- Tested without material gain (within +-1%): multi-day lags, relative-scale target, XGBoost. **Known weakness: under-prediction of the top-5% demand hours (bias -0.3333 MW)**; the Task C scenario library contains this bias.

## Task C: shedding plan
- Exact six-rule replay simulator (`optimization/replay.py`, 15 hand-calculated tests). Interpretations: breaker-lost hours count as "off" for rules 5/6; an overload hour breaks the pickup streak.
- Planner: per-station local search minimising the **mean exact replay cost over 8 demand scenarios** (forecast x real/forecast ratio matrices of a random Apr-Jun day, 91 days, preserving cross-feeder error correlation). Rules 5/6 are priced, never banned; critical feeders are never shed. Replaces the single 2% margin. Safety margin = scenario-based, not a constant.
- **Proxy validation** (30 held-out June days; real demand = observed clean load, supply = test-file supply/forecast ratio profile x real station demand): mean cost per day: no shed 18018; old greedy (2% margin) 4446; **new planner 2254** (87.5% below no-shed, 49% below the old plan); perfect-demand oracle 1547. Overload station-hours per day: 70.03 / 13.4 / 2.47 / 2.17.

## Size and run time
Models: task_a_model.pkl 0.645 MB, task_b_model.pkl 3.639 MB, task_c_residual_library.npy 0.35 MB. Full 15-window pipeline (validation, cleaning, A, B, optimiser, replay report, CSVs): **44.38 s** (Python 3.14.6, scikit-learn 1.9.1, 8 logical cores). Training: A ~3 s per fit, B ~25 s per fit.

## Limitations
Historical supply and the true demand of shed hours are not in the training files, so Task C validation is a labelled proxy, not a historical replay score. Task B forecast error and the peak-hour bias remain the main driver of Task C cost (oracle 1,547 vs 2,254). The runtime exceeds the PRD's 10 s objective because the optimiser evaluates scenario plans. Task A F1 is modest (~0.35) because trips are rare (5.3%) and weakly predictable; ROC-AUC is the stronger metric.
