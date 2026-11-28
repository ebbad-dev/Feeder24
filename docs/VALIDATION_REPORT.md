# Validation report
Chronological, 3 rolling origins (Apr/May/Jun 2026). Full tables: `reports/task_a_metrics*.json`, `task_b_metrics.json`, `experiments_task_a.csv`, `experiments_task_b.csv`, `task_c_validation_proxy*.csv/json`.
- **Task A** pooled AUC 0.7928 / F1 0.3539 (cut-off 0.22); HGB 0.7884/0.3450; blend 0.7931/0.3544 (tie, simpler XGB kept). XGB beat HGB on AUC at all 3 origins (+0.0035/+0.0075/+0.0040); F1 mixed. Subgroup AUC 0.72-0.83 (block 0-3: 0.76/0.74/0.81/0.77; GS3 weakest 0.72, GS5 best 0.83; critical 0.82). Deciles well calibrated.
- **Task B** pooled RMSE 0.478 / R2 0.933; origins 0.407/0.474/0.551 (error grows with later, hotter months). Alternatives (+lags, relative target, XGB) within +-1%. Worst feeders F25/F03/F12 (RMSE 0.76-0.81). Top-5% demand under-predicted by 0.33 MW.
- **Task C** see TASK_C_OPTIMIZATION.md. Proxy: historical supply and counterfactual demand are not in the data; supply profiles come from the test supply file (no labels), demand of non-clean hours is imputed with the forecast.
Note: the validation planner used max_iter=40 and a 61-day library; production uses max_iter=30 and 91 days (not re-validated separately).
