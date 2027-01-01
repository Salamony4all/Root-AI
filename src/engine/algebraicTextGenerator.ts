import { AWZAN, formOfWazn, type VerbForm } from './awzanAlgebra';
import { fasahaOf, rhetoricVector } from './balagha';
import { resolveDiscourse } from './discourseGraph';
import { fstGenerate } from './fstMorphology';
import { EXTENDED_DICTIONARY_ROOTS } from './dictionary';
import { DEFAULT_LEXICON, type Gender, type LexiconCorpus } from './lexicon';
import { inferArabicEntityGender } from './morphologicalAlgebra';
import type { MorphSlot, VerbFormId } from './phonology';
import { isFormAllowedForRoot } from './rootMatrix';
import { compileSoilClaims, type SoilAtom, type SoilSolveResult } from './soilIr';
import { stripDiacritics } from './unzipper';

/**
 * ============================================================================
 * PURE ALGORITHMIC ARABIC ALGEBRAIC TEXT GENERATION & MULTILINGUAL REALIZER
 * ============================================================================
 *
 * Strictly fluent TEXT generation (no audio/voice/dictation).
 * Zero LLMs, zero hardcoded canned sentences:
 *
 *   1. Arabic Root × Wazn (الميزان الصرفي) acts as the universal algebraic
 *      meaning core (`fstGenerate` live vocalized synthesis + `AWZAN` Form I–X
 *      semantic operator calculus + `isFormAllowedForRoot` matrix constraints).
 *   2. Classical Arabic Nahw (النحو) inflects every generated clause for
 *      definiteness (sun/moon assimilation), gender agreement, and Nom/Acc/Gen
 *      case endings.
 *   3. Balagha (البلاغة) operators transform the EXACT same core equations
 *      across 5 rhetorical registers — Neutral (إخبار), Emphatic (توكيد),
 *      Restrictive (قصر), Causal (تعليل), and Participial/State (وصف حالي) —
 *      scored live by `fasahaOf` and `rhetoricVector`.
 *   4. Multilingual Surface Projection realizes the same Arabic algebraic
 *      core into fluent Arabic (فصحى مشكّلة), fluent English, or Bilingual
 *      parallel prose.
 */

export type BalaghaRegister = 'neutral' | 'emphatic' | 'restrictive' | 'causal' | 'participial';
export type SurfaceLanguage = 'ar' | 'en' | 'bilingual';

export interface AlgebraicClauseSpec {
  readonly id: string;
  readonly root: string;
  readonly form: VerbFormId;
  readonly relation:
    | 'ACTION'
    | 'CAUSATIVE'
    | 'RESULTANT'
    | 'MUTUAL'
    | 'REFLEXIVE'
    | 'IS_A'
    | 'PART_OF'
    | 'CONTAINS'
    | 'DEPENDS_ON'
    | 'COMPARATIVE'
    | 'PROPERTY'
    | 'ATTR_VALUE';
  readonly agentAr: string;
  readonly agentEn: string;
  readonly agentGender: Gender;
  readonly patientAr?: string;
  readonly patientEn?: string;
  readonly patientGender?: Gender;
  readonly locationAr?: string;
  readonly locationEn?: string;
  readonly polarity: 'POSITIVE' | 'NEGATIVE';
  readonly tense: 'past' | 'present';
  readonly verbConceptEn: string;
  readonly predicateRaw: string;
  readonly attr?: { name: string; value: number; unit: string };
}

export interface AlgebraicDerivationStep {
  readonly operator: string;
  readonly form: VerbFormId;
  readonly root: string;
  readonly surfaceAr: string;
  readonly roleEn: string;
  readonly phonologyRules: readonly string[];
}

export interface RealizedRegister {
  readonly register: BalaghaRegister;
  readonly labelEn: string;
  readonly labelAr: string;
  readonly arabicText: string;
  readonly englishText: string;
  readonly fasahaScore: number;
  readonly rhetoricMarkers: readonly string[];
}

export interface AlgebraicTextBundle {
  readonly mode: 'ROOT_EXPRESSION' | 'PROPOSITION_GRAPH' | 'SOIL_DISCOURSE';
  readonly defaultLanguage: SurfaceLanguage;
  readonly defaultRegister: BalaghaRegister;
  readonly primaryRoot: string;
  readonly registers: Record<BalaghaRegister, RealizedRegister>;
  readonly derivations: readonly AlgebraicDerivationStep[];
  readonly clauses: readonly AlgebraicClauseSpec[];
  readonly verified: false;
}

export interface ParsedAlgebraicTextRequest {
  readonly kind: 'ROOT_COMPOSE' | 'EXPLICIT_EQUATION' | 'PROPOSITION_COMPOSE';
  readonly root?: string;
  readonly form?: VerbFormId;
  readonly agent?: string;
  readonly patient?: string;
  readonly location?: string;
  readonly propositionsText?: string;
  readonly preferredLanguage: SurfaceLanguage;
  readonly preferredRegister: BalaghaRegister;
}

const SUN_LETTERS = new Set([
  'ت', 'ث', 'د', 'ذ', 'ر', 'ز', 'س', 'ش', 'ص', 'ض', 'ط', 'ظ', 'ل', 'ن',
]);

const REGISTER_META: Record<BalaghaRegister, { labelEn: string; labelAr: string }> = {
  neutral: { labelEn: 'Neutral', labelAr: 'إخبار مباشر' },
  emphatic: { labelEn: 'Emphatic', labelAr: 'توكيد' },
  restrictive: { labelEn: 'Restrictive', labelAr: 'قصر' },
  causal: { labelEn: 'Causal', labelAr: 'تعليل' },
  participial: { labelEn: 'Participial', labelAr: 'وصف حالي' },
};

const ARABIC_DIACRITICS_RE = /[\u064B-\u065F\u0670]/g;

function hasArabicScript(s: string): boolean {
  return /[\u0600-\u06FF]/.test(s);
}

function capitalize(s: string): string {
  const t = s.trim();
  if (!t) return '';
  return t[0].toUpperCase() + t.slice(1);
}

