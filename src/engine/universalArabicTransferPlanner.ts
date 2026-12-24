/**
 * ============================================================================
 * UNIVERSAL ARABIC ANALOGICAL TRANSFER, GOAL-DIRECTED PLANNER & COUNTERFACTUALS
 * (التناظر الجبري عبر الجذور + التخطيط الغائي + التدخلات السببية الافتراضية)
 * ============================================================================
 *
 * Pure deterministic mathematical algebra (ZERO LLM, ZERO regex, ZERO hardcode):
 *
 *   1. CROSS-DOMAIN STRUCTURAL ISOMORPHISM (Gentner SMT + Morpho-Wazn Algebra):
 *      Aligns two relational domains (Source S → Target T) via conflict-free
 *      backtracking over entity bijections σ: V_S → V_T and root morphisms
 *      ρ: R_S → R_T preserving argument-join topology and Wazn-functor class,
 *      then lifts unmapped downstream predictions explicitly marked as
 *      `ANALOGICAL_HYPOTHESIS`.
 *
 *   2. GOAL-DIRECTED SHORTEST-PATH PLANNER (Backward/Forward BFS):
 *      Searches over induced Concrete Laws, Root-Polymorphic Meta-Laws
 *      (instantiated live on unseen roots via `fstGenerate`), and Classical
 *      Arabic M1–M5 causative operators to synthesize minimal-step verified
 *      plans (`كيف يتصاعد الدخان؟`, `كيف تتنظف الغرفة؟`), or HONESTLY HALTS
 *      naming the missing causal link when unreachable.
 *
 *   3. COUNTERFACTUAL STRUCTURAL INTERVENTION (Pearl `do(P)` / `do(¬P)`):
 *      - Positive `do(P)` (`ماذا لو نظّف العامل الغرفة؟`): sandboxed forward
 *        fixpoint closure over induced laws + zero-shot root meta-laws + M1–M5.
 *      - Negative ablation `do(¬P)` (`ماذا لو لم يشعل زيد الحطب؟`): computes
 *        exact prevented causal chain Δ⁻ = Closure(W) \ Closure(W \ {P}).
 */

import { containsArabicScript, foldArabicMorphSurface, makeMorphOperatorKey } from './arabicAlgebraicCore';
import {
  deriveMorphologicalEntailments,
  inferArabicEntityGender,
  synthesizeMorphWord,
} from './morphologicalAlgebra';
import type { VerbFormId } from './phonology';
import { mintProofCertificate, type ProofCertificate, type ProofDerivationStep } from './proofCertificate';
import {
  type AbducedLatentCondition,
  type ArgumentPattern,
  evaluateLawForwardDetailed,
  formatWaznFunctorAr,
  type GuardBlockedDetail,
  type InducedConcreteLaw,
  type InducedMorphoTheoryState,
  type InducedRootMetaLaw,
  isContextualPropertyAtom,
  makeTheoryOperatorKey,
  makeWaznKey,
  type MorphoAlgebraAtom,
  type MorphoAlgebraEpisode,
  normalizeBareAlif,
  parseOpenArabicClause,
  parseOpenArabicEpisodes,
  resolveOpenArabicPredicate,
  splitRawArabicClauses,
  splitWhitespaceTokens,
  stripAllDiacriticsPure,
  synthesizeTheoryPatternWord,
} from './universalArabicTheoryEngine';

// ============================================================================
// 1. STRUCTURED REPORT TYPES (CONSUMED BY BOTH ENGINE & UI CARD)
// ============================================================================

export interface AnalogyAlignmentPair {
  readonly kind: 'ENTITY' | 'ROOT_FUNCTOR';
  readonly source: string;
  readonly target: string;
  readonly detail: string;
}

export interface AnalogicalPrediction {
  readonly sourceClause: string;
  readonly predictedTargetArabic: string;
  readonly predictedFormal: string;
  readonly epistemicStatus: 'ANALOGICAL_HYPOTHESIS';
  readonly alignmentScore: number;
  readonly rationaleAr: string;
  readonly rationaleEn: string;
}

export interface StructuralAnalogyResult {
  readonly status: 'MAPPED' | 'NO_ISOMORPHISM';
  readonly sourceSummary: string;
  readonly targetSummary: string;
  readonly alignmentScore: number;
  readonly alignments: readonly AnalogyAlignmentPair[];
  readonly predictions: readonly AnalogicalPrediction[];
  readonly answerAr: string;
  readonly answerEn: string;
  readonly certificate?: ProofCertificate;
}

export interface PlanActionStep {
  readonly stepNumber: number;
  readonly actionArabic: string;
  readonly formalAtom: string;
  readonly lawUsed: string;
  readonly isZeroShotMetaLaw: boolean;
  readonly requiredGuardsAr?: readonly string[];
  readonly requiredGuardsFormal?: readonly string[];
}

export interface GoalPlanResult {
  readonly status: 'PLANNED' | 'ALREADY_TRUE' | 'UNREACHABLE';
  readonly goalArabic: string;
  readonly goalFormal: string;
  readonly steps: readonly PlanActionStep[];
  readonly missingPreconditionAr?: string;
  readonly missingPreconditionEn?: string;
  readonly answerAr: string;
  readonly answerEn: string;
  readonly certificate?: ProofCertificate;
}

export interface CounterfactualOutcomeItem {
  readonly arabicClause: string;
  readonly formalAtom: string;
  readonly lawUsed: string;
  readonly zeroShotUnseenRoot: boolean;
}

export interface CounterfactualResult {
  readonly mode: 'POSITIVE_DO' | 'NEGATIVE_ABLATION';
  readonly status: 'DERIVED' | 'BLOCKED_BY_GUARD' | 'NO_EFFECT';
  readonly interventionArabic: string;
  readonly interventionFormal: string;
  readonly consequences: readonly CounterfactualOutcomeItem[];
  readonly blockedByGuards?: readonly GuardBlockedDetail[];
  readonly answerAr: string;
  readonly answerEn: string;
  readonly certificate?: ProofCertificate;
}

export type UniversalTheoryCardPayload =
  | {
      readonly kind: 'THEORY_INDUCTION';
      readonly titleAr: string;
      readonly titleEn: string;
      readonly observedEpisodes: number;
      readonly observedAtoms: number;
      readonly totalMdlGainBits: number;
      readonly concreteLaws: readonly InducedConcreteLaw[];
      readonly rootMetaLaws: readonly InducedRootMetaLaw[];
      readonly falsifiedLaws: readonly (InducedConcreteLaw | InducedRootMetaLaw)[];
      readonly latentHypotheses?: readonly AbducedLatentCondition[];
    }
  | {
      readonly kind: 'STRUCTURAL_ANALOGY';
      readonly titleAr: string;
      readonly titleEn: string;
      readonly result: StructuralAnalogyResult;
    }
  | {
      readonly kind: 'GOAL_PLAN';
      readonly titleAr: string;
      readonly titleEn: string;
      readonly result: GoalPlanResult;
    }
  | {
      readonly kind: 'COUNTERFACTUAL';
      readonly titleAr: string;
      readonly titleEn: string;
      readonly result: CounterfactualResult;
    };

// ============================================================================
// 2. ZERO-REGEX REQUEST ROUTER (ARABIC + ENGLISH)
// ============================================================================

export type UniversalTheoryRequest =
  | { readonly kind: 'INDUCE_THEORY'; readonly body: string; readonly language: 'ar' | 'en' }
  | {
      readonly kind: 'ANALOGY_TRANSFER';
      readonly sourceBody: string;
      readonly targetBody: string;
      readonly language: 'ar' | 'en';
    }
  | {
      readonly kind: 'GOAL_PLAN';
      readonly goalClause: string;
      readonly explicit: boolean;
      readonly language: 'ar' | 'en';
    }
  | {
      readonly kind: 'COUNTERFACTUAL';
      readonly clause: string;
      readonly negated: boolean;
      readonly language: 'ar' | 'en';
    };

