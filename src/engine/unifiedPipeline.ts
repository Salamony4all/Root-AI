import { analyzeTabayyunSources, type TabayyunReport } from './tabayyun';
import { parseUnit, solveExactSystem, type ExactSolveResult } from './exactAlgebraSolver';
import type { ReachabilityReport } from './reachabilityProver';
import { proveSafety, type SymbolicInvariantReport } from './symbolicInvariantProver';
import { parseSystem } from './systemCompiler';
import { rewriteWithProof, type RewriteProof } from './roundTripEquivalence';
import { composeFluentTextFromRoot } from './algebraicTextGenerator';

/**
 * Unified 4-Pillar Pipeline — one explicit route composing the pillars
 * in dependency order, each stage feeding the next only when the facts
 * it would stand on are not in conflict:
 *
 *   Pillar 2 Tabayyun   multi-source partition (muhkam / mutashabih /
 *                       taarud + Furqan distinguishing question)
 *   Pillar 3 Exact      exact rational/dimensional consistency
 *   Pillar 1 Reach.     bounded + unbounded symbolic reachability, inductive
 *                       invariant certificate, counterexample + repair
 *   Pillar 4 Round-trip realization (root -> fluent bundle, or text)
 *                       re-checked register-by-register, semanticDiff
 *                       reported as-is, never rounded down to 0.
 *
 * Honesty contract: verified:false at every level; a taarud or an exact
 * contradiction halts the pipeline — downstream stages are marked
 * skipped_conflict and no downstream proof is claimed on conflicting
 * facts. Unknown (mutashabih, underdetermined, unparseable spec, no
 * bundle) stays named as unknown; it is never promoted to ok.
 * Zero domain hardcoding: this module only routes pillar outputs.
 */

export type UnifiedPillar = 'tabayyun' | 'exact' | 'reachability' | 'round_trip';

export type UnifiedStageStatus =
  | 'ok'                // ran, no adverse finding (still unverified)
  | 'conflict'          // taarud between sources
  | 'contradiction'     // exact system inconsistent / halted
  | 'counterexample'    // reachable forbidden/bound/deadlock state
  | 'drift'             // realization semanticDiff > 0
  | 'unknown'           // ran but could not decide (named, not hidden)
  | 'skipped_no_input'  // pillar input absent
  | 'skipped_conflict'; // not run: upstream facts conflict

export interface UnifiedStage {
  pillar: UnifiedPillar;
  /** 1 reachability · 2 tabayyun · 3 exact · 4 round-trip. */
  pillarNumber: 1 | 2 | 3 | 4;
  status: UnifiedStageStatus;
  summaryEn: string;
  summaryAr: string;
  details: Record<string, unknown>;
  verified: false;
}

export interface UnifiedPipelineInput {
  sources?: readonly { name?: string; source?: string; text: string }[];
  exactSystem?: string;
  /** System spec text (Entity/Action/Forbidden lines). */
  spec?: string;
  /** Dashed root (ع-ل-م) or free text to realize + round-trip check. */
  rootOrText?: string;
  maxDepth?: number;
}

export interface UnifiedPipelineResult {
  status: 'completed' | 'halted';
  /** Pillar where a conflict/contradiction stopped the pipeline. */
  haltedAt: UnifiedPillar | null;
  stages: UnifiedStage[];
  tabayyun: TabayyunReport | null;
  exact: ExactSolveResult | null;
  reachability: ReachabilityReport | null;
  /** Pillar 1 unbounded symbolic invariant report (bounded report above is its fallback). */
  safety: SymbolicInvariantReport | null;
  rewrite: RewriteProof | null;
  /** Furqan distinguishing questions, surfaced verbatim from pillar 2. */
  furqanQuestions: { questionEn: string; questionAr: string; sources: string[] }[];
  /** Named unknowns across stages (mutashabih, unresolved, ...). */
  unknowns: string[];
  /** Compact bilingual trace, one line per stage. */
  traceEn: string[];
  traceAr: string[];
  summaryEn: string;
  summaryAr: string;
  verified: false;
}

const stage = (
  pillar: UnifiedPillar, pillarNumber: UnifiedStage['pillarNumber'],
  status: UnifiedStageStatus, summaryEn: string, summaryAr: string,
  details: Record<string, unknown> = {},
): UnifiedStage => ({ pillar, pillarNumber, status, summaryEn, summaryAr, details, verified: false });

