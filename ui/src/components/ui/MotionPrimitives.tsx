import React from 'react';
import { motion, type HTMLMotionProps } from 'framer-motion';

export const SAAS_EASE = [0.16, 1, 0.3, 1] as const;

export const SAAS_SPRING = {
  type: 'spring' as const,
  stiffness: 420,
  damping: 32,
  mass: 0.8,
};

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'accent';
type ButtonSize = 'sm' | 'md' | 'lg';

interface InteractiveButtonProps
  extends Omit<HTMLMotionProps<'button'>, 'children'> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  children: React.ReactNode;
}

const VARIANT_STYLES: Record<ButtonVariant, string> = {
  primary:
    'btn-sheen bg-[#0F172A] text-white hover:bg-[#1E293B] dark:bg-[#22B8C5] dark:text-[#071019] dark:hover:bg-[#38CCD9] shadow-[0_1px_2px_rgba(15,23,42,0.12),0_6px_16px_-6px_rgba(15,23,42,0.28)] dark:shadow-[0_1px_2px_rgba(0,0,0,0.4),0_8px_20px_-8px_rgba(34,184,197,0.4)]',
  accent:
    'btn-sheen bg-[#0E7C86] text-white hover:bg-[#0B646D] dark:bg-[#22B8C5] dark:text-[#071019] dark:hover:bg-[#38CCD9] shadow-[0_1px_2px_rgba(14,124,134,0.2),0_8px_18px_-8px_rgba(14,124,134,0.45)]',
  secondary:
    'bg-white text-[#0F172A] border border-[#CBD5E1] hover:border-[#94A3B8] hover:bg-[#F8FAFC] dark:bg-[#101827] dark:text-[#F1F5F9] dark:border-[#26354B] dark:hover:border-[#3E5270] dark:hover:bg-[#162133] shadow-[0_1px_2px_rgba(15,23,42,0.04)]',
  ghost:
    'bg-transparent text-[#334155] hover:text-[#0F172A] hover:bg-[#F1F5F9] dark:text-[#CBD5E1] dark:hover:text-white dark:hover:bg-[#162133]',
};

const SIZE_STYLES: Record<ButtonSize, string> = {
  sm: 'px-3.5 py-1.5 text-xs rounded-lg gap-1.5',
  md: 'px-4 py-2 text-[13px] rounded-xl gap-2',
  lg: 'px-6 py-3 text-sm rounded-xl gap-2',
};

/**
 * Tactile, spring-animated SaaS button with compositor-only hover lift,
 * press compression, and subtle primary sheen sweep.
 */
export const InteractiveButton: React.FC<InteractiveButtonProps> = ({
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled,
  className = '',
  type = 'button',
  children,
  ...rest
}) => {
  const isDisabled = disabled || loading;

  return (
    <motion.button
      type={type}
      disabled={isDisabled}
      whileHover={isDisabled ? undefined : { y: -1 }}
      whileTap={isDisabled ? undefined : { scale: 0.975, y: 0 }}
      transition={{ duration: 0.16, ease: SAAS_EASE }}
      className={`inline-flex items-center justify-center font-medium tracking-[-0.01em] whitespace-nowrap shrink-0 transition-colors duration-150 disabled:opacity-50 disabled:pointer-events-none ${VARIANT_STYLES[variant]} ${SIZE_STYLES[size]} ${className}`}
      {...rest}
    >
      {loading && (
        <span
          aria-hidden="true"
          className="w-3.5 h-3.5 rounded-full border-2 border-current border-t-transparent animate-spin shrink-0"
        />
      )}
      {children}
    </motion.button>
  );
};

interface PageTransitionProps {
  routeKey: string;
  children: React.ReactNode;
}

/**
 * Smooth compositor-only route transition for SaaS workspace views.
 */
export const PageTransition: React.FC<PageTransitionProps> = ({ routeKey, children }) => (
  <motion.div
    key={routeKey}
    initial={{ opacity: 0, y: 8 }}
    animate={{ opacity: 1, y: 0 }}
    transition={{ duration: 0.22, ease: SAAS_EASE }}
  >
    {children}
  </motion.div>
);

interface RevealSectionProps {
  children: React.ReactNode;
  delay?: number;
  className?: string;
}

/**
 * Gentle entrance reveal that keeps content immediately accessible in the DOM.
 */
export const RevealSection: React.FC<RevealSectionProps> = ({
  children,
  delay = 0,
  className = '',
}) => (
  <motion.div
    initial={{ opacity: 0, y: 14 }}
    whileInView={{ opacity: 1, y: 0 }}
    viewport={{ once: true, amount: 0.08 }}
    transition={{ duration: 0.42, delay, ease: SAAS_EASE }}
    className={className}
  >
    {children}
  </motion.div>
);

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

interface SegmentedControlProps<T extends string> {
  options: Array<SegmentedOption<T>>;
  value: T;
  onChange: (val: T) => void;
  layoutId: string;
  ariaLabel: string;
  className?: string;
}

/**
 * Interactive segmented control with Framer Motion sliding active indicator.
 */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  layoutId,
  ariaLabel,
  className = '',
}: SegmentedControlProps<T>) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`inline-flex items-center p-1 rounded-xl bg-[#F1F5F9] dark:bg-[#131D2E] border border-[#E2E8F0] dark:border-[#1E293B] ${className}`}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.value)}
            className={`relative px-3.5 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 transition-colors duration-150 ${
              active
                ? 'text-[#0F172A] dark:text-white'
                : 'text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]'
            }`}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                transition={SAAS_SPRING}
                aria-hidden="true"
                className="absolute inset-0 rounded-lg bg-white dark:bg-[#1E2B40] shadow-[0_1px_3px_rgba(15,23,42,0.08)] dark:shadow-[0_1px_4px_rgba(0,0,0,0.4)] border border-[#E2E8F0]/80 dark:border-[#2C3E57]"
              />
            )}
            <span className="relative z-10">{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}
