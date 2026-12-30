import {
  CaseMarkingType,
  computeCorpusSignature,
  Gender,
  GrammaticalCase,
  LexiconCorpus,
  PartOfSpeech,
  RootEntry,
  stripDiacritics,
} from './lexicon';
import { CliticSegmentation, peelCliticHypotheses } from './clitics';
import {
  applyPhonologicalRewrites,
  classifyRoot,
  MorphSlot,
  PhonologyRewriteResult,
  PhonologyRuleTrace,
  RootClass,
  VerbFormId,
} from './phonology';
import { FORM_BIT, getRootBitmask } from './rootMatrix';

export type GrammaticalNumber = 'SG' | 'DU' | 'PL';

export interface FormTemplateSpec {
  form: VerbFormId;
  arabicName: string;
  measureLabel: string;
  semanticRole: string;
  pastActive: string;
  pastPassive: string;
  presentActive: string;
  presentPassive: string;
  activeParticiple: string;
  passiveParticiple: string;
  masdar: string;
}

/**
 * The canonical 10 Classical/MSA Arabic triliteral verb forms (الأوزان العشرة).
 * Every slot uses radical placeholders ف (C1), ع (C2), ل (C3) and is piped
 * through phonology.ts to derive authentic surface forms algorithmically.
 */
export const VERB_FORMS_I_TO_X: FormTemplateSpec[] = [
  {
    form: 'I',
    arabicName: 'فَعَلَ',
    measureLabel: 'Form I (Base)',
    semanticRole: 'Base action / state',
    pastActive: 'فَعَلَ',
    pastPassive: 'فُعِلَ',
    presentActive: 'يَفْعُلُ',
    presentPassive: 'يُفْعَلُ',
    activeParticiple: 'فَاعِل',
    passiveParticiple: 'مَفْعُول',
    masdar: 'فَعْل',
  },
  {
    form: 'II',
    arabicName: 'فَعَّلَ',
    measureLabel: 'Form II (Intensive / Causative)',
    semanticRole: 'Causative / intensive (e.g. عَلَّمَ teach)',
    pastActive: 'فَعَّلَ',
    pastPassive: 'فُعِّلَ',
    presentActive: 'يُفَعِّلُ',
    presentPassive: 'يُفَعَّلُ',
    activeParticiple: 'مُفَعِّل',
    passiveParticiple: 'مُفَعَّل',
    masdar: 'تَفْعِيل',
  },
  {
    form: 'III',
    arabicName: 'فَاعَلَ',
    measureLabel: 'Form III (Associative)',
    semanticRole: 'Reciprocal / directed action (e.g. كَاتَبَ correspond)',
    pastActive: 'فَاعَلَ',
    pastPassive: 'فُوعِلَ',
    presentActive: 'يُفَاعِلُ',
    presentPassive: 'يُفَاعَلُ',
    activeParticiple: 'مُفَاعِل',
    passiveParticiple: 'مُفَاعَل',
    masdar: 'مُفَاعَلَة',
  },
  {
    form: 'IV',
    arabicName: 'أَفْعَلَ',
    measureLabel: 'Form IV (Causative)',
    semanticRole: 'Causative / declarative (e.g. أَعْلَمَ inform)',
    pastActive: 'أَفْعَلَ',
    pastPassive: 'أُفْعِلَ',
    presentActive: 'يُفْعِلُ',
    presentPassive: 'يُفْعَلُ',
    activeParticiple: 'مُفْعِل',
    passiveParticiple: 'مُفْعَل',
    masdar: 'إِفْعَال',
  },
  {
    form: 'V',
    arabicName: 'تَفَعَّلَ',
    measureLabel: 'Form V (Reflexive of II)',
    semanticRole: 'Reflexive / gradual (e.g. تَعَلَّمَ learn)',
    pastActive: 'تَفَعَّلَ',
    pastPassive: 'تُفُعِّلَ',
    presentActive: 'يَتَفَعَّلُ',
    presentPassive: 'يُتَفَعَّلُ',
    activeParticiple: 'مُتَفَعِّل',
    passiveParticiple: 'مُتَفَعَّل',
    masdar: 'تَفَعُّل',
  },
  {
    form: 'VI',
    arabicName: 'تَفَاعَلَ',
    measureLabel: 'Form VI (Mutual / Reciprocal)',
    semanticRole: 'Mutual action (e.g. تَكَاتَبَ write each other)',
    pastActive: 'تَفَاعَلَ',
    pastPassive: 'تُفُوعِلَ',
    presentActive: 'يَتَفَاعَلُ',
    presentPassive: 'يُتَفَاعَلُ',
    activeParticiple: 'مُتَفَاعِل',
    passiveParticiple: 'مُتَفَاعَل',
    masdar: 'تَفَاعُل',
  },
  {
    form: 'VII',
    arabicName: 'اِنْفَعَلَ',
    measureLabel: 'Form VII (Mediative / Passive-like)',
    semanticRole: 'Intransitive result (e.g. اِنْكَسَرَ broke)',
    pastActive: 'اِنْفَعَلَ',
    pastPassive: 'اُنْفُعِلَ',
    presentActive: 'يَنْفَعِلُ',
    presentPassive: 'يُنْفَعَلُ',
    activeParticiple: 'مُنْفَعِل',
    passiveParticiple: 'مُنْفَعَل',
    masdar: 'اِنْفِعَال',
  },
  {
    form: 'VIII',
    arabicName: 'اِفْتَعَلَ',
    measureLabel: 'Form VIII (Reflexive / Effort)',
    semanticRole: 'Reflexive / concerted effort (e.g. اِجْتَهَدَ strive)',
    pastActive: 'اِفْتَعَلَ',
    pastPassive: 'اُفْتُعِلَ',
    presentActive: 'يَفْتَعِلُ',
    presentPassive: 'يُفْتَعَلُ',
    activeParticiple: 'مُفْتَعِل',
    passiveParticiple: 'مُفْتَعَل',
    masdar: 'اِفْتِعَال',
  },
  {
    form: 'IX',
    arabicName: 'اِفْعَلَّ',
    measureLabel: 'Form IX (Color / Quality)',
    semanticRole: 'Becoming a color/quality (e.g. اِحْمَرَّ redden)',
    pastActive: 'اِفْعَلَّ',
    pastPassive: 'اِفْعَلَّ',
    presentActive: 'يَفْعَلُّ',
    presentPassive: 'يَفْعَلُّ',
    activeParticiple: 'مُفْعَلّ',
    passiveParticiple: 'مُفْعَلّ',
    masdar: 'اِفْعِلَال',
  },
  {
    form: 'X',
    arabicName: 'اِسْتَفْعَلَ',
    measureLabel: 'Form X (Seeking / Requestative)',
    semanticRole: 'Seeking / considering (e.g. اِسْتَخْرَجَ extract)',
    pastActive: 'اِسْتَفْعَلَ',
    pastPassive: 'اُسْتُفْعِلَ',
    presentActive: 'يَسْتَفْعِلُ',
    presentPassive: 'يُسْتَفْعَلُ',
    activeParticiple: 'مُسْتَفْعِل',
    passiveParticiple: 'مُسْتَفْعَل',
    masdar: 'اِسْتِفْعَال',
  },
];

