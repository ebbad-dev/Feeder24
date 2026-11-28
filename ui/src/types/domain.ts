export type RunStatus =
  | 'idle'
  | 'uploading'
  | 'validating'
  | 'validation_failed'
  | 'queued'
  | 'running'
  | 'completed'
  | 'failed';

export type TimeBlock = '00:00–06:00' | '06:00–12:00' | '12:00–18:00' | '18:00–24:00';
export type BlockIndex = 0 | 1 | 2 | 3;

export type FeederCategory = 'residential' | 'commercial' | 'industrial' | 'mixed';
export type LossBand = 'low' | 'medium' | 'high';

export type DispatchCellState = 'planned_on' | 'planned_shed' | 'breaker_outage' | 'unavailable';

export interface RunSummary {
  run_id: string;
  dataset_name: string;
  status: RunStatus;
  created_at: string;
  completed_at: string | null;
  target_windows: string[];
  progress: number | null; // null if backend does not report granular %
  stage_label?: string;
  model_version: string;
  runtime_seconds: number | null;
  error_message: string | null;
  is_sample_demo?: boolean;
}

export interface DataQualityCheckItem {
  file_name: string;
  validation_status: 'passed' | 'warning' | 'failed' | 'missing';
  row_count: number | null;
  date_range: string | null;
  warning_count: number;
  error_count: number;
  missing_records: number;
  invalid_ids: number;
  validation_messages: string[];
}

export interface DataQualityReport {
  run_id: string;
  dataset_name: string;
  overall_status: 'passed' | 'warning' | 'failed';
  validated_at: string;
  window_count: number;
  feeder_count: number;
  station_count: number;
  summary_note: string;
  hour_class_breakdown?: {
    clean: number;
    fully_off: number;
    partly_off: number;
    first_hour_back: number;
    missing_reading: number;
    zero_unexplained: number;
  };
  files: DataQualityCheckItem[];
}

export interface StationSummary {
  station_id: string;
  station_name: string;
  zone: string;
  available_supply_peak_mw: number;
  available_supply_min_mw: number;
  available_supply_total_mwh: number;
  forecast_demand_peak_mw: number;
  forecast_demand_total_mwh: number;
  post_plan_demand_peak_mw: number;
  post_plan_demand_total_mwh: number;
  remaining_headroom_min_mw: number;
  overload_hours: number;
  feeder_count: number;
  critical_feeder_count: number;
  planned_shed_feeder_hours: number;
  breaker_loss_feeder_hours: number;
  elevated_risk_blocks: number;
  replay_cost: number;
  warnings: string[];
}

export interface StationHourlyPoint {
  hour: number; // 0..23
  hour_label: string; // "00:00"
  available_supply_mw: number;
  forecast_demand_mw: number;
  post_plan_demand_mw: number;
  pickup_adjusted_demand_mw: number;
  remaining_headroom_mw: number;
  planned_shed_count: number;
  breaker_outage: boolean;
  overload_mw: number;
}

export interface FeederMetadata {
  feeder_id: string;
  station_id: string;
  category: FeederCategory;
  critical: boolean;
  rated_capacity_mw: number;
  transformer_age_years: number;
  loss_band: LossBand;
  priority_weight: number;
  commissioned_date: string;
}

export interface TaskARecord {
  row_id: number;
  feeder_id: string;
  station_id: string;
  target_date: string;
  block_index: BlockIndex;
  block: TimeBlock;
  trip_prob: number;
  trip_flag: 0 | 1;
  threshold_used: number;
  model_version: string;
  historical_trip_rate_90d: number | null;
  recent_trips_7d: number | null;
  complaints_24h_snapshot: number | null;
  weather_temp_c: number | null;
  weather_rain_mm: number | null;
  feature_attributions?: Array<{
    feature: string;
    value: string;
    contribution: number;
  }> | null;
}

export interface TaskBRecord {
  row_id: number;
  feeder_id: string;
  station_id: string;
  target_date: string;
  hour: number;
  demand_mw: number;
  historical_7d_median_mw: number | null;
  prev_day_demand_mw: number | null;
  utilization_pct: number;
  // Uncertainty intervals are strictly optional; UI never fabricates them if null
  lower_bound_mw?: number | null;
  upper_bound_mw?: number | null;
}

export interface TaskCRecord {
  row_id: number;
  feeder_id: string;
  station_id: string;
  target_date: string;
  hour: number;
  shed: 0 | 1; // Official Task C binary output
  state: DispatchCellState; // Authoritative operational state from replay engine
  pickup_multiplier: number; // 1.0 or 1 + 0.12 * min(k, 3) from backend replay
  planned_streak_k: number; // Prior consecutive planned shedding hours
  forecast_demand_mw: number;
  served_demand_mw: number;
  unserved_weighted_cost: number;
  optimizer_note: string | null;
  alternative_consequence: string | null;
}