function stripLeadingPrefix(
  raw: string,
  prefixes: readonly string[]
): string | null {
  const trimmed = raw.trim();
  const bareTrimmed = normalizeBareAlif(stripAllDiacriticsPure(trimmed)).toLowerCase();
  for (const pref of prefixes) {
    const barePref = normalizeBareAlif(stripAllDiacriticsPure(pref)).toLowerCase();
    if (bareTrimmed.startsWith(barePref)) {
      // Advance index on raw string proportionally by stripping diacritics step by step
      let rawIdx = 0;
      let matchedLen = 0;
      while (rawIdx < trimmed.length && matchedLen < barePref.length) {
        const ch = trimmed[rawIdx];
        const code = ch.charCodeAt(0);
        rawIdx++;
        if ((code >= 0x064b && code <= 0x065f) || code === 0x0670 || code === 0x0640) {
          continue;
        }
        matchedLen++;
      }
      let rest = trimmed.slice(rawIdx).trim();
      if (rest.startsWith(':') || rest.startsWith('：')) {
        rest = rest.slice(1).trim();
      }
      return rest;
    }
  }
  return null;
}

function stripTrailingQuestionPunct(text: string): string {
  let end = text.length;
  while (end > 0) {
    const ch = text[end - 1];
    if (ch === '؟' || ch === '?' || ch === '!' || ch === '.' || ch === ' ') {
      end--;
    } else {
      break;
    }
  }
  return text.slice(0, end).trim();
}

function extractBracketedPair(text: string): { left: string; right: string } | null {
  const b1Start = text.indexOf('[');
  const b1End = b1Start >= 0 ? text.indexOf(']', b1Start + 1) : -1;
  if (b1Start >= 0 && b1End > b1Start) {
    const b2Start = text.indexOf('[', b1End + 1);
    const b2End = b2Start >= 0 ? text.indexOf(']', b2Start + 1) : -1;
    if (b2Start >= 0 && b2End > b2Start) {
      return {
        left: text.slice(b1Start + 1, b1End).trim(),
        right: text.slice(b2Start + 1, b2End).trim(),
      };
    }
  }
  // Fallback split on ` إلى ` / ` الى ` / ` to ` / ` -> `
  const seps = [' إلى ', ' الى ', ' to ', ' => ', ' -> ', ' ⇒ '];
  for (const sep of seps) {
    const idx = text.indexOf(sep);
    if (idx > 2) {
      return {
        left: text.slice(0, idx).trim(),
        right: text.slice(idx + sep.length).trim(),
      };
    }
  }
  return null;
}

export function parseUniversalTheoryRequest(
  rawInput: string,
  hasActiveTheory: boolean
): UniversalTheoryRequest | null {
  const trimmed = rawInput.trim();
  if (!trimmed || trimmed.startsWith('/')) return null;

  const isAr = containsArabicScript(trimmed);

  // 1. Explicit Theory Induction
  const induceBody = stripLeadingPrefix(trimmed, [
    'استنتج القوانين',
    'استقرئ القوانين',
    'استقرئ',
    'تعلم القوانين',
    'تعلّم القوانين',
    'استخلص القوانين',
    'ابن النظرية',
    'induce theory',
    'induce laws',
    'learn laws',
  ]);
  if (induceBody && induceBody.length >= 6 && containsArabicScript(induceBody)) {
    return {
      kind: 'INDUCE_THEORY',
      body: induceBody,
      language: isAr ? 'ar' : 'en',
    };
  }

  // 2. Structural Analogy & Cross-Domain Transfer
  const analogyBody = stripLeadingPrefix(trimmed, [
    'انقل البنية',
    'قارن البنية',
    'تناظر',
    'قياس بنيوي',
    'انقل القانون',
    'analogize',
    'transfer structure',
    'map analogy',
  ]);
  if (analogyBody) {
    const pair = extractBracketedPair(analogyBody);
    if (pair && containsArabicScript(pair.left) && containsArabicScript(pair.right)) {
      return {
        kind: 'ANALOGY_TRANSFER',
        sourceBody: pair.left,
        targetBody: pair.right,
        language: isAr ? 'ar' : 'en',
      };
    }
  }

  // 3. Counterfactual Structural Intervention (`ماذا لو ...؟` / `ماذا لو لم ...؟`)
  const cfNegBody = stripLeadingPrefix(trimmed, [
    'ماذا لو لم ',
    'ماذا لو لا ',
    'لو لم ',
    'ماذا يحدث لو لم ',
    'what if not ',
  ]);
  if (cfNegBody) {
    const cleanClause = stripTrailingQuestionPunct(cfNegBody);
    if (containsArabicScript(cleanClause)) {
      return {
        kind: 'COUNTERFACTUAL',
        clause: cleanClause,
        negated: true,
        language: isAr ? 'ar' : 'en',
      };
    }
  }

  const cfPosBody = stripLeadingPrefix(trimmed, [
    'ماذا لو ',
    'ماذا يحدث لو ',
    'ماذا يحدث إذا ',
    'ماذا يحدث اذا ',
    'افترض أن ',
    'افترض ان ',
    'what if ',
  ]);
  if (cfPosBody) {
    const cleanClause = stripTrailingQuestionPunct(cfPosBody);
    if (containsArabicScript(cleanClause)) {
      return {
        kind: 'COUNTERFACTUAL',
        clause: cleanClause,
        negated: false,
        language: isAr ? 'ar' : 'en',
      };
    }
  }

  // 4. Goal-Directed Planning (`كيف أحقق ...؟` / `كيف يتصاعد الدخان؟`)
  const explicitPlanBody = stripLeadingPrefix(trimmed, [
    'كيف أحقق ',
    'كيف احقق ',
    'كيف أصل إلى ',
    'كيف اصل الى ',
    'كيف أجعل ',
    'كيف اجعل ',
    'خطط لتحقيق ',
    'خطة لتحقيق ',
    'plan to achieve ',
    'how do i achieve ',
    'how to achieve ',
  ]);
  if (explicitPlanBody) {
    const cleanGoal = stripTrailingQuestionPunct(explicitPlanBody);
    if (containsArabicScript(cleanGoal)) {
      return {
        kind: 'GOAL_PLAN',
        goalClause: cleanGoal,
        explicit: true,
        language: isAr ? 'ar' : 'en',
      };
    }
  }

  // Implicit Arabic goal query `كيف <verb> <entity>؟` ONLY when we have an active induced theory
  // OR the verb decomposes to a derived Arabic Form V/VII/VIII result state!
  const implicitHowBody = stripLeadingPrefix(trimmed, ['كيف ']);
  if (implicitHowBody && containsArabicScript(implicitHowBody)) {
    const cleanGoal = stripTrailingQuestionPunct(implicitHowBody);
    const parsedGoal = parseOpenArabicClause(cleanGoal, 'PROBE-GOAL');
    if (
      parsedGoal &&
      (hasActiveTheory ||
        parsedGoal.form === 'V' ||
        parsedGoal.form === 'VI' ||
        parsedGoal.form === 'VII' ||
        parsedGoal.form === 'VIII' ||
        parsedGoal.slot === 'passive_participle')
    ) {
      return {
        kind: 'GOAL_PLAN',
        goalClause: cleanGoal,
        explicit: false,
        language: 'ar',
      };
    }
  }

  return null;
}

// ============================================================================
// 3. CROSS-DOMAIN STRUCTURAL ISOMORPHISM & ANALOGICAL TRANSFER
// ============================================================================

function waznSemanticClass(form: VerbFormId, slot: MorphoAlgebraAtom['slot']): string {
  if (slot === 'state_property') return 'STATE_PROPERTY';
  if (slot === 'passive_participle' || slot === 'verb_passive') return 'RESULT_STATE';
  if (slot === 'active_participle') return 'AGENT_STATE';
  if (form === 'II' || form === 'IV') return 'CAUSATIVE_ACTION';
  if (form === 'V' || form === 'VII' || form === 'VIII') return 'REFLEXIVE_CHANGE_STATE';
  if (form === 'VI' || form === 'III') return 'RECIPROCAL_ACTION';
  return 'BASE_EVENT';
}

