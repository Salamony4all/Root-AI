/**
 * ============================================================================
 * UNIVERSAL ARABIC MORPHO-ALGEBRAIC THEORY INDUCER
 * (مُستقرِئ النظريات الجبرية العربية الكلي — النحو والصرف + ضغط الوصف الأدنى)
 * ============================================================================
 *
 * Pure algorithmic mathematical algebra in Classical Arabic:
 *   - ZERO LLM calls
 *   - ZERO regular expressions
 *   - ZERO hardcoded domain/word lookup tables
 *
 * Core representation:
 *   Every clause, causal event, state, law, and meta-law lives in ONE uniform
 *   morpho-functor algebra:
 *
 *     Φ_{Wazn, Slot}(Root; arg_1, ..., arg_k)
 *
 *   where:
 *     - Root ∈ Σ_Ar^3 is ANY triliteral Classical Arabic root (including unseen roots)
 *     - Φ_{Wazn, Slot} is the FST-verified morphological functor (Forms I–X, active/passive
 *       verb, active/passive participle)
 *
 * Capabilities in this module:
 *   1. Open Arabic Naḥw + Ṣarf Clause & Episode Parser (VSO, SVO, nominal, negated,
 *      proclitic `و/ف`, temporal connectors `ثم`, automatic episode segmentation).
 *   2. First-Order Anti-Unification (Plotkin LGG) for causal & relational law induction
 *      with strict zero-counterexample falsification and exact Shannon MDL compression.
 *   3. Second-Order Root-Polymorphic Meta-Law Discovery (`∀?R. Φ_{F1}(?R) ⇒ Φ_{F2}(?R)`):
 *      abstracts across DISTINCT roots to discover universal Wazn-functor laws that
 *      generalize zero-shot to brand-new unseen roots via `fstGenerate`.
 *   4. Compilation of induced laws directly into canonical `IRRuleNode`s so Mīzān's
 *      E-Graph/Datalog solver uses them seamlessly.
 */

import type { IRAtom, IRRuleNode, IRTerm } from './canonicalIR';
import {
  containsArabicScript,
  foldArabicMorphSurface,
  makeMorphOperatorKey,
} from './arabicAlgebraicCore';
import { fstGenerate } from './fstMorphology';
import {
  decomposeArabicParticiple,
  decomposeArabicVerb,
  disambiguateUnvoweledVerbByValence,
  inferArabicEntityGender,
  type MorphFactSlot,
  synthesizeMorphWord,
} from './morphologicalAlgebra';
import type { VerbFormId } from './phonology';
import { wrapLtrIsolate } from './stitchCompression';

// ============================================================================
// 1. CORE TYPES
// ============================================================================

export type TheoryAtomSlot = MorphFactSlot | 'state_property';

export interface MorphoAlgebraAtom {
  readonly id: string;
  readonly root: string;
  readonly form: VerbFormId;
  readonly slot: TheoryAtomSlot;
  readonly operatorKey: string;
  readonly waznKey: string;
  readonly surfaceVerb: string;
  readonly args: readonly string[];
  readonly argKeys: readonly string[];
  readonly polarity: 'POSITIVE' | 'NEGATIVE';
  readonly fstVerified: boolean;
  readonly rawClause: string;
}

export interface MorphoAlgebraEpisode {
  readonly episodeId: string;
  readonly atoms: readonly MorphoAlgebraAtom[];
  readonly rawText: string;
  readonly stepStamp: number;
}

export type ArgumentPattern =
  | { readonly kind: 'VAR'; readonly name: string }
  | { readonly kind: 'CONST'; readonly key: string; readonly display: string };

export interface MorphoFunctorPattern {
  readonly root: string | '?R';
  readonly form: VerbFormId;
  readonly slot: TheoryAtomSlot;
  readonly waznKey: string;
  readonly args: readonly ArgumentPattern[];
}

export interface ContextualGuardPattern {
  readonly pattern: MorphoFunctorPattern;
  readonly polarity: 'POSITIVE' | 'NEGATIVE';
  readonly surfaceDisplay: string;
}

export interface InducedConcreteLaw {
  readonly id: string;
  readonly kind: 'CONCRETE_CAUSAL_LAW';
  readonly premise: MorphoFunctorPattern;
  readonly guards?: readonly ContextualGuardPattern[];
  readonly conclusion: MorphoFunctorPattern;
  readonly supportCount: number;
  readonly counterexampleCount: number;
  readonly rawBits: number;
  readonly theoryBits: number;
  readonly mdlGainBits: number;
  readonly witnesses: readonly string[];
  readonly formalNotation: string;
  readonly arabicNotation: string;
  readonly status: 'ACCEPTED' | 'REFINED' | 'FALSIFIED';
  readonly refinedFromNaiveLaw?: string;
  readonly resolvedCounterexample?: string;
  readonly falsifiedBy?: string;
}

export interface InducedRootMetaLaw {
  readonly id: string;
  readonly kind: 'ROOT_POLYMORPHIC_META_LAW';
  readonly premise: MorphoFunctorPattern;
  readonly conclusion: MorphoFunctorPattern;
  readonly distinctRoots: readonly string[];
  readonly supportCount: number;
  readonly counterexampleCount: number;
  readonly rawBits: number;
  readonly theoryBits: number;
  readonly mdlGainBits: number;
  readonly witnesses: readonly string[];
  readonly formalNotation: string;
  readonly arabicNotation: string;
  readonly status: 'ACCEPTED' | 'FALSIFIED';
  readonly falsifiedBy?: string;
}

export interface AbducedLatentCondition {
  readonly id: string;
  readonly naiveLawFormal: string;
  readonly naiveLawArabic: string;
  readonly targetVarName: string;
  readonly positiveEntities: readonly string[];
  readonly counterexampleEntities: readonly string[];
  readonly counterexampleWitness: string;
  readonly questionAr: string;
  readonly questionEn: string;
  readonly epistemicStatus: 'LATENT_CONDITION_NEEDED';
}

export interface InducedMorphoTheoryState {
  readonly episodes: readonly MorphoAlgebraEpisode[];
  readonly entityProperties?: Readonly<Record<string, readonly MorphoAlgebraAtom[]>>;
  readonly concreteLaws: readonly InducedConcreteLaw[];
  readonly rootMetaLaws: readonly InducedRootMetaLaw[];
  readonly falsifiedLaws: readonly (InducedConcreteLaw | InducedRootMetaLaw)[];
  readonly latentHypotheses?: readonly AbducedLatentCondition[];
  readonly totalObservedAtoms: number;
  readonly totalMdlGainBits: number;
}

export interface TheoryInductionReport {
  readonly state: InducedMorphoTheoryState;
  readonly newlyParsedEpisodes: readonly MorphoAlgebraEpisode[];
  readonly newlyAcceptedConcreteLaws: readonly InducedConcreteLaw[];
  readonly newlyRefinedLaws: readonly InducedConcreteLaw[];
  readonly newlyAcceptedMetaLaws: readonly InducedRootMetaLaw[];
  readonly newlyFalsifiedLaws: readonly (InducedConcreteLaw | InducedRootMetaLaw)[];
  readonly abducedLatentConditions: readonly AbducedLatentCondition[];
  readonly compiledIRRules: readonly IRRuleNode[];
  readonly totalMdlGainBits: number;
}

export function createEmptyMorphoTheoryState(): InducedMorphoTheoryState {
  return {
    episodes: [],
    entityProperties: {},
    concreteLaws: [],
    rootMetaLaws: [],
    falsifiedLaws: [],
    latentHypotheses: [],
    totalObservedAtoms: 0,
    totalMdlGainBits: 0,
  };
}

// ============================================================================
// 2. PURE CHARACTER-LEVEL LEXING & MORPHO-SYNTACTIC NORMALIZATION (ZERO REGEX)
// ============================================================================

const ARABIC_NEGATION_WORDS = new Set([
  'لم',
  'لا',
  'ما',
  'لن',
  'ليس',
  'ليست',
  'غير',
  'دون',
  'بدون',
]);

const ARABIC_PREPOSITIONS = new Set([
  'في',
  'إلى',
  'الى',
  'على',
  'عن',
  'من',
  'مع',
  'عند',
  'بين',
  'نحو',
  'فوق',
  'تحت',
  'أمام',
  'امام',
  'خلف',
  'بسبب',
  'نحو',
  'ضد',
]);

const ARABIC_CLAUSE_DISCOURSE_SKIP = new Set([
  'و',
  'أو',
  'او',
  'لكن',
  'بل',
  'قد',
  'لقد',
  'إن',
  'ان',
  'أن',
  'كان',
  'كانت',
  'أصبح',
  'اصبح',
  'أصبحت',
  'اصبحت',
  'صار',
  'صارت',
  'يصبح',
  'تصبح',
  'يصر',
  'تصير',
  'يكون',
  'تكون',
  'أيضا',
  'ايضا',
  'كذلك',
  'فورا',
  'فوراً',
  'سريعا',
  'سريعاً',
]);

const TEMPORAL_CONNECTOR_WORDS = new Set([
  'ثم',
  'فأدى',
  'فادى',
  'لذلك',
  'وبالتالي',
  'فتسبب',
  'بعدها',
  'وبعدها',
  'فنتج',
]);

const WAZN_TEMPLATE_AR: Readonly<Record<VerbFormId, string>> = {
  I: 'فَعَلَ',
  II: 'فَعَّلَ',
  III: 'فَاعَلَ',
  IV: 'أَفْعَلَ',
  V: 'تَفَعَّلَ',
  VI: 'تَفَاعَلَ',
  VII: 'اِنْفَعَلَ',
  VIII: 'اِفْتَعَلَ',
  IX: 'اِفْعَلَّ',
  X: 'اِسْتَفْعَلَ',
};

const SLOT_LABEL_AR: Readonly<Record<TheoryAtomSlot, string>> = {
  verb_active: 'فعل',
  verb_passive: 'مجهول',
  active_participle: 'فاعل',
  passive_participle: 'مفعول',
  state_property: 'صفة',
};

export function makeWaznKey(form: VerbFormId, slot: TheoryAtomSlot): string {
  return slot === 'state_property' ? 'wazn:STATE' : `wazn:${form}:${slot}`;
}

export function makeTheoryOperatorKey(
  root: string,
  form: VerbFormId,
  slot: TheoryAtomSlot
): string {
  if (slot === 'state_property') return `state:${root}`;
  return makeMorphOperatorKey(root, form, slot);
}

export function formatWaznFunctorAr(form: VerbFormId, slot: TheoryAtomSlot): string {
  if (slot === 'state_property') return 'صِفَة';
  const base = WAZN_TEMPLATE_AR[form] ?? form;
  if (slot === 'verb_active') return base;
  return `${base}[${SLOT_LABEL_AR[slot]}]`;
}

