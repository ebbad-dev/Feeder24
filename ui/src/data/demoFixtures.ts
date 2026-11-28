import type {
  BlockIndex,
  DataQualityReport,
  EvaluatedPlanComparison,
  FeederCategory,
  FeederDetailPayload,
  FeederMetadata,
  LossBand,
  ModelIntelligenceData,
  ReplayCostBreakdown,
  RunOverviewPayload,
  RunSummary,
  RunTaskCPayload,
  StationHourlyPoint,
  StationSummary,
  SubmissionFileDescriptor,
  TaskARecord,
  TaskBRecord,
  TaskCRecord,
} from '../types/domain';
import {
  TIME_BLOCKS,
  classifyRiskBand,
  computeUtilizationPct,
  formatHour,
  referencePickupMultiplier,
} from '../utils/gridAnalytics';

/**
 * ISOLATED DEMO FIXTURES MODULE
 * --------------------------------------------------------------------------
 * Used strictly when DEMO_MODE is active (no live FastAPI backend connected).
 * All values are deterministic sample fixtures representing Lahore Distribution
 * Company (LDC): 5 grid stations (GS1–GS5) and 40 feeders (F01–F40).
 * Never mixed with live backend runs or represented as live SCADA telemetry.
 */

function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export const DEMO_STATIONS_META = [
  { station_id: 'GS1', station_name: 'Gulberg 132/11 kV', zone: 'Central Lahore', feederRange: [1, 8] as const },
  { station_id: 'GS2', station_name: 'Shadman 132/11 kV', zone: 'North-Central', feederRange: [9, 17] as const },
  { station_id: 'GS3', station_name: 'Johar Town 132/11 kV', zone: 'South-West', feederRange: [18, 25] as const },
  { station_id: 'GS4', station_name: 'Kot Lakhpat 132/11 kV', zone: 'Industrial Corridor', feederRange: [26, 33] as const },
  { station_id: 'GS5', station_name: 'Shahdara 132/11 kV', zone: 'Ravi North', feederRange: [34, 40] as const },
];

const CRITICAL_FEEDER_NUMS = new Set([1, 9, 18, 26, 34]);
const CATEGORIES: FeederCategory[] = ['residential', 'commercial', 'industrial', 'mixed'];
const LOSS_BANDS: LossBand[] = ['low', 'medium', 'high'];

export const DEMO_FEEDERS: FeederMetadata[] = (() => {
  const rand = seededRandom(20260716);
  const feeders: FeederMetadata[] = [];

  for (const st of DEMO_STATIONS_META) {
    for (let num: number = st.feederRange[0]; num <= st.feederRange[1]; num++) {
      const fid = `F${String(num).padStart(2, '0')}`;
      const isCritical = CRITICAL_FEEDER_NUMS.has(num);
      const category: FeederCategory =
        st.station_id === 'GS4' && !isCritical && num % 2 === 0
          ? 'industrial'
          : isCritical
            ? 'commercial'
            : CATEGORIES[Math.floor(rand() * CATEGORIES.length)];

      const ratedCapacity = isCritical
        ? Math.round((7.4 + rand() * 1.8) * 10) / 10
        : Math.round((4.6 + rand() * 3.2) * 10) / 10;

      const age = num === 40 ? 1 : Math.floor(4 + rand() * 21);
      const lossBand: LossBand = isCritical
        ? 'low'
        : LOSS_BANDS[Math.floor(rand() * LOSS_BANDS.length)];

      const priorityWeight = isCritical
        ? 10.0
        : category === 'industrial'
          ? Math.round((2.4 + rand() * 1.2) * 10) / 10
          : category === 'commercial'
            ? Math.round((1.8 + rand() * 0.9) * 10) / 10
            : Math.round((1.0 + rand() * 0.8) * 10) / 10;

      feeders.push({
        feeder_id: fid,
        station_id: st.station_id,
        category,
        critical: isCritical,
        rated_capacity_mw: ratedCapacity,
        transformer_age_years: age,
        loss_band: lossBand,
        priority_weight: priorityWeight,
        commissioned_date: num === 40 ? '2026-02-01' : `${2026 - age}-04-15`,
      });
    }
  }
  return feeders;
})();

export const DEMO_TARGET_WINDOWS = [
  '2026-07-16',
  '2026-07-19',
  '2026-07-23',
];

export const INITIAL_DEMO_RUNS: RunSummary[] = [
  {
    run_id: 'RUN-2026-0716-A1',
    dataset_name: 'ldc_test_windows_jul2026.zip',
    status: 'completed',
    created_at: '2026-07-15T18:14:22Z',
    completed_at: '2026-07-15T18:15:06Z',
    target_windows: DEMO_TARGET_WINDOWS,
    progress: 100,
    stage_label: 'Completed (A + B + C Replay + CSV Exports)',
    model_version: 'feeder24-v2.4-xgb-hgb-k8',
    runtime_seconds: 44.38,
    error_message: null,
    is_sample_demo: true,
  },
  {
    run_id: 'RUN-2026-0710-B2',
    dataset_name: 'ldc_validation_jun_holdout.zip',
    status: 'completed',
    created_at: '2026-07-10T09:42:10Z',
    completed_at: '2026-07-10T09:42:52Z',
    target_windows: ['2026-07-16', '2026-07-19'],
    progress: 100,
    stage_label: 'Completed (All 3 submissions verified)',
    model_version: 'feeder24-v2.3-xgb-hgb-k8',
    runtime_seconds: 41.92,
    error_message: null,
    is_sample_demo: true,
  },
  {
    run_id: 'RUN-2026-0704-F0',
    dataset_name: 'ldc_partial_upload_missing_supply.zip',
    status: 'failed',
    created_at: '2026-07-04T14:05:11Z',
    completed_at: '2026-07-04T14:05:14Z',
    target_windows: [],
    progress: null,
    stage_label: 'Validation rejected',
    model_version: 'feeder24-v2.3-xgb-hgb-k8',
    runtime_seconds: 2.8,
    error_message:
      'InputError: station_supply.csv missing required hours [18..23] for GS4 on target window 2026-07-05.',
    is_sample_demo: true,
  },
];

// Diurnal load shape for Lahore summer peak (PKT, peaking at 20:00)
const HOURLY_LOAD_SHAPE = [
  0.64, 0.59, 0.55, 0.52, 0.51, 0.53,
  0.58, 0.65, 0.72, 0.78, 0.83, 0.87,
  0.90, 0.92, 0.94, 0.93, 0.91, 0.93,
  0.97, 1.01, 1.05, 1.00, 0.90, 0.76,
];

interface GeneratedWindowDataset {
  target_date: string;
  task_a: TaskARecord[];
  task_b: TaskBRecord[];
  task_c: TaskCRecord[];
  station_hourly: Record<string, StationHourlyPoint[]>;
  stations: StationSummary[];
  replay_network: ReplayCostBreakdown;
  replay_by_station: Record<string, ReplayCostBreakdown>;
  evaluated_plans: EvaluatedPlanComparison[];
  evaluated_plans_by_station: Record<string, EvaluatedPlanComparison[]>;
}

const windowCache = new Map<string, GeneratedWindowDataset>();

function getWindowSeed(runId: string, targetDate: string): number {
  const key = `${runId}:${targetDate}`;
  let hash = 17;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) % 1000000;
  }
  return hash + 1000;
}

