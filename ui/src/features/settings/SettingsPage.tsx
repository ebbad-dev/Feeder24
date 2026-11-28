import React, { useState } from 'react';
import { CheckCircle2, RefreshCw, Server, Sliders } from 'lucide-react';
import { useAppContext } from '../../app/AppContext';
import { InteractiveButton, SegmentedControl } from '../../components/ui/MotionPrimitives';

const CONTRACT_ROUTES = [
  ['POST', '/api/v1/runs', 'Upload ZIP dataset archive and create an inference run'],
  ['GET', '/api/v1/runs', 'Retrieve run history and execution statuses'],
  ['GET', '/api/v1/runs/{run_id}', 'Retrieve real-time execution status and progress'],
  ['GET', '/api/v1/runs/{run_id}/quality', 'Retrieve schema validation and data quality diagnostics'],
  ['GET', '/api/v1/runs/{run_id}/overview', 'Retrieve network KPIs, 5-station balance, and risk summary'],
  ['GET', '/api/v1/runs/{run_id}/task-a', 'Retrieve Task A 6-hour trip probabilities and binary flags'],
  ['GET', '/api/v1/runs/{run_id}/task-b', 'Retrieve Task B unconstrained hourly demand forecasts (MW)'],
  ['GET', '/api/v1/runs/{run_id}/task-c', 'Retrieve Task C shedding plan, pickup multipliers, and replay'],
  ['GET', '/api/v1/runs/{run_id}/replay', 'Retrieve authoritative 6-rule replay cost breakdown'],
  ['GET', '/api/v1/runs/{run_id}/feeders/{feeder_id}', 'Retrieve integrated feeder profile and economics'],
  ['GET', '/api/v1/runs/{run_id}/downloads/{file_name}', 'Stream untouched submission CSVs and reports'],
];

