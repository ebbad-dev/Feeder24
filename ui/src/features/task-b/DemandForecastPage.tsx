import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Search, ShieldAlert } from 'lucide-react';
import { useAppContext } from '../../app/AppContext';
import { getFeederService } from '../../services/feederService';
import type { TaskBRecord } from '../../types/domain';
import {
  DemoModeNotice,
  EmptyStatePanel,
  ErrorStatePanel,
  WorkspaceSkeleton,
} from '../../components/shared/StatePanels';
import { StationBalanceChart } from '../../components/charts/StationBalanceChart';
import {
  filterFeeders,
  formatHour,
  formatMw,
  groupTaskBByFeeder,
} from '../../utils/gridAnalytics';

export const DemandForecastPage: React.FC = () => {
  const {
    theme,
    demoMode,
    selectedRunId,
    selectedDate,
    selectedStationId,
    overview,
  } = useAppContext();

  const navigate = useNavigate();
  const isDark = theme === 'dark';

  const [records, setRecords] = useState<TaskBRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [selectedHour, setSelectedHour] = useState<number>(20);
  const [selectedFeederId, setSelectedFeederId] = useState<string>('F01');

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
      .getTaskB(selectedRunId, selectedDate)
      .then((res) => {
        if (!cancelled) setRecords(res);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to fetch Task B demand forecasts');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [demoMode, selectedRunId, selectedDate]);

  const byFeeder = useMemo(() => groupTaskBByFeeder(records), [records]);

  const visibleFeeders = useMemo(() => {
    if (!overview) return [];
    return filterFeeders(overview.feeders, {
      stationId: selectedStationId,
      search,
    });
  }, [overview, selectedStationId, search]);

  useEffect(() => {
    if (
      visibleFeeders.length > 0 &&
      !visibleFeeders.some((f) => f.feeder_id === selectedFeederId)
    ) {
      setSelectedFeederId(visibleFeeders[0].feeder_id);
    }
  }, [visibleFeeders, selectedFeederId]);

  const activeFeeder = useMemo(
    () => visibleFeeders.find((f) => f.feeder_id === selectedFeederId) ?? visibleFeeders[0] ?? null,
    [visibleFeeders, selectedFeederId]
  );

  const activeFeederSeries = useMemo(() => {
    if (!activeFeeder) return [];
    const list = byFeeder.get(activeFeeder.feeder_id) ?? [];
    return list.map((r) => ({
      ...r,
      hour_label: formatHour(r.hour),
    }));
  }, [activeFeeder, byFeeder]);

  const peakPoint = useMemo(() => {
    if (activeFeederSeries.length === 0) return null;
    return activeFeederSeries.reduce((best, cur) =>
      cur.demand_mw > best.demand_mw ? cur : best
    );
  }, [activeFeederSeries]);

  const hasIntervals = useMemo(
    () =>
      activeFeederSeries.some(
        (r) => typeof r.lower_bound_mw === 'number' && typeof r.upper_bound_mw === 'number'
      ),
    [activeFeederSeries]
  );

  if (loading) {
    return (
      <div>
        <DemoModeNotice />
        <WorkspaceSkeleton rows={5} />
      </div>
    );
  }

  if (error) {
    return (
      <div>
        <DemoModeNotice />
        <ErrorStatePanel title="Task B Demand Forecasts Unavailable" message={error} />
      </div>
    );
  }

  if (!overview || records.length === 0) {
    return (
      <div>
        <DemoModeNotice />
        <EmptyStatePanel
          title="No Task B Hourly Demand Forecasts Loaded"
          description="Select a completed inference run to explore unconstrained feeder demand forecasts and rated-capacity utilization."
          actionLabel="Open Data & Runs"
          onAction={() => navigate('/data-runs')}
        />
      </div>
    );
  }

  const stationHourly =
    overview.station_hourly[selectedStationId] ?? overview.station_hourly.ALL ?? [];
  const stationLabel =
    selectedStationId === 'ALL'
      ? 'All 5 Stations (Aggregate)'
      : overview.stations.find((s) => s.station_id === selectedStationId)?.station_name ??
        selectedStationId;

  const gridStroke = isDark ? '#223247' : '#E2E8EE';
  const axisColor = isDark ? '#7C91A8' : '#64768A';

  return (
    <div className="space-y-5">
      <DemoModeNotice />

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-mono text-[#64768A] dark:text-[#7C91A8]">
            Task B — Unconstrained Hourly Demand Forecasting (demand_mw) · Target Day {selectedDate}
          </p>
          <h2 className="mt-0.5 text-xl font-semibold text-[#101B2A] dark:text-[#E9EFF5]">
            Station Aggregate & Feeder Load Profiles
          </h2>
        </div>
        <p className="text-xs text-[#64768A] dark:text-[#7C91A8] max-w-md text-right">
          Forecast demand represents estimated load if the feeder remains energized throughout the hour (distinct from post-shedding planning load).
        </p>
      </div>

      {/* Main Station-Level 24h Demand vs Supply */}
      <section className="rounded-md border border-[#D8E0E6] dark:border-[#223247] bg-white dark:bg-[#121D2D] p-4">
        <StationBalanceChart
          data={stationHourly}
          stationLabel={stationLabel}
          selectedHour={selectedHour}
          onSelectHour={setSelectedHour}
          height={260}
        />
      </section>

      {/* Feeder Selector + Individual Feeder Forecast Drill-Down */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
        {/* Left: Feeder Selector with Rated Capacity Utilization */}
        <div className="xl:col-span-4 rounded-md border border-[#D8E0E6] dark:border-[#223247] bg-white dark:bg-[#121D2D] flex flex-col">
          <div className="p-3.5 border-b border-[#EAEFF2] dark:border-[#1E2E43] space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#101B2A] dark:text-[#E9EFF5]">
                Feeders ({visibleFeeders.length})
              </h3>
              <span className="text-[11px] font-mono text-[#64768A] dark:text-[#7C91A8]">
                Peak / Capacity
              </span>
            </div>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#64768A] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                aria-label="Search feeder for demand forecast"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search F01–F40 or category…"
                className="w-full h-8 pl-8 pr-2.5 rounded border border-[#D8E0E6] dark:border-[#2A3D56] bg-[#F3F5F6] dark:bg-[#18263A] text-xs"
              />
            </div>
          </div>

          <div className="overflow-y-auto max-h-[430px] divide-y divide-[#EAEFF2] dark:divide-[#1E2E43]">
            {visibleFeeders.map((f) => {
              const series = byFeeder.get(f.feeder_id) ?? [];
              const peakMw = series.length > 0 ? Math.max(...series.map((s) => s.demand_mw)) : 0;
              const maxUtil = series.length > 0 ? Math.max(...series.map((s) => s.utilization_pct)) : 0;
              const isSelected = activeFeeder?.feeder_id === f.feeder_id;

              return (
                <button
                  key={f.feeder_id}
                  type="button"
                  onClick={() => setSelectedFeederId(f.feeder_id)}
                  className={`w-full text-left px-3.5 py-2.5 transition-colors ${
                    isSelected
                      ? 'bg-[#29B8C5]/12 dark:bg-[#29B8C5]/16'
                      : 'hover:bg-[#F3F5F6]/70 dark:hover:bg-[#18263A]/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 font-mono font-semibold text-[#101B2A] dark:text-[#E9EFF5]">
                      {f.feeder_id}
                      {f.critical && (
                        <ShieldAlert
                          className="w-3.5 h-3.5 text-[#B57E1A] dark:text-[#F0BE63]"
                          aria-label="Critical feeder"
                        />
                      )}
                      <span className="font-normal text-[#64768A] dark:text-[#7C91A8]">
                        {f.station_id}
                      </span>
                    </span>
                    <span className="font-mono tabular-nums text-[#101B2A] dark:text-[#E9EFF5]">
                      {peakMw.toFixed(2)} / {f.rated_capacity_mw.toFixed(1)} MW
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center gap-2">
                    <div className="flex-1 h-1.5 rounded-xs bg-[#EAEFF2] dark:bg-[#18263A] overflow-hidden">
                      <div
                        className={`h-full transition-all ${
                          maxUtil >= 95
                            ? 'bg-[#D85A57]'
                            : maxUtil >= 82
                              ? 'bg-[#E6AA40]'
                              : 'bg-[#29B8C5]'
                        }`}
                        style={{ width: `${Math.min(100, maxUtil)}%` }}
                      />
                    </div>
                    <span className="font-mono text-[11px] tabular-nums text-[#435468] dark:text-[#A9BACD] w-11 text-right">
                      {maxUtil.toFixed(0)}%
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: Selected Feeder 24h Forecast Chart & Specs */}
        <div className="xl:col-span-8 rounded-md border border-[#D8E0E6] dark:border-[#223247] bg-white dark:bg-[#121D2D] p-4 flex flex-col justify-between">
          {activeFeeder ? (
            <>
              <div>
                <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[#EAEFF2] dark:border-[#1E2E43]">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-base font-mono font-semibold text-[#101B2A] dark:text-[#E9EFF5]">
                        {activeFeeder.feeder_id}
                      </h3>
                      <span className="text-xs text-[#435468] dark:text-[#A9BACD]">
                        {activeFeeder.station_id} · {activeFeeder.category} · Priority weight{' '}
                        <span className="font-mono">{activeFeeder.priority_weight.toFixed(1)}</span>
                      </span>
                      {activeFeeder.critical && (
                        <span className="text-xs font-mono font-semibold text-[#B57E1A] dark:text-[#F0BE63]">
                          · CRITICAL
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-[#64768A] dark:text-[#7C91A8]">
                      Rated capacity {formatMw(activeFeeder.rated_capacity_mw, 1)} · Transformer age{' '}
                      {activeFeeder.transformer_age_years} years · Loss band: {activeFeeder.loss_band}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => navigate(`/feeders?feeder=${activeFeeder.feeder_id}`)}
                    className="text-xs font-medium text-[#178E9A] dark:text-[#53CCD7] hover:underline"
                  >
                    Open Full Profile →
                  </button>
                </div>

                {/* Feeder KPI Strip */}
                <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-2.5 rounded border border-[#EAEFF2] dark:border-[#223247] bg-[#F3F5F6] dark:bg-[#18263A]">
                    <p className="text-[11px] text-[#64768A] dark:text-[#7C91A8]">Peak Forecast</p>
                    <p className="mt-0.5 text-sm font-mono font-semibold text-[#101B2A] dark:text-[#E9EFF5] tabular-nums">
                      {peakPoint ? formatMw(peakPoint.demand_mw) : '—'}
                    </p>
                  </div>
                  <div className="p-2.5 rounded border border-[#EAEFF2] dark:border-[#223247] bg-[#F3F5F6] dark:bg-[#18263A]">
                    <p className="text-[11px] text-[#64768A] dark:text-[#7C91A8]">Peak Hour (PKT)</p>
                    <p className="mt-0.5 text-sm font-mono font-semibold text-[#101B2A] dark:text-[#E9EFF5] tabular-nums">
                      {peakPoint ? formatHour(peakPoint.hour) : '—'}
                    </p>
                  </div>
                  <div className="p-2.5 rounded border border-[#EAEFF2] dark:border-[#223247] bg-[#F3F5F6] dark:bg-[#18263A]">
                    <p className="text-[11px] text-[#64768A] dark:text-[#7C91A8]">Max Capacity Util.</p>
                    <p
                      className={`mt-0.5 text-sm font-mono font-semibold tabular-nums ${
                        (peakPoint?.utilization_pct ?? 0) >= 95
                          ? 'text-[#B43C39] dark:text-[#E67976]'
                          : (peakPoint?.utilization_pct ?? 0) >= 82
                            ? 'text-[#B57E1A] dark:text-[#F0BE63]'
                            : 'text-[#22795E] dark:text-[#4BB896]'
                      }`}
                    >
                      {peakPoint ? `${peakPoint.utilization_pct.toFixed(1)}%` : '—'}
                    </p>
                  </div>
                  <div className="p-2.5 rounded border border-[#EAEFF2] dark:border-[#223247] bg-[#F3F5F6] dark:bg-[#18263A]">
                    <p className="text-[11px] text-[#64768A] dark:text-[#7C91A8]">Rated Capacity</p>
                    <p className="mt-0.5 text-sm font-mono font-semibold text-[#101B2A] dark:text-[#E9EFF5] tabular-nums">
                      {formatMw(activeFeeder.rated_capacity_mw, 1)}
                    </p>
                  </div>
                </div>

                {/* 24-Hour Feeder Forecast Chart */}
                <div className="mt-4 h-[290px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart
                      data={activeFeederSeries}
                      margin={{ top: 12, right: 16, left: 0, bottom: 4 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                      <XAxis
                        dataKey="hour_label"
                        tick={{ fill: axisColor, fontSize: 11, fontFamily: 'IBM Plex Mono' }}
                        axisLine={{ stroke: gridStroke }}
                        tickLine={false}
                        interval={2}
                      />
                      <YAxis
                        tick={{ fill: axisColor, fontSize: 11, fontFamily: 'IBM Plex Mono' }}
                        axisLine={false}
                        tickLine={false}
                        unit=" MW"
                        width={60}
                        domain={[0, Math.ceil(activeFeeder.rated_capacity_mw * 1.15)]}
                      />
                      <Tooltip
                        content={({ active, payload }) => {
                          if (!active || !payload || payload.length === 0) return null;
                          const pt = payload[0].payload as TaskBRecord & { hour_label: string };
                          return (
                            <div className="rounded border border-[#BFCBD4] dark:border-[#324763] bg-white dark:bg-[#101B2A] p-2.5 shadow-md text-xs font-mono tabular-nums">
                              <p className="font-semibold text-[#101B2A] dark:text-[#E9EFF5] mb-1">
                                {activeFeeder.feeder_id} · {pt.hour_label} PKT
                              </p>
                              <p className="text-[#178E9A] dark:text-[#53CCD7]">
                                Forecast demand: {formatMw(pt.demand_mw)}
                              </p>
                              {pt.historical_7d_median_mw !== null && (
                                <p className="text-[#64768A] dark:text-[#7C91A8]">
                                  7-day same-hour median: {formatMw(pt.historical_7d_median_mw)}
                                </p>
                              )}
                              <p className="text-[#435468] dark:text-[#A9BACD]">
                                Rated capacity util.: {pt.utilization_pct.toFixed(1)}%
                              </p>
                            </div>
                          );
                        }}
                      />
                      <ReferenceLine
                        y={activeFeeder.rated_capacity_mw}
                        stroke="#D85A57"
                        strokeDasharray="5 3"
                        label={{
                          value: `Rated ${activeFeeder.rated_capacity_mw.toFixed(1)} MW`,
                          fill: '#D85A57',
                          fontSize: 10,
                          fontFamily: 'IBM Plex Mono',
                          position: 'insideTopRight',
                        }}
                      />
                      <Area
                        type="monotone"
                        dataKey="demand_mw"
                        name="Forecast Demand (MW)"
                        stroke="#29B8C5"
                        strokeWidth={2.2}
                        fill="#29B8C5"
                        fillOpacity={isDark ? 0.16 : 0.12}
                        animationDuration={380}
                      />
                      <Line
                        type="monotone"
                        dataKey="historical_7d_median_mw"
                        name="7-Day Same-Hour Median"
                        stroke={isDark ? '#7C91A8' : '#64768A'}
                        strokeWidth={1.6}
                        strokeDasharray="4 4"
                        dot={false}
                        animationDuration={380}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Honest Uncertainty Disclosure */}
              <div className="mt-3 pt-3 border-t border-[#EAEFF2] dark:border-[#1E2E43] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#64768A] dark:text-[#7C91A8]">
                <div className="flex items-center gap-4">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 h-0.5 bg-[#29B8C5]" /> Forecast demand_mw
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 h-0.5 border-t border-dashed border-[#64768A]" /> 7d Historical Median
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 h-0.5 border-t border-dashed border-[#D85A57]" /> Rated Capacity
                  </span>
                </div>
                {!hasIntervals && (
                  <span className="font-mono">
                    Prediction intervals: Not reported by point-forecast model (uncertainty modeled via Task C residual scenarios)
                  </span>
                )}
              </div>
            </>
          ) : (
            <EmptyStatePanel
              title="No Feeder Selected"
              description="Choose a feeder from the list to inspect its 24-hour unconstrained demand forecast."
            />
          )}
        </div>
      </section>
    </div>
  );
};