interface NominalTemplateSpec {
  pattern: string;
  label: string;
  defaultGender: Gender;
  caseType: CaseMarkingType;
  defaultHuman?: boolean;
}

/**
 * Additional productive Classical/MSA nominal templates beyond Form I–X participles/masdars
 * (e.g. كِتَاب = فِعَال, سُؤَال = فُعَال, فَلَّاح = فَعَّال, كَرِيم/جَدِيد = فَعِيل, مَكْتَب = مَفْعَل, مَدْرَسَة = مَفْعَلَة, عِلْم = فِعْل).
 */
export const PRODUCTIVE_NOMINAL_TEMPLATES: NominalTemplateSpec[] = [
  { pattern: 'فِعَال', label: 'Noun (فِعَال e.g. كِتَاب)', defaultGender: 'M', caseType: 'explicit' },
  { pattern: 'فُعَال', label: 'Noun/Verbal Noun (فُعَال e.g. سُؤَال)', defaultGender: 'M', caseType: 'explicit' },
  { pattern: 'فَعَال', label: 'Abstract/Concrete Noun (فَعَال e.g. سَلَام)', defaultGender: 'M', caseType: 'explicit' },
  { pattern: 'فَعَّال', label: 'Intensive/Profession Noun (فَعَّال e.g. فَلَّاح)', defaultGender: 'M', caseType: 'explicit', defaultHuman: true },
  { pattern: 'فَعِيل', label: 'Adjective/Noun (فَعِيل e.g. كَرِيم)', defaultGender: 'M', caseType: 'explicit' },
  { pattern: 'فَعُول', label: 'Intensive Adjective (فَعُول e.g. كَسُول/صَبُور)', defaultGender: 'M', caseType: 'explicit' },
  { pattern: 'فِعْل', label: 'Maṣdar/Noun (فِعْل e.g. عِلْم)', defaultGender: 'M', caseType: 'explicit' },
  { pattern: 'فُعْل', label: 'Maṣdar/Noun (فُعْل e.g. حُكْم/نُور)', defaultGender: 'M', caseType: 'explicit' },
  { pattern: 'فَعَل', label: 'Noun (فَعَل e.g. عَمَل)', defaultGender: 'M', caseType: 'explicit' },
  { pattern: 'فَعَالَة', label: 'Abstract Noun (فَعَالَة e.g. كِتَابَة)', defaultGender: 'F', caseType: 'explicit' },
  { pattern: 'فُعُولَة', label: 'Maṣdar (فُعُولَة e.g. حُكُومَة/سُهُولَة)', defaultGender: 'F', caseType: 'explicit' },
  { pattern: 'فَعُولَة', label: 'Noun (فَعُولَة e.g. ضَرُورَة)', defaultGender: 'F', caseType: 'explicit' },
  { pattern: 'مَفْعَل', label: 'Noun of Place (مَفْعَل e.g. مَكْتَب)', defaultGender: 'M', caseType: 'explicit' },
  { pattern: 'مَفْعِل', label: 'Noun of Place (مَفْعِل e.g. مَجْلِس)', defaultGender: 'M', caseType: 'explicit' },
  { pattern: 'مَفْعَلَة', label: 'Noun of Place F (مَفْعَلَة e.g. مَدْرَسَة)', defaultGender: 'F', caseType: 'explicit' },
  { pattern: 'فِعَالَة', label: 'Profession/Action (فِعَالَة e.g. قِرَاءَة)', defaultGender: 'F', caseType: 'explicit' },
  { pattern: 'فَعْلَى', label: 'Maqsur Fem (فَعْلَى e.g. سَلْمَى)', defaultGender: 'F', caseType: 'taqdiri' },
];

export interface BrokenPluralTemplateSpec {
  pattern: string;
  label: string;
  isDiptote: boolean;
  /** Default humanness when no explicit ontology subsumption overrides it */
  defaultHuman: boolean;
}

/**
 * 7 high-frequency Classical/MSA Broken Plural templates (جمع التكسير).
 * Indexed bidirectionally across analysis (`analyzeTokenMorphology` / `fstAnalyze`)
 * and synthesis (`fstGenerate`).
 */
export const BROKEN_PLURAL_TEMPLATES: BrokenPluralTemplateSpec[] = [
  { pattern: 'أَفْعَال', label: 'Broken Plural (أَفْعَال e.g. أَحْكَام/أَقْوَال)', isDiptote: false, defaultHuman: false },
  { pattern: 'فُعُول', label: 'Broken Plural (فُعُول e.g. دُرُوس/عُلُوم)', isDiptote: false, defaultHuman: false },
  { pattern: 'فُعُل', label: 'Broken Plural (فُعُل e.g. كُتُب/رُسُل)', isDiptote: false, defaultHuman: false },
  { pattern: 'فُعَّال', label: 'Broken Plural Human (فُعَّال e.g. طُلَّاب/كُتَّاب)', isDiptote: false, defaultHuman: true },
  { pattern: 'فُعَلَاء', label: 'Broken Plural Human Diptote (فُعَلَاء e.g. عُلَمَاء)', isDiptote: true, defaultHuman: true },
  { pattern: 'فَعَائِل', label: 'Broken Plural Diptote (فَعَائِل e.g. رَسَائِل)', isDiptote: true, defaultHuman: false },
  { pattern: 'مَفَاعِيل', label: 'Broken Plural Diptote (مَفَاعِيل e.g. مَكَاتِيب)', isDiptote: true, defaultHuman: false },
];

export interface FormParadigm {
  root: string;
  rootClass: RootClass;
  form: VerbFormId;
  arabicName: string;
  semanticRole: string;
  pastActive: PhonologyRewriteResult;
  pastPassive: PhonologyRewriteResult;
  presentActive: PhonologyRewriteResult;
  presentPassive: PhonologyRewriteResult;
  activeParticiple: PhonologyRewriteResult;
  passiveParticiple: PhonologyRewriteResult;
  masdar: PhonologyRewriteResult;
}

export interface InflectedNominalForm {
  surface: string;
  bare: string;
  gender: Gender;
  number: GrammaticalNumber;
  case: GrammaticalCase;
  definite: boolean;
  hasTanwin: boolean;
  inflectionLabel: string;
}