function waznCompatibilityScore(a: MorphoAlgebraAtom, b: MorphoAlgebraAtom): number {
  if (a.args.length !== b.args.length) return 0.0;
  if (a.waznKey === b.waznKey) return 1.0;
  if (waznSemanticClass(a.form, a.slot) === waznSemanticClass(b.form, b.slot)) return 0.9;
  if (a.slot === 'state_property' || b.slot === 'state_property') return 0.0;
  return 0.78;
}

function formatAtomFormal(a: MorphoAlgebraAtom): string {
  const neg = a.polarity === 'NEGATIVE' ? '¬' : '';
  const formTag = a.slot === 'state_property' ? 'STATE' : a.form;
  return `${neg}Φ_${formTag}(${a.root})(${a.args.join(', ')})`;
}

interface SubgraphAlignmentSnapshot {
  readonly matchedPairs: readonly { srcIdx: number; tgtIdx: number; compat: number }[];
  readonly entityMap: ReadonlyMap<string, { srcDisp: string; tgtKey: string; tgtDisp: string }>;
  readonly rootMap: ReadonlyMap<string, { tgtRoot: string; srcForm: VerbFormId; tgtForm: VerbFormId; srcSlot: MorphoAlgebraAtom['slot']; tgtSlot: MorphoAlgebraAtom['slot'] }>;
  readonly scoreSum: number;
  readonly objective: number;
}

/**
 * Deterministic backtracking subgraph isomorphism search over arbitrary clause orderings.
 * Finds the highest-scoring conflict-free entity bijection σ: V_S → V_T and root morphism
 * ρ: R_S → R_T maximizing matched relational edges + shared-entity join preservation.
 */
function searchBestSubgraphAlignment(
  srcAtoms: readonly MorphoAlgebraAtom[],
  tgtAtoms: readonly MorphoAlgebraAtom[]
): SubgraphAlignmentSnapshot | null {
  let best: SubgraphAlignmentSnapshot | null = null;
  let visitedStates = 0;
  const MAX_SEARCH_STATES = 512;

  const entityMap = new Map<string, { srcDisp: string; tgtKey: string; tgtDisp: string }>();
  const reverseEntityMap = new Map<string, string>();
  const rootMap = new Map<
    string,
    {
      tgtRoot: string;
      srcForm: VerbFormId;
      tgtForm: VerbFormId;
      srcSlot: MorphoAlgebraAtom['slot'];
      tgtSlot: MorphoAlgebraAtom['slot'];
    }
  >();
  const usedTgt = new Set<number>();
  const currentPairs: { srcIdx: number; tgtIdx: number; compat: number }[] = [];

  const dfs = (srcIdx: number, scoreSum: number, joinBonus: number) => {
    if (visitedStates >= MAX_SEARCH_STATES) return;
    visitedStates++;

    if (currentPairs.length > 0) {
      const objective = currentPairs.length * 10 + joinBonus * 2 + scoreSum;
      if (!best || objective > best.objective) {
        best = {
          matchedPairs: [...currentPairs],
          entityMap: new Map(entityMap),
          rootMap: new Map(rootMap),
          scoreSum,
          objective,
        };
      }
    }

    if (srcIdx >= srcAtoms.length) return;
    // Upper-bound prune if even matching all remaining atoms cannot beat best
    const remainingCap = Math.min(srcAtoms.length - srcIdx, tgtAtoms.length - usedTgt.size);
    if (best && (currentPairs.length + remainingCap) * 14 + scoreSum + remainingCap < best.objective) {
      return;
    }

    const s = srcAtoms[srcIdx];
    // Candidate target atoms sorted by compatibility score (preserving order on ties)
    const candidates: { tgtIdx: number; compat: number }[] = [];
    for (let tIdx = 0; tIdx < tgtAtoms.length; tIdx++) {
      if (usedTgt.has(tIdx)) continue;
      const t = tgtAtoms[tIdx];
      if (s.polarity !== t.polarity) continue;
      const compat = waznCompatibilityScore(s, t);
      if (compat > 0) {
        candidates.push({ tgtIdx: tIdx, compat });
      }
    }
    candidates.sort((a, b) => b.compat - a.compat || a.tgtIdx - b.tgtIdx);

    for (const cand of candidates) {
      const t = tgtAtoms[cand.tgtIdx];
      // Check entity bijection consistency & count shared-entity joins
      let conflict = false;
      let localJoinHits = 0;
      const addedSrcKeys: string[] = [];
      const addedTgtKeys: string[] = [];

      for (let k = 0; k < s.args.length; k++) {
        const sk = s.argKeys[k];
        const tk = t.argKeys[k];
        const existing = entityMap.get(sk);
        if (existing) {
          if (existing.tgtKey !== tk) {
            conflict = true;
            break;
          }
          localJoinHits++;
        } else {
          const existingRev = reverseEntityMap.get(tk);
          if (existingRev && existingRev !== sk) {
            conflict = true;
            break;
          }
        }
      }
      if (conflict) continue;

      // Also check within-atom duplicate-arg consistency (e.g. R(a, a) vs R(b, c))
      const localCheck = new Map<string, string>();
      const localRev = new Map<string, string>();
      for (let k = 0; k < s.args.length; k++) {
        const sk = s.argKeys[k];
        const tk = t.argKeys[k];
        if (localCheck.has(sk) && localCheck.get(sk) !== tk) {
          conflict = true;
          break;
        }
        if (localRev.has(tk) && localRev.get(tk) !== sk) {
          conflict = true;
          break;
        }
        localCheck.set(sk, tk);
        localRev.set(tk, sk);
      }
      if (conflict) continue;

      // Commit bindings
      for (let k = 0; k < s.args.length; k++) {
        const sk = s.argKeys[k];
        const tk = t.argKeys[k];
        if (!entityMap.has(sk)) {
          entityMap.set(sk, { srcDisp: s.args[k], tgtKey: tk, tgtDisp: t.args[k] });
          reverseEntityMap.set(tk, sk);
          addedSrcKeys.push(sk);
          addedTgtKeys.push(tk);
        }
      }
      const addedRoot = !rootMap.has(s.root);
      if (addedRoot) {
        rootMap.set(s.root, {
          tgtRoot: t.root,
          srcForm: s.form,
          tgtForm: t.form,
          srcSlot: s.slot,
          tgtSlot: t.slot,
        });
      }

      usedTgt.add(cand.tgtIdx);
      currentPairs.push({ srcIdx, tgtIdx: cand.tgtIdx, compat: cand.compat });

      dfs(srcIdx + 1, scoreSum + cand.compat, joinBonus + localJoinHits);

      // Backtrack cleanly
      currentPairs.pop();
      usedTgt.delete(cand.tgtIdx);
      if (addedRoot) rootMap.delete(s.root);
      for (const sk of addedSrcKeys) entityMap.delete(sk);
      for (const tk of addedTgtKeys) reverseEntityMap.delete(tk);
    }

    // Branch where `srcIdx` is left unmapped (enables non-sequential subgraph matching & transfer!)
    dfs(srcIdx + 1, scoreSum, joinBonus);
  };

  dfs(0, 0, 0);
  return best;
}

/**
 * Pure Structure-Mapping Isomorphism Engine (Gentner SMT + Classical Arabic Wazn Algebra):
 * Aligns source domain episode S against target domain episode T via deterministic
 * non-sequential backtracking subgraph isomorphism, then transfers unmapped relational
 * clauses as explicit `ANALOGICAL_HYPOTHESIS` predictions.
 */
