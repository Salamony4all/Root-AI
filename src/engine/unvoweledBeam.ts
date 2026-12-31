import {
  ArabicOntologyPack,
  DEFAULT_ARABIC_ONTOLOGY,
  getSubsumptionChain,
  isVocalizedStemCompatible,
} from './arabicOntology';
import {
  FstEncliticCode,
  FstProcliticCode,
  fstAnalyze,
  fstGenerate,
} from './fstMorphology';
import {
  Gender,
  GrammaticalCase,
  LexiconCorpus,
  PartOfSpeech,
  stripDiacritics,
} from './lexicon';
import { peelCliticHypotheses } from './clitics';
import { getOrBuildLexiconIndex, isSurfaceVocalizedAttested } from './lexiconIndex';
import { GrammaticalNumber, normalizeSkeleton } from './morphology';
import { HaltCategory, VerificationResult, verifySentence } from './verifier';
import { rerankCandidatesByContext, unzipWord } from './unzipper';

export interface BeamTokenCandidate {
  surface: string;
  pos: PartOfSpeech;
  case: GrammaticalCase;
  gender: Gender;
  number: GrammaticalNumber;
  definite: boolean;
  root: string;
  pattern: string;
  morphCost: number;
  isBrokenPlural?: boolean;
  isHuman?: boolean;
  isConstructBare?: boolean;
  hasPrepProclitic?: boolean;
  operatorFamily?: 'KANA' | 'INNA' | 'REL' | 'DEM' | 'CONJ';
  mood?: 'past' | 'indicative' | 'jussive' | 'subjunctive' | 'imperative';
  isPassive?: boolean;
  verbForm?: string;
  person?: 1 | 2 | 3;
}

export interface TiedReading {
  vocalizedSentence: string;
  totalCost: number;
  verification: VerificationResult;
  /** Optional explicit role/order label (e.g. "VSO: مُوسَى (Agent) → عِيسَى (Patient)") */
  label?: string;
}

export interface UnvoweledBeamResult {
  status: 'DISAMBIGUATED' | 'AMBIGUOUS_TIE' | 'HALT';
  haltCategory?: HaltCategory;
  originalInput: string;
  wasUnvoweledOrPartial: boolean;
  restoredVocalization: string | null;
  winnerVerification: VerificationResult | null;
  tiedReadings: TiedReading[];
  tokenCandidateCounts: number[];
  totalLatticeSize: number;
  evaluatedReadings: number;
  prunedAmbiguityCount: number;
  latencyMs: number;
  haltReason: string | null;
  /** Never-give-nothing growth: closest per-token derivation (attested
   * stem preferred) assembled for user verification when no reading
   * verifies. Not a claim; unresolved tokens are named. */
  growthVocalization?: string | null;
  growthUnresolved?: string[];
}

const DIACRITIC_RE = /[\u064B-\u0652\u0670]/g;
const SHORT_VOWELS = new Set(['\u064E', '\u064F', '\u0650', '\u0652', '\u064B', '\u064C', '\u064D']);

interface CharDiacSlot {
  letter: string;
  rawLetter: string;
  vowel: string | null;
  shadda: boolean;
}

function toCharDiacSlots(word: string): CharDiacSlot[] {
  const slots: CharDiacSlot[] = [];
  for (const ch of word) {
    if (ch === '\u0651') {
      if (slots.length > 0) slots[slots.length - 1].shadda = true;
      continue;
    }
    if (SHORT_VOWELS.has(ch)) {
      if (slots.length > 0) slots[slots.length - 1].vowel = ch;
      continue;
    }
    if (/[\u064B-\u0655\u0670\u0640]/.test(ch)) {
      continue;
    }
    slots.push({
      letter: ch.replace(/[أإآٱ]/g, 'ا'),
      rawLetter: ch,
      vowel: null,
      shadda: false,
    });
  }
  return slots;
}

const SUN_LETTERS = new Set([
  'ت', 'ث', 'د', 'ذ', 'ر', 'ز', 'س', 'ش', 'ص', 'ض', 'ط', 'ظ', 'ل', 'ن',
]);

function applyDefiniteArticle(stem: string): string {
  if (stem.startsWith('ال')) return stem;
  const firstChar = stem[0];
  if (firstChar && SUN_LETTERS.has(firstChar)) {
    return stem[1] === '\u0651' ? `ال${stem}` : `ال${firstChar}\u0651${stem.slice(1)}`;
  }
  return `الْ${stem}`;
}

function isIndefiniteAccusativeAlifExtension(
  c: BeamTokenCandidate,
  rawSkeleton: string,
  cleanUserToken: string
): boolean {
  if (c.pos !== 'N' || c.definite || c.case !== 'Acc' || c.isConstructBare) {
    return false;
  }
  if (!/(?:\u064Bا|ا\u064B)$/.test(c.surface)) {
    return false;
  }
  if (rawSkeleton.startsWith('ال') && !/^[أإآ]/.test(cleanUserToken)) {
    return false;
  }
  return normalizeSkeleton(c.surface) === `${rawSkeleton}ا`;
}

/**
 * Enforces user-supplied diacritics as HARD constraints:
 * Any short vowel, tanwīn, or shadda explicitly typed by the user must match
 * the candidate vocalized surface at that exact character position.
 * Optionally permits trailing orthographic Alif tanwīn (ـًا) for unvoweled
 * indefinite masculine accusative nouns (e.g. درس -> دَرْسًا).
 */
export function isCompatibleWithUserDiacritics(
  candidateSurface: string,
  userRawToken: string,
  allowTrailingAccAlif = false
): boolean {
  const candSlots = toCharDiacSlots(candidateSurface);
  const userSlots = toCharDiacSlots(userRawToken);
  if (candSlots.length !== userSlots.length) {
    const lastCand = candSlots[candSlots.length - 1];
    const prevCand = candSlots[candSlots.length - 2];
    const isAccAlifExt =
      allowTrailingAccAlif &&
      candSlots.length === userSlots.length + 1 &&
      lastCand?.letter === 'ا' &&
      (lastCand.vowel === '\u064B' || prevCand?.vowel === '\u064B');
    if (!isAccAlifExt) return false;
    const userLast = userSlots[userSlots.length - 1];
    if (userLast?.vowel && userLast.vowel !== '\u064B') return false;
  }

  for (let i = 0; i < userSlots.length; i++) {
    // Final ى/ي orthographic variation (فى = في) is compatible.
    const finalYaVariant =
      i === userSlots.length - 1 &&
      ((candSlots[i].letter === 'ي' && userSlots[i].letter === 'ى') ||
        (candSlots[i].letter === 'ى' && userSlots[i].letter === 'ي'));
    if (candSlots[i].letter !== userSlots[i].letter && !finalYaVariant) return false;
    // Asymmetric hamza preservation: if user explicitly wrote أ / إ / آ (e.g. قرأ, إلى),
    // reject bare-alif homographs and mismatched explicit hamza seats (e.g. إ vs أ).
    if (/[أإآ]/.test(userSlots[i].rawLetter)) {
      if (candSlots[i].rawLetter === 'ا') return false;
      if (/[أإآ]/.test(candSlots[i].rawLetter) && userSlots[i].rawLetter !== candSlots[i].rawLetter) {
        return false;
      }
    }
    if (userSlots[i].shadda && !candSlots[i].shadda) return false;
    if (userSlots[i].vowel && candSlots[i].vowel && userSlots[i].vowel !== candSlots[i].vowel) {
      return false;
    }
    if (userSlots[i].vowel && !candSlots[i].vowel) {
      return false;
    }
  }
  return true;
}

/**
 * Returns true if the candidate introduces a hamza seat (أ/إ/ؤ/ئ) where the user
 * wrote bare alif (ا), e.g. bare "نام" -> hamzated "نَأَمَ" vs hollow "نَامَ".
 */
function hasUnwrittenHamza(candidateSurface: string, userRawToken: string): boolean {
  const candSlots = toCharDiacSlots(candidateSurface);
  const userSlots = toCharDiacSlots(userRawToken);
  const len = Math.min(candSlots.length, userSlots.length);
  for (let i = 0; i < len; i++) {
    if (userSlots[i].rawLetter === 'ا' && /[أإؤئ]/.test(candSlots[i].rawLetter)) {
      return true;
    }
  }
  return false;
}

/**
 * Detects whether an Arabic sentence has missing or partial diacritics
 * (so real-world unvoweled/partially voweled Arabic invokes the Tropical Ambiguity Beam).
 */