const skippedConflict = (
  pillar: UnifiedPillar, n: UnifiedStage['pillarNumber'], upstream: UnifiedPillar, hadInput: boolean,
): UnifiedStage => stage(pillar, n, 'skipped_conflict',
  `Skipped: upstream ${upstream} conflict — no downstream proof claimed on conflicting facts${hadInput ? '' : ' (also no input for this pillar)'}.`,
  `تُخطّي: تعارض في المرحلة السابقة (${upstream}) — لا برهان لاحق على حقائق متعارضة${hadInput ? '' : ' (ولا مدخل لهذا الركن أيضاً)'}.`,
  { upstream, hadInput });

const skippedNoInput = (pillar: UnifiedPillar, n: UnifiedStage['pillarNumber'], what: string): UnifiedStage =>
  stage(pillar, n, 'skipped_no_input',
    `Skipped: no ${what} supplied — nothing claimed for this pillar.`,
    `تُخطّي: لم يُقدَّم ${what} — لا ادعاء لهذا الركن.`, {});

/** Numeric claims surviving tabayyun -> exact equations (entity_attr = v unit). */
function derivedNumericEquations(report: TabayyunReport): string[] {
  const eqs: string[] = [];
  for (const claim of [...report.muhkam, ...report.mutashabih]) {
    for (const atom of claim.atoms) {
      if (!atom.attr || !Number.isFinite(atom.attr.value)) continue;
      if (atom.attr.unit && !parseUnit(atom.attr.unit)) continue; // unrecognised unit: stays mutashabih unknown, not an exact halt
      const ident = `${claim.args[0] ?? 'value'}_${atom.attr.name}`
        .replace(/[^\p{L}\p{N}_]+/gu, '_').replace(/^_+|_+$/g, '');
      if (!ident) continue;
      const name = /^\d/.test(ident) ? `q_${ident}` : ident;
      eqs.push(`${name} = ${atom.attr.value}${atom.attr.unit ? ` ${atom.attr.unit}` : ''}`);
    }
  }
  return [...new Set(eqs)];
}

const ROOT_RE = /^[\u0621-\u064A](?:[-ـ][\u0621-\u064A]){2,3}$/;