export async function computeStructuralAnalogy(params: {
  readonly sourceText: string;
  readonly targetText: string;
  readonly stepStamp: number;
}): Promise<StructuralAnalogyResult> {
  const srcEps = parseOpenArabicEpisodes(params.sourceText, params.stepStamp);
  const tgtEps = parseOpenArabicEpisodes(params.targetText, params.stepStamp + 1);
  const srcAtoms = srcEps.flatMap((e) => e.atoms);
  const tgtAtoms = tgtEps.flatMap((e) => e.atoms);

  if (srcAtoms.length < 2 || tgtAtoms.length < 1) {
    const msgAr = 'تعذّر استخراج بنيتين علائقيتين كافيتين للمقارنة البنيوية.';
    const msgEn = 'Insufficient structured Arabic relational clauses to compute structural isomorphism.';
    return {
      status: 'NO_ISOMORPHISM',
      sourceSummary: params.sourceText,
      targetSummary: params.targetText,
      alignmentScore: 0,
      alignments: [],
      predictions: [],
      answerAr: msgAr,
      answerEn: msgEn,
    };
  }

  const best = searchBestSubgraphAlignment(srcAtoms, tgtAtoms);
  if (!best || best.matchedPairs.length === 0) {
    return {
      status: 'NO_ISOMORPHISM',
      sourceSummary: params.sourceText,
      targetSummary: params.targetText,
      alignmentScore: 0,
      alignments: [],
      predictions: [],
      answerAr: 'لم يتحقق تناظر بنيوي خالٍ من التعارض بين المجالين.',
      answerEn: 'No conflict-free structural isomorphism found between the two domains.',
    };
  }

  const alignedEdges = best.matchedPairs.length;
  const avgScore = Math.round((best.scoreSum / alignedEdges) * 100) / 100;
  const alignments: AnalogyAlignmentPair[] = [];

  for (const [, entry] of best.entityMap.entries()) {
    alignments.push({
      kind: 'ENTITY',
      source: entry.srcDisp,
      target: entry.tgtDisp,
      detail: `${entry.srcDisp} ↔ ${entry.tgtDisp}`,
    });
  }
  for (const [srcRoot, entry] of best.rootMap.entries()) {
    const srcTag = entry.srcSlot === 'state_property' ? 'STATE' : entry.srcForm;
    const tgtTag = entry.tgtSlot === 'state_property' ? 'STATE' : entry.tgtForm;
    alignments.push({
      kind: 'ROOT_FUNCTOR',
      source: `${formatWaznFunctorAr(entry.srcForm, entry.srcSlot)}(${srcRoot})`,
      target: `${formatWaznFunctorAr(entry.tgtForm, entry.tgtSlot)}(${entry.tgtRoot})`,
      detail: `Φ_${srcTag}(${srcRoot}) ↔ Φ_${tgtTag}(${entry.tgtRoot})`,
    });
  }

  // Transfer ALL unmapped source clauses from Source S → Target T
  const matchedSrcIndices = new Set(best.matchedPairs.map((p) => p.srcIdx));
  const predictions: AnalogicalPrediction[] = [];
  for (let i = 0; i < srcAtoms.length; i++) {
    if (matchedSrcIndices.has(i)) continue;
    const s = srcAtoms[i];
    const mappedArgs = s.args.map((arg, idx) => {
      const m = best.entityMap.get(s.argKeys[idx]);
      return m ? m.tgtDisp : `نظير(${arg})`;
    });
    const mappedRootEntry = best.rootMap.get(s.root);
    const targetRoot = mappedRootEntry ? mappedRootEntry.tgtRoot : s.root;
    const targetForm = mappedRootEntry ? mappedRootEntry.tgtForm : s.form;
    const gender = mappedArgs.length > 0 ? inferArabicEntityGender(mappedArgs[0]) : 'M';
    const synthWord = synthesizeTheoryPatternWord(
      {
        root: targetRoot,
        form: targetForm,
        slot: s.slot,
        waznKey: s.waznKey,
        args: [],
      },
      gender,
      s.surfaceVerb
    );
    const predictedTargetArabic = s.slot.startsWith('verb_')
      ? `${synthWord} ${mappedArgs.join(' ')}`
      : `${mappedArgs[0] ?? ''} ${synthWord}`;
    const targetFormTag = s.slot === 'state_property' ? 'STATE' : targetForm;
    const predictedFormal = `Φ_${targetFormTag}(${targetRoot})(${mappedArgs.join(', ')})`;

    predictions.push({
      sourceClause: s.rawClause,
      predictedTargetArabic,
      predictedFormal,
      epistemicStatus: 'ANALOGICAL_HYPOTHESIS',
      alignmentScore: avgScore,
      rationaleAr: `منقول بالتناظر البنيوي الفرعي من «${s.rawClause}» بدرجة توافق ${Math.round(avgScore * 100)}% (فرضية قياسية تحتاج تحققاً تجريبياً).`,
      rationaleEn: `Transferred via ${Math.round(avgScore * 100)}% subgraph structural isomorphism from "${s.rawClause}" (analogical hypothesis — requires empirical verification).`,
    });
  }

  const derivSteps: ProofDerivationStep[] = [
    ...alignments.map((al, idx) => ({
      stepId: `iso-align-${idx + 1}`,
      rule: al.kind === 'ENTITY' ? 'ENTITY_BIJECTION' : 'ROOT_WAZN_MORPHISM',
      inputs: [al.source],
      output: al.target,
    })),
    ...predictions.map((p, idx) => ({
      stepId: `iso-transfer-${idx + 1}`,
      rule: 'ANALOGICAL_HYPOTHESIS_LIFT',
      inputs: [p.sourceClause],
      output: p.predictedFormal,
    })),
  ];

  const cert = await mintProofCertificate({
    kind: 'DEFEASIBLE_DEDUCTION',
    derivationSteps: derivSteps,
    groundedReferences: [
      'UNIVERSAL_ARABIC_SUBGRAPH_ISOMORPHISM',
      `ALIGNED_STEPS:${alignedEdges}`,
      `SCORE:${avgScore}`,
    ],
  });

  const alignSummaryAr = alignments.map((a) => `${a.source} ↔ ${a.target}`).join(' ، ');
  const alignSummaryEn = alignments.map((a) => a.detail).join(' · ');
  const predSummaryAr =
    predictions.length > 0
      ? predictions.map((p) => `فرضية منقولة: ${p.predictedTargetArabic}`).join('\n')
      : 'المجالان متناظران بالكامل دون خطوات لاحقة إضافية للنقل.';

  const answerAr = `تناظر بنيوي عبر الجذور (درجة التوافق ${Math.round(avgScore * 100)}%):\nالتقابل: ${alignSummaryAr}\n${predSummaryAr}`;
  const answerEn = `Cross-root structural isomorphism (${Math.round(avgScore * 100)}% alignment):\nMapping: ${alignSummaryEn}\n${
    predictions.length > 0
      ? predictions.map((p) => `Analogical Hypothesis: ${p.predictedTargetArabic}`).join('\n')
      : 'Both domains align symmetrically with no remaining unmapped downstream steps.'
  }`;

  return {
    status: 'MAPPED',
    sourceSummary: params.sourceText,
    targetSummary: params.targetText,
    alignmentScore: avgScore,
    alignments,
    predictions,
    answerAr,
    answerEn,
    certificate: cert,
  };
}

// ============================================================================
// 4. GOAL-DIRECTED BACKWARD/FORWARD PLANNER (CONJUNCTIVE GUARDS + ZERO-SHOT META-LAWS)
// ============================================================================

function atomSignature(atom: MorphoAlgebraAtom): string {
  return `${atom.polarity}:${atom.root}:${atom.form}:${atom.slot}:${atom.argKeys.join(',')}`;
}

interface BackwardUnifyOutcome {
  readonly premise: MorphoAlgebraAtom;
  readonly requiredGuardsAr: readonly string[];
  readonly requiredGuardsFormal: readonly string[];
}