export interface ReplayCostBreakdown {
  total_cost: number;
  unserved_load_cost: number;
  overload_cost: number;
  critical_shedding_penalty: number;
  daily_limit_penalty: number;
  consecutive_outage_penalty: number;
  overload_events: number;
  planned_shed_hours: number;
  breaker_loss_hours: number;
  pickup_events: number;
  critical_feeder_losses: number;
}

export interface EvaluatedPlanComparison {
  plan_id: string;
  plan_name: string;
  description: string;
  is_recommended: boolean;
  total_cost: number;
  reduction_vs_no_shed_pct: number | null;
  overload_hours: number;
  unserved_weighted_load: number;
  planned_shed_hours: number;
  critical_feeder_losses: number;
  daily_limit_penalty: number;
  consecutive_outage_penalty: number;
  overload_cost: number;
  runtime_seconds: number | null;
}

export interface ModelIntelligenceData {
  is_sample_demo?: boolean;
  dataset_version: string;
  training_date_range: string;
  validation_methodology: string;
  feature_set_version: string;
  model_artifact_version: string;
  inference_timestamp: string;
  pipeline_runtime_seconds: number;
  task_a: {
    model_name: string;
    model_version: string;
    feature_count: number;
    roc_auc: number | null;
    pr_auc: number | null;
    f1: number | null;
    precision: number | null;
    recall: number | null;
    brier_score: number | null;
    classification_threshold: number;
    cutoff_plateau: [number, number] | null;
    calibration_deciles: Array<{ bin: number; mean_pred: number; actual_rate: number }>;
    per_origin: Array<{ origin: string; roc_auc: number; pr_auc: number; f1: number }>;
  };
  task_b: {
    model_name: string;
    model_version: string;
    feature_count: number;
    rmse: number | null;
    mae: number | null;
    r2: number | null;
    bias_mw: number | null;
    validation_period: string;
    baseline_rmse: number | null;
    known_limitation: string;
    hourly_residuals: Array<{ hour: number; rmse: number; mae: number; bias_mw: number }>;
    per_origin: Array<{ origin: string; rmse: number; mae: number; r2: number }>;
  };
  task_c: {
    optimizer_name: string;
    validation_type: string;
    replay_cost_mean: number | null;
    reduction_vs_no_shed_pct: number | null;
    reduction_vs_heuristic_pct: number | null;
    overload_station_hours_mean: number | null;
    planned_shed_hours_mean: number | null;
    optimization_runtime_seconds: number | null;
    planning_assumptions: string[];
    proxy_comparison: Array<{
      variant: string;
      label: string;
      cost: number;
      overload_sh: number;
      planned_shed_h: number;
      crit_lost: number;
      vs_no_shed_pct: number;
    }>;
  };
}

export interface SubmissionFileDescriptor {
  file_name: string;
  category: 'official_submission' | 'engineering_report';
  task_label: string;
  description: string;
  columns: string[];
  record_count: number | null;
  generated_at: string;
  validation_state: 'verified' | 'warning' | 'missing';
  file_size_bytes: number | null;
  checksum_short?: string;
}

export interface FeederDetailPayload {
  feeder: FeederMetadata;
  target_date: string;
  task_a_blocks: TaskARecord[];
  task_b_hourly: TaskBRecord[];
  task_c_hourly: TaskCRecord[];
  historical_trips: Array<{
    trip_date: string;
    block: TimeBlock;
    duration_minutes: number;
    cause: string;
  }>;
  economics: {
    priority_weight: number;
    total_unserved_weighted_cost: number;
    planned_shed_hours: number;
    max_consecutive_off_hours: number;
    breaker_outage_hours: number;
    daily_limit_penalty_incurred: number;
    consecutive_penalty_incurred: number;
    pickup_events: number;
    station_cost_share_pct: number;
  };
}

export interface RunOverviewPayload {
  run: RunSummary;
  target_date: string;
  network_kpis: {
    aggregate_forecast_demand_mwh: number;
    peak_forecast_demand_mw: number;
    available_grid_supply_mwh: number;
    min_supply_headroom_mw: number;
    forecast_capacity_gap_mwh: number;
    feeders_elevated_trip_risk: number;
    flagged_risk_blocks: number;
    planned_shed_hours: number;
    breaker_loss_hours: number;
    expected_replay_cost: number;
  };
  stations: StationSummary[];
  station_hourly: Record<string, StationHourlyPoint[]>;
  risk_summary: {
    threshold: number;
    flagged_blocks: number;
    elevated_feeders: number;
    moderate_feeders: number;
    lower_feeders: number;
  };
  feeders: FeederMetadata[];
}

export interface RunTaskCPayload {
  run_id: string;
  target_date: string;
  station_hourly: Record<string, StationHourlyPoint[]>;
  records: TaskCRecord[];
  replay_network: ReplayCostBreakdown;
  replay_by_station: Record<string, ReplayCostBreakdown>;
  evaluated_plans: EvaluatedPlanComparison[];
  evaluated_plans_by_station: Record<string, EvaluatedPlanComparison[]>;
}
