import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Download, Search, ShieldAlert, X } from 'lucide-react';
import { useAppContext } from '../../app/AppContext';
import { getFeederService } from '../../services/feederService';
import type { BlockIndex, FeederMetadata, TaskARecord } from '../../types/domain';
import {
  DemoModeNotice,
  EmptyStatePanel,
  ErrorStatePanel,
  WorkspaceSkeleton,
} from '../../components/shared/StatePanels';
import {
  TIME_BLOCKS,
  classifyRiskBand,
  filterFeeders,
  formatProbability,
  getRiskBandLabel,
  groupTaskAByFeeder,
  serializeToCsv,
} from '../../utils/gridAnalytics';

export const TripRiskPage: React.FC = () => {
  const {
    demoMode,
    selectedRunId,
    selectedDate,
    selectedStationId,
    overview,
  } = useAppContext();

  const navigate = useNavigate();
  const [records, setRecords] = useState<TaskARecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [criticalFilter, setCriticalFilter] = useState<'all' | 'critical' | 'non-critical'>('all');
  const [blockFilter, setBlockFilter] = useState<'all' | BlockIndex>('all');
  const [sortBy, setSortBy] = useState<'max_prob' | 'feeder_id'>('max_prob');
  const [selectedCell, setSelectedCell] = useState<{
    feeder: FeederMetadata;
    record: TaskARecord;
  } | null>(null);

  useEffect(() => {
    if (!selectedRunId || !selectedDate) {
      setRecords([]);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    getFeederService(demoMode)
      .getTaskA(selectedRunId, selectedDate)
      .then((res) => {
        if (!cancelled) setRecords(res);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to fetch Task A risk predictions');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [demoMode, selectedRunId, selectedDate]);

  const byFeeder = useMemo(() => groupTaskAByFeeder(records), [records]);

  const rows = useMemo(() => {
    const feeders = overview?.feeders ?? [];
    const filtered = filterFeeders(feeders, {
      stationId: selectedStationId,
      search,
      criticalFilter,
    });

    const enriched = filtered.map((feeder) => {
      const blocks = byFeeder.get(feeder.feeder_id) ?? {};
      const allBlocks = [blocks[0], blocks[1], blocks[2], blocks[3]].filter(Boolean) as TaskARecord[];
      const targetBlocks =
        blockFilter === 'all' ? allBlocks : blocks[blockFilter] ? [blocks[blockFilter]] : [];
      const maxProb = targetBlocks.length > 0 ? Math.max(...targetBlocks.map((b) => b.trip_prob)) : 0;
      const flaggedCount = targetBlocks.filter((b) => b.trip_flag === 1).length;
      const threshold = targetBlocks[0]?.threshold_used ?? 0.22;
      const band = classifyRiskBand(maxProb, threshold);
      return { feeder, blocks, maxProb, flaggedCount, band, threshold };
    });

    enriched.sort((a, b) => {
      if (sortBy === 'max_prob') {
        return b.maxProb - a.maxProb || a.feeder.feeder_id.localeCompare(b.feeder.feeder_id);
      }
      return a.feeder.feeder_id.localeCompare(b.feeder.feeder_id);
    });

    return enriched;
  }, [overview, selectedStationId, search, criticalFilter, blockFilter, sortBy, byFeeder]);

  const handleExportFiltered = () => {
    const headers = ['feeder_id', 'station_id', 'target_date', 'block', 'trip_prob', 'trip_flag', 'critical'];
    const csvRows: Array<Array<string | number>> = [];
    for (const row of rows) {
      for (let b = 0; b < 4; b++) {
        if (blockFilter !== 'all' && b !== blockFilter) continue;
        const rec = row.blocks[b];
        if (rec) {
          csvRows.push([
            rec.feeder_id,
            rec.station_id,
            rec.target_date,
            rec.block,
            rec.trip_prob.toFixed(4),
            rec.trip_flag,
            row.feeder.critical ? 1 : 0,
          ]);
        }
      }
    }
    const csv = serializeToCsv(headers, csvRows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `feeder24_task_a_filtered_${selectedDate}.csv`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const getCellStyle = (rec: TaskARecord) => {
    const band = classifyRiskBand(rec.trip_prob, rec.threshold_used);
    if (band === 'elevated') {
      return 'bg-[#D85A57]/18 dark:bg-[#D85A57]/26 border-[#D85A57]/55 text-[#9B2D2A] dark:text-[#F4A19E]';
    }
    if (band === 'moderate') {
      return 'bg-[#E6AA40]/18 dark:bg-[#E6AA40]/22 border-[#E6AA40]/55 text-[#875B0F] dark:text-[#F4CB7C]';
    }
    return 'bg-[#319B7A]/10 dark:bg-[#319B7A]/14 border-[#319B7A]/25 text-[#1E6A52] dark:text-[#6CD0B1]';
  };

  if (loading) {
    return (
      <div>
        <DemoModeNotice />
        <WorkspaceSkeleton rows={6} />
      </div>
    );
  }

  if (error) {
    return (
      <div>
        <DemoModeNotice />
        <ErrorStatePanel title="Task A Predictions Unavailable" message={error} />
      </div>
    );
  }

  if (!overview || records.length === 0) {
    return (
      <div>
        <DemoModeNotice />
        <EmptyStatePanel
          title="No Task A Trip-Risk Predictions Found"
          description="Select a completed inference run to view 6-hour block trip probabilities across all 40 feeders."
          actionLabel="Open Data & Runs"
          onAction={() => navigate('/data-runs')}
        />
      </div>
    );
  }

  const flaggedTotal = records.filter(
    (r) => r.trip_flag === 1 && (selectedStationId === 'ALL' || r.station_id === selectedStationId)
  ).length;
  const maxBlockProb = Math.max(
    ...records
      .filter((r) => selectedStationId === 'ALL' || r.station_id === selectedStationId)
      .map((r) => r.trip_prob),
    0
  );

  return (
    <div className="space-y-5">
      <DemoModeNotice />

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-mono text-[#64768A] dark:text-[#7C91A8]">
            Task A — Unplanned Trip Risk Classification · Target Day {selectedDate} · Frozen Threshold 0.22
          </p>
          <h2 className="mt-0.5 text-xl font-semibold text-[#101B2A] dark:text-[#E9EFF5]">
            40-Feeder × 4-Block Risk Matrix
          </h2>
        </div>

        <button
          type="button"
          onClick={handleExportFiltered}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded border border-[#BFCBD4] dark:border-[#324763] bg-white dark:bg-[#121D2D] text-xs font-medium text-[#101B2A] dark:text-[#E9EFF5] hover:bg-[#EAEFF2] dark:hover:bg-[#18263A]"
        >
          <Download className="w-3.5 h-3.5" />
          Export Filtered View (CSV)
        </button>
      </div>

      {/* Compact Analytical Summary Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-md border border-[#D8E0E6] dark:border-[#223247] bg-white dark:bg-[#121D2D] p-3.5">
          <p className="text-xs text-[#64768A] dark:text-[#7C91A8]">Blocks Flagged (trip_flag = 1)</p>
          <p className="mt-1 text-lg font-mono font-semibold text-[#B43C39] dark:text-[#E67976] tabular-nums">
            {flaggedTotal}{' '}
            <span className="text-xs font-sans font-normal text-[#64768A] dark:text-[#7C91A8]">
              of {rows.length * 4} displayed blocks
            </span>
          </p>
        </div>
        <div className="rounded-md border border-[#D8E0E6] dark:border-[#223247] bg-white dark:bg-[#121D2D] p-3.5">
          <p className="text-xs text-[#64768A] dark:text-[#7C91A8]">Highest Predicted Probability</p>
          <p className="mt-1 text-lg font-mono font-semibold text-[#101B2A] dark:text-[#E9EFF5] tabular-nums">
            {formatProbability(maxBlockProb)}
          </p>
        </div>
        <div className="rounded-md border border-[#D8E0E6] dark:border-[#223247] bg-white dark:bg-[#121D2D] p-3.5">
          <p className="text-xs text-[#64768A] dark:text-[#7C91A8]">Interpretation Note</p>
          <p className="mt-1 text-xs text-[#435468] dark:text-[#A9BACD]">
            Probabilities estimate unplanned trip likelihood per 6h block; elevated predicted risk is not a confirmed outage.
          </p>
        </div>
      </section>

      {/* Filters Toolbar */}
      <section className="rounded-md border border-[#D8E0E6] dark:border-[#223247] bg-white dark:bg-[#121D2D]">
        <div className="p-3.5 border-b border-[#EAEFF2] dark:border-[#1E2E43] space-y-2.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative min-w-[200px] max-w-xs flex-1">
              <Search className="w-3.5 h-3.5 text-[#64768A] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                aria-label="Search feeders in trip risk matrix"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search feeder ID or category…"
                className="w-full h-8 pl-8 pr-2.5 rounded border border-[#D8E0E6] dark:border-[#2A3D56] bg-[#F3F5F6] dark:bg-[#18263A] text-xs text-[#101B2A] dark:text-[#E9EFF5]"
              />
            </div>

            <select
              aria-label="Filter by feeder criticality"
              value={criticalFilter}
              onChange={(e) => setCriticalFilter(e.target.value as 'all' | 'critical' | 'non-critical')}
              className="h-8 px-2.5 rounded border border-[#D8E0E6] dark:border-[#2A3D56] bg-[#F3F5F6] dark:bg-[#18263A] text-xs"
            >
              <option value="all">All Criticality</option>
              <option value="critical">Critical Feeders Only</option>
              <option value="non-critical">Non-Critical Only</option>
            </select>

            <select
              aria-label="Filter by 6-hour time block"
              value={blockFilter}
              onChange={(e) =>
                setBlockFilter(e.target.value === 'all' ? 'all' : (Number(e.target.value) as BlockIndex))
              }
              className="h-8 px-2.5 rounded border border-[#D8E0E6] dark:border-[#2A3D56] bg-[#F3F5F6] dark:bg-[#18263A] text-xs font-mono"
            >
              <option value="all">All 4 Time Blocks</option>
              {TIME_BLOCKS.map((label, idx) => (
                <option key={label} value={idx}>
                  Block {idx} ({label})
                </option>
              ))}
            </select>

            <select
              aria-label="Sort feeders"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'max_prob' | 'feeder_id')}
              className="h-8 px-2.5 rounded border border-[#D8E0E6] dark:border-[#2A3D56] bg-[#F3F5F6] dark:bg-[#18263A] text-xs"
            >
              <option value="max_prob">Sort: Highest Risk First</option>
              <option value="feeder_id">Sort: Feeder ID (F01 → F40)</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-[11px] text-[#435468] dark:text-[#A9BACD]">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-[2px] bg-[#D85A57]/25 border border-[#D85A57]/60" />
              Elevated (≥ 22%, flag=1)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-[2px] bg-[#E6AA40]/25 border border-[#E6AA40]/60" />
              Moderate (12–21%)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-[2px] bg-[#319B7A]/15 border border-[#319B7A]/35" />
              Lower (&lt; 12%)
            </span>
          </div>
        </div>

        {/* 40 × 4 Risk Matrix Table */}
        <div className="overflow-x-auto max-h-[600px]">
          <table className="w-full text-xs border-collapse">
            <thead className="sticky top-0 z-10 bg-[#F3F5F6] dark:bg-[#162336] text-[#435468] dark:text-[#A9BACD]">
              <tr>
                <th scope="col" className="text-left px-4 py-2.5 font-semibold border-b border-[#D8E0E6] dark:border-[#223247]">
                  Feeder ID
                </th>
                <th scope="col" className="text-left px-3 py-2.5 font-semibold border-b border-[#D8E0E6] dark:border-[#223247]">
                  Station
                </th>
                {TIME_BLOCKS.map((blk, idx) =>
                  blockFilter === 'all' || blockFilter === idx ? (
                    <th
                      key={blk}
                      scope="col"
                      className="text-center px-2 py-2.5 font-mono font-semibold border-b border-[#D8E0E6] dark:border-[#223247] min-w-[112px]"
                    >
                      {blk}
                    </th>
                  ) : null
                )}
                <th scope="col" className="text-left px-3 py-2.5 font-semibold border-b border-[#D8E0E6] dark:border-[#223247]">
                  Criticality
                </th>
                <th scope="col" className="text-left px-4 py-2.5 font-semibold border-b border-[#D8E0E6] dark:border-[#223247]">
                  Risk Summary
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EAEFF2] dark:divide-[#1E2E43]">
              {rows.map((row) => (
                <tr key={row.feeder.feeder_id} className="hover:bg-[#F3F5F6]/50 dark:hover:bg-[#18263A]/50">
                  <td className="px-4 py-2 font-mono font-semibold text-[#101B2A] dark:text-[#E9EFF5]">
                    <button
                      type="button"
                      onClick={() => navigate(`/feeders?feeder=${row.feeder.feeder_id}`)}
                      className="hover:text-[#178E9A] dark:hover:text-[#53CCD7] hover:underline"
                    >
                      {row.feeder.feeder_id}
                    </button>
                  </td>
                  <td className="px-3 py-2 font-mono text-[#435468] dark:text-[#A9BACD]">
                    {row.feeder.station_id}
                  </td>
                  {([0, 1, 2, 3] as BlockIndex[]).map((bIdx) => {
                    if (blockFilter !== 'all' && blockFilter !== bIdx) return null;
                    const rec = row.blocks[bIdx];
                    if (!rec) {
                      return (
                        <td key={bIdx} className="px-2 py-1.5 text-center font-mono text-[#64768A]">
                          —
                        </td>
                      );
                    }
                    const isSelected =
                      selectedCell?.record.feeder_id === rec.feeder_id &&
                      selectedCell?.record.block_index === rec.block_index;

                    return (
                      <td key={bIdx} className="px-1.5 py-1.5">
                        <button
                          type="button"
                          onClick={() => setSelectedCell({ feeder: row.feeder, record: rec })}
                          aria-label={`Inspect ${rec.feeder_id} block ${rec.block}, probability ${formatProbability(rec.trip_prob)}, flag ${rec.trip_flag}`}
                          className={`w-full px-2 py-1.5 rounded-[3px] border font-mono tabular-nums flex items-center justify-between transition-all ${getCellStyle(
                            rec
                          )} ${isSelected ? 'ring-2 ring-[#29B8C5]' : 'hover:opacity-90'}`}
                        >
                          <span className="font-semibold">{formatProbability(rec.trip_prob)}</span>
                          <span className="text-[10px] opacity-85">
                            {rec.trip_flag === 1 ? 'FLG 1' : '0'}
                          </span>
                        </button>
                      </td>
                    );
                  })}
                  <td className="px-3 py-2">
                    {row.feeder.critical ? (
                      <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-[#B57E1A] dark:text-[#F0BE63]">
                        <ShieldAlert className="w-3.5 h-3.5" />
                        Critical
                      </span>
                    ) : (
                      <span className="text-[#64768A] dark:text-[#7C91A8]">Standard</span>
                    )}
                  </td>
                  <td className="px-4 py-2 text-[#435468] dark:text-[#A9BACD]">
                    <span>{getRiskBandLabel(row.band)}</span>
                    {row.flaggedCount > 0 && (
                      <span className="ml-1.5 font-mono text-[11px] text-[#B43C39] dark:text-[#E67976]">
                        · {row.flaggedCount} flagged
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Side Detail Drawer on Cell Click */}
      {selectedCell && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Trip risk inspection for ${selectedCell.feeder.feeder_id}`}
          className="fixed inset-0 z-50 flex justify-end bg-[#101B2A]/50"
        >
          <button
            type="button"
            aria-label="Close detail drawer"
            className="flex-1"
            onClick={() => setSelectedCell(null)}
          />
          <div className="w-full max-w-md bg-white dark:bg-[#121D2D] border-l border-[#D8E0E6] dark:border-[#223247] h-full overflow-y-auto p-5 flex flex-col justify-between shadow-xl">
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-3 pb-3 border-b border-[#EAEFF2] dark:border-[#1E2E43]">
                <div>
                  <p className="text-xs font-mono text-[#64768A] dark:text-[#7C91A8]">
                    Task A Cell Diagnostics · {selectedCell.record.target_date}
                  </p>
                  <h3 className="mt-0.5 text-lg font-mono font-semibold text-[#101B2A] dark:text-[#E9EFF5]">
                    {selectedCell.feeder.feeder_id} · {selectedCell.record.block}
                  </h3>
                  <p className="text-xs text-[#435468] dark:text-[#A9BACD]">
                    Station {selectedCell.feeder.station_id} · {selectedCell.feeder.category} ·{' '}
                    {selectedCell.feeder.critical ? 'Critical feeder' : 'Standard feeder'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedCell(null)}
                  aria-label="Close trip risk drawer"
                  className="p-1.5 rounded text-[#64768A] hover:bg-[#EAEFF2] dark:hover:bg-[#18263A]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Probability vs Binary Decision */}
              <div className="grid grid-cols-2 gap-3">
                <div className="p-3 rounded border border-[#EAEFF2] dark:border-[#223247] bg-[#F3F5F6] dark:bg-[#18263A]">
                  <p className="text-[11px] text-[#64768A] dark:text-[#7C91A8]">
                    Predicted Trip Probability
                  </p>
                  <p className="mt-1 text-xl font-mono font-semibold text-[#101B2A] dark:text-[#E9EFF5] tabular-nums">
                    {formatProbability(selectedCell.record.trip_prob)}
                  </p>
                </div>
                <div className="p-3 rounded border border-[#EAEFF2] dark:border-[#223247] bg-[#F3F5F6] dark:bg-[#18263A]">
                  <p className="text-[11px] text-[#64768A] dark:text-[#7C91A8]">
                    Binary Flag (≥ {selectedCell.record.threshold_used})
                  </p>
                  <p
                    className={`mt-1 text-xl font-mono font-semibold tabular-nums ${
                      selectedCell.record.trip_flag === 1
                        ? 'text-[#B43C39] dark:text-[#E67976]'
                        : 'text-[#22795E] dark:text-[#4BB896]'
                    }`}
                  >
                    trip_flag = {selectedCell.record.trip_flag}
                  </p>
                </div>
              </div>

              <p className="text-xs text-[#435468] dark:text-[#A9BACD] p-3 rounded border border-[#EAEFF2] dark:border-[#223247]">
                Category:{' '}
                <strong className="text-[#101B2A] dark:text-[#E9EFF5]">
                  {getRiskBandLabel(
                    classifyRiskBand(
                      selectedCell.record.trip_prob,
                      selectedCell.record.threshold_used
                    )
                  )}
                </strong>
                . Model output represents calibrated likelihood of an unplanned trip during this 6-hour interval, not a confirmed outage.
              </p>

              {/* Permitted Context & Historical Risk */}
              <div>
                <h4 className="text-xs font-semibold text-[#101B2A] dark:text-[#E9EFF5] mb-2">
                  Permitted Input Context (7-Day History & 00:00 Snapshot)
                </h4>
                <dl className="space-y-1.5 text-xs font-mono tabular-nums">
                  <div className="flex justify-between py-1 border-b border-[#EAEFF2] dark:border-[#1E2E43]">
                    <dt className="font-sans text-[#64768A] dark:text-[#7C91A8]">90-day historical trip rate</dt>
                    <dd>
                      {selectedCell.record.historical_trip_rate_90d !== null
                        ? formatProbability(selectedCell.record.historical_trip_rate_90d)
                        : 'Not reported'}
                    </dd>
                  </div>
                  <div className="flex justify-between py-1 border-b border-[#EAEFF2] dark:border-[#1E2E43]">
                    <dt className="font-sans text-[#64768A] dark:text-[#7C91A8]">Unplanned trips (prior 7d)</dt>
                    <dd>{selectedCell.record.recent_trips_7d ?? 'Not reported'}</dd>
                  </div>
                  <div className="flex justify-between py-1 border-b border-[#EAEFF2] dark:border-[#1E2E43]">
                    <dt className="font-sans text-[#64768A] dark:text-[#7C91A8]">complaints_24h (00:00 snapshot)</dt>
                    <dd>{selectedCell.record.complaints_24h_snapshot ?? 'Not reported'}</dd>
                  </div>
                  <div className="flex justify-between py-1 border-b border-[#EAEFF2] dark:border-[#1E2E43]">
                    <dt className="font-sans text-[#64768A] dark:text-[#7C91A8]">Forecast temperature / rain</dt>
                    <dd>
                      {selectedCell.record.weather_temp_c !== null
                        ? `${selectedCell.record.weather_temp_c}°C`
                        : '—'}{' '}
                      /{' '}
                      {selectedCell.record.weather_rain_mm !== null
                        ? `${selectedCell.record.weather_rain_mm} mm`
                        : '—'}
                    </dd>
                  </div>
                  <div className="flex justify-between py-1">
                    <dt className="font-sans text-[#64768A] dark:text-[#7C91A8]">Model artifact</dt>
                    <dd>{selectedCell.record.model_version}</dd>
                  </div>
                </dl>
              </div>

              {/* Backend-Returned Feature Attribution (Never Fabricated if Absent) */}
              <div>
                <h4 className="text-xs font-semibold text-[#101B2A] dark:text-[#E9EFF5] mb-2">
                  Backend Feature Attribution
                </h4>
                {selectedCell.record.feature_attributions &&
                selectedCell.record.feature_attributions.length > 0 ? (
                  <div className="space-y-2">
                    {selectedCell.record.feature_attributions.map((attr) => (
                      <div
                        key={attr.feature}
                        className="flex items-center justify-between text-xs font-mono py-1.5 px-2.5 rounded bg-[#F3F5F6] dark:bg-[#18263A]"
                      >
                        <div>
                          <span className="text-[#101B2A] dark:text-[#E9EFF5]">{attr.feature}</span>
                          <span className="ml-2 text-[#64768A] dark:text-[#7C91A8]">
                            ({attr.value})
                          </span>
                        </div>
                        <span
                          className={`tabular-nums font-semibold ${
                            attr.contribution >= 0
                              ? 'text-[#B43C39] dark:text-[#E67976]'
                              : 'text-[#22795E] dark:text-[#4BB896]'
                          }`}
                        >
                          {attr.contribution >= 0 ? '+' : ''}
                          {attr.contribution.toFixed(3)}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-[#64768A] dark:text-[#7C91A8]">
                    Feature-attribution diagnostics were not returned by the backend for this run.
                  </p>
                )}
              </div>
            </div>

            <div className="pt-4 mt-4 border-t border-[#EAEFF2] dark:border-[#1E2E43]">
              <button
                type="button"
                onClick={() => navigate(`/feeders?feeder=${selectedCell.feeder.feeder_id}`)}
                className="w-full py-2 rounded bg-[#101B2A] text-white dark:bg-[#29B8C5] dark:text-[#0B121D] text-xs font-semibold hover:opacity-90"
              >
                Open Full Feeder Profile ({selectedCell.feeder.feeder_id})
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