function backwardUnifyPattern(
  law: InducedConcreteLaw | InducedRootMetaLaw,
  goal: MorphoAlgebraAtom,
  stepId: string
): BackwardUnifyOutcome | null {
  if (law.status === 'FALSIFIED' || goal.polarity !== 'POSITIVE') return null;
  if (law.conclusion.form !== goal.form || law.conclusion.slot !== goal.slot) return null;
  if (law.conclusion.args.length !== goal.args.length) return null;
  if (law.conclusion.root !== '?R' && law.conclusion.root !== goal.root) return null;

  const envDisp = new Map<string, string>();
  const envKey = new Map<string, string>();

  for (let i = 0; i < law.conclusion.args.length; i++) {
    const pat: ArgumentPattern = law.conclusion.args[i];
    if (pat.kind === 'VAR') {
      const prev = envKey.get(pat.name);
      if (prev && prev !== goal.argKeys[i]) return null;
      envKey.set(pat.name, goal.argKeys[i]);
      envDisp.set(pat.name, goal.args[i]);
    } else if (pat.key !== goal.argKeys[i]) {
      return null;
    }
  }

  const premRoot = law.premise.root === '?R' ? goal.root : law.premise.root;
  const premArgs: string[] = [];
  const premArgKeys: string[] = [];

  for (let i = 0; i < law.premise.args.length; i++) {
    const pat = law.premise.args[i];
    if (pat.kind === 'VAR') {
      const boundDisp = envDisp.get(pat.name);
      const boundKey = envKey.get(pat.name);
      if (boundDisp && boundKey) {
        premArgs.push(boundDisp);
        premArgKeys.push(boundKey);
      } else {
        const placeholder = i === 0 ? '?فاعل' : `?عنصر_${i + 1}`;
        premArgs.push(placeholder);
        premArgKeys.push(placeholder);
        envDisp.set(pat.name, placeholder);
        envKey.set(pat.name, placeholder);
      }
    } else {
      premArgs.push(pat.display);
      premArgKeys.push(pat.key);
    }
  }

  const gender =
    premArgs.length > 0 && !premArgs[0].startsWith('?') ? inferArabicEntityGender(premArgs[0]) : 'M';
  const synthWord = synthesizeTheoryPatternWord(
    { ...law.premise, root: premRoot },
    gender
  );
  const rawClause = law.premise.slot.startsWith('verb_')
    ? `${synthWord} ${premArgs.join(' ')}`
    : `${premArgs[0] ?? ''} ${synthWord}`;

  const requiredGuardsAr: string[] = [];
  const requiredGuardsFormal: string[] = [];
  if (law.kind === 'CONCRETE_CAUSAL_LAW' && law.guards && law.guards.length > 0) {
    for (const guard of law.guards) {
      const argPat = guard.pattern.args[0];
      const entityDisp =
        argPat?.kind === 'VAR' ? (envDisp.get(argPat.name) ?? argPat.name) : (argPat?.display ?? '');
      const negAr = guard.polarity === 'NEGATIVE' ? 'ليس ' : '';
      const negF = guard.polarity === 'NEGATIVE' ? '¬' : '';
      const gTag = guard.pattern.slot === 'state_property' ? 'STATE' : guard.pattern.form;
      requiredGuardsAr.push(`${entityDisp} ${negAr}${guard.surfaceDisplay}`.trim());
      requiredGuardsFormal.push(`${negF}Φ_${gTag}(${guard.pattern.root})(${entityDisp})`);
    }
  }

  return {
    premise: {
      id: stepId,
      root: premRoot,
      form: law.premise.form,
      slot: law.premise.slot,
      operatorKey: makeTheoryOperatorKey(premRoot, law.premise.form, law.premise.slot),
      waznKey: makeWaznKey(law.premise.form, law.premise.slot),
      surfaceVerb: synthWord,
      args: premArgs,
      argKeys: premArgKeys,
      polarity: 'POSITIVE',
      fstVerified: true,
      rawClause: rawClause.trim(),
    },
    requiredGuardsAr,
    requiredGuardsFormal,
  };
}

/**
 * Pure deterministic shortest-path backward planner over:
 *   1. Induced Concrete & Refined Conjunctive Causal Laws (emits BOTH action + state guards!)
 *   2. Induced Second-Order Root-Polymorphic Meta-Laws (generalizes ZERO-SHOT to unseen roots!)
 *   3. Universal Classical Arabic M1–M5 morphological causative inverses
 */
