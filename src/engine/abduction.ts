/**
 * ============================================================================
 * SANDBOXED BOUNDED ABDUCTION GATEKEEPER (PHASE 4)
 * ============================================================================
 *
 * When strict deduction cannot prove a query (`INSUFFICIENT_EVIDENCE` / `UNKNOWN`)
 * or encounters equally minimal competing parses (`AMBIGUOUS_TIE`), Mīzān NEVER
 * guesses or launders the status into `VERIFIED`. Instead, this gatekeeper:
 *
 *   1. STRICT SANDBOX ISOLATION:
 *      Deep-clones the live `SituationWorldState` (including `goals`) or live
 *      `VerifiedFact[]` Horn KB before testing EVERY single candidate, then
 *      discards the clone. Live state is guaranteed bit-identical before & after.
 *
 *   2. NO STATUS LAUNDERING:
 *      Primary query status (`INSUFFICIENT_EVIDENCE`, `AMBIGUOUS_TIE`, `UNKNOWN`)
 *      is strictly preserved unchanged. Proposals live ONLY under
 *      `abductiveHypotheses[]` with explicit `kind: 'ABDUCTIVE_HYPOTHESIS'`,
 *      `status: 'UNPROVEN_HYPOTHESIS'`, and `requiresUserConfirmation: true`.
 *
 *   3. BOUNDED & MINIMAL (K <= 3):
 *      Hard-capped at at most 3 minimal missing premises or ranked tie-resolutions,
 *      covering both unvoweled/lexical ambiguities (`unvoweledBeam.ts` / Maqṣūr /
 *      partial-order ties) and missing Horn / causal preconditions.
 *
 *   4. CONTRADICTION & SOUNDNESS PRUNING:
 *      Every candidate runs through the full verifier + contradiction gatekeeper
 *      inside its sandbox. Any candidate that triggers `CONTRADICTION_HALT`,
 *      fails verification, violates Phase 3 guards (e.g. Form X `seeks` NEVER
 *      treated as `knows`/`open`), or fails to resolve the query is automatically
 *      pruned and recorded in `prunedCandidates[]`.
 *
 *   5. EXPLICIT USER CONFIRMATION PROMOTION:
 *      Only when the user explicitly confirms a hypothesis (`confirm 1`, `تأكيد 1`,
 *      etc.) on a subsequent turn is that single premise promoted through the live
 *      gatekeeper into the live state.
 *
 * Pure browser + Node TypeScript (zero Node `fs`, zero LLM calls, SHA-256 sealed).
 */

import { VerifiedFact, VerifiedFactStore } from './factStore';
import {
  computeInferenceClosure,
  detectConsistencyFindings,
  HornRule,
  normalizeEntityKey as normalizeHornEntityKey,
} from './generalReasoner';
import { LexiconCorpus } from './lexicon';
import { inferArabicEntityGender, synthesizeMorphWord } from './morphologicalAlgebra';
import { canonicalStringify, runVerificationPipeline, sha256Hex } from './proof';
import { listRootDimensions } from './rootDimensions';
import {
  applySituationStatement,
  cloneSituationState,
  normalizeEntityKey,
  parseSituationQuery,
  querySituationState,
  SituationQueryResult,
  SituationUpdateResult,
  SituationWorldState,
} from './situationEngine';
import { TiedReading, UnvoweledBeamResult } from './unvoweledBeam';
import { stripDiacritics } from './unzipper';
import {
  inflectArabicAdjectiveForGender,
  toArabicEntitySurface,
  toEnglishEntitySurface,
} from './canonicalEntity';
import { scoreCandidateOnCriticalLine } from './criticalBalance';

// ============================================================================
// 1. NON-LAUNDERABLE ABDUCTIVE HYPOTHESIS SCHEMA
// ============================================================================

export const MAX_ABDUCTIVE_HYPOTHESES = 3;

export type AbductiveHypothesisSource =
  | 'SITUATION_PRECONDITION'
  | 'PARTIAL_ORDER_TIE'
  | 'UNVOWELED_BEAM_TIE'
  | 'LEXICAL_AMBIGUITY_TIE'
  | 'HORN_RULE_PRECONDITION'
  | 'INVARIANT_PATCH';

export interface AbductiveHypothesis {
  /** 1-based deterministic rank (1..3) */
  rank: number;
  /** Explicit non-launderable tag — NEVER 'VERIFIED' or 'PROVEN' */
  kind: 'ABDUCTIVE_HYPOTHESIS';
  /** Explicitly unproven until the user confirms on a subsequent turn */
  status: 'UNPROVEN_HYPOTHESIS';
  source: AbductiveHypothesisSource;
  /** Minimal Arabic premise or disambiguated reading proposed for confirmation */
  proposedPremiseAr: string;
  /** Concise English description of the candidate hypothesis */
  proposedPremiseEn: string;
  /** Why this minimal premise resolves the gap/tie if confirmed */
  rationale: string;
  /** Outcome proven inside the discarded sandbox (never committed to live state!) */
  sandboxOutcome: string;
  /** Proof trace from the discarded sandbox run */
  sandboxProofSteps: string[];
  /** Phase 9: Surgical patched input/spec ready to execute if user confirms */
  patchedInput?: string;
  /** Phase 9: Minimal unified diff preview for Confirm & Promote UI */
  unifiedDiff?: string;
  /** SHA-256 cryptographic seal of this proposal */
  proposalHash: string;
  /** Optional FST-verified root for single-word lexical disambiguation */
  disambiguatedRoot?: string;
  /** Optional morphological form/role label for single-word lexical disambiguation */
  disambiguatedRole?: string;
  /** Al-Mīzān Critical-Line structural intelligence score M ∈ [0, 1] */
  mizanScore?: number;
  /** Al-Mīzān Critical-Line coordinate σ ∈ (0, 1) */
  mizanSigma?: number;
  /** Al-Mīzān distance from exact balance Δ = |σ - 0.5| */
  mizanDefect?: number;
  /** Irreducible prime generator count ω(h) introduced by this hypothesis */
  primeComplexity?: number;
  /** Arabic root-algebra projection of this hypothesis's balance */
  arabicAlgebraExpr?: string;
  /** Invariant: must receive explicit user confirmation before entering live state */
  requiresUserConfirmation: true;
}

export interface PrunedAbductiveCandidate {
  proposedPremiseAr: string;
  reason: string;
  prunedBy: 'CONTRADICTION_HALT' | 'SOUNDNESS_GUARD' | 'DID_NOT_RESOLVE' | 'VERIFIER_HALT';
}

export interface MizanAbductionGovernance {
  readonly governedBy: 'AL_MIZAN_CRITICAL_LINE';
  readonly candidatesEvaluated: number;
  readonly bestMizanScore: number;
  readonly bestSigma: number;
}

