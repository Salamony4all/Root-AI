import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  GitCompareArrows,
  ListChecks,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import type {
  CraftGoalExecutionSummary,
  CrossVerificationReport,
} from '../engine/craftRuntime';

interface CraftPlanReportCardProps {
  goalSummary?: CraftGoalExecutionSummary;
  crossVerification?: CrossVerificationReport;
  onRunCommand?: (command: string) => void;
}

function formatCompactBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const CraftPlanReportCard: React.FC<CraftPlanReportCardProps> = ({
  goalSummary,
  crossVerification,
  onRunCommand,
}) => {
  if (!goalSummary && !crossVerification) return null;

  return (
    <div className="space-y-3">
      {/* Deterministic Natural-Language Goal Execution Plan */}
      {goalSummary && (
        <section
          data-testid="craft-plan-card"
          aria-label="Deterministic Goal Execution Plan"
          className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/80"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
              <ListChecks className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              <span>Verified Goal Plan</span>
              <span className="font-mono text-[11px] font-normal tabular-nums text-slate-500 dark:text-slate-400">
                {goalSummary.completedCount}/{goalSummary.totalCount} steps
              </span>
            </div>
            <span
              className={`font-mono text-[11px] font-medium ${
                goalSummary.halted
                  ? 'text-rose-700 dark:text-rose-400'
                  : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {goalSummary.halted ? 'HALTED' : 'ALL STEPS VERIFIED'}
            </span>
          </div>

          <ol className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {goalSummary.steps.map((step, idx) => (
              <li
                key={`${step.id}-${idx}`}
                className="flex flex-col gap-1 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[11px] tabular-nums text-slate-400 dark:text-slate-500">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                      {step.pillar}
                    </span>
                    <span className="text-xs font-medium text-slate-900 dark:text-slate-100">
                      {step.title}
                    </span>
                    {step.autoInserted && (
                      <span className="font-mono text-[10px] text-amber-700 dark:text-amber-400">
                        auto-prereq
                      </span>
                    )}
                  </div>
                  <div className="mt-1 truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    /craft {step.command}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2.5 font-mono text-[11px] tabular-nums">
                  {step.outputFile && (
                    <span className="max-w-[14rem] truncate text-slate-600 dark:text-slate-300">
                      {step.outputFile}
                      {step.outputBytes ? ` · ${formatCompactBytes(step.outputBytes)}` : ''}
                    </span>
                  )}
                  {step.status === 'VERIFIED' ? (
                    <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      OK
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-400">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      HALT
                    </span>
                  )}
                </div>
              </li>
            ))}
          </ol>

          <div className="border-t border-slate-100 bg-slate-50/40 px-3.5 py-1.5 font-mono text-[10px] tabular-nums text-slate-400 dark:border-slate-800 dark:bg-slate-950/30 dark:text-slate-500">
            Plan SHA-256 {goalSummary.proofHash.slice(0, 24)}…
          </div>
        </section>
      )}

      {/* Multi-File Cross-Verification Audit Report */}
      {crossVerification && (
        <section
          data-testid="craft-verify-card"
          aria-label="Multi-File Cross-Verification Audit"
          className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/80"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
              <GitCompareArrows className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              <span>Cross-Document Verification Audit</span>
              <span className="font-mono text-[11px] font-normal tabular-nums text-slate-500 dark:text-slate-400">
                {crossVerification.comparedFiles.length} file
                {crossVerification.comparedFiles.length === 1 ? '' : 's'}
              </span>
            </div>

            <div className="flex items-center gap-2">
              {crossVerification.verdict === 'CONFLICT_DETECTED' ? (
                <>
                  <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-rose-700 dark:text-rose-400">
                    <ShieldAlert className="h-3.5 w-3.5" />
                    CONFLICT DETECTED ({crossVerification.discrepancies.length})
                  </span>
                  {onRunCommand && (
                    <button
                      type="button"
                      onClick={() => onRunCommand('/craft reconcile')}
                      aria-label="Reconcile and patch all cross-file conflicts"
                      className="rounded-lg border border-emerald-600 bg-emerald-600 px-2.5 py-1 font-mono text-[11px] font-medium text-white transition-colors hover:bg-emerald-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                    >
                      Reconcile &amp; Patch
                    </button>
                  )}
                </>
              ) : crossVerification.verdict === 'CONSISTENT' ? (
                <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  CONSISTENT ({crossVerification.matches.length})
                </span>
              ) : (
                <span className="font-mono text-[11px] font-medium text-amber-700 dark:text-amber-400">
                  INSUFFICIENT SHARED FIELDS
                </span>
              )}
            </div>
          </div>

          {/* Compared Sources Row */}
          {crossVerification.comparedFiles.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-3.5 py-2 dark:border-slate-800/80">
              <span className="font-mono text-[10px] uppercase tracking-wider text-slate-400 dark:text-slate-500">
                Sources
              </span>
              {crossVerification.comparedFiles.map((f) => (
                <span
                  key={`${f.fileName}-${f.sha256.slice(0, 8)}`}
                  className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] tabular-nums text-slate-700 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-300"
                >
                  {f.fileName} · {f.claimCount} claims
                </span>
              ))}
            </div>
          )}

          {/* Discrepancies */}
          {crossVerification.discrepancies.length > 0 && (
            <div className="divide-y divide-rose-100 border-b border-slate-100 bg-rose-50/40 dark:divide-rose-950/60 dark:border-slate-800 dark:bg-rose-950/15">
              {crossVerification.discrepancies.map((d, idx) => (
                <div key={`${d.slot}-${idx}`} className="px-3.5 py-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="rounded border border-rose-300 bg-rose-100/80 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-rose-800 dark:border-rose-800 dark:bg-rose-950 dark:text-rose-300">
                        {d.severity} CONFLICT
                      </span>
                      <span className="font-mono text-xs font-semibold uppercase text-slate-900 dark:text-slate-100">
                        {d.slot}
                      </span>
                      <span
                        dir="rtl"
                        lang="ar"
                        className="font-arabic text-xs text-slate-500 dark:text-slate-400"
                      >
                        {d.arabicRootAnchor}
                      </span>
                    </div>
                    {d.delta !== undefined && (
                      <span className="font-mono text-xs font-semibold tabular-nums text-rose-700 dark:text-rose-400">
                        Δ {d.delta.toLocaleString()}
                        {d.unit ? ` ${d.unit}` : ''}
                        {d.deltaPercent !== undefined ? ` (${d.deltaPercent}%)` : ''}
                      </span>
                    )}
                  </div>

                  <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {d.sources.map((src) => (
                      <div
                        key={`${src.fileName}-${src.key}`}
                        className="flex items-center justify-between gap-2 rounded-md border border-rose-200/80 bg-white px-2.5 py-1.5 dark:border-rose-900/60 dark:bg-slate-900"
                      >
                        <span className="truncate font-mono text-[11px] text-slate-600 dark:text-slate-400">
                          {src.fileName}
                        </span>
                        <span className="shrink-0 font-mono text-xs font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                          {src.value}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Verified Matches */}
          {crossVerification.matches.length > 0 && (
            <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {crossVerification.matches.map((m, idx) => (
                <div
                  key={`${m.slot}-${idx}`}
                  className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2"
                >
                  <div className="flex items-center gap-2">
                    <span className="rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-300">
                      MATCH
                    </span>
                    <span className="font-mono text-xs font-medium uppercase text-slate-800 dark:text-slate-200">
                      {m.slot}
                    </span>
                    <span className="font-mono text-xs font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {m.canonicalValue}
                    </span>
                  </div>
                  <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    {m.sources.map((s) => s.fileName).join(' = ')}
                  </span>
                </div>
              ))}
            </div>
          )}

          <div className="border-t border-slate-100 bg-slate-50/40 px-3.5 py-1.5 font-mono text-[10px] tabular-nums text-slate-400 dark:border-slate-800 dark:bg-slate-950/30 dark:text-slate-500">
            Audit SHA-256 {crossVerification.proofHash.slice(0, 24)}…
          </div>
        </section>
      )}
    </div>
  );
};