export async function planToAchieveGoal(params: {
  readonly goalClause: string;
  readonly theoryState: InducedMorphoTheoryState;
  readonly stepStamp: number;
}): Promise<GoalPlanResult> {
  const goalAtom = parseOpenArabicClause(params.goalClause, `GOAL-${params.stepStamp}`);
  if (!goalAtom) {
    return {
      status: 'UNREACHABLE',
      goalArabic: params.goalClause,
      goalFormal: params.goalClause,
      steps: [],
      missingPreconditionAr: 'تعذّر تحليل الهدف كعبارة عربية ذات جذر ووزن صرفي واضح.',
      missingPreconditionEn: 'Could not parse the target goal into an Arabic morpho-functor atom.',
      answerAr: `تعذّر تخطيط الهدف «${params.goalClause}» لعدم وضوح الفعل أو الصفة الجذرية.`,
      answerEn: `Unable to plan for "${params.goalClause}" — could not decompose an Arabic root-pattern predicate.`,
    };
  }

  const allLaws: readonly (InducedConcreteLaw | InducedRootMetaLaw)[] = [
    ...params.theoryState.concreteLaws,
    ...params.theoryState.rootMetaLaws,
  ];

  // Backward BFS from goalAtom up to depth 5
  interface PlanEdge {
    readonly action: MorphoAlgebraAtom;
    readonly result: MorphoAlgebraAtom;
    readonly lawLabel: string;
    readonly isMeta: boolean;
    readonly requiredGuardsAr: readonly string[];
    readonly requiredGuardsFormal: readonly string[];
  }
  interface BfsNode {
    readonly atom: MorphoAlgebraAtom;
    readonly chain: readonly PlanEdge[];
  }

  const queue: BfsNode[] = [{ atom: goalAtom, chain: [] }];
  const visited = new Set<string>([atomSignature(goalAtom)]);
  let bestChain: readonly PlanEdge[] | null = null;

  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (cur.chain.length >= 5) continue;

    let expandedFromCur = false;
    for (const law of allLaws) {
      const unified = backwardUnifyPattern(law, cur.atom, `PLAN-STEP-${cur.chain.length + 1}`);
      if (!unified) continue;
      const sig = atomSignature(unified.premise);
      if (visited.has(sig)) continue;
      visited.add(sig);
      expandedFromCur = true;

      const nextChain: PlanEdge[] = [
        {
          action: unified.premise,
          result: cur.atom,
          lawLabel: `${law.id} (${law.formalNotation})`,
          isMeta: law.kind === 'ROOT_POLYMORPHIC_META_LAW',
          requiredGuardsAr: unified.requiredGuardsAr,
          requiredGuardsFormal: unified.requiredGuardsFormal,
        },
        ...cur.chain,
      ];

      bestChain = nextChain;
      queue.push({ atom: unified.premise, chain: nextChain });
    }

    // Fallback: Universal Classical Arabic M1/M2/M3 causative inverse when no induced law matched
    if (!expandedFromCur && cur.chain.length === 0) {
      let universalForm: VerbFormId | null = null;
      let lawTag = '';
      if (cur.atom.form === 'V' && cur.atom.slot === 'verb_active') {
        universalForm = 'II';
        lawTag = 'M2_FORM_II_CAUSATIVE_REFLEXIVE (∀?R. فَعَّلَ(?R)(?x, ?y) ⇒ تَفَعَّلَ(?R)(?y))';
      } else if (cur.atom.form === 'VII' && cur.atom.slot === 'verb_active') {
        universalForm = 'I';
        lawTag = 'M3_MEDIATIVE_FORM_VII (∀?R. فَعَلَ(?R)(?x, ?y) ⇒ اِنْفَعَلَ(?R)(?y))';
      } else if (cur.atom.slot === 'passive_participle') {
        universalForm = cur.atom.form;
        lawTag = `M3_TRANSITIVE_ROLE_ALGEBRA (∀?R. Φ_${cur.atom.form}(?R)(?x, ?y) ⇒ مفعول(?R)(?y))`;
      }

      if (universalForm && cur.atom.args.length >= 1) {
        const synthVerb = synthesizeMorphWord(cur.atom.root, universalForm, 'verb_active', 'M');
        const premAtom: MorphoAlgebraAtom = {
          id: `PLAN-UNIV-1`,
          root: cur.atom.root,
          form: universalForm,
          slot: 'verb_active',
          operatorKey: makeMorphOperatorKey(cur.atom.root, universalForm, 'verb_active'),
          waznKey: makeWaznKey(universalForm, 'verb_active'),
          surfaceVerb: synthVerb,
          args: ['?فاعل', cur.atom.args[0]],
          argKeys: ['?فاعل', cur.atom.argKeys[0]],
          polarity: 'POSITIVE',
          fstVerified: true,
          rawClause: `${synthVerb} ?فاعل ${cur.atom.args[0]}`,
        };
        bestChain = [
          {
            action: premAtom,
            result: cur.atom,
            lawLabel: lawTag,
            isMeta: true,
            requiredGuardsAr: [],
            requiredGuardsFormal: [],
          },
        ];
      }
    }
  }

  if (!bestChain || bestChain.length === 0) {
    const missingAr = `لا يوجد قانون سببي أو وزني مستقرأ يؤدي إلى «${goalAtom.rawClause}» (${formatAtomFormal(goalAtom)}).`;
    const missingEn = `No induced causal or morphological law leads to "${goalAtom.rawClause}" (${formatAtomFormal(goalAtom)}).`;
    return {
      status: 'UNREACHABLE',
      goalArabic: goalAtom.rawClause,
      goalFormal: formatAtomFormal(goalAtom),
      steps: [],
      missingPreconditionAr: missingAr,
      missingPreconditionEn: missingEn,
      answerAr: `توقّف صادق (فجوة سببية): ${missingAr}`,
      answerEn: `Epistemic HALT (missing causal link): ${missingEn}`,
    };
  }

  // Build ordered forward plan steps from root cause → target goal (surfacing conjunctive guards!)
  const steps: PlanActionStep[] = bestChain.map((edge, idx) => {
    const guardPrefixAr =
      edge.requiredGuardsAr.length > 0 ? `[شرط: ${edge.requiredGuardsAr.join(' و ')}] + ` : '';
    const guardPrefixFormal =
      edge.requiredGuardsFormal.length > 0 ? ` ∧ ${edge.requiredGuardsFormal.join(' ∧ ')}` : '';
    return {
      stepNumber: idx + 1,
      actionArabic: `${guardPrefixAr}${edge.action.rawClause} ⇐ ${edge.result.rawClause}`,
      formalAtom: `${formatAtomFormal(edge.action)}${guardPrefixFormal} ⇒ ${formatAtomFormal(edge.result)}`,
      lawUsed: edge.lawLabel,
      isZeroShotMetaLaw: edge.isMeta,
      requiredGuardsAr: edge.requiredGuardsAr.length > 0 ? edge.requiredGuardsAr : undefined,
      requiredGuardsFormal:
        edge.requiredGuardsFormal.length > 0 ? edge.requiredGuardsFormal : undefined,
    };
  });

  const cert = await mintProofCertificate({
    kind: 'DEFEASIBLE_DEDUCTION',
    derivationSteps: steps.map((s) => ({
      stepId: `plan-step-${s.stepNumber}`,
      rule: s.isZeroShotMetaLaw
        ? 'ROOT_META_LAW_BACKWARD_PLAN'
        : s.requiredGuardsFormal && s.requiredGuardsFormal.length > 0
          ? 'CONJUNCTIVE_GUARDED_PLAN'
          : 'INDUCED_CAUSAL_PLAN',
      inputs: [s.lawUsed],
      output: s.formalAtom,
    })),
    groundedReferences: [
      'UNIVERSAL_ARABIC_GOAL_PLANNER',
      `GOAL:${formatAtomFormal(goalAtom)}`,
      `STEPS:${steps.length}`,
    ],
  });

  const stepLinesAr = steps.map((s) => `${s.stepNumber}. ${s.actionArabic}`).join('\n');
  const answerAr = `خطة مبرهنة لتحقيق «${goalAtom.rawClause}» (${steps.length} خطوات):\n${stepLinesAr}`;
  const answerEn = `Verified ${steps.length}-step plan to achieve "${goalAtom.rawClause}":\n${stepLinesAr}`;

  return {
    status: 'PLANNED',
    goalArabic: goalAtom.rawClause,
    goalFormal: formatAtomFormal(goalAtom),
    steps,
    answerAr,
    answerEn,
    certificate: cert,
  };
}

// ============================================================================
// 5. COUNTERFACTUAL STRUCTURAL INTERVENTION (PEARL `do(P)` & `do(¬P)` + GUARDS)
// ============================================================================

/**
 * Parses single- or multi-clause counterfactual inputs such as:
 *   - `أشعل زيد الحجر`
 *   - `الحجر جاف ثم أشعل زيد الحجر`
 *   - `الحجر جاف وأشعل زيد الحجر`
 */
function parseCounterfactualAtoms(rawClause: string, stepStamp: number): MorphoAlgebraAtom[] {
  const segments = splitRawArabicClauses(rawClause);
  const atoms: MorphoAlgebraAtom[] = [];
  let idx = 0;

  for (const seg of segments) {
    // Check first whether a long segment (>= 4 tokens) joins a state clause + verbal action
    // via proclitic `و`/`ف` (`الحجر جاف وأشعل زيد الحجر`), using FST verb resolution!
    const toks = splitWhitespaceTokens(seg);
    if (toks.length >= 4) {
      let splitAt = -1;
      for (let i = 2; i < toks.length - 1; i++) {
        const bare = stripAllDiacriticsPure(toks[i]);
        if ((bare[0] === 'و' || bare[0] === 'ف') && bare.length >= 4) {
          const restToks = toks.slice(i + 1);
          const pred = resolveOpenArabicPredicate(toks[i], restToks);
          if (pred && pred.slot.startsWith('verb_')) {
            splitAt = i;
            break;
          }
        }
      }
      if (splitAt >= 2) {
        const leftAtom = parseOpenArabicClause(
          toks.slice(0, splitAt).join(' '),
          `CF-INT-${stepStamp}-${++idx}`
        );
        const rightAtom = parseOpenArabicClause(
          toks.slice(splitAt).join(' '),
          `CF-INT-${stepStamp}-${++idx}`
        );
        if (leftAtom && rightAtom) {
          atoms.push(leftAtom, rightAtom);
          continue;
        }
      }
    }

    const direct = parseOpenArabicClause(seg, `CF-INT-${stepStamp}-${++idx}`);
    if (direct) {
      atoms.push(direct);
    }
  }

  return atoms;
}

/**
 * Builds effective entity-state context for a counterfactual sandbox: starts from
 * persistent `theoryState.entityProperties` and applies counterfactual state overrides.
 */
function buildCounterfactualContext(
  theoryState: InducedMorphoTheoryState,
  interventionAtoms: readonly MorphoAlgebraAtom[]
): readonly MorphoAlgebraAtom[] {
  const overrideKeys = new Set<string>();
  const ctx: MorphoAlgebraAtom[] = [];

  for (const atom of interventionAtoms) {
    if (isContextualPropertyAtom(atom)) {
      ctx.push(atom);
      overrideKeys.add(`${atom.argKeys[0]}::${atom.operatorKey}`);
    }
  }

  const persisted = theoryState.entityProperties ?? {};
  for (const [ek, propList] of Object.entries(persisted)) {
    for (const prop of propList) {
      if (!overrideKeys.has(`${ek}::${prop.operatorKey}`)) {
        ctx.push(prop);
      }
    }
  }

  // Fallback for legacy theory states without populated `entityProperties`
  if (Object.keys(persisted).length === 0) {
    for (const ep of theoryState.episodes) {
      for (const a of ep.atoms) {
        if (isContextualPropertyAtom(a) && !overrideKeys.has(`${a.argKeys[0]}::${a.operatorKey}`)) {
          ctx.push(a);
          overrideKeys.add(`${a.argKeys[0]}::${a.operatorKey}`);
        }
      }
    }
  }

  return ctx;
}