export function buildDemoWindowDataset(runId: string, targetDate: string): GeneratedWindowDataset {
  const cacheKey = `${runId}::${targetDate}`;
  const cached = windowCache.get(cacheKey);
  if (cached) return cached;

  const seed = getWindowSeed(runId, targetDate);
  const rand = seededRandom(seed);
  const dayStressFactor =
    targetDate === '2026-07-16' ? 1.04 : targetDate === '2026-07-19' ? 0.97 : 1.01;
  const rainFactor = targetDate === '2026-07-19' ? 1.38 : 1.0;

  // 1. Generate Task A (40 feeders x 4 blocks = 160 rows)
  const taskA: TaskARecord[] = [];
  let rowIdA = 0;
  const highRiskFeederNums = new Set([4, 5, 7, 10, 15, 17, 26, 34, 38]);

  for (const feeder of DEMO_FEEDERS) {
    const fNum = Number(feeder.feeder_id.slice(1));
    const baseRisk = highRiskFeederNums.has(fNum) ? 0.16 : 0.045;
    const ageFactor = feeder.transformer_age_years > 15 ? 0.045 : 0.01;

    for (let b = 0; b < 4; b++) {
      const blockIndex = b as BlockIndex;
      const blockMultiplier = b === 0 ? 0.65 : b === 1 ? 0.72 : b === 2 ? 1.48 : 1.62;
      const noise = (rand() - 0.32) * 0.12;
      const rawProb = Math.max(
        0.009,
        Math.min(0.68, (baseRisk + ageFactor) * blockMultiplier * rainFactor + noise)
      );
      const prob = Math.round(rawProb * 10000) / 10000;
      const threshold = 0.22;
      const tripFlag: 0 | 1 = prob >= threshold ? 1 : 0;

      const tempC = b === 0 ? 31.2 : b === 1 ? 36.8 : b === 2 ? 42.4 : 38.1;
      const rainMm = targetDate === '2026-07-19' && b >= 2 ? Math.round((8 + rand() * 14) * 10) / 10 : 0.0;
      const complaints = tripFlag === 1 ? Math.floor(4 + rand() * 7) : Math.floor(rand() * 3);
      const recentTrips = tripFlag === 1 ? Math.floor(1 + rand() * 3) : rand() > 0.8 ? 1 : 0;

      taskA.push({
        row_id: rowIdA++,
        feeder_id: feeder.feeder_id,
        station_id: feeder.station_id,
        target_date: targetDate,
        block_index: blockIndex,
        block: TIME_BLOCKS[blockIndex],
        trip_prob: prob,
        trip_flag: tripFlag,
        threshold_used: threshold,
        model_version: 'task_a_xgb (base27)',
        historical_trip_rate_90d: Math.round((baseRisk * 0.9 + rand() * 0.03) * 1000) / 1000,
        recent_trips_7d: recentTrips,
        complaints_24h_snapshot: complaints,
        weather_temp_c: Math.round((tempC + (rand() - 0.5) * 1.4) * 10) / 10,
        weather_rain_mm: rainMm,
        feature_attributions: [
          {
            feature: 'feeder_90d_trip_rate',
            value: `${((baseRisk * 0.9) * 100).toFixed(1)}%`,
            contribution: Math.round((prob - 0.07) * 0.42 * 1000) / 1000,
          },
          {
            feature: 'block_peak_thermal_index',
            value: `${tempC.toFixed(1)} °C`,
            contribution: Math.round((b >= 2 ? 0.055 : -0.022) * 1000) / 1000,
          },
          {
            feature: 'complaints_24h_00h_snapshot',
            value: `${complaints} logs`,
            contribution: Math.round((complaints * 0.012) * 1000) / 1000,
          },
          {
            feature: 'transformer_age_years',
            value: `${feeder.transformer_age_years} yr`,
            contribution: Math.round(((feeder.transformer_age_years - 11) * 0.003) * 1000) / 1000,
          },
        ],
      });
    }
  }

  // 2. Generate Task B (40 feeders x 24 hours = 960 rows)
  const taskB: TaskBRecord[] = [];
  const demandLookup = new Map<string, number>();
  let rowIdB = 0;

  for (const feeder of DEMO_FEEDERS) {
    const baseLoadRatio = feeder.critical
      ? 0.74 + rand() * 0.1
      : feeder.category === 'industrial'
        ? 0.68 + rand() * 0.14
        : 0.61 + rand() * 0.16;

    for (let h = 0; h < 24; h++) {
      const industrialBoost =
        feeder.category === 'industrial' && h >= 9 && h <= 17 ? 1.12 : 1.0;
      const residentialEvening =
        feeder.category === 'residential' && h >= 19 && h <= 22 ? 1.09 : 1.0;
      const jitter = 0.96 + rand() * 0.08;
      const demand = Math.min(
        feeder.rated_capacity_mw * 1.06,
        Math.max(
          0.6,
          Math.round(
            feeder.rated_capacity_mw *
              baseLoadRatio *
              HOURLY_LOAD_SHAPE[h] *
              dayStressFactor *
              industrialBoost *
              residentialEvening *
              jitter *
              100
          ) / 100
        )
      );

      const histMedian = Math.round(demand * (0.93 + rand() * 0.1) * 100) / 100;
      const prevDay = Math.round(demand * (0.95 + rand() * 0.09) * 100) / 100;

      demandLookup.set(`${feeder.feeder_id}:${h}`, demand);
      taskB.push({
        row_id: rowIdB++,
        feeder_id: feeder.feeder_id,
        station_id: feeder.station_id,
        target_date: targetDate,
        hour: h,
        demand_mw: demand,
        historical_7d_median_mw: histMedian,
        prev_day_demand_mw: prevDay,
        utilization_pct: computeUtilizationPct(demand, feeder.rated_capacity_mw),
        lower_bound_mw: null, // Not reported by Task B point model (never fabricated)
        upper_bound_mw: null,
      });
    }
  }

  // 3. Build Station Supply & Precomputed Sample Task C Fixtures (representing backend output)
  const taskC: TaskCRecord[] = [];
  const stationHourly: Record<string, StationHourlyPoint[]> = {};
  const stations: StationSummary[] = [];
  const replayByStation: Record<string, ReplayCostBreakdown> = {};
  const evaluatedPlansByStation: Record<string, EvaluatedPlanComparison[]> = {};

  let rowIdC = 0;

  // Deterministic supply tightness profile per station (tighter during afternoon/evening peak)
  const stationTightness: Record<string, number> = {
    GS1: 0.94,
    GS2: 0.85,
    GS3: 0.91,
    GS4: 0.82,
    GS5: 0.87,
  };

  for (const stMeta of DEMO_STATIONS_META) {
    const stFeeders = DEMO_FEEDERS.filter((f) => f.station_id === stMeta.station_id);
    // Sort non-critical feeders ascending by priority_weight for sample fixture schedule
    const sheddable = stFeeders
      .filter((f) => !f.critical)
      .sort((a, b) => a.priority_weight - b.priority_weight);

    const hourlySupply: number[] = [];
    const hourlyBaselineDemand: number[] = [];

    for (let h = 0; h < 24; h++) {
      const aggDemand =
        Math.round(
          stFeeders.reduce((acc, f) => acc + (demandLookup.get(`${f.feeder_id}:${h}`) ?? 0), 0) * 100
        ) / 100;
      hourlyBaselineDemand.push(aggDemand);

      const peakScarcity =
        h >= 13 && h <= 16
          ? 0.93
          : h >= 18 && h <= 21
            ? stationTightness[stMeta.station_id]
            : 1.14;
      const supply = Math.round(aggDemand * peakScarcity * 100) / 100;
      hourlySupply.push(supply);
    }

    // Build precomputed fixture shedding matrix (strictly non-critical feeders only)
    const shedMatrix: Record<string, (0 | 1)[]> = {};
    const plannedStreaks: Record<string, number> = {};
    const dailyOffCount: Record<string, number> = {};
    for (const f of stFeeders) {
      shedMatrix[f.feeder_id] = Array(24).fill(0);
      plannedStreaks[f.feeder_id] = 0;
      dailyOffCount[f.feeder_id] = 0;
    }

    // Determine one deliberate residual overload demonstration case (GS4 at hour 20 on 2026-07-16, or GS5 at hour 20 on 2026-07-19)
    // to faithfully demonstrate how breaker-caused outage differs from planned shedding!
    const forceBreakerHour =
      (stMeta.station_id === 'GS4' && targetDate === '2026-07-16') ||
      (stMeta.station_id === 'GS5' && targetDate === '2026-07-19')
        ? 20
        : -1;

    // Deliberately include 1 unavailable cell on F40 at hour 00 for 2026-07-23 to demonstrate state #4 cleanly
    const unavailableFeederHour =
      targetDate === '2026-07-23' && stMeta.station_id === 'GS5' ? { feeder: 'F40', hour: 0 } : null;

    const hourlyPoints: StationHourlyPoint[] = [];
    let stUnservedCost = 0;
    let stOverloadCost = 0;
    let stDailyPenalty = 0;
    let stConsecPenalty = 0;
    let stOverloadEvents = 0;
    let stPlannedShedHours = 0;
    let stBreakerLossHours = 0;
    let stPickupEvents = 0;
    let stCriticalLosses = 0;

    // Precompute consecutive tracking for fixture reporting
    const consecOffTracker: Record<string, number> = {};
    for (const f of stFeeders) consecOffTracker[f.feeder_id] = 0;

    for (let h = 0; h < 24; h++) {
      const supply = hourlySupply[h];
      // Compute what demand would be if all stayed on with current pickup multipliers
      const projectedOnWithPickup = stFeeders.map((f) => {
        const base = demandLookup.get(`${f.feeder_id}:${h}`) ?? 0;
        const mult = referencePickupMultiplier(plannedStreaks[f.feeder_id]);
        return { feeder: f, base, mult, effective: base * mult };
      });

      let runningLoad = projectedOnWithPickup.reduce((s, item) => s + item.effective, 0);

      // Select non-critical feeders to shed in sample fixture when demand exceeds supply (except forced breaker hour where residual shortage occurs)
      if (runningLoad > supply && h !== forceBreakerHour) {
        // Rotate candidates slightly by hour to avoid stacking >2 consecutive hours where possible
        const candidates = [...sheddable].sort((a, b) => {
          const streakA = plannedStreaks[a.feeder_id] >= 2 ? 10 : 0;
          const streakB = plannedStreaks[b.feeder_id] >= 2 ? 10 : 0;
          const dailyA = dailyOffCount[a.feeder_id] >= 6 ? 15 : 0;
          const dailyB = dailyOffCount[b.feeder_id] >= 6 ? 15 : 0;
          return a.priority_weight + streakA + dailyA - (b.priority_weight + streakB + dailyB);
        });

        for (const cand of candidates) {
          if (runningLoad <= supply * 0.985) break;
          const item = projectedOnWithPickup.find((p) => p.feeder.feeder_id === cand.feeder_id)!;
          shedMatrix[cand.feeder_id][h] = 1;
          runningLoad -= item.effective;
        }
      } else if (h === forceBreakerHour) {
        // Only shed 1 feeder in this extreme peak hour -> remaining load still slightly exceeds supply, triggering station breaker
        const firstCand = sheddable[0];
        if (firstCand) {
          shedMatrix[firstCand.feeder_id][h] = 1;
          const item = projectedOnWithPickup.find((p) => p.feeder.feeder_id === firstCand.feeder_id)!;
          runningLoad -= item.effective;
        }
      }

      const plannedPostDemand =
        Math.round(
          stFeeders.reduce((sum, f) => {
            if (shedMatrix[f.feeder_id][h] === 1) return sum;
            return sum + (demandLookup.get(`${f.feeder_id}:${h}`) ?? 0);
          }, 0) * 100
        ) / 100;

      const pickupAdjustedDemand = Math.round(runningLoad * 100) / 100;
      const isBreakerOutage = pickupAdjustedDemand > supply + 0.01;
      const overloadMw = isBreakerOutage
        ? Math.round((pickupAdjustedDemand - supply) * 100) / 100
        : 0;

      if (isBreakerOutage) {
        stOverloadEvents += 1;
        stOverloadCost += Math.round((140 + overloadMw * 28) * 10) / 10;
      }

      let hourPlannedShedCount = 0;

      for (const f of stFeeders) {
        const baseDemand = demandLookup.get(`${f.feeder_id}:${h}`) ?? 0;
        const shedVal = shedMatrix[f.feeder_id][h];
        const priorStreak = plannedStreaks[f.feeder_id];
        const isUnavailable =
          unavailableFeederHour !== null &&
          unavailableFeederHour.feeder === f.feeder_id &&
          unavailableFeederHour.hour === h;

        let state: TaskCRecord['state'];
        let pickupMult = 1.0;
        let servedMw = 0;
        let unservedWeighted = 0;
        let optimizerNote: string | null = null;
        let altConsequence: string | null = null;

        if (isUnavailable) {
          state = 'unavailable';
          servedMw = 0;
          optimizerNote =
            'Commissioning telemetry gap reported by backend validator for hour 00:00.';
          altConsequence = 'Excluded from active dispatch switching during unavailable window.';
        } else if (isBreakerOutage) {
          state = 'breaker_outage';
          servedMw = 0;
          stBreakerLossHours += 1;
          if (f.critical) stCriticalLosses += 1;
          unservedWeighted = Math.round(baseDemand * f.priority_weight * 100) / 100;
          stUnservedCost += unservedWeighted;
          // Breaker hour breaks pickup streak and counts as off for rules 5/6
          plannedStreaks[f.feeder_id] = 0;
          consecOffTracker[f.feeder_id] += 1;
          dailyOffCount[f.feeder_id] += 1;
          optimizerNote =
            shedVal === 1
              ? `Feeder was scheduled OFF, and station ${stMeta.station_id} experienced a residual ${overloadMw.toFixed(2)} MW supply deficit triggering the station breaker.`
              : `Station ${stMeta.station_id} pickup-adjusted demand (${pickupAdjustedDemand.toFixed(2)} MW) exceeded available supply (${supply.toFixed(2)} MW) by ${overloadMw.toFixed(2)} MW, opening the station breaker across all feeders${f.critical ? ' (including critical feeder)' : ''}.`;
          altConsequence =
            'Avoiding this residual breaker trip would require shedding additional high-priority load or securing +1.8 MW station reserve.';
        } else if (shedVal === 1) {
          state = 'planned_shed';
          hourPlannedShedCount += 1;
          stPlannedShedHours += 1;
          servedMw = 0;
          unservedWeighted = Math.round(baseDemand * f.priority_weight * 100) / 100;
          stUnservedCost += unservedWeighted;
          plannedStreaks[f.feeder_id] += 1;
          consecOffTracker[f.feeder_id] += 1;
          dailyOffCount[f.feeder_id] += 1;
          optimizerNote = `Selected for planned shedding (priority weight ${f.priority_weight.toFixed(1)}, forecast ${baseDemand.toFixed(2)} MW) to maintain ${stMeta.station_id} headroom below ${supply.toFixed(2)} MW supply across 8 demand scenarios.`;
          altConsequence = `Keeping ${f.feeder_id} energized raises station load by +${baseDemand.toFixed(2)} MW and risks station breaker opening across critical feeders.`;
        } else {
          state = 'planned_on';
          pickupMult = referencePickupMultiplier(priorStreak);
          if (pickupMult > 1.001) stPickupEvents += 1;
          servedMw = Math.round(baseDemand * pickupMult * 100) / 100;
          plannedStreaks[f.feeder_id] = 0;
          consecOffTracker[f.feeder_id] = 0;
          optimizerNote = f.critical
            ? `Critical feeder (priority weight ${f.priority_weight.toFixed(1)}): restricted from intentional planned shedding.`
            : pickupMult > 1.001
              ? `Energized with cold-load pickup multiplier ${pickupMult.toFixed(2)}× following ${priorStreak}h planned outage (${baseDemand.toFixed(2)} MW → ${servedMw.toFixed(2)} MW).`
              : `Maintained ON within ${stMeta.station_id} supply headroom (${(supply - pickupAdjustedDemand).toFixed(2)} MW remaining).`;
          altConsequence = f.critical
            ? 'Intentional shedding of critical feeders violates Rule 4 restriction.'
            : `Shedding this feeder would incur ${Math.round(baseDemand * f.priority_weight * 10) / 10} priority-weighted unserved cost without required headroom gain.`;
        }

        if (dailyOffCount[f.feeder_id] > 6 && (state === 'planned_shed' || state === 'breaker_outage')) {
          stDailyPenalty += 12.5;
        }
        if (consecOffTracker[f.feeder_id] > 2 && (state === 'planned_shed' || state === 'breaker_outage')) {
          stConsecPenalty += 18.0;
        }

        taskC.push({
          row_id: rowIdC++,
          feeder_id: f.feeder_id,
          station_id: stMeta.station_id,
          target_date: targetDate,
          hour: h,
          shed: shedVal,
          state,
          pickup_multiplier: pickupMult,
          planned_streak_k: priorStreak,
          forecast_demand_mw: baseDemand,
          served_demand_mw: servedMw,
          unserved_weighted_cost: unservedWeighted,
          optimizer_note: optimizerNote,
          alternative_consequence: altConsequence,
        });
      }

      hourlyPoints.push({
        hour: h,
        hour_label: formatHour(h),
        available_supply_mw: supply,
        forecast_demand_mw: hourlyBaselineDemand[h],
        post_plan_demand_mw: plannedPostDemand,
        pickup_adjusted_demand_mw: pickupAdjustedDemand,
        remaining_headroom_mw: Math.round((supply - pickupAdjustedDemand) * 100) / 100,
        planned_shed_count: hourPlannedShedCount,
        breaker_outage: isBreakerOutage,
        overload_mw: overloadMw,
      });
    }

    stationHourly[stMeta.station_id] = hourlyPoints;

    const stTotalCost =
      Math.round((stUnservedCost + stOverloadCost + stDailyPenalty + stConsecPenalty) * 10) / 10;

    const stReplay: ReplayCostBreakdown = {
      total_cost: stTotalCost,
      unserved_load_cost: Math.round(stUnservedCost * 10) / 10,
      overload_cost: Math.round(stOverloadCost * 10) / 10,
      critical_shedding_penalty: 0, // Critical feeders are never intentionally shed
      daily_limit_penalty: Math.round(stDailyPenalty * 10) / 10,
      consecutive_outage_penalty: Math.round(stConsecPenalty * 10) / 10,
      overload_events: stOverloadEvents,
      planned_shed_hours: stPlannedShedHours,
      breaker_loss_hours: stBreakerLossHours,
      pickup_events: stPickupEvents,
      critical_feeder_losses: stCriticalLosses,
    };
    replayByStation[stMeta.station_id] = stReplay;

    // Precomputed evaluated plan comparison fixtures per station
    const noShedOverloads = hourlyPoints.filter(
      (pt) => pt.forecast_demand_mw > pt.available_supply_mw
    ).length;
    const noShedCost = Math.max(
      stTotalCost * 4.2,
      Math.round((noShedOverloads * 540 + stTotalCost * 2.1) * 10) / 10
    );
    const heuristicCost = Math.round(stTotalCost * 1.88 * 10) / 10;
    const heuristicOverloads = Math.max(stOverloadEvents + 1, Math.round(noShedOverloads * 0.35));

    evaluatedPlansByStation[stMeta.station_id] = [
      {
        plan_id: 'no_shed',
        plan_name: 'No Shedding Baseline',
        description: 'All 11 kV feeders remain energized; station breakers trip whenever demand exceeds supply.',
        is_recommended: false,
        total_cost: noShedCost,
        reduction_vs_no_shed_pct: 0,
        overload_hours: noShedOverloads,
        unserved_weighted_load: Math.round(noShedCost * 0.52 * 10) / 10,
        planned_shed_hours: 0,
        critical_feeder_losses: noShedOverloads,
        daily_limit_penalty: Math.round(noShedOverloads * 14 * 10) / 10,
        consecutive_outage_penalty: Math.round(noShedOverloads * 19 * 10) / 10,
        overload_cost: Math.round(noShedCost * 0.38 * 10) / 10,
        runtime_seconds: 0.01,
      },
      {
        plan_id: 'heuristic_m2',
        plan_name: 'Existing Greedy Heuristic (2% Margin)',
        description: 'Static 2% safety margin greedy shedding without scenario correlation or pickup lookahead.',
        is_recommended: false,
        total_cost: heuristicCost,
        reduction_vs_no_shed_pct:
          noShedCost > 0 ? Math.round(((noShedCost - heuristicCost) / noShedCost) * 1000) / 10 : 0,
        overload_hours: heuristicOverloads,
        unserved_weighted_load: Math.round(heuristicCost * 0.56 * 10) / 10,
        planned_shed_hours: Math.max(stPlannedShedHours - 2, Math.round(stPlannedShedHours * 0.9)),
        critical_feeder_losses: heuristicOverloads,
        daily_limit_penalty: Math.round(stDailyPenalty * 2.1 * 10) / 10,
        consecutive_outage_penalty: Math.round(stConsecPenalty * 1.9 * 10) / 10,
        overload_cost: Math.round(heuristicOverloads * 195 * 10) / 10,
        runtime_seconds: 0.08,
      },
      {
        plan_id: 'optimized_k8',
        plan_name: 'Optimized Scenario Plan (K=8)',
        description: 'Exact-replay steepest-descent search over 8 correlated demand scenarios with priced rules 5 & 6.',
        is_recommended: true,
        total_cost: stReplay.total_cost,
        reduction_vs_no_shed_pct:
          noShedCost > 0
            ? Math.round(((noShedCost - stReplay.total_cost) / noShedCost) * 1000) / 10
            : 0,
        overload_hours: stReplay.overload_events,
        unserved_weighted_load: stReplay.unserved_load_cost,
        planned_shed_hours: stReplay.planned_shed_hours,
        critical_feeder_losses: stReplay.critical_feeder_losses,
        daily_limit_penalty: stReplay.daily_limit_penalty,
        consecutive_outage_penalty: stReplay.consecutive_outage_penalty,
        overload_cost: stReplay.overload_cost,
        runtime_seconds: 3.05,
      },
    ];

    const stationTaskA = taskA.filter((r) => r.station_id === stMeta.station_id);
    const elevatedBlocks = stationTaskA.filter((r) => r.trip_flag === 1).length;

    const warnings: string[] = [];
    if (stOverloadEvents > 0) {
      warnings.push(
        `Residual overload projected in ${stOverloadEvents} hour(s): station breaker opens across all ${stFeeders.length} feeders.`
      );
    }
    if (elevatedBlocks > 0) {
      warnings.push(
        `${elevatedBlocks} feeder-block(s) exceed the 0.22 trip-risk classification threshold.`
      );
    }
    const minHeadroom = Math.min(...hourlyPoints.map((p) => p.remaining_headroom_mw));
    if (minHeadroom >= 0 && minHeadroom < 1.2) {
      warnings.push(
        `Tight post-plan headroom (${minHeadroom.toFixed(2)} MW minimum) during evening peak.`
      );
    }

    stations.push({
      station_id: stMeta.station_id,
      station_name: stMeta.station_name,
      zone: stMeta.zone,
      available_supply_peak_mw: Math.max(...hourlyPoints.map((p) => p.available_supply_mw)),
      available_supply_min_mw: Math.min(...hourlyPoints.map((p) => p.available_supply_mw)),
      available_supply_total_mwh:
        Math.round(hourlyPoints.reduce((s, p) => s + p.available_supply_mw, 0) * 10) / 10,
      forecast_demand_peak_mw: Math.max(...hourlyPoints.map((p) => p.forecast_demand_mw)),
      forecast_demand_total_mwh:
        Math.round(hourlyPoints.reduce((s, p) => s + p.forecast_demand_mw, 0) * 10) / 10,
      post_plan_demand_peak_mw: Math.max(...hourlyPoints.map((p) => p.pickup_adjusted_demand_mw)),
      post_plan_demand_total_mwh:
        Math.round(hourlyPoints.reduce((s, p) => s + p.pickup_adjusted_demand_mw, 0) * 10) / 10,
      remaining_headroom_min_mw: minHeadroom,
      overload_hours: stOverloadEvents,
      feeder_count: stFeeders.length,
      critical_feeder_count: stFeeders.filter((f) => f.critical).length,
      planned_shed_feeder_hours: stPlannedShedHours,
      breaker_loss_feeder_hours: stBreakerLossHours,
      elevated_risk_blocks: elevatedBlocks,
      replay_cost: stTotalCost,
      warnings,
    });
  }

  // Aggregate network replay & plan comparison from station fixtures
  const replayNetwork: ReplayCostBreakdown = Object.values(replayByStation).reduce(
    (acc, r) => ({
      total_cost: Math.round((acc.total_cost + r.total_cost) * 10) / 10,
      unserved_load_cost: Math.round((acc.unserved_load_cost + r.unserved_load_cost) * 10) / 10,
      overload_cost: Math.round((acc.overload_cost + r.overload_cost) * 10) / 10,
      critical_shedding_penalty: acc.critical_shedding_penalty + r.critical_shedding_penalty,
      daily_limit_penalty: Math.round((acc.daily_limit_penalty + r.daily_limit_penalty) * 10) / 10,
      consecutive_outage_penalty:
        Math.round((acc.consecutive_outage_penalty + r.consecutive_outage_penalty) * 10) / 10,
      overload_events: acc.overload_events + r.overload_events,
      planned_shed_hours: acc.planned_shed_hours + r.planned_shed_hours,
      breaker_loss_hours: acc.breaker_loss_hours + r.breaker_loss_hours,
      pickup_events: acc.pickup_events + r.pickup_events,
      critical_feeder_losses: acc.critical_feeder_losses + r.critical_feeder_losses,
    }),
    {
      total_cost: 0,
      unserved_load_cost: 0,
      overload_cost: 0,
      critical_shedding_penalty: 0,
      daily_limit_penalty: 0,
      consecutive_outage_penalty: 0,
      overload_events: 0,
      planned_shed_hours: 0,
      breaker_loss_hours: 0,
      pickup_events: 0,
      critical_feeder_losses: 0,
    }
  );

  const planIds = ['no_shed', 'heuristic_m2', 'optimized_k8'];
  const evaluatedPlans: EvaluatedPlanComparison[] = planIds.map((pid) => {
    const matching = Object.values(evaluatedPlansByStation).map(
      (list) => list.find((p) => p.plan_id === pid)!
    );
    const base = matching[0];
    const totalCost = Math.round(matching.reduce((s, p) => s + p.total_cost, 0) * 10) / 10;
    return {
      ...base,
      total_cost: totalCost,
      overload_hours: matching.reduce((s, p) => s + p.overload_hours, 0),
      unserved_weighted_load:
        Math.round(matching.reduce((s, p) => s + p.unserved_weighted_load, 0) * 10) / 10,
      planned_shed_hours: matching.reduce((s, p) => s + p.planned_shed_hours, 0),
      critical_feeder_losses: matching.reduce((s, p) => s + p.critical_feeder_losses, 0),
      daily_limit_penalty:
        Math.round(matching.reduce((s, p) => s + p.daily_limit_penalty, 0) * 10) / 10,
      consecutive_outage_penalty:
        Math.round(matching.reduce((s, p) => s + p.consecutive_outage_penalty, 0) * 10) / 10,
      overload_cost: Math.round(matching.reduce((s, p) => s + p.overload_cost, 0) * 10) / 10,
      runtime_seconds:
        base.runtime_seconds !== null
          ? Math.round(matching.reduce((s, p) => s + (p.runtime_seconds ?? 0), 0) * 100) / 100
          : null,
    };
  });

  const networkNoShedCost = evaluatedPlans[0]?.total_cost ?? 0;
  for (const plan of evaluatedPlans) {
    plan.reduction_vs_no_shed_pct =
      networkNoShedCost > 0
        ? Math.round(((networkNoShedCost - plan.total_cost) / networkNoShedCost) * 1000) / 10
        : 0;
  }

  const dataset: GeneratedWindowDataset = {
    target_date: targetDate,
    task_a: taskA,
    task_b: taskB,
    task_c: taskC,
    station_hourly: stationHourly,
    stations,
    replay_network: replayNetwork,
    replay_by_station: replayByStation,
    evaluated_plans: evaluatedPlans,
    evaluated_plans_by_station: evaluatedPlansByStation,
  };

  windowCache.set(cacheKey, dataset);
  return dataset;
}

