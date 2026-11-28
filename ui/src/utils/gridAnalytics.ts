import type {
  FeederMetadata,
  TaskARecord,
  TaskBRecord,
  TaskCRecord,
  TimeBlock,
} from '../types/domain';

export type RiskBand = 'elevated' | 'moderate' | 'lower';

export const TIME_BLOCKS: readonly TimeBlock[] = [
  '00:00–06:00',
  '06:00–12:00',
  '12:00–18:00',
  '18:00–24:00',
] as const;

export const DEFAULT_TRIP_THRESHOLD = 0.22;

/**
 * Presentation risk band based strictly on configured classification threshold.
 * Does NOT equate predicted probability with a confirmed trip.
 */
export function classifyRiskBand(
  tripProb: number,
  threshold: number = DEFAULT_TRIP_THRESHOLD
): RiskBand {
  if (tripProb >= threshold) return 'elevated';
  if (tripProb >= threshold * 0.55) return 'moderate';
  return 'lower';
}

export function getRiskBandLabel(band: RiskBand): string {
  switch (band) {
    case 'elevated':
      return 'Elevated predicted risk';
    case 'moderate':
      return 'Moderate predicted risk';
    case 'lower':
      return 'Lower predicted risk';
  }
}

export function formatMw(value: number, decimals = 2): string {
  if (!Number.isFinite(value)) return '—';
  return `${value.toFixed(decimals)} MW`;
}

export function formatMwh(value: number, decimals = 1): string {
  if (!Number.isFinite(value)) return '—';
  return `${value.toFixed(decimals)} MWh`;
}

export function formatProbability(prob: number): string {
  if (!Number.isFinite(prob)) return '—';
  return `${(prob * 100).toFixed(1)}%`;
}

export function formatCost(cost: number): string {
  if (!Number.isFinite(cost)) return '—';
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(cost);
}

export function formatInteger(value: number): string {
  if (!Number.isFinite(value)) return '—';
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(value);
}

export function formatBytes(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes)) return 'Not reported';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatHour(hour: number): string {
  return `${String(hour).padStart(2, '0')}:00`;
}

export function computeUtilizationPct(demandMw: number, ratedCapacityMw: number): number {
  if (!Number.isFinite(demandMw) || !Number.isFinite(ratedCapacityMw) || ratedCapacityMw <= 0) {
    return 0;
  }
  return Math.round((demandMw / ratedCapacityMw) * 1000) / 10;
}

/**
 * Pure reference display formula for pickup multiplier documented in the specification:
 * 1 + 0.12 * min(k, 3), where k counts ONLY prior consecutive planned shedding hours.
 * Note: Authoritative operational values in UI come from the backend replay response.
 */
export function referencePickupMultiplier(consecutivePlannedShedHours: number): number {
  const k = Math.max(0, Math.min(Math.floor(consecutivePlannedShedHours), 3));
  return Math.round((1 + 0.12 * k) * 100) / 100;
}

export interface FeederDispatchStats {
  feederId: string;
  plannedShedHours: number;
  breakerOutageHours: number;
  maxConsecutivePlannedShed: number;
  maxConsecutiveOff: number;
  pickupEvents: number;
  totalUnservedWeightedCost: number;
}

export function summarizeFeederDispatch(records: TaskCRecord[]): FeederDispatchStats {
  const sorted = [...records].sort((a, b) => a.hour - b.hour);
  let plannedShedHours = 0;
  let breakerOutageHours = 0;
  let currentPlannedStreak = 0;
  let maxConsecutivePlannedShed = 0;
  let currentOffStreak = 0;
  let maxConsecutiveOff = 0;
  let pickupEvents = 0;
  let totalUnservedWeightedCost = 0;

  for (const r of sorted) {
    totalUnservedWeightedCost += r.unserved_weighted_cost;
    if (r.state === 'planned_shed') {
      plannedShedHours += 1;
      currentPlannedStreak += 1;
      currentOffStreak += 1;
      maxConsecutivePlannedShed = Math.max(maxConsecutivePlannedShed, currentPlannedStreak);
      maxConsecutiveOff = Math.max(maxConsecutiveOff, currentOffStreak);
    } else if (r.state === 'breaker_outage') {
      breakerOutageHours += 1;
      currentPlannedStreak = 0;
      currentOffStreak += 1;
      maxConsecutiveOff = Math.max(maxConsecutiveOff, currentOffStreak);
    } else if (r.state === 'planned_on') {
      if (r.pickup_multiplier > 1.001) {
        pickupEvents += 1;
      }
      currentPlannedStreak = 0;
      currentOffStreak = 0;
    } else {
      currentPlannedStreak = 0;
      currentOffStreak = 0;
    }
  }

  return {
    feederId: sorted[0]?.feeder_id ?? '',
    plannedShedHours,
    breakerOutageHours,
    maxConsecutivePlannedShed,
    maxConsecutiveOff,
    pickupEvents,
    totalUnservedWeightedCost: Math.round(totalUnservedWeightedCost * 100) / 100,
  };
}

export function filterFeeders(
  feeders: FeederMetadata[],
  options: {
    stationId?: string;
    search?: string;
    criticalFilter?: 'all' | 'critical' | 'non-critical';
    category?: string;
  }
): FeederMetadata[] {
  const q = (options.search ?? '').trim().toLowerCase();
  return feeders.filter((f) => {
    if (options.stationId && options.stationId !== 'ALL' && f.station_id !== options.stationId) {
      return false;
    }
    if (options.criticalFilter === 'critical' && !f.critical) return false;
    if (options.criticalFilter === 'non-critical' && f.critical) return false;
    if (options.category && options.category !== 'all' && f.category !== options.category) {
      return false;
    }
    if (q) {
      const hay = `${f.feeder_id} ${f.station_id} ${f.category} ${f.loss_band}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function serializeToCsv(headers: string[], rows: Array<Array<string | number>>): string {
  const escapeCell = (cell: string | number) => {
    const str = String(cell);
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  return [
    headers.map(escapeCell).join(','),
    ...rows.map((row) => row.map(escapeCell).join(',')),
  ].join('\n');
}

export function validateZipFile(file: { name: string; size: number }): {
  valid: boolean;
  error: string | null;
} {
  if (!file.name.toLowerCase().endsWith('.zip')) {
    return {
      valid: false,
      error: 'Unsupported archive format. Upload a .zip archive containing the LDC dataset layout.',
    };
  }
  if (file.size <= 0) {
    return {
      valid: false,
      error: 'Selected archive is empty (0 bytes). Verify the dataset package before uploading.',
    };
  }
  if (file.size > 500 * 1024 * 1024) {
    return {
      valid: false,
      error: 'Archive exceeds the 500 MB upload limit. Remove temporary cache artifacts and retry.',
    };
  }
  return { valid: true, error: null };
}

export function groupTaskAByFeeder(
  records: TaskARecord[]
): Map<string, Record<number, TaskARecord>> {
  const map = new Map<string, Record<number, TaskARecord>>();
  for (const r of records) {
    const entry = map.get(r.feeder_id) ?? {};
    entry[r.block_index] = r;
    map.set(r.feeder_id, entry);
  }
  return map;
}

export function groupTaskBByFeeder(records: TaskBRecord[]): Map<string, TaskBRecord[]> {
  const map = new Map<string, TaskBRecord[]>();
  for (const r of records) {
    const list = map.get(r.feeder_id) ?? [];
    list.push(r);
    map.set(r.feeder_id, list);
  }
  for (const [, list] of map) {
    list.sort((a, b) => a.hour - b.hour);
  }
  return map;
}
