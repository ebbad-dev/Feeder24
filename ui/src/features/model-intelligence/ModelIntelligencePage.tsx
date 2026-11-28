import React, { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAppContext } from '../../app/AppContext';
import { getFeederService } from '../../services/feederService';
import type { ModelIntelligenceData } from '../../types/domain';
import {
  DemoModeNotice,
  ErrorStatePanel,
  WorkspaceSkeleton,
} from '../../components/shared/StatePanels';
import { formatCost } from '../../utils/gridAnalytics';

export const ModelIntelligencePage: React.FC = () => {
  const { theme, demoMode, selectedRunId } = useAppContext();
  const isDark = theme === 'dark';

  const [data, setData] = useState<ModelIntelligenceData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    getFeederService(demoMode)
      .getModelIntelligence(selectedRunId || 'latest')
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to retrieve model validation metrics');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [demoMode, selectedRunId]);

  if (loading) {
    return (
      <div>
        <DemoModeNotice />
        <WorkspaceSkeleton rows={4} />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div>
        <DemoModeNotice />
        <ErrorStatePanel
          title="Model Validation Metrics Unavailable"
          message={error ?? 'Model validation metadata was not returned by the backend.'}
        />
      </div>
    );
  }

  const fmtMetric = (val: number | null, digits = 4) =>
    val === null || !Number.isFinite(val) ? 'Not reported' : val.toFixed(digits);

  const gridStroke = isDark ? '#223247' : '#E2E8EE';
  const axisColor = isDark ? '#7C91A8' : '#64768A';

  return (
    <div className="space-y-5">
      <DemoModeNotice />

      <div>
        <p className="text-xs font-mono text-[#64768A] dark:text-[#7C91A8]">
          Chronological Out-of-Sample Validation · Model Lineage & Calibration
        </p>
        <h2 className="mt-0.5 text-xl font-semibold text-[#101B2A] dark:text-[#E9EFF5]">
          Model Intelligence & Validation Telemetry
        </h2>
      </div>

      {/* Data & Validation Lineage Metadata */}
      <section className="rounded-md border border-[#D8E0E6] dark:border-[#223247] bg-white dark:bg-[#121D2D] p-4">
        <h3 className="text-sm font-semibold text-[#101B2A] dark:text-[#E9EFF5] mb-3">
          Dataset, Feature Set & Artifact Lineage
        </h3>
        <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
          <div>
            <dt className="text-[#64768A] dark:text-[#7C91A8]">Dataset Version</dt>
            <dd className="mt-0.5 font-mono text-[#101B2A] dark:text-[#E9EFF5]">
              {data.dataset_version}
            </dd>
          </div>
          <div>
            <dt className="text-[#64768A] dark:text-[#7C91A8]">Training Range</dt>
            <dd className="mt-0.5 font-mono text-[#101B2A] dark:text-[#E9EFF5]">
              {data.training_date_range}
            </dd>
          </div>
          <div>
            <dt className="text-[#64768A] dark:text-[#7C91A8]">Artifact / Feature Version</dt>
            <dd className="mt-0.5 font-mono text-[#101B2A] dark:text-[#E9EFF5]">
              {data.model_artifact_version}
            </dd>
          </div>
          <div>
            <dt className="text-[#64768A] dark:text-[#7C91A8]">Full Pipeline Runtime</dt>
            <dd className="mt-0.5 font-mono tabular-nums text-[#101B2A] dark:text-[#E9EFF5]">
              {data.pipeline_runtime_seconds.toFixed(2)}s · {data.inference_timestamp}
            </dd>
          </div>
        </dl>
        <p className="mt-3 pt-3 border-t border-[#EAEFF2] dark:border-[#1E2E43] text-xs text-[#435468] dark:text-[#A9BACD]">
          <strong className="text-[#101B2A] dark:text-[#E9EFF5]">Validation methodology:</strong>{' '}
          {data.validation_methodology}
        </p>
      </section>

      {/* Task A & Task B Model Validation Panels */}
      <section className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-stretch">
        {/* Task A Panel */}
        <div className="rounded-md border border-[#D8E0E6] dark:border-[#223247] bg-white dark:bg-[#121D2D] p-4 space-y-4">
          <div className="pb-2.5 border-b border-[#EAEFF2] dark:border-[#1E2E43]">
            <h3 className="text-sm font-semibold text-[#101B2A] dark:text-[#E9EFF5]">
              Task A — Trip Risk Classifier
            </h3>
            <p className="text-xs font-mono text-[#64768A] dark:text-[#7C91A8] mt-0.5">
              {data.task_a.model_name} · {data.task_a.feature_count} features · {data.task_a.model_version}
            </p>
          </div>

          <div className="grid grid-cols-3 gap-2.5 font-mono tabular-nums">
            {[
              ['ROC-AUC', fmtMetric(data.task_a.roc_auc)],
              ['PR-AUC', fmtMetric(data.task_a.pr_auc)],
              ['F1 Score', fmtMetric(data.task_a.f1)],
              ['Precision', fmtMetric(data.task_a.precision)],
              ['Recall', fmtMetric(data.task_a.recall)],
              ['Cutoff / Brier', `${data.task_a.classification_threshold.toFixed(2)} / ${fmtMetric(data.task_a.brier_score)}`],
            ].map(([label, val]) => (
              <div
                key={label}
                className="p-2.5 rounded border border-[#EAEFF2] dark:border-[#223247] bg-[#F3F5F6] dark:bg-[#18263A]"
              >
                <p className="font-sans text-[11px] text-[#64768A] dark:text-[#7C91A8]">{label}</p>
                <p className="mt-1 text-sm font-semibold text-[#101B2A] dark:text-[#E9EFF5]">{val}</p>
              </div>
            ))}
          </div>

          {/* Calibration Curve by Decile */}
          <div>
            <p className="text-xs font-semibold text-[#101B2A] dark:text-[#E9EFF5] mb-1">
              Probability Calibration by Decile (Mean Predicted vs. Actual Trip Rate)
            </p>
            <div className="h-44 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data.task_a.calibration_deciles} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                  <XAxis dataKey="bin" tick={{ fill: axisColor, fontSize: 10, fontFamily: 'IBM Plex Mono' }} />
                  <YAxis tick={{ fill: axisColor, fontSize: 10, fontFamily: 'IBM Plex Mono' }} width={42} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: isDark ? '#101B2A' : '#FFFFFF',
                      borderColor: isDark ? '#324763' : '#BFCBD4',
                      fontSize: 11,
                      fontFamily: 'IBM Plex Mono',
                    }}
                  />
                  <Line type="monotone" dataKey="mean_pred" name="Mean Predicted" stroke="#29B8C5" strokeWidth={2} dot={{ r: 3 }} />
                  <Line type="monotone" dataKey="actual_rate" name="Actual Trip Rate" stroke="#E6AA40" strokeWidth={2} strokeDasharray="4 3" dot={{ r: 3 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>

        {/* Task B Panel */}
        <div className="rounded-md border border-[#D8E0E6] dark:border-[#223247] bg-white dark:bg-[#121D2D] p-4 space-y-4">
          <div className="pb-2.5 border-b border-[#EAEFF2] dark:border-[#1E2E43]">
            <h3 className="text-sm font-semibold text-[#101B2A] dark:text-[#E9EFF5]">
              Task B — Hourly Demand Regressor
            </h3>
            <p className="text-xs font-mono text-[#64768A] dark:text-[#7C91A8] mt-0.5">
              {data.task_b.model_name} · {data.task_b.feature_count} features · {data.task_b.model_version}
            </p>
          </div>

          <div className="grid grid-cols-3 gap-2.5 font-mono tabular-nums">
            {[
              ['RMSE (MW)', fmtMetric(data.task_b.rmse)],
              ['MAE (MW)', fmtMetric(data.task_b.mae)],
              ['R² Score', fmtMetric(data.task_b.r2, 3)],
              ['Mean Bias', data.task_b.bias_mw !== null ? `+${data.task_b.bias_mw.toFixed(4)} MW` : '—'],
              ['7d Baseline RMSE', data.task_b.baseline_rmse !== null ? `${data.task_b.baseline_rmse.toFixed(2)} MW` : '—'],
              ['Validation', 'Clean hours'],
            ].map(([label, val]) => (
              <div
                key={label}
                className="p-2.5 rounded border border-[#EAEFF2] dark:border-[#223247] bg-[#F3F5F6] dark:bg-[#18263A]"
              >
                <p className="font-sans text-[11px] text-[#64768A] dark:text-[#7C91A8]">{label}</p>
                <p className="mt-1 text-sm font-semibold text-[#101B2A] dark:text-[#E9EFF5]">{val}</p>
              </div>
            ))}
          </div>

          {/* Hourly RMSE Profile */}
          <div>
            <p className="text-xs font-semibold text-[#101B2A] dark:text-[#E9EFF5] mb-1">
              Out-of-Sample Residual RMSE by Hour of Day (MW)
            </p>
            <div className="h-44 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.task_b.hourly_residuals} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                  <XAxis dataKey="hour" tick={{ fill: axisColor, fontSize: 10, fontFamily: 'IBM Plex Mono' }} />
                  <YAxis tick={{ fill: axisColor, fontSize: 10, fontFamily: 'IBM Plex Mono' }} width={40} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: isDark ? '#101B2A' : '#FFFFFF',
                      borderColor: isDark ? '#324763' : '#BFCBD4',
                      fontSize: 11,
                      fontFamily: 'IBM Plex Mono',
                    }}
                  />
                  <Bar dataKey="rmse" name="Hourly RMSE (MW)" fill="#29B8C5" radius={[2, 2, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <p className="text-[11px] text-[#435468] dark:text-[#A9BACD] p-2.5 rounded bg-[#F3F5F6] dark:bg-[#0E1726]">
            <strong className="text-[#101B2A] dark:text-[#E9EFF5]">Documented limitation:</strong>{' '}
            {data.task_b.known_limitation}
          </p>
        </div>
      </section>

      {/* Task C Optimization Validation & Assumptions */}
      <section className="rounded-md border border-[#D8E0E6] dark:border-[#223247] bg-white dark:bg-[#121D2D] p-4 space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2 pb-2.5 border-b border-[#EAEFF2] dark:border-[#1E2E43]">
          <div>
            <h3 className="text-sm font-semibold text-[#101B2A] dark:text-[#E9EFF5]">
              Task C — Exact-Replay Scenario Optimizer
            </h3>
            <p className="text-xs text-[#64768A] dark:text-[#7C91A8]">
              {data.task_c.optimizer_name} · {data.task_c.validation_type}
            </p>
          </div>
          <span className="font-mono text-xs text-[#22795E] dark:text-[#4BB896] font-semibold tabular-nums">
            {data.task_c.reduction_vs_no_shed_pct !== null
              ? `−${data.task_c.reduction_vs_no_shed_pct.toFixed(1)}% vs No Shedding`
              : ''}
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead className="bg-[#F3F5F6] dark:bg-[#162336] text-[#435468] dark:text-[#A9BACD]">
                <tr>
                  <th className="text-left px-3 py-2 font-semibold">Strategy Variant</th>
                  <th className="text-right px-2.5 py-2 font-semibold">Mean Replay Cost</th>
                  <th className="text-right px-2.5 py-2 font-semibold">Overload Stn-h/d</th>
                  <th className="text-right px-2.5 py-2 font-semibold">Planned Shed h/d</th>
                  <th className="text-right px-3 py-2 font-semibold">vs. No Shed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EAEFF2] dark:divide-[#1E2E43] font-mono tabular-nums">
                {data.task_c.proxy_comparison.map((row) => (
                  <tr
                    key={row.variant}
                    className={
                      row.variant === 'planner_K8'
                        ? 'bg-[#319B7A]/10 dark:bg-[#319B7A]/14 font-semibold'
                        : ''
                    }
                  >
                    <td className="px-3 py-2 font-sans text-[#101B2A] dark:text-[#E9EFF5]">
                      {row.label}
                    </td>
                    <td className="px-2.5 py-2 text-right">{formatCost(row.cost)}</td>
                    <td className="px-2.5 py-2 text-right">{row.overload_sh.toFixed(2)}</td>
                    <td className="px-2.5 py-2 text-right">{row.planned_shed_h.toFixed(1)}</td>
                    <td className="px-3 py-2 text-right text-[#22795E] dark:text-[#4BB896]">
                      {row.vs_no_shed_pct > 0 ? `−${row.vs_no_shed_pct.toFixed(1)}%` : 'Baseline'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="lg:col-span-5 p-3.5 rounded border border-[#EAEFF2] dark:border-[#223247] bg-[#F3F5F6] dark:bg-[#0E1726]">
            <h4 className="text-xs font-semibold text-[#101B2A] dark:text-[#E9EFF5] mb-2">
              Planning & Replay Assumptions
            </h4>
            <ul className="space-y-1.5 text-xs text-[#435468] dark:text-[#A9BACD]">
              {data.task_c.planning_assumptions.map((item, i) => (
                <li key={i}>• {item}</li>
              ))}
            </ul>
          </div>
        </div>
      </section>
    </div>
  );
};
