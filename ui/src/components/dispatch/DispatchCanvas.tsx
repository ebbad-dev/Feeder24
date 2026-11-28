import React, { useMemo, useState } from 'react';
import {
  AlertOctagon,
  Expand,
  Minimize2,
  Search,
  ShieldAlert,
} from 'lucide-react';
import type {
  DispatchCellState,
  FeederMetadata,
  TaskCRecord,
} from '../../types/domain';
import {
  filterFeeders,
  formatHour,
  summarizeFeederDispatch,
} from '../../utils/gridAnalytics';
import { InteractiveButton } from '../ui/MotionPrimitives';
import { InteractiveButton } from '../ui/MotionPrimitives';

interface DispatchCanvasProps {
  feeders: FeederMetadata[];
  records: TaskCRecord[];
  stationFilter: string; // 'ALL' or 'GS1'..'GS5'
  selectedHour: number;
  selectedFeederId: string | null;
  onSelectCell: (feederId: string, hour: number, record: TaskCRecord | null) => void;
  onSelectHour: (hour: number) => void;
  compact?: boolean;
  onRequestExpand?: () => void;
}

type SortKey = 'feeder_id' | 'shed_hours' | 'priority_weight' | 'unserved_cost';

const HOURS = Array.from({ length: 24 }, (_, i) => i);