export interface MorphologicalAnalysis {
  surface: string;
  root: string;
  rootClass: RootClass;
  pattern: string;
  verbForm: VerbFormId;
  slot: MorphSlot;
  pos: PartOfSpeech;
  gender: Gender;
  number: GrammaticalNumber;
  case: GrammaticalCase;
  case_type: CaseMarkingType;
  definite: boolean;
  hasTanwin: boolean;
  clitics: CliticSegmentation;
  phonologyTrace: PhonologyRuleTrace[];
  inflectionLabel: string;
  isBrokenPlural?: boolean;
  isDiptote?: boolean;
  isHuman?: boolean;
}

/**
 * Normalizes hamza-seat spelling on alif for bare skeleton lookup (أ/إ/آ -> ا),
 * while keeping diacritics out.
 */
export function normalizeSkeleton(word: string): string {
  return stripDiacritics(word)
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ة');
}

export function splitRootRadicals(root: string): [string, string, string] | null {
  const parts = root.split('-').map((p) => p.trim()).filter(Boolean);
  if (parts.length !== 3) return null;
  return [parts[0], parts[1], parts[2]];
}

/**
 * Substitutes ف/ع/ل slots in a template with radicals [c1, c2, c3].
 */
export function applyTemplate(template: string, radicals: [string, string, string]): string {
  const [c1, c2, c3] = radicals;
  let out = '';
  for (const ch of template) {
    if (ch === 'ف') out += c1;
    else if (ch === 'ع') out += c2;
    else if (ch === 'ل') out += c3;
    else out += ch;
  }
  return out;
}

/**
 * Synthesizes the complete paradigm for any triliteral root across any Verb Form I–X,
 * routing every underlying template through the deterministic phonology engine.
 */
export function synthesizeFormParadigm(
  rootStr: string,
  form: VerbFormId
): FormParadigm | null {
  const radicals = splitRootRadicals(rootStr);
  if (!radicals) return null;
  const spec = VERB_FORMS_I_TO_X.find((f) => f.form === form);
  if (!spec) return null;

  const derive = (tmpl: string, slot: MorphSlot) =>
    applyPhonologicalRewrites(applyTemplate(tmpl, radicals), radicals, { form, slot });

  return {
    root: rootStr,
    rootClass: classifyRoot(radicals),
    form,
    arabicName: spec.arabicName,
    semanticRole: spec.semanticRole,
    pastActive: derive(spec.pastActive, 'past_active_3ms'),
    pastPassive: derive(spec.pastPassive, 'past_passive_3ms'),
    presentActive: derive(spec.presentActive, 'present_active_3ms'),
    presentPassive: derive(spec.presentPassive, 'present_passive_3ms'),
    activeParticiple: derive(spec.activeParticiple, 'active_participle'),
    passiveParticiple: derive(spec.passiveParticiple, 'passive_participle'),
    masdar: derive(spec.masdar, 'masdar'),
  };
}

/**
 * Generates all 10 Verb Form paradigms (I–X) for a triliteral root.
 */
export function synthesizeAllTenForms(rootStr: string): FormParadigm[] {
  const out: FormParadigm[] = [];
  for (const spec of VERB_FORMS_I_TO_X) {
    const p = synthesizeFormParadigm(rootStr, spec.form);
    if (p) out.push(p);
  }
  return out;
}

/**
 * Inflects a nominal/participial stem across Singular, Dual (انِ/يْنِ),
 * Sound Masculine Plural (ونَ/ينَ), and Sound Feminine Plural (اتٌ/اتٍ) with
 * proper case & definiteness markings.
 */
export function inflectNominalStem(
  baseStem: string,
  options: {
    gender: Gender;
    number: GrammaticalNumber;
    case: GrammaticalCase;
    definite: boolean;
  }
): InflectedNominalForm {
  const prefix = options.definite ? 'الْ' : '';
  const hasTaaMarbuta = baseStem.endsWith('ة');
  const bareBase = hasTaaMarbuta ? baseStem.slice(0, -1) : baseStem;
  let stemOut = '';
  let hasTanwin = false;
  let label = '';

  if (options.number === 'SG') {
    const stem =
      options.gender === 'F' && !hasTaaMarbuta ? `${baseStem}\u064Eة` : baseStem;
    if (options.definite) {
      const endV = options.case === 'Nom' ? '\u064F' : options.case === 'Acc' ? '\u064E' : '\u0650';
      stemOut = `${prefix}${stem}${endV}`;
      hasTanwin = false;
    } else {
      hasTanwin = true;
      if (options.case === 'Nom') {
        stemOut = `${stem}\u064C`;
      } else if (options.case === 'Acc') {
        stemOut = stem.endsWith('ة') ? `${stem}\u064B` : `${stem}\u064Bا`;
      } else {
        stemOut = `${stem}\u064D`;
      }
    }
    label = `Singular ${options.gender} ${options.case}`;
  } else if (options.number === 'DU') {
    const stem = options.gender === 'F' ? `${bareBase}\u064Eت` : bareBase;
    const suffix = options.case === 'Nom' ? '\u064Eان\u0650' : '\u064Eي\u0652ن\u0650';
    stemOut = `${prefix}${stem}${suffix}`;
    hasTanwin = false;
    label = `Dual ${options.gender} ${options.case} (${options.case === 'Nom' ? 'انِ' : 'يْنِ'})`;
  } else {
    // PL
    if (options.gender === 'F') {
      const endV =
        options.case === 'Nom'
          ? options.definite
            ? '\u064F'
            : '\u064C'
          : options.definite
            ? '\u0650'
            : '\u064D';
      hasTanwin = !options.definite;
      stemOut = `${prefix}${bareBase}\u064Eات${endV}`;
      label = `Sound Fem. Plural ${options.case} (${options.case === 'Nom' ? 'اتُ/اتٌ' : 'اتِ/اتٍ'})`;
    } else {
      const suffix = options.case === 'Nom' ? '\u064Fون\u064E' : '\u0650ين\u064E';
      stemOut = `${prefix}${bareBase}${suffix}`;
      hasTanwin = false;
      label = `Sound Masc. Plural ${options.case} (${options.case === 'Nom' ? 'ونَ' : 'ينَ'})`;
    }
  }

  return {
    surface: stemOut,
    bare: stripDiacritics(stemOut),
    gender: options.gender,
    number: options.number,
    case: options.case,
    definite: options.definite,
    hasTanwin,
    inflectionLabel: label,
  };
}

// =========================================================================
// FAST INDEXED REVERSE MORPHOLOGICAL ANALYZER
// =========================================================================

