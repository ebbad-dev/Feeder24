import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  Copy,
  Moon,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { useAppContext } from '../../app/AppContext';
import { FeederLogo } from '../../components/shared/FeederLogo';
import {
  InteractiveButton,
  RevealSection,
  SAAS_EASE,
  SegmentedControl,
} from '../../components/ui/MotionPrimitives';
import {
  DEMO_TARGET_WINDOWS,
  INITIAL_DEMO_RUNS,
  buildDemoOverview,
  buildDemoTaskC,
  buildDemoWindowDataset,
} from '../../data/demoFixtures';
import { API_ENDPOINTS } from '../../services/endpoints';
import { formatCost, formatHour, formatMw, formatProbability } from '../../utils/gridAnalytics';

import heroGridImg from '../../assets/images/grid_pattern.svg';
import aerialSubstationImg from '../../assets/images/grid_pattern.svg';
import architectureAtriumImg from '../../assets/images/grid_pattern.svg';

type PreviewTab = 'task_a' | 'task_b' | 'task_c';
type IntegrationGroup = 'runs' | 'forecasts' | 'dispatch' | 'exports';
type BenchmarkId = 'no_shed' | 'greedy' | 'feeder24_k8' | 'oracle';

interface BenchmarkItem {
  id: BenchmarkId;
  name: string;
  cost: number;
  p90Cost: number;
  overloadStationHours: number;
  plannedShedHours: number;
  savingsVsNoShed: number;
  summary: string;
}

// Grounded directly in reports/task_c_validation_proxy_summary.json
const DISPATCH_BENCHMARKS: BenchmarkItem[] = [
  {
    id: 'no_shed',
    name: 'No-Shed Baseline',
    cost: 18017.9,
    p90Cost: 34790.83,
    overloadStationHours: 70.03,
    plannedShedHours: 0,
    savingsVsNoShed: 0,
    summary: 'Leaves peak station overloads unmitigated, triggering cascading breaker outages and critical-feeder loss.',
  },
  {
    id: 'greedy',
    name: 'Greedy M2 Heuristic',
    cost: 4445.91,
    p90Cost: 14434.01,
    overloadStationHours: 13.4,
    plannedShedHours: 126.73,
    savingsVsNoShed: 75.3,
    summary: 'Sheds feeders hour-by-hour without accounting for correlated demand uncertainty or post-shed pickup rebound.',
  },
  {
    id: 'feeder24_k8',
    name: 'FEEDER-24 Planner (K=8)',
    cost: 2254.42,
    p90Cost: 5545.85,
    overloadStationHours: 2.47,
    plannedShedHours: 140.0,
    savingsVsNoShed: 87.5,
    summary: 'Optimizes across 8 correlated residual demand scenarios while pricing consecutive >2h, daily >6h, and pickup surges.',
  },
  {
    id: 'oracle',
    name: 'Perfect-Demand Oracle',
    cost: 1546.92,
    p90Cost: 5032.76,
    overloadStationHours: 2.17,
    plannedShedHours: 88.87,
    savingsVsNoShed: 91.4,
    summary: 'Theoretical lower-bound benchmark evaluated with hindsight access to actual realized demand.',
  },
];

const INTEGRATION_GROUPS: Record<
  IntegrationGroup,
  {
    label: string;
    description: string;
    pythonModule: string;
    endpoints: Array<{ method: string; path: string; note: string }>;
  }
> = {
  runs: {
    label: 'Run Lifecycle',
    description: 'Upload raw LDC ZIP archives, inspect validation diagnostics, and trigger Python inference.',
    pythonModule: 'src/feeder24/data.py · src/feeder24/inference.py',
    endpoints: [
      { method: 'GET', path: API_ENDPOINTS.health(), note: 'Backend availability & pipeline readiness' },
      { method: 'GET', path: API_ENDPOINTS.listRuns(), note: 'List completed, queued, and historical runs' },
      { method: 'POST', path: API_ENDPOINTS.createRun(), note: 'Multipart ZIP ingestion and schema audit' },
      { method: 'GET', path: '/api/v1/runs/{run_id}/quality', note: 'Per-file cleaning and validation summary' },
    ],
  },
  forecasts: {
    label: 'Forecasts & Risk',
    description: 'Serve calibrated 6-hour trip probabilities and unconstrained hourly MW feeder forecasts.',
    pythonModule: 'src/feeder24/training/train_a.py · train_b.py',
    endpoints: [
      { method: 'GET', path: '/api/v1/runs/{run_id}/overview?target_date=YYYY-MM-DD', note: 'Network KPIs, 5 stations, and 24h curves' },
      { method: 'GET', path: '/api/v1/runs/{run_id}/task-a?target_date=YYYY-MM-DD', note: '40 × 4 block trip_prob and frozen 0.22 trip_flag' },
      { method: 'GET', path: '/api/v1/runs/{run_id}/task-b?target_date=YYYY-MM-DD', note: 'Unconstrained hourly MW demand & utilization' },
      { method: 'GET', path: '/api/v1/runs/{run_id}/feeders/{feeder_id}?target_date=YYYY-MM-DD', note: 'Unified single-feeder 24h diagnostic timeline' },
    ],
  },
  dispatch: {
    label: 'Dispatch & Replay',
    description: 'Return optimized shedding schedules and authoritative 6-rule replay costs computed exclusively in Python.',
    pythonModule: 'src/feeder24/optimization/planner.py · replay.py',
    endpoints: [
      { method: 'GET', path: '/api/v1/runs/{run_id}/task-c?target_date=YYYY-MM-DD', note: '40 × 24 binary dispatch schedule & pickup impact' },
      { method: 'GET', path: '/api/v1/runs/{run_id}/replay?target_date=YYYY-MM-DD', note: 'Authoritative 6-rule cost breakdown & comparison' },
      { method: 'GET', path: '/api/v1/runs/{run_id}/model-intelligence', note: 'Pooled ROC-AUC, Brier, RMSE, R², and artifacts' },
    ],
  },
  exports: {
    label: 'Official Exports',
    description: 'Stream untouched competition CSV submissions and MODEL_CARD.md directly from backend storage.',
    pythonModule: 'submissions/submission_{a,b,c}_final.csv',
    endpoints: [
      { method: 'GET', path: '/api/v1/runs/{run_id}/downloads', note: 'Verified artifact manifest & row counts' },
      { method: 'GET', path: '/api/v1/runs/{run_id}/downloads/submission_a.csv', note: 'Direct stream for Task A submission' },
      { method: 'GET', path: '/api/v1/runs/{run_id}/downloads/submission_b.csv', note: 'Direct stream for Task B submission' },
      { method: 'GET', path: '/api/v1/runs/{run_id}/downloads/submission_c.csv', note: 'Direct stream for Task C submission' },
    ],
  },
};

