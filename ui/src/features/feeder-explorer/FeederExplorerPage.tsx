import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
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
import type { FeederDetailPayload } from '../../types/domain';
import {
  DemoModeNotice,
  EmptyStatePanel,
  ErrorStatePanel,
  WorkspaceSkeleton,
} from '../../components/shared/StatePanels';
import {
  classifyRiskBand,
  filterFeeders,
  formatCost,
  formatHour,
  formatMw,
  formatProbability,
  getRiskBandLabel,
} from '../../utils/gridAnalytics';

type ProfileTab = 'overview' | 'reliability' | 'demand' | 'dispatch' | 'economics';

export const FeederExplorerPage: React.FC = () => {
  const {
    theme,
    demoMode,
    selectedRunId,
    selectedDate,
    selectedStationId,
    overview,
  } = useAppContext();

  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const isDark = theme === 'dark';

  const [search, setSearch] = useState('');
  const [activeTab, setActiveTab] = useState<ProfileTab>('overview');
  const [detail, setDetail] = useState<FeederDetailPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const visibleFeeders = useMemo(() => {
    if (!overview) return [];
    return filterFeeders(overview.feeders, {
      stationId: selectedStationId,
      search,
    });
  }, [overview, selectedStationId, search]);

  const selectedFeederId = useMemo(() => {
    const param = searchParams.get('feeder');
    if (param && overview?.feeders.some((f) => f.feeder_id === param)) {
      return param;
    }
    return visibleFeeders[0]?.feeder_id ?? overview?.feeders[0]?.feeder_id ?? '';
  }, [searchParams, overview, visibleFeeders]);

  useEffect(() => {
    if (!selectedRunId || !selectedDate || !selectedFeederId) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    getFeederService(demoMode)
      .getFeederDetail(selectedRunId, selectedFeederId, selectedDate)
      .then((res) => {
        if (!cancelled) setDetail(res);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to load feeder profile');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [demoMode, selectedRunId, selectedDate, selectedFeederId]);

  const selectFeeder = (feederId: string) => {
    setSearchParams({ feeder: feederId });
  };

  if (!overview) {
    return (
      <div>
        <DemoModeNotice />
        <EmptyStatePanel
          title="No Run Loaded"
          description="Select a completed inference run to browse all 40 feeders across Lahore Distribution Company."
          actionLabel="Open Data & Runs"
          onAction={() => navigate('/data-runs')}
        />
      </div>
    );
  }

  const tabs: Array<{ id: ProfileTab; label: string }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'reliability', label: 'Reliability (Task A)' },
    { id: 'demand', label: 'Demand (Task B)' },
    { id: 'dispatch', label: 'Dispatch (Task C)' },
    { id: 'economics', label: 'Economics' },
  ];

  const gridStroke = isDark ? '#223247' : '#E2E8EE';
  const axisColor = isDark ? '#7C91A8' : '#64768A';

  return (
    <div className="space-y-5">
      <DemoModeNotice />

      <div>
        <p className="text-xs font-mono text-[#64768A] dark:text-[#7C91A8]">
          Asset Intelligence & Integrated Feeder Profile · Target Day {selectedDate}
        </p>
        <h2 className="mt-0.5 text-xl font-semibold text-[#101B2A] dark:text-[#E9EFF5]">
          Feeder Explorer
        </h2>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left Navigation Directory */}
        <aside className="lg:col-span-3 rounded-md border border-[#D8E0E6] dark:border-[#223247] bg-white dark:bg-[#121D2D]">
          <div className="p-3 border-b border-[#EAEFF2] dark:border-[#1E2E43]">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#64768A] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                aria-label="Search feeder directory"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search F01–F40…"
                className="w-full h-8 pl-8 pr-2.5 rounded border border-[#D8E0E6] dark:border-[#2A3D56] bg-[#F3F5F6] dark:bg-[#18263A] text-xs"
              />
            </div>
          </div>

          <div className="max-h-[580px] overflow-y-auto divide-y divide-[#EAEFF2] dark:divide-[#1E2E43]">
            {visibleFeeders.map((f) => {
              const active = f.feeder_id === selectedFeederId;
              return (
                <button
                  key={f.feeder_id}
                  type="button"
                  onClick={() => selectFeeder(f.feeder_id)}
                  className={`w-full text-left px-3.5 py-2.5 flex items-center justify-between text-xs transition-colors ${
                    active
                      ? 'bg-[#29B8C5]/12 dark:bg-[#29B8C5]/18 text-[#101B2A] dark:text-white font-semibold'
                      : 'hover:bg-[#F3F5F6]/70 dark:hover:bg-[#18263A]/60 text-[#435468] dark:text-[#A9BACD]'
                  }`}
                >
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono font-semibold text-[#101B2A] dark:text-[#E9EFF5]">
                      {f.feeder_id}
                    </span>
                    {f.critical && (
                      <ShieldAlert
                        className="w-3.5 h-3.5 text-[#B57E1A] dark:text-[#F0BE63]"
                        aria-label="Critical feeder"
                      />
                    )}
                    <span className="text-[11px] text-[#64768A] dark:text-[#7C91A8]">
                      {f.station_id} · {f.category}
                    </span>
                  </div>
                  <span className="font-mono text-[11px] tabular-nums">
                    {f.rated_capacity_mw}MW
                  </span>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Right Detailed Tabbed Profile */}
        <section className="lg:col-span-9 rounded-md border border-[#D8E0E6] dark:border-[#223247] bg-white dark:bg-[#121D2D]">
          {loading ? (
            <div className="p-5">
              <WorkspaceSkeleton rows={4} />
            </div>
          ) : error ? (
            <div className="p-5">
              <ErrorStatePanel title="Feeder Profile Unavailable" message={error} />
            </div>
          ) : !detail ? (
            <div className="p-5">
              <EmptyStatePanel
                title="No Feeder Selected"
                description="Choose a feeder from the directory on the left to inspect its metadata, reliability, demand, dispatch timeline, and economic impact."
              />
            </div>
          ) : (
            <div>
              {/* Profile Header */}
              <div className="p-5 border-b border-[#EAEFF2] dark:border-[#1E2E43] flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-lg font-mono font-semibold text-[#101B2A] dark:text-[#E9EFF5]">
                      {detail.feeder.feeder_id}
                    </h3>
                    <span className="text-xs font-mono text-[#64768A] dark:text-[#7C91A8]">
                      {detail.feeder.station_id} · 11 kV Distribution Feeder
                    </span>
                    {detail.feeder.critical && (
                      <span className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-[#B57E1A] dark:text-[#F0BE63]">
                        <ShieldAlert className="w-3.5 h-3.5" />
                        CRITICAL
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-[#435468] dark:text-[#A9BACD] capitalize">
                    {detail.feeder.category} load class · Priority weight{' '}
                    <span className="font-mono">{detail.feeder.priority_weight.toFixed(1)}</span> ·
                    Rated capacity{' '}
                    <span className="font-mono">{formatMw(detail.feeder.rated_capacity_mw, 1)}</span>
                  </p>
                </div>

                {/* Segmented Profile Tabs */}
                <div
                  role="tablist"
                  aria-label="Feeder profile sections"
                  className="flex flex-wrap items-center gap-1 p-1 rounded bg-[#F3F5F6] dark:bg-[#18263A]"
                >
                  {tabs.map((t) => (
                    <button
                      key={t.id}
                      role="tab"
                      type="button"
                      aria-selected={activeTab === t.id}
                      onClick={() => setActiveTab(t.id)}
                      className={`px-3 py-1.5 rounded text-xs font-medium transition-colors whitespace-nowrap ${
                        activeTab === t.id
                          ? 'bg-white dark:bg-[#101B2A] text-[#101B2A] dark:text-white shadow-xs'
                          : 'text-[#64768A] dark:text-[#A9BACD] hover:text-[#101B2A] dark:hover:text-white'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Tab Content */}
              <div className="p-5">
                {activeTab === 'overview' && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                    <div>
                      <h4 className="text-xs font-semibold text-[#101B2A] dark:text-[#E9EFF5] mb-3">
                        Asset Metadata
                      </h4>
                      <dl className="divide-y divide-[#EAEFF2] dark:divide-[#1E2E43] text-xs font-mono">
                        {[
                          ['Feeder Identifier', detail.feeder.feeder_id],
                          ['Grid Station', detail.feeder.station_id],
                          ['Category', detail.feeder.category],
                          ['Critical Status', detail.feeder.critical ? 'Yes (Cannot be intentionally shed)' : 'No (Sheddable)'],
                          ['Rated Capacity', formatMw(detail.feeder.rated_capacity_mw, 1)],
                          ['Transformer Age', `${detail.feeder.transformer_age_years} years`],
                          ['Loss Band', detail.feeder.loss_band],
                          ['Priority Weight', detail.feeder.priority_weight.toFixed(1)],
                          ['Commissioned Date', detail.feeder.commissioned_date],
                        ].map(([k, v]) => (
                          <div key={k} className="py-2 flex justify-between gap-4">
                            <dt className="font-sans text-[#64768A] dark:text-[#7C91A8]">{k}</dt>
                            <dd className="text-[#101B2A] dark:text-[#E9EFF5] capitalize">{v}</dd>
                          </div>
                        ))}
                      </dl>
                    </div>

                    <div className="space-y-3">
                      <h4 className="text-xs font-semibold text-[#101B2A] dark:text-[#E9EFF5]">
                        Target Day Snapshot ({detail.target_date})
                      </h4>
                      <div className="grid grid-cols-2 gap-3 font-mono tabular-nums">
                        <div className="p-3 rounded border border-[#EAEFF2] dark:border-[#223247] bg-[#F3F5F6] dark:bg-[#18263A]">
                          <p className="font-sans text-[11px] text-[#64768A] dark:text-[#7C91A8]">
                            Peak Forecast Load
                          </p>
                          <p className="mt-1 text-base font-semibold">
                            {formatMw(Math.max(...detail.task_b_hourly.map((h) => h.demand_mw), 0))}
                          </p>
                        </div>
                        <div className="p-3 rounded border border-[#EAEFF2] dark:border-[#223247] bg-[#F3F5F6] dark:bg-[#18263A]">
                          <p className="font-sans text-[11px] text-[#64768A] dark:text-[#7C91A8]">
                            Peak Trip Probability
                          </p>
                          <p className="mt-1 text-base font-semibold">
                            {formatProbability(
                              Math.max(...detail.task_a_blocks.map((b) => b.trip_prob), 0)
                            )}
                          </p>
                        </div>
                        <div className="p-3 rounded border border-[#EAEFF2] dark:border-[#223247] bg-[#F3F5F6] dark:bg-[#18263A]">
                          <p className="font-sans text-[11px] text-[#64768A] dark:text-[#7C91A8]">
                            Planned Shed / Breaker
                          </p>
                          <p className="mt-1 text-base font-semibold">
                            {detail.economics.planned_shed_hours}h / {detail.economics.breaker_outage_hours}h
                          </p>
                        </div>
                        <div className="p-3 rounded border border-[#EAEFF2] dark:border-[#223247] bg-[#F3F5F6] dark:bg-[#18263A]">
                          <p className="font-sans text-[11px] text-[#64768A] dark:text-[#7C91A8]">
                            Unserved Cost Contrib.
                          </p>
                          <p className="mt-1 text-base font-semibold">
                            {formatCost(detail.economics.total_unserved_weighted_cost)}
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {activeTab === 'reliability' && (
                  <div className="space-y-5">
                    <div>
                      <h4 className="text-xs font-semibold text-[#101B2A] dark:text-[#E9EFF5] mb-3">
                        Task A Predicted Trip Risk Across 6-Hour Blocks ({detail.target_date})
                      </h4>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                        {detail.task_a_blocks.map((blk) => {
                          const band = classifyRiskBand(blk.trip_prob, blk.threshold_used);
                          return (
                            <div
                              key={blk.block}
                              className="p-3.5 rounded border border-[#EAEFF2] dark:border-[#223247] bg-[#F3F5F6] dark:bg-[#18263A]"
                            >
                              <p className="font-mono text-xs text-[#64768A] dark:text-[#7C91A8]">
                                {blk.block}
                              </p>
                              <p className="mt-1.5 text-xl font-mono font-semibold tabular-nums text-[#101B2A] dark:text-[#E9EFF5]">
                                {formatProbability(blk.trip_prob)}
                              </p>
                              <p
                                className={`mt-1 text-xs font-mono ${
                                  blk.trip_flag === 1
                                    ? 'text-[#B43C39] dark:text-[#E67976] font-semibold'
                                    : 'text-[#22795E] dark:text-[#4BB896]'
                                }`}
                              >
                                trip_flag = {blk.trip_flag} · {getRiskBandLabel(band)}
                              </p>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <h4 className="text-xs font-semibold text-[#101B2A] dark:text-[#E9EFF5] mb-2">
                        Recent Historical Unplanned Trips
                      </h4>
                      <table className="w-full text-xs border-collapse">
                        <thead className="bg-[#F3F5F6] dark:bg-[#162336] text-[#435468] dark:text-[#A9BACD]">
                          <tr>
                            <th className="text-left px-3 py-2 font-semibold">Date</th>
                            <th className="text-left px-3 py-2 font-semibold">Block</th>
                            <th className="text-right px-3 py-2 font-semibold">Duration</th>
                            <th className="text-left px-3 py-2 font-semibold">Recorded Cause</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#EAEFF2] dark:divide-[#1E2E43]">
                          {detail.historical_trips.map((tr, i) => (
                            <tr key={i}>
                              <td className="px-3 py-2 font-mono">{tr.trip_date}</td>
                              <td className="px-3 py-2 font-mono">{tr.block}</td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums">
                                {tr.duration_minutes} min
                              </td>
                              <td className="px-3 py-2 text-[#435468] dark:text-[#A9BACD]">
                                {tr.cause}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {activeTab === 'demand' && (
                  <div className="space-y-4">
                    <div className="h-[280px] w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <ComposedChart
                          data={detail.task_b_hourly.map((h) => ({
                            ...h,
                            hour_label: formatHour(h.hour),
                          }))}
                          margin={{ top: 10, right: 16, left: 0, bottom: 4 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                          <XAxis
                            dataKey="hour_label"
                            tick={{ fill: axisColor, fontSize: 11, fontFamily: 'IBM Plex Mono' }}
                            interval={2}
                          />
                          <YAxis
                            tick={{ fill: axisColor, fontSize: 11, fontFamily: 'IBM Plex Mono' }}
                            unit=" MW"
                            width={58}
                          />
                          <Tooltip
                            contentStyle={{
                              backgroundColor: isDark ? '#101B2A' : '#FFFFFF',
                              borderColor: isDark ? '#324763' : '#BFCBD4',
                              fontSize: 12,
                              fontFamily: 'IBM Plex Mono',
                            }}
                          />
                          <ReferenceLine
                            y={detail.feeder.rated_capacity_mw}
                            stroke="#D85A57"
                            strokeDasharray="5 3"
                          />
                          <Area
                            type="monotone"
                            dataKey="demand_mw"
                            name="Forecast Demand (MW)"
                            stroke="#29B8C5"
                            fill="#29B8C5"
                            fillOpacity={0.14}
                            strokeWidth={2}
                          />
                          <Line
                            type="monotone"
                            dataKey="historical_7d_median_mw"
                            name="7d Median (MW)"
                            stroke={axisColor}
                            strokeDasharray="4 4"
                            dot={false}
                          />
                        </ComposedChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                )}

                {activeTab === 'dispatch' && (
                  <div className="space-y-4">
                    <p className="text-xs text-[#64768A] dark:text-[#7C91A8]">
                      24-hour operational dispatch schedule separating Planned ON, Planned SHED, and Breaker-Caused Outages with cold-load pickup multipliers.
                    </p>
                    <div className="grid grid-cols-4 sm:grid-cols-6 md:grid-cols-8 gap-2">
                      {detail.task_c_hourly.map((cell) => (
                        <div
                          key={cell.hour}
                          className={`p-2 rounded border text-center font-mono text-xs tabular-nums ${
                            cell.state === 'breaker_outage'
                              ? 'pattern-breaker-outage text-white border-[#9A2D2A]'
                              : cell.state === 'planned_shed'
                                ? 'bg-[#E6AA40] text-[#101B2A] border-[#B57E1A]'
                                : cell.pickup_multiplier > 1.001
                                  ? 'bg-[#29B8C5]/20 border-[#29B8C5]/60 text-[#0F5D66] dark:text-[#7DE0EA]'
                                  : 'bg-[#319B7A]/12 border-[#319B7A]/30 text-[#1E6A52] dark:text-[#6CD0B1]'
                          }`}
                        >
                          <div className="text-[10px] opacity-85">{formatHour(cell.hour)}</div>
                          <div className="font-semibold mt-0.5">
                            {cell.state === 'planned_shed'
                              ? 'SHED'
                              : cell.state === 'breaker_outage'
                                ? 'BRK'
                                : cell.pickup_multiplier > 1.001
                                  ? `${cell.pickup_multiplier.toFixed(2)}×`
                                  : 'ON'}
                          </div>
                          <div className="text-[10px] mt-0.5 opacity-85">
                            {cell.served_demand_mw.toFixed(1)}MW
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {activeTab === 'economics' && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <dl className="divide-y divide-[#EAEFF2] dark:divide-[#1E2E43] text-xs font-mono tabular-nums">
                      {[
                        ['Priority Weight', detail.economics.priority_weight.toFixed(1)],
                        ['Total Unserved-Load Cost', formatCost(detail.economics.total_unserved_weighted_cost)],
                        ['Station Replay Cost Share', `${detail.economics.station_cost_share_pct.toFixed(1)}%`],
                        ['Daily >6h Penalty Incurred', formatCost(detail.economics.daily_limit_penalty_incurred)],
                        ['Consecutive >2h Penalty Incurred', formatCost(detail.economics.consecutive_penalty_incurred)],
                        ['Cold-Load Pickup Events', String(detail.economics.pickup_events)],
                      ].map(([k, v]) => (
                        <div key={k} className="py-2.5 flex justify-between gap-4">
                          <dt className="font-sans text-[#64768A] dark:text-[#7C91A8]">{k}</dt>
                          <dd className="font-semibold text-[#101B2A] dark:text-[#E9EFF5]">{v}</dd>
                        </div>
                      ))}
                    </dl>
                    <div className="p-4 rounded border border-[#EAEFF2] dark:border-[#223247] bg-[#F3F5F6] dark:bg-[#18263A] text-xs text-[#435468] dark:text-[#A9BACD] space-y-2">
                      <h4 className="font-semibold text-[#101B2A] dark:text-[#E9EFF5]">
                        Economic Role in Station {detail.feeder.station_id}
                      </h4>
                      <p className="leading-relaxed">
                        {detail.feeder.critical
                          ? 'As a critical feeder (weight 10.0), this circuit is excluded from intentional shedding. Any unserved load cost occurs solely if a station-wide supply overload triggers the station breaker.'
                          : `With priority weight ${detail.feeder.priority_weight.toFixed(1)}, this feeder serves as a controllable balancing resource during supply shortages on ${detail.feeder.station_id}. Shedding is weighed against cold-load pickup surge (1 + 0.12·min(k,3)) and outage-duration penalties.`}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
