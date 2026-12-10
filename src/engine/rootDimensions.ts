/**
 * ============================================================================
 * COMPOSITIONAL ROOT-DIMENSION → WAZN CAUSAL STATE ALGEBRA (PHASE 3)
 * ============================================================================
 *
 * Models Arabic triliteral roots via a compact declarative `RootDimensionSpec`:
 *   (root, dimension, polarity, domain: 'physical' | 'epistemic' | 'spatial' | 'possession')
 * and models Arabic Wazn patterns (Forms I, II, IV, V, VII, VIII, X) as pure
 * algebraic operators over those root dimensions.
 *
 * ZERO hardcoded per-verb transition maps:
 *   Registering a brand-new `(root, dimension, polarity, domain)` at runtime via
 *   `registerRootDimension(...)` immediately unlocks ALL derived causal transitions
 *   (Forms I, II, IV, V, VII, VIII, and X) automatically!
 *
 * STRICT SOUNDNESS INVARIANTS:
 *   1. Form V & VII (Medio-Passive / Reflexive): update the grammatical subject's
 *      state while STRICTLY refusing to infer an unstated external agent
 *      (`agentInferred: false`, `refusesUnstatedAgent: true`).
 *   2. Form VIII (Medial / Reflexive): apply the state transition strictly to the
 *      subject/agent itself (optional prepositional target is kept as reference only).
 *   3. Form X (Desiderative / Seeking): emit ONLY a `GOAL_SEEK` transition into the
 *      `seeks(agent, targetState)` goal ledger and NEVER assert the achieved state
 *      (`knows`, `open`, etc.).
 *   4. Negation Suppression: `negated === true` unconditionally emits `[]` (zero
 *      positive state, epistemic, or goal transitions).
 *
 * Pure browser + Node TypeScript (zero Node `fs`, zero LLM calls, 100% deterministic).
 */

import type { VerbFormId } from './phonology';

// ============================================================================
// 1. ROOT-DIMENSION SCHEMA & DOMAIN TYPES
// ============================================================================

export type RootDimensionDomain = 'physical' | 'epistemic' | 'spatial' | 'possession';

export type SupportedCausalWazn = 'I' | 'II' | 'IV' | 'V' | 'VII' | 'VIII' | 'X';

export type WaznOperatorMode =
  | 'DIRECT_ACTION'        // Form I: transitive -> patient (or epistemic agent->patient); intransitive -> subject
  | 'CAUSATIVE'            // Form II / IV: external agent causes (dimension, polarity) on patient
  | 'MEDIO_PASSIVE_ONEWAY' // Form V / VII: grammatical subject undergoes (dimension, polarity); NEVER infers unstated agent
  | 'MEDIAL_REFLEXIVE'     // Form VIII: subject/agent undergoes (dimension, polarity) itself
  | 'DESIDERATIVE_SEEK';   // Form X: writes ONLY seeks(agent, targetState) to goal ledger; NEVER asserts achieved state

export interface RootDimensionSpec {
  /** Canonical triliteral Arabic root (e.g. 'ف-ت-ح', 'ك-س-ر', 'ن-ظ-ف', 'ع-ل-م') */
  root: string;
  /** Semantic state dimension identifier (e.g. 'openness', 'intact', 'cleanliness', 'proximity', 'knowledge') */
  dimension: string;
  /** Target boolean polarity achieved on this dimension when the root's action holds */
  polarity: boolean;
  /** Semantic domain controlling epistemic vs physical/spatial/possession routing */
  domain: RootDimensionDomain;
  /** Canonical Arabic state label when `polarity` holds (e.g. 'مفتوح', 'مكسور', 'نظيف', 'قريب') */
  stateLabelAr: string;
  /** Canonical English state label when `polarity` holds (e.g. 'open', 'broken', 'clean', 'near') */
  stateLabelEn: string;
  /** Optional Arabic label for `!polarity` */
  oppositeLabelAr?: string;
  /** Optional English label for `!polarity` */
  oppositeLabelEn?: string;
  /** Optional Arabic/English state adjective aliases matching `polarity` */
  aliases?: string[];
  /** Optional Arabic/English state adjective aliases matching `!polarity` */
  oppositeAliases?: string[];
}