/**
 * Pure algorithmic Classical Arabic adjective / state-property root extractor
 * (ZERO hardcoded word tables, ZERO regex).
 * Derives triliteral roots from Classical Arabic descriptive patterns:
 *   - Doubled active participle `فَاعّ` (`جاف` → `ج-ف-ف`, `حار` → `ح-ر-ر`)
 *   - 3-letter stative `فَعْل`/`فَعِل` (`رطب` → `ر-ط-ب`, `صلب` → `ص-ل-ب`)
 *   - 4-letter `فَعِيل` (`نظيف` → `ن-ظ-ف`, `سليم` → `س-ل-م`, `كبير` → `ك-ب-ر`)
 *   - 4-letter `فَاعِل` (`يابس` → `ي-ب-س`, `بارد` → `ب-ر-د`, `قابل` → `ق-ب-ل`)
 *   - 4/5-letter `مُفَعَّل`/`مَفْعُول` (`مبلل` → `ب-ل-ل`, `مشتعل` → `ش-ع-ل`)
 */
export function deriveArabicStatePropertyRoot(rawAdj: string): {
  readonly root: string;
  readonly canonicalSurface: string;
} | null {
  let bare = stripAllDiacriticsPure(stripTokenEdgePunctuation(rawAdj)).trim();
  if (!bare || !containsArabicScript(bare)) return null;
  if (bare.startsWith('ال') && bare.length >= 5) bare = bare.slice(2);
  // Strip feminine `ة`/`ه` and accusative tanwīn alif `جافا` → `جاف`
  if (bare.length >= 4 && (bare.endsWith('ة') || bare.endsWith('ه') || bare.endsWith('ا'))) {
    bare = bare.slice(0, -1);
  }
  if (bare.length < 3) return null;

  // 3-letter doubled `فَاعّ` (`جاف`, `حار`, `حاد`, `عام`, `خاص`)
  if (bare.length === 3 && bare[1] === 'ا' && isArabicConsonant(bare[0]) && isArabicConsonant(bare[2])) {
    return { root: `${bare[0]}-${bare[2]}-${bare[2]}`, canonicalSurface: bare };
  }
  // 3-letter stative `فَعْل`/`فَعِل` (`رطب`, `صلب`, `سهل`, `صعب`, `عذب`)
  if (
    bare.length === 3 &&
    isArabicConsonant(bare[0]) &&
    isArabicConsonant(bare[1]) &&
    isArabicConsonant(bare[2])
  ) {
    return { root: `${bare[0]}-${bare[1]}-${bare[2]}`, canonicalSurface: bare };
  }
  // 4-letter `فَعِيل` (`نظيف`, `سليم`, `كبير`, `ثقيل`, `خفيف`, `سريع`)
  if (
    bare.length === 4 &&
    bare[2] === 'ي' &&
    isArabicConsonant(bare[0]) &&
    isArabicConsonant(bare[1]) &&
    isArabicConsonant(bare[3])
  ) {
    return { root: `${bare[0]}-${bare[1]}-${bare[3]}`, canonicalSurface: bare };
  }
  // 4-letter `فَاعِل` (`يابس`, `بارد`, `ساخن`, `ناعم`, `قابل`, `صالح`)
  if (
    bare.length === 4 &&
    bare[1] === 'ا' &&
    isArabicConsonant(bare[0]) &&
    isArabicConsonant(bare[2]) &&
    isArabicConsonant(bare[3])
  ) {
    return { root: `${bare[0]}-${bare[2]}-${bare[3]}`, canonicalSurface: bare };
  }
  // 4-letter `مُفَعَّل` / `مُفْعِل` (`مبلل`, `مقفل`, `مغلق`, `مضيء`)
  if (
    bare.length === 4 &&
    bare[0] === 'م' &&
    isArabicConsonant(bare[1]) &&
    isArabicConsonant(bare[2]) &&
    isArabicConsonant(bare[3])
  ) {
    return { root: `${bare[1]}-${bare[2]}-${bare[3]}`, canonicalSurface: bare };
  }
  // 5-letter `مَفْعُول` (`مكسور`, `مفتوح`, `محروق`, `مبلول`)
  if (
    bare.length === 5 &&
    bare[0] === 'م' &&
    bare[3] === 'و' &&
    isArabicConsonant(bare[1]) &&
    isArabicConsonant(bare[2]) &&
    isArabicConsonant(bare[4])
  ) {
    return { root: `${bare[1]}-${bare[2]}-${bare[4]}`, canonicalSurface: bare };
  }
  // 5-letter `مُفْتَعِل` (`مشتعل`, `محترق`, `مختلط`)
  if (
    bare.length === 5 &&
    bare[0] === 'م' &&
    bare[2] === 'ت' &&
    isArabicConsonant(bare[1]) &&
    isArabicConsonant(bare[3]) &&
    isArabicConsonant(bare[4])
  ) {
    return { root: `${bare[1]}-${bare[3]}-${bare[4]}`, canonicalSurface: bare };
  }
  // 5-letter `مُتَفَعِّل` (`متعلّم`, `متصلّب`, `متصاعد`)
  if (bare.length >= 5 && bare.startsWith('مت')) {
    const rest = bare.slice(2);
    const letters: string[] = [];
    for (let i = 0; i < rest.length; i++) {
      if (rest[i] !== 'ا' && rest[i] !== 'ي' && rest[i] !== 'و' && isArabicConsonant(rest[i])) {
        letters.push(rest[i]);
      }
    }
    if (letters.length === 3) {
      return { root: `${letters[0]}-${letters[1]}-${letters[2]}`, canonicalSurface: bare };
    }
  }
  // Generic triliteral consonant skeleton fallback
  const consonants: string[] = [];
  for (let i = 0; i < bare.length; i++) {
    const ch = bare[i];
    if (ch !== 'ا' && ch !== 'و' && ch !== 'ي' && isArabicConsonant(ch)) {
      consonants.push(ch);
    }
  }
  if (consonants.length === 3) {
    return { root: `${consonants[0]}-${consonants[1]}-${consonants[2]}`, canonicalSurface: bare };
  }
  return null;
}

function isWhitespaceCode(code: number): boolean {
  return code === 32 || code === 9 || code === 10 || code === 13 || code === 0x00a0;
}

function stripDiacriticsKeepShadda(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    // Keep shadda (0x0651), drop other tashkeel and tatweel
    if (
      (code >= 0x064b && code <= 0x0650) ||
      (code >= 0x0652 && code <= 0x065f) ||
      code === 0x0670 ||
      code === 0x0640
    ) {
      continue;
    }
    out += raw[i];
  }
  return out;
}

function stripAllDiacriticsPure(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    if ((code >= 0x064b && code <= 0x065f) || code === 0x0670 || code === 0x0640) {
      continue;
    }
    out += raw[i];
  }
  return out;
}

function stripTokenEdgePunctuation(tok: string): string {
  let start = 0;
  let end = tok.length;
  const isEdgePunct = (ch: string) =>
    ch === '.' ||
    ch === ',' ||
    ch === '،' ||
    ch === ';' ||
    ch === '؛' ||
    ch === ':' ||
    ch === '?' ||
    ch === '؟' ||
    ch === '!' ||
    ch === '(' ||
    ch === ')' ||
    ch === '[' ||
    ch === ']' ||
    ch === '"' ||
    ch === "'" ||
    ch === '«' ||
    ch === '»' ||
    ch === '—' ||
    ch === '–';
  while (start < end && isEdgePunct(tok[start])) start++;
  while (end > start && isEdgePunct(tok[end - 1])) end--;
  return tok.slice(start, end);
}

function splitWhitespaceTokens(text: string): string[] {
  const tokens: string[] = [];
  let cur = '';
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    // Strip invisible bidi marks
    if (
      code === 0x2066 ||
      code === 0x2067 ||
      code === 0x2068 ||
      code === 0x2069 ||
      code === 0x200e ||
      code === 0x200f
    ) {
      continue;
    }
    if (isWhitespaceCode(code)) {
      if (cur.length > 0) {
        const cleaned = stripTokenEdgePunctuation(cur);
        if (cleaned.length > 0) tokens.push(cleaned);
        cur = '';
      }
    } else {
      cur += text[i];
    }
  }
  if (cur.length > 0) {
    const cleaned = stripTokenEdgePunctuation(cur);
    if (cleaned.length > 0) tokens.push(cleaned);
  }
  return tokens;
}

function normalizeBareAlif(s: string): string {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === 'أ' || ch === 'إ' || ch === 'آ' || ch === 'ٱ') out += 'ا';
    else out += ch;
  }
  return out;
}

function canonicalEntityDisplay(raw: string): string {
  const cleaned = stripTokenEdgePunctuation(raw).trim();
  const bare = stripAllDiacriticsPure(cleaned);
  // Peel leading preposition clitics `بِـ` / `لِـ` only when attached to definite `ال...` (`بالماء` → `الماء`, `للنار` → `النار`)
  if ((bare.startsWith('بال') || bare.startsWith('كال') || bare.startsWith('وال') || bare.startsWith('فال')) && bare.length >= 5) {
    return bare.slice(1);
  }
  if (bare.startsWith('لل') && bare.length >= 4) {
    return `ال${bare.slice(2)}`;
  }
  return bare;
}

function isArabicConsonant(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return code >= 0x0621 && code <= 0x064a && ch !== 'ة' && ch !== 'ى';
}

/**
 * Pure algorithmic FST-verified Arabic verb/participle resolver that works on
 * ANY triliteral Classical Arabic root — including completely unseen roots —
 * with support for proclitics (`و`/`ف`), Form V feminine present (`تتفعّل`),
 * and Form II explicit shadda (`فعّل` / `يفعّل`).
 */
