import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { DataQualityReport, RunOverviewPayload, RunSummary } from '../types/domain';
import { getFeederService } from '../services/feederService';
import { getApiBaseUrl, setApiBaseUrl } from '../services/apiClient';
import { DEMO_TARGET_WINDOWS } from '../data/demoFixtures';

export type ThemeMode = 'light' | 'dark';

interface AppContextValue {
  theme: ThemeMode;
  toggleTheme: () => void;
  setTheme: (mode: ThemeMode) => void;

  demoMode: boolean;
  setDemoMode: (enabled: boolean) => void;

  apiBaseUrl: string;
  updateApiBaseUrl: (url: string) => void;
  backendHealth: { checked: boolean; connected: boolean; detail: string };
  refreshHealth: () => Promise<void>;

  runs: RunSummary[];
  runsLoading: boolean;
  runsError: string | null;
  refreshRuns: () => Promise<void>;

  selectedRunId: string;
  selectedRun: RunSummary | null;
  setSelectedRunId: (runId: string) => void;

  selectedDate: string;
  availableDates: string[];
  setSelectedDate: (date: string) => void;

  selectedStationId: string; // 'ALL' or 'GS1'..'GS5'
  setSelectedStationId: (stationId: string) => void;

  overview: RunOverviewPayload | null;
  overviewLoading: boolean;
  overviewError: string | null;
  refreshOverview: () => Promise<void>;