export interface WaznOperatorMetadata {
  form: SupportedCausalWazn;
  mode: WaznOperatorMode;
  arabicPattern: string;
  lawId:
    | 'WAZN_I_DIRECT'
    | 'WAZN_II_CAUSATIVE'
    | 'WAZN_IV_CAUSATIVE'
    | 'WAZN_V_MEDIO_PASSIVE_ONEWAY'
    | 'WAZN_VII_MEDIO_PASSIVE_ONEWAY'
    | 'WAZN_VIII_MEDIAL_REFLEXIVE'
    | 'WAZN_X_DESIDERATIVE_SEEK';
  /** True only when the pattern semantically encodes an external causer distinct from the patient */
  encodesExternalAgent: boolean;
  /** True when the pattern strictly forbids asserting the achieved state (Form X) */
  goalLedgerOnly: boolean;
}

/**
 * Pure algebraic operator table mapping Wazn (VerbFormId) -> semantic operator mode.
 * Independent of any specific root — applies uniformly to every registered `RootDimensionSpec`.
 */
export const WAZN_CAUSAL_OPERATORS: Readonly<Record<SupportedCausalWazn, WaznOperatorMetadata>> = {
  I: {
    form: 'I',
    mode: 'DIRECT_ACTION',
    arabicPattern: 'فَعَلَ',
    lawId: 'WAZN_I_DIRECT',
    encodesExternalAgent: true,
    goalLedgerOnly: false,
  },
  II: {
    form: 'II',
    mode: 'CAUSATIVE',
    arabicPattern: 'فَعَّلَ',
    lawId: 'WAZN_II_CAUSATIVE',
    encodesExternalAgent: true,
    goalLedgerOnly: false,
  },
  IV: {
    form: 'IV',
    mode: 'CAUSATIVE',
    arabicPattern: 'أَفْعَلَ',
    lawId: 'WAZN_IV_CAUSATIVE',
    encodesExternalAgent: true,
    goalLedgerOnly: false,
  },
  V: {
    form: 'V',
    mode: 'MEDIO_PASSIVE_ONEWAY',
    arabicPattern: 'تَفَعَّلَ',
    lawId: 'WAZN_V_MEDIO_PASSIVE_ONEWAY',
    encodesExternalAgent: false,
    goalLedgerOnly: false,
  },
  VII: {
    form: 'VII',
    mode: 'MEDIO_PASSIVE_ONEWAY',
    arabicPattern: 'اِنْفَعَلَ',
    lawId: 'WAZN_VII_MEDIO_PASSIVE_ONEWAY',
    encodesExternalAgent: false,
    goalLedgerOnly: false,
  },
  VIII: {
    form: 'VIII',
    mode: 'MEDIAL_REFLEXIVE',
    arabicPattern: 'اِفْتَعَلَ',
    lawId: 'WAZN_VIII_MEDIAL_REFLEXIVE',
    encodesExternalAgent: false,
    goalLedgerOnly: false,
  },
  X: {
    form: 'X',
    mode: 'DESIDERATIVE_SEEK',
    arabicPattern: 'اِسْتَفْعَلَ',
    lawId: 'WAZN_X_DESIDERATIVE_SEEK',
    encodesExternalAgent: false,
    goalLedgerOnly: true,
  },
};

// ============================================================================
// 2. CAUSAL TRANSITION OUTPUT TYPES
// ============================================================================

export interface WaznStateTransition {
  kind: 'STATE_TRANSITION';
  lawId: WaznOperatorMetadata['lawId'];
  mode: WaznOperatorMode;
  root: string;
  form: SupportedCausalWazn;
  domain: RootDimensionDomain;
  entityKey: string;
  entityDisplay: string;
  dimension: string;
  value: boolean;
  labelAr: string;
  labelEn: string;
  /** True ONLY if an external causer was explicitly stated (never inferred for Form V/VII!) */
  agentInferred: boolean;
  /** Explicitly true for Form V / VII one-way guards */
  refusesUnstatedAgent: boolean;
  /** Explicitly true for Form VIII medial/reflexive transitions on the subject itself */
  reflexiveOnSubject: boolean;
  /** Optional reference entity (e.g. `المدرسة` in `اقترب زيد من المدرسة`) */
  referenceEntityKey?: string;
  referenceEntityDisplay?: string;
  /** External causer key when Form I/II/IV transitive; ALWAYS undefined for Form V/VII/VIII */
  causerKey?: string;
  causerDisplay?: string;
  provenance: string;
}

export interface WaznEpistemicTransition {
  kind: 'EPISTEMIC_TRANSITION';
  lawId: WaznOperatorMetadata['lawId'];
  mode: WaznOperatorMode;
  root: string;
  form: SupportedCausalWazn;
  domain: 'epistemic';
  knowerKey: string;
  knowerDisplay: string;
  topicKey: string;
  topicDisplay: string;
  knows: boolean;
  agentInferred: boolean;
  refusesUnstatedAgent: boolean;
  causerKey?: string;
  causerDisplay?: string;
  provenance: string;
}