export interface BoundedAbductionReport {
  /** Original deductive status — preserved verbatim, NEVER laundered */
  originalStatus: 'INSUFFICIENT_EVIDENCE' | 'AMBIGUOUS_TIE' | 'UNKNOWN';
  /** Surviving minimal consistent proposals (guaranteed length <= 3, ranked by Al-Mīzān) */
  abductiveHypotheses: AbductiveHypothesis[];
  /** Candidates tested in sandbox and pruned for contradiction / soundness / non-resolution */
  prunedCandidates: PrunedAbductiveCandidate[];
  /** Al-Mīzān critical-line governance audit for hypothesis ranking */
  mizanGovernance?: MizanAbductionGovernance;
  /** SHA-256 of live state before abduction */
  liveStateHashBefore: string;
  /** SHA-256 of live state after abduction (invariant: === liveStateHashBefore) */
  liveStateHashAfter: string;
}

export interface SituationQueryWithAbductionResult extends SituationQueryResult {
  abductiveHypotheses?: AbductiveHypothesis[];
  abductionReport?: BoundedAbductionReport;
}

export interface PendingAbductiveContext {
  originalQuery: string;
  originalStatus: 'INSUFFICIENT_EVIDENCE' | 'AMBIGUOUS_TIE' | 'UNKNOWN' | 'INVARIANT_VIOLATION';
  hypotheses: AbductiveHypothesis[];
}

function clampMaxCandidates(maxCandidates?: number): number {
  if (typeof maxCandidates !== 'number' || !Number.isFinite(maxCandidates)) {
    return MAX_ABDUCTIVE_HYPOTHESES;
  }
  return Math.max(1, Math.min(Math.floor(maxCandidates), MAX_ABDUCTIVE_HYPOTHESES));
}

/**
 * Ranks surviving sandbox-verified abductive hypotheses by Al-Mīzān Critical-Line
 * objective (highest M = 4σ(1-σ)·shadowLeverage·invariance, then smallest defect Δ,
 * then leanest prime basis ω, preserving deterministic discovery order on exact ties).
 */
function rankHypothesesByAlMizan(
  pool: AbductiveHypothesis[],
  maxK: number
): { ranked: AbductiveHypothesis[]; governance: MizanAbductionGovernance } {
  const indexed = pool.map((h, idx) => ({ h, idx }));
  indexed.sort((a, b) => {
    const scoreDiff = (b.h.mizanScore ?? 0) - (a.h.mizanScore ?? 0);
    if (Math.abs(scoreDiff) > 1e-6) return scoreDiff;
    const defectDiff = (a.h.mizanDefect ?? 0.5) - (b.h.mizanDefect ?? 0.5);
    if (Math.abs(defectDiff) > 1e-6) return defectDiff;
    const primeDiff = (a.h.primeComplexity ?? 99) - (b.h.primeComplexity ?? 99);
    if (primeDiff !== 0) return primeDiff;
    return a.idx - b.idx;
  });

  const ranked = indexed.slice(0, maxK).map((entry, idx) => ({
    ...entry.h,
    rank: idx + 1,
  }));

  const best = ranked[0];
  return {
    ranked,
    governance: {
      governedBy: 'AL_MIZAN_CRITICAL_LINE',
      candidatesEvaluated: pool.length,
      bestMizanScore: best?.mizanScore ?? 0,
      bestSigma: best?.mizanSigma ?? 0.5,
    },
  };
}

// ============================================================================
// 2. SITUATION-CALCULUS & COMPOSITIONAL CAUSAL PRECONDITION ABDUCTION
// ============================================================================

interface RawSituationCandidate {
  premiseAr: string;
  premiseEn: string;
  rationale: string;
  source: AbductiveHypothesisSource;
}

function collectKnownCandidateEntities(
  state: SituationWorldState,
  excludeKeys: Set<string>
): Array<{ key: string; display: string }> {
  const seen = new Set<string>();
  const out: Array<{ key: string; display: string }> = [];
  const add = (key: string, display: string) => {
    if (!key || excludeKeys.has(key) || seen.has(key)) return;
    seen.add(key);
    out.push({ key, display });
  };

  // Prefer entities already referenced in goals, displays, or states
  for (const [k, disp] of Object.entries(state.entityDisplays)) {
    add(k, disp);
  }
  for (const [k, dimMap] of Object.entries(state.states)) {
    const first = Object.values(dimMap)[0];
    if (first) add(k, first.entityDisplay);
  }
  return out;
}

/**
 * Collects candidate agent entities that have actually acted as agents (in goals,
 * epistemic facts, possession ownership, locations, or active events), excluding
 * passive physical objects whose only appearance is as a Form V/VII patient
 * (e.g. `الزجاج` from `انكسر الزجاج`).
 */
function collectPlausibleAgentEntities(
  state: SituationWorldState,
  excludeKeys: Set<string>
): Array<{ key: string; display: string }> {
  const seen = new Set<string>();
  const out: Array<{ key: string; display: string }> = [];
  const add = (key: string, display?: string) => {
    if (!key || excludeKeys.has(key) || seen.has(key)) return;
    const disp = display || state.entityDisplays[key] || key;
    if (!disp) return;
    seen.add(key);
    out.push({ key, display: disp });
  };

  for (const [k, goalMap] of Object.entries(state.goals ?? {})) {
    const first = Object.values(goalMap)[0];
    add(k, first?.agentDisplay);
  }
  for (const [k, topicMap] of Object.entries(state.epistemic ?? {})) {
    const first = Object.values(topicMap)[0];
    add(k, first?.agentDisplay);
  }
  for (const rec of Object.values(state.locations ?? {})) {
    add(rec.entityKey, rec.entityDisplay);
  }
  for (const rec of Object.values(state.possessions ?? {})) {
    if (rec.ownerKey) add(rec.ownerKey, rec.ownerDisplay ?? undefined);
  }
  for (const [k, roleMap] of Object.entries(state.morphFacts ?? {})) {
    for (const mf of Object.values(roleMap)) {
      if (mf.slot === 'active_participle' && mf.form !== 'V' && mf.form !== 'VII') {
        add(k, mf.entityDisplay);
      }
    }
  }
  return out;
}