interface IndexedStemEntry {
  root: string;
  rootClass: RootClass;
  pattern: string;
  verbForm: VerbFormId;
  slot: MorphSlot;
  pos: PartOfSpeech;
  gender: Gender;
  number: GrammaticalNumber;
  caseType: CaseMarkingType;
  fixedCase?: GrammaticalCase;
  surfaceCanonical: string;
  phonologyTrace: PhonologyRuleTrace[];
  inflectionLabel: string;
  /** True if this stem can take nominal gender/number/case endings */
  isNominalStem: boolean;
  isBrokenPlural?: boolean;
  isDiptote?: boolean;
  defaultHuman?: boolean;
}

export interface CorpusMorphIndex {
  signature: string;
  verbMap: Map<string, IndexedStemEntry[]>;
  nounStemMap: Map<string, IndexedStemEntry[]>;
  buildMs: number;
  rootCount: number;
}

let cachedIndex: CorpusMorphIndex | null = null;

function pushToMap(map: Map<string, IndexedStemEntry[]>, key: string, entry: IndexedStemEntry) {
  const existing = map.get(key);
  if (existing) {
    // Deduplicate by (root, verbForm, pattern, slot, pos, gender, number)
    const dup = existing.some(
      (e) =>
        e.root === entry.root &&
        e.verbForm === entry.verbForm &&
        e.pattern === entry.pattern &&
        e.slot === entry.slot &&
        e.pos === entry.pos &&
        e.gender === entry.gender &&
        e.number === entry.number
    );
    if (!dup) existing.push(entry);
  } else {
    map.set(key, [entry]);
  }
}

function addVerbVariantsForRoot(
  verbMap: Map<string, IndexedStemEntry[]>,
  rootEntry: RootEntry,
  radicals: [string, string, string],
  bitmask: number
) {
  const rootClass = classifyRoot(radicals);

  for (const spec of VERB_FORMS_I_TO_X) {
    if ((bitmask & FORM_BIT[spec.form]) === 0) continue;
    // Past active 3ms, 3fs, 3md, 3mp
    const pastSlots: Array<{
      tmpl: string;
      slot: MorphSlot;
      gender: Gender;
      number: GrammaticalNumber;
      label: string;
    }> = [
      { tmpl: spec.pastActive, slot: 'past_active_3ms', gender: 'M', number: 'SG', label: `Form ${spec.form} Past 3ms` },
      { tmpl: `${spec.pastActive}تْ`, slot: 'past_active_3fs', gender: 'F', number: 'SG', label: `Form ${spec.form} Past 3fs` },
      { tmpl: `${spec.pastActive}ا`, slot: 'past_active_3md', gender: 'M', number: 'DU', label: `Form ${spec.form} Past 3md` },
      {
        tmpl: `${spec.pastActive.replace(/\u064E$/, '\u064F')}وا`,
        slot: 'past_active_3mp',
        gender: 'M',
        number: 'PL',
        label: `Form ${spec.form} Past 3mp`,
      },
      { tmpl: spec.pastPassive, slot: 'past_passive_3ms', gender: 'M', number: 'SG', label: `Form ${spec.form} Past Passive 3ms` },
      { tmpl: `${spec.pastPassive}تْ`, slot: 'past_passive_3fs', gender: 'F', number: 'SG', label: `Form ${spec.form} Past Passive 3fs` },
    ];

    for (const ps of pastSlots) {
      const res = applyPhonologicalRewrites(applyTemplate(ps.tmpl, radicals), radicals, {
        form: spec.form,
        slot: ps.slot,
      });
      pushToMap(verbMap, normalizeSkeleton(res.surface), {
        root: rootEntry.root,
        rootClass,
        pattern: spec.arabicName,
        verbForm: spec.form,
        slot: ps.slot,
        pos: 'V',
        gender: ps.gender,
        number: ps.number,
        caseType: 'unmarked',
        fixedCase: 'None',
        surfaceCanonical: res.surface,
        phonologyTrace: res.rulesApplied,
        inflectionLabel: ps.label,
        isNominalStem: false,
      });
    }

    // Present active & passive (3ms, 3fs, jussive, subjunctive, dual, plural)
    let presStem3ms = spec.presentActive;
    if (spec.form === 'I') {
      if (rootEntry.jussive_vowel === 'kasra') presStem3ms = 'يَفْعِلُ';
      else if (rootEntry.jussive_vowel === 'fatha') presStem3ms = 'يَفْعَلُ';
    }
    const presStem3fs = presStem3ms.replace(/^ي/, 'ت');
    const presJuss3ms = presStem3ms.replace(/\u064F$/, '\u0652');
    const presJuss3fs = presStem3fs.replace(/\u064F$/, '\u0652');
    const presSubj3ms = presStem3ms.replace(/\u064F$/, '\u064E');
    const presSubj3fs = presStem3fs.replace(/\u064F$/, '\u064E');
    const presDual = presStem3ms.replace(/\u064F$/, '\u064Eان\u0650');
    const presPlural = presStem3ms.replace(/\u064F$/, '\u064Fون\u064E');
    const presPass3fs = spec.presentPassive.replace(/^ي/, 'ت');

    const presSlots: Array<{
      tmpl: string;
      slot: MorphSlot;
      gender: Gender;
      number: GrammaticalNumber;
      label: string;
    }> = [
      { tmpl: presStem3ms, slot: 'present_active_3ms', gender: 'M', number: 'SG', label: `Form ${spec.form} Present 3ms` },
      { tmpl: presStem3fs, slot: 'present_active_3fs', gender: 'F', number: 'SG', label: `Form ${spec.form} Present 3fs` },
      { tmpl: presJuss3ms, slot: 'present_active_jussive_3ms', gender: 'M', number: 'SG', label: `Form ${spec.form} Jussive 3ms` },
      { tmpl: presJuss3fs, slot: 'present_active_jussive_3fs', gender: 'F', number: 'SG', label: `Form ${spec.form} Jussive 3fs` },
      { tmpl: presSubj3ms, slot: 'present_active_subjunctive_3ms', gender: 'M', number: 'SG', label: `Form ${spec.form} Subjunctive 3ms` },
      { tmpl: presSubj3fs, slot: 'present_active_subjunctive_3fs', gender: 'F', number: 'SG', label: `Form ${spec.form} Subjunctive 3fs` },
      { tmpl: presDual, slot: 'present_active_3md', gender: 'M', number: 'DU', label: `Form ${spec.form} Present 3md` },
      { tmpl: presPlural, slot: 'present_active_3mp', gender: 'M', number: 'PL', label: `Form ${spec.form} Present 3mp` },
      { tmpl: spec.presentPassive, slot: 'present_passive_3ms', gender: 'M', number: 'SG', label: `Form ${spec.form} Present Passive 3ms` },
      { tmpl: presPass3fs, slot: 'present_passive_3fs', gender: 'F', number: 'SG', label: `Form ${spec.form} Present Passive 3fs` },
    ];

    for (const prs of presSlots) {
      const res = applyPhonologicalRewrites(applyTemplate(prs.tmpl, radicals), radicals, {
        form: spec.form,
        slot: prs.slot,
      });
      pushToMap(verbMap, normalizeSkeleton(res.surface), {
        root: rootEntry.root,
        rootClass,
        pattern: spec.presentActive,
        verbForm: spec.form,
        slot: prs.slot,
        pos: 'V',
        gender: prs.gender,
        number: prs.number,
        caseType: 'unmarked',
        fixedCase: 'None',
        surfaceCanonical: res.surface,
        phonologyTrace: res.rulesApplied,
        inflectionLabel: prs.label,
        isNominalStem: false,
      });
    }

    // Doubled Form I imperfect stem vowel is a lexical class
    // (يَمُدُّ damma / يَتِمُّ kasra / يَعَضُّ fatha), not derivable
    // from the root. When the lexicon does not record jussive_vowel,
    // index all three licit vowels; context/attestation/user must
    // decide — never silently pick damma.
    if (spec.form === 'I' && radicals[1] === radicals[2] && !rootEntry.jussive_vowel) {
      for (const tmpl of ['يَفْعِلُ', 'تَفْعِلُ', 'يَفْعَلُ', 'تَفْعَلُ']) {
        const slot: MorphSlot = tmpl.startsWith('ي') ? 'present_active_3ms' : 'present_active_3fs';
        const res = applyPhonologicalRewrites(applyTemplate(tmpl, radicals), radicals, {
          form: spec.form, slot,
        });
        pushToMap(verbMap, normalizeSkeleton(res.surface), {
          root: rootEntry.root, rootClass, pattern: tmpl, verbForm: spec.form,
          slot, pos: 'V', gender: tmpl.startsWith('ي') ? 'M' : 'F', number: 'SG',
          caseType: 'unmarked', fixedCase: 'None', surfaceCanonical: res.surface,
          phonologyTrace: res.rulesApplied,
          inflectionLabel: `Form I Present doubled vowel variant (${tmpl})`,
          isNominalStem: false,
        });
      }
    }
  }
}