export interface WaznGoalSeekTransition {
  kind: 'GOAL_SEEK';
  lawId: 'WAZN_X_DESIDERATIVE_SEEK';
  mode: 'DESIDERATIVE_SEEK';
  root: string;
  form: 'X';
  domain: RootDimensionDomain;
  agentKey: string;
  agentDisplay: string;
  dimension: string;
  targetPolarity: boolean;
  targetStateLabelAr: string;
  targetStateLabelEn: string;
  targetEntityKey?: string;
  targetEntityDisplay?: string;
  /** Soundness invariant: Form X NEVER asserts the achieved state */
  achievedStateAsserted: false;
  provenance: string;
}

export type WaznCausalTransition =
  | WaznStateTransition
  | WaznEpistemicTransition
  | WaznGoalSeekTransition;

// ============================================================================
// 3. COMPACT DECLARATIVE ROOT-DIMENSION SEED & RUNTIME REGISTRY
// ============================================================================

export const DEFAULT_ROOT_DIMENSIONS: readonly RootDimensionSpec[] = [
  // Physical — openness
  {
    root: 'ف-ت-ح',
    dimension: 'openness',
    polarity: true,
    domain: 'physical',
    stateLabelAr: 'مفتوح',
    stateLabelEn: 'open',
    oppositeLabelAr: 'مغلق',
    oppositeLabelEn: 'closed',
    aliases: ['مفتوح', 'مفتوحة', 'منفتح', 'منفتحة', 'open'],
    oppositeAliases: ['مغلق', 'مغلقة', 'مقفول', 'مقفولة', 'closed'],
  },
  {
    root: 'غ-ل-ق',
    dimension: 'openness',
    polarity: false,
    domain: 'physical',
    stateLabelAr: 'مغلق',
    stateLabelEn: 'closed',
    oppositeLabelAr: 'مفتوح',
    oppositeLabelEn: 'open',
    aliases: ['مغلق', 'مغلقة', 'منغلق', 'منغلقة', 'closed'],
    oppositeAliases: ['مفتوح', 'مفتوحة', 'open'],
  },
  // Physical — integrity
  {
    root: 'ك-س-ر',
    dimension: 'intact',
    polarity: false,
    domain: 'physical',
    stateLabelAr: 'مكسور',
    stateLabelEn: 'broken',
    oppositeLabelAr: 'سليم',
    oppositeLabelEn: 'intact',
    aliases: ['مكسور', 'مكسورة', 'منكسر', 'منكسرة', 'متكسر', 'متكسرة', 'broken', 'shattered'],
    oppositeAliases: ['سليم', 'سليمة', 'موجود', 'intact'],
  },
  // Physical — cleanliness (Form II/V تنظّف + Form VIII اغتسل)
  {
    root: 'ن-ظ-ف',
    dimension: 'cleanliness',
    polarity: true,
    domain: 'physical',
    stateLabelAr: 'نظيف',
    stateLabelEn: 'clean',
    oppositeLabelAr: 'متسخ',
    oppositeLabelEn: 'dirty',
    aliases: ['نظيف', 'نظيفة', 'clean'],
    oppositeAliases: ['متسخ', 'متسخة', 'وسخ', 'وسخة', 'dirty'],
  },
  {
    root: 'غ-س-ل',
    dimension: 'cleanliness',
    polarity: true,
    domain: 'physical',
    stateLabelAr: 'مغتسل',
    stateLabelEn: 'washed',
    oppositeLabelAr: 'غير مغتسل',
    oppositeLabelEn: 'unwashed',
    aliases: ['مغتسل', 'مغتسلة', 'مغسول', 'مغسولة', 'نظيف', 'نظيفة', 'washed', 'clean'],
    oppositeAliases: ['متسخ', 'متسخة', 'dirty'],
  },
  // Physical — fullness (Form VIII امتلأ)
  {
    root: 'م-ل-أ',
    dimension: 'fullness',
    polarity: true,
    domain: 'physical',
    stateLabelAr: 'ممتلئ',
    stateLabelEn: 'full',
    oppositeLabelAr: 'فارغ',
    oppositeLabelEn: 'empty',
    aliases: ['ممتلئ', 'ممتلئة', 'مملوء', 'مملوءة', 'ملان', 'ملآنة', 'full'],
    oppositeAliases: ['فارغ', 'فارغة', 'خالي', 'خالية', 'empty'],
  },
  {
    root: 'ف-ر-غ',
    dimension: 'fullness',
    polarity: false,
    domain: 'physical',
    stateLabelAr: 'فارغ',
    stateLabelEn: 'empty',
    oppositeLabelAr: 'ممتلئ',
    oppositeLabelEn: 'full',
    aliases: ['فارغ', 'فارغة', 'empty'],
    oppositeAliases: ['ممتلئ', 'ممتلئة', 'full'],
  },
  // Physical — combustion (Form VIII احترق)
  {
    root: 'ح-ر-ق',
    dimension: 'burned',
    polarity: true,
    domain: 'physical',
    stateLabelAr: 'محترق',
    stateLabelEn: 'burned',
    oppositeLabelAr: 'سليم',
    oppositeLabelEn: 'unburned',
    aliases: ['محترق', 'محترقة', 'محروق', 'محروقة', 'burned', 'burnt'],
    oppositeAliases: ['غير محترق', 'unburned'],
  },
  // Physical — temperature & dryness
  {
    root: 'س-خ-ن',
    dimension: 'temperature',
    polarity: true,
    domain: 'physical',
    stateLabelAr: 'ساخن',
    stateLabelEn: 'hot',
    oppositeLabelAr: 'بارد',
    oppositeLabelEn: 'cold',
    aliases: ['ساخن', 'ساخنة', 'hot', 'warm'],
    oppositeAliases: ['بارد', 'باردة', 'cold'],
  },
  {
    root: 'ب-ر-د',
    dimension: 'temperature',
    polarity: false,
    domain: 'physical',
    stateLabelAr: 'بارد',
    stateLabelEn: 'cold',
    oppositeLabelAr: 'ساخن',
    oppositeLabelEn: 'hot',
    aliases: ['بارد', 'باردة', 'cold', 'cool'],
    oppositeAliases: ['ساخن', 'ساخنة', 'hot'],
  },
  {
    root: 'ج-ف-ف',
    dimension: 'dryness',
    polarity: true,
    domain: 'physical',
    stateLabelAr: 'جاف',
    stateLabelEn: 'dry',
    oppositeLabelAr: 'مبلل',
    oppositeLabelEn: 'wet',
    aliases: ['جاف', 'جافة', 'dry'],
    oppositeAliases: ['مبلل', 'مبللة', 'wet'],
  },
  // Spatial — proximity (Form VIII اقترب)
  {
    root: 'ق-ر-ب',
    dimension: 'proximity',
    polarity: true,
    domain: 'spatial',
    stateLabelAr: 'قريب',
    stateLabelEn: 'near',
    oppositeLabelAr: 'بعيد',
    oppositeLabelEn: 'far',
    aliases: ['قريب', 'قريبة', 'near', 'close'],
    oppositeAliases: ['بعيد', 'بعيدة', 'far'],
  },
  {
    root: 'ب-ع-د',
    dimension: 'proximity',
    polarity: false,
    domain: 'spatial',
    stateLabelAr: 'بعيد',
    stateLabelEn: 'far',
    oppositeLabelAr: 'قريب',
    oppositeLabelEn: 'near',
    aliases: ['بعيد', 'بعيدة', 'far'],
    oppositeAliases: ['قريب', 'قريبة', 'near'],
  },
  // Epistemic — knowledge (Form I عَلِمَ, Form II عَلَّمَ, Form V تَعَلَّمَ, Form X اِسْتَعْلَمَ)
  {
    root: 'ع-ل-م',
    dimension: 'knowledge',
    polarity: true,
    domain: 'epistemic',
    stateLabelAr: 'عالم',
    stateLabelEn: 'informed',
    oppositeLabelAr: 'جاهل',
    oppositeLabelEn: 'ignorant',
    aliases: ['عالم', 'عالمة', 'informed', 'knowledgeable'],
    oppositeAliases: ['جاهل', 'جاهلة', 'ignorant'],
  },
  {
    root: 'ف-ه-م',
    dimension: 'comprehension',
    polarity: true,
    domain: 'epistemic',
    stateLabelAr: 'فاهم',
    stateLabelEn: 'understanding',
    oppositeLabelAr: 'غير فاهم',
    oppositeLabelEn: 'confused',
    aliases: ['فاهم', 'فاهمة', 'understanding'],
  },
  // Possession / Support — assistance (Form X استعان) & ownership
  {
    root: 'ع-و-ن',
    dimension: 'assistance',
    polarity: true,
    domain: 'possession',
    stateLabelAr: 'مُعان',
    stateLabelEn: 'assisted',
    oppositeLabelAr: 'غير معان',
    oppositeLabelEn: 'unassisted',
    aliases: ['معان', 'معانة', 'assisted'],
  },
  {
    root: 'م-ل-ك',
    dimension: 'ownership',
    polarity: true,
    domain: 'possession',
    stateLabelAr: 'مملوك',
    stateLabelEn: 'owned',
    oppositeLabelAr: 'غير مملوك',
    oppositeLabelEn: 'unowned',
    aliases: ['مملوك', 'مملوكة', 'owned'],
  },
];

