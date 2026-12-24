import {
  ArrowRight,
  GitBranch,
  HelpCircle,
  Layers,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type { UniversalTheoryCardPayload } from '../engine/universalArabicTransferPlanner';

interface UniversalTheoryCardProps {
  payload: UniversalTheoryCardPayload;
  onRunPrompt?: (prompt: string) => void;
}

function LtrFormula({ text, className }: { text: string; className?: string }) {
  const parts = text.split(/([\u0600-\u06FF]+(?:-[\u0600-\u06FF]+)*)/g);
  return (
    <span dir="ltr" className={className}>
      {parts.map((part, idx) =>
        part && /[\u0600-\u06FF]/.test(part) ? (
          <bdi key={idx} dir="rtl" lang="ar" className="inline-block font-arabic">
            {part}
          </bdi>
        ) : (
          <span key={idx}>{part}</span>
        )
      )}
    </span>
  );
}

function deriveDynamicPlanPromptFromWitness(witness: string | undefined): string | null {
  if (!witness) return null;
  const arrowIdx = witness.indexOf('⇒');
  if (arrowIdx < 0) return null;
  const conclusionClause = witness.slice(arrowIdx + 1).trim();
  if (!conclusionClause) return null;
  return `كيف أحقق ${conclusionClause}؟`;
}

export function UniversalTheoryCard({ payload, onRunPrompt }: UniversalTheoryCardProps) {
  if (payload.kind === 'THEORY_INDUCTION') {
    const hasMeta = payload.rootMetaLaws.length > 0;
    const hasConcrete = payload.concreteLaws.length > 0;
    const hasFalsified = payload.falsifiedLaws.length > 0;
    const latentList = payload.latentHypotheses ?? [];
    const hasLatent = latentList.length > 0;
    const dynamicPlanPrompt = deriveDynamicPlanPromptFromWitness(
      payload.concreteLaws[payload.concreteLaws.length - 1]?.witnesses[0]
    );

    return (
      <div
        data-testid="universal-theory-card"
        data-card-kind="THEORY_INDUCTION"
        className="overflow-hidden rounded-2xl border border-slate-200/90 bg-slate-50/75 dark:border-slate-800 dark:bg-slate-900/60"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 px-4 py-2.5 dark:border-slate-800/80">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-sm font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              <Scale className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span>{payload.titleEn}</span>
            </div>
            <div dir="rtl" lang="ar" className="font-arabic text-xs text-slate-500 dark:text-slate-400">
              {payload.titleAr}
            </div>
          </div>
          <div className="flex items-center gap-3 font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-300">
            <span>
              {payload.observedEpisodes} ep · {payload.observedAtoms} atoms
            </span>
            <span className="font-semibold text-emerald-700 dark:text-emerald-400">
              Δ_MDL +{payload.totalMdlGainBits.toFixed(1)}b
            </span>
          </div>
        </div>

        <div className="space-y-3 p-3.5 text-xs">
          {hasMeta && (
            <div className="space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
                Second-Order Root-Polymorphic Meta-Laws (∀?R — Zero-Shot Generalization)
              </div>
              {payload.rootMetaLaws.map((m) => (
                <div
                  key={m.id}
                  className="rounded-xl border border-emerald-200/80 bg-white p-3 dark:border-emerald-900/60 dark:bg-slate-950/70"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                      {m.id} · roots: [{m.distinctRoots.join(', ')}]
                    </span>
                    <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                      support {m.supportCount} · 0 counterexamples · Δ_MDL +{m.mdlGainBits.toFixed(1)}b
                    </span>
                  </div>
                  <div
                    dir="rtl"
                    lang="ar"
                    className="mt-1.5 font-arabic text-sm font-medium text-slate-900 dark:text-slate-100"
                  >
                    {m.arabicNotation}
                  </div>
                  <div
                    dir="ltr"
                    className="mt-1 overflow-x-auto font-mono text-[11px] text-slate-600 dark:text-slate-300"
                  >
                    <LtrFormula text={m.formalNotation} />
                  </div>
                </div>
              ))}
            </div>
          )}

          {hasConcrete && (
            <div className="space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
                First-Order Causal & Refined Conjunctive Laws
              </div>
              {payload.concreteLaws.map((l) => {
                const isRefined = l.status === 'REFINED';
                return (
                  <div
                    key={l.id}
                    data-law-status={l.status}
                    className={`rounded-xl border p-3 ${
                      isRefined
                        ? 'border-sky-300/90 bg-sky-50/40 dark:border-sky-800/70 dark:bg-sky-950/30'
                        : 'border-slate-200/90 bg-white dark:border-slate-800 dark:bg-slate-950/70'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold ${
                          isRefined
                            ? 'text-sky-800 dark:text-sky-300'
                            : 'text-slate-800 dark:text-slate-200'
                        }`}
                      >
                        {isRefined && <ShieldCheck className="h-3.5 w-3.5 shrink-0" />}
                        <span>
                          {l.id}
                          {isRefined ? ' · REFINED CONJUNCTIVE LAW' : ''}
                        </span>
                      </span>
                      <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                        support {l.supportCount} · 0 counterexamples · Δ_MDL{' '}
                        {l.mdlGainBits >= 0 ? '+' : ''}
                        {l.mdlGainBits.toFixed(1)}b
                      </span>
                    </div>
                    <div
                      dir="rtl"
                      lang="ar"
                      className="mt-1.5 font-arabic text-sm font-medium text-slate-900 dark:text-slate-100"
                    >
                      {l.arabicNotation}
                    </div>
                    <div
                      dir="ltr"
                      className="mt-1 overflow-x-auto font-mono text-[11px] text-slate-600 dark:text-slate-300"
                    >
                      <LtrFormula text={l.formalNotation} />
                    </div>
                    {isRefined && l.resolvedCounterexample && (
                      <div className="mt-2 space-y-0.5 border-t border-sky-200/70 pt-2 text-[11px] text-sky-900/90 dark:border-sky-900/60 dark:text-sky-200/90">
                        <div dir="rtl" lang="ar" className="font-arabic">
                          المثال المضاد الذي عُولج بالشرط السياقي: {l.resolvedCounterexample}
                        </div>
                        {l.refinedFromNaiveLaw && (
                          <div dir="ltr" className="overflow-x-auto font-mono text-[10px] text-slate-500 dark:text-slate-400">
                            Refined from naive: <LtrFormula text={l.refinedFromNaiveLaw} />
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {hasLatent && (
            <div className="space-y-2" data-testid="latent-condition-section">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-400">
                <HelpCircle className="h-3.5 w-3.5" />
                Abduced Latent Condition (LATENT_CONDITION_NEEDED)
              </div>
              {latentList.map((lc) => (
                <div
                  key={lc.id}
                  className="rounded-xl border border-amber-300/80 bg-amber-50/60 p-3 text-amber-950 dark:border-amber-800/60 dark:bg-amber-950/35 dark:text-amber-100"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
                    <span className="font-semibold text-amber-800 dark:text-amber-300">
                      {lc.id}({lc.targetVarName})
                    </span>
                    <span className="text-[10px] uppercase text-amber-700 dark:text-amber-400">
                      Disjoint Entity Partition
                    </span>
                  </div>
                  <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    <div className="rounded-lg border border-emerald-200/80 bg-white/85 px-2.5 py-1.5 dark:border-emerald-900/50 dark:bg-slate-950/60">
                      <div className="font-mono text-[10px] uppercase text-emerald-700 dark:text-emerald-400">
                        S⁺ Positive Witnesses
                      </div>
                      <div dir="rtl" lang="ar" className="font-arabic text-xs font-medium text-slate-900 dark:text-slate-100">
                        {lc.positiveEntities.join(' ، ')}
                      </div>
                    </div>
                    <div className="rounded-lg border border-rose-200/80 bg-white/85 px-2.5 py-1.5 dark:border-rose-900/50 dark:bg-slate-950/60">
                      <div className="font-mono text-[10px] uppercase text-rose-700 dark:text-rose-400">
                        S⁻ Counterexamples
                      </div>
                      <div dir="rtl" lang="ar" className="font-arabic text-xs font-medium text-slate-900 dark:text-slate-100">
                        {lc.counterexampleEntities.join(' ، ')}
                      </div>
                    </div>
                  </div>
                  <div dir="rtl" lang="ar" className="mt-2 font-arabic text-xs leading-relaxed">
                    {lc.questionAr}
                  </div>
                </div>
              ))}
            </div>
          )}

          {hasFalsified && (
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-rose-700 dark:text-rose-400">
                <ShieldAlert className="h-3.5 w-3.5" />
                Falsified by Counterexample (Rejected)
              </div>
              {payload.falsifiedLaws.map((f) => (
                <div
                  key={f.id}
                  className="rounded-xl border border-rose-200 bg-rose-50/70 p-2.5 text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200"
                >
                  <div dir="ltr" className="overflow-x-auto font-mono text-[11px]">
                    <LtrFormula text={f.formalNotation} />
                  </div>
                  {f.falsifiedBy && (
                    <div dir="rtl" lang="ar" className="mt-1 font-arabic text-xs">
                      المثال المضاد: {f.falsifiedBy}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {onRunPrompt && (hasMeta || hasConcrete) && (
            <div className="flex flex-wrap items-center gap-2 border-t border-slate-200/70 pt-2.5 dark:border-slate-800/70">
              {hasMeta && (
                <button
                  type="button"
                  onClick={() => onRunPrompt('ماذا لو نظّف العامل الغرفة؟')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/70 px-2.5 py-1 text-[11px] font-medium text-emerald-900 transition-colors hover:bg-emerald-100/80 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200"
                >
                  <Sparkles className="h-3 w-3 shrink-0" />
                  <span dir="rtl" lang="ar" className="font-arabic text-xs">
                    اختبر جذراً جديداً: ماذا لو نظّف العامل الغرفة؟
                  </span>
                </button>
              )}
              {hasConcrete && dynamicPlanPrompt && (
                <button
                  type="button"
                  onClick={() => onRunPrompt(dynamicPlanPrompt)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  <GitBranch className="h-3 w-3 shrink-0" />
                  <span dir="rtl" lang="ar" className="font-arabic text-xs">
                    خطط لتحقيق النتيجة
                  </span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  if (payload.kind === 'STRUCTURAL_ANALOGY') {
    const res = payload.result;
    return (
      <div
        data-testid="universal-theory-card"
        data-card-kind="STRUCTURAL_ANALOGY"
        className="overflow-hidden rounded-2xl border border-slate-200/90 bg-slate-50/75 dark:border-slate-800 dark:bg-slate-900/60"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 px-4 py-2.5 dark:border-slate-800/80">
          <div>
            <div className="flex items-center gap-1.5 text-sm font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              <Layers className="h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" />
              <span>{payload.titleEn}</span>
            </div>
            <div dir="rtl" lang="ar" className="font-arabic text-xs text-slate-500 dark:text-slate-400">
              {payload.titleAr}
            </div>
          </div>
          <span className="font-mono text-[11px] font-semibold tabular-nums text-sky-700 dark:text-sky-400">
            Alignment {Math.round(res.alignmentScore * 100)}%
          </span>
        </div>

        <div className="space-y-3 p-3.5 text-xs">
          {res.alignments.length > 0 && (
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {res.alignments.map((al, idx) => (
                <div
                  key={`al-${idx}`}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-white px-2.5 py-1.5 dark:border-slate-800 dark:bg-slate-950/70"
                >
                  <span className="font-mono text-[10px] uppercase tracking-wide text-slate-500">
                    {al.kind === 'ENTITY' ? 'Entity' : 'Root×Wazn'}
                  </span>
                  <LtrFormula
                    text={al.detail}
                    className="font-mono text-[11px] text-slate-800 dark:text-slate-200"
                  />
                </div>
              ))}
            </div>
          )}

          {res.predictions.length > 0 && (
            <div className="space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-400">
                Transferred Analogical Hypotheses (Requires Empirical Verification)
              </div>
              {res.predictions.map((p, idx) => (
                <div
                  key={`pred-${idx}`}
                  className="rounded-xl border border-amber-200/90 bg-amber-50/50 p-3 dark:border-amber-900/50 dark:bg-amber-950/30"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      dir="rtl"
                      lang="ar"
                      className="font-arabic text-sm font-semibold text-slate-900 dark:text-slate-100"
                    >
                      {p.predictedTargetArabic}
                    </span>
                    <span className="font-mono text-[10px] font-semibold text-amber-800 dark:text-amber-300">
                      ANALOGICAL_HYPOTHESIS
                    </span>
                  </div>
                  <div dir="ltr" className="mt-1 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                    <LtrFormula text={p.predictedFormal} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  if (payload.kind === 'GOAL_PLAN') {
    const res = payload.result;
    return (
      <div
        data-testid="universal-theory-card"
        data-card-kind="GOAL_PLAN"
        className="overflow-hidden rounded-2xl border border-slate-200/90 bg-slate-50/75 dark:border-slate-800 dark:bg-slate-900/60"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 px-4 py-2.5 dark:border-slate-800/80">
          <div>
            <div className="flex items-center gap-1.5 text-sm font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              <GitBranch className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span>{payload.titleEn}</span>
            </div>
            <div dir="rtl" lang="ar" className="font-arabic text-xs text-slate-500 dark:text-slate-400">
              {payload.titleAr}
            </div>
          </div>
          <span
            className={`font-mono text-[11px] font-semibold ${
              res.status === 'PLANNED'
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-rose-700 dark:text-rose-400'
            }`}
          >
            {res.status === 'PLANNED' ? `${res.steps.length} verified steps` : 'EPISTEMIC HALT'}
          </span>
        </div>

        <div className="space-y-2 p-3.5 text-xs">
          {res.steps.length > 0 ? (
            res.steps.map((s) => (
              <div
                key={`step-${s.stepNumber}`}
                className="rounded-xl border border-slate-200/80 bg-white p-2.5 dark:border-slate-800 dark:bg-slate-950/70"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                    Step {s.stepNumber}
                    {s.isZeroShotMetaLaw
                      ? ' · Root Meta-Law'
                      : s.requiredGuardsAr && s.requiredGuardsAr.length > 0
                        ? ' · Conjunctive Refined Law'
                        : ' · Induced Law'}
                  </span>
                </div>
                {s.requiredGuardsAr && s.requiredGuardsAr.length > 0 && (
                  <div
                    dir="rtl"
                    lang="ar"
                    className="mt-1.5 rounded-lg border border-sky-200/80 bg-sky-50/70 px-2.5 py-1 text-right font-arabic text-xs font-medium text-sky-900 dark:border-sky-800/60 dark:bg-sky-950/40 dark:text-sky-200"
                  >
                    شرط سياقي مطلوب: {s.requiredGuardsAr.join(' و ')}
                  </div>
                )}
                <div
                  dir="rtl"
                  lang="ar"
                  className="mt-1 font-arabic text-sm font-medium text-slate-900 dark:text-slate-100"
                >
                  {s.actionArabic}
                </div>
                <div
                  dir="ltr"
                  className="mt-0.5 overflow-x-auto font-mono text-[11px] text-slate-500 dark:text-slate-400"
                >
                  <LtrFormula text={s.formalAtom} />
                </div>
              </div>
            ))
          ) : (
            <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3 text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
              {res.missingPreconditionEn}
            </div>
          )}
        </div>
      </div>
    );
  }

  // COUNTERFACTUAL
  const cf = payload.result;
  const blockedGuards = cf.blockedByGuards ?? [];
  return (
    <div
      data-testid="universal-theory-card"
      data-card-kind="COUNTERFACTUAL"
      className="overflow-hidden rounded-2xl border border-slate-200/90 bg-slate-50/75 dark:border-slate-800 dark:bg-slate-900/60"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 px-4 py-2.5 dark:border-slate-800/80">
        <div>
          <div className="flex items-center gap-1.5 text-sm font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            <ArrowRight className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span>{payload.titleEn}</span>
          </div>
          <div dir="rtl" lang="ar" className="font-arabic text-xs text-slate-500 dark:text-slate-400">
            {payload.titleAr}
          </div>
        </div>
        <span className="font-mono text-[11px] font-semibold text-slate-600 dark:text-slate-300">
          {cf.mode === 'NEGATIVE_ABLATION'
            ? `${cf.consequences.length} prevented`
            : `${cf.consequences.length} derived${blockedGuards.length > 0 ? ` · ${blockedGuards.length} guard-blocked` : ''}`}
        </span>
      </div>

      <div className="space-y-2 p-3.5 text-xs">
        {blockedGuards.length > 0 && (
          <div className="space-y-1.5" data-testid="counterfactual-guard-blocked">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-400">
              <ShieldAlert className="h-3.5 w-3.5" />
              Blocked by Contextual Guard
            </div>
            {blockedGuards.map((b, idx) => (
              <div
                key={`blk-${idx}`}
                className="rounded-xl border border-amber-300/80 bg-amber-50/70 p-2.5 text-amber-950 dark:border-amber-800/60 dark:bg-amber-950/35 dark:text-amber-100"
              >
                <div dir="rtl" lang="ar" className="font-arabic text-xs font-medium">
                  لم يُشتق «{b.blockedConclusionArabic}» — الشرط غير المتحقق: {b.guardArabic}
                </div>
                <div dir="ltr" className="mt-1 overflow-x-auto font-mono text-[11px] text-amber-800 dark:text-amber-300">
                  Missing guard: <LtrFormula text={b.guardFormal} /> ({b.lawId})
                </div>
              </div>
            ))}
          </div>
        )}

        {cf.consequences.slice(0, 8).map((c, idx) => (
          <div
            key={`cf-${idx}`}
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-950/70"
          >
            <span
              dir="rtl"
              lang="ar"
              className="font-arabic text-sm font-medium text-slate-900 dark:text-slate-100"
            >
              {cf.mode === 'NEGATIVE_ABLATION' ? `لن يتحقق: ${c.arabicClause}` : c.arabicClause}
            </span>
            <div className="flex items-center gap-2 font-mono text-[10px] text-slate-500 dark:text-slate-400">
              {c.zeroShotUnseenRoot && (
                <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                  ZERO-SHOT ROOT
                </span>
              )}
              <LtrFormula text={c.formalAtom} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
