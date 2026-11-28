import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Download, FileCode2, FileSpreadsheet, AlertTriangle } from 'lucide-react';
import { useAppContext } from '../../app/AppContext';
import { getFeederService } from '../../services/feederService';
import { downloadRunArtifact } from '../../services/downloadService';
import { DEMO_MODEL_CARD_TEXT } from '../../data/demoFixtures';
import type { SubmissionFileDescriptor } from '../../types/domain';
import {
  DemoModeNotice,
  ErrorStatePanel,
  WorkspaceSkeleton,
} from '../../components/shared/StatePanels';
import { InteractiveButton } from '../../components/ui/MotionPrimitives';
import { formatBytes, formatInteger } from '../../utils/gridAnalytics';

export const ReportsExportsPage: React.FC = () => {
  const { demoMode, runsLoading, selectedRunId, selectedRun, selectedDate } = useAppContext();

  const [files, setFiles] = useState<SubmissionFileDescriptor[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [downloadingFile, setDownloadingFile] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [showModelCard, setShowModelCard] = useState(false);

  useEffect(() => {
    if (runsLoading) {
      setLoading(true);
      return;
    }
    if (!selectedRunId) {
      setFiles([]);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    getFeederService(demoMode)
      .listDownloads(selectedRunId)
      .then((res) => {
        if (!cancelled) setFiles(res);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to retrieve export manifest');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [demoMode, runsLoading, selectedRunId]);

  const officialSubmissions = useMemo(
    () => files.filter((f) => f.category === 'official_submission'),
    [files]
  );

  const engineeringReports = useMemo(
    () => files.filter((f) => f.category === 'engineering_report'),
    [files]
  );

  const readinessPassed =
    officialSubmissions.length === 3 &&
    officialSubmissions.every((f) => f.validation_state === 'verified');

  const handleDownload = async (fileName: string) => {
    setDownloadError(null);
    setDownloadingFile(fileName);
    try {
      await downloadRunArtifact({
        demoMode,
        runId: selectedRunId,
        targetDate: selectedDate,
        fileName,
      });
    } catch (err) {
      setDownloadError(
        err instanceof Error ? err.message : `Failed to download ${fileName}`
      );
    } finally {
      setDownloadingFile(null);
    }
  };

  if (runsLoading || loading) {
    return (
      <div>
        <DemoModeNotice />
        <WorkspaceSkeleton rows={4} />
      </div>
    );
  }

  if (error) {
    return (
      <div>
        <DemoModeNotice />
        <ErrorStatePanel title="Export Manifest Unavailable" message={error} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <DemoModeNotice />

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
            Official Submission Package & Engineering Diagnostics · Run{' '}
            <span className="font-mono text-[#0F172A] dark:text-[#E2E8F0]">
              {selectedRunId || 'None'}
            </span>
          </p>
          <h2 className="mt-1 font-display text-2xl font-bold text-[#0F172A] dark:text-white tracking-[-0.02em]">
            Reports & Official CSV Exports
          </h2>
        </div>

        <InteractiveButton
          variant="secondary"
          size="md"
          onClick={() => setShowModelCard((v) => !v)}
        >
          <FileCode2 className="w-3.5 h-3.5" />
          {showModelCard ? 'Hide MODEL_CARD.md' : 'Preview MODEL_CARD.md'}
        </InteractiveButton>
      </div>

      {/* Submission Readiness Summary */}
      <section className="saas-card rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          {readinessPassed ? (
            <CheckCircle2 className="w-5 h-5 text-[#059669] dark:text-[#34D399] shrink-0 mt-0.5" />
          ) : (
            <AlertTriangle className="w-5 h-5 text-[#D97706] shrink-0 mt-0.5" />
          )}
          <div>
            <h3 className="font-display text-sm font-semibold text-[#0F172A] dark:text-white">
              {readinessPassed
                ? 'Official Submission Package Verified (3 / 3 CSVs Ready)'
                : 'Submission Verification Incomplete'}
            </h3>
            <p className="mt-0.5 text-xs text-[#475569] dark:text-[#CBD5E1]">
              Files stream directly from backend artifacts without frontend post-processing. Run status:{' '}
              <span className="font-mono font-semibold uppercase">
                {selectedRun?.status ?? 'unknown'}
              </span>
              .
            </p>
          </div>
        </div>
        {downloadError && (
          <p role="alert" className="text-xs text-[#DC2626] dark:text-[#FCA5A5]">
            {downloadError}
          </p>
        )}
      </section>

      {/* Three Required Official Competition Submissions */}
      <section
        aria-label="Official submission CSV downloads"
        className="grid grid-cols-1 lg:grid-cols-3 gap-5"
      >
        {officialSubmissions.map((file) => (
          <div
            key={file.file_name}
            className="saas-card saas-card-interactive rounded-2xl p-5 flex flex-col justify-between"
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 font-mono text-sm font-semibold text-[#0F172A] dark:text-white">
                  <FileSpreadsheet className="w-4 h-4 text-[#0E7C86] dark:text-[#22B8C5]" />
                  {file.file_name}
                </span>
                <span className="font-mono text-[11px] font-semibold text-[#059669] dark:text-[#34D399] uppercase">
                  {file.validation_state}
                </span>
              </div>
              <p className="mt-1.5 text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                {file.task_label}
              </p>
              <p className="mt-1.5 text-xs text-[#64768A] dark:text-[#94A3B8] leading-relaxed">
                {file.description}
              </p>

              <dl className="mt-4 pt-3.5 border-t border-[#F1F5F9] dark:border-[#1E293B] space-y-2 text-xs font-mono tabular-nums">
                <div className="flex justify-between gap-2">
                  <dt className="font-sans text-[#64748B] dark:text-[#94A3B8]">Columns</dt>
                  <dd className="text-[#0F172A] dark:text-[#E2E8F0] text-right">
                    {file.columns.join(', ')}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="font-sans text-[#64748B] dark:text-[#94A3B8]">Records</dt>
                  <dd>{file.record_count !== null ? formatInteger(file.record_count) : '—'}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="font-sans text-[#64748B] dark:text-[#94A3B8]">File size</dt>
                  <dd>{formatBytes(file.file_size_bytes)}</dd>
                </div>
              </dl>
            </div>

            <InteractiveButton
              variant="primary"
              size="md"
              loading={downloadingFile === file.file_name}
              onClick={() => void handleDownload(file.file_name)}
              className="mt-5 w-full"
            >
              <Download className="w-3.5 h-3.5" />
              {downloadingFile === file.file_name
                ? 'Preparing Download…'
                : `Download ${file.file_name}`}
            </InteractiveButton>
          </div>
        ))}
      </section>

      {/* Inline MODEL_CARD.md Preview */}
      {showModelCard && (
        <section className="saas-card rounded-2xl p-5">
          <div className="flex items-center justify-between pb-3 mb-3 border-b border-[#F1F5F9] dark:border-[#1E293B]">
            <h3 className="font-display text-sm font-semibold text-[#0F172A] dark:text-white">
              MODEL_CARD.md
            </h3>
            <button
              type="button"
              onClick={() => void handleDownload('MODEL_CARD.md')}
              className="text-xs font-medium text-[#0E7C86] dark:text-[#5CE1EC] hover:underline"
            >
              Download Markdown
            </button>
          </div>
          <pre className="text-xs font-mono text-[#475569] dark:text-[#CBD5E1] whitespace-pre-wrap leading-relaxed max-h-80 overflow-y-auto">
            {DEMO_MODEL_CARD_TEXT}
          </pre>
        </section>
      )}

      {/* Engineering & Replay Reports Table */}
      <section className="saas-card rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#F1F5F9] dark:border-[#1E293B]">
          <h3 className="font-display text-sm font-semibold text-[#0F172A] dark:text-white">
            Engineering & Replay Reports ({engineeringReports.length})
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead className="bg-[#F8FAFC] dark:bg-[#131D2E] text-[#64748B] dark:text-[#94A3B8]">
              <tr>
                <th scope="col" className="text-left px-5 py-3 font-medium">
                  Artifact
                </th>
                <th scope="col" className="text-left px-3 py-3 font-medium">
                  Report Type
                </th>
                <th scope="col" className="text-right px-3 py-3 font-medium">
                  Records
                </th>
                <th scope="col" className="text-right px-3 py-3 font-medium">
                  Size
                </th>
                <th scope="col" className="text-right px-5 py-3 font-medium">
                  Action
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1F5F9] dark:divide-[#1E293B]">
              {engineeringReports.map((rep) => (
                <tr
                  key={rep.file_name}
                  className="hover:bg-[#F8FAFC] dark:hover:bg-[#152033]/70 transition-colors"
                >
                  <td className="px-5 py-3">
                    <p className="font-mono font-semibold text-[#0F172A] dark:text-white">
                      {rep.file_name}
                    </p>
                    <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                      {rep.description}
                    </p>
                  </td>
                  <td className="px-3 py-3 text-[#475569] dark:text-[#CBD5E1] whitespace-nowrap">
                    {rep.task_label}
                  </td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums">
                    {rep.record_count !== null ? formatInteger(rep.record_count) : 'Document'}
                  </td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums">
                    {formatBytes(rep.file_size_bytes)}
                  </td>
                  <td className="px-5 py-3 text-right">
                    <button
                      type="button"
                      disabled={downloadingFile === rep.file_name}
                      onClick={() => void handleDownload(rep.file_name)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#0E7C86] dark:text-[#5CE1EC] hover:underline whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
