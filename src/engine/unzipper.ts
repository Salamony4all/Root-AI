import {
  CaseMarkingType,
  computeCorpusSignature,
  extractRadicals,
  Gender,
  GrammaticalCase,
  LexiconCorpus,
  PartOfSpeech,
  PatternEntry,
  ProperNounEntry,
  RootEntry,
} from './lexicon';
import { CliticSegmentation, peelCliticHypotheses } from './clitics';
import { deriveHumannessFromOntology } from './arabicOntology';
import { analyzeTokenMorphology, GrammaticalNumber } from './morphology';
import { PhonologyRuleTrace, VerbFormId } from './phonology';

export interface ArabicCharUnit {
  letter: string;
  vowel: string | null;
  shadda: boolean;
}

export interface CandidateTuple {
  surface: string;
  root: string;
  pattern: string;
  pos: PartOfSpeech;
  gender: Gender;
  case: GrammaticalCase;
  case_type: CaseMarkingType;
  definite: boolean;
  role: string;
  gloss: string;
  /** Grammatical number (defaults to 'SG' when omitted) */
  number?: GrammaticalNumber;
  /** True when explicit tanwīn (ٌ / ً / ٍ) was detected on surface */
  hasTanwin?: boolean;
  /** Arabic Verb Form I–X when derived via morphological engine */
  verbForm?: VerbFormId;
  /** Arabic verbal mood (past / indicative / jussive / subjunctive) */
  mood?: 'past' | 'indicative' | 'jussive' | 'subjunctive' | 'imperative';
  /** Case-flipping nominal, relative, demonstrative, or conjunction operator family */
  operatorFamily?: 'KANA' | 'INNA' | 'REL' | 'DEM' | 'CONJ';
  /** Attached proclitics & enclitic pronoun metadata */
  clitics?: CliticSegmentation;
  /** Step-by-step phonological rewrite trace (iʿlāl / ibdāl / idghām) */
  phonologyTrace?: PhonologyRuleTrace[];
  /** True when derived from one of the 7 Classical Arabic broken plural templates (جمع التكسير) */
  isBrokenPlural?: boolean;
  /** Humanness feature ([+human] / [-human]) derived from Arabic Ontology IS_A ⊑ إِنْسَان */
  isHuman?: boolean;
  isPassive?: boolean;
}

export interface UnzippedToken {
  index: number;
  surface: string;
  strippedDefinite: boolean;
  isMaqsurSurface: boolean;
  candidates: CandidateTuple[];
}

export interface SynthesisResult {
  word: string;
  root: string;
  radicals: [string, string, string];
  pattern: string;
  vowel_template: string;
  pos: PartOfSpeech;
  gender: Gender;
  role: string;
  is_maqsur: boolean;
  structural_meaning: string;
  slots: Array<{ slot: 'C1' | 'C2' | 'C3'; radical: string; patternLetter: 'ف' | 'ع' | 'ل' }>;
}

const SHADDA = '\u0651';
const VOWEL_MARKS = new Set<string>([
  '\u064B', // Fathatan ً
  '\u064C', // Dammatan ٌ
  '\u064D', // Kasratan ٍ
  '\u064E', // Fatha َ
  '\u064F', // Damma ُ
  '\u0650', // Kasra ِ
  '\u0652', // Sukun ْ
]);
const OTHER_DIACRITICS = new Set<string>([
  '\u0653', // Maddah
  '\u0654', // Hamza above
  '\u0655', // Hamza below
  '\u0670', // Dagger alif
  '\u0640', // Tatweel
]);

// The 14 classical Arabic sun letters (ḥurūf shamsiyyah) that assimilate ل of الـ
const SUN_LETTERS = new Set<string>([
  'ت', 'ث', 'د', 'ذ', 'ر', 'ز', 'س', 'ش', 'ص', 'ض', 'ط', 'ظ', 'ل', 'ن',
]);

/**
 * Parses an Arabic word into base consonant/long-vowel units with normalized
 * diacritic metadata so combining order (shadda+vowel vs vowel+shadda) never causes false mismatches.
 */
export function parseArabicUnits(word: string): ArabicCharUnit[] {
  const units: ArabicCharUnit[] = [];
  for (const ch of word.trim()) {
    if (ch === SHADDA) {
      if (units.length > 0) {
        units[units.length - 1].shadda = true;
      }
      continue;
    }
    if (VOWEL_MARKS.has(ch)) {
      if (units.length > 0) {
        units[units.length - 1].vowel = ch;
      }
      continue;
    }
    if (OTHER_DIACRITICS.has(ch)) {
      continue;
    }
    units.push({
      letter: ch,
      vowel: null,
      shadda: false,
    });
  }
  return units;
}

/**
 * Strips all tashkeel diacritics from an Arabic string.
 */
export function stripDiacritics(word: string): string {
  return parseArabicUnits(word)
    .map((u) => u.letter)
    .join('');
}

// ---------------------------------------------------------------------------
// Algebraic root extraction for productive shapes (nisba, broken plurals,
// sound plurals, duals, weak/hollow stems). The beam generates these shapes
// by rule, so re-analysis must recover the root by the same algebra instead
// of returning NON-DERIVED. Weak-radical selection (و vs ي) is decided by
// corpus root attestation: the attested alternative wins; when both or
// neither are attested, the pattern default applies. Extraction never
// invents a root for a shape no template licenses (quadriliterals and
// foreign stems stay NON-DERIVED).
// ---------------------------------------------------------------------------

const corpusRootSetCache = new WeakMap<LexiconCorpus, Set<string>>();
function corpusRootSet(corpus: LexiconCorpus): Set<string> {
  let set = corpusRootSetCache.get(corpus);
  if (!set) {
    // Attested roots: root inventory plus roots carried by noun entries
    // (سنة carries س-ن-و even when the root table omits it).
    set = new Set([
      ...corpus.roots.map((r) => r.root),
      ...corpus.proper_nouns.flatMap((n) => (n.root ? [n.root] : [])),
    ]);
    corpusRootSetCache.set(corpus, set);
  }
  return set;
}

function normRadical(ch: string): string {
  if ('أإآٱ'.includes(ch)) return 'أ';
  if (ch === 'ؤ' || ch === 'ئ') return 'أ';
  if (ch === 'ى') return 'ي';
  return ch;
}

function makeRoot(a: string, b: string, c: string): string {
  return `${normRadical(a)}-${normRadical(b)}-${normRadical(c)}`;
}

/** Hollow/weak medial: C1-و-C3 vs C1-ي-C3 by corpus attestation. */
function weakMedialRoot(c1: string, c3: string, corpus: LexiconCorpus, prefer: 'و' | 'ي' = 'و'): string {
  const roots = corpusRootSet(corpus);
  const w = makeRoot(c1, 'و', c3);
  const y = makeRoot(c1, 'ي', c3);
  const hasW = roots.has(w);
  const hasY = roots.has(y);
  if (hasW && !hasY) return w;
  if (hasY && !hasW) return y;
  return prefer === 'و' ? w : y;
}

/** Final-weak: C1-C2-و vs C1-C2-ي by corpus attestation. */
function weakFinalRoot(c1: string, c2: string, corpus: LexiconCorpus, prefer: 'و' | 'ي' = 'ي'): string {
  const roots = corpusRootSet(corpus);
  const w = makeRoot(c1, c2, 'و');
  const y = makeRoot(c1, c2, 'ي');
  const hasW = roots.has(w);
  const hasY = roots.has(y);
  if (hasW && !hasY) return w;
  if (hasY && !hasW) return y;
  return prefer === 'و' ? w : y;
}

/**
 * Recover the triliteral root from a bare (unvoweled, article-stripped)
 * stem by pattern-template algebra. `surface` (vocalized, optional)
 * disambiguates gemination shapes (فَيْعِل جَيِّد, doubled-final الْحَقّ).
 * Returns 'NON-DERIVED' when no template licenses the shape.
 */
export function extractRootFromBareStem(bareInput: string, corpus: LexiconCorpus, surface?: string): string {
  let s = bareInput.replace(/^ال/, '').replace(/(.)آ/g, '$1ا');
  // Weak-final residue algebra (no lookup map): a stem reduced to two
  // radicals after stripping hamzat al-wasl and the feminine ت marker
  // recovers its final weak radical by corpus attestation
  // (سنتين <- سن + و, الاثنين <- ا+ثن + ي, اثنتين <- ا+ثن+ت + ي).
  // Attestation-gated: unlicensed residues stay NON-DERIVED below.
  {
    const residue = s.replace(/^ا(?=..$|..ت$)/, '').replace(/(?<=..)ت$/, '');
    if (residue.length === 2) {
      const roots = corpusRootSet(corpus);
      const w = makeRoot(residue[0], residue[1], 'و');
      const y = makeRoot(residue[0], residue[1], 'ي');
      if (roots.has(w) || roots.has(y)) return weakFinalRoot(residue[0], residue[1], corpus, 'و');
    }
  }
  // Feminine ة is inflectional for root purposes (حالة <- حال, مدرسة <- مدرس),
  // except when it is the only thing making the stem triliteral-shaped.
  if (s.endsWith('ة') && s.length >= 4) s = s.slice(0, -1);
  const surf = surface ?? '';
  let m: RegExpMatchArray | null;
  if (s.length >= 4 && s.endsWith('ي') && !/^ت..ي$/.test(s) && /ي[\u064B-\u0650]?\u0651/.test(surf)) {
    const rest = extractRootFromBareStem(s.slice(0, -1), corpus, surf);
    if (rest !== 'NON-DERIVED') return rest;
  }

  // فَيْعِل with geminated ي (جَيِّد <- جود, سَيِّد <- سود, طَيِّب <- طيب):
  // the يّ is pattern, the medial radical is weak و/ي by attestation.
  if ((m = s.match(/^(.)ي(.)$/)) && /ي[\u064B-\u0650]?\u0651/.test(surf)) {
    return weakMedialRoot(m[1], m[2], corpus, 'و');
  }
  // Doubled-final (الْحَقّ <- حقق, الْجَوّ <- جوو): bare C1C2 + shadda.
  if ((m = s.match(/^(.)(.)$/)) && /\u0651/.test(surf)) {
    return makeRoot(m[1], m[2], m[2]);
  }
  // استفعال / استفعل / مستفعل (استخراج, استخرج, مستخرج)
  if ((m = s.match(/^است(.+)$/)) || (m = s.match(/^مست(.+)$/))) {
    return extractRootFromBareStem(m[1], corpus);
  }
  // افتعال / انفعال / افتعل / انفعل (اجتماع, انكسار, اجتمع, انكسر)
  if ((m = s.match(/^[اإ](.)ت(.+)$/)) && m[2].length >= 2) {
    const rest = extractRootFromBareStem(`${m[1]}${m[2]}`, corpus);
    if (rest !== 'NON-DERIVED') return rest;
  }
  if ((m = s.match(/^[اإ]ن(.+)$/)) && m[1].length >= 3) {
    const rest = extractRootFromBareStem(m[1], corpus);
    if (rest !== 'NON-DERIVED') return rest;
  }
  // مفاعيل / مفاعل (مفاتيح, ملاعب, مدارس, مبادئ)
  if ((m = s.match(/^م(.)ا(.)ي(.)$/)) || (m = s.match(/^م(.)ا(.)(.)$/))) {
    return makeRoot(m[1], m[2], m[3]);
  }
  // أفاعي / فعائى shape (أراضي <- أرض, ليالي <- ليل, أهالي <- أهل):
  // C1 C2 ا C3 ي where final ي is pattern. Must precede أفاعل.
  if ((m = s.match(/^(.)(.)ا([^ئؤ])ي$/))) {
    return makeRoot(m[1], m[2], m[3]);
  }
  // أفاعيل / أفاعل (أساليب, أجانب)
  if ((m = s.match(/^[اأ](.)ا(.)ي(.)$/)) || (m = s.match(/^[اأ](.)ا(.)(.)$/))) {
    return makeRoot(m[1], m[2], m[3]);
  }
  // فواعيل / فواعل (قوانين, حوافز)
  if ((m = s.match(/^(.)وا(.)ي(.)$/)) || (m = s.match(/^(.)وا(.)(.)$/))) {
    return makeRoot(m[1], m[2], m[3]);
  }
  // فعائل (رسائل, قبائل) and فعايا (قضايا, هدايا)
  if ((m = s.match(/^(.)(.)ا[ئؤ](.)$/))) {
    return makeRoot(m[1], m[2], m[3]);
  }
  if ((m = s.match(/^(.)(.)ايا$/))) {
    return makeRoot(m[1], m[2], 'ي');
  }
  // أفعال/إفعال weak-final (أعضاء <- عضو, أسماء <- سمي, إجراء <- جري)
  if ((m = s.match(/^[اإ](.)(.)اء$/))) {
    return weakFinalRoot(m[1], m[2], corpus, 'ي');
  }
  // فعلاء (زعماء, علماء) and أفعلاء (أصدقاء)
  if ((m = s.match(/^[اأ](.)(.)(.)اء$/)) || (m = s.match(/^(.)(.)(.)اء$/))) {
    return makeRoot(m[1], m[2], m[3]);
  }
  // أفعول (أسبوع, أسلوب)
  if ((m = s.match(/^[اأ](.)(.)و(.)$/))) {
    return makeRoot(m[1], m[2], m[3]);
  }
  // فعال final-hamza masdar (شراء, لقاء, بناء, دعاء): final weak by attestation
  if ((m = s.match(/^(.)(.)اء$/))) {
    return weakFinalRoot(m[1], m[2], corpus, 'ي');
  }
  // إفعال / أفعال (إسلام, أبواب, أعمال)
  if ((m = s.match(/^[اإ](.)(.)ا(.)$/))) {
    return makeRoot(m[1], m[2], m[3]);
  }
  // تفاعيل / تفاعل / تفعيل (تقارير, تعاون, تعديل)
  if ((m = s.match(/^ت(.)ا(.)ي(.)$/)) || (m = s.match(/^ت(.)ا(.)(.)$/)) || (m = s.match(/^ت(.)(.)ي(.)$/))) {
    return makeRoot(m[1], m[2], m[3]);
  }
  // مفعول (مكتوب), مفتعل (مجتمع), منفعل (منكسر), مفعل (مسلم, مكتب, مرشح)
  if ((m = s.match(/^م(.)(.)و(.)$/))) return makeRoot(m[1], m[2], m[3]);
  if ((m = s.match(/^م(.)ت(.)(.)$/))) return makeRoot(m[1], m[2], m[3]);
  if ((m = s.match(/^من(.)(.)(.)$/))) return makeRoot(m[1], m[2], m[3]);
  if ((m = s.match(/^م(.)(.)(.)$/))) return makeRoot(m[1], m[2], m[3]);
  // مفاعلة weak-final stem (مبارا <- بري, محاكا <- حكي)
  if ((m = s.match(/^م(.)ا(.)ا$/))) {
    return weakFinalRoot(m[1], m[2], corpus, 'ي');
  }
  // Conjunction + hollow past (وقالَ <- قول, فكانَ <- كون): initial
  // و/ف is proclitic, not first radical, when remainder is C1اC3.
  if ((m = s.match(/^[وف](.)ا(.)$/))) {
    return weakMedialRoot(m[1], m[2], corpus, 'و');
  }
  // فاعول (قانون <- قنن)
  if ((m = s.match(/^(.)ا(.)و(.)$/))) return makeRoot(m[1], m[2], m[3]);
  // فاعل (عالم, طالب, خارج); medial ئ is hollow و/ي or hamza by attestation
  // (عائل <- عول, قائل <- قول, سائل <- سأل).
  if ((m = s.match(/^(.)ا(.)(.)$/))) {
    if (m[2] === 'ئ' || m[2] === 'ؤ') {
      const roots = corpusRootSet(corpus);
      const hamza = makeRoot(m[1], 'أ', m[3]);
      if (roots.has(hamza) && !roots.has(makeRoot(m[1], 'و', m[3])) && !roots.has(makeRoot(m[1], 'ي', m[3]))) {
        return hamza;
      }
      return weakMedialRoot(m[1], m[3], corpus, 'و');
    }
    return makeRoot(m[1], m[2], m[3]);
  }
  // فعال / فعول / فعيل (كتاب, حكوم, كبير); weak C2 + pattern ا is masdar
  // of hollow root (قيام <- قوم, سياس <- سوس, صيام <- صوم).
  if ((m = s.match(/^(.)(.)[اوي](.)$/))) {
    if ((m[2] === 'ي' || m[2] === 'و') && s[2] === 'ا') {
      return weakMedialRoot(m[1], m[3], corpus, 'و');
    }
    return makeRoot(m[1], m[2], m[3]);
  }
  // فعلان (طيران, غليان)
  if ((m = s.match(/^(.)(.)(.)ان$/))) return makeRoot(m[1], m[2], m[3]);
  // تفعية stem (تصفي <- صفو, تزكي <- زكو): final weak by attestation
  if ((m = s.match(/^ت(.)(.)ي$/))) {
    return weakFinalRoot(m[1], m[2], corpus, 'ي');
  }
  // تفعّل / تفعُل (تعمق, تعلن-shaped nominals): ت + triliteral
  if ((m = s.match(/^ت(.)(.)(.)$/))) return makeRoot(m[1], m[2], m[3]);
  // أفعل weak-final (أعطي <- عطي/عطو by attestation)
  if ((m = s.match(/^[اأ](.)(.)ي$/))) {
    return weakFinalRoot(m[1], m[2], corpus, 'ي');
  }
  // أفعل (أكرم, أحمد)
  if ((m = s.match(/^[اأ](.)(.)(.)$/))) return makeRoot(m[1], m[2], m[3]);
  // فعل with weak final written ا/ى (دعا, رمى handled by length-3 below)
  if (s.length === 3) {
    const [a, b, c] = [s[0], s[1], s[2]];
    if (b === 'ا') return weakMedialRoot(a, c, corpus, 'و'); // قال, حال, باب
    if (c === 'ا' || c === 'ى') return weakFinalRoot(a, b, corpus, 'ي');
    return makeRoot(a, b, c);
  }
  // فعّال-type length-4 with shadda on C2 (طلاب already فعال above);
  // anything else (quadriliteral/foreign) stays honestly NON-DERIVED.
  return 'NON-DERIVED';
}

