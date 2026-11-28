import React from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, Database, RefreshCw, ServerOff } from 'lucide-react';
import { useAppContext } from '../../app/AppContext';
import { InteractiveButton } from '../ui/MotionPrimitives';

export const WorkspaceSkeleton: React.FC<{ rows?: number }> = ({ rows = 4 }) => (
  <div className="space-y-4 animate-pulse" aria-busy="true" aria-label="Loading workspace data">
    <div className="grid grid-cols-2 lg:grid-cols-6 gap-3.5">
      {Array.from({ length: 6 }).map((_, idx) => (
        <div
          key={idx}
          className="h-24 rounded-2xl border border-[#E2E8F0] dark:border-[#1E293B] bg-white dark:bg-[#101827] p-4"
        >
          <div className="h-3 w-24 rounded-md bg-[#E2E8F0] dark:bg-[#1E293B]" />
          <div className="mt-4 h-6 w-28 rounded-md bg-[#CBD5E1] dark:bg-[#27354A]" />
        </div>
      ))}
    </div>
    <div className="h-72 rounded-2xl border border-[#E2E8F0] dark:border-[#1E293B] bg-white dark:bg-[#101827]" />
    <div className="space-y-2.5">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="h-11 rounded-xl border border-[#E2E8F0] dark:border-[#1E293B] bg-white dark:bg-[#101827]"
        />
      ))}
    </div>
  </div>
);

interface ErrorStatePanelProps {
  title: string;
  message: string;
  technicalDetail?: string | null;
  onRetry?: () => void;
}

export const ErrorStatePanel: React.FC<ErrorStatePanelProps> = ({
  title,
  message,
  technicalDetail,
  onRetry,
}) => {
  const { demoMode, setDemoMode, apiBaseUrl } = useAppContext();

  return (
    <div
      role="alert"
      className="saas-card rounded-2xl border-[#DC2626]/35 p-6 max-w-2xl"
    >
      <div className="flex items-start gap-3.5">
        <div className="mt-0.5 text-[#DC2626] dark:text-[#FCA5A5] shrink-0">
          {!demoMode ? <ServerOff className="w-5 h-5" /> : <AlertTriangle className="w-5 h-5" />}
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-base font-semibold text-[#0F172A] dark:text-white">
            {title}
          </h2>
          <p className="mt-1 text-sm text-[#475569] dark:text-[#CBD5E1]">{message}</p>
          {technicalDetail && (
            <pre className="mt-3 p-3.5 rounded-xl bg-[#F8FAFC] dark:bg-[#090E17] border border-[#E2E8F0] dark:border-[#1E293B] text-xs font-mono text-[#475569] dark:text-[#CBD5E1] overflow-x-auto whitespace-pre-wrap">
              {technicalDetail}
            </pre>
          )}
          {!demoMode && (
            <p className="mt-2.5 text-xs font-mono text-[#64748B] dark:text-[#94A3B8]">
              Configured endpoint base: {apiBaseUrl}
            </p>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-3">
            {onRetry && (
              <InteractiveButton variant="primary" size="sm" onClick={onRetry}>
                <RefreshCw className="w-3.5 h-3.5" />
                Retry request
              </InteractiveButton>
            )}
            {!demoMode && (
              <InteractiveButton variant="secondary" size="sm" onClick={() => setDemoMode(true)}>
                <Database className="w-3.5 h-3.5" />
                Switch to Demo Sample Data
              </InteractiveButton>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

interface EmptyStatePanelProps {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}

export const EmptyStatePanel: React.FC<EmptyStatePanelProps> = ({
  title,
  description,
  actionLabel,
  onAction,
}) => (
  <div className="saas-card rounded-2xl p-9 text-center max-w-xl mx-auto my-6">
    <h3 className="font-display text-base font-semibold text-[#0F172A] dark:text-white">
      {title}
    </h3>
    <p className="mt-1.5 text-sm text-[#475569] dark:text-[#CBD5E1]">{description}</p>
    {actionLabel && onAction && (
      <div className="mt-5">
        <InteractiveButton variant="primary" size="md" onClick={onAction}>
          {actionLabel}
        </InteractiveButton>
      </div>
    )}
  </div>
);

export const DemoModeNotice: React.FC = () => {
  const { demoMode } = useAppContext();
  const navigate = useNavigate();

  if (!demoMode) return null;

  return (
    <div
      role="status"
      className="mb-5 px-4 py-2.5 rounded-xl border border-[#D97706]/30 bg-[#FEF3C7]/45 dark:bg-[#F59E0B]/[0.09] flex flex-wrap items-center justify-between gap-3 text-xs"
    >
      <div className="flex flex-wrap items-center gap-2 text-[#0F172A] dark:text-[#FDE68A]">
        <span className="font-mono font-semibold tracking-wide text-[#92400E] dark:text-[#FBBF24]">
          DEMO / SAMPLE DATA
        </span>
        <span aria-hidden="true" className="text-[#94A3B8]">
          ·
        </span>
        <span className="text-[#475569] dark:text-[#CBD5E1]">
          Deterministic Lahore Distribution Company sample fixtures active.
        </span>
      </div>
      <button
        type="button"
        onClick={() => navigate('/settings')}
        className="font-medium text-[#0E7C86] dark:text-[#5CE1EC] hover:underline whitespace-nowrap shrink-0"
      >
        Connect Live API
      </button>
    </div>
  );
};
