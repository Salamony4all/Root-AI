/**
 * ============================================================================
 * PHASE 9: UNIFIED SEMANTIC–EPISODIC CORE (Ω_t), BELIEF REVISION &
 *          TRANSACTIONAL CLOSED-LOOP SANDBOX
 * ============================================================================
 *
 * Unifies timeless Semantic KB laws/facts (𝒦) and live episodic situation +
 * Phase 8 Lossless Frontend facts (Σ_t) into a single Horn-clause least-fixed-
 * point closure pass:
 *
 *     Ω_t = lfp(T_{𝒦 ∪ ℛ}(Σ_t))
 *
 * Features:
 *   1. Pure first-order variable unification (`?X`, `?R`, `_` wildcards) with
 *      positive & negated (closed-world / explicit) literals.
 *   2. Full `SourceSpan` provenance preservation across arbitrary derivation hops
 *      so any `CONTRADICTION_HALT` or invariant violation cites BOTH the
 *      violated KB law (id, version, notation) AND the exact input line/span.
 *   3. Non-monotonic Belief Revision via rule versioning & dependency graph
 *      (`ruleId -> derivedAtomKeys / stateKeys`): retracting or updating a law
 *      cleanly invalidates dependent derivations and recomputes Ω_t.
 *   4. Generic surgical patch abduction + transactional sandbox with bit-exact
 *      rollback on failure and SHA-256 Merkle sealing only upon full pass.
 *
 * Zero domain hardcoding (no route names or noun pairs), zero `node:fs`, zero LLM.
 */

import { canonicalizeEntityKey, cleanRawEntitySurface } from './canonicalEntity';
import { VerifiedFact } from './factStore';
import { HornRule } from './generalReasoner';
import { DEFAULT_LEXICON, LexiconCorpus } from './lexicon';
import type {
  ExtractedRouteSpec,
  ExtractedStateAssertion,
  LosslessFrontendResult,
  SourceSpan,
  UnmappedSpanEntry,
} from './losslessFrontend';
import {
  decomposeArabicParticiple,
  decomposeArabicVerb,
  inferArabicEntityGender,
  synthesizeMorphWord,
} from './morphologicalAlgebra';
import { canonicalStringify, sha256Hex } from './proof';
import {
  V7_STATE_ANTONYM_PAIRS,
  type SituationWorldState,
  type UnifiedHornLaw,
  type HornLiteral,
} from './situationEngine';
import { stripDiacritics } from './unzipper';

export type { HornLiteral, UnifiedHornLaw };

// ============================================================================
// 1. PUBLIC TYPES
// ============================================================================

export interface UnifiedPropertyAssertion {
  entityKey: string;
  entityDisplay: string;
  propKey: string;
  propDisplay: string;
  capableRoot?: string;
  polarity: 'POSITIVE' | 'NEGATIVE';
  premise: string;
  step: number;
  sourceSpan?: SourceSpan;
  derivedFromRuleId?: string;
  proofHash: string;
}

export interface UnifiedAtom {
  atomKey: string;
  predicate: string;
  args: string[];
  argDisplays: string[];
  polarity: 'POSITIVE' | 'NEGATIVE';
  sourceKind:
    | 'KB_FACT'
    | 'SITUATION_STATE'
    | 'SITUATION_EVENT'
    | 'SITUATION_RELATION'
    | 'PROPERTY'
    | 'LOSSLESS_SPEC'
    | 'DERIVED';
  sourceSpans: SourceSpan[];
  ruleId?: string;
  ruleVersion?: number;
  parentAtomKeys: string[];
  provenanceSteps: string[];
  arabicClause?: string;
  englishClause?: string;
}

export interface ClosureContradiction {
  kind: 'POLARITY_CONFLICT' | 'INVARIANT_VIOLATION';
  atomKey: string;
  ruleId?: string;
  ruleVersion?: number;
  ruleNotation?: string;
  reasonEn: string;
  reasonAr: string;
  violatingSpans: SourceSpan[];
  lawSpan?: SourceSpan;
  existingAtom?: UnifiedAtom;
  conflictingAtom: UnifiedAtom;
  /** Variable substitution that triggered the rule (for generic abduction) */
  bindings?: Record<string, string>;
}

export interface WorldClosureResult {
  atoms: Map<string, UnifiedAtom>;
  derivedAtoms: UnifiedAtom[];
  violations: ClosureContradiction[];
  contradictions: ClosureContradiction[];
  dependencyGraph: Record<string, string[]>;
  activeRuleVersions: Record<string, number>;
  iterations: number;
  closureHash: string;
}

export interface BeliefRevisionReport {
  action: 'RETRACT' | 'RESTORE' | 'UPDATE';
  ruleId: string;
  newVersion: number;
  invalidatedAtomKeys: string[];
  invalidatedStateKeys: string[];
  nextState: SituationWorldState;
  nextRules: HornRule[];
  closure: WorldClosureResult;
  proofHash: string;
  summaryEn: string;
  summaryAr: string;
}

// ============================================================================
// 2. SEEDED GENERIC SEMANTIC KB LAWS (PURE VARIABLES ?X / ?R — ZERO HARDCODING)
// ============================================================================

export const DEFAULT_UNIFIED_KB_LAWS: ReadonlyArray<UnifiedHornLaw> = [
  {
    id: 'KB_LAW_CAPABLE_DROP',
    version: 1,
    retracted: false,
    enabled: true,
    name: 'Fragility & Impact Causal Law (Arabic-Root Algebra)',
    formalNotation: 'capable_root(?X, ك-س-ر) ∧ event_root_pat(س-ق-ط, ?X) ⇒ broken(?X)',
    arabicRule: 'كل جسم قابل للكسر ينكسر إذا سقط',
    englishRule: 'brittle(?X) ∧ dropped(_, ?X) ⇒ broken(?X)',
    source: 'SEED_KB',
    body: [
      { predicate: 'capable_root', args: ['?X', 'ك-س-ر'] },
      { predicate: 'event_root_pat', args: ['س-ق-ط', '?X'] },
    ],
    head: { predicate: 'broken', args: ['?X'] },
    headArabicRoot: 'ك-س-ر',
    headArabicLabel: 'مكسور',
    headEnglishLabel: 'broken',
    headDimension: 'intact',
    isViolationLaw: false,
  },
  {
    id: 'KB_LAW_MUTATION_AUTH',
    version: 1,
    retracted: false,
    enabled: true,
    name: 'State-Mutating Route Authorization Invariant',
    formalNotation: 'mutates_state(?R) ∧ ¬has_auth(?R) ⇒ security_violation(?R)',
    arabicRule: 'كل مسار يُعدِّل الحالة بدون توثيق يُعد مخالفة أمنية',
    englishRule: 'mutates_state(?R) ∧ ¬has_auth(?R) ⇒ security_violation(?R)',
    source: 'SECURITY_INVARIANT',
    body: [
      { predicate: 'mutates_state', args: ['?R'] },
      { predicate: 'has_auth', args: ['?R'], negated: true },
    ],
    head: { predicate: 'security_violation', args: ['?R'] },
    isViolationLaw: true,
  },
];

// ============================================================================
// 3. PURE ARABIC-ROOT & PREDICATE CANONICALIZATION (ENTITY-AGNOSTIC)
// ============================================================================

/** Bilingual predicate/verb equivalences anchored to triliteral Arabic roots (zero entity names). */
const BILINGUAL_ROOT_LEXICON_ALIASES: Readonly<Record<string, string>> = {
  // ك-س-ر (break/brittle)
  كسر: 'ك-س-ر',
  مكسور: 'ك-س-ر',
  منكسر: 'ك-س-ر',
  ينكسر: 'ك-س-ر',
  انكسر: 'ك-س-ر',
  brittle: 'ك-س-ر',
  fragile: 'ك-س-ر',
  breakable: 'ك-س-ر',
  break: 'ك-س-ر',
  breaks: 'ك-س-ر',
  broken: 'ك-س-ر',
  shatter: 'ك-س-ر',
  shattered: 'ك-س-ر',
  // س-ق-ط (fall/drop)
  سقط: 'س-ق-ط',
  يسقط: 'س-ق-ط',
  سقوط: 'س-ق-ط',
  اسقط: 'س-ق-ط',
  أسقط: 'س-ق-ط',
  drop: 'س-ق-ط',
  drops: 'س-ق-ط',
  dropped: 'س-ق-ط',
  fall: 'س-ق-ط',
  fell: 'س-ق-ط',
  // ش-ع-ل / ح-ر-ق (flammable/ignite/burn)
  شعل: 'ش-ع-ل',
  اشتعال: 'ش-ع-ل',
  مشتعل: 'ش-ع-ل',
  يشعل: 'ش-ع-ل',
  اشعل: 'ش-ع-ل',
  ignite: 'ش-ع-ل',
  ignited: 'ش-ع-ل',
  ignites: 'ش-ع-ل',
  flammable: 'ش-ع-ل',
  inflammable: 'ش-ع-ل',
  حرق: 'ح-ر-ق',
  احتراق: 'ح-ر-ق',
  محترق: 'ح-ر-ق',
  محروق: 'ح-ر-ق',
  تحترق: 'ح-ر-ق',
  يحترق: 'ح-ر-ق',
  احرق: 'ح-ر-ق',
  burn: 'ح-ر-ق',
  burned: 'ح-ر-ق',
  burnt: 'ح-ر-ق',
  combustible: 'ح-ر-ق',
  // ذ-و-ب (melt/dissolve/soluble)
  ذوب: 'ذ-و-ب',
  ذوبان: 'ذ-و-ب',
  ذائب: 'ذ-و-ب',
  مذاب: 'ذ-و-ب',
  يذوب: 'ذ-و-ب',
  تذوب: 'ذ-و-ب',
  اذاب: 'ذ-و-ب',
  soluble: 'ذ-و-ب',
  dissolve: 'ذ-و-ب',
  dissolves: 'ذ-و-ب',
  dissolved: 'ذ-و-ب',
  melt: 'ذ-و-ب',
  melts: 'ذ-و-ب',
  melted: 'ذ-و-ب',
  meltable: 'ذ-و-ب',
  // س-خ-ن (heat)
  سخن: 'س-خ-ن',
  تسخين: 'س-خ-ن',
  ساخن: 'س-خ-ن',
  سخنت: 'س-خ-ن',
  heat: 'س-خ-ن',
  heats: 'س-خ-ن',
  heated: 'س-خ-ن',
  // غ-م-ر (submerge)
  غمر: 'غ-م-ر',
  مغمور: 'غ-م-ر',
  يغمر: 'غ-م-ر',
  submerge: 'غ-م-ر',
  submerged: 'غ-م-ر',
  // ف-ت-ح (open)
  فتح: 'ف-ت-ح',
  مفتوح: 'ف-ت-ح',
  ينفتح: 'ف-ت-ح',
  open: 'ف-ت-ح',
  opened: 'ف-ت-ح',
  // غ-ل-ق (close)
  غلق: 'غ-ل-ق',
  اغلاق: 'غ-ل-ق',
  مغلق: 'غ-ل-ق',
  ينغلق: 'غ-ل-ق',
  close: 'غ-ل-ق',
  closed: 'غ-ل-ق',
  // م-د-د (expand)
  مدد: 'م-د-د',
  تمدد: 'م-د-د',
  متمدد: 'م-د-د',
  يتمدد: 'م-د-د',
  expand: 'م-د-د',
  expands: 'م-د-د',
  expanded: 'م-د-د',
  // ط-و-ي (fold)
  طي: 'ط-و-ي',
  مطوي: 'ط-و-ي',
  ينطوي: 'ط-و-ي',
  ثني: 'ث-ن-ي',
  fold: 'ط-و-ي',
  folded: 'ط-و-ي',
  bend: 'ث-ن-ي',
  bent: 'ث-ن-ي',
};