/**
 * Deterministic structural meaning generator for any (Root, Pattern) pair.
 */
export function buildStructuralMeaning(rootEntry: RootEntry, patternEntry: PatternEntry): string {
  const core = rootEntry.core_meaning;
  switch (patternEntry.role) {
    case 'past_verb':
    case 'past_verb_fa3ila':
      return patternEntry.gender === 'M'
        ? `Past verb (3rd masc. sg.): to ${core}`
        : `Past verb (3rd fem. sg.): to ${core}`;
    case 'jussive_verb_i':
    case 'jussive_verb_u':
    case 'jussive_verb_a':
      return patternEntry.gender === 'M'
        ? `Jussive verb (3rd masc. sg.): to ${core}`
        : `Jussive verb (3rd fem. sg.): to ${core}`;
    case 'doer':
      return `Active agent / doer associated with "${core}"`;
    case 'action':
      return `Verbal noun / act of "${core}"`;
    case 'result':
      return `Manifest result / concrete entity of "${core}"`;
    case 'patient':
      return `Passive patient / object undergoing "${core}"`;
    case 'maqsur':
      return `Feminine Maqsur nominal/attribute derived from "${core}" (implicit Nom/Acc)`;
    default:
      return `${patternEntry.role} form derived from "${core}" (${patternEntry.pos}, ${patternEntry.gender})`;
  }
}

/**
 * Deterministically synthesizes a vocalized Arabic surface form from any (Root, Pattern) pair.
 * Example: (ف-ل-ق, فَعْل [C1َC2ْC3]) -> فَلْق
 */
export function synthesizeWord(rootEntry: RootEntry, patternEntry: PatternEntry): SynthesisResult {
  const radicals = extractRadicals(rootEntry.root);
  if (!radicals) {
    throw new Error(`Invalid triliteral root: "${rootEntry.root}"`);
  }
  const [c1, c2, c3] = radicals;
  let word = patternEntry.vowel_template
    .replaceAll('C1', c1)
    .replaceAll('C2', c2)
    .replaceAll('C3', c3);

  // Classical Arabic defective verb (نَاقِص) adjustment for final-ى roots (e.g. أ-ذ-ى -> أَذَى / أَذَتْ)
  if (patternEntry.pos === 'V' && c3 === 'ى') {
    word = word
      .replace(/ى[\u064E\u0650\u064F]تْ$/, 'تْ')
      .replace(/ى[\u064E\u0650\u064F]$/, 'ى');
  }

  const isMaqsur = Boolean(patternEntry.is_maqsur || word.endsWith('ى'));

  return {
    word,
    root: rootEntry.root,
    radicals,
    pattern: patternEntry.pattern,
    vowel_template: patternEntry.vowel_template,
    pos: patternEntry.pos,
    gender: patternEntry.gender,
    role: patternEntry.role,
    is_maqsur: isMaqsur,
    structural_meaning: buildStructuralMeaning(rootEntry, patternEntry),
    slots: [
      { slot: 'C1', radical: c1, patternLetter: 'ف' },
      { slot: 'C2', radical: c2, patternLetter: 'ع' },
      { slot: 'C3', radical: c3, patternLetter: 'ل' },
    ],
  };
}

/**
 * Checks whether an input Arabic character sequence is compatible with a synthesized target sequence.
 * Consonants must match 100% strictly; any vowel explicitly written by the user must agree with the target.
 */
function unitsCompatible(input: ArabicCharUnit[], target: ArabicCharUnit[]): boolean {
  if (input.length !== target.length) {
    return false;
  }
  for (let i = 0; i < input.length; i++) {
    if (input[i].letter !== target[i].letter) {
      return false;
    }
    if (input[i].vowel !== null) {
      if (target[i].vowel === null || input[i].vowel !== target[i].vowel) {
        return false;
      }
    }
    if (input[i].shadda !== target[i].shadda) {
      return false;
    }
  }
  return true;
}

/**
 * Extracts explicit inflectional case from a final Arabic vowel/tanwīn mark.
 */
function decodeFinalCase(vowel: string | null): {
  grammaticalCase: GrammaticalCase;
  hasTanwin: boolean;
} {
  switch (vowel) {
    case '\u064F': // ُ Damma
      return { grammaticalCase: 'Nom', hasTanwin: false };
    case '\u064C': // ٌ Dammatan
      return { grammaticalCase: 'Nom', hasTanwin: true };
    case '\u064E': // َ Fatha
      return { grammaticalCase: 'Acc', hasTanwin: false };
    case '\u064B': // ً Fathatan
      return { grammaticalCase: 'Acc', hasTanwin: true };
    case '\u0650': // ِ Kasra
      return { grammaticalCase: 'Gen', hasTanwin: false };
    case '\u064D': // ٍ Kasratan
      return { grammaticalCase: 'Gen', hasTanwin: true };
    default:
      return { grammaticalCase: 'None', hasTanwin: false };
  }
}

/**
 * Strips definite article الـ (and sun-letter shadda on the initial stem consonant) if present.
 */
function peelDefiniteArticle(units: ArabicCharUnit[]): {
  stemUnits: ArabicCharUnit[];
  definite: boolean;
} {
  if (
    units.length >= 5 &&
    (units[0].letter === 'ا' || units[0].letter === 'ٱ') &&
    units[1].letter === 'ل' &&
    (units[1].vowel === null || units[1].vowel === '\u0652')
  ) {
    const rest = units.slice(2).map((u) => ({ ...u }));
    if (rest.length > 0 && rest[0].shadda && SUN_LETTERS.has(rest[0].letter)) {
      rest[0].shadda = false;
    }
    return { stemUnits: rest, definite: true };
  }
  return {
    stemUnits: units.map((u) => ({ ...u })),
    definite: false,
  };
}

/**
 * Prepares a noun stem by stripping trailing case vowels (including accusative tanwīn alif ًا).
 */
function peelNounCaseEnding(units: ArabicCharUnit[]): {
  stemUnits: ArabicCharUnit[];
  grammaticalCase: GrammaticalCase;
  hasTanwin: boolean;
  caseType: CaseMarkingType;
} {
  const copy = units.map((u) => ({ ...u }));
  if (copy.length === 0) {
    return {
      stemUnits: copy,
      grammaticalCase: 'None',
      hasTanwin: false,
      caseType: 'unmarked',
    };
  }

  // Handle accusative tanwīn with trailing orthographic alif (e.g. دَرْسًا or دَرْساً)
  if (copy.length >= 2 && copy[copy.length - 1].letter === 'ا') {
    const lastVowel = copy[copy.length - 1].vowel;
    const prevVowel = copy[copy.length - 2].vowel;
    if (lastVowel === '\u064B' || prevVowel === '\u064B') {
      copy.pop();
      copy[copy.length - 1].vowel = null;
      return {
        stemUnits: copy,
        grammaticalCase: 'Acc',
        hasTanwin: true,
        caseType: 'explicit',
      };
    }
  }

  const last = copy[copy.length - 1];
  const { grammaticalCase, hasTanwin } = decodeFinalCase(last.vowel);
  if (grammaticalCase !== 'None') {
    last.vowel = null;
    return {
      stemUnits: copy,
      grammaticalCase,
      hasTanwin,
      caseType: 'explicit',
    };
  }

  return {
    stemUnits: copy,
    grammaticalCase: 'None',
    hasTanwin: false,
    caseType: 'unmarked',
  };
}

interface ClassicIndexedEntry {
  rootEntry: RootEntry;
  patternEntry: PatternEntry;
  synth: SynthesisResult;
  targetUnits: ArabicCharUnit[];
}

interface ClassicProperNounEntry {
  pn: ProperNounEntry;
  targetUnits: ArabicCharUnit[];
  bareNorm: string;
  isHuman: boolean;
  isMaqsur: boolean;
}

interface ClassicPatternIndex {
  signature: string;
  verbBySkeleton: Map<string, ClassicIndexedEntry[]>;
  nounBySkeleton: Map<string, ClassicIndexedEntry[]>;
  maqsurBySkeleton: Map<string, ClassicIndexedEntry[]>;
  properBySkeleton: Map<string, ClassicProperNounEntry[]>;
}

const COMMON_HUMAN_BARE_SET = new Set([
  'إنسان', 'انسان', 'رجل', 'امرأة', 'مرأة', 'ولد', 'بنت', 'طفل', 'فتى',
  'فلاح', 'ملك', 'طبيب', 'طالب', 'معلم', 'مدير', 'مهندس', 'موظف', 'صديق', 'مسافر', 'عميل',
]);

let cachedClassicIndex: ClassicPatternIndex | null = null;
let unzipMemoSignature = '';
const unzipMemoCache = new Map<string, UnzippedToken>();
const UNZIP_MEMO_MAX = 4096;

function pushClassicEntry(
  map: Map<string, ClassicIndexedEntry[]>,
  skeleton: string,
  entry: ClassicIndexedEntry
) {
  const list = map.get(skeleton);
  if (list) {
    list.push(entry);
  } else {
    map.set(skeleton, [entry]);
  }
}

export function clearClassicPatternIndexCache(): void {
  cachedClassicIndex = null;
  unzipMemoSignature = '';
  unzipMemoCache.clear();
}

function deriveProductiveFeminineProperEntry(
  entry: ClassicProperNounEntry
): ClassicProperNounEntry | null {
  if (entry.pn.category !== 'common' || entry.pn.gender !== 'M') return null;
  if (!/[\u064E-\u0650\u0652]/.test(entry.pn.surface)) return null;
  if (entry.bareNorm.endsWith('ة') || entry.bareNorm.endsWith('ى')) return null;
  const baseSurf = entry.pn.surface.replace(/[\u064B-\u0650\u0652]+$/, '');
  const femSurface = `${baseSurf}\u064Eة`;
  const femPn: ProperNounEntry = {
    ...entry.pn,
    surface: femSurface,
    gender: 'F',
    gloss: entry.pn.gloss ? `${entry.pn.gloss} (fem.)` : femSurface,
  };
  return {
    pn: femPn,
    targetUnits: parseArabicUnits(femSurface),
    bareNorm: `${entry.bareNorm}ة`,
    isHuman: entry.isHuman,
    isMaqsur: false,
  };
}

export function getOrBuildClassicPatternIndex(corpus: LexiconCorpus): ClassicPatternIndex {
  const sig = computeCorpusSignature(corpus);
  if (cachedClassicIndex && cachedClassicIndex.signature === sig) {
    return cachedClassicIndex;
  }

  const verbBySkeleton = new Map<string, ClassicIndexedEntry[]>();
  const nounBySkeleton = new Map<string, ClassicIndexedEntry[]>();
  const maqsurBySkeleton = new Map<string, ClassicIndexedEntry[]>();
  const properBySkeleton = new Map<string, ClassicProperNounEntry[]>();

  for (const rootEntry of corpus.roots) {
    for (const patternEntry of corpus.patterns) {
      const synth = synthesizeWord(rootEntry, patternEntry);
      const targetUnits = parseArabicUnits(synth.word);
      const skeleton = targetUnits.map((u) => u.letter).join('');
      const item: ClassicIndexedEntry = { rootEntry, patternEntry, synth, targetUnits };
      if (patternEntry.pos === 'V') {
        pushClassicEntry(verbBySkeleton, skeleton, item);
      } else if (synth.is_maqsur) {
        pushClassicEntry(maqsurBySkeleton, skeleton, item);
      } else {
        pushClassicEntry(nounBySkeleton, skeleton, item);
      }
    }
  }

  for (const pn of corpus.proper_nouns) {
    if (pn.category === 'attested' || pn.category === 'attested-verb') continue;
    const targetUnits = parseArabicUnits(pn.surface);
    const skeleton = targetUnits.map((u) => u.letter).join('');
    const bareNorm = stripDiacritics(pn.surface);
    const entry: ClassicProperNounEntry = {
      pn,
      targetUnits,
      bareNorm,
      isHuman: pn.category === 'proper' || COMMON_HUMAN_BARE_SET.has(bareNorm),
      isMaqsur: pn.surface.endsWith('ى'),
    };
    const list = properBySkeleton.get(skeleton);
    if (list) {
      list.push(entry);
    } else {
      properBySkeleton.set(skeleton, [entry]);
    }
  }

  cachedClassicIndex = {
    signature: sig,
    verbBySkeleton,
    nounBySkeleton,
    maqsurBySkeleton,
    properBySkeleton,
  };
  return cachedClassicIndex;
}

/**
 * Deterministically unzips a single Arabic token into all valid morphological candidate tuples
 * supported by the active lexicon corpus.
 */