const ENV_SNIPPET = `# Point the frontend directly to your FastAPI server wrapping src/feeder24/
VITE_API_BASE_URL=http://localhost:8000
VITE_DEMO_MODE=false`;

export const LandingPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { theme, toggleTheme } = useAppContext();

  const [previewTab, setPreviewTab] = useState<PreviewTab>('task_c');
  const [previewHour, setPreviewHour] = useState<number>(20);
  const [selectedBenchmark, setSelectedBenchmark] = useState<BenchmarkId>('feeder24_k8');
  const [integrationTab, setIntegrationTab] = useState<IntegrationGroup>('runs');
  const [copiedEnv, setCopiedEnv] = useState(false);

  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [aerialImgFailed, setAerialImgFailed] = useState(false);
  const [atriumImgFailed, setAtriumImgFailed] = useState(false);

  // Support ?autostart=1 to jump directly into the SaaS workspace
  useEffect(() => {
    if (searchParams.get('autostart') === '1') {
      navigate('/workspace', { replace: true });
    }
  }, [searchParams, navigate]);

  const demoRun = INITIAL_DEMO_RUNS[0];
  const demoDate = DEMO_TARGET_WINDOWS[0];

  const previewData = useMemo(() => {
    const overview = buildDemoOverview(demoRun, demoDate);
    const windowData = buildDemoWindowDataset(demoRun.run_id, demoDate);
    const taskC = buildDemoTaskC(demoRun.run_id, demoDate);

    const topRiskFeeders = [...windowData.task_a]
      .sort((a, b) => b.trip_prob - a.trip_prob)
      .slice(0, 6);

    const hourly = overview.station_hourly.ALL ?? [];
    const maxHourlyMw = Math.max(
      1,
      ...hourly.map((pt) => Math.max(pt.forecast_demand_mw, pt.available_supply_mw))
    );

    return { overview, taskA: windowData.task_a, taskC, topRiskFeeders, hourly, maxHourlyMw };
  }, [demoRun, demoDate]);

  const activeHourPoint =
    previewData.hourly.find((p) => p.hour === previewHour) ?? previewData.hourly[20];

  const activeBenchmark =
    DISPATCH_BENCHMARKS.find((b) => b.id === selectedBenchmark) ?? DISPATCH_BENCHMARKS[2];

  const activeIntegration = INTEGRATION_GROUPS[integrationTab];

  const handleCopyEnv = async () => {
    try {
      await navigator.clipboard.writeText(ENV_SNIPPET);
      setCopiedEnv(true);
      window.setTimeout(() => setCopiedEnv(false), 2000);
    } catch {
      setCopiedEnv(true);
      window.setTimeout(() => setCopiedEnv(false), 2000);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#090E17] text-[#0F172A] dark:text-[#F1F5F9]">
      {/* Strict 3-Zone Top Navigation Bar */}
      <header className="sticky top-0 z-40 border-b border-[#E2E8F0]/80 dark:border-[#1E293B]/80 bg-[#F8FAFC]/85 dark:bg-[#090E17]/85 backdrop-blur-md">
        <div className="max-w-[1220px] mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line brand wordmark */}
          <Link to="/" aria-label="FEEDER-24 Home" className="whitespace-nowrap shrink-0">
            <FeederLogo showDescriptor={false} />
          </Link>

          {/* Zone 2: 4 clean single-line text links */}
          <nav
            aria-label="Product sections"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-[#475569] dark:text-[#CBD5E1]"
          >
            <a
              href="#capabilities"
              className="nav-link-underline hover:text-[#0F172A] dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Capabilities
            </a>
            <a
              href="#validation"
              className="nav-link-underline hover:text-[#0F172A] dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Validation
            </a>
            <a
              href="#architecture"
              className="nav-link-underline hover:text-[#0F172A] dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Architecture
            </a>
            <a
              href="#integration"
              className="nav-link-underline hover:text-[#0F172A] dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Integration
            </a>
          </nav>

          {/* Zone 3: 1 primary CTA */}
          <div className="shrink-0">
            <InteractiveButton
              variant="primary"
              size="sm"
              onClick={() => navigate('/workspace')}
            >
              Open Workspace
              <ArrowRight className="w-3.5 h-3.5" />
            </InteractiveButton>
          </div>
        </div>
      </header>

      <main>
        {/* Hero Section: Asymmetric Editorial Split */}
        <section className="max-w-[1220px] mx-auto px-5 sm:px-8 pt-10 pb-14 lg:pt-16 lg:pb-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
            {/* Left: Brand Proposition */}
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, ease: SAAS_EASE }}
              className="lg:col-span-6 flex flex-col justify-between py-1"
            >
              <div>
                <p className="text-xs font-medium text-[#0E7C86] dark:text-[#22B8C5] tracking-[0.01em]">
                  Lahore Distribution Company · Day-Ahead Grid Intelligence
                </p>

                <h1
                  className="mt-4 font-display font-bold tracking-[-0.03em] leading-[1.06] text-[#0F172A] dark:text-white"
                  style={{ fontSize: 'clamp(2.35rem, 4.1vw, 3.65rem)' }}
                >
                  Anticipate grid load. Dispatch tomorrow cleanly.
                </h1>

                <p className="mt-5 text-base sm:text-[17px] leading-[1.65] text-[#475569] dark:text-[#CBD5E1] max-w-[54ch]">
                  FEEDER-24 unifies calibrated 6-hour trip-risk forecasting, unconstrained hourly
                  feeder demand modeling, and correlated load-shedding optimization across five
                  132/11 kV stations and forty distribution feeders.
                </p>

                <div className="mt-8 flex flex-wrap items-center gap-3.5">
                  <InteractiveButton
                    variant="primary"
                    size="lg"
                    onClick={() => navigate('/workspace')}
                  >
                    Launch Interactive Workspace
                    <ArrowRight className="w-4 h-4" />
                  </InteractiveButton>

                  <InteractiveButton
                    variant="secondary"
                    size="lg"
                    onClick={() => {
                      const el = document.getElementById('integration');
                      el?.scrollIntoView({ behavior: 'smooth' });
                    }}
                  >
                    Inspect Backend Contract
                  </InteractiveButton>
                </div>
              </div>

              {/* Claim-Adjacent Grounded Proof Line (Zero Pills) */}
              <div className="mt-10 pt-6 border-t border-[#E2E8F0] dark:border-[#1E293B] grid grid-cols-3 gap-4">
                <div>
                  <p className="font-mono text-xl sm:text-2xl font-semibold text-[#0F172A] dark:text-white tabular-nums">
                    0.793
                  </p>
                  <p className="mt-1 text-xs text-[#64748B] dark:text-[#94A3B8]">
                    Task A pooled ROC-AUC
                  </p>
                </div>
                <div>
                  <p className="font-mono text-xl sm:text-2xl font-semibold text-[#0F172A] dark:text-white tabular-nums">
                    0.933
                  </p>
                  <p className="mt-1 text-xs text-[#64748B] dark:text-[#94A3B8]">
                    Task B demand R²
                  </p>
                </div>
                <div>
                  <p className="font-mono text-xl sm:text-2xl font-semibold text-[#0E7C86] dark:text-[#22B8C5] tabular-nums">
                    -87.5%
                  </p>
                  <p className="mt-1 text-xs text-[#64748B] dark:text-[#94A3B8]">
                    Replay cost vs. no-shed
                  </p>
                </div>
              </div>
            </motion.div>

            {/* Right: Dominant 16:9 Architectural Hero Visual */}
            <motion.div
              initial={{ opacity: 0, scale: 0.985 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.55, delay: 0.08, ease: SAAS_EASE }}
              className="lg:col-span-6 relative rounded-2xl overflow-hidden border border-[#E2E8F0] dark:border-[#1E293B] bg-[#0F172A] min-h-[300px] sm:min-h-[380px] lg:min-h-[450px] shadow-[0_18px_50px_-24px_rgba(15,23,42,0.35)]"
            >
              {!heroImgFailed ? (
                <img
                  src={heroGridImg}
                  alt="132 kV electrical distribution substation and transmission towers at dusk"
                  referrerPolicy="no-referrer"
                  onError={() => setHeroImgFailed(true)}
                  className="w-full h-full object-cover lg:h-full transition-transform duration-700 ease-out hover:scale-[1.02]"
                />
              ) : (
                <div className="w-full h-full bg-gradient-to-br from-[#0F172A] via-[#13293D] to-[#0E7C86]/40 flex items-center justify-center p-8">
                  <FeederLogo tone="dark" />
                </div>
              )}

              {/* Measured Contrast Scrim */}
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-t from-[#090E17]/88 via-[#090E17]/20 to-transparent"
              />

              <div className="absolute inset-x-0 bottom-0 p-6 sm:p-7 flex flex-wrap items-end justify-between gap-4 text-white">
                <div>
                  <p className="text-xs text-[#CBD5E1]">
                    Production Distribution Topology
                  </p>
                  <p className="mt-1 font-display text-lg font-semibold tracking-tight text-white">
                    5 Grid Stations · 40 Feeders · 24-Hour Horizon
                  </p>
                </div>
                <p className="font-mono text-xs text-[#5CE1EC] tabular-nums">
                  5 critical lines protected
                </p>
              </div>
            </motion.div>
          </div>

          {/* Interactive Live Product Preview Stage (Full Width Below Hero Split) */}
          <RevealSection delay={0.08} className="mt-12 lg:mt-16">
            <div className="saas-card rounded-2xl p-5 sm:p-7">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-[#E2E8F0] dark:border-[#1E293B]">
                <div>
                  <p className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">
                    Interactive Product Preview · Sample Window {demoDate}
                  </p>
                  <h2 className="mt-1 font-display text-lg sm:text-xl font-semibold text-[#0F172A] dark:text-white tracking-tight">
                    Explore all three machine-learning workstreams
                  </h2>
                </div>

                <SegmentedControl<PreviewTab>
                  ariaLabel="Select preview module"
                  layoutId="landing-preview-tabs"
                  value={previewTab}
                  onChange={setPreviewTab}
                  options={[
                    { value: 'task_a', label: '01. Trip Risk' },
                    { value: 'task_b', label: '02. Demand Forecast' },
                    { value: 'task_c', label: '03. Optimal Dispatch' },
                  ]}
                />
              </div>

              <AnimatePresence mode="wait">
                {previewTab === 'task_a' && (
                  <motion.div
                    key="preview-task-a"
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.22, ease: SAAS_EASE }}
                    className="pt-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start"
                  >
                    <div className="lg:col-span-5 space-y-3">
                      <h3 className="font-display text-base font-semibold text-[#0F172A] dark:text-white">
                        Calibrated 6-hour trip probabilities
                      </h3>
                      <p className="text-sm text-[#475569] dark:text-[#CBD5E1] leading-relaxed">
                        Every feeder is scored across four 6-hour operational blocks using 27
                        engineered lag, weather, and loading features. Blocks crossing the frozen{' '}
                        <span className="font-mono text-[#0F172A] dark:text-white">0.22</span>{' '}
                        cutoff surface early for preventive inspection.
                      </p>
                      <div className="pt-2 flex flex-wrap gap-6 text-xs font-mono tabular-nums">
                        <div>
                          <span className="block text-[#64748B] dark:text-[#94A3B8] font-sans">
                            Elevated feeders
                          </span>
                          <span className="text-base font-semibold text-[#0F172A] dark:text-white">
                            {previewData.overview.risk_summary.elevated_feeders} / 40
                          </span>
                        </div>
                        <div>
                          <span className="block text-[#64748B] dark:text-[#94A3B8] font-sans">
                            Brier calibration
                          </span>
                          <span className="text-base font-semibold text-[#0E7C86] dark:text-[#22B8C5]">
                            0.0564
                          </span>
                        </div>
                      </div>
                      <div className="pt-2">
                        <InteractiveButton
                          variant="secondary"
                          size="sm"
                          onClick={() => navigate('/task-a')}
                        >
                          Open Trip Risk Matrix
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </InteractiveButton>
                      </div>
                    </div>

                    <div className="lg:col-span-7 space-y-2.5">
                      {previewData.topRiskFeeders.map((rec, idx) => {
                        const pct = Math.min(100, Math.round(rec.trip_prob * 100));
                        const elevated = rec.trip_flag === 1;
                        return (
                          <div
                            key={`${rec.feeder_id}-${rec.block_index}`}
                            className="flex items-center gap-4 py-2 border-b border-[#F1F5F9] dark:border-[#162133] last:border-b-0"
                          >
                            <div className="w-36 shrink-0">
                              <span className="font-mono text-xs font-semibold text-[#0F172A] dark:text-white">
                                {rec.feeder_id}
                              </span>
                              <span className="ml-2 text-xs text-[#64748B] dark:text-[#94A3B8]">
                                {rec.station_id} · {rec.block}
                              </span>
                            </div>
                            <div className="flex-1 h-2 rounded-full bg-[#F1F5F9] dark:bg-[#162133] overflow-hidden relative">
                              <motion.div
                                initial={{ scaleX: 0 }}
                                animate={{ scaleX: 1 }}
                                transition={{ duration: 0.45, delay: idx * 0.04, ease: SAAS_EASE }}
                                style={{ width: `${pct}%`, transformOrigin: 'left center' }}
                                className={`h-full rounded-full ${
                                  elevated ? 'bg-[#DC2626]' : 'bg-[#D97706]'
                                }`}
                              />
                            </div>
                            <div className="w-20 text-right font-mono text-xs tabular-nums shrink-0">
                              <span
                                className={
                                  elevated
                                    ? 'font-semibold text-[#B91C1C] dark:text-[#FCA5A5]'
                                    : 'text-[#475569] dark:text-[#CBD5E1]'
                                }
                              >
                                {formatProbability(rec.trip_prob)}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </motion.div>
                )}

                {previewTab === 'task_b' && (
                  <motion.div
                    key="preview-task-b"
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.22, ease: SAAS_EASE }}
                    className="pt-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start"
                  >
                    <div className="lg:col-span-5 space-y-3">
                      <h3 className="font-display text-base font-semibold text-[#0F172A] dark:text-white">
                        Unconstrained 24-hour demand profile
                      </h3>
                      <p className="text-sm text-[#475569] dark:text-[#CBD5E1] leading-relaxed">
                        Trained exclusively on clean non-outage hours to predict true latent load
                        before shedding distortion. Select any hour bar to inspect aggregate demand
                        against available station capacity.
                      </p>
                      {activeHourPoint && (
                        <div className="pt-2 grid grid-cols-3 gap-3 text-xs font-mono tabular-nums">
                          <div>
                            <span className="block font-sans text-[#64748B] dark:text-[#94A3B8]">
                              Hour
                            </span>
                            <span className="text-sm font-semibold text-[#0F172A] dark:text-white">
                              {formatHour(activeHourPoint.hour)}
                            </span>
                          </div>
                          <div>
                            <span className="block font-sans text-[#64748B] dark:text-[#94A3B8]">
                              Demand
                            </span>
                            <span className="text-sm font-semibold text-[#0E7C86] dark:text-[#22B8C5]">
                              {formatMw(activeHourPoint.forecast_demand_mw)}
                            </span>
                          </div>
                          <div>
                            <span className="block font-sans text-[#64748B] dark:text-[#94A3B8]">
                              Supply
                            </span>
                            <span className="text-sm font-semibold text-[#0F172A] dark:text-white">
                              {formatMw(activeHourPoint.available_supply_mw)}
                            </span>
                          </div>
                        </div>
                      )}
                      <div className="pt-2">
                        <InteractiveButton
                          variant="secondary"
                          size="sm"
                          onClick={() => navigate('/task-b')}
                        >
                          Open Demand Forecast
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </InteractiveButton>
                      </div>
                    </div>

                    <div className="lg:col-span-7">
                      <div
                        role="group"
                        aria-label="Interactive 24-hour aggregate demand chart"
                        className="h-44 flex items-end gap-1.5 pt-4 pb-2"
                      >
                        {previewData.hourly.map((pt) => {
                          const heightPct = Math.max(
                            14,
                            Math.round((pt.forecast_demand_mw / previewData.maxHourlyMw) * 100)
                          );
                          const deficit = pt.forecast_demand_mw > pt.available_supply_mw;
                          const isSelected = pt.hour === previewHour;
                          return (
                            <button
                              key={pt.hour}
                              type="button"
                              onClick={() => setPreviewHour(pt.hour)}
                              aria-label={`Inspect ${formatHour(pt.hour)}: ${formatMw(pt.forecast_demand_mw)}`}
                              aria-pressed={isSelected}
                              className="flex-1 h-full flex flex-col justify-end items-center group"
                            >
                              <motion.div
                                initial={{ scaleY: 0 }}
                                animate={{ scaleY: 1 }}
                                transition={{ duration: 0.35, ease: SAAS_EASE }}
                                style={{ height: `${heightPct}%`, transformOrigin: 'bottom center' }}
                                className={`w-full rounded-t-md transition-colors duration-150 ${
                                  isSelected
                                    ? 'bg-[#0F172A] dark:bg-white'
                                    : deficit
                                      ? 'bg-[#D97706]/85 group-hover:bg-[#D97706]'
                                      : 'bg-[#0E7C86]/65 dark:bg-[#22B8C5]/70 group-hover:bg-[#0E7C86] dark:group-hover:bg-[#22B8C5]'
                                }`}
                              />
                              <span className="mt-1.5 font-mono text-[10px] text-[#64748B] dark:text-[#94A3B8] tabular-nums">
                                {pt.hour % 4 === 0 ? String(pt.hour).padStart(2, '0') : ''}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                      <p className="mt-1 text-xs text-[#64748B] dark:text-[#94A3B8]">
                        Amber intervals mark hours where unconstrained demand exceeds station supply before dispatch.
                      </p>
                    </div>
                  </motion.div>
                )}

                {previewTab === 'task_c' && (
                  <motion.div
                    key="preview-task-c"
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.22, ease: SAAS_EASE }}
                    className="pt-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start"
                  >
                    <div className="lg:col-span-5 space-y-3">
                      <h3 className="font-display text-base font-semibold text-[#0F172A] dark:text-white">
                        Correlated scenario dispatch & 6-rule replay
                      </h3>
                      <p className="text-sm text-[#475569] dark:text-[#CBD5E1] leading-relaxed">
                        Balances all five substations against post-shed cold-load pickup surges
                        (<span className="font-mono text-xs">1 + 0.12 × min(k, 3)</span>) while
                        protecting critical feeders and strictly separating planned shedding from
                        breaker-caused outages.
                      </p>
                      <div className="pt-2 flex flex-wrap gap-6 text-xs font-mono tabular-nums">
                        <div>
                          <span className="block font-sans text-[#64748B] dark:text-[#94A3B8]">
                            Planned shed
                          </span>
                          <span className="text-base font-semibold text-[#0F172A] dark:text-white">
                            {previewData.overview.network_kpis.planned_shed_hours} fdr-h
                          </span>
                        </div>
                        <div>
                          <span className="block font-sans text-[#64748B] dark:text-[#94A3B8]">
                            Expected replay cost
                          </span>
                          <span className="text-base font-semibold text-[#0E7C86] dark:text-[#22B8C5]">
                            {formatCost(previewData.overview.network_kpis.expected_replay_cost)}
                          </span>
                        </div>
                      </div>
                      <div className="pt-2">
                        <InteractiveButton
                          variant="accent"
                          size="sm"
                          onClick={() => navigate('/task-c')}
                        >
                          Open 40 × 24 Dispatch Canvas
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </InteractiveButton>
                      </div>
                    </div>

                    <div className="lg:col-span-7 overflow-x-auto">
                      <table className="w-full text-xs border-collapse">
                        <thead>
                          <tr className="border-b border-[#E2E8F0] dark:border-[#1E293B] text-[#64748B] dark:text-[#94A3B8]">
                            <th scope="col" className="text-left py-2 pr-3 font-medium">
                              Station
                            </th>
                            <th scope="col" className="text-right py-2 px-3 font-medium">
                              Peak / Supply
                            </th>
                            <th scope="col" className="text-right py-2 px-3 font-medium">
                              Planned Shed
                            </th>
                            <th scope="col" className="text-right py-2 px-3 font-medium">
                              Replay Cost
                            </th>
                            <th scope="col" className="text-right py-2 pl-3 font-medium">
                              Status
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#F1F5F9] dark:divide-[#162133] font-mono tabular-nums">
                          {previewData.overview.stations.map((st) => (
                            <tr
                              key={st.station_id}
                              onClick={() => navigate('/stations')}
                              className="hover:bg-[#F8FAFC] dark:hover:bg-[#152033] transition-colors cursor-pointer"
                            >
                              <td className="py-2.5 pr-3 font-sans">
                                <span className="font-mono font-semibold text-[#0F172A] dark:text-white">
                                  {st.station_id}
                                </span>
                                <span className="ml-2 text-[#64748B] dark:text-[#94A3B8]">
                                  {st.station_name}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 text-right text-[#334155] dark:text-[#CBD5E1]">
                                {st.forecast_demand_peak_mw.toFixed(1)} /{' '}
                                {st.available_supply_peak_mw.toFixed(1)} MW
                              </td>
                              <td className="py-2.5 px-3 text-right text-[#0F172A] dark:text-white">
                                {st.planned_shed_feeder_hours} fdr-h
                              </td>
                              <td className="py-2.5 px-3 text-right text-[#0F172A] dark:text-white">
                                {formatCost(st.replay_cost)}
                              </td>
                              <td className="py-2.5 pl-3 text-right">
                                <span
                                  className={
                                    st.overload_hours > 0
                                      ? 'font-semibold text-[#DC2626] dark:text-[#FCA5A5]'
                                      : 'text-[#059669] dark:text-[#34D399]'
                                  }
                                >
                                  {st.overload_hours > 0
                                    ? `${st.overload_hours}h overload`
                                    : 'Balanced'}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </RevealSection>
        </section>

        {/* Section 01: Core Capabilities — Asymmetric Bento Grid */}
        <section
          id="capabilities"
          className="border-t border-[#E2E8F0] dark:border-[#1E293B] bg-white dark:bg-[#0C1320]/60 py-16 lg:py-24"
        >
          <div className="max-w-[1220px] mx-auto px-5 sm:px-8">
            <RevealSection className="max-w-2xl">
              <p className="text-xs font-medium text-[#0E7C86] dark:text-[#22B8C5]">
                Platform Capabilities
              </p>
              <h2 className="mt-2 font-display text-3xl sm:text-4xl font-bold tracking-[-0.025em] text-[#0F172A] dark:text-white">
                Built around the physics of distribution dispatch
              </h2>
              <p className="mt-3 text-base text-[#475569] dark:text-[#CBD5E1] leading-relaxed">
                Every workflow pairs statistical precision with operational realism—accounting for
                cold-load pickup, non-sheddable critical feeders, and verified backend replay.
              </p>
            </RevealSection>

            <div className="mt-12 grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Bento Card 1 (Wide 7-col with Aerial Substation Photography) */}
              <RevealSection className="lg:col-span-7">
                <div className="saas-card saas-card-interactive rounded-2xl overflow-hidden h-full flex flex-col">
                  <div className="h-56 sm:h-64 overflow-hidden bg-[#0F172A] relative">
                    {!aerialImgFailed ? (
                      <img
                        src={aerialSubstationImg}
                        alt="Symmetrical aerial view of an electrical substation yard and busbar layout"
                        referrerPolicy="no-referrer"
                        onError={() => setAerialImgFailed(true)}
                        className="w-full h-full object-cover transition-transform duration-700 ease-out hover:scale-[1.03]"
                      />
                    ) : (
                      <div className="w-full h-full bg-gradient-to-tr from-[#0F172A] to-[#1E3A5F]" />
                    )}
                  </div>
                  <div className="p-6 sm:p-7 flex-1 flex flex-col justify-between">
                    <div>
                      <h3 className="font-display text-lg font-semibold text-[#0F172A] dark:text-white">
                        01. Correlated Scenario Load-Shedding Optimizer
                      </h3>
                      <p className="mt-2 text-sm text-[#475569] dark:text-[#CBD5E1] leading-relaxed">
                        Evaluates candidate hourly shedding plans across K=8 correlated residual
                        demand scenarios, pricing consecutive &gt;2h and daily &gt;6h exposure
                        alongside post-outage pickup rebound so station breakers stay closed.
                      </p>
                    </div>
                    <div className="mt-5 pt-4 border-t border-[#F1F5F9] dark:border-[#1E293B] flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-mono text-[#64748B] dark:text-[#94A3B8]">
                        40 feeders × 24 hours · 5 stations
                      </span>
                      <button
                        type="button"
                        onClick={() => navigate('/task-c')}
                        className="font-medium text-[#0E7C86] dark:text-[#22B8C5] hover:underline inline-flex items-center gap-1 whitespace-nowrap"
                      >
                        Inspect planner <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </RevealSection>

              {/* Bento Card 2 (5-col Typographic Precision Card) */}
              <RevealSection delay={0.06} className="lg:col-span-5">
                <div className="saas-card saas-card-interactive rounded-2xl p-6 sm:p-7 h-full flex flex-col justify-between">
                  <div>
                    <h3 className="font-display text-lg font-semibold text-[#0F172A] dark:text-white">
                      02. Calibrated 6-Hour Trip-Risk Scoring
                    </h3>
                    <p className="mt-2 text-sm text-[#475569] dark:text-[#CBD5E1] leading-relaxed">
                      Predicts probability of unscheduled feeder trips across four daily 6-hour
                      windows with out-of-time calibration (Brier 0.0564) and a frozen 0.22 flag
                      threshold. Risk signals remain clearly separated from confirmed outages.
                    </p>

                    <dl className="mt-6 space-y-3 border-t border-[#F1F5F9] dark:border-[#1E293B] pt-5 text-xs">
                      <div className="flex justify-between">
                        <dt className="text-[#64748B] dark:text-[#94A3B8]">Model family</dt>
                        <dd className="font-mono font-medium text-[#0F172A] dark:text-white">
                          XGBoost · base27 features
                        </dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-[#64748B] dark:text-[#94A3B8]">Evaluated horizon</dt>
                        <dd className="font-mono font-medium text-[#0F172A] dark:text-white tabular-nums">
                          14,560 feeder-blocks
                        </dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-[#64748B] dark:text-[#94A3B8]">Frozen decision cutoff</dt>
                        <dd className="font-mono font-medium text-[#0E7C86] dark:text-[#22B8C5] tabular-nums">
                          p ≥ 0.22
                        </dd>
                      </div>
                    </dl>
                  </div>

                  <div className="mt-6 pt-4 border-t border-[#F1F5F9] dark:border-[#1E293B] flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-mono text-[#64748B] dark:text-[#94A3B8]">
                      Task A · 40 × 4 matrix
                    </span>
                    <button
                      type="button"
                      onClick={() => navigate('/task-a')}
                      className="font-medium text-[#0E7C86] dark:text-[#22B8C5] hover:underline inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      View risk matrix <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </RevealSection>

              {/* Bento Card 3 (5-col Typographic Card) */}
              <RevealSection className="lg:col-span-5">
                <div className="saas-card saas-card-interactive rounded-2xl p-6 sm:p-7 h-full flex flex-col justify-between">
                  <div>
                    <h3 className="font-display text-lg font-semibold text-[#0F172A] dark:text-white">
                      03. Unconstrained Hourly Demand Modeling
                    </h3>
                    <p className="mt-2 text-sm text-[#475569] dark:text-[#CBD5E1] leading-relaxed">
                      Forecasts true feeder demand in megawatts by isolating clean non-shedding
                      training hours, eliminating censored-load bias across residential, commercial,
                      industrial, and mixed circuits.
                    </p>

                    <dl className="mt-6 space-y-3 border-t border-[#F1F5F9] dark:border-[#1E293B] pt-5 text-xs">
                      <div className="flex justify-between">
                        <dt className="text-[#64748B] dark:text-[#94A3B8]">Pooled RMSE / MAE</dt>
                        <dd className="font-mono font-medium text-[#0F172A] dark:text-white tabular-nums">
                          0.478 MW / 0.285 MW
                        </dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-[#64748B] dark:text-[#94A3B8]">Explained variance</dt>
                        <dd className="font-mono font-medium text-[#0E7C86] dark:text-[#22B8C5] tabular-nums">
                          R² = 0.933
                        </dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-[#64748B] dark:text-[#94A3B8]">Clean validation hours</dt>
                        <dd className="font-mono font-medium text-[#0F172A] dark:text-white tabular-nums">
                          70,219 hourly rows
                        </dd>
                      </div>
                    </dl>
                  </div>

                  <div className="mt-6 pt-4 border-t border-[#F1F5F9] dark:border-[#1E293B] flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-mono text-[#64748B] dark:text-[#94A3B8]">
                      Task B · 24h MW curves
                    </span>
                    <button
                      type="button"
                      onClick={() => navigate('/task-b')}
                      className="font-medium text-[#0E7C86] dark:text-[#22B8C5] hover:underline inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      Open demand view <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </RevealSection>

              {/* Bento Card 4 (Wide 7-col with Architectural Atrium Photography) */}
              <RevealSection delay={0.06} className="lg:col-span-7">
                <div className="saas-card saas-card-interactive rounded-2xl overflow-hidden h-full flex flex-col sm:flex-row">
                  <div className="sm:w-5/12 min-h-[220px] overflow-hidden bg-[#1E293B] relative shrink-0">
                    {!atriumImgFailed ? (
                      <img
                        src={architectureAtriumImg}
                        alt="Minimalist architectural daylight interior of an energy planning headquarters"
                        referrerPolicy="no-referrer"
                        onError={() => setAtriumImgFailed(true)}
                        className="w-full h-full object-cover transition-transform duration-700 ease-out hover:scale-[1.03]"
                      />
                    ) : (
                      <div className="w-full h-full bg-gradient-to-br from-[#1E293B] to-[#0E7C86]/35" />
                    )}
                  </div>
                  <div className="p-6 sm:p-7 flex-1 flex flex-col justify-between">
                    <div>
                      <h3 className="font-display text-lg font-semibold text-[#0F172A] dark:text-white">
                        04. Authoritative 6-Rule Replay & Untouched Exports
                      </h3>
                      <p className="mt-2 text-sm text-[#475569] dark:text-[#CBD5E1] leading-relaxed">
                        The frontend never re-implements official replay scoring in browser
                        JavaScript. Every cost component, breaker-outage audit, and official
                        competition CSV streams straight from your Python pipeline artifacts.
                      </p>
                    </div>
                    <div className="mt-5 pt-4 border-t border-[#F1F5F9] dark:border-[#1E293B] flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="inline-flex items-center gap-1.5 text-[#059669] dark:text-[#34D399] font-medium whitespace-nowrap">
                        <ShieldCheck className="w-4 h-4 shrink-0" />
                        3 verified CSV artifacts
                      </span>
                      <button
                        type="button"
                        onClick={() => navigate('/reports')}
                        className="font-medium text-[#0E7C86] dark:text-[#22B8C5] hover:underline inline-flex items-center gap-1 whitespace-nowrap"
                      >
                        Exports & Model Card <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </RevealSection>
            </div>
          </div>
        </section>

        {/* Section 02: Validated Evidence — Interactive Benchmark Comparison */}
        <section id="validation" className="py-16 lg:py-24 max-w-[1220px] mx-auto px-5 sm:px-8">
          <RevealSection className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
            <div className="lg:col-span-5">
              <p className="text-xs font-medium text-[#0E7C86] dark:text-[#22B8C5]">
                Rolling-Origin Validation Proof
              </p>
              <h2 className="mt-2 font-display text-3xl font-bold tracking-[-0.025em] text-[#0F172A] dark:text-white">
                87.5% lower replay cost than leaving peaks unmitigated
              </h2>
              <p className="mt-3 text-sm sm:text-base text-[#475569] dark:text-[#CBD5E1] leading-relaxed">
                Evaluated across rolling origins (April, May, and June 2026) under the exact 6-rule
                replay engine. Select any strategy to inspect its expected cost, p90 tail exposure,
                and station overload hours.
              </p>

              <div className="mt-6 saas-card rounded-2xl p-5">
                <p className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">
                  Selected Strategy
                </p>
                <p className="mt-1 font-display text-base font-semibold text-[#0F172A] dark:text-white">
                  {activeBenchmark.name}
                </p>
                <p className="mt-2 text-xs text-[#475569] dark:text-[#CBD5E1] leading-relaxed">
                  {activeBenchmark.summary}
                </p>

                <dl className="mt-4 pt-4 border-t border-[#E2E8F0] dark:border-[#1E293B] grid grid-cols-3 gap-3 font-mono tabular-nums text-xs">
                  <div>
                    <dt className="font-sans text-[#64748B] dark:text-[#94A3B8]">Mean Cost</dt>
                    <dd className="mt-0.5 text-sm font-semibold text-[#0F172A] dark:text-white">
                      {formatCost(activeBenchmark.cost)}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-sans text-[#64748B] dark:text-[#94A3B8]">p90 Tail</dt>
                    <dd className="mt-0.5 text-sm font-semibold text-[#0F172A] dark:text-white">
                      {formatCost(activeBenchmark.p90Cost)}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-sans text-[#64748B] dark:text-[#94A3B8]">Overload st-h</dt>
                    <dd className="mt-0.5 text-sm font-semibold text-[#0E7C86] dark:text-[#22B8C5]">
                      {activeBenchmark.overloadStationHours.toFixed(2)}
                    </dd>
                  </div>
                </dl>
              </div>
            </div>

            <div className="lg:col-span-7 saas-card rounded-2xl p-6 sm:p-7">
              <div className="flex items-baseline justify-between gap-4 pb-4 border-b border-[#E2E8F0] dark:border-[#1E293B]">
                <h3 className="font-display text-base font-semibold text-[#0F172A] dark:text-white">
                  Expected Replay Cost Comparison
                </h3>
                <span className="font-mono text-xs text-[#64748B] dark:text-[#94A3B8]">
                  Lower is better · Exact 6-rule replay
                </span>
              </div>

              <div className="mt-5 space-y-3">
                {DISPATCH_BENCHMARKS.map((item) => {
                  const isSelected = item.id === selectedBenchmark;
                  const widthPct = Math.max(8, Math.round((item.cost / 18017.9) * 100));
                  const isHeroPlanner = item.id === 'feeder24_k8';

                  return (
                    <motion.button
                      key={item.id}
                      type="button"
                      onClick={() => setSelectedBenchmark(item.id)}
                      whileHover={{ x: 2 }}
                      transition={{ duration: 0.14, ease: SAAS_EASE }}
                      aria-pressed={isSelected}
                      className={`w-full text-left p-4 rounded-xl border transition-colors ${
                        isSelected
                          ? 'border-[#0E7C86] dark:border-[#22B8C5] bg-[#0E7C86]/[0.05] dark:bg-[#22B8C5]/[0.09]'
                          : 'border-[#E2E8F0] dark:border-[#1E293B] bg-[#F8FAFC] dark:bg-[#0D1420] hover:border-[#CBD5E1] dark:hover:border-[#334155]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <span className="font-display text-sm font-semibold text-[#0F172A] dark:text-white">
                          {item.name}
                        </span>
                        <span className="font-mono text-xs tabular-nums text-[#0F172A] dark:text-white font-semibold">
                          {formatCost(item.cost)}
                          {item.savingsVsNoShed > 0 && (
                            <span className="ml-2 text-[#059669] dark:text-[#34D399] font-normal">
                              -{item.savingsVsNoShed.toFixed(1)}%
                            </span>
                          )}
                        </span>
                      </div>

                      <div className="mt-2.5 h-2.5 rounded-full bg-[#E2E8F0] dark:bg-[#1E293B] overflow-hidden">
                        <motion.div
                          initial={{ scaleX: 0 }}
                          whileInView={{ scaleX: 1 }}
                          viewport={{ once: true, amount: 0.2 }}
                          transition={{ duration: 0.55, ease: SAAS_EASE }}
                          style={{ width: `${widthPct}%`, transformOrigin: 'left center' }}
                          className={`h-full rounded-full ${
                            isHeroPlanner
                              ? 'bg-[#0E7C86] dark:bg-[#22B8C5]'
                              : item.id === 'no_shed'
                                ? 'bg-[#DC2626]/75'
                                : item.id === 'greedy'
                                  ? 'bg-[#D97706]/80'
                                  : 'bg-[#059669]'
                          }`}
                        />
                      </div>
                    </motion.button>
                  );
                })}
              </div>

              <div className="mt-5 pt-4 border-t border-[#E2E8F0] dark:border-[#1E293B] flex flex-wrap items-center justify-between gap-3 text-xs">
                <span className="text-[#64748B] dark:text-[#94A3B8]">
                  Source: <span className="font-mono">reports/task_c_validation_proxy_summary.json</span>
                </span>
                <button
                  type="button"
                  onClick={() => navigate('/models')}
                  className="font-medium text-[#0E7C86] dark:text-[#22B8C5] hover:underline inline-flex items-center gap-1"
                >
                  Open full model intelligence <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </RevealSection>
        </section>

        {/* Section 03: Architecture & Drop-In Python Backend Integration */}
        <section
          id="integration"
          className="border-t border-[#E2E8F0] dark:border-[#1E293B] bg-white dark:bg-[#0C1320]/60 py-16 lg:py-24"
        >
          <div id="architecture" className="max-w-[1220px] mx-auto px-5 sm:px-8">
            <RevealSection className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
              <div className="max-w-2xl">
                <p className="text-xs font-medium text-[#0E7C86] dark:text-[#22B8C5]">
                  Drop-In Backend Architecture
                </p>
                <h2 className="mt-2 font-display text-3xl sm:text-4xl font-bold tracking-[-0.025em] text-[#0F172A] dark:text-white">
                  Built to plug directly into your Python pipeline
                </h2>
                <p className="mt-3 text-base text-[#475569] dark:text-[#CBD5E1] leading-relaxed">
                  All API paths, TypeScript contracts, and Zod schemas live in one centralized
                  service layer while <span className="font-mono text-sm">src/feeder24/</span>{' '}
                  remains completely untouched. Point <span className="font-mono text-sm">VITE_API_BASE_URL</span>{' '}
                  to FastAPI and switch out of Demo Mode in seconds.
                </p>
              </div>

              <SegmentedControl<IntegrationGroup>
                ariaLabel="Backend API contract categories"
                layoutId="landing-api-tabs"
                value={integrationTab}
                onChange={setIntegrationTab}
                options={[
                  { value: 'runs', label: 'Runs' },
                  { value: 'forecasts', label: 'Forecasts' },
                  { value: 'dispatch', label: 'Dispatch' },
                  { value: 'exports', label: 'Exports' },
                ]}
              />
            </RevealSection>

            <div className="mt-8 grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
              {/* Left: Typed Endpoint Contract Table */}
              <div className="lg:col-span-7 saas-card rounded-2xl p-6">
                <AnimatePresence mode="wait">
                  <motion.div
                    key={integrationTab}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.18, ease: SAAS_EASE }}
                  >
                    <div className="flex flex-wrap items-baseline justify-between gap-2 pb-4 border-b border-[#E2E8F0] dark:border-[#1E293B]">
                      <h3 className="font-display text-base font-semibold text-[#0F172A] dark:text-white">
                        {activeIntegration.label}
                      </h3>
                      <span className="font-mono text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                        {activeIntegration.pythonModule}
                      </span>
                    </div>
                    <p className="mt-3 text-sm text-[#475569] dark:text-[#CBD5E1]">
                      {activeIntegration.description}
                    </p>

                    <div className="mt-5 divide-y divide-[#F1F5F9] dark:divide-[#162133]">
                      {activeIntegration.endpoints.map((ep) => (
                        <div
                          key={`${ep.method}-${ep.path}`}
                          className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span
                              className={`font-mono text-[11px] font-semibold w-10 shrink-0 ${
                                ep.method === 'POST'
                                  ? 'text-[#D97706] dark:text-[#FBBF24]'
                                  : 'text-[#0E7C86] dark:text-[#22B8C5]'
                              }`}
                            >
                              {ep.method}
                            </span>
                            <code className="font-mono text-xs text-[#0F172A] dark:text-[#F1F5F9] truncate">
                              {ep.path}
                            </code>
                          </div>
                          <span className="text-xs text-[#64748B] dark:text-[#94A3B8] sm:text-right">
                            {ep.note}
                          </span>
                        </div>
                      ))}
                    </div>
                  </motion.div>
                </AnimatePresence>
              </div>

              {/* Right: Zero-Friction Integration Box */}
              <div className="lg:col-span-5 saas-card rounded-2xl p-6 flex flex-col justify-between">
                <div>
                  <h3 className="font-display text-base font-semibold text-[#0F172A] dark:text-white">
                    Three-file integration boundary
                  </h3>
                  <p className="mt-2 text-sm text-[#475569] dark:text-[#CBD5E1] leading-relaxed">
                    Every workspace reads strictly from typed service interfaces—demo fixtures stay
                    isolated and visibly marked until you connect your live server.
                  </p>

                  <ul className="mt-4 space-y-2 text-xs text-[#475569] dark:text-[#CBD5E1]">
                    <li className="flex justify-between gap-2 py-1.5 border-b border-[#F1F5F9] dark:border-[#162133]">
                      <code className="font-mono text-[#0F172A] dark:text-white">
                        src/services/endpoints.ts
                      </code>
                      <span>REST route registry</span>
                    </li>
                    <li className="flex justify-between gap-2 py-1.5 border-b border-[#F1F5F9] dark:border-[#162133]">
                      <code className="font-mono text-[#0F172A] dark:text-white">
                        src/types/domain.ts
                      </code>
                      <span>JSON payload schemas</span>
                    </li>
                    <li className="flex justify-between gap-2 py-1.5">
                      <code className="font-mono text-[#0F172A] dark:text-white">
                        src/services/feederService.ts
                      </code>
                      <span>Live / Demo adapter</span>
                    </li>
                  </ul>

                  <div className="mt-5 rounded-xl bg-[#0F172A] text-[#E2E8F0] p-4 font-mono text-xs">
                    <div className="flex items-center justify-between pb-2.5 mb-2.5 border-b border-[#1E293B]">
                      <span className="text-[#94A3B8]">.env.local</span>
                      <button
                        type="button"
                        onClick={() => void handleCopyEnv()}
                        className="inline-flex items-center gap-1.5 text-[11px] text-[#5CE1EC] hover:text-white transition-colors"
                      >
                        {copiedEnv ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            Copy config
                          </>
                        )}
                      </button>
                    </div>
                    <pre className="whitespace-pre-wrap leading-relaxed text-[11.5px] text-[#CBD5E1]">
                      {ENV_SNIPPET}
                    </pre>
                  </div>
                </div>

                <div className="mt-5 flex flex-wrap items-center gap-3">
                  <InteractiveButton
                    variant="primary"
                    size="md"
                    onClick={() => navigate('/settings')}
                    className="flex-1"
                  >
                    Configure Backend URL
                    <ArrowRight className="w-4 h-4" />
                  </InteractiveButton>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Final Call to Action */}
        <section className="py-16 lg:py-20 max-w-[1220px] mx-auto px-5 sm:px-8">
          <RevealSection>
            <div className="rounded-2xl bg-[#0F172A] dark:bg-[#101827] border border-[#1E293B] px-7 py-10 sm:px-12 sm:py-14 flex flex-col lg:flex-row lg:items-center justify-between gap-8 text-white">
              <div className="max-w-xl">
                <p className="text-xs font-medium text-[#5CE1EC]">
                  Ready for Day-Ahead Operations
                </p>
                <h2 className="mt-2 font-display text-2xl sm:text-3xl font-bold tracking-[-0.025em] text-white">
                  Inspect tomorrow’s distribution plan across all 40 feeders.
                </h2>
                <p className="mt-2.5 text-sm sm:text-base text-[#CBD5E1] leading-relaxed">
                  Explore the full interactive workspace using deterministic LDC sample fixtures or
                  point directly to your live Python FastAPI service.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3 shrink-0">
                <InteractiveButton
                  variant="accent"
                  size="lg"
                  onClick={() => navigate('/workspace')}
                >
                  Open Workspace
                  <ArrowRight className="w-4 h-4" />
                </InteractiveButton>
              </div>
            </div>
          </RevealSection>
        </section>
      </main>

      {/* Quiet Editorial Footer */}
      <footer className="border-t border-[#E2E8F0] dark:border-[#1E293B] bg-[#F8FAFC] dark:bg-[#090E17]">
        <div className="max-w-[1220px] mx-auto px-5 sm:px-8 py-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="space-y-2">
            <FeederLogo showDescriptor={false} />
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
              Lahore Distribution Company · Day-ahead forecasting, trip-risk assessment, and dispatch optimization.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
            <Link to="/workspace" className="hover:text-[#0F172A] dark:hover:text-white transition-colors">
              Overview
            </Link>
            <Link to="/task-a" className="hover:text-[#0F172A] dark:hover:text-white transition-colors">
              Trip Risk
            </Link>
            <Link to="/task-b" className="hover:text-[#0F172A] dark:hover:text-white transition-colors">
              Demand Forecast
            </Link>
            <Link to="/task-c" className="hover:text-[#0F172A] dark:hover:text-white transition-colors">
              Dispatch Planner
            </Link>
            <Link to="/reports" className="hover:text-[#0F172A] dark:hover:text-white transition-colors">
              Exports
            </Link>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} theme`}
              className="inline-flex items-center gap-1.5 text-[#475569] dark:text-[#CBD5E1] hover:text-[#0F172A] dark:hover:text-white transition-colors"
            >
              {theme === 'light' ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
              <span>{theme === 'light' ? 'Dark' : 'Light'}</span>
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};