export function buildDemoOverview(run: RunSummary, targetDate: string): RunOverviewPayload {
  const data = buildDemoWindowDataset(run.run_id, targetDate);

  // Aggregate network hourly profile across all 5 stations
  const networkHourly: StationHourlyPoint[] = Array.from({ length: 24 }, (_, h) => {
    let supply = 0;
    let forecast = 0;
    let postPlan = 0;
    let pickup = 0;
    let shedCount = 0;
    let breaker = false;
    let overloadMw = 0;

    for (const st of data.stations) {
      const pt = data.station_hourly[st.station_id][h];
      supply += pt.available_supply_mw;
      forecast += pt.forecast_demand_mw;
      postPlan += pt.post_plan_demand_mw;
      pickup += pt.pickup_adjusted_demand_mw;
      shedCount += pt.planned_shed_count;
      if (pt.breaker_outage) breaker = true;
      overloadMw += pt.overload_mw;
    }

    return {
      hour: h,
      hour_label: formatHour(h),
      available_supply_mw: Math.round(supply * 100) / 100,
      forecast_demand_mw: Math.round(forecast * 100) / 100,
      post_plan_demand_mw: Math.round(postPlan * 100) / 100,
      pickup_adjusted_demand_mw: Math.round(pickup * 100) / 100,
      remaining_headroom_mw: Math.round((supply - pickup) * 100) / 100,
      planned_shed_count: shedCount,
      breaker_outage: breaker,
      overload_mw: Math.round(overloadMw * 100) / 100,
    };
  });

  // Categorize feeders by their peak block probability vs threshold 0.22
  let elevatedFeeders = 0;
  let moderateFeeders = 0;
  let lowerFeeders = 0;

  for (const f of DEMO_FEEDERS) {
    const blocks = data.task_a.filter((r) => r.feeder_id === f.feeder_id);
    const maxProb = Math.max(...blocks.map((b) => b.trip_prob));
    const band = classifyRiskBand(maxProb, 0.22);
    if (band === 'elevated') elevatedFeeders++;
    else if (band === 'moderate') moderateFeeders++;
    else lowerFeeders++;
  }

  const aggForecastMwh =
    Math.round(data.stations.reduce((s, st) => s + st.forecast_demand_total_mwh, 0) * 10) / 10;
  const aggSupplyMwh =
    Math.round(data.stations.reduce((s, st) => s + st.available_supply_total_mwh, 0) * 10) / 10;
  const capacityGapMwh =
    Math.round(
      Object.values(data.station_hourly)
        .flat()
        .reduce((s, pt) => s + Math.max(0, pt.forecast_demand_mw - pt.available_supply_mw), 0) * 10
    ) / 10;

  return {
    run,
    target_date: targetDate,
    network_kpis: {
      aggregate_forecast_demand_mwh: aggForecastMwh,
      peak_forecast_demand_mw: Math.max(...networkHourly.map((h) => h.forecast_demand_mw)),
      available_grid_supply_mwh: aggSupplyMwh,
      min_supply_headroom_mw: Math.min(...networkHourly.map((h) => h.remaining_headroom_mw)),
      forecast_capacity_gap_mwh: capacityGapMwh,
      feeders_elevated_trip_risk: elevatedFeeders,
      flagged_risk_blocks: data.task_a.filter((r) => r.trip_flag === 1).length,
      planned_shed_hours: data.replay_network.planned_shed_hours,
      breaker_loss_hours: data.replay_network.breaker_loss_hours,
      expected_replay_cost: data.replay_network.total_cost,
    },
    stations: data.stations,
    station_hourly: {
      ALL: networkHourly,
      ...data.station_hourly,
    },
    risk_summary: {
      threshold: 0.22,
      flagged_blocks: data.task_a.filter((r) => r.trip_flag === 1).length,
      elevated_feeders: elevatedFeeders,
      moderate_feeders: moderateFeeders,
      lower_feeders: lowerFeeders,
    },
    feeders: DEMO_FEEDERS,
  };
}