export function unzipWord(surface: string, corpus: LexiconCorpus): UnzippedToken {
  const cleanSurface = surface.trim();
  const classicIdx = getOrBuildClassicPatternIndex(corpus);
  if (unzipMemoSignature !== classicIdx.signature) {
    unzipMemoSignature = classicIdx.signature;
    unzipMemoCache.clear();
  }
  const cachedMemo = unzipMemoCache.get(cleanSurface);
  if (cachedMemo) {
    return {
      ...cachedMemo,
      candidates: cachedMemo.candidates.slice(),
    };
  }

  const rawUnits = parseArabicUnits(cleanSurface);
  const { stemUnits: afterDefinite, definite } = peelDefiniteArticle(rawUnits);
  const isMaqsurSurface =
    afterDefinite.length > 0 && afterDefinite[afterDefinite.length - 1].letter === 'ى';

  const candidates: CandidateTuple[] = [];
  const seenKeys = new Map<string, number>();

  const registerCandidate = (candidate: CandidateTuple, preferReplace = false) => {
    // Deduplicate structurally identical syntactic tuples (e.g. سَلْمَى matching both
    // proper_noun entry and root س-ل-م + pattern فَعْلَى) to avoid spurious equal-cost ties.
    const key = `${candidate.pos}|${candidate.gender}|${candidate.case}|${candidate.case_type}|${candidate.mood ?? ''}|${candidate.operatorFamily ?? ''}|${candidate.pos === 'OP' || candidate.pos === 'NEG' ? candidate.root : ''}`;
    const existingIdx = seenKeys.get(key);
    if (existingIdx === undefined) {
      seenKeys.set(key, candidates.length);
      candidates.push(candidate);
    } else if (preferReplace) {
      candidates[existingIdx] = candidate;
    }
  };

  // 0. Closed-class grammatical particles (Prepositions, Negation, Kāna & Inna sisters)
  const strippedRaw = stripDiacritics(cleanSurface);
  const normalizedBareOp = strippedRaw.replace(/[أإآٱ]/g, 'ا');

  // Closed-class time/Acc adverbs: unconditional, verb homographs
  // (غَدَا، جَدَّا) must not block the adverb candidate.
  if (/^(امس|الان|غدا)$/.test(normalizedBareOp)) {
    registerCandidate({
      surface: cleanSurface, root: normalizedBareOp.startsWith('غ') ? 'غ-د-و' : normalizedBareOp.includes('ن') && normalizedBareOp.length > 3 ? 'أ-ي-ن' : 'أ-م-س',
      pattern: 'TIME_ADV', pos: 'N', gender: 'M', case: 'Acc', case_type: 'taqdiri',
      definite: normalizedBareOp !== 'غدا', role: 'time_adverb',
      gloss: 'Time adverb (ظرف زمان)', number: 'SG', hasTanwin: false,
    });
  }
  if (/^(جدا|كثيرا|قليلا|دائما|غالبا|احيانا|فورا|ايضا|تماما|تقريبا|خصوصا|عموما|حاليا|سابقا|لاحقا|مباشرة|تدريجيا|نهائيا|فعلا|حقا|طبعا|ابدا|وفقا|طبقا|نظرا|فضلا|استنادا)$/.test(normalizedBareOp)) {
    registerCandidate({
      surface: cleanSurface, root: extractRootFromBareStem(normalizedBareOp.replace(/ا$/, ''), corpus, cleanSurface),
      pattern: 'ADVERB', pos: 'N', gender: 'M', case: 'Acc', case_type: 'explicit',
      definite: false, role: 'adverb', gloss: 'Accusative adverb', number: 'SG', hasTanwin: true,
    });
  }

  // Closed prose verbs/nouns with no derivable candidate in seed
  // soil: تم/تمت/جرى/جرت + masdar subject, يمكن/ينبغي + masdar,
  // حين (في حين), بالإضافة (fronted adjunct head).
  {
    const PROSE_VERBS: Record<string, { root: string; gender: Gender; mood: string; pattern: string }> = {
      تم: { root: 'ت-م-م', gender: 'M', mood: 'past', pattern: 'فَعَلَ' },
      تمت: { root: 'ت-م-م', gender: 'F', mood: 'past', pattern: 'فَعَلَتْ' },
      جرى: { root: 'ج-ر-ي', gender: 'M', mood: 'past', pattern: 'فَعَلَ' },
      جرت: { root: 'ج-ر-ي', gender: 'F', mood: 'past', pattern: 'فَعَلَتْ' },
      يمكن: { root: 'م-ك-ن', gender: 'M', mood: 'indicative', pattern: 'يُفْعِلُ' },
      ينبغي: { root: 'ب-غ-ي', gender: 'M', mood: 'indicative', pattern: 'يَنْفَعِلُ' },
    };
    const pv = PROSE_VERBS[normalizedBareOp];
    if (pv && !definite) {
      registerCandidate({
        surface: cleanSurface, root: pv.root, pattern: pv.pattern, pos: 'V',
        gender: pv.gender, case: 'None', case_type: 'unmarked', definite: false,
        role: 'verb', gloss: 'Prose verb (تم/جرى/يمكن + مصدر)', number: 'SG',
        mood: pv.mood as CandidateTuple['mood'],
      });
    }
    if (normalizedBareOp === 'حين' && !definite) {
      for (const c of ['Nom', 'Acc', 'Gen'] as GrammaticalCase[]) {
        registerCandidate({
          surface: cleanSurface, root: 'ح-ي-ن', pattern: 'COMMON_NOUN', pos: 'N',
          gender: 'M', case: c, case_type: 'explicit', definite: false,
          role: 'common_noun', gloss: 'Time noun حين (في حين)', number: 'SG',
        });
      }
    }
    if (normalizedBareOp === 'بعد' || normalizedBareOp === 'قبل') {
      registerCandidate({
        surface: cleanSurface, root: normalizedBareOp === 'بعد' ? 'AFTER' : 'BEFORE',
        pattern: 'ADVERB', pos: 'N', gender: 'M', case: 'Acc', case_type: 'explicit',
        definite: false, role: 'adverb', gloss: 'Adverb بعدُ/قبلُ (لم يعلن بعدُ)', number: 'SG',
      });
    }
    if (normalizedBareOp === 'بالاضافة') {
      registerCandidate({
        surface: cleanSurface, root: 'ADDITION', pattern: 'PREP', pos: 'P',
        gender: 'F', case: 'None', case_type: 'unmarked', definite: true,
        role: 'preposition', gloss: 'Adjunct head بالإضافة (إلى)', number: 'SG',
      });
    }
  }

  const STANDALONE_PREPS: Record<string, { root: string; gloss: string }> = {
    في: { root: 'IN', gloss: 'Preposition "in" (جار — requires Genitive)' },
    على: { root: 'ON', gloss: 'Preposition "on/upon" (جار — requires Genitive)' },
    الى: { root: 'TO', gloss: 'Preposition "to/toward" (جار — requires Genitive)' },
    من: { root: 'FROM', gloss: 'Preposition "from" (جار — requires Genitive)' },
    عن: { root: 'ABOUT', gloss: 'Preposition "about/from" (جار — requires Genitive)' },
    بين: { root: 'BETWEEN', gloss: 'Preposition "between"' },
    لدى: { root: 'AT', gloss: 'Preposition "at/with"' },
    دون: { root: 'WITHOUT', gloss: 'Preposition "without"' },
    نحو: { root: 'TOWARD', gloss: 'Preposition "toward"' },
    حول: { root: 'AROUND', gloss: 'Preposition "around"' },
    امام: { root: 'FRONT', gloss: 'Preposition "in front of"' },
    خلف: { root: 'BEHIND', gloss: 'Preposition "behind"' },
    فوق: { root: 'ABOVE', gloss: 'Preposition "above"' },
    تحت: { root: 'UNDER', gloss: 'Preposition "under"' },
    عند: { root: 'AT', gloss: 'Preposition "at"' },
    مع: { root: 'WITH', gloss: 'Preposition "with"' },
    بعد: { root: 'AFTER', gloss: 'Preposition "after"' },
    قبل: { root: 'BEFORE', gloss: 'Preposition "before"' },
    منذ: { root: 'SINCE', gloss: 'Preposition "since"' },
    حتى: { root: 'UNTIL', gloss: 'Preposition "until"' },
    غير: { root: 'OTHER', gloss: 'Preposition "other than"' },
    سوى: { root: 'EXCEPT', gloss: 'Preposition "except"' },
    فى: { root: 'IN', gloss: 'Preposition "in" (Egyptian orthography)' },
    ضد: { root: 'AGAINST', gloss: 'Preposition "against"' },
    خلال: { root: 'DURING', gloss: 'Preposition "during"' },
    رغم: { root: 'DESPITE', gloss: 'Preposition "despite" (رَغْمَ)' },
  };

  const PARTICLES: Record<string, { root: string; gloss: string }> = {
    هل: { root: 'QUESTION', gloss: 'Question particle (هَلْ)' },
    او: { root: 'OR', gloss: 'Conjunction "or" (أَوْ)' },
    بل: { root: 'RATHER', gloss: 'Conjunction "rather" (بَلْ)' },
    الا: { root: 'EXCEPT', gloss: 'Exception particle (إِلَّا)' },
    اذا: { root: 'IF', gloss: 'Conditional particle (إِذَا)' },
    حيث: { root: 'WHERE', gloss: 'Clause connector (حَيْثُ)' },
    عندما: { root: 'WHEN', gloss: 'Clause connector (عِنْدَمَا)' },
    لو: { root: 'IF_COUNTERFACTUAL', gloss: 'Conditional particle (لَوْ)' },
    كلما: { root: 'WHENEVER', gloss: 'Clause connector (كُلَّمَا)' },
    بينما: { root: 'WHILE', gloss: 'Clause connector (بَيْنَمَا)' },
    لكي: { root: 'PURPOSE', gloss: 'Purpose particle (لِكَيْ + subjunctive)' },
    بعدما: { root: 'AFTER_WHAT', gloss: 'Clause connector (بَعْدَمَا)' },
    حينما: { root: 'WHEN2', gloss: 'Clause connector (حِينَمَا)' },
    كي: { root: 'PURPOSE', gloss: 'Purpose particle (كَيْ + subjunctive)' },
    قد: { root: 'ALREADY', gloss: 'Particle (قَدْ)' },
    فقد: { root: 'ALREADY', gloss: 'Particle (فَقَدْ apodosis linker)' },
    لقد: { root: 'ALREADY', gloss: 'Particle (لَقَدْ)' },
    سوف: { root: 'FUTURE', gloss: 'Future particle (سَوْفَ)' },
    يا: { root: 'VOCATIVE', gloss: 'Vocative particle (يَا + منادى)' },
    ايها: { root: 'AYYUHA', gloss: 'Vocative أيّها (يا أيها الطالب)' },
    ايتها: { root: 'AYYUHA', gloss: 'Vocative أيّتها' },
    لولا: { root: 'LAWLA', gloss: 'Lawla (لَوْلَا + Nom NP + لَ apodosis)' },
    ماذا: { root: 'WHAT', gloss: 'Interrogative (مَاذَا)' },
    متى: { root: 'WHEN_Q', gloss: 'Interrogative (مَتَى)' },
    اين: { root: 'WHERE_Q', gloss: 'Interrogative (أَيْنَ)' },
    كيف: { root: 'HOW_Q', gloss: 'Interrogative (كَيْفَ)' },
    لماذا: { root: 'WHY_Q', gloss: 'Interrogative (لِمَاذَا)' },
    كم: { root: 'HOW_MANY_Q', gloss: 'Interrogative (كَمْ + تمييز منصوب)' },
    كما: { root: 'AS_ALSO', gloss: 'Clause connector (كَمَا + clause / كما أنّ)' },
  };
  if (!definite && normalizedBareOp in PARTICLES) {
    const p = PARTICLES[normalizedBareOp];
    registerCandidate({
      surface: cleanSurface,
      root: p.root,
      pattern: 'CONJ',
      pos: 'OP',
      gender: 'M',
      case: 'None',
      case_type: 'unmarked',
      definite: false,
      role: 'particle',
      gloss: p.gloss,
      // Subordinate particles (إذا/حيث/عندما/بينما/قد/سوف/هل) are not
      // clause coordinators; only أو/بل/إلا coordinate clauses.
      ...(['OR', 'RATHER', 'EXCEPT'].includes(p.root)
        ? { operatorFamily: 'CONJ' as const }
        : {}),
    });
    return {
      index: 0,
      surface: cleanSurface,
      strippedDefinite: false,
      isMaqsurSurface: false,
      candidates,
    };
  }

  const KANA_SISTERS: Record<string, { root: string; gender: Gender; gloss: string }> = {
    كان: { root: 'ك-و-ن', gender: 'M', gloss: 'Kāna operator (كان — Nom subj, Acc pred)' },
    كانت: { root: 'ك-و-ن', gender: 'F', gloss: 'Kānat operator (كانت — Nom subj, Acc pred)' },
    اصبح: { root: 'ص-ب-ح', gender: 'M', gloss: 'Aṣbaḥa (أصبح — Kāna sister: Nom subj, Acc pred)' },
    اصبحت: { root: 'ص-ب-ح', gender: 'F', gloss: 'Aṣbaḥat (أصبحت — Kāna sister: Nom subj, Acc pred)' },
    صار: { root: 'ص-ي-ر', gender: 'M', gloss: 'Ṣāra (صار — Kāna sister: Nom subj, Acc pred)' },
    صارت: { root: 'ص-ي-ر', gender: 'F', gloss: 'Ṣārat (صارت — Kāna sister: Nom subj, Acc pred)' },
    ليس: { root: 'ل-ي-س', gender: 'M', gloss: 'Laysa (ليس — Kāna negation sister: Nom subj, Acc pred)' },
    ليست: { root: 'ل-ي-س', gender: 'F', gloss: 'Laysat (ليست — Kāna negation sister: Nom subj, Acc pred)' },
    ظل: { root: 'ظ-ل-ل', gender: 'M', gloss: 'Ẓalla (ظل — Kāna sister: Nom subj, Acc pred)' },
    ظلت: { root: 'ظ-ل-ل', gender: 'F', gloss: 'Ẓallat (ظلت — Kāna sister: Nom subj, Acc pred)' },
    بات: { root: 'ب-ي-ت', gender: 'M', gloss: 'Bāta (بات — Kāna sister)' },
    باتت: { root: 'ب-ي-ت', gender: 'F', gloss: 'Bātat (باتت — Kāna sister)' },
    امسى: { root: 'م-س-ي', gender: 'M', gloss: 'Amsā (أمسى — Kāna sister)' },
    امست: { root: 'م-س-ي', gender: 'F', gloss: 'Amsat (أمست — Kāna sister)' },
    اضحى: { root: 'ض-ح-و', gender: 'M', gloss: 'Aḍḥā (أضحى — Kāna sister)' },
    اضحت: { root: 'ض-ح-و', gender: 'F', gloss: 'Aḍḥat (أضحت — Kāna sister)' },
    كاد: { root: 'ك-و-د', gender: 'M', gloss: 'Kāda (كاد — approximation: Nom subj, verbal pred)' },
    كادت: { root: 'ك-و-د', gender: 'F', gloss: 'Kādat (كادت — approximation sister)' },
    يكاد: { root: 'ك-و-د', gender: 'M', gloss: 'Yakādu (يكاد — approximation sister)' },
    تكاد: { root: 'ك-و-د', gender: 'F', gloss: 'Takādu (تكاد — approximation sister)' },
  };

  const INNA_SISTERS: Record<string, { root: string; gloss: string }> = {
    ان: { root: 'INNA', gloss: 'Inna operator (إنّ — Acc subj, Nom pred)' },
    لكن: { root: 'LAKINNA', gloss: 'Lākinna (لكنّ — Inna sister: Acc subj, Nom pred)' },
    لعل: { root: 'LAALLA', gloss: 'Laʿalla (لعلّ — Inna sister: Acc subj, Nom pred)' },
    ليت: { root: 'LAYTA', gloss: 'Layta (ليت — Inna sister: Acc subj, Nom pred)' },
    لان: { root: 'BECAUSE', gloss: 'Li-anna causal (لِأَنَّ — Acc subj, Nom pred)' },
  };

  const RELATIVE_PRONOUNS: Record<
    string,
    { gender: Gender; number: GrammaticalNumber; case: GrammaticalCase; gloss: string }
  > = {
    الذي: { gender: 'M', number: 'SG', case: 'None', gloss: 'Relative pronoun m.sg (الَّذِي — who/which)' },
    التي: { gender: 'F', number: 'SG', case: 'None', gloss: 'Relative pronoun f.sg (الَّتِي — who/which)' },
    الذين: { gender: 'M', number: 'PL', case: 'None', gloss: 'Relative pronoun m.pl (الَّذِينَ — who)' },
    اللواتي: { gender: 'F', number: 'PL', case: 'None', gloss: 'Relative pronoun f.pl (اللَّوَاتِي — who)' },
    اللاتي: { gender: 'F', number: 'PL', case: 'None', gloss: 'Relative pronoun f.pl (اللَّاتِي — who)' },
    اللذان: { gender: 'M', number: 'DU', case: 'Nom', gloss: 'Relative pronoun m.du Nom (اللَّذَانِ — who)' },
    اللذين: { gender: 'M', number: 'DU', case: 'Acc', gloss: 'Relative pronoun m.du Acc/Gen (اللَّذَيْنِ — who)' },
    اللتان: { gender: 'F', number: 'DU', case: 'Nom', gloss: 'Relative pronoun f.du Nom (اللَّتَانِ — who)' },
    اللتين: { gender: 'F', number: 'DU', case: 'Acc', gloss: 'Relative pronoun f.du Acc/Gen (اللَّتَيْنِ — who)' },
  };

  if (normalizedBareOp in RELATIVE_PRONOUNS) {
    const rel = RELATIVE_PRONOUNS[normalizedBareOp];
    const relCases: GrammaticalCase[] =
      rel.case === 'Acc' ? ['Acc', 'Gen'] : [rel.case];
    for (const rc of relCases) {
      registerCandidate({
        surface: cleanSurface,
        root: 'REL',
        pattern: 'REL_PRON',
        pos: 'OP',
        gender: rel.gender,
        number: rel.number,
        case: rc,
        case_type: rc === 'None' ? 'unmarked' : 'explicit',
        definite: true,
        role: 'relative_pronoun',
        gloss: rel.gloss,
        operatorFamily: 'REL',
      });
    }
    return {
      index: 0,
      surface: cleanSurface,
      strippedDefinite: false,
      isMaqsurSurface: false,
      candidates,
    };
  }

  const PRONOUNS: Record<string, { gender: Gender; number: GrammaticalNumber; gloss: string }> = {
    هو: { gender: 'M', number: 'SG', gloss: 'Independent pronoun (هُوَ)' },
    هي: { gender: 'F', number: 'SG', gloss: 'Independent pronoun (هِيَ)' },
    هم: { gender: 'M', number: 'PL', gloss: 'Independent pronoun (هُمْ)' },
    هن: { gender: 'F', number: 'PL', gloss: 'Independent pronoun (هُنَّ)' },
    هما: { gender: 'M', number: 'DU', gloss: 'Independent pronoun (هُمَا)' },
    نحن: { gender: 'M', number: 'PL', gloss: 'Independent pronoun (نَحْنُ)' },
    انا: { gender: 'M', number: 'SG', gloss: 'Independent pronoun (أَنَا)' },
    انت: { gender: 'M', number: 'SG', gloss: 'Independent pronoun (أَنْتَ/أَنْتِ)' },
    انتم: { gender: 'M', number: 'PL', gloss: 'Independent pronoun (أَنْتُمْ)' },
    انتن: { gender: 'F', number: 'PL', gloss: 'Independent pronoun (أَنْتُنَّ)' },
    انتما: { gender: 'M', number: 'DU', gloss: 'Independent pronoun (أَنْتُمَا)' },
  };
  if (!definite && normalizedBareOp in PRONOUNS) {
    const pron = PRONOUNS[normalizedBareOp];
    const genders: Gender[] = normalizedBareOp === 'انت' ? ['M', 'F'] : [pron.gender];
    for (const g of genders) {
      registerCandidate({
        surface: cleanSurface,
        root: 'PRON',
        pattern: 'PRON',
        pos: 'N',
        gender: g,
        number: pron.number,
        case: 'Nom',
        case_type: 'taqdiri',
        definite: true,
        role: 'pronoun',
        gloss: pron.gloss,
        isHuman: true,
      });
    }
    return {
      index: 0,
      surface: cleanSurface,
      strippedDefinite: false,
      isMaqsurSurface: false,
      candidates,
    };
  }

  const DEMONSTRATIVES: Record<
    string,
    { gender: Gender; number: GrammaticalNumber; gloss: string }
  > = {
    هذا: { gender: 'M', number: 'SG', gloss: 'Demonstrative m.sg (هَذَا — this)' },
    هذه: { gender: 'F', number: 'SG', gloss: 'Demonstrative f.sg (هَذِهِ — this)' },
    ذلك: { gender: 'M', number: 'SG', gloss: 'Demonstrative m.sg distal (ذَلِكَ — that)' },
    تلك: { gender: 'F', number: 'SG', gloss: 'Demonstrative f.sg distal (تِلْكَ — that)' },
    هؤلاء: { gender: 'M', number: 'PL', gloss: 'Demonstrative pl (هَؤُلَاءِ — these)' },
    اولئك: { gender: 'M', number: 'PL', gloss: 'Demonstrative pl distal (أُولَئِكَ)' },
    هذان: { gender: 'M', number: 'DU', gloss: 'Demonstrative m.du (هَذَانِ)' },
    هذين: { gender: 'M', number: 'DU', gloss: 'Demonstrative m.du oblique (هَذَيْنِ)' },
    هاتان: { gender: 'F', number: 'DU', gloss: 'Demonstrative f.du (هَاتَانِ)' },
    هاتين: { gender: 'F', number: 'DU', gloss: 'Demonstrative f.du oblique (هَاتَيْنِ)' },
  };

  if (!definite && normalizedBareOp in DEMONSTRATIVES) {
    const dem = DEMONSTRATIVES[normalizedBareOp];
    registerCandidate({
      surface: cleanSurface,
      root: 'DEM',
      pattern: 'DEM_PRON',
      pos: 'OP',
      gender: dem.gender,
      number: dem.number,
      case: 'None',
      case_type: 'taqdiri',
      definite: true,
      role: 'demonstrative',
      gloss: dem.gloss,
      operatorFamily: 'DEM',
    });
    return {
      index: 0,
      surface: cleanSurface,
      strippedDefinite: false,
      isMaqsurSurface: false,
      candidates,
    };
  }

  if (!definite && (strippedRaw === 'ثم' || strippedRaw === 'و' || strippedRaw === 'ف')) {
    registerCandidate({
      surface: cleanSurface,
      root: strippedRaw === 'و' ? 'AND' : 'THEN',
      pattern: 'CONJ',
      pos: 'OP',
      gender: 'M',
      number: 'SG',
      case: 'None',
      case_type: 'unmarked',
      definite: false,
      role: 'conjunction',
      gloss:
        strippedRaw === 'ثم'
          ? 'Sequential conjunction (ثُمَّ — then)'
          : strippedRaw === 'ف'
            ? 'Sequential conjunction (فَ — then/so)'
            : 'Coordinating conjunction (وَ — and)',
      operatorFamily: 'CONJ',
    });
    return {
      index: 0,
      surface: cleanSurface,
      strippedDefinite: false,
      isMaqsurSurface: false,
      candidates,
    };
  }

  if (!definite && normalizedBareOp in STANDALONE_PREPS) {
    // مِنْ is the preposition; مَنَ before a definite noun is also the
    // preposition with fatha avoiding iltiqāʾ as-sākinayn (مِنَ الصَّحْرَاءِ).
    // Keep the preposition candidate in both vocalizations.
    if (true) {
      const prep = STANDALONE_PREPS[normalizedBareOp];
      registerCandidate({
        surface: cleanSurface,
        root: prep.root,
        pattern: 'PREP',
        pos: 'P',
        gender: 'M',
        case: 'None',
        case_type: 'unmarked',
        definite: false,
        role: 'preposition',
        gloss: prep.gloss,
      });
      if (normalizedBareOp === 'من' && /^مَ/.test(cleanSurface)) {
        registerCandidate({
          surface: cleanSurface, root: 'WHO_Q', pattern: 'INTERROG', pos: 'OP',
          gender: 'M', number: 'SG', case: 'None', case_type: 'unmarked', definite: true,
          role: 'interrogative', gloss: 'Man al-istifhamiyya (مَنْ الاستفهامية)',
        });
      }
    }
  } else if (!definite && strippedRaw === 'ما') {
    registerCandidate({
      surface: cleanSurface, root: 'NOT_PAST', pattern: 'NEG_PARTICLE', pos: 'NEG',
      gender: 'M', case: 'None', case_type: 'unmarked', definite: false,
      role: 'negation', gloss: 'Past-tense negation particle (مَا)',
    });
    registerCandidate({
      surface: cleanSurface, root: 'MA_REL', pattern: 'MA_REL', pos: 'OP',
      gender: 'M', number: 'SG', case: 'None', case_type: 'unmarked', definite: true,
      role: 'ma_relative',
      gloss: 'Ma al-mawsula/al-masdariyya (ما + clause as NP)',
    });
    registerCandidate({
      surface: cleanSurface, root: 'WHAT_Q', pattern: 'INTERROG', pos: 'OP',
      gender: 'M', number: 'SG', case: 'None', case_type: 'unmarked', definite: true,
      role: 'interrogative', gloss: 'Ma al-istifhamiyya (ما الاستفهامية)',
    });
  } else if (!definite && (strippedRaw === 'لم' || strippedRaw === 'لا' || strippedRaw === 'لن')) {
    registerCandidate({
      surface: cleanSurface,
      root: strippedRaw === 'لن' ? 'NOT_FUTURE' : (strippedRaw as string) === 'ما' ? 'NOT_PAST' : 'NOT',
      pattern: 'NEG_PARTICLE',
      pos: 'NEG',
      gender: 'M',
      case: 'None',
      case_type: 'unmarked',
      definite: false,
      role: 'negation',
      gloss:
        strippedRaw === 'لم'
          ? 'Jussive negation particle (لَمْ)'
          : strippedRaw === 'لن'
            ? 'Subjunctive future negation particle (لَنْ)'
            : (strippedRaw as string) === 'ما'
              ? 'Past-tense negation particle (مَا)'
              : 'Negation particle (لَا)',
    });
  } else if (!definite && /^ك[أإ]ن/.test(stripDiacritics(cleanSurface))) {
    // كأنّ (Inna sister), hamza spelling vs كانَ.
    registerCandidate({
      surface: cleanSurface, root: 'KAANNA', pattern: 'INNA_OP', pos: 'OP',
      gender: 'M', case: 'None', case_type: 'unmarked', definite: false,
      role: 'inna_operator', gloss: 'Kaʾanna (كأنّ — Inna sister: Acc subj, Nom pred)',
      operatorFamily: 'INNA',
    });
  } else if (!definite && normalizedBareOp in KANA_SISTERS) {
    const k = KANA_SISTERS[normalizedBareOp];
    const morphHits = analyzeTokenMorphology(cleanSurface, corpus);
    const hollowTrace = morphHits.find((m) => m.root === k.root)?.phonologyTrace;
    registerCandidate({
      surface: cleanSurface,
      root: k.root,
      pattern: 'KANA_OP',
      pos: 'OP',
      gender: k.gender,
      number: 'SG',
      case: 'None',
      case_type: 'unmarked',
      definite: false,
      role: 'kana_operator',
      gloss: k.gloss,
      operatorFamily: 'KANA',
      verbForm: 'I',
      ...(hollowTrace && hollowTrace.length > 0 ? { phonologyTrace: hollowTrace } : {}),
    });
  } else if (!definite && normalizedBareOp in INNA_SISTERS) {
    if (normalizedBareOp === 'ان') {
      // ان is four particles by vocalization: إِنَّ (inna), أَنَّ
      // (anna complementizer), أَنْ (an al-masdariyya + subjunctive),
      // إِنْ (conditional, unlicensed here). Diacritics decide.
      const hasShadda = cleanSurface.includes('\u0651');
      const firstVowel = cleanSurface.match(/[\u064B-\u0650]/)?.[0];
      if (hasShadda && firstVowel === '\u064E') {
        registerCandidate({
          surface: cleanSurface, root: 'ANNA', pattern: 'INNA_OP', pos: 'OP',
          gender: 'M', case: 'None', case_type: 'unmarked', definite: false,
          role: 'anna_complementizer',
          gloss: 'Anna complementizer (أنّ — Acc subj, Nom pred)',
          operatorFamily: 'INNA',
        });
      } else if (hasShadda) {
        registerCandidate({
          surface: cleanSurface, root: 'INNA', pattern: 'INNA_OP', pos: 'OP',
          gender: 'M', case: 'None', case_type: 'unmarked', definite: false,
          role: 'inna_operator', gloss: INNA_SISTERS['ان'].gloss,
          operatorFamily: 'INNA',
        });
      } else if (firstVowel === '\u064E') {
        registerCandidate({
          surface: cleanSurface, root: 'AN_MASDARIYYA', pattern: 'AN_OP', pos: 'OP',
          gender: 'M', case: 'None', case_type: 'unmarked', definite: false,
          role: 'an_masdariyya',
          gloss: 'An al-masdariyya (أنْ + subjunctive = masdar muawwal)',
        });
      }
    } else {
      const inn = INNA_SISTERS[normalizedBareOp];
      registerCandidate({
        surface: cleanSurface,
        root: inn.root,
        pattern: 'INNA_OP',
        pos: 'OP',
        gender: 'M',
        case: 'None',
        case_type: 'unmarked',
        definite: false,
        role: 'inna_operator',
        gloss: inn.gloss,
        operatorFamily: 'INNA',
      });
    }
  }

  // Lam of purpose: لِ + subjunctive imperfect (لِيَنْجَحَ).
  if (/^لِ[يتنأ]/.test(cleanSurface)) {
    const inner = unzipWord(cleanSurface.slice(2), corpus);
    for (const c of inner.candidates) {
      if (c.pos !== 'V' || c.mood !== 'subjunctive') continue;
      registerCandidate({ ...c, surface: cleanSurface, pattern: 'PURPOSE_LAM', gloss: 'Lam of purpose + subjunctive (لام التعليل)' }, true);
    }
  }

  // Lam of apodosis: لَ + past verb (لَضَاعَ الإنسانُ).
  if (/^لَ/.test(cleanSurface) && cleanSurface.length > 3) {
    const inner = unzipWord(cleanSurface.slice(2), corpus);
    for (const c of inner.candidates) {
      if (c.pos !== 'V' || c.mood === 'subjunctive' || c.mood === 'jussive') continue;
      registerCandidate({ ...c, pos: 'OP', surface: cleanSurface, pattern: 'LAWLA_LAM', gloss: 'Lam of apodosis (لام جواب لولا)' }, true);
    }
  }

  // Number construct heads (خمسة طلابٍ، مائة طالبٍ): closed class, case by
  // final vowel, no tanwin in construct. Gender is the FORM gender —
  // 3-10 show polarity (خمسة F-form counts masculine nouns); the phrase
  // grammar derives NP agreement from the counted noun, not the form.
  {
    const NUMBER_FORMS: Record<string, Gender> = {
      ثلاثة: 'F', ثلاث: 'M', اربعة: 'F', اربع: 'M', خمسة: 'F', خمس: 'M',
      ستة: 'F', ست: 'M', سبعة: 'F', سبع: 'M', ثمانية: 'F', ثماني: 'M',
      تسعة: 'F', تسع: 'M', عشرة: 'F', عشر: 'M',
      مائة: 'F', مئة: 'F', الف: 'M', مليون: 'M', مليار: 'M',
    };
    const fv = cleanSurface.match(/([\u064B-\u0650])\u0651?$/)?.[1];
    const ncase: GrammaticalCase =
      fv === '\u064F' ? 'Nom' : fv === '\u064E' ? 'Acc' : fv === '\u0650' ? 'Gen' : 'None';
    if (!definite && normalizedBareOp in NUMBER_FORMS && ncase !== 'None') {
      registerCandidate({
        surface: cleanSurface, root: 'NUMBER', pattern: 'NUMBER', pos: 'N',
        gender: NUMBER_FORMS[normalizedBareOp], number: 'SG', case: ncase,
        case_type: 'explicit', definite: false, role: 'number_construct',
        gloss: 'Number construct head (عدد + معدود مجرور)', hasTanwin: false,
      });
    }
  }

  // Kinship construct head بن/ابن and ordinal elative أول: always
  // construct-state (no tanwin), definiteness from the mudaf ilayh.
  if (!definite && (normalizedBareOp === 'بن' || normalizedBareOp === 'ابن' || normalizedBareOp === 'اول')) {
    const isIbn = normalizedBareOp !== 'اول';
    const fv = cleanSurface.match(/([\u064B-\u0650])\u0651?$/)?.[1];
    const gcase: GrammaticalCase =
      fv === '\u064F' || fv === '\u064C' ? 'Nom'
      : fv === '\u064E' || fv === '\u064B' ? 'Acc'
      : fv === '\u0650' || fv === '\u064D' ? 'Gen' : 'None';
    if (gcase !== 'None') {
      registerCandidate({
        surface: cleanSurface,
        root: isIbn ? 'ب-ن-ي' : 'أ-و-ل',
        pattern: isIbn ? 'IBN' : 'ELATIVE',
        pos: 'N',
        gender: 'M',
        case: gcase,
        case_type: 'explicit',
        definite: false,
        role: isIbn ? 'kinship_construct' : 'ordinal',
        gloss: isIbn ? 'Son of (بن/ابن construct head)' : 'First (أول ordinal construct head)',
        number: 'SG',
        hasTanwin: false,
        isHuman: isIbn,
      });
    }
  }
  // Kunya/name construct heads + الله: أبو/أبا/أبي case by spelling,
  // أمّ/بنت/عبد/آل construct (no tanwin) case by final vowel.
  {
    const kunyaCase: Record<string, GrammaticalCase> = {
      ابو: 'Nom', ابا: 'Acc', ابي: 'Gen',
    };
    const fv = cleanSurface.match(/([\u064B-\u0650])\u0651?$/)?.[1];
    const vowelCase: GrammaticalCase =
      fv === '\u064F' ? 'Nom' : fv === '\u064E' ? 'Acc' : fv === '\u0650' ? 'Gen' : 'None';
    if (!definite && normalizedBareOp in kunyaCase) {
      registerCandidate({
        surface: cleanSurface, root: 'أ-ب-و', pattern: 'KUNYA', pos: 'N',
        gender: 'M', number: 'SG', case: kunyaCase[normalizedBareOp],
        case_type: 'explicit', definite: false, role: 'kinship_construct',
        gloss: 'Kunya construct head (أبو/أبا/أبي)', hasTanwin: false, isHuman: true,
      });
    } else if (
      !definite &&
      (['ام', 'بنت', 'عبد'].includes(normalizedBareOp) ||
        cleanSurface.startsWith('آل')) &&
      vowelCase !== 'None'
    ) {
      registerCandidate({
        surface: cleanSurface,
        root: normalizedBareOp === 'ام' ? 'أ-م-م' : normalizedBareOp === 'بنت' ? 'ب-ن-ي' : normalizedBareOp === 'عبد' ? 'ع-ب-د' : 'أ-ه-ل',
        pattern: 'KUNYA', pos: 'N',
        gender: normalizedBareOp === 'ام' || normalizedBareOp === 'بنت' ? 'F' : 'M',
        number: cleanSurface.startsWith('آل') ? 'PL' : 'SG',
        case: vowelCase, case_type: 'explicit', definite: false,
        role: 'kinship_construct',
        gloss: 'Name construct head (أم/بنت/عبد/آل + Genitive)',
        hasTanwin: false, isHuman: true,
      });
    }
    if (normalizedBareOp === 'الله' && vowelCase !== 'None') {
      registerCandidate({
        surface: cleanSurface, root: 'الله', pattern: 'PROPER_NOUN', pos: 'N',
        gender: 'M', number: 'SG', case: vowelCase, case_type: 'explicit',
        definite: true, role: 'proper_noun', gloss: 'Allah (اللَّه)',
        hasTanwin: false,
      });
    }
  }

  // مما/فيما: preposition + relative ما, governing a following clause.
  if (!definite && (strippedRaw === 'مما' || strippedRaw === 'فيما' || strippedRaw === 'وفيما' || strippedRaw === 'بما')) {
    registerCandidate({
      surface: cleanSurface,
      root: strippedRaw === 'مما' ? 'FROM_WHAT' : strippedRaw === 'وفيما' ? 'AND_IN_WHAT' : strippedRaw === 'بما' ? 'WITH_WHAT' : 'IN_WHAT',
      pattern: 'PREP',
      pos: 'P',
      gender: 'M',
      case: 'None',
      case_type: 'unmarked',
      definite: false,
      role: 'preposition_relative',
      gloss: 'Preposition + relative ما (مما/فيما + clause)',
      number: 'SG',
    });
  }

  // 1. O(1) Skeleton-Indexed Non-Derived, Maqsur, Diptote Location, Common Nouns & Productive Feminine (ـة)
  const peeledNoun = peelNounCaseEnding(afterDefinite);
  const stemSkel = peeledNoun.stemUnits.map((u) => u.letter).join('');
  const rawSkelForProper = rawUnits.map((u) => u.letter).join('');

  const canTryBareAccAlif =
    !definite &&
    peeledNoun.grammaticalCase === 'None' &&
    afterDefinite.length >= 4 &&
    afterDefinite[afterDefinite.length - 1].letter === 'ا' &&
    (afterDefinite[afterDefinite.length - 1].vowel === null ||
      afterDefinite[afterDefinite.length - 1].vowel === '\u064E') &&
    (afterDefinite[afterDefinite.length - 2].vowel === null ||
      afterDefinite[afterDefinite.length - 2].vowel === '\u064E');
  const bareAccStem = canTryBareAccAlif ? afterDefinite.slice(0, -1) : null;
  const bareAccSkel = bareAccStem ? bareAccStem.map((u) => u.letter).join('') : null;

  const lookupProperBucketWithFem = (skel: string): ClassicProperNounEntry[] => {
    const direct = classicIdx.properBySkeleton.get(skel) ?? [];
    if (skel.endsWith('ة') && skel.length >= 4) {
      const mascBase = classicIdx.properBySkeleton.get(skel.slice(0, -1));
      if (mascBase && mascBase.length > 0) {
        const derivedFem: ClassicProperNounEntry[] = [];
        for (const m of mascBase) {
          const fem = deriveProductiveFeminineProperEntry(m);
          if (fem) derivedFem.push(fem);
        }
        if (derivedFem.length > 0) {
          return [...direct, ...derivedFem];
        }
      }
    }
    return direct;
  };

  const properCandidatesSet = new Set<ClassicProperNounEntry>();
  for (const item of lookupProperBucketWithFem(stemSkel)) properCandidatesSet.add(item);
  if (rawSkelForProper !== stemSkel) {
    for (const item of lookupProperBucketWithFem(rawSkelForProper)) properCandidatesSet.add(item);
  }
  if (bareAccSkel) {
    for (const item of lookupProperBucketWithFem(bareAccSkel)) properCandidatesSet.add(item);
  }

  for (const item of properCandidatesSet) {
    const { pn, targetUnits, isHuman: pnIsHuman, isMaqsur: pnIsMaqsur } = item;

    // Common triptote nouns (e.g. إِنْسَانٌ / الإِنْسَانُ / الْمُهَنْدِسَةُ) allow الـ and explicit Nom/Acc/Gen case endings
    if (pn.category === 'common') {
      if (unitsCompatible(peeledNoun.stemUnits, targetUnits)) {
        if (peeledNoun.grammaticalCase !== 'None') {
          registerCandidate({
            surface: cleanSurface,
            root: pn.root ?? 'NON-DERIVED',
            pattern: 'COMMON_NOUN',
            pos: 'N',
            gender: pn.gender,
            case: peeledNoun.grammaticalCase,
            case_type: peeledNoun.caseType,
            definite,
            role: 'common_noun',
            gloss: pn.gloss ?? pn.surface,
            number: 'SG',
            isHuman: pnIsHuman,
            hasTanwin: peeledNoun.hasTanwin,
          });
        } else {
          for (const implicitCase of pn.implicit_cases) {
            registerCandidate({
              surface: cleanSurface,
              root: pn.root ?? 'NON-DERIVED',
              pattern: isMaqsurSurface ? 'MAQSUR' : 'COMMON_NOUN',
              pos: 'N',
              gender: pn.gender,
              case: implicitCase,
              case_type: 'taqdiri',
              definite,
              role: 'common_noun',
              gloss: pn.gloss ?? pn.surface,
              isHuman: pnIsHuman,
            });
          }
        }
      } else if (bareAccStem && unitsCompatible(bareAccStem, targetUnits)) {
        registerCandidate({
          surface: cleanSurface,
          root: pn.root ?? 'NON-DERIVED',
          pattern: 'COMMON_NOUN',
          pos: 'N',
          gender: pn.gender,
          case: 'Acc',
          case_type: 'explicit',
          definite: false,
          role: 'common_noun',
          gloss: pn.gloss ?? pn.surface,
          number: 'SG',
          isHuman: pnIsHuman,
          hasTanwin: true,
        });
      }
      continue;
    }

    // Diptote proper/location nouns (ممنوع من الصرف: e.g. مَسْقَطُ Nom, مَسْقَطَ Acc/Gen, عُمَانَ Acc/Gen).
    // With الـ a diptote is triptote again (الصِّينِ Gen with kasra), so the
    // definite form takes its explicit case ending as written.
    if (pn.diptote) {
      if (definite && peeledNoun.grammaticalCase !== 'None' && unitsCompatible(peeledNoun.stemUnits, targetUnits)) {
        registerCandidate({
          surface: cleanSurface,
          root: pn.root ?? 'NON-DERIVED',
          pattern: 'LOCATION_NOUN',
          pos: 'N',
          gender: pn.gender,
          case: peeledNoun.grammaticalCase,
          case_type: peeledNoun.caseType,
          definite: true,
          role: pn.category === 'location' ? 'location' : 'proper_noun',
          gloss: pn.gloss ?? pn.surface,
        });
      } else if (!definite && unitsCompatible(peeledNoun.stemUnits, targetUnits)) {
        if (peeledNoun.grammaticalCase === 'Nom') {
          registerCandidate({
            surface: cleanSurface,
            root: pn.root ?? 'NON-DERIVED',
            pattern: 'DIPTOTE',
            pos: 'N',
            gender: pn.gender,
            case: 'Nom',
            case_type: 'explicit',
            definite: true,
            role: pn.category === 'location' ? 'location' : 'proper_noun',
            gloss: pn.gloss ?? pn.surface,
          });
        } else if (peeledNoun.grammaticalCase === 'Acc') {
          for (const dipCase of ['Acc', 'Gen'] as GrammaticalCase[]) {
            registerCandidate({
              surface: cleanSurface,
              root: pn.root ?? 'NON-DERIVED',
              pattern: 'DIPTOTE',
              pos: 'N',
              gender: pn.gender,
              case: dipCase,
              case_type: 'explicit',
              definite: true,
              role: pn.category === 'location' ? 'location' : 'proper_noun',
              gloss: pn.gloss ?? pn.surface,
            });
          }
        } else if (peeledNoun.grammaticalCase === 'Gen') {
          registerCandidate({
            surface: cleanSurface,
            root: pn.root ?? 'NON-DERIVED',
            pattern: 'DIPTOTE',
            pos: 'N',
            gender: pn.gender,
            case: 'Gen',
            case_type: 'explicit',
            definite: true,
            role: pn.category === 'location' ? 'location' : 'proper_noun',
            gloss: pn.gloss ?? pn.surface,
          });
        } else {
          for (const implicitCase of pn.implicit_cases) {
            registerCandidate({
              surface: cleanSurface,
              root: pn.root ?? 'NON-DERIVED',
              pattern: 'DIPTOTE',
              pos: 'N',
              gender: pn.gender,
              case: implicitCase,
              case_type: 'taqdiri',
              definite: true,
              role: pn.category === 'location' ? 'location' : 'proper_noun',
              gloss: pn.gloss ?? pn.surface,
            });
          }
        }
      }
      continue;
    }

    // Standard Maqsur / Proper Nouns (cannot take الـ)
    if (!definite) {
      if (!pnIsMaqsur && peeledNoun.grammaticalCase !== 'None' && unitsCompatible(peeledNoun.stemUnits, targetUnits)) {
        registerCandidate({
          surface: cleanSurface,
          root: pn.root ?? 'NON-DERIVED',
          pattern: 'PROPER_NOUN',
          pos: 'N',
          gender: pn.gender,
          case: peeledNoun.grammaticalCase,
          case_type: peeledNoun.caseType,
          definite: true,
          role: pn.category === 'location' ? 'location' : 'proper_noun',
          gloss: pn.gloss ?? pn.surface,
          hasTanwin: peeledNoun.hasTanwin,
        });
      } else if (unitsCompatible(rawUnits, targetUnits)) {
        for (const implicitCase of pn.implicit_cases) {
          registerCandidate({
            surface: cleanSurface,
            root: pn.root ?? 'NON-DERIVED',
            pattern: pnIsMaqsur ? 'MAQSUR' : 'PROPER_NOUN',
            pos: 'N',
            gender: pn.gender,
            case: implicitCase,
            case_type: 'taqdiri',
            definite: true,
            role: 'proper_noun',
            gloss: pn.gloss ?? pn.surface,
          });
        }
      }
    }
  }

  // 1b. O(1) Enclitic/Proclitic-attached common & proper nouns (e.g. مَدْرَسَتِهِ، كِتَابُهُ، مُهَنْدِسَتُهُ، بِمَدْرَسَتِهِ)
  if (!definite && candidates.length === 0) {
    const cliticHyps = peelCliticHypotheses(cleanSurface).filter(
      (h) => h.enclitic !== null || h.hasPrepositionProclitic || h.proclitics.some((p) => p.kind === 'CONJ')
    );
    if (cliticHyps.length > 0) {
      for (const hyp of cliticHyps) {
        const hypStemUnits = parseArabicUnits(hyp.stem);
        const hypPeeled = peelNounCaseEnding(hypStemUnits);
        const tryStemUnits = hypPeeled.stemUnits;
        const tryBare = tryStemUnits.map((u) => u.letter).join('');
        const restoredTaUnits =
          tryBare.endsWith('ت') && hyp.enclitic
            ? [...tryStemUnits.slice(0, -1), { ...tryStemUnits[tryStemUnits.length - 1], letter: 'ة' }]
            : null;
        const restoredBare = restoredTaUnits ? `${tryBare.slice(0, -1)}ة` : null;
        const cliticBucket = [
          ...lookupProperBucketWithFem(tryBare),
          ...(restoredBare ? lookupProperBucketWithFem(restoredBare) : []),
        ];
        for (const item of cliticBucket) {
          const { pn, targetUnits, isHuman } = item;
          const matched =
            unitsCompatible(tryStemUnits, targetUnits) ||
            (restoredTaUnits !== null && unitsCompatible(restoredTaUnits, targetUnits));
          if (!matched) continue;
          const casesToEmit: GrammaticalCase[] =
            hypPeeled.grammaticalCase !== 'None'
              ? [hypPeeled.grammaticalCase]
              : hyp.hasPrepositionProclitic
                ? ['Gen']
                : ['Nom', 'Acc', 'Gen'];
          for (const gCase of casesToEmit) {
            if (hyp.hasPrepositionProclitic && gCase !== 'Gen') continue;
            registerCandidate({
              surface: cleanSurface,
              root: pn.root ?? 'NON-DERIVED',
              pattern: pn.category === 'location' ? 'LOCATION_NOUN' : 'COMMON_NOUN',
              pos: 'N',
              gender: pn.gender,
              case: gCase,
              case_type: hypPeeled.grammaticalCase !== 'None' ? 'explicit' : 'taqdiri',
              definite: Boolean(hyp.enclitic) || hyp.hasDefiniteArticle || pn.category === 'proper',
              role: pn.category === 'location' ? 'location' : 'common_noun',
              gloss: pn.gloss ?? pn.surface,
              number: 'SG',
              clitics: hyp,
              isHuman,
            });
          }
        }
      }
    }
  }

  // 2. O(1) Consonant-Skeleton Indexed Root × Pattern Morphological Unzipping

  if (!definite && !peeledNoun.hasTanwin) {
    const rawSkeleton = rawUnits.map((u) => u.letter).join('');
    const verbEntries = classicIdx.verbBySkeleton.get(rawSkeleton);
    if (verbEntries) {
      for (const item of verbEntries) {
        if (unitsCompatible(rawUnits, item.targetUnits)) {
          const classicMood: CandidateTuple['mood'] = item.patternEntry.role.startsWith('jussive_verb')
            ? 'jussive'
            : 'past';
          registerCandidate({
            surface: cleanSurface,
            root: item.rootEntry.root,
            pattern: item.patternEntry.pattern,
            pos: 'V',
            gender: item.patternEntry.gender,
            case: 'None',
            case_type: 'unmarked',
            definite: false,
            role: item.patternEntry.role,
            gloss: item.synth.structural_meaning,
            mood: classicMood,
          });
        }
      }
    }
  }

  const afterDefSkeleton = afterDefinite.map((u) => u.letter).join('');
  const maqsurEntries = classicIdx.maqsurBySkeleton.get(afterDefSkeleton);
  if (maqsurEntries) {
    for (const item of maqsurEntries) {
      if (unitsCompatible(afterDefinite, item.targetUnits)) {
        const implicitCases: GrammaticalCase[] = ['Nom', 'Acc'];
        for (const c of implicitCases) {
          registerCandidate(
            {
              surface: cleanSurface,
              root: item.rootEntry.root,
              pattern: item.patternEntry.pattern,
              pos: 'N',
              gender: item.patternEntry.gender,
              case: c,
              case_type: 'taqdiri',
              definite,
              role: item.patternEntry.role,
              gloss: item.synth.structural_meaning,
            },
            true
          );
        }
      }
    }
  }

  const peeledSkeleton = peeledNoun.stemUnits.map((u) => u.letter).join('');
  const nounEntries = classicIdx.nounBySkeleton.get(peeledSkeleton);
  if (nounEntries) {
    for (const item of nounEntries) {
      if (unitsCompatible(peeledNoun.stemUnits, item.targetUnits)) {
        registerCandidate({
          surface: cleanSurface,
          root: item.rootEntry.root,
          pattern: item.patternEntry.pattern,
          pos: 'N',
          gender: item.patternEntry.gender,
          case: peeledNoun.grammaticalCase,
          case_type: peeledNoun.caseType,
          definite,
          role: item.patternEntry.role,
          gloss: item.synth.structural_meaning,
          number: 'SG',
          hasTanwin: peeledNoun.hasTanwin,
        });
      }
    }
  }

  // 3. Extended Sprint 1–2 Morphological Engine (Forms I–X, Clitics, Weak/Doubled Phonology, Dual/Plural)
  // Triggered whenever classic Step 0–2 produced no candidates, OR when a non-definite enclitic token
  // only matched a bulk noun and still needs its V+ObjClitic analysis (e.g. قَرَأَهُ / كَتَبَهُ).
  const needsEncliticVerbAnalysis =
    !definite &&
    !candidates.some((c) => c.pos === 'V') &&
    peelCliticHypotheses(cleanSurface).some((h) => h.enclitic !== null);
  // Derived weak-verb shapes whose noun homograph shadows the verb
  // (أَجْرَى فَعْلَى noun vs Form IV verb; اِحْتَاجَ/يَحْتَاجُ VIII
  // hollow): extended morphology must run even with noun candidates.
  const bareForVerbShape = stripDiacritics(cleanSurface);
  const needsDerivedVerbAnalysis =
    !definite &&
    !candidates.some((c) => c.pos === 'V') &&
    (/^[أإ].*[ىا]$/.test(bareForVerbShape) ||
      /^[اإ].ت.*ا.$/.test(bareForVerbShape) ||
      /^[يتن].ت.*ا.$/.test(bareForVerbShape));
  if (candidates.length === 0 || needsEncliticVerbAnalysis || needsDerivedVerbAnalysis) {
    const extendedAnalyses = analyzeTokenMorphology(cleanSurface, corpus);
    for (const m of extendedAnalyses) {
      const extKey = [
        m.root,
        m.pattern,
        m.pos,
        m.gender,
        m.number,
        m.case,
        m.case_type,
        m.definite,
        m.clitics.proclitics.map((p) => p.bare).join('+'),
        m.clitics.enclitic?.bare ?? '',
      ].join('|');

      if (!seenKeys.has(extKey)) {
        seenKeys.set(extKey, candidates.length);
        const derivedHuman =
          m.pos === 'N'
            ? deriveHumannessFromOntology({
                surface: cleanSurface,
                stem: m.clitics.stem,
                pattern: m.pattern,
                role: m.slot,
                isBrokenPlural: m.isBrokenPlural,
                rootHumanHint: m.isHuman,
              })
            : undefined;
        const extMood: CandidateTuple['mood'] | undefined =
          m.pos === 'V'
            ? m.slot.includes('jussive')
              ? 'jussive'
              : m.slot.includes('subjunctive')
                ? 'subjunctive'
                : m.slot.startsWith('present_')
                  ? 'indicative'
                  : 'past'
            : undefined;
        candidates.push({
          surface: cleanSurface,
          root: m.root,
          pattern: m.pattern,
          pos: m.pos,
          gender: m.gender,
          case: m.case,
          case_type: m.case_type,
          definite: m.definite,
          role: m.slot,
          gloss: `${m.inflectionLabel} (${m.root})`,
          number: m.number,
          hasTanwin: m.hasTanwin,
          verbForm: m.verbForm,
          ...(extMood ? { mood: extMood } : {}),
          clitics: m.clitics,
          ...(m.phonologyTrace.length > 0 ? { phonologyTrace: m.phonologyTrace } : {}),
          ...(m.isBrokenPlural ? { isBrokenPlural: true } : {}),
          ...(typeof derivedHuman === 'boolean' ? { isHuman: derivedHuman } : {}),
        });
      }
    }
  }

  // Productive nisba / sound-feminine-plural fallback for vocalized surfaces
  // the beam generated algebraically (الْمِصْرِيَّةِ, شَرِكَاتُ): the verifier
  // must be able to re-analyze what the beam can generate.
  // Diptote (ممنوع من الصرف) proper nouns: Genitive is marked with fatha
  // (فِي لُبْنَانَ). Add a Gen candidate alongside the Acc reading.
  const DIPTOTES = new Set([
    'مصر', 'سوريا', 'سورية', 'غزة', 'فلسطين', 'ايران', 'إيران', 'امريكا',
    'أمريكا', 'تركيا', 'اسرائيل', 'إسرائيل', 'لبنان', 'صين', 'الجزائر',
    'السعودية', 'قطر', 'بغداد', 'دمشق', 'بيروت', 'عمان', 'مسقط',
  ]);
  const bareDiptote = stripDiacritics(cleanSurface).replace(/^ال/, '');
  if (
    DIPTOTES.has(bareDiptote) &&
    /َ$/.test(cleanSurface) &&
    !candidates.some((c) => c.case === 'Gen')
  ) {
    candidates.push({
      surface: cleanSurface,
      root: 'NON-DERIVED',
      pattern: 'DIPTOTE',
      pos: 'N',
      gender: 'F',
      case: 'Gen',
      case_type: 'explicit',
      definite: true,
      role: 'proper_noun',
      gloss: 'Diptote proper noun, Genitive with fatha (ممنوع من الصرف)',
      number: 'SG',
      hasTanwin: false,
    });
  }

  // Weak-final past + enclitic (اشْتَرَاهُ، دَعَاهُ): ى-final stem
  // surfaces with ا before the pronoun; re-analyze the ى stem.
  if (candidates.length === 0) {
    const m = cleanSurface.match(/^(.+?)ا(هُ|هَا|هُمْ|هُنَّ|نَا|كَ|كِ)$/);
    if (m) {
      const stemResult = unzipWord(`${m[1]}ى`, corpus);
      for (const c of stemResult.candidates) {
        if (c.pos !== 'V') continue;
        candidates.push({ ...c, surface: cleanSurface, definite: true,
          clitics: { ...(c.clitics ?? {}), enclitic: { bare: stripDiacritics(m[2]), surface: m[2], gender: m[2].startsWith('ها')||m[2].startsWith('هن') ? 'F' : 'M', number: 'SG', label: 'object pronoun' } } as never });
      }
    }
  }

  // Attached conjunction proclitic on a verb: وَأَكَّدَ = و + أكد.
  // Guard: و/ف + ا is the فاعل pattern with و/ف as first radical
  // (فَاعِلِيَّة, وَاجِب), not a conjunction — peeling loses the radical
  // (فاعلية -> ا-ع-ل). وَقَالَ-type hollow verbs are handled below.
  if (candidates.length === 0 && /^[وف]/.test(cleanSurface) && !/^[وف]َ?ا/.test(cleanSurface)) {
    const rest = cleanSurface.slice(1);
    if (stripDiacritics(rest).length >= 3) {
      const restResult = unzipWord(rest, corpus);
      for (const c of restResult.candidates) {
        candidates.push({
          ...c,
          surface: cleanSurface,
          clitics: {
            original: cleanSurface,
            proclitics: [{ surface: cleanSurface[0], bare: cleanSurface[0], kind: 'CONJ' as const,
              label: 'conjunction proclitic', forcesGenitive: false, makesDefinite: false },
              ...(c.clitics?.proclitics ?? [])],
            stem: c.clitics?.stem ?? rest,
            enclitic: c.clitics?.enclitic ?? null,
            hasDefiniteArticle: c.clitics?.hasDefiniteArticle ?? false,
            hasPrepositionProclitic: c.clitics?.hasPrepositionProclitic ?? false,
            hasConjunctionProclitic: true,
            forcesGenitive: c.clitics?.forcesGenitive ?? false,
            makesDefiniteByPossessive: c.clitics?.makesDefiniteByPossessive ?? false,
            peelSteps: [...(c.clitics?.peelSteps ?? []), `conjunction proclitic ${cleanSurface[0]}`],
          },
        });
      }
    }
  }

  // Generic productive-shape fallback: Form II verb (أَكَّدَ), masdar
  // فِعَال (شِرَاءَ), dual (ضَحِيَّتَانِ), sound masc plural (إِسْرَائِيلِيِّينَ),
  // written tanwin-alif (قَرَاراً), plural/dual verb (يَدْعَمُونَ).
  if (candidates.length === 0) {
    const bare = stripDiacritics(cleanSurface);
    const fv = cleanSurface.match(/([\u064B-\u0650])\u0651?$/)?.[1];
    const gcase: GrammaticalCase =
      fv === '\u064F' || fv === '\u064C'
        ? 'Nom'
        : fv === '\u064E' || fv === '\u064B'
          ? 'Acc'
          : fv === '\u0650' || fv === '\u064D'
            ? 'Gen'
            : 'None';
    const pushN = (pattern: string, number: 'SG' | 'DU' | 'PL', gender: Gender = 'M', rootStem?: string) => {
      if (gcase === 'None') return;
      candidates.push({
        surface: cleanSurface,
        root: extractRootFromBareStem(rootStem ?? bare, corpus, cleanSurface),
        pattern, pos: 'N',
        gender, case: gcase, case_type: 'explicit',
        definite: bare.startsWith('ال'), role: 'common_noun',
        gloss: `Productive ${pattern}`, number,
        hasTanwin: /[\u064B\u064C\u064D]/.test(cleanSurface),
      });
    };
    if (cleanSurface.includes('\u0651')) {
      // فَعَّلَ past verb shape: C1 vowel C2 shadda vowel C3 fatha
      if (/َ$/.test(cleanSurface) && bare.length === 3) {
        candidates.push({
          surface: cleanSurface, root: extractRootFromBareStem(bare, corpus, cleanSurface), pattern: 'فَعَّلَ', pos: 'V',
          gender: 'M', case: 'None', case_type: 'unmarked', definite: false,
          role: 'past_verb', gloss: 'Form II past verb', mood: 'past', verbForm: 'II',
        });
      }
    }
    if (/اء$/.test(bare) && bare.length >= 4) pushN('فِعَال', 'SG');
    // Written tanwin-alif adjective (جَيِّدًا، كَبِيرًا): Acc indefinite.
    if (/ًا$/.test(cleanSurface) && bare.length >= 4 && bare.endsWith('ا')) {
      candidates.push({
        surface: cleanSurface, root: extractRootFromBareStem(bare.slice(0, -1), corpus, cleanSurface),
        pattern: 'فَعِيل', pos: 'N', gender: 'M', case: 'Acc', case_type: 'explicit',
        definite: false, role: 'adjective', gloss: 'Tanwin-alif adjective (Acc)',
        number: 'SG', hasTanwin: true,
      });
    }
    // Time adverbs (أَمْسِ indeclinable, الْآنَ، غَدًا): ظرف زمان Acc.
    // Beam generates these; verifier re-analysis must not OOV them.
    if (/^(أمس|امس|الآن|الان|غدا)$/.test(bare)) {
      candidates.push({
        surface: cleanSurface, root: bare.startsWith('غ') ? 'غ-د-و' : bare.includes('ن') && bare.length > 3 ? 'أ-ي-ن' : 'أ-م-س',
        pattern: 'TIME_ADV', pos: 'N', gender: 'M', case: 'Acc',
        case_type: 'taqdiri', definite: bare !== 'غدا', role: 'time_adverb',
        gloss: 'Time adverb (ظرف زمان)', number: 'SG', hasTanwin: false,
      });
    }
    // Closed-class Acc adverbs (جِدًّا، كَثِيرًا، دَائِمًا): beam
    // generates these; verifier re-analysis must not OOV them.
    if (/^(جدا|كثيرا|قليلا|دائما|غالبا|احيانا|أحيانا|فورا|ايضا|أيضا|تماما|تقريبا|خصوصا|عموما|حاليا|سابقا|لاحقا|مباشرة|تدريجيا|نهائيا|فعلا|حقا|طبعا|ابدا|أبدا)$/.test(bare)) {
      candidates.push({
        surface: cleanSurface, root: extractRootFromBareStem(bare.replace(/ا$/, ''), corpus, cleanSurface),
        pattern: 'ADVERB', pos: 'N', gender: 'M', case: 'Acc',
        case_type: 'explicit', definite: false, role: 'adverb',
        gloss: 'Accusative adverb', number: 'SG', hasTanwin: true,
      });
    }
    // اِفْتِعَال/اِنْفِعَال masdar (الْاِمْتِحَانِ، الاِجْتِمَاعُ): case from
    // final vowel; must precede DUAL (…ان is pattern, not dual suffix).
    const iftiBare = bare.replace(/^ال/, '');
    if (/^ا.ت.ا.$/.test(iftiBare)) pushN('اِفْتِعَال', 'SG', 'M', iftiBare);
    else if (/^ان..ا.$/.test(iftiBare)) pushN('اِنْفِعَال', 'SG', 'M', iftiBare);
    if (/(تان|ان)$/.test(bare) && bare.length >= 5 && !/^ا.ت.ا.$/.test(iftiBare) && !/^ان..ا.$/.test(iftiBare)) {
      candidates.push({
        surface: cleanSurface,
        root: extractRootFromBareStem(bare.replace(/(تان|ان)$/, ''), corpus, cleanSurface),
        pattern: 'DUAL', pos: 'N',
        gender: bare.includes('ت') ? 'F' : 'M', case: 'Nom', case_type: 'explicit',
        definite: bare.startsWith('ال'), role: 'common_noun', gloss: 'Dual',
        number: 'DU', hasTanwin: false,
      });
    }
    if (/(تين|ين)$/.test(bare) && bare.length >= 5) {
      for (const c of ['Acc', 'Gen'] as GrammaticalCase[]) {
        candidates.push({
          surface: cleanSurface,
          root: extractRootFromBareStem(bare.replace(/(تين|ين)$/, ''), corpus, cleanSurface),
          pattern: 'DUAL', pos: 'N',
          gender: 'M', case: c, case_type: 'explicit',
          definite: bare.startsWith('ال'), role: 'common_noun', gloss: 'Dual oblique',
          number: 'DU', hasTanwin: false,
        });
      }
      for (const c of ['Acc', 'Gen'] as GrammaticalCase[]) {
        candidates.push({
          surface: cleanSurface,
          root: extractRootFromBareStem(bare.replace(/ين$/, ''), corpus, cleanSurface),
          pattern: 'SOUND_MASC_PLURAL', pos: 'N',
          gender: 'M', case: c, case_type: 'explicit',
          definite: bare.startsWith('ال'), role: 'common_noun', gloss: 'Sound masc plural oblique',
          number: 'PL', hasTanwin: false,
        });
      }
    }
    if (/ونَ$/.test(cleanSurface) && /^[يتن]/.test(bare)) {
      candidates.push({
        surface: cleanSurface,
        root: extractRootFromBareStem(bare.replace(/ون$/, '').slice(1), corpus, cleanSurface),
        pattern: 'يَفْعُلُ', pos: 'V',
        gender: 'M', case: 'None', case_type: 'unmarked', definite: false,
        role: 'present_verb', gloss: 'Plural present verb', mood: 'indicative', number: 'PL',
      });
    }
    if (/اً$/.test(cleanSurface)) pushN('TANWIN_ACC', 'SG', 'M', bare.slice(0, -1));
  }

  // Preposition + pronoun enclitic (بِهَا، لَهَا، فِيهَا، عَلَيْهَا): PP token.
  {
    const barePP = stripDiacritics(cleanSurface);
    const m = barePP.match(/^(ب|ل|في|على|إلى|الى|من|عن)(ها|هم|هن|هما|نا|كم|كن|ه|ك|ي)$/);
    if (m && barePP.length >= 3 && !candidates.some((c) => c.pattern === 'PREP_PRON')) {
      candidates.push({
        surface: cleanSurface,
        root: 'PREP_PRON',
        pattern: 'PREP_PRON',
        pos: 'N',
        gender: m[2] === 'ها' || m[2] === 'هن' ? 'F' : 'M',
        case: 'Gen',
        case_type: 'explicit',
        definite: true,
        role: 'prep_pronoun',
        gloss: 'Preposition + pronoun (جار ومجرور ضمير)',
        number: m[2] === 'هم' || m[2] === 'هن' || m[2] === 'كم' || m[2] === 'كن' ? 'PL' : 'SG',
        hasTanwin: false,
        clitics: {
          original: cleanSurface,
          proclitics: [{ kind: 'PREP', surface: m[1], bare: m[1], label: 'preposition' } as never],
          stem: m[2],
          enclitic: null,
          hasDefiniteArticle: false,
          hasPrepositionProclitic: true,
          hasConjunctionProclitic: false,
          forcesGenitive: true,
          makesDefiniteByPossessive: false,
          peelSteps: [],
        },
      });
    }
  }

  // أَفَاعِل broken plural (الْأَجَانِبُ) and فَاعُول noun (قَانُونِ):
  // productive patterns the lexicon may not list.
  {
    const bareX = stripDiacritics(cleanSurface);
    const fvX = cleanSurface.match(/([\u064B-\u0650])\u0651?$/)?.[1];
    const caseX: GrammaticalCase =
      fvX === '\u064F' || fvX === '\u064C' ? 'Nom'
      : fvX === '\u064E' || fvX === '\u064B' ? 'Acc'
      : fvX === '\u0650' || fvX === '\u064D' ? 'Gen' : 'None';
    if (caseX !== 'None') {
      if (/^ال[اأ].ا..$/.test(bareX) && !candidates.some((c) => c.number === 'PL' && c.case === caseX)) {
        candidates.push({
          surface: cleanSurface, root: extractRootFromBareStem(bareX, corpus, cleanSurface), pattern: 'أَفَاعِل', pos: 'N',
          gender: 'M', case: caseX, case_type: 'explicit', definite: true,
          role: 'broken_plural', gloss: 'Broken plural afāʿil (جمع تكسير)',
          number: 'PL', hasTanwin: false, isBrokenPlural: true,
        });
      }
      if (/^.ا.و.$/.test(bareX) && candidates.length === 0) {
        candidates.push({
          surface: cleanSurface, root: extractRootFromBareStem(bareX, corpus, cleanSurface), pattern: 'فَاعُول', pos: 'N',
          gender: 'M', case: caseX, case_type: 'explicit',
          definite: bareX.startsWith('ال'), role: 'common_noun',
          gloss: 'Noun fāʿūl (فاعول)', number: 'SG',
          hasTanwin: /[\u064B\u064C\u064D]$/.test(cleanSurface),
        });
      }
    }
    // ا-final foreign proper noun (بِرِيطَانِيَا): taqdiri Nom/Gen.
    if (
      bareX.length >= 5 && bareX.endsWith('ا') && !bareX.startsWith('ال') &&
      !cleanSurface.includes('\u064B') &&
      !/[\u064B-\u0650]$/.test(cleanSurface) &&
      !candidates.some((c) => c.pos === 'N' && (c.case === 'Nom' || c.case === 'Gen'))
    ) {
      for (const c of ['Nom', 'Gen'] as GrammaticalCase[]) {
        candidates.push({
          surface: cleanSurface, root: 'NON-DERIVED', pattern: 'DIPTOTE', pos: 'N',
          gender: 'F', case: c, case_type: 'taqdiri', definite: true,
          role: 'proper_noun', gloss: 'Foreign proper noun, taqdiri case',
          number: 'SG', hasTanwin: false,
        });
      }
    }
  }

  // Future proclitic سـ + present verb (سَيَفْتَتِحُ): re-analyze remainder.
  if (/^سَ[يتنأ]/.test(cleanSurface) && candidates.length === 0) {
    const rest = cleanSurface.slice(2);
    for (const c of unzipWord(rest, corpus).candidates) {
      if (c.pos === 'V') candidates.push({ ...c, surface: cleanSurface });
    }
  }

  // Productive broken plurals the lexicon may not list:
  // فُعَلَاء human plural (الزُّعَمَاءُ، الْوُزَرَاءِ) and مَفَاعِل
  // non-human plural (الْمَبَادِئِ، الْمَوَانِئِ، الْمَدَارِسُ).
  {
    const bareBP = stripDiacritics(cleanSurface);
    const fvBP = cleanSurface.match(/([\u064B-\u0650])\u0651?$/)?.[1];
    const caseBP: GrammaticalCase =
      fvBP === '\u064F' || fvBP === '\u064C'
        ? 'Nom'
        : fvBP === '\u064E' || fvBP === '\u064B'
          ? 'Acc'
          : fvBP === '\u0650' || fvBP === '\u064D'
            ? 'Gen'
            : 'None';
    if (caseBP !== 'None' && !candidates.some((c) => c.number === 'PL' && c.case === caseBP)) {
      const isFu3alaa =
        bareBP.startsWith('ال') && bareBP.length >= 7 && bareBP.endsWith('اء') &&
        cleanSurface.includes('\u064F') && cleanSurface.includes('\u064E');
      const isMafa3il =
        (/^ال..ا..$/.test(bareBP) && bareBP[2] === 'م') ||
        /^م.ا..$/.test(bareBP) ||
        /^مآ..$/.test(bareBP) ||
        /^..ا[ئؤ].$/.test(bareBP);
      if (isFu3alaa || isMafa3il) {
        candidates.push({
          surface: cleanSurface,
          root: extractRootFromBareStem(bareBP, corpus, cleanSurface),
          pattern: isFu3alaa ? 'فُعَلَاء' : 'مَفَاعِل',
          pos: 'N',
          gender: isFu3alaa ? 'M' : 'F',
          case: caseBP,
          case_type: 'explicit',
          definite: bareBP.startsWith('ال'),
          role: 'broken_plural',
          gloss: isFu3alaa ? 'Broken plural fuʿalāʾ (جمع تكسير)' : 'Broken plural mafāʿil (جمع تكسير)',
          number: 'PL',
          hasTanwin: false,
          isBrokenPlural: true,
          isHuman: isFu3alaa,
        });
      }
    }
  }

  const bareForFaalan = stripDiacritics(cleanSurface);
  const isFaalanShape = /^(ال)?...ان$/.test(bareForFaalan);
  const isNisbaShape =
    /ي[\u064B-\u0650]?\u0651/.test(cleanSurface) &&
    /(ية|ي)$/.test(bareForFaalan) &&
    bareForFaalan.length >= 4 &&
    !candidates.some((c) => c.pattern === 'NISBA');
  if (candidates.length === 0 || isFaalanShape || isNisbaShape) {
    const bare = stripDiacritics(cleanSurface);
    const finalVowel = cleanSurface.match(/([\u064B-\u0650])\u0651?$/)?.[1];
    const grammaticalCase: GrammaticalCase =
      finalVowel === '\u064F' || finalVowel === '\u064C'
        ? 'Nom'
        : finalVowel === '\u064E' || finalVowel === '\u064B'
          ? 'Acc'
          : finalVowel === '\u0650' || finalVowel === '\u064D'
            ? 'Gen'
            : 'None';
    const isNisba =
      /ي[\u064B-\u0650]?\u0651/.test(cleanSurface) && /(ية|ي)$/.test(bare) && bare.length >= 4;
    // Sound feminine plural fallback requires an attested feminine stem
    // (شركات <- شركة); unattested stems stay OOV (زبرجدات).
    const femStem = bare.replace(/^ال/, '').replace(/ات$/, 'ة');
    const isFemPlural =
      /ات$/.test(bare) &&
      bare.length >= 5 &&
      (classicIdx.properBySkeleton.has(femStem) ||
        classicIdx.properBySkeleton.has(femStem.replace(/ة$/, '')) ||
        classicIdx.nounBySkeleton.has(femStem.replace(/ة$/, '')));
    const isFaalan = isFaalanShape && grammaticalCase !== 'None';
    if ((isNisba || isFemPlural || isFaalan) && grammaticalCase !== 'None') {
      candidates.push({
        surface: cleanSurface,
        root: extractRootFromBareStem(
          isNisba
            ? bare.replace(/^ال/, '').replace(/(ية|ي)$/, '')
            : isFemPlural
              ? bare.replace(/^ال/, '').replace(/ات$/, '')
              : bare,
          corpus,
          cleanSurface,
        ),
        pattern: isNisba ? 'NISBA' : isFemPlural ? 'SOUND_FEM_PLURAL' : 'فَعَلَان',
        pos: 'N',
        gender: isFaalan ? 'M' : isNisba && !bare.endsWith('ية') ? 'M' : 'F',
        case: grammaticalCase,
        case_type: 'explicit',
        definite: bare.startsWith('ال'),
        role: isNisba ? 'nisba_adjective' : isFemPlural ? 'sound_fem_plural' : 'masdar',
        gloss: isNisba
          ? 'Nisba adjective (النسبة)'
          : isFemPlural
            ? 'Sound feminine plural (جمع مؤنث سالم)'
            : 'Masdar faʿalān (مصدر فعلان)',
        number: isFemPlural ? 'PL' : 'SG',
        hasTanwin: /[\u064B\u064C\u064D]$/.test(cleanSurface),
      });
    }
  }

  // Dual/plural present verb surfaces (تَبْحُثَانِ، يَعْتَقِلُوا): the
  // dual-noun fallback otherwise shadows the verb reading entirely.
  {
    const bareV = stripDiacritics(cleanSurface);
    if (/^[يتن]/.test(bareV) && bareV.length >= 5) {
      const genderV: Gender = bareV.startsWith('ت') ? 'F' : 'M';
      if (/انِ$/.test(cleanSurface) && !candidates.some((c) => c.pos === 'V' && c.number === 'DU')) {
        candidates.push({
          surface: cleanSurface,
          root: extractRootFromBareStem(bareV.replace(/ان$/, '').slice(1), corpus, cleanSurface),
          pattern: 'يَفْعُلُ', pos: 'V',
          gender: genderV, case: 'None', case_type: 'unmarked', definite: false,
          role: 'present_verb_dual', gloss: 'Dual present verb (انِ)',
          mood: 'indicative', number: 'DU',
        });
      }
      if (/وا$/.test(bareV) && !candidates.some((c) => c.pos === 'V' && c.number === 'PL')) {
        // وا is syncretic subjunctive/jussive.
        for (const mood of ['subjunctive', 'jussive'] as const) {
          candidates.push({
            surface: cleanSurface,
            root: extractRootFromBareStem(bareV.replace(/وا$/, '').slice(1), corpus, cleanSurface),
            pattern: 'يَفْعُلُ', pos: 'V',
            gender: genderV, case: 'None', case_type: 'unmarked', definite: false,
            role: 'present_verb_plural', gloss: 'Plural present verb (وا)',
            mood, number: 'PL',
          });
        }
      }
    }
  }

  // تَفَعُّل masdar with medial weak radical (تَدَهْوُرِ) or gemination
  // (تَعَمُّقِ), optionally under a ب/ل proclitic: the beam generates
  // these algebraically, so the verifier must re-analyze them.
  {
    const m = cleanSurface.match(/^([بل]ِ)?تَ.َ.ْوُ.(.)$/) ?? cleanSurface.match(/^([بل]ِ)?تَ.َ.ُّ.(.)$/);
    if (m && !candidates.some((c) => c.pattern === 'تَفَعُّل')) {
      const fv = cleanSurface.match(/([\u064B-\u0650])$/)?.[1];
      const gcase: GrammaticalCase = m[1]
        ? 'Gen'
        : fv === '\u064F' || fv === '\u064C' ? 'Nom'
        : fv === '\u064E' || fv === '\u064B' ? 'Acc'
        : fv === '\u0650' || fv === '\u064D' ? 'Gen' : 'None';
      if (gcase !== 'None') {
        candidates.push({
          surface: cleanSurface, root: extractRootFromBareStem(stripDiacritics(m[1] ? cleanSurface.slice(2) : cleanSurface), corpus, cleanSurface), pattern: 'تَفَعُّل', pos: 'N',
          gender: 'M', case: gcase, case_type: 'explicit',
          definite: false, role: 'masdar', gloss: 'Masdar tafaʿʿul (مصدر تفعّل)',
          number: 'SG', hasTanwin: /[\u064B\u064C\u064D]$/.test(cleanSurface),
          ...(m[1]
            ? {
                clitics: {
                  original: cleanSurface,
                  proclitics: [{ kind: 'PREP', surface: m[1], bare: m[1][0], label: 'preposition' } as never],
                  stem: cleanSurface.slice(2),
                  enclitic: null,
                  hasDefiniteArticle: false,
                  hasPrepositionProclitic: true,
                  hasConjunctionProclitic: false,
                  forcesGenitive: true,
                  makesDefiniteByPossessive: false,
                  peelSteps: [],
                },
              }
            : {}),
        });
      }
    }
  }

  // فَوَاعِل diptote broken plural (حَوَافِزَ Gen/Acc with fatha, no tanwin).
  {
    const bareF = stripDiacritics(cleanSurface);
    if (
      /^.وا..$/.test(bareF) && /َ$/.test(cleanSurface) &&
      !candidates.some((c) => c.number === 'PL')
    ) {
      for (const c of ['Gen', 'Acc'] as GrammaticalCase[]) {
        candidates.push({
          surface: cleanSurface, root: extractRootFromBareStem(bareF, corpus, cleanSurface), pattern: 'فَوَاعِل', pos: 'N',
          gender: 'M', case: c, case_type: 'explicit', definite: false,
          role: 'broken_plural', gloss: 'Diptote broken plural fawāʿil (جمع تكسير)',
          number: 'PL', hasTanwin: false, isBrokenPlural: true, isHuman: false,
        });
      }
    }
  }

  // Quantity nouns مليون/مليار and sound-masculine-plural construct
  // (مرشحو الإخوان): case from the written final vowel.
  {
    const bareQ = stripDiacritics(cleanSurface);
    const fvQ = cleanSurface.match(/([\u064B-\u0650])$/)?.[1];
    const caseQ: GrammaticalCase =
      fvQ === '\u064F' || fvQ === '\u064C' ? 'Nom'
      : fvQ === '\u064E' || fvQ === '\u064B' ? 'Acc'
      : fvQ === '\u0650' || fvQ === '\u064D' ? 'Gen' : 'None';
    if ((bareQ === 'مليون' || bareQ === 'مليار') && caseQ !== 'None' &&
        !candidates.some((c) => c.pattern === 'QUANTITY')) {
      candidates.push({
        surface: cleanSurface, root: 'NON-DERIVED', pattern: 'QUANTITY', pos: 'N',
        gender: 'M', case: caseQ, case_type: 'explicit', definite: false,
        role: 'quantity', gloss: 'Quantity noun (مليون/مليار)',
        number: 'SG', hasTanwin: /[\u064B\u064C\u064D]$/.test(cleanSurface),
      });
    }
    if (
      bareQ.length >= 5 && bareQ.endsWith('و') && /ُو$/.test(cleanSurface) &&
      !candidates.some((c) => c.number === 'PL' && c.case === 'Nom')
    ) {
      candidates.push({
        surface: cleanSurface, root: extractRootFromBareStem(bareQ.slice(0, -1), corpus, cleanSurface), pattern: 'SOUND_MASC_PLURAL', pos: 'N',
        gender: 'M', case: 'Nom', case_type: 'explicit', definite: false,
        role: 'sound_masc_plural_construct', gloss: 'Sound masc plural construct (مرشحو)',
        number: 'PL', hasTanwin: false, isHuman: true,
      });
    }
  }


  // Re-analysis of beam-generated Classical shapes: أيّ construct
  // interrogative, imperative, اِسْم construct, doubled-final noun,
  // present 1sg, past person (قرأتُ/رأيتُ), verb+enclitic person stem.
  {
    const bareR = stripDiacritics(cleanSurface);
    const fvR = cleanSurface.match(/([\u064B-\u0650])\u0651?$/)?.[1];
    const caseR: GrammaticalCase =
      fvR === '\u064F' || fvR === '\u064C' ? 'Nom'
      : fvR === '\u064E' || fvR === '\u064B' ? 'Acc'
      : fvR === '\u0650' || fvR === '\u064D' ? 'Gen' : 'None';
    if (bareR === 'أي' && caseR !== 'None' && !candidates.some((c) => c.root === 'AYY_Q')) {
      candidates.push({
        surface: cleanSurface, root: 'AYY_Q', pattern: 'INTERROG', pos: 'N',
        gender: 'M', case: caseR, case_type: 'explicit', definite: false,
        role: 'interrogative_construct', gloss: 'Ayy interrogative construct (أيّ + مضاف إليه)',
        number: 'SG', hasTanwin: false,
      });
    }
    if (bareR === 'اسم' && caseR !== 'None' && !candidates.some((c) => c.role === 'ism_construct')) {
      candidates.push({
        surface: cleanSurface, root: 'س-م-و', pattern: 'فِعْل', pos: 'N',
        gender: 'M', case: caseR, case_type: 'explicit', definite: false,
        role: 'ism_construct', gloss: 'Ism construct head (اِسْم + مضاف إليه)',
        number: 'SG', hasTanwin: false,
      });
    }
    // Imperative اُكْتُبْ/اِجْلِسْ/اُكْتُبِي/اُكْتُبُوا/اِجْتَهِدْ/اِسْتَخْرِجْ
    if (/^[اِاُ]/.test(cleanSurface) && !candidates.some((c) => c.mood === 'imperative')) {
      const impM = bareR.match(/^[اإ](.)(.)(.)(ي|وا)?$/) ?? bareR.match(/^[اإ](.)ت(.)(.)$/) ?? bareR.match(/^[اإ]ست(.)(.)(.)$/);
      const endsSukun = /ْ$/.test(cleanSurface) || /ِي$/.test(cleanSurface) || /ُوا$/.test(cleanSurface);
      if (impM && endsSukun) {
        candidates.push({
          surface: cleanSurface, root: makeRoot(impM[1], impM[2], impM[3]), pattern: 'IMPERATIVE', pos: 'V',
          gender: bareR.endsWith('ي') && bareR.length === 5 ? 'F' : 'M',
          case: 'None', case_type: 'unmarked', definite: false,
          role: 'imperative', gloss: 'Imperative (فعل أمر)', mood: 'imperative',
          number: bareR.endsWith('وا') ? 'PL' : 'SG',
        });
      }
    }
    // Quadriliteral verb دَحْرَجَ / يُدَحْرِجُ: four radicals فَعْلَلَ.
    if (!candidates.some((c) => c.pos === 'V')) {
      const quadPast = cleanSurface.match(/^([ب-غف-ي])َ([ب-غف-ي])ْ([ب-غف-ي])َ([ب-غف-ي])َ$/);
      const quadPres = cleanSurface.match(/^[يتنأ]ُ([ب-غف-ي])َ([ب-غف-ي])ْ([ب-غف-ي])ِ([ب-غف-ي])ُ$/);
      const q = quadPast ?? quadPres;
      if (q) {
        candidates.push({
          surface: cleanSurface, root: `${q[1]}-${q[2]}-${q[3]}-${q[4]}`,
          pattern: quadPast ? 'فَعْلَلَ' : 'يُفَعْلِلُ', pos: 'V',
          gender: cleanSurface.startsWith('ت') ? 'F' : 'M',
          case: 'None', case_type: 'unmarked', definite: false,
          role: 'verb', gloss: 'Quadriliteral verb (فعلل)',
          mood: quadPast ? 'past' : 'indicative', number: 'SG',
        });
      }
      // Five-verbs 2fs تَكْتُبِينَ: present stem + ينَ, person 2 F.
      if (/^ت/.test(cleanSurface) && /ِينَ$/.test(cleanSurface) && bareR.length >= 6) {
        candidates.push({
          surface: cleanSurface,
          root: extractRootFromBareStem(bareR.slice(1, -2), corpus, cleanSurface),
          pattern: 'تَفْعَلِينَ', pos: 'V', gender: 'F',
          case: 'None', case_type: 'unmarked', definite: false,
          role: 'present_2fs', gloss: 'Five-verbs 2fs (تكتبين)',
          mood: 'indicative', number: 'SG', person: 2,
        } as never);
      }
    }
    // Five nouns + pronoun: أَخَاكَ Acc / أَخُوكَ Nom / أَخِيكَ Gen.
    {
      const fiveNoun = bareR.match(/^([اأ]ب|[اأ]خ|حم|ف|ذ)(و|ا|ي)(ك|ه|ها|هم|هن|ي|نا|كم|كن)$/);
      if (fiveNoun && !(fiveNoun[1] === 'ذ' && fiveNoun[3] === 'ك') && !candidates.some((c) => c.pattern === 'FIVE_NOUN')) {
        const [, stem, vowel] = fiveNoun;
        candidates.push({
          surface: cleanSurface,
          root: stem.length === 2 ? `${stem[0].replace('ا', 'أ')}-${stem[1]}-و` : 'ذ-و',
          pattern: 'FIVE_NOUN', pos: 'N', gender: 'M',
          case: vowel === 'و' ? 'Nom' : vowel === 'ا' ? 'Acc' : 'Gen',
          case_type: 'explicit', definite: true,
          role: 'five_noun', gloss: 'Five nouns (الأسماء الخمسة)',
          number: 'SG', hasTanwin: false, isHuman: true,
        });
      }
      // Elative أَفْضَلُ/أَفْضَلَ diptote.
      const elative = cleanSurface.match(/^أَ([ب-غف-ي])ْ([ب-غف-ي])َ([ب-غف-ي])([َُ])$/);
      if (elative && caseR !== 'None' && !candidates.some((c) => c.pattern === 'ELATIVE')) {
        candidates.push({
          surface: cleanSurface, root: `${elative[1]}-${elative[2]}-${elative[3]}`,
          pattern: 'ELATIVE', pos: 'N', gender: 'M', case: caseR,
          case_type: 'explicit', definite: false,
          role: 'elative', gloss: 'Elative (أفعل التفضيل)',
          number: 'SG', hasTanwin: false,
        });
      }
    }
    // Tens number عِشْرِينَ/ثَلَاثُونَ: stem + ون Nom / ين Acc-Gen.
    {
      const tens = bareR.match(/^(عشر|ثلاث|اربع|أربع|خمس|ست|سبع|ثمان|تسع)(ون|ين)$/);
      if (tens && !candidates.some((c) => c.root === 'NUMBER')) {
        for (const c of (tens[2] === 'ون' ? ['Nom'] : ['Acc', 'Gen']) as GrammaticalCase[]) {
          candidates.push({
            surface: cleanSurface, root: 'NUMBER', pattern: 'NUMBER_TENS',
            pos: 'N', gender: 'M', case: c, case_type: 'explicit',
            definite: false, role: 'number_tens', gloss: 'Tens number (عشرون)',
            number: 'PL', hasTanwin: false,
          });
        }
      }
    }
    // Doubled-final noun الْجَوُّ/الْحَقُّ
    if (/^الْ.َ.[َُِ]ّ?$/.test(cleanSurface) && caseR !== 'None' && !candidates.some((c) => c.pattern === 'فَعْل' && c.definite)) {
      candidates.push({
        surface: cleanSurface, root: extractRootFromBareStem(bareR, corpus, cleanSurface), pattern: 'فَعْل', pos: 'N',
        gender: 'M', case: caseR, case_type: 'explicit', definite: true,
        role: 'common_noun', gloss: 'Doubled-final noun (الجوّ/الحقّ)',
        number: 'SG', hasTanwin: false,
      });
    }
    // Hollow فَعَل noun حَالُ/بَابُ/الْحَالُ (medial weak -> alif)
    if (/^(الْ)?(.َا.[َُِ]|[َُِ]ً?)$/.test(cleanSurface) && /^(.ا.|ال.ا.)$/.test(bareR) && caseR !== 'None' && !/[\u064B\u064C\u064D]/.test(cleanSurface) && !candidates.some((c) => c.pattern === 'فَعَل' && c.case === caseR)) {
      candidates.push({
        surface: cleanSurface, root: extractRootFromBareStem(bareR, corpus, cleanSurface), pattern: 'فَعَل', pos: 'N',
        gender: 'M', case: caseR, case_type: 'explicit', definite: bareR.startsWith('ال'),
        role: 'common_noun', gloss: 'Hollow noun (حال/باب)', number: 'SG',
        hasTanwin: /[\u064B\u064C\u064D]/.test(cleanSurface),
      });
    }
    // Present 1sg أَكْتُبُ/أُحِبُّ and past person قَرَأْتُ/رَأَيْتُ,
    // person stem + enclitic أَعْطَيْتُهُ: verb shape by final vowel.
    if (!candidates.some((c) => c.pos === 'V')) {
      if (/^أ[َُِ]/.test(cleanSurface) && /ُّ?$/.test(cleanSurface) && bareR.length >= 3 && !bareR.startsWith('ال') && !/ت[َُِ]/.test(cleanSurface)) {
        candidates.push({
          surface: cleanSurface,
          root: /\u0651/.test(cleanSurface) && bareR.length === 3
            ? makeRoot(bareR[1], bareR[2], bareR[2])
            : extractRootFromBareStem(bareR.slice(1), corpus, cleanSurface),
          pattern: 'يَفْعُلُ', pos: 'V',
          gender: 'M', case: 'None', case_type: 'unmarked', definite: false,
          role: 'present_1sg', gloss: 'Present 1sg (أكتبُ)', mood: 'indicative', number: 'SG',
        });
      }
      if (/ت[َُِ](هُ|هَا|هُمْ)?$/.test(cleanSurface) && bareR.length >= 4) {
        candidates.push({
          surface: cleanSurface,
          root: extractRootFromBareStem(
            bareR.replace(/(ها|هم|ه)$/, '').replace(/ت$/, ''),
            corpus,
            cleanSurface,
          ),
          pattern: 'فَعَلَ', pos: 'V',
          gender: /تِ/.test(cleanSurface) ? 'F' : 'M', case: 'None', case_type: 'unmarked',
          definite: /(هُ|هَا|هُمْ)$/.test(cleanSurface),
          role: 'past_person', gloss: 'Past 1/2 person (قرأتُ/رأيتُ)', mood: 'past', number: 'SG',
          ...(/(هُ|هَا|هُمْ)$/.test(cleanSurface)
            ? { clitics: { original: cleanSurface, proclitics: [], stem: cleanSurface, enclitic: { bare: 'ه', surface: 'هُ', gender: 'M', number: 'SG', label: 'object pronoun' } as never, hasDefiniteArticle: false, hasPrepositionProclitic: false, hasConjunctionProclitic: false, forcesGenitive: false, makesDefiniteByPossessive: false, peelSteps: [] } }
            : {}),
        });
      }
    }
  }

  // Conjunction proclitic + hollow past verb (وَقَالَ, فَكَانَ, وَزَارَ):
  // the whole-token nominal reading (وَقَالٌ و-ق-ل) must not shadow the
  // peeled verb. Guarded to vocalized وَ/فَ + CاCَ so nouns like وِصَال
  // (kasra) and وَاجِب (not CاC shape) are untouched.
  if (/^[وف]َ/.test(cleanSurface) && /َ$/.test(cleanSurface)) {
    const bareW = stripDiacritics(cleanSurface);
    if (/^[وف].ا.$/.test(bareW)) {
      const existingVerbs = candidates.filter((c) => c.pos === 'V');
      if (existingVerbs.length > 0 && candidates[0]?.pos !== 'V') {
        // Peeled-verb candidates already exist behind a nominal reading;
        // the vocalized وَ + CاCَ shape is the verb, so it leads.
        const rest = candidates.filter((c) => c.pos !== 'V');
        candidates.length = 0;
        candidates.push(...existingVerbs, ...rest);
      } else if (existingVerbs.length === 0) {
        const restResult = unzipWord(cleanSurface.slice(2), corpus);
        const verbCands = restResult.candidates.filter((c) => c.pos === 'V');
        if (verbCands.length > 0) {
          candidates.unshift(
            ...verbCands.map((c) => ({
              ...c,
              surface: cleanSurface,
              clitics: { ...(c.clitics ?? {}), proclitic: cleanSurface[0] } as never,
            })),
          );
        }
      }
    }
  }

  // Productive shapes with no lexicon candidate at all: فَيْعِل adjective
  // (جَيِّدَةٌ, سَيِّدٌ), hollow فَعْلَة noun (حَالَةٌ, سَاعَةٌ; doubled
  // مَادَّةٌ <- مدد), فَعَايَا broken plural (الْقَضَايَا, الْهَدَايَا).
  // Zero-candidate guard: these only license surfaces that previously
  // had no analysis, never compete with a lexicon reading.
  if (candidates.length === 0) {
    const bareZ = stripDiacritics(cleanSurface);
    const fvZ = cleanSurface.match(/([\u064B-\u0650])\u0651?$/)?.[1];
    const caseZ: GrammaticalCase =
      fvZ === '\u064F' || fvZ === '\u064C' ? 'Nom'
      : fvZ === '\u064E' || fvZ === '\u064B' ? 'Acc'
      : fvZ === '\u0650' || fvZ === '\u064D' ? 'Gen' : 'None';
    const stemZ = bareZ.replace(/^ال/, '');
    if (/^(.)ي(.)ة?$/.test(stemZ) && /ي[\u064B-\u0650]?\u0651/.test(cleanSurface) && caseZ !== 'None') {
      candidates.push({
        surface: cleanSurface,
        root: extractRootFromBareStem(stemZ, corpus, cleanSurface),
        pattern: 'فَيْعِل', pos: 'N',
        gender: stemZ.endsWith('ة') ? 'F' : 'M', case: caseZ, case_type: 'explicit',
        definite: bareZ.startsWith('ال'), role: 'common_noun',
        gloss: 'Fayʿil adjective (فيعل)', number: 'SG',
        hasTanwin: /[\u064B\u064C\u064D]$/.test(cleanSurface),
      });
    } else if (/^(.)ا(.)ة$/.test(stemZ) && caseZ !== 'None') {
      const mm = stemZ.match(/^(.)ا(.)ة$/)!;
      candidates.push({
        surface: cleanSurface,
        root: /\u0651/.test(cleanSurface)
          ? makeRoot(mm[1], mm[2], mm[2])
          : weakMedialRoot(mm[1], mm[2], corpus, 'و'),
        pattern: 'فَعْلَة', pos: 'N',
        gender: 'F', case: caseZ, case_type: 'explicit',
        definite: bareZ.startsWith('ال'), role: 'common_noun',
        gloss: 'Hollow feminine noun (حالة/ساعة)', number: 'SG',
        hasTanwin: /[\u064B\u064C\u064D]$/.test(cleanSurface),
      });
    } else if (/^(.)(.)ا(.)ي$/.test(stemZ)) {
      // أفاعي broken plural (الْأَرَاضِي, اللَّيَالِي): Nom/Gen share the
      // ي-final surface; Acc is written يَ.
      const casesZ: GrammaticalCase[] = /يَ$/.test(cleanSurface) ? ['Acc'] : ['Nom', 'Gen'];
      for (const c of casesZ) {
        candidates.push({
          surface: cleanSurface,
          root: extractRootFromBareStem(stemZ, corpus, cleanSurface),
          pattern: 'أَفَاعِي', pos: 'N',
          gender: 'F', case: c, case_type: 'taqdiri',
          definite: bareZ.startsWith('ال'), role: 'broken_plural',
          gloss: 'Broken plural afāʿī (أراضي/ليالي)', number: 'PL',
          hasTanwin: false, isBrokenPlural: true,
        });
      }
    } else if (/^(.)(.)ايا$/.test(stemZ)) {
      for (const c of ['Nom', 'Gen', 'Acc'] as GrammaticalCase[]) {
        candidates.push({
          surface: cleanSurface,
          root: extractRootFromBareStem(stemZ, corpus, cleanSurface),
          pattern: 'فَعَايَا', pos: 'N',
          gender: 'F', case: c, case_type: 'taqdiri',
          definite: bareZ.startsWith('ال'), role: 'broken_plural',
          gloss: 'Broken plural faʿāyā (قضايا/هدايا)', number: 'PL',
          hasTanwin: false, isBrokenPlural: true,
        });
      }
    }
  }

  // Common-noun pack entries without a stored root: recover it from the
  // surface shape rather than reporting NON-DERIVED.
  for (const c of candidates) {
    if (c.root === 'NON-DERIVED' && ['COMMON_NOUN', 'LOCATION_NOUN', 'DIPTOTE'].includes(c.pattern)) {
      c.root = extractRootFromBareStem(stripDiacritics(cleanSurface), corpus, cleanSurface);
    }
  }

  const result: UnzippedToken = {
    index: 0,
    surface: cleanSurface,
    strippedDefinite: definite || candidates.some((c) => c.clitics?.hasDefiniteArticle),
    isMaqsurSurface,
    candidates,
  };
  if (unzipMemoCache.size >= UNZIP_MEMO_MAX) {
    const oldestKey = unzipMemoCache.keys().next().value;
    if (oldestKey !== undefined) unzipMemoCache.delete(oldestKey);
  }
  unzipMemoCache.set(cleanSurface, result);
  return {
    ...result,
    candidates: result.candidates.slice(),
  };
}

