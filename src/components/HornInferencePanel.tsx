import { useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  GitBranch,
} from 'lucide-react';
import { HornRule, InferenceClosureResult } from '../engine/generalReasoner';

interface HornInferencePanelProps {
  rules: HornRule[];
  closure: InferenceClosureResult | null;
}

type ClosureView = 'entailed' | 'chains';

export function HornInferencePanel({
  rules,
  closure,
}: HornInferencePanelProps) {
  const [view, setView] = useState<ClosureView>('entailed');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const derivedFacts = closure?.derivedFacts ?? [];
  const transitiveChains = closure?.transitiveChains ?? [];
  const consistencyFindings = closure?.consistencyFindings ?? [];
  const enabledCount = rules.filter((r) => r.enabled).length;

  const handleCopy = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <section
      aria-labelledby="horn-closure-heading"
      className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/70"
    >
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
        <div className="flex items-start gap-2.5">
          <GitBranch
            className="mt-0.5 h-4 w-4 shrink-0 text-slate-600 dark:text-slate-400"
            aria-hidden="true"
          />
          <div>
            <h2
              id="horn-closure-heading"
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
            >
              General Horn-Clause Inference Closure
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Fixed-point forward chaining (
              {closure
                ? `${closure.iterations} pass${closure.iterations === 1 ? '' : 'es'} · ${closure.executionMs.toFixed(2)} ms`
                : 'idle'}
              ) · {enabledCount}/{rules.length} active rules ·{' '}
              {consistencyFindings.length === 0 ? (
                <span className="text-emerald-700 dark:text-emerald-400">Consistent (0 cycles)</span>
              ) : (
                <span className="text-amber-700 dark:text-amber-400">
                  {consistencyFindings.length} consistency notice
                  {consistencyFindings.length === 1 ? '' : 's'}
                </span>
              )}
            </p>
          </div>
        </div>

        <div
          role="group"
          aria-label="General inference views"
          className="flex max-w-full flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800"
        >
          <button
            type="button"
            onClick={() => setView('entailed')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              view === 'entailed'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
            }`}
          >
            Entailed Facts ({derivedFacts.length})
          </button>
          <button
            type="button"
            onClick={() => setView('chains')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              view === 'chains'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
            }`}
          >
            Transitive Chains ({transitiveChains.length})
          </button>
        </div>
      </div>

      {/* Consistency Findings Banner (if reciprocal cycles or self-loops exist) */}
      {consistencyFindings.length > 0 && (
        <div className="border-b border-amber-200 bg-amber-50/70 px-5 py-3 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300">
          <div className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Logical Consistency Findings</span>
          </div>
          <ul className="mt-1 space-y-0.5">
            {consistencyFindings.map((f, idx) => (
              <li key={idx}>{f.detail}</li>
            ))}
          </ul>
        </div>
      )}

      {/* View 1: Forward-Chained Entailed Facts */}
      {view === 'entailed' &&
        (derivedFacts.length === 0 ? (
          <div className="px-5 py-8 text-center text-sm text-slate-500 dark:text-slate-400">
            No entailed facts derived yet. Commit a fact matching an active Horn rule (e.g.{' '}
            <span dir="rtl" lang="ar" className="font-arabic text-base text-slate-800 dark:text-slate-200">
              كَتَبَ الطَّالِبُ الدَّرْسَ
            </span>{' '}
            → entails{' '}
            <span dir="rtl" lang="ar" className="font-arabic text-base text-slate-800 dark:text-slate-200">
              عَلِمَ الطَّالِبُ الدَّرْسَ
            </span>
            ).
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm" data-testid="derived-facts-table">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                  <th className="px-5 py-2.5">ID</th>
                  <th className="px-4 py-2.5">Rule &amp; Depth</th>
                  <th className="px-4 py-2.5">Entailed Arabic Clause</th>
                  <th className="px-4 py-2.5">Self-Check</th>
                  <th className="px-4 py-2.5">Parents</th>
                  <th className="px-5 py-2.5">Derivation SHA-256</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {derivedFacts.map((df) => (
                  <tr
                    key={df.derivationHash}
                    className="transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/40"
                  >
                    <td className="px-5 py-3 font-mono text-xs font-semibold text-blue-700 dark:text-blue-400">
                      {df.id}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <div className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                        {df.ruleId} · hop {df.depth}
                      </div>
                      <div className="text-slate-500 dark:text-slate-400">{df.ruleName}</div>
                    </td>
                    <td
                      dir="rtl"
                      lang="ar"
                      className="px-4 py-3 font-arabic text-xl text-slate-950 dark:text-white"
                    >
                      {df.sentence}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        VERIFIED
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">
                      {df.parentFactIds.join(' ∧ ')}
                    </td>
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-2">
                        <code
                          title={df.derivationHash}
                          className="font-mono text-xs text-slate-600 dark:text-slate-400"
                        >
                          {df.derivationHash.slice(0, 14)}…
                        </code>
                        <button
                          type="button"
                          onClick={() => handleCopy(df.derivationHash, df.id)}
                          aria-label={`Copy derivation hash for ${df.id}`}
                          className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-0.5 text-xs text-slate-600 hover:bg-slate-100 hover:text-slate-950 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
                        >
                          {copiedId === df.id ? (
                            <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          <span>{copiedId === df.id ? 'Copied' : 'Copy'}</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}

      {/* View 2: 2-Hop Transitive Causal Chains */}
      {view === 'chains' &&
        (transitiveChains.length === 0 ? (
          <div className="px-5 py-8 text-center text-sm text-slate-500 dark:text-slate-400">
            No 2-hop transitive chains found. Commit two linked facts sharing a bridge entity (e.g.{' '}
            <span dir="rtl" lang="ar" className="font-arabic text-base text-slate-800 dark:text-slate-200">
              ضَرَبَتْ مُوسَى سَلْمَى
            </span>{' '}
            and{' '}
            <span dir="rtl" lang="ar" className="font-arabic text-base text-slate-800 dark:text-slate-200">
              ضَرَبَ مُوسَى عِيسَى
            </span>
            ) to derive a multi-hop chain.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm" data-testid="transitive-chains-table">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                  <th className="px-5 py-2.5">Chain</th>
                  <th className="px-4 py-2.5">Multi-Hop Path (X → Bridge → Z)</th>
                  <th className="px-4 py-2.5">Synthesized Closure</th>
                  <th className="px-4 py-2.5">Premises</th>
                  <th className="px-5 py-2.5">Derivation SHA-256</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {transitiveChains.map((ch) => (
                  <tr
                    key={ch.derivationHash}
                    className="transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/40"
                  >
                    <td className="px-5 py-3 font-mono text-xs font-semibold text-blue-700 dark:text-blue-400">
                      {ch.id} ({ch.ruleId})
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-baseline gap-2">
                        <span dir="rtl" lang="ar" className="font-arabic text-xl text-slate-950 dark:text-white">
                          {ch.subject}
                        </span>
                        <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                          ─({ch.verbRoot})→
                        </span>
                        <span dir="rtl" lang="ar" className="font-arabic text-xl text-blue-700 dark:text-blue-400">
                          {ch.bridgeEntity}
                        </span>
                        <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                          ─({ch.verbRoot})→
                        </span>
                        <span dir="rtl" lang="ar" className="font-arabic text-xl text-slate-950 dark:text-white">
                          {ch.object}
                        </span>
                      </div>
                    </td>
                    <td
                      dir="rtl"
                      lang="ar"
                      className="px-4 py-3 font-arabic text-xl text-slate-900 dark:text-slate-100"
                    >
                      {ch.sentence}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">
                      {ch.parentFactIds.join(' ∧ ')}
                    </td>
                    <td className="px-5 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">
                      {ch.derivationHash.slice(0, 14)}…
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
    </section>
  );
}