export function buildDemoTaskC(runId: string, targetDate: string): RunTaskCPayload {
  const data = buildDemoWindowDataset(runId, targetDate);
  const overview = buildDemoOverview(
    INITIAL_DEMO_RUNS.find((r) => r.run_id === runId) ?? INITIAL_DEMO_RUNS[0],
    targetDate
  );
  return {
    run_id: runId,
    target_date: targetDate,
    station_hourly: overview.station_hourly,
    records: data.task_c,
    replay_network: data.replay_network,
    replay_by_station: data.replay_by_station,
    evaluated_plans: data.evaluated_plans,
    evaluated_plans_by_station: data.evaluated_plans_by_station,
  };
}

export function buildDemoDataQuality(run: RunSummary): DataQualityReport {
  const isFailed = run.status === 'failed';
  return {
    run_id: run.run_id,
    dataset_name: run.dataset_name,
    overall_status: isFailed ? 'failed' : 'warning',
    validated_at: run.created_at,
    window_count: isFailed ? 1 : 15,
    feeder_count: 40,
    station_count: 5,
    summary_note: isFailed
      ? 'Validation halted: station_supply.csv is missing 6 peak-hour rows for GS4. Execution blocked to preserve exact replay integrity.'
      : 'All 10 required LDC schema checks passed with 3 non-blocking historical data cleaning advisories (UTC→PKT shift, kW→MW scaling on 7 feeders, midnight-crossing shedding logs).',
    hour_class_breakdown: {
      clean: 384417,
      fully_off: 28162,
      partly_off: 21123,
      first_hour_back: 16766,
      missing_reading: 4742,
      zero_unexplained: 4222,
    },
    files: [
      {
        file_name: 'feeders.csv',
        validation_status: 'passed',
        row_count: 40,
        date_range: 'Static network asset registry (F01–F40)',
        warning_count: 0,
        error_count: 0,
        missing_records: 0,
        invalid_ids: 0,
        validation_messages: [
          'Verified 40 feeders across 5 grid stations (GS1–GS5); 5 critical feeders flagged.',
          'F40 commissioning date 2026-02-01 parsed cleanly.',
        ],
      },
      {
        file_name: 'calendar.csv',
        validation_status: 'passed',
        row_count: 540,
        date_range: '2025-03-01 to 2026-08-22',
        warning_count: 0,
        error_count: 0,
        missing_records: 0,
        invalid_ids: 0,
        validation_messages: ['Public holidays and Ramadan indicators verified with zero null dates.'],
      },
      {
        file_name: 'meter_readings.csv',
        validation_status: 'warning',
        row_count: 100800,
        date_range: '15 test windows (7 history days each)',
        warning_count: 2,
        error_count: 0,
        missing_records: 312,
        invalid_ids: 0,
        validation_messages: [
          'Timestamps shifted +5h UTC→PKT (peak aligns to 20:00 PKT); 495 duplicate rows deduplicated.',
          'kW→MW scaling applied automatically to affected historical periods; missing readings preserved as censored (never coerced to 0).',
        ],
      },
      {
        file_name: 'shedding_log.csv',
        validation_status: 'warning',
        row_count: 4218,
        date_range: '15 test windows (7 history days each)',
        warning_count: 1,
        error_count: 0,
        missing_records: 0,
        invalid_ids: 0,
        validation_messages: [
          '302 midnight-crossing shedding records normalized with +1 day on end_time.',
        ],
      },
      {
        file_name: 'trip_log.csv',
        validation_status: 'passed',
        row_count: 984,
        date_range: '15 test windows (7 history days each)',
        warning_count: 0,
        error_count: 0,
        missing_records: 0,
        invalid_ids: 0,
        validation_messages: [
          'Unplanned trip intervals parsed; blank cause strings retained as permitted metadata.',
        ],
      },
      {
        file_name: 'weather.csv',
        validation_status: 'passed',
        row_count: 2880,
        date_range: '7 history days + target-day forecast per window',
        warning_count: 0,
        error_count: 0,
        missing_records: 0,
        invalid_ids: 0,
        validation_messages: ['Hourly temperature, humidity, wind, rain, and cloud forecast verified.'],
      },
      {
        file_name: 'task_a_rows.csv (Task A labels & 00:00 snapshot)',
        validation_status: 'passed',
        row_count: 2400,
        date_range: '15 windows × 40 feeders × 4 blocks',
        warning_count: 0,
        error_count: 0,
        missing_records: 0,
        invalid_ids: 0,
        validation_messages: [
          'Leakage audit passed: complaints_24h verified as 00:00 target-day snapshot only.',
        ],
      },
      {
        file_name: 'task_b_rows.csv (Task B target schedule)',
        validation_status: 'passed',
        row_count: 14400,
        date_range: '15 windows × 40 feeders × 24 hours',
        warning_count: 0,
        error_count: 0,
        missing_records: 0,
        invalid_ids: 0,
        validation_messages: ['Exact row_id alignment verified against Task C dispatch targets.'],
      },
      {
        file_name: 'station_supply.csv',
        validation_status: isFailed ? 'failed' : 'passed',
        row_count: isFailed ? 114 : 1800,
        date_range: '15 windows × 5 stations × 24 hours',
        warning_count: 0,
        error_count: isFailed ? 1 : 0,
        missing_records: isFailed ? 6 : 0,
        invalid_ids: 0,
        validation_messages: isFailed
          ? ['ERROR: Missing available_mw rows for GS4 hours 18:00–23:00 on 2026-07-05.']
          : ['All 1,800 station-hour supply envelopes present with positive MW bounds.'],
      },
      {
        file_name: 'Test-window directory layout',
        validation_status: 'passed',
        row_count: isFailed ? 1 : 15,
        date_range: 'Independent 7-day history + 1-day target windows',
        warning_count: 0,
        error_count: 0,
        missing_records: 0,
        invalid_ids: 0,
        validation_messages: ['Window isolation check passed; zero cross-window lookahead detected.'],
      },
    ],
  };
}