// Mutable runtime registry initialized from the immutable default seed
const rootDimensionRegistry = new Map<string, RootDimensionSpec>();

function canonicalizeRootKey(root: string): string {
  const cleaned = root.trim().replace(/[\u064B-\u065F\u0670\u0640]/g, '');
  if (cleaned.includes('-')) {
    return cleaned
      .split('-')
      .map((c) => c.trim())
      .filter(Boolean)
      .join('-');
  }
  const chars = Array.from(cleaned);
  return chars.length === 3 ? chars.join('-') : cleaned;
}

function normalizeAdjectiveToken(raw: string): string {
  let s = raw
    .trim()
    .replace(/^[.,;:?!؟«»"'()[\]]+|[.,;:?!؟«»"'()[\]]+$/g, '')
    .replace(/(?:\u064Bا|ا\u064B)$/g, '')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .toLowerCase();
  if (/^ال[\u0600-\u06FF]{2,}$/.test(s)) {
    s = s.slice(2);
  }
  return s;
}

function seedRegistry(): void {
  rootDimensionRegistry.clear();
  for (const spec of DEFAULT_ROOT_DIMENSIONS) {
    rootDimensionRegistry.set(canonicalizeRootKey(spec.root), { ...spec });
  }
}

seedRegistry();

/**
 * Registers (or overrides) a `RootDimensionSpec` at runtime.
 * Immediately unlocks compositional Forms I, II, IV, V, VII, VIII, and X causal
 * state transitions and adjective state queries for this root with zero per-verb rules!
 */
export function registerRootDimension(spec: RootDimensionSpec): void {
  const key = canonicalizeRootKey(spec.root);
  rootDimensionRegistry.set(key, {
    ...spec,
    root: key,
  });
}

/**
 * Removes a dynamically registered root from the registry (restoring the built-in
 * default if the root was part of `DEFAULT_ROOT_DIMENSIONS`).
 */
export function unregisterRootDimension(root: string): boolean {
  const key = canonicalizeRootKey(root);
  const defaultSpec = DEFAULT_ROOT_DIMENSIONS.find((s) => canonicalizeRootKey(s.root) === key);
  if (defaultSpec) {
    rootDimensionRegistry.set(key, { ...defaultSpec });
    return true;
  }
  return rootDimensionRegistry.delete(key);
}

/** Resets the runtime registry back to `DEFAULT_ROOT_DIMENSIONS`. */
export function resetRootDimensions(): void {
  seedRegistry();
}

export function getRootDimension(root: string): RootDimensionSpec | undefined {
  return rootDimensionRegistry.get(canonicalizeRootKey(root));
}

export function isRegisteredRootDimension(root: string): boolean {
  return rootDimensionRegistry.has(canonicalizeRootKey(root));
}

export function listRootDimensions(): RootDimensionSpec[] {
  return Array.from(rootDimensionRegistry.values());
}

/**
 * Resolves the canonical Arabic and English labels for `(dimension, value)` from
 * any registered `RootDimensionSpec`.
 */
export function getRootDimensionLabel(
  dimension: string,
  value: boolean
): { labelAr: string; labelEn: string } | null {
  for (const spec of rootDimensionRegistry.values()) {
    if (spec.dimension !== dimension) continue;
    if (spec.polarity === value) {
      return { labelAr: spec.stateLabelAr, labelEn: spec.stateLabelEn };
    }
    if (spec.oppositeLabelAr && spec.oppositeLabelEn) {
      return { labelAr: spec.oppositeLabelAr, labelEn: spec.oppositeLabelEn };
    }
  }
  return null;
}

/**
 * Matches a surface Arabic/English state adjective (including feminine `ة`/`ه` agreement)
 * against all registered `RootDimensionSpec` entries — enabling `هل <X> <state>?`
 * queries automatically for runtime-registered unseen roots!
 */
export function lookupRootDimensionStateAdjective(rawWord: string): {
  dimension: string;
  value: boolean;
  labelAr: string;
  labelEn: string;
  root: string;
  domain: RootDimensionDomain;
} | null {
  const norm = normalizeAdjectiveToken(rawWord);
  if (!norm) return null;

  const matchesWord = (candidate: string): boolean => {
    const cn = normalizeAdjectiveToken(candidate);
    if (!cn) return false;
    if (cn === norm) return true;
    // Match masculine <-> feminine (`ة`/`ه`) automatically (e.g., `نظيف` <-> `نظيفة`, `متجمد` <-> `متجمدة`)
    if (norm.endsWith('ه') && norm.slice(0, -1) === cn) return true;
    if (cn.endsWith('ه') && cn.slice(0, -1) === norm) return true;
    return false;
  };

  for (const spec of rootDimensionRegistry.values()) {
    const posCandidates = [spec.stateLabelAr, spec.stateLabelEn, ...(spec.aliases ?? [])];
    if (posCandidates.some(matchesWord)) {
      return {
        dimension: spec.dimension,
        value: spec.polarity,
        labelAr: spec.stateLabelAr,
        labelEn: spec.stateLabelEn,
        root: spec.root,
        domain: spec.domain,
      };
    }

    const negCandidates = [
      ...(spec.oppositeLabelAr ? [spec.oppositeLabelAr] : []),
      ...(spec.oppositeLabelEn ? [spec.oppositeLabelEn] : []),
      ...(spec.oppositeAliases ?? []),
    ];
    if (negCandidates.some(matchesWord)) {
      return {
        dimension: spec.dimension,
        value: !spec.polarity,
        labelAr: spec.oppositeLabelAr ?? `غير ${spec.stateLabelAr}`,
        labelEn: spec.oppositeLabelEn ?? `not ${spec.stateLabelEn}`,
        root: spec.root,
        domain: spec.domain,
      };
    }
  }

  return null;
}

// ============================================================================
// 4. PURE ALGEBRAIC WAZN → CAUSAL STATE OPERATOR ENGINE
// ============================================================================

export interface WaznCausalEvalInput {
  root: string;
  form: VerbFormId;
  /** Grammatical subject (Agent in active Forms I/II/IV/VIII/X; Theme/Patient in medio-passive Forms V/VII) */
  agentKey: string;
  agentDisplay: string;
  /** Direct or prepositional object / target entity (optional) */
  patientKey?: string;
  patientDisplay?: string;
  /** Secondary theme in ditransitive Form II/IV clauses (e.g. `الدرس` in `علّم المعلم الطالب الدرس`) */
  secondaryThemeKey?: string;
  secondaryThemeDisplay?: string;
  /** Negation flag (`لم` / `لا` / `ما` / `لن`): strictly suppresses ALL positive transitions! */
  negated?: boolean;
}

export function isSupportedCausalWazn(form: VerbFormId): form is SupportedCausalWazn {
  return form === 'I' || form === 'II' || form === 'IV' || form === 'V' || form === 'VII' || form === 'VIII' || form === 'X';
}

/**
 * PURE COMPOSITIONAL WAZN OPERATOR EVALUATOR:
 * Given ANY registered root's `RootDimensionSpec` and ANY supported Wazn (`I, II, IV, V, VII, VIII, X`),
 * deterministically computes the exact causal state / epistemic / goal-ledger transitions.
 *
 * ZERO hardcoded verb maps — purely `Operator(Wazn) ∘ Dimension(Root)`!
 */
export function evaluateWaznCausalTransition(input: WaznCausalEvalInput): WaznCausalTransition[] {
  // STRICT NEGATION GUARD: negated verbs NEVER assert positive state, epistemic, or goal transitions
  if (input.negated) {
    return [];
  }

  if (!isSupportedCausalWazn(input.form)) {
    return [];
  }

  const spec = getRootDimension(input.root);
  if (!spec) {
    return [];
  }

  const op = WAZN_CAUSAL_OPERATORS[input.form];
  const {
    agentKey,
    agentDisplay,
    patientKey,
    patientDisplay,
    secondaryThemeKey,
    secondaryThemeDisplay,
  } = input;

  switch (op.mode) {
    // ------------------------------------------------------------------------
    // FORM I (`فَعَلَ`): Direct Action
    //   - Epistemic transitive (`علم الطالب الخبر`) -> knows(AGENT, PATIENT) = polarity
    //   - Physical/Spatial/Possession transitive (`فتح علي الباب`) -> state(PATIENT, dim) = polarity
    //   - Intransitive (`برد الماء`, `جفّ الثوب`) -> state(SUBJECT, dim) = polarity
    // ------------------------------------------------------------------------
    case 'DIRECT_ACTION': {
      if (spec.domain === 'epistemic' && patientKey && patientDisplay) {
        return [
          {
            kind: 'EPISTEMIC_TRANSITION',
            lawId: op.lawId,
            mode: op.mode,
            root: spec.root,
            form: op.form,
            domain: 'epistemic',
            knowerKey: agentKey,
            knowerDisplay: agentDisplay,
            topicKey: patientKey,
            topicDisplay: patientDisplay,
            knows: spec.polarity,
            agentInferred: false,
            refusesUnstatedAgent: false,
            provenance: `${op.lawId}(${spec.root}×${op.arabicPattern})⇒knows(${agentDisplay},${patientDisplay})=${spec.polarity}`,
          },
        ];
      }

      if (patientKey && patientDisplay) {
        return [
          {
            kind: 'STATE_TRANSITION',
            lawId: op.lawId,
            mode: op.mode,
            root: spec.root,
            form: op.form,
            domain: spec.domain,
            entityKey: patientKey,
            entityDisplay: patientDisplay,
            dimension: spec.dimension,
            value: spec.polarity,
            labelAr: spec.stateLabelAr,
            labelEn: spec.stateLabelEn,
            agentInferred: true,
            refusesUnstatedAgent: false,
            reflexiveOnSubject: false,
            causerKey: agentKey,
            causerDisplay: agentDisplay,
            provenance: `${op.lawId}(${spec.root}×${op.arabicPattern})⇒${patientDisplay}.${spec.dimension}=${spec.polarity}`,
          },
        ];
      }

      // Intransitive Form I (e.g., `برد الماء`, `قرب زيد`, `جمد الماء`)
      return [
        {
          kind: 'STATE_TRANSITION',
          lawId: op.lawId,
          mode: op.mode,
          root: spec.root,
          form: op.form,
          domain: spec.domain,
          entityKey: agentKey,
          entityDisplay: agentDisplay,
          dimension: spec.dimension,
          value: spec.polarity,
          labelAr: spec.stateLabelAr,
          labelEn: spec.stateLabelEn,
          agentInferred: false,
          refusesUnstatedAgent: false,
          reflexiveOnSubject: true,
          provenance: `${op.lawId}(${spec.root}×${op.arabicPattern},intrans)⇒${agentDisplay}.${spec.dimension}=${spec.polarity}`,
        },
      ];
    }

    // ------------------------------------------------------------------------
    // FORMS II (`فَعَّلَ`) & IV (`أَفْعَلَ`): Causative Operator
    //   - External agent causes `(dimension, polarity)` on `PATIENT`
    //   - Epistemic ditransitive (`علّم المعلم الطالب الدرس`) -> knows(PATIENT, THEME) = polarity
    // ------------------------------------------------------------------------
    case 'CAUSATIVE': {
      if (!patientKey || !patientDisplay) {
        return [];
      }

      if (spec.domain === 'epistemic' && secondaryThemeKey && secondaryThemeDisplay) {
        return [
          {
            kind: 'EPISTEMIC_TRANSITION',
            lawId: op.lawId,
            mode: op.mode,
            root: spec.root,
            form: op.form,
            domain: 'epistemic',
            knowerKey: patientKey,
            knowerDisplay: patientDisplay,
            topicKey: secondaryThemeKey,
            topicDisplay: secondaryThemeDisplay,
            knows: spec.polarity,
            agentInferred: true,
            refusesUnstatedAgent: false,
            causerKey: agentKey,
            causerDisplay: agentDisplay,
            provenance: `${op.lawId}(${spec.root}×${op.arabicPattern})⇒knows(${patientDisplay},${secondaryThemeDisplay})=${spec.polarity}`,
          },
        ];
      }

      return [
        {
          kind: 'STATE_TRANSITION',
          lawId: op.lawId,
          mode: op.mode,
          root: spec.root,
          form: op.form,
          domain: spec.domain,
          entityKey: patientKey,
          entityDisplay: patientDisplay,
          dimension: spec.dimension,
          value: spec.polarity,
          labelAr: spec.stateLabelAr,
          labelEn: spec.stateLabelEn,
          agentInferred: true,
          refusesUnstatedAgent: false,
          reflexiveOnSubject: false,
          causerKey: agentKey,
          causerDisplay: agentDisplay,
          provenance: `${op.lawId}(${spec.root}×${op.arabicPattern})⇒${patientDisplay}.${spec.dimension}=${spec.polarity}`,
        },
      ];
    }

    // ------------------------------------------------------------------------
    // FORMS V (`تَفَعَّلَ`) & VII (`اِنْفَعَلَ`): Medio-Passive / Reflexive (STRICT ONE-WAY)
    //   - Updates grammatical subject's state (`انفتح الباب`, `انكسر الزجاج`, `تنظّفت الغرفة`)
    //   - STRICT ONE-WAY GUARD: NEVER infers an unstated agent (`causerKey: undefined`, `refusesUnstatedAgent: true`)
    // ------------------------------------------------------------------------
    case 'MEDIO_PASSIVE_ONEWAY': {
      if (spec.domain === 'epistemic' && patientKey && patientDisplay) {
        return [
          {
            kind: 'EPISTEMIC_TRANSITION',
            lawId: op.lawId,
            mode: op.mode,
            root: spec.root,
            form: op.form,
            domain: 'epistemic',
            knowerKey: agentKey,
            knowerDisplay: agentDisplay,
            topicKey: patientKey,
            topicDisplay: patientDisplay,
            knows: spec.polarity,
            agentInferred: false,
            refusesUnstatedAgent: true,
            provenance: `${op.lawId}(${spec.root}×${op.arabicPattern},one-way)⇒knows(${agentDisplay},${patientDisplay})=${spec.polarity}`,
          },
        ];
      }

      return [
        {
          kind: 'STATE_TRANSITION',
          lawId: op.lawId,
          mode: op.mode,
          root: spec.root,
          form: op.form,
          domain: spec.domain,
          entityKey: agentKey,
          entityDisplay: agentDisplay,
          dimension: spec.dimension,
          value: spec.polarity,
          labelAr: spec.stateLabelAr,
          labelEn: spec.stateLabelEn,
          agentInferred: false,
          refusesUnstatedAgent: true,
          reflexiveOnSubject: false,
          provenance: `${op.lawId}(${spec.root}×${op.arabicPattern},one-way,no-agent)⇒${agentDisplay}.${spec.dimension}=${spec.polarity}`,
        },
      ];
    }

    // ------------------------------------------------------------------------
    // FORM VIII (`اِفْتَعَلَ`): Medial / Reflexive Operator
    //   - Applies state transition strictly to the SUBJECT/AGENT itself:
    //     `اقترب زيد` -> zayd.proximity = true
    //     `اغتسل خالد` -> khalid.cleanliness = true
    //     `امتلأ الكوب` -> cup.fullness = true
    //     `احترق الورق` -> paper.burned = true
    //   - Optional prepositional complement (`من المدرسة`) stays reference-only!
    // ------------------------------------------------------------------------
    case 'MEDIAL_REFLEXIVE': {
      return [
        {
          kind: 'STATE_TRANSITION',
          lawId: op.lawId,
          mode: op.mode,
          root: spec.root,
          form: op.form,
          domain: spec.domain,
          entityKey: agentKey,
          entityDisplay: agentDisplay,
          dimension: spec.dimension,
          value: spec.polarity,
          labelAr: spec.stateLabelAr,
          labelEn: spec.stateLabelEn,
          agentInferred: false,
          refusesUnstatedAgent: false,
          reflexiveOnSubject: true,
          referenceEntityKey: patientKey,
          referenceEntityDisplay: patientDisplay,
          provenance: `${op.lawId}(${spec.root}×${op.arabicPattern},reflexive)⇒${agentDisplay}.${spec.dimension}=${spec.polarity}${patientDisplay ? `[ref:${patientDisplay}]` : ''}`,
        },
      ];
    }

    // ------------------------------------------------------------------------
    // FORM X (`اِسْتَفْعَلَ`): Desiderative / Seeking Operator (GOAL LEDGER ONLY!)
    //   - Writes strictly to `seeks(agent, targetState)` goal ledger:
    //     `استعلم زيد عن الخبر` -> seeks(زيد, knowledge=true, target=الخبر)
    //     `استفتح علي الباب`    -> seeks(علي, openness=true, target=الباب)
    //     `استعان الطالب بالمعلم` -> seeks(الطالب, assistance=true, target=المعلم)
    //   - STRICT SOUNDNESS: NEVER asserts the achieved state (`knows`, `open`, etc.)!
    // ------------------------------------------------------------------------
    case 'DESIDERATIVE_SEEK': {
      return [
        {
          kind: 'GOAL_SEEK',
          lawId: 'WAZN_X_DESIDERATIVE_SEEK',
          mode: 'DESIDERATIVE_SEEK',
          root: spec.root,
          form: 'X',
          domain: spec.domain,
          agentKey,
          agentDisplay,
          dimension: spec.dimension,
          targetPolarity: spec.polarity,
          targetStateLabelAr: spec.stateLabelAr,
          targetStateLabelEn: spec.stateLabelEn,
          targetEntityKey: patientKey,
          targetEntityDisplay: patientDisplay,
          achievedStateAsserted: false,
          provenance: `WAZN_X_DESIDERATIVE_SEEK(${spec.root}×${op.arabicPattern})⇒seeks(${agentDisplay},${spec.dimension}=${spec.polarity}${patientDisplay ? `,target=${patientDisplay}` : ''})[no-achieved-state]`,
        },
      ];
    }
  }
}
