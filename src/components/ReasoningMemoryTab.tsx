import { FormEvent, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Database,
  HelpCircle,
  Link2,
  Play,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import { VerifiedFact } from '../engine/factStore';
import { HornRule, InferenceClosureResult } from '../engine/generalReasoner';
import { LexiconCorpus } from '../engine/lexicon';
import { PRESET_QUESTIONS } from '../engine/reasoner';
import {
  RuleCompileResult,
  RulePackImportResult,
  VisualRuleDraft,
} from '../engine/ruleCompiler';
import { linearizeAllModes, NlgFocusMode } from '../engine/nlg';
import { QAPipelineResult } from '../engine/synthesizer';
import { DynamicHornRulesSection } from './DynamicHornRulesSection';
import { FluentNlgPanel } from './FluentNlgPanel';
import { HornInferencePanel } from './HornInferencePanel';
import { InductiveMinerPanel } from './InductiveMinerPanel';

interface ReasoningMemoryTabProps {
  corpus: LexiconCorpus;
  facts: VerifiedFact[];
  rules: HornRule[];
  closure: InferenceClosureResult | null;
  question: string;
  onQuestionChange: (q: string) => void;
  onRunQA: (q: string) => void;
  qaResult: QAPipelineResult | null;
  onClearMemory: () => void;
  onSeedVerifiedFacts: () => void;
  onCompileArabicRule: (rawArabic: string) => Promise<RuleCompileResult>;
  onCompileVisualRule: (draft: VisualRuleDraft) => Promise<RuleCompileResult>;
  onImportJsonRules: (rawJson: string) => Promise<RulePackImportResult>;
  onToggleRule: (ruleId: string) => Promise<RuleCompileResult>;
  onRemoveRule: (ruleId: string) => void;
  onAcceptDiscoveredRule: (rule: HornRule) => void;
  onSeedMiningEvidence: () => Promise<VerifiedFact[]>;
  corpusLabel: string;
}

export function ReasoningMemoryTab({
  corpus,
  facts,
  rules,
  closure,
  question,
  onQuestionChange,
  onRunQA,
  qaResult,
  onClearMemory,
  onSeedVerifiedFacts,
  onCompileArabicRule,
  onCompileVisualRule,
  onImportJsonRules,
  onToggleRule,
  onRemoveRule,
  onAcceptDiscoveredRule,
  onSeedMiningEvidence,
  corpusLabel,
}: ReasoningMemoryTabProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [focusMode, setFocusMode] = useState<NlgFocusMode>('causal');

  const handleCopy = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // Ignore clipboard failures in restricted environments
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    onRunQA(question);
  };

  return (
    <div id="panel-reasoning" role="tabpanel" aria-labelledby="tab-reasoning" className="space-y-6">
      {/* Section 1: Symbolic Q&A Console */}
      <section
        aria-labelledby="qa-console-heading"
        className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900/70"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h1
              id="qa-console-heading"
              className="text-xl font-semibold tracking-tight text-slate-950 text-balance dark:text-white"
            >
              General Symbolic Reasoning &amp; Q&amp;A Console
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Multi-hop Horn-clause deduction, Boolean entailment (هَلْ), morphological role
              queries (فَاعِل / مَفْعُول), and self-verified Arabic answer synthesis with zero LLM
              calls.
            </p>
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Active corpus:{' '}
            <span className="font-medium text-slate-700 dark:text-slate-200">{corpusLabel}</span>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="mt-5">
          <label
            htmlFor="arabic-question-input"
            className="block text-xs font-medium text-slate-700 dark:text-slate-300"
          >
            Arabic Logical Query (Wh-question · Boolean هَلْ · Spatial أَيْنَ · فَاعِل / مَفْعُول role)
          </label>
          <div className="mt-2 flex flex-col gap-3 sm:flex-row sm:items-stretch">
            <input
              id="arabic-question-input"
              type="text"
              dir="rtl"
              lang="ar"
              value={question}
              onChange={(e) => onQuestionChange(e.target.value)}
              placeholder="مثال: هَلْ عَلِمَ الطَّالِبُ الدَّرْسَ؟"
              className="flex-1 rounded-lg border border-slate-300 bg-slate-50 px-4 py-3 font-arabic text-2xl leading-relaxed text-slate-950 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-50 dark:placeholder:text-slate-500 dark:focus:border-blue-400 dark:focus:bg-slate-950"
            />
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-blue-700 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 dark:bg-blue-500 dark:text-slate-950 dark:hover:bg-blue-400 dark:focus-visible:ring-offset-slate-900"
            >
              <Play className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Deduce Answer</span>
            </button>
          </div>
        </form>

        {/* 1-Click Preset Questions */}
        <div className="mt-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Preset general reasoning queries
          </div>
          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {PRESET_QUESTIONS.map((pq) => {
              const isSelected = question.trim() === pq.arabic;
              return (
                <button
                  key={pq.id}
                  type="button"
                  onClick={() => {
                    onQuestionChange(pq.arabic);
                    onRunQA(pq.arabic);
                  }}
                  className={`flex flex-col items-start justify-between gap-1 rounded-lg border px-3.5 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                    isSelected
                      ? 'border-blue-600 bg-blue-50/70 text-slate-950 dark:border-blue-400 dark:bg-blue-950/40 dark:text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-800 hover:border-slate-300 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:border-slate-600 dark:hover:bg-slate-800'
                  }`}
                >
                  <span
                    dir="rtl"
                    lang="ar"
                    className="w-full text-right font-arabic text-xl leading-normal"
                  >
                    {pq.arabic}
                  </span>
                  <span className="max-w-full truncate text-xs text-slate-500 whitespace-nowrap dark:text-slate-400">
                    {pq.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Deduction Output Panel */}
      {qaResult && (
        <section
          aria-labelledby="deduction-output-heading"
          className="space-y-6"
        >
          {qaResult.reasoning.status === 'UNKNOWN' && (
            <div
              role="status"
              data-testid="qa-unknown-banner"
              className="rounded-xl border border-amber-300 bg-amber-50 p-5 sm:p-6 dark:border-amber-800/80 dark:bg-amber-950/35"
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-start gap-3">
                  <HelpCircle
                    className="mt-0.5 h-5 w-5 shrink-0 text-amber-700 dark:text-amber-400"
                    aria-hidden="true"
                  />
                  <div>
                    <h2
                      id="deduction-output-heading"
                      className="text-base font-semibold text-amber-950 dark:text-amber-200"
                    >
                      {qaResult.reasoning.message}
                    </h2>
                    <p className="mt-1 text-sm text-amber-900 dark:text-amber-300">
                      Closed-world verification policy: the engine refuses to guess when no
                      matching verified fact or Horn-clause entailment exists in memory. Commit a
                      matching verified sentence or seed sample facts below.
                    </p>
                  </div>
                </div>
                <span className="font-mono text-xs tabular-nums text-amber-800 dark:text-amber-300">
                  {qaResult.executionMs.toFixed(2)} ms
                </span>
              </div>
            </div>
          )}

          {qaResult.reasoning.status === 'INVALID_QUERY' && (
            <div
              role="alert"
              data-testid="qa-invalid-banner"
              className="rounded-xl border border-red-300 bg-red-50 p-5 sm:p-6 dark:border-red-900/80 dark:bg-red-950/35"
            >
              <div className="flex items-start gap-3">
                <AlertCircle
                  className="mt-0.5 h-5 w-5 shrink-0 text-red-700 dark:text-red-400"
                  aria-hidden="true"
                />
                <div>
                  <h2
                    id="deduction-output-heading"
                    className="text-base font-semibold text-red-900 dark:text-red-200"
                  >
                    Question Parse Halted
                  </h2>
                  <p className="mt-1 text-sm text-red-800 dark:text-red-300">
                    {qaResult.reasoning.message}
                  </p>
                </div>
              </div>
            </div>
          )}

          {qaResult.reasoning.status === 'DEDUCED' &&
            qaResult.answers.map((item, idx) => (
              <div
                key={`${item.deduction.fact.id}-${idx}`}
                className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/70"
              >
                {/* Synthesized Arabic Answer Header */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
                  <div className="flex items-center gap-2.5">
                    <ShieldCheck
                      className="h-5 w-5 shrink-0 text-emerald-700 dark:text-emerald-400"
                      aria-hidden="true"
                    />
                    <div>
                      <h2
                        id={idx === 0 ? 'deduction-output-heading' : undefined}
                        className="text-base font-semibold text-slate-900 dark:text-slate-100"
                      >
                        Deduced &amp; Self-Verified Arabic Answer
                        {qaResult.answers.length > 1 ? ` (#${idx + 1})` : ''}
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {item.deduction.derivedFrom
                          ? `Inferred via Horn Rule ${item.deduction.derivedFrom.ruleId} (hop ${item.deduction.derivedFrom.depth}) · `
                          : 'Direct verified fact · '}
                        Re-verified through verifier.ts ({item.selfVerification.winner?.order} ·
                        cost {item.selfVerification.winner?.cost}).
                      </p>
                    </div>
                  </div>

                  <div className="font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300">
                    {item.deduction.derivedFrom
                      ? `${item.deduction.derivedFrom.parentFactIds.join(' ∧ ')} → ${item.deduction.derivedFrom.ruleId}`
                      : `Source ${item.deduction.fact.id}`}{' '}
                    · {qaResult.executionMs.toFixed(2)} ms
                  </div>
                </div>

                {/* Primary Answer Banner + Direct Deduced Entity */}
                <div className="grid grid-cols-1 divide-y divide-slate-200 border-b border-slate-200 md:grid-cols-12 md:divide-x md:divide-y-0 dark:divide-slate-800 dark:border-slate-800">
                  <div className="px-5 py-5 md:col-span-7">
                    <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      Synthesized Arabic Answer (Self-Verified)
                    </div>
                    <div
                      dir="rtl"
                      lang="ar"
                      data-testid="qa-synthesized-answer"
                      className="mt-2 font-arabic text-4xl leading-relaxed font-bold text-slate-950 dark:text-white"
                    >
                      {item.displayAnswer}
                    </div>
                  </div>

                  <div className="px-5 py-5 md:col-span-5">
                    <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      {item.deduction.deducedRole === 'entailment'
                        ? 'Entailment Verdict (Boolean)'
                        : item.deduction.deducedRole === 'location'
                          ? 'Direct Deduced Location (المكان · IN)'
                          : item.deduction.deducedRole === 'subject'
                            ? 'Direct Deduced Answer (Subject / الفاعل)'
                            : 'Direct Deduced Answer (Object / المفعول به)'}
                    </div>
                    <div className="mt-2 flex items-baseline justify-between gap-3">
                      <span
                        dir="rtl"
                        lang="ar"
                        data-testid="qa-deduced-entity"
                        className="font-arabic text-4xl leading-relaxed font-bold text-emerald-700 dark:text-emerald-400"
                      >
                        {item.deduction.deducedEntity}
                      </span>
                      <span className="font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                        {item.deduction.deducedRole === 'entailment' ? 'ENTAILED' : 'VERIFIED'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Deterministic Fluency Linearizer (Zero-LLM NLG + Focus Mode Toggle) */}
                <FluentNlgPanel
                  nlgByMode={linearizeAllModes(item, corpus)}
                  focusMode={focusMode}
                  onFocusModeChange={setFocusMode}
                />

                {/* Morphological Role Deduction (فَاعِل / مَفْعُول) */}
                {(item.deduction.agentRole || item.deduction.patientRole) && (
                <div className="grid grid-cols-1 divide-y divide-slate-200 border-b border-slate-200 sm:grid-cols-2 sm:divide-x sm:divide-y-0 dark:divide-slate-800 dark:border-slate-800">
                  {item.deduction.agentRole && (
                    <div className="px-5 py-4" data-testid="qa-agent-role">
                      <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span>Derived Agent Role (فَاعِل)</span>
                        <span className="font-mono">
                          {item.deduction.agentRole.root} × {item.deduction.agentRole.pattern}
                        </span>
                      </div>
                      <div className="mt-2 flex items-baseline gap-3">
                        <span
                          dir="rtl"
                          lang="ar"
                          className="font-arabic text-2xl font-bold text-slate-900 dark:text-slate-50"
                        >
                          {item.deduction.agentRole.derivedWord}
                        </span>
                        <span className="text-xs text-slate-500 dark:text-slate-400">→</span>
                        <span
                          dir="rtl"
                          lang="ar"
                          className="font-arabic text-2xl text-slate-800 dark:text-slate-200"
                        >
                          {item.deduction.agentRole.entitySurface}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        {item.deduction.agentRole.meaning}
                      </p>
                    </div>
                  )}

                  {item.deduction.patientRole && (
                    <div className="px-5 py-4" data-testid="qa-patient-role">
                      <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span>Derived Patient Role (مَفْعُول)</span>
                        <span className="font-mono">
                          {item.deduction.patientRole.root} × {item.deduction.patientRole.pattern}
                        </span>
                      </div>
                      <div className="mt-2 flex items-baseline gap-3">
                        <span
                          dir="rtl"
                          lang="ar"
                          className="font-arabic text-2xl font-bold text-slate-900 dark:text-slate-50"
                        >
                          {item.deduction.patientRole.derivedWord}
                        </span>
                        <span className="text-xs text-slate-500 dark:text-slate-400">→</span>
                        <span
                          dir="rtl"
                          lang="ar"
                          className="font-arabic text-2xl text-slate-800 dark:text-slate-200"
                        >
                          {item.deduction.patientRole.entitySurface}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        {item.deduction.patientRole.meaning}
                      </p>
                    </div>
                  )}
                </div>
                )}

                {/* Cryptographic Proof Chain */}
                <div className="space-y-4 p-5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
                    <Link2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Deduction Proof Certificate &amp; Cryptographic Chain</span>
                  </div>

                  <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
                      <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span>Parent Fact SHA-256 ({item.deduction.fact.id})</span>
                        <button
                          type="button"
                          onClick={() =>
                            handleCopy(
                              item.deductionCertificate.parentFactHashes[0],
                              `parent-${idx}`
                            )
                          }
                          className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-950 dark:text-slate-300 dark:hover:text-white"
                        >
                          {copiedId === `parent-${idx}` ? (
                            <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          <span>{copiedId === `parent-${idx}` ? 'Copied' : 'Copy'}</span>
                        </button>
                      </div>
                      <div className="mt-1.5 break-all font-mono text-xs text-slate-800 dark:text-slate-300">
                        {item.deductionCertificate.parentFactHashes[0]}
                      </div>
                    </div>

                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
                      <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span>New Deduction SHA-256 Digest</span>
                        <button
                          type="button"
                          onClick={() =>
                            handleCopy(item.deductionCertificate.deductionHash, `ded-${idx}`)
                          }
                          className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-950 dark:text-slate-300 dark:hover:text-white"
                        >
                          {copiedId === `ded-${idx}` ? (
                            <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          <span>{copiedId === `ded-${idx}` ? 'Copied' : 'Copy'}</span>
                        </button>
                      </div>
                      <div
                        data-testid="qa-deduction-hash"
                        className="mt-1.5 break-all font-mono text-xs text-emerald-800 dark:text-emerald-300"
                      >
                        {item.deductionCertificate.deductionHash}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            ))}

          {/* Step-by-Step Horn-Clause Logic Trace */}
          {qaResult.trace.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/70">
              <div className="border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Step-by-Step Horn-Clause Logic Trace
                </h3>
              </div>
              <ol className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {qaResult.trace.map((step) => (
                  <li
                    key={`${step.step}-${step.rule}`}
                    className="flex items-start gap-3 px-5 py-3 text-xs"
                  >
                    {step.passed ? (
                      <CheckCircle2
                        className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                        aria-hidden="true"
                      />
                    ) : (
                      <XCircle
                        className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400"
                        aria-hidden="true"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                        {step.step}. {step.rule}
                      </span>
                      <p className="mt-0.5 leading-relaxed text-slate-600 dark:text-slate-400">
                        {step.detail}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </section>
      )}

      {/* Section 2: Collapsible Dynamic Horn Rules (Compiler & JSON) */}
      <DynamicHornRulesSection
        corpus={corpus}
        rules={rules}
        onCompileArabicRule={onCompileArabicRule}
        onCompileVisualRule={onCompileVisualRule}
        onImportJsonRules={onImportJsonRules}
        onToggleRule={onToggleRule}
        onRemoveRule={onRemoveRule}
      />

      {/* Section 2B: Zero-LLM Inductive Rule Generalizer (Pattern Miner) */}
      <InductiveMinerPanel
        facts={facts}
        rules={rules}
        corpus={corpus}
        onAcceptDiscoveredRule={onAcceptDiscoveredRule}
        onSeedMiningEvidence={onSeedMiningEvidence}
      />

      {/* Section 3: General Horn-Clause Inference Closure */}
      <HornInferencePanel rules={rules} closure={closure} />

      {/* Section 3: Verified Knowledge Base (Fact Store) */}
      <section
        aria-labelledby="fact-store-heading"
        className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/70"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <Database
              className="h-4 w-4 shrink-0 text-slate-600 dark:text-slate-400"
              aria-hidden="true"
            />
            <div>
              <h2
                id="fact-store-heading"
                className="text-base font-semibold text-slate-900 dark:text-slate-100"
              >
                Verified Knowledge Base ({facts.length})
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Only sentences sealed with a valid SHA-256 proof enter memory. HALTed parses are
                strictly rejected.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {facts.length === 0 && (
              <button
                type="button"
                onClick={onSeedVerifiedFacts}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700 whitespace-nowrap shrink-0 dark:bg-blue-500 dark:text-slate-950 dark:hover:bg-blue-400"
              >
                <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Verify &amp; Commit Sample Facts</span>
              </button>
            )}
            {facts.length > 0 && (
              <button
                type="button"
                onClick={onClearMemory}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-red-700 whitespace-nowrap shrink-0 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-red-400"
              >
                <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Clear Memory</span>
              </button>
            )}
          </div>
        </div>

        {facts.length === 0 ? (
          <div className="px-5 py-10 text-center">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              No verified facts committed to memory yet.
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Commit a verified sentence from the Sentence Verifier tab (or click &ldquo;Verify
              &amp; Commit Sample Facts&rdquo; above to run sample clauses through the verifier and
              seal them into memory).
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm" data-testid="fact-store-table">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                  <th className="px-5 py-2.5">ID</th>
                  <th className="px-4 py-2.5">Relation / Root</th>
                  <th className="px-4 py-2.5">Head / Op</th>
                  <th className="px-4 py-2.5">Subject (Nom)</th>
                  <th className="px-4 py-2.5">Object / Pred / Loc</th>
                  <th className="px-4 py-2.5">Order</th>
                  <th className="px-5 py-2.5">SHA-256 Proof Hash</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {facts.map((fact) => (
                  <tr
                    key={fact.proofHash}
                    className="transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/40"
                  >
                    <td className="px-5 py-3 font-mono text-xs font-semibold tabular-nums text-slate-700 dark:text-slate-300">
                      {fact.id}
                      {fact.polarity === 'NEGATIVE' && (
                        <span className="ml-1.5 font-mono text-[10px] font-bold text-red-700 dark:text-red-400">
                          NOT
                        </span>
                      )}
                    </td>
                    <td
                      dir={fact.verbRoot === 'IS_A' || fact.verbRoot === 'IN' ? 'ltr' : 'rtl'}
                      lang={fact.verbRoot === 'IS_A' || fact.verbRoot === 'IN' ? 'en' : 'ar'}
                      className={
                        fact.verbRoot === 'IS_A' || fact.verbRoot === 'IN'
                          ? 'px-4 py-3 font-mono text-xs font-semibold text-blue-700 dark:text-blue-400'
                          : 'px-4 py-3 font-arabic text-lg text-slate-800 dark:text-slate-200'
                      }
                    >
                      {fact.verbRoot}
                    </td>
                    <td
                      dir="rtl"
                      lang="ar"
                      className="px-4 py-3 font-arabic text-xl text-slate-950 dark:text-white"
                    >
                      {fact.polarity === 'NEGATIVE' ? `لَمْ ${fact.verbSurface}` : fact.verbSurface}
                    </td>
                    <td
                      dir="rtl"
                      lang="ar"
                      className="px-4 py-3 font-arabic text-xl text-slate-950 dark:text-white"
                    >
                      {fact.subject}
                    </td>
                    <td
                      dir="rtl"
                      lang="ar"
                      className="px-4 py-3 font-arabic text-xl text-slate-950 dark:text-white"
                    >
                      {fact.object}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                      {fact.order}
                    </td>
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-2">
                        <code
                          title={fact.proofHash}
                          className="font-mono text-xs text-slate-600 dark:text-slate-400"
                        >
                          {fact.proofHash.slice(0, 16)}…
                        </code>
                        <button
                          type="button"
                          onClick={() => handleCopy(fact.proofHash, fact.id)}
                          aria-label={`Copy SHA-256 proof hash for ${fact.id}`}
                          className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-0.5 text-xs text-slate-600 hover:bg-slate-100 hover:text-slate-950 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
                        >
                          {copiedId === fact.id ? (
                            <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          <span>{copiedId === fact.id ? 'Copied' : 'Copy'}</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