export function buildDemoFeederDetail(
  runId: string,
  feederId: string,
  targetDate: string
): FeederDetailPayload | null {
  const feeder = DEMO_FEEDERS.find((f) => f.feeder_id === feederId);
  if (!feeder) return null;

  const data = buildDemoWindowDataset(runId, targetDate);
  const taskABlocks = data.task_a.filter((r) => r.feeder_id === feederId);
  const taskBHourly = data.task_b.filter((r) => r.feeder_id === feederId);
  const taskCHourly = data.task_c.filter((r) => r.feeder_id === feederId);

  const rand = seededRandom(getWindowSeed(runId, `${feederId}:${targetDate}`));
  const tripCauses = [
    '11 kV insulator flashover',
    'Overhead jumper fault',
    'Transformer fuse blown',
    'Unclassified / blank cause',
    'High-wind conductor clash',
  ];
  const tripCount = Math.floor(2 + rand() * 4);
  const historicalTrips = Array.from({ length: tripCount }, (_, i) => ({
    trip_date: `2026-06-${String(28 - i * 5).padStart(2, '0')}`,
    block: TIME_BLOCKS[Math.floor(rand() * 4)],
    duration_minutes: Math.floor(18 + rand() * 75),
    cause: tripCauses[Math.floor(rand() * tripCauses.length)],
  }));

  const plannedShedHours = taskCHourly.filter((r) => r.state === 'planned_shed').length;
  const breakerHours = taskCHourly.filter((r) => r.state === 'breaker_outage').length;
  const pickupEvents = taskCHourly.filter((r) => r.pickup_multiplier > 1.001).length;
  const totalUnserved =
    Math.round(taskCHourly.reduce((s, r) => s + r.unserved_weighted_cost, 0) * 10) / 10;

  let maxConsec = 0;
  let curConsec = 0;
  for (const r of taskCHourly) {
    if (r.state === 'planned_shed' || r.state === 'breaker_outage') {
      curConsec++;
      maxConsec = Math.max(maxConsec, curConsec);
    } else {
      curConsec = 0;
    }
  }

  const totalOff = plannedShedHours + breakerHours;
  const stReplay = data.replay_by_station[feeder.station_id];
  const sharePct =
    stReplay && stReplay.total_cost > 0
      ? Math.round((totalUnserved / stReplay.total_cost) * 1000) / 10
      : 0;

  return {
    feeder,
    target_date: targetDate,
    task_a_blocks: taskABlocks,
    task_b_hourly: taskBHourly,
    task_c_hourly: taskCHourly,
    historical_trips: historicalTrips,
    economics: {
      priority_weight: feeder.priority_weight,
      total_unserved_weighted_cost: totalUnserved,
      planned_shed_hours: plannedShedHours,
      max_consecutive_off_hours: maxConsec,
      breaker_outage_hours: breakerHours,
      daily_limit_penalty_incurred: totalOff > 6 ? (totalOff - 6) * 12.5 : 0,
      consecutive_penalty_incurred: maxConsec > 2 ? (maxConsec - 2) * 18.0 : 0,
      pickup_events: pickupEvents,
      station_cost_share_pct: sharePct,
    },
  };
}