export function resolveOpenArabicPredicate(
  rawToken: string,
  otherTokens: readonly string[]
): {
  readonly root: string;
  readonly form: VerbFormId;
  readonly slot: MorphFactSlot;
  readonly fstVerified: boolean;
  readonly surfaceVerb: string;
} | null {
  const tokenKeepShadda = stripDiacriticsKeepShadda(stripTokenEdgePunctuation(rawToken));
  if (!tokenKeepShadda || !containsArabicScript(tokenKeepShadda)) return null;

  const bare = stripAllDiacriticsPure(tokenKeepShadda);
  const folded = foldArabicMorphSurface(bare);
  if (
    bare.length < 3 ||
    ARABIC_NEGATION_WORDS.has(bare) ||
    ARABIC_PREPOSITIONS.has(bare) ||
    ARABIC_CLAUSE_DISCOURSE_SKIP.has(bare) ||
    TEMPORAL_CONNECTOR_WORDS.has(bare) ||
    ARABIC_NEGATION_WORDS.has(folded)
  ) {
    return null;
  }

  // Definite `ال...` tokens are nouns/entities unless they are explicit participles in nominal position
  const hasDefiniteAl = bare.startsWith('ال') && bare.length >= 5;

  const tryVerbSurface = (
    surfKeepShadda: string
  ): { root: string; form: VerbFormId; slot: MorphFactSlot; fstVerified: boolean } | null => {
    const surfBare = stripAllDiacriticsPure(surfKeepShadda);
    if (surfBare.length < 3) return null;

    // 1. Valence-disambiguated unvoweled Form II when >= 2 argument nouns follow
    if (otherTokens.length >= 2 && !surfKeepShadda.includes('ّ')) {
      const val = disambiguateUnvoweledVerbByValence(
        [surfBare, ...otherTokens.slice(0, 3)],
        false
      );
      if (val) {
        return {
          root: val.root,
          form: val.resolvedForm,
          slot: 'verb_active',
          fstVerified: true,
        };
      }
    }

    // 2. Direct FST-backed verb decomposition (preserves shadda for Form II / V)
    const direct = decomposeArabicVerb(surfKeepShadda);
    if (direct) {
      return {
        root: direct.root,
        form: direct.form,
        slot: 'verb_active',
        fstVerified: Boolean(direct.fstVerified),
      };
    }

    // 3. Form V present feminine `تتفعّل` / `تتفعل` (e.g. `تتنظّف`, `تتعلّم`, `تتحسّن`, `تتطوّر`)
    if (surfBare.startsWith('تت') && surfBare.length === 5) {
      const c1 = surfBare[2];
      const c2 = surfBare[3];
      const c3 = surfBare[4];
      if (isArabicConsonant(c1) && isArabicConsonant(c2) && isArabicConsonant(c3)) {
        const candidateRoot = `${c1}-${c2}-${c3}`;
        try {
          const gen = fstGenerate({
            root: candidateRoot,
            form: 'V',
            slot: 'present_active_3fs',
          });
          if (stripAllDiacriticsPure(gen.surface) === surfBare) {
            return {
              root: candidateRoot,
              form: 'V',
              slot: 'verb_active',
              fstVerified: true,
            };
          }
        } catch {
          // continue
        }
      }
    }

    // 4. Form V past feminine `تفعّلت` / `تفعلت` (e.g. `تنظّفت`, `تعلّمت`, `تحسّنت`)
    if (surfBare.startsWith('ت') && surfBare.endsWith('ت') && surfBare.length === 5) {
      const c1 = surfBare[1];
      const c2 = surfBare[2];
      const c3 = surfBare[3];
      if (isArabicConsonant(c1) && isArabicConsonant(c2) && isArabicConsonant(c3)) {
        const candidateRoot = `${c1}-${c2}-${c3}`;
        try {
          const gen = fstGenerate({
            root: candidateRoot,
            form: 'V',
            slot: 'past_active_3fs',
          });
          if (stripAllDiacriticsPure(gen.surface) === surfBare) {
            return {
              root: candidateRoot,
              form: 'V',
              slot: 'verb_active',
              fstVerified: true,
            };
          }
        } catch {
          // continue
        }
      }
    }

    // 5. Form II past with explicit shadda `ع1ع2ّع3` / `ع1ع2ّع3ت` on ANY unseen root
    if (surfKeepShadda.includes('ّ')) {
      const noT = surfBare.endsWith('ت') && surfBare.length === 4 ? surfBare.slice(0, 3) : surfBare;
      if (noT.length === 3 && isArabicConsonant(noT[0]) && isArabicConsonant(noT[1]) && isArabicConsonant(noT[2])) {
        const candidateRoot = `${noT[0]}-${noT[1]}-${noT[2]}`;
        try {
          const gen = fstGenerate({
            root: candidateRoot,
            form: 'II',
            slot: surfBare.endsWith('ت') ? 'past_active_3fs' : 'past_active_3ms',
          });
          if (stripAllDiacriticsPure(gen.surface) === surfBare) {
            return {
              root: candidateRoot,
              form: 'II',
              slot: 'verb_active',
              fstVerified: true,
            };
          }
        } catch {
          // continue
        }
      }
    }

    return null;
  };

  // Try verb first when token does NOT carry definite article `ال`
  if (!hasDefiniteAl) {
    const vDirect = tryVerbSurface(tokenKeepShadda);
    if (vDirect) {
      return { ...vDirect, surfaceVerb: tokenKeepShadda };
    }

    // Try peeling conjunction proclitic `و` / `ف` (e.g. `فاحترق`, `وتعلّم`, `فتصاعد`)
    if ((bare[0] === 'و' || bare[0] === 'ف') && bare.length >= 4) {
      const stripped = tokenKeepShadda.slice(1);
      const vPro = tryVerbSurface(stripped);
      if (vPro) {
        return { ...vPro, surfaceVerb: stripped };
      }
    }
  }

  // Try FST-verified Arabic participle (`مكسور`, `متعلّم`, `متصاعد`, `مشتعل`, `محترق`, `مفتوح`)
  const partSurf = hasDefiniteAl ? bare.slice(2) : bare;
  const part = decomposeArabicParticiple(partSurf);
  if (part && part.fstVerified) {
    return {
      root: part.root,
      form: part.form,
      slot: part.role,
      fstVerified: true,
      surfaceVerb: tokenKeepShadda,
    };
  }

  return null;
}

// ============================================================================
// 3. OPEN ARABIC NAḤW + ṢARF CLAUSE & EPISODE PARSER
// ============================================================================

/**
 * Parses a single open Arabic clause (VSO verbal, SVO verbal, nominal participle,
 * negated `لم/لا/ما/ليس`, prepositional arguments) into a canonical `MorphoAlgebraAtom`.
 * Strictly zero regex and zero domain-word hardcoding.
 */
export function parseOpenArabicClause(
  rawClause: string,
  atomId: string
): MorphoAlgebraAtom | null {
  const trimmed = rawClause.trim();
  if (!trimmed || !containsArabicScript(trimmed)) return null;

  const tokens = splitWhitespaceTokens(trimmed);
  if (tokens.length < 2) return null;

  let polarity: 'POSITIVE' | 'NEGATIVE' = 'POSITIVE';
  const filtered: string[] = [];

  for (let i = 0; i < tokens.length; i++) {
    const bare = stripAllDiacriticsPure(tokens[i]);
    if (ARABIC_NEGATION_WORDS.has(bare)) {
      polarity = 'NEGATIVE';
      continue;
    }
    if (ARABIC_CLAUSE_DISCOURSE_SKIP.has(bare) || TEMPORAL_CONNECTOR_WORDS.has(bare)) {
      continue;
    }
    filtered.push(tokens[i]);
  }

  if (filtered.length < 2) return null;

  // Case A — VSO (الجملة الفعلية): first token is a verb
  const restAfterFirst = filtered
    .slice(1)
    .filter((t) => !ARABIC_PREPOSITIONS.has(stripAllDiacriticsPure(t)));
  const firstPred = resolveOpenArabicPredicate(filtered[0], restAfterFirst);
  if (firstPred && firstPred.slot.startsWith('verb_')) {
    const args = restAfterFirst
      .map((t) => canonicalEntityDisplay(t))
      .filter((a) => a.length > 0)
      .slice(0, 3);
    if (args.length >= 1) {
      return {
        id: atomId,
        root: firstPred.root,
        form: firstPred.form,
        slot: firstPred.slot,
        operatorKey: makeMorphOperatorKey(firstPred.root, firstPred.form, firstPred.slot),
        waznKey: makeWaznKey(firstPred.form, firstPred.slot),
        surfaceVerb: firstPred.surfaceVerb,
        args,
        argKeys: args.map((a) => foldArabicMorphSurface(a)),
        polarity,
        fstVerified: firstPred.fstVerified,
        rawClause: trimmed,
      };
    }
  }

  // Case B — SVO or Nominal Participle (الجملة الاسمية): Subject first, predicate at index 1+
  for (let idx = 1; idx < filtered.length; idx++) {
    const cand = filtered[idx];
    // Classical Arabic grammar invariant (التنوين من علامات الاسم):
    // Any token carrying tanwīn (ً 0x064B / ٌ 0x064C / ٍ 0x064D) is strictly nominal, never a verb!
    let hasTanwin = false;
    for (let k = 0; k < cand.length; k++) {
      const code = cand.charCodeAt(k);
      if (code === 0x064b || code === 0x064c || code === 0x064d) {
        hasTanwin = true;
        break;
      }
    }
    const candKeepShadda = stripDiacriticsKeepShadda(stripTokenEdgePunctuation(cand));
    const candBare = stripAllDiacriticsPure(candKeepShadda);
    if (ARABIC_PREPOSITIONS.has(candBare)) continue;
    const otherTokens = filtered
      .filter((_, j) => j !== idx)
      .filter((t) => !ARABIC_PREPOSITIONS.has(stripAllDiacriticsPure(t)));
    const pred = resolveOpenArabicPredicate(cand, otherTokens);
    if (pred) {
      if (hasTanwin && pred.slot.startsWith('verb_')) {
        continue;
      }
      // In Classical Arabic 2-word nominal clauses (`الحطب جاف`, `الحجر رطب`, `الورقة جافة`),
      // an indefinite bare 3-letter non-present token after the subject is a nominal stative
      // property (خبر/صفة) rather than a bare Form I past-tense verb — defer to Case C!
      const strippedFemOrTanwin =
        candBare.length === 4 && (candBare.endsWith('ا') || candBare.endsWith('ة') || candBare.endsWith('ه'))
          ? candBare.slice(0, -1)
          : candBare;
      const isBareNominalStative =
        filtered.length === 2 &&
        pred.form === 'I' &&
        pred.slot === 'verb_active' &&
        !candKeepShadda.includes('ّ') &&
        strippedFemOrTanwin.length === 3 &&
        candBare[0] !== 'ي' &&
        candBare[0] !== 'ت' &&
        candBare[0] !== 'ن' &&
        candBare[0] !== 'أ';
      if (isBareNominalStative) {
        continue;
      }

      const args = otherTokens
        .map((t) => canonicalEntityDisplay(t))
        .filter((a) => a.length > 0)
        .slice(0, 3);
      if (args.length >= 1) {
        return {
          id: atomId,
          root: pred.root,
          form: pred.form,
          slot: pred.slot,
          operatorKey: makeMorphOperatorKey(pred.root, pred.form, pred.slot),
          waznKey: makeWaznKey(pred.form, pred.slot),
          surfaceVerb: pred.surfaceVerb,
          args,
          argKeys: args.map((a) => foldArabicMorphSurface(a)),
          polarity,
          fstVerified: pred.fstVerified,
          rawClause: trimmed,
        };
      }
    }
  }

  // Case C — Nominal State / Property Clause (`الحطب جاف`, `الحجر رطب`, `الحجر ليس جافاً`)
  // Strictly zero hardcoded adjective tables: derives triliteral root via Classical Arabic ṣarf!
  const subjectRaw = filtered[0];
  const propRaw = filtered[1];
  const subjectDisp = canonicalEntityDisplay(subjectRaw);
  const propBare = stripAllDiacriticsPure(propRaw);
  if (
    filtered.length === 2 &&
    subjectDisp.length >= 2 &&
    !ARABIC_PREPOSITIONS.has(propBare) &&
    !propBare.startsWith('ال')
  ) {
    const derived = deriveArabicStatePropertyRoot(propRaw);
    if (derived) {
      return {
        id: atomId,
        root: derived.root,
        form: 'I',
        slot: 'state_property',
        operatorKey: makeTheoryOperatorKey(derived.root, 'I', 'state_property'),
        waznKey: makeWaznKey('I', 'state_property'),
        surfaceVerb: derived.canonicalSurface,
        args: [subjectDisp],
        argKeys: [foldArabicMorphSurface(subjectDisp)],
        polarity,
        fstVerified: true,
        rawClause: trimmed,
      };
    }
  }

  return null;
}

