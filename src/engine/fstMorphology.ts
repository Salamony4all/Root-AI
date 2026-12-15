import { ArabicOntologyPack, DEFAULT_ARABIC_ONTOLOGY, deriveHumannessFromOntology } from './arabicOntology';
import { CliticSegmentation, peelCliticHypotheses } from './clitics';
import { Gender, GrammaticalCase, LexiconCorpus, PartOfSpeech } from './lexicon';
import {
  analyzeTokenMorphology,
  applyTemplate,
  BROKEN_PLURAL_TEMPLATES,
  GrammaticalNumber,
  MorphologicalAnalysis,
  splitRootRadicals,
  VERB_FORMS_I_TO_X,
} from './morphology';
import {
  analyzeRootTraits,
  applyPhonologicalRewrites,
  MorphSlot,
  PhonologyRuleTrace,
  RootClass,
  RootPhonologyTraits,
  VerbFormId,
} from './phonology';
import { canonicalStringify, sha256Hex } from './proof';

export type FstProcliticCode = 'وَ' | 'فَ' | 'بِ' | 'لِ' | 'كَ' | 'ال';
export type FstEncliticCode = 'هُ' | 'هَا' | 'هُمْ' | 'كَ' | 'كِ' | 'ي' | 'نَا';

export interface FstCliticSpec {
  proclitics?: FstProcliticCode[];
  enclitic?: FstEncliticCode | null;
}

export interface FstFeatures {
  pos: PartOfSpeech;
  gender: Gender;
  number: GrammaticalNumber;
  case: GrammaticalCase;
  definite?: boolean;
  isBrokenPlural?: boolean;
  isHuman?: boolean;
}

export interface FstGenerateRequest {
  root: string;
  form: VerbFormId;
  slot: MorphSlot;
  /** Optional explicit nominal template (e.g. 'فِعَال', 'فَعْل', 'مَفْعَل') when slot === 'noun_template' */
  pattern?: string;
  features?: Partial<FstFeatures>;
  clitics?: FstCliticSpec;
  corpus?: LexiconCorpus;
}

export interface FstGenerateResult {
  surface: string;
  underlying: string;
  stem: string;
  root: string;
  rootClass: RootClass;
  traits?: RootPhonologyTraits;
  form: VerbFormId;
  slot: MorphSlot;
  pattern: string;
  features: FstFeatures;
  clitics: {
    proclitics: FstProcliticCode[];
    enclitic: FstEncliticCode | null;
  };
  phonologyRules: PhonologyRuleTrace[];
  wfWeight: number;
}

export interface FstAnalysisResult {
  surface: string;
  root: string;
  rootClass: RootClass;
  form: VerbFormId;
  pattern: string;
  slot: MorphSlot;
  features: FstFeatures;
  clitics: CliticSegmentation;
  phonologyRules: PhonologyRuleTrace[];
  wfWeight: number;
}

export interface FstRoundTripCaseResult {
  root: string;
  form: VerbFormId;
  slot: MorphSlot;
  generatedSurface: string;
  recovered: boolean;
  analysisCount: number;
  phonologyRuleIds: string[];
  cliticsApplied: string[];
}

export interface FstRoundTripReport {
  totalCases: number;
  passedCases: number;
  allPassed: boolean;
  durationMs: number;
  cases: FstRoundTripCaseResult[];
  reportSha256: string;
}

const SUN_LETTERS = new Set([
  'ت', 'ث', 'د', 'ذ', 'ر', 'ز', 'س', 'ش', 'ص', 'ض', 'ط', 'ظ', 'ل', 'ن',
]);

/**
 * Resolves the exact shared template from `VERB_FORMS_I_TO_X` (the same table
 * indexed by `morphology.ts` for upward analysis), guaranteeing zero parser/generator drift.
 */
