/**
 * ============================================================================
 * GUARDED AUTO-RESEARCH ELIGIBILITY & BOUNDED EPISTEMIC LOOP POLICY (ZERO REGEX)
 * ============================================================================
 *
 * Determines when an `AbductiveGap` produced by Mīzān's Unified Spine is
 * legitimately answerable by allowlisted structured Web SOT (Wiktionary +
 * Wikidata) vs. when it refers to a synthetic/session-local entity (e.g.,
 * `Box2`, `Item1`, `Zaid`) or a non-web attribute (`width`, `height`, `age`).
 *
 * Enforces strict finite bounds (`MAX_AUTO_RESEARCH_HOPS`, per-hop target cap,
 * visited-gap deduplication, and session negative caching) so automated
 * gap resolution never loops, never wastes outbound rate-limit budget, and
 * never guesses on local scratchpad objects.
 */

import type { AbductiveGap } from './defeasibleSolver';
import type { SituationWorldState } from './situationEngine';

export const MAX_AUTO_RESEARCH_HOPS = 2;
export const MAX_AUTO_RESEARCH_TARGETS_PER_HOP = 3;
export const MAX_FAILED_GAP_CACHE_ENTRIES = 64;

/** Allowlisted numeric attributes extractable from structured Wikidata SOT */
export const AUTO_RESEARCHABLE_NUMERIC_ATTRS = new Set<string>([
  'density',
  'melting_point',
  'boiling_point',
  'atomic_number',
  'mass',
  'population',
  'area',
  'elevation',
]);

/** Common session-local geometric/kinship/synthetic class types that should not trigger Wikidata lookup */
const LOCAL_ONLY_CLASS_TYPES = new Set<string>([
  'rectangle',
  'square',
  'triangle',
  'circle',
  'box',
  'room',
  'item',
  'object',
  'person',
  'student',
  'teacher',
  'parent',
  'grandparent',
  'sibling',
  'relative',
  'ancestor',
  'friend',
  'employee',
  'manager',
  'مستطيل',
  'مربع',
  'مثلث',
  'صندوق',
  'طالب',
  'معلم',
  'والد',
  'جد',
  'أخ',
  'قريب',
]);

/** Common dialogue example personal names that belong to local story worlds, not Wikidata scientific facts */
const LOCAL_STORY_PROPER_NAMES = new Set<string>([
  'ali',
  'omar',
  'zaid',
  'musa',
  'salma',
  'khalid',
  'layla',
  'ahmed',
  'fatima',
  'john',
  'mary',
  'alice',
  'bob',
  'charlie',
  'tweety',
  'opus',
  'pengu',
  'علي',
  'عمر',
  'زيد',
  'موسى',
  'سلمى',
  'خالد',
  'ليلى',
  'أحمد',
  'فاطمة',
]);