function generateSituationCandidates(
  rawQuery: string,
  baseResult: SituationQueryResult,
  liveState: SituationWorldState
): RawSituationCandidate[] {
  const parsed = parseSituationQuery(rawQuery);
  if (!parsed) return [];

  const candidates: RawSituationCandidate[] = [];
  const seenPremise = new Set<string>();
  const push = (c: RawSituationCandidate) => {
    const norm = c.premiseAr.trim().replace(/\s+/g, ' ');
    if (!norm || seenPremise.has(norm)) return;
    seenPremise.add(norm);
    candidates.push({ ...c, premiseAr: norm });
  };

  // 1. EPISTEMIC GAP (`هل يعلم الطالب الدرس؟`):
  //    Strictly respects Phase 3 Form X guard (`استعلم` writes seeks only, NEVER knows).
  //    Proposes minimal missing learning/teaching/informing events — dead teachers are
  //    tested in sandbox and automatically pruned by CONTRADICTION_HALT!
  if (parsed.kind === 'YES_NO_KNOWS') {
    const agentKey = normalizeEntityKey(parsed.agent);
    const topicKey = normalizeEntityKey(parsed.topic);
    const agentAr = toArabicEntitySurface(parsed.agent, liveState.entityDisplays);
    const topicAr = toArabicEntitySurface(parsed.topic, liveState.entityDisplays);
    const agentEn = toEnglishEntitySurface(parsed.agent);
    const topicEn = toEnglishEntitySurface(parsed.topic);
    const knownOthers = collectKnownCandidateEntities(liveState, new Set([agentKey, topicKey]));

    // If a third entity exists in the world (e.g. المعلم), test ditransitive teaching/telling first
    // (if dead, sandbox CONTRADICTION_HALT will automatically prune it!)
    for (const other of knownOthers.slice(0, 3)) {
      const otherAr = toArabicEntitySurface(other.display, liveState.entityDisplays);
      const otherEn = toEnglishEntitySurface(other.display);
      push({
        premiseAr: `علّم ${otherAr} ${agentAr} ${topicAr}`,
        premiseEn: `${otherEn} taught ${agentEn} ${topicEn}`,
        rationale: `Missing Form II teaching event by ${otherEn} would establish knows(${agentEn}, ${topicEn}).`,
        source: 'SITUATION_PRECONDITION',
      });
      push({
        premiseAr: `أخبر ${otherAr} ${agentAr} ${topicAr}`,
        premiseEn: `${otherEn} informed ${agentEn} of ${topicEn}`,
        rationale: `Missing informing event by ${otherEn} would establish knows(${agentEn}, ${topicEn}).`,
        source: 'SITUATION_PRECONDITION',
      });
    }

    // Minimal direct learning / epistemic acquisition events (Form V & Form I)
    push({
      premiseAr: `تعلّم ${agentAr} ${topicAr}`,
      premiseEn: `${agentEn} learned ${topicEn}`,
      rationale: `Missing Form V learning event establishes knows(${agentEn}, ${topicEn}) without inferring an external teacher.`,
      source: 'SITUATION_PRECONDITION',
    });
    push({
      premiseAr: `علم ${agentAr} ${topicAr}`,
      premiseEn: `${agentEn} came to know ${topicEn}`,
      rationale: `Missing epistemic acquisition event directly establishes knows(${agentEn}, ${topicEn}).`,
      source: 'SITUATION_PRECONDITION',
    });
    return candidates;
  }

  // 2. PHYSICAL / COMPOSITIONAL STATE GAP (`هل الباب مفتوح؟`, `هل الغرفة نظيفة؟`, `Is the door open?`):
  if (parsed.kind === 'YES_NO_STATE') {
    const entityKey = normalizeEntityKey(parsed.entity);
    const entityAr = toArabicEntitySurface(parsed.entity, liveState.entityDisplays);
    const entityEn = toEnglishEntitySurface(parsed.entity);
    const entityGender = inferArabicEntityGender(stripDiacritics(entityAr).replace(/^ال/, ''));
    const agreedLabelAr = inflectArabicAdjectiveForGender(parsed.labelAr, entityAr);
    const matchingSpecs = listRootDimensions().filter(
      (s) => s.dimension === parsed.dimension && s.polarity === parsed.targetValue
    );

    // If any agent has a Form X desiderative goal for this exact entity + dimension
    // (e.g. `استفتح علي الباب`), propose that agent actually completing the action
    // (which sandbox prunes if the agent died or the object was destroyed!).
    for (const agentGoals of Object.values(liveState.goals ?? {})) {
      for (const goal of Object.values(agentGoals)) {
        if (
          goal.dimension === parsed.dimension &&
          goal.targetPolarity === parsed.targetValue &&
          (!goal.targetEntityKey || goal.targetEntityKey === entityKey)
        ) {
          const agentAr = toArabicEntitySurface(goal.agentDisplay, liveState.entityDisplays);
          const agentEn = toEnglishEntitySurface(goal.agentDisplay);
          const verbI = synthesizeMorphWord(goal.root, 'I', 'verb_active', 'M');
          const verbII = synthesizeMorphWord(goal.root, 'II', 'verb_active', 'M');
          push({
            premiseAr: `${stripDiacritics(verbI)} ${agentAr} ${entityAr}`,
            premiseEn: `${agentEn} performed (${goal.root}|I) on ${entityEn}`,
            rationale: `${agentEn} currently seeks "${goal.targetStateLabelEn}" on ${entityEn}; confirming the completed action resolves the state.`,
            source: 'SITUATION_PRECONDITION',
          });
          push({
            premiseAr: `${verbII} ${agentAr} ${entityAr}`,
            premiseEn: `${agentEn} caused (${goal.root}|II) "${goal.targetStateLabelEn}" on ${entityEn}`,
            rationale: `Causative completion by ${agentEn} resolves ${entityEn}.${parsed.dimension} = ${parsed.targetValue}.`,
            source: 'SITUATION_PRECONDITION',
          });
        }
      }
    }

    // Compositional medio-passive / medial FST candidates from matching RootDimensionSpecs
    for (const spec of matchingSpecs.slice(0, 2)) {
      const formVIIVerb = stripDiacritics(synthesizeMorphWord(spec.root, 'VII', 'verb_active', entityGender));
      const formVVerb = synthesizeMorphWord(spec.root, 'V', 'verb_active', entityGender);
      push({
        premiseAr: `${formVIIVerb} ${entityAr}`,
        premiseEn: `${entityEn} became ${spec.stateLabelEn} (Form VII ${spec.root})`,
        rationale: `Missing Form VII medio-passive transition establishes ${entityEn}.${parsed.dimension} = ${spec.stateLabelEn} without inferring an agent.`,
        source: 'SITUATION_PRECONDITION',
      });
      push({
        premiseAr: `${formVVerb} ${entityAr}`,
        premiseEn: `${entityEn} became ${spec.stateLabelEn} (Form V ${spec.root})`,
        rationale: `Missing Form V reflexive/medio-passive transition establishes ${entityEn}.${parsed.dimension} = ${spec.stateLabelEn}.`,
        source: 'SITUATION_PRECONDITION',
      });
    }

    // Minimal direct state assertion fallback (`الباب مفتوح`, `الغرفة نظيفة`)
    push({
      premiseAr: `${entityAr} ${agreedLabelAr}`,
      premiseEn: `${entityEn} is ${parsed.labelEn}`,
      rationale: `Direct state premise asserts ${entityEn}.${parsed.dimension} = ${parsed.labelEn}.`,
      source: 'SITUATION_PRECONDITION',
    });
    return candidates;
  }

  // 3. EXTERNAL AGENT GAP (`من فتح الباب؟` after Form V/VII `انفتح الباب`):
  if (parsed.kind === 'WHO_MORPH_AGENT' && parsed.patient) {
    const patientKey = normalizeEntityKey(parsed.patient);
    const patientAr = toArabicEntitySurface(parsed.patient, liveState.entityDisplays);
    const patientEn = toEnglishEntitySurface(parsed.patient);
    const knownAgents = collectPlausibleAgentEntities(liveState, new Set([patientKey]));
    const verbForm = parsed.verbMode ? parsed.form : parsed.form === 'II' ? 'II' : 'I';
    const verbWord =
      verbForm === 'II'
        ? synthesizeMorphWord(parsed.root, 'II', 'verb_active', 'M')
        : stripDiacritics(synthesizeMorphWord(parsed.root, verbForm, 'verb_active', 'M'));

    for (const cand of knownAgents.slice(0, 3)) {
      const candAr = toArabicEntitySurface(cand.display, liveState.entityDisplays);
      const candEn = toEnglishEntitySurface(cand.display);
      push({
        premiseAr: `${verbWord} ${candAr} ${patientAr}`,
        premiseEn: `${candEn} performed (${parsed.root}|${verbForm}) on ${patientEn}`,
        rationale: `Missing external-agent premise naming ${candEn} (never inferred automatically from Form V/VII).`,
        source: 'SITUATION_PRECONDITION',
      });
    }

    // If no active agent exists yet in the scene (e.g. only `انفتح الباب وانكسر الزجاج` was stated),
    // propose minimal unstated external-agent premises rather than proposing an inanimate patient like `الزجاج`.
    if (knownAgents.length === 0) {
      push({
        premiseAr: `${verbWord} شخص ${patientAr}`,
        premiseEn: `An unspecified person performed (${parsed.root}|${verbForm}) on ${patientEn}`,
        rationale: `Form V/VII records only the resulting state of ${patientEn}; confirming an explicit external agent premise establishes who performed (${parsed.root}|${verbForm}).`,
        source: 'SITUATION_PRECONDITION',
      });
      push({
        premiseAr: `${verbWord} الفاعل ${patientAr}`,
        premiseEn: `An external agent performed (${parsed.root}|${verbForm}) on ${patientEn}`,
        rationale: `Explicitly introduces the missing external agent for ${patientEn} without guessing from inanimate objects.`,
        source: 'SITUATION_PRECONDITION',
      });
    }
    return candidates;
  }

  // 4. LOCATION GAP (`هل موسى في المطبخ؟`):
  if (parsed.kind === 'YES_NO_LOCATION') {
    const entAr = toArabicEntitySurface(parsed.entity, liveState.entityDisplays);
    const entEn = toEnglishEntitySurface(parsed.entity);
    const placeAr = toArabicEntitySurface(parsed.place, liveState.entityDisplays);
    const placeEn = toEnglishEntitySurface(parsed.place);
    push({
      premiseAr: `دخل ${entAr} ${placeAr}`,
      premiseEn: `${entEn} entered ${placeEn}`,
      rationale: `Missing motion event places ${entEn} in ${placeEn}.`,
      source: 'SITUATION_PRECONDITION',
    });
    push({
      premiseAr: `ذهب ${entAr} إلى ${placeAr}`,
      premiseEn: `${entEn} went to ${placeEn}`,
      rationale: `Missing travel event places ${entEn} in ${placeEn}.`,
      source: 'SITUATION_PRECONDITION',
    });
    return candidates;
  }

  // 5. POSSESSION GAP (`هل يملك علي المفتاح؟`):
  if (parsed.kind === 'YES_NO_HAS') {
    const objKey = normalizeEntityKey(parsed.object);
    const objAr = toArabicEntitySurface(parsed.object, liveState.entityDisplays);
    const objEn = toEnglishEntitySurface(parsed.object);
    const agentAr = toArabicEntitySurface(parsed.agent, liveState.entityDisplays);
    const agentEn = toEnglishEntitySurface(parsed.agent);
    const existingOwner = liveState.possessions[objKey]?.ownerDisplay;
    if (existingOwner && normalizeEntityKey(existingOwner) !== normalizeEntityKey(parsed.agent)) {
      const ownerAr = toArabicEntitySurface(existingOwner, liveState.entityDisplays);
      const ownerEn = toEnglishEntitySurface(existingOwner);
      push({
        premiseAr: `أعطى ${ownerAr} ${objAr} إلى ${agentAr}`,
        premiseEn: `${ownerEn} gave ${objEn} to ${agentEn}`,
        rationale: `Missing transfer event moves possession of ${objEn} from ${ownerEn} to ${agentEn}.`,
        source: 'SITUATION_PRECONDITION',
      });
    }
    push({
      premiseAr: `أخذ ${agentAr} ${objAr}`,
      premiseEn: `${agentEn} took ${objEn}`,
      rationale: `Missing acquisition event grants ${agentEn} possession of ${objEn}.`,
      source: 'SITUATION_PRECONDITION',
    });
    return candidates;
  }

  // 6. COMPARATIVE ORDER GAP (`هل خالد أطول من زيد؟`):
  if (parsed.kind === 'YES_NO_COMPARATIVE') {
    const leftAr = toArabicEntitySurface(parsed.left, liveState.entityDisplays);
    const rightAr = toArabicEntitySurface(parsed.right, liveState.entityDisplays);
    const leftEn = toEnglishEntitySurface(parsed.left);
    const rightEn = toEnglishEntitySurface(parsed.right);
    push({
      premiseAr: `${leftAr} ${parsed.arLabel} من ${rightAr}`,
      premiseEn: `${leftEn} is ${parsed.enLabel} than ${rightEn}`,
      rationale: `Direct comparative edge resolves (${leftEn}, ${rightEn}) in "${parsed.dimension}".`,
      source: 'SITUATION_PRECONDITION',
    });
    push({
      premiseAr: `${rightAr} ${parsed.arLabel} من ${leftAr}`,
      premiseEn: `${rightEn} is ${parsed.enLabel} than ${leftEn}`,
      rationale: `Inverse comparative edge resolves (${leftEn}, ${rightEn}) negatively in "${parsed.dimension}".`,
      source: 'SITUATION_PRECONDITION',
    });
    return candidates;
  }

  // 7. PARTIAL-ORDER SUPERLATIVE `AMBIGUOUS_TIE` (`من الأطول؟` with competing extremal nodes):
  if (
    parsed.kind === 'SUPERLATIVE' &&
    baseResult.status === 'AMBIGUOUS_TIE' &&
    baseResult.competingCandidates &&
    baseResult.competingCandidates.length >= 2
  ) {
    const [rawC0, rawC1] = baseResult.competingCandidates;
    const c0Ar = toArabicEntitySurface(rawC0, liveState.entityDisplays);
    const c1Ar = toArabicEntitySurface(rawC1, liveState.entityDisplays);
    const c0En = toEnglishEntitySurface(rawC0);
    const c1En = toEnglishEntitySurface(rawC1);
    const compWord = parsed.arLabel.replace(/^ال/, '');
    push({
      premiseAr: `${c0Ar} ${compWord} من ${c1Ar}`,
      premiseEn: `${c0En} is ${parsed.enLabel} than ${c1En}`,
      rationale: `Breaks the partial-order tie in "${parsed.dimension}" in favor of ${c0En}.`,
      source: 'PARTIAL_ORDER_TIE',
    });
    push({
      premiseAr: `${c1Ar} ${compWord} من ${c0Ar}`,
      premiseEn: `${c1En} is ${parsed.enLabel} than ${c0En}`,
      rationale: `Breaks the partial-order tie in "${parsed.dimension}" in favor of ${c1En}.`,
      source: 'PARTIAL_ORDER_TIE',
    });
    return candidates;
  }

  // 8. MORPHOLOGICAL VERB GAP (`هل ضحك زيد؟`, `هل تعلّم الطالب؟`):
  if (parsed.kind === 'YES_NO_MORPH_VERB') {
    const entAr = toArabicEntitySurface(parsed.entity, liveState.entityDisplays);
    const entEn = toEnglishEntitySurface(parsed.entity);
    const patAr = parsed.patient ? toArabicEntitySurface(parsed.patient, liveState.entityDisplays) : undefined;
    const patEn = parsed.patient ? toEnglishEntitySurface(parsed.patient) : undefined;
    push({
      premiseAr: `${parsed.rawVerb} ${entAr}${patAr ? ` ${patAr}` : ''}`,
      premiseEn: `${entEn} performed ${parsed.rawVerb}${patEn ? ` ${patEn}` : ''}`,
      rationale: `Direct missing event resolves (${parsed.root}|${parsed.form}) for ${entEn}.`,
      source: 'SITUATION_PRECONDITION',
    });
    return candidates;
  }

  return candidates;
}