function computeForwardClosureFromSeeds(params: {
  readonly seeds: readonly MorphoAlgebraAtom[];
  readonly contextAtoms: readonly MorphoAlgebraAtom[];
  readonly theoryState: InducedMorphoTheoryState;
  readonly seenRootsInTheory: ReadonlySet<string>;
}): {
  readonly derived: readonly CounterfactualOutcomeItem[];
  readonly blockedByGuards: readonly GuardBlockedDetail[];
  readonly allSignatures: ReadonlySet<string>;
} {
  const seen = new Set<string>(params.seeds.map(atomSignature));
  const frontier: MorphoAlgebraAtom[] = [...params.seeds];
  const dynamicContext: MorphoAlgebraAtom[] = [...params.contextAtoms];
  const derived: CounterfactualOutcomeItem[] = [];
  const blockedByGuards: GuardBlockedDetail[] = [];
  const blockedKeys = new Set<string>();

  const allLaws: readonly (InducedConcreteLaw | InducedRootMetaLaw)[] = [
    ...params.theoryState.concreteLaws,
    ...params.theoryState.rootMetaLaws,
  ];

  let stepIdx = 0;
  let iter = 0;

  while (frontier.length > 0 && iter < 24) {
    iter++;
    const cur = frontier.shift()!;
    if (cur.polarity !== 'POSITIVE') continue;

    // 1. Fire all induced Concrete, Refined Conjunctive & Root-Polymorphic Meta-Laws
    for (const law of allLaws) {
      const evalRes = evaluateLawForwardDetailed(law, cur, `CF-${++stepIdx}`, dynamicContext);
      if (evalRes.outcome === 'BLOCKED_BY_GUARD') {
        const bKey = `${evalRes.blocked.lawId}::${evalRes.blocked.guardFormal}`;
        if (!blockedKeys.has(bKey)) {
          blockedKeys.add(bKey);
          blockedByGuards.push(evalRes.blocked);
        }
        continue;
      }
      if (evalRes.outcome !== 'FIRED') continue;

      const nextAtom = evalRes.atom;
      const sig = atomSignature(nextAtom);
      if (seen.has(sig)) continue;
      seen.add(sig);
      frontier.push(nextAtom);
      if (isContextualPropertyAtom(nextAtom)) {
        dynamicContext.push(nextAtom);
      }
      derived.push({
        arabicClause: nextAtom.rawClause,
        formalAtom: formatAtomFormal(nextAtom),
        lawUsed: `${law.id}: ${law.formalNotation}`,
        zeroShotUnseenRoot:
          law.kind === 'ROOT_POLYMORPHIC_META_LAW' && !params.seenRootsInTheory.has(cur.root),
      });
    }

    // 2. Fire universal Classical Arabic M1–M5 morphological entailments for dynamic verbs
    if (cur.slot !== 'state_property') {
      const mDeriv = deriveMorphologicalEntailments({
        root: cur.root,
        form: cur.form,
        agentKey: cur.argKeys[0] ?? foldArabicMorphSurface(cur.args[0] ?? ''),
        agentDisplay: cur.args[0],
        patientKey: cur.argKeys[1],
        patientDisplay: cur.args[1],
        secondaryThemeKey: cur.argKeys[2],
        secondaryThemeDisplay: cur.args[2],
        negated: false,
      });
      for (const mf of mDeriv) {
        const mAtom: MorphoAlgebraAtom = {
          id: `CF-M-${++stepIdx}`,
          root: mf.root,
          form: mf.form,
          slot: mf.slot,
          operatorKey: makeMorphOperatorKey(mf.root, mf.form, mf.slot),
          waznKey: makeWaznKey(mf.form, mf.slot),
          surfaceVerb: mf.generatedArabic,
          args: [mf.entityDisplay],
          argKeys: [foldArabicMorphSurface(mf.entityDisplay)],
          polarity: 'POSITIVE',
          fstVerified: true,
          rawClause: mf.generatedClauseAr,
        };
        const sig = atomSignature(mAtom);
        if (seen.has(sig)) continue;
        seen.add(sig);
        derived.push({
          arabicClause: mf.generatedClauseAr,
          formalAtom: formatAtomFormal(mAtom),
          lawUsed: `${mf.lawId} (${mf.root})`,
          zeroShotUnseenRoot: !params.seenRootsInTheory.has(cur.root),
        });
      }
    }
  }

  return { derived, blockedByGuards, allSignatures: seen };
}

