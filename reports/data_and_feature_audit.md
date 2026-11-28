# Data and feature audit (v2)

All numbers below are produced by executable code: `python -m feeder24.training.prepare` (writes `reports/data_quality_report_train.json`), `tests/test_data_v2.py`, `tests/test_pipeline.py`, and the audit snippets reproduced in `reports/model_card_claim_audit.csv`.

## 1. Information contract (what is known at prediction time)
For a target day *d* of window *w*, prediction-time information is:
- meter readings, shedding log and trip log of window *w* with timestamps in **[d−7, d)** (PKT; meter `ts` is UTC and shifted +5 h before any day/block assignment);
- target-day weather from `weather.csv` (`source = forecast` for the target day; the 7 history days are `observed`);
- the 00:00 complaint snapshot (`complaints_24h` in `task_a_rows.csv`);
- static `feeders.csv` and `calendar.csv`; `station_supply.csv` for the target day (Task C).

`reports/feature_availability_matrix.csv` maps every model feature to its source and window. Enforcement:
- each window is cleaned and featurised **alone** (`inference.run_pipeline`);
- `tests/test_pipeline.py` checks:
  - target-day meter, trip and shedding rows are ignored;
  - dropping other windows changes nothing, and neither does perturbing them;
  - shuffling row order changes nothing;
  - window 3 run alone gives identical A, B and C outputs.

## 2. Defects found and fixed in v2
| # | Defect | Evidence | Fix |
|---|---|---|---|
| 1 | `days_since_trip` looked back without limit in training (max 128 days, **41.2 %** of rows > 7) but test windows hold only 7 days. A no-trip week became NaN at test time, then median-imputed to about 6 days, so it read as "recent trip". | `XA_train.pkl` v1 distribution | Capped to the window: 1–7, sentinel 8 = none in window, plus a `trip_in_7d` indicator. The same code serves train and test. Test: `test_days_since_trip_capped_to_history`. |
| 2 | Off-minutes = shed + trip, so overlaps were double counted (1,002 feeder-hours overlap; 849 with sum > 60). | `hist_train.pkl` | Interval union (`data.merge_intervals`, `data.union_off_minutes`). Tests: shed only, trip only, overlap, multiple overlaps, restoration inside the hour, cross-midnight, missing restoration, never above the union. |
| 3 | Validation used observed target-day weather; test uses a forecast with about 2× the hourly noise. | `weather.csv` test: hourly-diff variance, forecast vs observed | Noise σ estimated from the unlabelled test inputs (`reports/forecast_noise_estimate.json`: temp 0.66 °C, humidity 5.7, wind 2.9 km/h, rain 0.22 mm, cloud 10.1 %). Task B candidates are scored on forecast-like target weather; noise-augmented training was tested. |

Effect of fix 2 on the hour classes (train):
- partly_off: 21,123 → 21,193
- first_hour_back: 16,766 → 16,735
- clean share: 83.67 % → 83.68 %

## 3. Verified (unchanged) cleaning rules
- **Duplicates:** exact duplicate meter rows (feeder, ts) are dropped.
- **Units:** 7 feeders (F04, F05, F13, F15, F24, F26, F33) report in kW during one continuous period each. Detection is per feeder and period, not per row, and the 38,514 readings inside are divided by 1000. Converted values sit within rated `capacity_mw` (see `data.detect_kw_periods`; the periods are listed in `data_quality_report_train.json`).
- **Cross-midnight shedding:** when end ≤ start, the end gets +1 day.
- **F40:** no hours before its commissioning date are generated.
- **Hour classes:** clean, fully_off, partly_off, first_hour_back, missing_reading and zero_unexplained. Missing hours are **never** set to zero. The Task B target is the load on clean hours only.

## 4. Complaint-feature lineage (verified, kept)
In `task_a_labels.csv` the block-*b* value changes by:
- **+2.83** on average when a trip starts in block *b* (−0.16 otherwise);
- **−2.86** four blocks (24 h) after such a trip.

So the value is a rolling 24 h count **ending at the end of block *b***. The previous day's block 3 therefore covers exactly [d−1 00:00, d 00:00), which is the test's 00:00 snapshot. The test mean (2.84) is above the training mean (2.42) because the test months are Jul–Oct; the 2025 monthly means were Jul 3.25, Aug 2.50, Sep 2.55, Oct 2.14. Ablation without the feature: ROC-AUC −0.0005 (95 % CI −0.0043 to +0.0035). It is kept because it is leak-free.

## 5. Season and prevalence
Trip prevalence by month swings from 3.4 % to 9.8 %; Jul 2025 was 9.2 %. The test covers Jul–Oct, so validation uses 10 monthly origins (Sep 2025 – Jun 2026) rather than only Apr–Jun, and the F1 threshold is chosen on pooled out-of-fold predictions spanning those seasons.

## 6. Missing meter readings
- Training: 4,742 missing feeder-hours on the dense grid. They are labelled `missing_reading` and excluded from targets and from the clean-hour lag statistics. They are not imputed as zero.
- Test: missing hours per window are reported in `outputs/final/data_quality_report.json`.
