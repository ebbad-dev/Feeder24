import React from 'react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { StationHourlyPoint } from '../../types/domain';
import { useAppContext } from '../../app/AppContext';
import { formatHour, formatMw } from '../../utils/gridAnalytics';

interface StationBalanceChartProps {
  data: StationHourlyPoint[];
  stationLabel: string;
  selectedHour: number;
  onSelectHour: (hour: number) => void;
  height?: number;
}

export const StationBalanceChart: React.FC<StationBalanceChartProps> = ({
  data,
  stationLabel,
  selectedHour,
  onSelectHour,
  height = 310,
}) => {
  const { theme } = useAppContext();
  const isDark = theme === 'dark';

  const overloadHours = data.filter((pt) => pt.breaker_outage || pt.overload_mw > 0);
  const gridStroke = isDark ? '#223247' : '#E2E8EE';
  const axisColor = isDark ? '#7C91A8' : '#64768A';

  return (
    <div className="w-full">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div>
          <h3 className="text-sm font-semibold text-[#101B2A] dark:text-[#E9EFF5]">
            24-Hour Load vs. Available Supply — {stationLabel}
          </h3>
          <p className="text-xs text-[#64768A] dark:text-[#7C91A8]">
            Click any hour on the chart or hour strip below to inspect station balance and feeder decisions
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#435468] dark:text-[#A9BACD]">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-[#29B8C5]" />
            Forecast Demand
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5 border-t-2 border-dashed border-[#D85A57]" />
            Available Supply
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-[#319B7A]" />
            Post-Plan (Pickup-Adj.)
          </span>
        </div>
      </div>

      <div style={{ height }} className="w-full">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            data={data}
            margin={{ top: 10, right: 16, left: 0, bottom: 4 }}
            onClick={(state) => {
              if (state && typeof state.activeTooltipIndex === 'number') {
                const pt = data[state.activeTooltipIndex];
                if (pt) onSelectHour(pt.hour);
              }
            }}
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
              width={64}
            />
            <Tooltip
              content={({ active, payload }) => {
                if (!active || !payload || payload.length === 0) return null;
                const pt = payload[0].payload as StationHourlyPoint;
                return (
                  <div className="rounded border border-[#BFCBD4] dark:border-[#324763] bg-white dark:bg-[#101B2A] p-3 shadow-md text-xs font-mono tabular-nums min-w-[235px]">
                    <div className="flex items-center justify-between pb-1.5 mb-1.5 border-b border-[#EAEFF2] dark:border-[#223247]">
                      <span className="font-semibold text-[#101B2A] dark:text-[#E9EFF5]">
                        {pt.hour_label} PKT · {stationLabel}
                      </span>
                      {pt.breaker_outage && (
                        <span className="text-[#D85A57] font-semibold">BREAKER OPEN</span>
                      )}
                    </div>
                    <div className="space-y-1 text-[#435468] dark:text-[#A9BACD]">
                      <div className="flex justify-between gap-4">
                        <span>Forecast (baseline):</span>
                        <span className="text-[#178E9A] dark:text-[#53CCD7] font-medium">
                          {formatMw(pt.forecast_demand_mw)}
                        </span>
                      </div>
                      <div className="flex justify-between gap-4">
                        <span>Available supply:</span>
                        <span className="text-[#B43C39] dark:text-[#E67976] font-medium">
                          {formatMw(pt.available_supply_mw)}
                        </span>
                      </div>
                      <div className="flex justify-between gap-4">
                        <span>Post-plan (pickup-adj.):</span>
                        <span className="text-[#22795E] dark:text-[#4BB896] font-medium">
                          {formatMw(pt.pickup_adjusted_demand_mw)}
                        </span>
                      </div>
                      <div className="flex justify-between gap-4 pt-1 border-t border-[#EAEFF2] dark:border-[#223247]">
                        <span>Remaining headroom:</span>
                        <span
                          className={`font-semibold ${
                            pt.remaining_headroom_mw < 0
                              ? 'text-[#D85A57]'
                              : pt.remaining_headroom_mw < 1.5
                                ? 'text-[#B57E1A] dark:text-[#F0BE63]'
                                : 'text-[#319B7A]'
                          }`}
                        >
                          {pt.remaining_headroom_mw >= 0 ? '+' : ''}
                          {formatMw(pt.remaining_headroom_mw)}
                        </span>
                      </div>
                      <div className="flex justify-between gap-4">
                        <span>Feeders planned OFF:</span>
                        <span className="text-[#101B2A] dark:text-[#E9EFF5]">
                          {pt.planned_shed_count}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              }}
            />

            {/* Highlight residual overload intervals */}
            {overloadHours.map((ov) => (
              <ReferenceArea
                key={`ov-${ov.hour}`}
                x1={ov.hour_label}
                x2={ov.hour_label}
                fill="#D85A57"
                fillOpacity={isDark ? 0.24 : 0.16}
                stroke="#D85A57"
                strokeOpacity={0.5}
              />
            ))}

            {/* Selected hour cursor */}
            <ReferenceLine
              x={formatHour(selectedHour)}
              stroke="#29B8C5"
              strokeWidth={1.5}
              strokeDasharray="3 3"
            />

            <Area
              type="monotone"
              dataKey="forecast_demand_mw"
              name="Forecast Demand"
              stroke="#29B8C5"
              strokeWidth={2}
              fill="#29B8C5"
              fillOpacity={isDark ? 0.12 : 0.1}
              animationDuration={400}
            />
            <Line
              type="monotone"
              dataKey="pickup_adjusted_demand_mw"
              name="Post-Plan Pickup-Adjusted Demand"
              stroke="#319B7A"
              strokeWidth={2.2}
              dot={(props) => {
                const { cx, cy, payload } = props as {
                  cx: number;
                  cy: number;
                  payload: StationHourlyPoint;
                };
                if (payload.hour === selectedHour) {
                  return (
                    <circle
                      key={`dot-${payload.hour}`}
                      cx={cx}
                      cy={cy}
                      r={4.5}
                      fill="#29B8C5"
                      stroke={isDark ? '#101B2A' : '#FFFFFF'}
                      strokeWidth={2}
                    />
                  );
                }
                if (payload.breaker_outage) {
                  return (
                    <circle
                      key={`brk-${payload.hour}`}
                      cx={cx}
                      cy={cy}
                      r={4}
                      fill="#D85A57"
                      stroke="#FFFFFF"
                      strokeWidth={1.5}
                    />
                  );
                }
                return <g key={`empty-${payload.hour}`} />;
              }}
              animationDuration={450}
            />
            <Line
              type="stepAfter"
              dataKey="available_supply_mw"
              name="Available Supply"
              stroke="#D85A57"
              strokeWidth={2}
              strokeDasharray="6 3"
              dot={false}
              animationDuration={350}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      {/* Accessible keyboard-selectable 24-hour strip */}
      <div className="mt-2 pt-2 border-t border-[#EAEFF2] dark:border-[#1E2E43] flex items-center gap-1 overflow-x-auto pb-1">
        <span className="text-[11px] font-mono text-[#64768A] dark:text-[#7C91A8] pr-2 whitespace-nowrap shrink-0">
          Inspect Hour:
        </span>
        {data.map((pt) => {
          const isSelected = pt.hour === selectedHour;
          return (
            <button
              key={pt.hour}
              type="button"
              onClick={() => onSelectHour(pt.hour)}
              aria-pressed={isSelected}
              aria-label={`Inspect hour ${pt.hour_label}${pt.breaker_outage ? ', breaker overload' : ''}`}
              className={`px-1.5 py-1 rounded text-[11px] font-mono tabular-nums transition-colors shrink-0 ${
                isSelected
                  ? 'bg-[#101B2A] text-white dark:bg-[#29B8C5] dark:text-[#0B121D] font-semibold'
                  : pt.breaker_outage
                    ? 'bg-[#D85A57]/15 text-[#B43C39] dark:text-[#E67976] hover:bg-[#D85A57]/25'
                    : pt.planned_shed_count > 0
                      ? 'bg-[#E6AA40]/15 text-[#8E6110] dark:text-[#F0BE63] hover:bg-[#E6AA40]/25'
                      : 'text-[#64768A] dark:text-[#7C91A8] hover:bg-[#EAEFF2] dark:hover:bg-[#18263A]'
              }`}
            >
              {String(pt.hour).padStart(2, '0')}
            </button>
          );
        })}
      </div>
    </div>
  );
};