function addNominalStemsForRoot(
  nounStemMap: Map<string, IndexedStemEntry[]>,
  rootEntry: RootEntry,
  radicals: [string, string, string],
  bitmask: number
) {
  const rootClass = classifyRoot(radicals);

  for (const spec of VERB_FORMS_I_TO_X) {
    if ((bitmask & FORM_BIT[spec.form]) === 0) continue;
    const nominalSlots: Array<{
      tmpl: string;
      slot: MorphSlot;
      pattern: string;
      label: string;
    }> = [
      { tmpl: spec.activeParticiple, slot: 'active_participle', pattern: spec.activeParticiple, label: `Form ${spec.form} Active Participle` },
      { tmpl: spec.passiveParticiple, slot: 'passive_participle', pattern: spec.passiveParticiple, label: `Form ${spec.form} Passive Participle` },
      { tmpl: spec.masdar, slot: 'masdar', pattern: spec.masdar, label: `Form ${spec.form} Maṣdar` },
    ];

    for (const ns of nominalSlots) {
      const res = applyPhonologicalRewrites(applyTemplate(ns.tmpl, radicals), radicals, {
        form: spec.form,
        slot: ns.slot,
      });
      const defaultGender: Gender = res.surface.endsWith('ة') ? 'F' : 'M';
      pushToMap(nounStemMap, normalizeSkeleton(res.surface), {
        root: rootEntry.root,
        rootClass,
        pattern: ns.pattern,
        verbForm: spec.form,
        slot: ns.slot,
        pos: 'N',
        gender: defaultGender,
        number: 'SG',
        caseType: 'explicit',
        surfaceCanonical: res.surface,
        phonologyTrace: res.rulesApplied,
        inflectionLabel: ns.label,
        isNominalStem: true,
        defaultHuman: ns.slot === 'active_participle' ? true : rootEntry.human,
      });
    }
  }

  // Productive Hollow Form IV Active Participle Rule (أجوف أفعل -> مُفْعِل -> مُC1ِيC3, e.g. مُفِيد / مُقِيم / مُدِير):
  // Indexed algebraically via the hollow vowel-glide rule whenever Form IV wasn't already indexed above.
  if (rootClass === 'hollow' && (bitmask & FORM_BIT.IV) === 0) {
    const form4Spec = VERB_FORMS_I_TO_X.find((s) => s.form === 'IV');
    if (form4Spec) {
      const res = applyPhonologicalRewrites(
        applyTemplate(form4Spec.activeParticiple, radicals),
        radicals,
        { form: 'IV', slot: 'active_participle' }
      );
      pushToMap(nounStemMap, normalizeSkeleton(res.surface), {
        root: rootEntry.root,
        rootClass,
        pattern: form4Spec.activeParticiple,
        verbForm: 'IV',
        slot: 'active_participle',
        pos: 'N',
        gender: 'M',
        number: 'SG',
        caseType: 'explicit',
        surfaceCanonical: res.surface,
        phonologyTrace: res.rulesApplied,
        inflectionLabel: 'Form IV Hollow Active Participle (Productive)',
        isNominalStem: true,
        defaultHuman: rootEntry.human,
      });
    }
  }

  for (const nt of PRODUCTIVE_NOMINAL_TEMPLATES) {
    const res = applyPhonologicalRewrites(applyTemplate(nt.pattern, radicals), radicals, {
      form: 'I',
      slot: 'noun_template',
    });
    pushToMap(nounStemMap, normalizeSkeleton(res.surface), {
      root: rootEntry.root,
      rootClass,
      pattern: nt.pattern,
      verbForm: 'I',
      slot: 'noun_template',
      pos: 'N',
      gender: nt.defaultGender,
      number: 'SG',
      caseType: nt.caseType,
      surfaceCanonical: res.surface,
      phonologyTrace: res.rulesApplied,
      inflectionLabel: nt.label,
      isNominalStem: true,
      defaultHuman: nt.defaultHuman ?? rootEntry.human,
    });
  }

  // Index all 7 Classical/MSA Broken Plural templates (جمع التكسير)
  for (const bp of BROKEN_PLURAL_TEMPLATES) {
    const res = applyPhonologicalRewrites(applyTemplate(bp.pattern, radicals), radicals, {
      form: 'I',
      slot: 'broken_plural',
    });
    pushToMap(nounStemMap, normalizeSkeleton(res.surface), {
      root: rootEntry.root,
      rootClass,
      pattern: bp.pattern,
      verbForm: 'I',
      slot: 'broken_plural',
      pos: 'N',
      gender: 'M',
      number: 'PL',
      caseType: 'explicit',
      surfaceCanonical: res.surface,
      phonologyTrace: res.rulesApplied,
      inflectionLabel: bp.label,
      isNominalStem: true,
      isBrokenPlural: true,
      isDiptote: bp.isDiptote,
      defaultHuman: bp.defaultHuman,
    });
  }
}