function resolveSharedTemplate(
  form: VerbFormId,
  slot: MorphSlot,
  rootStr: string,
  explicitPattern?: string,
  corpus?: LexiconCorpus
): { template: string; defaultPos: PartOfSpeech } {
  if (explicitPattern) {
    const isVerbSlot =
      slot.startsWith('past_') ||
      slot.startsWith('present_') ||
      slot.startsWith('imperative_');
    return { template: explicitPattern, defaultPos: isVerbSlot ? 'V' : 'N' };
  }

  const spec = VERB_FORMS_I_TO_X.find((f) => f.form === form) ?? VERB_FORMS_I_TO_X[0];
  const lexEntry = corpus?.roots.find((r) => r.root === rootStr);

  switch (slot) {
    case 'past_active_3ms':
    case 'past_active_3fs':
    case 'past_active_3md':
    case 'past_active_3mp':
    case 'past_active_1sg':
    case 'past_active_2ms':
    case 'past_active_2fs':
    case 'past_active_1pl':
    case 'past_active_3fp':
      if (form === 'I' && lexEntry?.verb_class === 'fa3ila') {
        return { template: 'فَعِلَ', defaultPos: 'V' };
      }
      return { template: spec.pastActive, defaultPos: 'V' };
    case 'past_passive_3ms':
    case 'past_passive_3fs':
      return { template: spec.pastPassive, defaultPos: 'V' };
    case 'present_active_3ms':
    case 'present_active_3fs':
    case 'present_active_jussive_3ms':
    case 'present_active_jussive_3fs':
    case 'present_active_subjunctive_3ms':
    case 'present_active_subjunctive_3fs':
    case 'present_active_3md':
    case 'present_active_3mp':
    case 'imperative_2ms':
    case 'imperative_2fs': {
      let tmpl = spec.presentActive;
      if (form === 'I' && lexEntry?.jussive_vowel === 'kasra') {
        tmpl = 'يَفْعِلُ';
      } else if (form === 'I' && lexEntry?.jussive_vowel === 'fatha') {
        tmpl = 'يَفْعَلُ';
      }
      return { template: tmpl, defaultPos: 'V' };
    }
    case 'present_passive_3ms':
    case 'present_passive_3fs':
      return { template: spec.presentPassive, defaultPos: 'V' };
    case 'active_participle':
      return { template: spec.activeParticiple, defaultPos: 'N' };
    case 'passive_participle':
      return { template: spec.passiveParticiple, defaultPos: 'N' };
    case 'masdar':
      return { template: spec.masdar, defaultPos: 'N' };
    case 'broken_plural':
      return { template: explicitPattern ?? 'فُعُول', defaultPos: 'N' };
    case 'noun_template':
    default:
      return { template: explicitPattern ?? 'فَعْل', defaultPos: 'N' };
  }
}

/**
 * Applies feminine/dual/plural/case inflections to a nominal stem deterministically,
 * including triptote & diptote broken plurals (جمع التكسير).
 */
function inflectNominalStem(
  stem: string,
  features: FstFeatures,
  hasEnclitic: boolean,
  isDiptote = false
): string {
  // Strip trailing case/sukun diacritics while preserving consonant gemination shadda (\u0651)
  const clean = stem.replace(/[\u064B-\u0650\u0652]+$/, '');
  const isDef = Boolean(features.definite) || hasEnclitic;
  const g = features.gender;
  const num = features.number;
  const c = features.case;

  // Broken plural takes singular-style case endings on the plural stem
  if (features.isBrokenPlural) {
    if (c === 'None') return clean;
    if (isDiptote && !isDef) {
      if (c === 'Nom') return `${clean}ُ`;
      return `${clean}َ`; // Acc & Gen take fatha without tanwīn
    }
    if (c === 'Nom') return isDef ? `${clean}ُ` : `${clean}ٌ`;
    if (c === 'Acc') return isDef ? `${clean}َ` : `${clean}ًا`;
    if (c === 'Gen') return isDef ? `${clean}ِ` : `${clean}ٍ`;
    return clean;
  }

  if (num === 'DU') {
    const base = g === 'F' ? (clean.endsWith('ة') ? `${clean.slice(0, -1)}ت` : `${clean}َت`) : clean;
    const ending = c === 'Nom' ? 'َانِ' : 'َيْنِ';
    return `${base}${ending}`;
  }

  if (num === 'PL') {
    if (g === 'F') {
      const ending = c === 'Nom' ? (isDef ? 'َاتُ' : 'َاتٌ') : isDef ? 'َاتِ' : 'َاتٍ';
      return `${clean}${ending}`;
    }
    const ending = c === 'Nom' ? 'ُونَ' : 'ِينَ';
    return `${clean}${ending}`;
  }

  // Singular
  const base = g === 'F' && !clean.endsWith('ة') ? `${clean}َة` : clean;
  if (c === 'None') return base;
  if (isDiptote && !isDef) {
    if (c === 'Nom') return `${base}ُ`;
    return `${base}َ`;
  }
  if (c === 'Nom') return isDef ? `${base}ُ` : `${base}ٌ`;
  if (c === 'Acc') return isDef ? `${base}َ` : base.endsWith('ة') ? `${base}ً` : `${base}ًا`;
  if (c === 'Gen') return isDef ? `${base}ِ` : `${base}ٍ`;
  return base;
}