const ROOT_EN_RESULT_LABEL: Readonly<Record<string, string>> = {
  'ك-س-ر': 'broken',
  'ش-ع-ل': 'ignited',
  'ح-ر-ق': 'burned',
  'ذ-و-ب': 'melted',
  'ف-ت-ح': 'open',
  'غ-ل-ق': 'closed',
  'م-د-د': 'expanded',
  'ط-و-ي': 'folded',
  'ث-ن-ي': 'bent',
};

function normBareAr(s: string): string {
  return stripDiacritics(s)
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/^ال/, '')
    .trim();
}

function resolveDimensionMatch(
  labelEn: string,
  labelAr?: string
): { dimension: string; value: boolean } | null {
  const enLow = labelEn.trim().toLowerCase();
  const arBare = labelAr ? normBareAr(labelAr) : '';
  for (const pair of V7_STATE_ANTONYM_PAIRS) {
    if (
      pair.positiveAliases.some(
        (a) => a.toLowerCase() === enLow || (arBare && normBareAr(a) === arBare)
      )
    ) {
      return { dimension: pair.dimension, value: true };
    }
    if (
      pair.negativeAliases.some(
        (a) => a.toLowerCase() === enLow || (arBare && normBareAr(a) === arBare)
      )
    ) {
      return { dimension: pair.dimension, value: false };
    }
  }
  return null;
}

export function normalizeAtomConst(raw: string): string {
  const clean = cleanRawEntitySurface(raw);
  if (!clean) return '';
  if (/^[A-Za-z]-\S/.test(clean)) return clean;
  if (/^[\u0621-\u064A]-[\u0621-\u064A]-[\u0621-\u064A]$/.test(clean)) return clean;
  if (/^(?:GET|POST|PUT|PATCH|DELETE)\s+\//i.test(clean)) {
    return clean.replace(/\s+/g, ' ').trim().toLowerCase();
  }
  const lower = clean.toLowerCase().trim();
  if (lower === 'true' || lower === 'false') return lower;
  const arCanonical = canonicalizeEntityKey(clean);
  if (arCanonical) return arCanonical;
  return lower.replace(/\s+/g, '_');
}

export function normalizePredicateName(raw: string): string {
  return raw
    .trim()
    .replace(/[()]/g, '')
    .replace(/([a-z])([A-Z])/g, '$1_$2')
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
}

/**
 * Pure algorithmic Arabic root extraction from any maṣdar, participle, verb, or English alias.
 * Strips definite article `ال` and preposition `لـ`, checks `decomposeArabicVerb` /
 * `decomposeArabicParticiple`, and matches Arabic derivational maṣdar templates (I–X).
 */
