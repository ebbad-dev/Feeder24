import { apiFetchBlob } from './apiClient';
import { API_ENDPOINTS } from './endpoints';
import {
  DEMO_MODEL_CARD_TEXT,
  DEMO_MODEL_INTELLIGENCE,
  INITIAL_DEMO_RUNS,
  buildDemoDataQuality,
  buildDemoWindowDataset,
} from '../data/demoFixtures';
import { serializeToCsv } from '../utils/gridAnalytics';

function triggerBrowserBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Downloads official submissions or engineering reports.
 * - Live API mode: streams the EXACT untouched file from the Python FastAPI backend.
 * - Demo mode: generates a clearly labeled sample CSV/JSON/Markdown download from fixtures.
 */
export async function downloadRunArtifact(options: {
  demoMode: boolean;
  runId: string;
  targetDate: string;
  fileName: string;
}): Promise<void> {
  const { demoMode, runId, targetDate, fileName } = options;

  if (!demoMode) {
    const blob = await apiFetchBlob(API_ENDPOINTS.downloadFile(runId, fileName));
    triggerBrowserBlobDownload(blob, fileName);
    return;
  }

  // Isolated Demo Mode export
  const data = buildDemoWindowDataset(runId, targetDate);

  if (fileName === 'submission_a.csv') {
    const csv = serializeToCsv(
      ['row_id', 'trip_prob', 'trip_flag'],
      data.task_a.map((r) => [r.row_id, r.trip_prob.toFixed(6), r.trip_flag])
    );
    triggerBrowserBlobDownload(new Blob([csv], { type: 'text/csv;charset=utf-8' }), fileName);
    return;
  }

  if (fileName === 'submission_b.csv') {
    const csv = serializeToCsv(
      ['row_id', 'demand_mw'],
      data.task_b.map((r) => [r.row_id, r.demand_mw.toFixed(4)])
    );
    triggerBrowserBlobDownload(new Blob([csv], { type: 'text/csv;charset=utf-8' }), fileName);
    return;
  }

  if (fileName === 'submission_c.csv') {
    const csv = serializeToCsv(
      ['row_id', 'shed'],
      data.task_c.map((r) => [r.row_id, r.shed])
    );
    triggerBrowserBlobDownload(new Blob([csv], { type: 'text/csv;charset=utf-8' }), fileName);
    return;
  }

  if (fileName === 'task_c_cost_breakdown.csv') {
    const csv = serializeToCsv(
      [
        'target_date',
        'station_id',
        'total_cost',
        'unserved_load_cost',
        'overload_cost',
        'daily_limit_penalty',
        'consecutive_outage_penalty',
        'overload_events',
        'planned_shed_hours',
        'breaker_loss_hours',
      ],
      Object.entries(data.replay_by_station).map(([stId, r]) => [
        targetDate,
        stId,
        r.total_cost,
        r.unserved_load_cost,
        r.overload_cost,
        r.daily_limit_penalty,
        r.consecutive_outage_penalty,
        r.overload_events,
        r.planned_shed_hours,
        r.breaker_loss_hours,
      ])
    );
    triggerBrowserBlobDownload(new Blob([csv], { type: 'text/csv;charset=utf-8' }), fileName);
    return;
  }

  if (fileName === 'task_c_station_hour_report.csv') {
    const rows: Array<Array<string | number>> = [];
    for (const [stId, points] of Object.entries(data.station_hourly)) {
      for (const pt of points) {
        rows.push([
          targetDate,
          stId,
          pt.hour,
          pt.forecast_demand_mw,
          pt.pickup_adjusted_demand_mw,
          pt.available_supply_mw,
          pt.breaker_outage ? 1 : 0,
        ]);
      }
    }
    const csv = serializeToCsv(
      [
        'target_date',
        'station_id',
        'hour',
        'forecast_mw',
        'pickup_adjusted_mw',
        'available_mw',
        'breaker_open',
      ],
      rows
    );
    triggerBrowserBlobDownload(new Blob([csv], { type: 'text/csv;charset=utf-8' }), fileName);
    return;
  }

  if (fileName === 'detail_forecast_risk_plan.csv') {
    const taskALookup = new Map<string, number>();
    for (const a of data.task_a) {
      taskALookup.set(`${a.feeder_id}:${a.block_index}`, a.trip_prob);
    }
    const csv = serializeToCsv(
      ['feeder_id', 'station_id', 'target_date', 'hour', 'demand_mw', 'trip_prob', 'shed', 'state', 'pickup_mult'],
      data.task_c.map((c) => {
        const blockIdx = Math.floor(c.hour / 6);
        const prob = taskALookup.get(`${c.feeder_id}:${blockIdx}`) ?? 0;
        return [
          c.feeder_id,
          c.station_id,
          c.target_date,
          c.hour,
          c.forecast_demand_mw.toFixed(4),
          prob.toFixed(4),
          c.shed,
          c.state,
          c.pickup_multiplier.toFixed(2),
        ];
      })
    );
    triggerBrowserBlobDownload(new Blob([csv], { type: 'text/csv;charset=utf-8' }), fileName);
    return;
  }

  if (fileName === 'data_quality_report.json') {
    const run = INITIAL_DEMO_RUNS.find((r) => r.run_id === runId) ?? INITIAL_DEMO_RUNS[0];
    const json = JSON.stringify(buildDemoDataQuality(run), null, 2);
    triggerBrowserBlobDownload(new Blob([json], { type: 'application/json' }), fileName);
    return;
  }

  if (fileName === 'MODEL_CARD.md') {
    triggerBrowserBlobDownload(
      new Blob([DEMO_MODEL_CARD_TEXT], { type: 'text/markdown;charset=utf-8' }),
      fileName
    );
    return;
  }

  const manifest = JSON.stringify(
    {
      sample_demo_mode: true,
      run_id: runId,
      target_date: targetDate,
      model_intelligence: DEMO_MODEL_INTELLIGENCE,
    },
    null,
    2
  );
  triggerBrowserBlobDownload(new Blob([manifest], { type: 'application/json' }), fileName);
}