export function getOrBuildMorphIndex(corpus: LexiconCorpus): CorpusMorphIndex {
  // Morph index depends only on roots (root/bitmask/jussive/human),
  // not proper_nouns: noun/attestation pack imports must not rebuild
  // it. Exact-equivalence: same entries, cache key narrowed to inputs.
  const sig = 'MORPH[' + corpus.roots
    .map((r) => `${r.root}:${r.bitmask10 ?? ''}:${r.jussive_vowel ?? ''}:${r.human ?? ''}`)
    .join('|') + ']';
  if (cachedIndex && cachedIndex.signature === sig) {
    return cachedIndex;
  }

  const t0 = performance.now();
  const verbMap = new Map<string, IndexedStemEntry[]>();
  const nounStemMap = new Map<string, IndexedStemEntry[]>();

  for (const rootEntry of corpus.roots) {
    const radicals = splitRootRadicals(rootEntry.root);
    if (!radicals) continue;
    const bitmask = getRootBitmask(rootEntry.root, rootEntry.bitmask10);
    addVerbVariantsForRoot(verbMap, rootEntry, radicals, bitmask);
    addNominalStemsForRoot(nounStemMap, rootEntry, radicals, bitmask);
  }

  const buildMs = Number(Math.max(0.01, performance.now() - t0).toFixed(2));
  cachedIndex = {
    signature: sig,
    verbMap,
    nounStemMap,
    buildMs,
    rootCount: corpus.roots.length,
  };
  return cachedIndex;
}

export function clearMorphIndexCache(): void {
  cachedIndex = null;
}

interface ParsedNominalEnding {
  stemSkeleton: string;
  genderOverride?: Gender;
  number: GrammaticalNumber;
  cases: GrammaticalCase[];
  hasTanwin: boolean;
  endingLabel: string;
}

/**
 * Extracts explicit nominal inflectional endings (Singular case/tanwīn, Feminine ة,
 * Dual انِ/يْنِ, Sound Masc. Plural ونَ/ينَ, Sound Fem. Plural اتٌ/اتٍ) from a clitic-peeled stem.
 */
function parseNominalEndings(stem: string, hasDefinite: boolean, forcesGenitive: boolean): ParsedNominalEnding[] {
  const out: ParsedNominalEnding[] = [];
  const bare = normalizeSkeleton(stem);

  // Detect explicit final case mark on stem
  const lastDiacMatch = stem.match(/([\u064B-\u0652\u0670]+)$/);
  const lastDiac = lastDiacMatch ? lastDiacMatch[1] : '';
  const hasTanwin = /[\u064B\u064C\u064D]/.test(lastDiac);

  const detectSingularCases = (diac: string, hasAlifTanwin: boolean): GrammaticalCase[] => {
    if (hasAlifTanwin || diac.includes('\u064B')) return ['Acc'];
    if (diac.includes('\u064C') || diac.includes('\u064F')) return ['Nom'];
    if (diac.includes('\u064D') || diac.includes('\u0650')) return ['Gen'];
    if (diac.includes('\u064E')) return ['Acc'];
    return forcesGenitive ? ['Gen'] : ['Nom', 'Acc', 'Gen'];
  };

  // 1. Sound Feminine Plural: ـاتُ/ـاتٌ (Nom), ـاتِ/ـاتٍ (Acc/Gen)
  if (bare.endsWith('ات') && bare.length >= 4) {
    const baseSkel = bare.slice(0, -2);
    let cases: GrammaticalCase[] = ['Nom', 'Acc', 'Gen'];
    if (lastDiac.includes('\u064F') || lastDiac.includes('\u064C')) {
      cases = ['Nom'];
    } else if (lastDiac.includes('\u0650') || lastDiac.includes('\u064D')) {
      cases = ['Acc', 'Gen'];
    } else if (forcesGenitive) {
      cases = ['Gen'];
    }
    out.push({
      stemSkeleton: baseSkel,
      genderOverride: 'F',
      number: 'PL',
      cases,
      hasTanwin: hasTanwin && !hasDefinite,
      endingLabel: 'Sound Fem. Plural (ـات)',
    });
    // Also try stem with ة restored (e.g. مَدْرَسَة -> مَدْرَسَات)
    out.push({
      stemSkeleton: `${baseSkel}ة`,
      genderOverride: 'F',
      number: 'PL',
      cases,
      hasTanwin: hasTanwin && !hasDefinite,
      endingLabel: 'Sound Fem. Plural (ـات)',
    });
  }

  // 2. Dual Feminine: ـتَانِ (Nom) / ـتَيْنِ (Acc/Gen)
  if (bare.endsWith('تان') && bare.length >= 5) {
    out.push({
      stemSkeleton: bare.slice(0, -3),
      genderOverride: 'F',
      number: 'DU',
      cases: ['Nom'],
      hasTanwin: false,
      endingLabel: 'Dual Fem. Nom (ـتَانِ)',
    });
  }
  if (bare.endsWith('تين') && bare.length >= 5) {
    out.push({
      stemSkeleton: bare.slice(0, -3),
      genderOverride: 'F',
      number: 'DU',
      cases: ['Acc', 'Gen'],
      hasTanwin: false,
      endingLabel: 'Dual Fem. Acc/Gen (ـتَيْنِ)',
    });
  }

  // 3. Dual Masculine: ـانِ (Nom) / ـيْنِ (Acc/Gen)
  if (bare.endsWith('ان') && bare.length >= 4) {
    out.push({
      stemSkeleton: bare.slice(0, -2),
      genderOverride: 'M',
      number: 'DU',
      cases: ['Nom'],
      hasTanwin: false,
      endingLabel: 'Dual Masc. Nom (ـانِ)',
    });
  }

  // 4. Sound Masculine Plural Nom: ـونَ
  if (bare.endsWith('ون') && bare.length >= 4) {
    out.push({
      stemSkeleton: bare.slice(0, -2),
      genderOverride: 'M',
      number: 'PL',
      cases: ['Nom'],
      hasTanwin: false,
      endingLabel: 'Sound Masc. Plural Nom (ـونَ)',
    });
  }

  // 5. Dual Masc. Acc/Gen (ـيْنِ) vs Sound Masc. Plural Acc/Gen (ـينَ)
  if (bare.endsWith('ين') && bare.length >= 4) {
    // Disambiguate using diacritics on ي and ن when present: يْنِ = Dual, ِينَ = Plural
    const isExplicitDual = /يْ/.test(stem) || /نِ$/.test(stem);
    const isExplicitPlural = /نَ$/.test(stem) && !/يْ/.test(stem);
    if (isExplicitDual || !isExplicitPlural) {
      out.push({
        stemSkeleton: bare.slice(0, -2),
        genderOverride: 'M',
        number: 'DU',
        cases: ['Acc', 'Gen'],
        hasTanwin: false,
        endingLabel: 'Dual Masc. Acc/Gen (ـيْنِ)',
      });
    }
    if (isExplicitPlural || !isExplicitDual) {
      out.push({
        stemSkeleton: bare.slice(0, -2),
        genderOverride: 'M',
        number: 'PL',
        cases: ['Acc', 'Gen'],
        hasTanwin: false,
        endingLabel: 'Sound Masc. Plural Acc/Gen (ـينَ)',
      });
    }
  }

  // 6. Indefinite accusative alif tanwīn: e.g., مُجْتَهِدًا / كِتَابًا / دَرْسًا (or bare orthographic مجتهدا / كتابا)
  if (/\u064Bا$/.test(stem) || /ا\u064B$/.test(stem)) {
    const trimmed = stem.replace(/\u064Bا$|ا\u064B$/, '');
    out.push({
      stemSkeleton: normalizeSkeleton(trimmed),
      number: 'SG',
      cases: ['Acc'],
      hasTanwin: true,
      endingLabel: 'Singular Acc Tanwīn (ـًا)',
    });
  } else if (
    !hasDefinite &&
    !forcesGenitive &&
    bare.endsWith('ا') &&
    bare.length >= 4 &&
    !/[\u064C\u064D\u064F\u0650\u0652]/.test(lastDiac)
  ) {
    const rawPreAlif = stem.replace(/ا[\u064B-\u0652\u0670]*$/, '');
    const preAlifDiac = (rawPreAlif.match(/([\u064B-\u0652\u0670]+)$/) ?? ['', ''])[1];
    const bareStem = bare.slice(0, -1);
    if (!/[\u064C\u064D\u064F\u0650\u0652]/.test(preAlifDiac) && !bareStem.endsWith('ة')) {
      out.push({
        stemSkeleton: bareStem,
        number: 'SG',
        cases: ['Acc'],
        hasTanwin: true,
        endingLabel: 'Singular Acc Tanwīn (ـًا)',
      });
    }
  }

  // 7. Singular Feminine with taa marbuta (ة)
  if (bare.endsWith('ة') && bare.length >= 3) {
    const cases = detectSingularCases(lastDiac, false);
    out.push({
      stemSkeleton: bare.slice(0, -1),
      genderOverride: 'F',
      number: 'SG',
      cases,
      hasTanwin,
      endingLabel: 'Singular Fem (ـة)',
    });
    // Also match templates that natively include ة (e.g. مَدْرَسَة / مُفَاعَلَة)
    out.push({
      stemSkeleton: bare,
      genderOverride: 'F',
      number: 'SG',
      cases,
      hasTanwin,
      endingLabel: 'Singular Fem Stem (ـة)',
    });
  }

  // 8. Singular base stem
  const baseCases = detectSingularCases(lastDiac, false);
  out.push({
    stemSkeleton: bare,
    number: 'SG',
    cases: baseCases,
    hasTanwin,
    endingLabel: 'Singular Base',
  });

  return out;
}

