import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertOctagon, CheckCircle2, Info, ShieldAlert } from 'lucide-react';
import { useAppContext } from '../../app/AppContext';
import { getFeederService } from '../../services/feederService';
import type { RunTaskCPayload, TaskCRecord } from '../../types/domain';
import {
  DemoModeNotice,
  EmptyStatePanel,
  ErrorStatePanel,
  WorkspaceSkeleton,
} from '../../components/shared/StatePanels';
import { StationBalanceChart } from '../../components/charts/StationBalanceChart';
import { DispatchCanvas } from '../../components/dispatch/DispatchCanvas';
import {
  formatCost,
  formatHour,
  formatMw,
  summarizeFeederDispatch,
} from '../../utils/gridAnalytics';

export const SheddingOptimizationPage: React.FC = () => {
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

  const [taskC, setTaskC] = useState<RunTaskCPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedHour, setSelectedHour] = useState<number>(20);
  const [selectedFeederId, setSelectedFeederId] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedRunId || !selectedDate) {
      setTaskC(null);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    getFeederService(demoMode)
      .getTaskC(selectedRunId, selectedDate)
      .then((res) => {
        if (!cancelled) {
          setTaskC(res);
          // Default selection to an informative non-trivial cell (e.g., first shed or breaker cell)
          const interesting =
            res.records.find((r) => r.state === 'breaker_outage') ??
            res.records.find((r) => r.state === 'planned_shed') ??
            res.records[0];
          if (interesting) {
            setSelectedFeederId(interesting.feeder_id);
            setSelectedHour(interesting.hour);
          }
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : 'Unable to load Task C shedding plan and replay diagnostics'
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [demoMode, selectedRunId, selectedDate]);

  const scopedReplay = useMemo(() => {
    if (!taskC) return null;
    if (selectedStationId === 'ALL') return taskC.replay_network;
    return taskC.replay_by_station[selectedStationId] ?? taskC.replay_network;
  }, [taskC, selectedStationId]);

  const scopedPlans = useMemo(() => {
    if (!taskC) return [];
    if (selectedStationId === 'ALL') return taskC.evaluated_plans;
    return taskC.evaluated_plans_by_station[selectedStationId] ?? taskC.evaluated_plans;
  }, [taskC, selectedStationId]);

  const selectedFeederMeta = useMemo(() => {
    if (!overview || !selectedFeederId) return null;
    return overview.feeders.find((f) => f.feeder_id === selectedFeederId) ?? null;
  }, [overview, selectedFeederId]);

  const selectedFeederTimeline = useMemo(() => {
    if (!taskC || !selectedFeederId) return [];
    return taskC.records
      .filter((r) => r.feeder_id === selectedFeederId)
      .sort((a, b) => a.hour - b.hour);
  }, [taskC, selectedFeederId]);

  const selectedFeederStats = useMemo(
    () => summarizeFeederDispatch(selectedFeederTimeline),
    [selectedFeederTimeline]
  );

  const selectedCellRecord: TaskCRecord | null = useMemo(
    () => selectedFeederTimeline.find((r) => r.hour === selectedHour) ?? null,
    [selectedFeederTimeline, selectedHour]
  );

  const costBreakdownChartData = useMemo(() => {
    if (!scopedReplay) return [];
    return [
      { name: 'Unserved Load', value: scopedReplay.unserved_load_cost, fill: '#29B8C5' },
      { name: 'Overload', value: scopedReplay.overload_cost, fill: '#D85A57' },
      { name: 'Consec. >2h', value: scopedReplay.consecutive_outage_penalty, fill: '#E6AA40' },
      { name: 'Daily >6h', value: scopedReplay.daily_limit_penalty, fill: '#C98924' },
      { name: 'Critical Shed', value: scopedReplay.critical_shedding_penalty, fill: '#9A2D2A' },
    ];
  }, [scopedReplay]);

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
        <ErrorStatePanel
          title="Task C Optimization & Replay Data Unavailable"
          message={error}
        />
      </div>
    );
  }

  if (!overview || !taskC || !scopedReplay) {
    return (
      <div>
        <DemoModeNotice />
        <EmptyStatePanel
          title="No Task C Shedding Plan Loaded"
          description="Select a completed inference run to inspect the 24-hour dispatch canvas, replay cost decomposition, and evaluated plan comparison."
          actionLabel="Open Data & Runs"
          onAction={() => navigate('/data-runs')}
        />
      </div>
    );
  }

  const stationHourly =
    taskC.station_hourly[selectedStationId] ?? taskC.station_hourly.ALL ?? [];
  const stationLabel =
    selectedStationId === 'ALL'
      ? 'All 5 Grid Stations (LDC Network)'
      : overview.stations.find((s) => s.station_id === selectedStationId)?.station_name ??
        selectedStationId;

  const gridStroke = isDark ? '#223247' : '#E2E8EE';
  const axisColor = isDark ? '#7C91A8' : '#64768A';

  return (
    <div className="space-y-5">
      <DemoModeNotice />

      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-mono text-[#64768A] dark:text-[#7C91A8]">
            Task C — Intelligent Shedding Optimization & Exact 6-Rule Replay · Target Day {selectedDate}
          </p>
          <h2 className="mt-0.5 text-xl font-semibold text-[#101B2A] dark:text-[#E9EFF5]">
            Dispatch Planner & Replay Diagnostics — {stationLabel}
          </h2>
        </div>
        <div className="flex items-center gap-4 text-xs font-mono tabular-nums text-[#435468] dark:text-[#A9BACD]">
          <span>
            Total Replay Cost:{' '}
            <strong className="text-[#101B2A] dark:text-[#E9EFF5]">
              {formatCost(scopedReplay.total_cost)}
            </strong>
          </span>
          <span>
            Overload Events:{' '}
            <strong
              className={
                scopedReplay.overload_events > 0
                  ? 'text-[#B43C39] dark:text-[#E67976]'
                  : 'text-[#22795E] dark:text-[#4BB896]'
              }
            >
              {scopedReplay.overload_events}
            </strong>
          </span>
          <span>
            Planned Shed:{' '}
            <strong className="text-[#101B2A] dark:text-[#E9EFF5]">
              {scopedReplay.planned_shed_hours} fdr-h
            </strong>
          </span>
        </div>
      </div>

      {/* 11.1 Station Balance Panel */}
      <section className="rounded-md border border-[#D8E0E6] dark:border-[#223247] bg-white dark:bg-[#121D2D] p-4">
        <StationBalanceChart
          data={stationHourly}
          stationLabel={stationLabel}
          selectedHour={selectedHour}
          onSelectHour={setSelectedHour}
          height={250}
        />
      </section>

      {/* 11.2 & 11.3 Signature 24-Hour Dispatch Canvas + Feeder-Hour Diagnostic & Explanation Panel */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <div className="xl:col-span-8 min-w-0">
          <DispatchCanvas
            feeders={overview.feeders}
            records={taskC.records}
            stationFilter={selectedStationId}
            selectedHour={selectedHour}
            selectedFeederId={selectedFeederId}
            onSelectCell={(fid, h) => {
              setSelectedFeederId(fid);
              setSelectedHour(h);
            }}
            onSelectHour={setSelectedHour}
          />
        </div>

        {/* 11.3 + 11.6 Selected Feeder Timeline & Optimizer Explanation */}
        <aside
          aria-label="Selected feeder and hour dispatch diagnostics"
          className="xl:col-span-4 rounded-md border border-[#D8E0E6] dark:border-[#223247] bg-white dark:bg-[#121D2D] p-4 space-y-4"
        >
          {selectedFeederMeta && selectedCellRecord ? (
            <>
              <div className="pb-3 border-b border-[#EAEFF2] dark:border-[#1E2E43]">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <h3 className="text-base font-mono font-semibold text-[#101B2A] dark:text-[#E9EFF5]">
                      {selectedFeederMeta.feeder_id}
                    </h3>
                    <span className="font-mono text-xs text-[#64768A] dark:text-[#7C91A8]">
                      @ {formatHour(selectedCellRecord.hour)} PKT
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate(`/feeders?feeder=${selectedFeederMeta.feeder_id}`)}
                    className="text-xs font-medium text-[#178E9A] dark:text-[#53CCD7] hover:underline"
                  >
                    Profile →
                  </button>
                </div>

                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-[#435468] dark:text-[#A9BACD]">
                    {selectedFeederMeta.station_id} · {selectedFeederMeta.category} · Priority{' '}
                    <span className="font-mono">{selectedFeederMeta.priority_weight.toFixed(1)}</span>
                  </span>
                  {selectedFeederMeta.critical && (
                    <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-[#B57E1A] dark:text-[#F0BE63]">
                      <ShieldAlert className="w-3.5 h-3.5" />
                      Critical
                    </span>
                  )}
                </div>

                {/* Operational State Callout */}
                <div className="mt-3 p-2.5 rounded border border-[#EAEFF2] dark:border-[#223247] bg-[#F3F5F6] dark:bg-[#18263A] flex items-center justify-between">
                  <span className="text-xs text-[#64768A] dark:text-[#7C91A8]">
                    Operational State
                  </span>
                  <span
                    className={`inline-flex items-center gap-1.5 font-mono text-xs font-semibold ${
                      selectedCellRecord.state === 'breaker_outage'
                        ? 'text-[#B43C39] dark:text-[#E67976]'
                        : selectedCellRecord.state === 'planned_shed'
                          ? 'text-[#8E6110] dark:text-[#F0BE63]'
                          : selectedCellRecord.state === 'planned_on'
                            ? 'text-[#22795E] dark:text-[#4BB896]'
                            : 'text-[#64768A]'
                    }`}
                  >
                    {selectedCellRecord.state === 'breaker_outage' && (
                      <AlertOctagon className="w-3.5 h-3.5" />
                    )}
                    {selectedCellRecord.state === 'planned_on' && (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    )}
                    {selectedCellRecord.state === 'planned_shed'
                      ? 'PLANNED SHED (shed=1)'
                      : selectedCellRecord.state === 'breaker_outage'
                        ? 'BREAKER-CAUSED OUTAGE'
                        : selectedCellRecord.state === 'planned_on'
                          ? 'PLANNED ON (shed=0)'
                          : 'UNAVAILABLE'}
                  </span>
                </div>
              </div>

              {/* Cell-Level Authoritative Replay Diagnostics */}
              <dl className="space-y-1.5 text-xs font-mono tabular-nums">
                <div className="flex justify-between">
                  <dt className="font-sans text-[#64768A] dark:text-[#7C91A8]">Forecast demand (base)</dt>
                  <dd>{formatMw(selectedCellRecord.forecast_demand_mw)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="font-sans text-[#64768A] dark:text-[#7C91A8]">Pickup multiplier (1+0.12·min(k,3))</dt>
                  <dd
                    className={
                      selectedCellRecord.pickup_multiplier > 1.001
                        ? 'text-[#178E9A] dark:text-[#53CCD7] font-semibold'
                        : ''
                    }
                  >
                    {selectedCellRecord.pickup_multiplier.toFixed(2)}× (k={selectedCellRecord.planned_streak_k})
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="font-sans text-[#64768A] dark:text-[#7C91A8]">Effective served demand</dt>
                  <dd>{formatMw(selectedCellRecord.served_demand_mw)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="font-sans text-[#64768A] dark:text-[#7C91A8]">Hour unserved weighted cost</dt>
                  <dd className="font-semibold">
                    {formatCost(selectedCellRecord.unserved_weighted_cost)}
                  </dd>
                </div>
              </dl>

              {/* 24-Hour Feeder Summary Metrics */}
              <div className="pt-3 border-t border-[#EAEFF2] dark:border-[#1E2E43]">
                <p className="text-xs font-semibold text-[#101B2A] dark:text-[#E9EFF5] mb-2">
                  24-Hour Feeder Summary ({selectedFeederMeta.feeder_id})
                </p>
                <div className="grid grid-cols-2 gap-2 text-xs font-mono tabular-nums">
                  <div className="p-2 rounded bg-[#F3F5F6] dark:bg-[#18263A]">
                    <span className="font-sans text-[11px] text-[#64768A] dark:text-[#7C91A8] block">
                      Planned Shed
                    </span>
                    <span className="font-semibold">{selectedFeederStats.plannedShedHours} h</span>
                  </div>
                  <div className="p-2 rounded bg-[#F3F5F6] dark:bg-[#18263A]">
                    <span className="font-sans text-[11px] text-[#64768A] dark:text-[#7C91A8] block">
                      Breaker Loss
                    </span>
                    <span
                      className={`font-semibold ${
                        selectedFeederStats.breakerOutageHours > 0
                          ? 'text-[#B43C39] dark:text-[#E67976]'
                          : ''
                      }`}
                    >
                      {selectedFeederStats.breakerOutageHours} h
                    </span>
                  </div>
                  <div className="p-2 rounded bg-[#F3F5F6] dark:bg-[#18263A]">
                    <span className="font-sans text-[11px] text-[#64768A] dark:text-[#7C91A8] block">
                      Max Consec. Off
                    </span>
                    <span
                      className={`font-semibold ${
                        selectedFeederStats.maxConsecutiveOff > 2
                          ? 'text-[#B57E1A] dark:text-[#F0BE63]'
                          : ''
                      }`}
                    >
                      {selectedFeederStats.maxConsecutiveOff} h
                    </span>
                  </div>
                  <div className="p-2 rounded bg-[#F3F5F6] dark:bg-[#18263A]">
                    <span className="font-sans text-[11px] text-[#64768A] dark:text-[#7C91A8] block">
                      Day Cost Contrib.
                    </span>
                    <span className="font-semibold">
                      {formatCost(selectedFeederStats.totalUnservedWeightedCost)}
                    </span>
                  </div>
                </div>
              </div>

              {/* 11.6 Backend Optimization Explanation */}
              <div className="pt-3 border-t border-[#EAEFF2] dark:border-[#1E2E43] space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#101B2A] dark:text-[#E9EFF5]">
                  <Info className="w-3.5 h-3.5 text-[#29B8C5]" />
                  Optimizer Decision Diagnostic
                </div>
                {selectedCellRecord.optimizer_note ? (
                  <p className="text-xs text-[#435468] dark:text-[#A9BACD] leading-relaxed">
                    {selectedCellRecord.optimizer_note}
                  </p>
                ) : (
                  <p className="text-xs text-[#64768A] dark:text-[#7C91A8]">
                    No per-cell explanation metadata was returned by the backend optimizer.
                  </p>
                )}
                {selectedCellRecord.alternative_consequence && (
                  <p className="text-[11px] text-[#64768A] dark:text-[#7C91A8] p-2.5 rounded bg-[#F3F5F6] dark:bg-[#0E1726]">
                    <strong className="text-[#435468] dark:text-[#CBD7E3]">Alternative impact:</strong>{' '}
                    {selectedCellRecord.alternative_consequence}
                  </p>
                )}
              </div>
            </>
          ) : (
            <p className="text-xs text-[#64768A] dark:text-[#7C91A8]">
              Select any feeder-hour cell on the dispatch canvas to inspect its 24-hour timeline, pickup multiplier, and optimizer explanation.
            </p>
          )}
        </aside>
      </section>

      {/* 11.4 Replay Cost Decomposition + 11.5 Evaluated Plan Comparison */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
        {/* Replay Cost Breakdown */}
        <div className="xl:col-span-5 rounded-md border border-[#D8E0E6] dark:border-[#223247] bg-white dark:bg-[#121D2D] p-4 flex flex-col justify-between">
          <div>
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="text-sm font-semibold text-[#101B2A] dark:text-[#E9EFF5]">
                Exact Replay Cost Breakdown
              </h3>
              <span className="font-mono text-base font-semibold text-[#101B2A] dark:text-[#E9EFF5] tabular-nums">
                Total {formatCost(scopedReplay.total_cost)}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-[#64768A] dark:text-[#7C91A8]">
              Authoritative 6-rule replay output from backend evaluator ({selectedStationId === 'ALL' ? 'All 5 Stations' : selectedStationId})
            </p>

            <div className="mt-3 h-44 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={costBreakdownChartData}
                  layout="vertical"
                  margin={{ top: 4, right: 16, left: 10, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} horizontal={false} />
                  <XAxis
                    type="number"
                    tick={{ fill: axisColor, fontSize: 10, fontFamily: 'IBM Plex Mono' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={92}
                    tick={{ fill: axisColor, fontSize: 11, fontFamily: 'IBM Plex Sans' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    formatter={(val: number) => [formatCost(val), 'Replay Cost']}
                    contentStyle={{
                      backgroundColor: isDark ? '#101B2A' : '#FFFFFF',
                      borderColor: isDark ? '#324763' : '#BFCBD4',
                      fontSize: 12,
                      fontFamily: 'IBM Plex Mono',
                    }}
                  />
                  <Bar dataKey="value" radius={[0, 3, 3, 0]} barSize={16}>
                    {costBreakdownChartData.map((entry) => (
                      <Cell key={entry.name} fill={entry.fill} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <dl className="mt-3 pt-3 border-t border-[#EAEFF2] dark:border-[#1E2E43] grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs font-mono tabular-nums">
            <div className="flex justify-between">
              <dt className="font-sans text-[#64768A] dark:text-[#7C91A8]">Unserved load</dt>
              <dd>{formatCost(scopedReplay.unserved_load_cost)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="font-sans text-[#64768A] dark:text-[#7C91A8]">Overload cost</dt>
              <dd>{formatCost(scopedReplay.overload_cost)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="font-sans text-[#64768A] dark:text-[#7C91A8]">Daily &gt;6h penalty</dt>
              <dd>{formatCost(scopedReplay.daily_limit_penalty)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="font-sans text-[#64768A] dark:text-[#7C91A8]">Consec. &gt;2h penalty</dt>
              <dd>{formatCost(scopedReplay.consecutive_outage_penalty)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="font-sans text-[#64768A] dark:text-[#7C91A8]">Critical shed penalty</dt>
              <dd className="text-[#22795E] dark:text-[#4BB896]">
                {formatCost(scopedReplay.critical_shedding_penalty)}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="font-sans text-[#64768A] dark:text-[#7C91A8]">Pickup surge events</dt>
              <dd>{scopedReplay.pickup_events}</dd>
            </div>
          </dl>
        </div>

        {/* 11.5 Evaluated Plan Comparison */}
        <div className="xl:col-span-7 rounded-md border border-[#D8E0E6] dark:border-[#223247] bg-white dark:bg-[#121D2D] p-4 flex flex-col justify-between">
          <div>
            <h3 className="text-sm font-semibold text-[#101B2A] dark:text-[#E9EFF5]">
              Evaluated Plan Comparison
            </h3>
            <p className="mt-0.5 text-xs text-[#64768A] dark:text-[#7C91A8]">
              Side-by-side comparison of plans evaluated by the backend replay engine on {selectedDate}
            </p>

            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead className="bg-[#F3F5F6] dark:bg-[#162336] text-[#435468] dark:text-[#A9BACD]">
                  <tr>
                    <th scope="col" className="text-left px-3 py-2 font-semibold">Evaluated Plan</th>
                    <th scope="col" className="text-right px-2.5 py-2 font-semibold">Total Cost</th>
                    <th scope="col" className="text-right px-2.5 py-2 font-semibold">vs. No Shed</th>
                    <th scope="col" className="text-right px-2.5 py-2 font-semibold">Overload h</th>
                    <th scope="col" className="text-right px-2.5 py-2 font-semibold">Planned Shed</th>
                    <th scope="col" className="text-right px-2.5 py-2 font-semibold">Crit. Losses</th>
                    <th scope="col" className="text-right px-3 py-2 font-semibold">Penalties (5+6)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAEFF2] dark:divide-[#1E2E43]">
                  {scopedPlans.map((plan) => (
                    <tr
                      key={plan.plan_id}
                      className={
                        plan.is_recommended
                          ? 'bg-[#319B7A]/10 dark:bg-[#319B7A]/14'
                          : 'hover:bg-[#F3F5F6]/60 dark:hover:bg-[#18263A]/60'
                      }
                    >
                      <td className="px-3 py-2.5">
                        <div className="font-semibold text-[#101B2A] dark:text-[#E9EFF5]">
                          {plan.plan_name}
                          {plan.is_recommended && (
                            <span className="ml-2 font-mono text-[10px] text-[#22795E] dark:text-[#4BB896]">
                              RECOMMENDED
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-[#64768A] dark:text-[#7C91A8] mt-0.5">
                          {plan.description}
                        </p>
                      </td>
                      <td className="px-2.5 py-2.5 text-right font-mono font-semibold tabular-nums">
                        {formatCost(plan.total_cost)}
                      </td>
                      <td className="px-2.5 py-2.5 text-right font-mono tabular-nums text-[#22795E] dark:text-[#4BB896]">
                        {plan.reduction_vs_no_shed_pct !== null && plan.reduction_vs_no_shed_pct > 0
                          ? `−${plan.reduction_vs_no_shed_pct.toFixed(1)}%`
                          : 'Baseline'}
                      </td>
                      <td
                        className={`px-2.5 py-2.5 text-right font-mono font-semibold tabular-nums ${
                          plan.overload_hours > 2
                            ? 'text-[#B43C39] dark:text-[#E67976]'
                            : 'text-[#101B2A] dark:text-[#E9EFF5]'
                        }`}
                      >
                        {plan.overload_hours}
                      </td>
                      <td className="px-2.5 py-2.5 text-right font-mono tabular-nums">
                        {plan.planned_shed_hours} h
                      </td>
                      <td
                        className={`px-2.5 py-2.5 text-right font-mono tabular-nums ${
                          plan.critical_feeder_losses > 0
                            ? 'text-[#B43C39] dark:text-[#E67976]'
                            : 'text-[#22795E] dark:text-[#4BB896]'
                        }`}
                      >
                        {plan.critical_feeder_losses}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                        {formatCost(plan.daily_limit_penalty + plan.consecutive_outage_penalty)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <p className="mt-3 pt-3 border-t border-[#EAEFF2] dark:border-[#1E2E43] text-[11px] text-[#64768A] dark:text-[#7C91A8]">
            Operational note: Daily (&gt;6h) and consecutive (&gt;2h) shedding thresholds are priced soft penalties, not hard bans. Allowing a priced penalty is economically preferable to triggering a station breaker trip across critical feeders.
          </p>
        </div>
      </section>
    </div>
  );
};