/**
 * Tokenizes an Arabic sentence on whitespace and unzips each token deterministically.
 */
export function unzipSentence(sentence: string, corpus: LexiconCorpus): UnzippedToken[] {
  const tokens = sentence
    .trim()
    .split(/\s+/)
    .filter((t) => t.length > 0);

  return tokens.map((tok, index) => ({
    ...unzipWord(tok, corpus),
    index,
  }));
}

/**
 * Context disambiguation + case/role propagation (2026-12-30):
 * tashkeel is a helper; context determines meaning. Nominal pattern
 * candidates generated without a case (case 'None', e.g. فَاعِل/فَعْل
 * seed patterns) are expanded to Nom/Acc/Gen variants inside this
 * context layer only — unzipWord/verifier/beam verdicts are untouched.
 * Governed case then propagates deterministically: prep->Gen,
 * idafa head->Gen tail (chain), na't case agreement, VSO Nom subject
 * / Acc object, topic Nom + Nom predicate, kana Nom/Acc, inna Acc/Nom,
 * coordination case carry, exception/vocative/tamyiz Acc. Iterated
 * passes carry case along chains (المدرسةِ الكبيرةِ, كتابُ الطالبِ
 * الجديدُ). Stable with no evidence; never changes a DIS/TIE/HALT
 * verdict, never marks growth verified, never overrides a derived
 * root (agreement selects case/role among same-root candidates; it
 * may only rescue a NON-DERIVED isolated top).
 */