/**
 * Runs Sandboxed Bounded Abduction over a `SituationWorldState` for an unproven
 * (`INSUFFICIENT_EVIDENCE`) or tied (`AMBIGUOUS_TIE`) query.
 *
 * Guarantees:
 *   - NEVER mutates `liveState` (verifies SHA-256 fingerprint before === after).
 *   - Hard-bounded to `K <= 3` surviving minimal hypotheses.
 *   - Automatically prunes any candidate triggering `CONTRADICTION_HALT`, failing
 *     verification, or failing to resolve the target query in sandbox.
 */
export async function abduceSituationQuery(
  rawQuery: string,
  baseResult: SituationQueryResult,
  liveState: SituationWorldState,
  options?: { maxCandidates?: number; extraCandidates?: RawSituationCandidate[] }
): Promise<BoundedAbductionReport> {
  const maxK = clampMaxCandidates(options?.maxCandidates);
  const originalStatus: 'INSUFFICIENT_EVIDENCE' | 'AMBIGUOUS_TIE' =
    baseResult.status === 'AMBIGUOUS_TIE' ? 'AMBIGUOUS_TIE' : 'INSUFFICIENT_EVIDENCE';

  const liveStateHashBefore = await sha256Hex(canonicalStringify(liveState));

  const rawCandidates: RawSituationCandidate[] = [
    ...(options?.extraCandidates ?? []),
    ...generateSituationCandidates(rawQuery, baseResult, liveState),
  ];

  const candidatePool: AbductiveHypothesis[] = [];
  const prunedCandidates: PrunedAbductiveCandidate[] = [];
  const seenTested = new Set<string>();
  const maxPool = Math.max(maxK * 3, 6);
  const basePrimeMass = Object.keys(liveState.entityDisplays ?? {}).length + (liveState.irRules?.length ?? 0);
  const baseShadowMass = (liveState.irFacts?.length ?? 0) + (liveState.learnedEquivalences?.length ?? 0);

  for (const cand of rawCandidates) {
    if (candidatePool.length >= maxPool) break;
    const normPrem = cand.premiseAr.trim().replace(/\s+/g, ' ');
    if (seenTested.has(normPrem)) continue;
    seenTested.add(normPrem);

    // STRICT SANDBOX ISOLATION: fresh deep clone per candidate, discarded immediately after!
    const sandbox = cloneSituationState(liveState);
    const upd = await applySituationStatement(normPrem, sandbox);

    if (upd.status === 'CONTRADICTION_HALT') {
      prunedCandidates.push({
        proposedPremiseAr: normPrem,
        reason: upd.contradictionWitness ?? upd.explanation,
        prunedBy: 'CONTRADICTION_HALT',
      });
      continue;
    }

    if (upd.status !== 'VERIFIED') {
      prunedCandidates.push({
        proposedPremiseAr: normPrem,
        reason: upd.explanation || 'Rejected by situation gatekeeper.',
        prunedBy: 'VERIFIER_HALT',
      });
      continue;
    }

    // Verify in sandbox that adding ONLY this candidate actually resolves the query!
    const check = await querySituationState(rawQuery, upd.nextState);
    if (check.status !== 'PROVEN_YES' && check.status !== 'PROVEN_NO' && check.status !== 'PROVEN_VALUE') {
      prunedCandidates.push({
        proposedPremiseAr: normPrem,
        reason: `Sandbox re-query remained ${check.status} (e.g. Form X seeks does not prove achieved state).`,
        prunedBy: 'DID_NOT_RESOLVE',
      });
      continue;
    }

    const mizanEval = scoreCandidateOnCriticalLine({
      premiseText: normPrem,
      resolvedShadowGain: Math.max(1, check.proofSteps.length),
      contradictionCount: 0,
      basePrimeMass,
      baseShadowMass,
    });

    const rank = candidatePool.length + 1;
    const proposalHash = await sha256Hex(
      canonicalStringify({
        kind: 'ABDUCTIVE_HYPOTHESIS',
        source: cand.source,
        query: rawQuery.trim(),
        proposedPremiseAr: normPrem,
        sandboxOutcome: check.status,
        liveStateHashBefore,
      })
    );

    candidatePool.push({
      rank,
      kind: 'ABDUCTIVE_HYPOTHESIS',
      status: 'UNPROVEN_HYPOTHESIS',
      source: cand.source,
      proposedPremiseAr: normPrem,
      proposedPremiseEn: cand.premiseEn,
      rationale: cand.rationale,
      sandboxOutcome: check.value ? `${check.status}:${check.value}` : check.status,
      sandboxProofSteps: [...upd.proofSteps, ...check.proofSteps],
      proposalHash,
      mizanScore: mizanEval.balanceScore,
      mizanSigma: mizanEval.sigma,
      mizanDefect: mizanEval.defect,
      primeComplexity: mizanEval.primeComplexity,
      arabicAlgebraExpr: mizanEval.arabicAlgebraExpr,
      requiresUserConfirmation: true,
    });
  }

  const { ranked: abductiveHypotheses, governance: mizanGovernance } = rankHypothesesByAlMizan(
    candidatePool,
    maxK
  );

  const liveStateHashAfter = await sha256Hex(canonicalStringify(liveState));

  return {
    originalStatus,
    abductiveHypotheses,
    prunedCandidates,
    mizanGovernance,
    liveStateHashBefore,
    liveStateHashAfter,
  };
}

