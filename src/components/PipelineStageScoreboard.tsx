import { useState } from 'react';
import { CheckCircle2, XCircle } from 'lucide-react';
import { EvaluatedParse, VerificationResult } from '../engine/verifier';

interface PipelineStageScoreboardProps {
  verification: VerificationResult;
}

type FilterMode = 'all' | 'surviving' | 'rejected';

export function PipelineStageScoreboard({ verification }: PipelineStageScoreboardProps) {
  const [filter, setFilter] = useState<FilterMode>('all');

  const survivingCount = verification.survivingCount;
  const rejectedCount = verification.evaluatedCount - survivingCount;

  const visibleParses: EvaluatedParse[] = verification.parses.filter((p) => {
    if (filter === 'surviving') return p.valid;
    if (filter === 'rejected') return !p.valid;
    return true;
  });

  return (
    <section
      aria-labelledby="stage-b-heading"
      className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/70"
    >
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
        <div>
          <h2
            id="stage-b-heading"
            className="text-base font-semibold text-slate-900 dark:text-slate-100"
          >
            Stage B. Tropical Scoreboard &amp; Rejection Diagnostics
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Cartesian VSO (cost 1) and VOS (cost 5) evaluation under Tropical Semiring (min, +). Any
            guard violation forces cost = ∞.
          </p>
        </div>

        <div
          role="group"
          aria-label="Filter evaluated parses"
          className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800"
        >
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={`rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              filter === 'all'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
            }`}
          >
            All ({verification.evaluatedCount})
          </button>
          <button
            type="button"
            onClick={() => setFilter('surviving')}
            className={`rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              filter === 'surviving'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
            }`}
          >
            Surviving ({survivingCount})
          </button>
          <button
            type="button"
            onClick={() => setFilter('rejected')}
            className={`rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              filter === 'rejected'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
            }`}
          >
            Rejected ({rejectedCount})
          </button>
        </div>
      </div>

      {verification.parses.length === 0 ? (
        <div className="px-5 py-8 text-center text-sm text-slate-500 dark:text-slate-400">
          {verification.haltReason ?? 'No Cartesian parse hypotheses were generated.'}
        </div>
      ) : visibleParses.length === 0 ? (
        <div className="px-5 py-8 text-center text-sm text-slate-500 dark:text-slate-400">
          No parses match the &ldquo;{filter}&rdquo; filter.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                <th className="px-5 py-2.5">Order</th>
                <th className="px-4 py-2.5">Verb (V)</th>
                <th className="px-4 py-2.5">Subject (S)</th>
                <th className="px-4 py-2.5">Object (O)</th>
                <th className="px-4 py-2.5 text-right">Cost</th>
                <th className="px-4 py-2.5">Verdict</th>
                <th className="px-5 py-2.5">Guard Diagnostics</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {visibleParses.map((parse) => (
                <tr
                  key={parse.id}
                  className={
                    parse.isWinner
                      ? 'bg-emerald-50/60 dark:bg-emerald-950/25'
                      : parse.valid
                        ? 'bg-white dark:bg-transparent'
                        : 'bg-slate-50/30 text-slate-600 dark:bg-slate-900/30 dark:text-slate-400'
                  }
                >
                  <td className="px-5 py-3 font-mono text-xs font-semibold text-slate-800 dark:text-slate-200">
                    {parse.order}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-baseline gap-2">
                      <span
                        dir="rtl"
                        lang="ar"
                        className="font-arabic text-lg text-slate-900 dark:text-slate-100"
                      >
                        {parse.verb.surface}
                      </span>
                      <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                        {parse.verb.pos}/{parse.verb.gender}
                      </span>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-baseline gap-2">
                      <span
                        dir="rtl"
                        lang="ar"
                        className="font-arabic text-lg text-slate-900 dark:text-slate-100"
                      >
                        {parse.subject.surface}
                      </span>
                      <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                        {parse.subject.gender}/{parse.subject.case}
                      </span>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-baseline gap-2">
                      <span
                        dir="rtl"
                        lang="ar"
                        className="font-arabic text-lg text-slate-900 dark:text-slate-100"
                      >
                        {parse.object.surface}
                      </span>
                      <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                        {parse.object.gender}/{parse.object.case}
                      </span>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {Number.isFinite(parse.cost) ? parse.cost : '∞'}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    {parse.isWinner ? (
                      <span className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        WINNER
                      </span>
                    ) : parse.valid ? (
                      <span className="inline-flex items-center gap-1.5 font-mono text-xs font-medium text-slate-600 dark:text-slate-300">
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        SURVIVED
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 font-mono text-xs font-medium text-red-700 dark:text-red-400">
                        <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        REJECTED
                      </span>
                    )}
                  </td>
                  <td className="px-5 py-3 text-xs leading-relaxed">
                    {parse.valid ? (
                      <span className="text-emerald-800 dark:text-emerald-300">
                        {parse.isWinner
                          ? `All 6 guards satisfied · unique tropical minimum (cost ${parse.cost})`
                          : `All 6 guards satisfied · dominated by lower-cost parse (${verification.minCost} < ${parse.cost})`}
                      </span>
                    ) : (
                      <ul className="space-y-1 text-red-700 dark:text-red-400">
                        {parse.violations.map((v, idx) => (
                          <li key={idx}>{v}</li>
                        ))}
                      </ul>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