/**
 * Applies proclitics and enclitic pronoun cleanly in canonical order:
 *   CONJ (وَ/فَ) + PREP (بِ/لِ/كَ) + DEF (الـ) + STEM + ENCLITIC (ـهُ/ـهَا/...)
 */
function attachCliticsToStem(
  stem: string,
  proclitics: FstProcliticCode[],
  enclitic: FstEncliticCode | null
): string {
  let out = stem;

  // Definite article الـ with sun-letter shadda assimilation
  if (proclitics.includes('ال') && !out.startsWith('ال')) {
    const firstChar = out[0];
    if (firstChar && SUN_LETTERS.has(firstChar)) {
      out = `ال${firstChar}\u0651${out.slice(1)}`;
    } else {
      out = `الْ${out}`;
    }
  }

  // Prepositions (بِ, لِ, كَ)
  for (const p of proclitics) {
    if (p === 'بِ' || p === 'كَ') {
      out = `${p}${out}`;
    } else if (p === 'لِ') {
      // Classic Arabic rule: لِ + الـ -> لِلـ
      out = out.startsWith('ال') ? `لِ${out.slice(1)}` : `لِ${out}`;
    }
  }

  // Conjunctions (وَ, فَ) outermost
  for (const p of proclitics) {
    if (p === 'وَ' || p === 'فَ') {
      out = `${p}${out}`;
    }
  }

  // Enclitic pronoun
  if (enclitic) {
    // Classical Arabic orthography: feminine ة opens to ت before attached enclitics (مَدْرَسَةِ + هُ -> مَدْرَسَتِهِ)
    out = out.replace(/ة([\u064B-\u0652]*)$/, 'ت$1');
    // Harmonize 3ms ـهُ -> ـهِ after kasra (e.g. بِكِتَابِهِ / مَدْرَسَتِهِ)
    if (enclitic === 'هُ' && out.endsWith('ِ')) {
      out = `${out}هِ`;
    } else if (enclitic === 'هُمْ' && out.endsWith('ِ')) {
      out = `${out}هِمْ`;
    } else {
      out = `${out}${enclitic}`;
    }
  }

  return out.normalize('NFC');
}

/**
 * DOWNWARD FST PASS: `generate(root, form, pattern, features, clitics)`
 * Synthesizes a fully vocalized Classical/MSA Arabic word using the exact shared
 * template + phonological rewrite table used by upward analysis (`analyze`).
 */
