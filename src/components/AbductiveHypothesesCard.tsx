import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import type { AbductiveHypothesis } from '../engine/dialogue';
import {
  isEnglishDiagnosticText,
  isolateLatinInRtl,
  isPrimarilyArabic,
  resolveTextDirection,
} from '../engine/pragmatics';

export {
  isEnglishDiagnosticText,
  isolateLatinInRtl,
  isPrimarilyArabic,
  resolveTextDirection,
};

export interface AbductiveHypothesesCardProps {
  hypotheses: AbductiveHypothesis[];
  isActivePending: boolean;
  sending: boolean;
  onConfirmRank: (rank: number) => void;
}

export function AbductiveHypothesesCard({
  hypotheses,
  isActivePending,
  sending,
  onConfirmRank,
}: AbductiveHypothesesCardProps) {
  if (!hypotheses || hypotheses.length === 0) return null;

  return (
    <section
      aria-label="Sandboxed abductive hypotheses"
      className="mt-2.5 overflow-hidden rounded-xl border border-amber-300/90 bg-amber-50/70 text-slate-900 dark:border-amber-800/70 dark:bg-amber-950/25 dark:text-slate-100"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200/80 bg-amber-100/60 px-3.5 py-2 dark:border-amber-800/60 dark:bg-amber-950/45">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-md border border-amber-400/80 bg-amber-200/70 px-2 py-0.5 font-mono text-[11px] font-semibold tracking-tight text-amber-950 dark:border-amber-700 dark:bg-amber-900/60 dark:text-amber-200">
            <AlertTriangle className="h-3 w-3 shrink-0" />
            ABDUCTIVE_HYPOTHESIS — Unproven
          </span>
          <span className="font-mono text-[11px] text-amber-900/80 dark:text-amber-300/80">
            {hypotheses.length} bounded proposal{hypotheses.length === 1 ? '' : 's'} · sandbox-verified · live state untouched
          </span>
        </div>
      </div>

      <ol className="divide-y divide-amber-200/70 dark:divide-amber-900/50">
        {hypotheses.map((hyp) => (
          <li
            key={`${hyp.rank}-${hyp.proposalHash}`}
            className="flex flex-col gap-2 px-3.5 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4"
          >
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-amber-900/80 dark:text-amber-300/85">
                <span className="rounded bg-amber-200/70 px-1.5 py-0.5 font-semibold text-amber-950 dark:bg-amber-900/70 dark:text-amber-100">
                  #{hyp.rank}
                </span>
                <span>{hyp.source}</span>
                <span className="opacity-60">·</span>
                <span className="tabular-nums opacity-80">
                  SHA-256 {hyp.proposalHash.slice(0, 10)}…
                </span>
              </div>

              <div
                dir="rtl"
                lang="ar"
                className="font-arabic text-right text-lg font-medium leading-relaxed text-slate-900 dark:text-slate-50"
              >
                {isolateLatinInRtl(hyp.proposedPremiseAr)}
              </div>

              {hyp.source === 'INVARIANT_PATCH' && hyp.proposedPremiseEn && (
                <div className="font-mono text-[11px] font-medium text-slate-800 dark:text-slate-200">
                  {hyp.proposedPremiseEn}
                </div>
              )}

              {hyp.unifiedDiff && (
                <pre className="overflow-x-auto rounded-lg border border-slate-200/90 bg-slate-950 p-2.5 font-mono text-[11px] leading-relaxed text-slate-200 dark:border-slate-800">
                  {hyp.unifiedDiff.split('\n').map((diffLine, dIdx) => (
                    <div
                      key={dIdx}
                      className={
                        diffLine.startsWith('+ ')
                          ? 'text-emerald-400'
                          : diffLine.startsWith('- ')
                            ? 'text-rose-400'
                            : 'text-slate-400'
                      }
                    >
                      {diffLine}
                    </div>
                  ))}
                </pre>
              )}

              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                {hyp.rationale}
              </p>
            </div>

            <div className="flex shrink-0 items-center sm:pt-1">
              <button
                type="button"
                disabled={!isActivePending || sending}
                onClick={() => onConfirmRank(hyp.rank)}
                aria-label={`Confirm & Promote #${hyp.rank}: ${hyp.proposedPremiseAr}`}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                  isActivePending
                    ? 'border-amber-600 bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-50 dark:border-amber-500 dark:bg-amber-600 dark:hover:bg-amber-500'
                    : 'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-500'
                }`}
              >
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                {isActivePending ? 'Confirm & Promote' : 'Superseded'}
              </button>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