const CTX_PREPS = new Set(['في','على','الى','من','عن','بين','لدى','دون','نحو','حول','امام','خلف','فوق','تحت','عند','مع','بعد','قبل','منذ','حتى','غير','سوى','فى','ضد','خلال','رغم','لدى']);
const CTX_KANA = new Set(['كان','كانت','اصبح','اصبحت','صار','صارت','ليس','ليست','ظل','ظلت','بات','باتت','امسى','امست','اضحى','اضحت','مازال','مازالت','لايزال','لا تزال']);
const CTX_INNA = new Set(['ان','لكن','لعل','ليت','لان','كانّ','كأن']);
const CTX_NUMBERS = new Set(['ثلاثة','ثلاث','اربعة','اربع','خمسة','خمس','ستة','ست','سبعة','سبع','ثمانية','ثماني','تسعة','تسع','عشرة','عشر','مائة','مئة','الف','مليون','مليار','عشرون','عشرين','ثلاثون','ثلاثين','اربعون','خمسون','ستون','سبعون','ثمانون','تسعون']);
const ctxBare = (t: string) => stripDiacritics(t).replace(/[أإآٱ]/g, 'ا').replace(/ـ/g, '');

export function rerankCandidatesByContext(
  tokens: string[],
  corpus: LexiconCorpus,
): UnzippedToken[] {
  const expand = (tok: UnzippedToken): UnzippedToken => {
    const out: CandidateTuple[] = [];
    for (const c of tok.candidates) {
      if (c.pos === 'N' && c.case === 'None' && c.case_type !== 'taqdiri') {
        for (const gc of ['Nom', 'Acc', 'Gen'] as GrammaticalCase[]) {
          out.push({ ...c, case: gc, case_type: 'taqdiri' });
        }
      } else out.push(c);
    }
    // Tanwin-alif shape (كتابًا/مجلدًا): Acc reading must exist in
    // context layer even when only diptote Nom/Gen fallbacks fired.
    if (stripDiacritics(tok.surface).endsWith('ا') && out.some((c) => c.pos === 'N')
      && !out.some((c) => c.pos === 'N' && c.case === 'Acc')) {
      const nom = out.find((c) => c.pos === 'N' && c.case === 'Nom');
      if (nom) out.push({ ...nom, case: 'Acc', case_type: 'taqdiri' });
    }
    return { ...tok, candidates: out };
  };
  const base = tokens.map((tok, index) => expand({ ...unzipWord(tok, corpus), index }));
  const bares = tokens.map(ctxBare);
  let lead = base.map((t) => t.candidates[0]);
  const agree = (a: CandidateTuple, b: CandidateTuple): number => {
    let s = 0;
    if (a.gender && b.gender && a.gender === b.gender) s += 1;
    if (a.number && b.number && a.number === b.number) s += 1;
    if (a.definite === b.definite) s += 0.5;
    return s;
  };
  const isNom = (c?: CandidateTuple) => c?.pos === 'N';
  const pass = () => base.map((tok, i) => {
    if (tok.candidates.length < 2) return tok;
    const prev = lead[i - 1];
    const prev2 = lead[i - 2];
    const next = lead[i + 1];
    const prevBare = bares[i - 1] ?? '';
    const prev2Bare = bares[i - 2] ?? '';
    const bare = bares[i] ?? '';
    const isoRoot = tok.candidates[0]?.root;
    // Indeclinable maqsur proper names (موسى/عيسى): case is taqdiri
    // and genuinely ambiguous unvoweled — do not role-assign.
    const indeclinable = bare.endsWith('ى') && tok.candidates.length > 0 && tok.candidates.every(
      (c) => c.case_type === 'taqdiri' && (c.pattern === 'فَعْلَى' || c.role === 'proper_noun' || c.role === 'maqsur'),
    );
    const scored = tok.candidates.map((c, order) => {
      let s = 0;
      if (isoRoot && isoRoot !== 'NON-DERIVED' && c.root !== isoRoot) s -= 10;
      if (isoRoot === 'NON-DERIVED' && c.root !== 'NON-DERIVED') s += 2;
      const governed = (want: GrammaticalCase, w: number) => {
        if (c.pos !== 'N' || indeclinable) return;
        s += c.case === want ? w : -w * 0.6;
      };
      if (i === 0) {
        // Verb-initial homograph (كتب/ذهب الطالب...): a definite
        // nominal next is the VSO subject, so the verb reading leads
        // in context; nominal topic (كتابُ الطالب) has no verb
        // candidate of the same bare shape competing here.
        const nextDefNom = base[i + 1]?.candidates.some((x) => x.pos === 'N' && x.definite);
        if (c.pos === 'V') s += nextDefNom ? 5 : 1;
        if (c.pos === 'N') governed('Nom', 3);
      }
      // أنْ + verb (يريد أن يقرأ) vs إنّ + nominal (إن الطالب مجتهد):
      // clause-embedding operator selection by what follows.
      if (bare === 'ان' && next) {
        // أنْ/إنّ is an operator, not the homograph verb/noun أ-ن-ن.
        if (c.pos === 'V' || c.pos === 'N') s -= 8;
        if (c.operatorFamily === 'INNA' || c.pos === 'OP') s += 8;
      }
      // Written tanwin-alif (مديرًا/كتابًا) is Acc evidence in context.
      if (bare.endsWith('ا') && bare.length > 3 && c.pos === 'N' && !c.definite) {
        governed('Acc', 8);
      }
      if (prevBare === 'ان' && c.pos === 'V') s += 4;
      // ظرف زمان (اليوم/غدًا/أمس) after a clause is Acc, not Gen
      // na't of the preceding PP nominal.
      if (i > 0 && ['اليوم', 'غدا', 'امس', 'الليلة'].includes(bare) && prev?.pos !== 'P') {
        governed('Acc', 9);
      }
      // Proclitic PP (بالمدرسة/للطالب/بالقلم): the majrur is Gen and
      // its definite na't carries Gen, even when the proclitic
      // candidate is marked indefinite.
      if (prev && /^([بلك]ال|لل)/.test(prevBare) && prev.case === 'Gen' && c.pos === 'N' && c.definite) {
        governed('Gen', 8);
      }
      if (!prev) {
        if (CTX_PREPS.has(prevBare)) governed('Gen', 8);
        if (CTX_KANA.has(prevBare)) governed('Nom', 8);
        if (CTX_INNA.has(prevBare)) governed('Acc', 8);
        if (prevBare === 'الا' || prevBare === 'كم') governed('Acc', 6);
      }
      if (prev) {
        // Preposition governs Genitive (جار ومجرور), incl. proclitic PP lead.
        if (prev.pos === 'P' || CTX_PREPS.has(prevBare)) governed('Gen', 8);
        // Kana: Nom subject; inna: Acc subject.
        if (prev.operatorFamily === 'KANA' || CTX_KANA.has(prevBare)) governed('Nom', 8);
        if (prev.operatorFamily === 'INNA' || CTX_INNA.has(prevBare)) governed('Acc', 8);
        // Kana predicate Acc / inna predicate Nom (operator two back,
        // subject between). Only when subject case already propagated.
        if ((prev2?.operatorFamily === 'KANA' || CTX_KANA.has(prev2Bare)) && isNom(prev) && prev.case === 'Nom') governed('Acc', 7);
        if ((prev2?.operatorFamily === 'INNA' || CTX_INNA.has(prev2Bare)) && isNom(prev) && prev.case === 'Acc') governed('Nom', 7);
        if ((prev.pos === 'NEG' || prev.pos === 'OP') && c.pos === 'V') s += 2;
        if (prevBare === 'الا') governed('Acc', 6);
        if (prevBare === 'يا') governed('Acc', 4);
        if (prevBare === 'كم') governed('Acc', 6);
        if (prevBare === 'اي' || prevBare === 'أي') governed('Gen', 6);
        if (CTX_NUMBERS.has(prevBare) && c.pos === 'N') {
          // ثلاثة كتبٍ Gen (3-10/مائة/ألف construct) vs عشرون طالبًا Acc tamyiz.
          const tamyiz = /ون$|ين$/.test(prevBare) && !['عشرون'].includes(prevBare) ? true : /ون$/.test(prevBare);
          governed(tamyiz && /^(عشر|ثلاث|اربع|خمس|ست|سبع|ثمان|تسع)/.test(prevBare) ? 'Acc' : 'Gen', 6);
        }
        // Verb -> subject Nom (definite/agreeing) ; pro-drop object Acc
        // is the competing reading for indefinite nouns.
        if (prev.pos === 'V' && c.pos === 'N') {
          // SVO: Nom topic before verb -> this noun is object Acc.
          if (isNom(prev2) && prev2.case === 'Nom') governed('Acc', 7);
          else governed('Nom', c.definite ? 6 : 3);
          if (!c.definite && c.case === 'Acc') s += 2;
          if (c.gender && prev.gender && c.gender === prev.gender) s += 0.5;
        }
        if (prev.pos === 'V' && c.pos === 'V') s -= 1;
        // VSO/SVO object: verb two back, Nom subject between -> Acc.
        if (prev2?.pos === 'V' && isNom(prev) && prev.case === 'Nom' && c.pos === 'N') {
          if (prev.definite || c.definite || !prev.definite) governed('Acc', 7);
        }
        // Idafa vs na't after a nominal:
        if (isNom(prev) && c.pos === 'N') {
          if (!prev.definite && prev.case !== 'None' && (c.definite || c.role === 'proper_noun') && !/^[وف]/.test(bare) && !bare.endsWith('ا')) {
            // Construct head + definite tail = mudaf ilayh Gen, unless
            // tail agrees as na't of an indefinite head (كتابٌ جديدٌ).
            governed('Gen', 7);
          } else if (prev.definite === c.definite && prev.case !== 'None') {
            // Na't / badal: case agreement carried forward.
            governed(prev.case, 6);
            s += agree(c, prev);
          } else if (!prev.definite && !c.definite && prev.case !== 'None') {
            governed(prev.case, 4);
            s += agree(c, prev) * 0.5;
          }
          // Topic + indefinite predicate (الطالبُ مجتهدٌ), no verb yet.
          if (i <= 2 && prev.case === 'Nom' && prev.definite && !c.definite && !bare.endsWith('ا') && !tok.candidates.some((x) => x.pos === 'V') && !lead.slice(0, i).some((l) => l?.pos === 'V')) {
            governed('Nom', 5);
          }
        }
        if (isNom(prev) && prev.case === 'Nom' && c.pos === 'V') s += 3;
        // Na't of construct head (كتابُ الطالبِ الجديدُ): definite
        // adjective after Gen idafa tail agrees with the head (i-2),
        // competing with na't-of-tail Gen.
        if (isNom(prev) && prev.case === 'Gen' && isNom(prev2) && prev2.case !== 'None' && prev2.case !== 'Gen' && c.pos === 'N' && c.definite) {
          // Only when the adjective can agree with the construct
          // head: قراءةُ الكتابِ الجديدِ (masc adj, fem masdar head)
          // is na't of the Gen tail, not of the head.
          const agreesHead = (!c.gender || !prev2.gender || c.gender === prev2.gender)
            && (!c.number || !prev2.number || c.number === prev2.number);
          const agreesTail = (!c.gender || !prev.gender || c.gender === prev.gender)
            && (!c.number || !prev.number || c.number === prev.number);
          if (agreesHead && !(agreesTail && !agreesHead)) governed(prev2.case, 9);
          else if (agreesTail) governed('Gen', 9);
        }
        // Coordination carry: و/ف attached or standalone conjunction
        // inherits the case of the last nominal before it.
        const conjAttached = /^[وف]/.test(bare) && bare.length > 2 && !CTX_PREPS.has(bare);
        if (conjAttached || prevBare === 'و' || prevBare === 'ف' || prevBare === 'او' || prevBare === 'ثم') {
          const anchor = conjAttached ? prev : prev2;
          if (isNom(anchor) && anchor.case !== 'None' && c.pos === 'N') governed(anchor.case, 5);
          if (anchor?.pos === 'V' && c.pos === 'V') s += 2;
        }
        // Hal/tamyiz/adverbial Acc: indefinite noun after a complete
        // verbal clause (V + Nom subject already assigned).
        if (c.pos === 'N' && !c.definite && lead.slice(0, i).some((l) => l?.pos === 'V')
          && lead.slice(0, i).some((l) => isNom(l) && l.case === 'Nom')
          && lead.slice(0, i).some((l) => isNom(l) && l.case === 'Acc')) {
          governed('Acc', 3);
        }
      }
      if (next) {
        if (next.pos === 'V' && c.pos === 'N') governed('Nom', 5);
        if (next.pos === 'N' && c.pos === 'V') {
          s += 1;
          if (next.case === 'Nom') s += 1;
        }
        if (next.pos === 'P' && (c.pos === 'N' || c.pos === 'V')) s += 0.5;
        // Construct head before Gen tail: head itself is not Gen
        // unless governed above; prefer Nom/Acc by position handled
        // by prev-rules, here only block spurious Gen.
        if (isNom(next) && next.case === 'Gen' && c.pos === 'N' && c.case === 'Gen' && !prev) s -= 2;
      }
      return { c, order, s };
    });
    scored.sort((a, b) => b.s - a.s || a.order - b.order);
    return { ...tok, candidates: scored.map((x) => x.c) };
  });
  // Iterated passes: propagated leads carry case along idafa/na't/
  // coordination chains and operator predicates.
  let cur = pass();
  for (let k = 0; k < 3; k++) {
    lead = cur.map((t) => t.candidates[0]);
    cur = pass();
  }
  return cur;
}
