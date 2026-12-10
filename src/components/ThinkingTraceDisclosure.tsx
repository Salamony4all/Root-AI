import { useState } from 'react';
import {
  Check,
  ChevronRight,
  Copy,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { ArabicCoreThinkingTrace } from '../engine/thinkingTrace';
import { PhraseNode } from '../engine/phraseParser';
import { TreeOfWordsView } from './TreeOfWordsView';
import { HypothesisBoard } from './HypothesisBoard';
import { resolveTextDirection } from './AbductiveHypothesesCard';

interface ThinkingTraceDisclosureProps {
  trace: ArabicCoreThinkingTrace;
}

function PhraseTreeItem({ node, depth = 0 }: { node: PhraseNode; depth?: number }) {
  return (
    <div className={depth > 0 ? 'mt-1 ml-3 border-l border-slate-200 pl-2.5 dark:border-slate-700' : ''}>
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs">
        <span className="font-mono text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
          {node.kind}
        </span>
        <span dir="rtl" lang="ar" className="font-arabic text-sm text-slate-900 dark:text-slate-100">
          {node.surface}
        </span>
        <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
          {node.case} · {node.number} · {node.gender} · {node.definite ? 'Def' : 'Indef'}
        </span>
      </div>
      {node.children && node.children.length > 0 && (
        <div className="mt-0.5">
          {node.children.map((child, idx) => (
            <PhraseTreeItem key={`${child.kind}-${child.startIdx}-${idx}`} node={child} depth={depth + 1} />
          ))}
        </div>
      )}
    </div>
  );
}

export function ThinkingTraceDisclosure({ trace }: ThinkingTraceDisclosureProps) {
  const [expanded, setExpanded] = useState(false);
  const [copiedHash, setCopiedHash] = useState(false);

  const handleCopyHash = () => {
    if (!trace.step5ActionAndSeal.outputHash) return;
    void navigator.clipboard?.writeText(trace.step5ActionAndSeal.outputHash).catch(() => {});
    setCopiedHash(true);
    window.setTimeout(() => setCopiedHash(false), 1600);
  };

  const ontologyJumps = trace.ontologyJumps ?? [];

  return (
    <div className="mb-2">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
        className="group inline-flex max-w-full items-center gap-1.5 rounded-lg border border-slate-200/90 bg-slate-50/90 px-3 py-1 text-left text-xs text-slate-600 transition-colors hover:border-slate-300 hover:bg-slate-100/80 hover:text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:border-slate-800 dark:bg-slate-900/80 dark:text-slate-400 dark:hover:border-slate-700 dark:hover:text-slate-200"
      >
        <ChevronRight
          className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform duration-150 ${
            expanded ? 'rotate-90' : ''
          }`}
        />
        <span className="truncate font-medium">Thought via Arabic Roots</span>
        <span className="text-slate-300 dark:text-slate-700">·</span>
        <span className="shrink-0 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
          {trace.durationMs.toFixed(2)} ms
        </span>
        <span className="text-slate-300 dark:text-slate-700">·</span>
        {trace.halted ? (
          <span className="inline-flex shrink-0 items-center gap-1 font-mono text-[11px] font-medium text-rose-600 dark:text-rose-400">
            <ShieldAlert className="h-3 w-3" />
            HALT ✕
          </span>
        ) : (
          <span className="inline-flex shrink-0 items-center gap-1 font-mono text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
            <ShieldCheck className="h-3 w-3" />
            SHA-256 ✓
          </span>
        )}
      </button>

      {expanded && (
        <div className="mt-2 rounded-xl border border-slate-200 bg-slate-50/75 p-3.5 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-300">
          <ol className="space-y-3">
            {/* Stage 1: Bidirectional FST Unzip */}
            <li className="border-b border-slate-200/70 pb-2.5 dark:border-slate-800/80">
              <div className="mb-1 flex items-center justify-between gap-2">
                <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  1. Bidirectional FST Unzip
                </span>
                <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500">
                  {trace.step1IngressIR.language} → Arabic IR
                </span>
              </div>

              <div className="mb-2 flex flex-wrap items-baseline gap-x-2 gap-y-1">
                <span className="text-slate-500 dark:text-slate-400">
                  {trace.step1IngressIR.rawInput}
                </span>
                {trace.step1IngressIR.resolvedInput &&
                  trace.step1IngressIR.resolvedInput !== trace.step1IngressIR.rawInput && (
                    <>
                      <span className="text-slate-400">→</span>
                      <span className="text-slate-700 dark:text-slate-200">
                        {trace.step1IngressIR.resolvedInput}
                      </span>
                    </>
                  )}
                <span className="text-slate-400">→</span>
                <span
                  dir={resolveTextDirection(trace.step1IngressIR.arabicIR)}
                  lang={resolveTextDirection(trace.step1IngressIR.arabicIR) === 'rtl' ? 'ar' : undefined}
                  className={
                    resolveTextDirection(trace.step1IngressIR.arabicIR) === 'rtl'
                      ? 'font-arabic text-base font-medium text-slate-900 dark:text-slate-50'
                      : 'font-mono text-[11px] font-medium text-slate-900 dark:text-slate-100'
                  }
                >
                  {trace.step1IngressIR.arabicIR}
                </span>
              </div>

              {trace.dialectNormalization?.wasNormalized && (
                <div className="mb-2 rounded-lg border border-sky-200 bg-sky-50/70 px-2.5 py-2 font-mono text-[11px] text-sky-950 dark:border-sky-900/70 dark:bg-sky-950/30 dark:text-sky-200">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[10px] font-semibold uppercase tracking-wide">
                      Dialect Normalization · {trace.dialectNormalization.dialectLabel}
                    </span>
                    <span dir="rtl" lang="ar" className="font-arabic text-xs">
                      {trace.dialectNormalization.dialectArabicLabel} → الفصحى
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px]">
                    {trace.dialectNormalization.rewrites.slice(0, 5).map((rw, idx) => (
                      <span
                        key={`${rw.original}-${idx}`}
                        className="rounded border border-sky-200/80 bg-white/80 px-1.5 py-0.5 dark:border-sky-800/70 dark:bg-slate-900/60"
                      >
                        {rw.original} → {rw.normalized}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {trace.unvoweledBeam && (
                <div
                  className={`mb-2 rounded-lg border px-2.5 py-2 font-mono text-[11px] ${
                    trace.unvoweledBeam.status === 'DISAMBIGUATED'
                      ? 'border-emerald-200 bg-emerald-50/60 text-emerald-900 dark:border-emerald-900/70 dark:bg-emerald-950/30 dark:text-emerald-200'
                      : 'border-amber-200 bg-amber-50/70 text-amber-900 dark:border-amber-900/70 dark:bg-amber-950/30 dark:text-amber-200'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold uppercase tracking-wide text-[10px]">
                      Tropical Ambiguity Beam · {trace.unvoweledBeam.status}
                    </span>
                    <span className="tabular-nums">
                      Pruned {trace.unvoweledBeam.prunedAmbiguityCount} ambiguous reading
                      {trace.unvoweledBeam.prunedAmbiguityCount === 1 ? '' : 's'} ·{' '}
                      {trace.unvoweledBeam.latencyMs.toFixed(2)} ms
                    </span>
                  </div>
                  {trace.unvoweledBeam.restoredVocalization && (
                    <div className="mt-1 flex flex-wrap items-baseline gap-2">
                      <span className="text-[10px] opacity-80">Restored Vocalization:</span>
                      <span dir="rtl" lang="ar" className="font-arabic text-base font-semibold">
                        {trace.unvoweledBeam.restoredVocalization}
                      </span>
                    </div>
                  )}
                  {trace.unvoweledBeam.tiedReadings && trace.unvoweledBeam.tiedReadings.length > 1 && (
                                      <HypothesisBoard
                                        readings={trace.unvoweledBeam.tiedReadings}
                                        caption="Tied readings (hypotheses)"
                                      />
                                    )}
                </div>
              )}

              {trace.step2CliticsAndUnzip.length === 0 ? (
                <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  Deterministic tool root dispatch (shared FST table).
                </p>
              ) : (
                <div className="space-y-1.5">
                  {trace.step2CliticsAndUnzip.map((tok, i) => (
                    <div
                      key={`${tok.surface}-${i}`}
                      className="rounded-lg border border-slate-200/70 bg-white/80 px-2.5 py-1.5 dark:border-slate-800 dark:bg-slate-950/60"
                    >
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                        <div className="flex flex-wrap items-baseline gap-2">
                          <span
                            dir="rtl"
                            lang="ar"
                            className="font-arabic text-base font-medium text-slate-900 dark:text-slate-100"
                          >
                            {tok.surface}
                          </span>
                          <span className="font-mono text-[11px] text-emerald-700 dark:text-emerald-400">
                            ({tok.root} × {tok.verbForm ? `Form ${tok.verbForm} · ` : ''}
                            {tok.pattern})
                          </span>
                        </div>
                        <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {tok.pos} · {tok.case}
                          {tok.number ? ` · ${tok.number}` : ''}
                        </span>
                      </div>
                      {(tok.proclitics.length > 0 || tok.enclitic) && (
                        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {tok.proclitics.length > 0 && (
                            <span>Proclitics: {tok.proclitics.join(', ')}</span>
                          )}
                          {tok.enclitic && <span>Enclitic: {tok.enclitic}</span>}
                        </div>
                      )}
                      {tok.phonologyRules.length > 0 && (
                        <div className="mt-1 font-mono text-[11px] text-amber-700 dark:text-amber-400">
                          Iʿlāl / Phonology: {tok.phonologyRules.join(' · ')}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </li>

            {/* Stage 2: Root Bitmask & Tree of Words */}
            <li className="border-b border-slate-200/70 pb-2.5 dark:border-slate-800/80">
              <div className="mb-1 flex items-center justify-between gap-2">
                <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  2. Root Bitmask &amp; Tree of Words
                </span>
                {trace.treeOfWords && (
                  <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500">
                    10-bit Matrix + Tropical Argmin
                  </span>
                )}
              </div>
              {trace.treeOfWords ? (
                <TreeOfWordsView result={trace.treeOfWords} />
              ) : (
                <div className="space-y-1">
                  {trace.step4RootExpansionAndDeduction.morphologicalRoles.map((role, idx) => (
                    <div
                      key={`role-${idx}`}
                      className="font-mono text-[11px] text-slate-700 dark:text-slate-300"
                    >
                      {role}
                    </div>
                  ))}
                </div>
              )}
            </li>

            {/* Stage 3: Ontology Horizontal Jump */}
            <li className="border-b border-slate-200/70 pb-2.5 dark:border-slate-800/80">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  3. Ontology Horizontal Jump
                </span>
                <span className="font-mono text-[11px] tabular-nums text-slate-400 dark:text-slate-500">
                  {ontologyJumps.length} bridge{ontologyJumps.length === 1 ? '' : 's'}
                </span>
              </div>

              {ontologyJumps.length > 0 ? (
                <div className="space-y-1.5">
                  {ontologyJumps.map((jump, idx) => (
                    <div
                      key={`${jump.kind}-${jump.id}-${idx}`}
                      className={`flex flex-wrap items-center gap-2 rounded-lg border px-2.5 py-1.5 font-mono text-[11px] ${
                        jump.kind === 'OPPOSES' && jump.halted
                          ? 'border-rose-300 bg-rose-50/80 text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300'
                          : jump.kind === 'ENTAILS'
                            ? 'border-blue-200/80 bg-blue-50/60 text-blue-900 dark:border-blue-900/70 dark:bg-blue-950/30 dark:text-blue-200'
                            : jump.kind === 'IS_A_SUBSUMPTION'
                              ? 'border-emerald-200/80 bg-emerald-50/50 text-emerald-900 dark:border-emerald-900/70 dark:bg-emerald-950/25 dark:text-emerald-200'
                              : 'border-slate-200/80 bg-white/80 text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400'
                      }`}
                    >
                      <span className="shrink-0 rounded bg-black/5 px-1.5 py-0.5 text-[10px] font-semibold dark:bg-white/10">
                        {jump.kind === 'IS_A_SUBSUMPTION'
                          ? 'IS_A ⊑'
                          : jump.kind === 'ENTAILS'
                            ? `ENTAILS · ${jump.id}`
                            : jump.halted
                              ? `OPPOSES HALT · ${jump.id}`
                              : `OPPOSES GUARD · ${jump.id}`}
                      </span>
                      <span
                        dir={jump.kind === 'IS_A_SUBSUMPTION' ? 'rtl' : 'ltr'}
                        lang={jump.kind === 'IS_A_SUBSUMPTION' ? 'ar' : undefined}
                        className={
                          jump.kind === 'IS_A_SUBSUMPTION'
                            ? 'font-arabic text-sm font-medium'
                            : 'font-mono text-[11px]'
                        }
                      >
                        {jump.label}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  No nominal subsumption or cross-root ontology jump triggered on this turn.
                </p>
              )}

              {trace.step4RootExpansionAndDeduction.datalogSteps.length > 0 && (
                <div className="mt-2 space-y-1">
                  {trace.step4RootExpansionAndDeduction.datalogSteps.map((step, idx) => (
                    <div
                      key={`dl-${idx}`}
                      className="font-mono text-[11px] text-emerald-700 dark:text-emerald-400"
                    >
                      ↳ {step}
                    </div>
                  ))}
                </div>
              )}
            </li>

            {/* Stage 4: Tropical Semiring & Verification */}
            <li className="border-b border-slate-200/70 pb-2.5 dark:border-slate-800/80">
              <div className="mb-1 flex items-center justify-between gap-2">
                <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  4. Tropical Semiring &amp; Verification
                </span>
                {typeof trace.step3SyntacticGuard.tropicalCost === 'number' && (
                  <span className="font-mono text-[11px] tabular-nums text-emerald-700 dark:text-emerald-400">
                    Tropical cost = {trace.step3SyntacticGuard.tropicalCost}
                  </span>
                )}
              </div>
              <p
                dir={resolveTextDirection(trace.step3SyntacticGuard.summary)}
                className={
                  trace.step3SyntacticGuard.status === 'HALT'
                    ? 'font-medium text-rose-700 dark:text-rose-400'
                    : 'text-slate-700 dark:text-slate-300'
                }
              >
                {trace.step3SyntacticGuard.summary}
              </p>
              {trace.step3SyntacticGuard.violations.length > 0 && (
                <ul className="mt-1 space-y-0.5 text-rose-600 dark:text-rose-400">
                  {trace.step3SyntacticGuard.violations.map((v, idx) => (
                    <li
                      key={idx}
                      dir={resolveTextDirection(v)}
                      className="font-mono text-[11px]"
                    >
                      • {v}
                    </li>
                  ))}
                </ul>
              )}

              {trace.seedSynthesis && (
                <div className="mt-2 rounded-lg border border-emerald-200/80 bg-emerald-50/60 p-2.5 font-mono text-[11px] text-emerald-950 dark:border-emerald-900/70 dark:bg-emerald-950/30 dark:text-emerald-200">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[10px] font-semibold uppercase tracking-wide">
                      Seed-to-Speech Engine · {trace.seedSynthesis.taskKind}
                    </span>
                    <span className="rounded bg-emerald-600/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800 dark:text-emerald-300">
                      Zero Hardcoded Sentences ✓
                    </span>
                  </div>

                  {trace.seedSynthesis.expandedRoots.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1.5 text-[10px]">
                      {trace.seedSynthesis.expandedRoots.slice(0, 5).map((r) => (
                        <span
                          key={r.root}
                          className="rounded border border-emerald-200/80 bg-white/80 px-1.5 py-0.5 dark:border-emerald-800/70 dark:bg-slate-900/60"
                        >
                          ({r.root}) [F{r.form}] →{' '}
                          <span dir="rtl" lang="ar" className="font-arabic text-xs">
                            {r.derivedArabic.slice(0, 2).join(' · ')}
                          </span>
                        </span>
                      ))}
                    </div>
                  )}

                  {trace.seedSynthesis.selectedClauses.length > 0 && (
                    <div className="mt-2 space-y-1">
                      {trace.seedSynthesis.selectedClauses.map((cl) => (
                        <div
                          key={cl.id}
                          className="rounded border border-emerald-200/70 bg-white/75 px-2 py-1 text-[10px] dark:border-emerald-900/60 dark:bg-slate-950/50"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                              ✓ {cl.speechAct} (cost {cl.tropicalCost})
                            </span>
                            <span className="opacity-75">{cl.reason}</span>
                          </div>
                          <div dir="rtl" lang="ar" className="mt-0.5 font-arabic text-xs text-slate-900 dark:text-slate-100">
                            {cl.arabicText}
                          </div>
                        </div>
                      ))}
                      {trace.seedSynthesis.prunedClauses.map((cl) => (
                        <div
                          key={cl.id}
                          className="rounded border border-amber-200/70 bg-amber-50/50 px-2 py-1 text-[10px] text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/25 dark:text-amber-200"
                        >
                          ✕ PRUNED {cl.speechAct} · {cl.reason}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
              {trace.step3SyntacticGuard.phraseTree && (
                <div className="mt-2 rounded-lg border border-slate-200/70 bg-white/80 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
                  <PhraseTreeItem node={trace.step3SyntacticGuard.phraseTree} />
                </div>
              )}

              {trace.fluencyLoop && (
                <div className="mt-2 rounded-lg border border-indigo-200/80 bg-indigo-50/55 p-2.5 font-mono text-[11px] text-indigo-950 dark:border-indigo-900/70 dark:bg-indigo-950/30 dark:text-indigo-200">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[10px] font-semibold uppercase tracking-wide">
                      Fluency Self-Critique Loop · {trace.fluencyLoop.queryIntent}
                    </span>
                    <span className="rounded bg-indigo-600/15 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-indigo-800 dark:text-indigo-300">
                      {trace.fluencyLoop.initialScore} → {trace.fluencyLoop.finalScore}/100 ·{' '}
                      {trace.fluencyLoop.totalPasses} pass{trace.fluencyLoop.totalPasses === 1 ? '' : 'es'}{' '}
                      {trace.fluencyLoop.converged ? '✓' : ''}
                    </span>
                  </div>

                  <div className="mt-1.5 space-y-1">
                    {trace.fluencyLoop.passes.map((p) => (
                      <div
                        key={`flu-pass-${p.pass}`}
                        className="rounded border border-indigo-200/70 bg-white/80 px-2 py-1 text-[10px] dark:border-indigo-900/60 dark:bg-slate-950/50"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-indigo-800 dark:text-indigo-300">
                            Pass {p.pass} · {p.appliedTransform}
                          </span>
                          <span className="tabular-nums opacity-85">
                            {p.score}/100{p.delta > 0 ? ` (+${p.delta})` : ''}
                          </span>
                        </div>
                        <div className="mt-0.5 text-slate-600 dark:text-slate-300">
                          {p.rationale}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {trace.neuralTransformer && (
                <div className="mt-2 rounded-lg border border-violet-200/80 bg-violet-50/55 p-2.5 font-mono text-[11px] text-violet-950 dark:border-violet-900/70 dark:bg-violet-950/30 dark:text-violet-200">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[10px] font-semibold uppercase tracking-wide">
                      Root-Graph Neural Transformer ·{' '}
                      {trace.neuralTransformer.parameterCount.toLocaleString()} Float32 Weights
                    </span>
                    <span className="rounded bg-violet-600/15 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-violet-800 dark:text-violet-300">
                      {trace.neuralTransformer.trainedEpochs} epochs · PPL {trace.neuralTransformer.perplexity} ·{' '}
                      {trace.neuralTransformer.gatekeeperStatus}
                    </span>
                  </div>

                  {trace.neuralTransformer.topAttentionEdges.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1.5 text-[10px]">
                      {trace.neuralTransformer.topAttentionEdges.map((edge, idx) => (
                        <span
                          key={`attn-${idx}`}
                          className="rounded border border-violet-200/80 bg-white/80 px-1.5 py-0.5 dark:border-violet-800/70 dark:bg-slate-900/60"
                        >
                          {edge.fromToken} → {edge.toToken} [{edge.graphRelation}] ({edge.weight})
                        </span>
                      ))}
                    </div>
                  )}

                  {trace.neuralTransformer.candidateAudits.length > 0 && (
                    <div className="mt-1.5 space-y-1">
                      {trace.neuralTransformer.candidateAudits.map((cand) => (
                        <div
                          key={`cand-${cand.candidateIndex}`}
                          className="rounded border border-violet-200/70 bg-white/80 px-2 py-1 text-[10px] dark:border-violet-900/60 dark:bg-slate-950/50"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span
                              className={
                                cand.symbolicStatus === 'VERIFIED'
                                  ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                                  : 'font-semibold text-rose-700 dark:text-rose-400'
                              }
                            >
                              #{cand.candidateIndex} · {cand.symbolicStatus}
                            </span>
                            <span className="tabular-nums opacity-80">
                              PPL {cand.perplexity} · Fluency {cand.fluencyScore}/100
                            </span>
                          </div>
                          <div className="mt-0.5 truncate text-slate-600 dark:text-slate-300">
                            {cand.generatedText}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {trace.selfDevelopLoop && (
                <div className="mt-2 rounded-lg border border-teal-200/80 bg-teal-50/55 p-2.5 font-mono text-[11px] text-teal-950 dark:border-teal-900/70 dark:bg-teal-950/30 dark:text-teal-200">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[10px] font-semibold uppercase tracking-wide">
                      Autonomous Self-Development Loop ·{' '}
                      {trace.selfDevelopLoop.cyclesCompleted}/{trace.selfDevelopLoop.cyclesRequested} Cycles
                    </span>
                    <span className="rounded bg-teal-600/15 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-teal-800 dark:text-teal-300">
                      Loss {trace.selfDevelopLoop.initialLoss} → {trace.selfDevelopLoop.finalLoss} ·{' '}
                      +{trace.selfDevelopLoop.totalSelfPlayReinforced} reinforced
                    </span>
                  </div>

                  <div className="mt-1.5 space-y-1">
                    {trace.selfDevelopLoop.cycleHistory.map((cyc) => (
                      <div
                        key={`sdl-cyc-${cyc.cycle}`}
                        className="flex flex-wrap items-center justify-between gap-2 rounded border border-teal-200/70 bg-white/80 px-2 py-1 text-[10px] dark:border-teal-900/60 dark:bg-slate-950/50"
                      >
                        <span className="font-semibold text-teal-800 dark:text-teal-300">
                          Cycle {cyc.cycle} · loss {cyc.lossBefore} → {cyc.lossAfter} (PPL {cyc.perplexityAfter})
                        </span>
                        <span className="tabular-nums opacity-85">
                          fluency {cyc.meanFluencyBefore}→{cyc.meanFluencyAfter}/100 · +{cyc.reinforcedExamplesAdded} self-play
                          {cyc.newRulesMined > 0 ? ` · +${cyc.newRulesMined} rules` : ''}
                          {cyc.rolledBack ? ' · ROLLBACK' : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </li>

            {/* Stage 5: Action & Merkle Seal */}
            <li>
              <div className="mb-1 flex items-center justify-between gap-2">
                <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  5. Action &amp; Merkle Seal
                </span>
                <span className="font-mono text-[11px] font-medium text-slate-800 dark:text-slate-200">
                  {trace.step5ActionAndSeal.action}
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                <div className="min-w-0 truncate">
                  <span className="text-slate-400 dark:text-slate-500">SHA-256: </span>
                  <span className="tabular-nums text-slate-700 dark:text-slate-300">
                    {trace.step5ActionAndSeal.outputHash}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleCopyHash}
                  className="inline-flex shrink-0 items-center gap-1 rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] text-slate-600 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  {copiedHash ? (
                    <>
                      <Check className="h-3 w-3 text-emerald-600" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      Copy
                    </>
                  )}
                </button>
              </div>
              {trace.step5ActionAndSeal.parentHashes.length > 0 && (
                <div className="mt-1 font-mono text-[11px] text-slate-400 dark:text-slate-500">
                  Parents ({trace.step5ActionAndSeal.parentHashes.length}):{' '}
                  {trace.step5ActionAndSeal.parentHashes
                    .slice(0, 3)
                    .map((h) => h.slice(0, 12))
                    .join(', ')}
                  {trace.step5ActionAndSeal.parentHashes.length > 3
                    ? ` +${trace.step5ActionAndSeal.parentHashes.length - 3} more`
                    : ''}
                </div>
              )}
            </li>
          </ol>
        </div>
      )}
    </div>
  );
}