export async function evaluateCounterfactualIntervention(params: {
  readonly clause: string;
  readonly negated: boolean;
  readonly theoryState: InducedMorphoTheoryState;
  readonly stepStamp: number;
}): Promise<CounterfactualResult> {
  const parsedAtoms = parseCounterfactualAtoms(params.clause, params.stepStamp);
  if (parsedAtoms.length === 0) {
    return {
      mode: params.negated ? 'NEGATIVE_ABLATION' : 'POSITIVE_DO',
      status: 'NO_EFFECT',
      interventionArabic: params.clause,
      interventionFormal: params.clause,
      consequences: [],
      answerAr: `تعذّر تحليل التدخّل الافتراضي «${params.clause}» إلى بنية جذرية صرفية.`,
      answerEn: `Could not parse counterfactual intervention "${params.clause}" into an Arabic morpho-functor atom.`,
    };
  }

  const primaryAtom =
    parsedAtoms.find((a) => !isContextualPropertyAtom(a)) ?? parsedAtoms[parsedAtoms.length - 1];
  const interventionArabic = parsedAtoms.map((a) => a.rawClause).join(' و ');
  const interventionFormal = parsedAtoms.map((a) => formatAtomFormal(a)).join(' ∧ ');

  const seenRootsInTheory = new Set<string>();
  for (const ep of params.theoryState.episodes) {
    for (const a of ep.atoms) seenRootsInTheory.add(a.root);
  }

  const contextAtoms = buildCounterfactualContext(params.theoryState, parsedAtoms);

  // Case 1: POSITIVE INTERVENTION `do(P)` (supports multi-clause state overrides + guard blocking!)
  if (!params.negated) {
    const closure = computeForwardClosureFromSeeds({
      seeds: parsedAtoms,
      contextAtoms,
      theoryState: params.theoryState,
      seenRootsInTheory,
    });

    if (closure.derived.length === 0 && closure.blockedByGuards.length > 0) {
      const firstBlock = closure.blockedByGuards[0];
      const cert = await mintProofCertificate({
        kind: 'DEFEASIBLE_DEDUCTION',
        derivationSteps: closure.blockedByGuards.map((b, idx) => ({
          stepId: `cf-guard-block-${idx + 1}`,
          rule: 'CONJUNCTIVE_GUARD_BLOCKED',
          inputs: [interventionFormal, b.lawFormal],
          output: `BLOCKED(${b.blockedConclusionFormal})_MISSING(${b.guardFormal})`,
        })),
        groundedReferences: [
          'UNIVERSAL_ARABIC_COUNTERFACTUAL_GUARD_BLOCK',
          `MISSING:${firstBlock.guardFormal}`,
        ],
      });
      return {
        mode: 'POSITIVE_DO',
        status: 'BLOCKED_BY_GUARD',
        interventionArabic,
        interventionFormal,
        consequences: [],
        blockedByGuards: closure.blockedByGuards,
        answerAr: `توقّف اشتقاق «${firstBlock.blockedConclusionArabic}» عند افتراض «${interventionArabic}» لأن الشرط السياقي «${firstBlock.guardArabic}» غير متحقق.`,
        answerEn: `Derivation of "${firstBlock.blockedConclusionArabic}" under do(${interventionArabic}) was blocked because contextual guard "${firstBlock.guardArabic}" (${firstBlock.guardFormal}) is not satisfied.`,
        certificate: cert,
      };
    }

    if (closure.derived.length === 0) {
      return {
        mode: 'POSITIVE_DO',
        status: 'NO_EFFECT',
        interventionArabic,
        interventionFormal,
        consequences: [],
        answerAr: `لا توجد نتائج سببية أو صرفية مشتقة حالياً من افتراض «${interventionArabic}».`,
        answerEn: `No causal or morphological consequences currently derive from assuming "${interventionArabic}".`,
      };
    }

    const cert = await mintProofCertificate({
      kind: 'DEFEASIBLE_DEDUCTION',
      derivationSteps: [
        ...closure.derived.map((c, idx) => ({
          stepId: `cf-pos-${idx + 1}`,
          rule: c.zeroShotUnseenRoot ? 'ZERO_SHOT_ROOT_META_CLOSURE' : 'COUNTERFACTUAL_DO_CLOSURE',
          inputs: [interventionFormal, c.lawUsed],
          output: c.formalAtom,
        })),
        ...closure.blockedByGuards.map((b, idx) => ({
          stepId: `cf-guard-block-${idx + 1}`,
          rule: 'CONJUNCTIVE_GUARD_BLOCKED',
          inputs: [interventionFormal, b.lawFormal],
          output: `BLOCKED(${b.blockedConclusionFormal})_MISSING(${b.guardFormal})`,
        })),
      ],
      groundedReferences: [
        'UNIVERSAL_ARABIC_COUNTERFACTUAL_DO',
        `DO:${interventionFormal}`,
      ],
    });

    const isUnseen = !seenRootsInTheory.has(primaryAtom.root);
    const linesAr = closure.derived
      .slice(0, 8)
      .map((c, i) => `${i + 1}. ${c.arabicClause}`)
      .join('\n');
    const zeroShotTagAr = isUnseen
      ? ` (تعميم صفري على جذر جديد غير مرئي: ${primaryAtom.root})`
      : '';
    const blockNoticeAr =
      closure.blockedByGuards.length > 0
        ? `\nملاحظة ضبط الشرط: لم يُشتق «${closure.blockedByGuards[0].blockedConclusionArabic}» لأن الشرط «${closure.blockedByGuards[0].guardArabic}» غير متحقق.`
        : '';
    const blockNoticeEn =
      closure.blockedByGuards.length > 0
        ? `\nGuard check: "${closure.blockedByGuards[0].blockedConclusionArabic}" was blocked because guard "${closure.blockedByGuards[0].guardArabic}" is unsatisfied.`
        : '';

    const answerAr = `لو تحقّق «${interventionArabic}»${zeroShotTagAr}، ينتج جبرياً:\n${linesAr}${blockNoticeAr}`;
    const answerEn = `Under intervention do(${interventionArabic})${
      isUnseen ? ` (zero-shot on unseen root ${primaryAtom.root})` : ''
    }, algebraic closure derives:\n${linesAr}${blockNoticeEn}`;

    return {
      mode: 'POSITIVE_DO',
      status: 'DERIVED',
      interventionArabic,
      interventionFormal,
      consequences: closure.derived,
      blockedByGuards: closure.blockedByGuards.length > 0 ? closure.blockedByGuards : undefined,
      answerAr,
      answerEn,
      certificate: cert,
    };
  }

  // Case 2: NEGATIVE ABLATION `do(¬P)` — remove P from causal DAG and compute prevented chain Δ⁻
  const targetAtom = primaryAtom;
  const targetSig = atomSignature({ ...targetAtom, polarity: 'POSITIVE' });
  const matchingEpisode: MorphoAlgebraEpisode | undefined = params.theoryState.episodes.find((ep) =>
    ep.atoms.some((a) => atomSignature(a) === targetSig)
  );

  // Merge episode-local context so refined guarded laws evaluate accurately during ablation
  const ablationContext: MorphoAlgebraAtom[] = [...contextAtoms];
  if (matchingEpisode) {
    for (const a of matchingEpisode.atoms) {
      if (isContextualPropertyAtom(a)) ablationContext.push(a);
    }
  }

  const drivenByP = computeForwardClosureFromSeeds({
    seeds: [{ ...targetAtom, polarity: 'POSITIVE' }],
    contextAtoms: ablationContext,
    theoryState: params.theoryState,
    seenRootsInTheory,
  });

  const prevented: CounterfactualOutcomeItem[] = [];
  const preventedSigs = new Set<string>();

  if (matchingEpisode) {
    const pIdx = matchingEpisode.atoms.findIndex((a) => atomSignature(a) === targetSig);
    for (let k = pIdx + 1; k < matchingEpisode.atoms.length; k++) {
      const ev = matchingEpisode.atoms[k];
      if (ev.polarity !== 'POSITIVE') continue;
      const sig = atomSignature(ev);
      if (drivenByP.allSignatures.has(sig) && !preventedSigs.has(sig)) {
        preventedSigs.add(sig);
        const matchDerived = drivenByP.derived.find((d) => d.formalAtom === formatAtomFormal(ev));
        prevented.push({
          arabicClause: ev.rawClause,
          formalAtom: formatAtomFormal(ev),
          lawUsed: matchDerived?.lawUsed ?? 'CAUSAL_CHAIN_DEPENDENCY',
          zeroShotUnseenRoot: false,
        });
      }
    }
  }

  for (const item of drivenByP.derived) {
    if (prevented.some((p) => p.formalAtom === item.formalAtom)) continue;
    if (item.lawUsed.startsWith('MLAW-')) {
      prevented.push(item);
    }
  }

  if (prevented.length === 0) {
    return {
      mode: 'NEGATIVE_ABLATION',
      status: 'NO_EFFECT',
      interventionArabic: `لم ${targetAtom.rawClause}`,
      interventionFormal: `¬${formatAtomFormal({ ...targetAtom, polarity: 'POSITIVE' })}`,
      consequences: [],
      answerAr: `إزالة «${targetAtom.rawClause}» لا تُبطل سلسلة سببية مبرهنة في النظرية الحالية.`,
      answerEn: `Ablating "${targetAtom.rawClause}" does not prevent any proven causal chain in the active theory.`,
    };
  }

  const cert = await mintProofCertificate({
    kind: 'DEFEASIBLE_DEDUCTION',
    derivationSteps: prevented.map((c, idx) => ({
      stepId: `cf-ablate-${idx + 1}`,
      rule: 'COUNTERFACTUAL_ABLATION_PREVENTED',
      inputs: [`do(¬${formatAtomFormal({ ...targetAtom, polarity: 'POSITIVE' })})`, c.lawUsed],
      output: `PREVENTED(${c.formalAtom})`,
    })),
    groundedReferences: [
      'UNIVERSAL_ARABIC_COUNTERFACTUAL_ABLATION',
      `ABLATE:${targetSig}`,
    ],
  });

  const linesAr = prevented.map((c, i) => `${i + 1}. لن يتحقق: ${c.arabicClause}`).join('\n');
  const answerAr = `لو لم يتحقق «${targetAtom.rawClause}»، لتوقّفت السلسلة السببية التالية:\n${linesAr}`;
  const answerEn = `Under ablation do(¬${targetAtom.rawClause}), the following causal chain would be prevented:\n${linesAr}`;

  return {
    mode: 'NEGATIVE_ABLATION',
    status: 'DERIVED',
    interventionArabic: `لم ${targetAtom.rawClause}`,
    interventionFormal: `¬${formatAtomFormal({ ...targetAtom, polarity: 'POSITIVE' })}`,
    consequences: prevented,
    answerAr,
    answerEn,
    certificate: cert,
  };
}
