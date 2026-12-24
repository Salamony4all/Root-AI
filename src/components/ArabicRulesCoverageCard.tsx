import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Cpu,
  Globe,
  Layers,
  ShieldAlert,
  Sparkles,
  Sprout,
  Wand2,
} from 'lucide-react';
import type {
  ArabicRulePillar,
  FourPillarCoverageLedger,
  WebAcquiredArabicRule,
} from '../engine/arabicFourPillarRules';
import type { AutonomousRuleLearningCycleResult } from '../engine/arabicAutonomousRuleLearner';
import type { ArabicRulesCoverageCardPayload } from '../engine/arabicWebRuleHarvester';

interface ArabicRulesCoverageCardProps {
  payload: ArabicRulesCoverageCardPayload;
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

const PILLAR_EXPAND_PROMPTS: ReadonlyArray<{
  pillar: ArabicRulePillar;
  labelAr: string;
  prompt: string;
}> = [
  { pillar: 'SARF', labelAr: 'وسّع الصرف', prompt: 'وسّع قواعد الصرف من الويب' },
  { pillar: 'NAHW', labelAr: 'وسّع النحو', prompt: 'وسّع قواعد النحو من الويب' },
  { pillar: 'BALAGHAH', labelAr: 'وسّع البلاغة', prompt: 'وسّع قواعد البلاغة من الويب' },
  { pillar: 'FASAHAH', labelAr: 'وسّع الفصاحة', prompt: 'وسّع قواعد الفصاحة من الويب' },
];

function CoverageBarsGrid({ ledger }: { ledger: FourPillarCoverageLedger }) {
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {ledger.pillars.map((p) => (
        <div
          key={p.pillar}
          className="rounded-xl border border-slate-200/80 bg-white p-2.5 dark:border-slate-800 dark:bg-slate-950/70"
        >
          <div className="flex items-baseline justify-between gap-1">
            <span dir="rtl" lang="ar" className="font-arabic text-sm font-semibold text-slate-900 dark:text-slate-100">
              {p.labelAr}
            </span>
            <span className="font-mono text-[11px] font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
              {p.coveragePercent}%
            </span>
          </div>
          <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div
              className="h-full rounded-full bg-emerald-600 transition-all dark:bg-emerald-500"
              style={{ width: `${p.coveragePercent}%` }}
            />
          </div>
          <div className="mt-1.5 flex items-center justify-between font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400">
            <span>
              {p.totalActiveRules}/{p.finiteCanonicalTarget}
            </span>
            <span>+{p.webAcquiredRules} web</span>
          </div>
        </div>
      ))}
    </div>
  );
}

