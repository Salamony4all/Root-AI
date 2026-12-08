import { FormEvent } from 'react';
import { Play, RotateCcw, Zap } from 'lucide-react';
import { PRESET_SENTENCES } from '../engine/lexicon';
import { PipelineRunResult } from '../engine/proof';
import { PipelineStageUnzipper } from './PipelineStageUnzipper';
import { PipelineStageScoreboard } from './PipelineStageScoreboard';
import { PipelineStageProof } from './PipelineStageProof';

interface SentenceVerifierTabProps {
  sentence: string;
  onSentenceChange: (value: string) => void;
  onRunVerification: (targetSentence: string) => void;
  runResult: PipelineRunResult | null;
  cacheSize: number;
  onClearCache: () => void;
  corpusLabel: string;
  autoCommit: boolean;
  onToggleAutoCommit: (enabled: boolean) => void;
  isCurrentRunCommitted: boolean;
  contradictionAlert?: string | null;
  onCommitFact: (run: PipelineRunResult) => void;
}

export function SentenceVerifierTab({
  sentence,
  onSentenceChange,
  onRunVerification,
  runResult,
  cacheSize,
  onClearCache,
  corpusLabel,
  autoCommit,
  onToggleAutoCommit,
  isCurrentRunCommitted,
  contradictionAlert,
  onCommitFact,
}: SentenceVerifierTabProps) {
  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    onRunVerification(sentence);
  };

  return (
    <div id="panel-verifier" role="tabpanel" aria-labelledby="tab-verifier" className="space-y-6">
      {/* Primary Input Anchor */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900/70">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-slate-950 text-balance dark:text-white">
              Classical Arabic Syntactic Verifier
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Deterministic client-side pipeline: Morphological Unzipper → Guarded Verifier →
              Tropical Scorer → SHA-256 Sealer.
            </p>
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Active corpus: <span className="font-medium text-slate-700 dark:text-slate-200">{corpusLabel}</span>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="mt-5">
          <label
            htmlFor="arabic-sentence-input"
            className="block text-xs font-medium text-slate-700 dark:text-slate-300"
          >
            Arabic Clause (Verbal VSO/VOS · Nominal IS-A · Spatial فِي · Negated لَمْ)
          </label>
          <div className="mt-2 flex flex-col gap-3 sm:flex-row sm:items-stretch">
            <input
              id="arabic-sentence-input"
              type="text"
              dir="rtl"
              lang="ar"
              value={sentence}
              onChange={(e) => onSentenceChange(e.target.value)}
              placeholder="مثال: ضَرَبَ مُوسَى عِيسَى"
              className="flex-1 rounded-lg border border-slate-300 bg-slate-50 px-4 py-3 font-arabic text-2xl leading-relaxed text-slate-950 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-50 dark:placeholder:text-slate-500 dark:focus:border-blue-400 dark:focus:bg-slate-950"
            />
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-blue-700 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 dark:bg-blue-500 dark:hover:bg-blue-400 dark:text-slate-950 dark:focus-visible:ring-offset-slate-900"
            >
              <Play className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Verify Sentence</span>
            </button>
          </div>
        </form>

        {/* 1-Click Preset Test Chips */}
        <div className="mt-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Preset verification cases
          </div>
          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {PRESET_SENTENCES.map((preset) => {
              const isSelected = sentence.trim() === preset.arabic;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    onSentenceChange(preset.arabic);
                    onRunVerification(preset.arabic);
                  }}
                  className={`flex flex-col items-start justify-between gap-1 rounded-lg border px-3.5 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                    isSelected
                      ? 'border-blue-600 bg-blue-50/70 text-slate-950 dark:border-blue-400 dark:bg-blue-950/40 dark:text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-800 hover:border-slate-300 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:border-slate-600 dark:hover:bg-slate-800'
                  }`}
                >
                  <span dir="rtl" lang="ar" className="w-full font-arabic text-xl leading-normal text-right">
                    {preset.arabic}
                  </span>
                  <span className="text-xs text-slate-500 whitespace-nowrap truncate max-w-full dark:text-slate-400">
                    {preset.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Quiet Inline Execution Metadata Bar + Auto-Commit Toggle */}
        {runResult && (
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4 text-xs dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-2 text-slate-600 dark:text-slate-300">
              <span
                className={
                  runResult.verification.status === 'VERIFIED'
                    ? 'font-mono font-semibold text-emerald-700 dark:text-emerald-400'
                    : 'font-mono font-semibold text-red-700 dark:text-red-400'
                }
              >
                {runResult.verification.status}
              </span>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                ·
              </span>
              <span className="font-mono tabular-nums">
                {runResult.executionMs.toFixed(2)} ms
              </span>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                ·
              </span>
              <span className="font-mono tabular-nums">
                {runResult.verification.survivingCount}/{runResult.verification.evaluatedCount}{' '}
                parses survived
              </span>
              {runResult.cacheHit && (
                <>
                  <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                    ·
                  </span>
                  <span className="inline-flex items-center gap-1 font-mono font-semibold text-amber-700 dark:text-amber-400">
                    <Zap className="h-3.5 w-3.5" aria-hidden="true" />
                    CACHE HIT
                  </span>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={autoCommit}
                  onChange={(e) => onToggleAutoCommit(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600 focus:ring-blue-600 dark:border-slate-600 dark:bg-slate-800"
                />
                <span>Auto-commit verified facts</span>
              </label>

              <span aria-hidden="true" className="hidden text-slate-300 sm:inline dark:text-slate-700">
                ·
              </span>

              <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                Proof cache: {cacheSize} {cacheSize === 1 ? 'entry' : 'entries'}
              </span>
              {cacheSize > 0 && (
                <button
                  type="button"
                  onClick={onClearCache}
                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-950 whitespace-nowrap shrink-0 dark:text-slate-300 dark:hover:text-white"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Clear Cache</span>
                </button>
              )}
            </div>
          </div>
        )}
      </section>

      {/* 3-Stage Pipeline */}
      {runResult && (
        <div className="space-y-6">
          <PipelineStageUnzipper tokens={runResult.verification.tokens} />
          <PipelineStageScoreboard verification={runResult.verification} />
          <PipelineStageProof
            run={runResult}
            isCommitted={isCurrentRunCommitted}
            contradictionAlert={contradictionAlert}
            onCommitFact={onCommitFact}
          />
        </div>
      )}
    </div>
  );
}
