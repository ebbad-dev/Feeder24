# MODEL CARD: FEEDER-24 (Technoverse 5.0, Machine Learning)

## Data preparation (each fix backed by a measurement in `notebooks/main.ipynb`)
- **Time zones:** meter `ts` is UTC and was shifted +5 h to PKT. Check: the average daily peak lands at 20:00 PKT (15:00 without the shift).
- **kW meters:** 7 feeders (F04, F05, F13, F15, F24, F26, F33) reported in **kW** from 2025-03-01 until a single switch date (Aug 2025 to Jan 2026). The big-to-normal ratio was 979–1163 (≈ 1000). Every reading inside each kW period was divided by 1000, including 47 partial-hour readings that a "> 100" threshold would have missed. The max load fell from 11,123 to 13.1 MW. Test history has no kW periods; the MVP still applies a date-free kW check.
- **Duplicates:** 2,273 exact duplicate meter rows (train) and 495 (test) were dropped.
- **Shedding log:** 1,078 hand-typed entries (302 in test) cross midnight (end ≤ start), so 1 day was added to the end. All shedding then lasts 1–2 h. This explained 1,327 zero-load hours that otherwise looked unexplained.
- **F40** was commissioned on 2026-02-01, so hours before that were excluded rather than treated as missing.
- **Demand ≠ meter:** a full outage reads 0 in 98.9% of hours, and partly-off hours read 72% of normal. The **demand target** uses only "clean" hours: fully on, not the first hour after an outage, reading > 0. That gives 384k hours (83.9%). We measured pick-up of 1.117 (k=1) and 1.235 (k=2), which matches the rules' 1 + 0.12k.
- **Leakage in `complaints_24h`:** training values are per block and include that block itself (ROC-AUC 0.884 for the same block, 0.623 for the next). Test is a 00:00 snapshot. Training uses the **previous day's 18–24 block value** (the 24 h ending at 00:00, the same definition as test): honest ROC-AUC 0.622.

## Validation
A **time-based split** mirrors the test (7 days of history, then a target day, in the future): models train on data before 2026-05-01 and are validated on May–June 2026. Model comparisons are **paired by week** (10 weeks). A more complex model must win at least 7 of 10 weeks on **every** scored metric, and ties go to the simpler or faster model. Nothing was tuned on the scoreboard.

## Results and model choices
| Task | Model | Validation | Baseline |
|---|---|---|---|
| A: trip risk | HistGradientBoosting (lr 0.05, 300 iter, min leaf 50, L2 1.0) on 27 features: feeder facts, calendar, block weather, past-7-day trips/shedding/load-to-capacity, leak-free complaints | ROC-AUC **0.795**, PR-AUC 0.356, F1 **0.373** | trip rate per feeder × block: ROC-AUC 0.732, F1 0.309 |
| B: demand | HistGradientBoosting (lr 0.08, 500 iter, 63 leaves, min leaf 40, L2 1.0) on 24 features: same-hour 7-day median, previous day, weekly level and shape, hourly weather forecast, calendar, feeder facts | RMSE **0.516 MW**, MAE 0.317, R² **0.926** | 7-day median same hour: RMSE 1.020 |
| C: shedding | Greedy hourly plan on top of the B forecast | Replay cost **−79%** vs shedding nothing (1,155 vs 5,474 per day; a perfect forecast would give 584) | shed nothing |

Compared and rejected (paired weeks): Logistic regression / Ridge (lost 9–10 of 10 weeks); XGBoost (A: won ROC-AUC in only 6/10 weeks; B: lost 8/10); the HGB+XGB average for A (won ROC-AUC in 8/10 weeks but F1 was not better in a majority of weeks, so the simpler model was kept).

## Classification cut-off (Task A)
`trip_flag = trip_prob ≥ 0.23`. This maximised F1 on the May–June validation set and was **fixed before any submission**.

## Shedding plan and safety margin (Task C)
Hour by hour, if a station's forecast draw (including the expected pick-up after a shed) exceeds **available × (1 − 0.02)**, shed the cheapest eligible feeders: lowest `priority_weight` first, since cost per MW shed equals the weight. Never shed critical feeders, a feeder already off 2 h in a row, or one off 6 h that day. If shedding can't prevent the overload, shed nothing. **The 2% margin** gave the lowest replay cost among 0–15% on 10 validation days. The validation replay uses the organisers' 6 rules exactly. Training has no supply data, so validation supply = real station demand × ratios sampled from the test file's supply ÷ forecast distribution (mean 0.99). Validation is slightly optimistic, because hours that weren't clean use the forecast as their "real" demand.

## Model size and run time
`task_a_model.pkl` 0.53 MB · `task_b_model.pkl` 3.64 MB · `task_c_config.pkl` < 1 KB.
Training: A ≈ 2 s, B ≈ 30 s. **MVP inference for all 15 test windows (clean → A → B → C → report): ≈ 5 s.**

## Limitations
Task B is evaluated on clean hours only, because the true demand behind shed hours isn't observed. The greedy planner isn't globally optimal: a perfect forecast would still leave a gap to the lowest possible cost. No hyperparameter search beyond the rule-based comparison was run because of the 6-hour limit. With more time: tune boosting with time-series CV, add a quantile forecast so the safety margin can vary with uncertainty, and use a look-ahead planner (integer programming).