export function extractArabicCapabilityOrVerbRoot(
  rawToken: string,
  corpus: LexiconCorpus = DEFAULT_LEXICON
): string | undefined {
  let cleaned = stripDiacritics(rawToken)
    .replace(/[.,;:?!؟«»"'()[\]]/g, '')
    .trim();
  if (!cleaned) return undefined;

  // Strip `لل` ("لـ" + "ال") or leading "ال"
  if (/^لل[\u0600-\u06FF]{2,}$/.test(cleaned)) {
    cleaned = cleaned.slice(2);
  } else if (/^ل[\u0600-\u06FF]{3,}$/.test(cleaned) && !BILINGUAL_ROOT_LEXICON_ALIASES[normBareAr(cleaned)]) {
    const withoutL = cleaned.slice(1);
    if (withoutL.startsWith('ال')) cleaned = withoutL.slice(2);
    else cleaned = withoutL;
  }
  if (/^ال[\u0600-\u06FF]{2,}$/.test(cleaned)) {
    cleaned = cleaned.slice(2);
  }

  const bareNorm = normBareAr(cleaned);
  if (BILINGUAL_ROOT_LEXICON_ALIASES[bareNorm]) {
    return BILINGUAL_ROOT_LEXICON_ALIASES[bareNorm];
  }
  if (BILINGUAL_ROOT_LEXICON_ALIASES[cleaned.toLowerCase()]) {
    return BILINGUAL_ROOT_LEXICON_ALIASES[cleaned.toLowerCase()];
  }

  // Try morphological verb/participle decomposer directly
  const verbDec = decomposeArabicVerb(cleaned);
  if (verbDec) return verbDec.root;
  const partDec = decomposeArabicParticiple(cleaned);
  if (partDec) return partDec.root;

  // Match productive Arabic maṣdar templates (pure consonantal skeleton algebra):
  const ar = cleaned.replace(/[أإآٱ]/g, 'ا');
  // Form X maṣdar: است[C1][C2]ا[C3](ة)
  const mX = ar.match(/^است([\u0621-\u064A])([\u0621-\u064A])ا([\u0621-\u064A])[ةه]?$/);
  if (mX) return `${mX[1]}-${mX[2]}-${mX[3]}`;
  // Form VIII maṣdar: ا[C1]ت[C2]ا[C3](ة) -> اشتعال (ش-ع-ل), احتراق (ح-ر-ق)
  const mVIII = ar.match(/^ا([\u0621-\u064A])ت([\u0621-\u064A])ا([\u0621-\u064A])[ةه]?$/);
  if (mVIII) return `${mVIII[1]}-${mVIII[2]}-${mVIII[3]}`;
  // Form VII maṣdar: ان[C1][C2]ا[C3] -> انكسار (ك-س-ر)
  const mVII = ar.match(/^ان([\u0621-\u064A])([\u0621-\u064A])ا([\u0621-\u064A])[ةه]?$/);
  if (mVII) return `${mVII[1]}-${mVII[2]}-${mVII[3]}`;
  // Form IV maṣdar: إ[C1][C2]ا[C3](ة) -> إغلاق (غ-ل-ق), إسقاط (س-ق-ط)
  const mIV = ar.match(/^ا([\u0621-\u064A])([\u0621-\u064A])ا([\u0621-\u064A])[ةه]?$/);
  if (mIV) return `${mIV[1]}-${mIV[2]}-${mIV[3]}`;
  // Form II maṣdar: ت[C1][C2]ي[C3](ة) -> تكسير (ك-س-ر), تسخين (س-خ-ن)
  const mII = ar.match(/^ت([\u0621-\u064A])([\u0621-\u064A])ي([\u0621-\u064A])[ةه]?$/);
  if (mII) return `${mII[1]}-${mII[2]}-${mII[3]}`;
  // Form V maṣdar: ت[C1][C2][C3] -> تمدد (م-د-د)
  const mV = ar.match(/^ت([\u0621-\u064A])([\u0621-\u064A])([\u0621-\u064A])$/);
  if (mV) return `${mV[1]}-${mV[2]}-${mV[3]}`;
  // Form I فَعَلان: [C1][C2]ان -> ذوبان (ذ-و-ب)
  const mFaalan = ar.match(/^([\u0621-\u064A])([\u0621-\u064A])([\u0621-\u064A])ان$/);
  if (mFaalan) return `${mFaalan[1]}-${mFaalan[2]}-${mFaalan[3]}`;

  // Bare 3-letter triliteral maṣdar: كسر, فتح, قطع, غمر, حرق, ذوب
  if (/^[\u0621-\u064A]{3}$/.test(cleaned)) {
    const r = `${cleaned[0]}-${cleaned[1]}-${cleaned[2]}`;
    if (corpus.roots.some((entry) => entry.root === r) || decomposeArabicVerb(cleaned)) {
      return r;
    }
    return r;
  }
  // 2-letter geminate/hollow maṣdar with shadda stripped (`طي` -> ط-و-ي)
  if (/^[\u0621-\u064A]{2}$/.test(cleaned)) {
    return `${cleaned[0]}-و-${cleaned[1]}`;
  }

  return undefined;
}

// ============================================================================
// 4. PARSING NATURAL-LANGUAGE & FORMAL HORN LAWS / PROPERTY ASSERTIONS
// ============================================================================

export function parseArabicOrEnglishPropertyAssertion(
  rawInput: string,
  corpus: LexiconCorpus = DEFAULT_LEXICON
): {
  entityDisplay: string;
  entityKey: string;
  propKey: string;
  propDisplay: string;
  capableRoot?: string;
  polarity: 'POSITIVE' | 'NEGATIVE';
} | null {
  const clean = rawInput.trim().replace(/[.!؛،]+$/, '').trim();
  if (!clean || /[؟?]$/.test(rawInput.trim())) return null;

  // 1. Arabic `<Entity> [ليس/ليست] قابل/قابلة لـ<المصدر>` (e.g. `الزجاج قابل للكسر`, `الورق قابل للاحتراق`)
  const mCap = clean.match(
    /^(?:إن\s+)?(.+?)\s+(?:(ليس|ليست|غير)\s+)?(?:قابل|قابلة)\s+(لل[\u0600-\u06FF]+|ل[\u0600-\u06FF]+)$/
  );
  if (mCap) {
    const entityDisplay = cleanRawEntitySurface(mCap[1]);
    const neg = Boolean(mCap[2]);
    const masdar = mCap[3].trim();
    const root = extractArabicCapabilityOrVerbRoot(masdar, corpus);
    const propDisplay = `قابل ${masdar}`;
    const propKey = normalizeAtomConst(propDisplay);
    return {
      entityDisplay,
      entityKey: canonicalizeEntityKey(entityDisplay),
      propKey,
      propDisplay,
      capableRoot: root,
      polarity: neg ? 'NEGATIVE' : 'POSITIVE',
    };
  }

  // 2. Arabic `<Entity> [ليس/ليست] [قابل/...] <صفة>`
  //    or formal unary predicate in English/Arabic (`<Entity> is [not] <adj>`)
  const mEnAdj = clean.match(
    /^(?:the\s+|a\s+|an\s+)?([A-Za-z][A-Za-z0-9 _'-]{0,30}?)\s+(?:is|are)\s+(not\s+)?([A-Za-z][A-Za-z0-9_-]{2,28})$/i
  );
  if (mEnAdj) {
    const entityDisplay = cleanRawEntitySurface(mEnAdj[1]);
    if (
      /^(?:what|who|which|where|when|why|how|is|are|was|were|do|does|did|all|every|each|some|no|none|neither|any|both|many|most|few|there|here|this|that|these|those)\b/i.test(
        entityDisplay
      )
    ) {
      return null;
    }
    const predRaw = mEnAdj[3].toLowerCase();
    const neg = Boolean(mEnAdj[2]);
    const root = extractArabicCapabilityOrVerbRoot(predRaw, corpus);
    if (!root && !/(?:able|ible|brittle|fragile|soluble|flammable|combustible)$/i.test(predRaw)) {
      return null;
    }
    return {
      entityDisplay,
      entityKey: canonicalizeEntityKey(entityDisplay),
      propKey: normalizePredicateName(predRaw),
      propDisplay: predRaw,
      capableRoot: root,
      polarity: neg ? 'NEGATIVE' : 'POSITIVE',
    };
  }

  // 3. Formal fact predicate `pred(arg)` or `pred(arg1, arg2)` or `¬pred(arg)`
  const mFormal = clean.match(/^(¬|!|~)?([A-Za-z_\u0600-\u06FF][A-Za-z0-9_\u0600-\u06FF-]*)\(([^,()]+)\)$/);
  if (mFormal) {
    const neg = Boolean(mFormal[1]);
    const pred = normalizePredicateName(mFormal[2]);
    const ent = cleanRawEntitySurface(mFormal[3]);
    if (!ent.startsWith('?')) {
      const root = extractArabicCapabilityOrVerbRoot(pred, corpus);
      return {
        entityDisplay: ent,
        entityKey: canonicalizeEntityKey(ent),
        propKey: pred,
        propDisplay: mFormal[2],
        capableRoot: root,
        polarity: neg ? 'NEGATIVE' : 'POSITIVE',
      };
    }
  }

  return null;
}

function parseFormalHornLiteral(rawLit: string): HornLiteral | null {
  let s = rawLit.trim();
  if (!s) return null;
  let negated = false;
  if (/^(?:¬|!|~|not\s+)/i.test(s)) {
    negated = true;
    s = s.replace(/^(?:¬|!|~|not\s+)/i, '').trim();
  }
  const m = s.match(/^([A-Za-z_\u0600-\u06FF][A-Za-z0-9_\u0600-\u06FF-]*)\s*\(([^()]*)\)$/);
  if (!m) return null;
  const predicate = normalizePredicateName(m[1]);
  const rawArgs = m[2]
    .split(',')
    .map((a) => a.trim())
    .filter((a) => a.length > 0);
  const args = rawArgs.map((a) => {
    if (a === '_') return '_';
    if (a.startsWith('?')) return `?${a.slice(1).toUpperCase()}`;
    if (/^[A-Z][A-Z0-9_]{0,4}$/.test(a)) return `?${a}`;
    return normalizeAtomConst(a);
  });
  return { predicate, args, ...(negated ? { negated: true } : {}) };
}

/**
 * Compiles formal Horn rules (`P(?X) ∧ ¬Q(?X) ⇒ H(?X)`), Arabic causal laws
 * (`كل جسم قابل للكسر ينكسر إذا سقط`), or English causal laws
 * (`All brittle objects break when dropped`) into a generic `UnifiedHornLaw`
 * with `?X` / `?R` variable unification. Zero domain hardcoding.
 */
export function parseUnifiedHornLaw(
  rawInput: string,
  options?: {
    id?: string;
    source?: UnifiedHornLaw['source'];
    sourceSpan?: SourceSpan;
    corpus?: LexiconCorpus;
  }
): UnifiedHornLaw | null {
  const trimmed = rawInput.trim().replace(/[.!؛]+$/, '').trim();
  if (!trimmed || trimmed.startsWith('/')) return null;
  const corpus = options?.corpus ?? DEFAULT_LEXICON;

  // Strip optional prefix like `rule:` / `invariant:` / `قانون:` / `قاعدة:`
  const cleaned = trimmed
    .replace(/^(?:rule|law|invariant|constraint|قاعدة|قانون)\s*:\s*/i, '')
    .trim();

  // 1. Formal Horn rule: `lit1 ∧ lit2 [∧ ...] (⇒|->|=>) headLit`
  const mFormal = cleaned.match(/^(.+?)\s*(?:⇒|=>|->|←)\s*(.+)$/);
  if (mFormal) {
    const isReverse = cleaned.includes('←');
    const bodySide = isReverse ? mFormal[2] : mFormal[1];
    const headSide = isReverse ? mFormal[1] : mFormal[2];
    const rawBodyParts = bodySide
      .split(/\s*(?:∧|&&|&|\band\b)\s*/i)
      .map((s) => s.trim())
      .filter(Boolean);
    const bodyLits = rawBodyParts.map(parseFormalHornLiteral);
    const headLit = parseFormalHornLiteral(headSide);
    if (bodyLits.length >= 1 && bodyLits.every((l) => l !== null) && headLit) {
      const validBody = bodyLits as HornLiteral[];
      const isViol =
        /violation|contradiction|halt|forbidden|invalid|illegal|blocked/i.test(headLit.predicate);
      const rootHint = extractArabicCapabilityOrVerbRoot(headLit.predicate, corpus);
      const arLabel = rootHint ? synthesizeMorphWord(rootHint, 'I', 'passive_participle', 'M') : undefined;
      const headEn = ROOT_EN_RESULT_LABEL[rootHint ?? ''] ?? headLit.predicate;
      const headAr = arLabel ? stripDiacritics(arLabel) : undefined;
      const dimMatch = resolveDimensionMatch(headEn, headAr);
      return {
        id: options?.id ?? `ULAW_${Date.now().toString(36).slice(-5).toUpperCase()}`,
        version: 1,
        retracted: false,
        enabled: true,
        name: `Horn Law → ${headLit.predicate}`,
        formalNotation: `${validBody.map((l) => `${l.negated ? '¬' : ''}${l.predicate}(${l.args.join(', ')})`).join(' ∧ ')} ⇒ ${headLit.negated ? '¬' : ''}${headLit.predicate}(${headLit.args.join(', ')})`,
        englishRule: cleaned,
        source: options?.source ?? (isViol ? 'SECURITY_INVARIANT' : 'VERIFIED_HORN'),
        body: validBody,
        head: headLit,
        isViolationLaw: isViol,
        headArabicRoot: rootHint,
        headArabicLabel: headAr,
        headEnglishLabel: headEn,
        headDimension: dimMatch?.dimension ?? headLit.predicate,
        sourceSpan: options?.sourceSpan,
      };
    }
  }

  // 2. Arabic Causal Law:
  //    `كل [جسم|شيء|مادة|عنصر|...] (قابل لـ...|صفة) <فعل_نتيجة> إذا <فعل_شرط>`
  //    or `إذا <فعل_شرط> ...`
  const mArLaw = cleaned.match(
    /^(?:كل|أي)\s+(?:جسم|شيء|مادة|ماده|عنصر|كائن|إناء|وعاء)\s+(.+?)\s+([^\s]+)\s+(?:إذا|اذا|عندما|متى|حين)\s+([^\s]+)(?:\s+.*)?$/
  );
  if (mArLaw) {
    const propPhrase = mArLaw[1].trim();
    const resultVerb = mArLaw[2].trim();
    const triggerVerb = mArLaw[3].trim();

    const triggerRoot = extractArabicCapabilityOrVerbRoot(triggerVerb, corpus);
    const resultRoot = extractArabicCapabilityOrVerbRoot(resultVerb, corpus);
    const capMatch = propPhrase.match(/(?:قابل|قابلة)\s+(لل[\u0600-\u06FF]+|ل[\u0600-\u06FF]+)/);
    const propRoot = capMatch
      ? extractArabicCapabilityOrVerbRoot(capMatch[1], corpus)
      : extractArabicCapabilityOrVerbRoot(propPhrase, corpus);

    if (triggerRoot && resultRoot) {
      const passiveAr = stripDiacritics(
        synthesizeMorphWord(resultRoot, 'I', 'passive_participle', 'M')
      );
      const resultEn = ROOT_EN_RESULT_LABEL[resultRoot] ?? normBareAr(resultVerb);
      const bodyLit1: HornLiteral = propRoot
        ? { predicate: 'capable_root', args: ['?X', propRoot] }
        : { predicate: 'prop', args: ['?X', normalizeAtomConst(propPhrase)] };
      const bodyLit2: HornLiteral = { predicate: 'event_root_pat', args: [triggerRoot, '?X'] };
      const headPred = ROOT_EN_RESULT_LABEL[resultRoot] ?? `state_${resultRoot}`;
      const dimMatch = resolveDimensionMatch(resultEn, passiveAr);
      return {
        id: options?.id ?? `ULAW_${Date.now().toString(36).slice(-5).toUpperCase()}`,
        version: 1,
        retracted: false,
        enabled: true,
        name: `Arabic Causal Law: ${propPhrase} + ${triggerRoot} ⇒ ${resultRoot}`,
        formalNotation: `${bodyLit1.predicate}(${bodyLit1.args.join(', ')}) ∧ event_root_pat(${triggerRoot}, ?X) ⇒ ${headPred}(?X)`,
        arabicRule: cleaned,
        source: options?.source ?? 'NL_ARABIC',
        body: [bodyLit1, bodyLit2],
        head: { predicate: headPred, args: ['?X'] },
        headArabicRoot: resultRoot,
        headArabicLabel: passiveAr,
        headEnglishLabel: resultEn,
        headDimension: dimMatch?.dimension ?? headPred,
        sourceSpan: options?.sourceSpan,
      };
    }
  }

  // 3. English Causal Law:
  //    `All/Every <propAdj> objects/things/materials/items/substances <resultVerb> when <triggerVerb>`
  const mEnLaw = cleaned.match(
    /^(?:all|every)\s+([A-Za-z][A-Za-z-]{1,28})\s+(?:objects?|things?|materials?|items?|substances?|crystals?|surfaces?)\s+(?:will\s+)?([A-Za-z][A-Za-z-]{1,28})\s+(?:when|if)\s+(?:they\s+are\s+|it\s+is\s+)?([A-Za-z][A-Za-z-]{1,28})$/i
  );
  if (mEnLaw) {
    const propWord = mEnLaw[1].toLowerCase();
    const resVerb = mEnLaw[2].toLowerCase();
    const trigVerb = mEnLaw[3].toLowerCase();
    const propRoot = extractArabicCapabilityOrVerbRoot(propWord, corpus);
    const trigRoot = extractArabicCapabilityOrVerbRoot(trigVerb, corpus);
    const resRoot = extractArabicCapabilityOrVerbRoot(resVerb, corpus);

    const bodyLit1: HornLiteral = propRoot
      ? { predicate: 'capable_root', args: ['?X', propRoot] }
      : { predicate: normalizePredicateName(propWord), args: ['?X'] };
    const bodyLit2: HornLiteral = trigRoot
      ? { predicate: 'event_root_pat', args: [trigRoot, '?X'] }
      : { predicate: 'event_pat', args: [normalizePredicateName(trigVerb), '?X'] };
    const headPred =
      ROOT_EN_RESULT_LABEL[resRoot ?? ''] ??
      (resVerb.endsWith('e') ? `${resVerb}d` : resVerb.endsWith('ed') ? resVerb : `${resVerb}ed`);
    const arLabel = resRoot
      ? stripDiacritics(synthesizeMorphWord(resRoot, 'I', 'passive_participle', 'M'))
      : undefined;

    const dimMatch = resolveDimensionMatch(headPred, arLabel);
    return {
      id: options?.id ?? `ULAW_${Date.now().toString(36).slice(-5).toUpperCase()}`,
      version: 1,
      retracted: false,
      enabled: true,
      name: `Causal Law: ${propWord} + ${trigVerb} ⇒ ${headPred}`,
      formalNotation: `${bodyLit1.predicate}(${bodyLit1.args.join(', ')}) ∧ ${bodyLit2.predicate}(${bodyLit2.args.join(', ')}) ⇒ ${headPred}(?X)`,
      englishRule: cleaned,
      source: options?.source ?? 'NL_ENGLISH',
      body: [bodyLit1, bodyLit2],
      head: { predicate: headPred, args: ['?X'] },
      headArabicRoot: resRoot,
      headArabicLabel: arLabel,
      headEnglishLabel: headPred,
      headDimension: dimMatch?.dimension ?? headPred,
      sourceSpan: options?.sourceSpan,
    };
  }

  return null;
}

// ============================================================================
// 5. ATOM SEEDING FROM 𝒦 (FACTS) + Σ_t (SITUATION + LOSSLESS SPECS)
// ============================================================================

function makeAtomKey(predicate: string, args: string[]): string {
  return `${predicate}(${args.join(',')})`;
}

function addSeedAtom(atoms: Map<string, UnifiedAtom>, atom: UnifiedAtom): void {
  const existing = atoms.get(atom.atomKey);
  if (!existing) {
    atoms.set(atom.atomKey, atom);
    return;
  }
  // Merge sourceSpans and keep explicit NEGATIVE if explicitly asserted more recently, or track conflict separately
  const mergedSpans = [...existing.sourceSpans];
  for (const sp of atom.sourceSpans) {
    if (!mergedSpans.some((m) => m.start === sp.start && m.end === sp.end && m.line === sp.line)) {
      mergedSpans.push(sp);
    }
  }
  atoms.set(atom.atomKey, {
    ...existing,
    sourceSpans: mergedSpans,
  });
}

function addUnaryPropAndAliases(
  atoms: Map<string, UnifiedAtom>,
  entityKey: string,
  entityDisp: string,
  propRaw: string,
  polarity: 'POSITIVE' | 'NEGATIVE',
  sourceKind: UnifiedAtom['sourceKind'],
  sourceSpans: SourceSpan[],
  premise: string,
  corpus: LexiconCorpus
): void {
  const propNorm = normalizePredicateName(propRaw);
  const unaryKey = makeAtomKey(propNorm, [entityKey]);
  addSeedAtom(atoms, {
    atomKey: unaryKey,
    predicate: propNorm,
    args: [entityKey],
    argDisplays: [entityDisp],
    polarity,
    sourceKind,
    sourceSpans,
    parentAtomKeys: [],
    provenanceSteps: [`${sourceKind}: ${propNorm}(${entityDisp}) = ${polarity} ("${premise}")`],
  });

  const propValKey = normalizeAtomConst(propRaw);
  addSeedAtom(atoms, {
    atomKey: makeAtomKey('prop', [entityKey, propValKey]),
    predicate: 'prop',
    args: [entityKey, propValKey],
    argDisplays: [entityDisp, propRaw],
    polarity,
    sourceKind,
    sourceSpans,
    parentAtomKeys: [],
    provenanceSteps: [`${sourceKind}: prop(${entityDisp}, ${propRaw}) = ${polarity}`],
  });

  const root = extractArabicCapabilityOrVerbRoot(propRaw, corpus);
  if (root) {
    addSeedAtom(atoms, {
      atomKey: makeAtomKey('capable_root', [entityKey, root]),
      predicate: 'capable_root',
      args: [entityKey, root],
      argDisplays: [entityDisp, root],
      polarity,
      sourceKind,
      sourceSpans,
      parentAtomKeys: [],
      provenanceSteps: [`RootCapability: capable_root(${entityDisp}, ${root}) = ${polarity}`],
    });
  }
}

export function collectUnifiedSeedAtoms(params: {
  facts: VerifiedFact[];
  situationState?: SituationWorldState;
  losslessResult?: LosslessFrontendResult;
  corpus?: LexiconCorpus;
}): {
  atoms: Map<string, UnifiedAtom>;
  directConflicts: ClosureContradiction[];
} {
  const corpus = params.corpus ?? DEFAULT_LEXICON;
  const atoms = new Map<string, UnifiedAtom>();
  const directConflicts: ClosureContradiction[] = [];

  const registerChecked = (atom: UnifiedAtom) => {
    const existing = atoms.get(atom.atomKey);
    if (existing && existing.polarity !== atom.polarity) {
      directConflicts.push({
        kind: 'POLARITY_CONFLICT',
        atomKey: atom.atomKey,
        reasonEn: `Polarity contradiction on ${atom.atomKey}: ${existing.polarity} conflicts with ${atom.polarity}.`,
        reasonAr: `تعارض قطبي على ${atom.atomKey}: ${existing.polarity} يناقض ${atom.polarity}.`,
        violatingSpans: [...existing.sourceSpans, ...atom.sourceSpans],
        existingAtom: existing,
        conflictingAtom: atom,
      });
      return;
    }
    addSeedAtom(atoms, atom);
  };

  // 1. Seed timeless VerifiedFact[] from Semantic KB (𝒦)
  for (const f of params.facts) {
    const subjKey = canonicalizeEntityKey(f.subject);
    const objKey = canonicalizeEntityKey(f.object);
    const pol: 'POSITIVE' | 'NEGATIVE' = f.polarity === 'NEGATIVE' ? 'NEGATIVE' : 'POSITIVE';
    const syntheticSpan: SourceSpan = {
      start: 0,
      end: f.sentence.length,
      line: 1,
      rawText: f.sentence,
    };
    const pred = f.clauseType === 'IS_A' ? 'is_a' : f.clauseType === 'IN' ? 'in_loc' : 'verb_root';
    if (pred === 'verb_root') {
      registerChecked({
        atomKey: makeAtomKey('verb_root', [f.verbRoot, subjKey, objKey]),
        predicate: 'verb_root',
        args: [f.verbRoot, subjKey, objKey],
        argDisplays: [f.verbRoot, f.subject, f.object],
        polarity: pol,
        sourceKind: 'KB_FACT',
        sourceSpans: [syntheticSpan],
        parentAtomKeys: [],
        provenanceSteps: [`KB Fact [${f.id}]: ${f.sentence}`],
        arabicClause: f.sentence,
      });
      if (pol === 'POSITIVE' && objKey) {
        registerChecked({
          atomKey: makeAtomKey('event_root_pat', [f.verbRoot, objKey]),
          predicate: 'event_root_pat',
          args: [f.verbRoot, objKey],
          argDisplays: [f.verbRoot, f.object],
          polarity: 'POSITIVE',
          sourceKind: 'KB_FACT',
          sourceSpans: [syntheticSpan],
          parentAtomKeys: [],
          provenanceSteps: [`KB Event Patient [${f.id}]: ${f.verbRoot}(_, ${f.object})`],
        });
      }
    } else {
      registerChecked({
        atomKey: makeAtomKey(pred, [subjKey, objKey]),
        predicate: pred,
        args: [subjKey, objKey],
        argDisplays: [f.subject, f.object],
        polarity: pol,
        sourceKind: 'KB_FACT',
        sourceSpans: [syntheticSpan],
        parentAtomKeys: [],
        provenanceSteps: [`KB Fact [${f.id}]: ${f.sentence}`],
        arabicClause: f.sentence,
      });
    }
  }

  // 2. Seed live SituationWorldState (Σ_t)
  const sit = params.situationState;
  if (sit) {
    // 2A. Explicit unified property assertions (`الزجاج قابل للكسر`, `glass is brittle`)
    for (const p of sit.unifiedProperties ?? []) {
      const spans = p.sourceSpan ? [p.sourceSpan] : [];
      addUnaryPropAndAliases(
        atoms,
        p.entityKey,
        p.entityDisplay,
        p.propDisplay,
        p.polarity,
        'PROPERTY',
        spans,
        p.premise,
        corpus
      );
      if (p.capableRoot) {
        registerChecked({
          atomKey: makeAtomKey('capable_root', [p.entityKey, p.capableRoot]),
          predicate: 'capable_root',
          args: [p.entityKey, p.capableRoot],
          argDisplays: [p.entityDisplay, p.capableRoot],
          polarity: p.polarity,
          sourceKind: 'PROPERTY',
          sourceSpans: spans,
          parentAtomKeys: [],
          provenanceSteps: [`Property: capable_root(${p.entityDisplay}, ${p.capableRoot}) ("${p.premise}")`],
          arabicClause: p.premise,
        });
      }
    }

    // 2B. Committed states (`sit.states`)
    for (const [entityKey, dimMap] of Object.entries(sit.states ?? {})) {
      const disp = sit.entityDisplays[entityKey] ?? entityKey;
      for (const st of Object.values(dimMap)) {
        // Do NOT re-seed atoms that were previously derived by a UnifiedHornLaw so retracting works cleanly!
        if (st.derivedFromRuleId) continue;
        const cleanEn = st.labelEn.replace(/^not\s+/i, '').trim().toLowerCase();
        const isLiteralNot = /^not\s+/i.test(st.labelEn.trim());
        const pol: 'POSITIVE' | 'NEGATIVE' = isLiteralNot ? 'NEGATIVE' : 'POSITIVE';
        const spans = st.sourceSpan
          ? [st.sourceSpan]
          : [{ start: 0, end: st.premise.length, line: 1, rawText: st.premise }];

        // Route-level boolean attributes (e.g., mutates_state, has_auth) stored in states
        if (/^(?:GET|POST|PUT|PATCH|DELETE)\s+\//i.test(disp) || entityKey.startsWith('post ') || entityKey.startsWith('get ') || entityKey.startsWith('put ') || entityKey.startsWith('patch ') || entityKey.startsWith('delete ')) {
          const pred = normalizePredicateName(st.dimension);
          registerChecked({
            atomKey: makeAtomKey(pred, [entityKey]),
            predicate: pred,
            args: [entityKey],
            argDisplays: [disp],
            polarity: st.value ? 'POSITIVE' : 'NEGATIVE',
            sourceKind: 'LOSSLESS_SPEC',
            sourceSpans: spans,
            parentAtomKeys: [],
            provenanceSteps: [`Route Attr [ST-${st.step}]: ${pred}(${disp}) = ${String(st.value)}`],
          });
          continue;
        }

        addUnaryPropAndAliases(
          atoms,
          entityKey,
          disp,
          cleanEn,
          pol,
          'SITUATION_STATE',
          spans,
          st.premise,
          corpus
        );
        registerChecked({
          atomKey: makeAtomKey('state', [entityKey, normalizeAtomConst(cleanEn)]),
          predicate: 'state',
          args: [entityKey, normalizeAtomConst(cleanEn)],
          argDisplays: [disp, st.labelEn],
          polarity: pol,
          sourceKind: 'SITUATION_STATE',
          sourceSpans: spans,
          parentAtomKeys: [],
          provenanceSteps: [`State [ST-${st.step}]: ${disp} is ${st.labelEn}`],
        });
      }
    }

    // 2C. Morphological events & active verb-patient links (`أسقط زيد الزجاج` -> event_root_pat(س-ق-ط, الزجاج))
    for (const [entityKey, morphMap] of Object.entries(sit.morphFacts ?? {})) {
      const agentDisp = sit.entityDisplays[entityKey] ?? entityKey;
      for (const mf of Object.values(morphMap)) {
        if (mf.derivedFromRuleId) continue;
        const spans = mf.sourceSpan
          ? [mf.sourceSpan]
          : [{ start: 0, end: mf.premise.length, line: 1, rawText: mf.premise }];
        const pol: 'POSITIVE' | 'NEGATIVE' = mf.holds ? 'POSITIVE' : 'NEGATIVE';
        registerChecked({
          atomKey: makeAtomKey('morph', [mf.root, mf.form, mf.slot, entityKey]),
          predicate: 'morph',
          args: [mf.root, mf.form, mf.slot, entityKey],
          argDisplays: [mf.root, mf.form, mf.slot, agentDisp],
          polarity: pol,
          sourceKind: 'SITUATION_EVENT',
          sourceSpans: spans,
          parentAtomKeys: [],
          provenanceSteps: [`Morph [ST-${mf.step}]: ${mf.generatedClauseAr} (${mf.root}|${mf.form})`],
        });

        if (pol === 'POSITIVE' && mf.slot === 'verb_active' && mf.relatedEntityKey) {
          const patKey = mf.relatedEntityKey;
          const patDisp = mf.relatedEntityDisplay ?? sit.entityDisplays[patKey] ?? patKey;
          registerChecked({
            atomKey: makeAtomKey('event_root_pat', [mf.root, patKey]),
            predicate: 'event_root_pat',
            args: [mf.root, patKey],
            argDisplays: [mf.root, patDisp],
            polarity: 'POSITIVE',
            sourceKind: 'SITUATION_EVENT',
            sourceSpans: spans,
            parentAtomKeys: [],
            provenanceSteps: [`Causal Event: (${mf.root}) on "${patDisp}" from "${mf.premise}"`],
          });
          registerChecked({
            atomKey: makeAtomKey('verb_root', [mf.root, entityKey, patKey]),
            predicate: 'verb_root',
            args: [mf.root, entityKey, patKey],
            argDisplays: [mf.root, agentDisp, patDisp],
            polarity: 'POSITIVE',
            sourceKind: 'SITUATION_EVENT',
            sourceSpans: spans,
            parentAtomKeys: [],
            provenanceSteps: [`Verb Event: ${mf.root}(${agentDisp}, ${patDisp}) ("${mf.premise}")`],
          });
          // Map root to English canonical verb event aliases if applicable (pure lexicon bridge)
          if (mf.root === 'س-ق-ط') {
            registerChecked({
              atomKey: makeAtomKey('dropped', [entityKey, patKey]),
              predicate: 'dropped',
              args: [entityKey, patKey],
              argDisplays: [agentDisp, patDisp],
              polarity: 'POSITIVE',
              sourceKind: 'SITUATION_EVENT',
              sourceSpans: spans,
              parentAtomKeys: [],
              provenanceSteps: [`Root→Verb(س-ق-ط): dropped(${agentDisp}, ${patDisp})`],
            });
            registerChecked({
              atomKey: makeAtomKey('event_pat', ['dropped', patKey]),
              predicate: 'event_pat',
              args: ['dropped', patKey],
              argDisplays: ['dropped', patDisp],
              polarity: 'POSITIVE',
              sourceKind: 'SITUATION_EVENT',
              sourceSpans: spans,
              parentAtomKeys: [],
              provenanceSteps: [`Event Patient: dropped(_, ${patDisp})`],
            });
          }
        }
      }
    }

    // 2D. VerbEvents (English & v7 frames: e.g. `Zaid dropped the glass` or `Omar heated wood`)
    for (const [agentKey, predMap] of Object.entries(sit.verbEvents ?? {})) {
      const agentDisp = sit.entityDisplays[agentKey] ?? agentKey;
      for (const ve of Object.values(predMap)) {
        const spans = [{ start: 0, end: ve.premise.length, line: 1, rawText: ve.premise }];
        const pol: 'POSITIVE' | 'NEGATIVE' = ve.holds ? 'POSITIVE' : 'NEGATIVE';
        const patKey = ve.patientKey;
        const patDisp = patKey ? sit.entityDisplays[patKey] ?? patKey : undefined;
        const predNorm = normalizePredicateName(ve.labelEn || ve.predId);
        if (patKey && patDisp) {
          registerChecked({
            atomKey: makeAtomKey(predNorm, [agentKey, patKey]),
            predicate: predNorm,
            args: [agentKey, patKey],
            argDisplays: [agentDisp, patDisp],
            polarity: pol,
            sourceKind: 'SITUATION_EVENT',
            sourceSpans: spans,
            parentAtomKeys: [],
            provenanceSteps: [`VerbEvent [ST-${ve.step}]: ${predNorm}(${agentDisp}, ${patDisp})`],
          });
          if (pol === 'POSITIVE') {
            registerChecked({
              atomKey: makeAtomKey('event_pat', [predNorm, patKey]),
              predicate: 'event_pat',
              args: [predNorm, patKey],
              argDisplays: [predNorm, patDisp],
              polarity: 'POSITIVE',
              sourceKind: 'SITUATION_EVENT',
              sourceSpans: spans,
              parentAtomKeys: [],
              provenanceSteps: [`Event Patient: ${predNorm}(_, ${patDisp})`],
            });
            const vRoot = extractArabicCapabilityOrVerbRoot(predNorm, corpus);
            if (vRoot) {
              registerChecked({
                atomKey: makeAtomKey('event_root_pat', [vRoot, patKey]),
                predicate: 'event_root_pat',
                args: [vRoot, patKey],
                argDisplays: [vRoot, patDisp],
                polarity: 'POSITIVE',
                sourceKind: 'SITUATION_EVENT',
                sourceSpans: spans,
                parentAtomKeys: [],
                provenanceSteps: [`Root Event Patient: ${vRoot}(_, ${patDisp})`],
              });
            }
          }
        }
      }
    }

    // 2E. Persisted lossless route specs on `situationState` (across turns)
    for (const r of sit.routeSpecs ?? []) {
      seedRouteAtoms(r, atoms, directConflicts);
    }

    // 2F. Conceptual relations (`sit.conceptualRelations`)
    for (const cr of Object.values(sit.conceptualRelations ?? {})) {
      if ((cr as { derivedFromRuleId?: string }).derivedFromRuleId) continue;
      const spans = [{ start: 0, end: cr.premise.length, line: 1, rawText: cr.premise }];
      const pol: 'POSITIVE' | 'NEGATIVE' = cr.polarity;
      if (cr.relationKind === 'IS_A') {
        addUnaryPropAndAliases(atoms, cr.subjectKey, cr.subjectEn, cr.objectEn, pol, 'SITUATION_RELATION', spans, cr.premise, corpus);
        registerChecked({
          atomKey: makeAtomKey('is_a', [cr.subjectKey, cr.objectKey]),
          predicate: 'is_a',
          args: [cr.subjectKey, cr.objectKey],
          argDisplays: [cr.subjectEn, cr.objectEn],
          polarity: pol,
          sourceKind: 'SITUATION_RELATION',
          sourceSpans: spans,
          parentAtomKeys: [],
          provenanceSteps: [`Relation [${cr.id}]: ${cr.clauseEn}`],
        });
      } else {
        const pred = normalizePredicateName(cr.relationEn || cr.relationKey);
        const args = cr.objectKey === '__NONE__' ? [cr.subjectKey] : [cr.subjectKey, cr.objectKey];
        const dispArgs = cr.objectKey === '__NONE__' ? [cr.subjectEn] : [cr.subjectEn, cr.objectEn];
        registerChecked({
          atomKey: makeAtomKey(pred, args),
          predicate: pred,
          args,
          argDisplays: dispArgs,
          polarity: pol,
          sourceKind: 'SITUATION_RELATION',
          sourceSpans: spans,
          parentAtomKeys: [],
          provenanceSteps: [`Relation [${cr.id}]: ${cr.clauseEn}`],
        });
      }
    }
  }

  // 3. Seed incoming Phase 8 LosslessFrontendResult (preserving exact `SourceSpan`!)
  if (params.losslessResult) {
    for (const r of params.losslessResult.routes) {
      seedRouteAtoms(r, atoms, directConflicts);
    }
    for (const a of [...params.losslessResult.assertions, ...params.losslessResult.entailedAssertions]) {
      const pred = normalizePredicateName(a.dimension);
      const isBool = typeof a.value === 'boolean';
      const pol: 'POSITIVE' | 'NEGATIVE' = isBool
        ? a.value
          ? 'POSITIVE'
          : 'NEGATIVE'
        : a.polarity;
      const spans = [a.sourceSpan];
      // Route-level boolean attributes (`mutates_state`, `has_auth`, etc.)
      if (/^(?:GET|POST|PUT|PATCH|DELETE)\s+\//i.test(a.entity)) {
        registerChecked({
          atomKey: makeAtomKey(pred, [a.entityKey]),
          predicate: pred,
          args: [a.entityKey],
          argDisplays: [a.entity],
          polarity: pol,
          sourceKind: 'LOSSLESS_SPEC',
          sourceSpans: spans,
          parentAtomKeys: [],
          provenanceSteps: [`Spec L${a.sourceSpan.line}: ${pred}(${a.entity}) = ${pol}`],
        });
      } else {
        addUnaryPropAndAliases(
          atoms,
          a.entityKey,
          a.entity,
          a.rawPredicate,
          pol,
          'LOSSLESS_SPEC',
          spans,
          a.sourceSpan.rawText,
          corpus
        );
      }
    }
  }

  return { atoms, directConflicts };
}

function seedRouteAtoms(
  r: ExtractedRouteSpec,
  atoms: Map<string, UnifiedAtom>,
  directConflicts: ClosureContradiction[]
): void {
  const routeIdKey = r.routeKey.toLowerCase();
  const spans = [r.sourceSpan];
  const register = (atom: UnifiedAtom) => {
    const existing = atoms.get(atom.atomKey);
    if (existing && existing.polarity !== atom.polarity) {
      directConflicts.push({
        kind: 'POLARITY_CONFLICT',
        atomKey: atom.atomKey,
        reasonEn: `Route spec contradiction on ${atom.atomKey}: ${existing.polarity} vs ${atom.polarity}.`,
        reasonAr: `تعارض مواصفة المسار على ${atom.atomKey}.`,
        violatingSpans: [...existing.sourceSpans, ...atom.sourceSpans],
        existingAtom: existing,
        conflictingAtom: atom,
      });
      return;
    }
    addSeedAtom(atoms, atom);
  };

  register({
    atomKey: makeAtomKey('route', [routeIdKey]),
    predicate: 'route',
    args: [routeIdKey],
    argDisplays: [r.routeKey],
    polarity: 'POSITIVE',
    sourceKind: 'LOSSLESS_SPEC',
    sourceSpans: spans,
    parentAtomKeys: [],
    provenanceSteps: [`Route Spec L${r.sourceSpan.line}: ${r.routeKey}`],
  });

  register({
    atomKey: makeAtomKey('http_method', [routeIdKey, r.method.toLowerCase()]),
    predicate: 'http_method',
    args: [routeIdKey, r.method.toLowerCase()],
    argDisplays: [r.routeKey, r.method],
    polarity: 'POSITIVE',
    sourceKind: 'LOSSLESS_SPEC',
    sourceSpans: spans,
    parentAtomKeys: [],
    provenanceSteps: [`Route Method L${r.sourceSpan.line}: ${r.method} ${r.path}`],
  });

  for (const [attrKey, attrVal] of Object.entries(r.attributes ?? {})) {
    const normPred = normalizePredicateName(attrKey);
    if (typeof attrVal === 'boolean') {
      register({
        atomKey: makeAtomKey(normPred, [routeIdKey]),
        predicate: normPred,
        args: [routeIdKey],
        argDisplays: [r.routeKey],
        polarity: attrVal ? 'POSITIVE' : 'NEGATIVE',
        sourceKind: 'LOSSLESS_SPEC',
        sourceSpans: spans,
        parentAtomKeys: [],
        provenanceSteps: [`Route Attr L${r.sourceSpan.line}: ${normPred}(${r.routeKey}) = ${String(attrVal)}`],
      });
    } else {
      register({
        atomKey: makeAtomKey('route_attr', [routeIdKey, normPred, normalizeAtomConst(attrVal)]),
        predicate: 'route_attr',
        args: [routeIdKey, normPred, normalizeAtomConst(attrVal)],
        argDisplays: [r.routeKey, attrKey, attrVal],
        polarity: 'POSITIVE',
        sourceKind: 'LOSSLESS_SPEC',
        sourceSpans: spans,
        parentAtomKeys: [],
        provenanceSteps: [`Route Attr L${r.sourceSpan.line}: ${r.routeKey}.${attrKey} = ${attrVal}`],
      });
    }
  }
}

// ============================================================================
// 6. PURE FIRST-ORDER VARIABLE UNIFIER & LEAST-FIXED-POINT CLOSURE (Ω_t)
// ============================================================================

interface UnificationMatch {
  env: Record<string, string>;
  displays: Record<string, string>;
  matchedAtoms: UnifiedAtom[];
}

function unifyBodyLiterals(
  posLiterals: HornLiteral[],
  negLiterals: HornLiteral[],
  atoms: Map<string, UnifiedAtom>,
  allPositiveAtoms: UnifiedAtom[],
  litIdx: number,
  env: Record<string, string>,
  displays: Record<string, string>,
  matchedAtoms: UnifiedAtom[],
  out: UnificationMatch[],
  maxMatches = 64
): void {
  if (out.length >= maxMatches) return;

  if (litIdx >= posLiterals.length) {
    // Check all negated literals against the full closed-world / explicit-negative atom table!
    for (const negLit of negLiterals) {
      const boundArgs: string[] = [];
      let allBound = true;
      for (const a of negLit.args) {
        if (a === '_') {
          allBound = false;
          break;
        }
        if (a.startsWith('?')) {
          const val = env[a];
          if (!val) {
            allBound = false;
            break;
          }
          boundArgs.push(val);
        } else {
          boundArgs.push(normalizeAtomConst(a));
        }
      }
      if (!allBound) return;
      const targetKey = makeAtomKey(negLit.predicate, boundArgs);
      const existing = atoms.get(targetKey);
      // ¬Q(t) holds iff Q(t) is explicitly NEGATIVE OR absent from POSITIVE facts (closed-world)
      if (existing && existing.polarity === 'POSITIVE') {
        return; // Negated literal falsified because Q(t) is positively proven
      }
    }
    out.push({ env: { ...env }, displays: { ...displays }, matchedAtoms: [...matchedAtoms] });
    return;
  }

  const lit = posLiterals[litIdx];
  for (const cand of allPositiveAtoms) {
    if (cand.predicate !== lit.predicate) continue;
    if (cand.args.length !== lit.args.length) continue;

    let ok = true;
    const nextEnv: Record<string, string> = { ...env };
    const nextDisplays: Record<string, string> = { ...displays };

    for (let i = 0; i < lit.args.length; i++) {
      const patArg = lit.args[i];
      const atomVal = cand.args[i];
      const atomDisp = cand.argDisplays[i] ?? atomVal;
      if (patArg === '_') continue;
      if (patArg.startsWith('?')) {
        if (nextEnv[patArg] !== undefined) {
          if (nextEnv[patArg] !== atomVal) {
            ok = false;
            break;
          }
        } else {
          nextEnv[patArg] = atomVal;
          nextDisplays[patArg] = atomDisp;
        }
      } else {
        const patConst = normalizeAtomConst(patArg);
        if (patConst !== atomVal) {
          ok = false;
          break;
        }
      }
    }

    if (ok) {
      unifyBodyLiterals(
        posLiterals,
        negLiterals,
        atoms,
        allPositiveAtoms,
        litIdx + 1,
        nextEnv,
        nextDisplays,
        [...matchedAtoms, cand],
        out,
        maxMatches
      );
    }
  }
}

export function getActiveUnifiedLaws(
  situationState?: SituationWorldState,
  hornRules: HornRule[] = []
): UnifiedHornLaw[] {
  const byId = new Map<string, UnifiedHornLaw>();
  // 1. Seed default KB laws (can be overridden/retracted in situationState.unifiedLaws)
  for (const baseLaw of DEFAULT_UNIFIED_KB_LAWS) {
    byId.set(baseLaw.id, baseLaw);
  }
  // 2. Overlay persisted / user-compiled / versioned / retracted laws from situationState
  for (const stored of situationState?.unifiedLaws ?? []) {
    byId.set(stored.id, stored);
  }
  // 3. Bridge enabled non-retracted HornRules that have concrete premise/consequent roots
  for (const hr of hornRules) {
    if (!hr.enabled || hr.retracted) continue;
    if (byId.has(hr.id)) continue;
    if (hr.kind === 'implication' && hr.premiseRoot && hr.consequentRoot && hr.premiseRoot !== '*') {
      if (hr.premiseRoot.includes(':') && hr.consequentRoot.includes(':')) {
        // Spec rule: `order:payment=paid` -> `order:confirmation=confirmed`
        const [pEnt, pRest] = hr.premiseRoot.split(':');
        const [pDim, pVal] = pRest.split('=');
        const [cEnt, cRest] = hr.consequentRoot.split(':');
        const [cDim, cVal] = cRest.split('=');
        byId.set(hr.id, {
          id: hr.id,
          version: hr.version ?? 1,
          retracted: false,
          enabled: true,
          name: hr.name,
          formalNotation: hr.formalNotation,
          source: 'SPEC_RULE',
          body: [{ predicate: pDim, args: [pEnt, pVal].filter(Boolean).slice(0, 1) }],
          head: { predicate: cDim, args: [cEnt, cVal].filter(Boolean).slice(0, 1) },
        });
      } else {
        byId.set(hr.id, {
          id: hr.id,
          version: hr.version ?? 1,
          retracted: false,
          enabled: true,
          name: hr.name,
          formalNotation: hr.formalNotation,
          arabicRule: hr.arabicRule,
          source: 'VERIFIED_HORN',
          body: [{ predicate: 'verb_root', args: [hr.premiseRoot, '?X', '?Y'] }],
          head: { predicate: 'verb_root', args: [hr.consequentRoot, '?X', '?Y'] },
        });
      }
    }
  }
  return Array.from(byId.values());
}

/**
 * Computes Ω_t = lfp(T_{𝒦 ∪ ℛ}(Σ_t)) over timeless Semantic KB laws/facts and
 * live episodic + lossless spec facts, preserving `SourceSpan` provenance and
 * building the explicit `dependencyGraph` (`ruleId -> derivedAtomKeys`).
 */
export async function unifyWorldClosure(params: {
  facts: VerifiedFact[];
  rules?: HornRule[];
  situationState?: SituationWorldState;
  losslessResult?: LosslessFrontendResult;
  corpus?: LexiconCorpus;
  maxIterations?: number;
}): Promise<WorldClosureResult> {
  const corpus = params.corpus ?? DEFAULT_LEXICON;
  const maxIter = params.maxIterations ?? 8;
  const { atoms, directConflicts } = collectUnifiedSeedAtoms({
    facts: params.facts,
    situationState: params.situationState,
    losslessResult: params.losslessResult,
    corpus,
  });

  const allLaws = getActiveUnifiedLaws(params.situationState, params.rules ?? []);
  const activeLaws = allLaws.filter((l) => l.enabled && !l.retracted);
  const activeRuleVersions: Record<string, number> = {};
  for (const l of allLaws) {
    activeRuleVersions[l.id] = l.version;
  }

  const dependencyGraph: Record<string, string[]> = {};
  const derivedAtoms: UnifiedAtom[] = [];
  const violations: ClosureContradiction[] = [];
  const contradictions: ClosureContradiction[] = [...directConflicts];
  const seenViolationKeys = new Set<string>();

  let iterations = 0;
  for (let iter = 1; iter <= maxIter; iter++) {
    iterations = iter;
    let addedAny = false;
    const positiveAtoms = Array.from(atoms.values()).filter((a) => a.polarity === 'POSITIVE');

    for (const law of activeLaws) {
      const posLits = law.body.filter((l) => !l.negated);
      const negLits = law.body.filter((l) => Boolean(l.negated));
      if (posLits.length === 0) continue;

      const matches: UnificationMatch[] = [];
      unifyBodyLiterals(posLits, negLits, atoms, positiveAtoms, 0, {}, {}, [], matches);

      for (const m of matches) {
        const groundedArgs: string[] = [];
        const groundedDisplays: string[] = [];
        let missingVar = false;
        for (const hArg of law.head.args) {
          if (hArg.startsWith('?')) {
            const v = m.env[hArg];
            if (!v) {
              missingVar = true;
              break;
            }
            groundedArgs.push(v);
            groundedDisplays.push(m.displays[hArg] ?? v);
          } else {
            const c = normalizeAtomConst(hArg);
            groundedArgs.push(c);
            groundedDisplays.push(hArg);
          }
        }
        if (missingVar) continue;

        const headKey = makeAtomKey(law.head.predicate, groundedArgs);
        const headPolarity: 'POSITIVE' | 'NEGATIVE' = law.head.negated ? 'NEGATIVE' : 'POSITIVE';
        const spanDedup: SourceSpan[] = [];
        for (const ma of m.matchedAtoms) {
          for (const sp of ma.sourceSpans) {
            if (!spanDedup.some((s) => s.start === sp.start && s.end === sp.end && s.line === sp.line)) {
              spanDedup.push(sp);
            }
          }
        }

        const primaryDisp = groundedDisplays[0] ?? groundedArgs[0] ?? '';
        let arLabel = law.headArabicLabel;
        if (!arLabel && law.headArabicRoot) {
          const g = inferArabicEntityGender(primaryDisp);
          arLabel = stripDiacritics(
            synthesizeMorphWord(law.headArabicRoot, 'I', 'passive_participle', g)
          );
        }
        const enLabel = law.headEnglishLabel ?? law.head.predicate;
        const arabicClause = arLabel ? `${primaryDisp} ${arLabel}` : `${law.head.predicate}(${groundedDisplays.join(', ')})`;
        const englishClause = `${primaryDisp} is ${enLabel}`;

        const candidateAtom: UnifiedAtom = {
          atomKey: headKey,
          predicate: law.head.predicate,
          args: groundedArgs,
          argDisplays: groundedDisplays,
          polarity: headPolarity,
          sourceKind: 'DERIVED',
          sourceSpans: spanDedup,
          ruleId: law.id,
          ruleVersion: law.version,
          parentAtomKeys: m.matchedAtoms.map((a) => a.atomKey),
          provenanceSteps: [
            ...m.matchedAtoms.flatMap((a) => a.provenanceSteps.slice(-1)),
            `Law [${law.id} v${law.version}]: ${law.formalNotation} ⇒ ${headKey} (${arabicClause})`,
          ],
          arabicClause,
          englishClause,
        };

        if (!dependencyGraph[law.id]) dependencyGraph[law.id] = [];
        if (!dependencyGraph[law.id].includes(headKey)) {
          dependencyGraph[law.id].push(headKey);
        }

        if (law.isViolationLaw && headPolarity === 'POSITIVE') {
          if (!seenViolationKeys.has(`${law.id}:${headKey}`)) {
            seenViolationKeys.add(`${law.id}:${headKey}`);
            const spanSummary = spanDedup
              .map((sp) => `L${sp.line} "${sp.rawText}"`)
              .join(', ');
            const viol: ClosureContradiction = {
              kind: 'INVARIANT_VIOLATION',
              atomKey: headKey,
              ruleId: law.id,
              ruleVersion: law.version,
              ruleNotation: law.formalNotation,
              reasonEn: `Invariant Violation [${law.id} v${law.version}]: ${law.formalNotation} triggered on ${spanSummary || primaryDisp}.`,
              reasonAr: `مخالفة قاعدة معرفية [${law.id} v${law.version}]: ${law.arabicRule ?? law.formalNotation} عند ${spanSummary || primaryDisp}.`,
              violatingSpans: spanDedup,
              lawSpan: law.sourceSpan,
              conflictingAtom: candidateAtom,
              bindings: m.env,
            };
            violations.push(viol);
            contradictions.push(viol);
          }
        }

        const existing = atoms.get(headKey);
        if (existing) {
          if (existing.polarity !== headPolarity) {
            const cKey = `${law.id}:CONFLICT:${headKey}`;
            if (!seenViolationKeys.has(cKey)) {
              seenViolationKeys.add(cKey);
              contradictions.push({
                kind: 'POLARITY_CONFLICT',
                atomKey: headKey,
                ruleId: law.id,
                ruleVersion: law.version,
                ruleNotation: law.formalNotation,
                reasonEn: `Closure contradiction [${law.id} v${law.version}]: derived ${headKey} (${headPolarity}) conflicts with ${existing.polarity}.`,
                reasonAr: `تعارض إغلاق منطقي [${law.id} v${law.version}] على ${headKey}.`,
                violatingSpans: [...existing.sourceSpans, ...spanDedup],
                lawSpan: law.sourceSpan,
                existingAtom: existing,
                conflictingAtom: candidateAtom,
                bindings: m.env,
              });
            }
          }
          continue;
        }

        atoms.set(headKey, candidateAtom);
        derivedAtoms.push(candidateAtom);
        addedAny = true;
      }
    }

    if (!addedAny) break;
  }

  const closureHash = await sha256Hex(
    canonicalStringify({
      atoms: Array.from(atoms.keys()).sort(),
      derived: derivedAtoms.map((d) => ({ k: d.atomKey, r: d.ruleId, v: d.ruleVersion })),
      violations: violations.map((v) => ({ k: v.atomKey, r: v.ruleId })),
      activeRuleVersions,
    })
  );

  return {
    atoms,
    derivedAtoms,
    violations,
    contradictions,
    dependencyGraph,
    activeRuleVersions,
    iterations,
    closureHash,
  };
}

// ============================================================================
// 7. SYNC DERIVED Ω_t ATOMS <-> SITUATION WORLD STATE & DEPENDENCY GRAPH
// ============================================================================

export function syncWorldClosureToSituationState(
  state: SituationWorldState,
  closure: WorldClosureResult,
  allLaws: UnifiedHornLaw[]
): SituationWorldState {
  const nextStates = Object.fromEntries(
    Object.entries(state.states).map(([k, v]) => [k, { ...v }])
  );
  const nextMorph = Object.fromEntries(
    Object.entries(state.morphFacts).map(([k, v]) => [k, { ...v }])
  );
  const nextDisplays = { ...state.entityDisplays };
  const lawById = new Map(allLaws.map((l) => [l.id, l]));
  const stateDeps: Record<string, string[]> = {};

  // Clean previous derived-by-rule entries before re-syncing current closure
  for (const [eKey, dimMap] of Object.entries(nextStates)) {
    for (const [dim, st] of Object.entries(dimMap)) {
      if (st.derivedFromRuleId) {
        delete dimMap[dim];
      }
    }
    if (Object.keys(dimMap).length === 0) delete nextStates[eKey];
  }
  for (const [eKey, mMap] of Object.entries(nextMorph)) {
    for (const [mKey, mf] of Object.entries(mMap)) {
      if (mf.derivedFromRuleId) {
        delete mMap[mKey];
      }
    }
    if (Object.keys(mMap).length === 0) delete nextMorph[eKey];
  }

  let stepCounter = state.stepCounter;
  for (const d of closure.derivedAtoms) {
    if (!d.ruleId || d.args.length !== 1) continue;
    const law = lawById.get(d.ruleId);
    if (!law || law.isViolationLaw) continue;
    const eKey = d.args[0];
    const eDisp = d.argDisplays[0] ?? nextDisplays[eKey] ?? eKey;
    if (!nextDisplays[eKey]) nextDisplays[eKey] = eDisp;
    const g = inferArabicEntityGender(eDisp);
    const arLabel =
      law.headArabicRoot
        ? stripDiacritics(synthesizeMorphWord(law.headArabicRoot, 'I', 'passive_participle', g))
        : law.headArabicLabel ?? d.predicate;
    const enLabel = law.headEnglishLabel ?? d.predicate;
    const dimMatch = resolveDimensionMatch(enLabel, arLabel);
    const dim = law.headDimension ?? dimMatch?.dimension ?? d.predicate;
    const basePolarity = dimMatch ? dimMatch.value : true;
    const boolVal = d.polarity === 'POSITIVE' ? basePolarity : !basePolarity;

    stepCounter++;
    if (!nextStates[eKey]) nextStates[eKey] = {};
    const naturalSpans = d.sourceSpans.map((sp) => sp.rawText).filter(Boolean);
    const cleanPremise =
      naturalSpans.length > 0
        ? `${naturalSpans.join('، ')}${law.arabicRule ? ` (وفق القانون «${law.arabicRule}»)` : law.englishRule ? ` (${law.englishRule})` : ''}`
        : d.provenanceSteps.join(' | ');
    nextStates[eKey][dim] = {
      entityKey: eKey,
      entityDisplay: eDisp,
      dimension: dim,
      value: boolVal,
      labelAr: arLabel,
      labelEn: enLabel,
      step: stepCounter,
      premise: cleanPremise,
      proofHash: closure.closureHash,
      derivedFromRuleId: d.ruleId,
      derivedRuleVersion: d.ruleVersion,
      sourceSpan: d.sourceSpans[0],
    };
    if (!stateDeps[d.ruleId]) stateDeps[d.ruleId] = [];
    stateDeps[d.ruleId].push(`${eKey}|${dim}`);

    if (law.headArabicRoot) {
      if (!nextMorph[eKey]) nextMorph[eKey] = {};
      const mKey = `${law.headArabicRoot}|I|passive_participle`;
      nextMorph[eKey][mKey] = {
        entityKey: eKey,
        entityDisplay: eDisp,
        root: law.headArabicRoot,
        form: 'I',
        slot: 'passive_participle',
        holds: d.polarity === 'POSITIVE',
        generatedArabic: arLabel,
        generatedClauseAr: `${eDisp} ${arLabel}`,
        lawId: 'M3_TRANSITIVE_ROLE_ALGEBRA',
        provenance: `Ω_t closure [${d.ruleId} v${d.ruleVersion ?? 1}]: ${law.formalNotation}`,
        step: stepCounter,
        premise: d.provenanceSteps.join(' | '),
        proofHash: closure.closureHash,
        derivedFromRuleId: d.ruleId,
        sourceSpan: d.sourceSpans[0],
      };
    }
  }

  const combinedGraph: Record<string, string[]> = {};
  for (const [rid, keys] of Object.entries(closure.dependencyGraph)) {
    combinedGraph[rid] = Array.from(new Set([...keys, ...(stateDeps[rid] ?? [])]));
  }

  return {
    ...state,
    stepCounter,
    entityDisplays: nextDisplays,
    states: nextStates,
    morphFacts: nextMorph,
    unifiedLaws: allLaws,
    ruleDependencyGraph: combinedGraph,
  };
}

// ============================================================================
// 8. NON-MONOTONIC BELIEF REVISION (RETRACT / RESTORE / UPDATE + INVALIDATE)
// ============================================================================

export async function reviseBeliefRule(params: {
  ruleId: string;
  action: 'RETRACT' | 'RESTORE' | 'UPDATE';
  updatedLawText?: string;
  situationState: SituationWorldState;
  facts: VerifiedFact[];
  rules: HornRule[];
  corpus?: LexiconCorpus;
}): Promise<BeliefRevisionReport | null> {
  const corpus = params.corpus ?? DEFAULT_LEXICON;
  const currentLaws = getActiveUnifiedLaws(params.situationState, params.rules);
  const existingLaw = currentLaws.find((l) => l.id.toLowerCase() === params.ruleId.toLowerCase());
  const existingHornRule = params.rules.find((r) => r.id.toLowerCase() === params.ruleId.toLowerCase());

  if (!existingLaw && !existingHornRule) {
    return null;
  }

  const targetId = existingLaw?.id ?? existingHornRule!.id;
  const prevGraph = params.situationState.ruleDependencyGraph ?? {};
  const invalidatedKeys = [...(prevGraph[targetId] ?? [])];

  // Collect dependent atom/state keys transitively if other laws depended on invalidated keys
  const invalidatedStateKeys = invalidatedKeys.filter((k) => k.includes('|'));
  const invalidatedAtomKeys = invalidatedKeys.filter((k) => !k.includes('|'));

  // Strip derived states tagged with `derivedFromRuleId === targetId` (or dependent)
  const cleanedStates = Object.fromEntries(
    Object.entries(params.situationState.states).map(([k, v]) => [k, { ...v }])
  );
  const cleanedMorph = Object.fromEntries(
    Object.entries(params.situationState.morphFacts).map(([k, v]) => [k, { ...v }])
  );

  for (const [eKey, dimMap] of Object.entries(cleanedStates)) {
    for (const [dim, st] of Object.entries(dimMap)) {
      if (st.derivedFromRuleId === targetId) {
        if (!invalidatedStateKeys.includes(`${eKey}|${dim}`)) {
          invalidatedStateKeys.push(`${eKey}|${dim}`);
        }
        delete dimMap[dim];
      }
    }
    if (Object.keys(dimMap).length === 0) delete cleanedStates[eKey];
  }
  for (const [eKey, mMap] of Object.entries(cleanedMorph)) {
    for (const [mKey, mf] of Object.entries(mMap)) {
      if (mf.derivedFromRuleId === targetId) {
        delete mMap[mKey];
      }
    }
    if (Object.keys(mMap).length === 0) delete cleanedMorph[eKey];
  }

  let newVersion = (existingLaw?.version ?? existingHornRule?.version ?? 1) + 1;
  let updatedUnifiedLaws = currentLaws.map((l) => {
    if (l.id !== targetId) return l;
    if (params.action === 'RETRACT') {
      return { ...l, version: newVersion, retracted: true, enabled: false };
    }
    if (params.action === 'RESTORE') {
      return { ...l, version: newVersion, retracted: false, enabled: true };
    }
    // UPDATE
    if (params.updatedLawText) {
      const reparsed = parseUnifiedHornLaw(params.updatedLawText, {
        id: l.id,
        source: l.source,
        corpus,
      });
      if (reparsed) {
        return { ...reparsed, version: newVersion, retracted: false, enabled: true };
      }
    }
    return { ...l, version: newVersion, retracted: false, enabled: true };
  });

  if (!existingLaw && params.action === 'UPDATE' && params.updatedLawText) {
    const reparsed = parseUnifiedHornLaw(params.updatedLawText, {
      id: targetId,
      corpus,
    });
    if (reparsed) {
      updatedUnifiedLaws = [...updatedUnifiedLaws, { ...reparsed, version: newVersion }];
    }
  }

  const nextRules: HornRule[] = params.rules.map((r) => {
    if (r.id !== targetId) return r;
    if (params.action === 'RETRACT') {
      return { ...r, enabled: false, retracted: true, version: newVersion };
    }
    if (params.action === 'RESTORE') {
      return { ...r, enabled: true, retracted: false, version: newVersion };
    }
    return { ...r, enabled: true, retracted: false, version: newVersion };
  });

  const preClosureState: SituationWorldState = {
    ...params.situationState,
    states: cleanedStates,
    morphFacts: cleanedMorph,
    unifiedLaws: updatedUnifiedLaws,
  };

  const closure = await unifyWorldClosure({
    facts: params.facts,
    rules: nextRules,
    situationState: preClosureState,
    corpus,
  });

  const nextState = syncWorldClosureToSituationState(preClosureState, closure, updatedUnifiedLaws);
  const proofHash = await sha256Hex(
    canonicalStringify({
      action: params.action,
      ruleId: targetId,
      newVersion,
      invalidatedKeys,
      closureHash: closure.closureHash,
    })
  );

  const verbEn =
    params.action === 'RETRACT' ? 'Retracted' : params.action === 'RESTORE' ? 'Restored' : 'Updated';
  const verbAr =
    params.action === 'RETRACT' ? 'تمّ إلغاء' : params.action === 'RESTORE' ? 'تمّت استعادة' : 'تمّ تحديث';

  const summaryEn = `${verbEn} rule ${targetId} (v${newVersion}); invalidated ${invalidatedStateKeys.length + invalidatedAtomKeys.length} dependent derivation(s) and recomputed Ω_t (${closure.derivedAtoms.length} active derived atom(s), ${closure.violations.length} violation(s)).`;
  const summaryAr = `${verbAr} القاعدة «${targetId}» (الإصدار v${newVersion})؛ أُلغي ${invalidatedStateKeys.length + invalidatedAtomKeys.length} استنتاج تابع وأُعيد حساب الإغلاق Ω_t (${closure.derivedAtoms.length} نتيجة، ${closure.violations.length} مخالفة).`;

  return {
    action: params.action,
    ruleId: targetId,
    newVersion,
    invalidatedAtomKeys,
    invalidatedStateKeys,
    nextState,
    nextRules,
    closure,
    proofHash,
    summaryEn,
    summaryAr,
  };
}

// ============================================================================
// 9. SURGICAL PATCH SYNTHESIS (Ψ) & SANDBOXED INVARIANT ABDUCTION
// ============================================================================

export interface SurgicalInvariantPatchCandidate {
  rank: number;
  titleEn: string;
  titleAr: string;
  rationale: string;
  targetRouteOrEntity: string;
  patchedSpecInput: string;
  unifiedDiff: string;
  proposalHash: string;
  sandboxClosureHash: string;
}

/**
 * Given a raw spec input + violation(s) discovered in Ω_t inside a rolled-back
 * sandbox, systematically derives up to 3 minimal surgical patch candidates by
 * inspecting the violated `UnifiedHornLaw`'s body literals (NEVER hardcoding
 * route names or attributes!), verifies each patch inside an isolated fresh
 * sandbox, and returns only candidates that pass all invariants with 0 errors.
 */
export async function abduceInvariantSurgicalPatches(params: {
  rawInput: string;
  losslessResult: LosslessFrontendResult;
  closure: WorldClosureResult;
  situationState: SituationWorldState;
  facts: VerifiedFact[];
  rules: HornRule[];
  corpus?: LexiconCorpus;
  maxCandidates?: number;
}): Promise<SurgicalInvariantPatchCandidate[]> {
  const corpus = params.corpus ?? DEFAULT_LEXICON;
  const maxK = params.maxCandidates ?? 3;
  const laws = getActiveUnifiedLaws(params.situationState, params.rules);
  const lawById = new Map(laws.map((l) => [l.id, l]));
  const rawLines = params.rawInput.split('\n');
  const candidates: SurgicalInvariantPatchCandidate[] = [];
  const seenDiffs = new Set<string>();

  for (const viol of params.closure.violations) {
    if (candidates.length >= maxK) break;
    const law = viol.ruleId ? lawById.get(viol.ruleId) : undefined;
    if (!law) continue;

    const bindings = viol.bindings ?? {};
    // Collect candidate literal repairs directly from the violated law's body:
    // Priority 1: Satisfy negated literals ¬Q(?R) by toggling/adding `Q: true`
    // Priority 2: Falsify positive trigger literals P(?R) by toggling `P: false`
    const literalRepairs: Array<{ attr: string; targetVal: boolean; priorityNote: string }> = [];
    for (const lit of law.body) {
      if (lit.negated) {
        literalRepairs.push({
          attr: lit.predicate,
          targetVal: true,
          priorityNote: `Satisfy missing guard ¬${lit.predicate} by setting ${lit.predicate}: true`,
        });
      }
    }
    for (const lit of law.body) {
      if (!lit.negated) {
        literalRepairs.push({
          attr: lit.predicate,
          targetVal: false,
          priorityNote: `Deactivate condition ${lit.predicate} by setting ${lit.predicate}: false`,
        });
      }
    }

    const targetEntityDisp = Object.values(bindings)[0] ?? viol.atomKey;
    const targetSpan = viol.violatingSpans[0];

    for (const rep of literalRepairs) {
      if (candidates.length >= maxK) break;
      const lineIdx = targetSpan ? Math.max(0, targetSpan.line - 1) : 0;
      const origLine = rawLines[lineIdx] ?? targetSpan?.rawText ?? params.rawInput;

      // Build minimal single-line surgical replacement preserving all other lines verbatim
      let patchedLine = origLine;
      const attrRegex = new RegExp(`(\\b${rep.attr}\\s*[:=]\\s*)(true|false)\\b`, 'i');
      if (attrRegex.test(origLine)) {
        patchedLine = origLine.replace(attrRegex, `$1${String(rep.targetVal)}`);
      } else {
        patchedLine = `${origLine.replace(/[\s,;]+$/, '')}, ${rep.attr}: ${String(rep.targetVal)}`;
      }
      if (patchedLine === origLine) continue;

      const patchedLines = [...rawLines];
      patchedLines[lineIdx] = patchedLine;
      const patchedSpecInput = patchedLines.join('\n');
      const unifiedDiff = `L${lineIdx + 1}:\n- ${origLine}\n+ ${patchedLine}`;
      if (seenDiffs.has(unifiedDiff)) continue;
      seenDiffs.add(unifiedDiff);

      // Verify candidate inside an isolated sandbox (no mutation of caller state)
      const { analyzeLosslessInput, applySpecToSituationState } = await import('./losslessFrontend');
      const sandboxLossless = await analyzeLosslessInput(patchedSpecInput, corpus);
      const sandboxSpecApply = applySpecToSituationState(sandboxLossless, params.situationState);
      if (sandboxSpecApply.halted) continue;

      const sandboxClosure = await unifyWorldClosure({
        facts: params.facts,
        rules: params.rules,
        situationState: sandboxSpecApply.nextState,
        losslessResult: sandboxLossless,
        corpus,
      });
      if (sandboxClosure.violations.length > 0 || sandboxClosure.contradictions.length > 0) {
        continue;
      }

      const rank = candidates.length + 1;
      const proposalHash = await sha256Hex(
        canonicalStringify({
          kind: 'SURGICAL_INVARIANT_PATCH',
          ruleId: law.id,
          ruleVersion: law.version,
          unifiedDiff,
          sandboxClosureHash: sandboxClosure.closureHash,
        })
      );

      candidates.push({
        rank,
        titleEn: `Set ${rep.attr}: ${String(rep.targetVal)} on ${targetEntityDisp}`,
        titleAr: `تعيين ${rep.attr}: ${String(rep.targetVal)} على ${targetEntityDisp} (إصلاح ${law.id})`,
        rationale: `${rep.priorityNote} — resolves ${law.id} (v${law.version}: ${law.formalNotation}) with 0 remaining violations.`,
        targetRouteOrEntity: targetEntityDisp,
        patchedSpecInput,
        unifiedDiff,
        proposalHash,
        sandboxClosureHash: sandboxClosure.closureHash,
      });
    }
  }

  return candidates;
}

// ============================================================================
// 10. RESIDUE COMPILER (PROMOTE UNMAPPED SPAN -> CANONICAL 𝒦 FACT OR HORN LAW)
// ============================================================================

export function compileResidueSpanToKnowledge(
  entry: UnmappedSpanEntry,
  corpus: LexiconCorpus = DEFAULT_LEXICON
):
  | { kind: 'HORN_LAW'; law: UnifiedHornLaw }
  | {
      kind: 'PROPERTY';
      prop: Omit<UnifiedPropertyAssertion, 'step' | 'proofHash'>;
    }
  | {
      kind: 'COMMENT_FACT';
      law: UnifiedHornLaw;
    } {
  // Strip common note/comment prefixes (`Note:`, `TODO:`, `//`, `-`) cleanly
  const stripped = entry.text
    .replace(/^(?:\/\/+|#|\/\*+|\*+|-)\s*/g, '')
    .replace(/^(?:note(?:\s+to\s+self)?|side\s+note|constraint|invariant|rule|todo|fyi|btw|ملاحظة|ملحوظة|تنبيه|قاعدة|شرط)\s*:?\s*/i, '')
    .trim();

  // 1. Try compiling directly as a formal or NL UnifiedHornLaw!
  const law = parseUnifiedHornLaw(stripped, {
    id: `RESIDUE_${entry.id.replace(/[^A-Za-z0-9]/g, '_')}`,
    source: 'PROMOTED_RESIDUE',
    sourceSpan: entry.span,
    corpus,
  });
  if (law) {
    return { kind: 'HORN_LAW', law };
  }

  // 2. Try compiling as a property or binary assertion (`X is brittle`, `الزجاج قابل للكسر`, `mutates_state(R)`)
  const prop = parseArabicOrEnglishPropertyAssertion(stripped, corpus);
  if (prop) {
    return {
      kind: 'PROPERTY',
      prop: {
        ...prop,
        premise: entry.text,
        sourceSpan: entry.span,
      },
    };
  }

  // 3. Fallback canonical KB constraint annotation (preserves exact provenance in 𝒦 without hardcoding)
  const slug = normalizePredicateName(stripped.slice(0, 32)) || `note_${entry.id.toLowerCase()}`;
  const fallbackLaw: UnifiedHornLaw = {
    id: `RESIDUE_${entry.id.replace(/[^A-Za-z0-9]/g, '_')}`,
    version: 1,
    retracted: false,
    enabled: true,
    name: `Promoted Residue Constraint (${entry.id})`,
    formalNotation: `acknowledged_constraint(${slug}) ⇒ constraint_verified(${slug})`,
    englishRule: stripped || entry.text,
    source: 'PROMOTED_RESIDUE',
    body: [{ predicate: 'acknowledged_constraint', args: [slug] }],
    head: { predicate: 'constraint_verified', args: [slug] },
    sourceSpan: entry.span,
  };
  return { kind: 'COMMENT_FACT', law: fallbackLaw };
}
