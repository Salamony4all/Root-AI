import { FormEvent, useState } from 'react';
import {
  AlertCircle,
  ArrowRightLeft,
  Check,
  CheckCircle2,
  Copy,
  HelpCircle,
  Languages,
  Play,
  ShieldCheck,
} from 'lucide-react';
import { NlgFocusMode } from '../engine/nlg';
import {
  BILINGUAL_ENTITIES,
  BILINGUAL_VERBS,
  UX_BRIDGE_PRESETS,
  UxBridgePipelineResult,
} from '../engine/uxBridge';
import { FluentNlgPanel } from './FluentNlgPanel';

interface UxBridgeTabProps {
  englishInput: string;
  onEnglishInputChange: (val: string) => void;
  onRunBridge: (input: string) => void;
  bridgeResult: UxBridgePipelineResult | null;
  factCount: number;
  activeRuleCount: number;
  corpusLabel: string;
}

export function UxBridgeTab({
  englishInput,
  onEnglishInputChange,
  onRunBridge,
  bridgeResult,
  factCount,
  activeRuleCount,
  corpusLabel,
}: UxBridgeTabProps) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [focusMode, setFocusMode] = useState<NlgFocusMode>('causal');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    onRunBridge(englishInput);
  };

  const handleCopy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1500);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <div id="panel-bridge" role="tabpanel" aria-labelledby="tab-bridge" className="space-y-6">
      {/* Section 1: English Input Workbench */}
      <section
        aria-labelledby="ux-bridge-heading"
        className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900/70"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h1
              id="ux-bridge-heading"
              className="text-xl font-semibold tracking-tight text-slate-950 text-balance dark:text-white"
            >
              UX Bridge (EN ↔ AR Core Interlingua)
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Deterministic zero-LLM English Ingress/Egress adapter. Classical Arabic remains the
              sole core verifier, Fact Store, and Horn-clause reasoner.
            </p>
          </div>
          <div className="font-mono text-xs text-slate-500 dark:text-slate-400">
            {factCount} verified facts · {activeRuleCount} active rules · {corpusLabel}
          </div>
        </div>

        <form onSubmit={handleSubmit} className="mt-5">
          <label
            htmlFor="english-bridge-input"
            className="block text-xs font-medium text-slate-700 dark:text-slate-300"
          >
            English Statement (SVO · IS-A · IN · Negation) or Logical Question (Who / What / Where / Is / Does)
          </label>
          <div className="mt-2 flex flex-col gap-3 sm:flex-row sm:items-stretch">
            <input
              id="english-bridge-input"
              data-testid="bridge-english-input"
              type="text"
              value={englishInput}
              onChange={(e) => onEnglishInputChange(e.target.value)}
              placeholder='e.g. "Musa is a student", "Is Musa a human?", or "Where is Musa?"'
              className="flex-1 rounded-lg border border-slate-300 bg-slate-50 px-4 py-3 text-base text-slate-950 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-50 dark:placeholder:text-slate-500 dark:focus:border-blue-400"
            />
            <button
              type="submit"
              data-testid="bridge-run-btn"
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-blue-700 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 dark:bg-blue-500 dark:text-slate-950 dark:hover:bg-blue-400 dark:focus-visible:ring-offset-slate-900"
            >
              <Play className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Compile &amp; Execute</span>
            </button>
          </div>
        </form>

        {/* 1-Click English Presets */}
        <div className="mt-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Preset English statements &amp; logical queries
          </div>
          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {UX_BRIDGE_PRESETS.map((preset) => {
              const isSelected = englishInput.trim() === preset.english;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    onEnglishInputChange(preset.english);
                    onRunBridge(preset.english);
                  }}
                  className={`flex flex-col items-start justify-between gap-1 rounded-lg border px-3.5 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                    isSelected
                      ? 'border-blue-600 bg-blue-50/70 text-slate-950 dark:border-blue-400 dark:bg-blue-950/40 dark:text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-800 hover:border-slate-300 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:border-slate-600 dark:hover:bg-slate-800'
                  }`}
                >
                  <span className="text-sm font-semibold text-slate-900 dark:text-white">
                    {preset.english}
                  </span>
                  <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    {preset.kind} · {preset.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Section 2: 4-Step Live Pipeline Trace */}
      {bridgeResult && (
        <section
          aria-labelledby="bridge-trace-heading"
          className="space-y-4"
          data-testid="bridge-pipeline-trace"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2
              id="bridge-trace-heading"
              className="flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-200"
            >
              <ArrowRightLeft className="h-4 w-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
              <span>4-Step Zero-LLM Interlingua Pipeline Trace</span>
            </h2>
            <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
              Total pipeline: {bridgeResult.executionMs.toFixed(2)} ms
            </span>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* Step 1: English Input */}
            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/70">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  1. English Input
                </span>
                <span className="font-mono text-xs font-semibold text-blue-700 dark:text-blue-400">
                  {bridgeResult.ingress.intent}
                </span>
              </div>
              <p
                data-testid="bridge-step1-input"
                className="mt-3 text-xl font-semibold text-slate-950 dark:text-white"
              >
                &ldquo;{bridgeResult.englishInput}&rdquo;
              </p>
              <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                Outer UX boundary only — never sent to an LLM or parsed directly by the Fact Store.
              </p>
            </div>

            {/* Step 2: Compiled Arabic IR (Lossless) */}
            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/70">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  2. Compiled Arabic IR (Lossless)
                </span>
                <span
                  className={`font-mono text-xs font-semibold ${
                    bridgeResult.ingress.ok
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-red-700 dark:text-red-400'
                  }`}
                >
                  {bridgeResult.ingress.ok ? 'LOSSLESS IR' : 'INGRESS HALT'}
                </span>
              </div>

              {bridgeResult.ingress.ok ? (
                <>
                  <div
                    dir="rtl"
                    lang="ar"
                    data-testid="bridge-step2-arabic-ir"
                    className="mt-3 font-arabic text-3xl font-bold leading-relaxed text-slate-950 dark:text-white"
                  >
                    {bridgeResult.ingress.arabicIR}
                  </div>
                  <div className="mt-3 divide-y divide-slate-100 rounded-lg border border-slate-100 bg-slate-50/70 text-xs dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-950/60">
                    {bridgeResult.ingress.roleMappings.map((m, idx) => (
                      <div
                        key={idx}
                        className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5"
                      >
                        <span className="font-mono text-slate-600 dark:text-slate-400">
                          {m.slot}: <strong className="text-slate-900 dark:text-slate-100">{m.english}</strong>
                        </span>
                        <div className="flex items-center gap-2">
                          <span dir="rtl" lang="ar" className="font-arabic text-base font-semibold text-blue-700 dark:text-blue-400">
                            {m.arabic}
                          </span>
                          <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                            ({m.grammar})
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <p className="mt-3 text-sm text-red-700 dark:text-red-400">
                  {bridgeResult.ingress.error}
                </p>
              )}
            </div>

            {/* Step 3: Mīzān Core Verification & Deduction (SHA-256) */}
            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/70">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  3. Mīzān Core Verification &amp; Deduction (SHA-256)
                </span>
                <span className="font-mono text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {bridgeResult.coreMode === 'VERIFIER'
                    ? 'verifier.ts → factStore.ts'
                    : bridgeResult.coreMode === 'REASONER'
                      ? 'reasoner.ts → synthesizer.ts'
                      : 'HALTED'}
                </span>
              </div>

              {bridgeResult.egress.arabicCoreOutput && (
                <div
                  dir="rtl"
                  lang="ar"
                  data-testid="bridge-step3-arabic-core"
                  className="mt-3 font-arabic text-3xl font-bold leading-relaxed text-emerald-800 dark:text-emerald-300"
                >
                  {bridgeResult.egress.arabicCoreOutput}
                </div>
              )}

              {bridgeResult.egress.proofHash ? (
                <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span>
                      {bridgeResult.coreMode === 'VERIFIER'
                        ? 'SHA-256 Proof Certificate'
                        : 'SHA-256 Deduction Certificate'}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopy(bridgeResult.egress.proofHash!, 'main-hash')}
                      className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-950 dark:text-slate-300 dark:hover:text-white"
                    >
                      {copiedKey === 'main-hash' ? (
                        <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      <span>{copiedKey === 'main-hash' ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                  <div
                    data-testid="bridge-step3-hash"
                    className="mt-1 break-all font-mono text-xs text-emerald-800 dark:text-emerald-300"
                  >
                    {bridgeResult.egress.proofHash}
                  </div>
                  {bridgeResult.egress.parentFactHashes.length > 0 && (
                    <div className="mt-2 border-t border-slate-200 pt-2 font-mono text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                      Parent Fact SHA-256: {bridgeResult.egress.parentFactHashes[0].slice(0, 24)}…
                      {bridgeResult.egress.appliedRuleIds.length > 0
                        ? ` · Horn Rules: ${bridgeResult.egress.appliedRuleIds.join(', ')}`
                        : ''}
                    </div>
                  )}
                </div>
              ) : (
                <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
                  No SHA-256 proof sealed (status: {bridgeResult.egress.status}).
                </p>
              )}

              {bridgeResult.egress.diagnostics.length > 0 && (
                <ul className="mt-3 space-y-1 text-xs text-slate-600 dark:text-slate-400">
                  {bridgeResult.egress.diagnostics.slice(0, 4).map((d, idx) => (
                    <li key={idx} className="flex items-start gap-1.5">
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                      <span>{d}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Step 4: English Verified Output */}
            <div
              className={`rounded-xl border p-5 ${
                bridgeResult.egress.status === 'VERIFIED' || bridgeResult.egress.status === 'DEDUCED'
                  ? 'border-emerald-200 bg-emerald-50/40 dark:border-emerald-900/70 dark:bg-emerald-950/20'
                  : bridgeResult.egress.status === 'UNKNOWN'
                    ? 'border-amber-300 bg-amber-50/50 dark:border-amber-800/80 dark:bg-amber-950/25'
                    : 'border-red-300 bg-red-50/50 dark:border-red-900/80 dark:bg-red-950/25'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                  4. English Verified Output
                </span>
                <span
                  data-testid="bridge-step4-status"
                  className={`inline-flex items-center gap-1 font-mono text-xs font-semibold ${
                    bridgeResult.egress.status === 'VERIFIED' ||
                    bridgeResult.egress.status === 'DEDUCED'
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : bridgeResult.egress.status === 'UNKNOWN'
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-red-700 dark:text-red-400'
                  }`}
                >
                  {bridgeResult.egress.status === 'VERIFIED' ||
                  bridgeResult.egress.status === 'DEDUCED' ? (
                    <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : bridgeResult.egress.status === 'UNKNOWN' ? (
                    <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>{bridgeResult.egress.status}</span>
                </span>
              </div>

              <div className="mt-2 text-xs font-medium text-slate-600 dark:text-slate-400">
                {bridgeResult.egress.headline}
              </div>

              <p
                data-testid="bridge-step4-answer"
                className="mt-2 text-2xl font-bold tracking-tight text-slate-950 dark:text-white"
              >
                {bridgeResult.egress.englishAnswer}
              </p>

              {bridgeResult.egress.nlgByMode && (
                <FluentNlgPanel
                  nlgByMode={bridgeResult.egress.nlgByMode}
                  focusMode={focusMode}
                  onFocusModeChange={setFocusMode}
                  compact
                />
              )}

              {bridgeResult.egress.roleSummary.length > 0 && (
                <div className="mt-3 space-y-1 border-t border-slate-200/80 pt-3 text-xs text-slate-700 dark:border-slate-800 dark:text-slate-300">
                  {bridgeResult.egress.roleSummary.map((line, i) => (
                    <div key={i} className="font-mono">
                      {line}
                    </div>
                  ))}
                </div>
              )}

              {bridgeResult.egress.entailedSummaries.length > 0 && (
                <div className="mt-3 border-t border-slate-200/80 pt-3 dark:border-slate-800">
                  <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Entailed Facts from Arabic Horn Closure:
                  </div>
                  <ul className="mt-1.5 space-y-1.5 text-xs">
                    {bridgeResult.egress.entailedSummaries.slice(0, 4).map((ent) => (
                      <li
                        key={ent.derivationHash}
                        className="flex flex-wrap items-baseline justify-between gap-2 rounded-md border border-slate-200/80 bg-white/80 px-2.5 py-1.5 dark:border-slate-800 dark:bg-slate-900/70"
                      >
                        <span className="font-medium text-slate-800 dark:text-slate-200">
                          {ent.englishSentence}
                        </span>
                        <span dir="rtl" lang="ar" className="font-arabic text-base text-blue-700 dark:text-blue-400">
                          {ent.arabicSentence}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Section 3: Deterministic Bilingual Dictionary Reference */}
      <section
        aria-labelledby="bilingual-dict-heading"
        className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/70"
      >
        <div className="flex items-center gap-2 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <Languages className="h-4 w-4 text-slate-600 dark:text-slate-400" aria-hidden="true" />
          <h2
            id="bilingual-dict-heading"
            className="text-sm font-semibold text-slate-900 dark:text-slate-100"
          >
            Deterministic Bilingual Dictionary (EN ↔ Arabic Lexicon)
          </h2>
        </div>
        <div className="grid grid-cols-1 divide-y divide-slate-200 md:grid-cols-2 md:divide-x md:divide-y-0 dark:divide-slate-800">
          <div className="p-5">
            <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Mapped Verbs → Arabic Roots
            </div>
            <div className="mt-2.5 grid grid-cols-2 gap-2 text-xs">
              {BILINGUAL_VERBS.map((v) => (
                <div
                  key={v.root}
                  className="flex items-center justify-between gap-2 rounded-md border border-slate-100 bg-slate-50 px-2.5 py-1.5 dark:border-slate-800 dark:bg-slate-950/60"
                >
                  <span className="text-slate-700 dark:text-slate-300">
                    {v.egressPast} / {v.egressBase}
                  </span>
                  <span dir="rtl" lang="ar" className="font-arabic text-base font-semibold text-slate-950 dark:text-white">
                    {v.root}
                  </span>
                </div>
              ))}
            </div>
          </div>
          <div className="p-5">
            <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Mapped Entities → Arabic Nominal Stems
            </div>
            <div className="mt-2.5 grid grid-cols-2 gap-2 text-xs">
              {BILINGUAL_ENTITIES.filter((e) => !e.id.endsWith('-indef')).map((e) => (
                <div
                  key={e.id}
                  className="flex items-center justify-between gap-2 rounded-md border border-slate-100 bg-slate-50 px-2.5 py-1.5 dark:border-slate-800 dark:bg-slate-950/60"
                >
                  <span className="text-slate-700 dark:text-slate-300">
                    {e.egressLabel} ({e.gender})
                  </span>
                  <span dir="rtl" lang="ar" className="font-arabic text-base font-semibold text-slate-950 dark:text-white">
                    {e.properSurface ?? e.root}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