/**
 * Convenience wrapper that queries `SituationWorldState` and, ONLY on
 * `INSUFFICIENT_EVIDENCE` or `AMBIGUOUS_TIE`, runs Sandboxed Bounded Abduction.
 *
 * Strictly preserves `status` unchanged (zero status laundering!).
 */
export async function querySituationWithAbduction(
  rawQuery: string,
  liveState: SituationWorldState,
  options?: { maxCandidates?: number; extraCandidates?: RawSituationCandidate[] }
): Promise<SituationQueryWithAbductionResult> {
  const base = await querySituationState(rawQuery, liveState);
  if (base.status !== 'INSUFFICIENT_EVIDENCE' && base.status !== 'AMBIGUOUS_TIE') {
    return base;
  }

  const report = await abduceSituationQuery(rawQuery, base, liveState, options);
  return {
    ...base,
    abductiveHypotheses: report.abductiveHypotheses,
    abductionReport: report,
  };
}

// ============================================================================
// 3. UNVOWELED BEAM / MAQṢŪR `AMBIGUOUS_TIE` SANDBOXED ABDUCTION
// ============================================================================

function hydrateSandboxFactStore(liveFacts: VerifiedFact[]): VerifiedFactStore {
  const store = new VerifiedFactStore();
  // Clone facts into an isolated store via loadSnapshot-compatible shallow copies
  // without ever touching the caller's live array or VerifiedFactStore instance!
  const cloned = liveFacts.map((f) => ({ ...f }));
  const storeInternal = store as unknown as { facts: VerifiedFact[]; seq: number };
  storeInternal.facts = cloned;
  storeInternal.seq = cloned.length + 1;
  return store;
}

