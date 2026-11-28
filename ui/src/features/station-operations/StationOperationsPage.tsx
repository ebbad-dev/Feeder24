import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { useAppContext } from '../../app/AppContext';
import {
  DemoModeNotice,
  EmptyStatePanel,
  ErrorStatePanel,
  WorkspaceSkeleton,
} from '../../components/shared/StatePanels';
import { StationBalanceChart } from '../../components/charts/StationBalanceChart';
import { StationSchematic } from '../../components/shared/StationSchematic';
import { formatCost, formatMw, formatMwh } from '../../utils/gridAnalytics';

export const StationOperationsPage: React.FC = () => {
  const {
    overview,
    overviewLoading,
    overviewError,
    refreshOverview,
    selectedStationId,
    setSelectedStationId,
    selectedDate,
  } = useAppContext();

  const navigate = useNavigate();
  const [selectedHour, setSelectedHour] = useState<number>(20);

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
          title="Station Operations Data Unavailable"
          message={overviewError}
          onRetry={() => void refreshOverview()}
        />
      </div>
    );
  }

  if (!overview) {
    return (
      <div>
        <DemoModeNotice />
        <EmptyStatePanel
          title="No Station Data Loaded"
          description="Select a completed inference run to inspect 132/11 kV station supply envelopes and feeder allocations."
          actionLabel="Go to Data & Runs"
          onAction={() => navigate('/data-runs')}
        />
      </div>
    );
  }

  const activeId =
    selectedStationId !== 'ALL' ? selectedStationId : overview.stations[0]?.station_id ?? 'GS1';
  const activeStation =
    overview.stations.find((s) => s.station_id === activeId) ?? overview.stations[0];
  const hourly = overview.station_hourly[activeStation.station_id] ?? [];
  const stationFeeders = overview.feeders.filter(
    (f) => f.station_id === activeStation.station_id
  );

  return (
    <div className="space-y-5">
      <DemoModeNotice />

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-mono text-[#64768A] dark:text-[#7C91A8]">
            132/11 kV Grid Station Operations · Target Day {selectedDate}
          </p>
          <h2 className="mt-0.5 text-xl font-semibold text-[#101B2A] dark:text-[#E9EFF5]">
            {activeStation.station_id} — {activeStation.station_name} ({activeStation.zone})
          </h2>
        </div>
        <button
          type="button"
          onClick={() => {
            setSelectedStationId(activeStation.station_id);
            navigate('/task-c');
          }}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded bg-[#101B2A] text-white dark:bg-[#29B8C5] dark:text-[#0B121D] text-xs font-medium hover:opacity-90"
        >
          Inspect {activeStation.station_id} Dispatch Plan
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* All-Station Comparative Matrix */}
      <section className="rounded-md border border-[#D8E0E6] dark:border-[#223247] bg-white dark:bg-[#121D2D] overflow-x-auto">
        <table className="w-full text-xs border-collapse">
          <thead className="bg-[#F3F5F6] dark:bg-[#162336] text-[#435468] dark:text-[#A9BACD]">
            <tr>
              <th scope="col" className="text-left px-4 py-2.5 font-semibold">Grid Station</th>
              <th scope="col" className="text-right px-3 py-2.5 font-semibold">Feeders (Crit)</th>
              <th scope="col" className="text-right px-3 py-2.5 font-semibold">Forecast MWh</th>
              <th scope="col" className="text-right px-3 py-2.5 font-semibold">Supply MWh</th>
              <th scope="col" className="text-right px-3 py-2.5 font-semibold">Min Headroom</th>
              <th scope="col" className="text-right px-3 py-2.5 font-semibold">Overload Hrs</th>
              <th scope="col" className="text-right px-3 py-2.5 font-semibold">Planned Shed</th>
              <th scope="col" className="text-right px-4 py-2.5 font-semibold">Replay Cost</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EAEFF2] dark:divide-[#1E2E43]">
            {overview.stations.map((st) => {
              const isSelected = st.station_id === activeStation.station_id;
              return (
                <tr
                  key={st.station_id}
                  onClick={() => setSelectedStationId(st.station_id)}
                  className={`cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-[#29B8C5]/10 dark:bg-[#29B8C5]/14'
                      : 'hover:bg-[#F3F5F6]/70 dark:hover:bg-[#18263A]/60'
                  }`}
                >
                  <td className="px-4 py-2.5">
                    <span className="font-mono font-semibold text-[#101B2A] dark:text-[#E9EFF5]">
                      {st.station_id}
                    </span>{' '}
                    <span className="text-[#435468] dark:text-[#A9BACD]">{st.station_name}</span>
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                    {st.feeder_count} ({st.critical_feeder_count})
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                    {formatMwh(st.forecast_demand_total_mwh)}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                    {formatMwh(st.available_supply_total_mwh)}
                  </td>
                  <td
                    className={`px-3 py-2.5 text-right font-mono font-medium tabular-nums ${
                      st.remaining_headroom_min_mw < 0
                        ? 'text-[#B43C39] dark:text-[#E67976]'
                        : 'text-[#22795E] dark:text-[#4BB896]'
                    }`}
                  >
                    {st.remaining_headroom_min_mw >= 0 ? '+' : ''}
                    {formatMw(st.remaining_headroom_min_mw)}
                  </td>
                  <td
                    className={`px-3 py-2.5 text-right font-mono font-semibold tabular-nums ${
                      st.overload_hours > 0
                        ? 'text-[#B43C39] dark:text-[#E67976]'
                        : 'text-[#64768A] dark:text-[#7C91A8]'
                    }`}
                  >
                    {st.overload_hours}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                    {st.planned_shed_feeder_hours} fdr-h
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums">
                    {formatCost(st.replay_cost)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      {/* Station Chart + Logical Topology */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
        <div className="xl:col-span-7 rounded-md border border-[#D8E0E6] dark:border-[#223247] bg-white dark:bg-[#121D2D] p-4">
          <StationBalanceChart
            data={hourly}
            stationLabel={`${activeStation.station_id} — ${activeStation.station_name}`}
            selectedHour={selectedHour}
            onSelectHour={setSelectedHour}
          />
        </div>
        <div className="xl:col-span-5">
          <StationSchematic
            stations={overview.stations}
            feeders={overview.feeders}
            selectedStationId={activeStation.station_id}
            onSelectStation={setSelectedStationId}
            onSelectFeeder={(fid) => navigate(`/feeders?feeder=${fid}`)}
          />
        </div>
      </section>

      {/* Connected Feeders Table */}
      <section className="rounded-md border border-[#D8E0E6] dark:border-[#223247] bg-white dark:bg-[#121D2D]">
        <div className="px-4 py-3 border-b border-[#EAEFF2] dark:border-[#1E2E43] flex items-center justify-between">
          <h3 className="text-sm font-semibold text-[#101B2A] dark:text-[#E9EFF5]">
            Connected 11 kV Feeders — {activeStation.station_id} ({stationFeeders.length})
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead className="bg-[#F3F5F6] dark:bg-[#162336] text-[#435468] dark:text-[#A9BACD]">
              <tr>
                <th scope="col" className="text-left px-4 py-2 font-semibold">Feeder ID</th>
                <th scope="col" className="text-left px-3 py-2 font-semibold">Category</th>
                <th scope="col" className="text-left px-3 py-2 font-semibold">Criticality</th>
                <th scope="col" className="text-right px-3 py-2 font-semibold">Rated Capacity</th>
                <th scope="col" className="text-right px-3 py-2 font-semibold">Transformer Age</th>
                <th scope="col" className="text-right px-3 py-2 font-semibold">Priority Weight</th>
                <th scope="col" className="text-right px-4 py-2 font-semibold">Profile</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EAEFF2] dark:divide-[#1E2E43]">
              {stationFeeders.map((f) => (
                <tr key={f.feeder_id} className="hover:bg-[#F3F5F6]/60 dark:hover:bg-[#18263A]/60">
                  <td className="px-4 py-2 font-mono font-semibold text-[#101B2A] dark:text-[#E9EFF5]">
                    {f.feeder_id}
                  </td>
                  <td className="px-3 py-2 capitalize text-[#435468] dark:text-[#A9BACD]">
                    {f.category}
                  </td>
                  <td className="px-3 py-2 font-mono text-[11px]">
                    {f.critical ? (
                      <span className="text-[#B57E1A] dark:text-[#F0BE63] font-semibold">
                        CRITICAL (Restricted)
                      </span>
                    ) : (
                      <span className="text-[#64768A] dark:text-[#7C91A8]">Standard</span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums">
                    {formatMw(f.rated_capacity_mw, 1)}
                  </td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums">
                    {f.transformer_age_years} yr
                  </td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums">
                    {f.priority_weight.toFixed(1)}
                  </td>
                  <td className="px-4 py-2 text-right">
                    <button
                      type="button"
                      onClick={() => navigate(`/feeders?feeder=${f.feeder_id}`)}
                      className="text-xs font-medium text-[#178E9A] dark:text-[#53CCD7] hover:underline"
                    >
                      Open Profile
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