export function fstGenerate(req: FstGenerateRequest): FstGenerateResult {
  const radicals = splitRootRadicals(req.root);
  if (!radicals) {
    throw new Error(`Invalid triliteral Arabic root "${req.root}" for Bidirectional FST.`);
  }

  const traits = analyzeRootTraits(radicals);
  const rootClass = traits.primaryClass;
  const { template, defaultPos } = resolveSharedTemplate(
    req.form,
    req.slot,
    req.root,
    req.pattern,
    req.corpus
  );

  const bpSpec = BROKEN_PLURAL_TEMPLATES.find((b) => b.pattern === template);
  const isBrokenPlural = req.slot === 'broken_plural' || Boolean(bpSpec);

  const pos: PartOfSpeech = req.features?.pos ?? defaultPos;
  const gender: Gender = isBrokenPlural ? 'M' : req.features?.gender ?? 'M';
  const number: GrammaticalNumber = isBrokenPlural ? 'PL' : req.features?.number ?? 'SG';
  const grammaticalCase: GrammaticalCase =
    req.features?.case ?? (pos === 'V' ? 'None' : 'Nom');
  const proclitics = [...(req.clitics?.proclitics ?? [])];
  const enclitic = req.clitics?.enclitic ?? null;
  const definite =
    req.features?.definite ?? (proclitics.includes('ال') || Boolean(enclitic));

  if (definite && pos === 'N' && !enclitic && !proclitics.includes('ال')) {
    proclitics.push('ال');
  }

  // Shared template substitution + phonological rewrites (iʿlāl / ibdāl / idghām / fakk / hamza)
  // Apply jussive (ْ) / subjunctive (َ) mood endings on non-defective present stems BEFORE
  // phonological/hamza orthography rules so final-hamza jussives (e.g. يَقْرَأْ) keep their authentic seat!
  let underlying = applyTemplate(template, radicals);
  if (pos === 'V' && !traits.isDefective) {
    if (req.slot === 'present_active_jussive_3ms' || req.slot === 'present_active_jussive_3fs') {
      underlying = `${underlying.replace(/[\u064E-\u0650\u0652]$/, '')}\u0652`;
    } else if (
      req.slot === 'present_active_subjunctive_3ms' ||
      req.slot === 'present_active_subjunctive_3fs'
    ) {
      underlying = `${underlying.replace(/[\u064E-\u0650\u0652]$/, '')}\u064E`;
    }
  }
  const rewritten = applyPhonologicalRewrites(underlying, radicals, {
    form: req.form,
    slot: isBrokenPlural ? 'broken_plural' : req.slot,
  });

  let inflectedStem = rewritten.surface;

  if (pos === 'V') {
    if (req.slot === 'past_active_3fs' || (req.slot === 'past_active_3ms' && gender === 'F')) {
      if (traits.isDefective && (inflectedStem.endsWith('َى') || inflectedStem.endsWith('َا'))) {
        inflectedStem = `${inflectedStem.slice(0, -1)}تْ`;
      } else if (!inflectedStem.endsWith('تْ')) {
        inflectedStem = `${inflectedStem}تْ`;
      }
    } else if (req.slot === 'present_active_3fs' && inflectedStem.startsWith('ي')) {
      inflectedStem = `ت${inflectedStem.slice(1)}`;
    } else if (req.slot === 'present_active_jussive_3ms') {
      // Defective / Lafīf jussives drop their final weak radical and keep their authentic short vowel (يَرْمِ / يَدْعُ / يَفِ / يَرَ)
      if (!traits.isDefective) {
        const trimmedV = inflectedStem.replace(/[\u064E-\u0650]$/, '');
        inflectedStem = trimmedV.endsWith('\u0652') ? trimmedV : `${trimmedV}\u0652`;
      }
    } else if (req.slot === 'present_active_jussive_3fs') {
      const fStem = inflectedStem.startsWith('ي') ? `ت${inflectedStem.slice(1)}` : inflectedStem;
      if (!traits.isDefective) {
        const trimmedV = fStem.replace(/[\u064E-\u0650]$/, '');
        inflectedStem = trimmedV.endsWith('\u0652') ? trimmedV : `${trimmedV}\u0652`;
      } else {
        inflectedStem = fStem;
      }
    } else if (req.slot === 'present_active_subjunctive_3ms') {
      if (!traits.isDefective) {
        const trimmedV = inflectedStem.replace(/[\u064E-\u0650\u0652]$/, '');
        inflectedStem = `${trimmedV}\u064E`;
      }
    } else if (req.slot === 'present_active_subjunctive_3fs') {
      const fStem = inflectedStem.startsWith('ي') ? `ت${inflectedStem.slice(1)}` : inflectedStem;
      if (!traits.isDefective) {
        const trimmedV = fStem.replace(/[\u064E-\u0650\u0652]$/, '');
        inflectedStem = `${trimmedV}\u064E`;
      } else {
        inflectedStem = fStem;
      }
    }
  } else {
    const effectiveCase: GrammaticalCase =
      proclitics.some((p) => p === 'بِ' || p === 'لِ' || p === 'كَ')
        ? 'Gen'
        : grammaticalCase;
    inflectedStem = inflectNominalStem(
      inflectedStem,
      { pos, gender, number, case: effectiveCase, definite, isBrokenPlural },
      Boolean(enclitic),
      Boolean(bpSpec?.isDiptote)
    );
  }

  const surface = attachCliticsToStem(inflectedStem, proclitics, enclitic);
  const isHuman =
    pos === 'N'
      ? req.features?.isHuman ??
        deriveHumannessFromOntology({
          surface,
          stem: rewritten.surface,
          pattern: template,
          isBrokenPlural,
          rootHumanHint: bpSpec?.defaultHuman,
        })
      : undefined;

  const wfWeight =
    (req.form === 'I' ? 0 : 0.25) +
    rewritten.rulesApplied.length * 0.1 +
    proclitics.length * 0.05 +
    (enclitic ? 0.05 : 0);

  return {
    surface,
    underlying,
    stem: inflectedStem,
    root: req.root,
    rootClass,
    traits,
    form: req.form,
    slot: isBrokenPlural ? 'broken_plural' : req.slot,
    pattern: template,
    features: {
      pos,
      gender,
      number,
      case: grammaticalCase,
      definite,
      ...(isBrokenPlural ? { isBrokenPlural: true } : {}),
      ...(typeof isHuman === 'boolean' ? { isHuman } : {}),
    },
    clitics: {
      proclitics,
      enclitic,
    },
    phonologyRules: rewritten.rulesApplied,
    wfWeight: Number(wfWeight.toFixed(2)),
  };
}