interface UnitSlot {
  letter: string;
  rawLetter: string;
  vowel: string | null;
  shadda: boolean;
}

const SHORT_VOWELS = new Set(['\u064E', '\u064F', '\u0650', '\u0652']);

function toUnitSlots(word: string): UnitSlot[] {
  const units: UnitSlot[] = [];
  for (const ch of word) {
    if (ch === '\u0651') {
      if (units.length > 0) units[units.length - 1].shadda = true;
      continue;
    }
    if (SHORT_VOWELS.has(ch)) {
      if (units.length > 0) units[units.length - 1].vowel = ch;
      continue;
    }
    if (ch === '\u0653') {
      if (units.length > 0) units[units.length - 1].vowel = '\u064E';
      continue;
    }
    if (/[\u064B-\u0655\u0670\u0640]/.test(ch)) {
      continue;
    }
    units.push({
      letter: ch.replace(/[أإآٱ]/g, 'ا'),
      rawLetter: ch,
      vowel: ch === 'آ' ? '\u064E' : null,
      shadda: false,
    });
  }
  return units;
}

/**
 * Checks whether a vocalized token's shaddas and internal vowels are compatible
 * with a canonical derived stem. Unvocalized input passes freely, while explicit
 * vocalization cleanly disambiguates Form I vs Form II (عَلَمَ vs عَلَّمَ),
 * Active vs Passive voice (كَتَبَ vs كُتِبَ), and Active vs Passive participles
 * (مُعَلِّم vs مُعَلَّم).
 */
function vowelsCompatible(
  inputStem: string,
  canonicalSurface: string,
  options?: { isNominal?: boolean; allowForm1PresC2?: boolean }
): boolean {
  const inputUnits = toUnitSlots(inputStem);
  const canonUnits = toUnitSlots(canonicalSurface);
  if (inputUnits.length !== canonUnits.length) return false;

  for (let i = 0; i < inputUnits.length; i++) {
    if (inputUnits[i].letter !== canonUnits[i].letter) return false;
  }

  const hasAnyDiacritic = inputUnits.some((u) => u.shadda || u.vowel !== null);
  if (!hasAnyDiacritic) return true;

  const lastIdx = inputUnits.length - 1;

  for (let i = 0; i < inputUnits.length; i++) {
    const inp = inputUnits[i];
    const can = canonUnits[i];

    // 1. Shadda parity on all letters:
    //    - Explicit user shadda is always a hard constraint (inp.shadda && !can.shadda -> reject)
    //    - If the user vocalized this letter (inp.vowel !== null), missing shadda distinguishes Form I vs II (عَلَمَ vs عَلَّمَ)
    //    - If the user left this letter completely unvoweled (partially voweled input like الطلابُ), allow matching geminate stems (طُلَّاب)
    if (inp.shadda && !can.shadda) {
      return false;
    }
    if (!inp.shadda && can.shadda && inp.vowel !== null) {
      return false;
    }

    // 2. Internal short vowel compatibility (skip final letter for nouns since final vowel is case inflection)
    const isFinalNominalLetter = Boolean(options?.isNominal) && i === lastIdx;
    if (isFinalNominalLetter) continue;

    // A vocalized hamza consonant (أُ / أِ / أَ) cannot match a bare long-vowel alif (ا) in a defective verb (e.g. قَرَأُ vs قَرَا)
    if ((inp.rawLetter === 'أ' || inp.rawLetter === 'إ') && can.rawLetter === 'ا' && inp.vowel !== null && can.vowel === null) {
      return false;
    }

    // Allow Form I present active C2 vowel flexibility (يَضْرِبُ / يَكْتُبُ / يَعْلَمُ)
    if (options?.allowForm1PresC2 && i === 2 && inp.vowel && inp.vowel !== '\u0652') {
      continue;
    }

    if (inp.vowel && can.vowel && inp.vowel !== can.vowel) {
      return false;
    }
  }

  return true;
}

