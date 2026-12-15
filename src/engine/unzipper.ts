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
  mood?: 'past' | 'indicative' | 'jussive' | 'subjunctive';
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
    const key = `${candidate.pos}|${candidate.gender}|${candidate.case}|${candidate.case_type}|${candidate.mood ?? ''}|${candidate.operatorFamily ?? ''}`;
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

  const STANDALONE_PREPS: Record<string, { root: string; gloss: string }> = {
    في: { root: 'IN', gloss: 'Preposition "in" (جار — requires Genitive)' },
    على: { root: 'ON', gloss: 'Preposition "on/upon" (جار — requires Genitive)' },
    الى: { root: 'TO', gloss: 'Preposition "to/toward" (جار — requires Genitive)' },
    من: { root: 'FROM', gloss: 'Preposition "from" (جار — requires Genitive)' },
    عن: { root: 'ABOUT', gloss: 'Preposition "about/from" (جار — requires Genitive)' },
  };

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
  };

  const INNA_SISTERS: Record<string, { root: string; gloss: string }> = {
    ان: { root: 'INNA', gloss: 'Inna operator (إنّ — Acc subj, Nom pred)' },
    لكن: { root: 'LAKINNA', gloss: 'Lākinna (لكنّ — Inna sister: Acc subj, Nom pred)' },
    لعل: { root: 'LAALLA', gloss: 'Laʿalla (لعلّ — Inna sister: Acc subj, Nom pred)' },
    ليت: { root: 'LAYTA', gloss: 'Layta (ليت — Inna sister: Acc subj, Nom pred)' },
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

  const DEMONSTRATIVES: Record<
    string,
    { gender: Gender; number: GrammaticalNumber; gloss: string }
  > = {
    هذا: { gender: 'M', number: 'SG', gloss: 'Demonstrative m.sg (هَذَا — this)' },
    هذه: { gender: 'F', number: 'SG', gloss: 'Demonstrative f.sg (هَذِهِ — this)' },
    ذلك: { gender: 'M', number: 'SG', gloss: 'Demonstrative m.sg distal (ذَلِكَ — that)' },
    تلك: { gender: 'F', number: 'SG', gloss: 'Demonstrative f.sg distal (تِلْكَ — that)' },
    هؤلاء: { gender: 'M', number: 'PL', gloss: 'Demonstrative pl (هَؤُلَاءِ — these)' },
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

  if (!definite && (strippedRaw === 'ثم' || strippedRaw === 'و')) {
    registerCandidate({
      surface: cleanSurface,
      root: strippedRaw === 'ثم' ? 'THEN' : 'AND',
      pattern: 'CONJ',
      pos: 'OP',
      gender: 'M',
      number: 'SG',
      case: 'None',
      case_type: 'unmarked',
      definite: false,
      role: 'conjunction',
      gloss: strippedRaw === 'ثم' ? 'Sequential conjunction (ثُمَّ — then)' : 'Coordinating conjunction (وَ — and)',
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
    // Disambiguate مِنْ (preposition) vs مَنْ (interrogative) when fatha is explicit
    if (!(normalizedBareOp === 'من' && cleanSurface.includes('\u064E'))) {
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
    }
  } else if (!definite && (strippedRaw === 'لم' || strippedRaw === 'لا' || strippedRaw === 'لن' || strippedRaw === 'ما')) {
    registerCandidate({
      surface: cleanSurface,
      root: strippedRaw === 'لن' ? 'NOT_FUTURE' : strippedRaw === 'ما' ? 'NOT_PAST' : 'NOT',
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
            : strippedRaw === 'ما'
              ? 'Past-tense negation particle (مَا)'
              : 'Negation particle (لَا)',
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
    // Require shadda or explicit إِنَّ/أَنَّ for ان so conditional إِنْ doesn't collide
    const isInnaForm =
      normalizedBareOp !== 'ان' ||
      cleanSurface.includes('\u0651') ||
      cleanSurface.startsWith('إ') ||
      cleanSurface.startsWith('أ');
    if (isInnaForm) {
      const inn = INNA_SISTERS[normalizedBareOp];
      registerCandidate({
        surface: cleanSurface,
        root: inn.root,
        pattern: 'INNA_OP',
        pos: 'OP',
        gender: 'M',
        number: 'SG',
        case: 'None',
        case_type: 'unmarked',
        definite: false,
        role: 'inna_operator',
        gloss: inn.gloss,
        operatorFamily: 'INNA',
      });
    }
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

    // Diptote proper/location nouns (ممنوع من الصرف: e.g. مَسْقَطُ Nom, مَسْقَطَ Acc/Gen, عُمَانَ Acc/Gen)
    if (pn.diptote) {
      if (!definite && unitsCompatible(peeledNoun.stemUnits, targetUnits)) {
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
  if (candidates.length === 0 || needsEncliticVerbAnalysis) {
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