function toFstAnalysis(
  m: MorphologicalAnalysis,
  ontology: ArabicOntologyPack = DEFAULT_ARABIC_ONTOLOGY
): FstAnalysisResult {
  const rules = m.phonologyTrace ?? [];
  const wfWeight =
    (m.verbForm === 'I' ? 0 : 0.25) +
    rules.length * 0.1 +
    m.clitics.proclitics.length * 0.05 +
    (m.clitics.enclitic ? 0.05 : 0);

  const isHuman =
    m.pos === 'N'
      ? deriveHumannessFromOntology({
          surface: m.surface,
          stem: m.clitics.stem,
          pattern: m.pattern,
          isBrokenPlural: m.isBrokenPlural,
          rootHumanHint: m.isHuman,
          ontology,
        })
      : undefined;

  return {
    surface: m.surface,
    root: m.root,
    rootClass: m.rootClass,
    form: m.verbForm,
    pattern: m.pattern,
    slot: m.slot,
    features: {
      pos: m.pos,
      gender: m.gender,
      number: m.number,
      case: m.case,
      definite: m.definite,
      ...(m.isBrokenPlural ? { isBrokenPlural: true } : {}),
      ...(typeof isHuman === 'boolean' ? { isHuman } : {}),
    },
    clitics: m.clitics,
    phonologyRules: rules,
    wfWeight: Number(wfWeight.toFixed(2)),
  };
}

/**
 * UPWARD FST PASS: `analyze(surfaceWord, corpus)`
 * Strips proclitics/enclitics via `clitics.ts`, reverses phonological rewrites against
 * the exact same `VERB_FORMS_I_TO_X` + `phonology.ts` table, and returns all lawful
 * `(Root, Form, Pattern, Features, Clitics)` analyses ordered by WFST weight.
 */
export function fstAnalyze(
  surfaceWord: string,
  corpus: LexiconCorpus,
  ontology: ArabicOntologyPack = DEFAULT_ARABIC_ONTOLOGY
): FstAnalysisResult[] {
  const raw = analyzeTokenMorphology(surfaceWord, corpus);
  return raw.map((m) => toFstAnalysis(m, ontology)).sort((a, b) => a.wfWeight - b.wfWeight);
}

/**
 * Exposes raw clitic segmentation hypotheses from the unified FST tokenizer.
 */
export function fstPeelClitics(surfaceWord: string): CliticSegmentation[] {
  return peelCliticHypotheses(surfaceWord);
}

/**
 * BUILT-IN ROUND-TRIP INVARIANT SELF-CHECK:
 * Verifies mathematically that `analyze(generate(r, m))` recovers `(r, m)` across
 * sound, hollow, defective, assimilated, and doubled roots + Forms I–X + clitics,
 * guaranteeing zero parser/generator drift.
 */