export function runUnifiedPipeline(input: UnifiedPipelineInput): UnifiedPipelineResult {
  const stages: UnifiedStage[] = [];
  const unknowns: string[] = [];
  let tabayyun: TabayyunReport | null = null;
  let exact: ExactSolveResult | null = null;
  let reachability: ReachabilityReport | null = null;
  let safety: SymbolicInvariantReport | null = null;
  let rewrite: RewriteProof | null = null;
  let haltedAt: UnifiedPillar | null = null;

  const sources = (input.sources ?? []).filter((s) => s.text?.trim());
  const hasExactInput = Boolean(input.exactSystem?.trim());
  const hasSpec = Boolean(input.spec?.trim());
  const hasRealization = Boolean(input.rootOrText?.trim());

  // ---- Pillar 2: Tabayyun partition -------------------------------------
  if (sources.length) {
    tabayyun = analyzeTabayyunSources(sources.map((s, i) => ({
      source: s.name ?? s.source ?? `source-${i + 1}`, text: s.text,
    })));
    const c = tabayyun.counts;
    for (const m of tabayyun.mutashabih)
      unknowns.push(`mutashabih ${m.predicate}(${m.args.join(', ')}): ${m.reasons.join('; ')}`);
    if (c.taarud > 0) {
      haltedAt = 'tabayyun';
      stages.push(stage('tabayyun', 2, 'conflict',
        `Tabayyun: ${c.taarud} contradiction(s) (taarud) across ${c.sources} source(s); ${c.muhkam} muhkam, ${c.mutashabih} mutashabih. Furqan question surfaced; pipeline halted here.`,
        `التَّبَيُّن: ${c.taarud} تعارض عبر ${c.sources} مصدر؛ مُحْكَم ${c.muhkam}، مُتَشَابِه ${c.mutashabih}. سؤال الفُرْقَان معروض؛ توقّف المسار هنا.`,
        { counts: c, contradictions: tabayyun.taarud.map((t) => ({ kind: t.kind, detail: t.detail, furqan: t.furqan })) }));
    } else {
      stages.push(stage('tabayyun', 2, c.mutashabih > 0 && c.muhkam === 0 ? 'unknown' : 'ok',
        `Tabayyun: no contradiction; ${c.muhkam} muhkam, ${c.mutashabih} mutashabih (unknown stays unknown) across ${c.sources} source(s).`,
        `التَّبَيُّن: لا تعارض؛ مُحْكَم ${c.muhkam}، مُتَشَابِه ${c.mutashabih} (المجهول يبقى مجهولاً) عبر ${c.sources} مصدر.`,
        { counts: c }));
    }
  } else {
    stages.push(skippedNoInput('tabayyun', 2, 'sources'));
  }

  // ---- Pillar 3: exact consistency --------------------------------------
  const derived = !hasExactInput && tabayyun && !haltedAt ? derivedNumericEquations(tabayyun) : [];
  if (haltedAt) {
    stages.push(skippedConflict('exact', 3, haltedAt, hasExactInput));
  } else if (hasExactInput || derived.length) {
    exact = solveExactSystem(hasExactInput ? input.exactSystem! : derived.join('\n'));
    for (const u of exact.unresolved) unknowns.push(`exact unresolved: ${u}`);
    if (exact.status === 'CONTRADICTION' || exact.status === 'HALT') {
      haltedAt = 'exact';
      stages.push(stage('exact', 3, 'contradiction',
        `Exact: ${exact.status} — ${exact.contradictions.join('; ') || exact.prose} Pipeline halted here.`,
        `الجبر الدقيق: ${exact.status} — ${exact.contradictions.join('؛ ') || exact.proseAr} توقّف المسار هنا.`,
        { status: exact.status, contradictions: exact.contradictions, derivedEquations: derived }));
    } else {
      stages.push(stage('exact', 3, exact.status === 'SOLVED' ? 'ok' : 'unknown',
        `Exact: ${exact.status}${derived.length ? ` (from ${derived.length} numeric claim(s) surviving tabayyun)` : ''} — ${Object.entries(exact.values).map(([k, v]) => `${k}=${v.quantity}`).join(', ') || 'no value forced; underdetermined stays unknown'}.`,
        `الجبر الدقيق: ${exact.status}${derived.length ? ` (من ${derived.length} ادعاء عددي نجا من التبيّن)` : ''} — ${Object.entries(exact.values).map(([k, v]) => `${k}=${v.quantity}`).join('، ') || 'لا قيمة مفروضة؛ الناقص يبقى مجهولاً'}.`,
        { status: exact.status, values: exact.values, intervals: exact.intervals, unresolved: exact.unresolved, derivedEquations: derived }));
    }
  } else {
    stages.push(skippedNoInput('exact', 3, 'exact system or numeric claims'));
  }

  // ---- Pillar 1: unbounded symbolic + bounded reachability + repair ----
  if (haltedAt) {
    stages.push(skippedConflict('reachability', 1, haltedAt, hasSpec));
  } else if (hasSpec) {
    try {
      const ir = parseSystem(input.spec!);
      safety = proveSafety(ir, input.maxDepth ? { maxDepth: input.maxDepth } : {});
      reachability = safety.boundedFallback;
      // A bounded deadlock is liveness, not a safety violation: when the
      // unbounded prover certifies safety, surface the deadlock as a named
      // unknown alongside the proof instead of as a safety counterexample.
      const boundedCe = reachability?.counterexample ?? null;
      const ce = safety.counterexample
        ?? (safety.status === 'proven_unbounded' && boundedCe?.kind === 'deadlock' ? null : boundedCe);
      if (!ce && boundedCe?.kind === 'deadlock' && safety.status === 'proven_unbounded') {
        unknowns.push(`bounded search found a deadlock (liveness) at depth ${boundedCe.depth}; safety proof does not cover liveness`);
      }
      if (ce) {
        stages.push(stage('reachability', 1, 'counterexample',
          `Reachability (bounded): ${ce.kind} counterexample to ${ce.rule} in ${ce.depth} step(s) [${ce.steps.map((s) => s.action).join(' -> ')}]${(safety.repair ?? reachability?.repair) ? `; minimal guard repair: add precondition ${(safety.repair ?? reachability!.repair)!.guard} to ${(safety.repair ?? reachability!.repair)!.action} (eliminates=${(safety.repair ?? reachability!.repair)!.eliminatesCounterexample}, keepsValid=${(safety.repair ?? reachability!.repair)!.keepsValidStatesReachable})` : '; no repair found'}.`,
          `قابلية الوصول (محدودة): مثال مضاد (${ce.kind}) ضد ${ce.rule} في ${ce.depth} خطوة [${ce.steps.map((s) => s.action).join(' ← ')}]${(safety.repair ?? reachability?.repair) ? `؛ الإصلاح الأدنى: أضف شرط ${(safety.repair ?? reachability!.repair)!.guard} إلى ${(safety.repair ?? reachability!.repair)!.action}` : '؛ لا إصلاح وُجد'}.`,
          { counterexample: ce, repair: safety.repair ?? reachability?.repair ?? null, exploredStates: reachability?.exploredStates ?? 0, truncated: reachability?.truncated ?? false, certificate: reachability?.certificate ?? null, unboundedStatus: safety.status, boundedOnly: false }));
      } else if (safety.status === 'proven_unbounded') {
        stages.push(stage('reachability', 1, 'ok',
          `Reachability: proven_unbounded — inductive invariant certificate (Base/Step/Safe checked exactly over BigInt rationals, actions: ${safety.certificate?.actionsCovered.join(', ') ?? ''}); bounded cross-check explored ${reachability?.exploredStates ?? 0} states. Certificate is machine-checkable, still verified:false — you verify.`,
          `قابلية الوصول: سلامة غير محدودة مُثبتة — شهادة ثابت استقرائي (الأساس/الخطوة/الأمان فُحصت بدقة)؛ الشهادة قابلة للفحص آلياً وتبقى غير مُتحقَّق منها — أنت المُتحقِّق.`,
          { unboundedStatus: safety.status, invariant: safety.invariant, certificate: safety.certificate, provedSafeUpToDepth: reachability?.provedSafeUpToDepth ?? null, exploredStates: reachability?.exploredStates ?? 0, boundedOnly: false }));
      } else if (reachability && reachability.provedSafeUpToDepth !== null) {
        stages.push(stage('reachability', 1, 'ok',
          `Reachability (bounded): no counterexample up to depth ${reachability.provedSafeUpToDepth} (${reachability.exploredStates} states explored${reachability.truncated ? ', truncated — beyond the bound is unknown' : ''}). Bounded claim only; unbounded prover inconclusive (${safety.unknownReasons.join('; ') || 'unknown'}) — not unbounded safety.`,
          `قابلية الوصول (محدودة): لا مثال مضاد حتى عمق ${reachability.provedSafeUpToDepth} (${reachability.exploredStates} حالة${reachability.truncated ? '، مقطوع — ما بعد الحد مجهول' : ''}). ادعاء محدود فقط، لا سلامة غير محدودة.`,
          { provedSafeUpToDepth: reachability.provedSafeUpToDepth, exploredStates: reachability.exploredStates, exploredTransitions: reachability.exploredTransitions, truncated: reachability.truncated, certificate: reachability.certificate, unboundedStatus: safety.status, unknownReasons: safety.unknownReasons, boundedOnly: false }));
        if (reachability.truncated) unknowns.push('reachability search truncated: beyond explored bound unknown');
      } else {
        unknowns.push('reachability undecided within bound');
        stages.push(stage('reachability', 1, 'unknown',
          `Reachability: undecided — unbounded prover unknown (${safety.unknownReasons.join('; ') || 'inconclusive'}), bounded explored ${reachability?.exploredStates ?? 0} states — unknown, not safe.`,
          `قابلية الوصول: غير محسومة — المُبرهن غير المحدود مجهول، والمحدود استكشف ${reachability?.exploredStates ?? 0} حالة — مجهول، لا آمن.`,
          { exploredStates: reachability?.exploredStates ?? 0, truncated: reachability?.truncated ?? false, unboundedStatus: safety.status, unknownReasons: safety.unknownReasons, boundedOnly: false }));
      }
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e);
      unknowns.push(`spec unparseable: ${error}`);
      stages.push(stage('reachability', 1, 'unknown',
        `Reachability: spec did not compile (${error}) — nothing proved, unknown stays unknown.`,
        `قابلية الوصول: المواصفة لم تُترجم (${error}) — لا برهان، والمجهول يبقى مجهولاً.`,
        { error, boundedOnly: false }));
    }
  } else {
    stages.push(skippedNoInput('reachability', 1, 'system spec'));
  }

  // ---- Pillar 4: realization + round-trip -------------------------------
  if (haltedAt) {
    stages.push(skippedConflict('round_trip', 4, haltedAt, hasRealization));
  } else if (hasRealization) {
    const seed = input.rootOrText!.trim();
    rewrite = ROOT_RE.test(seed)
      ? rewriteWithProof(composeFluentTextFromRoot(seed.replace(/ـ/g, '-')))
      : rewriteWithProof(seed);
    if (!rewrite.bundle) {
      unknowns.push('realization: no algebraic bundle generated from input');
      stages.push(stage('round_trip', 4, 'unknown',
        'Round-trip: no algebraic bundle could be generated — nothing realized, nothing claimed.',
        'التكافؤ الدلالي: لم تُولَّد حزمة جبرية — لا تحقيق ولا ادعاء.',
        { semanticDiff: rewrite.semanticDiff, equivalent: false }));
    } else {
      stages.push(stage('round_trip', 4, rewrite.semanticDiff === 0 ? 'ok' : 'drift',
        `Round-trip: semanticDiff=${rewrite.semanticDiff} across 5 Balagha registers (AR+EN)${rewrite.semanticDiff > 0 ? ' — drift pinpointed per register, reported not hidden' : ''}.`,
        `التكافؤ الدلالي: الفرق الدلالي=${rewrite.semanticDiff} في السجلات البلاغية الخمسة (عربي+إنجليزي)${rewrite.semanticDiff > 0 ? ' — الانحراف محدّد لكل سجل، معروض لا مخفي' : ''}.`,
        {
          semanticDiff: rewrite.semanticDiff, equivalent: rewrite.equivalent,
          registers: rewrite.registers.map((r) => ({
            register: r.register, semanticDiff: r.semanticDiff,
            diffs: [...r.diffsAr, ...r.diffsEn].map((d) => ({ kind: d.kind, detail: d.detail, detailAr: d.detailAr })),
          })),
          arabicText: rewrite.bundle.registers[rewrite.bundle.defaultRegister].arabicText,
          englishText: rewrite.bundle.registers[rewrite.bundle.defaultRegister].englishText,
        }));
    }
  } else {
    stages.push(skippedNoInput('round_trip', 4, 'root or text for realization'));
  }

  const furqanQuestions = (tabayyun?.taarud ?? []).map((t) => ({
    questionEn: t.furqan.questionEn, questionAr: t.furqan.questionAr, sources: t.furqan.sources,
  }));
  const traceEn = stages.map((s) => `P${s.pillarNumber} ${s.pillar}: ${s.status} — ${s.summaryEn}`);
  const traceAr = stages.map((s) => `الركن ${s.pillarNumber} ${s.pillar}: ${s.status} — ${s.summaryAr}`);
  const status = haltedAt ? 'halted' : 'completed';
  return {
    status, haltedAt, stages, tabayyun, exact, reachability, safety, rewrite,
    furqanQuestions, unknowns, traceEn, traceAr,
    summaryEn: haltedAt
      ? `Unified pipeline halted at ${haltedAt}: ${stages.find((s) => s.pillar === haltedAt)?.summaryEn ?? ''} Downstream stages skipped — no proof claimed on conflicting facts.${furqanQuestions.length ? ` Furqan: ${furqanQuestions[0].questionEn}` : ''} Unverified — you verify.`
      : `Unified pipeline completed: ${stages.map((s) => `${s.pillar}=${s.status}`).join(', ')}.${unknowns.length ? ` Unknowns named: ${unknowns.length}.` : ''} Unverified — you verify.`,
    summaryAr: haltedAt
      ? `توقّف المسار الموحّد عند ${haltedAt}: ${stages.find((s) => s.pillar === haltedAt)?.summaryAr ?? ''} المراحل اللاحقة تُخطّيت — لا برهان على حقائق متعارضة.${furqanQuestions.length ? ` الفُرْقَان: ${furqanQuestions[0].questionAr}` : ''} غير مُتحقَّق منه — أنت المُتحقِّق.`
      : `اكتمل المسار الموحّد: ${stages.map((s) => `${s.pillar}=${s.status}`).join('، ')}.${unknowns.length ? ` مجهولات مسمّاة: ${unknowns.length}.` : ''} غير مُتحقَّق منه — أنت المُتحقِّق.`,
    verified: false,
  };
}

