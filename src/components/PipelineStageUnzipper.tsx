import { UnzippedToken } from '../engine/unzipper';

interface PipelineStageUnzipperProps {
  tokens: UnzippedToken[];
}

export function PipelineStageUnzipper({ tokens }: PipelineStageUnzipperProps) {
  const totalCandidates = tokens.reduce((sum, t) => sum + t.candidates.length, 0);

  return (
    <section
      aria-labelledby="stage-a-heading"
      className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/70"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
        <div>
          <h2
            id="stage-a-heading"
            className="text-base font-semibold text-slate-900 dark:text-slate-100"
          >
            Stage A. Unzipped Candidate Tuples
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Deterministic morphological analysis stripping tashkeel and definite الـ, with taqdīrī
            Nom/Acc emission for Maqsur stems.
          </p>
        </div>
        <div className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
          {tokens.length} {tokens.length === 1 ? 'token' : 'tokens'} · {totalCandidates}{' '}
          {totalCandidates === 1 ? 'tuple' : 'tuples'}
        </div>
      </div>

      {tokens.length === 0 ? (
        <div className="px-5 py-8 text-center text-sm text-slate-500 dark:text-slate-400">
          Enter an Arabic sentence above to inspect morphological candidate tuples.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                <th className="px-5 py-2.5">Token</th>
                <th className="px-4 py-2.5">Surface (RTL)</th>
                <th className="px-4 py-2.5">Root</th>
                <th className="px-4 py-2.5">Pattern</th>
                <th className="px-4 py-2.5">POS</th>
                <th className="px-4 py-2.5">Gender</th>
                <th className="px-4 py-2.5">Case</th>
                <th className="px-5 py-2.5">Marking</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {tokens.map((tok) => {
                if (tok.candidates.length === 0) {
                  return (
                    <tr
                      key={`oov-${tok.index}`}
                      className="bg-red-50/50 dark:bg-red-950/20"
                    >
                      <td className="px-5 py-3 font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                        T{tok.index + 1}
                      </td>
                      <td
                        dir="rtl"
                        lang="ar"
                        className="px-4 py-3 font-arabic text-xl leading-relaxed text-red-700 dark:text-red-400"
                      >
                        {tok.surface}
                      </td>
                      <td
                        colSpan={6}
                        className="px-4 py-3 text-xs font-medium text-red-700 dark:text-red-400"
                      >
                        0 candidates found in active corpus (Out of Vocabulary)
                      </td>
                    </tr>
                  );
                }

                return tok.candidates.map((cand, cIdx) => (
                  <tr
                    key={`${tok.index}-${cIdx}-${cand.pattern}-${cand.case}`}
                    className="transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/40"
                  >
                    <td className="px-5 py-2.5 font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                      {cIdx === 0 ? `T${tok.index + 1}` : ''}
                    </td>
                    <td
                      dir="rtl"
                      lang="ar"
                      className="px-4 py-2.5 font-arabic text-xl leading-relaxed text-slate-900 dark:text-slate-50"
                    >
                      {cIdx === 0 ? cand.surface : ''}
                    </td>
                    <td
                      dir="rtl"
                      lang="ar"
                      className="px-4 py-2.5 font-arabic text-lg text-slate-800 dark:text-slate-200"
                    >
                      {cand.root === 'NON-DERIVED' ? (
                        <span
                          dir="ltr"
                          className="font-mono text-xs text-slate-500 dark:text-slate-400"
                        >
                          NON-DERIVED
                        </span>
                      ) : (
                        cand.root
                      )}
                    </td>
                    <td
                      dir="rtl"
                      lang="ar"
                      className="px-4 py-2.5 font-arabic text-lg text-slate-800 dark:text-slate-200"
                    >
                      {cand.pattern === 'MAQSUR' || cand.pattern === 'PROPER_NOUN' ? (
                        <span
                          dir="ltr"
                          className="font-mono text-xs text-slate-500 dark:text-slate-400"
                        >
                          {cand.pattern}
                        </span>
                      ) : (
                        cand.pattern
                      )}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs font-semibold text-slate-800 dark:text-slate-200">
                      {cand.pos}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs text-slate-700 dark:text-slate-300">
                      {cand.gender}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs font-medium text-slate-800 dark:text-slate-200">
                      {cand.case}
                    </td>
                    <td className="px-5 py-2.5 text-xs text-slate-500 dark:text-slate-400">
                      {cand.case_type === 'taqdiri'
                        ? 'taqdīrī (implicit)'
                        : cand.case_type === 'explicit'
                          ? cand.definite
                            ? 'explicit · الـ stripped'
                            : 'explicit'
                          : 'unmarked'}
                    </td>
                  </tr>
                ));
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
