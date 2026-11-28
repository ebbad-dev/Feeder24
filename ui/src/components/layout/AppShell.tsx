import React, { useMemo, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Building2,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Database,
  FileSpreadsheet,
  GitBranch,
  Home,
  LayoutDashboard,
  Menu,
  Moon,
  Settings,
  SlidersHorizontal,
  Sun,
  X,
} from 'lucide-react';
import { useAppContext } from '../../app/AppContext';
import { FeederLogo } from '../shared/FeederLogo';
import { PageTransition, SAAS_EASE, SAAS_SPRING } from '../ui/MotionPrimitives';

interface NavItem {
  path: string;
  label: string;
  shortLabel: string;
  section: 'core' | 'models' | 'system';
  icon: React.FC<{ className?: string }>;
}

export const NAV_ITEMS: NavItem[] = [
  { path: '/workspace', label: 'Overview', shortLabel: 'Overview', section: 'core', icon: LayoutDashboard },
  { path: '/stations', label: 'Grid Stations', shortLabel: 'Stations', section: 'core', icon: Building2 },
  { path: '/task-a', label: 'Trip Risk', shortLabel: 'Trip Risk', section: 'models', icon: AlertTriangle },
  { path: '/task-b', label: 'Demand Forecast', shortLabel: 'Demand', section: 'models', icon: BarChart3 },
  { path: '/task-c', label: 'Dispatch Planner', shortLabel: 'Dispatch', section: 'models', icon: SlidersHorizontal },
  { path: '/feeders', label: 'Feeder Explorer', shortLabel: 'Feeders', section: 'models', icon: GitBranch },
  { path: '/data-runs', label: 'Data & Runs', shortLabel: 'Data & Runs', section: 'system', icon: Database },
  { path: '/models', label: 'Model Intelligence', shortLabel: 'Models', section: 'system', icon: Cpu },
  { path: '/reports', label: 'Reports & Exports', shortLabel: 'Exports', section: 'system', icon: FileSpreadsheet },
  { path: '/settings', label: 'Settings', shortLabel: 'Settings', section: 'system', icon: Settings },
];