export const DEMO_MODEL_INTELLIGENCE: ModelIntelligenceData = {
  is_sample_demo: true,
  dataset_version: 'LDC-2025-2026-v2 (Sample Fixture Reference)',
  training_date_range: '2025-03-01 to 2026-06-30 (459,432 feeder-hours)',
  validation_methodology:
    '3 rolling chronological origins (2026-04-01, 2026-05-01, 2026-06-01); zero random splits, strict 7-day history cutoff.',
  feature_set_version: 'base27 (Task A) · base24 (Task B) · residual-ratio-91d (Task C)',
  model_artifact_version: 'feeder24-v2.4-xgb-hgb-k8',
  inference_timestamp: '2026-07-15T18:15:06Z',
  pipeline_runtime_seconds: 44.38,
  task_a: {
    model_name: 'XGBoost Classifier (400 trees, depth 4, lr 0.05)',
    model_version: 'task_a_xgb (0.645 MB)',
    feature_count: 27,
    roc_auc: 0.7928,
    pr_auc: 0.3392,
    f1: 0.3539,
    precision: 0.3709,
    recall: 0.3385,
    brier_score: 0.0564,
    classification_threshold: 0.22,
    cutoff_plateau: [0.21, 0.27],
    calibration_deciles: [
      { bin: 1, mean_pred: 0.0106, actual_rate: 0.0103 },
      { bin: 2, mean_pred: 0.017, actual_rate: 0.0144 },
      { bin: 3, mean_pred: 0.0223, actual_rate: 0.0261 },
      { bin: 4, mean_pred: 0.0275, actual_rate: 0.0288 },
      { bin: 5, mean_pred: 0.034, actual_rate: 0.0316 },
      { bin: 6, mean_pred: 0.043, actual_rate: 0.0364 },
      { bin: 7, mean_pred: 0.0567, actual_rate: 0.0591 },
      { bin: 8, mean_pred: 0.0804, actual_rate: 0.079 },
      { bin: 9, mean_pred: 0.1325, actual_rate: 0.1339 },
      { bin: 10, mean_pred: 0.305, actual_rate: 0.2946 },
    ],
    per_origin: [
      { origin: '2026-04-01', roc_auc: 0.7391, pr_auc: 0.1995, f1: 0.2339 },
      { origin: '2026-05-01', roc_auc: 0.7957, pr_auc: 0.3019, f1: 0.3043 },
      { origin: '2026-06-01', roc_auc: 0.8002, pr_auc: 0.4258, f1: 0.4252 },
    ],
  },
  task_b: {
    model_name: 'HistGradientBoostingRegressor (500 iter, 63 leaves, lr 0.08)',
    model_version: 'task_b_hgb (3.639 MB)',
    feature_count: 24,
    rmse: 0.4778,
    mae: 0.2853,
    r2: 0.933,
    bias_mw: 0.0442,
    validation_period: 'Apr–Jun 2026 clean hours (n = 70,219)',
    baseline_rmse: 1.02,
    known_limitation:
      'Top-5% peak demand hours show slight under-prediction (bias -0.3333 MW), explicitly accounted for via Task C scenario ratio sampling.',
    hourly_residuals: [
      { hour: 0, rmse: 0.376, mae: 0.232, bias_mw: 0.003 },
      { hour: 2, rmse: 0.279, mae: 0.166, bias_mw: 0.003 },
      { hour: 4, rmse: 0.27, mae: 0.153, bias_mw: 0.012 },
      { hour: 6, rmse: 0.311, mae: 0.182, bias_mw: 0.03 },
      { hour: 8, rmse: 0.374, mae: 0.231, bias_mw: 0.051 },
      { hour: 10, rmse: 0.442, mae: 0.299, bias_mw: 0.101 },
      { hour: 12, rmse: 0.56, mae: 0.36, bias_mw: 0.141 },
      { hour: 14, rmse: 0.609, mae: 0.387, bias_mw: 0.138 },
      { hour: 16, rmse: 0.59, mae: 0.378, bias_mw: 0.077 },
      { hour: 18, rmse: 0.68, mae: 0.418, bias_mw: 0.042 },
      { hour: 19, rmse: 0.708, mae: 0.434, bias_mw: 0.007 },
      { hour: 20, rmse: 0.68, mae: 0.421, bias_mw: -0.027 },
      { hour: 21, rmse: 0.601, mae: 0.386, bias_mw: -0.033 },
      { hour: 22, rmse: 0.554, mae: 0.352, bias_mw: -0.025 },
      { hour: 23, rmse: 0.45, mae: 0.29, bias_mw: 0.01 },
    ],
    per_origin: [
      { origin: '2026-04-01', rmse: 0.4067, mae: 0.2315, r2: 0.9449 },
      { origin: '2026-05-01', rmse: 0.4739, mae: 0.2838, r2: 0.9331 },
      { origin: '2026-06-01', rmse: 0.5505, mae: 0.3476, r2: 0.9193 },
    ],
  },
  task_c: {
    optimizer_name: 'Exact-Replay Steepest-Descent Scenario Optimizer (K=8)',
    validation_type: '30-day held-out June proxy validation (labelled proxy; not historical supply)',
    replay_cost_mean: 2254.42,
    reduction_vs_no_shed_pct: 87.5,
    reduction_vs_heuristic_pct: 49.3,
    overload_station_hours_mean: 2.47,
    planned_shed_hours_mean: 140.0,
    optimization_runtime_seconds: 15.24,
    planning_assumptions: [
      'Critical feeders (priority weight 10.0) are excluded from intentional shedding variables.',
      'Cold-load pickup follows 1 + 0.12 × min(k, 3) where k counts strictly prior planned shed hours.',
      'Station overload opens the station breaker across all feeders (including critical) and resets pickup streaks.',
      'Daily >6 off-hours and >2 consecutive off-hours are priced penalties, never hard infeasibility bans.',
      'Cross-feeder forecast uncertainty is sampled from 91 April–June empirical real/forecast ratio matrices.',
    ],
    proxy_comparison: [
      { variant: 'no_shed', label: 'No Shedding', cost: 18017.9, overload_sh: 70.03, planned_shed_h: 0, crit_lost: 70.03, vs_no_shed_pct: 0 },
      { variant: 'old_greedy_m2', label: 'Greedy Heuristic (2% Margin)', cost: 4445.91, overload_sh: 13.4, planned_shed_h: 126.73, crit_lost: 13.4, vs_no_shed_pct: 75.3 },
      { variant: 'planner_K8', label: 'FEEDER-24 Optimizer (K=8)', cost: 2254.42, overload_sh: 2.47, planned_shed_h: 140.0, crit_lost: 2.47, vs_no_shed_pct: 87.5 },
      { variant: 'oracle_real_demand', label: 'Perfect-Demand Oracle (Ref)', cost: 1546.92, overload_sh: 2.17, planned_shed_h: 88.87, crit_lost: 2.17, vs_no_shed_pct: 91.4 },
    ],
  },
};