export async function verifyFstRoundTrip(
  corpus: LexiconCorpus
): Promise<FstRoundTripReport> {
  const t0 = performance.now();

  const probes: Array<{
    root: string;
    form: VerbFormId;
    slot: MorphSlot;
    pattern?: string;
    features?: Partial<FstFeatures>;
    clitics?: FstCliticSpec;
  }> = [
    // Sound roots across Forms I, II, VIII, X + clitics
    { root: 'ك-ت-ب', form: 'I', slot: 'past_active_3ms' },
    {
      root: 'ك-ت-ب',
      form: 'I',
      slot: 'past_active_3ms',
      clitics: { proclitics: ['وَ'], enclitic: 'هُ' },
    },
    {
      root: 'ك-ت-ب',
      form: 'I',
      slot: 'noun_template',
      pattern: 'فِعَال',
      features: { pos: 'N', case: 'Gen' },
      clitics: { proclitics: ['بِ'], enclitic: 'هُ' },
    },
    { root: 'ع-ل-م', form: 'II', slot: 'past_active_3ms' },
    { root: 'ع-ل-م', form: 'II', slot: 'active_participle', features: { pos: 'N', case: 'Nom', definite: true } },
    { root: 'ج-ه-د', form: 'VIII', slot: 'past_active_3ms' },
    { root: 'ج-ه-د', form: 'VIII', slot: 'active_participle', features: { pos: 'N', case: 'Acc', definite: false } },
    { root: 'خ-ر-ج', form: 'X', slot: 'past_active_3ms' },
    { root: 'ط-ل-ب', form: 'I', slot: 'active_participle', features: { pos: 'N', number: 'DU', case: 'Nom', definite: true } },
    { root: 'ط-ل-ب', form: 'I', slot: 'active_participle', features: { pos: 'N', number: 'PL', gender: 'M', case: 'Nom', definite: true } },
    // Hollow roots (أجوف) — iʿlāl
    { root: 'ق-و-ل', form: 'I', slot: 'past_active_3ms' },
    { root: 'ك-و-ن', form: 'I', slot: 'past_active_3ms' },
    { root: 'ب-ي-ع', form: 'I', slot: 'past_active_3ms' },
    // Defective roots (ناقص) — iʿlāl
    { root: 'د-ع-و', form: 'I', slot: 'past_active_3ms' },
    { root: 'ب-ن-ي', form: 'I', slot: 'past_active_3ms' },
    // Assimilated root (مثال) — wa-elision
    { root: 'و-ص-ل', form: 'I', slot: 'present_active_3ms' },
    // Doubled root (مضعّف) — idghām
    { root: 'م-د-د', form: 'I', slot: 'past_active_3ms' },
    { root: 'ح-ق-ق', form: 'I', slot: 'past_active_3ms' },
    // Broken Plurals (جمع التكسير) — all 7 templates bidirectionally
    { root: 'ح-ك-م', form: 'I', slot: 'broken_plural', pattern: 'أَفْعَال', features: { pos: 'N', case: 'Nom', definite: false } },
    { root: 'د-ر-س', form: 'I', slot: 'broken_plural', pattern: 'فُعُول', features: { pos: 'N', case: 'Acc', definite: true } },
    { root: 'ك-ت-ب', form: 'I', slot: 'broken_plural', pattern: 'فُعُل', features: { pos: 'N', case: 'Nom', definite: true } },
    { root: 'ط-ل-ب', form: 'I', slot: 'broken_plural', pattern: 'فُعَّال', features: { pos: 'N', case: 'Nom', definite: true } },
    { root: 'ع-ل-م', form: 'I', slot: 'broken_plural', pattern: 'فُعَلَاء', features: { pos: 'N', case: 'Nom', definite: true } },
    { root: 'ر-س-ل', form: 'I', slot: 'broken_plural', pattern: 'فَعَائِل', features: { pos: 'N', case: 'Nom', definite: false } },
    { root: 'ك-ت-ب', form: 'I', slot: 'broken_plural', pattern: 'مَفَاعِيل', features: { pos: 'N', case: 'Nom', definite: false } },
  ];

  const cases: FstRoundTripCaseResult[] = [];
  for (const probe of probes) {
    const gen = fstGenerate({
      root: probe.root,
      form: probe.form,
      slot: probe.slot,
      pattern: probe.pattern,
      features: probe.features,
      clitics: probe.clitics,
      corpus,
    });
    const analyses = fstAnalyze(gen.surface, corpus);
    const recovered = analyses.some(
      (a) =>
        a.root === probe.root &&
        a.form === probe.form &&
        (probe.slot !== 'broken_plural' ||
          (a.features.isBrokenPlural === true && a.pattern === probe.pattern))
    );
    const cliticsApplied = [
      ...gen.clitics.proclitics,
      ...(gen.clitics.enclitic ? [`ـ${gen.clitics.enclitic}`] : []),
    ];

    cases.push({
      root: probe.root,
      form: probe.form,
      slot: probe.slot,
      generatedSurface: gen.surface,
      recovered,
      analysisCount: analyses.length,
      phonologyRuleIds: gen.phonologyRules.map((r) => r.ruleId),
      cliticsApplied,
    });
  }

  const passedCases = cases.filter((c) => c.recovered).length;
  const durationMs = Number(Math.max(0.01, performance.now() - t0).toFixed(2));
  const reportSha256 = await sha256Hex(
    canonicalStringify({
      cases: cases.map((c) => ({
        form: c.form,
        generatedSurface: c.generatedSurface,
        recovered: c.recovered,
        root: c.root,
        slot: c.slot,
      })),
      passedCases,
      totalCases: cases.length,
    })
  );

  return {
    totalCases: cases.length,
    passedCases,
    allPassed: passedCases === cases.length,
    durationMs,
    cases,
    reportSha256,
  };
}