function WebRulesList({ rules }: { rules: readonly WebAcquiredArabicRule[] }) {
  if (rules.length === 0) return null;
  return (
    <div className="space-y-1.5" data-testid="web-acquired-rules-list">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-sky-700 dark:text-sky-400">
        Expanded &amp; Algebraically Verified Rules ({rules.length})
      </div>
      {rules.slice(0, 8).map((r) => (
        <div
          key={r.id}
          className="rounded-xl border border-sky-200/80 bg-white p-2.5 dark:border-sky-900/50 dark:bg-slate-950/70"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-[11px] font-semibold text-sky-800 dark:text-sky-300">
              {r.id} · {r.pillar}
            </span>
            <span className="font-mono text-[10px] tabular-nums text-emerald-700 dark:text-emerald-400">
              Fluency {r.algebraicScore}% · {r.sourceHost}
            </span>
          </div>
          <div dir="rtl" lang="ar" className="mt-1 font-arabic text-sm font-semibold text-slate-900 dark:text-slate-100">
            {r.titleAr}
          </div>
          <div dir="rtl" lang="ar" className="mt-0.5 font-arabic text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            {r.ruleSummaryAr}
          </div>
          <div dir="ltr" className="mt-1 flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] text-slate-500 dark:text-slate-400">
            <LtrFormula text={r.formalPattern} />
            {r.sourceUrl.startsWith('http') ? (
              <a
                href={r.sourceUrl}
                target="_blank"
                rel="noreferrer"
                className="underline hover:text-slate-800 dark:hover:text-slate-200"
              >
                source
              </a>
            ) : (
              <span className="text-slate-400">slab-base</span>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

function AutonomousExpansionSection({
  cycle,
  compact = false,
}: {
  cycle: AutonomousRuleLearningCycleResult;
  compact?: boolean;
}) {
  return (
    <div
      data-testid="autonomous-expansion-section"
      className="space-y-2.5 rounded-xl border border-indigo-200/80 bg-indigo-50/35 p-3 dark:border-indigo-900/60 dark:bg-indigo-950/20"
    >
      {/* Slab Base -> Auto-Expansion Metrics Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-indigo-200/60 pb-2 dark:border-indigo-900/50">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-indigo-800 dark:text-indigo-300">
          <Cpu className="h-3.5 w-3.5 shrink-0" />
          <span>Slab Base Auto-Expansion &amp; Fluency Training</span>
        </div>
        <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] tabular-nums text-slate-600 dark:text-slate-300">
          <span>Slab Base: {cycle.slabBase.totalSlabBaseRules}</span>
          <span>·</span>
          <span className="font-semibold text-emerald-700 dark:text-emerald-400">
            Coverage {cycle.coverageBefore.overallCoveragePercent}% → {cycle.coverageAfter.overallCoveragePercent}%
          </span>
          <span>·</span>
          <span className="font-semibold text-indigo-700 dark:text-indigo-300">
            Mastery {cycle.nextLearningState.cumulativeFluencyMasteryPct}%
          </span>
        </div>
      </div>

      {/* Unseen Rule Gaps Triggered Directly From User Intent */}
      {cycle.uncoveredGapsTriggered.length > 0 && (
        <div className="space-y-1.5" data-testid="unseen-gaps-list">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-indigo-700 dark:text-indigo-300">
            Unseen Rules Detected from User Intent ({cycle.uncoveredGapsTriggered.length})
          </div>
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {cycle.uncoveredGapsTriggered.map((gap) => (
              <div
                key={gap.phenomenonId}
                className="rounded-lg border border-indigo-200/70 bg-white px-2.5 py-2 dark:border-indigo-900/50 dark:bg-slate-950/75"
              >
                <div className="flex items-baseline justify-between gap-2">
                  <span dir="rtl" lang="ar" className="font-arabic text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {gap.nameAr}
                  </span>
                  <span className="font-mono text-[10px] text-indigo-700 dark:text-indigo-300">
                    {gap.pillar}
                  </span>
                </div>
                <div dir="rtl" lang="ar" className="mt-0.5 font-arabic text-xs text-slate-600 dark:text-slate-300">
                  الشاهد: «{gap.witness}»{gap.seededRoot ? ` · الجذر (${gap.seededRoot})` : ''}
                </div>
                <div className="mt-1 font-mono text-[10px] text-slate-500 dark:text-slate-400">
                  <LtrFormula text={gap.formalSignature} />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Newly Seeded Arabic Roots & Bidirectional FST Paradigm Drills */}
      {cycle.newlySeededRoots.length > 0 && (
        <div className="space-y-1.5" data-testid="seeded-roots-list">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
            <Sprout className="h-3.5 w-3.5 shrink-0" />
            <span>
              Seeded Roots &amp; FST Paradigm Drills ({cycle.newlySeededRoots.length} roots · {cycle.trainingEpisode.drillsPassed}/{cycle.trainingEpisode.drillsTotal} drills passed)
            </span>
          </div>
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {cycle.newlySeededRoots.slice(0, compact ? 2 : 4).map((rec) => (
              <div
                key={rec.root}
                className="rounded-lg border border-emerald-200/75 bg-white px-2.5 py-2 dark:border-emerald-900/50 dark:bg-slate-950/75"
              >
                <div className="flex items-baseline justify-between gap-2">
                  <span dir="rtl" lang="ar" className="font-arabic text-sm font-semibold text-emerald-900 dark:text-emerald-200">
                    ({rec.root}) · {rec.rootClassAr}
                  </span>
                  <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                    {rec.isNewToCorpus ? 'new root' : 'active root'}
                  </span>
                </div>
                <div dir="rtl" lang="ar" className="mt-1 flex flex-wrap gap-1.5 font-arabic text-xs text-slate-700 dark:text-slate-300">
                  {rec.generatedDrills.map((d, idx) => (
                    <span
                      key={`${rec.root}-drill-${idx}`}
                      className="rounded-md border border-slate-200/80 bg-slate-50 px-1.5 py-0.5 dark:border-slate-800 dark:bg-slate-900"
                    >
                      {d.surface} <span className="font-mono text-[10px] text-emerald-700 dark:text-emerald-400">{d.fluencyScore}%</span>
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Newly Expanded Rules (Web or Slab-Base Verified) */}
      {cycle.newlyAcquiredWebRules.length > 0 && (
        <WebRulesList rules={cycle.newlyAcquiredWebRules} />
      )}
    </div>
  );
}

export function ArabicRulesCoverageCard({
  payload,
  onRunPrompt,
}: ArabicRulesCoverageCardProps) {
  if (payload.kind === 'AUTONOMOUS_EXPANSION') {
    const { cycle } = payload;
    const report = cycle.fluencyRealization.afterReport;
    return (
      <div
        data-testid="arabic-rules-coverage-card"
        data-card-kind="AUTONOMOUS_EXPANSION"
        className="overflow-hidden rounded-2xl border border-indigo-200/90 bg-slate-50/75 dark:border-indigo-900/60 dark:bg-slate-900/60"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 px-4 py-2.5 dark:border-slate-800/80">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <Cpu className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
              <span>{payload.titleEn}</span>
            </div>
            <div dir="rtl" lang="ar" className="font-arabic text-xs text-slate-500 dark:text-slate-400">
              {payload.titleAr}
            </div>
          </div>
          <div className="flex items-center gap-2.5 font-mono text-[11px] tabular-nums">
            <span className="text-slate-600 dark:text-slate-300">
              +{cycle.newlyAcquiredWebRules.length} rules · +{cycle.newlySeededRoots.length} roots
            </span>
            <span className="font-semibold text-emerald-700 dark:text-emerald-400">
              Fluency {report.overallFluencyScore}%
            </span>
          </div>
        </div>

        <div className="space-y-3 p-3.5 text-xs">
          {/* 4-Pillar Live Coverage Progress */}
          <CoverageBarsGrid ledger={cycle.coverageAfter} />

          {/* Autonomous Intent -> Gaps -> Seeded Roots -> Web Expansion -> FST Training */}
          <AutonomousExpansionSection cycle={cycle} />

          {/* Fluency Realization Strip when algebraic repair improved the utterance */}
          {cycle.fluencyRealization.changed && (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="rounded-xl border border-slate-200/80 bg-white p-2.5 dark:border-slate-800 dark:bg-slate-950/70">
                <div className="font-mono text-[10px] uppercase tracking-wide text-slate-500">
                  Input ({cycle.fluencyRealization.beforeReport.overallFluencyScore}%)
                </div>
                <div dir="rtl" lang="ar" className="mt-1 font-arabic text-sm text-slate-700 dark:text-slate-300">
                  {cycle.fluencyRealization.original}
                </div>
              </div>
              <div className="rounded-xl border border-emerald-200/90 bg-emerald-50/40 p-2.5 dark:border-emerald-900/60 dark:bg-emerald-950/30">
                <div className="font-mono text-[10px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
                  Trained Equilibrium ({cycle.fluencyRealization.afterReport.overallFluencyScore}%)
                </div>
                <div dir="rtl" lang="ar" className="mt-1 font-arabic text-sm font-semibold text-slate-900 dark:text-slate-50">
                  {cycle.fluencyRealization.optimized}
                </div>
              </div>
            </div>
          )}

          {/* Al-Khalīl Makhārij & Cumulative Fluency Mastery Footer */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white px-3 py-2 font-mono text-[11px] dark:border-slate-800 dark:bg-slate-950/70">
            <span className="text-slate-700 dark:text-slate-300">
              Al-Khalīl Makhārij:{' '}
              <strong className="tabular-nums text-emerald-700 dark:text-emerald-400">
                {report.makharij.harmonyScore}%
              </strong>{' '}
              · Fluency Mastery:{' '}
              <strong className="tabular-nums text-indigo-700 dark:text-indigo-300">
                {cycle.nextLearningState.cumulativeFluencyMasteryPct}%
              </strong>{' '}
              ({cycle.nextLearningState.trainingEpisodes.length}{' '}
              {cycle.nextLearningState.trainingEpisodes.length === 1 ? 'episode' : 'episodes'})
            </span>
            {onRunPrompt && (
              <button
                type="button"
                onClick={() => onRunPrompt('تغطية القواعد العربية')}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <Layers className="h-3 w-3 shrink-0" />
                <span>Ledger ({cycle.coverageAfter.overallCoveragePercent}%)</span>
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (payload.kind === 'ANALYSIS') {
    const { report, ledger, autonomousCycle } = payload;
    return (
      <div
        data-testid="arabic-rules-coverage-card"
        data-card-kind="ANALYSIS"
        className="overflow-hidden rounded-2xl border border-slate-200/90 bg-slate-50/75 dark:border-slate-800 dark:bg-slate-900/60"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 px-4 py-2.5 dark:border-slate-800/80">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <BookOpen className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span>{payload.titleEn}</span>
            </div>
            <div dir="rtl" lang="ar" className="font-arabic text-xs text-slate-500 dark:text-slate-400">
              {payload.titleAr}
            </div>
          </div>
          <div className="flex items-center gap-3 font-mono text-[11px] tabular-nums">
            <span className="text-slate-500 dark:text-slate-400">
              {report.uniqueRootCount} roots · {report.tokenCount} words
            </span>
            <span
              className={`font-semibold ${
                report.overallFluencyScore >= 82
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : report.overallFluencyScore >= 60
                    ? 'text-amber-700 dark:text-amber-400'
                    : 'text-rose-700 dark:text-rose-400'
              }`}
            >
              Fluency {report.overallFluencyScore}%
            </span>
          </div>
        </div>

        <div className="space-y-3 p-3.5 text-xs">
          {/* 4-Pillar Score Matrix */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {report.pillars.map((p) => (
              <div
                key={p.pillar}
                className="rounded-xl border border-slate-200/80 bg-white p-2.5 dark:border-slate-800 dark:bg-slate-950/70"
              >
                <div className="flex items-baseline justify-between gap-1">
                  <span dir="rtl" lang="ar" className="font-arabic text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {p.labelAr}
                  </span>
                  <span
                    className={`font-mono text-xs font-semibold tabular-nums ${
                      p.score >= 82
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : p.score >= 60
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-rose-700 dark:text-rose-400'
                    }`}
                  >
                    {p.score}%
                  </span>
                </div>
                <div className="mt-0.5 font-mono text-[10px] text-slate-500 dark:text-slate-400">
                  {p.labelEn}
                </div>
                <div className="mt-1.5 flex items-center justify-between font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400">
                  <span>{p.defectCount > 0 ? `${p.defectCount} defect` : 'clean'}</span>
                  <span>{p.builtInRuleCount + p.webRuleCount} rules</span>
                </div>
              </div>
            ))}
          </div>

          {/* Al-Khalīl Makhārij & MDL Density Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white px-3 py-2 font-mono text-[11px] dark:border-slate-800 dark:bg-slate-950/70">
            <span className="text-slate-700 dark:text-slate-300">
              Al-Khalīl Makhārij Harmony:{' '}
              <strong className="tabular-nums text-emerald-700 dark:text-emerald-400">
                {report.makharij.harmonyScore}%
              </strong>{' '}
              (d̄={report.makharij.avgArticulatoryDistance}, tanāfur={report.makharij.tanafurLetterCount + report.makharij.tanafurWordClusterCount})
            </span>
            <span dir="rtl" lang="ar" className="font-arabic text-xs text-slate-600 dark:text-slate-300">
              {report.icmBalanceLabelAr}
            </span>
          </div>

          {/* Embedded Autonomous Expansion Trace if triggered during analysis */}
          {autonomousCycle && <AutonomousExpansionSection cycle={autonomousCycle} compact />}

          {/* Balāghah Devices Detected */}
          {report.balaghahDevices.length > 0 && (
            <div className="space-y-1.5" data-testid="balaghah-devices-list">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
                <Sparkles className="h-3.5 w-3.5" />
                Balāghah Devices (المعاني · البيان · البديع)
              </div>
              {report.balaghahDevices.map((d, idx) => (
                <div
                  key={`${d.ruleId}-${idx}`}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200/80 bg-white px-3 py-2 dark:border-emerald-900/50 dark:bg-slate-950/70"
                >
                  <div dir="rtl" lang="ar" className="font-arabic text-sm font-medium text-slate-900 dark:text-slate-100">
                    {d.branchAr} — {d.deviceAr}: «{d.witness}»
                  </div>
                  <LtrFormula
                    text={d.formalNotation}
                    className="font-mono text-[11px] text-slate-600 dark:text-slate-300"
                  />
                </div>
              ))}
            </div>
          )}

          {/* Algebraic Defects */}
          {report.defects.length > 0 && (
            <div className="space-y-1.5" data-testid="arabic-defects-list">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-rose-700 dark:text-rose-400">
                <ShieldAlert className="h-3.5 w-3.5" />
                Detected 4-Pillar Defects ({report.defects.length})
              </div>
              {report.defects.map((def, idx) => (
                <div
                  key={`${def.ruleId}-${idx}`}
                  className="rounded-xl border border-rose-200/90 bg-rose-50/60 p-2.5 text-rose-950 dark:border-rose-900/60 dark:bg-rose-950/35 dark:text-rose-100"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
                    <span className="font-semibold">
                      {def.ruleId} · {def.pillar}
                    </span>
                    <LtrFormula text={def.formalNotation} />
                  </div>
                  <div dir="rtl" lang="ar" className="mt-1 font-arabic text-xs leading-relaxed">
                    {def.explanationAr}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Actions */}
          {onRunPrompt && (
            <div className="flex flex-wrap items-center gap-2 border-t border-slate-200/70 pt-2.5 dark:border-slate-800/70">
              {report.defects.length > 0 && (
                <button
                  type="button"
                  onClick={() => onRunPrompt(`حسّن فصاحة: ${report.input}`)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/80 px-2.5 py-1 text-xs font-medium text-emerald-900 transition-colors hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200"
                >
                  <Wand2 className="h-3.5 w-3.5 shrink-0" />
                  <span dir="rtl" lang="ar" className="font-arabic">
                    حسّن الفصاحة جبرياً
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={() => onRunPrompt('تغطية القواعد العربية')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <Layers className="h-3.5 w-3.5 shrink-0" />
                <span>Coverage ({ledger.overallCoveragePercent}%)</span>
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (payload.kind === 'FLUENCY_OPTIMIZATION') {
    const { realization, autonomousCycle } = payload;
    return (
      <div
        data-testid="arabic-rules-coverage-card"
        data-card-kind="FLUENCY_OPTIMIZATION"
        className="overflow-hidden rounded-2xl border border-slate-200/90 bg-slate-50/75 dark:border-slate-800 dark:bg-slate-900/60"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 px-4 py-2.5 dark:border-slate-800/80">
          <div>
            <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <Wand2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span>{payload.titleEn}</span>
            </div>
            <div dir="rtl" lang="ar" className="font-arabic text-xs text-slate-500 dark:text-slate-400">
              {payload.titleAr}
            </div>
          </div>
          <span className="font-mono text-[11px] font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
            {realization.beforeReport.overallFluencyScore}% → {realization.afterReport.overallFluencyScore}%
            {realization.fluencyDelta > 0 ? ` (+${realization.fluencyDelta}%)` : ''}
          </span>
        </div>

        <div className="space-y-3 p-3.5 text-xs">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="rounded-xl border border-slate-200/80 bg-white p-3 dark:border-slate-800 dark:bg-slate-950/70">
              <div className="font-mono text-[10px] uppercase tracking-wide text-slate-500">
                Before ({realization.beforeReport.overallFluencyScore}%)
              </div>
              <div dir="rtl" lang="ar" className="mt-1 font-arabic text-base text-slate-700 dark:text-slate-300">
                {realization.original}
              </div>
            </div>
            <div className="rounded-xl border border-emerald-200/90 bg-emerald-50/40 p-3 dark:border-emerald-900/60 dark:bg-emerald-950/30">
              <div className="font-mono text-[10px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
                After Algebraic Repair ({realization.afterReport.overallFluencyScore}%)
              </div>
              <div dir="rtl" lang="ar" className="mt-1 font-arabic text-base font-semibold text-slate-900 dark:text-slate-50">
                {realization.optimized}
              </div>
            </div>
          </div>

          {autonomousCycle && <AutonomousExpansionSection cycle={autonomousCycle} compact />}

          {realization.appliedRepairs.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
                Applied 4-Pillar Algebraic Repairs ({realization.appliedRepairs.length})
              </div>
              {realization.appliedRepairs.map((rep, idx) => (
                <div
                  key={`${rep.ruleId}-${idx}`}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-950/70"
                >
                  <div className="flex items-center gap-2 font-mono text-[11px]">
                    <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                      {rep.ruleId}
                    </span>
                    <span dir="rtl" lang="ar" className="font-arabic text-sm text-rose-700 line-through dark:text-rose-400">
                      {rep.before}
                    </span>
                    <ArrowRight className="h-3 w-3 text-slate-400" />
                    <span dir="rtl" lang="ar" className="font-arabic text-sm font-semibold text-emerald-700 dark:text-emerald-300">
                      {rep.after}
                    </span>
                  </div>
                  <div dir="rtl" lang="ar" className="font-arabic text-xs text-slate-600 dark:text-slate-300">
                    {rep.reasonAr}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  // COVERAGE_LEDGER or WEB_HARVEST
  const ledger =
    payload.kind === 'WEB_HARVEST' ? payload.harvest.coverageAfter : payload.ledger;
  const webRules =
    payload.kind === 'WEB_HARVEST'
      ? payload.harvest.newlyAcquiredRules.length > 0
        ? payload.harvest.newlyAcquiredRules
        : payload.harvest.mergedWebRules
      : payload.webRules;

  return (
    <div
      data-testid="arabic-rules-coverage-card"
      data-card-kind={payload.kind}
      className="overflow-hidden rounded-2xl border border-slate-200/90 bg-slate-50/75 dark:border-slate-800 dark:bg-slate-900/60"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 px-4 py-2.5 dark:border-slate-800/80">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
            {payload.kind === 'WEB_HARVEST' ? (
              <Globe className="h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            )}
            <span>{payload.titleEn}</span>
          </div>
          <div dir="rtl" lang="ar" className="font-arabic text-xs text-slate-500 dark:text-slate-400">
            {payload.titleAr}
          </div>
        </div>
        <div className="font-mono text-[11px] font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
          {ledger.totalActiveRules}/{ledger.finiteCanonicalTarget} rules ({ledger.overallCoveragePercent}%)
        </div>
      </div>

      <div className="space-y-3 p-3.5 text-xs">
        <CoverageBarsGrid ledger={ledger} />

        <WebRulesList rules={webRules} />

        {onRunPrompt && (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-200/70 pt-2.5 dark:border-slate-800/70">
            {PILLAR_EXPAND_PROMPTS.map((btn) => (
              <button
                key={btn.pillar}
                type="button"
                onClick={() => onRunPrompt(btn.prompt)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:border-sky-300 hover:bg-sky-50/60 hover:text-sky-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-sky-950/40"
              >
                <Globe className="h-3 w-3 shrink-0 text-sky-600 dark:text-sky-400" />
                <span dir="rtl" lang="ar" className="font-arabic">
                  {btn.labelAr}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