export function buildDemoDownloadsList(run: RunSummary): SubmissionFileDescriptor[] {
  const ts = run.completed_at ?? run.created_at;
  return [
    {
      file_name: 'submission_a.csv',
      category: 'official_submission',
      task_label: 'Task A — Trip Risk',
      description: 'Official 6-hour block trip probability and binary flag submission (15 windows × 40 feeders × 4 blocks).',
      columns: ['row_id', 'trip_prob', 'trip_flag'],
      record_count: 2400,
      generated_at: ts,
      validation_state: 'verified',
      file_size_bytes: 49280,
      checksum_short: 'a94f1c2e',
    },
    {
      file_name: 'submission_b.csv',
      category: 'official_submission',
      task_label: 'Task B — Demand Forecast',
      description: 'Official hourly unconstrained feeder demand forecast in MW (15 windows × 40 feeders × 24 hours).',
      columns: ['row_id', 'demand_mw'],
      record_count: 14400,
      generated_at: ts,
      validation_state: 'verified',
      file_size_bytes: 218450,
      checksum_short: 'b72d8e04',
    },
    {
      file_name: 'submission_c.csv',
      category: 'official_submission',
      task_label: 'Task C — Shedding Plan',
      description: 'Official binary hourly shedding dispatch schedule optimized for 6-rule exact replay cost.',
      columns: ['row_id', 'shed'],
      record_count: 14400,
      generated_at: ts,
      validation_state: 'verified',
      file_size_bytes: 132640,
      checksum_short: 'c31b5a90',
    },
    {
      file_name: 'task_c_cost_breakdown.csv',
      category: 'engineering_report',
      task_label: 'Replay Cost Report',
      description: 'Per-window and per-station decomposition of unserved weighted load, overload events, and outage penalties.',
      columns: ['window_id', 'station_id', 'total_cost', 'unserved_cost', 'overload_cost', 'daily_penalty', 'consec_penalty'],
      record_count: 75,
      generated_at: ts,
      validation_state: 'verified',
      file_size_bytes: 8420,
    },
    {
      file_name: 'task_c_station_hour_report.csv',
      category: 'engineering_report',
      task_label: 'Station-Hour Balance',
      description: 'Hourly aggregate forecast, post-plan pickup-adjusted demand, supply envelope, and breaker status.',
      columns: ['window_id', 'station_id', 'hour', 'forecast_mw', 'pickup_adjusted_mw', 'available_mw', 'breaker_open'],
      record_count: 1800,
      generated_at: ts,
      validation_state: 'verified',
      file_size_bytes: 112900,
    },
    {
      file_name: 'detail_forecast_risk_plan.csv',
      category: 'engineering_report',
      task_label: 'Feeder-Level Integrated Report',
      description: 'Joined feeder-hour table combining Task A risk, Task B demand, Task C shed decision, and pickup multiplier.',
      columns: ['feeder_id', 'station_id', 'target_date', 'hour', 'demand_mw', 'trip_prob', 'shed', 'pickup_mult'],
      record_count: 14400,
      generated_at: ts,
      validation_state: 'verified',
      file_size_bytes: 842100,
    },
    {
      file_name: 'data_quality_report.json',
      category: 'engineering_report',
      task_label: 'Data Quality Diagnostics',
      description: 'Structured validation audit, hour-class distribution, kW conversion logs, and deduplication counts.',
      columns: ['JSON schema'],
      record_count: 10,
      generated_at: ts,
      validation_state: 'verified',
      file_size_bytes: 4680,
    },
    {
      file_name: 'MODEL_CARD.md',
      category: 'engineering_report',
      task_label: 'Model Card & Methodology',
      description: 'Full documentation of chronological validation, leakage controls, calibration, and Task C proxy limitations.',
      columns: ['Markdown document'],
      record_count: null,
      generated_at: ts,
      validation_state: 'verified',
      file_size_bytes: 4851,
    },
    {
      file_name: 'run_manifest.json',
      category: 'engineering_report',
      task_label: 'Run Manifest & Metadata',
      description: 'Artifact versions, execution duration, target window list, and deterministic verification hashes.',
      columns: ['JSON schema'],
      record_count: 1,
      generated_at: ts,
      validation_state: 'verified',
      file_size_bytes: 2140,
    },
  ];
}