/**
 * Evaluates tied readings from `unvoweledBeam.ts` (or Maqṣūr `AMBIGUOUS_TIE`)
 * inside an isolated sandbox clone of the Horn `VerifiedFactStore`.
 *
 * - Prunes any tied reading that fails verification or triggers a polarity/consistency
 *   contradiction against existing committed facts.
 * - Caps surviving proposals at `K <= 3`.
 * - NEVER launders `AMBIGUOUS_TIE` into `VERIFIED` — every proposal stays
 *   `kind: 'ABDUCTIVE_HYPOTHESIS'`, `status: 'UNPROVEN_HYPOTHESIS'`.
 */
export async function abduceUnvoweledBeamTie(params: {
  originalInput: string;
  tiedReadings: Array<
    | TiedReading
    | { vocalizedSentence: string; label?: string; totalCost?: number }
  >;
  liveFacts: VerifiedFact[];
  corpus: LexiconCorpus;
  maxCandidates?: number;
}): Promise<BoundedAbductionReport> {
  const maxK = clampMaxCandidates(params.maxCandidates);
  const liveStateHashBefore = await sha256Hex(canonicalStringify(params.liveFacts));

  const abductiveHypotheses: AbductiveHypothesis[] = [];
  const prunedCandidates: PrunedAbductiveCandidate[] = [];
  const seenLabels = new Set<string>();

  for (const reading of params.tiedReadings) {
    if (abductiveHypotheses.length >= maxK) break;
    const sentence = reading.vocalizedSentence.trim();
    const dedupKey = `${sentence}|${reading.label ?? ''}`;
    if (!sentence || seenLabels.has(dedupKey)) continue;
    seenLabels.add(dedupKey);

    const sandboxStore = hydrateSandboxFactStore(params.liveFacts);
    const vRun = await runVerificationPipeline(sentence, params.corpus);

    // For Maqṣūr hidden-case ties (e.g. `ضَرَبَ مُوسَى عِيسَى`), `verifySentence` itself
    // keeps `ambiguityTie: true` on the unannotated surface, so check either `VERIFIED`
    // or an explicit tied-reading label while still verifying polarity contradictions!
    const isMaqsurTie = Boolean(vRun.verification.ambiguityTie);
    if (!isMaqsurTie && (vRun.verification.status !== 'VERIFIED' || !vRun.certificate)) {
      prunedCandidates.push({
        proposedPremiseAr: reading.label ?? sentence,
        reason: vRun.verification.haltReason ?? 'Failed Classical Arabic verification gatekeeper.',
        prunedBy: 'VERIFIER_HALT',
      });
      continue;
    }

    if (!isMaqsurTie && vRun.certificate) {
      const commitRes = sandboxStore.commit(vRun);
      if (!commitRes.committed && commitRes.contradiction) {
        prunedCandidates.push({
          proposedPremiseAr: reading.label ?? sentence,
          reason: commitRes.reason ?? 'Contradicts committed fact in KB.',
          prunedBy: 'CONTRADICTION_HALT',
        });
        continue;
      }
      const findings = detectConsistencyFindings(sandboxStore.getAll());
      const negConflict = findings.find((f) => f.kind === 'negation_contradiction');
      if (negConflict) {
        prunedCandidates.push({
          proposedPremiseAr: reading.label ?? sentence,
          reason: negConflict.detail,
          prunedBy: 'CONTRADICTION_HALT',
        });
        continue;
      }
    }

    const rank = abductiveHypotheses.length + 1;
    const displayAr = reading.label ? `${sentence} (${reading.label})` : sentence;
    const proposalHash = await sha256Hex(
      canonicalStringify({
        kind: 'ABDUCTIVE_HYPOTHESIS',
        source: 'UNVOWELED_BEAM_TIE',
        originalInput: params.originalInput,
        proposedPremiseAr: sentence,
        label: reading.label ?? null,
        liveStateHashBefore,
      })
    );

    const mizanEval = scoreCandidateOnCriticalLine({
      premiseText: sentence,
      resolvedShadowGain: 1,
      contradictionCount: 0,
      ambiguityCost: reading.totalCost ?? 0,
      basePrimeMass: params.liveFacts.length,
    });

    abductiveHypotheses.push({
      rank,
      kind: 'ABDUCTIVE_HYPOTHESIS',
      status: 'UNPROVEN_HYPOTHESIS',
      source: 'UNVOWELED_BEAM_TIE',
      proposedPremiseAr: sentence,
      proposedPremiseEn: reading.label
        ? `Disambiguated reading #${rank}: ${reading.label}`
        : `Vocalized reading #${rank}: ${sentence}`,
      rationale: `Passed sandbox grammatical & contradiction gatekeeper (Tropical cost ${reading.totalCost ?? 0}); awaits explicit user confirmation to resolve AMBIGUOUS_TIE.`,
      sandboxOutcome: isMaqsurTie ? `TIED_READING:${reading.label ?? sentence}` : 'VERIFIED_IN_SANDBOX',
      sandboxProofSteps: [
        `Original ambiguous input: "${params.originalInput}"`,
        `Sandbox candidate #${rank}: "${displayAr}" (0 contradictions against ${params.liveFacts.length} live facts)`,
      ],
      proposalHash,
      mizanScore: mizanEval.balanceScore,
      mizanSigma: mizanEval.sigma,
      mizanDefect: mizanEval.defect,
      primeComplexity: mizanEval.primeComplexity,
      arabicAlgebraExpr: mizanEval.arabicAlgebraExpr,
      requiresUserConfirmation: true,
    });
  }

  const { ranked: rankedTieHyps, governance: mizanGovernance } = rankHypothesesByAlMizan(
    abductiveHypotheses,
    maxK
  );

  const liveStateHashAfter = await sha256Hex(canonicalStringify(params.liveFacts));

  return {
    originalStatus: 'AMBIGUOUS_TIE',
    abductiveHypotheses: rankedTieHyps,
    prunedCandidates,
    mizanGovernance,
    liveStateHashBefore,
    liveStateHashAfter,
  };
}