function isAsciiLetter(c: number): boolean {
  return (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
}

function isAsciiDigit(c: number): boolean {
  return c >= 48 && c <= 57;
}

function isArabicChar(c: number): boolean {
  return c >= 0x0600 && c <= 0x06ff;
}

/**
 * Returns true if `term` looks like a synthetic problem-instance identifier
 * (e.g., `Box1`, `Box2`, `ItemA`, `Rect3`, `Node_4`, pure numbers, or single-letter variables).
 */
export function isSyntheticOrLocalIdentifier(term: string): boolean {
  const clean = term.trim();
  if (clean.length < 2 || clean.length > 80) return true;
  const low = clean.toLowerCase();

  if (LOCAL_STORY_PROPER_NAMES.has(low)) return true;

  let hasLetter = false;
  let hasDigit = false;
  let trailingDigits = false;
  for (let i = 0; i < clean.length; i++) {
    const c = clean.charCodeAt(i);
    if (isAsciiLetter(c) || isArabicChar(c)) {
      hasLetter = true;
      if (hasDigit) {
        // Letters after digits can occur in real chemical formulas (rare), keep checking
        trailingDigits = false;
      }
    } else if (isAsciiDigit(c)) {
      hasDigit = true;
      if (hasLetter) trailingDigits = true;
    }
  }

  // Pure numeric token or single-word identifier ending in digits (Box2, Item1, Rect10, X1)
  if (!hasLetter) return true;
  if (trailingDigits && !clean.includes(' ')) return true;
  if (clean.includes('_') && hasDigit) return true;

  return false;
}

/**
 * Canonical deduplication / negative-cache key for an abductive gap.
 */
export function buildGapCacheKey(gap: AbductiveGap): string {
  const term = gap.researchTerm.trim().toLowerCase();
  const attrs = [...gap.researchAttrs].map((a) => a.trim().toLowerCase()).sort().join(',');
  const exp = (gap.expectedType ?? '').trim().toLowerCase();
  return `${gap.kind}|${term}|${attrs}|${exp}`;
}

/**
 * Collects all entity keys that belong to a local `IRFormulaLawNode` type
 * (e.g. `box2` asserted `is_a(box2, rectangle)` when a rectangle `area` law exists).
 */
function entityHasLocalFormulaLawForAttr(
  entityKey: string,
  attr: string,
  situationState?: SituationWorldState
): boolean {
  if (!situationState) return false;
  const laws = situationState.irFormulaLaws ?? [];
  if (laws.length === 0) return false;

  const targetLow = entityKey.trim().toLowerCase();
  const attrLow = attr.trim().toLowerCase();

  // Gather entity's declared types from local IR facts
  const entTypes = new Set<string>();
  for (const f of situationState.irFacts ?? []) {
    for (const a of f.atoms) {
      if (
        a.kind === 'IS_A' &&
        a.polarity === 'POSITIVE' &&
        a.subject.kind === 'CONST' &&
        a.subject.key.toLowerCase() === targetLow
      ) {
        entTypes.add(a.typeKey.toLowerCase());
      }
    }
  }

  for (const law of laws) {
    const matchesAttr =
      law.targetAttr.toLowerCase() === attrLow ||
      law.inputBindings.some((b) => b.attr.toLowerCase() === attrLow);
    if (!matchesAttr) continue;
    if (!law.entityTypeKey) return true;
    if (entTypes.has(law.entityTypeKey.toLowerCase())) return true;
  }
  return false;
}

export interface AutoResearchEligibilityResult {
  readonly eligible: boolean;
  readonly reason: string;
  readonly cacheKey: string;
}

/**
 * Deterministic gate deciding whether an `AbductiveGap` should trigger
 * automatic structured Web SOT lookup.
 */
export function evaluateAutoResearchEligibility(params: {
  gap: AbductiveGap;
  situationState?: SituationWorldState;
  failedGapKeys?: ReadonlySet<string>;
  visitedGapKeys?: ReadonlySet<string>;
}): AutoResearchEligibilityResult {
  const { gap } = params;
  const cacheKey = buildGapCacheKey(gap);

  if (params.visitedGapKeys?.has(cacheKey)) {
    return {
      eligible: false,
      reason: 'Already attempted in this reasoning turn.',
      cacheKey,
    };
  }

  if (params.failedGapKeys?.has(cacheKey)) {
    return {
      eligible: false,
      reason: 'Previously unresolved or rejected in this session (cached).',
      cacheKey,
    };
  }

  const term = gap.researchTerm.trim();
  if (isSyntheticOrLocalIdentifier(term)) {
    return {
      eligible: false,
      reason: `Entity "${term}" is a local or synthetic instance, skipping automatic Web SOT lookup.`,
      cacheKey,
    };
  }

  if (gap.kind === 'MISSING_NUMERIC_ATTR') {
    const attrKey = (gap.attr ?? gap.researchAttrs[0] ?? '').trim().toLowerCase();
    if (!AUTO_RESEARCHABLE_NUMERIC_ATTRS.has(attrKey)) {
      return {
        eligible: false,
        reason: `Attribute "${attrKey}" is not in the allowlisted Wikidata numeric property set.`,
        cacheKey,
      };
    }
    if (entityHasLocalFormulaLawForAttr(term, attrKey, params.situationState)) {
      return {
        eligible: false,
        reason: `Attribute "${attrKey}" for "${term}" is governed by a local algebraic formula law.`,
        cacheKey,
      };
    }
    return {
      eligible: true,
      reason: `Eligible Wikidata numeric attribute gap: ${attrKey}(${term}).`,
      cacheKey,
    };
  }

  if (gap.kind === 'MISSING_CLASS_MEMBERSHIP') {
    const expType = (gap.expectedType ?? '').trim().toLowerCase();
    if (!expType || LOCAL_ONLY_CLASS_TYPES.has(expType)) {
      return {
        eligible: false,
        reason: `Class type "${expType}" is session-local, skipping automatic Web SOT lookup.`,
        cacheKey,
      };
    }
    return {
      eligible: true,
      reason: `Eligible Wikidata taxonomy gap: is_a(${term}, ${expType}).`,
      cacheKey,
    };
  }

  return {
    eligible: false,
    reason: `Gap kind "${gap.kind}" requires explicit user confirmation or /research command.`,
    cacheKey,
  };
}
