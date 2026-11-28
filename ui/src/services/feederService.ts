import { apiFetchJson, apiUploadWithProgress } from './apiClient';
import { API_ENDPOINTS } from './endpoints';
import type {
  DataQualityReport,
  FeederDetailPayload,
  ModelIntelligenceData,
  RunOverviewPayload,
  RunSummary,
  RunTaskCPayload,
  SubmissionFileDescriptor,
  TaskARecord,
  TaskBRecord,
} from '../types/domain';
import {
  DEMO_MODEL_INTELLIGENCE,
  DEMO_TARGET_WINDOWS,
  INITIAL_DEMO_RUNS,
  buildDemoDataQuality,
  buildDemoDownloadsList,
  buildDemoFeederDetail,
  buildDemoOverview,
  buildDemoTaskC,
  buildDemoWindowDataset,
} from '../data/demoFixtures';

/**
 * Clean service interface separating Live FastAPI Backend calls from
 * Isolated Demo Mode Fixtures. Switching off demo mode replaces fixture
 * responses with live HTTP calls without touching any page component.
 */
export interface FeederDataService {
  checkHealth(): Promise<{ connected: boolean; detail: string }>;
  listRuns(): Promise<RunSummary[]>;
  uploadAndCreateRun(
    file: File,
    description: string,
    onUploadProgress: (pct: number) => void
  ): Promise<RunSummary>;
  getRunStatus(runId: string): Promise<RunSummary>;
  getDataQuality(runId: string): Promise<DataQualityReport>;
  getOverview(runId: string, targetDate: string): Promise<RunOverviewPayload>;
  getTaskA(runId: string, targetDate: string): Promise<TaskARecord[]>;
  getTaskB(runId: string, targetDate: string): Promise<TaskBRecord[]>;
  getTaskC(runId: string, targetDate: string): Promise<RunTaskCPayload>;
  getFeederDetail(
    runId: string,
    feederId: string,
    targetDate: string
  ): Promise<FeederDetailPayload | null>;
  getModelIntelligence(runId: string): Promise<ModelIntelligenceData>;
  listDownloads(runId: string): Promise<SubmissionFileDescriptor[]>;
}

/**
 * Production API service: communicates exclusively with external Python FastAPI backend.
 */
export const liveFeederService: FeederDataService = {
  async checkHealth() {
    try {
      await apiFetchJson(API_ENDPOINTS.health(), { timeoutMs: 4000 });
      return { connected: true, detail: 'FastAPI backend reachable' };
    } catch (err) {
      return {
        connected: false,
        detail: err instanceof Error ? err.message : 'Backend unreachable',
      };
    }
  },
  listRuns() {
    return apiFetchJson<RunSummary[]>(API_ENDPOINTS.listRuns());
  },
  uploadAndCreateRun(file, description, onUploadProgress) {
    const formData = new FormData();
    formData.append('dataset_archive', file);
    if (description.trim()) {
      formData.append('description', description.trim());
    }
    return apiUploadWithProgress<RunSummary>(
      API_ENDPOINTS.createRun(),
      formData,
      onUploadProgress
    );
  },
  getRunStatus(runId) {
    return apiFetchJson<RunSummary>(API_ENDPOINTS.getRun(runId));
  },
  getDataQuality(runId) {
    return apiFetchJson<DataQualityReport>(API_ENDPOINTS.getQuality(runId));
  },
  getOverview(runId, targetDate) {
    return apiFetchJson<RunOverviewPayload>(API_ENDPOINTS.getOverview(runId, targetDate));
  },
  getTaskA(runId, targetDate) {
    return apiFetchJson<TaskARecord[]>(API_ENDPOINTS.getTaskA(runId, targetDate));
  },
  getTaskB(runId, targetDate) {
    return apiFetchJson<TaskBRecord[]>(API_ENDPOINTS.getTaskB(runId, targetDate));
  },
  getTaskC(runId, targetDate) {
    return apiFetchJson<RunTaskCPayload>(API_ENDPOINTS.getTaskC(runId, targetDate));
  },
  getFeederDetail(runId, feederId, targetDate) {
    return apiFetchJson<FeederDetailPayload>(
      API_ENDPOINTS.getFeederDetail(runId, feederId, targetDate)
    );
  },
  getModelIntelligence(runId) {
    return apiFetchJson<ModelIntelligenceData>(API_ENDPOINTS.getModelIntelligence(runId));
  },
  listDownloads(runId) {
    return apiFetchJson<SubmissionFileDescriptor[]>(API_ENDPOINTS.listDownloads(runId));
  },
};

// In-memory demo run registry so uploading in DEMO_MODE updates run history end-to-end
let demoRunStore: RunSummary[] = [...INITIAL_DEMO_RUNS];

export function createDemoService(): FeederDataService {
  return {
    async checkHealth() {
      return {
        connected: false,
        detail: 'Running in isolated DEMO / SAMPLE DATA mode (FastAPI backend not connected)',
      };
    },
    async listRuns() {
      return [...demoRunStore];
    },
    async uploadAndCreateRun(file, _description, onUploadProgress) {
      for (const pct of [25, 60, 100]) {
        await new Promise((r) => setTimeout(r, 90));
        onUploadProgress(pct);
      }
      const now = new Date().toISOString();
      const seq = String(demoRunStore.length + 1).padStart(2, '0');
      const newRun: RunSummary = {
        run_id: `RUN-DEMO-${now.slice(5, 10).replace('-', '')}-${seq}`,
        dataset_name: file.name,
        status: 'completed',
        created_at: now,
        completed_at: new Date(Date.now() + 1800).toISOString(),
        target_windows: DEMO_TARGET_WINDOWS,
        progress: 100,
        stage_label: 'Completed (Demo Sample Fixture)',
        model_version: 'feeder24-v2.4-xgb-hgb-k8',
        runtime_seconds: 43.1,
        error_message: null,
        is_sample_demo: true,
      };
      demoRunStore = [newRun, ...demoRunStore];
      return newRun;
    },
    async getRunStatus(runId) {
      const found = demoRunStore.find((r) => r.run_id === runId);
      if (!found) throw new Error(`Run ${runId} not found in demo fixtures`);
      return found;
    },
    async getDataQuality(runId) {
      const found = demoRunStore.find((r) => r.run_id === runId) ?? demoRunStore[0];
      return buildDemoDataQuality(found);
    },
    async getOverview(runId, targetDate) {
      const found = demoRunStore.find((r) => r.run_id === runId) ?? demoRunStore[0];
      return buildDemoOverview(found, targetDate);
    },
    async getTaskA(runId, targetDate) {
      return buildDemoWindowDataset(runId, targetDate).task_a;
    },
    async getTaskB(runId, targetDate) {
      return buildDemoWindowDataset(runId, targetDate).task_b;
    },
    async getTaskC(runId, targetDate) {
      return buildDemoTaskC(runId, targetDate);
    },
    async getFeederDetail(runId, feederId, targetDate) {
      return buildDemoFeederDetail(runId, feederId, targetDate);
    },
    async getModelIntelligence() {
      return DEMO_MODEL_INTELLIGENCE;
    },
    async listDownloads(runId) {
      const found = demoRunStore.find((r) => r.run_id === runId) ?? demoRunStore[0];
      return buildDemoDownloadsList(found);
    },
  };
}

export const demoFeederService = createDemoService();

export function getFeederService(demoMode: boolean): FeederDataService {
  return demoMode ? demoFeederService : liveFeederService;
}