export const SettingsPage: React.FC = () => {
  const {
    theme,
    setTheme,
    demoMode,
    setDemoMode,
    apiBaseUrl,
    updateApiBaseUrl,
    backendHealth,
    refreshHealth,
  } = useAppContext();

  const [urlInput, setUrlInput] = useState(apiBaseUrl);
  const [savedFeedback, setSavedFeedback] = useState(false);

  const handleSaveUrl = (e: React.FormEvent) => {
    e.preventDefault();
    updateApiBaseUrl(urlInput);
    setSavedFeedback(true);
    window.setTimeout(() => setSavedFeedback(false), 2000);
    void refreshHealth();
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
          Workspace Preferences · FastAPI Backend Integration Contract
        </p>
        <h2 className="mt-1 font-display text-2xl font-bold text-[#0F172A] dark:text-white tracking-[-0.02em]">
          Settings & Backend Configuration
        </h2>
      </div>

      {/* Data Source & Backend URL */}
      <section className="saas-card rounded-2xl p-6 space-y-5">
        <div className="flex items-center gap-2">
          <Server className="w-4 h-4 text-[#0E7C86] dark:text-[#22B8C5]" />
          <h3 className="font-display text-sm font-semibold text-[#0F172A] dark:text-white">
            Backend Service Mode
          </h3>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <button
            type="button"
            onClick={() => setDemoMode(true)}
            aria-pressed={demoMode}
            className={`text-left p-4 rounded-xl border transition-colors ${
              demoMode
                ? 'border-[#0E7C86] dark:border-[#22B8C5] bg-[#0E7C86]/[0.06] dark:bg-[#22B8C5]/[0.12]'
                : 'border-[#E2E8F0] dark:border-[#1E293B] hover:bg-[#F8FAFC] dark:hover:bg-[#152033]'
            }`}
          >
            <p className="font-display text-xs font-semibold text-[#0F172A] dark:text-white">
              Demo / Sample Data Mode
            </p>
            <p className="mt-1.5 text-xs text-[#475569] dark:text-[#CBD5E1] leading-relaxed">
              Uses isolated deterministic LDC fixtures (5 stations, 40 feeders) for complete UI exploration without a running FastAPI server.
            </p>
          </button>

          <button
            type="button"
            onClick={() => setDemoMode(false)}
            aria-pressed={!demoMode}
            className={`text-left p-4 rounded-xl border transition-colors ${
              !demoMode
                ? 'border-[#0E7C86] dark:border-[#22B8C5] bg-[#0E7C86]/[0.06] dark:bg-[#22B8C5]/[0.12]'
                : 'border-[#E2E8F0] dark:border-[#1E293B] hover:bg-[#F8FAFC] dark:hover:bg-[#152033]'
            }`}
          >
            <p className="font-display text-xs font-semibold text-[#0F172A] dark:text-white">
              Live Python FastAPI Backend
            </p>
            <p className="mt-1.5 text-xs text-[#475569] dark:text-[#CBD5E1] leading-relaxed">
              Routes all run uploads, ML predictions, replay evaluations, and official CSV downloads through VITE_API_BASE_URL.
            </p>
          </button>
        </div>

        <form onSubmit={handleSaveUrl} className="pt-4 border-t border-[#F1F5F9] dark:border-[#1E293B] space-y-2.5">
          <label
            htmlFor="api-base-url"
            className="block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]"
          >
            FastAPI Base URL (<code className="font-mono">VITE_API_BASE_URL</code>)
          </label>
          <div className="flex flex-wrap items-center gap-2.5">
            <input
              id="api-base-url"
              type="url"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="http://localhost:8000"
              className="flex-1 min-w-[240px] h-10 px-3.5 rounded-xl border border-[#CBD5E1] dark:border-[#26354B] bg-[#F8FAFC] dark:bg-[#111A2B] font-mono text-xs text-[#0F172A] dark:text-[#F1F5F9] focus:border-[#0E7C86] dark:focus:border-[#22B8C5] outline-none transition-colors"
            />
            <InteractiveButton type="submit" variant="primary" size="md">
              Save Endpoint
            </InteractiveButton>
            <InteractiveButton
              type="button"
              variant="secondary"
              size="md"
              onClick={() => void refreshHealth()}
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Test Connection
            </InteractiveButton>
          </div>

          <div className="flex items-center justify-between text-xs pt-1">
            <span className="font-mono text-[#64748B] dark:text-[#94A3B8]">
              Health status: {backendHealth.detail}
            </span>
            {savedFeedback && (
              <span className="inline-flex items-center gap-1 text-[#059669] dark:text-[#34D399] font-medium">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Saved
              </span>
            )}
          </div>
        </form>
      </section>

      {/* Theme Selection */}
      <section className="saas-card rounded-2xl p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Sliders className="w-4 h-4 text-[#0E7C86] dark:text-[#22B8C5]" />
          <h3 className="font-display text-sm font-semibold text-[#0F172A] dark:text-white">
            Interface Appearance
          </h3>
        </div>
        <SegmentedControl<'light' | 'dark'>
          ariaLabel="Interface color theme"
          layoutId="settings-theme-tabs"
          value={theme}
          onChange={setTheme}
          options={[
            { value: 'light', label: 'Light Daylight SaaS' },
            { value: 'dark', label: 'Dark Obsidian' },
          ]}
        />
      </section>

      {/* Proposed FastAPI Contract Reference */}
      <section className="saas-card rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#F1F5F9] dark:border-[#1E293B]">
          <h3 className="font-display text-sm font-semibold text-[#0F172A] dark:text-white">
            FastAPI Integration Contract (<code className="font-mono text-xs">src/services/endpoints.ts</code>)
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead className="bg-[#F8FAFC] dark:bg-[#131D2E] text-[#64748B] dark:text-[#94A3B8]">
              <tr>
                <th className="text-left px-5 py-3 font-medium">Method</th>
                <th className="text-left px-3 py-3 font-medium">Endpoint Path</th>
                <th className="text-left px-5 py-3 font-medium">Responsibility</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1F5F9] dark:divide-[#1E293B]">
              {CONTRACT_ROUTES.map(([method, path, desc]) => (
                <tr key={`${method}-${path}`} className="hover:bg-[#F8FAFC] dark:hover:bg-[#152033]/60">
                  <td className="px-5 py-2.5 font-mono font-semibold text-[#0E7C86] dark:text-[#22B8C5]">
                    {method}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-[#0F172A] dark:text-[#E2E8F0]">
                    {path}
                  </td>
                  <td className="px-5 py-2.5 text-[#475569] dark:text-[#CBD5E1]">{desc}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
