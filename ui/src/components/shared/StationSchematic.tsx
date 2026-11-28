import React from 'react';
import type { FeederMetadata, StationSummary } from '../../types/domain';

interface StationSchematicProps {
  stations: StationSummary[];
  feeders: FeederMetadata[];
  selectedStationId: string;
  selectedFeederId?: string | null;
  onSelectStation: (stationId: string) => void;
  onSelectFeeder?: (feederId: string) => void;
}

/**
 * Logical Station-to-Feeder Distribution Schematic (SVG).
 * Explicitly models logical bus-to-feeder electrical grouping from known LDC metadata
 * without fabricating geographic coordinates or surveyed physical line paths.
 */
export const StationSchematic: React.FC<StationSchematicProps> = ({
  stations,
  feeders,
  selectedStationId,
  selectedFeederId,
  onSelectStation,
  onSelectFeeder,
}) => {
  const activeStation =
    selectedStationId !== 'ALL'
      ? stations.find((s) => s.station_id === selectedStationId) ?? stations[0]
      : stations[0];

  const stationFeeders = activeStation
    ? feeders.filter((f) => f.station_id === activeStation.station_id)
    : [];

  return (
    <div className="saas-card rounded-2xl p-5 h-full flex flex-col justify-between">
      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
        <div>
          <h3 className="font-display text-sm font-semibold text-[#0F172A] dark:text-white">
            Logical Station-to-Feeder Topology
          </h3>
          <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
            Logical 132/11 kV bus schematic (not geographic coordinates)
          </p>
        </div>
        <span className="text-xs font-mono text-[#475569] dark:text-[#CBD5E1] tabular-nums">
          {selectedStationId === 'ALL' ? `Inspecting ${activeStation?.station_id ?? 'GS1'} Bus` : `${activeStation?.station_id} · ${stationFeeders.length} Feeders`}
        </span>
      </div>

      <svg
        viewBox="0 0 620 210"
        className="w-full h-auto"
        role="img"
        aria-label={`Logical schematic of ${stations.length} grid stations and 11 kV feeders for ${activeStation?.station_id ?? 'network'}`}
      >
        {/* Top 132 kV Transmission Bus */}
        <line
          x1="36"
          y1="26"
          x2="584"
          y2="26"
          className="stroke-[#64768A]/50 dark:stroke-[#3A526F]"
          strokeWidth="2.5"
        />
        <text
          x="36"
          y="16"
          className="fill-[#64768A] dark:fill-[#7C91A8] text-[9.5px] font-mono"
        >
          132 kV LDC TRANSMISSION BUS (LOGICAL)
        </text>

        {/* 5 Grid Station Nodes */}
        {stations.map((st, idx) => {
          const spacing = stations.length > 1 ? 520 / (stations.length - 1) : 0;
          const cx = 50 + idx * spacing;
          const isSelected =
            selectedStationId === st.station_id ||
            (selectedStationId === 'ALL' && st.station_id === activeStation?.station_id);
          const hasOverload = st.overload_hours > 0;
          const strokeColor = hasOverload
            ? '#D85A57'
            : isSelected
              ? '#29B8C5'
              : '#64768A';

          return (
            <g
              key={st.station_id}
              onClick={() => onSelectStation(st.station_id)}
              className="cursor-pointer"
              role="button"
              tabIndex={0}
              aria-label={`Select grid station ${st.station_id} ${st.station_name}`}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectStation(st.station_id);
                }
              }}
            >
              <line
                x1={cx}
                y1="26"
                x2={cx}
                y2="52"
                stroke={strokeColor}
                strokeWidth={isSelected ? 2.4 : 1.4}
                style={{ transition: 'stroke 180ms ease, stroke-width 180ms ease' }}
              />
              <rect
                x={cx - 34}
                y="52"
                width="68"
                height="32"
                rx="4"
                className={
                  isSelected
                    ? 'fill-[#101B2A] dark:fill-[#1D314B]'
                    : 'fill-[#F3F5F6] dark:fill-[#18263A]'
                }
                stroke={strokeColor}
                strokeWidth={isSelected ? 2 : 1.2}
                style={{ transition: 'all 180ms ease' }}
              />
              <text
                x={cx}
                y="67"
                textAnchor="middle"
                className={`text-[11px] font-mono font-semibold ${
                  isSelected
                    ? 'fill-[#F3F5F6]'
                    : 'fill-[#101B2A] dark:fill-[#E9EFF5]'
                }`}
              >
                {st.station_id}
              </text>
              <text
                x={cx}
                y="79"
                textAnchor="middle"
                className={`text-[8.5px] font-mono ${
                  isSelected
                    ? 'fill-[#29B8C5]'
                    : 'fill-[#64768A] dark:fill-[#7C91A8]'
                }`}
              >
                {st.feeder_count} FDR
              </text>
            </g>
          );
        })}

        {/* Active Station 11 kV Distribution Bus & Feeder Branches */}
        {activeStation && (() => {
          const activeIdx = stations.findIndex((s) => s.station_id === activeStation.station_id);
          const spacing = stations.length > 1 ? 520 / (stations.length - 1) : 0;
          const stX = 50 + activeIdx * spacing;

          return (
            <g>
              {/* Feeder trunk line down to 11 kV bus */}
              <path
                d={`M ${stX} 84 L ${stX} 112 L 310 112`}
                fill="none"
                stroke={activeStation.overload_hours > 0 ? '#D85A57' : '#29B8C5'}
                strokeWidth="2"
                style={{ transition: 'all 220ms ease' }}
              />
              {/* 11 kV Horizontal Busbar */}
              <line
                x1="44"
                y1="112"
                x2="576"
                y2="112"
                stroke={activeStation.overload_hours > 0 ? '#D85A57' : '#29B8C5'}
                strokeWidth="2.4"
              />
              <text
                x="44"
                y="105"
                className="fill-[#435468] dark:fill-[#A9BACD] text-[9px] font-mono"
              >
                {activeStation.station_id} 11 kV DISTRIBUTION BUSBAR
              </text>

              {/* Downstream Feeder Terminal Nodes */}
              {stationFeeders.map((f, fIdx) => {
                const count = stationFeeders.length;
                const fStep = count > 1 ? 510 / (count - 1) : 0;
                const fx = count > 1 ? 55 + fIdx * fStep : 310;
                const isFeederSel = selectedFeederId === f.feeder_id;
                const nodeStroke = f.critical
                  ? '#E6AA40'
                  : isFeederSel
                    ? '#29B8C5'
                    : '#319B7A';

                return (
                  <g
                    key={f.feeder_id}
                    onClick={() => onSelectFeeder?.(f.feeder_id)}
                    className={onSelectFeeder ? 'cursor-pointer' : ''}
                  >
                    <line
                      x1={fx}
                      y1="112"
                      x2={fx}
                      y2="152"
                      stroke={isFeederSel ? '#29B8C5' : nodeStroke}
                      strokeWidth={isFeederSel ? 2.4 : 1.5}
                      strokeDasharray={f.critical ? undefined : '3 2'}
                      style={{ transition: 'stroke 180ms ease' }}
                    />
                    <rect
                      x={fx - 22}
                      y="152"
                      width="44"
                      height="30"
                      rx="3"
                      className={
                        isFeederSel
                          ? 'fill-[#29B8C5]/18'
                          : 'fill-[#F3F5F6] dark:fill-[#18263A]'
                      }
                      stroke={isFeederSel ? '#29B8C5' : nodeStroke}
                      strokeWidth={isFeederSel ? 2 : 1.2}
                    />
                    <text
                      x={fx}
                      y="165"
                      textAnchor="middle"
                      className="fill-[#101B2A] dark:fill-[#E9EFF5] text-[10px] font-mono font-semibold"
                    >
                      {f.feeder_id}
                    </text>
                    <text
                      x={fx}
                      y="176"
                      textAnchor="middle"
                      className={`text-[7.5px] font-mono ${
                        f.critical
                          ? 'fill-[#B57E1A] dark:fill-[#F0BE63]'
                          : 'fill-[#64768A] dark:fill-[#7C91A8]'
                      }`}
                    >
                      {f.critical ? 'CRIT' : `${f.rated_capacity_mw}MW`}
                    </text>
                  </g>
                );
              })}
            </g>
          );
        })()}
      </svg>

      <div className="mt-2 pt-2 border-t border-[#EAEFF2] dark:border-[#1E2E43] flex flex-wrap items-center gap-4 text-[11px] text-[#64768A] dark:text-[#7C91A8]">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-xs border border-[#E6AA40] bg-[#E6AA40]/20" />
          Critical feeder (shedding restricted)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-xs border border-[#319B7A] bg-[#319B7A]/15" />
          Standard 11 kV feeder
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-xs border border-[#D85A57] bg-[#D85A57]/20" />
          Station with projected overload
        </span>
      </div>
    </div>
  );
};
