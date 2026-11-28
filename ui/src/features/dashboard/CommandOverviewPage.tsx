import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowRight, ShieldAlert } from 'lucide-react';
import { useAppContext } from '../../app/AppContext';
import { getFeederService } from '../../services/feederService';
import type { RunTaskCPayload } from '../../types/domain';
import {
  DemoModeNotice,
  EmptyStatePanel,
  ErrorStatePanel,
  WorkspaceSkeleton,
} from '../../components/shared/StatePanels';
import { StationBalanceChart } from '../../components/charts/StationBalanceChart';
import { StationSchematic } from '../../components/shared/StationSchematic';
import { DispatchCanvas } from '../../components/dispatch/DispatchCanvas';
import { InteractiveButton, SAAS_EASE } from '../../components/ui/MotionPrimitives';
import {
  formatCost,
  formatHour,
  formatMw,
  formatMwh,
} from '../../utils/gridAnalytics';

export const CommandOverviewPage: React.FC = () => {
  const {
    demoMode,
    selectedRunId,
    selectedDate,
    selectedStationId,
    setSelectedStationId,
    overview,
    overviewLoading,
    overviewError,
    refreshOverview,
  } = useAppContext();

  const navigate = useNavigate();
  const [selectedHour, setSelectedHour] = useState<number>(20);
  const [selectedFeederId, setSelectedFeederId] = useState<string | null>(null);
  const [taskC, setTaskC] = useState<RunTaskCPayload | null>(null);

  useEffect(() => {
    if (!selectedRunId || !selectedDate || !overview) {
      setTaskC(null);
      return;
    }
    let cancelled = false;
    const svc = getFeederService(demoMode);
    svc
      .getTaskC(selectedRunId, selectedDate)
      .then((res) => {
        if (!cancelled) setTaskC(res);
      })
      .catch(() => {
        if (!cancelled) setTaskC(null);
      });
    return () => {
      cancelled = true;
    };
  }, [demoMode, selectedRunId, selectedDate, overview]);

  const activeStation = useMemo(() => {
    if (!overview || selectedStationId === 'ALL') return null;
    return overview.stations.find((s) => s.station_id === selectedStationId) ?? null;
  }, [overview, selectedStationId]);

  const activeHourly = useMemo(() => {
    if (!overview) return [];
    return overview.station_hourly[selectedStationId] ?? overview.station_hourly.ALL ?? [];
  }, [overview, selectedStationId]);

  const selectedHourPoint = useMemo(
    () => activeHourly.find((p) => p.hour === selectedHour) ?? activeHourly[20] ?? null,
    [activeHourly, selectedHour]
  );

  const scopedKpis = useMemo(() => {
    if (!overview) return null;
    if (!activeStation) {
      return {
        forecastMwh: overview.network_kpis.aggregate_forecast_demand_mwh,
        forecastPeakMw: overview.network_kpis.peak_forecast_demand_mw,
        supplyMwh: overview.network_kpis.available_grid_supply_mwh,
        minHeadroomMw: overview.network_kpis.min_supply_headroom_mw,
        capacityGapMwh: overview.network_kpis.forecast_capacity_gap_mwh,
        elevatedRiskCount: overview.network_kpis.feeders_elevated_trip_risk,
        flaggedBlocks: overview.network_kpis.flagged_risk_blocks,
        plannedShedHours: overview.network_kpis.planned_shed_hours,
        breakerLossHours: overview.network_kpis.breaker_loss_hours,
        replayCost: overview.network_kpis.expected_replay_cost,
      };
    }
    const gapMwh =
      Math.round(
        activeHourly.reduce(
          (acc, pt) => acc + Math.max(0, pt.forecast_demand_mw - pt.available_supply_mw),
          0
        ) * 10
      ) / 10;

    return {
      forecastMwh: activeStation.forecast_demand_total_mwh,
      forecastPeakMw: activeStation.forecast_demand_peak_mw,
      supplyMwh: activeStation.available_supply_total_mwh,
      minHeadroomMw: activeStation.remaining_headroom_min_mw,
      capacityGapMwh: gapMwh,
      elevatedRiskCount: activeStation.elevated_risk_blocks,
      flaggedBlocks: activeStation.elevated_risk_blocks,
      plannedShedHours: activeStation.planned_shed_feeder_hours,
      breakerLossHours: activeStation.breaker_loss_feeder_hours,
      replayCost: activeStation.replay_cost,
    };
  }, [overview, activeStation, activeHourly]);

  const hourAffectedFeeders = useMemo(() => {
    if (!taskC) return [];
    return taskC.records.filter(
      (r) =>
        r.hour === selectedHour &&
        (selectedStationId === 'ALL' || r.station_id === selectedStationId) &&
        (r.state === 'planned_shed' || r.state === 'breaker_outage')
    );
  }, [taskC, selectedHour, selectedStationId]);

  if (overviewLoading) {
    return (
      <div>
        <DemoModeNotice />
        <WorkspaceSkeleton rows={5} />
      </div>
    );
  }

  if (overviewError) {
    return (
      <div>
        <DemoModeNotice />
        <ErrorStatePanel
          title="Unable to Load Day-Ahead Overview"
          message={overviewError}
          onRetry={() => void refreshOverview()}
        />
      </div>
    );
  }

  if (!overview || !scopedKpis) {
    return (
      <div>
        <DemoModeNotice />
        <EmptyStatePanel
          title="No Completed Inference Run Selected"
          description="Upload an LDC dataset archive in Data & Runs or select a completed run to inspect next-day distribution forecasts and dispatch recommendations."
          actionLabel="Open Data & Runs"
          onAction={() => navigate('/data-runs')}
        />
      </div>
    );
  }

  const stationLabel = activeStation
    ? `${activeStation.station_id} — ${activeStation.station_name}`
    : 'All 5 Grid Stations (LDC Network)';

  return (
    <div className="space-y-6">
      <DemoModeNotice />

      {/* Workspace Header & Primary Actions */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
            Target Window <span className="font-mono text-[#0F172A] dark:text-[#E2E8F0]">{selectedDate}</span>
            <span aria-hidden="true" className="mx-1.5">·</span>
            Run <span className="font-mono text-[#0F172A] dark:text-[#E2E8F0]">{overview.run.run_id}</span>
          </p>
          <h2 className="mt-1 font-display text-2xl font-bold text-[#0F172A] dark:text-white tracking-[-0.02em]">
            {stationLabel}
          </h2>
        </div>
        <div className="flex items-center gap-2.5">
          <InteractiveButton variant="primary" size="md" onClick={() => navigate('/task-c')}>
            Open Dispatch Planner
            <ArrowRight className="w-3.5 h-3.5" />
          </InteractiveButton>
          <InteractiveButton variant="secondary" size="md" onClick={() => navigate('/reports')}>
            Official CSVs
          </InteractiveButton>
        </div>
      </div>

      {/* 6 Core SaaS Summary KPI Cards */}
      <section
        aria-label="Network summary metrics"
        className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3.5"
      >
        {[
          {
            label: 'Forecast Demand',
            value: formatMwh(scopedKpis.forecastMwh),
            sub: `Peak ${formatMw(scopedKpis.forecastPeakMw)}`,
            subClass: 'text-[#0E7C86] dark:text-[#5CE1EC]',
            valClass: 'text-[#0F172A] dark:text-white',
          },
          {
            label: 'Available Supply',
            value: formatMwh(scopedKpis.supplyMwh),
            sub: `Headroom ${scopedKpis.minHeadroomMw >= 0 ? '+' : ''}${formatMw(scopedKpis.minHeadroomMw)}`,
            subClass:
              scopedKpis.minHeadroomMw < 0
                ? 'text-[#DC2626] dark:text-[#FCA5A5]'
                : 'text-[#059669] dark:text-[#34D399]',
            valClass: 'text-[#0F172A] dark:text-white',
          },
          {
            label: 'Forecast Capacity Gap',
            value: formatMwh(scopedKpis.capacityGapMwh),
            sub: 'Pre-shedding deficit',
            subClass: 'text-[#64748B] dark:text-[#94A3B8]',
            valClass: 'text-[#0F172A] dark:text-white',
          },
          {
            label: activeStation ? 'Elevated Risk Blocks' : 'Elevated Trip Risk',
            value: `${scopedKpis.elevatedRiskCount} ${activeStation ? 'blocks' : 'feeders'}`,
            sub: `${scopedKpis.flaggedBlocks} flagged (≥ 0.22)`,
            subClass: 'text-[#64748B] dark:text-[#94A3B8]',
            valClass: 'text-[#B45309] dark:text-[#FBBF24]',
          },
          {
            label: 'Planned Shed Hours',
            value: `${scopedKpis.plannedShedHours} fdr-h`,
            sub:
              scopedKpis.breakerLossHours > 0
                ? `${scopedKpis.breakerLossHours} breaker-loss h`
                : '0 breaker-loss h',
            subClass:
              scopedKpis.breakerLossHours > 0
                ? 'text-[#DC2626] dark:text-[#FCA5A5]'
                : 'text-[#059669] dark:text-[#34D399]',
            valClass: 'text-[#0F172A] dark:text-white',
          },
          {
            label: 'Expected Replay Cost',
            value: formatCost(scopedKpis.replayCost),
            sub: '6-rule replay',
            subClass: 'text-[#64748B] dark:text-[#94A3B8]',
            valClass: 'text-[#0F172A] dark:text-white',
          },
        ].map((kpi, idx) => (
          <motion.div
            key={kpi.label}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.28, delay: idx * 0.03, ease: SAAS_EASE }}
            className="saas-card rounded-2xl p-4"
          >
            <p className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">{kpi.label}</p>
            <p className={`mt-2 text-lg font-mono font-semibold tabular-nums ${kpi.valClass}`}>
              {kpi.value}
            </p>
            <p className={`mt-1 text-[11px] font-mono tabular-nums ${kpi.subClass}`}>{kpi.sub}</p>
          </motion.div>
        ))}
      </section>

      {/* Interactive 5-Station Selection Strip */}
      <section aria-label="Grid station selector">
        <div className="flex items-center justify-between mb-2.5">
          <h3 className="font-display text-sm font-semibold text-[#0F172A] dark:text-white">
            Grid Stations ({overview.stations.length})
          </h3>
          {selectedStationId !== 'ALL' && (
            <button
              type="button"
              onClick={() => setSelectedStationId('ALL')}
              className="text-xs font-medium text-[#0E7C86] dark:text-[#5CE1EC] hover:underline"
            >
              Show all stations
            </button>
          )}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {overview.stations.map((st) => {
            const isSelected = selectedStationId === st.station_id;
            const hasOverload = st.overload_hours > 0;
            return (
              <motion.button
                key={st.station_id}
                type="button"
                whileHover={{ y: -2 }}
                whileTap={{ scale: 0.985 }}
                transition={{ duration: 0.16, ease: SAAS_EASE }}
                onClick={() => setSelectedStationId(isSelected ? 'ALL' : st.station_id)}
                aria-pressed={isSelected}
                className={`text-left rounded-2xl border p-4 transition-colors ${
                  isSelected
                    ? 'border-[#0E7C86] dark:border-[#22B8C5] bg-[#0E7C86]/[0.06] dark:bg-[#22B8C5]/[0.12] shadow-[0_8px_22px_-12px_rgba(14,124,134,0.35)]'
                    : 'saas-card saas-card-interactive'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-sm font-semibold text-[#0F172A] dark:text-white">
                    {st.station_id}
                  </span>
                  <span
                    className={`font-mono text-[11px] ${
                      hasOverload
                        ? 'text-[#DC2626] dark:text-[#FCA5A5] font-semibold'
                        : 'text-[#059669] dark:text-[#34D399]'
                    }`}
                  >
                    {hasOverload ? `${st.overload_hours}h overload` : 'Balanced'}
                  </span>
                </div>
                <p className="mt-1 text-xs text-[#475569] dark:text-[#94A3B8] truncate">
                  {st.station_name}
                </p>
                <div className="mt-3 pt-2.5 border-t border-[#F1F5F9] dark:border-[#1E293B] grid grid-cols-2 gap-1 text-[11px] font-mono tabular-nums">
                  <div>
                    <span className="text-[#64748B] dark:text-[#94A3B8] block text-[10px] font-sans">
                      Peak / Supply
                    </span>
                    <span className="text-[#0F172A] dark:text-[#E2E8F0]">
                      {st.forecast_demand_peak_mw.toFixed(1)}/{st.available_supply_peak_mw.toFixed(1)}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="text-[#64748B] dark:text-[#94A3B8] block text-[10px] font-sans">
                      Shed · Cost
                    </span>
                    <span className="text-[#0F172A] dark:text-[#E2E8F0]">
                      {st.planned_shed_feeder_hours}h · {Math.round(st.replay_cost)}
                    </span>
                  </div>
                </div>
              </motion.button>
            );
          })}
        </div>
      </section>

      {/* Main 24-Hour Balance Chart + Selected Hour Inspection Panel */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        <div className="xl:col-span-8 saas-card rounded-2xl p-5">
          <StationBalanceChart
            data={activeHourly}
            stationLabel={stationLabel}
            selectedHour={selectedHour}
            onSelectHour={setSelectedHour}
          />
        </div>

        {/* Clicked Hour Detail */}
        <div className="xl:col-span-4 saas-card rounded-2xl p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between pb-3 border-b border-[#F1F5F9] dark:border-[#1E293B]">
              <div>
                <h3 className="font-display text-sm font-semibold text-[#0F172A] dark:text-white">
                  Hour Inspection — {formatHour(selectedHour)} PKT
                </h3>
                <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                  {activeStation ? activeStation.station_id : 'All 5 Stations'}
                </p>
              </div>
              {selectedHourPoint?.breaker_outage ? (
                <span className="font-mono text-xs font-semibold text-[#DC2626] dark:text-[#FCA5A5]">
                  Breaker Open
                </span>
              ) : (
                <span className="font-mono text-xs font-medium text-[#059669] dark:text-[#34D399]">
                  Within Supply
                </span>
              )}
            </div>

            {selectedHourPoint && (
              <dl className="mt-3.5 space-y-2.5 text-xs font-mono tabular-nums">
                <div className="flex justify-between">
                  <dt className="font-sans text-[#64748B] dark:text-[#94A3B8]">
                    Forecast demand (pre-shed)
                  </dt>
                  <dd className="text-[#0F172A] dark:text-white font-medium">
                    {formatMw(selectedHourPoint.forecast_demand_mw)}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="font-sans text-[#64748B] dark:text-[#94A3B8]">
                    Available station supply
                  </dt>
                  <dd className="text-[#0F172A] dark:text-white font-medium">
                    {formatMw(selectedHourPoint.available_supply_mw)}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="font-sans text-[#64748B] dark:text-[#94A3B8]">
                    Post-plan demand (base)
                  </dt>
                  <dd className="text-[#0F172A] dark:text-[#E2E8F0]">
                    {formatMw(selectedHourPoint.post_plan_demand_mw)}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="font-sans text-[#64748B] dark:text-[#94A3B8]">
                    Pickup-adjusted demand
                  </dt>
                  <dd className="text-[#0E7C86] dark:text-[#5CE1EC] font-semibold">
                    {formatMw(selectedHourPoint.pickup_adjusted_demand_mw)}
                  </dd>
                </div>
                <div className="flex justify-between pt-2.5 border-t border-[#F1F5F9] dark:border-[#1E293B]">
                  <dt className="font-sans text-[#64748B] dark:text-[#94A3B8]">
                    Remaining headroom
                  </dt>
                  <dd
                    className={`font-semibold ${
                      selectedHourPoint.remaining_headroom_mw < 0
                        ? 'text-[#DC2626] dark:text-[#FCA5A5]'
                        : 'text-[#059669] dark:text-[#34D399]'
                    }`}
                  >
                    {selectedHourPoint.remaining_headroom_mw >= 0 ? '+' : ''}
                    {formatMw(selectedHourPoint.remaining_headroom_mw)}
                  </dd>
                </div>
              </dl>
            )}

            {/* Feeders off during selected hour */}
            <div className="mt-4 pt-3.5 border-t border-[#F1F5F9] dark:border-[#1E293B]">
              <p className="font-display text-xs font-semibold text-[#0F172A] dark:text-white mb-2.5">
                Out-of-Service Feeders at {formatHour(selectedHour)} ({hourAffectedFeeders.length})
              </p>
              {hourAffectedFeeders.length === 0 ? (
                <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                  All feeders in scope remain energized during this interval.
                </p>
              ) : (
                <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
                  {hourAffectedFeeders.map((r) => (
                    <button
                      key={`${r.feeder_id}-${r.hour}`}
                      type="button"
                      onClick={() => navigate(`/feeders?feeder=${r.feeder_id}`)}
                      className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-[#F8FAFC] dark:bg-[#141F33] hover:bg-[#F1F5F9] dark:hover:bg-[#1B2942] text-xs transition-colors"
                    >
                      <span className="font-mono font-medium text-[#0F172A] dark:text-white">
                        {r.feeder_id}{' '}
                        <span className="text-[#64748B] dark:text-[#94A3B8] font-normal">
                          ({r.station_id})
                        </span>
                      </span>
                      <span
                        className={`font-mono text-[11px] ${
                          r.state === 'breaker_outage'
                            ? 'text-[#DC2626] dark:text-[#FCA5A5] font-semibold'
                            : 'text-[#B45309] dark:text-[#FBBF24]'
                        }`}
                      >
                        {r.state === 'breaker_outage' ? 'Breaker Outage' : 'Planned Shed'}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {activeStation && activeStation.warnings.length > 0 && (
            <div className="mt-4 pt-3 border-t border-[#F1F5F9] dark:border-[#1E293B] space-y-1">
              {activeStation.warnings.map((w, i) => (
                <p key={i} className="text-[11px] text-[#B45309] dark:text-[#FBBF24]">
                  • {w}
                </p>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Risk Distribution Overview + Logical Station-to-Feeder Schematic */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <div className="lg:col-span-5 saas-card rounded-2xl p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="font-display text-sm font-semibold text-[#0F172A] dark:text-white">
                Task A — Trip Risk Distribution
              </h3>
              <span className="font-mono text-xs text-[#64748B] dark:text-[#94A3B8] tabular-nums">
                Cutoff ≥ {overview.risk_summary.threshold.toFixed(2)}
              </span>
            </div>
            <p className="mt-1 text-xs text-[#64748B] dark:text-[#94A3B8] leading-relaxed">
              Feeder distribution by peak 6-hour predicted probability (predicted risk does not indicate a confirmed trip).
            </p>

            <div className="mt-5 space-y-3.5">
              {[
                {
                  label: 'Elevated predicted risk (trip_flag = 1)',
                  count: overview.risk_summary.elevated_feeders,
                  color: 'bg-[#DC2626]',
                  textColor: 'text-[#B91C1C] dark:text-[#FCA5A5]',
                },
                {
                  label: 'Moderate predicted risk (0.12–0.21)',
                  count: overview.risk_summary.moderate_feeders,
                  color: 'bg-[#D97706]',
                  textColor: 'text-[#B45309] dark:text-[#FBBF24]',
                },
                {
                  label: 'Lower predicted risk (< 0.12)',
                  count: overview.risk_summary.lower_feeders,
                  color: 'bg-[#059669]',
                  textColor: 'text-[#047857] dark:text-[#34D399]',
                },
              ].map((band) => {
                const total = overview.feeders.length || 40;
                const pct = Math.round((band.count / total) * 100);
                return (
                  <div key={band.label}>
                    <div className="flex justify-between text-xs mb-1.5">
                      <span className="text-[#475569] dark:text-[#CBD5E1]">{band.label}</span>
                      <span className={`font-mono font-semibold tabular-nums ${band.textColor}`}>
                        {band.count} feeders ({pct}%)
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-[#F1F5F9] dark:bg-[#162133] overflow-hidden">
                      <motion.div
                        initial={{ scaleX: 0 }}
                        animate={{ scaleX: 1 }}
                        transition={{ duration: 0.45, ease: SAAS_EASE }}
                        className={`h-full rounded-full ${band.color}`}
                        style={{ width: `${pct}%`, transformOrigin: 'left center' }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="mt-5 pt-3.5 border-t border-[#F1F5F9] dark:border-[#1E293B] flex items-center justify-between text-xs">
            <span className="inline-flex items-center gap-1.5 text-[#475569] dark:text-[#CBD5E1]">
              <ShieldAlert className="w-3.5 h-3.5 text-[#D97706]" />
              {overview.feeders.filter((f) => f.critical).length} critical feeders protected
            </span>
            <button
              type="button"
              onClick={() => navigate('/task-a')}
              className="font-medium text-[#0E7C86] dark:text-[#5CE1EC] hover:underline"
            >
              Inspect 40 × 4 Matrix →
            </button>
          </div>
        </div>

        <div className="lg:col-span-7">
          <StationSchematic
            stations={overview.stations}
            feeders={overview.feeders}
            selectedStationId={selectedStationId}
            selectedFeederId={selectedFeederId}
            onSelectStation={(st) => setSelectedStationId(st)}
            onSelectFeeder={(fid) => navigate(`/feeders?feeder=${fid}`)}
          />
        </div>
      </section>

      {/* Compact 24-Hour Dispatch Overview Preview */}
      {taskC && (
        <section aria-label="Compact dispatch schedule preview">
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
            compact
            onRequestExpand={() => navigate('/task-c')}
          />
        </section>
      )}
    </div>
  );
};