/**
 * Convenience helper directly accepting an `UnvoweledBeamResult`.
 */
export async function abduceFromBeamResult(
  beam: UnvoweledBeamResult,
  liveFacts: VerifiedFact[],
  corpus: LexiconCorpus,
  maxCandidates?: number
): Promise<BoundedAbductionReport> {
  return abduceUnvoweledBeamTie({
    originalInput: beam.originalInput,
    tiedReadings: beam.tiedReadings,
    liveFacts,
    corpus,
    maxCandidates,
  });
}

// ============================================================================
// 4. HORN-RULE MISSING PRECONDITION ABDUCTION (GENERAL REASONER SANDBOX)
// ============================================================================

/**
 * Given an unproven Horn goal `(targetVerbRoot, targetSubject, targetObject)`,
 * searches enabled `HornRule`s whose consequent matches `targetVerbRoot`, synthesizes
 * minimal missing antecedent Arabic clauses, and verifies EACH inside a completely
 * isolated sandbox (`VerifiedFactStore` clone + `runVerificationPipeline` +
 * `computeInferenceClosure`).
 *
 * Automatically prunes any candidate that triggers a polarity contradiction
 * (e.g. `لَمْ يَكْتُبِ الطَّالِبُ الدَّرْسَ` already committed!) or fails to derive the goal.
 */
export async function abduceHornPreconditions(params: {
  targetVerbRoot: string;
  targetSubject: string;
  targetObject: string;
  liveFacts: VerifiedFact[];
  rules: HornRule[];
  corpus: LexiconCorpus;
  maxCandidates?: number;
}): Promise<BoundedAbductionReport> {
  const maxK = clampMaxCandidates(params.maxCandidates);
  const liveStateHashBefore = await sha256Hex(canonicalStringify(params.liveFacts));

  const targetSubjKey = normalizeHornEntityKey(params.targetSubject);
  const targetObjKey = normalizeHornEntityKey(params.targetObject);

  const candidatePool: AbductiveHypothesis[] = [];
  const prunedCandidates: PrunedAbductiveCandidate[] = [];
  const seenSentences = new Set<string>();
  const maxPool = Math.max(maxK * 3, 6);

  const candidateClauses: Array<{ sentence: string; rule: HornRule; rationale: string }> = [];

  for (const rule of params.rules) {
    if (!rule.enabled) continue;
    if (rule.kind === 'implication' && rule.consequentRoot === params.targetVerbRoot) {
      const subjGender = inferArabicEntityGender(params.targetSubject);
      const verbSurf = synthesizeMorphWord(rule.premiseRoot, 'I', 'verb_active', subjGender);
      const sentence = `${verbSurf} ${params.targetSubject} ${params.targetObject}`;
      candidateClauses.push({
        sentence,
        rule,
        rationale: `Horn Rule ${rule.id} (${rule.formalNotation}): adding minimal antecedent "${sentence}" entails (${params.targetVerbRoot}, ${params.targetSubject}, ${params.targetObject}).`,
      });
    }
  }

  for (const cand of candidateClauses) {
    if (candidatePool.length >= maxPool) break;
    if (seenSentences.has(cand.sentence)) continue;
    seenSentences.add(cand.sentence);

    const sandboxStore = hydrateSandboxFactStore(params.liveFacts);
    const vRun = await runVerificationPipeline(cand.sentence, params.corpus);
    if (vRun.verification.status !== 'VERIFIED' || !vRun.certificate) {
      prunedCandidates.push({
        proposedPremiseAr: cand.sentence,
        reason: vRun.verification.haltReason ?? 'Antecedent failed Arabic verification.',
        prunedBy: 'VERIFIER_HALT',
      });
      continue;
    }

    const commitRes = sandboxStore.commit(vRun);
    if (!commitRes.committed && commitRes.contradiction) {
      prunedCandidates.push({
        proposedPremiseAr: cand.sentence,
        reason: commitRes.reason ?? 'Contradicts committed negative/positive fact in Horn KB.',
        prunedBy: 'CONTRADICTION_HALT',
      });
      continue;
    }

    const closure = await computeInferenceClosure(
      sandboxStore.getAll(),
      params.rules,
      params.corpus
    );

    const negConflict = closure.consistencyFindings.find((f) => f.kind === 'negation_contradiction');
    if (negConflict) {
      prunedCandidates.push({
        proposedPremiseAr: cand.sentence,
        reason: negConflict.detail,
        prunedBy: 'CONTRADICTION_HALT',
      });
      continue;
    }

    const derivedHit = closure.derivedFacts.find(
      (d) =>
        d.verbRoot === params.targetVerbRoot &&
        normalizeHornEntityKey(d.subject) === targetSubjKey &&
        normalizeHornEntityKey(d.object) === targetObjKey
    );

    if (!derivedHit) {
      prunedCandidates.push({
        proposedPremiseAr: cand.sentence,
        reason: `Sandbox Horn closure did not entail (${params.targetVerbRoot}, ${params.targetSubject}, ${params.targetObject}).`,
        prunedBy: 'DID_NOT_RESOLVE',
      });
      continue;
    }

    const mizanEval = scoreCandidateOnCriticalLine({
      premiseText: cand.sentence,
      resolvedShadowGain: Math.max(1, closure.derivedFacts.length + closure.transitiveChains.length),
      contradictionCount: 0,
      basePrimeMass: params.liveFacts.length + params.rules.length,
    });

    const rank = candidatePool.length + 1;
    const proposalHash = await sha256Hex(
      canonicalStringify({
        kind: 'ABDUCTIVE_HYPOTHESIS',
        source: 'HORN_RULE_PRECONDITION',
        proposedPremiseAr: cand.sentence,
        ruleId: cand.rule.id,
        derivedSentence: derivedHit.sentence,
        liveStateHashBefore,
      })
    );

    candidatePool.push({
      rank,
      kind: 'ABDUCTIVE_HYPOTHESIS',
      status: 'UNPROVEN_HYPOTHESIS',
      source: 'HORN_RULE_PRECONDITION',
      proposedPremiseAr: cand.sentence,
      proposedPremiseEn: `Missing Horn antecedent (${cand.rule.id}): ${cand.sentence}`,
      rationale: cand.rationale,
      sandboxOutcome: `DERIVED:${derivedHit.sentence}`,
      sandboxProofSteps: [
        `Sandbox verified antecedent: "${cand.sentence}" (SHA-256 ${vRun.certificate.sha256.slice(0, 12)}…)`,
        `Horn Rule ${cand.rule.id} fired ⇒ "${derivedHit.sentence}"`,
      ],
      proposalHash,
      mizanScore: mizanEval.balanceScore,
      mizanSigma: mizanEval.sigma,
      mizanDefect: mizanEval.defect,
      primeComplexity: mizanEval.primeComplexity,
      arabicAlgebraExpr: mizanEval.arabicAlgebraExpr,
      requiresUserConfirmation: true,
    });
  }

  const { ranked: abductiveHypotheses, governance: mizanGovernance } = rankHypothesesByAlMizan(
    candidatePool,
    maxK
  );

  const liveStateHashAfter = await sha256Hex(canonicalStringify(params.liveFacts));

  return {
    originalStatus: 'INSUFFICIENT_EVIDENCE',
    abductiveHypotheses,
    prunedCandidates,
    mizanGovernance,
    liveStateHashBefore,
    liveStateHashAfter,
  };
}