/**
 * Splits a multi-clause Arabic narrative into raw clause strings strictly via
 * character scanning (punctuation `.`, `،`, `؛`, `\n`, `!`, `؟`, `->`, `=>`, `⇒`,
 * and standalone temporal connectors `ثم`).
 */
export function splitRawArabicClauses(rawText: string): string[] {
  const clauses: string[] = [];
  let cur = '';
  let i = 0;

  const flush = () => {
    const t = cur.trim();
    if (t.length > 0) {
      // Further split on standalone temporal connector word `ثم`
      const toks = splitWhitespaceTokens(t);
      let seg: string[] = [];
      for (const tok of toks) {
        const bare = stripAllDiacriticsPure(tok);
        if (TEMPORAL_CONNECTOR_WORDS.has(bare)) {
          if (seg.length > 0) {
            clauses.push(seg.join(' '));
            seg = [];
          }
        } else {
          seg.push(tok);
        }
      }
      if (seg.length > 0) {
        clauses.push(seg.join(' '));
      }
    }
    cur = '';
  };

  while (i < rawText.length) {
    const ch = rawText[i];
    const next = i + 1 < rawText.length ? rawText[i + 1] : '';
    if (
      ch === '.' ||
      ch === '،' ||
      ch === ',' ||
      ch === '؛' ||
      ch === ';' ||
      ch === '\n' ||
      ch === '!' ||
      ch === '؟' ||
      ch === '?' ||
      ch === '⇒' ||
      ch === '→'
    ) {
      flush();
      i++;
      continue;
    }
    if ((ch === '-' || ch === '=') && next === '>') {
      flush();
      i += 2;
      continue;
    }
    cur += ch;
    i++;
  }
  flush();
  return clauses;
}

/**
 * Splits multi-episode Arabic input into distinct `MorphoAlgebraEpisode`s using:
 *   1. Explicit episode separators (`|`, `||`, double newline), AND
 *   2. Pure algebraic operator-cycle & entity-component boundary detection
 *      (when an operator `(root, form)` repeats with new entities, OR when
 *      a transitive action starts over a disjoint set of entities after a completed step).
 */
export function parseOpenArabicEpisodes(
  rawText: string,
  stepStamp: number
): MorphoAlgebraEpisode[] {
  // Split explicit blocks by `|` or `\n\n`
  const explicitBlocks: string[] = [];
  let curBlock = '';
  for (let i = 0; i < rawText.length; i++) {
    const ch = rawText[i];
    const next = i + 1 < rawText.length ? rawText[i + 1] : '';
    if (ch === '|') {
      if (curBlock.trim()) explicitBlocks.push(curBlock.trim());
      curBlock = '';
      continue;
    }
    if (ch === '\n' && next === '\n') {
      if (curBlock.trim()) explicitBlocks.push(curBlock.trim());
      curBlock = '';
      i++;
      continue;
    }
    curBlock += ch;
  }
  if (curBlock.trim()) explicitBlocks.push(curBlock.trim());

  const episodes: MorphoAlgebraEpisode[] = [];
  let epIdx = 0;

  for (const block of explicitBlocks) {
    const rawClauses = splitRawArabicClauses(block);
    const parsedAtoms: MorphoAlgebraAtom[] = [];
    for (let c = 0; c < rawClauses.length; c++) {
      const atom = parseOpenArabicClause(rawClauses[c], `ATOM-${stepStamp}-${epIdx}-${c}`);
      if (atom) parsedAtoms.push(atom);
    }
    if (parsedAtoms.length === 0) continue;

    // Algebraic sub-episode segmentation within a flat block:
    // Start a new episode when either:
    //  (a) the exact same operatorKey repeats with different arguments, OR
    //  (b) we already have >= 2 atoms in the current episode, the new atom shares
    //      ZERO entities with the current episode, AND the new atom has the same
    //      Wazn functor as the episode's opening atom (e.g. Form II → Form V, Form II → Form V).
    let bucket: MorphoAlgebraAtom[] = [];
    const seenOpsInBucket = new Set<string>();
    const seenEntitiesInBucket = new Set<string>();

    const commitBucket = () => {
      if (bucket.length === 0) return;
      epIdx++;
      episodes.push({
        episodeId: `EP-${stepStamp}-${epIdx}`,
        atoms: bucket,
        rawText: bucket.map((a) => a.rawClause).join('. '),
        stepStamp,
      });
      bucket = [];
      seenOpsInBucket.clear();
      seenEntitiesInBucket.clear();
    };

    for (const atom of parsedAtoms) {
      const sharesEntity = atom.argKeys.some((k) => seenEntitiesInBucket.has(k));
      const repeatsOp = seenOpsInBucket.has(atom.operatorKey);
      const startsParallelWaznCycle =
        bucket.length >= 2 &&
        !sharesEntity &&
        atom.waznKey === bucket[0].waznKey &&
        atom.args.length === bucket[0].args.length;

      if (bucket.length >= 2 && (repeatsOp || startsParallelWaznCycle)) {
        commitBucket();
      }
      bucket.push(atom);
      seenOpsInBucket.add(atom.operatorKey);
      for (const k of atom.argKeys) seenEntitiesInBucket.add(k);
    }
    commitBucket();
  }

  return episodes;
}

// ============================================================================
// 4. EXACT SHANNON MDL & ANTI-UNIFICATION (PLOTKIN LGG)
// ============================================================================