export function isUnvoweledOrPartiallyVoweled(sentence: string): boolean {
  const tokens = sentence
    .trim()
    .replace(/[؟?!.,،؛:()«»"]/g, '')
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length === 0) return false;

  let hasUnmarkedToken = false;
  for (const tok of tokens) {
    if (!/[\u0600-\u06FF]/.test(tok)) continue;
    const bare = stripDiacritics(tok);
    const diacMatches = tok.match(DIACRITIC_RE);
    const diacCount = diacMatches ? diacMatches.length : 0;

    // Completely unvoweled token (0 diacritics)
    if (diacCount === 0) {
      hasUnmarkedToken = true;
      break;
    }

    // Partially voweled token: fewer diacritics than half the non-long-vowel consonant count,
    // or missing final case/mood diacritic on non-maqsur words
    const lastCh = tok[tok.length - 1];
    const endsWithVowelOrLong =
      /[\u064B-\u0652]/.test(lastCh) ||
      bare.endsWith('ى') ||
      bare.endsWith('ي') ||
      bare.endsWith('و') ||
      bare.endsWith('ا');

    if (!endsWithVowelOrLong) {
      hasUnmarkedToken = true;
      break;
    }

    if (bare.length >= 4 && diacCount < 2) {
      hasUnmarkedToken = true;
      break;
    }
  }

  return hasUnmarkedToken;
}

const CLOSED_CLASS_VOCALIZATIONS: Record<string, BeamTokenCandidate[]> = {
  في: [{ surface: 'فِي', pos: 'P', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'IN', pattern: 'PREP', morphCost: 0 }],
  على: [{ surface: 'عَلَى', pos: 'P', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'ON', pattern: 'PREP', morphCost: 0 }],
  الى: [{ surface: 'إِلَى', pos: 'P', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'TO', pattern: 'PREP', morphCost: 0 }],
  من: [
    { surface: 'مِنْ', pos: 'P', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'FROM', pattern: 'PREP', morphCost: 0 },
    // من الاستفهامية (مَنْ كتب الدرس؟): subject/object interrogative.
    { surface: 'مَنْ', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: true, root: 'WHO_Q', pattern: 'INTERROG', morphCost: 0.02 },
  ],
  عن: [{ surface: 'عَنْ', pos: 'P', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'ABOUT', pattern: 'PREP', morphCost: 0 }],
  لم: [{ surface: 'لَمْ', pos: 'NEG', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'NOT', pattern: 'NEG', morphCost: 0 }],
  لن: [{ surface: 'لَنْ', pos: 'NEG', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'NOT_FUTURE', pattern: 'NEG', morphCost: 0 }],
  لا: [{ surface: 'لَا', pos: 'NEG', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'NOT', pattern: 'NEG', morphCost: 0 }],
  ما: [
    { surface: 'مَا', pos: 'NEG', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'NOT_PAST', pattern: 'NEG', morphCost: 0 },
    // ما الموصولة/المصدرية: ما كتبه الطالب مفيد، سرّني ما كتب الطالب
    { surface: 'مَا', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: true, root: 'MA_REL', pattern: 'MA_REL', morphCost: 0.05 },
    // ما الاستفهامية (ما اسم الطالب؟ / ما هذا؟)
    { surface: 'مَا', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: true, root: 'WHAT_Q', pattern: 'INTERROG', morphCost: 0.05 },
  ],
  كان: [{ surface: 'كَانَ', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'ك-و-ن', pattern: 'KANA_OP', morphCost: 0 }],
  كانت: [{ surface: 'كَانَتْ', pos: 'OP', case: 'None', gender: 'F', number: 'SG', definite: false, root: 'ك-و-ن', pattern: 'KANA_OP', morphCost: 0 }],
  اصبح: [{ surface: 'أَصْبَحَ', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'ص-ب-ح', pattern: 'KANA_OP', morphCost: 0 }],
  اصبحت: [{ surface: 'أَصْبَحَتْ', pos: 'OP', case: 'None', gender: 'F', number: 'SG', definite: false, root: 'ص-ب-ح', pattern: 'KANA_OP', morphCost: 0 }],
  ليس: [{ surface: 'لَيْسَ', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'ل-ي-س', pattern: 'KANA_OP', morphCost: 0 }],
  ليست: [{ surface: 'لَيْسَتْ', pos: 'OP', case: 'None', gender: 'F', number: 'SG', definite: false, root: 'ل-ي-س', pattern: 'KANA_OP', morphCost: 0 }],
  صار: [{ surface: 'صَارَ', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'ص-ي-ر', pattern: 'KANA_OP', morphCost: 0 }],
  صارت: [{ surface: 'صَارَتْ', pos: 'OP', case: 'None', gender: 'F', number: 'SG', definite: false, root: 'ص-ي-ر', pattern: 'KANA_OP', morphCost: 0 }],
  ظل: [{ surface: 'ظَلَّ', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'ظ-ل-ل', pattern: 'KANA_OP', morphCost: 0 }],
  ظلت: [{ surface: 'ظَلَّتْ', pos: 'OP', case: 'None', gender: 'F', number: 'SG', definite: false, root: 'ظ-ل-ل', pattern: 'KANA_OP', morphCost: 0 }],
  بات: [{ surface: 'بَاتَ', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'ب-ي-ت', pattern: 'KANA_OP', morphCost: 0 }],
  باتت: [{ surface: 'بَاتَتْ', pos: 'OP', case: 'None', gender: 'F', number: 'SG', definite: false, root: 'ب-ي-ت', pattern: 'KANA_OP', morphCost: 0 }],
  امسى: [{ surface: 'أَمْسَى', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'م-س-ي', pattern: 'KANA_OP', morphCost: 0 }],
  امست: [{ surface: 'أَمْسَتْ', pos: 'OP', case: 'None', gender: 'F', number: 'SG', definite: false, root: 'م-س-ي', pattern: 'KANA_OP', morphCost: 0 }],
  اضحى: [{ surface: 'أَضْحَى', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'ض-ح-و', pattern: 'KANA_OP', morphCost: 0 }],
  كاد: [{ surface: 'كَادَ', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'ك-و-د', pattern: 'KANA_OP', morphCost: 0 }],
  كادت: [{ surface: 'كَادَتْ', pos: 'OP', case: 'None', gender: 'F', number: 'SG', definite: false, root: 'ك-و-د', pattern: 'KANA_OP', morphCost: 0 }],
  يكاد: [{ surface: 'يَكَادُ', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'ك-و-د', pattern: 'KANA_OP', morphCost: 0 }],
  تكاد: [{ surface: 'تَكَادُ', pos: 'OP', case: 'None', gender: 'F', number: 'SG', definite: false, root: 'ك-و-د', pattern: 'KANA_OP', morphCost: 0 }],
  اضحت: [{ surface: 'أَضْحَتْ', pos: 'OP', case: 'None', gender: 'F', number: 'SG', definite: false, root: 'ض-ح-و', pattern: 'KANA_OP', morphCost: 0 }],
  ان: [
    { surface: 'إِنَّ', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'INNA', pattern: 'INNA_OP', operatorFamily: 'INNA', morphCost: 0 },
    // أنّ complementizer (علمت أنّ الطالب مجتهد) vs أنْ المصدرية
    // الناصبة (يريد أن يكتب الدرس): distinct surfaces, distinct grammar.
    { surface: 'أَنَّ', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'ANNA', pattern: 'INNA_OP', operatorFamily: 'INNA', morphCost: 0 },
    { surface: 'أَنْ', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'AN_MASDARIYYA', pattern: 'AN_OP', morphCost: 0 },
  ],
  لكن: [{ surface: 'لَكِنَّ', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'LAKINNA', pattern: 'INNA_OP', morphCost: 0 }],
  لعل: [{ surface: 'لَعَلَّ', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'LAALLA', pattern: 'INNA_OP', morphCost: 0 }],
  ليت: [{ surface: 'لَيْتَ', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'LAYTA', pattern: 'INNA_OP', morphCost: 0 }],
  الذي: [{ surface: 'الَّذِي', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: true, root: 'REL', pattern: 'REL_PRON', operatorFamily: 'REL', morphCost: 0 }],
  التي: [{ surface: 'الَّتِي', pos: 'OP', case: 'None', gender: 'F', number: 'SG', definite: true, root: 'REL', pattern: 'REL_PRON', operatorFamily: 'REL', morphCost: 0 }],
  الذين: [{ surface: 'الَّذِينَ', pos: 'OP', case: 'None', gender: 'M', number: 'PL', definite: true, root: 'REL', pattern: 'REL_PRON', operatorFamily: 'REL', morphCost: 0 }],
  اللواتي: [{ surface: 'اللَّوَاتِي', pos: 'OP', case: 'None', gender: 'F', number: 'PL', definite: true, root: 'REL', pattern: 'REL_PRON', operatorFamily: 'REL', morphCost: 0 }],
  اللاتي: [{ surface: 'اللَّاتِي', pos: 'OP', case: 'None', gender: 'F', number: 'PL', definite: true, root: 'REL', pattern: 'REL_PRON', operatorFamily: 'REL', morphCost: 0 }],
  اللذان: [{ surface: 'اللَّذَانِ', pos: 'OP', case: 'Nom', gender: 'M', number: 'DU', definite: true, root: 'REL', pattern: 'REL_PRON', operatorFamily: 'REL', morphCost: 0 }],
  اللذين: [
    { surface: 'اللَّذَيْنِ', pos: 'OP', case: 'Acc', gender: 'M', number: 'DU', definite: true, root: 'REL', pattern: 'REL_PRON', operatorFamily: 'REL', morphCost: 0 },
    { surface: 'اللَّذَيْنِ', pos: 'OP', case: 'Gen', gender: 'M', number: 'DU', definite: true, root: 'REL', pattern: 'REL_PRON', operatorFamily: 'REL', morphCost: 0 },
  ],
  اللتان: [{ surface: 'اللَّتَانِ', pos: 'OP', case: 'Nom', gender: 'F', number: 'DU', definite: true, root: 'REL', pattern: 'REL_PRON', operatorFamily: 'REL', morphCost: 0 }],
  اللتين: [
    { surface: 'اللَّتَيْنِ', pos: 'OP', case: 'Acc', gender: 'F', number: 'DU', definite: true, root: 'REL', pattern: 'REL_PRON', operatorFamily: 'REL', morphCost: 0 },
    { surface: 'اللَّتَيْنِ', pos: 'OP', case: 'Gen', gender: 'F', number: 'DU', definite: true, root: 'REL', pattern: 'REL_PRON', operatorFamily: 'REL', morphCost: 0 },
  ],
  هذا: [{ surface: 'هَذَا', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: true, root: 'DEM', pattern: 'DEM_PRON', operatorFamily: 'DEM', morphCost: 0 }],
  هذه: [{ surface: 'هَذِهِ', pos: 'OP', case: 'None', gender: 'F', number: 'SG', definite: true, root: 'DEM', pattern: 'DEM_PRON', operatorFamily: 'DEM', morphCost: 0 }],
  ذلك: [{ surface: 'ذَلِكَ', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: true, root: 'DEM', pattern: 'DEM_PRON', operatorFamily: 'DEM', morphCost: 0 }],
  تلك: [{ surface: 'تِلْكَ', pos: 'OP', case: 'None', gender: 'F', number: 'SG', definite: true, root: 'DEM', pattern: 'DEM_PRON', operatorFamily: 'DEM', morphCost: 0 }],
  هؤلاء: [{ surface: 'هَؤُلَاءِ', pos: 'OP', case: 'None', gender: 'M', number: 'PL', definite: true, root: 'DEM', pattern: 'DEM_PRON', operatorFamily: 'DEM', morphCost: 0 }],
  اولئك: [{ surface: 'أُولَئِكَ', pos: 'OP', case: 'None', gender: 'M', number: 'PL', definite: true, root: 'DEM', pattern: 'DEM_PRON', operatorFamily: 'DEM', morphCost: 0 }],
  هذان: [{ surface: 'هَذَانِ', pos: 'OP', case: 'Nom', gender: 'M', number: 'DU', definite: true, root: 'DEM', pattern: 'DEM_PRON', operatorFamily: 'DEM', morphCost: 0 }],
  هذين: [{ surface: 'هَذَيْنِ', pos: 'OP', case: 'Acc', gender: 'M', number: 'DU', definite: true, root: 'DEM', pattern: 'DEM_PRON', operatorFamily: 'DEM', morphCost: 0 }, { surface: 'هَذَيْنِ', pos: 'OP', case: 'Gen', gender: 'M', number: 'DU', definite: true, root: 'DEM', pattern: 'DEM_PRON', operatorFamily: 'DEM', morphCost: 0 }],
  هاتان: [{ surface: 'هَاتَانِ', pos: 'OP', case: 'Nom', gender: 'F', number: 'DU', definite: true, root: 'DEM', pattern: 'DEM_PRON', operatorFamily: 'DEM', morphCost: 0 }],
  هاتين: [{ surface: 'هَاتَيْنِ', pos: 'OP', case: 'Acc', gender: 'F', number: 'DU', definite: true, root: 'DEM', pattern: 'DEM_PRON', operatorFamily: 'DEM', morphCost: 0 }, { surface: 'هَاتَيْنِ', pos: 'OP', case: 'Gen', gender: 'F', number: 'DU', definite: true, root: 'DEM', pattern: 'DEM_PRON', operatorFamily: 'DEM', morphCost: 0 }],
  ثم: [{ surface: 'ثُمَّ', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'THEN', pattern: 'CONJ', operatorFamily: 'CONJ', morphCost: 0 }],
  // Time adverbs (ظرف زمان): أمس indeclinable kasra, function Acc;
  // الآن/غدًا Acc. Without these أمس had zero candidates in seed.
  امس: [{ surface: 'أَمْسِ', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: true, root: 'أ-م-س', pattern: 'TIME_ADV', morphCost: 0 }],
  أمس: [{ surface: 'أَمْسِ', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: true, root: 'أ-م-س', pattern: 'TIME_ADV', morphCost: 0 }],
  الان: [{ surface: 'الْآنَ', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: true, root: 'أ-ي-ن', pattern: 'TIME_ADV', morphCost: 0 }],
  الآن: [{ surface: 'الْآنَ', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: true, root: 'أ-ي-ن', pattern: 'TIME_ADV', morphCost: 0 }],
  غدا: [{ surface: 'غَدًا', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: false, root: 'غ-د-و', pattern: 'TIME_ADV', morphCost: 0 }],
  // Closed-class Acc adverbs (جدًّا، كثيرًا، دائمًا): no nominal
  // candidate existed, so predicate+جدًّا clauses OOV/HALTed.
  جدا: [{ surface: 'جِدًّا', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: false, root: 'ج-د-د', pattern: 'ADVERB', morphCost: 0 }],
  كثيرا: [{ surface: 'كَثِيرًا', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: false, root: 'ك-ث-ر', pattern: 'ADVERB', morphCost: 0 }],
  قليلا: [{ surface: 'قَلِيلًا', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: false, root: 'ق-ل-ل', pattern: 'ADVERB', morphCost: 0 }],
  دائما: [{ surface: 'دَائِمًا', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: false, root: 'د-و-م', pattern: 'ADVERB', morphCost: 0 }],
  غالبا: [{ surface: 'غَالِبًا', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: false, root: 'غ-ل-ب', pattern: 'ADVERB', morphCost: 0 }],
  احيانا: [{ surface: 'أَحْيَانًا', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: false, root: 'ح-ي-ي', pattern: 'ADVERB', morphCost: 0 }],
  أحيانا: [{ surface: 'أَحْيَانًا', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: false, root: 'ح-ي-ي', pattern: 'ADVERB', morphCost: 0 }],
  فورا: [{ surface: 'فَوْرًا', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: false, root: 'ف-و-ر', pattern: 'ADVERB', morphCost: 0 }],
  ايضا: [{ surface: 'أَيْضًا', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: false, root: 'أ-ي-ض', pattern: 'ADVERB', morphCost: 0 }],
  أيضا: [{ surface: 'أَيْضًا', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: false, root: 'أ-ي-ض', pattern: 'ADVERB', morphCost: 0 }],
  تماما: [{ surface: 'تَمَامًا', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: false, root: 'ت-م-م', pattern: 'ADVERB', morphCost: 0 }],
  تقريبا: [{ surface: 'تَقْرِيبًا', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: false, root: 'ق-ر-ب', pattern: 'ADVERB', morphCost: 0 }],
  خصوصا: [{ surface: 'خُصُوصًا', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: false, root: 'خ-ص-ص', pattern: 'ADVERB', morphCost: 0 }],
  عموما: [{ surface: 'عُمُومًا', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: false, root: 'ع-م-م', pattern: 'ADVERB', morphCost: 0 }],
  حاليا: [{ surface: 'حَالِيًّا', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: false, root: 'ح-و-ل', pattern: 'ADVERB', morphCost: 0 }],
  سابقا: [{ surface: 'سَابِقًا', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: false, root: 'س-ب-ق', pattern: 'ADVERB', morphCost: 0 }],
  لاحقا: [{ surface: 'لَاحِقًا', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: false, root: 'ل-ح-ق', pattern: 'ADVERB', morphCost: 0 }],
  مباشرة: [{ surface: 'مُبَاشَرَةً', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: false, root: 'ب-ش-ر', pattern: 'ADVERB', morphCost: 0 }],
  تدريجيا: [{ surface: 'تَدْرِيجِيًّا', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: false, root: 'د-ر-ج', pattern: 'ADVERB', morphCost: 0 }],
  نهائيا: [{ surface: 'نِهَائِيًّا', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: false, root: 'ن-ه-ي', pattern: 'ADVERB', morphCost: 0 }],
  فعلا: [{ surface: 'فِعْلًا', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: false, root: 'ف-ع-ل', pattern: 'ADVERB', morphCost: 0 }],
  حقا: [{ surface: 'حَقًّا', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: false, root: 'ح-ق-ق', pattern: 'ADVERB', morphCost: 0 }],
  طبعا: [{ surface: 'طَبْعًا', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: false, root: 'ط-ب-ع', pattern: 'ADVERB', morphCost: 0 }],
  ابدا: [{ surface: 'أَبَدًا', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: false, root: 'أ-ب-د', pattern: 'ADVERB', morphCost: 0 }],
  أبدا: [{ surface: 'أَبَدًا', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: false, root: 'أ-ب-د', pattern: 'ADVERB', morphCost: 0 }],
  و: [{ surface: 'وَ', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'AND', pattern: 'CONJ', operatorFamily: 'CONJ', morphCost: 0 }],
  ف: [{ surface: 'فَ', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'THEN', pattern: 'CONJ', operatorFamily: 'CONJ', morphCost: 0 }],
  // Egyptian/Levantine orthography: فى for في
  فى: [{ surface: 'فِي', pos: 'P', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'IN', pattern: 'PREP', morphCost: 0.05 }],
  // Prepositions / adverbial heads governing Genitive
  بين: [{ surface: 'بَيْنَ', pos: 'P', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'BETWEEN', pattern: 'PREP', morphCost: 0 }],
  لدى: [{ surface: 'لَدَى', pos: 'P', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'AT', pattern: 'PREP', morphCost: 0 }],
  دون: [{ surface: 'دُونَ', pos: 'P', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'WITHOUT', pattern: 'PREP', morphCost: 0 }],
  نحو: [{ surface: 'نَحْوَ', pos: 'P', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'TOWARD', pattern: 'PREP', morphCost: 0 }],
  حول: [{ surface: 'حَوْلَ', pos: 'P', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'AROUND', pattern: 'PREP', morphCost: 0 }],
  امام: [{ surface: 'أَمَامَ', pos: 'P', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'FRONT', pattern: 'PREP', morphCost: 0 }],
  خلف: [{ surface: 'خَلْفَ', pos: 'P', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'BEHIND', pattern: 'PREP', morphCost: 0 }],
  فوق: [{ surface: 'فَوْقَ', pos: 'P', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'ABOVE', pattern: 'PREP', morphCost: 0 }],
  تحت: [{ surface: 'تَحْتَ', pos: 'P', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'UNDER', pattern: 'PREP', morphCost: 0 }],
  عند: [{ surface: 'عِنْدَ', pos: 'P', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'AT', pattern: 'PREP', morphCost: 0 }],
  مع: [{ surface: 'مَعَ', pos: 'P', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'WITH', pattern: 'PREP', morphCost: 0 }],
  بعد: [{ surface: 'بَعْدَ', pos: 'P', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'AFTER', pattern: 'PREP', morphCost: 0 }, { surface: 'بَعْدُ', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: false, root: 'AFTER', pattern: 'ADVERB', morphCost: 0.02 }],
  منذ: [{ surface: 'مُنْذُ', pos: 'P', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'SINCE', pattern: 'PREP', morphCost: 0 }],
  حتى: [{ surface: 'حَتَّى', pos: 'P', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'UNTIL', pattern: 'PREP', morphCost: 0 }],
  غير: [{ surface: 'غَيْرَ', pos: 'P', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'OTHER', pattern: 'PREP', morphCost: 0 }],
  ضد: [{ surface: 'ضِدَّ', pos: 'P', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'AGAINST', pattern: 'PREP', morphCost: 0 }],
  خلال: [{ surface: 'خِلَالَ', pos: 'P', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'DURING', pattern: 'PREP', morphCost: 0 }],
  قبل: [{ surface: 'قَبْلَ', pos: 'P', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'BEFORE', pattern: 'PREP', morphCost: 0 }, { surface: 'قَبْلُ', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: false, root: 'BEFORE', pattern: 'ADVERB', morphCost: 0.02 }],
  سوى: [{ surface: 'سِوَى', pos: 'P', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'EXCEPT', pattern: 'PREP', morphCost: 0 }],
  // Clause connectors / particles
  او: [{ surface: 'أَوْ', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'OR', pattern: 'CONJ', operatorFamily: 'CONJ', morphCost: 0 }],
  بل: [{ surface: 'بَلْ', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'RATHER', pattern: 'CONJ', operatorFamily: 'CONJ', morphCost: 0 }],
  الا: [{ surface: 'إِلَّا', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'EXCEPT', pattern: 'CONJ', operatorFamily: 'CONJ', morphCost: 0 }],
  لان: [{ surface: 'لِأَنَّ', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'BECAUSE', pattern: 'INNA_OP', operatorFamily: 'INNA', morphCost: 0 }],
  لانن: [{ surface: 'لِأَنَّ', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'BECAUSE', pattern: 'INNA_OP', operatorFamily: 'INNA', morphCost: 0 }],
  بعدما: [{ surface: 'بَعْدَمَا', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'AFTER_WHAT', pattern: 'CONJ', operatorFamily: 'CONJ', morphCost: 0 }],
  حينما: [{ surface: 'حِينَمَا', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'WHEN2', pattern: 'CONJ', operatorFamily: 'CONJ', morphCost: 0 }],
  رغم: [{ surface: 'رَغْمَ', pos: 'P', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'DESPITE', pattern: 'PREP', morphCost: 0 }],
  اجل: [{ surface: 'أَجْلِ', pos: 'N', case: 'Gen', gender: 'M', number: 'SG', definite: false, root: 'أ-ج-ل', pattern: 'COMMON_NOUN', morphCost: 0, isConstructBare: true }],
  لكي: [{ surface: 'لِكَيْ', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'PURPOSE', pattern: 'CONJ', operatorFamily: 'CONJ', morphCost: 0 }],
  كي: [{ surface: 'كَيْ', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'PURPOSE', pattern: 'CONJ', operatorFamily: 'CONJ', morphCost: 0 }],
  اذا: [{ surface: 'إِذَا', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'IF', pattern: 'CONJ', operatorFamily: 'CONJ', morphCost: 0 }],
  حيث: [{ surface: 'حَيْثُ', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'WHERE', pattern: 'CONJ', operatorFamily: 'CONJ', morphCost: 0 }],
  عندما: [{ surface: 'عِنْدَمَا', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'WHEN', pattern: 'CONJ', operatorFamily: 'CONJ', morphCost: 0 }],
  لو: [{ surface: 'لَوْ', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'IF_COUNTERFACTUAL', pattern: 'CONJ', operatorFamily: 'CONJ', morphCost: 0 }],
  كلما: [{ surface: 'كُلَّمَا', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'WHENEVER', pattern: 'CONJ', operatorFamily: 'CONJ', morphCost: 0 }],
  بينما: [{ surface: 'بَيْنَمَا', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'WHILE', pattern: 'CONJ', operatorFamily: 'CONJ', morphCost: 0 }],
  قد: [{ surface: 'قَدْ', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'ALREADY', pattern: 'CONJ', operatorFamily: 'CONJ', morphCost: 0 }],
  سوف: [{ surface: 'سَوْفَ', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'FUTURE', pattern: 'CONJ', operatorFamily: 'CONJ', morphCost: 0 }],
  هل: [{ surface: 'هَلْ', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'QUESTION', pattern: 'CONJ', operatorFamily: 'CONJ', morphCost: 0 }],
  مما: [{ surface: 'مِمَّا', pos: 'P', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'FROM_WHAT', pattern: 'PREP', morphCost: 0 }],
  فيما: [{ surface: 'فِيمَا', pos: 'P', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'IN_WHAT', pattern: 'PREP', morphCost: 0 }],
  وفيما: [{ surface: 'وَفِيمَا', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'AND_IN_WHAT', pattern: 'CONJ', operatorFamily: 'CONJ', morphCost: 0 }],
  لقد: [{ surface: 'لَقَدْ', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'ALREADY', pattern: 'CONJ', operatorFamily: 'CONJ', morphCost: 0 }],
  بما: [{ surface: 'بِمَا', pos: 'P', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'WITH_WHAT', pattern: 'PREP', morphCost: 0 }],
  فقد: [{ surface: 'فَقَدْ', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'ALREADY', pattern: 'CONJ', operatorFamily: 'CONJ', morphCost: 0.02 }],
  // Fronted adjunct heads (news prose): كما + clause, وفقا/طبقا/نظرا/
  // فضلا/استنادا + ل/عن PP, إضافة/بالإضافة + إلى NP. Acc adverb
  // surfaces; the adjunct phrase composition in phraseParser governs
  // the following PP/NP, these candidates only fix the stem reading
  // (كما was كَمَّا, وفقا had no adverb candidate).
  كما: [{ surface: 'كَمَا', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'AS_ALSO', pattern: 'CONJ', operatorFamily: 'CONJ', morphCost: 0 }],
  وفقا: [{ surface: 'وَفْقًا', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: false, root: 'و-ف-ق', pattern: 'ADVERB', morphCost: -0.02, hasTanwin: true }],
  طبقا: [{ surface: 'طِبْقًا', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: false, root: 'ط-ب-ق', pattern: 'ADVERB', morphCost: -0.02, hasTanwin: true }],
  نظرا: [{ surface: 'نَظَرًا', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: false, root: 'ن-ظ-ر', pattern: 'ADVERB', morphCost: -0.02, hasTanwin: true }],
  فضلا: [{ surface: 'فَضْلًا', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: false, root: 'ف-ض-ل', pattern: 'ADVERB', morphCost: -0.02, hasTanwin: true }],
  استنادا: [{ surface: 'اِسْتِنَادًا', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: false, root: 'س-ن-د', pattern: 'ADVERB', morphCost: -0.02, hasTanwin: true }],
  اضافة: [{ surface: 'إِضَافَةً', pos: 'N', case: 'Acc', gender: 'F', number: 'SG', definite: false, root: 'ض-ي-ف', pattern: 'ADVERB', morphCost: -0.02, hasTanwin: true }],
  بالاضافة: [{ surface: 'بِالْإِضَافَةِ', pos: 'P', case: 'None', gender: 'F', number: 'SG', definite: true, root: 'ADDITION', pattern: 'PREP', morphCost: 0 }],
  ينبغي: [{ surface: 'يَنْبَغِي', pos: 'V', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'ب-غ-ي', pattern: 'يَنْفَعِلُ', morphCost: 0 }],
  تم: [{ surface: 'تَمَّ', pos: 'V', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'ت-م-م', pattern: 'فَعَلَ', morphCost: 0 }],
  تمت: [{ surface: 'تَمَّتْ', pos: 'V', case: 'None', gender: 'F', number: 'SG', definite: false, root: 'ت-م-م', pattern: 'فَعَلَتْ', morphCost: 0 }],
  جرى: [{ surface: 'جَرَى', pos: 'V', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'ج-ر-ي', pattern: 'فَعَلَ', morphCost: 0 }],
  جرت: [{ surface: 'جَرَتْ', pos: 'V', case: 'None', gender: 'F', number: 'SG', definite: false, root: 'ج-ر-ي', pattern: 'فَعَلَتْ', morphCost: 0 }],
  يمكن: [{ surface: 'يُمْكِنُ', pos: 'V', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'م-ك-ن', pattern: 'يُفْعِلُ', morphCost: 0 }],
  حين: [
    { surface: 'حِينُ', pos: 'N', case: 'Nom', gender: 'M', number: 'SG', definite: false, root: 'ح-ي-ن', pattern: 'COMMON_NOUN', morphCost: 0 },
    { surface: 'حِينَ', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: false, root: 'ح-ي-ن', pattern: 'COMMON_NOUN', morphCost: 0 },
    { surface: 'حِينِ', pos: 'N', case: 'Gen', gender: 'M', number: 'SG', definite: false, root: 'ح-ي-ن', pattern: 'COMMON_NOUN', morphCost: 0 },
  ],
  ثلاثة: [{ surface: 'ثَلَاثَةُ', pos: 'N', case: 'Nom', gender: 'F', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }, { surface: 'ثَلَاثَةَ', pos: 'N', case: 'Acc', gender: 'F', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }, { surface: 'ثَلَاثَةِ', pos: 'N', case: 'Gen', gender: 'F', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }],
  ثلاث: [{ surface: 'ثَلَاثُ', pos: 'N', case: 'Nom', gender: 'M', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }, { surface: 'ثَلَاثَ', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }, { surface: 'ثَلَاثِ', pos: 'N', case: 'Gen', gender: 'M', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }],
  اربعة: [{ surface: 'أَرْبَعَةُ', pos: 'N', case: 'Nom', gender: 'F', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }, { surface: 'أَرْبَعَةَ', pos: 'N', case: 'Acc', gender: 'F', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }, { surface: 'أَرْبَعَةِ', pos: 'N', case: 'Gen', gender: 'F', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }],
  اربع: [{ surface: 'أَرْبَعُ', pos: 'N', case: 'Nom', gender: 'M', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }, { surface: 'أَرْبَعَ', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }, { surface: 'أَرْبَعِ', pos: 'N', case: 'Gen', gender: 'M', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }],
  خمسة: [{ surface: 'خَمْسَةُ', pos: 'N', case: 'Nom', gender: 'F', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }, { surface: 'خَمْسَةَ', pos: 'N', case: 'Acc', gender: 'F', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }, { surface: 'خَمْسَةِ', pos: 'N', case: 'Gen', gender: 'F', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }],
  خمس: [{ surface: 'خَمْسُ', pos: 'N', case: 'Nom', gender: 'M', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }, { surface: 'خَمْسَ', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }, { surface: 'خَمْسِ', pos: 'N', case: 'Gen', gender: 'M', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }],
  ستة: [{ surface: 'سِتَّةُ', pos: 'N', case: 'Nom', gender: 'F', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }, { surface: 'سِتَّةَ', pos: 'N', case: 'Acc', gender: 'F', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }, { surface: 'سِتَّةِ', pos: 'N', case: 'Gen', gender: 'F', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }],
  ست: [{ surface: 'سِتُّ', pos: 'N', case: 'Nom', gender: 'M', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }, { surface: 'سِتَّ', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }, { surface: 'سِتِّ', pos: 'N', case: 'Gen', gender: 'M', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }],
  سبعة: [{ surface: 'سَبْعَةُ', pos: 'N', case: 'Nom', gender: 'F', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }, { surface: 'سَبْعَةَ', pos: 'N', case: 'Acc', gender: 'F', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }, { surface: 'سَبْعَةِ', pos: 'N', case: 'Gen', gender: 'F', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }],
  سبع: [{ surface: 'سَبْعُ', pos: 'N', case: 'Nom', gender: 'M', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }, { surface: 'سَبْعَ', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }, { surface: 'سَبْعِ', pos: 'N', case: 'Gen', gender: 'M', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }],
  ثمانية: [{ surface: 'ثَمَانِيَةُ', pos: 'N', case: 'Nom', gender: 'F', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }, { surface: 'ثَمَانِيَةَ', pos: 'N', case: 'Acc', gender: 'F', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }, { surface: 'ثَمَانِيَةِ', pos: 'N', case: 'Gen', gender: 'F', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }],
  ثماني: [{ surface: 'ثَمَانِيُ', pos: 'N', case: 'Nom', gender: 'M', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }, { surface: 'ثَمَانِيَ', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }, { surface: 'ثَمَانِيِ', pos: 'N', case: 'Gen', gender: 'M', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }],
  تسعة: [{ surface: 'تِسْعَةُ', pos: 'N', case: 'Nom', gender: 'F', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }, { surface: 'تِسْعَةَ', pos: 'N', case: 'Acc', gender: 'F', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }, { surface: 'تِسْعَةِ', pos: 'N', case: 'Gen', gender: 'F', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }],
  تسع: [{ surface: 'تِسْعُ', pos: 'N', case: 'Nom', gender: 'M', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }, { surface: 'تِسْعَ', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }, { surface: 'تِسْعِ', pos: 'N', case: 'Gen', gender: 'M', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }],
  عشرة: [{ surface: 'عَشَرَةُ', pos: 'N', case: 'Nom', gender: 'F', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }, { surface: 'عَشَرَةَ', pos: 'N', case: 'Acc', gender: 'F', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }, { surface: 'عَشَرَةِ', pos: 'N', case: 'Gen', gender: 'F', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }],
  عشر: [{ surface: 'عَشْرُ', pos: 'N', case: 'Nom', gender: 'M', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }, { surface: 'عَشْرَ', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }, { surface: 'عَشْرِ', pos: 'N', case: 'Gen', gender: 'M', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }],
  مائة: [{ surface: 'مِائَةُ', pos: 'N', case: 'Nom', gender: 'F', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }, { surface: 'مِائَةَ', pos: 'N', case: 'Acc', gender: 'F', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }, { surface: 'مِائَةِ', pos: 'N', case: 'Gen', gender: 'F', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }],
  مئة: [{ surface: 'مِئَةُ', pos: 'N', case: 'Nom', gender: 'F', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }, { surface: 'مِئَةَ', pos: 'N', case: 'Acc', gender: 'F', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }, { surface: 'مِئَةِ', pos: 'N', case: 'Gen', gender: 'F', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }],
  الف: [{ surface: 'أَلْفُ', pos: 'N', case: 'Nom', gender: 'M', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }, { surface: 'أَلْفَ', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }, { surface: 'أَلْفِ', pos: 'N', case: 'Gen', gender: 'M', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }],
  مليون: [{ surface: 'مِلْيُونُ', pos: 'N', case: 'Nom', gender: 'M', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }, { surface: 'مِلْيُونَ', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }, { surface: 'مِلْيُونِ', pos: 'N', case: 'Gen', gender: 'M', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }],
  مليار: [{ surface: 'مِلْيَارُ', pos: 'N', case: 'Nom', gender: 'M', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }, { surface: 'مِلْيَارَ', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }, { surface: 'مِلْيَارِ', pos: 'N', case: 'Gen', gender: 'M', number: 'SG', definite: false, root: 'NUMBER', pattern: 'NUMBER', morphCost: 0, isConstructBare: true }],
  // Independent pronouns + interrogatives (closed class)
  هو: [{ surface: 'هُوَ', pos: 'N', case: 'Nom', gender: 'M', number: 'SG', definite: true, root: 'PRON', pattern: 'PRON', morphCost: 0 }],
  هي: [{ surface: 'هِيَ', pos: 'N', case: 'Nom', gender: 'F', number: 'SG', definite: true, root: 'PRON', pattern: 'PRON', morphCost: 0 }],
  هم: [{ surface: 'هُمْ', pos: 'N', case: 'Nom', gender: 'M', number: 'PL', definite: true, root: 'PRON', pattern: 'PRON', morphCost: 0 }],
  هن: [{ surface: 'هُنَّ', pos: 'N', case: 'Nom', gender: 'F', number: 'PL', definite: true, root: 'PRON', pattern: 'PRON', morphCost: 0 }],
  نحن: [{ surface: 'نَحْنُ', pos: 'N', case: 'Nom', gender: 'M', number: 'PL', definite: true, root: 'PRON', pattern: 'PRON', morphCost: 0 }],
  انا: [{ surface: 'أَنَا', pos: 'N', case: 'Nom', gender: 'M', number: 'SG', definite: true, root: 'PRON', pattern: 'PRON', morphCost: 0 }],
  انت: [{ surface: 'أَنْتَ', pos: 'N', case: 'Nom', gender: 'M', number: 'SG', definite: true, root: 'PRON', pattern: 'PRON', morphCost: 0 }],
  ماذا: [{ surface: 'مَاذَا', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: true, root: 'WHAT', pattern: 'CONJ', operatorFamily: 'CONJ', morphCost: 0 }],
  متى: [{ surface: 'مَتَى', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: true, root: 'WHEN_Q', pattern: 'CONJ', operatorFamily: 'CONJ', morphCost: 0 }],
  اين: [{ surface: 'أَيْنَ', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: true, root: 'WHERE_Q', pattern: 'CONJ', operatorFamily: 'CONJ', morphCost: 0 }],
  كيف: [{ surface: 'كَيْفَ', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: true, root: 'HOW_Q', pattern: 'CONJ', operatorFamily: 'CONJ', morphCost: 0 }],
  لماذا: [{ surface: 'لِمَاذَا', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: true, root: 'WHY_Q', pattern: 'CONJ', operatorFamily: 'CONJ', morphCost: 0 }],
  كم: [{ surface: 'كَمْ', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: true, root: 'HOW_MANY_Q', pattern: 'INTERROG', morphCost: 0 }],
  اي: [
    { surface: 'أَيُّ', pos: 'N', case: 'Nom', gender: 'M', number: 'SG', definite: false, root: 'AYY_Q', pattern: 'INTERROG', morphCost: 0, isConstructBare: true },
    { surface: 'أَيَّ', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: false, root: 'AYY_Q', pattern: 'INTERROG', morphCost: 0, isConstructBare: true },
    { surface: 'أَيِّ', pos: 'N', case: 'Gen', gender: 'M', number: 'SG', definite: false, root: 'AYY_Q', pattern: 'INTERROG', morphCost: 0, isConstructBare: true },
  ],
  انتم: [{ surface: 'أَنْتُمْ', pos: 'N', case: 'Nom', gender: 'M', number: 'PL', definite: true, root: 'PRON', pattern: 'PRON', morphCost: 0 }],
  انتن: [{ surface: 'أَنْتُنَّ', pos: 'N', case: 'Nom', gender: 'F', number: 'PL', definite: true, root: 'PRON', pattern: 'PRON', morphCost: 0 }],
  انتما: [{ surface: 'أَنْتُمَا', pos: 'N', case: 'Nom', gender: 'M', number: 'DU', definite: true, root: 'PRON', pattern: 'PRON', morphCost: 0 }],
  // Kinship construct heads (بن/ابن + proper Genitive: الرئيس بن علي).
  // Always construct-state: no tanwin, definiteness from the mudaf ilayh.
  بن: [
    { surface: 'بْنُ', pos: 'N', case: 'Nom', gender: 'M', number: 'SG', definite: false, root: 'ب-ن-ي', pattern: 'IBN', morphCost: 0, isHuman: true, isConstructBare: true },
    { surface: 'بْنَ', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: false, root: 'ب-ن-ي', pattern: 'IBN', morphCost: 0, isHuman: true, isConstructBare: true },
    { surface: 'بْنِ', pos: 'N', case: 'Gen', gender: 'M', number: 'SG', definite: false, root: 'ب-ن-ي', pattern: 'IBN', morphCost: 0, isHuman: true, isConstructBare: true },
  ],
  ابن: [
    { surface: 'اِبْنُ', pos: 'N', case: 'Nom', gender: 'M', number: 'SG', definite: false, root: 'ب-ن-ي', pattern: 'IBN', morphCost: 0, isHuman: true, isConstructBare: true },
    { surface: 'اِبْنَ', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: false, root: 'ب-ن-ي', pattern: 'IBN', morphCost: 0, isHuman: true, isConstructBare: true },
    { surface: 'اِبْنِ', pos: 'N', case: 'Gen', gender: 'M', number: 'SG', definite: false, root: 'ب-ن-ي', pattern: 'IBN', morphCost: 0, isHuman: true, isConstructBare: true },
  ],
  // Ordinal elative أول/أولى (أول مايو): construct head before a Genitive.
  اول: [
    { surface: 'أَوَّلُ', pos: 'N', case: 'Nom', gender: 'M', number: 'SG', definite: false, root: 'أ-و-ل', pattern: 'ELATIVE', morphCost: 0, isConstructBare: true },
    { surface: 'أَوَّلَ', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: false, root: 'أ-و-ل', pattern: 'ELATIVE', morphCost: 0, isConstructBare: true },
    { surface: 'أَوَّلِ', pos: 'N', case: 'Gen', gender: 'M', number: 'SG', definite: false, root: 'أ-و-ل', pattern: 'ELATIVE', morphCost: 0, isConstructBare: true },
  ],
  اولى: [
    { surface: 'أُولَى', pos: 'N', case: 'Nom', gender: 'F', number: 'SG', definite: false, root: 'أ-و-ل', pattern: 'ELATIVE', morphCost: 0, isConstructBare: true },
    { surface: 'أُولَى', pos: 'N', case: 'Acc', gender: 'F', number: 'SG', definite: false, root: 'أ-و-ل', pattern: 'ELATIVE', morphCost: 0, isConstructBare: true },
    { surface: 'أُولَى', pos: 'N', case: 'Gen', gender: 'F', number: 'SG', definite: false, root: 'أ-و-ل', pattern: 'ELATIVE', morphCost: 0, isConstructBare: true },
  ],
  // Kunya / name construct heads (أبو محمد، أم محمد، عبد الله، آل محمد):
  // always construct-state, case by position, definiteness from the
  // mudaf ilayh. أبو/أبا/أبي are case-distinct spellings.
  ابو: [{ surface: 'أَبُو', pos: 'N', case: 'Nom', gender: 'M', number: 'SG', definite: false, root: 'أ-ب-و', pattern: 'KUNYA', morphCost: 0, isHuman: true, isConstructBare: true }],
  ابا: [{ surface: 'أَبَا', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: false, root: 'أ-ب-و', pattern: 'KUNYA', morphCost: 0, isHuman: true, isConstructBare: true }],
  ابي: [{ surface: 'أَبِي', pos: 'N', case: 'Gen', gender: 'M', number: 'SG', definite: false, root: 'أ-ب-و', pattern: 'KUNYA', morphCost: 0, isHuman: true, isConstructBare: true }],
  ام: [
    { surface: 'أُمُّ', pos: 'N', case: 'Nom', gender: 'F', number: 'SG', definite: false, root: 'أ-م-م', pattern: 'KUNYA', morphCost: 0, isHuman: true, isConstructBare: true },
    { surface: 'أُمَّ', pos: 'N', case: 'Acc', gender: 'F', number: 'SG', definite: false, root: 'أ-م-م', pattern: 'KUNYA', morphCost: 0, isHuman: true, isConstructBare: true },
    { surface: 'أُمِّ', pos: 'N', case: 'Gen', gender: 'F', number: 'SG', definite: false, root: 'أ-م-م', pattern: 'KUNYA', morphCost: 0, isHuman: true, isConstructBare: true },
  ],
  بنت: [
    { surface: 'بِنْتُ', pos: 'N', case: 'Nom', gender: 'F', number: 'SG', definite: false, root: 'ب-ن-ي', pattern: 'KUNYA', morphCost: 0, isHuman: true, isConstructBare: true },
    { surface: 'بِنْتَ', pos: 'N', case: 'Acc', gender: 'F', number: 'SG', definite: false, root: 'ب-ن-ي', pattern: 'KUNYA', morphCost: 0, isHuman: true, isConstructBare: true },
    { surface: 'بِنْتِ', pos: 'N', case: 'Gen', gender: 'F', number: 'SG', definite: false, root: 'ب-ن-ي', pattern: 'KUNYA', morphCost: 0, isHuman: true, isConstructBare: true },
  ],
  عبد: [
    { surface: 'عَبْدُ', pos: 'N', case: 'Nom', gender: 'M', number: 'SG', definite: false, root: 'ع-ب-د', pattern: 'KUNYA', morphCost: 0, isHuman: true, isConstructBare: true },
    { surface: 'عَبْدَ', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: false, root: 'ع-ب-د', pattern: 'KUNYA', morphCost: 0, isHuman: true, isConstructBare: true },
    { surface: 'عَبْدِ', pos: 'N', case: 'Gen', gender: 'M', number: 'SG', definite: false, root: 'ع-ب-د', pattern: 'KUNYA', morphCost: 0, isHuman: true, isConstructBare: true },
  ],
  آل: [
    { surface: 'آلُ', pos: 'N', case: 'Nom', gender: 'M', number: 'PL', definite: false, root: 'أ-ه-ل', pattern: 'KUNYA', morphCost: 0, isHuman: true, isConstructBare: true },
    { surface: 'آلَ', pos: 'N', case: 'Acc', gender: 'M', number: 'PL', definite: false, root: 'أ-ه-ل', pattern: 'KUNYA', morphCost: 0, isHuman: true, isConstructBare: true },
    { surface: 'آلِ', pos: 'N', case: 'Gen', gender: 'M', number: 'PL', definite: false, root: 'أ-ه-ل', pattern: 'KUNYA', morphCost: 0, isHuman: true, isConstructBare: true },
  ],
  الله: [
    { surface: 'اللَّهُ', pos: 'N', case: 'Nom', gender: 'M', number: 'SG', definite: true, root: 'الله', pattern: 'PROPER_NOUN', morphCost: 0, isHuman: false },
    { surface: 'اللَّهَ', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: true, root: 'الله', pattern: 'PROPER_NOUN', morphCost: 0, isHuman: false },
    { surface: 'اللَّهِ', pos: 'N', case: 'Gen', gender: 'M', number: 'SG', definite: true, root: 'الله', pattern: 'PROPER_NOUN', morphCost: 0, isHuman: false },
  ],
  // Quantity nouns (مليون/مليار دولار): loanword scale nouns whose
  // construct forms the root-pattern FST cannot derive.
  مليون: [
    { surface: 'مِلْيُونٌ', pos: 'N', case: 'Nom', gender: 'M', number: 'SG', definite: false, root: 'NON-DERIVED', pattern: 'QUANTITY', morphCost: 0 },
    { surface: 'مِلْيُونًا', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: false, root: 'NON-DERIVED', pattern: 'QUANTITY', morphCost: 0 },
    { surface: 'مِلْيُونٍ', pos: 'N', case: 'Gen', gender: 'M', number: 'SG', definite: false, root: 'NON-DERIVED', pattern: 'QUANTITY', morphCost: 0 },
    { surface: 'مِلْيُونُ', pos: 'N', case: 'Nom', gender: 'M', number: 'SG', definite: false, root: 'NON-DERIVED', pattern: 'QUANTITY', morphCost: 0.05, isConstructBare: true },
    { surface: 'مِلْيُونَ', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: false, root: 'NON-DERIVED', pattern: 'QUANTITY', morphCost: 0.05, isConstructBare: true },
    { surface: 'مِلْيُونِ', pos: 'N', case: 'Gen', gender: 'M', number: 'SG', definite: false, root: 'NON-DERIVED', pattern: 'QUANTITY', morphCost: 0.05, isConstructBare: true },
  ],
  مليار: [
    { surface: 'مِلْيَارُ', pos: 'N', case: 'Nom', gender: 'M', number: 'SG', definite: false, root: 'NON-DERIVED', pattern: 'QUANTITY', morphCost: 0.05, isConstructBare: true },
    { surface: 'مِلْيَارَ', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: false, root: 'NON-DERIVED', pattern: 'QUANTITY', morphCost: 0.05, isConstructBare: true },
    { surface: 'مِلْيَارِ', pos: 'N', case: 'Gen', gender: 'M', number: 'SG', definite: false, root: 'NON-DERIVED', pattern: 'QUANTITY', morphCost: 0.05, isConstructBare: true },
  ],
  // Vocative (يا + منادى) and لولا (امتناع لوجود): Classical/prose heads.
  يا: [{ surface: 'يَا', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'VOCATIVE', pattern: 'VOCATIVE', morphCost: 0 }],
  ايها: [{ surface: 'أَيُّهَا', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: true, root: 'AYYUHA', pattern: 'VOCATIVE', morphCost: 0 }],
  ايتها: [{ surface: 'أَيَّتُهَا', pos: 'OP', case: 'None', gender: 'F', number: 'SG', definite: true, root: 'AYYUHA', pattern: 'VOCATIVE', morphCost: 0 }],
  لولا: [{ surface: 'لَوْلَا', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'LAWLA', pattern: 'CONJ', operatorFamily: 'CONJ', morphCost: 0 }],
  أيضا: [{ surface: 'أَيْضًا', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: false, root: 'أ-ي-ض', pattern: 'فَعْل', morphCost: 0 }],
  ايضا: [{ surface: 'أَيْضًا', pos: 'N', case: 'Acc', gender: 'M', number: 'SG', definite: false, root: 'أ-ي-ض', pattern: 'فَعْل', morphCost: 0 }],
};

const VALID_PROCLITICS = new Set<FstProcliticCode>(['وَ', 'فَ', 'بِ', 'لِ', 'كَ', 'ال']);
const VALID_ENCLITICS = new Set<FstEncliticCode>(['هُ', 'هَا', 'هُمْ', 'كَ', 'كِ', 'ي', 'نَا']);

function mapProcliticCodes(proclitics: Array<{ bare: string; surface: string; kind: string }>): FstProcliticCode[] {
  const out: FstProcliticCode[] = [];
  for (const p of proclitics) {
    if (p.kind === 'DEF' || p.bare === 'ال') {
      out.push('ال');
    } else if (p.bare === 'و') {
      out.push('وَ');
    } else if (p.bare === 'ف') {
      out.push('فَ');
    } else if (p.bare === 'ب') {
      out.push('بِ');
    } else if (p.bare === 'ل') {
      out.push('لِ');
    } else if (p.bare === 'ك') {
      out.push('كَ');
    } else if (VALID_PROCLITICS.has(p.surface as FstProcliticCode)) {
      out.push(p.surface as FstProcliticCode);
    }
  }
  return out;
}

function mapEncliticCode(enclitic: { bare: string; surface: string; gender: string } | null): FstEncliticCode | null {
  if (!enclitic) return null;
  if (enclitic.bare === 'ه') return 'هُ';
  if (enclitic.bare === 'ها') return 'هَا';
  if (enclitic.bare === 'هم') return 'هُمْ';
  if (enclitic.bare === 'ك') return enclitic.gender === 'F' ? 'كِ' : 'كَ';
  if (enclitic.bare === 'ي') return 'ي';
  if (enclitic.bare === 'نا') return 'نَا';
  if (VALID_ENCLITICS.has(enclitic.surface as FstEncliticCode)) {
    return enclitic.surface as FstEncliticCode;
  }
  return null;
}

let tokenVocMemoSig = '';
const tokenVocMemoCache = new Map<string, BeamTokenCandidate[]>();
const TOKEN_VOC_MEMO_MAX = 4096;

function deriveProductiveFemininePN(pn: {
  surface: string;
  gender: Gender;
  implicit_cases: GrammaticalCase[];
  root?: string;
  gloss?: string;
  category?: 'proper' | 'location' | 'common';
  diptote?: boolean;
}) {
  if (pn.category !== 'common' || pn.gender !== 'M') return null;
  if (!/[\u064E-\u0650\u0652]/.test(pn.surface)) return null;
  const bare = stripDiacritics(pn.surface);
  if (bare.endsWith('ة') || bare.endsWith('ى')) return null;
  const baseStem = pn.surface.replace(/[\u064B-\u0650\u0652]+$/, '');
  return {
    ...pn,
    surface: `${baseStem}\u064Eة`,
    gender: 'F' as Gender,
    gloss: pn.gloss ? `${pn.gloss} (fem.)` : `${baseStem}\u064Eة`,
  };
}

/**
 * Generates all lawful fully-vocalized candidate realizations for a single raw token
 * via O(1) inverted-index FST lookup, keeping any user-supplied diacritics as hard constraints.
 */
export function generateTokenVocalizations(
  rawToken: string,
  corpus: LexiconCorpus,
  ontology: ArabicOntologyPack = DEFAULT_ARABIC_ONTOLOGY
): BeamTokenCandidate[] {
  const clean = rawToken.trim().replace(/[؟?!.,،؛:()«»"]/g, '');
  if (!clean) return [];

  const index = getOrBuildLexiconIndex(corpus);
  const memoSig = `${index.signature}|${ontology.name}|${ontology.subsumptions.length}`;
  if (tokenVocMemoSig !== memoSig) {
    tokenVocMemoSig = memoSig;
    tokenVocMemoCache.clear();
  }
  const memoHit = tokenVocMemoCache.get(clean);
  if (memoHit) {
    return memoHit.map((c) => ({ ...c }));
  }

  const rawSkeleton = normalizeSkeleton(clean);
  const candidates: BeamTokenCandidate[] = [];
  const seenSurface = new Map<string, BeamTokenCandidate>();

  const pushCand = (c: BeamTokenCandidate) => {
    const canonicalSurface = c.surface.replace(/\u0651([\u064B-\u0650\u0652])/g, '$1\u0651');
    const normalizedCand =
      canonicalSurface === c.surface ? c : { ...c, surface: canonicalSurface };
    // Final ى/ي orthographic variation (فى = في, لدى = لدي) is not a
    // morphological distinction.
    const foldFinalYa = (s: string) => s.replace(/ى$/, 'ي');
    const exactSkeleton =
      foldFinalYa(normalizeSkeleton(normalizedCand.surface)) === foldFinalYa(rawSkeleton);
    const accAlifExt =
      !exactSkeleton && isIndefiniteAccusativeAlifExtension(normalizedCand, rawSkeleton, clean);
    if (!exactSkeleton && !accAlifExt) return;
    // Liaison (التقاء الساكنين): past 3fs ـتْ surfaces ـتِ before a
    // following al- (أَكَّدَتِ الْحُكُومَةُ). When the user wrote the
    // liaison kasra, the sukun candidate is diacritic-incompatible;
    // emit the liaison variant instead of losing the 3fs reading to
    // the 2fs homograph (أَكَدْتِ).
    if (
      normalizedCand.pos === 'V' && normalizedCand.gender === 'F' &&
      normalizedCand.surface.endsWith('ت\u0652') && /ت\u0650$/.test(clean)
    ) {
      pushCand({
        ...normalizedCand,
        surface: normalizedCand.surface.replace(/ت\u0652$/, 'ت\u0650'),
        morphCost: Number((normalizedCand.morphCost + 0.02).toFixed(2)),
        person: 3,
      });
      return;
    }
    if (!isCompatibleWithUserDiacritics(normalizedCand.surface, clean, accAlifExt)) return;
    const seenKey = `${normalizedCand.surface}|${normalizedCand.pos}|${normalizedCand.case}|${normalizedCand.pattern}|${normalizedCand.mood ?? ''}`;
    const prev = seenSurface.get(seenKey);
    if (!prev || normalizedCand.morphCost < prev.morphCost) {
      seenSurface.set(seenKey, normalizedCand);
    }
  };

  // 1. Closed-class grammatical particles & Kāna/Inna/Relative/Demonstrative/Conjunction operators (O(1))
  if (rawSkeleton in CLOSED_CLASS_VOCALIZATIONS) {
    for (const cc of CLOSED_CLASS_VOCALIZATIONS[rawSkeleton]) {
      pushCand(cc);
    }
    if (
      rawSkeleton === 'ان' ||
      CLOSED_CLASS_VOCALIZATIONS[rawSkeleton].some(
        (cc) =>
          cc.pattern === 'REL_PRON' ||
          cc.pattern === 'PREP' ||
          cc.pattern === 'NEG' ||
          cc.pattern === 'DEM_PRON' ||
          cc.pattern === 'CONJ',
      )
    ) {
      return [...seenSurface.values()];
    }
  }

  // Preposition + pronoun enclitic (بها، لها، فيها، عليها): closed-class
  // PP token, Genitive by the preposition.
  {
    const m = rawSkeleton.match(/^(ب|ل|في|على|الى|من|عن)(ها|هم|هن|هما|نا|كم|كن|ه|ك|ي)$/);
    if (m && rawSkeleton.length >= 3) {
      const prepVoc: Record<string, string> = {
        'ب': 'بِ', 'ل': 'لَ', 'في': 'فِي', 'على': 'عَلَى',
        'الى': 'إِلَى', 'من': 'مِنْ', 'عن': 'عَنْ',
      };
      const pronVoc: Record<string, string> = {
        'ها': 'هَا', 'هم': 'هُمْ', 'هن': 'هُنَّ', 'هما': 'هُمَا', 'نا': 'نَا',
        'كم': 'كُمْ', 'كن': 'كُنَّ', 'ه': 'هِ', 'ك': 'كَ', 'ي': 'ي',
      };
      // ل + pronoun takes fatha (لَهَا) except لِي; ب + ه takes kasra (بِهِ).
      const surface =
        m[1] === 'ل' && m[2] === 'ي' ? 'لِي' : `${prepVoc[m[1]]}${pronVoc[m[2]]}`;
      pushCand({
        surface,
        pos: 'N',
        case: 'Gen',
        gender: m[2] === 'ها' || m[2] === 'هن' ? 'F' : 'M',
        number: m[2] === 'هم' || m[2] === 'هن' || m[2] === 'كم' || m[2] === 'كن' ? 'PL' : 'SG',
        definite: true,
        root: 'PREP_PRON',
        pattern: 'PREP_PRON',
        morphCost: 0,
        hasPrepProclitic: true,
      });
    }
  }

  // آل construct head: skeleton folds to ال (article), so key on the
  // madda spelling instead of the closed-class table.
  if (clean.startsWith('آل')) {
    for (const f of [
      { surf: 'آلُ', c: 'Nom' as GrammaticalCase },
      { surf: 'آلَ', c: 'Acc' as GrammaticalCase },
      { surf: 'آلِ', c: 'Gen' as GrammaticalCase },
    ]) {
      pushCand({
        surface: f.surf, pos: 'N', case: f.c, gender: 'M', number: 'PL',
        definite: false, root: 'أ-ه-ل', pattern: 'KUNYA', morphCost: 0,
        isHuman: true, isConstructBare: true,
      });
    }
  }

  // 2. O(1) Proper / Location / Common Nouns in corpus.proper_nouns + Productive Feminine (ـة)
  const hasAl = rawSkeleton.startsWith('ال') && rawSkeleton.length >= 4;
  const bareWithoutAl = hasAl ? rawSkeleton.slice(2) : rawSkeleton;
  const lookupProperWithFem = (skel: string) => {
    const direct = index.properBySkeleton.get(skel) ?? [];
    if (skel.endsWith('ة') && skel.length >= 4) {
      const mascHits = index.properBySkeleton.get(skel.slice(0, -1)) ?? [];
      const derived = mascHits
        .map((m) => deriveProductiveFemininePN(m))
        .filter((x): x is NonNullable<typeof x> => x !== null);
      if (derived.length > 0) return [...direct, ...derived];
    }
    return direct;
  };
  const pnHits = lookupProperWithFem(bareWithoutAl);
  const pnBareAccHits =
    !hasAl && bareWithoutAl.endsWith('ا') && bareWithoutAl.length >= 4
      ? lookupProperWithFem(bareWithoutAl.slice(0, -1))
      : [];
  for (const pn of pnBareAccHits) {
    if (pn.category !== 'common' && pn.category !== undefined) continue;
    const bareEnd = stripDiacritics(pn.surface);
    if (bareEnd.endsWith('ة') || bareEnd.endsWith('ء') || bareEnd.endsWith('ى')) continue;
    const commonMorphCost = /[\u064E-\u0650\u0652]/.test(pn.surface) ? 0 : 0.45;
    pushCand({
      surface: `${pn.surface}ًا`,
      pos: 'N',
      case: 'Acc',
      gender: pn.gender,
      number: 'SG',
      definite: false,
      root: pn.root ?? 'NON-DERIVED',
      pattern: 'COMMON_NOUN',
      morphCost: commonMorphCost,
      isHuman: pn.surface === 'إِنْسَان',
    });
  }
  for (const pn of pnHits) {
    if (pn.category === 'attested') continue;
    const pnBare = stripDiacritics(pn.surface);
    if (pnBare.endsWith('ى')) {
      const commonMorphCost = /[\u064E-\u0650\u0652]/.test(pn.surface) ? 0 : 0.45;
      const maqsurSurface = hasAl ? applyDefiniteArticle(pn.surface) : pn.surface;
      const isHumanMaqsur = pn.category === 'proper' || pnBare === 'فتى';
      pushCand({
        surface: maqsurSurface,
        pos: 'N',
        case: 'Nom',
        gender: pn.gender,
        number: 'SG',
        definite: hasAl || pn.category !== 'common',
        root: pn.root ?? 'NON-DERIVED',
        pattern: 'MAQSUR',
        morphCost: commonMorphCost,
        isHuman: isHumanMaqsur,
      });
    } else if (pn.diptote && !hasAl) {
      // ا-final foreign proper nouns (بريطانيا، أمريكا): case is taqdiri
      // on the alif; appending ُ/َ (بِرِيطَانِيَاُ) is not a real surface.
      const alifFinal = stripDiacritics(pn.surface).endsWith('ا');
      pushCand({
        surface: alifFinal ? pn.surface : `${pn.surface}ُ`,
        pos: 'N',
        case: 'Nom',
        gender: pn.gender,
        number: 'SG',
        definite: true,
        root: pn.root ?? 'NON-DERIVED',
        pattern: 'DIPTOTE',
        morphCost: 0,
      });
      pushCand({
        surface: alifFinal ? pn.surface : `${pn.surface}َ`,
        pos: 'N',
        case: 'Gen',
        gender: pn.gender,
        number: 'SG',
        definite: true,
        root: pn.root ?? 'NON-DERIVED',
        pattern: 'DIPTOTE',
        morphCost: 0,
      });
    } else if (pn.category === 'common' || pn.category === 'proper' || pn.category === 'location' || !pn.category) {
      // Unvoweled or shadda-only bulk-pack nouns (e.g. v6-nouns-10k: خالد, كتّاب) act as
      // fallback (+0.45) so fully vocalized FST/dictionary realizations strictly win.
      const commonMorphCost = /[\u064E-\u0650\u0652]/.test(pn.surface) ? 0 : 0.45;
      const isHumanProper = pn.category === 'proper' || pn.surface === 'إِنْسَان';
      const patTag = pn.category === 'proper' ? 'PROPER_NOUN' : pn.category === 'location' ? 'LOCATION_NOUN' : 'COMMON_NOUN';
      if (hasAl) {
        const defStem = applyDefiniteArticle(pn.surface);
        const forms: Array<{ v: string; c: GrammaticalCase }> = [
          { v: 'ُ', c: 'Nom' },
          { v: 'َ', c: 'Acc' },
          { v: 'ِ', c: 'Gen' },
        ];
        for (const f of forms) {
          pushCand({
            surface: `${defStem}${f.v}`,
            pos: 'N',
            case: f.c,
            gender: pn.gender,
            number: 'SG',
            definite: true,
            root: pn.root ?? 'NON-DERIVED',
            pattern: patTag,
            morphCost: commonMorphCost,
            isHuman: isHumanProper,
          });
        }
      } else {
        const bareEnd = stripDiacritics(pn.surface);
        const accEnding =
          bareEnd.endsWith('ة') || bareEnd.endsWith('ء') || bareEnd.endsWith('ى') ? 'ً' : 'ًا';
        const forms: Array<{ v: string; c: GrammaticalCase }> = [
          { v: 'ٌ', c: 'Nom' },
          { v: accEnding, c: 'Acc' },
          { v: 'ٍ', c: 'Gen' },
        ];
        for (const f of forms) {
          pushCand({
            surface: `${pn.surface}${f.v}`,
            pos: 'N',
            case: f.c,
            gender: pn.gender,
            number: 'SG',
            definite: false,
            root: pn.root ?? 'NON-DERIVED',
            pattern: patTag,
            morphCost: commonMorphCost,
            isHuman: isHumanProper,
          });
        }
        if (pn.category === 'proper') {
          // Definite bare name form before na't/badal apposition
          // (محمدُ المصريُّ، محمدُ صلاحٌ): proper names are definite
          // by reference and drop tanwin before a modifier.
          for (const f of [
            { v: 'ُ', c: 'Nom' as GrammaticalCase },
            { v: 'َ', c: 'Acc' as GrammaticalCase },
            { v: 'ِ', c: 'Gen' as GrammaticalCase },
          ]) {
            pushCand({
              surface: `${pn.surface}${f.v}`,
              pos: 'N',
              case: f.c,
              gender: pn.gender,
              number: 'SG',
              definite: true,
              root: pn.root ?? 'NON-DERIVED',
              pattern: patTag,
              morphCost: Number((commonMorphCost + 0.02).toFixed(2)),
              isHuman: isHumanProper,
            });
          }
        }
      }
    }
  }

  // 2b. Enclitic / proclitic-attached common & location nouns in corpus.proper_nouns
  // (e.g. مَدْرَسَتِهِ، كِتَابُهُ، سَيَّارَتُهَا، بِمَدْرَسَتِهِ)
  if (!hasAl) {
    const cliticHyps = peelCliticHypotheses(clean).filter(
      (h) => h.enclitic !== null || h.hasPrepositionProclitic
    );
    for (const hyp of cliticHyps) {
      const stemSkel = normalizeSkeleton(hyp.stem);
      const restoredSkel = stemSkel.endsWith('ت') && hyp.enclitic ? `${stemSkel.slice(0, -1)}ة` : null;
      const cliticHits = [
        ...lookupProperWithFem(stemSkel),
        ...(restoredSkel ? lookupProperWithFem(restoredSkel) : []),
      ];
      if (cliticHits.length === 0) continue;

      const procliticPrefix = hyp.proclitics
        .filter((p) => p.kind !== 'DEF')
        .map((p) => (p.bare === 'و' ? 'وَ' : p.bare === 'ف' ? 'فَ' : p.bare === 'ب' ? 'بِ' : p.bare === 'ل' ? 'لِ' : p.bare === 'ك' ? 'كَ' : p.surface))
        .join('');
      const hasDefProclitic = hyp.proclitics.some((p) => p.kind === 'DEF');
      const encCode = mapEncliticCode(hyp.enclitic);

      for (const pn of cliticHits) {
        if (pn.diptote) continue;
        const pnBare = stripDiacritics(pn.surface);
        if (pnBare.endsWith('ى')) continue;
        const commonMorphCost = /[\u064E-\u0650\u0652]/.test(pn.surface) ? 0 : 0.45;
        const baseStem = pn.surface.replace(/[\u064B-\u0650\u0652]+$/, '');
        const inflectedStem =
          encCode && baseStem.endsWith('ة') ? `${baseStem.slice(0, -1)}ت` : baseStem;
        const stemWithDef = hasDefProclitic ? applyDefiniteArticle(inflectedStem) : inflectedStem;
        const casesToEmit: Array<{ v: string; c: GrammaticalCase }> = hyp.hasPrepositionProclitic
          ? [{ v: 'ِ', c: 'Gen' }]
          : [
              { v: 'ُ', c: 'Nom' },
              { v: 'َ', c: 'Acc' },
              { v: 'ِ', c: 'Gen' },
            ];
        const extraCost =
          (hyp.proclitics.filter((p) => p.kind !== 'DEF').length * 0.2) +
          (encCode ? 0.1 : 0);
        for (const f of casesToEmit) {
          let encSurf = '';
          if (encCode) {
            if (encCode === 'هُ') encSurf = f.c === 'Gen' ? 'هِ' : 'هُ';
            else if (encCode === 'هُمْ') encSurf = f.c === 'Gen' ? 'هِمْ' : 'هُمْ';
            else encSurf = encCode;
          }
          const surface =
            encCode === 'ي'
              ? `${procliticPrefix}${stemWithDef}ِي`
              : `${procliticPrefix}${stemWithDef}${f.v}${encSurf}`;
          pushCand({
            surface,
            pos: 'N',
            case: f.c,
            gender: pn.gender,
            number: 'SG',
            definite: Boolean(encCode) || hasDefProclitic || pn.category === 'proper',
            root: pn.root ?? 'NON-DERIVED',
            pattern: pn.category === 'location' ? 'LOCATION_NOUN' : 'COMMON_NOUN',
            morphCost: Number((commonMorphCost + extraCost).toFixed(2)),
            ...(hyp.hasPrepositionProclitic ? { hasPrepProclitic: true } : {}),
            isHuman: pn.category === 'proper' || pn.surface === 'إِنْسَان',
          });
        }
      }
    }
  }

  // 3. O(1) Bidirectional FST Upward Analysis -> Downward Vocalization Synthesis
  const analyses = fstAnalyze(clean, corpus, ontology);
  for (const a of analyses) {
    // Skip exotic multi-clitic splits when simpler readings exist if skeleton doesn't need them
    const proclitics = mapProcliticCodes(a.clitics.proclitics);
    const enclitic = mapEncliticCode(a.clitics.enclitic);

    // Passive verbs and unmarked Form II-X passive participles carry markedness cost
    // so active VSO and active agentive participles (e.g. مُجْتَهِدٌ vs مُجْتَهَدٌ) dominate
    const isPassiveVerb =
      a.slot.startsWith('past_passive') || a.slot.startsWith('present_passive');
    const isDerivedPassiveParticiple = a.slot === 'passive_participle' && a.form !== 'I';
    // Form I hollow medial-yāʾ passive participle (`مَC1ِيC3`, e.g. *مَفِيد) collides when unvoweled
    // with the highly productive Form IV hollow active participle (`مُC1ِيC3`, e.g. مُفِيد); apply a
    // subtle +0.10 markedness cost unless the user explicitly wrote a fatḥa on initial مَ.
    const hollowMedialYaForm1PP =
      a.slot === 'passive_participle' &&
      a.form === 'I' &&
      a.rootClass === 'hollow' &&
      a.root.includes('-ي-') &&
      !clean.startsWith('م\u064E');
    // Only penalize derived verb forms whose consonant skeleton collides with Form I when
    // unvoweled: unwritten shadda (Forms II, V, IX) and unwritten initial damma on Form IV
    // present (يُكْتِبُ vs يَكْتُبُ). Overt-affix forms (III سَافَرَ, IV past أَعْطَى, VI, VII,
    // VIII اِجْتَهَدَ, X اِسْتَخْرَجَ) and derived active participles carry 0 derived penalty.
    const unwrittenDerivedVerbShadda =
      !clean.includes('\u0651') &&
      a.features.pos === 'V' &&
      (a.form === 'II' || a.form === 'V' || a.form === 'IX');
    const unwrittenFormIVPresentDamma =
      a.features.pos === 'V' &&
      a.form === 'IV' &&
      a.slot.startsWith('present_') &&
      !/\u064F/.test(clean.slice(0, 3));
    // Slight markedness cost (+0.05) on unwritten geminated broken plural فُعَّال (كُتَّاب)
    // and rare hollow/generic broken plural فُعُل (قُمُح/نُوُر/سُوُق) relative to attested singulars,
    // while still beating unattested homographs (+0.15, e.g. طُلَّاب vs طِلَاب, كُتُب vs كِتْب).
    const markedBrokenPlural =
      a.slot === 'broken_plural' &&
      ((!clean.includes('\u0651') && a.pattern === 'فُعَّال') || a.pattern === 'فُعُل');
    const bulkRootPrior = index.bulkRoots.has(a.root) ? 0.05 : 0;
    const baseMorphCost =
      (isPassiveVerb ? 0.04 : 0) +
      (isDerivedPassiveParticiple ? 0.35 : 0) +
      (hollowMedialYaForm1PP ? 0.1 : 0) +
      (unwrittenDerivedVerbShadda ? 0.25 : 0) +
      (unwrittenFormIVPresentDamma ? 0.25 : 0) +
      (markedBrokenPlural ? 0.05 : 0) +
      bulkRootPrior +
      (a.clitics.proclitics.filter((p) => p.kind !== 'DEF').length * 0.2) +
      (enclitic ? 0.15 : 0);

    const verbMood: BeamTokenCandidate['mood'] =
      a.features.pos === 'V'
        ? a.slot.includes('jussive')
          ? 'jussive'
          : a.slot.includes('subjunctive')
            ? 'subjunctive'
            : a.slot.startsWith('present_')
              ? 'indicative'
              : 'past'
        : undefined;

    try {
      const gen = fstGenerate({
        root: a.root,
        form: a.form,
        slot: a.slot,
        pattern:
          a.slot === 'broken_plural' || a.slot === 'noun_template' ||
          // Present stem-vowel variants (doubled يَتِمُّ vs يَتُمُّ) live
          // in the indexed pattern; regeneration must not flatten them
          // to the default يَفْعُلُ template.
          (a.slot === 'present_active_3ms' && a.pattern.startsWith('ي') &&
            a.root.split('-')[1] === a.root.split('-')[2])
            ? a.pattern
            : undefined,
        features: {
          pos: a.features.pos,
          gender: a.features.gender,
          number: a.features.number,
          case: a.features.case,
          definite: a.features.definite,
          isBrokenPlural: a.features.isBrokenPlural,
          isHuman: a.features.isHuman,
        },
        clitics: {
          proclitics,
          enclitic,
        },
        corpus,
      });

      const bareAlHamzaCollision =
        hasAl && !/^[أإآ]/.test(clean) && /^[أإآ]/.test(gen.surface);
      const hamzaPenalty = bareAlHamzaCollision
        ? 1.5
        : hasUnwrittenHamza(gen.surface, clean)
          ? 0.15
          : 0;
      const finalMorphCost = Number((baseMorphCost + hamzaPenalty).toFixed(2));

      pushCand({
        surface: gen.surface,
        pos: a.features.pos,
        case: a.features.case,
        gender: a.features.gender,
        number: a.features.number,
        definite: Boolean(a.features.definite) || Boolean(enclitic),
        root: a.root,
        pattern: a.pattern,
        morphCost: finalMorphCost,
        ...(a.clitics.hasPrepositionProclitic ? { hasPrepProclitic: true } : {}),
        ...(verbMood ? { mood: verbMood } : {}),
        ...(isPassiveVerb ? { isPassive: true } : {}),
        ...(a.features.pos === 'V' ? { verbForm: a.form } : {}),
        ...(a.features.isBrokenPlural ? { isBrokenPlural: true } : {}),
        ...(typeof a.features.isHuman === 'boolean' ? { isHuman: a.features.isHuman } : {}),
      });

      // Also synthesize indefinite construct (مضاف without tanwīn: e.g., عِلْمُ / كِتَابُ)
      // when noun is indefinite singular/broken-plural without enclitic so Iḍāfah constructs work unvoweled!
      if (
        a.features.pos === 'N' &&
        !a.features.definite &&
        !enclitic &&
        a.features.number !== 'DU' &&
        !(a.features.number === 'PL' && !a.features.isBrokenPlural)
      ) {
        const constructEnding =
          a.features.case === 'Nom' ? '\u064F' : a.features.case === 'Acc' ? '\u064E' : '\u0650';
        const constructSurface = gen.surface.replace(/[\u064B-\u064D]ا?$/, constructEnding);
        if (constructSurface !== gen.surface) {
          pushCand({
            surface: constructSurface,
            pos: 'N',
            case: a.features.case,
            gender: a.features.gender,
            number: a.features.number,
            definite: false,
            root: a.root,
            pattern: a.pattern,
            morphCost: Number((baseMorphCost + 0.05).toFixed(2)),
            isConstructBare: true,
            ...(a.clitics.hasPrepositionProclitic ? { hasPrepProclitic: true } : {}),
            ...(a.features.isBrokenPlural ? { isBrokenPlural: true } : {}),
            ...(typeof a.features.isHuman === 'boolean' ? { isHuman: a.features.isHuman } : {}),
          });
        }
      }
    } catch {
      // Skip any non-synthesizable edge hypothesis
    }
  }

  // لِ + definite article contraction: للصحة = لِ + الصحة, للأوقاف = لِ + الأوقاف.
  // The surface keeps both لامs; the noun is Genitive under the preposition.
  if (rawSkeleton.startsWith('لل') && rawSkeleton.length >= 5) {
    const definiteStem = `ال${stripDiacritics(clean).slice(2)}`;
    for (const base of generateTokenVocalizations(definiteStem, corpus, ontology)) {
      if (base.pos !== 'N' || base.case !== 'Gen' || !base.definite) continue;
      pushCand({
        ...base,
        // لِ + ال -> لِلْ (alif of the article drops): للصحة = لِلصِّحَّةِ
        surface: `لِ${base.surface.replace(/^ا/, '')}`,
        hasPrepProclitic: true,
        morphCost: Number((base.morphCost + 0.05).toFixed(2)),
      });
    }
  }

  // Productive nisba adjective: دولة -> دولي/دولية, سياسة -> سياسي/سياسية.
  // Derived algebraically from the base noun candidate, not lexically listed.
  const nisbaMatch = rawSkeleton.match(/^(ال)?(.{3,}?)(ية|ي|ى)$/);
  if (nisbaMatch) {
    const [, al, stem, suffix] = nisbaMatch;
    const gender: Gender = suffix === 'ية' ? 'F' : 'M';
    const baseTokens = [
      `${al ?? ''}${stem}ة`,
      `${al ?? ''}${stem}`,
      // Final alif drops in nisba: أمريكا -> أمريكي, سوريا -> سوري
      `${al ?? ''}${stem}ا`,
      `${al ?? ''}${stem}يا`,
    ];
    const seenBaseRoots = new Set<string>();
    for (const baseToken of baseTokens) {
      for (const base of generateTokenVocalizations(baseToken, corpus, ontology)) {
        if (base.pos !== 'N' || base.case !== 'Nom') continue;
        if (seenBaseRoots.has(base.root)) continue;
        seenBaseRoots.add(base.root);
        const stemSurface = base.surface
          .replace(/[\u064B-\u0650\u0652]+$/, '')
          .replace(/يَا$/, '')
          .replace(/[ةاى]$/, '');
        // Nisba feminine stem vowel: يَّة (فَاعِلِيَّة), not يّة — the
        // nisba ي carries fatha before ة; masculine يّ takes case vowel.
        const nisbaBase = stemSurface.replace(/[\u064B-\u0650\u0652]+$/, '').replace(/[\u064E\u064F\u0650](\u0651)$/, '$1');
        const nisbaStem = `${nisbaBase}ِيّ${gender === 'F' ? 'َة' : ''}`;
        const forms: Array<{ v: string; c: GrammaticalCase }> = base.definite
          ? [
              { v: 'ُ', c: 'Nom' },
              { v: 'َ', c: 'Acc' },
              { v: 'ِ', c: 'Gen' },
            ]
          : [
              { v: 'ٌ', c: 'Nom' },
              { v: gender === 'F' ? 'ً' : 'ًا', c: 'Acc' },
              { v: 'ٍ', c: 'Gen' },
            ];
        for (const f of forms) {
          pushCand({
            surface: `${nisbaStem}${f.v}`,
            pos: 'N',
            case: f.c,
            gender,
            number: 'SG',
            definite: base.definite,
            root: base.root,
            pattern: 'NISBA',
            morphCost: Number((base.morphCost + 0.02).toFixed(2)),
          });
        }
        // Construct-state nisba head (إجماليُّ أذونِ الخزانةِ): bare case
        // vowel, no tanwin, before a Genitive mudaf ilayh.
        if (!base.definite) {
          for (const f of [
            { v: 'ُ', c: 'Nom' as GrammaticalCase },
            { v: 'َ', c: 'Acc' as GrammaticalCase },
            { v: 'ِ', c: 'Gen' as GrammaticalCase },
          ]) {
            pushCand({
              surface: `${nisbaStem}${f.v}`,
              pos: 'N',
              case: f.c,
              gender,
              number: 'SG',
              definite: false,
              root: base.root,
              pattern: 'NISBA',
              morphCost: Number((base.morphCost + 0.07).toFixed(2)),
              isConstructBare: true,
            });
          }
        }
      }
    }
  }

  // Form II past verb فَعَّلَ: أكد -> أَكَّدَ, علم -> عَلَّمَ (attested root).
  // Match on the hamza-preserving letters, not the folded skeleton:
  // normalizeSkeleton maps أ->ا, so a skeleton match looks up ا-ك-د and
  // misses hamza-initial roots (أ-ك-د) entirely.
  const formIIMatch = stripDiacritics(clean).match(/^([وف])?(.)(.)(.)$/);
  if (formIIMatch) {
    const [, proclitic, c1, c2, c3] = formIIMatch;
    const rootKey = `${c1}-${c2}-${c3}`;
    if (corpus.roots.some((r) => r.root === rootKey)) {
      pushCand({
        surface: `${proclitic ? `${proclitic}َ` : ''}${c1}َ${c2}ّ${c3}َ`,
        pos: 'V',
        case: 'None',
        gender: 'M',
        number: 'SG',
        definite: false,
        root: rootKey,
        pattern: 'فَعَّلَ',
        morphCost: 0.08,
        mood: 'past',
        verbForm: 'II',
      });
    }
  }

  // Written tanwin-alif: قراراً / مقرراً / تقدماً = indefinite Accusative
  // with the alif written. Derive from the base noun's Acc tanwin form.
  if (/اً$/.test(clean) || /ًا$/.test(clean)) {
    const baseToken = rawSkeleton.replace(/ا$/, '');
    for (const base of generateTokenVocalizations(baseToken, corpus, ontology)) {
      if (base.pos !== 'N' || base.case !== 'Acc' || base.definite) continue;
      pushCand({
        ...base,
        // Match the written orthography: tanwin on the alif (قراراً).
        surface: base.surface.replace(/ًا$/, 'اً'),
        morphCost: Number((base.morphCost + 0.02).toFixed(2)),
      });
    }
  }

  // Masdar فِعَال of weak-final roots: شراء (ش-ر-ي), بناء (ب-ن-ي), لقاء.
  const fiaalMatch = rawSkeleton.match(/^(ال)?(.)(.)اء$/);
  if (fiaalMatch) {
    const [, al, c1, c2] = fiaalMatch;
    for (const weak of ['ي', 'و']) {
      const rootKey = `${c1}-${c2}-${weak}`;
      if (!corpus.roots.some((r) => r.root === rootKey)) continue;
      const bareStem = `${c1}ِ${c2}َاء`;
      const stem = al ? applyDefiniteArticle(bareStem) : bareStem;
      const forms: Array<{ v: string; c: GrammaticalCase }> = al
        ? [
            { v: 'ُ', c: 'Nom' },
            { v: 'َ', c: 'Acc' },
            { v: 'ِ', c: 'Gen' },
          ]
        : [
            { v: 'ٌ', c: 'Nom' },
            { v: 'ً', c: 'Acc' },
            { v: 'ٍ', c: 'Gen' },
          ];
      for (const f of forms) {
        pushCand({
          surface: `${stem}${f.v}`,
          pos: 'N',
          case: f.c,
          gender: 'M',
          number: 'SG',
          definite: Boolean(al),
          root: rootKey,
          pattern: 'فِعَال',
          morphCost: 0.05,
        });
        // Construct-state (idafa head) form without tanwin: شراء الغاز.
        if (!al) {
          const constructVowel = f.c === 'Nom' ? 'ُ' : f.c === 'Acc' ? 'َ' : 'ِ';
          pushCand({
            surface: `${stem}${constructVowel}`,
            pos: 'N',
            case: f.c,
            gender: 'M',
            number: 'SG',
            definite: false,
            root: rootKey,
            pattern: 'فِعَال',
            morphCost: 0.1,
            isConstructBare: true,
          });
        }
      }
    }
  }

  // Hollow فَعَل noun: medial weak radical vocalizes to alif after fatha
  // (بَوَب -> بَاب, دَوَر -> دَار, غَوَز -> غَاز, حَوَل -> حَال). The FST
  // noun templates generate the uncontracted stem (الْغَوَزِ), whose
  // skeleton never matches the written token, so only lexically attested
  // instances (باب) were reachable. Derive from any attested hollow root.
  const hollowMatch = rawSkeleton.match(/^(ال)?(.)ا(.)(ها|هم|هن|نا|ه|ك)?$/);
  if (hollowMatch) {
    const [, al, c1, c3, enclitic] = hollowMatch;
    for (const weak of ['و', 'ي']) {
      const rootKey = `${c1}-${weak}-${c3}`;
      if (!corpus.roots.some((r) => r.root === rootKey)) continue;
      const bareStem = `${c1}َا${c3}`;
      const stem = al ? applyDefiniteArticle(bareStem) : bareStem;
      const encSurface =
        enclitic === 'ه' ? 'هُ' : enclitic === 'ها' ? 'هَا' : enclitic === 'هم' ? 'هُمْ'
        : enclitic === 'هن' ? 'هُنَّ' : enclitic === 'نا' ? 'نَا' : enclitic === 'ك' ? 'كَ' : '';
      const forms: Array<{ v: string; c: GrammaticalCase }> =
        al || enclitic
          ? [
              { v: 'ُ', c: 'Nom' },
              { v: 'َ', c: 'Acc' },
              { v: 'ِ', c: 'Gen' },
            ]
          : [
              { v: 'ٌ', c: 'Nom' },
              { v: 'ًا', c: 'Acc' },
              { v: 'ٍ', c: 'Gen' },
            ];
      for (const f of forms) {
        const enc =
          enclitic === 'ه' && f.c === 'Gen' ? 'هِ'
          : enclitic === 'هم' && f.c === 'Gen' ? 'هِمْ'
          : encSurface;
        pushCand({
          surface: `${stem}${f.v}${enc}`,
          pos: 'N',
          case: f.c,
          gender: 'M',
          number: 'SG',
          definite: Boolean(al) || Boolean(enclitic),
          root: rootKey,
          pattern: 'فَعَل',
          morphCost: 0.05,
        });
        // Construct-state (idafa head) form: غاز المدينة, حال الطالب.
        if (!al && !enclitic) {
          const constructVowel = f.c === 'Nom' ? 'ُ' : f.c === 'Acc' ? 'َ' : 'ِ';
          pushCand({
            surface: `${stem}${constructVowel}`,
            pos: 'N',
            case: f.c,
            gender: 'M',
            number: 'SG',
            definite: false,
            root: rootKey,
            pattern: 'فَعَل',
            morphCost: 0.1,
            isConstructBare: true,
          });
        }
      }
    }
  }

  // Derived masdars: إِفْعَال (إلغاء، إقناع، إعداد), تَفَعُّل (تدهور،
  // تعمق), أَفْعَال broken plural (أسماء، أعمال). Root-attested only.
  const masdarForms = (al: string | undefined) =>
    al
      ? [{ v: 'ُ', c: 'Nom' as GrammaticalCase }, { v: 'َ', c: 'Acc' as GrammaticalCase }, { v: 'ِ', c: 'Gen' as GrammaticalCase }]
      : [{ v: 'ٌ', c: 'Nom' as GrammaticalCase }, { v: 'ً', c: 'Acc' as GrammaticalCase }, { v: 'ٍ', c: 'Gen' as GrammaticalCase }];
  const ifaalMatch = stripDiacritics(clean).match(/^(ال)?إ(.)(.)ا(.)$/);
  if (ifaalMatch) {
    const [, al, c1, c2, c3] = ifaalMatch;
    for (const weak of [c3, 'ي', 'و']) {
      const rootKey = `${c1}-${c2}-${weak}`;
      if (!corpus.roots.some((r) => r.root === rootKey)) continue;
      const bareStem = `إِ${c1}ْ${c2}َا${c3 === 'ء' ? 'ء' : c3}`;
      const stem = al ? applyDefiniteArticle(bareStem) : bareStem;
      for (const f of masdarForms(al)) {
        pushCand({ surface: `${stem}${f.v}`, pos: 'N', case: f.c, gender: 'M', number: 'SG', definite: Boolean(al), root: rootKey, pattern: 'إِفْعَال', morphCost: 0.05 });
        if (!al) pushCand({ surface: `${stem}${f.c === 'Nom' ? 'ُ' : f.c === 'Acc' ? 'َ' : 'ِ'}`, pos: 'N', case: f.c, gender: 'M', number: 'SG', definite: false, root: rootKey, pattern: 'إِفْعَال', morphCost: 0.1, isConstructBare: true });
      }
      break;
    }
  }
  const tafaulMatch = rawSkeleton.match(/^(ال)?ت(.)(.)و(.)$/) ?? rawSkeleton.match(/^(ال)?ت(.)(.)(.)$/);
  if (tafaulMatch) {
    const [, al, c1, c2, c3] = tafaulMatch;
    const rootKey = `${c1}-${c2}-${c3}`;
    // Shape-generated: تفعّل surface shape is distinctive even when the
    // root is not in the active corpus (تدهور).
    if (true) {
      const bareStem = rawSkeleton.includes('و') && rawSkeleton.length >= 5 ? `تَ${c1}َ${c2}ْوُ${c3}` : `تَ${c1}َ${c2}ُّ${c3}`;
      const stem = al ? applyDefiniteArticle(bareStem) : bareStem;
      for (const f of masdarForms(al)) {
        pushCand({ surface: `${stem}${f.v}`, pos: 'N', case: f.c, gender: 'M', number: 'SG', definite: Boolean(al), root: rootKey, pattern: 'تَفَعُّل', morphCost: 0.06 });
        if (!al) pushCand({ surface: `${stem}${f.c === 'Nom' ? 'ُ' : f.c === 'Acc' ? 'َ' : 'ِ'}`, pos: 'N', case: f.c, gender: 'M', number: 'SG', definite: false, root: rootKey, pattern: 'تَفَعُّل', morphCost: 0.11, isConstructBare: true });
      }
    }
  }
  const afaalMatch = stripDiacritics(clean).match(/^(ال)?[أا](.)(.)ا(.)$/);
  if (afaalMatch) {
    const [, al, c1, c2, c3] = afaalMatch;
    for (const weak of [c3, 'ي', 'و']) {
      const rootKey = `${c1}-${c2}-${weak}`;
      if (!corpus.roots.some((r) => r.root === rootKey)) continue;
      const bareStem = `أَ${c1}ْ${c2}َا${c3}`;
      const stem = al ? applyDefiniteArticle(bareStem) : bareStem;
      for (const f of masdarForms(al)) {
        pushCand({ surface: `${stem}${f.v}`, pos: 'N', case: f.c, gender: 'M', number: 'PL', definite: Boolean(al), root: rootKey, pattern: 'أَفْعَال', morphCost: 0.06, isBrokenPlural: true });
      }
      break;
    }
  }

  // اِفْتِعَال / اِنْفِعَال masdars (امتحان، اجتماع، اقتصاد، انكسار):
  // shape ا C1 ت C2 ا C3 / ا ن C1 C2 ا C3. Without this امتحان only
  // parsed as DUAL Nom, so في الامتحان had no Gen candidate.
  const iftiMatch = stripDiacritics(clean).match(/^(ال)?ا(.)ت(.)ا(.)$/) ??
    stripDiacritics(clean).match(/^(ال)?ان(.)(.)ا(.)$/);
  if (iftiMatch) {
    const [, al, c1, c2, c3] = iftiMatch;
    const isInfi = /^ان/.test(stripDiacritics(clean).replace(/^ال/, ''));
    let rootKey = `${c1}-${c2}-${c3}`;
    for (const weak of [c3, 'ي', 'و']) {
      if (corpus.roots.some((r) => r.root === `${c1}-${c2}-${weak}`)) { rootKey = `${c1}-${c2}-${weak}`; break; }
    }
    const attested = corpus.roots.some((r) => r.root === rootKey);
    const bareStem = isInfi ? `اِنْ${c1}ِ${c2}َا${c3}` : `اِ${c1}ْتِ${c2}َا${c3}`;
    const stem = al ? applyDefiniteArticle(bareStem) : bareStem;
    for (const f of masdarForms(al)) {
      pushCand({ surface: `${stem}${f.v}`, pos: 'N', case: f.c, gender: 'M', number: 'SG', definite: Boolean(al), root: rootKey, pattern: isInfi ? 'اِنْفِعَال' : 'اِفْتِعَال', morphCost: attested ? 0.05 : 0.12 });
      if (!al) pushCand({ surface: `${stem}${f.c === 'Nom' ? 'ُ' : f.c === 'Acc' ? 'َ' : 'ِ'}`, pos: 'N', case: f.c, gender: 'M', number: 'SG', definite: false, root: rootKey, pattern: isInfi ? 'اِنْفِعَال' : 'اِفْتِعَال', morphCost: attested ? 0.1 : 0.17, isConstructBare: true });
    }
  }

  // Proclitic peeling over derived/proper/nisba stems: بتدهور، بإلغاء،
  // لإيران، وأوروبا، وأسترالي. ب/ل force Gen; و/ف keep stem case.
  const procliticMatch = stripDiacritics(clean).match(/^([بلوف])(.{3,})$/);
  if (procliticMatch && !rawSkeleton.startsWith('ال')) {
    const [, proc, stemToken] = procliticMatch;
    for (const base of generateTokenVocalizations(stemToken, corpus, ontology)) {
      if (base.pos !== 'N') continue;
      if ((proc === 'ب' || proc === 'ل') && base.case !== 'Gen') continue;
      const procSurface = proc === 'ب' ? 'بِ' : proc === 'ل' ? 'لِ' : `${proc}َ`;
      pushCand({
        ...base,
        surface: `${procSurface}${base.surface}`,
        hasPrepProclitic: proc === 'ب' || proc === 'ل' ? true : base.hasPrepProclitic,
        morphCost: Number((base.morphCost + 0.04).toFixed(2)),
      });
    }
  }

  // Lam of purpose: ل + subjunctive imperfect (لِيَنْجَحَ, لِيَقْرَأَهُ).
  // Governed candidate; phrase grammar licenses it only as adjunct.
  const lamMatch = stripDiacritics(clean).match(/^ل([يتنأ].{3,})$/);
  if (lamMatch) {
    for (const base of generateTokenVocalizations(lamMatch[1], corpus, ontology)) {
      if (base.pos !== 'V' || base.mood !== 'subjunctive') continue;
      pushCand({ ...base, surface: `لِ${base.surface}`, pattern: 'PURPOSE_LAM', morphCost: Number((base.morphCost + 0.03).toFixed(2)) });
    }
  }

  // Lam of apodosis (لام جواب لولا/لو): لَ + past verb (لَضَاعَ).
  // Governed candidate; phrase grammar licenses only in لولا/لو apodosis.
  const lawlaLamMatch = stripDiacritics(clean).match(/^ل(.{3,})$/);
  if (lawlaLamMatch) { // past-mood + fatha-final guard below; ن-initial past verbs (نجح) are licit
    for (const base of generateTokenVocalizations(lawlaLamMatch[1], corpus, ontology)) {
      if (base.pos !== 'V' || base.mood === 'subjunctive' || base.mood === 'jussive') continue;
      if (!/[\u064E\u0652]$/.test(base.surface)) continue;
      pushCand({ ...base, pos: 'OP', surface: `لَ${base.surface}`, pattern: 'LAWLA_LAM', morphCost: Number((base.morphCost + 0.05).toFixed(2)) });
    }
  }

  // Dual noun: ضحيتان (Nom), اسبوعين (Acc/Gen) from singular base.
  const dualMatch = rawSkeleton.match(/^(ال)?(.{3,}?)(تان|تين|ان|ين)$/);
  if (dualMatch && !rawSkeleton.endsWith('انِ')) {
    const [, al, stem, suffix] = dualMatch;
    const isNom = suffix.endsWith('ان');
    const baseTokens = suffix.startsWith('ت')
      ? [`${al ?? ''}${stem}ة`]
      : [`${al ?? ''}${stem}`, `${al ?? ''}${stem}ة`];
    for (const baseToken of baseTokens) {
      for (const base of generateTokenVocalizations(baseToken, corpus, ontology)) {
        if (base.pos !== 'N' || base.case !== 'Nom') continue;
        const stemSurface = base.surface
          .replace(/[\u064B-\u0650\u0652]+$/, '')
          .replace(/ة$/, suffix.startsWith('ت') ? 'ت' : '');
        pushCand({
          surface: `${stemSurface}${isNom ? 'َانِ' : 'َيْنِ'}`,
          pos: 'N',
          case: isNom ? 'Nom' : 'Gen',
          gender: base.gender,
          number: 'DU',
          definite: base.definite,
          root: base.root,
          pattern: 'DUAL',
          morphCost: Number((base.morphCost + 0.03).toFixed(2)),
          isHuman: base.isHuman,
        });
        if (!isNom) {
          pushCand({
            surface: `${stemSurface}َيْنِ`,
            pos: 'N',
            case: 'Acc',
            gender: base.gender,
            number: 'DU',
            definite: base.definite,
            root: base.root,
            pattern: 'DUAL',
            morphCost: Number((base.morphCost + 0.03).toFixed(2)),
            isHuman: base.isHuman,
          });
        }
      }
    }
  }

  // Sound masculine plural noun oblique/nominative: إسرائيليين / مسلمون,
  // and construct plural مرشحو (ن dropped before idafa).
  const smpMatch = rawSkeleton.match(/^(ال)?(.{3,}?)(ون|ين|و)$/);
  if (smpMatch) {
    const [, al, stem, suffix] = smpMatch;
    for (const baseToken of [`${al ?? ''}${stem}`, `${al ?? ''}${stem}ي`]) {
      for (const base of generateTokenVocalizations(baseToken, corpus, ontology)) {
        if (base.pos !== 'N' || base.case !== 'Nom' || base.gender !== 'M') continue;
        const stemSurface = base.surface.replace(/[\u064B-\u0650\u0652]+$/, '');
        if (suffix === 'ون') {
          pushCand({
            surface: `${stemSurface}ُونَ`,
            pos: 'N', case: 'Nom', gender: 'M', number: 'PL',
            definite: base.definite, root: base.root, pattern: 'SOUND_MASC_PLURAL',
            morphCost: Number((base.morphCost + 0.03).toFixed(2)), isHuman: base.isHuman,
          });
        } else if (suffix === 'ين') {
          for (const c of ['Acc', 'Gen'] as GrammaticalCase[]) {
            pushCand({
              surface: `${stemSurface}ِينَ`,
              pos: 'N', case: c, gender: 'M', number: 'PL',
              definite: base.definite, root: base.root, pattern: 'SOUND_MASC_PLURAL',
              morphCost: Number((base.morphCost + 0.03).toFixed(2)), isHuman: base.isHuman,
            });
          }
        } else {
          for (const f of [
            { v: 'ُو', c: 'Nom' as GrammaticalCase },
            { v: 'ِي', c: 'Gen' as GrammaticalCase },
            { v: 'ِي', c: 'Acc' as GrammaticalCase },
          ]) {
            pushCand({
              surface: `${stemSurface}${f.v}`,
              pos: 'N', case: f.c, gender: 'M', number: 'PL',
              definite: false, root: base.root, pattern: 'SOUND_MASC_PLURAL',
              morphCost: Number((base.morphCost + 0.05).toFixed(2)),
              isHuman: base.isHuman, isConstructBare: true,
            });
          }
        }
      }
    }
  }

  // Plural/dual present verb: يدعمون (indicative ون), يعتقلوا (subjunctive وا),
  // تبحثان (dual ان). Derive from singular present stem.
  const verbPlMatch = rawSkeleton.match(/^([يتنأ])(.{3,}?)(ون|وا|ان)$/);
  if (verbPlMatch) {
    const [, prefix, stem, suffix] = verbPlMatch;
    const singularToken = `${prefix}${stem}`;
    for (const base of generateTokenVocalizations(singularToken, corpus, ontology)) {
      if (base.pos !== 'V' || base.mood !== 'indicative') continue;
      const stemSurface = base.surface.replace(/[\u064B-\u0650\u0652]+$/, '');
      // وا plural is syncretic: subjunctive and jussive share the surface
      // (لن يعتقلوا / لم يعتقلوا), so emit both mood readings.
      for (const mood of suffix === 'وا'
        ? (['subjunctive', 'jussive'] as const)
        : (['indicative'] as const)) {
        pushCand({
          surface: `${stemSurface}${suffix === 'ون' ? 'ُونَ' : suffix === 'وا' ? 'ُوا' : 'َانِ'}`,
          pos: 'V',
          case: 'None',
          gender: base.gender,
          number: suffix === 'ان' ? 'DU' : 'PL',
          definite: false,
          root: base.root,
          pattern: base.pattern,
          morphCost: Number((base.morphCost + 0.03).toFixed(2)),
          mood,
          verbForm: base.verbForm,
        });
      }
    }
  }

  // Five-verbs 2fs indicative: تكتبين (تَفْعَلِينَ) from singular تكتب.
  // Subjunctive/jussive drop the ن (لن تكتبي) — same stem, ي-final.
  const fiveFsMatch = rawSkeleton.match(/^ت(.{2,}?)ين$/);
  if (fiveFsMatch) {
    for (const base of generateTokenVocalizations(`ت${fiveFsMatch[1]}`, corpus, ontology)) {
      if (base.pos !== 'V' || base.mood !== 'indicative') continue;
      const stemSurface = base.surface.replace(/[\u064B-\u0650\u0652]+$/, '');
      pushCand({
        surface: `${stemSurface}ِينَ`, pos: 'V', case: 'None', gender: 'F',
        number: 'SG', definite: false, root: base.root, pattern: base.pattern,
        morphCost: Number((base.morphCost + 0.03).toFixed(2)),
        mood: 'indicative', verbForm: base.verbForm, person: 2,
      });
    }
  }

  // Quadriliteral verb فَعْلَلَ / يُفَعْلِلُ (دحرج، زلزل، وسوس): four
  // consonantal radicals, no weak letter, root = the four radicals.
  // Guarded to shapes with no derived verb candidate yet.
  {
    const quadPast = rawSkeleton.match(/^([بتثجحخدذرزسشصضطظعغقكلمنه])([بتثجحخدذرزسشصضطظعغقكلمنه])([بتثجحخدذرزسشصضطظعغقكلمنه])([بتثجحخدذرزسشصضطظعغقكلمنه])$/); // و/ف-initial = conjunction proclitic shape, not quad
    const quadPres = rawSkeleton.match(/^[يتنأ]([بتثجحخدذرزسشصضطظعغقكلمنه])([بتثجحخدذرزسشصضطظعغقكلمنه])([بتثجحخدذرزسشصضطظعغقكلمنه])([بتثجحخدذرزسشصضطظعغقكلمنه])$/);
    if (quadPast && !candidates.some((c) => c.pos === 'V')) {
      const [, a, b, c, d] = quadPast;
      pushCand({
        surface: `${a}َ${b}ْ${c}َ${d}َ`, pos: 'V', case: 'None', gender: 'M',
        number: 'SG', definite: false, root: `${a}-${b}-${c}-${d}`,
        pattern: 'فَعْلَلَ', morphCost: 0.12, mood: 'past',
      });
    }
    if (quadPres && !rawSkeleton.startsWith('ال') && !candidates.some((c) => c.pos === 'V' && c.mood === 'indicative')) {
      const [, a, b, c, d] = quadPres;
      const prefix = rawSkeleton[0];
      pushCand({
        surface: `${prefix}ُ${a}َ${b}ْ${c}ِ${d}ُ`, pos: 'V', case: 'None',
        gender: prefix === 'ت' ? 'F' : 'M', number: 'SG', definite: false,
        root: `${a}-${b}-${c}-${d}`, pattern: 'يُفَعْلِلُ', morphCost: 0.12,
        mood: 'indicative',
      });
    }
  }

  // Five nouns (الأسماء الخمسة) + pronoun: case is the long vowel itself
  // (أخوك Nom و / أخاك Acc ا / أخيك Gen ي). Root = stem consonants + و.
  {
    const fiveNoun = rawSkeleton.match(/^(اب|اخ|حم|ف|ذ)(و|ا|ي)(ك|ه|ها|هم|هن|ي|نا|كم|كن)$/);
    if (fiveNoun && !(fiveNoun[1] === 'ذ' && fiveNoun[3] === 'ك')) {
      const [, stem, vowel, pron] = fiveNoun;
      const caseOf: GrammaticalCase = vowel === 'و' ? 'Nom' : vowel === 'ا' ? 'Acc' : 'Gen';
      const vowelSurface = vowel === 'و' ? 'ُو' : vowel === 'ا' ? 'َا' : 'ِي';
      const pronSurface = pron === 'ك' ? 'كَ' : pron === 'ه' ? 'هُ' : pron === 'ها' ? 'هَا'
        : pron === 'هم' ? 'هُمْ' : pron === 'هن' ? 'هُنَّ' : pron === 'ي' ? 'ي'
        : pron === 'نا' ? 'نَا' : pron === 'كم' ? 'كُمْ' : 'كُنَّ';
      pushCand({
        surface: `${stem.replace(/^ا/,'أ')}${vowelSurface}${pronSurface}`, pos: 'N', case: caseOf,
        gender: 'M', number: 'SG', definite: true,
        root: stem.length === 2 ? `${stem[0].replace('ا','أ')}-${stem[1]}-و` : 'ذ-و',
        pattern: 'FIVE_NOUN', morphCost: 0.04, isHuman: true,
      });
    }
  }

  // Elative أَفْعَل (أفضل، أكبر): diptote noun, root attested in corpus.
  // Acc/Gen share fatha surface; comparison من licensed by grammar.
  {
    const elative = rawSkeleton.match(/^ا([ب-غف-ي])([ب-غف-ي])([ب-غف-ي])$/);
    if (elative) {
      const [, a, b, c] = elative;
      const rootKey = `${a}-${b}-${c}`;
      if (corpus.roots.some((r) => r.root === rootKey)) {
        for (const f of [
          { v: 'ُ', c: 'Nom' as GrammaticalCase },
          { v: 'َ', c: 'Acc' as GrammaticalCase },
          { v: 'َ', c: 'Gen' as GrammaticalCase },
        ]) {
          pushCand({
            surface: `أَ${a}ْ${b}َ${c}${f.v}`, pos: 'N', case: f.c, gender: 'M',
            number: 'SG', definite: false, root: rootKey, pattern: 'ELATIVE',
            morphCost: 0.08,
          });
        }
      }
    }
  }

  // Defective imperative اِرْمِ/اِدْعُ/اِقْضِ: hamzat-wasl + two radicals,
  // weak final radical deleted, attested weak root decides ي vs و.
  {
    const defImp = rawSkeleton.match(/^ا([ب-غف-ي])([ب-غف-ي])$/);
    if (defImp && !candidates.some((c) => c.mood === 'imperative')) {
      const [, a, b] = defImp;
      for (const weak of ['ي', 'و'] as const) {
        if (!corpus.roots.some((r) => r.root === `${a}-${b}-${weak}`)) continue;
        pushCand({
          surface: weak === 'ي' ? `اِ${a}ْ${b}ِ` : `اُ${a}ْ${b}ُ`,
          pos: 'V', case: 'None', gender: 'M', number: 'SG', definite: false,
          root: `${a}-${b}-${weak}`, pattern: 'IMPERATIVE', morphCost: 0.1,
          mood: 'imperative',
        });
        break;
      }
    }
  }

  // Past-tense person/number suffixes on a derived past stem:
  // كتبوا (M PL وا), كتبا (M DU ا), كتبتا (F DU تا), كتبتُ/كتبتَ/كتبتِ
  // (1/2 person تُ/تَ/تِ). The 3sg stem must itself derive as a verb.
  {
    const pastSuffix = rawSkeleton.match(/^(.{3,}?)(وا|تا|ت|ا)$/);
    if (pastSuffix && !rawSkeleton.startsWith('ال') && !(pastSuffix[2] === 'ا' && /[يى]$/.test(pastSuffix[1]))) {
      const [, stemTok, suffix] = pastSuffix;
      for (const base of generateTokenVocalizations(stemTok, corpus, ontology)) {
        if (base.pos !== 'V' || base.mood !== 'past' || base.number !== 'SG') continue;
        // Hamza folding must not invent person forms (نامت is not نأمتُ).
        if (stripDiacritics(base.surface) !== stemTok) continue;
        const stemSurface = base.surface.replace(/[\u064B-\u0650\u0652]+$/, '');
        const forms: Array<{ surf: string; gender: Gender; number: GrammaticalNumber; person?: 1 | 2 | 3 }> =
          suffix === 'وا'
            ? [{ surf: `${stemSurface}ُوا`, gender: 'M', number: 'PL' }]
            : suffix === 'تا'
              ? [{ surf: `${stemSurface}َتَا`, gender: 'F', number: 'DU' }]
              : suffix === 'ا'
                ? [{ surf: `${stemSurface}َا`, gender: 'M', number: 'DU' }]
                : [
                    { surf: `${stemSurface}ْتُ`, gender: 'M', number: 'SG', person: 1 as const },
                    { surf: `${stemSurface}ْتَ`, gender: 'M', number: 'SG', person: 2 as const },
                    { surf: `${stemSurface}ْتِ`, gender: 'F', number: 'SG', person: 2 as const },
                  ];
        for (const f of forms) {
          if (suffix === 'وا' && base.gender !== 'M') continue;
          // Hollow stem shortens before person suffixes (نِمْتُ, not *نَامْتُ).
          if (suffix === 'ت' && (['و','ي'].includes(base.root.split('-')[1] ?? '') || /^.َا.$/.test(stemSurface.replace(/[\u064B-\u0652]/g, '')))) continue;
          pushCand({
            surface: f.surf,
            pos: 'V',
            case: 'None',
            gender: f.gender,
            number: f.number,
            definite: false,
            root: base.root,
            pattern: base.pattern,
            morphCost: Number((base.morphCost + 0.03).toFixed(2)),
            mood: 'past',
            verbForm: base.verbForm,
            ...(f.person ? { person: f.person } : {}),
          });
        }
      }
    }
  }

  // Masdar pattern فَعَلَان (طيران، دوران، غليان): C1C2C3 + ان with attested root.
  const faalanMatch = rawSkeleton.match(/^(ال)?(.)(.)(.)ان$/);
  if (faalanMatch) {
    const [, al, c1, c2, c3] = faalanMatch;
    const rootKey = `${c1}-${c2}-${c3}`;
    if (corpus.roots.some((r) => r.root === rootKey)) {
      const bareStem = `${c1}َ${c2}َ${c3}َان`;
      const stem = al ? applyDefiniteArticle(bareStem) : bareStem;
      const forms: Array<{ v: string; c: GrammaticalCase }> = al
        ? [
            { v: 'ُ', c: 'Nom' },
            { v: 'َ', c: 'Acc' },
            { v: 'ِ', c: 'Gen' },
          ]
        : [
            { v: 'ٌ', c: 'Nom' },
            { v: 'ًا', c: 'Acc' },
            { v: 'ٍ', c: 'Gen' },
          ];
      for (const f of forms) {
        pushCand({
          surface: `${stem}${f.v}`,
          pos: 'N',
          case: f.c,
          gender: 'M',
          number: 'SG',
          definite: Boolean(al),
          root: rootKey,
          pattern: 'فَعَلَان',
          morphCost: 0.05,
        });
        // Construct-state (idafa head) form without tanwin: طيران الطائرة.
        if (!al) {
          const constructVowel = f.c === 'Nom' ? 'ُ' : f.c === 'Acc' ? 'َ' : 'ِ';
          pushCand({
            surface: `${stem}${constructVowel}`,
            pos: 'N',
            case: f.c,
            gender: 'M',
            number: 'SG',
            definite: false,
            root: rootKey,
            pattern: 'فَعَلَان',
            morphCost: 0.1,
            isConstructBare: true,
          });
        }
      }
    }
  }

  // Masdar فُعُولَة (حُكُومَة، سُهُولَة، صُعُوبَة) vs فَعُول+ة
  // (حَكُومَة): skeleton-ambiguous, equal cost; attestation decides,
  // otherwise honest tie instead of silent wrong stem.
  {
    const m = rawSkeleton.match(/^(ال)?(.)(.)و(.)ة$/);
    if (m) {
      const [, al, c1, c2, c3] = m;
      const rootKey = `${c1}-${c2}-${c3}`;
      if (corpus.roots.some((r) => r.root === rootKey)) {
        const stem = `${al ? 'الْ' : ''}${c1}ُ${c2}ُو${c3}َة`;
        const forms: Array<{ v: string; c: GrammaticalCase; cons?: boolean }> = al
          ? [{ v: 'ُ', c: 'Nom' }, { v: 'َ', c: 'Acc' }, { v: 'ِ', c: 'Gen' }]
          : [
              { v: 'ٌ', c: 'Nom' }, { v: 'ً', c: 'Acc' }, { v: 'ٍ', c: 'Gen' },
              { v: 'ُ', c: 'Nom', cons: true }, { v: 'َ', c: 'Acc', cons: true },
              { v: 'ِ', c: 'Gen', cons: true },
            ];
        for (const f of forms) pushCand({
          surface: `${stem}${f.v}`, pos: 'N', case: f.c, gender: 'F',
          number: 'SG', definite: Boolean(al), root: rootKey,
          pattern: 'فُعُولَة', morphCost: f.cons ? 0.05 : 0,
          ...(f.cons ? { isConstructBare: true } : {}),
        });
      }
    }
  }

  // Sound feminine plural: شركة -> شركات, حكومة -> حكومات, سيارة -> سيارات.
  // Accusative of the sound feminine plural is kasra, not fatha.
  const femPluralMatch = rawSkeleton.match(/^(ال)?(.{3,}?)ات$/);
  if (femPluralMatch) {
    const [, al, stem] = femPluralMatch;
    for (const base of generateTokenVocalizations(`${al ?? ''}${stem}ة`, corpus, ontology)) {
      if (base.pos !== 'N' || base.case !== 'Nom' || base.gender !== 'F' || base.root === 'UNKNOWN_PROPER') continue;
      const stemSurface = base.surface
        .replace(/[\u064B-\u0650\u0652]+$/, '')
        .replace(/ة$/, '');
      const pluralStem = `${stemSurface.replace(/[\u064B-\u0650\u0652]+$/, '')}َات`;
      const forms: Array<{ v: string; c: GrammaticalCase }> = base.definite
        ? [
            { v: 'ُ', c: 'Nom' },
            { v: 'ِ', c: 'Acc' },
            { v: 'ِ', c: 'Gen' },
          ]
        : [
            { v: 'ٌ', c: 'Nom' },
            { v: 'ٍ', c: 'Acc' },
            { v: 'ٍ', c: 'Gen' },
          ];
      for (const f of forms) {
        pushCand({
          surface: `${pluralStem}${f.v}`,
          pos: 'N',
          case: f.c,
          gender: 'F',
          number: 'PL',
          definite: base.definite,
          root: base.root,
          pattern: 'SOUND_FEM_PLURAL',
          morphCost: base.morphCost,
          isHuman: base.isHuman,
        });
        // Construct-state (idafa head) form: شركات الطيران
        if (!base.definite) {
          const constructVowel = f.c === 'Nom' ? 'ُ' : 'ِ';
          pushCand({
            surface: `${pluralStem}${constructVowel}`,
            pos: 'N',
            case: f.c,
            gender: 'F',
            number: 'PL',
            definite: false,
            root: base.root,
            pattern: 'SOUND_FEM_PLURAL',
            morphCost: Number((base.morphCost + 0.05).toFixed(2)),
            isHuman: base.isHuman,
            isConstructBare: true,
          });
        }
      }
      break;
    }
  }

  // Productive broken plurals with definite article: أَفَاعِل
  // (الأجانب)، مَفَاعِل (الموانئ، المدارس)، فَعَائِل (الحقائب).
  // Shape-generated at marked cost; attested readings stay cheaper.
  {
    const bpForms: Array<{ v: string; c: GrammaticalCase }> = [
      { v: 'ُ', c: 'Nom' }, { v: 'َ', c: 'Acc' }, { v: 'ِ', c: 'Gen' },
    ];
    const afa3il = rawSkeleton.match(/^الا(.)ا(.)(.)$/);
    if (afa3il) {
      const [, c1, c3, c4] = afa3il;
      for (const f of bpForms) pushCand({
        surface: `الْأَ${c1}َا${c3}ِ${c4}${f.v}`, pos: 'N', case: f.c,
        gender: 'M', number: 'PL', definite: true, root: `${c1}-${c3}-${c4}`,
        pattern: 'أَفَاعِل', morphCost: 0.2, isBrokenPlural: true,
      });
    }
    const mafa3il = rawSkeleton.match(/^الم(.)ا(.)(.)$/);
    if (mafa3il) {
      const [, c1, c3, c4] = mafa3il;
      for (const f of bpForms) pushCand({
        surface: `الْمَ${c1}َا${c3}ِ${c4}${f.v}`, pos: 'N', case: f.c,
        gender: 'F', number: 'PL', definite: true, root: `${c1}-${c3}-${c4}`,
        pattern: 'مَفَاعِل', morphCost: 0.2, isBrokenPlural: true, isHuman: false,
      });
    }
    const fa3a2il = rawSkeleton.match(/^ال(.)(.)ا([ئؤ])(.)$/);
    if (fa3a2il) {
      const [, c1, c2, hamza, c3] = fa3a2il;
      for (const f of bpForms) pushCand({
        surface: `الْ${c1}َ${c2}َا${hamza}ِ${c3}${f.v}`, pos: 'N', case: f.c,
        gender: 'F', number: 'PL', definite: true, root: `${c1}-${c2}-${c3}`,
        pattern: 'فَعَائِل', morphCost: 0.2, isBrokenPlural: true, isHuman: false,
      });
    }
    // Bare broken plurals (مدارس، حقائب، مآدب): construct + tanwin forms.
    const bareMafa = rawSkeleton.match(/^م(.)ا(.)(.)$/) ?? clean.match(/^مآ(.)(.)$/);
    if (bareMafa && !rawSkeleton.startsWith('ال')) {
      const c1 = bareMafa.length===3 ? 'أ' : bareMafa[1];
      const c3 = bareMafa.length===3 ? bareMafa[1] : bareMafa[2];
      const c4 = bareMafa.length===3 ? bareMafa[2] : bareMafa[3];
      const stem = c1==='أ' ? `مَآ${c3}ِ${c4}` : `مَ${c1}َا${c3}ِ${c4}`;
      for (const f of [{v:'ُ',c:'Nom'},{v:'َ',c:'Acc'},{v:'ِ',c:'Gen'}] as const)
        pushCand({surface:`${stem}${f.v}`,pos:'N',case:f.c,gender:'F',number:'PL',definite:false,root:`${c1}-${c3}-${c4}`,pattern:'مَفَاعِل',morphCost:0.2,isBrokenPlural:true,isHuman:false,isConstructBare:true});
    }
    const bareFa = rawSkeleton.match(/^(.)(.)ا([ئؤ])(.)$/);
    if (bareFa && !rawSkeleton.startsWith('ال')) {
      const [,c1,c2,hamza,c3]=bareFa;
      for (const f of bpForms) pushCand({surface:`${c1}َ${c2}َا${hamza}ِ${c3}${f.v}`,pos:'N',case:f.c,gender:'F',number:'PL',definite:false,root:`${c1}-${c2}-${c3}`,pattern:'فَعَائِل',morphCost:0.2,isBrokenPlural:true,isHuman:false,isConstructBare:true});
    }
    // فَاعُول noun (قانون، حاسوب، صاروخ): SG, tanwin + construct forms.
    const fa3ul = rawSkeleton.match(/^(ال)?(.)ا(.)و(.)$/);
    if (fa3ul) {
      const [, al, c1, c2, c3] = fa3ul;
      const stem = `${al ? 'الْ' : ''}${c1}َا${c2}ُو${c3}`;
      const forms: Array<{ v: string; c: GrammaticalCase; cons?: boolean }> = al
        ? [{ v: 'ُ', c: 'Nom' }, { v: 'َ', c: 'Acc' }, { v: 'ِ', c: 'Gen' }]
        : [
            { v: 'ٌ', c: 'Nom' }, { v: 'ًا', c: 'Acc' }, { v: 'ٍ', c: 'Gen' },
            { v: 'ُ', c: 'Nom', cons: true }, { v: 'َ', c: 'Acc', cons: true },
            { v: 'ِ', c: 'Gen', cons: true },
          ];
      for (const f of forms) pushCand({
        surface: `${stem}${f.v}`, pos: 'N', case: f.c, gender: 'M',
        number: 'SG', definite: Boolean(al), root: `${c1}-${c2}-${c3}`,
        pattern: 'فَاعُول', morphCost: f.cons ? 0.1 : 0.05,
        ...(f.cons ? { isConstructBare: true } : {}),
      });
    }
  }

  // فَوَاعِل diptote broken plural (حوافز، قواعد): Gen/Acc marked with
  // fatha and no tanwin when indefinite; root-attested only.
  {
    const fawaail = rawSkeleton.match(/^(.)وا(.)(.)$/);
    if (fawaail) {
      const [, c1, c3, c4] = fawaail;
      const c2 = 'و';
      if (true) {
        const stem = `${c1}َ${c2}َا${c3}ِ${c4}`;
        for (const f of [
          { v: 'ُ', c: 'Nom' as GrammaticalCase },
          { v: 'َ', c: 'Acc' as GrammaticalCase },
          { v: 'َ', c: 'Gen' as GrammaticalCase },
        ]) {
          pushCand({
            surface: `${stem}${f.v}`, pos: 'N', case: f.c, gender: 'M',
            number: 'PL', definite: false, root: `${c1}-${c3}-${c4}`,
            pattern: 'فَوَاعِل', morphCost: 0.12, isBrokenPlural: true,
            isHuman: false,
          });
        }
      }
    }
  }


  // كأنّ (Inna sister): hamza spelling distinguishes it from كانَ;
  // skeleton folding would merge them, so key on the written hamza.
  if (/^ك[أإ]ن/.test(stripDiacritics(clean))) {
    pushCand({ surface: 'كَأَنَّ', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'KAANNA', pattern: 'INNA_OP', operatorFamily: 'INNA', morphCost: 0 });
  }

  // اِسْم construct head (اسم الطالب): hamzat al-wasl noun, FST gives
  // only tanwin forms; idafa needs bare case forms.
  if (stripDiacritics(clean) === 'اسم') {
    for (const f of [{ v: 'ُ', c: 'Nom' }, { v: 'َ', c: 'Acc' }, { v: 'ِ', c: 'Gen' }] as const)
      pushCand({ surface: `اِسْم${f.v}`, pos: 'N', case: f.c, gender: 'M', number: 'SG', definite: false, root: 'س-م-و', pattern: 'فِعْل', morphCost: 0.02, isConstructBare: true });
  }

  // Imperative (الأمر): اُكْتُبْ / اِجْلِسْ / اِفْتَحْ, fem اُكْتُبِي,
  // plural اُكْتُبُوا; Form VIII اِجْتَهِدْ, Form X اِسْتَخْرِجْ.
  // Stem vowel from the root's jussive_vowel when lexically known;
  // otherwise all three stem vowels at marked cost (honest tie,
  // verifier decides) rather than a guessed single reading.
  {
    const imp = stripDiacritics(clean).match(/^[اإ](.)(.)(.)(ي|وا)?$/) ;
    if (imp && !rawSkeleton.startsWith('ال')) {
      const [, c1, c2, c3, suffix] = imp;
      const rootKey = `${c1}-${c2}-${c3}`;
      const rootEntry = corpus.roots.find((r) => r.root === rootKey);
      if (rootEntry) {
        const vowels: Array<{ wasl: string; stem: string; cost: number }> =
          rootEntry.jussive_vowel === 'damma' ? [{ wasl: 'اُ', stem: 'ُ', cost: 0.04 }]
          : rootEntry.jussive_vowel === 'kasra' ? [{ wasl: 'اِ', stem: 'ِ', cost: 0.04 }]
          : rootEntry.jussive_vowel === 'fatha' ? [{ wasl: 'اِ', stem: 'َ', cost: 0.04 }]
          : [
              { wasl: 'اُ', stem: 'ُ', cost: 0.1 },
              { wasl: 'اِ', stem: 'ِ', cost: 0.1 },
              { wasl: 'اِ', stem: 'َ', cost: 0.1 },
            ];
        for (const v of vowels) {
          const base = `${v.wasl}${c1}ْ${c2}${v.stem}${c3}`;
          pushCand({
            surface: suffix === 'ي' ? `${base}ِي` : suffix === 'وا' ? `${base}ُوا` : `${base}ْ`,
            pos: 'V', case: 'None', gender: suffix === 'ي' ? 'F' : 'M',
            number: suffix === 'وا' ? 'PL' : 'SG', definite: false,
            root: rootKey, pattern: 'IMPERATIVE', morphCost: v.cost,
            mood: 'imperative', verbForm: 'I',
          });
        }
      }
    }
    const imp8 = stripDiacritics(clean).match(/^[اإ](.)ت(.)(.)$/);
    if (imp8) {
      const [, c1, c2, c3] = imp8;
      const rootKey = `${c1}-${c2}-${c3}`;
      if (corpus.roots.some((r) => r.root === rootKey))
        pushCand({ surface: `اِ${c1}ْتَ${c2}ِ${c3}ْ`, pos: 'V', case: 'None', gender: 'M', number: 'SG', definite: false, root: rootKey, pattern: 'IMPERATIVE', morphCost: 0.08, mood: 'imperative', verbForm: 'VIII' });
    }
    const imp10 = stripDiacritics(clean).match(/^[اإ]ست(.)(.)(.)$/);
    if (imp10) {
      const [, c1, c2, c3] = imp10;
      const rootKey = `${c1}-${c2}-${c3}`;
      if (corpus.roots.some((r) => r.root === rootKey))
        pushCand({ surface: `اِسْتَ${c1}ْ${c2}ِ${c3}ْ`, pos: 'V', case: 'None', gender: 'M', number: 'SG', definite: false, root: rootKey, pattern: 'IMPERATIVE', morphCost: 0.04, mood: 'imperative', verbForm: 'X' });
    }
  }

  // Passive past feminine (كُتِبَتِ الرسالةُ) + derived active fem:
  // stem passive/active 3ms + تْ. Active كَتَبَتْ already derives;
  // passive fem was missing, forcing a wrong active DIS.
  {
    const m = stripDiacritics(clean).match(/^(.{3,})ت$/);
    if (m && !rawSkeleton.startsWith('ال')) {
      for (const base of generateTokenVocalizations(m[1], corpus, ontology)) {
        if (base.pos !== 'V' || base.mood !== 'past' || base.number !== 'SG' || base.gender !== 'M') continue;
        if (stripDiacritics(base.surface) !== m[1]) continue;
        const stemSurface = base.surface.replace(/[\u064B-\u0650\u0652]+$/, '');
        pushCand({
          surface: `${stemSurface}َتْ`, pos: 'V', case: 'None', gender: 'F',
          number: 'SG', definite: false, root: base.root, pattern: base.pattern,
          morphCost: Number((base.morphCost + 0.03).toFixed(2)), mood: 'past',
          verbForm: base.verbForm, ...(base.isPassive ? { isPassive: true } : {}),
        });
        // 1/2-person past on hamza/weak-final stems (قرأتُ، رأيتُ):
        // skeleton folding (أ->ا) hid these from the suffix block.
        // Hollow verbs shorten before person suffixes (نامَ -> نِمْتُ,
        // not *نَامْتُ; skeleton differs), so no person form here.
        if (!base.isPassive && !['و','ي'].includes(base.root.split('-')[1] ?? '')) {
          for (const f of [
            { surf: `${stemSurface}ْتُ`, gender: 'M' as Gender, person: 1 as const },
            { surf: `${stemSurface}ْتَ`, gender: 'M' as Gender, person: 2 as const },
            { surf: `${stemSurface}ْتِ`, gender: 'F' as Gender, person: 2 as const },
          ]) pushCand({
            surface: f.surf, pos: 'V', case: 'None', gender: f.gender,
            number: 'SG', definite: false, root: base.root, pattern: base.pattern,
            morphCost: Number((base.morphCost + 0.03).toFixed(2)), mood: 'past',
            verbForm: base.verbForm, person: f.person,
          });
        }
      }
    }
  }

  // Verb + نِي object enclitic (أعجبني، ساعدني، يساعدني): the FST
  // enclitic table has possessive ي only, so ني was read as nisba.
  {
    const m = stripDiacritics(clean).match(/^(.{3,})ني$/);
    if (m) {
      for (const base of generateTokenVocalizations(m[1], corpus, ontology)) {
        if (base.pos !== 'V' || base.number !== 'SG') continue;
        if (base.mood !== 'past' && base.mood !== 'indicative') continue;
        pushCand({
          ...base, surface: `${base.surface}نِي`, definite: true,
          morphCost: Number((base.morphCost + 0.05).toFixed(2)),
        });
      }
    }
  }

  // Present 1sg (أكتبُ، أُحِبُّ): أ + imperfect stem, from يـ form.
  // Skeleton collides with Form IV past أَكْتَبَ; both readings kept.
  if (/^[أا]/.test(stripDiacritics(clean)) && rawSkeleton.length >= 3 && !rawSkeleton.startsWith('ال')) {
    const yaToken = `ي${stripDiacritics(clean).slice(1)}`;
    for (const base of generateTokenVocalizations(yaToken, corpus, ontology)) {
      if (base.pos !== 'V' || base.mood !== 'indicative' || base.number !== 'SG') continue;
      pushCand({
        ...base, surface: `أ${base.surface.slice(1)}`,
        morphCost: Number((base.morphCost + 0.04).toFixed(2)),
      });
    }
  }



  // Doubled-root past person (مررتُ، رددتَ): فكّ الإدغام before تُ/تَ/تِ.
  {
    const m = stripDiacritics(clean).match(/^(.)(.)\2ت$/);
    if (m) {
      const [, c1, c2] = m;
      const rootKey = `${c1}-${c2}-${c2}`;
      if (corpus.roots.some((r) => r.root === rootKey) || [...seenSurface.values()].some((c) => c.root === rootKey)) {
        for (const f of [
          { surf: `${c1}َ${c2}َ${c2}ْتُ`, gender: 'M' as Gender, person: 1 as const },
          { surf: `${c1}َ${c2}َ${c2}ْتَ`, gender: 'M' as Gender, person: 2 as const },
          { surf: `${c1}َ${c2}َ${c2}ْتِ`, gender: 'F' as Gender, person: 2 as const },
        ]) pushCand({
          surface: f.surf, pos: 'V', case: 'None', gender: f.gender, number: 'SG',
          definite: false, root: rootKey, pattern: 'فَعَلَ', morphCost: 0.03, mood: 'past', verbForm: 'I', person: f.person,
        });
      }
    }
  }

  // Weak-final past person (رأيتُ، دعيتُ، رميتَ): ى/ي-final stem + تُ/تَ/تِ.
  {
    const m = stripDiacritics(clean).match(/^(.{2,}[يى])ت$/);
    if (m) {
      const stemTok = `${m[1].slice(0, -1)}ى`;
      for (const base of generateTokenVocalizations(stemTok, corpus, ontology)) {
        if (base.pos !== 'V' || base.mood !== 'past' || base.number !== 'SG') continue;
        const stemSurface = base.surface.replace(/[\u064B-\u0650\u0652]+$/, '').replace(/ى$/, 'يْ');
        for (const f of [
          { surf: `${stemSurface}تُ`, gender: 'M' as Gender, person: 1 as const },
          { surf: `${stemSurface}تَ`, gender: 'M' as Gender, person: 2 as const },
          { surf: `${stemSurface}تِ`, gender: 'F' as Gender, person: 2 as const },
        ]) pushCand({
          surface: f.surf, pos: 'V', case: 'None', gender: f.gender, number: 'SG',
          definite: false, root: base.root, pattern: base.pattern,
          morphCost: Number((base.morphCost + 0.03).toFixed(2)), mood: 'past', verbForm: base.verbForm, person: f.person,
        });
      }
    }
  }

  // Verb + object enclitic on person-marked stems (أعطيتُهُ، رأيتُها):
  // FST enclitic attaches to 3sg stems; 1/2-person + pronoun was missing.
  {
    const m = stripDiacritics(clean).match(/^(.{4,})(ها|هم|هن|نا|ه|ك)$/);
    if (m && !rawSkeleton.startsWith('ال')) {
      const encSurf = m[2] === 'ها' ? 'هَا' : m[2] === 'هم' ? 'هُمْ' : m[2] === 'هن' ? 'هُنَّ' : m[2] === 'نا' ? 'نَا' : m[2] === 'ك' ? 'كَ' : 'هُ';
      for (const base of generateTokenVocalizations(m[1], corpus, ontology)) {
        if (base.pos !== 'V' || base.number !== 'SG') continue;
        if (base.mood !== 'past' && base.mood !== 'indicative') continue;
        // Only person-marked (تُ/تَ/تِ-final) or ني stems need this;
        // plain 3sg+enclitic already derives in the FST.
        if (!/ت[َُِ]$/.test(base.surface)) continue;
        pushCand({ ...base, surface: `${base.surface}${encSurf}`, definite: true, morphCost: Number((base.morphCost + 0.05).toFixed(2)) });
      }
      // Weak-final past + enclitic (اشتراه، دعاه، رماها): ى-final stem
      // surfaces with ا before the pronoun; FST enclitic misses it.
      if (m[1].endsWith('ا')) {
        for (const base of generateTokenVocalizations(`${m[1].slice(0,-1)}ى`, corpus, ontology)) {
          if (base.pos !== 'V' || base.number !== 'SG' || base.mood !== 'past') continue;
          if (!base.surface.endsWith('ى')) continue;
          pushCand({ ...base, surface: `${base.surface.slice(0,-1)}ا${encSurf}`, definite: true, morphCost: Number((base.morphCost + 0.05).toFixed(2)) });
        }
      }
    }
  }

  // Doubled-final noun (الجوّ، الحقّ، الحدّ): root C1-C2-C2, written
  // with one final letter; FST surface الْجوُ lacks the shadda stem.
  {
    const m = rawSkeleton.match(/^(ال)?(.)(.)$/);
    if (m) {
      const [, al, c1, c2] = m;
      const rootKey = `${c1}-${c2}-${c2}`;
      if (corpus.roots.some((r) => r.root === rootKey) || [...seenSurface.values()].some((c) => c.root === rootKey)) {
        const stem = `${al ? 'الْ' : ''}${c1}َ${c2}ّ`;
        const forms = al
          ? [{ v: 'ُ', c: 'Nom' }, { v: 'َ', c: 'Acc' }, { v: 'ِ', c: 'Gen' }] as const
          : [{ v: 'ٌ', c: 'Nom' }, { v: 'ًا', c: 'Acc' }, { v: 'ٍ', c: 'Gen' }] as const;
        for (const f of forms)
          pushCand({ surface: `${stem}${f.v}`, pos: 'N', case: f.c, gender: 'M', number: 'SG', definite: Boolean(al), root: rootKey, pattern: 'فَعْل', morphCost: 0.03 });
      }
    }
  }

  for (const val of seenSurface.values()) {
    candidates.push(val);
  }

  const hasMatchedDiptote = !hasAl && pnHits.some((pn) => Boolean(pn.diptote));
  if (hasMatchedDiptote) {
    for (const c of candidates) {
      if (c.pos === 'N' && c.pattern !== 'DIPTOTE') {
        c.morphCost = Number((c.morphCost + 0.15).toFixed(2));
      }
    }
  }

  // Within-token nominal disambiguation: if a consonant skeleton (e.g. الطلاب, المدرسة, الولد)
  // matches a vocalized attested nominal concept (ontology or corpus.proper_nouns), add a +0.15
  // markedness cost to competing unattested nominal readings (e.g. طِلَاب, الْمَدْرِسَة, الْوَلْد)
  // without skewing Verb vs Noun AMBIGUOUS_TIE candidates.
  const isAttestedNominal = (c: BeamTokenCandidate): boolean => {
    if (c.pos !== 'N') return false;
    if (isSurfaceVocalizedAttested(c.surface, index)) return true;
    const checkOntology = (surf: string): boolean => {
      const chain = getSubsumptionChain(surf, ontology);
      if (
        chain.length > 0 &&
        /[\u064E-\u0650\u0652]/.test(chain[0]) &&
        isVocalizedStemCompatible(surf, chain[0])
      ) {
        return true;
      }
      // Productive feminine derivation (ـة): e.g. الْمُعَلِّمَةُ -> مُعَلِّم ⊑ إِنْسَان
      const strippedCase = surf.replace(/[\u064B-\u0650\u0652]+$/, '');
      if (strippedCase.endsWith('ة') && stripDiacritics(strippedCase).length >= 4) {
        const mascBase = strippedCase.replace(/\u064E?ة$/, '');
        const mascChain = getSubsumptionChain(mascBase, ontology);
        if (
          mascChain.length > 0 &&
          /[\u064E-\u0650\u0652]/.test(mascChain[0]) &&
          isVocalizedStemCompatible(mascBase, mascChain[0])
        ) {
          return true;
        }
      }
      return false;
    };
    if (checkOntology(c.surface)) return true;
    // Also check ontology after peeling trailing possessive enclitic pronouns (كِتَابُهُ -> كِتَاب، مَدْرَسَتِهِ -> مَدْرَسَة)
    const strippedEnc = c.surface
      .replace(/(?:هُمْ|هِمْ|هُمَا|هِمَا|هُنَّ|هِنَّ|كُمْ|كُنَّ|هَا|نَا|هُ|هِ|كَ|كِ)$/, '')
      .replace(/[\u064B-\u0650\u0652]+$/, '');
    if (strippedEnc !== c.surface && stripDiacritics(strippedEnc).length >= 3) {
      if (checkOntology(strippedEnc)) return true;
      if (strippedEnc.endsWith('ت') && checkOntology(`${strippedEnc.slice(0, -1)}ة`)) return true;
    }
    return false;
  };
  const hasAttestedNominal = candidates.some(isAttestedNominal);
  if (hasAttestedNominal) {
    for (const c of candidates) {
      if (c.pos === 'N' && !isAttestedNominal(c)) {
        c.morphCost = Number((c.morphCost + 0.15).toFixed(2));
      }
    }
  }

  // Future proclitic سـ + present verb (سيفتتح = سَ + يفتتح): productive
  // clitic, only when the remainder is an attested indicative verb.
  if (/^س[يتنأ]/.test(rawSkeleton) && rawSkeleton.length >= 5) {
    const rest = stripDiacritics(clean).slice(1);
    for (const rc of generateTokenVocalizations(rest, corpus, ontology)) {
      if (rc.pos === 'V' && rc.mood === 'indicative') {
        pushCand({ ...rc, surface: `سَ${rc.surface}`, morphCost: rc.morphCost + 0.05 });
      }
    }
    for (const c of seenSurface.values()) {
      if (!candidates.includes(c)) candidates.push(c);
    }
  }

  // Attested verb stems as fallback candidates only when rules derive
  // no verb for this token (unguarded generation hurt curriculum
  // 35->30 DIS; soil must not compete with DNA).
  if (!hasAl && ![...seenSurface.values()].some((c) => c.pos === 'V')) {
    for (const stem of index.attestedVerbByBare.get(rawSkeleton) ?? []) {
      pushCand({
        surface: stem, pos: 'V', case: 'None', gender: 'M', number: 'SG',
        definite: false, root: 'ATTESTED_VERB', pattern: 'ATTESTED_VERB', morphCost: 0.35,
      });
    }
    for (const c of seenSurface.values()) if (!candidates.includes(c)) candidates.push(c);
  }

  // Proper-name fallback: a token with zero candidates is treated as an
  // unknown proper name at high cost (0.9) — growth material, grammar
  // still decides; known words never reach here.
  if (candidates.length === 0 && seenSurface.size === 0 && rawSkeleton.length >= 3 && !/[\u064B-\u0652]/.test(clean) && !/(ات|ون|ين)$/.test(rawSkeleton)) {
    for (const c of ['Nom','Acc','Gen'] as const) {
      pushCand({
        surface: clean, pos: 'N', case: c, gender: rawSkeleton.endsWith('ة') ? 'F' : 'M',
        number: 'SG', definite: true, root: 'UNKNOWN_PROPER', pattern: 'PROPER_NOUN',
        morphCost: 0.9, isHuman: true,
      });
    }
    for (const c of seenSurface.values()) if (!candidates.includes(c)) candidates.push(c);
  }

  // Sort by morphological markedness cost and cap per-token beam cleanly
  candidates.sort((a, b) => a.morphCost - b.morphCost || a.surface.localeCompare(b.surface));

  // Keep best candidates per (pos, case, gender, number, definite,
  // isConstructBare, mood) bucket. Retention is pattern-diverse: the
  // first pass keeps the cheapest candidate of every distinct pattern
  // in each bucket, because a plain cheapest-3-per-bucket cap drops
  // whole stem patterns (فِعْل حِرْص, فِعَال بِلَاد, خِبْرَات) behind
  // فَعَل/فَعْل/فُعْل homographs before the grammar ever sees them.
  // The second pass fills remaining slots under the old bucket cap.
  const MAX_TOKEN_CANDIDATES = 36;
  const bucketed: BeamTokenCandidate[] = [];
  const bucketCount = new Map<string, number>();
  const seenBucketPattern = new Set<string>();
  const bucketKeyOf = (c: BeamTokenCandidate) =>
    `${c.pos}|${c.case}|${c.gender}|${c.number}|${c.definite ? 1 : 0}|${c.isConstructBare ? 1 : 0}|${c.mood ?? ''}|${c.isPassive ? 'P' : ''}`;
  for (const c of candidates) {
    if (bucketed.length >= MAX_TOKEN_CANDIDATES) break;
    const bpKey = `${bucketKeyOf(c)}|${c.pattern}`;
    if (seenBucketPattern.has(bpKey)) continue;
    seenBucketPattern.add(bpKey);
    bucketed.push(c);
    bucketCount.set(bucketKeyOf(c), (bucketCount.get(bucketKeyOf(c)) ?? 0) + 1);
  }
  for (const c of candidates) {
    if (bucketed.length >= MAX_TOKEN_CANDIDATES) break;
    if (bucketed.includes(c)) continue;
    const cnt = bucketCount.get(bucketKeyOf(c)) ?? 0;
    if (cnt >= 3) continue;
    bucketCount.set(bucketKeyOf(c), cnt + 1);
    bucketed.push(c);
  }
  bucketed.sort((a, b) => a.morphCost - b.morphCost || a.surface.localeCompare(b.surface));

  if (tokenVocMemoCache.size >= TOKEN_VOC_MEMO_MAX) {
    const oldestKey = tokenVocMemoCache.keys().next().value;
    if (oldestKey !== undefined) tokenVocMemoCache.delete(oldestKey);
  }
  tokenVocMemoCache.set(clean, bucketed);
  return bucketed.map((c) => ({ ...c }));
}

/**
 * Fast incremental prefix filter applied DURING `buildCombos` so invalid Arabic
 * morphological transitions (e.g. construct head not followed by Genitive, preposition
 * not followed by Genitive, sentence-initial Gen/Acc noun, indefinite Mubtada + definite
 * Khabar, or mismatched relative pronoun) are pruned at depth < n before full enumeration.
 */
function canTakeCase(c: BeamTokenCandidate, target: GrammaticalCase): boolean {
  return c.case === target || c.pattern === 'MAQSUR';
}

function hasLicensorBeforeIdx(current: BeamTokenCandidate[], end: number): boolean {
  for (let i = 0; i < end; i++) {
    const t = current[i];
    if (t.pos === 'V' || (t.pos === 'OP' && (t.pattern === 'KANA_OP' || t.pattern === 'INNA_OP'))) return true;
  }
  return false;
}

function isPlausiblePrefix(current: BeamTokenCandidate[], totalLen: number): boolean {
  const idx = current.length - 1;
  const cur = current[idx];

  if (idx === 0) {
    // Headline PP fragments may start with a preposition (بعد استقالة...).
    // Clause-initial particles (هل، قد، سوف، إذا، ثم) are licensed; bare
    // conjunctions و/ف/أو/بل and relative pronouns are not.
    if (
      cur.pos === 'OP' &&
      cur.operatorFamily !== 'REL' &&
      ((cur.operatorFamily === 'CONJ' &&
          !['QUESTION', 'ALREADY', 'FUTURE', 'IF', 'WHERE', 'WHEN', 'WHILE', 'IF_COUNTERFACTUAL', 'WHENEVER', 'THEN', 'AND', 'AND_IN_WHAT', 'LAWLA', 'AFTER_WHAT', 'WHEN2', 'WHAT', 'WHEN_Q', 'WHERE_Q', 'HOW_Q', 'WHY_Q', 'HOW_MANY_Q', 'WHO_Q', 'WHAT_Q', 'AS_ALSO'].includes(
            cur.root
          )))
    ) {
      return false;
    }
    if (cur.pos === 'V' && (cur.mood === 'jussive' || cur.mood === 'subjunctive')) {
      return false;
    }
    if (cur.pos === 'N') {
      if (
        cur.pattern !== 'MAQSUR' &&
        cur.pattern !== 'ADVERB' &&
        !cur.hasPrepProclitic &&
        (cur.case === 'Gen' || cur.case === 'Acc')
      )
        return false;
      if (cur.isConstructBare && cur.definite) return false;
    }
  }

  if (idx === totalLen - 1) {
    if (cur.isConstructBare) return false;
    if (cur.pos === 'P' || cur.pos === 'NEG' || cur.pos === 'OP') return false;
  }

  if (idx > 0) {
    const prev = current[idx - 1];
    if (prev.pos === 'NEG') {
      // ما الحجازية / لا النافية للجنس govern nominals, not only verbs.
      const prevBareNeg = stripDiacritics(prev.surface);
      if (cur.pos === 'N' && (prevBareNeg === 'ما' || prevBareNeg === 'لا')) {
        // fall through to nominal checks below
      } else if (cur.pos !== 'V') return false;
      const prevBare = stripDiacritics(prev.surface);
      if (prevBare === 'لم' && cur.mood && cur.mood !== 'jussive') return false;
      if (prevBare === 'لن' && cur.mood && cur.mood !== 'subjunctive') return false;
      if (prevBare === 'ما' && cur.mood && cur.mood !== 'past') return false;
      if (prevBare === 'لا' && cur.mood === 'subjunctive') {
        return false; // لا الناهية governs jussive, لا النافية indicative
      }
    } else if (
      cur.pos === 'V' &&
      (cur.mood === 'jussive' || cur.mood === 'subjunctive') &&
      !(
        ((prev.pattern === 'AN_OP' || prev.root === 'PURPOSE' || prev.root === 'UNTIL') ||
        cur.pattern === 'PURPOSE_LAM') &&
        cur.mood === 'subjunctive'
      )
    ) {
      return false;
    }
    if (prev.pattern === 'AN_OP' && !(cur.pos === 'V' || cur.pos === 'NEG')) return false;
    // Purpose particle governs a subjunctive verb only (لكي ينجحَ).
    if (prev.root === 'PURPOSE' && !(cur.pos === 'V' && cur.mood === 'subjunctive')) return false;
    if (prev.root === 'MA_REL' && cur.pos !== 'V') return false;
    if (
      (cur.pattern === 'AN_OP' || cur.root === 'MA_REL') &&
      !(
        prev.pos === 'V' ||
        prev.pos === 'N' ||
        prev.pos === 'P' ||
        prev.pos === 'NEG' ||
        (prev.pos === 'OP' &&
          (prev.pattern === 'INNA_OP' || prev.pattern === 'KANA_OP' || prev.operatorFamily === 'CONJ'))
      )
    )
      return false;

    if (
      prev.pos === 'P' &&
      prev.root !== 'FROM_WHAT' &&
      prev.root !== 'IN_WHAT' &&
      prev.root !== 'AND_IN_WHAT' &&
      !(
        (prev.root === 'UNTIL' && cur.pos === 'V' && cur.mood === 'subjunctive') ||
        (prev.root === 'ADDITION' && cur.pos === 'P') ||
        (cur.pos === 'N' && canTakeCase(cur, 'Gen')) ||
        (cur.pos === 'OP' &&
          (cur.operatorFamily === 'DEM' ||
            cur.operatorFamily === 'REL' ||
            cur.pattern === 'AN_OP' ||
            cur.root === 'MA_REL' ||
            cur.root === 'MA_MASDARIYYA' ||
            // رغم/مع أنَّ concessive adjunct: أنّ clause is the
            // preposition's complement (رغمَ أنّ الطالبَ...).
            ((prev.root === 'DESPITE' || prev.root === 'WITH') && cur.pattern === 'INNA_OP')))
      )
    ) {
      return false;
    }
    if (prev.isConstructBare && !(cur.pos === 'N' && canTakeCase(cur, 'Gen'))) {
      // لا النافية للجنس: لا كتابَ على المكتبِ — Acc noun is مبني, not مضاف.
      const beforePrev = current[idx - 2];
      const laJins = beforePrev?.pos === 'NEG' && ['لا', 'ما'].includes(stripDiacritics(beforePrev.surface));
      // من أجل أنْ: أجلِ is مضاف to the masdar muawwal (أنْ + subjunctive).
      const ajlAn = stripDiacritics(prev.surface).replace(/[أإآ]/g,'ا') === 'اجل' && cur.pattern === 'AN_OP';
      if (!laJins && !ajlAn) return false;
    }

    if (prev.pos === 'OP') {
      if (
        prev.pattern === 'KANA_OP' &&
        !(
          (cur.pos === 'N' && canTakeCase(cur, 'Nom')) ||
          cur.pos === 'P' ||
          (cur.pos === 'OP' && (cur.operatorFamily === 'DEM' || cur.operatorFamily === 'REL'))
        )
      ) {
        return false;
      }
      if (
        prev.pattern === 'INNA_OP' &&
        !(
          (cur.pos === 'N' && canTakeCase(cur, 'Acc')) ||
          cur.pos === 'P' ||
          (cur.pos === 'OP' && (cur.operatorFamily === 'DEM' || cur.operatorFamily === 'REL'))
        )
      ) {
        return false;
      }
      if (
        prev.operatorFamily === 'REL' &&
        !(
          cur.pos === 'V' ||
          cur.pos === 'P' ||
          cur.pos === 'N' ||
          cur.pos === 'NEG' ||
          (cur.pos === 'OP' && cur.pattern === 'KANA_OP')
        )
      )
        return false;
      if (prev.operatorFamily === 'DEM' && !(cur.pos === 'N' || cur.pos === 'P')) return false;
    }

    if (cur.pos === 'OP' && cur.operatorFamily === 'REL') {
      // Antecedent NP (definite, non-construct), or free relative as
      // verbal argument (جاء/رأيت الذي...), genitive after a
      // preposition (من الذي...), or إنّ/كان subject (إنّ الذي...).
      const antecedent = prev.pos === 'N' && !prev.isConstructBare && prev.definite;
      const argument =
        prev.pos === 'V' ||
        prev.pos === 'P' ||
        (prev.pos === 'OP' &&
          (prev.pattern === 'INNA_OP' || prev.pattern === 'KANA_OP' || prev.operatorFamily === 'CONJ'));
      if (!antecedent && !argument) return false;
    }

    if (
      prev.pos === 'V' &&
      cur.pos === 'N' &&
      cur.pattern !== 'MAQSUR' &&
      !cur.hasPrepProclitic &&
      cur.case === 'Gen'
    ) {
      return false;
    }

    // Adjacent same-case nouns with no construct/conjunction between
    // them are na't, badal, or nominal predicate: all require gender/
    // number agreement, except non-human plural + F SG adjective and
    // place-topic headlines (سوريا تعديلٌ..., ماكاو أولُ...), where the
    // first NP is a dateline/topic and agreement does not apply.
    // Without this, gender-mismatched homograph permutations crowd the
    // correct prefix out of the beam frontier.
    if (
      prev.pos === 'N' &&
      cur.pos === 'N' &&
      !cur.hasPrepProclitic &&
      !prev.isConstructBare &&
      !cur.isConstructBare &&
      prev.case !== 'None' &&
      prev.case === cur.case &&
      !/^[وف]َ/.test(cur.surface) &&
      // A preceding verb/operator licenses same-case argument sequences
      // that do not agree (ditransitive double Accusative objects).
      !hasLicensorBeforeIdx(current, idx - 1)
    ) {
      const agree = prev.gender === cur.gender && prev.number === cur.number;
      const nonHumanPlural =
        prev.number === 'PL' && prev.isHuman !== true && cur.gender === 'F' && cur.number === 'SG';
      const placeTopic =
        prev.pattern === 'DIPTOTE' ||
        prev.pattern === 'LOCATION_NOUN' ||
        prev.pattern === 'PROPER_NOUN';
      if (!agree && !nonHumanPlural && !placeTopic) return false;
    }

    // Nominal clause prefix without preceding verb or Kāna/Inna operator:
    // prevent indefinite non-construct Mubtada + definite Khabar and unlicensed Acc/Gen
    if (
      prev.pos === 'N' &&
      canTakeCase(prev, 'Nom') &&
      !prev.isConstructBare &&
      cur.pos === 'N' &&
      !cur.hasPrepProclitic
    ) {
      const hasLicensorBefore = hasLicensorBeforeIdx(current, idx - 1);
      if (!hasLicensorBefore) {
        // Headline/list fragment: tanwīn Accusative role noun after a Nom
        // NP (السيد محمد وزيرا للصحة) is licensed without a verb.
        const headlineRoleAcc = cur.case === 'Acc' && /ًا$/.test(cur.surface);
        if (!canTakeCase(cur, 'Nom') && !headlineRoleAcc) return false;
        if (!prev.definite && cur.definite && !headlineRoleAcc) return false;
      }
    }
  }

  return true;
}

/**
 * Fast slot-grammar compatibility filter applied BEFORE calling `verifySentence`
 * so the Tropical Ambiguity Beam avoids impossible POS/case combinations and runs in < 5ms.
 */
function isPlausibleSlotCombo(combo: BeamTokenCandidate[]): boolean {
  const n = combo.length;
  // Relative/complement constructions have clause-internal structure
  // the slot shapes below do not model; the verifier decides.
  if (
    combo.some(
      (c) =>
        c.operatorFamily === 'REL' ||
        c.pattern === 'AN_OP' ||
        c.root === 'MA_REL' ||
        c.root === 'MA_MASDARIYYA' ||
        c.root === 'VOCATIVE' ||
        c.pattern === 'INTERROG' ||
        c.mood === 'imperative' ||
        ['WHO_Q','WHAT_Q','WHAT','WHEN_Q','WHERE_Q','HOW_Q','WHY_Q','HOW_MANY_Q'].includes(c.root) ||
        c.root === 'AYYUHA' ||
        c.root === 'LAWLA' ||
        c.root === 'BECAUSE' ||
        c.root === 'DESPITE' ||
        c.root === 'AS_ALSO' ||
        c.root === 'ADDITION' ||
        c.pattern === 'ADVERB' ||
        c.root === 'AFTER_WHAT' ||
        c.root === 'WHEN2' ||
        c.pattern === 'LAWLA_LAM' ||
        c.pattern === 'PURPOSE_LAM'
    )
  )
    return true;
  // Fronted adjunct phrases (من جانب آخر، في إطار NP، على الرغم من
  // NP، بسبب NP) and adverb insertion (لم يعلن الوزير بعد عن...):
  // slot shapes do not model them; the verifier decides.
  if (
    (combo[0].pos === 'P' &&
      ['ج-ن-ب', 'أ-ط-ر', 'ر-غ-م', 'ص-ع-د', 'ج-ه-ه'].includes(combo[1]?.root ?? '')) ||
    (combo[0].hasPrepProclitic && combo[0].root === 'س-ب-ب') ||
    combo.some((c, i) => c.root === 'AFTER' && combo[i + 1]?.pos === 'P')
  )
    return true;
  if (n === 2) {
    const [a, b] = combo;
    // Verbal intransitive: V + N(Nom)
    if (a.pos === 'V' && b.pos === 'N' && canTakeCase(b, 'Nom')) return true;
    // Ditransitive clitic / pro-drop transitive: V(enclitic) + N(Acc);
    // person-marked verb carries its subject (كَتَبْتُ الدَّرْسَ).
    if (a.pos === 'V' && (a.definite || a.person === 1 || a.person === 2) && b.pos === 'N' && canTakeCase(b, 'Acc')) return true;
    // ما/لا nominal negation fragment: NEG + N
    if (a.pos === 'NEG' && b.pos === 'N') return true;
    // Topic-Comment SV intransitive: N(Nom) + V
    if (a.pos === 'N' && canTakeCase(a, 'Nom') && !a.isConstructBare && b.pos === 'V') return true;
    // Demonstrative nominal: DEM + N(Nom) (e.g. هَذَا كِتَابٌ)
    if (a.pos === 'OP' && a.operatorFamily === 'DEM' && b.pos === 'N' && canTakeCase(b, 'Nom') && !b.isConstructBare) {
      return true;
    }
    // Nominal IS_A or Naʿt: N(Nom) + N(Nom) (Classical Arabic forbids bare indefinite Mubtada + definite Khabar)
    if (a.pos === 'N' && b.pos === 'N') {
      if (
        canTakeCase(a, 'Nom') &&
        canTakeCase(b, 'Nom') &&
        !a.isConstructBare &&
        !b.isConstructBare &&
        (a.definite || !b.definite)
      ) {
        return true;
      }
      // Iḍāfah construct: bare indefinite construct N + N(Gen)
      if (!a.definite && a.isConstructBare && canTakeCase(b, 'Gen') && !b.isConstructBare) return true;
    }
    return false;
  }

  if (n === 3) {
    const [a, b, c] = combo;
    // Verbal VSO / VOS: V + N + N (one Nom, one Acc; or Maqsur whose Nom/Acc are identical)
    if (a.pos === 'V' && b.pos === 'N' && c.pos === 'N') {
      if (b.isConstructBare && canTakeCase(c, 'Gen') && !c.isConstructBare && (canTakeCase(b, 'Nom') || canTakeCase(b, 'Acc'))) return true;
      // Double-Accusative (ظننتُ الطالبَ مجتهدًا): verifier's ditransitive gate decides.
      if (canTakeCase(b, 'Acc') && canTakeCase(c, 'Acc') && !b.isConstructBare && !c.isConstructBare) return true;
      if (b.hasPrepProclitic && canTakeCase(b, 'Gen') && canTakeCase(c, 'Gen')) return true;
      // V + subject Nom + prep-proclitic PP (اِتَّصَلَ الطالبُ بالمعلمِ)
      if (canTakeCase(b, 'Nom') && !b.isConstructBare && c.hasPrepProclitic && canTakeCase(c, 'Gen')) return true;
      if (b.case === c.case && (b.case === 'Acc' || b.case === 'Nom') && b.definite === c.definite && !b.isConstructBare && !c.isConstructBare) return true;
      if (b.isConstructBare || c.isConstructBare) return false;
      const bCanNom = canTakeCase(b, 'Nom');
      const bCanAcc = canTakeCase(b, 'Acc');
      const cCanNom = canTakeCase(c, 'Nom');
      const cCanAcc = canTakeCase(c, 'Acc');
      return (bCanNom && cCanAcc) || (bCanAcc && cCanNom);
    }
    // Negated intransitive verbal: NEG + V + N(Nom)
    if (a.pos === 'NEG' && b.pos === 'V' && c.pos === 'N') {
      return canTakeCase(c, 'Nom') && !c.isConstructBare;
    }
    // Pro-drop verbal + PP: V + P + N(Gen) (e.g. ذَهَبَ إِلَى مَدْرَسَتِهِ)
    if (a.pos === 'V' && b.pos === 'P' && c.pos === 'N') {
      return canTakeCase(c, 'Gen') && !c.isConstructBare;
    }
    // Prepositional clause: N(Nom) + P + N(Gen)
    if (a.pos === 'N' && b.pos === 'P' && c.pos === 'N') {
      return canTakeCase(a, 'Nom') && !a.isConstructBare && canTakeCase(c, 'Gen') && !c.isConstructBare;
    }
    // PP fragment with idafa: P + N(Gen construct) + N(Gen) (بعد استقالة الحريري)
    if (a.pos === 'P' && b.pos === 'N' && c.pos === 'N') {
      return canTakeCase(b, 'Gen') && canTakeCase(c, 'Gen');
    }
    // Question particle + verbal clause: هل + V + N(Nom)
    if (a.pos === 'OP' && a.root === 'QUESTION' && b.pos === 'V' && c.pos === 'N') {
      return canTakeCase(c, 'Nom');
    }
    // Demonstrative nominal/PP clauses: DEM + DefN(Nom) + N(Nom) OR DEM + P + N(Gen)
    if (a.pos === 'OP' && a.operatorFamily === 'DEM') {
      if (b.pos === 'N' && b.definite && canTakeCase(b, 'Nom') && c.pos === 'N' && canTakeCase(c, 'Nom') && !c.isConstructBare) {
        return true;
      }
      if (b.pos === 'P' && c.pos === 'N' && canTakeCase(c, 'Gen') && !c.isConstructBare) {
        return true;
      }
    }
    // Kāna / Inna: OP + N + N
    if (a.pos === 'OP' && b.pos === 'N' && c.pos === 'N') {
      if (a.pattern === 'KANA_OP') {
        return canTakeCase(b, 'Nom') && canTakeCase(c, 'Acc') && !b.isConstructBare && !c.isConstructBare;
      }
      if (a.pattern === 'INNA_OP') {
        return canTakeCase(b, 'Acc') && canTakeCase(c, 'Nom') && !b.isConstructBare && !c.isConstructBare;
      }
    }
    // Dateline: place N(Nom) + ordinal construct N(Nom) + month N(Gen)
    if (
      a.pos === 'N' && canTakeCase(a, 'Nom') &&
      b.pos === 'N' && canTakeCase(b, 'Nom') && b.isConstructBare &&
      c.pos === 'N' && canTakeCase(c, 'Gen')
    ) {
      return true;
    }
    // 3-token Nominal with Iḍāfah or Naʿt subject: N + N + N(Nom)
    if (a.pos === 'N' && b.pos === 'N' && c.pos === 'N') {
      const idafahSubj = !a.definite && a.isConstructBare && canTakeCase(a, 'Nom') && canTakeCase(b, 'Gen') && canTakeCase(c, 'Nom');
      const natSubj = canTakeCase(a, 'Nom') && canTakeCase(b, 'Nom') && a.definite === b.definite && canTakeCase(c, 'Nom');
      const idafahAdj = !a.definite && a.isConstructBare && canTakeCase(a, 'Nom') && canTakeCase(b, 'Gen') && canTakeCase(c, 'Gen');
      return idafahSubj || natSubj || idafahAdj;
    }
    // Complex subject (idafa/na't/badal NP) + intransitive verb:
    // أبو محمدٍ قالَ، محمدُ المصريُّ قالَ، بنتُ محمدٍ قالتْ
    if (
      a.pos === 'N' && canTakeCase(a, 'Nom') &&
      b.pos === 'N' && (canTakeCase(b, 'Gen') || canTakeCase(b, 'Nom')) &&
      c.pos === 'V'
    ) {
      return true;
    }
    // Topic-Comment SVO: N(Nom) + V + N(Acc)
    if (a.pos === 'N' && canTakeCase(a, 'Nom') && !a.isConstructBare && b.pos === 'V' && c.pos === 'N' && canTakeCase(c, 'Acc') && !c.isConstructBare) {
      return true;
    }
    // V + object NP with na't (رأيتُ الطالبَ المجتهدَ) / subject NP na't
    if (a.pos === 'V' && b.pos === 'N' && c.pos === 'N' && b.case === c.case && (b.case === 'Acc' || b.case === 'Nom') && b.definite === c.definite) return true;
    // V + masdar construct object (أُحِبُّ قراءةَ الكتبِ)
    if (a.pos === 'V' && b.pos === 'N' && b.isConstructBare && canTakeCase(b, 'Acc') && c.pos === 'N' && canTakeCase(c, 'Gen')) return true;
    // V + proclitic PP + Gen na't (مررتُ بالطالبِ المجتهدِ)
    if (a.pos === 'V' && b.pos === 'N' && b.hasPrepProclitic && canTakeCase(b, 'Gen') && c.pos === 'N' && canTakeCase(c, 'Gen')) return true;
    // V + demonstrative object (قرأتُ هذا الكتابَ)
    if (a.pos === 'V' && b.pos === 'OP' && b.operatorFamily === 'DEM' && c.pos === 'N' && canTakeCase(c, 'Acc')) return true;
    // Demonstrative subject + indefinite predicate na't (هذا كتابٌ جديدٌ)
    if (a.pos === 'OP' && a.operatorFamily === 'DEM' && b.pos === 'N' && canTakeCase(b, 'Nom') && !b.definite && c.pos === 'N' && canTakeCase(c, 'Nom') && !c.definite) return true;
    // Idafa + Gen na't of mudaf ilayh (كتابُ الطالبةِ الجديدةِ)
    if (a.pos === 'N' && a.isConstructBare && canTakeCase(a, 'Nom') && b.pos === 'N' && canTakeCase(b, 'Gen') && c.pos === 'N' && canTakeCase(c, 'Gen')) return true;
    // Kana/inna + subject + verbal predicate (كَادَ الطالبُ ينجحُ، إنّ الطالبَ نجحَ)
    if (a.pos === 'OP' && a.pattern === 'KANA_OP' && b.pos === 'N' && canTakeCase(b, 'Nom') && c.pos === 'V') return true;
    if (a.pos === 'OP' && a.pattern === 'INNA_OP' && b.pos === 'N' && canTakeCase(b, 'Acc') && c.pos === 'V') return true;
    // ما/لا nominal negation: NEG + N + N/PP-shape
    if (a.pos === 'NEG' && b.pos === 'N' && c.pos === 'N') return true;
    if (a.pos === 'NEG' && b.pos === 'N' && c.pos === 'P') return false;
    return false;
  }

  if (n === 4) {
    const [a, b, c, d] = combo;
    // Negated verbal: NEG + V + N + N (VSO/VOS, or intransitive with NP_NAT / NP_IDAFAH subject)
    if (a.pos === 'NEG' && b.pos === 'V' && c.pos === 'N' && d.pos === 'N') {
      return (
        (canTakeCase(c, 'Nom') && canTakeCase(d, 'Acc')) ||
        (canTakeCase(c, 'Acc') && canTakeCase(d, 'Nom')) ||
        (canTakeCase(c, 'Nom') && canTakeCase(d, 'Nom') && c.definite === d.definite) ||
        (!c.definite && Boolean(c.isConstructBare) && canTakeCase(c, 'Nom') && canTakeCase(d, 'Gen'))
      );
    }
    // V + N(Nom) + P + N(Gen)
    if (a.pos === 'V' && b.pos === 'N' && c.pos === 'P' && d.pos === 'N') {
      return canTakeCase(b, 'Nom') && !b.isConstructBare && canTakeCase(d, 'Gen') && !d.isConstructBare;
    }
  }

  // General algebraic clause invariants for n >= 4 (VSO+PP, Ditransitive V+S+O1+O2, Kāna/Inna+PP, Relative clauses, Demonstratives, Topic-Verbal, nested NP)
  const hasVerb = combo.some((c) => c.pos === 'V');
  const hasInnaOrKana = combo[0].pos === 'OP' && (combo[0].pattern === 'KANA_OP' || combo[0].pattern === 'INNA_OP');
  const hasPrep = combo.some((c) => c.pos === 'P');
  const hasConstruct = combo.some((c) => Boolean(c.isConstructBare));

  // Any Acc noun requires a Verb or Kāna/Inna licensor, except a tanwīn
  // Accusative role noun in a headline/list fragment after a Nom NP
  // (السيد محمد وزيرا للصحة).
  const headlineRoleAcc = combo.some(
    (c, i) =>
      c.pos === 'N' &&
      c.case === 'Acc' &&
      /ًا$/.test(c.surface) &&
      combo.slice(0, i).some((p) => p.pos === 'N' && canTakeCase(p, 'Nom'))
  );
  if (
    !hasVerb &&
    !hasInnaOrKana &&
    !combo.some((c) => c.pos === 'NEG') &&
    !headlineRoleAcc &&
    combo.some((c) => c.pos === 'N' && c.case === 'Acc' && c.pattern !== 'MAQSUR')
  ) {
    return false;
  }
  // Any Gen noun requires a Preposition, Construct head, or attached preposition proclitic (بِـ/لِـ/كَـ)
  if (!hasPrep && !hasConstruct && combo.some((c) => c.pos === 'N' && c.case === 'Gen' && !c.hasPrepProclitic)) {
    return false;
  }
  // A verbal clause (starting with V or NEG+V) must contain either a Nom/Maqsur/DEM subject OR a PP (pro-drop V+PP)
  if (
    (combo[0].pos === 'V' || (combo[0].pos === 'NEG' && combo[1]?.pos === 'V')) &&
    !hasPrep &&
    // Person-marked / enclitic verb carries its subject: قرأتُ كتابَ
    // الطالبِ الجديدَ has no Nom NP and is complete.
    !combo.some((c) => c.pos === 'V' && (c.person === 1 || c.person === 2 || c.definite)) &&
    !combo.some((c) => (c.pos === 'N' && canTakeCase(c, 'Nom')) || (c.pos === 'OP' && c.operatorFamily === 'DEM'))
  ) {
    return false;
  }

  return true;
}

/**
 * TROPICAL AMBIGUITY BEAM FOR UNVOWELED / PARTIALLY VOWELED ARABIC:
 * 1. Looks up consonant skeletons in O(1) via `lexiconIndex.ts` + Bidirectional FST,
 *    keeping any user-supplied diacritics as hard constraints.
 * 2. Feeds candidate vocalized sentences into `verifySentence` (Tropical Semiring),
 *    pruning invalid readings with `+∞`.
 * 3. Returns:
 *    - `DISAMBIGUATED` when a unique lowest-cost vocalized parse `p*` wins,
 *    - `AMBIGUOUS_TIE` when >= 2 distinct vocalized parses tie at exact min finite cost
 *      (never guesses!),
 *    - `HALT` when 0 readings survive.
 */
export const beamLatencyStats = { cacheHits: 0, cacheMisses: 0 };

export function disambiguateUnvoweledSentence(
  input: string,
  corpus: LexiconCorpus,
  ontology: ArabicOntologyPack = DEFAULT_ARABIC_ONTOLOGY
): UnvoweledBeamResult {
  const t0 = performance.now();
  const normalized = input.trim().replace(/\s+/g, ' ');
  const wasUnvoweledOrPartial = isUnvoweledOrPartiallyVoweled(normalized);
  let rawTokens = normalized.split(/\s+/).map((t) => t.replace(/ـ/g, '')).filter((t) => /[\u0621-\u064A]/.test(t));

  if (rawTokens.length < 2) {
    return {
      status: 'HALT',
      haltCategory: 'UNSUPPORTED_CONSTRUCTION',
      originalInput: normalized,
      wasUnvoweledOrPartial,
      restoredVocalization: null,
      winnerVerification: null,
      tiedReadings: [],
      tokenCandidateCounts: rawTokens.map(() => 0),
      totalLatticeSize: 0,
      evaluatedReadings: 0,
      prunedAmbiguityCount: 0,
      latencyMs: Number(Math.max(0.01, performance.now() - t0).toFixed(2)),
      haltReason: 'Unvoweled beam requires at least 2 Arabic tokens.',
    };
  }

  // Ensure O(1) index is warm before timing beam search
  getOrBuildLexiconIndex(corpus);

  // Orthographic splits in news text: standalone و/ف + noun (و الجهاد)
  // and noun + standalone enclitic pronoun (اعمال ه) rejoin.
  rawTokens = rawTokens.reduce<string[]>((acc, tok, idx, arr) => {
    const bareTok = stripDiacritics(tok);
    if ((bareTok === 'و' || bareTok === 'ف') && idx < arr.length - 1) {
      acc.push(tok + arr[idx + 1]);
      arr[idx + 1] = '';
      return acc;
    }
    if (tok === '') return acc;
    if (['ه','ها','هم','هن','نا','ي'].includes(bareTok) && acc.length > 0 && idx > 0) {
      acc[acc.length - 1] += tok;
      return acc;
    }
    acc.push(tok);
    return acc;
  }, []);

  // Conjunction proclitic before a closed-class particle or سـ-future
  // verb (ولم يصدر..., وسيفتتح الفرع): split و/ف off; the leading
  // conjunction scopes over the clause in the phrase grammar.
  rawTokens = rawTokens.flatMap((tok) => {
    const bare = stripDiacritics(tok.replace(/[؟?!.,،؛:()«»"]/g, ''));
    const m = bare.match(/^([وف])(لم|لن|لا|قد|سوف|كان|كانت|اصبح|اصبحت|صار|صارت|ليس|ليست|هو|هي|هم|هن|نحن|انا)$/);
    if (m) return [m[1], m[2]];
    if (/^[وف]س[يتنأ]/.test(bare) && bare.length >= 6) {
      const rest = bare.slice(1);
      if (generateTokenVocalizations(rest, corpus, ontology).some((c) => c.pos === 'V')) {
        return [bare[0], rest];
      }
    }
    return [tok];
  });

  // Attached conjunction proclitic (واو/فاء العطف): "كتب الطالب الدرس وقرأ الكتاب"
  // Split وقرأ -> و + قرأ when the remainder is an attested verb and the whole
  // token is not itself a verb whose root begins with و/ف (وصل، وجد، فتح).
  rawTokens = rawTokens.flatMap((tok, idx) => {
    const bare = normalizeSkeleton(tok.replace(/[؟?!.,،؛:()«»"]/g, ''));
    if (idx < 2 || bare.length < 4 || !/^[وف]/.test(bare)) return [tok];
    // Preserve original orthography (hamza seats) in the remainder: قرأ, not قرا.
    const remainder = stripDiacritics(tok.replace(/[؟?!.,،؛:()«»"]/g, '')).slice(1);
    const remainderIsVerb = generateTokenVocalizations(remainder, corpus, ontology).some(
      (c) => c.pos === 'V'
    );
    if (!remainderIsVerb) return [tok];
    const wholeCands = generateTokenVocalizations(bare, corpus, ontology);
    const wholeIsInitialRootVerb = wholeCands.some(
      (c) => c.pos === 'V' && c.root?.startsWith(`${bare[0]}-`)
    );
    // A cheap whole-token nominal (nisba وزاريّ, common/proper noun) is
    // one word, not و + verb. Derived-pattern homographs (وشربٌ) do not
    // block the conjunction split.
    const wholeIsCheapNominal = wholeCands.some(
      (c) =>
        c.pos === 'N' &&
        c.morphCost <= 0.05 &&
        (c.pattern === 'NISBA' ||
          c.pattern === 'COMMON_NOUN' ||
          c.pattern === 'LOCATION_NOUN' ||
          c.pattern === 'PROPER_NOUN' ||
          c.pattern === 'DIPTOTE' ||
          c.pattern === 'فَاعِل' ||
          c.pattern === 'فَعِيل')
    );
    return wholeIsInitialRootVerb || wholeIsCheapNominal ? [tok] : [bare[0], remainder];
  });

  // Coordinated Clause Disambiguation (ثُمَّ / وَ) with optional shared pro-drop subject
  const conjIdx = rawTokens.findIndex((tok, idx) => {
    if (idx < 2 || idx >= rawTokens.length - 1) return false;
    const sk = normalizeSkeleton(tok.replace(/[؟?!.,،؛:()«»"]/g, ''));
    return sk === 'ثم' || sk === 'و' || sk === 'ف';
  });
  if (conjIdx !== -1) {
    const conjSk = normalizeSkeleton(rawTokens[conjIdx].replace(/[؟?!.,،؛:()«»"]/g, ''));
    const conjSurface = conjSk === 'ثم' ? 'ثُمَّ' : conjSk === 'ف' ? 'فَ' : 'وَ';
    const leftStr = rawTokens.slice(0, conjIdx).join(' ');
    const rightRaw = rawTokens.slice(conjIdx + 1);
    const leftRes = disambiguateUnvoweledSentence(leftStr, corpus, ontology);

    if (leftRes.status === 'DISAMBIGUATED' && leftRes.restoredVocalization && leftRes.winnerVerification?.winner) {

    const leftSubj = leftRes.winnerVerification.winner.subject;

    if (rightRaw.length === 1) {
      const rightCands = generateTokenVocalizations(rightRaw[0], corpus, ontology);
      if (rightCands.length === 0) {
        return {
          status: 'HALT',
          haltCategory: 'OOV_LEXICON',
          originalInput: normalized,
          wasUnvoweledOrPartial,
          restoredVocalization: null,
          winnerVerification: null,
          tiedReadings: [],
          tokenCandidateCounts: [...leftRes.tokenCandidateCounts, 1, 0],
          totalLatticeSize: leftRes.totalLatticeSize,
          evaluatedReadings: leftRes.evaluatedReadings,
          prunedAmbiguityCount: leftRes.prunedAmbiguityCount,
          latencyMs: Number(Math.max(0.01, performance.now() - t0).toFixed(2)),
          haltReason: `Unvoweled OOV halt: token "${rightRaw[0]}" matched 0 consonant-skeleton candidates in the indexed lexicon.`,
        };
      }
      const verbCands = rightCands
        .filter((c) => c.pos === 'V' && c.mood !== 'jussive' && c.mood !== 'subjunctive')
        .sort((a, b) => a.morphCost - b.morphCost);

      const coordSurvivors: TiedReading[] = [];
      const seenCoord = new Set<string>();
      for (const vc of verbCands) {
        const combined = `${leftRes.restoredVocalization} ${conjSurface} ${vc.surface}`;
        if (seenCoord.has(combined)) continue;
        seenCoord.add(combined);
        const ver = verifySentence(combined, corpus);
        if (ver.status === 'VERIFIED' && ver.winner) {
          coordSurvivors.push({
            vocalizedSentence: combined,
            totalCost: Number((ver.minCost + vc.morphCost).toFixed(3)),
            verification: ver,
          });
        }
      }

      const latencyMs = Number(Math.max(0.01, performance.now() - t0).toFixed(2));
      if (coordSurvivors.length === 0) {
        return {
          status: 'HALT',
          haltCategory: 'UNGRAMMATICAL',
          originalInput: normalized,
          wasUnvoweledOrPartial,
          restoredVocalization: null,
          winnerVerification: null,
          tiedReadings: [],
          tokenCandidateCounts: [...leftRes.tokenCandidateCounts, 1, rightCands.length],
          totalLatticeSize: leftRes.totalLatticeSize * Math.max(rightCands.length, 1),
          evaluatedReadings: leftRes.evaluatedReadings + verbCands.length,
          prunedAmbiguityCount: leftRes.prunedAmbiguityCount + verbCands.length,
          latencyMs,
          haltReason: `Coordinated clause HALT: verb "${rightRaw[0]}" failed subject-agreement verification with "${leftSubj.surface}".`,
          growthVocalization: `${leftRes.restoredVocalization} ${conjSurface} ${[...rightCands].sort((x, y) => x.morphCost - y.morphCost)[0]?.surface ?? rightRaw[0]}`,
          growthUnresolved: [rightRaw[0]],
        };
      }

      coordSurvivors.sort((a, b) => a.totalCost - b.totalCost);
      const minC = coordSurvivors[0].totalCost;
      const tied = coordSurvivors.filter((s) => Math.abs(s.totalCost - minC) < 0.001);
      if (tied.length > 1) {
        return {
          status: 'AMBIGUOUS_TIE',
          haltCategory: 'AMBIGUOUS_TIE',
          originalInput: normalized,
          wasUnvoweledOrPartial,
          restoredVocalization: null,
          winnerVerification: null,
          tiedReadings: tied,
          tokenCandidateCounts: [...leftRes.tokenCandidateCounts, 1, rightCands.length],
          totalLatticeSize: leftRes.totalLatticeSize * Math.max(rightCands.length, 1),
          evaluatedReadings: leftRes.evaluatedReadings + verbCands.length,
          prunedAmbiguityCount: leftRes.prunedAmbiguityCount,
          latencyMs,
          haltReason: `AMBIGUOUS_TIE: ${tied.length} coordinated readings tied at cost ${minC}.`,
        };
      }

      const best = tied[0];
      return {
        status: 'DISAMBIGUATED',
        originalInput: normalized,
        wasUnvoweledOrPartial,
        restoredVocalization: best.vocalizedSentence,
        winnerVerification: best.verification,
        tiedReadings: [best],
        tokenCandidateCounts: [...leftRes.tokenCandidateCounts, 1, rightCands.length],
        totalLatticeSize: leftRes.totalLatticeSize * Math.max(rightCands.length, 1),
        evaluatedReadings: leftRes.evaluatedReadings + verbCands.length,
        prunedAmbiguityCount: leftRes.prunedAmbiguityCount + Math.max(0, verbCands.length - 1),
        latencyMs,
        haltReason: null,
      };
    }

    // Multi-token right clause: check if pro-drop V + [leftSubj] + Obj/PP is preferred
    // when standalone V + N would force an inanimate noun to become the verb's subject (e.g. و كتب الدرس)
    const firstRightCands = generateTokenVocalizations(rightRaw[0], corpus, ontology);
    const rightStartsWithVerb = firstRightCands.some((c) => c.pos === 'V');

    const tryProDropRight = (): UnvoweledBeamResult | null => {
      if (!rightStartsWithVerb) return null;
      const proDropInput = [rightRaw[0], leftSubj.surface, ...rightRaw.slice(1)].join(' ');
      const proDropRes = disambiguateUnvoweledSentence(proDropInput, corpus, ontology);
      if (proDropRes.status === 'DISAMBIGUATED' && proDropRes.restoredVocalization) {
        const pdTokens = proDropRes.restoredVocalization.split(/\s+/);
        const rightRestored = [pdTokens[0], ...pdTokens.slice(2)].join(' ');
        const combined = `${leftRes.restoredVocalization} ${conjSurface} ${rightRestored}`;
        const ver = verifySentence(combined, corpus);
        if (ver.status === 'VERIFIED' && ver.winner) {
          return {
            status: 'DISAMBIGUATED',
            originalInput: normalized,
            wasUnvoweledOrPartial,
            restoredVocalization: combined,
            winnerVerification: ver,
            tiedReadings: [{ vocalizedSentence: combined, totalCost: ver.minCost, verification: ver }],
            tokenCandidateCounts: [
              ...leftRes.tokenCandidateCounts,
              1,
              ...proDropRes.tokenCandidateCounts.filter((_, i) => i !== 1),
            ],
            totalLatticeSize: leftRes.totalLatticeSize * proDropRes.totalLatticeSize,
            evaluatedReadings: leftRes.evaluatedReadings + proDropRes.evaluatedReadings,
            prunedAmbiguityCount: leftRes.prunedAmbiguityCount + proDropRes.prunedAmbiguityCount,
            latencyMs: Number(Math.max(0.01, performance.now() - t0).toFixed(2)),
            haltReason: null,
          };
        }
      }
      return null;
    };

    const rightRes = disambiguateUnvoweledSentence(rightRaw.join(' '), corpus, ontology);
    const rightSubj = rightRes.winnerVerification?.winner?.subject;
    const rightSubjIsHuman =
      rightSubj !== undefined &&
      (rightSubj.isHuman === true ||
        rightSubj.role === 'doer' ||
        rightSubj.role === 'proper_noun' ||
        rightSubj.pattern === 'فَاعِل' ||
        getSubsumptionChain(rightSubj.surface, ontology).includes('إِنْسَان'));
    const standaloneForcedInanimateSubj =
      rightRes.status === 'DISAMBIGUATED' &&
      (rightRes.winnerVerification?.winner?.order === 'VERBAL_INTRANS' ||
        rightRes.winnerVerification?.winner?.clauseType === 'PHRASE') &&
      !rightSubjIsHuman &&
      leftSubj.isHuman !== false;

    if (standaloneForcedInanimateSubj) {
      const pdWin = tryProDropRight();
      if (pdWin) return pdWin;
    }

    if (rightRes.status === 'DISAMBIGUATED' && rightRes.restoredVocalization) {
      const combined = `${leftRes.restoredVocalization} ${conjSurface} ${rightRes.restoredVocalization}`;
      const ver = verifySentence(combined, corpus);
      if (ver.status === 'VERIFIED' && ver.winner) {
        return {
          status: 'DISAMBIGUATED',
          originalInput: normalized,
          wasUnvoweledOrPartial,
          restoredVocalization: combined,
          winnerVerification: ver,
          tiedReadings: [{ vocalizedSentence: combined, totalCost: ver.minCost, verification: ver }],
          tokenCandidateCounts: [...leftRes.tokenCandidateCounts, 1, ...rightRes.tokenCandidateCounts],
          totalLatticeSize: leftRes.totalLatticeSize * rightRes.totalLatticeSize,
          evaluatedReadings: leftRes.evaluatedReadings + rightRes.evaluatedReadings,
          prunedAmbiguityCount: leftRes.prunedAmbiguityCount + rightRes.prunedAmbiguityCount,
          latencyMs: Number(Math.max(0.01, performance.now() - t0).toFixed(2)),
          haltReason: null,
        };
      }
    }

    const pdFallback = tryProDropRight();
    if (pdFallback) return pdFallback;

    // Right clause did not resolve standalone or pro-drop: fall through
    // to the full beam instead of returning a truncated right reading.
    }
  }

  const perTokenCandidates = rawTokens.map((tok) =>
    generateTokenVocalizations(tok, corpus, ontology)
  );
  const tokenCandidateCounts = perTokenCandidates.map((c) => c.length);
  const totalLatticeSize = tokenCandidateCounts.reduce((acc, c) => acc * Math.max(c, 1), 1);

  const growth = (): { growthVocalization: string; growthUnresolved: string[] } => {
    const idx = getOrBuildLexiconIndex(corpus);
    const unresolved: string[] = [];
    // Case/role propagation (2026-12-30): HALT-growth surfaces carry
    // the context-propagated case (prep Gen, idafa Gen, na't agree,
    // VSO Nom/Acc, kana/inna) instead of cheapest-per-token case.
    // Growth stays unverified material; verdicts unchanged.
    let ctxLeads: ReturnType<typeof rerankCandidatesByContext> = [];
    try { ctxLeads = rerankCandidatesByContext(rawTokens, corpus); } catch { ctxLeads = []; }
    const parts = rawTokens.map((tok, i) => {
      const cands = perTokenCandidates[i];
      if (!cands || cands.length === 0) { unresolved.push(tok); return tok; }
      const lead = ctxLeads[i]?.candidates[0];
      const score = (c: BeamTokenCandidate) => {
        let v = c.morphCost;
        if (isSurfaceVocalizedAttested(c.surface, idx, true)) v -= 1;
        if (lead) {
          if (lead.case !== 'None' && c.case === lead.case) v -= 2;
          if (c.pos === lead.pos) v -= 0.5;
          if (lead.root && lead.root !== 'NON-DERIVED' && c.root === lead.root) v -= 0.5;
        }
        return v;
      };
      return [...cands].sort((a, b) => score(a) - score(b))[0].surface;
    });
    return { growthVocalization: parts.join(' '), growthUnresolved: unresolved };
  };

  const missingIdx = perTokenCandidates.findIndex((c) => c.length === 0);
  if (missingIdx !== -1) {
    return {
      status: 'HALT',
      haltCategory: 'OOV_LEXICON',
      originalInput: normalized,
      wasUnvoweledOrPartial,
      restoredVocalization: null,
      winnerVerification: null,
      tiedReadings: [],
      tokenCandidateCounts,
      totalLatticeSize,
      evaluatedReadings: 0,
      prunedAmbiguityCount: totalLatticeSize,
      latencyMs: Number(Math.max(0.01, performance.now() - t0).toFixed(2)),
      ...growth(),
      haltReason: `Unvoweled OOV halt: token "${rawTokens[missingIdx]}" matched 0 consonant-skeleton candidates in the indexed lexicon.`,
    };
  }

  // Build slot-compatible candidate combinations using chart-cell beam pruning per
  // (depth, agreementSignature) so 5-7 word OOD sentences never blow up exponentially!
  // Adaptive widening: a first pass at the usual beam width; only if it
  // HALTs (no survivor) retry once with a much wider beam before
  // declaring HALT. Morph-cost ordering is a weak proxy at intermediate
  // depths — clitic-bearing correct prefixes (وأكد حرص بلاده على نقل
  // خبراتها...) rank below thousands of cheaper homograph permutations —
  // so a narrow-beam HALT is not evidence of ungrammaticality. Sentences
  // that disambiguate/tie in pass 1 are unaffected; the verifier, not
  // the beam width, still decides acceptance in both passes.
  let survivors: TiedReading[] = [];
  let evaluatedReadings = 0;
  // Verify-HALT signature cache (latency round 2026-12-30). HALT
  // sentences exhaust both beam passes evaluating up to ~16k combos;
  // most combos differ only in stem-vowel quality (الْحَكُومَة vs
  // الْحُكُومَة) while every field the phrase grammar/verifier reads
  // is identical. Cache HALT outcomes by per-token signature: bare
  // form + diacritic shape (vowel positions, shadda/sukun/tanwin kept,
  // vowel quality folded) + every unzip candidate field except gloss
  // and phonologyTrace (neither is read by phraseParser/verifier).
  // VERIFIED/tie outcomes are never cached: survivors always run the
  // full verifier for exact winner objects. Equivalence is guarded by
  // the pre-registered per-sentence baseline comparison + full suite.
  const verifyHaltCache = new Map<string, { haltCategory?: HaltCategory; evaluatedPositive: boolean }>();
  const tokenSigMemo = new Map<string, number>();
  const tokenSigIds = new Map<string, number>();
  const tokenSig = (surface: string): number => {
    const hit = tokenSigMemo.get(surface);
    if (hit !== undefined) return hit;
    const tok = unzipWord(surface, corpus);
    const bare = surface.replace(/[\u064B-\u0652\u0670]/g, '');
    const diacShape = surface
      .replace(/[^\u064B-\u0652\u0670]/g, '')
      .replace(/[\u064E\u064F\u0650]/g, 'v');
    const candSig = tok.candidates
      .map((c) =>
        [
          c.root, c.pattern, c.pos, c.gender, c.case, c.case_type,
          c.definite ? 1 : 0, c.role, c.number ?? '', c.hasTanwin ? 1 : 0,
          c.verbForm ?? '', c.mood ?? '', c.operatorFamily ?? '',
          c.isBrokenPlural ? 1 : 0,
          c.isHuman === undefined ? '' : c.isHuman ? 1 : 0,
          c.clitics ? JSON.stringify(c.clitics) : '',
        ].join(',')
      )
      .join(';');
    const sig = `${bare}#${diacShape}#${tok.strippedDefinite ? 1 : 0}${tok.isMaqsurSurface ? 1 : 0}#${candSig}`;
    let id = tokenSigIds.get(sig);
    if (id === undefined) { id = tokenSigIds.size; tokenSigIds.set(sig, id); }
    tokenSigMemo.set(surface, id);
    return id;
  };
  let sawUngrammaticalHypothesis = false;
  let candidateCombos: Array<{ combo: BeamTokenCandidate[]; lowerMorph: number }> = [];
  // Prose-length breadth (2026-12-30): at >=9 tokens the pass-1
  // frontier prunes correct prefixes before the verifier sees them;
  // widen pass 1 only there (short band unchanged). Pass 2 HALT
  // widening unchanged. Verifier still decides acceptance.
  const proseLen = perTokenCandidates.length >= 9;
  for (const pass of [
    proseLen ? { cellK: 24, maxCombos: 3072 } : { cellK: 16, maxCombos: 2048 },
    { cellK: 128, maxCombos: 16384 },
  ]) {
    const MAX_COLLECT_COMBOS = pass.maxCombos;
    const CELL_BEAM_K = pass.cellK;
    const totalLen = perTokenCandidates.length;

    interface PrefixBeamState {
      combo: BeamTokenCandidate[];
      lowerMorph: number;
      hasVerb: boolean;
      hasNom: boolean;
      hasPrep: boolean;
      hasRel: boolean;
      // Incremental shape/pattern sequences (latency round 2026-12-30):
      // identical strings to the previous per-expansion map/join.
      shapeSeq: string;
      patternSeq: string;
    }

    let frontier: PrefixBeamState[] = [
      { combo: [], lowerMorph: 0, hasVerb: false, hasNom: false, hasPrep: false, hasRel: false, shapeSeq: '', patternSeq: '' },
    ];

    for (let depth = 0; depth < totalLen; depth++) {
      const nextByCell = new Map<string, PrefixBeamState[]>();
      const tokenCands = perTokenCandidates[depth];
      for (const state of frontier) {
        for (const cand of tokenCands) {
          const nextCombo = [...state.combo, cand];
          if (!isPlausiblePrefix(nextCombo, totalLen)) continue;
          const effC = cand.isConstructBare ? Math.max(0, cand.morphCost - 0.05) : cand.morphCost;
          const caseCode =
            cand.case === 'Nom' ? 'U' : cand.case === 'Acc' ? 'A' : cand.case === 'Gen' ? 'I' : '-';
          const shapeCode = `${cand.pos}${caseCode}${cand.isConstructBare ? 'C' : ''}`;
          const nextState: PrefixBeamState = {
            combo: nextCombo,
            lowerMorph: Number((state.lowerMorph + effC).toFixed(4)),
            hasVerb: state.hasVerb || cand.pos === 'V',
            hasNom: state.hasNom || (cand.pos === 'N' && canTakeCase(cand, 'Nom')),
            hasPrep: state.hasPrep || cand.pos === 'P',
            hasRel: state.hasRel || (cand.pos === 'OP' && cand.operatorFamily === 'REL'),
            shapeSeq: state.shapeSeq ? `${state.shapeSeq},${shapeCode}` : shapeCode,
            patternSeq: state.patternSeq ? `${state.patternSeq}|${cand.pattern}` : cand.pattern,
          };
          // Cell signature includes the previous token's case/construct state
          // and the case sequence so far: idafa heads (construct + Gen) must
          // not be crowded out of their cell by cheaper non-construct
          // homographs with the same final-token signature.
          const prevCand = state.combo[state.combo.length - 1];
          // Shape signature: POS sequence + case sequence with Nom/None
          // distinguished (case[0] collides: both 'N', merging verb-initial
          // and nominative-initial prefixes into one crowded cell).
          const cellKey = `${cand.pos}|${cand.case}|${cand.gender}|${cand.number}|${cand.definite ? 1 : 0}|${cand.isConstructBare ? 1 : 0}|${nextState.hasVerb ? 1 : 0}|${nextState.hasNom ? 1 : 0}|${nextState.hasPrep ? 1 : 0}|${nextState.hasRel ? 1 : 0}|${prevCand ? `${prevCand.pos}${prevCand.case}${prevCand.isConstructBare ? 'C' : ''}` : ''}|${nextState.shapeSeq}`;
          const cellList = nextByCell.get(cellKey);
          if (cellList) {
            cellList.push(nextState);
          } else {
            nextByCell.set(cellKey, [nextState]);
          }
        }
      }

      // Diversity-preserving retention. Pure cheapest-first pruning lets
      // stem-vowel permutations of a few dead-end shapes crowd out the
      // correct prefix: enclitic/proclitic-bearing readings (بلاده،
      // خبراتها) carry unavoidable clitic cost, so at intermediate depths
      // they rank below hundreds of cheaper homograph permutations with
      // the same grammatical signature. Stratify within each cell by
      // pattern sequence, and across cells by rank, round-robin, so every
      // distinct grammatical/morphological shape keeps representation.
      const retainedCells: PrefixBeamState[][] = [];
      for (const cellList of nextByCell.values()) {
        cellList.sort((a, b) => a.lowerMorph - b.lowerMorph);
        const byPatternSeq = new Map<string, PrefixBeamState[]>();
        for (const s of cellList) {
          const pKey = s.patternSeq;
          const group = byPatternSeq.get(pKey);
          if (group) group.push(s);
          else byPatternSeq.set(pKey, [s]);
        }
        const groups = [...byPatternSeq.values()];
        const retained: PrefixBeamState[] = [];
        for (let rank = 0; retained.length < Math.min(cellList.length, CELL_BEAM_K); rank++) {
          let progressed = false;
          for (const group of groups) {
            if (rank < group.length && retained.length < CELL_BEAM_K) {
              retained.push(group[rank]);
              progressed = true;
            }
          }
          if (!progressed) break;
        }
        retainedCells.push(retained);
      }
      // Order cells by their cheapest retained prefix: round-robin by
      // rank over insertion order let late-inserted cells (the correct
      // shape, e.g. headline NP+na't+PP) fall past the combo cap
      // unevaluated even when their morph cost was low.
      retainedCells.sort((a, b) => (a[0]?.lowerMorph ?? Infinity) - (b[0]?.lowerMorph ?? Infinity));
      frontier = [];
      for (let rank = 0; frontier.length < MAX_COLLECT_COMBOS; rank++) {
        let progressed = false;
        for (const cell of retainedCells) {
          if (rank < cell.length && frontier.length < MAX_COLLECT_COMBOS) {
            frontier.push(cell[rank]);
            progressed = true;
          }
        }
        if (!progressed) break;
      }

      // Early fail-fast on impossible span: 0 surviving prefix states -> HALT rapidly!
      if (frontier.length === 0) break;
    }

    {
      const plausible = frontier
        .filter((s) => isPlausibleSlotCombo(s.combo))
        .map((s) => ({ combo: s.combo, lowerMorph: s.lowerMorph, shapeSeq: s.shapeSeq }))
        .sort((a, b) => a.lowerMorph - b.lowerMorph);
      // Stratify evaluation by grammatical shape: cheapest-first alone
      // lets stem permutations of one shape exhaust the evaluation cap
      // before a distinct shape (fronted adjunct, kana continuity) is
      // ever verified. Round-robin by rank within shape groups.
      const byShape = new Map<string, typeof plausible>();
      for (const c of plausible) {
        const g = byShape.get(c.shapeSeq);
        if (g) g.push(c); else byShape.set(c.shapeSeq, [c]);
      }
      const groups = [...byShape.values()];
      candidateCombos = [];
      for (let rank = 0; candidateCombos.length < plausible.length; rank++) {
        let progressed = false;
        for (const g of groups) {
          if (rank < g.length) { candidateCombos.push(g[rank]); progressed = true; }
        }
        if (!progressed) break;
      }
    }

    // Score plausible vocalized sentences through the Tropical Semiring Verifier
    // with exact Branch-and-Bound pruning (every verified sentence has minCost >= 1).
    survivors = [];
    const seenSent = new Set<string>();
    let passEvaluated = 0;
  
    let bestTotalCost = Infinity;
    const MAX_EVALUATIONS = 64;

    for (const { combo, lowerMorph } of candidateCombos) {
      // The evaluation cap bounds work once a survivor exists (branch-and-bound
      // then applies). With no survivor yet, keep searching the bounded combo
      // frontier: correct readings with higher morph cost (e.g. idafa inside a
      // PP: في مدرسة المدينة) otherwise halt despite verifying when vocalized.
      if (passEvaluated >= MAX_EVALUATIONS && survivors.length > 0) break;
      // Exact Tropical lower bound: since every verified parse has ver.minCost >= 1,
      // once 1 + lowerMorph exceeds bestTotalCost, no remaining combo can tie or beat bestTotalCost.
      if (bestTotalCost < Infinity && 1 + lowerMorph > bestTotalCost + 0.001) {
        continue;
      }

      // Sig cache pays on HALT exhaustion at every length. Only HALT
      // outcomes are cached; survivors always run the full verifier,
      // so verdicts are identical. A combo whose signature already
      // HALTed is skipped before counting/joining (2026-12-30 GATE3
      // latency: duplicate-sig combos were the HALT-path overhead).
      const sigKey = combo.map((c) => tokenSig(c.surface)).join(',');
      const cachedHalt = verifyHaltCache.get(sigKey);
      if (cachedHalt) {
        beamLatencyStats.cacheHits++;
        if (cachedHalt.haltCategory === 'UNGRAMMATICAL' || cachedHalt.evaluatedPositive) {
          sawUngrammaticalHypothesis = true;
        }
        continue;
      }
      beamLatencyStats.cacheMisses++;
      const vocalizedSentence = combo.map((c) => c.surface).join(' ');
      if (seenSent.has(vocalizedSentence)) continue;
      seenSent.add(vocalizedSentence);
      passEvaluated++; evaluatedReadings++;
      let ver: VerificationResult;
      {
        ver = verifySentence(vocalizedSentence, corpus);
        if (sigKey && ver.status === 'HALT' && !ver.ambiguityTie) {
          verifyHaltCache.set(sigKey, {
            haltCategory: ver.haltCategory,
            evaluatedPositive: ver.evaluatedCount > 0,
          });
        }
      }
      if (ver.status === 'HALT' && (ver.haltCategory === 'UNGRAMMATICAL' || ver.evaluatedCount > 0)) {
        sawUngrammaticalHypothesis = true;
      }
      if (ver.status === 'VERIFIED' && ver.winner) {
        // Guard against unvoweled VOS animacy-inversion hallucinations (e.g. كتبت الطالب الدرس ->
        // كَتَبَتْ الطَّالِبَ الدُّرُسُ "the lessons wrote the student") where an inanimate broken plural
        // is fabricated as a feminine-agreeing VOS agent over a human patient to rescue a gender mismatch.
        if (
          wasUnvoweledOrPartial &&
          (ver.winner.order === 'VOS' || ver.winner.order === 'NEG_VOS') &&
          ver.winner.subject.isBrokenPlural &&
          ver.winner.subject.isHuman === false
        ) {
          const objIsHuman =
            ver.winner.object.isHuman === true ||
            ver.winner.object.role === 'agent' ||
            getSubsumptionChain(ver.winner.object.surface, ontology).includes('إِنْسَان');
          if (objIsHuman) {
            continue;
          }
        }

        const morphSum = combo.reduce((sum, c) => sum + c.morphCost, 0);
        // Allow bare-construct Iḍāfah with an attested nominal head (`عِلْمُ الطَّالِبِ`)
        // to tie cleanly with active VSO (`عَلِمَ الطَّالِبُ`), while unattested construct
        // fragments (`سَقَطُ الْكِتَابِ`, `فَتْحُ الْبَابِ`) retain their +0.05 construct cost
        // so complete verbal/passive clauses (`سَقَطَ الْكِتَابُ`, `فُتِحَ الْبَابُ`) win cleanly.
        const headIsAttestedConstruct =
          ver.winner.order === 'PHRASE_IDAFAH' &&
          combo[0]?.isConstructBare &&
          (isSurfaceVocalizedAttested(combo[0].surface, getOrBuildLexiconIndex(corpus)) ||
            getSubsumptionChain(combo[0].surface, ontology).some((s) => /[\u064E-\u0650\u0652]/.test(s)));
        const effectiveMorph = headIsAttestedConstruct
          ? combo.reduce((sum, c) => sum + (c.isConstructBare ? c.morphCost - 0.05 : c.morphCost), 0)
          : morphSum;

        // Algebraic agency & passive-voice disambiguation (نائب الفاعل vs فاعل غير عاقل):
        // 1) In 2-token active transitive V + N(Nom) (e.g. كتب الدرس / فتح الباب), an inanimate
        //    subject with a non-anticausative, non-intransitive verb incurs an inanimate-agent
        //    penalty (+0.8), allowing the passive reading (كُتِبَ الدَّرْسُ / فُتِحَ الْبَابُ) to win cleanly
        //    while keeping human subjects (كَتَبَ الطَّالِبُ) and anticausative/intransitive verbs
        //    (اِنْكَسَرَ الزُّجَاجُ / سَقَطَ الْكِتَابُ / وَصَلَ الْقِطَارُ) active.
        // 2) In active transitive VSO (e.g. رسم الفنان لوحة / طبخ الطباخ الطعام), prefer a [+human]
        //    agent reading (فَعَّال: الْفَنَّانُ / الطَّبَّاخُ) over an unattested inanimate homograph
        //    (فَعَال: الْفَنَانُ / الطَّبَاخُ) via a subtle +0.1 inanimate-agent cost.
        let agencyCost = 0;
        const INTRANSITIVE_NONHUMAN_ROOTS = new Set([
          'س-ق-ط', 'و-ص-ل', 'ذ-ه-ب', 'ج-ل-س', 'ن-و-م', 'ن-ج-ح', 'د-خ-ل', 'خ-ر-ج',
          'ط-ل-ع', 'ن-ز-ل', 'م-و-ت', 'ج-ر-ي', 'و-ق-ف', 'غ-ر-ق', 'ح-د-ث', 'ظ-ه-ر',
          'ب-د-أ', 'ز-ي-د', 'ن-ق-ص', 'ط-ي-ر', 'ك-ب-ر', 'ص-غ-ر', 'ب-ق-ي', 'م-ض-ي',
          'ع-و-د', 'ر-ج-ع', 'ق-و-م', 'س-ي-ر', 'و-ق-ع', 'ش-ر-ق', 'غ-ر-ب', 'ذ-و-ب',
          'ج-م-د', 'م-ط-ر', 'ف-و-ز', 'ر-س-ب', 'ن-م-و', 'ع-ل-و', 'س-م-و', 'ض-ي-ع',
        ]);
        const ANTICAUSATIVE_FORMS = new Set(['V', 'VII', 'VIII', 'IX']);
        const verbIdx = combo.findIndex((c) => c.pos === 'V');
        const verbCand = verbIdx >= 0 ? combo[verbIdx] : undefined;
        if (wasUnvoweledOrPartial && verbCand?.pos === 'V' && !verbCand.isPassive && verbCand.mood !== 'imperative') {
          const subj = ver.winner.subject;
          const subjChain = getSubsumptionChain(subj.surface, ontology);
          const subjIsHuman =
            subj.isHuman === true ||
            subj.role === 'proper_noun' ||
            subj.role === 'doer' ||
            subj.role === 'implicit_subject' ||
            subj.pattern === 'فَاعِل' ||
            subj.pattern === 'فَعَّال' ||
            subjChain.includes('إِنْسَان');

          if (
            ver.winner.order === 'VERBAL_INTRANS' &&
            combo.length - verbIdx === 2 &&
            !subjIsHuman &&
            !ANTICAUSATIVE_FORMS.has(verbCand.verbForm ?? 'I') &&
            !INTRANSITIVE_NONHUMAN_ROOTS.has(verbCand.root)
          ) {
            agencyCost += 0.8;
          } else if (
            (ver.winner.order === 'VSO' || ver.winner.order === 'NEG_VSO') &&
            !subjIsHuman &&
            (subj.pattern === 'فَعَال' ||
              subj.pattern === 'فُعَال' ||
              subj.pattern === 'فِعَال')
          ) {
            agencyCost += 0.1;
          }
          // 1/2-person verb + overt Nominative subject is ungrammatical
          // (أَكَدْتِ الْحُكُومَةُ): subject is already on the verb.
          // Liaison 3fs أَكَّدَتِ الْحُكُومَةُ is the licit reading.
          if (
            (verbCand.person === 1 || verbCand.person === 2) &&
            subj.role !== 'implicit_subject'
          ) {
            agencyCost += 2;
          }
          // Pro-drop transitive reading where the Accusative noun agrees in
          // gender with the verb: the Nominative subject reading of the same
          // noun (تتعمق الأزمةُ) is the unmarked parse and must win.
          if (
            subj.role === 'implicit_subject' &&
            ver.winner.object &&
            ver.winner.object.case === 'Acc' &&
            ver.winner.object.gender === verbCand.gender
          ) {
            agencyCost += 1.2;
          }
          // Definite Nom noun immediately followed by definite Acc noun of
          // same gender reads as a broken adjective agreement
          // (الأزمةُ السياسيةَ) unless a transitive verb licenses the Acc.
          for (let ci = 0; ci + 1 < combo.length; ci++) {
            const a = combo[ci];
            const b = combo[ci + 1];
            if (
              a.pos === 'N' &&
              b.pos === 'N' &&
              a.definite &&
              b.definite &&
              a.case === 'Nom' &&
              b.case === 'Acc' &&
              a.gender === b.gender &&
              (b.pattern === 'NISBA' || b.surface.includes('يّ'))
            ) {
              agencyCost += 2.5;
            }
          }
        }

        // Human subject + bare Form I masdar as IS_A predicate
        // (الطالب نُجْحٌ) is marked against the verb reading (نجحَ).
        // Broken construct under preposition proclitic: بِسَبَبٍ
        // الْأَمْطَارُ (tanwin head + definite Nom) vs بِسَبَبِ
        // الْأَمْطَارِ fronted adjunct idafa.
        if (
          combo[0]?.hasPrepProclitic &&
          /[\u064B-\u064D]$/.test(combo[0].surface) &&
          combo[1]?.pos === 'N' && combo[1].case === 'Nom' && combo[1].definite
        ) {
          agencyCost += 1;
        }
        // Conditional-initial: final Acc/PP masdar is not an apodosis
        // (إذا اجتهد الطالبُ نجحًا / لو اجتهد الطالبُ لِنَجْحٍ steal
        // the apodosis verb نجحَ / لَنَجَحَ as حال/PP tail).
        if (
          combo[0]?.pos === 'OP' &&
          (combo[0].root === 'IF' || combo[0].root === 'IF_COUNTERFACTUAL' || combo[0].root === 'WHENEVER') &&
          combo[combo.length - 1]?.pos === 'N' &&
          ['فَعْل', 'فَعَل', 'فُعْل', 'فِعْل'].includes(combo[combo.length - 1].pattern)
        ) {
          agencyCost += 3;
        }
        if (
          ['NOMINAL_IS_A', 'INNA', 'KANA'].includes(ver.winner.order) &&
          (ver.winner.subject.isHuman === true ||
            ver.winner.subject.role === 'doer' ||
            ver.winner.subject.pattern === 'فَاعِل') &&
          ['فَعْل', 'فَعَل', 'فُعْل', 'فِعْل'].includes(ver.winner.object.pattern)
        ) {
          agencyCost += 0.5;
        }
        // Nominal-sila type algebra: REL + inanimate possessive subject +
        // definite human predicate equates a thing with a person
        // (الذي قرأُهُ الطالبُ "whose reading is the student"); the verbal
        // sila with resumptive object enclitic (الذي قرأَهُ الطالبُ) is
        // the unmarked parse. الذي أخوه طالب (human subject) unaffected.
        for (let ci = 0; ci + 2 < combo.length; ci++) {
          const rel = combo[ci];
          const silaSubj = combo[ci + 1];
          const silaPred = combo[ci + 2];
          if (
            rel.pos === 'OP' &&
            rel.operatorFamily === 'REL' &&
            silaSubj.pos === 'N' &&
            (silaSubj.clitics?.enclitic ||
              (silaSubj.definite &&
                !silaSubj.surface.startsWith('ال') &&
                (/ه[\u064B-\u0652]?$/.test(silaSubj.surface) || silaSubj.surface.endsWith('ها')))) &&
            silaSubj.isHuman !== true &&
            silaPred.pos === 'N' &&
            silaPred.case === 'Nom' &&
            silaPred.definite &&
            (silaPred.isHuman === true || silaPred.pattern === 'فَاعِل')
          ) {
            agencyCost += 0.5;
          }
        }
        const totalCost = Number((ver.minCost + effectiveMorph + agencyCost).toFixed(3));
        if (totalCost < bestTotalCost) {
          bestTotalCost = totalCost;
        }
        survivors.push({
          vocalizedSentence,
          totalCost,
          verification: ver,
        });
      } else if (ver.ambiguityTie && ver.tiedReadings && ver.tiedReadings.length >= 2) {
        const morphSum = combo.reduce((sum, c) => sum + c.morphCost, 0);
        const totalCost = Number((ver.minCost + morphSum).toFixed(3));
        if (totalCost < bestTotalCost) {
          bestTotalCost = totalCost;
        }
        for (const tie of ver.tiedReadings) {
          survivors.push({
            vocalizedSentence,
            totalCost,
            verification: ver,
            label: `${vocalizedSentence} [${tie.label}]`,
          });
        }
      }
    }

    if (survivors.length > 0) break;
  }

  const latencyMs = Number(Math.max(0.01, performance.now() - t0).toFixed(2));

  if (survivors.length === 0) {
    let directVer: VerificationResult | null = null;
    if (!wasUnvoweledOrPartial && candidateCombos.length === 0) {
      directVer = verifySentence(normalized, corpus);
    }
    const haltCategory: HaltCategory =
      directVer?.haltCategory ??
      (sawUngrammaticalHypothesis || candidateCombos.length > 0
        ? 'UNGRAMMATICAL'
        : 'UNSUPPORTED_CONSTRUCTION');
    return {
      status: 'HALT',
      haltCategory,
      originalInput: normalized,
      wasUnvoweledOrPartial,
      restoredVocalization: null,
      winnerVerification: null,
      tiedReadings: [],
      tokenCandidateCounts,
      totalLatticeSize,
      evaluatedReadings,
      prunedAmbiguityCount: Math.max(totalLatticeSize, evaluatedReadings),
      latencyMs,
      ...growth(),
      haltReason:
        directVer?.haltReason ??
        (haltCategory === 'UNSUPPORTED_CONSTRUCTION'
          ? `Unsupported syntactic construction: all ${rawTokens.length} tokens exist in the lexicon, but no phrase/clause grammar rule matches this token sequence.`
          : `Tropical Ambiguity Beam HALT: all ${Math.max(totalLatticeSize, evaluatedReadings)} candidate vocalizations pruned to +∞ (grammatical or humanness agreement violation).`),
    };
  }

  // Filter out readings with a malformed definite article (اُلْ/أِلْ on an الـ word)
  // whenever at least one clean reading survived (e.g. الْمَاءَ vs bogus اُلَمَاءَ).
  // If ONLY malformed readings survived, keep them so the integrity HALT fires explicitly below.
  const origWords = normalized.split(/\s+/);
  const hasMalformedArticle = (sent: string): boolean => {
    const restWords = sent.split(/\s+/);
    return restWords.some(
      (rw, i) => /^[أا][ٌٍُِ]ل/.test(rw) && /^ال/i.test(origWords[i] ?? ''),
    );
  };
  const cleanSurvivors = survivors.filter((s) => !hasMalformedArticle(s.vocalizedSentence));
  const pool = cleanSurvivors.length > 0 ? cleanSurvivors : survivors;

  pool.sort((a, b) => a.totalCost - b.totalCost);
  const minCost = pool[0].totalCost;
  let tiedAtMin = pool.filter((s) => Math.abs(s.totalCost - minCost) < 0.001);

  // Attestation-gated tie-breaking: finite rules generate every licit
  // stem pattern; which pattern Arabic lexicalized is attestation, not
  // grammar. If exactly one tied reading has strictly more tokens whose
  // vocalized stem is attested in the corpus (category 'attested' pack),
  // it wins. No frequency prior: unattested competitors are not penalized
  // during search, and a tie with no attestation margin stays a tie.
  if (tiedAtMin.length > 1) {
    const attestIndex = getOrBuildLexiconIndex(corpus);
    const score = (sent: string): number =>
      sent
        .split(/\s+/)
        .filter((tok) => isSurfaceVocalizedAttested(tok, attestIndex, true)).length;
    const scored = tiedAtMin.map((s) => ({ s, score: score(s.vocalizedSentence) }));
    const maxScore = Math.max(...scored.map((x) => x.score));
    const winners = scored.filter((x) => x.score === maxScore);
    if (maxScore > 0 && winners.length === 1) {
      tiedAtMin = [winners[0].s];
    }
  }

  if (tiedAtMin.length > 1) {
    return {
      status: 'AMBIGUOUS_TIE',
      haltCategory: 'AMBIGUOUS_TIE',
      originalInput: normalized,
      wasUnvoweledOrPartial,
      restoredVocalization: null,
      winnerVerification: null,
      tiedReadings: tiedAtMin,
      tokenCandidateCounts,
      totalLatticeSize,
      evaluatedReadings,
      prunedAmbiguityCount: Math.max(0, totalLatticeSize - tiedAtMin.length),
      latencyMs,
      haltReason: `AMBIGUOUS_TIE: ${tiedAtMin.length} distinct readings tied at minimum Tropical cost ${minCost}: ${tiedAtMin.map((t) => `"${t.label ?? t.vocalizedSentence}"`).join(' vs ')}.`,
    };
  }

  const best = tiedAtMin[0];
  // Refuse to restore a definite article with a vowel on its alef (اُلْ/أُلْ).
  // The pipeline would otherwise commit a surface the verifier rejects.
  if (hasMalformedArticle(best.vocalizedSentence)) {
    return {
      status: 'HALT',
      haltCategory: 'UNGRAMMATICAL',
      originalInput: normalized,
      wasUnvoweledOrPartial,
      restoredVocalization: null,
      winnerVerification: best.verification,
      tiedReadings: [best],
      tokenCandidateCounts,
      totalLatticeSize,
      evaluatedReadings,
      prunedAmbiguityCount: Math.max(0, totalLatticeSize - 1),
      latencyMs,
      haltReason:
        'malformed definite-article vocalization (vowel on the article alef) in the unique reading; refusing to guess',
    };
  }
  return {
    status: 'DISAMBIGUATED',
    originalInput: normalized,
    wasUnvoweledOrPartial,
    restoredVocalization: best.vocalizedSentence,
    winnerVerification: best.verification,
    tiedReadings: [best],
    tokenCandidateCounts,
    totalLatticeSize,
    evaluatedReadings,
    prunedAmbiguityCount: Math.max(0, totalLatticeSize - 1),
    latencyMs,
    haltReason: null,
  };
}