const SECTION_LABELS: Record<NavItem['section'], string> = {
  core: 'Workspace',
  models: 'Intelligence',
  system: 'Operations',
};

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    theme,
    toggleTheme,
    demoMode,
    backendHealth,
    runs,
    selectedRunId,
    setSelectedRunId,
    selectedDate,
    availableDates,
    setSelectedDate,
    selectedStationId,
    setSelectedStationId,
    overview,
    qualityReport,
    sidebarCollapsed,
    setSidebarCollapsed,
  } = useAppContext();

  const location = useLocation();
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [warningsOpen, setWarningsOpen] = useState(false);

  const currentNav = useMemo(
    () => NAV_ITEMS.find((item) => item.path === location.pathname) ?? NAV_ITEMS[0],
    [location.pathname]
  );

  const stationOptions = useMemo(() => {
    const list = overview?.stations ?? [];
    return [
      { id: 'ALL', label: 'All Stations (5)' },
      ...list.map((s) => ({
        id: s.station_id,
        label: `${s.station_id} · ${s.station_name.split(' ')[0]}`,
      })),
    ];
  }, [overview]);

  const activeWarnings = useMemo(() => {
    const items: Array<{ source: string; text: string; severity: 'warning' | 'error' }> = [];
    if (qualityReport) {
      for (const f of qualityReport.files) {
        if (f.validation_status === 'failed') {
          items.push({
            source: f.file_name,
            text: f.validation_messages[0] ?? 'Validation check failed',
            severity: 'error',
          });
        } else if (f.validation_status === 'warning') {
          items.push({
            source: f.file_name,
            text: f.validation_messages[0] ?? 'Data cleaning advisory',
            severity: 'warning',
          });
        }
      }
    }
    if (overview) {
      for (const st of overview.stations) {
        if (st.overload_hours > 0) {
          items.push({
            source: `${st.station_id} Dispatch`,
            text: `Residual overload projected in ${st.overload_hours} hour(s) on ${selectedDate}.`,
            severity: 'error',
          });
        }
      }
    }
    return items;
  }, [qualityReport, overview, selectedDate]);

  const groupedSections: Array<NavItem['section']> = ['core', 'models', 'system'];

  const sidebarContent = (isMobile = false) => {
    const isCollapsed = !isMobile && sidebarCollapsed;

    return (
      <div className="flex flex-col h-full bg-white dark:bg-[#0C1320] text-[#0F172A] dark:text-[#F1F5F9] border-r border-[#E2E8F0] dark:border-[#1B2638]">
        {/* Brand Header */}
        <div className="h-16 px-4 flex items-center justify-between border-b border-[#E2E8F0] dark:border-[#1B2638] shrink-0">
          <Link
            to="/"
            onClick={() => isMobile && setMobileMenuOpen(false)}
            aria-label="Return to FEEDER-24 product home"
            className="min-w-0 hover:opacity-85 transition-opacity"
          >
            <FeederLogo compact={isCollapsed} showDescriptor={!isCollapsed} />
          </Link>
          {isMobile ? (
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Close navigation menu"
              className="p-2 text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-white rounded-lg hover:bg-[#F1F5F9] dark:hover:bg-[#152033] transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
              aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className="p-1.5 text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-white hover:bg-[#F1F5F9] dark:hover:bg-[#152033] rounded-lg transition-colors"
            >
              {sidebarCollapsed ? (
                <ChevronRight className="w-4 h-4" />
              ) : (
                <ChevronLeft className="w-4 h-4" />
              )}
            </button>
          )}
        </div>

        {/* Grouped SaaS Workspace Navigation */}
        <nav
          aria-label="Primary workspaces"
          className="flex-1 overflow-y-auto py-4 px-3 space-y-5"
        >
          {groupedSections.map((sec) => {
            const items = NAV_ITEMS.filter((item) => item.section === sec);
            return (
              <div key={sec}>
                {!isCollapsed && (
                  <p className="px-2.5 mb-1.5 text-[11px] font-medium text-[#94A3B8] dark:text-[#64748B]">
                    {SECTION_LABELS[sec]}
                  </p>
                )}
                <div className="space-y-0.5">
                  {items.map((item) => {
                    const Icon = item.icon;
                    return (
                      <NavLink
                        key={item.path}
                        to={item.path}
                        onClick={() => isMobile && setMobileMenuOpen(false)}
                        title={isCollapsed ? item.label : undefined}
                        className={({ isActive }) =>
                          `group relative flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-[13px] font-medium transition-colors whitespace-nowrap ${
                            isActive
                              ? 'text-[#0E7C86] dark:text-[#5CE1EC]'
                              : 'text-[#475569] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F1F5F9] hover:bg-[#F8FAFC] dark:hover:bg-[#152033]/70'
                          }`
                        }
                      >
                        {({ isActive }) => (
                          <>
                            {isActive && (
                              <motion.span
                                layoutId={isMobile ? 'saas-nav-mobile-active' : 'saas-nav-active'}
                                transition={SAAS_SPRING}
                                aria-hidden="true"
                                className="absolute inset-0 rounded-xl bg-[#0E7C86]/[0.09] dark:bg-[#22B8C5]/[0.14] border border-[#0E7C86]/15 dark:border-[#22B8C5]/20"
                              />
                            )}
                            <Icon
                              className={`relative z-10 w-4 h-4 shrink-0 transition-transform duration-150 group-hover:scale-105 ${
                                isActive
                                  ? 'text-[#0E7C86] dark:text-[#22B8C5]'
                                  : 'text-[#94A3B8] dark:text-[#64748B] group-hover:text-[#475569] dark:group-hover:text-[#CBD5E1]'
                              }`}
                            />
                            {!isCollapsed && (
                              <span className="relative z-10 truncate">{item.label}</span>
                            )}
                          </>
                        )}
                      </NavLink>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>

        {/* Bottom Workspace Context */}
        <div className="p-3 border-t border-[#E2E8F0] dark:border-[#1B2638] space-y-2 text-xs shrink-0">
          {!isCollapsed && (
            <div className="rounded-xl bg-[#F8FAFC] dark:bg-[#111A2B] border border-[#E2E8F0] dark:border-[#1E293B] p-2.5 space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-[#64748B] dark:text-[#94A3B8]">Source</span>
                <span
                  className={`font-mono font-medium ${
                    demoMode
                      ? 'text-[#B45309] dark:text-[#FBBF24]'
                      : backendHealth.connected
                        ? 'text-[#059669] dark:text-[#34D399]'
                        : 'text-[#DC2626] dark:text-[#FCA5A5]'
                  }`}
                >
                  {demoMode
                    ? 'Demo Fixtures'
                    : backendHealth.connected
                      ? 'Live API'
                      : 'API Offline'}
                </span>
              </div>
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-[#64748B] dark:text-[#94A3B8]">Run</span>
                <span className="font-mono text-[#0F172A] dark:text-[#E2E8F0] truncate max-w-[132px] tabular-nums">
                  {selectedRunId || 'None'}
                </span>
              </div>
            </div>
          )}

          <div className="flex items-center gap-1.5">
            <Link
              to="/"
              onClick={() => isMobile && setMobileMenuOpen(false)}
              title={isCollapsed ? 'Product Home' : undefined}
              className="flex-1 flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl border border-[#E2E8F0] dark:border-[#1E293B] bg-white dark:bg-[#101827] hover:bg-[#F1F5F9] dark:hover:bg-[#162133] text-[#475569] dark:text-[#CBD5E1] transition-colors whitespace-nowrap"
            >
              <Home className="w-3.5 h-3.5 shrink-0" />
              {!isCollapsed && <span>Product Home</span>}
            </Link>

            {!isCollapsed && (
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} theme`}
                className="p-2 rounded-xl border border-[#E2E8F0] dark:border-[#1E293B] bg-white dark:bg-[#101827] hover:bg-[#F1F5F9] dark:hover:bg-[#162133] text-[#475569] dark:text-[#CBD5E1] transition-colors shrink-0"
              >
                {theme === 'light' ? (
                  <Moon className="w-3.5 h-3.5" />
                ) : (
                  <Sun className="w-3.5 h-3.5" />
                )}
              </button>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-screen flex bg-[#F8FAFC] dark:bg-[#090E17] text-[#0F172A] dark:text-[#F1F5F9]">
      {/* Desktop Collapsible Sidebar */}
      <aside
        className={`hidden lg:block shrink-0 sticky top-0 h-screen transition-[width] duration-200 ease-out ${
          sidebarCollapsed ? 'w-[72px]' : 'w-[254px]'
        }`}
      >
        {sidebarContent(false)}
      </aside>

      {/* Mobile Navigation Drawer */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <motion.div
              initial={{ x: -272 }}
              animate={{ x: 0 }}
              exit={{ x: -272 }}
              transition={{ duration: 0.24, ease: SAAS_EASE }}
              className="w-[268px] max-w-[85vw] h-full shadow-2xl relative z-10"
            >
              {sidebarContent(true)}
            </motion.div>
            <motion.button
              type="button"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              aria-label="Dismiss navigation drawer"
              className="flex-1 bg-[#090E17]/55 backdrop-blur-[2px]"
              onClick={() => setMobileMenuOpen(false)}
            />
          </div>
        )}
      </AnimatePresence>

      {/* Right Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Refined Glass SaaS Header Bar */}
        <header className="sticky top-0 z-30 h-14 lg:h-16 px-4 lg:px-7 bg-white/85 dark:bg-[#0B111C]/85 backdrop-blur-md border-b border-[#E2E8F0] dark:border-[#1B2638] flex items-center justify-between gap-4">
          {/* Left: Mobile trigger + Clean SaaS Breadcrumb */}
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 -ml-1.5 rounded-xl text-[#475569] dark:text-[#94A3B8] hover:bg-[#F1F5F9] dark:hover:bg-[#162133] transition-colors"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 min-w-0 text-sm">
              <Link
                to="/"
                className="hidden sm:inline text-xs font-medium text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-white transition-colors whitespace-nowrap"
              >
                FEEDER-24
              </Link>
              <span
                className="hidden sm:inline text-[#CBD5E1] dark:text-[#334155]"
                aria-hidden="true"
              >
                /
              </span>
              <h1 className="font-display font-semibold text-[#0F172A] dark:text-white truncate whitespace-nowrap">
                {currentNav.label}
              </h1>
            </div>
          </div>

          {/* Right: Synchronized Workspace Filters & Utilities */}
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            {/* Run Selector */}
            <label className="hidden xl:flex items-center text-xs">
              <span className="sr-only">Selected inference run</span>
              <select
                aria-label="Selected inference run"
                value={selectedRunId}
                onChange={(e) => setSelectedRunId(e.target.value)}
                className="h-9 px-3 rounded-xl border border-[#E2E8F0] dark:border-[#1E293B] bg-[#F8FAFC] dark:bg-[#111A2B] hover:border-[#CBD5E1] dark:hover:border-[#334155] text-[#0F172A] dark:text-[#F1F5F9] font-mono text-xs tabular-nums focus:border-[#0E7C86] dark:focus:border-[#22B8C5] outline-none transition-colors"
              >
                {runs.length === 0 ? (
                  <option value="">No runs</option>
                ) : (
                  runs.map((r) => (
                    <option key={r.run_id} value={r.run_id}>
                      {r.run_id} ({r.status})
                    </option>
                  ))
                )}
              </select>
            </label>

            {/* Target Window Selector */}
            <label className="hidden md:flex items-center text-xs">
              <span className="sr-only">Target day window</span>
              <select
                aria-label="Target day window"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="h-9 px-3 rounded-xl border border-[#E2E8F0] dark:border-[#1E293B] bg-[#F8FAFC] dark:bg-[#111A2B] hover:border-[#CBD5E1] dark:hover:border-[#334155] text-[#0F172A] dark:text-[#F1F5F9] font-mono text-xs tabular-nums focus:border-[#0E7C86] dark:focus:border-[#22B8C5] outline-none transition-colors"
              >
                {availableDates.map((d) => (
                  <option key={d} value={d}>
                    Target {d}
                  </option>
                ))}
              </select>
            </label>

            {/* Grid Station Selector */}
            <label className="flex items-center text-xs">
              <span className="sr-only">Grid station filter</span>
              <select
                aria-label="Grid station filter"
                value={selectedStationId}
                onChange={(e) => setSelectedStationId(e.target.value)}
                className="h-9 px-3 rounded-xl border border-[#E2E8F0] dark:border-[#1E293B] bg-[#F8FAFC] dark:bg-[#111A2B] hover:border-[#CBD5E1] dark:hover:border-[#334155] text-[#0F172A] dark:text-[#F1F5F9] font-mono text-xs focus:border-[#0E7C86] dark:focus:border-[#22B8C5] outline-none transition-colors min-w-[152px]"
              >
                {stationOptions.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.label}
                  </option>
                ))}
              </select>
            </label>

            {/* Advisories Popover Trigger */}
            <div className="relative">
              <motion.button
                type="button"
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.96 }}
                transition={{ duration: 0.14, ease: SAAS_EASE }}
                onClick={() => setWarningsOpen((v) => !v)}
                aria-expanded={warningsOpen}
                aria-label={`Operational advisories (${activeWarnings.length})`}
                className={`h-9 px-3 rounded-xl border text-xs font-mono inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                  activeWarnings.some((w) => w.severity === 'error')
                    ? 'border-[#DC2626]/40 text-[#B91C1C] dark:text-[#FCA5A5] bg-[#DC2626]/[0.07]'
                    : 'border-[#E2E8F0] dark:border-[#1E293B] bg-[#F8FAFC] dark:bg-[#111A2B] text-[#475569] dark:text-[#CBD5E1] hover:border-[#CBD5E1] dark:hover:border-[#334155]'
                }`}
              >
                <Activity className="w-3.5 h-3.5" />
                <span className="tabular-nums">{activeWarnings.length}</span>
              </motion.button>

              <AnimatePresence>
                {warningsOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 6, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 4, scale: 0.98 }}
                    transition={{ duration: 0.16, ease: SAAS_EASE }}
                    role="dialog"
                    aria-label="Validation and dispatch advisories"
                    className="absolute right-0 mt-2 w-80 sm:w-96 rounded-2xl border border-[#E2E8F0] dark:border-[#1E293B] bg-white dark:bg-[#101827] shadow-[0_18px_42px_-12px_rgba(15,23,42,0.22)] p-4 z-40"
                  >
                    <div className="flex items-center justify-between pb-2.5 border-b border-[#F1F5F9] dark:border-[#1E293B]">
                      <span className="font-display text-xs font-semibold text-[#0F172A] dark:text-white">
                        Validation & Dispatch Advisories
                      </span>
                      <button
                        type="button"
                        onClick={() => setWarningsOpen(false)}
                        aria-label="Close advisories"
                        className="p-1 rounded-lg text-[#64748B] hover:text-[#0F172A] dark:hover:text-white hover:bg-[#F1F5F9] dark:hover:bg-[#162133]"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="mt-3 max-h-64 overflow-y-auto space-y-2">
                      {activeWarnings.length === 0 ? (
                        <p className="text-xs text-[#64748B] dark:text-[#94A3B8] py-2">
                          No validation or overload advisories for the current run and target day.
                        </p>
                      ) : (
                        activeWarnings.map((item, idx) => (
                          <div
                            key={idx}
                            className="p-3 rounded-xl border border-[#E2E8F0] dark:border-[#1E293B] bg-[#F8FAFC] dark:bg-[#0D1420] text-xs"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono font-semibold text-[#0F172A] dark:text-white">
                                {item.source}
                              </span>
                              <span
                                className={`font-mono text-[11px] ${
                                  item.severity === 'error'
                                    ? 'text-[#B91C1C] dark:text-[#FCA5A5]'
                                    : 'text-[#B45309] dark:text-[#FBBF24]'
                                }`}
                              >
                                {item.severity === 'error' ? 'Attention' : 'Advisory'}
                              </span>
                            </div>
                            <p className="mt-1 text-[#475569] dark:text-[#CBD5E1]">{item.text}</p>
                          </div>
                        ))
                      )}
                    </div>
                    <div className="mt-3 pt-2.5 border-t border-[#F1F5F9] dark:border-[#1E293B] flex justify-end">
                      <button
                        type="button"
                        onClick={() => {
                          setWarningsOpen(false);
                          navigate('/data-runs');
                        }}
                        className="text-xs font-medium text-[#0E7C86] dark:text-[#22B8C5] hover:underline"
                      >
                        Inspect full data quality report
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Compact Theme Toggle */}
            <motion.button
              type="button"
              whileHover={{ y: -1 }}
              whileTap={{ scale: 0.94 }}
              transition={{ duration: 0.14, ease: SAAS_EASE }}
              onClick={toggleTheme}
              aria-label={`Toggle theme (current: ${theme})`}
              className="h-9 w-9 rounded-xl border border-[#E2E8F0] dark:border-[#1E293B] bg-[#F8FAFC] dark:bg-[#111A2B] flex items-center justify-center text-[#475569] dark:text-[#CBD5E1] hover:border-[#CBD5E1] dark:hover:border-[#334155] transition-colors shrink-0"
            >
              {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </motion.button>
          </div>
        </header>

        {/* Main SaaS Workspace Canvas with Smooth Route Transitions */}
        <main className="flex-1 p-4 sm:p-6 lg:p-7 max-w-[1520px] w-full mx-auto">
          <PageTransition routeKey={location.pathname}>{children}</PageTransition>
        </main>
      </div>
    </div>
  );
};