export const DispatchCanvas: React.FC<DispatchCanvasProps> = ({
  feeders,
  records,
  stationFilter,
  selectedHour,
  selectedFeederId,
  onSelectCell,
  onSelectHour,
  compact = false,
  onRequestExpand,
}) => {
  const [search, setSearch] = useState('');
  const [localStation, setLocalStation] = useState<string>('ALL');
  const [criticalFilter, setCriticalFilter] = useState<'all' | 'critical' | 'non-critical'>('all');
  const [sortBy, setSortBy] = useState<SortKey>('feeder_id');
  const [isFullscreen, setIsFullscreen] = useState(false);

  const effectiveStation = stationFilter !== 'ALL' ? stationFilter : localStation;

  // Index records by feederId -> hour -> TaskCRecord
  const recordMatrix = useMemo(() => {
    const map = new Map<string, Map<number, TaskCRecord>>();
    for (const rec of records) {
      let row = map.get(rec.feeder_id);
      if (!row) {
        row = new Map<number, TaskCRecord>();
        map.set(rec.feeder_id, row);
      }
      row.set(rec.hour, rec);
    }
    return map;
  }, [records]);

  const feederStatsMap = useMemo(() => {
    const map = new Map<string, ReturnType<typeof summarizeFeederDispatch>>();
    for (const f of feeders) {
      const fRecs = Array.from(recordMatrix.get(f.feeder_id)?.values() ?? []);
      map.set(f.feeder_id, summarizeFeederDispatch(fRecs));
    }
    return map;
  }, [feeders, recordMatrix]);

  const stationIds = useMemo(() => {
    const set = new Set(feeders.map((f) => f.station_id));
    return Array.from(set).sort();
  }, [feeders]);

  const visibleFeeders = useMemo(() => {
    const filtered = filterFeeders(feeders, {
      stationId: effectiveStation,
      search,
      criticalFilter,
    });

    const sorted = [...filtered].sort((a, b) => {
      if (sortBy === 'feeder_id') {
        if (a.station_id !== b.station_id) return a.station_id.localeCompare(b.station_id);
        return a.feeder_id.localeCompare(b.feeder_id);
      }
      if (sortBy === 'priority_weight') {
        return b.priority_weight - a.priority_weight || a.feeder_id.localeCompare(b.feeder_id);
      }
      const statA = feederStatsMap.get(a.feeder_id);
      const statB = feederStatsMap.get(b.feeder_id);
      if (sortBy === 'shed_hours') {
        return (
          (statB?.plannedShedHours ?? 0) +
          (statB?.breakerOutageHours ?? 0) -
          ((statA?.plannedShedHours ?? 0) + (statA?.breakerOutageHours ?? 0))
        );
      }
      return (statB?.totalUnservedWeightedCost ?? 0) - (statA?.totalUnservedWeightedCost ?? 0);
    });

    return compact ? sorted.slice(0, 12) : sorted;
  }, [feeders, effectiveStation, search, criticalFilter, sortBy, feederStatsMap, compact]);

  // Group visible feeders by station when sorted by feeder_id
  const groupedRows = useMemo(() => {
    if (sortBy !== 'feeder_id') {
      return [{ stationId: null as string | null, items: visibleFeeders }];
    }
    const groups: Array<{ stationId: string | null; items: FeederMetadata[] }> = [];
    for (const f of visibleFeeders) {
      const last = groups[groups.length - 1];
      if (!last || last.stationId !== f.station_id) {
        groups.push({ stationId: f.station_id, items: [f] });
      } else {
        last.items.push(f);
      }
    }
    return groups;
  }, [visibleFeeders, sortBy]);

  const getCellPresentation = (
    state: DispatchCellState,
    pickupMultiplier: number
  ): { className: string; shortText: string; ariaState: string } => {
    switch (state) {
      case 'planned_on':
        return {
          className:
            pickupMultiplier > 1.001
              ? 'bg-[#29B8C5]/22 dark:bg-[#29B8C5]/28 text-[#0F5D66] dark:text-[#7DE0EA] border-[#29B8C5]/45'
              : 'bg-[#319B7A]/14 dark:bg-[#319B7A]/18 text-[#1E6A52] dark:text-[#6CD0B1] border-[#319B7A]/20',
          shortText: pickupMultiplier > 1.001 ? `${pickupMultiplier.toFixed(2)}×` : '',
          ariaState:
            pickupMultiplier > 1.001
              ? `Planned ON with ${pickupMultiplier.toFixed(2)}x cold-load pickup`
              : 'Planned ON',
        };
      case 'planned_shed':
        return {
          className:
            'bg-[#E6AA40] dark:bg-[#D19329] text-[#101B2A] font-semibold border-[#B57E1A]/40',
          shortText: 'OFF',
          ariaState: 'Planned Shedding (OFF)',
        };
      case 'breaker_outage':
        return {
          className:
            'pattern-breaker-outage text-white font-semibold border-[#9A2D2A]',
          shortText: 'BRK',
          ariaState: 'Breaker-Caused Outage (Station Overload)',
        };
      case 'unavailable':
      default:
        return {
          className:
            'pattern-unavailable text-[#64768A] dark:text-[#7C91A8] border-[#BFCBD4]/50 dark:border-[#324763]/60',
          shortText: '—',
          ariaState: 'Unavailable or unknown data',
        };
    }
  };

  const handleCellKeyDown = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    feederIndex: number,
    hour: number
  ) => {
    let nextFeeder = feederIndex;
    let nextHour = hour;
    if (e.key === 'ArrowRight') nextHour = Math.min(23, hour + 1);
    else if (e.key === 'ArrowLeft') nextHour = Math.max(0, hour - 1);
    else if (e.key === 'ArrowDown') nextFeeder = Math.min(visibleFeeders.length - 1, feederIndex + 1);
    else if (e.key === 'ArrowUp') nextFeeder = Math.max(0, feederIndex - 1);
    else return;

    e.preventDefault();
    const targetFeeder = visibleFeeders[nextFeeder];
    if (targetFeeder) {
      const rec = recordMatrix.get(targetFeeder.feeder_id)?.get(nextHour) ?? null;
      onSelectCell(targetFeeder.feeder_id, nextHour, rec);
      const btn = document.querySelector<HTMLButtonElement>(
        `[data-dispatch-cell="${targetFeeder.feeder_id}-${nextHour}"]`
      );
      btn?.focus();
    }
  };

  const canvasBody = (
    <div
      data-testid="dispatch-canvas"
      className={`saas-card flex flex-col rounded-2xl overflow-hidden ${
        isFullscreen ? 'h-full' : ''
      }`}
    >
      {/* Top Toolbar & Legend */}
      <div className="p-4 sm:p-5 border-b border-[#E2E8F0] dark:border-[#1E293B] space-y-3.5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="font-display text-sm font-semibold text-[#0F172A] dark:text-white">
              24-Hour Feeder Dispatch Canvas
            </h3>
            <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#94A3B8]">
              Showing {visibleFeeders.length} of {feeders.length} feeders across 24 hourly intervals (PKT) · Click any cell to inspect optimizer diagnostics
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {compact && onRequestExpand ? (
              <InteractiveButton variant="primary" size="sm" onClick={onRequestExpand}>
                <Expand className="w-3.5 h-3.5" />
                Open Full 40-Feeder Canvas
              </InteractiveButton>
            ) : (
              <InteractiveButton
                variant="secondary"
                size="sm"
                onClick={() => setIsFullscreen((v) => !v)}
                aria-label={isFullscreen ? 'Exit full-screen dispatch canvas' : 'Expand dispatch canvas full-screen'}
              >
                {isFullscreen ? (
                  <>
                    <Minimize2 className="w-3.5 h-3.5" />
                    Exit Full-Screen
                  </>
                ) : (
                  <>
                    <Expand className="w-3.5 h-3.5" />
                    Expand Full-Screen
                  </>
                )}
              </InteractiveButton>
            )}
          </div>
        </div>

        {/* Filter & Sort Controls (Hidden in compact overview mode for clarity) */}
        {!compact && (
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[180px] max-w-xs">
              <Search className="w-3.5 h-3.5 text-[#64768A] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                aria-label="Search feeder in dispatch canvas"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter feeder ID, category…"
                className="w-full h-8 pl-8 pr-2.5 rounded border border-[#D8E0E6] dark:border-[#2A3D56] bg-[#F3F5F6] dark:bg-[#18263A] text-xs text-[#101B2A] dark:text-[#E9EFF5] placeholder:text-[#64768A] focus:border-[#29B8C5] outline-none"
              />
            </div>

            {stationFilter === 'ALL' && (
              <select
                aria-label="Filter dispatch canvas by station"
                value={localStation}
                onChange={(e) => setLocalStation(e.target.value)}
                className="h-8 px-2.5 rounded border border-[#D8E0E6] dark:border-[#2A3D56] bg-[#F3F5F6] dark:bg-[#18263A] text-xs font-mono text-[#101B2A] dark:text-[#E9EFF5]"
              >
                <option value="ALL">All Stations</option>
                {stationIds.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            )}

            <select
              aria-label="Filter dispatch canvas by criticality"
              value={criticalFilter}
              onChange={(e) => setCriticalFilter(e.target.value as 'all' | 'critical' | 'non-critical')}
              className="h-8 px-2.5 rounded border border-[#D8E0E6] dark:border-[#2A3D56] bg-[#F3F5F6] dark:bg-[#18263A] text-xs text-[#101B2A] dark:text-[#E9EFF5]"
            >
              <option value="all">All Criticality</option>
              <option value="critical">Critical Feeders Only</option>
              <option value="non-critical">Sheddable (Non-Critical)</option>
            </select>

            <select
              aria-label="Sort dispatch canvas feeders"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortKey)}
              className="h-8 px-2.5 rounded border border-[#D8E0E6] dark:border-[#2A3D56] bg-[#F3F5F6] dark:bg-[#18263A] text-xs text-[#101B2A] dark:text-[#E9EFF5]"
            >
              <option value="feeder_id">Group by Station / Feeder ID</option>
              <option value="shed_hours">Sort: Off-Hours (High → Low)</option>
              <option value="unserved_cost">Sort: Replay Cost (High → Low)</option>
              <option value="priority_weight">Sort: Priority Weight</option>
            </select>
          </div>
        )}

        {/* Authoritative 4-State Legend + Criticality Indicator */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-[#435468] dark:text-[#A9BACD]">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3.5 h-3.5 rounded-[2px] bg-[#319B7A]/20 border border-[#319B7A]/40" />
            Planned ON
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3.5 h-3.5 rounded-[2px] bg-[#29B8C5]/28 border border-[#29B8C5]/60" />
            ON + Pickup Surge (1.12×–1.36×)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3.5 h-3.5 rounded-[2px] bg-[#E6AA40] border border-[#B57E1A]/50" />
            Planned SHED (shed=1)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3.5 h-3.5 rounded-[2px] pattern-breaker-outage border border-[#9A2D2A]" />
            Breaker-Caused Outage (Overload)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3.5 h-3.5 rounded-[2px] pattern-unavailable border border-[#BFCBD4]" />
            Unavailable Data
          </span>
          <span className="inline-flex items-center gap-1 text-[#B57E1A] dark:text-[#F0BE63]">
            <ShieldAlert className="w-3.5 h-3.5" />
            Critical Feeder (Cannot Shed)
          </span>
        </div>
      </div>

      {/* Scrollable 40 × 24 Matrix */}
      <div
        className={`overflow-auto relative ${
          isFullscreen ? 'flex-1' : compact ? 'max-h-[380px]' : 'max-h-[560px]'
        }`}
      >
        <table className="w-full border-collapse text-xs">
          <thead className="sticky top-0 z-20 bg-[#F3F5F6] dark:bg-[#162336]">
            <tr>
              <th
                scope="col"
                className="sticky left-0 z-30 bg-[#F3F5F6] dark:bg-[#162336] text-left px-2.5 py-2 border-b border-r border-[#D8E0E6] dark:border-[#223247] min-w-[144px] font-semibold text-[#101B2A] dark:text-[#E9EFF5]"
              >
                Feeder / Station
              </th>
              {HOURS.map((h) => {
                const isSelectedHour = h === selectedHour;
                return (
                  <th
                    key={h}
                    scope="col"
                    className={`p-0 border-b border-[#D8E0E6] dark:border-[#223247] min-w-[30px] ${
                      isSelectedHour ? 'bg-[#29B8C5]/18 dark:bg-[#29B8C5]/22' : ''
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectHour(h)}
                      aria-label={`Select hour ${formatHour(h)}`}
                      className={`w-full py-2 text-[11px] font-mono tabular-nums transition-colors ${
                        isSelectedHour
                          ? 'text-[#0E6D76] dark:text-[#7DE0EA] font-semibold'
                          : 'text-[#435468] dark:text-[#A9BACD] hover:text-[#101B2A] dark:hover:text-white'
                      }`}
                    >
                      {String(h).padStart(2, '0')}
                    </button>
                  </th>
                );
              })}
              <th
                scope="col"
                className="px-2.5 py-2 text-right border-b border-l border-[#D8E0E6] dark:border-[#223247] font-mono text-[11px] text-[#435468] dark:text-[#A9BACD] min-w-[66px]"
              >
                Off h
              </th>
            </tr>
          </thead>

          <tbody>
            {visibleFeeders.length === 0 ? (
              <tr>
                <td
                  colSpan={26}
                  className="py-10 text-center text-sm text-[#64768A] dark:text-[#7C91A8]"
                >
                  No feeders match the current search and filter criteria.
                </td>
              </tr>
            ) : (
              groupedRows.map((group, gIdx) => (
                <React.Fragment key={group.stationId ?? `flat-${gIdx}`}>
                  {group.stationId && (
                    <tr className="bg-[#EAEFF2]/80 dark:bg-[#0E1726]">
                      <td
                        colSpan={26}
                        className="sticky left-0 px-3 py-1.5 text-[11px] font-mono font-semibold text-[#435468] dark:text-[#9AB0C7] border-b border-[#D8E0E6] dark:border-[#223247]"
                      >
                        {group.stationId} · {group.items.length} Feeders
                      </td>
                    </tr>
                  )}

                  {group.items.map((feeder) => {
                    const globalIdx = visibleFeeders.findIndex(
                      (f) => f.feeder_id === feeder.feeder_id
                    );
                    const isRowSelected = selectedFeederId === feeder.feeder_id;
                    const fRow = recordMatrix.get(feeder.feeder_id);
                    const stats = feederStatsMap.get(feeder.feeder_id);
                    const totalOff = (stats?.plannedShedHours ?? 0) + (stats?.breakerOutageHours ?? 0);

                    return (
                      <tr
                        key={feeder.feeder_id}
                        className={`transition-colors ${
                          isRowSelected
                            ? 'bg-[#29B8C5]/8 dark:bg-[#29B8C5]/12'
                            : 'hover:bg-[#F3F5F6]/70 dark:hover:bg-[#18263A]/60'
                        }`}
                      >
                        {/* Sticky Feeder Identifier Column */}
                        <th
                          scope="row"
                          className={`sticky left-0 z-10 px-3 py-1.5 text-left border-b border-r border-[#EAEFF2] dark:border-[#1E2E43] font-normal ${
                            isRowSelected
                              ? 'bg-[#E6F6F8] dark:bg-[#173042]'
                              : 'bg-white dark:bg-[#121D2D]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() =>
                              onSelectCell(
                                feeder.feeder_id,
                                selectedHour,
                                fRow?.get(selectedHour) ?? null
                              )
                            }
                            className="w-full flex items-center justify-between gap-2 text-left"
                          >
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="font-mono font-semibold text-[#101B2A] dark:text-[#E9EFF5] tabular-nums">
                                {feeder.feeder_id}
                              </span>
                              {feeder.critical && (
                                <ShieldAlert
                                  className="w-3.5 h-3.5 text-[#B57E1A] dark:text-[#F0BE63] shrink-0"
                                  aria-label="Critical feeder"
                                />
                              )}
                              <span className="text-[11px] text-[#64768A] dark:text-[#7C91A8] truncate">
                                {feeder.station_id} · {feeder.category.slice(0, 3)}
                              </span>
                            </div>
                            <span className="font-mono text-[10px] text-[#64768A] dark:text-[#7C91A8] tabular-nums shrink-0">
                              w{feeder.priority_weight.toFixed(1)}
                            </span>
                          </button>
                        </th>

                        {/* 24 Hourly Operational Cells */}
                        {HOURS.map((h) => {
                          const rec = fRow?.get(h) ?? null;
                          const state: DispatchCellState = rec?.state ?? 'unavailable';
                          const pickup = rec?.pickup_multiplier ?? 1.0;
                          const pres = getCellPresentation(state, pickup);
                          const isCellSelected = isRowSelected && selectedHour === h;
                          const isColSelected = selectedHour === h;

                          return (
                            <td
                              key={h}
                              className={`p-[2px] border-b border-[#EAEFF2] dark:border-[#1E2E43] ${
                                isColSelected ? 'bg-[#29B8C5]/10 dark:bg-[#29B8C5]/12' : ''
                              }`}
                            >
                              <button
                                type="button"
                                data-dispatch-cell={`${feeder.feeder_id}-${h}`}
                                onClick={() => onSelectCell(feeder.feeder_id, h, rec)}
                                onKeyDown={(e) => handleCellKeyDown(e, globalIdx, h)}
                                title={`${feeder.feeder_id} (${feeder.station_id}) at ${formatHour(h)} — ${pres.ariaState}${
                                  rec ? ` | Forecast ${rec.forecast_demand_mw.toFixed(2)} MW` : ''
                                }`}
                                aria-label={`${feeder.feeder_id} at ${formatHour(h)}: ${pres.ariaState}`}
                                className={`w-full h-7 rounded-[2px] border text-[10px] font-mono tabular-nums flex items-center justify-center transition-transform duration-150 ${
                                  pres.className
                                } ${
                                  isCellSelected
                                    ? 'ring-2 ring-[#101B2A] dark:ring-white scale-[1.04] z-10 relative'
                                    : 'hover:opacity-90'
                                }`}
                              >
                                {state === 'breaker_outage' ? (
                                  <span className="inline-flex items-center gap-0.5">
                                    <AlertOctagon className="w-2.5 h-2.5" />
                                  </span>
                                ) : (
                                  pres.shortText
                                )}
                              </button>
                            </td>
                          );
                        })}

                        {/* Off-Hours Summary Column */}
                        <td className="px-2.5 py-1.5 text-right border-b border-l border-[#EAEFF2] dark:border-[#1E2E43] font-mono text-[11px] tabular-nums">
                          <span
                            className={
                              totalOff > 6
                                ? 'text-[#B43C39] dark:text-[#E67976] font-semibold'
                                : totalOff > 0
                                  ? 'text-[#101B2A] dark:text-[#E9EFF5]'
                                  : 'text-[#64768A] dark:text-[#7C91A8]'
                            }
                          >
                            {totalOff}h
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </React.Fragment>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );

  if (isFullscreen) {
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Full-screen 24-hour dispatch canvas"
        className="fixed inset-0 z-50 bg-[#0B121D]/75 p-4 lg:p-6 flex flex-col"
      >
        <div className="flex-1 min-h-0">{canvasBody}</div>
      </div>
    );
  }

  return canvasBody;
};
