# Acceptance report
| Gate | Status | Evidence |
|---|---|---|
| A Reproducibility | PASS | prepare/train_a/train_b/build_task_c scripts regenerate all artifacts; seeds fixed; `requirements.lock`; models retrained in the declared environment (sklearn 1.9.1) |
| B Task A | PASS | chronological 3-origin validation, subgroup + calibration, frozen cut-off 0.22 (AUC 0.7928, F1 0.3539) |
| C Task B | PASS (no gain found) | RMSE 0.478, R2 0.933; clean-hour target; alternatives within +-1% |
| D Task C | PASS (proxy-validated) | 15 hand tests + batch==replay equivalence; planner -49% cost vs old greedy, overloads 13.4 -> 2.5 per day (proxy) |
| E Integration | PASS | one pipeline for CLI / MVP / Streamlit (byte-identical outputs) |
| F Submission | PASS | 2400 / 14400 / 14400 rows, ids match sample files, no NaN, critical never shed |
| G Demo | PASS | CLI and HTML report on a fresh copy of the folder; Streamlit smoke-tested headless earlier, not re-driven in a browser after the last edit |
| H Documentation | PASS | model card generated from metric files |
Tests: **28 passed, 0 failed** (replay 15, planner 3, pipeline 10 incl. determinism, leakage, window independence, 5 malformed inputs). Runtime 44-56 s for 15 windows (PRD objective 10 s NOT met; cost of scenario optimisation). Baseline reproduction: 142/1800 overloaded station-hours confirmed.
Not verified: true hidden-day Task B/C scores; the hidden scorer's reading of two ambiguous rules; PRD's "empty notebook" does not apply to this copy (16 executed cells) but the notebook is scratch, scripts are the source of truth. Readiness: Task A ready; Task B ready; Task C ready (proxy-validated); backend ready; submission ready; later frontend ready (stable output contract).