  qualityReport: DataQualityReport | null;
  sidebarCollapsed: boolean;
  setSidebarCollapsed: (collapsed: boolean) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

function readInitialTheme(): ThemeMode {
  try {
    const saved = window.localStorage.getItem('feeder24_theme');
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // fallback to light default
  }
  return 'light';
}

function readInitialDemoMode(): boolean {
  try {
    const saved = window.localStorage.getItem('feeder24_demo_mode');
    if (saved === 'true') return true;
    if (saved === 'false') return false;
  } catch {
    // fallback
  }
  const envDemo = import.meta.env.VITE_DEMO_MODE as string | undefined;
  return envDemo !== 'false';
}

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme, setThemeState] = useState<ThemeMode>(readInitialTheme);
  const [demoMode, setDemoModeState] = useState<boolean>(readInitialDemoMode);
  const [apiBaseUrl, setApiBaseUrlState] = useState<string>(getApiBaseUrl);
  const [backendHealth, setBackendHealth] = useState({
    checked: false,
    connected: false,
    detail: 'Checking connection…',
  });

  const [runs, setRuns] = useState<RunSummary[]>([]);
  const [runsLoading, setRunsLoading] = useState<boolean>(true);
  const [runsError, setRunsError] = useState<string | null>(null);

  const [selectedRunId, setSelectedRunIdState] = useState<string>('');
  const [selectedDate, setSelectedDate] = useState<string>(DEMO_TARGET_WINDOWS[0]);
  const [selectedStationId, setSelectedStationId] = useState<string>('ALL');

  const [overview, setOverview] = useState<RunOverviewPayload | null>(null);
  const [overviewLoading, setOverviewLoading] = useState<boolean>(false);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [qualityReport, setQualityReport] = useState<DataQualityReport | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(false);

  // Sync theme to document root class and localStorage
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      window.localStorage.setItem('feeder24_theme', theme);
    } catch {
      // ignore
    }
  }, [theme]);

  const setTheme = useCallback((mode: ThemeMode) => setThemeState(mode), []);
  const toggleTheme = useCallback(
    () => setThemeState((prev) => (prev === 'light' ? 'dark' : 'light')),
    []
  );

  const setDemoMode = useCallback((enabled: boolean) => {
    setDemoModeState(enabled);
    try {
      window.localStorage.setItem('feeder24_demo_mode', String(enabled));
    } catch {
      // ignore
    }
  }, []);

  const updateApiBaseUrl = useCallback((url: string) => {
    setApiBaseUrl(url);
    setApiBaseUrlState(getApiBaseUrl());
  }, []);

  const service = useMemo(() => getFeederService(demoMode), [demoMode]);

  const refreshHealth = useCallback(async () => {
    const status = await service.checkHealth();
    setBackendHealth({ checked: true, ...status });
  }, [service]);

  const refreshRuns = useCallback(async () => {
    setRunsLoading(true);
    setRunsError(null);
    try {
      const list = await service.listRuns();
      setRuns(list);
      setSelectedRunIdState((prev) => {
        if (prev && list.some((r) => r.run_id === prev)) return prev;
        const firstCompleted = list.find((r) => r.status === 'completed');
        return firstCompleted?.run_id ?? list[0]?.run_id ?? '';
      });
    } catch (err) {
      setRuns([]);
      setSelectedRunIdState('');
      setRunsError(err instanceof Error ? err.message : 'Unable to retrieve run history');
    } finally {
      setRunsLoading(false);
    }
  }, [service]);

  useEffect(() => {
    void refreshHealth();
    void refreshRuns();
  }, [refreshHealth, refreshRuns, apiBaseUrl]);

  const selectedRun = useMemo(
    () => runs.find((r) => r.run_id === selectedRunId) ?? null,
    [runs, selectedRunId]
  );

  const availableDates = useMemo(() => {
    if (selectedRun && selectedRun.target_windows.length > 0) {
      return selectedRun.target_windows;
    }
    return DEMO_TARGET_WINDOWS;
  }, [selectedRun]);

  useEffect(() => {
    if (availableDates.length > 0 && !availableDates.includes(selectedDate)) {
      setSelectedDate(availableDates[0]);
    }
  }, [availableDates, selectedDate]);

  const setSelectedRunId = useCallback((runId: string) => {
    setSelectedRunIdState(runId);
  }, []);

  const refreshOverview = useCallback(async () => {
    if (!selectedRunId || !selectedDate) {
      setOverview(null);
      return;
    }
    const runObj = runs.find((r) => r.run_id === selectedRunId);
    if (runObj && runObj.status !== 'completed') {
      setOverview(null);
      setOverviewError(
        runObj.error_message ??
          `Selected run (${runObj.run_id}) has status "${runObj.status}" and does not yet contain completed forecast outputs.`
      );
      try {
        const q = await service.getDataQuality(selectedRunId);
        setQualityReport(q);
      } catch {
        setQualityReport(null);
      }
      return;
    }

    setOverviewLoading(true);
    setOverviewError(null);
    try {
      const [ov, qr] = await Promise.all([
        service.getOverview(selectedRunId, selectedDate),
        service.getDataQuality(selectedRunId).catch(() => null),
      ]);
      setOverview(ov);
      setQualityReport(qr);
      if (
        selectedStationId !== 'ALL' &&
        !ov.stations.some((s) => s.station_id === selectedStationId)
      ) {
        setSelectedStationId('ALL');
      }
    } catch (err) {
      setOverview(null);
      setOverviewError(err instanceof Error ? err.message : 'Failed to load run overview');
    } finally {
      setOverviewLoading(false);
    }
  }, [selectedRunId, selectedDate, runs, service, selectedStationId]);

  useEffect(() => {
    void refreshOverview();
  }, [refreshOverview]);

  const value = useMemo<AppContextValue>(
    () => ({
      theme,
      toggleTheme,
      setTheme,
      demoMode,
      setDemoMode,
      apiBaseUrl,
      updateApiBaseUrl,
      backendHealth,
      refreshHealth,
      runs,
      runsLoading,
      runsError,
      refreshRuns,
      selectedRunId,
      selectedRun,
      setSelectedRunId,
      selectedDate,
      availableDates,
      setSelectedDate,
      selectedStationId,
      setSelectedStationId,
      overview,
      overviewLoading,
      overviewError,
      refreshOverview,
      qualityReport,
      sidebarCollapsed,
      setSidebarCollapsed,
    }),
    [
      theme,
      toggleTheme,
      setTheme,
      demoMode,
      setDemoMode,
      apiBaseUrl,
      updateApiBaseUrl,
      backendHealth,
      refreshHealth,
      runs,
      runsLoading,
      runsError,
      refreshRuns,
      selectedRunId,
      selectedRun,
      setSelectedRunId,
      selectedDate,
      availableDates,
      selectedStationId,
      overview,
      overviewLoading,
      overviewError,
      refreshOverview,
      qualityReport,
      sidebarCollapsed,
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export function useAppContext(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useAppContext must be used inside AppProvider');
  }
  return ctx;
}