function cleanDisplayToken(raw: string): string {
  return raw.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Strips trailing case vowels/tanwīn from a vocalized Arabic noun so Nahw
 * case-ending algebra can assign Nom (`ـُ`/`ـٌ`), Acc (`ـَ`/`ـً`), or Gen (`ـِ`/`ـٍ`) cleanly.
 */
function stripFinalCaseDiacritics(word: string): string {
  return word.replace(/[\u064B-\u0650\u0652]+$/, '');
}

/**
 * Classical Arabic definite article (`ال`) with sun-letter assimilation (`الشَّمس`)
 * vs moon-letter sukūn (`الْكَاتِب`).
 */
export function attachArabicDefiniteArticle(noun: string): string {
  const trimmed = noun.trim();
  if (!trimmed || !hasArabicScript(trimmed)) return trimmed;
  const bare = stripDiacritics(trimmed);
  if (bare.startsWith('ال') && bare.length > 3) return trimmed;
  const firstLetter = bare[0] ?? '';
  if (SUN_LETTERS.has(firstLetter)) {
    // Insert shadda on the first sun letter if not already present
    const idx = trimmed.indexOf(firstLetter);
    if (idx >= 0) {
      const nextChar = trimmed[idx + 1] ?? '';
      const withShadda =
        nextChar === '\u0651'
          ? trimmed
          : `${trimmed.slice(0, idx + 1)}\u0651${trimmed.slice(idx + 1)}`;
      return `ال${withShadda}`.normalize('NFC');
    }
    return `ال${trimmed}`.normalize('NFC');
  }
  return `الْ${trimmed}`.normalize('NFC');
}

/**
 * Nahw case-inflection algebra for Arabic nouns (Nom / Acc / Gen, definite vs indefinite).
 */
export function inflectArabicNoun(
  rawWord: string,
  gramCase: 'Nom' | 'Acc' | 'Gen',
  definite: boolean
): string {
  const trimmed = rawWord.trim();
  if (!trimmed || !hasArabicScript(trimmed)) return trimmed;

  // Multi-word Arabic noun phrase: inflect head noun only
  if (trimmed.includes(' ')) {
    const parts = trimmed.split(/\s+/);
    parts[0] = inflectArabicNoun(parts[0], gramCase, definite);
    return parts.join(' ');
  }

  const withDef = definite ? attachArabicDefiniteArticle(trimmed) : trimmed;
  const stem = stripFinalCaseDiacritics(withDef);
  const bare = stripDiacritics(stem);

  // Invariant final vowels (alif maqṣūra / long alif, e.g., مُوسَى, دُنْيَا)
  if (bare.endsWith('ى') || bare.endsWith('ا')) return stem;

  const isDef = bare.startsWith('ال') && bare.length > 3;
  if (gramCase === 'Nom') return `${stem}${isDef ? '\u064F' : '\u064C'}`.normalize('NFC');
  if (gramCase === 'Gen') return `${stem}${isDef ? '\u0650' : '\u064D'}`.normalize('NFC');
  // Accusative: definite or ta-marbuta / hamza-after-alif take fatha/tanwin without extra alif
  if (isDef) return `${stem}\u064E`.normalize('NFC');
  if (bare.endsWith('ة') || bare.endsWith('ء')) return `${stem}\u064B`.normalize('NFC');
  return `${stem}\u064Bا`.normalize('NFC');
}

/** Safe wrapper around Mīzān's live Bidirectional FST (`fstGenerate`). */
function safeFstGenerate(
  root: string,
  form: VerbFormId,
  slot: MorphSlot,
  options?: {
    gender?: Gender;
    definite?: boolean;
    case?: 'Nom' | 'Acc' | 'Gen' | 'None';
    pattern?: string;
    corpus?: LexiconCorpus;
  }
): { surface: string; phonologyRules: string[]; pattern: string } | null {
  try {
    const isVerb = slot.startsWith('past_') || slot.startsWith('present_') || slot.startsWith('imperative_');
    const res = fstGenerate({
      root,
      form,
      slot,
      pattern: options?.pattern,
      corpus: options?.corpus,
      features: {
        pos: isVerb ? 'V' : 'N',
        gender: options?.gender ?? 'M',
        number: 'SG',
        case: options?.case ?? (isVerb ? 'None' : 'Nom'),
        definite: options?.definite ?? false,
      },
    });
    return {
      surface: res.surface,
      phonologyRules: res.phonologyRules.map((r) => r.ruleId),
      pattern: res.pattern,
    };
  } catch {
    return null;
  }
}

/** Inflect an English base verb purely by morphological rules (zero sentence templates). */
function inflectEnglishVerb(baseVerb: string, mode: 'base' | 'present3sg' | 'past' | 'participle' | 'gerund'): string {
  const clean = baseVerb.toLowerCase().trim().split(/[\/,;]/)[0].trim().replace(/^to\s+/, '');
  const firstWord = clean.split(/\s+/)[0] || 'act';
  const rest = clean.includes(' ') ? ` ${clean.split(/\s+/).slice(1).join(' ')}` : '';

  const IRREGULAR: Record<string, { past: string; part: string }> = {
    write: { past: 'wrote', part: 'written' },
    read: { past: 'read', part: 'read' },
    know: { past: 'knew', part: 'known' },
    teach: { past: 'taught', part: 'taught' },
    learn: { past: 'learned', part: 'learned' },
    make: { past: 'made', part: 'made' },
    build: { past: 'built', part: 'built' },
    break: { past: 'broke', part: 'broken' },
    speak: { past: 'spoke', part: 'spoken' },
    say: { past: 'said', part: 'said' },
    strike: { past: 'struck', part: 'struck' },
    give: { past: 'gave', part: 'given' },
    take: { past: 'took', part: 'taken' },
    lead: { past: 'led', part: 'led' },
    hold: { past: 'held', part: 'held' },
    send: { past: 'sent', part: 'sent' },
    find: { past: 'found', part: 'found' },
    see: { past: 'saw', part: 'seen' },
    come: { past: 'came', part: 'come' },
    go: { past: 'went', part: 'gone' },
    be: { past: 'was', part: 'been' },
    have: { past: 'had', part: 'had' },
    do: { past: 'did', part: 'done' },
    rise: { past: 'rose', part: 'risen' },
    fall: { past: 'fell', part: 'fallen' },
    freeze: { past: 'froze', part: 'frozen' },
    grow: { past: 'grew', part: 'grown' },
    draw: { past: 'drew', part: 'drawn' },
    drive: { past: 'drove', part: 'driven' },
    keep: { past: 'kept', part: 'kept' },
    begin: { past: 'began', part: 'begun' },
    run: { past: 'ran', part: 'run' },
    set: { past: 'set', part: 'set' },
    split: { past: 'split', part: 'split' },
    cut: { past: 'cut', part: 'cut' },
    put: { past: 'put', part: 'put' },
  };

  if (mode === 'base') return `${firstWord}${rest}`;

  if (mode === 'present3sg') {
    if (firstWord === 'be') return `is${rest}`;
    if (firstWord === 'have') return `has${rest}`;
    if (firstWord === 'do') return `does${rest}`;
    if (/(?:s|sh|ch|x|z|o)$/.test(firstWord)) return `${firstWord}es${rest}`;
    if (/[^aeiou]y$/.test(firstWord)) return `${firstWord.slice(0, -1)}ies${rest}`;
    return `${firstWord}s${rest}`;
  }

  if (mode === 'gerund') {
    if (firstWord.endsWith('ie')) return `${firstWord.slice(0, -2)}ying${rest}`;
    if (firstWord.endsWith('e') && !firstWord.endsWith('ee')) return `${firstWord.slice(0, -1)}ing${rest}`;
    return `${firstWord}ing${rest}`;
  }

  const irr = IRREGULAR[firstWord];
  if (irr) {
    return `${mode === 'past' ? irr.past : irr.part}${rest}`;
  }
  if (firstWord.endsWith('e')) return `${firstWord}d${rest}`;
  if (/[^aeiou]y$/.test(firstWord)) return `${firstWord.slice(0, -1)}ied${rest}`;
  return `${firstWord}ed${rest}`;
}

/** Derive an English agent noun from a verb concept (`write` -> `the writer`, `study` -> `the studier`). */
function deriveEnglishAgent(verbBase: string): string {
  const w = verbBase.toLowerCase().trim().split(/[\/,;\s]/)[0] || 'actor';
  if (w.endsWith('e')) return `the ${w}r`;
  if (/[^aeiou]y$/.test(w)) return `the ${w.slice(0, -1)}ier`;
  return `the ${w}er`;
}

/** Pure morphological English number detector for subject-verb agreement (singular vs plural). */
function isEnglishPluralSubject(np: string): boolean {
  const trimmed = np.trim().toLowerCase();
  if (!trimmed || hasArabicScript(trimmed)) return false;
  if (/\band\b/.test(trimmed)) return true;
  // Take head noun (before any preposition like "of", "in", "on", "with")
  const headPhrase = trimmed.split(/\b(?:of|in|on|at|with|from|to|for|by)\b/)[0].trim();
  const words = headPhrase.split(/\s+/).filter(Boolean);
  const head = words[words.length - 1] ?? '';
  if (!head || head.length < 3) return false;
  if (/(?:ss|us|is|ics|ness|ous|ias|gas|series|species|news|lens|basis|axis|analysis|crisis)$/.test(head)) {
    return false;
  }
  return head.endsWith('s') || /^(?:men|women|children|people|data|criteria|phenomena|bacteria|mice|feet|teeth)$/.test(head);
}

/** Resolve the core English concept of a triliteral Arabic root from `LexiconCorpus` (purely structural fallback if unseen). */
function resolveRootEnglishConcept(root: string, corpus: LexiconCorpus): string {
  // Seed corpus first, then the extended dictionary roots (ن-ظ-م lives
  // there: 'system / organize' — blind gloss fell back to 'enact').
  const entry = corpus.roots.find((r) => r.root === root)
    ?? EXTENDED_DICTIONARY_ROOTS.find((r) => r.root === root);
  if (entry?.core_meaning) {
    const segments = entry.core_meaning.split(/[\/,;]/).map((x) => x.trim())
      .filter((x) => x && !hasArabicScript(x));
    if (segments.length) {
      // The concept slot is a verb: prefer a verb-shaped segment
      // (organize) over a leading noun segment (system).
      const verbLike = segments.find((x) => /(?:ize|ise|ify|ate)$/i.test(x));
      return verbLike && !/(?:ize|ise|ify|ate)$/i.test(segments[0]) ? verbLike : segments[0];
    }
  }
  return `enact [${root}]`;
}

/** Format an Arabic root-based syntactic predicate for a SoilAtom relation. */
function arabicRelationVerb(
  clause: AlgebraicClauseSpec,
  corpus: LexiconCorpus
): { activePast: string; activePresent: string; negativePresent: string; passivePart: string; rootUsed: string; formUsed: VerbFormId; rules: string[] } {
  const g = clause.agentGender;
  const pastSlot: MorphSlot = g === 'F' ? 'past_active_3fs' : 'past_active_3ms';
  const presSlot: MorphSlot = g === 'F' ? 'present_active_3fs' : 'present_active_3ms';
  const jussSlot: MorphSlot = g === 'F' ? 'present_active_jussive_3fs' : 'present_active_jussive_3ms';

  // Map relation kinds to genuine Classical Arabic roots & forms
  const pickRootForm = (): { r: string; f: VerbFormId; usePassiveVoice?: boolean } => {
    if (clause.relation === 'CAUSATIVE') {
      if (clause.root && hasArabicScript(clause.root) && clause.root !== 'س-ب-ب') {
        const allowIV = isFormAllowedForRoot(clause.root, 'IV');
        return { r: clause.root, f: allowIV ? 'IV' : 'II' };
      }
      return { r: 'س-ب-ب', f: 'II' };
    }
    if (clause.relation === 'RESULTANT') {
      const r = hasArabicScript(clause.root) ? clause.root : 'ن-ت-ج';
      if (isFormAllowedForRoot(r, 'VII')) return { r, f: 'VII' };
      if (isFormAllowedForRoot(r, 'V')) return { r, f: 'V' };
      // Classical Arabic passive voice (المبني للمجهول: كُتِبَ / يُكْتَبُ) is the exact resultant operator
      return { r, f: 'I', usePassiveVoice: true };
    }
    if (clause.relation === 'MUTUAL') {
      const r = hasArabicScript(clause.root) ? clause.root : 'ف-ع-ل';
      return { r, f: isFormAllowedForRoot(r, 'VI') ? 'VI' : 'III' };
    }
    if (clause.relation === 'REFLEXIVE') {
      const r = hasArabicScript(clause.root) ? clause.root : 'ف-ع-ل';
      return { r, f: isFormAllowedForRoot(r, 'V') ? 'V' : 'VIII' };
    }
    if (clause.relation === 'CONTAINS') return { r: 'ش-م-ل', f: 'I' };
    if (clause.relation === 'DEPENDS_ON') return { r: 'ع-م-د', f: 'VIII' };
    if (hasArabicScript(clause.root) && /^[\u0621-\u064A]-[\u0621-\u064A]-[\u0621-\u064A]$/.test(clause.root)) {
      return { r: clause.root, f: clause.form };
    }
    return { r: 'ف-ع-ل', f: clause.form };
  };

  const { r, f, usePassiveVoice } = pickRootForm();
  const actualPastSlot: MorphSlot = usePassiveVoice
    ? (g === 'F' ? 'past_passive_3fs' : 'past_passive_3ms')
    : pastSlot;
  const actualPresSlot: MorphSlot = usePassiveVoice
    ? (g === 'F' ? 'present_passive_3fs' : 'present_passive_3ms')
    : presSlot;
  const past = safeFstGenerate(r, f, actualPastSlot, { gender: g, corpus });
  const pres = safeFstGenerate(r, f, actualPresSlot, { gender: g, corpus });
  const juss = safeFstGenerate(r, f, jussSlot, { gender: g, corpus });
  const pp = safeFstGenerate(r, f, 'passive_participle', {
    gender: clause.patientGender ?? 'M',
    definite: false,
    case: 'Nom',
    corpus,
  });

  return {
    activePast: past?.surface ?? 'فَعَلَ',
    activePresent: pres?.surface ?? 'يَفْعَلُ',
    negativePresent: juss ? `لَمْ ${juss.surface}` : `لَا ${pres?.surface ?? 'يَفْعَلُ'}`,
    passivePart: pp?.surface ?? 'مَفْعُولٌ',
    rootUsed: r,
    formUsed: f,
    rules: [...new Set([...(past?.phonologyRules ?? []), ...(pres?.phonologyRules ?? [])])],
  };
}

/**
 * Realize a single `AlgebraicClauseSpec` in Arabic & English under any of the 5
 * Classical Arabic Balagha registers (`neutral` | `emphatic` | `restrictive` | `causal` | `participial`).
 */
function realizeSingleClause(
  clause: AlgebraicClauseSpec,
  register: BalaghaRegister,
  corpus: LexiconCorpus,
  omitRepeatedSubject = false
): { ar: string; en: string; markers: string[] } {
  const markers: string[] = [];
  const subjNomAr = inflectArabicNoun(clause.agentAr, 'Nom', hasArabicScript(clause.agentAr));
  const subjAccAr = inflectArabicNoun(clause.agentAr, 'Acc', hasArabicScript(clause.agentAr));
  const objAccAr = clause.patientAr
    ? inflectArabicNoun(clause.patientAr, 'Acc', hasArabicScript(clause.patientAr))
    : '';
  const objNomAr = clause.patientAr
    ? inflectArabicNoun(clause.patientAr, 'Nom', hasArabicScript(clause.patientAr))
    : '';
  const locGenAr = clause.locationAr
    ? `فِي ${inflectArabicNoun(clause.locationAr, 'Gen', hasArabicScript(clause.locationAr))}`
    : '';
  const locEn = clause.locationEn ? ` in ${clause.locationEn}` : '';
  const isNeg = clause.polarity === 'NEGATIVE';

  // --- Copula / Taxonomic / Part-whole / Comparative / Numeric Attribute clauses ---
  if (clause.relation === 'IS_A') {
    const predNomAr = inflectArabicNoun(clause.patientAr ?? '', 'Nom', false);
    const predAccAr = inflectArabicNoun(clause.patientAr ?? '', 'Acc', false);
    const copulaNegAr = clause.agentGender === 'F' ? 'لَيْسَتْ' : 'لَيْسَ';
    const arNeutral = isNeg
      ? `${subjNomAr} ${copulaNegAr} ${predAccAr}`
      : `${subjNomAr} ${predNomAr}`;
    const enNeutral = `${clause.agentEn} is ${isNeg ? 'not ' : ''}${clause.patientEn ?? ''}`;

    if (register === 'emphatic') {
      markers.push('توكيد (إِنَّ)');
      return {
        ar: isNeg
          ? `إِنَّ ${subjAccAr} ${copulaNegAr} ${predAccAr}`
          : `إِنَّ ${subjAccAr} لَ${predNomAr}`,
        en: `indeed, ${enNeutral}`,
        markers,
      };
    }
    if (register === 'restrictive') {
      markers.push('قصر (إِنَّمَا)');
      return {
        ar: isNeg ? `مَا ${subjNomAr} بِ${inflectArabicNoun(clause.patientAr ?? '', 'Gen', false)}` : `إِنَّمَا ${subjNomAr} ${predNomAr}`,
        en: isNeg ? `${clause.agentEn} is by no means ${clause.patientEn}` : `strictly speaking, ${clause.agentEn} is ${clause.patientEn}`,
        markers,
      };
    }
    if (register === 'participial') {
      markers.push('وصف تصنيفي');
      const roleWord = clause.agentGender === 'F' ? 'مُصَنَّفَةٌ ضِمْنَ' : 'مُصَنَّفٌ ضِمْنَ';
      return {
        ar: isNeg
          ? `${subjNomAr} غَيْرُ ${roleWord} ${inflectArabicNoun(clause.patientAr ?? '', 'Gen', true)}`
          : `${subjNomAr} ${roleWord} ${inflectArabicNoun(clause.patientAr ?? '', 'Gen', true)}`,
        en: `${clause.agentEn} stands classified as ${isNeg ? 'not ' : ''}${clause.patientEn}`,
        markers,
      };
    }
    return { ar: arNeutral, en: enNeutral, markers };
  }

  if (clause.relation === 'PART_OF') {
    const wholeGenAr = inflectArabicNoun(clause.patientAr ?? '', 'Gen', true);
    const arNeutral = isNeg
      ? `${clause.agentGender === 'F' ? 'لَيْسَتْ' : 'لَيْسَ'} ${subjNomAr} جُزْءًا مِنْ ${wholeGenAr}`
      : `${subjNomAr} جُزْءٌ مِنْ ${wholeGenAr}`;
    const enNeutral = `${clause.agentEn} is ${isNeg ? 'not ' : ''}a part of ${clause.patientEn ?? ''}`;
    if (register === 'emphatic') {
      markers.push('توكيد (إِنَّ)');
      return { ar: `إِنَّ ${subjAccAr} ${isNeg ? 'لَيْسَ جُزْءًا' : 'لَجُزْءٌ'} مِنْ ${wholeGenAr}`, en: `indeed, ${enNeutral}`, markers };
    }
    if (register === 'restrictive') {
      markers.push('قصر (إِنَّمَا)');
      return { ar: `إِنَّمَا ${subjNomAr} جُزْءٌ مِنْ ${wholeGenAr}`, en: `${clause.agentEn} belongs specifically as a part of ${clause.patientEn}`, markers };
    }
    return { ar: arNeutral, en: enNeutral, markers };
  }

  if (clause.relation === 'COMPARATIVE') {
    const isLess = clause.predicateRaw.startsWith('less_');
    const attrName = clause.predicateRaw.replace(/^(?:less|more)_/, '').replace(/_than$/, '').replace(/_/g, ' ');
    const compAr = isLess ? 'أَقَلُّ' : 'أَكْثَرُ';
    const otherGenAr = inflectArabicNoun(clause.patientAr ?? '', 'Gen', true);
    const arNeutral = `${subjNomAr} ${compAr} ${attrName} مِنْ ${otherGenAr}`;
    const enNeutral = `${clause.agentEn} has ${isLess ? 'less' : 'greater'} ${attrName} than ${clause.patientEn ?? ''}`;
    if (register === 'emphatic') {
      markers.push('توكيد (إِنَّ)');
      return { ar: `إِنَّ ${subjAccAr} لَ${compAr} ${attrName} مِنْ ${otherGenAr}`, en: `notably, ${enNeutral}`, markers };
    }
    if (register === 'restrictive') {
      markers.push('قصر (إِنَّمَا)');
      return { ar: `إِنَّمَا ${subjNomAr} ${compAr} ${attrName} مِنْ ${otherGenAr}`, en: `it is specifically ${clause.agentEn} that has ${isLess ? 'less' : 'greater'} ${attrName} than ${clause.patientEn}`, markers };
    }
    return { ar: arNeutral, en: enNeutral, markers };
  }

  if (clause.relation === 'ATTR_VALUE' && clause.attr) {
    const { name, value, unit } = clause.attr;
    const valStr = `${value}${unit ? ` ${unit}` : ''}`;
    const arNeutral = `تَبْلُغُ قِيمَةُ ${name} لِـ${subjNomAr} نَحْوَ ${valStr}`;
    const enNeutral = `the ${name.replace(/_/g, ' ')} of ${clause.agentEn} is ${valStr}`;
    if (register === 'emphatic') {
      markers.push('توكيد (إِنَّ)');
      return { ar: `إِنَّ قِيمَةَ ${name} لِـ${subjNomAr} تَبْلُغُ ${valStr}`, en: `precisely, ${enNeutral}`, markers };
    }
    return { ar: arNeutral, en: enNeutral, markers };
  }

  if (clause.relation === 'PROPERTY') {
    const propText = cleanDisplayToken(clause.predicateRaw);
    const negAr = clause.agentGender === 'F' ? 'لَيْسَتْ' : 'لَيْسَ';
    const arNeutral = isNeg ? `${subjNomAr} ${negAr} ${propText}` : `${subjNomAr} ${propText}`;
    const enNeutral = `${clause.agentEn} is ${isNeg ? 'not ' : ''}${propText}`;
    if (register === 'emphatic') {
      markers.push('توكيد (إِنَّ)');
      return { ar: `إِنَّ ${subjAccAr} ${isNeg ? `${negAr} ${propText}` : propText}`, en: `indeed, ${enNeutral}`, markers };
    }
    return { ar: arNeutral, en: enNeutral, markers };
  }

  // --- Verbal & Derived Awzan Clauses (Forms I–X via live FST) ---
  const v = arabicRelationVerb(clause, corpus);
  const verbAr = isNeg
    ? v.negativePresent
    : clause.tense === 'past'
      ? v.activePast
      : v.activePresent;

  const isDepends = clause.relation === 'DEPENDS_ON';
  const arObjPhrase = objAccAr
    ? isDepends
      ? `عَلَى ${inflectArabicNoun(clause.patientAr ?? '', 'Gen', true)}`
      : objAccAr
    : '';
  const tailAr = [arObjPhrase, locGenAr].filter(Boolean).join(' ');

  // Build English verb phrase purely compositionally from the root concept, Wazn role & subject number
  const buildEnglishClause = (reg: BalaghaRegister): string => {
    const base = clause.verbConceptEn || 'act';
    const plural = isEnglishPluralSubject(clause.agentEn);
    const auxDo = plural ? 'do' : 'does';
    const copulaBe = plural ? 'are' : 'is';
    const presMode = plural ? 'base' : 'present3sg';

    if (clause.relation === 'CAUSATIVE') {
      const enVerb = isNeg
        ? `${auxDo} not cause`
        : clause.tense === 'past'
          ? 'caused'
          : plural
            ? 'cause'
            : 'causes';
      const target = clause.patientEn
        ? clause.predicateRaw === 'causes'
          ? clause.patientEn
          : `${clause.patientEn} to ${inflectEnglishVerb(base, 'base')}`
        : `the effect`;
      if (reg === 'emphatic') return `indeed, ${clause.agentEn} ${enVerb} ${target}${locEn}`;
      if (reg === 'restrictive') return `it is specifically ${clause.agentEn} that ${enVerb} ${target}${locEn}`;
      if (reg === 'participial') return `${clause.patientEn ?? 'the target'} is brought about by ${clause.agentEn}${locEn}`;
      return `${clause.agentEn} ${enVerb} ${target}${locEn}`;
    }

    if (clause.relation === 'RESULTANT') {
      const part = inflectEnglishVerb(base, 'participle');
      const enBase = isNeg
        ? `${clause.agentEn} did not become ${part}${locEn}`
        : `${clause.agentEn} ${plural ? 'become' : 'becomes'} ${part}${locEn}`;
      if (reg === 'emphatic') return `indeed, ${enBase}`;
      if (reg === 'restrictive') return `only ${enBase}`;
      if (reg === 'participial') return `${clause.agentEn} ${plural ? 'stand' : 'stands'} ${part}${locEn}`;
      return enBase;
    }

    if (clause.relation === 'MUTUAL') {
      const pres = inflectEnglishVerb(base, clause.tense === 'past' ? 'past' : presMode);
      const core = `${clause.agentEn} mutually ${pres} with ${clause.patientEn ?? 'its counterpart'}${locEn}`;
      if (reg === 'emphatic') return `indeed, ${core}`;
      if (reg === 'restrictive') return `it is mutually between ${clause.agentEn} and ${clause.patientEn ?? 'its counterpart'} that this occurs`;
      return core;
    }

    if (clause.relation === 'CONTAINS') {
      const core = `${clause.agentEn} ${isNeg ? `${auxDo} not contain` : plural ? 'contain' : 'contains'} ${clause.patientEn ?? ''}`;
      if (reg === 'emphatic') return `indeed, ${core}`;
      if (reg === 'restrictive') return `specifically, ${core}`;
      return core;
    }

    if (clause.relation === 'DEPENDS_ON') {
      const core = `${clause.agentEn} ${isNeg ? `${auxDo} not depend on` : plural ? 'depend on' : 'depends on'} ${clause.patientEn ?? ''}`;
      if (reg === 'emphatic') return `indeed, ${core}`;
      if (reg === 'restrictive') return `${clause.agentEn} ${plural ? 'depend' : 'depends'} specifically on ${clause.patientEn ?? ''}`;
      return core;
    }

    // Standard Form I/II/III/V/VIII/X Action
    const verbStr = isNeg
      ? `${clause.tense === 'past' ? 'did not' : `${auxDo} not`} ${inflectEnglishVerb(base, 'base')}`
      : inflectEnglishVerb(base, clause.tense === 'past' ? 'past' : presMode);
    const objStr = clause.patientEn ? ` ${clause.patientEn}` : '';
    const partStr = inflectEnglishVerb(base, 'participle');

    if (reg === 'emphatic') {
      return `indeed, ${clause.agentEn} ${verbStr}${objStr}${locEn}`;
    }
    if (reg === 'restrictive') {
      return clause.patientEn
        ? `it is specifically ${clause.patientEn} that ${clause.agentEn} ${verbStr}${locEn}`
        : `only ${clause.agentEn} ${verbStr}${locEn}`;
    }
    if (reg === 'participial') {
      if (clause.patientEn) {
        const patBe = isEnglishPluralSubject(clause.patientEn) ? 'are' : 'is';
        return `${clause.patientEn} ${patBe} ${isNeg ? 'not ' : ''}${partStr} by ${clause.agentEn}${locEn}`;
      }
      return `${clause.agentEn} ${copulaBe} actively ${inflectEnglishVerb(base, 'gerund')}${locEn}`;
    }
    return `${clause.agentEn} ${verbStr}${objStr}${locEn}`;
  };

  if (register === 'emphatic') {
    markers.push(clause.tense === 'past' ? 'توكيد (لَقَدْ)' : 'توكيد (إِنَّ)');
    const ar =
      clause.tense === 'past' && !isNeg
        ? `لَقَدْ ${verbAr}${omitRepeatedSubject ? '' : ` ${subjNomAr}`}${tailAr ? ` ${tailAr}` : ''}`
        : `إِنَّ ${subjAccAr} ${verbAr}${tailAr ? ` ${tailAr}` : ''}`;
    return { ar, en: buildEnglishClause('emphatic'), markers };
  }

  if (register === 'restrictive') {
    markers.push('قصر (إِنَّمَا / مَا ... إِلَّا)');
    const ar =
      !isNeg && arObjPhrase
        ? `إِنَّمَا ${verbAr}${omitRepeatedSubject ? '' : ` ${subjNomAr}`} ${arObjPhrase}${locGenAr ? ` ${locGenAr}` : ''}`
        : `مَا ${v.activePast} ${subjNomAr} إِلَّا ${arObjPhrase || subjNomAr}`;
    return { ar, en: buildEnglishClause('restrictive'), markers };
  }

  if (register === 'participial') {
    markers.push('وصف حالي (اسم فاعل / مفعول)');
    if (objNomAr && !isDepends) {
      const negAr = (clause.patientGender ?? 'M') === 'F' ? 'لَيْسَتْ' : 'لَيْسَ';
      const ar = isNeg
        ? `${objNomAr} ${negAr} ${inflectArabicNoun(v.passivePart, 'Acc', false)}`
        : `${objNomAr} ${inflectArabicNoun(v.passivePart, 'Nom', false)}${locGenAr ? ` ${locGenAr}` : ''}`;
      return { ar, en: buildEnglishClause('participial'), markers };
    }
    const ap = safeFstGenerate(v.rootUsed, v.formUsed, 'active_participle', {
      gender: clause.agentGender,
      definite: false,
      case: 'Nom',
      corpus,
    });
    const ar = `${subjNomAr} ${ap?.surface ?? verbAr}${locGenAr ? ` ${locGenAr}` : ''}`;
    return { ar, en: buildEnglishClause('participial'), markers };
  }

  // Neutral / Causal single clause (pro-drop subject in Arabic when identical to prior clause's subject)
  const ar = `${verbAr}${omitRepeatedSubject ? '' : ` ${subjNomAr}`}${tailAr ? ` ${tailAr}` : ''}`;
  return { ar, en: buildEnglishClause(register), markers };
}

/**
 * Composes an ordered array of `AlgebraicClauseSpec`s into cohesive, fluent
 * multi-sentence Arabic AND English prose across all 5 Balagha registers,
 * inserting valid Classical Arabic Nahw connectives (`وَمِنْ ثَمَّ`, `وَكَذَلِكَ`, `إِذْ`, `Because`, `Consequently`),
 * applying Arabic pro-drop anaphora on repeated subjects, and scoring every Arabic output with `fasahaOf` + `rhetoricVector`.
 */
export function composeAlgebraicDiscourse(
  clauses: readonly AlgebraicClauseSpec[],
  primaryRoot: string,
  derivations: readonly AlgebraicDerivationStep[],
  mode: AlgebraicTextBundle['mode'],
  defaultLanguage: SurfaceLanguage,
  defaultRegister: BalaghaRegister,
  corpus: LexiconCorpus = DEFAULT_LEXICON
): AlgebraicTextBundle {
  const registers = {} as Record<BalaghaRegister, RealizedRegister>;
  const allRegisters: BalaghaRegister[] = ['neutral', 'emphatic', 'restrictive', 'causal', 'participial'];

  for (const reg of allRegisters) {
    const arSentences: string[] = [];
    const enSentences: string[] = [];
    const markerSet = new Set<string>();

    for (let i = 0; i < clauses.length; i++) {
      const c = clauses[i];
      const prev = i > 0 ? clauses[i - 1] : null;
      const sameSubjectAsPrev = Boolean(
        prev &&
        c.agentAr === prev.agentAr &&
        reg !== 'participial' &&
        (c.relation === 'CAUSATIVE' || c.relation === 'ACTION')
      );
      const realized = realizeSingleClause(c, reg, corpus, sameSubjectAsPrev);
      for (const m of realized.markers) markerSet.add(m);
      if (sameSubjectAsPrev) markerSet.add('إضمار فاعل (إيجاز)');

      let arSent = realized.ar.trim();
      let enSent = realized.en.trim();

      if (i > 0) {
        if (reg === 'causal' || c.relation === 'RESULTANT') {
          markerSet.add('تعليل (فَـ / وَمِنْ ثَمَّ)');
          arSent = c.relation === 'RESULTANT' ? `وَمِنْ ثَمَّ ${arSent}` : `وَبِسَبَبِ ذَلِكَ ${arSent}`;
          enSent = c.relation === 'RESULTANT' ? `Consequently, ${enSent}` : `Because of this, ${enSent}`;
        } else if (c.relation === 'CAUSATIVE') {
          // Classical Arabic Nahw: `وَكَذَلِكَ` cleanly introduces both verbal and nominal clauses (unlike `كَمَا أَنَّ` which requires a noun)
          arSent = `وَكَذَلِكَ ${arSent}`;
          enSent = `Furthermore, ${enSent}`;
        } else if (i === clauses.length - 1 && clauses.length >= 3) {
          arSent = `وَفِي النِّهَايَةِ، ${arSent}`;
          enSent = `Ultimately, ${enSent}`;
        } else {
          arSent = `وَ${arSent}`;
          enSent = `Moreover, ${enSent}`;
        }
      } else if (reg === 'causal' && clauses.length >= 2) {
        markerSet.add('بناء سببي (إِذْ)');
        arSent = `إِذْ ${arSent}`;
        enSent = `Since ${enSent}`;
      }

      arSentences.push(`${arSent.replace(/[.،؛]+$/, '')}.`);
      enSentences.push(`${capitalize(enSent.replace(/[.!?]+$/, ''))}.`);
    }

    const arabicText = arSentences.join(' ');
    const englishText = enSentences.join(' ');
    const fasahaScore = Number(fasahaOf(arabicText).toFixed(2));
    const rv = rhetoricVector(arabicText);
    if (rv.tawkeed) markerSet.add('توكيد');
    if (rv.qasr) markerSet.add('قصر');
    if (rv.jinas) markerSet.add('جناس اشتقاقي');

    registers[reg] = {
      register: reg,
      labelEn: REGISTER_META[reg].labelEn,
      labelAr: REGISTER_META[reg].labelAr,
      arabicText,
      englishText,
      fasahaScore,
      rhetoricMarkers: [...markerSet],
    };
  }

  return {
    mode,
    defaultLanguage,
    defaultRegister,
    primaryRoot,
    registers,
    derivations,
    clauses,
    verified: false,
  };
}

/**
 * Pure Algebraic Root-to-Fluent-Prose Generator:
 * Given ANY triliteral Arabic root (e.g. `ك-ت-ب`, `ع-ل-م`, `ب-ن-ي`, `ق-و-ل`, `م-د-د`),
 * synthesizes vocalized semantic roles live via `fstGenerate` (Agent `فَاعِل`,
 * Patient `مَفْعُول`, Place `مَفْعَل`, Masdar, Form I Action, Form IV/II Causative,
 * Form VII/V Resultant, Form VI/X when permitted by `rootMatrix`) and composes a
 * coherent multi-sentence paragraph in BOTH vocalized Classical Arabic and English
 * across all 5 Balagha registers.
 */
export function composeFluentTextFromRoot(
  root: string,
  corpus: LexiconCorpus = DEFAULT_LEXICON,
  options?: {
    agentOverride?: string;
    patientOverride?: string;
    locationOverride?: string;
    preferredForm?: VerbFormId;
    preferredLanguage?: SurfaceLanguage;
    preferredRegister?: BalaghaRegister;
  }
): AlgebraicTextBundle {
  const derivations: AlgebraicDerivationStep[] = [];
  const conceptEn = resolveRootEnglishConcept(root, corpus);

  // 1. Synthesize nominal roles live from the root via Bidirectional FST
  const agentFst = safeFstGenerate(root, 'I', 'active_participle', { gender: 'M', definite: false, case: 'Nom', corpus });
  const patientFst = safeFstGenerate(root, 'I', 'passive_participle', { gender: 'M', definite: false, case: 'Nom', corpus });
  const placeFst = safeFstGenerate(root, 'I', 'noun_template', { pattern: 'مَفْعَل', gender: 'M', definite: false, case: 'Nom', corpus });
  const masdarFst = safeFstGenerate(root, 'I', 'masdar', { gender: 'M', definite: false, case: 'Nom', corpus });

  if (agentFst) {
    derivations.push({
      operator: 'اسم الفاعل (فَاعِل)',
      form: 'I',
      root,
      surfaceAr: agentFst.surface,
      roleEn: 'Active agent',
      phonologyRules: agentFst.phonologyRules,
    });
  }
  if (patientFst) {
    derivations.push({
      operator: 'اسم المفعول (مَفْعُول)',
      form: 'I',
      root,
      surfaceAr: patientFst.surface,
      roleEn: 'Affected patient',
      phonologyRules: patientFst.phonologyRules,
    });
  }
  if (placeFst) {
    derivations.push({
      operator: 'اسم المكان (مَفْعَل)',
      form: 'I',
      root,
      surfaceAr: placeFst.surface,
      roleEn: 'Location / domain',
      phonologyRules: placeFst.phonologyRules,
    });
  }
  if (masdarFst) {
    derivations.push({
      operator: 'المصدر (الحدث المجرد)',
      form: 'I',
      root,
      surfaceAr: masdarFst.surface,
      roleEn: 'Verbal noun',
      phonologyRules: masdarFst.phonologyRules,
    });
  }

  const agentAr = options?.agentOverride?.trim() || agentFst?.surface || 'الْفَاعِل';
  const patientAr = options?.patientOverride?.trim() || patientFst?.surface || masdarFst?.surface || 'الْمَفْعُول';
  const locationAr = options?.locationOverride?.trim() || placeFst?.surface;
  const agentGender = inferArabicEntityGender(agentAr);
  const patientGender = inferArabicEntityGender(patientAr);

  const agentEn = options?.agentOverride?.trim() && !hasArabicScript(options.agentOverride)
    ? options.agentOverride.trim()
    : deriveEnglishAgent(conceptEn);
  const patientEn = options?.patientOverride?.trim() && !hasArabicScript(options.patientOverride)
    ? options.patientOverride.trim()
    : `the ${inflectEnglishVerb(conceptEn, 'participle')} work`;
  const locationEn = options?.locationOverride?.trim() && !hasArabicScript(options.locationOverride)
    ? options.locationOverride.trim()
    : `the place of ${inflectEnglishVerb(conceptEn, 'gerund')}`;

  // 2. Choose algebraic Awzan operators valid for this root via rootMatrix
  const primaryForm: VerbFormId = options?.preferredForm ?? 'I';
  const causativeForm: VerbFormId = isFormAllowedForRoot(root, 'IV')
    ? 'IV'
    : isFormAllowedForRoot(root, 'II')
      ? 'II'
      : 'IV';
  const resultantForm: VerbFormId = isFormAllowedForRoot(root, 'VII')
    ? 'VII'
    : isFormAllowedForRoot(root, 'V')
      ? 'V'
      : isFormAllowedForRoot(root, 'VIII')
        ? 'VIII'
        : 'VII';

  const v1 = safeFstGenerate(root, primaryForm, agentGender === 'F' ? 'past_active_3fs' : 'past_active_3ms', { gender: agentGender, corpus });
  const vCaus = safeFstGenerate(root, causativeForm, 'present_active_3ms', { gender: 'M', corpus });
  const vRes = safeFstGenerate(root, resultantForm, patientGender === 'F' ? 'past_active_3fs' : 'past_active_3ms', { gender: patientGender, corpus });

  if (v1) {
    derivations.push({
      operator: `${AWZAN[primaryForm].pattern} (Form ${primaryForm} · ${AWZAN[primaryForm].role})`,
      form: primaryForm,
      root,
      surfaceAr: v1.surface,
      roleEn: AWZAN[primaryForm].effect,
      phonologyRules: v1.phonologyRules,
    });
  }
  if (vCaus) {
    derivations.push({
      operator: `${AWZAN[causativeForm].pattern} (Form ${causativeForm} · ${AWZAN[causativeForm].role})`,
      form: causativeForm,
      root,
      surfaceAr: vCaus.surface,
      roleEn: AWZAN[causativeForm].effect,
      phonologyRules: vCaus.phonologyRules,
    });
  }
  if (vRes) {
    derivations.push({
      operator: `${AWZAN[resultantForm].pattern} (Form ${resultantForm} · ${AWZAN[resultantForm].role})`,
      form: resultantForm,
      root,
      surfaceAr: vRes.surface,
      roleEn: AWZAN[resultantForm].effect,
      phonologyRules: vRes.phonologyRules,
    });
  }

  // 3. Build a 3-clause algebraic narrative arc directly from the root's operators:
  //    Clause 1 (Form I Action): Agent acts on Patient in Location
  //    Clause 2 (Form IV/II Causative): Active agent drives / causes the process on Patient
  //    Clause 3 (Form VII/V Resultant): Patient enters the resultant state
  const clauses: AlgebraicClauseSpec[] = [
    {
      id: `ALG-${root}-1`,
      root,
      form: primaryForm,
      relation: 'ACTION',
      agentAr,
      agentEn,
      agentGender,
      patientAr,
      patientEn,
      patientGender,
      locationAr,
      locationEn,
      polarity: 'POSITIVE',
      tense: 'past',
      verbConceptEn: conceptEn,
      predicateRaw: conceptEn,
    },
    {
      id: `ALG-${root}-2`,
      root,
      form: causativeForm,
      relation: 'CAUSATIVE',
      agentAr,
      agentEn,
      agentGender,
      patientAr: masdarFst?.surface ?? patientAr,
      patientEn: `the ${inflectEnglishVerb(conceptEn, 'gerund')} process`,
      patientGender: inferArabicEntityGender(masdarFst?.surface ?? patientAr),
      polarity: 'POSITIVE',
      tense: 'present',
      verbConceptEn: conceptEn,
      predicateRaw: 'causes',
    },
    {
      id: `ALG-${root}-3`,
      root,
      form: resultantForm,
      relation: 'RESULTANT',
      agentAr: patientAr,
      agentEn: patientEn,
      agentGender: patientGender,
      polarity: 'POSITIVE',
      tense: 'present',
      verbConceptEn: conceptEn,
      predicateRaw: conceptEn,
    },
  ];

  return composeAlgebraicDiscourse(
    clauses,
    root,
    derivations,
    'ROOT_EXPRESSION',
    options?.preferredLanguage ?? 'bilingual',
    options?.preferredRegister ?? 'neutral',
    corpus
  );
}

/** Map a `SoilAtom` onto a structured `AlgebraicClauseSpec` for multilingual algebraic realization. */
function soilAtomToClause(atom: SoilAtom, idx: number, corpus: LexiconCorpus): AlgebraicClauseSpec | null {
  const rawSubj = cleanDisplayToken(atom.args[0] ?? '');
  if (!rawSubj) return null;
  const rawObj = atom.args[1] ? cleanDisplayToken(atom.args[1]) : undefined;
  const form: VerbForm = formOfWazn(atom.wazn) ?? (atom.wazn === 'FORM_IV_CAUSATIVE' ? 'IV' : atom.wazn === 'FORM_VI_MUTUAL' ? 'VI' : atom.wazn === 'FORM_VII_RESULTANT' ? 'VII' : 'I');

  let relation: AlgebraicClauseSpec['relation'] = 'ACTION';
  if (atom.wazn === 'FORM_IV_CAUSATIVE' || atom.predicate === 'causes') relation = 'CAUSATIVE';
  else if (atom.wazn === 'FORM_VII_RESULTANT') relation = 'RESULTANT';
  else if (atom.wazn === 'FORM_VI_MUTUAL' || atom.predicate === 'interacts_with') relation = 'MUTUAL';
  else if (atom.predicate === 'part_of') relation = 'PART_OF';
  else if (atom.predicate === 'contains') relation = 'CONTAINS';
  else if (atom.predicate === 'depends_on') relation = 'DEPENDS_ON';
  else if (atom.wazn === 'IS_A' || atom.predicate === 'is_a') relation = 'IS_A';
  else if (atom.wazn === 'COMPARATIVE') relation = 'COMPARATIVE';
  else if (atom.wazn === 'ATTR_VALUE') relation = 'ATTR_VALUE';
  else if (atom.wazn === 'PROPERTY') relation = 'PROPERTY';

  const arRoot = hasArabicScript(atom.root) ? atom.root : relation === 'CAUSATIVE' ? 'س-ب-ب' : relation === 'PART_OF' ? 'ج-ز-ء' : 'ف-ع-ل';
  const verbConceptEn =
    relation === 'CAUSATIVE'
      ? 'cause'
      : hasArabicScript(atom.predicate)
        ? resolveRootEnglishConcept(arRoot, corpus)
        : cleanDisplayToken(atom.predicate);

  return {
    id: `SOIL-CL-${idx + 1}`,
    root: arRoot,
    form,
    relation,
    agentAr: rawSubj,
    agentEn: rawSubj,
    agentGender: hasArabicScript(rawSubj) ? inferArabicEntityGender(rawSubj) : 'M',
    patientAr: rawObj,
    patientEn: rawObj,
    patientGender: rawObj && hasArabicScript(rawObj) ? inferArabicEntityGender(rawObj) : 'M',
    polarity: atom.polarity,
    tense: 'present',
    verbConceptEn,
    predicateRaw: atom.predicate,
    attr: atom.attr,
  };
}

/**
 * Composes fluent Arabic & English text over ANY `SoilAtom[]` knowledge graph
 * (from web soil, pasted documents, custom proposition graphs, or reasoning turns).
 */
export function composeFluentTextFromSoilAtoms(
  atoms: readonly SoilAtom[],
  options?: {
    reasoning?: SoilSolveResult | null;
    corpus?: LexiconCorpus;
    mode?: AlgebraicTextBundle['mode'];
    preferredLanguage?: SurfaceLanguage;
    preferredRegister?: BalaghaRegister;
  }
): AlgebraicTextBundle | null {
  const corpus = options?.corpus ?? DEFAULT_LEXICON;
  const resolved = resolveDiscourse([...atoms]);
  if (!resolved.length) return null;

  // Drop redundant fallback CLAUSE-* atoms whose source claim already compiled into a structured SOIL atom
  const normClaim = (c: string) => c.toLowerCase().replace(/[.!?,؛،\s]+$/g, '').replace(/\s+/g, ' ').trim();
  const structuredClaims = new Set(
    resolved
      .filter((a) => !a.id.startsWith('CLAUSE-'))
      .map((a) => normClaim(a.provenance.claim))
      .filter(Boolean)
  );
  const deduped = resolved.filter((a) => {
    if (!a.id.startsWith('CLAUSE-')) return true;
    const nc = normClaim(a.provenance.claim);
    return !nc || !structuredClaims.has(nc);
  });

  // Order atoms into a clean rhetorical arc: Taxonomic/Comparative -> Causal -> Action -> Resultant
  const rankOrder = (a: SoilAtom): number => {
    if (a.wazn === 'ATTR_VALUE' || a.wazn === 'COMPARATIVE') return 1;
    if (a.wazn === 'IS_A' || a.predicate === 'part_of' || a.predicate === 'contains') return 2;
    if (a.wazn === 'FORM_IV_CAUSATIVE' || a.predicate === 'causes') return 3;
    if (a.wazn === 'FORM_VII_RESULTANT') return 4;
    return 5;
  };

  const ordered = [...deduped].sort((a, b) => rankOrder(a) - rankOrder(b)).slice(0, 4);
  const clauses = ordered
    .map((a, idx) => soilAtomToClause(a, idx, corpus))
    .filter((c): c is AlgebraicClauseSpec => c !== null);

  if (!clauses.length) return null;

  const seenDeriv = new Set<string>();
  const derivations: AlgebraicDerivationStep[] = [];
  for (const c of clauses) {
    const v = arabicRelationVerb(c, corpus);
    const key = `${v.activePresent}|${c.verbConceptEn}`;
    if (seenDeriv.has(key)) continue;
    seenDeriv.add(key);
    derivations.push({
      operator: `${AWZAN[v.formUsed].pattern} (Form ${v.formUsed} · ${c.relation})`,
      form: v.formUsed,
      root: v.rootUsed,
      surfaceAr: v.activePresent,
      roleEn: c.verbConceptEn,
      phonologyRules: v.rules,
    });
  }

  const primaryRoot = derivations[0]?.root ?? 'س-ب-ب';
  const defaultReg: BalaghaRegister =
    options?.preferredRegister ??
    (clauses.some((c) => c.relation === 'CAUSATIVE') ? 'causal' : 'neutral');

  return composeAlgebraicDiscourse(
    clauses,
    primaryRoot,
    derivations,
    options?.mode ?? 'SOIL_DISCOURSE',
    options?.preferredLanguage ?? (hasArabicScript(atoms[0]?.provenance.claim ?? '') ? 'ar' : 'en'),
    defaultReg,
    corpus
  );
}

/**
 * Detects direct fluent-text algebraic generation requests in English or Arabic:
 *  - `Generate fluent text from root ك-ت-ب` / `Compose prose from root ع-ل-م`
 *  - `اكتب نصاً فصيحاً من الجذر ك-ت-ب` / `كوّن فقرة بليغة من الجذر ع-ل-م`
 *  - `Express: heat causes expansion; expansion reduces density`
 *  - `عبّر عن: الحرارة تسبب التمدد. التمدد يسبب الطفو.`
 *  - `Compose root=ك-ت-ب, agent=الطالب, patient=الرسالة, form=I`
 */
export function parseAlgebraicTextRequest(rawInput: string): ParsedAlgebraicTextRequest | null {
  const s = rawInput.trim();
  if (!s) return null;

  // Detect register preference from wording
  const preferredRegister: BalaghaRegister =
    /\b(emphatic|emphasis)\b|توكيد|مؤكد|بليغ/i.test(s)
      ? 'emphatic'
      : /\b(restrictive|qasr)\b|قصر|حصر/i.test(s)
        ? 'restrictive'
        : /\b(causal|why|because)\b|تعليل|سببي/i.test(s)
          ? 'causal'
          : /\b(participial|passive|state)\b|وصف|حالي|مفعول/i.test(s)
            ? 'participial'
            : 'neutral';

  const preferredLanguage: SurfaceLanguage =
    /\b(bilingual|both|arabic and english|english and arabic)\b|بالعربية والإنجليزية|ثنائي/i.test(s)
      ? 'bilingual'
      : /\b(in arabic|arabic text|arabic prose)\b/i.test(s)
        ? 'ar'
        : /\b(in english|english text|english prose)\b/i.test(s)
          ? 'en'
          : hasArabicScript(s.replace(/[\u0621-\u064A][-ـ][\u0621-\u064A][-ـ][\u0621-\u064A]/g, ''))
            ? 'ar'
            : 'bilingual';

  // 1. Explicit key=value algebraic equation (`Compose root=ع-ل-م, agent=المعلم, patient=الطالب, form=II`)
  const eqRoot = s.match(/(?:root|جذر)\s*=\s*([\u0621-\u064A])\s*[-ـ]\s*([\u0621-\u064A])\s*[-ـ]\s*([\u0621-\u064A])/i);
  if (eqRoot) {
    const agentM = s.match(/(?:agent|الفاعل|فاعل)\s*=\s*([^,،;\n]+)/i);
    const patientM = s.match(/(?:patient|المفعول|مفعول)\s*=\s*([^,،;\n]+)/i);
    const locM = s.match(/(?:location|place|المكان|مكان)\s*=\s*([^,،;\n]+)/i);
    const formM = s.match(/(?:form|wazn|وزن)\s*=\s*(X|IX|VIII|VII|VI|V|IV|III|II|I)\b/i);
    return {
      kind: 'EXPLICIT_EQUATION',
      root: `${eqRoot[1]}-${eqRoot[2]}-${eqRoot[3]}`,
      agent: agentM?.[1].trim(),
      patient: patientM?.[1].trim(),
      location: locM?.[1].trim(),
      form: (formM?.[1].toUpperCase() as VerbFormId | undefined) ?? 'I',
      preferredLanguage,
      preferredRegister,
    };
  }

  // 2. Root-driven fluent text composition (`Compose fluent text from root ك-ت-ب`, `اكتب نصاً من الجذر ع-ل-م`)
  const rootMatch = s.match(/([\u0621-\u064A])\s*[-ـ]\s*([\u0621-\u064A])\s*[-ـ]\s*([\u0621-\u064A])/);
  const asksForProse =
    /\b(compose|write|express|paragraph|prose|fluent|text|sentence|sentences|story|narrative)\b/i.test(s) ||
    /(?:اكتب|أكتب|عبّر|عبر|صُغ|صغ|فقرة|نص(?:ا|اً)?|جمل(?:ة|اً)?|فصيح|بليغ|توليد\s+نص)/.test(s);
  // 3. Explicit proposition-graph expression (`Express: ...`, `Compose text from: ...`, `عبّر عن: ...`)
  //    May appear as one bullet beside a root-compose bullet (blind
  //    combined prompt) — both halves must run, neither dropped.
  const propLine = s.split(/\n/).map((l) => l.replace(/^\s*[-*•]\s*/, '').trim())
    .find((l) => /^(?:express|compose(?:\s+(?:fluent\s+)?(?:text|prose|paragraph))?(?:\s+from)?|generate\s+(?:fluent\s+)?(?:text|prose)(?:\s+from)?)\s*[:：]/i.test(l)
      || /^(?:عبّر\s+عن|عبر\s+عن|صغ\s+نصاً\s+من|اكتب\s+نصاً\s+من|ولّد\s+نصاً\s+من)\s*[:：]/.test(l));
  const propositionsText = propLine
    ? propLine.replace(/^[^:：]+[:：]\s*/, '').trim() : undefined;
  const hasProps = !!propositionsText && propositionsText.length >= 8;

  if (rootMatch && asksForProse) {
    return {
      kind: hasProps ? 'PROPOSITION_COMPOSE' : 'ROOT_COMPOSE',
      root: `${rootMatch[1]}-${rootMatch[2]}-${rootMatch[3]}`,
      ...(hasProps ? { propositionsText } : {}),
      preferredLanguage,
      preferredRegister,
    };
  }
  if (hasProps) {
    return {
      kind: 'PROPOSITION_COMPOSE',
      propositionsText,
      preferredLanguage,
      preferredRegister,
    };
  }

  return null;
}

/**
 * Executes a parsed algebraic text request into a complete `AlgebraicTextBundle` + clean chat prose.
 */
export function runAlgebraicTextGeneration(
  req: ParsedAlgebraicTextRequest,
  corpus: LexiconCorpus = DEFAULT_LEXICON
): { bundle: AlgebraicTextBundle; prose: string; atoms: SoilAtom[] } | null {
  if ((req.kind === 'ROOT_COMPOSE' || req.kind === 'EXPLICIT_EQUATION') && req.root) {
    const bundle = composeFluentTextFromRoot(req.root, corpus, {
      agentOverride: req.agent,
      patientOverride: req.patient,
      locationOverride: req.location,
      preferredForm: req.form,
      preferredLanguage: req.preferredLanguage,
      preferredRegister: req.preferredRegister,
    });
    const active = bundle.registers[bundle.defaultRegister];
    const prose = formatBundleLeadProse(bundle, active);
    return { bundle, prose, atoms: [] };
  }

  if (req.kind === 'PROPOSITION_COMPOSE' && req.propositionsText) {
    const parts = req.propositionsText
      .split(/[;.؛\n]+/)
      .map((x) => x.trim())
      .filter(Boolean);
    const rawAtoms = compileSoilClaims(parts, 'user proposition algebra', 'USER', corpus);
    const normClaim = (c: string) => c.toLowerCase().replace(/[.!?,؛،\s]+$/g, '').replace(/\s+/g, ' ').trim();
    const structuredClaims = new Set(
      rawAtoms.filter((a) => !a.id.startsWith('CLAUSE-')).map((a) => normClaim(a.provenance.claim)).filter(Boolean)
    );
    const atoms = rawAtoms.filter((a) => !a.id.startsWith('CLAUSE-') || !structuredClaims.has(normClaim(a.provenance.claim)));
    const propBundle = composeFluentTextFromSoilAtoms(atoms, {
      corpus,
      mode: 'PROPOSITION_GRAPH',
      preferredLanguage: req.preferredLanguage,
      preferredRegister: req.preferredRegister,
    });
    if (!propBundle) return null;
    // Combined root-compose + Express prompt: merge both halves into
    // one bundle (registers append, derivations/clauses concatenate,
    // causal atoms carried for turn-2 reasoning).
    let bundle = propBundle;
    if (req.root) {
      const rootBundle = composeFluentTextFromRoot(req.root, corpus, {
        preferredLanguage: req.preferredLanguage,
        preferredRegister: req.preferredRegister,
      });
      const registers = {} as Record<BalaghaRegister, RealizedRegister>;
      for (const reg of Object.keys(rootBundle.registers) as BalaghaRegister[]) {
        const r = rootBundle.registers[reg], p = propBundle.registers[reg];
        registers[reg] = { ...r,
          arabicText: `${r.arabicText} ${p.arabicText}`.trim(),
          englishText: `${r.englishText} ${p.englishText}`.trim(),
          rhetoricMarkers: [...new Set([...r.rhetoricMarkers, ...p.rhetoricMarkers])] };
      }
      bundle = { ...rootBundle, registers,
        derivations: [...rootBundle.derivations, ...propBundle.derivations],
        clauses: [...rootBundle.clauses, ...propBundle.clauses] };
    }
    const active = bundle.registers[bundle.defaultRegister];
    const prose = formatBundleLeadProse(bundle, active);
    return { bundle, prose, atoms };
  }

  return null;
}

function formatBundleLeadProse(bundle: AlgebraicTextBundle, active: RealizedRegister): string {
  if (bundle.defaultLanguage === 'ar') {
    return active.arabicText;
  }
  if (bundle.defaultLanguage === 'en') {
    return active.englishText;
  }
  return `${active.arabicText}\n\n${active.englishText}`;
}