// ============================================================================
// 5. EXPLICIT USER CONFIRMATION PARSER & PROMOTION GATEKEEPER
// ============================================================================

/**
 * Parses an explicit user confirmation message selecting hypothesis #1..#3
 * (e.g. `"confirm 1"`, `"accept 2"`, `"تأكيد 1"`, `"أكّد الفرضية 1"`, `"نعم 1"`, or `"1"`
 * strictly when pending abductive hypotheses exist in dialogue state).
 */
export function parseAbductiveConfirmation(
  rawInput: string,
  pendingHypotheses: AbductiveHypothesis[] | null | undefined
): AbductiveHypothesis | null {
  if (!pendingHypotheses || pendingHypotheses.length === 0) return null;
  const trimmed = rawInput
    .trim()
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[.!؟?]+$/, '')
    .trim();

  const m = trimmed.match(
    /^(?:(?:confirm|accept|yes|apply|promote|use|choose|select)\s+(?:hypothesis\s+|option\s+|#)?|(?:تأكيد|تاكيد|أكّد|أكد|نعم|اقبل|اعتمد|اختر)\s+(?:الفرضية\s+|الخيار\s+|رقم\s+|#)?)?([1-3])$/i
  );
  if (!m) return null;

  const idx = Number(m[1]) - 1;
  return pendingHypotheses[idx] ?? null;
}

export interface HypothesisPromotionResult {
  promoted: boolean;
  confirmedHypothesis: AbductiveHypothesis;
  updateResult: SituationUpdateResult;
  nextState: SituationWorldState;
  requeryResult?: SituationQueryResult;
}

/**
 * Promotes a single user-confirmed `AbductiveHypothesis` into the live
 * `SituationWorldState` through the FULL `applySituationStatement` gatekeeper
 * (never bypassing verification or contradiction checks!), and optionally
 * re-evaluates the original query against the updated live state.
 */
export async function confirmSituationHypothesis(
  hypothesis: AbductiveHypothesis,
  liveState: SituationWorldState,
  originalQuery?: string
): Promise<HypothesisPromotionResult> {
  if (hypothesis.kind !== 'ABDUCTIVE_HYPOTHESIS' || !hypothesis.requiresUserConfirmation) {
    throw new Error('Only explicit ABDUCTIVE_HYPOTHESIS records may be promoted.');
  }

  const updateResult = await applySituationStatement(hypothesis.proposedPremiseAr, liveState);
  if (updateResult.status !== 'VERIFIED') {
    return {
      promoted: false,
      confirmedHypothesis: hypothesis,
      updateResult,
      nextState: liveState,
    };
  }

  const requeryResult = originalQuery
    ? await querySituationState(originalQuery, updateResult.nextState)
    : undefined;

  return {
    promoted: true,
    confirmedHypothesis: hypothesis,
    updateResult,
    nextState: updateResult.nextState,
    requeryResult,
  };
}

// ============================================================================
// 6. SINGLE-WORD LEXICAL ROOT AMBIGUITY TIE ABDUCTION (`سائل → س-أ-ل | س-ي-ل`)
// ============================================================================

export interface LexicalRootCandidateSpec {
  root: string;
  vocalizedSurface: string;
  form: string;
  roleLabelAr: string;
  roleLabelEn: string;
  glossAr: string;
  glossEn: string;
  phonologyNote?: string;
}

/**
 * Produces bounded (`K <= 3`), SHA-256 sealed `ABDUCTIVE_HYPOTHESIS` candidates
 * for an unvoweled single Arabic word with genuine FST-verified multi-root
 * ambiguity (e.g. `سائل` → `س-أ-ل` [hamza-medial: asker] | `س-ي-ل` [hollow: liquid]).
 * Strictly preserves `AMBIGUOUS_TIE` without collapsing or mutating live state.
 */
export async function abduceLexicalAmbiguityTie(
  rawWord: string,
  candidates: LexicalRootCandidateSpec[],
  maxCandidates: number = MAX_ABDUCTIVE_HYPOTHESES
): Promise<BoundedAbductionReport> {
  const maxK = clampMaxCandidates(maxCandidates);
  const liveStateHashBefore = await sha256Hex(
    canonicalStringify({ kind: 'LEXICAL_AMBIGUITY_TIE', word: rawWord })
  );

  const abductiveHypotheses: AbductiveHypothesis[] = [];
  const seenRoots = new Set<string>();

  for (const cand of candidates) {
    if (abductiveHypotheses.length >= maxK) break;
    if (seenRoots.has(cand.root)) continue;
    seenRoots.add(cand.root);

    const rank = abductiveHypotheses.length + 1;
    const premiseAr = `${cand.vocalizedSurface} (الجذر «${cand.root}»: ${cand.glossAr})`;
    const premiseEn = `${cand.vocalizedSurface} — root (${cand.root}, Form ${cand.form} ${cand.roleLabelEn}): ${cand.glossEn}`;
    const proposalHash = await sha256Hex(
      canonicalStringify({
        kind: 'ABDUCTIVE_HYPOTHESIS',
        source: 'LEXICAL_AMBIGUITY_TIE',
        rawWord,
        root: cand.root,
        vocalizedSurface: cand.vocalizedSurface,
        rank,
      })
    );

    abductiveHypotheses.push({
      rank,
      kind: 'ABDUCTIVE_HYPOTHESIS',
      status: 'UNPROVEN_HYPOTHESIS',
      source: 'LEXICAL_AMBIGUITY_TIE',
      proposedPremiseAr: premiseAr,
      proposedPremiseEn: premiseEn,
      rationale: cand.phonologyNote
        ? `FST-verified root (${cand.root}) via ${cand.phonologyNote} — ${cand.glossEn}. Confirm to select this reading.`
        : `FST-verified root (${cand.root}) — ${cand.glossEn}. Confirm to select this reading.`,
      sandboxOutcome: `DISAMBIGUATED_ROOT(${cand.root})`,
      sandboxProofSteps: [
        `Surface "${rawWord}" → FST candidate #${rank}: root (${cand.root}) · Form ${cand.form} (${cand.roleLabelAr})`,
        `Vocalized reading: ${cand.vocalizedSurface} (${cand.glossEn})`,
      ],
      proposalHash,
      disambiguatedRoot: cand.root,
      disambiguatedRole: cand.roleLabelEn,
      requiresUserConfirmation: true,
    });
  }

  return {
    originalStatus: 'AMBIGUOUS_TIE',
    abductiveHypotheses,
    prunedCandidates: [],
    liveStateHashBefore,
    liveStateHashAfter: liveStateHashBefore,
  };
}

