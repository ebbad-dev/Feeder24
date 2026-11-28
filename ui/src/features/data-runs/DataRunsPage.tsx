import React, { useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FolderArchive,
  Play,
  RefreshCw,
  Upload,
  XCircle,
} from 'lucide-react';
import { useAppContext } from '../../app/AppContext';
import { getFeederService } from '../../services/feederService';
import type { RunStatus } from '../../types/domain';
import { DemoModeNotice } from '../../components/shared/StatePanels';
import { formatBytes, formatInteger, validateZipFile } from '../../utils/gridAnalytics';

export const DataRunsPage: React.FC = () => {
  const {
    demoMode,
    runs,
    runsLoading,
    runsError,
    refreshRuns,
    selectedRunId,
    setSelectedRunId,
    qualityReport,
  } = useAppContext();

  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [datasetDescription, setDatasetDescription] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<RunStatus>('idle');
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [expandedFileIdx, setExpandedFileIdx] = useState<number | null>(null);

  const handleFileCandidate = (file: File | null) => {
    setUploadError(null);
    if (!file) return;
    const validation = validateZipFile({ name: file.name, size: file.size });
    if (!validation.valid) {
      setSelectedFile(null);
      setUploadStatus('validation_failed');
      setUploadError(validation.error);
      return;
    }
    setSelectedFile(file);
    setUploadStatus('idle');
    setUploadProgress(0);
  };

  const handleLoadSamplePackage = () => {
    const sampleBlob = new Blob(['FEEDER-24 Sample LDC Dataset Archive'], {
      type: 'application/zip',
    });
    const sampleFile = new File([sampleBlob], 'ldc_test_windows_sample.zip', {
      type: 'application/zip',
    });
    setSelectedFile(sampleFile);
    setDatasetDescription('15 independent 7+1 day LDC test windows (sample verification bundle)');
    setUploadError(null);
    setUploadStatus('idle');
  };

  const handleStartForecast = async () => {
    if (!selectedFile || uploadStatus === 'uploading' || uploadStatus === 'running') return;

    setUploadError(null);
    setUploadStatus('uploading');
    setUploadProgress(0);

    try {
      const svc = getFeederService(demoMode);
      const created = await svc.uploadAndCreateRun(selectedFile, datasetDescription, (pct) => {
        setUploadProgress(pct);
      });

      setUploadStatus('validating');
      await new Promise((r) => setTimeout(r, 200));
      setUploadStatus(created.status);

      await refreshRuns();
      setSelectedRunId(created.run_id);
      setSelectedFile(null);
      setDatasetDescription('');
    } catch (err) {
      setUploadStatus('failed');
      setUploadError(
        err instanceof Error
          ? err.message
          : 'Failed to submit dataset archive to backend inference queue.'
      );
    }
  };

  const statusCounts = useMemo(() => {
    if (!qualityReport) return { passed: 0, warning: 0, failed: 0 };
    return {
      passed: qualityReport.files.filter((f) => f.validation_status === 'passed').length,
      warning: qualityReport.files.filter((f) => f.validation_status === 'warning').length,
      failed: qualityReport.files.filter(
        (f) => f.validation_status === 'failed' || f.validation_status === 'missing'
      ).length,
    };
  }, [qualityReport]);

  return (
    <div className="space-y-5">
      <DemoModeNotice />

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-mono text-[#64768A] dark:text-[#7C91A8]">
            Dataset Ingestion · Schema Validation · Execution Pipeline
          </p>
          <h2 className="mt-0.5 text-xl font-semibold text-[#101B2A] dark:text-[#E9EFF5]">
            Data Ingestion & Inference Runs
          </h2>
        </div>
        <button
          type="button"
          onClick={() => void refreshRuns()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[#D8E0E6] dark:border-[#2A3D56] bg-white dark:bg-[#121D2D] text-xs font-medium text-[#101B2A] dark:text-[#E9EFF5] hover:bg-[#EAEFF2] dark:hover:bg-[#18263A] transition-colors"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh Run History
        </button>
      </div>

      {/* Upload & Run Launch Section */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
        {/* Dropzone */}
        <div className="xl:col-span-7 rounded-md border border-[#D8E0E6] dark:border-[#223247] bg-white dark:bg-[#121D2D] p-5 flex flex-col justify-between">
          <div>
            <h3 className="text-sm font-semibold text-[#101B2A] dark:text-[#E9EFF5]">
              Upload Dataset Archive (.zip)
            </h3>
            <p className="mt-1 text-xs text-[#64768A] dark:text-[#7C91A8]">
              Upload a ZIP following the documented LDC folder layout (shared metadata + test windows). Each window is validated and inferred independently by the Python backend.
            </p>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
                const dropped = e.dataTransfer.files?.[0] ?? null;
                handleFileCandidate(dropped);
              }}
              className={`mt-4 rounded border-2 border-dashed p-6 text-center transition-colors ${
                dragActive
                  ? 'border-[#29B8C5] bg-[#29B8C5]/8'
                  : 'border-[#BFCBD4] dark:border-[#324763] bg-[#F3F5F6]/70 dark:bg-[#0E1726]'
              }`}
            >
              <FolderArchive className="w-7 h-7 mx-auto text-[#435468] dark:text-[#8FA4BA]" />
              <p className="mt-2 text-sm font-medium text-[#101B2A] dark:text-[#E9EFF5]">
                Drop LDC dataset ZIP archive here
              </p>
              <p className="mt-1 text-xs text-[#64768A] dark:text-[#7C91A8]">
                Required files: feeders.csv, calendar.csv, meter_readings.csv, shedding_log.csv, trip_log.csv, weather.csv, station_supply.csv
              </p>

              <input
                ref={fileInputRef}
                type="file"
                accept=".zip,application/zip"
                className="sr-only"
                aria-label="Browse dataset ZIP archive"
                onChange={(e) => handleFileCandidate(e.target.files?.[0] ?? null)}
              />

              <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded bg-[#101B2A] text-white dark:bg-[#29B8C5] dark:text-[#0B121D] text-xs font-medium hover:opacity-90 transition-opacity"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Browse ZIP Archive
                </button>
                {demoMode && (
                  <button
                    type="button"
                    onClick={handleLoadSamplePackage}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded border border-[#BFCBD4] dark:border-[#324763] text-xs font-medium text-[#101B2A] dark:text-[#E9EFF5] hover:bg-[#EAEFF2] dark:hover:bg-[#18263A]"
                  >
                    Stage Sample Demo ZIP
                  </button>
                )}
              </div>
            </div>

            {/* Selected File & Description */}
            <div className="mt-4 space-y-3">
              <div>
                <label
                  htmlFor="dataset-desc-input"
                  className="block text-xs font-medium text-[#435468] dark:text-[#A9BACD] mb-1"
                >
                  Run description / operational note (optional)
                </label>
                <input
                  id="dataset-desc-input"
                  type="text"
                  value={datasetDescription}
                  onChange={(e) => setDatasetDescription(e.target.value)}
                  placeholder="e.g., July heatwave 15-window day-ahead batch"
                  className="w-full h-9 px-3 rounded border border-[#D8E0E6] dark:border-[#2A3D56] bg-white dark:bg-[#18263A] text-xs text-[#101B2A] dark:text-[#E9EFF5] focus:border-[#29B8C5] outline-none"
                />
              </div>

              {selectedFile && (
                <div className="p-3 rounded border border-[#29B8C5]/40 bg-[#29B8C5]/8 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <p className="font-mono font-semibold text-[#101B2A] dark:text-[#E9EFF5] truncate">
                      {selectedFile.name}
                    </p>
                    <p className="text-[#435468] dark:text-[#A9BACD] font-mono tabular-nums">
                      Size: {formatBytes(selectedFile.size)} · Ready for backend schema validation
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedFile(null)}
                    className="text-xs text-[#64768A] hover:text-[#101B2A] dark:hover:text-white underline"
                  >
                    Remove
                  </button>
                </div>
              )}

              {uploadError && (
                <div
                  role="alert"
                  className="p-3 rounded border border-[#D85A57]/50 bg-[#D85A57]/10 text-xs text-[#B43C39] dark:text-[#E67976]"
                >
                  {uploadError}
                </div>
              )}
            </div>
          </div>

          {/* Start Forecast CTA & Upload Progress */}
          <div className="mt-5 pt-4 border-t border-[#EAEFF2] dark:border-[#1E2E43] flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs font-mono text-[#435468] dark:text-[#A9BACD] tabular-nums">
              Status:{' '}
              <span className="font-semibold text-[#101B2A] dark:text-[#E9EFF5] uppercase">
                {uploadStatus.replace('_', ' ')}
              </span>
              {uploadStatus === 'uploading' && ` (${uploadProgress}%)`}
            </div>

            <button
              type="button"
              disabled={!selectedFile || uploadStatus === 'uploading' || uploadStatus === 'validating'}
              onClick={() => void handleStartForecast()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded bg-[#101B2A] text-white dark:bg-[#29B8C5] dark:text-[#0B121D] text-xs font-semibold disabled:opacity-45 disabled:cursor-not-allowed hover:opacity-90 transition-opacity whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5" />
              Start Forecast Run
            </button>
          </div>
        </div>

        {/* Active Run Data Quality Summary */}
        <div className="xl:col-span-5 rounded-md border border-[#D8E0E6] dark:border-[#223247] bg-white dark:bg-[#121D2D] p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[#101B2A] dark:text-[#E9EFF5]">
                Validation Summary
              </h3>
              {qualityReport && (
                <span className="font-mono text-xs text-[#64768A] dark:text-[#7C91A8]">
                  {qualityReport.run_id}
                </span>
              )}
            </div>

            {qualityReport ? (
              <>
                <p className="mt-1.5 text-xs text-[#435468] dark:text-[#A9BACD] leading-relaxed">
                  {qualityReport.summary_note}
                </p>

                <div className="mt-4 grid grid-cols-3 gap-2.5 text-center">
                  <div className="p-2.5 rounded border border-[#EAEFF2] dark:border-[#223247] bg-[#F3F5F6] dark:bg-[#18263A]">
                    <p className="text-lg font-mono font-semibold text-[#22795E] dark:text-[#4BB896] tabular-nums">
                      {statusCounts.passed}
                    </p>
                    <p className="text-[11px] text-[#64768A] dark:text-[#7C91A8]">Passed</p>
                  </div>
                  <div className="p-2.5 rounded border border-[#EAEFF2] dark:border-[#223247] bg-[#F3F5F6] dark:bg-[#18263A]">
                    <p className="text-lg font-mono font-semibold text-[#B57E1A] dark:text-[#F0BE63] tabular-nums">
                      {statusCounts.warning}
                    </p>
                    <p className="text-[11px] text-[#64768A] dark:text-[#7C91A8]">Warnings</p>
                  </div>
                  <div className="p-2.5 rounded border border-[#EAEFF2] dark:border-[#223247] bg-[#F3F5F6] dark:bg-[#18263A]">
                    <p className="text-lg font-mono font-semibold text-[#B43C39] dark:text-[#E67976] tabular-nums">
                      {statusCounts.failed}
                    </p>
                    <p className="text-[11px] text-[#64768A] dark:text-[#7C91A8]">Failed</p>
                  </div>
                </div>

                {qualityReport.hour_class_breakdown && (
                  <div className="mt-4 pt-3 border-t border-[#EAEFF2] dark:border-[#1E2E43]">
                    <p className="text-xs font-semibold text-[#101B2A] dark:text-[#E9EFF5] mb-2">
                      Historical Meter Hour-Class Integrity
                    </p>
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs font-mono tabular-nums">
                      <div className="flex justify-between">
                        <dt className="font-sans text-[#64768A] dark:text-[#7C91A8]">Clean (Task B)</dt>
                        <dd className="text-[#22795E] dark:text-[#4BB896]">
                          {formatInteger(qualityReport.hour_class_breakdown.clean)}
                        </dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="font-sans text-[#64768A] dark:text-[#7C91A8]">Fully Off</dt>
                        <dd>{formatInteger(qualityReport.hour_class_breakdown.fully_off)}</dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="font-sans text-[#64768A] dark:text-[#7C91A8]">Partly Off</dt>
                        <dd>{formatInteger(qualityReport.hour_class_breakdown.partly_off)}</dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="font-sans text-[#64768A] dark:text-[#7C91A8]">First Hr Back</dt>
                        <dd>{formatInteger(qualityReport.hour_class_breakdown.first_hour_back)}</dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="font-sans text-[#64768A] dark:text-[#7C91A8]">Missing (Censored)</dt>
                        <dd>{formatInteger(qualityReport.hour_class_breakdown.missing_reading)}</dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="font-sans text-[#64768A] dark:text-[#7C91A8]">Zero Unexplained</dt>
                        <dd>{formatInteger(qualityReport.hour_class_breakdown.zero_unexplained)}</dd>
                      </div>
                    </dl>
                  </div>
                )}
              </>
            ) : (
              <p className="mt-3 text-xs text-[#64768A] dark:text-[#7C91A8]">
                Select a run below or upload a dataset ZIP to view file-level validation checks.
              </p>
            )}
          </div>
        </div>
      </section>

      {/* File-by-File Data Inspection Table */}
      {qualityReport && (
        <section className="rounded-md border border-[#D8E0E6] dark:border-[#223247] bg-white dark:bg-[#121D2D]">
          <div className="px-4 py-3 border-b border-[#EAEFF2] dark:border-[#1E2E43] flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[#101B2A] dark:text-[#E9EFF5]">
              Required Dataset Schema Inspection ({qualityReport.files.length} checks)
            </h3>
            <span className="text-xs font-mono text-[#64768A] dark:text-[#7C91A8]">
              {qualityReport.station_count} Stations · {qualityReport.feeder_count} Feeders · {qualityReport.window_count} Window(s)
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead className="bg-[#F3F5F6] dark:bg-[#162336] text-[#435468] dark:text-[#A9BACD]">
                <tr>
                  <th scope="col" className="text-left px-4 py-2.5 font-semibold">File / Structure</th>
                  <th scope="col" className="text-left px-3 py-2.5 font-semibold">Status</th>
                  <th scope="col" className="text-right px-3 py-2.5 font-semibold">Rows</th>
                  <th scope="col" className="text-left px-3 py-2.5 font-semibold">Coverage / Date Range</th>
                  <th scope="col" className="text-right px-3 py-2.5 font-semibold">Missing</th>
                  <th scope="col" className="text-right px-3 py-2.5 font-semibold">Invalid IDs</th>
                  <th scope="col" className="text-right px-4 py-2.5 font-semibold">Diagnostics</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EAEFF2] dark:divide-[#1E2E43]">
                {qualityReport.files.map((item, idx) => {
                  const isExpanded = expandedFileIdx === idx;
                  return (
                    <React.Fragment key={item.file_name}>
                      <tr className="hover:bg-[#F3F5F6]/60 dark:hover:bg-[#18263A]/60">
                        <td className="px-4 py-2.5 font-mono font-medium text-[#101B2A] dark:text-[#E9EFF5]">
                          {item.file_name}
                        </td>
                        <td className="px-3 py-2.5">
                          <span
                            className={`inline-flex items-center gap-1.5 font-mono text-[11px] font-medium ${
                              item.validation_status === 'passed'
                                ? 'text-[#22795E] dark:text-[#4BB896]'
                                : item.validation_status === 'warning'
                                  ? 'text-[#B57E1A] dark:text-[#F0BE63]'
                                  : 'text-[#B43C39] dark:text-[#E67976]'
                            }`}
                          >
                            {item.validation_status === 'passed' && <CheckCircle2 className="w-3.5 h-3.5" />}
                            {item.validation_status === 'warning' && <AlertTriangle className="w-3.5 h-3.5" />}
                            {(item.validation_status === 'failed' || item.validation_status === 'missing') && (
                              <XCircle className="w-3.5 h-3.5" />
                            )}
                            {item.validation_status.toUpperCase()}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                          {item.row_count !== null ? formatInteger(item.row_count) : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-[#435468] dark:text-[#A9BACD]">
                          {item.date_range ?? 'Not reported'}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                          {item.missing_records}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                          {item.invalid_ids}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => setExpandedFileIdx(isExpanded ? null : idx)}
                            aria-expanded={isExpanded}
                            className="inline-flex items-center gap-1 text-[#178E9A] dark:text-[#53CCD7] hover:underline font-medium"
                          >
                            {isExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                            Details ({item.validation_messages.length})
                          </button>
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr className="bg-[#F3F5F6] dark:bg-[#0E1726]">
                          <td colSpan={7} className="px-6 py-3">
                            <ul className="space-y-1 text-xs font-mono text-[#435468] dark:text-[#A9BACD]">
                              {item.validation_messages.map((msg, mIdx) => (
                                <li key={mIdx}>• {msg}</li>
                              ))}
                            </ul>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Run History Table */}
      <section className="rounded-md border border-[#D8E0E6] dark:border-[#223247] bg-white dark:bg-[#121D2D]">
        <div className="px-4 py-3 border-b border-[#EAEFF2] dark:border-[#1E2E43] flex items-center justify-between">
          <h3 className="text-sm font-semibold text-[#101B2A] dark:text-[#E9EFF5]">
            Run History ({runs.length})
          </h3>
          {runsError && (
            <span className="text-xs text-[#B43C39] dark:text-[#E67976]">{runsError}</span>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead className="bg-[#F3F5F6] dark:bg-[#162336] text-[#435468] dark:text-[#A9BACD]">
              <tr>
                <th scope="col" className="text-left px-4 py-2.5 font-semibold">Run ID</th>
                <th scope="col" className="text-left px-3 py-2.5 font-semibold">Dataset</th>
                <th scope="col" className="text-left px-3 py-2.5 font-semibold">Status</th>
                <th scope="col" className="text-right px-3 py-2.5 font-semibold">Windows</th>
                <th scope="col" className="text-left px-3 py-2.5 font-semibold">Model Version</th>
                <th scope="col" className="text-right px-3 py-2.5 font-semibold">Runtime</th>
                <th scope="col" className="text-right px-4 py-2.5 font-semibold">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EAEFF2] dark:divide-[#1E2E43]">
              {runsLoading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-center text-[#64768A]">
                    Retrieving run history…
                  </td>
                </tr>
              ) : runs.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-center text-[#64768A]">
                    No runs recorded yet. Upload a dataset archive above to begin.
                  </td>
                </tr>
              ) : (
                runs.map((run) => {
                  const isActive = run.run_id === selectedRunId;
                  return (
                    <tr
                      key={run.run_id}
                      className={
                        isActive
                          ? 'bg-[#29B8C5]/8 dark:bg-[#29B8C5]/12'
                          : 'hover:bg-[#F3F5F6]/60 dark:hover:bg-[#18263A]/60'
                      }
                    >
                      <td className="px-4 py-2.5 font-mono font-semibold text-[#101B2A] dark:text-[#E9EFF5] tabular-nums">
                        {run.run_id}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-[#435468] dark:text-[#A9BACD]">
                        {run.dataset_name}
                      </td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`font-mono text-[11px] font-semibold uppercase ${
                            run.status === 'completed'
                              ? 'text-[#22795E] dark:text-[#4BB896]'
                              : run.status === 'failed' || run.status === 'validation_failed'
                                ? 'text-[#B43C39] dark:text-[#E67976]'
                                : 'text-[#B57E1A] dark:text-[#F0BE63]'
                          }`}
                        >
                          {run.status}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                        {run.target_windows.length}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-[#435468] dark:text-[#A9BACD]">
                        {run.model_version}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                        {run.runtime_seconds !== null ? `${run.runtime_seconds.toFixed(1)}s` : '—'}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedRunId(run.run_id);
                            if (run.status === 'completed') navigate('/');
                          }}
                          className="text-xs font-medium text-[#178E9A] dark:text-[#53CCD7] hover:underline whitespace-nowrap"
                        >
                          {run.status === 'completed'
                            ? isActive
                              ? 'Inspect Overview'
                              : 'Load Run'
                            : 'Inspect Failure'}
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
