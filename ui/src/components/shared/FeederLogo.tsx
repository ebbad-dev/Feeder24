import React from 'react';

interface FeederLogoProps {
  compact?: boolean;
  showDescriptor?: boolean;
  tone?: 'auto' | 'light' | 'dark';
  className?: string;
}

/**
 * Refined geometric brand mark for FEEDER-24:
 * Central 132/11 kV distribution node radiating to 5 station feeder branches
 * enclosed within a precision 24-hour orbital ring.
 */
export const FeederLogo: React.FC<FeederLogoProps> = ({
  compact = false,
  showDescriptor = false,
  tone = 'auto',
  className = '',
}) => {
  const primaryTextClass =
    tone === 'dark'
      ? 'text-[#F8FAFC]'
      : tone === 'light'
        ? 'text-[#0F172A]'
        : 'text-[#0F172A] dark:text-[#F8FAFC]';

  const accentTextClass =
    tone === 'dark'
      ? 'text-[#22B8C5]'
      : tone === 'light'
        ? 'text-[#0E7C86]'
        : 'text-[#0E7C86] dark:text-[#22B8C5]';

  const descriptorClass =
    tone === 'dark'
      ? 'text-[#94A3B8]'
      : tone === 'light'
        ? 'text-[#64748B]'
        : 'text-[#64748B] dark:text-[#94A3B8]';

  return (
    <div className={`inline-flex items-center gap-2.5 select-none whitespace-nowrap shrink-0 ${className}`}>
      <svg
        width={compact ? 30 : 34}
        height={compact ? 30 : 34}
        viewBox="0 0 64 64"
        fill="none"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect
          x="2"
          y="2"
          width="60"
          height="60"
          rx="14"
          fill="#0F172A"
          stroke="#1E293B"
          strokeWidth="1.5"
        />
        <circle
          cx="32"
          cy="32"
          r="22"
          stroke="#22B8C5"
          strokeOpacity="0.34"
          strokeWidth="1.5"
          strokeDasharray="3.5 3.5"
        />
        <path
          d="M32 32 L18 19 M32 32 L46 19 M32 32 L16 36 M32 32 L48 36 M32 32 L32 48"
          stroke="#22B8C5"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        <rect
          x="26.5"
          y="26.5"
          width="11"
          height="11"
          rx="3"
          fill="#0F172A"
          stroke="#F8FAFC"
          strokeWidth="2"
        />
        <rect x="29.75" y="29.75" width="4.5" height="4.5" rx="1" fill="#22B8C5" />
        <circle cx="18" cy="19" r="2.8" fill="#34D399" />
        <circle cx="46" cy="19" r="2.8" fill="#22B8C5" />
        <circle cx="16" cy="36" r="2.8" fill="#F59E0B" />
        <circle cx="48" cy="36" r="2.8" fill="#22B8C5" />
        <circle cx="32" cy="48" r="2.8" fill="#34D399" />
      </svg>

      {!compact && (
        <div className="min-w-0">
          <div className="flex items-baseline gap-0.5 leading-none font-display">
            <span className={`font-bold tracking-[-0.02em] text-[15px] ${primaryTextClass}`}>
              FEEDER
            </span>
            <span className={`font-mono font-semibold text-[15px] tabular-nums ${accentTextClass}`}>
              -24
            </span>
          </div>
          {showDescriptor && (
            <p className={`mt-1 text-[11px] font-normal leading-none truncate ${descriptorClass}`}>
              Grid Intelligence
            </p>
          )}
        </div>
      )}
    </div>
  );
};
