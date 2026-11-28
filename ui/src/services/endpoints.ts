/**
 * Proposed FEEDER-24 FastAPI Backend Endpoint Registry.
 * Routes are centralized here so actual FastAPI path mappings can be updated
 * without touching any UI component or hook.
 */
export const API_ENDPOINTS = {
  health: () => '/api/v1/health',
  listRuns: () => '/api/v1/runs',
  createRun: () => '/api/v1/runs',
  getRun: (runId: string) => `/api/v1/runs/${encodeURIComponent(runId)}`,
  cancelRun: (runId: string) => `/api/v1/runs/${encodeURIComponent(runId)}/cancel`,
  getQuality: (runId: string) => `/api/v1/runs/${encodeURIComponent(runId)}/quality`,
  getOverview: (runId: string, targetDate?: string) =>
    `/api/v1/runs/${encodeURIComponent(runId)}/overview${targetDate ? `?target_date=${encodeURIComponent(targetDate)}` : ''}`,
  getTaskA: (runId: string, targetDate?: string) =>
    `/api/v1/runs/${encodeURIComponent(runId)}/task-a${targetDate ? `?target_date=${encodeURIComponent(targetDate)}` : ''}`,
  getTaskB: (runId: string, targetDate?: string) =>
    `/api/v1/runs/${encodeURIComponent(runId)}/task-b${targetDate ? `?target_date=${encodeURIComponent(targetDate)}` : ''}`,
  getTaskC: (runId: string, targetDate?: string) =>
    `/api/v1/runs/${encodeURIComponent(runId)}/task-c${targetDate ? `?target_date=${encodeURIComponent(targetDate)}` : ''}`,
  getReplay: (runId: string, targetDate?: string) =>
    `/api/v1/runs/${encodeURIComponent(runId)}/replay${targetDate ? `?target_date=${encodeURIComponent(targetDate)}` : ''}`,
  getFeederDetail: (runId: string, feederId: string, targetDate?: string) =>
    `/api/v1/runs/${encodeURIComponent(runId)}/feeders/${encodeURIComponent(feederId)}${targetDate ? `?target_date=${encodeURIComponent(targetDate)}` : ''}`,
  getModelIntelligence: (runId: string) =>
    `/api/v1/runs/${encodeURIComponent(runId)}/model-intelligence`,
  listDownloads: (runId: string) =>
    `/api/v1/runs/${encodeURIComponent(runId)}/downloads`,
  downloadFile: (runId: string, fileName: string) =>
    `/api/v1/runs/${encodeURIComponent(runId)}/downloads/${encodeURIComponent(fileName)}`,
} as const;
