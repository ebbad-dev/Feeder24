# Data dictionary (what the pipeline assumes, each verified on the supplied data)
| File | Key columns | Notes |
|---|---|---|
| feeders.csv | feeder_id, grid_station, category, critical, capacity_mw, transformer_age_years, loss_band, priority_weight, commissioned | 40 feeders, 5 stations, 5 critical; F40 commissioned 2026-02-01 |
| meter_readings.csv | (window_id,) feeder_id, ts (UTC), load, voltage_kv | +5 h to PKT; duplicates; 7 feeders in kW for one period each |
| shedding_log.csv | feeder_id, date (dd/mm/YYYY), start_time, end_time | hand typed; end<=start means past midnight; 1-2 h events |
| trip_log.csv | feeder_id, trip_time, restored_time, cause | cause blank for ~21% (unused) |
| weather.csv | ts_local, temp/humidity/wind/rain/cloud, source | test target day = forecast |
| task_a_labels.csv | feeder_id, date, block, trip, complaints_24h | complaints per block in train (leak), 00:00 snapshot in test |
| station_supply.csv | window_id, grid_station, date, hour, available_mw | test only |
Hour classes: clean / fully_off / partly_off / first_hour_back / missing_reading / zero_unexplained (see data.py). Only `clean` hours are Task B targets.