function log2Safe(n: number): number {
  return n <= 1 ? 1 : Math.log2(n);
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

interface TransitionPair {
  readonly premise: MorphoAlgebraAtom;
  readonly conclusion: MorphoAlgebraAtom;
  readonly episodeId: string;
}

function computeArgBindings(
  pairs: readonly TransitionPair[],
  entityVocabSize: number
): {
  readonly premiseArgs: readonly ArgumentPattern[];
  readonly conclusionArgs: readonly ArgumentPattern[];
  readonly boundVarCount: number;
  readonly structuralKey: string;
} | null {
  if (pairs.length === 0) return null;
  const pArity = pairs[0].premise.args.length;
  const cArity = pairs[0].conclusion.args.length;
  for (const pair of pairs) {
    if (pair.premise.args.length !== pArity || pair.conclusion.args.length !== cArity) {
      return null;
    }
  }

  const varNames = ['?x', '?y', '?z', '?w'];
  const premiseArgs: ArgumentPattern[] = [];

  for (let i = 0; i < pArity; i++) {
    const distinctKeys = new Set(pairs.map((p) => p.premise.argKeys[i]));
    if (distinctKeys.size === 1 && pairs.length >= 2 && entityVocabSize > 1) {
      // Constant across all episodes — still prefer generalizing subject/object variables
      // so the law transfers to unseen entities!
      premiseArgs.push({ kind: 'VAR', name: varNames[i] ?? `?v${i}` });
    } else {
      premiseArgs.push({ kind: 'VAR', name: varNames[i] ?? `?v${i}` });
    }
  }

  const conclusionArgs: ArgumentPattern[] = [];
  let boundVarCount = 0;

  for (let j = 0; j < cArity; j++) {
    // Check if conclusion arg j ALWAYS equals premise arg i across ALL witness pairs
    let matchedPremiseIdx = -1;
    for (let i = 0; i < pArity; i++) {
      if (pairs.every((pair) => pair.conclusion.argKeys[j] === pair.premise.argKeys[i])) {
        matchedPremiseIdx = i;
        break;
      }
    }

    if (matchedPremiseIdx >= 0) {
      conclusionArgs.push(premiseArgs[matchedPremiseIdx]);
      boundVarCount++;
    } else {
      // Check if conclusion arg j is an invariant constant across >= 2 distinct pairs (e.g., `الدخان`)
      const distinctKeys = new Set(pairs.map((p) => p.conclusion.argKeys[j]));
      if (distinctKeys.size === 1) {
        conclusionArgs.push({
          kind: 'CONST',
          key: pairs[0].conclusion.argKeys[j],
          display: pairs[0].conclusion.args[j],
        });
      } else {
        // Free unbound variable with no shared constant or premise link -> reject weak coincidence
        return null;
      }
    }
  }

  const sigOf = (args: readonly ArgumentPattern[]) =>
    args.map((a) => (a.kind === 'VAR' ? a.name : `C:${a.key}`)).join(',');

  return {
    premiseArgs,
    conclusionArgs,
    boundVarCount,
    structuralKey: `(${sigOf(premiseArgs)})->(${sigOf(conclusionArgs)})`,
  };
}

function formatPatternArgs(args: readonly ArgumentPattern[]): string {
  return args.map((a) => (a.kind === 'VAR' ? a.name : a.display)).join(', ');
}

export function isContextualPropertyAtom(atom: MorphoAlgebraAtom): boolean {
  return (
    atom.args.length === 1 &&
    (atom.slot === 'state_property' ||
      atom.slot === 'active_participle' ||
      atom.slot === 'passive_participle')
  );
}

export function synthesizeTheoryPatternWord(
  pat: MorphoFunctorPattern,
  gender: 'M' | 'F' = 'M',
  surfaceFallback?: string
): string {
  if (pat.slot === 'state_property') {
    return surfaceFallback ?? pat.root;
  }
  if (pat.root === '?R') {
    return formatWaznFunctorAr(pat.form, pat.slot);
  }
  return synthesizeMorphWord(pat.root, pat.form, pat.slot, gender);
}

const ARABIC_ALGEBRA_VAR_MAP: Readonly<Record<string, string>> = {
  '?x': 'س',
  '?y': 'ص',
  '?z': 'ع',
  '?w': 'ل',
  '?R': 'ج',
};

function formatVarArabic(varName: string): string {
  return ARABIC_ALGEBRA_VAR_MAP[varName] ?? varName;
}

function formatPatternArgsArabic(args: readonly ArgumentPattern[]): string {
  return args.map((a) => (a.kind === 'VAR' ? formatVarArabic(a.name) : a.display)).join('، ');
}

export function formatGuardFormal(guard: ContextualGuardPattern): string {
  const neg = guard.polarity === 'NEGATIVE' ? '¬' : '';
  const formTag = guard.pattern.slot === 'state_property' ? 'STATE' : guard.pattern.form;
  return `${neg}Φ_${formTag}(${guard.pattern.root})(${formatPatternArgs(guard.pattern.args)})`;
}

export function formatGuardArabic(guard: ContextualGuardPattern): string {
  const neg = guard.polarity === 'NEGATIVE' ? 'ليس ' : '';
  return `${neg}${guard.surfaceDisplay}(${formatPatternArgsArabic(guard.pattern.args)})`;
}

function formatConcreteLawFormal(
  premise: MorphoFunctorPattern,
  conclusion: MorphoFunctorPattern,
  guards?: readonly ContextualGuardPattern[]
): string {
  const vars = Array.from(
    new Set([
      ...premise.args.filter((a) => a.kind === 'VAR').map((a) => a.name),
      ...(guards ?? []).flatMap((g) =>
        g.pattern.args.filter((a) => a.kind === 'VAR').map((a) => a.name)
      ),
      ...conclusion.args.filter((a) => a.kind === 'VAR').map((a) => a.name),
    ])
  );
  const quant = vars.length > 0 ? `∀${vars.join(', ')}. ` : '';
  const pTag = premise.slot === 'state_property' ? 'STATE' : premise.form;
  const cTag = conclusion.slot === 'state_property' ? 'STATE' : conclusion.form;
  const guardStr =
    guards && guards.length > 0
      ? ` ∧ ${guards.map((g) => formatGuardFormal(g)).join(' ∧ ')}`
      : '';
  return `${quant}Φ_${pTag}(${premise.root})(${formatPatternArgs(premise.args)})${guardStr} ⇒ Φ_${cTag}(${conclusion.root})(${formatPatternArgs(conclusion.args)})`;
}

function formatConcreteLawArabic(
  premise: MorphoFunctorPattern,
  conclusion: MorphoFunctorPattern,
  guards?: readonly ContextualGuardPattern[],
  premiseSurfaceFallback?: string,
  conclusionSurfaceFallback?: string
): string {
  const pWord = synthesizeTheoryPatternWord(premise, 'M', premiseSurfaceFallback);
  const cWord = synthesizeTheoryPatternWord(conclusion, 'M', conclusionSurfaceFallback);
  const guardStr =
    guards && guards.length > 0
      ? ` و ${guards.map((g) => formatGuardArabic(g)).join(' و ')}`
      : '';
  return `إذا ${pWord}(${formatPatternArgsArabic(premise.args)})${guardStr} ⇐ ${cWord}(${formatPatternArgsArabic(conclusion.args)})`;
}

function formatMetaLawFormal(
  premise: MorphoFunctorPattern,
  conclusion: MorphoFunctorPattern
): string {
  const vars = Array.from(
    new Set([
      '?R',
      ...premise.args.filter((a) => a.kind === 'VAR').map((a) => a.name),
      ...conclusion.args.filter((a) => a.kind === 'VAR').map((a) => a.name),
    ])
  );
  return `∀${vars.join(', ')}. Φ_${premise.form}(?R)(${formatPatternArgs(premise.args)}) ⇒ Φ_${conclusion.form}(?R)(${formatPatternArgs(conclusion.args)})`;
}

function formatMetaLawArabic(
  premise: MorphoFunctorPattern,
  conclusion: MorphoFunctorPattern
): string {
  const pWazn = formatWaznFunctorAr(premise.form, premise.slot);
  const cWazn = formatWaznFunctorAr(conclusion.form, conclusion.slot);
  return `لكل جذر ج: ${pWazn}(ج؛ ${formatPatternArgsArabic(premise.args)}) ⇐ ${cWazn}(ج؛ ${formatPatternArgsArabic(conclusion.args)})`;
}

interface CounterexampleInstance {
  readonly episode: MorphoAlgebraEpisode;
  readonly premiseAtom: MorphoAlgebraAtom;
  readonly conclusionAtom: MorphoAlgebraAtom;
  readonly envKey: ReadonlyMap<string, string>;
  readonly envDisplay: ReadonlyMap<string, string>;
  readonly witnessText: string;
}

/**
 * Merges episode-local contextual property atoms with persistent `entityProperties`
 * from prior/follow-up turns while always giving episode-local declarations precedence.
 */
function getEffectiveContextForEpisode(
  ep: MorphoAlgebraEpisode,
  globalProps: ReadonlyMap<string, readonly MorphoAlgebraAtom[]>
): readonly MorphoAlgebraAtom[] {
  const result: MorphoAlgebraAtom[] = [];
  const localOverrides = new Set<string>();
  const mentionedEntities = new Set<string>();

  for (const atom of ep.atoms) {
    for (const ek of atom.argKeys) mentionedEntities.add(ek);
    if (isContextualPropertyAtom(atom)) {
      result.push(atom);
      localOverrides.add(`${atom.argKeys[0]}::${atom.operatorKey}`);
    }
  }

  for (const ek of mentionedEntities) {
    const props = globalProps.get(ek);
    if (!props) continue;
    for (const propAtom of props) {
      const overrideKey = `${ek}::${propAtom.operatorKey}`;
      if (!localOverrides.has(overrideKey)) {
        result.push(propAtom);
      }
    }
  }

  return result;
}

/**
 * Checks whether a single `ContextualGuardPattern` holds in a set of contextual atoms
 * under variable substitution `envKey`.
 */
export function isGuardSatisfiedInContext(
  guard: ContextualGuardPattern,
  envKey: ReadonlyMap<string, string>,
  contextAtoms: readonly MorphoAlgebraAtom[]
): boolean {
  if (guard.pattern.args.length !== 1) return false;
  const argPat = guard.pattern.args[0];
  const targetEntityKey = argPat.kind === 'VAR' ? envKey.get(argPat.name) : argPat.key;
  if (!targetEntityKey) return false;

  const expectedOpKey = makeTheoryOperatorKey(
    guard.pattern.root === '?R' ? '' : guard.pattern.root,
    guard.pattern.form,
    guard.pattern.slot
  );

  let hasPositive = false;
  let hasExplicitNegative = false;
  for (const ctx of contextAtoms) {
    if (ctx.args.length !== 1 || ctx.argKeys[0] !== targetEntityKey) continue;
    if (
      ctx.operatorKey === expectedOpKey ||
      (ctx.root === guard.pattern.root && ctx.slot === guard.pattern.slot)
    ) {
      if (ctx.polarity === 'POSITIVE') hasPositive = true;
      else hasExplicitNegative = true;
    }
  }

  if (guard.polarity === 'POSITIVE') {
    return hasPositive && !hasExplicitNegative;
  }
  // NEGATIVE exception guard `¬H(v)` holds iff H(v) is NOT positively asserted
  return !hasPositive;
}

/**
 * Finds ALL counterexample instances where `premise` (and all optional `guards`)
 * hold positively in an episode while `conclusion` is explicitly observed NEGATED
 * with matching bound arguments!
 */
function findCounterexampleInstancesForConcreteLaw(
  premise: MorphoFunctorPattern,
  conclusion: MorphoFunctorPattern,
  episodes: readonly MorphoAlgebraEpisode[],
  guards: readonly ContextualGuardPattern[] | undefined,
  globalProps: ReadonlyMap<string, readonly MorphoAlgebraAtom[]>
): CounterexampleInstance[] {
  const out: CounterexampleInstance[] = [];

  for (const ep of episodes) {
    const effectiveCtx =
      guards && guards.length > 0 ? getEffectiveContextForEpisode(ep, globalProps) : [];

    for (const pAtom of ep.atoms) {
      if (
        pAtom.polarity !== 'POSITIVE' ||
        pAtom.root !== premise.root ||
        pAtom.form !== premise.form ||
        pAtom.slot !== premise.slot ||
        pAtom.args.length !== premise.args.length
      ) {
        continue;
      }
      const envKey = new Map<string, string>();
      const envDisplay = new Map<string, string>();
      let ok = true;
      for (let i = 0; i < premise.args.length; i++) {
        const pat = premise.args[i];
        if (pat.kind === 'VAR') {
          const prev = envKey.get(pat.name);
          if (prev && prev !== pAtom.argKeys[i]) {
            ok = false;
            break;
          }
          envKey.set(pat.name, pAtom.argKeys[i]);
          envDisplay.set(pat.name, pAtom.args[i]);
        } else if (pat.key !== pAtom.argKeys[i]) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;

      // If guards are active, this episode is only a counterexample if ALL guards hold!
      if (guards && guards.length > 0) {
        const allGuardsHold = guards.every((g) =>
          isGuardSatisfiedInContext(g, envKey, effectiveCtx)
        );
        if (!allGuardsHold) continue;
      }

      for (const cAtom of ep.atoms) {
        if (
          cAtom.polarity !== 'NEGATIVE' ||
          cAtom.root !== conclusion.root ||
          cAtom.form !== conclusion.form ||
          cAtom.slot !== conclusion.slot ||
          cAtom.args.length !== conclusion.args.length
        ) {
          continue;
        }
        let matchesNeg = true;
        for (let j = 0; j < conclusion.args.length; j++) {
          const pat = conclusion.args[j];
          const expectedKey = pat.kind === 'VAR' ? envKey.get(pat.name) : pat.key;
          if (!expectedKey || expectedKey !== cAtom.argKeys[j]) {
            matchesNeg = false;
            break;
          }
        }
        if (matchesNeg) {
          out.push({
            episode: ep,
            premiseAtom: pAtom,
            conclusionAtom: cAtom,
            envKey,
            envDisplay,
            witnessText: `${pAtom.rawClause} ∧ ${cAtom.rawClause}`,
          });
        }
      }
    }
  }
  return out;
}

/**
 * Counterexample-Driven Theory Refinement (Popper–Lakatos Conjunctive Guard Search):
 * Given positive witness pairs and counterexample instances of a contradicted naive law,
 * searches contextual property atoms across episodes (plus persistent `entityProperties`)
 * for a minimal discriminating guard `G(v)` (strictly preferred) or exception `¬H(v)`
 * that covers 100% of positive witnesses and leaves ZERO counterexamples!
 */
function refineConcreteLawWithGuards(params: {
  readonly premise: MorphoFunctorPattern;
  readonly conclusion: MorphoFunctorPattern;
  readonly positivePairs: readonly TransitionPair[];
  readonly counterexamples: readonly CounterexampleInstance[];
  readonly allEpisodes: readonly MorphoAlgebraEpisode[];
  readonly globalProps: ReadonlyMap<string, readonly MorphoAlgebraAtom[]>;
}): ContextualGuardPattern | null {
  const episodeById = new Map<string, MorphoAlgebraEpisode>();
  for (const ep of params.allEpisodes) episodeById.set(ep.episodeId, ep);

  // Build variable bindings for each positive witness pair
  interface PositiveWitnessBinding {
    readonly episode: MorphoAlgebraEpisode;
    readonly envKey: ReadonlyMap<string, string>;
    readonly context: readonly MorphoAlgebraAtom[];
  }
  const posBindings: PositiveWitnessBinding[] = [];
  for (const pair of params.positivePairs) {
    const ep = episodeById.get(pair.episodeId);
    if (!ep) continue;
    const envKey = new Map<string, string>();
    for (let i = 0; i < params.premise.args.length; i++) {
      const pat = params.premise.args[i];
      if (pat.kind === 'VAR') {
        envKey.set(pat.name, pair.premise.argKeys[i]);
      }
    }
    posBindings.push({
      episode: ep,
      envKey,
      context: getEffectiveContextForEpisode(ep, params.globalProps),
    });
  }
  if (posBindings.length < 2) return null;

  // Prioritize variables shared with the conclusion (e.g. `?y`, the affected patient),
  // then remaining premise variables
  const conclusionVarNames = new Set(
    params.conclusion.args.filter((a) => a.kind === 'VAR').map((a) => a.name)
  );
  const premiseVarNames = Array.from(
    new Set(params.premise.args.filter((a) => a.kind === 'VAR').map((a) => a.name))
  );
  const orderedVars = [
    ...premiseVarNames.filter((v) => conclusionVarNames.has(v)),
    ...premiseVarNames.filter((v) => !conclusionVarNames.has(v)),
  ];

  // PASS 1: Positive Conjunctive Guard `G(v)` — must hold on EVERY positive witness
  // AND eliminate EVERY counterexample across all episodes!
  for (const varName of orderedVars) {
    const firstPos = posBindings[0];
    const firstEntityKey = firstPos.envKey.get(varName);
    if (!firstEntityKey) continue;

    // Candidate positive property atoms observed on the first positive witness's entity
    const candidates = firstPos.context.filter(
      (a) => a.polarity === 'POSITIVE' && a.args.length === 1 && a.argKeys[0] === firstEntityKey
    );

    const triedOps = new Set<string>();
    for (const cand of candidates) {
      if (triedOps.has(cand.operatorKey)) continue;
      triedOps.add(cand.operatorKey);

      const guard: ContextualGuardPattern = {
        pattern: {
          root: cand.root,
          form: cand.form,
          slot: cand.slot,
          waznKey: cand.waznKey,
          args: [{ kind: 'VAR', name: varName }],
        },
        polarity: 'POSITIVE',
        surfaceDisplay: cand.surfaceVerb,
      };

      const coversAllPos = posBindings.every((pb) =>
        isGuardSatisfiedInContext(guard, pb.envKey, pb.context)
      );
      if (!coversAllPos) continue;

      const remainingCe = findCounterexampleInstancesForConcreteLaw(
        params.premise,
        params.conclusion,
        params.allEpisodes,
        [guard],
        params.globalProps
      );
      if (remainingCe.length === 0) {
        return guard;
      }
    }
  }

  // PASS 2: Negative Exception Guard `¬H(v)` — holds on EVERY counterexample entity
  // and on ZERO positive witness entities (e.g. `¬مبلل(?y)` / `¬رطب(?y)` when only counterexamples have properties)
  for (const varName of orderedVars) {
    const firstCe = params.counterexamples[0];
    const firstCeEntityKey = firstCe.envKey.get(varName);
    if (!firstCeEntityKey) continue;

    const ceCtx = getEffectiveContextForEpisode(firstCe.episode, params.globalProps);
    const candidates = ceCtx.filter(
      (a) => a.polarity === 'POSITIVE' && a.args.length === 1 && a.argKeys[0] === firstCeEntityKey
    );

    const triedOps = new Set<string>();
    for (const cand of candidates) {
      if (triedOps.has(cand.operatorKey)) continue;
      triedOps.add(cand.operatorKey);

      const negGuard: ContextualGuardPattern = {
        pattern: {
          root: cand.root,
          form: cand.form,
          slot: cand.slot,
          waznKey: cand.waznKey,
          args: [{ kind: 'VAR', name: varName }],
        },
        polarity: 'NEGATIVE',
        surfaceDisplay: cand.surfaceVerb,
      };

      const coversAllPos = posBindings.every((pb) =>
        isGuardSatisfiedInContext(negGuard, pb.envKey, pb.context)
      );
      if (!coversAllPos) continue;

      const remainingCe = findCounterexampleInstancesForConcreteLaw(
        params.premise,
        params.conclusion,
        params.allEpisodes,
        [negGuard],
        params.globalProps
      );
      if (remainingCe.length === 0) {
        return negGuard;
      }
    }
  }

  return null;
}

/**
 * Abduces an explicit latent distinguishing predicate `π_k(?v)` whenever a naive law
 * has >= 2 positive witnesses AND >= 1 counterexample, no observed guard separates them yet,
 * and the positive vs. counterexample entity partitions for `?v` are strictly disjoint!
 */
function abduceLatentConditionForFalsifiedLaw(params: {
  readonly latentIndex: number;
  readonly premise: MorphoFunctorPattern;
  readonly conclusion: MorphoFunctorPattern;
  readonly naiveFormal: string;
  readonly naiveArabic: string;
  readonly positivePairs: readonly TransitionPair[];
  readonly counterexamples: readonly CounterexampleInstance[];
}): AbducedLatentCondition | null {
  const conclusionVarNames = new Set(
    params.conclusion.args.filter((a) => a.kind === 'VAR').map((a) => a.name)
  );
  const premiseVarNames = Array.from(
    new Set(params.premise.args.filter((a) => a.kind === 'VAR').map((a) => a.name))
  );
  const orderedVars = [
    ...premiseVarNames.filter((v) => conclusionVarNames.has(v)),
    ...premiseVarNames.filter((v) => !conclusionVarNames.has(v)),
  ];

  for (const varName of orderedVars) {
    const posMap = new Map<string, string>();
    for (const pair of params.positivePairs) {
      for (let i = 0; i < params.premise.args.length; i++) {
        const pat = params.premise.args[i];
        if (pat.kind === 'VAR' && pat.name === varName) {
          posMap.set(pair.premise.argKeys[i], pair.premise.args[i]);
        }
      }
    }

    const negMap = new Map<string, string>();
    for (const ce of params.counterexamples) {
      const k = ce.envKey.get(varName);
      const d = ce.envDisplay.get(varName);
      if (k && d) negMap.set(k, d);
    }

    if (posMap.size === 0 || negMap.size === 0) continue;

    // Require strict disjointness S⁺ ∩ S⁻ = ∅ so a latent entity property can exist
    let overlaps = false;
    for (const k of posMap.keys()) {
      if (negMap.has(k)) {
        overlaps = true;
        break;
      }
    }
    if (overlaps) continue;

    const posList = Array.from(posMap.values());
    const negList = Array.from(negMap.values());
    const piSymbol = `π${params.latentIndex}`;
    const posJoinAr = posList.join('، ');
    const negJoinAr = negList.join('، ');
    const ceWitness = params.counterexamples[0].witnessText;

    return {
      id: `LATENT-${piSymbol}`,
      naiveLawFormal: params.naiveFormal,
      naiveLawArabic: params.naiveArabic,
      targetVarName: varName,
      positiveEntities: posList,
      counterexampleEntities: negList,
      counterexampleWitness: ceWitness,
      questionAr: `القانون العام «${params.naiveArabic}» نُقض بالمثال «${ceWitness}». توجد صفة كامنة ${piSymbol}(${varName}) تميّز {${posJoinAr}} عن {${negJoinAr}}. ما الصفة التي تتحقق في {${posJoinAr}} ولا تتحقق في {${negJoinAr}}؟`,
      questionEn: `The naive law "${params.naiveFormal}" was falsified by "${ceWitness}". A latent condition ${piSymbol}(${varName}) separates {${posJoinAr}} from {${negJoinAr}}. What property holds for {${posJoinAr}} but not for {${negJoinAr}}?`,
      epistemicStatus: 'LATENT_CONDITION_NEEDED',
    };
  }

  return null;
}

function findCounterexampleForMetaLaw(
  premise: MorphoFunctorPattern,
  conclusion: MorphoFunctorPattern,
  episodes: readonly MorphoAlgebraEpisode[]
): string | null {
  for (const ep of episodes) {
    for (const pAtom of ep.atoms) {
      if (
        pAtom.polarity !== 'POSITIVE' ||
        pAtom.form !== premise.form ||
        pAtom.slot !== premise.slot ||
        pAtom.args.length !== premise.args.length
      ) {
        continue;
      }
      const env = new Map<string, string>();
      for (let i = 0; i < premise.args.length; i++) {
        const pat = premise.args[i];
        if (pat.kind === 'VAR') env.set(pat.name, pAtom.argKeys[i]);
      }

      for (const cAtom of ep.atoms) {
        if (
          cAtom.polarity !== 'NEGATIVE' ||
          cAtom.root !== pAtom.root ||
          cAtom.form !== conclusion.form ||
          cAtom.slot !== conclusion.slot ||
          cAtom.args.length !== conclusion.args.length
        ) {
          continue;
        }
        let matchesNeg = true;
        for (let j = 0; j < conclusion.args.length; j++) {
          const pat = conclusion.args[j];
          const expectedKey = pat.kind === 'VAR' ? env.get(pat.name) : pat.key;
          if (!expectedKey || expectedKey !== cAtom.argKeys[j]) {
            matchesNeg = false;
            break;
          }
        }
        if (matchesNeg) {
          return `${pAtom.rawClause} ∧ ${cAtom.rawClause}`;
        }
      }
    }
  }
  return null;
}

function compileConcreteLawToIRRule(law: InducedConcreteLaw): IRRuleNode {
  const toIRTerm = (pat: ArgumentPattern): IRTerm =>
    pat.kind === 'VAR'
      ? { kind: 'VAR', name: pat.name }
      : { kind: 'CONST', key: pat.key, display: pat.display };

  const premRoot = law.premise.root === '?R' ? null : law.premise.root;
  const concRoot = law.conclusion.root === '?R' ? null : law.conclusion.root;
  const premSurface = synthesizeTheoryPatternWord(law.premise, 'M');
  const concSurface = synthesizeTheoryPatternWord(law.conclusion, 'M');

  const premAtom: IRAtom = {
    kind: 'PRED',
    predKey: premRoot
      ? makeTheoryOperatorKey(premRoot, law.premise.form, law.premise.slot)
      : law.premise.waznKey,
    predDisplay: premSurface,
    args: law.premise.args.map(toIRTerm),
    polarity: 'POSITIVE',
    arabicRoot: premRoot,
    grounded: true,
  };

  const guardAtoms: IRAtom[] = (law.guards ?? []).map((g) => {
    const gRoot = g.pattern.root === '?R' ? null : g.pattern.root;
    return {
      kind: 'PRED',
      predKey: gRoot
        ? makeTheoryOperatorKey(gRoot, g.pattern.form, g.pattern.slot)
        : g.pattern.waznKey,
      predDisplay: g.surfaceDisplay,
      args: g.pattern.args.map(toIRTerm),
      polarity: g.polarity,
      arabicRoot: gRoot,
      grounded: true,
    };
  });

  const concAtom: IRAtom = {
    kind: 'PRED',
    predKey: concRoot
      ? makeTheoryOperatorKey(concRoot, law.conclusion.form, law.conclusion.slot)
      : law.conclusion.waznKey,
    predDisplay: concSurface,
    args: law.conclusion.args.map(toIRTerm),
    polarity: 'POSITIVE',
    arabicRoot: concRoot,
    grounded: true,
  };

  const forallVars = Array.from(
    new Set([
      ...law.premise.args.filter((a) => a.kind === 'VAR').map((a) => a.name),
      ...(law.guards ?? []).flatMap((g) =>
        g.pattern.args.filter((a) => a.kind === 'VAR').map((a) => a.name)
      ),
      ...law.conclusion.args.filter((a) => a.kind === 'VAR').map((a) => a.name),
    ])
  );

  return {
    kind: 'RULE',
    id: law.id,
    modality: 'DEFEASIBLE',
    forallVars,
    premises: [premAtom, ...guardAtoms],
    conclusion: concAtom,
    rawText: law.arabicNotation,
    language: 'ar',
  };
}

// ============================================================================
// 5. MAIN THEORY INDUCTION ENGINE (CONCRETE LAWS + REFINEMENT + LATENT ABDUCTION + META-LAWS)
// ============================================================================

export function induceMorphoAlgebraicTheory(params: {
  readonly priorState?: InducedMorphoTheoryState;
  readonly rawInputText: string;
  readonly stepStamp: number;
}): TheoryInductionReport {
  const prior = params.priorState ?? createEmptyMorphoTheoryState();
  const newlyParsedEpisodes = parseOpenArabicEpisodes(params.rawInputText, params.stepStamp);

  const allEpisodes: MorphoAlgebraEpisode[] = [...prior.episodes, ...newlyParsedEpisodes];

  // Merge persistent entity properties across turns (newer declarations for the same
  // `(entityKey, operatorKey)` supersede older ones cleanly)
  const globalPropsMap = new Map<string, MorphoAlgebraAtom[]>();
  const priorProps = prior.entityProperties ?? {};
  for (const [ek, list] of Object.entries(priorProps)) {
    globalPropsMap.set(ek, [...list]);
  }

  const upsertGlobalProp = (atom: MorphoAlgebraAtom) => {
    if (!isContextualPropertyAtom(atom)) return;
    const ek = atom.argKeys[0];
    if (!ek) return;
    const list = globalPropsMap.get(ek) ?? [];
    const existingIdx = list.findIndex((a) => a.operatorKey === atom.operatorKey);
    if (existingIdx >= 0) {
      list[existingIdx] = atom;
    } else {
      list.push(atom);
    }
    globalPropsMap.set(ek, list);
  };

  // Seed from any prior episodes that predated `entityProperties` plus all new episodes
  if (Object.keys(priorProps).length === 0) {
    for (const ep of prior.episodes) {
      for (const atom of ep.atoms) upsertGlobalProp(atom);
    }
  }
  for (const ep of newlyParsedEpisodes) {
    for (const atom of ep.atoms) upsertGlobalProp(atom);
  }

  // Collect global vocabulary sizes for exact Shannon MDL bit calculation
  const allRoots = new Set<string>();
  const allEntities = new Set<string>();
  const allWazns = new Set<string>();
  let totalObservedAtoms = 0;

  for (const ep of allEpisodes) {
    for (const atom of ep.atoms) {
      totalObservedAtoms++;
      allRoots.add(atom.root);
      allWazns.add(atom.waznKey);
      for (const ek of atom.argKeys) allEntities.add(ek);
    }
  }

  const rootBits = log2Safe(Math.max(allRoots.size, 8));
  const waznBits = log2Safe(Math.max(allWazns.size, 10));
  const entityBits = log2Safe(Math.max(allEntities.size, 4));

  // Extract adjacent positive causal transitions (A_t -> A_{t+1}) from all episodes.
  // Contextual state properties (e.g. `الحطب جاف`) act as precondition guards, NOT dynamic causal triggers!
  const adjacentPairs: TransitionPair[] = [];
  for (const ep of allEpisodes) {
    for (let i = 0; i < ep.atoms.length - 1; i++) {
      const a = ep.atoms[i];
      const b = ep.atoms[i + 1];
      if (a.polarity !== 'POSITIVE' || b.polarity !== 'POSITIVE') continue;
      if (a.slot === 'state_property') continue;
      if (isContextualPropertyAtom(a) && b.args.length >= 2) continue;
      adjacentPairs.push({ premise: a, conclusion: b, episodeId: ep.episodeId });
    }
  }

  const priorConcreteIds = new Set(prior.concreteLaws.map((l) => l.formalNotation));
  const priorRefinedIds = new Set(
    prior.concreteLaws.filter((l) => l.status === 'REFINED').map((l) => l.formalNotation)
  );
  const priorMetaIds = new Set(prior.rootMetaLaws.map((l) => l.formalNotation));
  const priorFalsifiedIds = new Set(prior.falsifiedLaws.map((l) => l.formalNotation));

  const acceptedConcreteLaws: InducedConcreteLaw[] = [];
  const acceptedMetaLaws: InducedRootMetaLaw[] = [];
  const falsifiedLaws: (InducedConcreteLaw | InducedRootMetaLaw)[] = [];
  const abducedLatentConditions: AbducedLatentCondition[] = [];

  // --------------------------------------------------------------------------
  // STEP A: First-Order Concrete Causal Law Induction + Counterexample-Driven Refinement
  // --------------------------------------------------------------------------
  const concreteGroups = new Map<string, TransitionPair[]>();
  for (const pair of adjacentPairs) {
    const key = `${pair.premise.operatorKey}::${pair.conclusion.operatorKey}::${pair.premise.args.length}::${pair.conclusion.args.length}`;
    const list = concreteGroups.get(key) ?? [];
    list.push(pair);
    concreteGroups.set(key, list);
  }

  let concreteCounter = 0;
  let latentCounter = 0;

  for (const group of concreteGroups.values()) {
    // Require >= 2 distinct episode witnesses (so we never overfit a 1-off coincidence)
    const distinctEpisodes = new Set(group.map((g) => g.episodeId));
    if (distinctEpisodes.size < 2) continue;

    const binding = computeArgBindings(group, allEntities.size);
    if (!binding) continue;

    const p0 = group[0].premise;
    const c0 = group[0].conclusion;
    const premisePat: MorphoFunctorPattern = {
      root: p0.root,
      form: p0.form,
      slot: p0.slot,
      waznKey: p0.waznKey,
      args: binding.premiseArgs,
    };
    const conclusionPat: MorphoFunctorPattern = {
      root: c0.root,
      form: c0.form,
      slot: c0.slot,
      waznKey: c0.waznKey,
      args: binding.conclusionArgs,
    };

    const naiveFormal = formatConcreteLawFormal(premisePat, conclusionPat);
    const naiveArabic = formatConcreteLawArabic(
      premisePat,
      conclusionPat,
      undefined,
      p0.surfaceVerb,
      c0.surfaceVerb
    );

    const m = group.length;
    const rawBits = round2(m * (rootBits + waznBits + c0.args.length * entityBits));
    const constCount = conclusionPat.args.filter((a) => a.kind === 'CONST').length;
    const baseTheoryBits = round2(
      2 * (rootBits + waznBits) + binding.boundVarCount * 1.5 + constCount * entityBits
    );

    const counterexamples = findCounterexampleInstancesForConcreteLaw(
      premisePat,
      conclusionPat,
      allEpisodes,
      undefined,
      globalPropsMap
    );

    concreteCounter++;
    if (counterexamples.length === 0) {
      const mdlGainBits = round2(rawBits - baseTheoryBits);
      acceptedConcreteLaws.push({
        id: `MLAW-C${concreteCounter}`,
        kind: 'CONCRETE_CAUSAL_LAW',
        premise: premisePat,
        conclusion: conclusionPat,
        supportCount: m,
        counterexampleCount: 0,
        rawBits,
        theoryBits: baseTheoryBits,
        mdlGainBits,
        witnesses: group.map((g) => `${g.premise.rawClause} ⇒ ${g.conclusion.rawClause}`),
        formalNotation: naiveFormal,
        arabicNotation: naiveArabic,
        status: 'ACCEPTED',
      });
      continue;
    }

    // POPPER–LAKATOS REFINEMENT: Attempt to discover a minimal discriminating guard G(v) or ¬H(v)
    const discoveredGuard = refineConcreteLawWithGuards({
      premise: premisePat,
      conclusion: conclusionPat,
      positivePairs: group,
      counterexamples,
      allEpisodes,
      globalProps: globalPropsMap,
    });

    if (discoveredGuard) {
      const guards = [discoveredGuard];
      const guardBits = round2(
        rootBits + waznBits + 1.5 + (discoveredGuard.polarity === 'NEGATIVE' ? 1 : 0)
      );
      const refinedTheoryBits = round2(baseTheoryBits + guardBits);
      const refinedMdlGainBits = round2(rawBits - refinedTheoryBits);
      const refinedFormal = formatConcreteLawFormal(premisePat, conclusionPat, guards);
      const refinedArabic = formatConcreteLawArabic(
        premisePat,
        conclusionPat,
        guards,
        p0.surfaceVerb,
        c0.surfaceVerb
      );

      acceptedConcreteLaws.push({
        id: `MLAW-C${concreteCounter}`,
        kind: 'CONCRETE_CAUSAL_LAW',
        premise: premisePat,
        guards,
        conclusion: conclusionPat,
        supportCount: m,
        counterexampleCount: 0,
        rawBits,
        theoryBits: refinedTheoryBits,
        mdlGainBits: refinedMdlGainBits,
        witnesses: group.map((g) => `${g.premise.rawClause} ⇒ ${g.conclusion.rawClause}`),
        formalNotation: refinedFormal,
        arabicNotation: refinedArabic,
        status: 'REFINED',
        refinedFromNaiveLaw: naiveFormal,
        resolvedCounterexample: counterexamples[0].witnessText,
      });
      continue;
    }

    // No observed guard separates witnesses from counterexamples yet:
    // 1. Strictly reject the naive law (zero false generalizations!)
    const mdlGainBits = round2(rawBits - baseTheoryBits);
    falsifiedLaws.push({
      id: `MLAW-C${concreteCounter}`,
      kind: 'CONCRETE_CAUSAL_LAW',
      premise: premisePat,
      conclusion: conclusionPat,
      supportCount: m,
      counterexampleCount: counterexamples.length,
      rawBits,
      theoryBits: baseTheoryBits,
      mdlGainBits,
      witnesses: group.map((g) => `${g.premise.rawClause} ⇒ ${g.conclusion.rawClause}`),
      formalNotation: naiveFormal,
      arabicNotation: naiveArabic,
      status: 'FALSIFIED',
      falsifiedBy: counterexamples[0].witnessText,
    });

    // 2. Abduce an explicit latent distinguishing predicate π_k(?v) when entities partition cleanly!
    const latent = abduceLatentConditionForFalsifiedLaw({
      latentIndex: latentCounter + 1,
      premise: premisePat,
      conclusion: conclusionPat,
      naiveFormal,
      naiveArabic,
      positivePairs: group,
      counterexamples,
    });
    if (latent) {
      latentCounter++;
      abducedLatentConditions.push(latent);
    }
  }

  // --------------------------------------------------------------------------
  // STEP B: Second-Order Root-Polymorphic Meta-Law Discovery (`∀?R. Φ_F1(?R) ⇒ Φ_F2(?R)`)
  // --------------------------------------------------------------------------
  const metaGroups = new Map<string, TransitionPair[]>();
  for (const pair of adjacentPairs) {
    if (pair.premise.slot === 'state_property' || pair.conclusion.slot === 'state_property') continue;
    // Only root-preserving morphological transformations (same root R across two distinct Wazns)
    if (pair.premise.root !== pair.conclusion.root) continue;
    if (pair.premise.waznKey === pair.conclusion.waznKey) continue;
    const key = `${pair.premise.waznKey}::${pair.conclusion.waznKey}::${pair.premise.args.length}::${pair.conclusion.args.length}`;
    const list = metaGroups.get(key) ?? [];
    list.push(pair);
    metaGroups.set(key, list);
  }

  let metaCounter = 0;
  for (const group of metaGroups.values()) {
    const distinctRoots = Array.from(new Set(group.map((g) => g.premise.root)));
    // Must witness >= 2 DISTINCT Arabic roots to generalize across all roots `?R`!
    if (distinctRoots.length < 2) continue;

    const binding = computeArgBindings(group, allEntities.size);
    if (!binding || binding.boundVarCount === 0) continue;

    const p0 = group[0].premise;
    const c0 = group[0].conclusion;
    const premisePat: MorphoFunctorPattern = {
      root: '?R',
      form: p0.form,
      slot: p0.slot,
      waznKey: p0.waznKey,
      args: binding.premiseArgs,
    };
    const conclusionPat: MorphoFunctorPattern = {
      root: '?R',
      form: c0.form,
      slot: c0.slot,
      waznKey: c0.waznKey,
      args: binding.conclusionArgs,
    };

    const formal = formatMetaLawFormal(premisePat, conclusionPat);
    const arabic = formatMetaLawArabic(premisePat, conclusionPat);

    const m = group.length;
    const rawBits = round2(m * (rootBits + waznBits + c0.args.length * entityBits));
    const theoryBits = round2(2 * waznBits + binding.boundVarCount * 1.5);
    const mdlGainBits = round2(rawBits - theoryBits);

    const counterexample = findCounterexampleForMetaLaw(premisePat, conclusionPat, allEpisodes);
    metaCounter++;
    const metaLaw: InducedRootMetaLaw = {
      id: `MLAW-META-${metaCounter}`,
      kind: 'ROOT_POLYMORPHIC_META_LAW',
      premise: premisePat,
      conclusion: conclusionPat,
      distinctRoots,
      supportCount: m,
      counterexampleCount: counterexample ? 1 : 0,
      rawBits,
      theoryBits,
      mdlGainBits,
      witnesses: group.map(
        (g) => `[${g.premise.root}] ${g.premise.rawClause} ⇒ ${g.conclusion.rawClause}`
      ),
      formalNotation: formal,
      arabicNotation: arabic,
      status: counterexample ? 'FALSIFIED' : 'ACCEPTED',
      falsifiedBy: counterexample ?? undefined,
    };

    if (counterexample) {
      falsifiedLaws.push(metaLaw);
    } else {
      acceptedMetaLaws.push(metaLaw);
    }
  }

  const totalMdlGainBits = round2(
    acceptedConcreteLaws.reduce((acc, l) => acc + Math.max(0, l.mdlGainBits), 0) +
      acceptedMetaLaws.reduce((acc, l) => acc + Math.max(0, l.mdlGainBits), 0)
  );

  const entityPropertiesRecord: Record<string, readonly MorphoAlgebraAtom[]> = {};
  for (const [ek, list] of globalPropsMap.entries()) {
    entityPropertiesRecord[ek] = list;
  }

  const nextState: InducedMorphoTheoryState = {
    episodes: allEpisodes,
    entityProperties: entityPropertiesRecord,
    concreteLaws: acceptedConcreteLaws,
    rootMetaLaws: acceptedMetaLaws,
    falsifiedLaws,
    latentHypotheses: abducedLatentConditions,
    totalObservedAtoms,
    totalMdlGainBits,
  };

  const newlyAcceptedConcreteLaws = acceptedConcreteLaws.filter(
    (l) => !priorConcreteIds.has(l.formalNotation)
  );
  const newlyRefinedLaws = acceptedConcreteLaws.filter(
    (l) => l.status === 'REFINED' && !priorRefinedIds.has(l.formalNotation)
  );
  const newlyAcceptedMetaLaws = acceptedMetaLaws.filter(
    (l) => !priorMetaIds.has(l.formalNotation)
  );
  const newlyFalsifiedLaws = falsifiedLaws.filter(
    (l) => !priorFalsifiedIds.has(l.formalNotation)
  );

  const compiledIRRules = acceptedConcreteLaws.map(compileConcreteLawToIRRule);

  return {
    state: nextState,
    newlyParsedEpisodes,
    newlyAcceptedConcreteLaws,
    newlyRefinedLaws,
    newlyAcceptedMetaLaws,
    newlyFalsifiedLaws,
    abducedLatentConditions,
    compiledIRRules,
    totalMdlGainBits,
  };
}

export interface GuardBlockedDetail {
  readonly lawId: string;
  readonly lawFormal: string;
  readonly guardFormal: string;
  readonly guardArabic: string;
  readonly blockedConclusionArabic: string;
  readonly blockedConclusionFormal: string;
}

export type ForwardLawEvalResult =
  | { readonly outcome: 'FIRED'; readonly atom: MorphoAlgebraAtom }
  | { readonly outcome: 'BLOCKED_BY_GUARD'; readonly blocked: GuardBlockedDetail }
  | { readonly outcome: 'NO_MATCH' };

/**
 * Evaluates a Root-Polymorphic Meta-Law or Concrete/Refined Law on a ground `MorphoAlgebraAtom`
 * against optional contextual property atoms. Reports `BLOCKED_BY_GUARD` when the premise matches
 * a refined conjunctive law but one of its contextual guards is unsatisfied!
 */
export function evaluateLawForwardDetailed(
  law: InducedConcreteLaw | InducedRootMetaLaw,
  atom: MorphoAlgebraAtom,
  stepId: string,
  contextAtoms?: readonly MorphoAlgebraAtom[]
): ForwardLawEvalResult {
  if (law.status === 'FALSIFIED' || atom.polarity !== 'POSITIVE') {
    return { outcome: 'NO_MATCH' };
  }
  if (atom.form !== law.premise.form || atom.slot !== law.premise.slot) {
    return { outcome: 'NO_MATCH' };
  }
  if (atom.args.length !== law.premise.args.length) {
    return { outcome: 'NO_MATCH' };
  }
  if (law.premise.root !== '?R' && atom.root !== law.premise.root) {
    return { outcome: 'NO_MATCH' };
  }

  const envDisplay = new Map<string, string>();
  const envKey = new Map<string, string>();

  for (let i = 0; i < law.premise.args.length; i++) {
    const pat = law.premise.args[i];
    if (pat.kind === 'VAR') {
      const prev = envKey.get(pat.name);
      if (prev && prev !== atom.argKeys[i]) return { outcome: 'NO_MATCH' };
      envKey.set(pat.name, atom.argKeys[i]);
      envDisplay.set(pat.name, atom.args[i]);
    } else if (pat.key !== atom.argKeys[i]) {
      return { outcome: 'NO_MATCH' };
    }
  }

  const targetRoot = law.conclusion.root === '?R' ? atom.root : law.conclusion.root;
  const outArgs: string[] = [];
  const outArgKeys: string[] = [];

  for (const pat of law.conclusion.args) {
    if (pat.kind === 'VAR') {
      const disp = envDisplay.get(pat.name);
      const key = envKey.get(pat.name);
      if (!disp || !key) return { outcome: 'NO_MATCH' };
      outArgs.push(disp);
      outArgKeys.push(key);
    } else {
      outArgs.push(pat.display);
      outArgKeys.push(pat.key);
    }
  }

  const subjectGender = outArgs.length > 0 ? inferArabicEntityGender(outArgs[0]) : 'M';
  const synthWord = synthesizeTheoryPatternWord(
    { ...law.conclusion, root: targetRoot },
    subjectGender
  );
  const clauseText = law.conclusion.slot.startsWith('verb_')
    ? `${synthWord} ${outArgs.join(' ')}`
    : `${outArgs[0] ?? ''} ${synthWord}`;
  const conclusionFormalTag = law.conclusion.slot === 'state_property' ? 'STATE' : law.conclusion.form;
  const conclusionFormal = `Φ_${conclusionFormalTag}(${targetRoot})(${outArgs.join(', ')})`;

  // Check contextual guards for refined conjunctive laws!
  if (law.kind === 'CONCRETE_CAUSAL_LAW' && law.guards && law.guards.length > 0) {
    const ctx = contextAtoms ?? [];
    for (const guard of law.guards) {
      if (!isGuardSatisfiedInContext(guard, envKey, ctx)) {
        const argPat = guard.pattern.args[0];
        const entityDisp =
          argPat?.kind === 'VAR' ? (envDisplay.get(argPat.name) ?? argPat.name) : (argPat?.display ?? '');
        const gFormTag = guard.pattern.slot === 'state_property' ? 'STATE' : guard.pattern.form;
        const instGuardFormal = `${guard.polarity === 'NEGATIVE' ? '¬' : ''}Φ_${gFormTag}(${guard.pattern.root})(${entityDisp})`;
        const instGuardArabic = `${entityDisp} ${guard.polarity === 'NEGATIVE' ? 'ليس ' : ''}${guard.surfaceDisplay}`.trim();
        return {
          outcome: 'BLOCKED_BY_GUARD',
          blocked: {
            lawId: law.id,
            lawFormal: law.formalNotation,
            guardFormal: instGuardFormal,
            guardArabic: instGuardArabic,
            blockedConclusionArabic: clauseText.trim(),
            blockedConclusionFormal: conclusionFormal,
          },
        };
      }
    }
  }

  return {
    outcome: 'FIRED',
    atom: {
      id: stepId,
      root: targetRoot,
      form: law.conclusion.form,
      slot: law.conclusion.slot,
      operatorKey: makeTheoryOperatorKey(targetRoot, law.conclusion.form, law.conclusion.slot),
      waznKey: makeWaznKey(law.conclusion.form, law.conclusion.slot),
      surfaceVerb: synthWord,
      args: outArgs,
      argKeys: outArgKeys,
      polarity: 'POSITIVE',
      fstVerified: true,
      rawClause: clauseText.trim(),
    },
  };
}

/**
 * Instantiates a Root-Polymorphic Meta-Law or Concrete/Refined Law on a ground `MorphoAlgebraAtom`
 * and synthesizes the vocalized Classical Arabic conclusion clause live via `fstGenerate`!
 */
export function instantiateLawForward(
  law: InducedConcreteLaw | InducedRootMetaLaw,
  atom: MorphoAlgebraAtom,
  stepId: string,
  contextAtoms?: readonly MorphoAlgebraAtom[]
): MorphoAlgebraAtom | null {
  const res = evaluateLawForwardDetailed(law, atom, stepId, contextAtoms);
  return res.outcome === 'FIRED' ? res.atom : null;
}

/**
 * Formats a clean LTR-isolated mathematical summary of any induced law for chat/UI display.
 */
export function formatLawSummaryLine(law: InducedConcreteLaw | InducedRootMetaLaw): string {
  const tag =
    law.kind === 'ROOT_POLYMORPHIC_META_LAW'
      ? `Meta-Law [${law.distinctRoots.join(', ')}]`
      : law.status === 'REFINED'
        ? `Refined Conjunctive Law`
        : `Causal Law`;
  return `${tag} (Δ_MDL = ${law.mdlGainBits >= 0 ? '+' : ''}${law.mdlGainBits.toFixed(1)}b): ${wrapLtrIsolate(law.formalNotation)}`;
}

// Re-export helper for downstream modules
export { normalizeBareAlif, stripAllDiacriticsPure, splitWhitespaceTokens };