/**
 * Full deterministic morphological analyzer combining:
 * 1. Clitic peeling (proclitics + enclitic pronouns)
 * 2. Verb Forms I–X (past/present active & passive, active/passive participles, masdar)
 * 3. Phonological rewrite engine (hollow, defective, assimilated, doubled, Form VIII ibdāl)
 * 4. Number & Gender inflection (Singular, Dual, Sound Masc. Plural, Sound Fem. Plural)
 */
export function analyzeTokenMorphology(
  rawToken: string,
  corpus: LexiconCorpus
): MorphologicalAnalysis[] {
  const index = getOrBuildMorphIndex(corpus);
  const hypotheses = peelCliticHypotheses(rawToken);
  const results: MorphologicalAnalysis[] = [];
  const dedup = new Set<string>();

  const pushResult = (item: MorphologicalAnalysis) => {
    const key = [
      item.root,
      item.verbForm,
      item.slot,
      item.pattern,
      item.pos,
      item.gender,
      item.number,
      item.case,
      item.definite,
      item.hasTanwin,
      item.clitics.proclitics.map((p) => p.bare).join('+'),
      item.clitics.enclitic?.bare ?? '',
    ].join('|');
    if (!dedup.has(key)) {
      dedup.add(key);
      results.push(item);
    }
  };

  for (const hyp of hypotheses) {
    const stemSkeleton = normalizeSkeleton(hyp.stem);

    // 1. Verb lookup (verbs cannot take الـ or preposition proclitics بِ/لِ/كَ in simple verbal analysis)
    if (!hyp.hasDefiniteArticle && !hyp.hasPrepositionProclitic) {
      const verbHits = index.verbMap.get(stemSkeleton);
      if (verbHits) {
        for (const hit of verbHits) {
          const allowForm1PresC2 =
            hit.verbForm === 'I' &&
            hit.rootClass === 'sound' &&
            hit.slot.startsWith('present_active');
          if (!vowelsCompatible(hyp.stem, hit.surfaceCanonical, { allowForm1PresC2 })) {
            continue;
          }
          pushResult({
            surface: hyp.original,
            root: hit.root,
            rootClass: hit.rootClass,
            pattern: hit.pattern,
            verbForm: hit.verbForm,
            slot: hit.slot,
            pos: 'V',
            gender: hit.gender,
            number: hit.number,
            case: 'None',
            case_type: 'unmarked',
            definite: false,
            hasTanwin: false,
            clitics: hyp,
            phonologyTrace: hit.phonologyTrace,
            inflectionLabel: hit.inflectionLabel,
          });
        }
      }
    }

    // 2. Nominal / Participial / Maṣdar lookup (supports all proclitics + possessive enclitics + SG/DU/PL)
    const isDefinite = hyp.hasDefiniteArticle || hyp.makesDefiniteByPossessive;
    const endingHypotheses = parseNominalEndings(hyp.stem, isDefinite, hyp.forcesGenitive);

    for (const end of endingHypotheses) {
      // Arabic rule: definite noun (with الـ or possessive enclitic) cannot carry tanwīn
      if (isDefinite && end.hasTanwin) continue;

      const nounHits = index.nounStemMap.get(end.stemSkeleton);
      if (!nounHits) continue;

      for (const hit of nounHits) {
        // Broken plurals only combine with base singular-style case endings (not sound plural/dual suffixes)
        if (hit.isBrokenPlural) {
          if (
            end.endingLabel !== 'Singular Base' &&
            end.endingLabel !== 'Singular Acc Tanwīn (ـًا)'
          ) {
            continue;
          }
          // Diptote broken plurals (فُعَلَاء, فَعَائِل, مَفَاعِيل) forbid tanwīn when indefinite
          if (hit.isDiptote && !isDefinite && end.hasTanwin) {
            continue;
          }
        }

        const finalGender: Gender = hit.isBrokenPlural
          ? 'M'
          : end.genderOverride ?? hit.gender;
        const finalNumber: GrammaticalNumber = hit.isBrokenPlural
          ? 'PL'
          : end.number;

        // Extract the vocalized prefix of hyp.stem matching the exact base letter count of hit.surfaceCanonical
        const canonUnitCount = toUnitSlots(hit.surfaceCanonical).length;
        const hypUnits = toUnitSlots(hyp.stem);
        const prefixSlice = hypUnits.slice(0, canonUnitCount);
        const reconstructedStem = prefixSlice
          .map((u) => u.letter + (u.shadda ? '\u0651' : '') + (u.vowel ?? ''))
          .join('');

        if (
          !vowelsCompatible(reconstructedStem, hit.surfaceCanonical, {
            isNominal: true,
          })
        ) {
          continue;
        }

        // Diptote indefinite case rule: fatha marks both Acc and Gen
        let rawCases = end.cases;
        if (hit.isDiptote && !isDefinite && rawCases.length === 1 && rawCases[0] === 'Acc') {
          rawCases = ['Acc', 'Gen'];
        }

        // Enforce preposition proclitic (بِ/لِ/كَ) -> Genitive only!
        const allowedCases = hyp.forcesGenitive
          ? rawCases.filter((c) => c === 'Gen')
          : rawCases;

        if (allowedCases.length === 0) continue;

        for (const c of allowedCases) {
          pushResult({
            surface: hyp.original,
            root: hit.root,
            rootClass: hit.rootClass,
            pattern: hit.pattern,
            verbForm: hit.verbForm,
            slot: hit.slot,
            pos: 'N',
            gender: finalGender,
            number: finalNumber,
            case: c,
            case_type: hit.caseType,
            definite: isDefinite,
            hasTanwin: end.hasTanwin,
            clitics: hyp,
            phonologyTrace: hit.phonologyTrace,
            inflectionLabel: hit.isBrokenPlural
              ? `${hit.inflectionLabel} · ${c}`
              : `${hit.inflectionLabel} · ${end.endingLabel}`,
            ...(hit.isBrokenPlural ? { isBrokenPlural: true } : {}),
            ...(hit.isDiptote ? { isDiptote: true } : {}),
            ...(typeof hit.defaultHuman === 'boolean' ? { isHuman: hit.defaultHuman } : {}),
          });
        }
      }
    }
  }

  // Sort results so fewer-clitic and exact-form analyses appear first
  results.sort((a, b) => {
    const cliticA = a.clitics.proclitics.length + (a.clitics.enclitic ? 1 : 0);
    const cliticB = b.clitics.proclitics.length + (b.clitics.enclitic ? 1 : 0);
    if (cliticA !== cliticB) return cliticA - cliticB;
    return a.verbForm.localeCompare(b.verbForm);
  });

  return results;
}