export const DEMO_MODEL_CARD_TEXT = `# MODEL CARD: FEEDER-24 (Technoverse 5.0 — Sample Demo Fixture)

*Note: Generated in DEMO / SAMPLE DATA mode. Connect to the Python FastAPI backend to download the exact artifact emitted by a live inference run.*

## Data & Leakage Preparation
- Network: 5 Grid Stations (GS1–GS5), 40 11 kV Feeders (F01–F40), 5 Critical Feeders.
- Timestamps shifted +5h UTC to PKT; duplicate readings removed; kW periods normalized to MW.
- Task B trained strictly on clean operational hours; missing/off readings never coerced to zero.
- complaints_24h strictly uses the 00:00 target-day snapshot to prevent intra-block leakage.

## Task A — Trip Risk Classification
- Model: XGBoost (400 trees, depth 4, lr 0.05), 27 features.
- Chronological pooled validation: ROC-AUC 0.7928, PR-AUC 0.3392, F1 0.3539 at frozen cutoff 0.22.

## Task B — Hourly Demand Forecasting
- Model: HistGradientBoostingRegressor (500 iter, 63 leaves), 24 features.
- Chronological pooled validation: RMSE 0.4778 MW, MAE 0.2853 MW, R2 0.933.

## Task C — Intelligent Shedding Optimization
- Optimizer: Exact 6-rule replay simulator with steepest-descent search across 8 correlated demand scenarios.
- Critical feeders are never intentionally shed; pickup follows 1 + 0.12 * min(k, 3).
- Daily (>6h) and consecutive (>2h) outage thresholds are priced penalties, not hard bans.
`;