// ---------------------------------------------------------------------------
// Explicit chat route parsing. Only an explicit prefix
// (Unified: / Pipeline: / وحّد: / وحد:) or an unambiguous combined
// multi-source + system-spec input routes here; a lone spec, lone
// sources, lone exact query or lone root keep their existing routes.
//
//   Unified:
//   Source A: Rain causes flood.
//   Source B: Rain causes flood.
//   Exact: x = 1/3 + 1/6
//   Root: ع-ل-م
//   Spec:
//   Entity Vault: state:enum[open,sealed], gold:number[0..100]
//   Action seal(v: Vault): when v.state == open then v.state = sealed
//   ...
// ---------------------------------------------------------------------------

const PREFIX_RE = /^\s*(?:unified|pipeline|وحّد|وحد|المسار\s+الموحّد|المسار\s+الموحد)\s*[:：]\s*/i;
const HEADER_RE = /^\s*(?:source|مصدر)\s+([^:：\n]{1,60}?)\s*[:：]\s*(.*)$/i;
const SECTION_RE = /^\s*(exact|spec|system|root|text|realize|حساب|نظام|مواصفة|جذر|نص)\s*[:：]\s*(.*)$/i;

export function parseUnifiedPipelineRequest(raw: string): UnifiedPipelineInput | null {
  const text = raw.trim();
  const prefix = text.match(PREFIX_RE);
  const body = prefix ? text.slice(prefix[0].length) : text;
  // Single-line pipe form: Unified: Source A: ... | Exact: ... | Root: ...
  const lines = body.includes('\n') || !body.includes(' | ')
    ? body.split('\n')
    : body.split(/\s*\|\s*/);

  const sources: { name: string; text: string }[] = [];
  const exactLines: string[] = [];
  const specLines: string[] = [];
  let rootOrText = '';
  let current: { kind: 'source' | 'exact' | 'spec' | 'root'; buf: string[]; name?: string } | null = null;
  const flush = () => {
    if (!current) return;
    const joined = current.buf.join('\n').trim();
    if (current.kind === 'source' && joined) sources.push({ name: current.name!, text: joined });
    else if (current.kind === 'exact' && joined) exactLines.push(joined);
    else if (current.kind === 'spec' && joined) specLines.push(joined);
    else if (current.kind === 'root' && joined) rootOrText = joined;
    current = null;
  };

  for (const line of lines) {
    const src = line.match(HEADER_RE);
    const sec = src ? null : line.match(SECTION_RE);
    if (src) {
      flush();
      current = { kind: 'source', name: src[1].trim(), buf: src[2] ? [src[2]] : [] };
    } else if (sec) {
      flush();
      const key = sec[1].toLowerCase();
      const kind = ['exact', 'حساب'].includes(key) ? 'exact'
        : ['spec', 'system', 'نظام', 'مواصفة'].includes(key) ? 'spec' : 'root';
      current = { kind, buf: sec[2] ? [sec[2]] : [] };
    } else if (current) {
      current.buf.push(line);
    } else if (prefix && line.trim() && !rootOrText) {
      // Bare line right after an explicit prefix: realization text/root.
      current = { kind: 'root', buf: [line] };
    }
  }
  flush();

  const input: UnifiedPipelineInput = {
    ...(sources.length ? { sources } : {}),
    ...(exactLines.length ? { exactSystem: exactLines.join('\n') } : {}),
    ...(specLines.length ? { spec: specLines.join('\n') } : {}),
    ...(rootOrText ? { rootOrText } : {}),
  };
  if (prefix) {
    return (sources.length || exactLines.length || specLines.length || rootOrText) ? input : null;
  }
  // No prefix: only the unambiguous combined shape (multi-source + spec)
  // routes here; anything else belongs to its existing route.
  return sources.length >= 2 && specLines.length ? input : null;
}
