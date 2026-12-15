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
  mood?: 'past' | 'indicative' | 'jussive' | 'subjunctive';
  isPassive?: boolean;
  verbForm?: string;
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
    if (candSlots[i].letter !== userSlots[i].letter) return false;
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
  من: [{ surface: 'مِنْ', pos: 'P', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'FROM', pattern: 'PREP', morphCost: 0 }],
  عن: [{ surface: 'عَنْ', pos: 'P', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'ABOUT', pattern: 'PREP', morphCost: 0 }],
  لم: [{ surface: 'لَمْ', pos: 'NEG', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'NOT', pattern: 'NEG', morphCost: 0 }],
  لن: [{ surface: 'لَنْ', pos: 'NEG', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'NOT_FUTURE', pattern: 'NEG', morphCost: 0 }],
  لا: [{ surface: 'لَا', pos: 'NEG', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'NOT', pattern: 'NEG', morphCost: 0 }],
  ما: [{ surface: 'مَا', pos: 'NEG', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'NOT_PAST', pattern: 'NEG', morphCost: 0 }],
  كان: [{ surface: 'كَانَ', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'ك-و-ن', pattern: 'KANA_OP', morphCost: 0 }],
  كانت: [{ surface: 'كَانَتْ', pos: 'OP', case: 'None', gender: 'F', number: 'SG', definite: false, root: 'ك-و-ن', pattern: 'KANA_OP', morphCost: 0 }],
  اصبح: [{ surface: 'أَصْبَحَ', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'ص-ب-ح', pattern: 'KANA_OP', morphCost: 0 }],
  اصبحت: [{ surface: 'أَصْبَحَتْ', pos: 'OP', case: 'None', gender: 'F', number: 'SG', definite: false, root: 'ص-ب-ح', pattern: 'KANA_OP', morphCost: 0 }],
  ليس: [{ surface: 'لَيْسَ', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'ل-ي-س', pattern: 'KANA_OP', morphCost: 0 }],
  ليست: [{ surface: 'لَيْسَتْ', pos: 'OP', case: 'None', gender: 'F', number: 'SG', definite: false, root: 'ل-ي-س', pattern: 'KANA_OP', morphCost: 0 }],
  صار: [{ surface: 'صَارَ', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'ص-ي-ر', pattern: 'KANA_OP', morphCost: 0 }],
  صارت: [{ surface: 'صَارَتْ', pos: 'OP', case: 'None', gender: 'F', number: 'SG', definite: false, root: 'ص-ي-ر', pattern: 'KANA_OP', morphCost: 0 }],
  ان: [{ surface: 'إِنَّ', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'INNA', pattern: 'INNA_OP', morphCost: 0 }],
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
  ثم: [{ surface: 'ثُمَّ', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'THEN', pattern: 'CONJ', operatorFamily: 'CONJ', morphCost: 0 }],
  و: [{ surface: 'وَ', pos: 'OP', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'AND', pattern: 'CONJ', operatorFamily: 'CONJ', morphCost: 0 }],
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
    const exactSkeleton = normalizeSkeleton(normalizedCand.surface) === rawSkeleton;
    const accAlifExt =
      !exactSkeleton && isIndefiniteAccusativeAlifExtension(normalizedCand, rawSkeleton, clean);
    if (!exactSkeleton && !accAlifExt) return;
    if (!isCompatibleWithUserDiacritics(normalizedCand.surface, clean, accAlifExt)) return;
    const seenKey = `${normalizedCand.surface}|${normalizedCand.mood ?? ''}`;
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
      pushCand({
        surface: `${pn.surface}ُ`,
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
        surface: `${pn.surface}َ`,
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
          a.slot === 'broken_plural' || a.slot === 'noun_template'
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
            ...(a.features.isBrokenPlural ? { isBrokenPlural: true } : {}),
            ...(typeof a.features.isHuman === 'boolean' ? { isHuman: a.features.isHuman } : {}),
          });
        }
      }
    } catch {
      // Skip any non-synthesizable edge hypothesis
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

  // Sort by morphological markedness cost and cap per-token beam cleanly
  candidates.sort((a, b) => a.morphCost - b.morphCost || a.surface.localeCompare(b.surface));

  // Keep best candidates per (pos, case, gender, number, definite, isConstructBare, mood) bucket, max 18 per token
  const bucketed: BeamTokenCandidate[] = [];
  const bucketCount = new Map<string, number>();
  for (const c of candidates) {
    const bKey = `${c.pos}|${c.case}|${c.gender}|${c.number}|${c.definite ? 1 : 0}|${c.isConstructBare ? 1 : 0}|${c.mood ?? ''}`;
    const cnt = bucketCount.get(bKey) ?? 0;
    if (cnt >= 2) continue;
    bucketCount.set(bKey, cnt + 1);
    bucketed.push(c);
    if (bucketed.length >= 18) break;
  }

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

function isPlausiblePrefix(current: BeamTokenCandidate[], totalLen: number): boolean {
  const idx = current.length - 1;
  const cur = current[idx];

  if (idx === 0) {
    if (cur.pos === 'P') return false;
    if (cur.pos === 'OP' && (cur.operatorFamily === 'REL' || cur.operatorFamily === 'CONJ')) {
      return false;
    }
    if (cur.pos === 'V' && (cur.mood === 'jussive' || cur.mood === 'subjunctive')) {
      return false;
    }
    if (cur.pos === 'N') {
      if (cur.pattern !== 'MAQSUR' && (cur.case === 'Gen' || cur.case === 'Acc')) return false;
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
      if (cur.pos !== 'V') return false;
      const prevBare = stripDiacritics(prev.surface);
      if (prevBare === 'لم' && cur.mood && cur.mood !== 'jussive') return false;
      if (prevBare === 'لن' && cur.mood && cur.mood !== 'subjunctive') return false;
      if (prevBare === 'ما' && cur.mood && cur.mood !== 'past') return false;
      if (prevBare === 'لا' && (cur.mood === 'jussive' || cur.mood === 'subjunctive')) {
        return false;
      }
    } else if (cur.pos === 'V' && (cur.mood === 'jussive' || cur.mood === 'subjunctive')) {
      return false;
    }

    if (
      prev.pos === 'P' &&
      !((cur.pos === 'N' && canTakeCase(cur, 'Gen')) || (cur.pos === 'OP' && cur.operatorFamily === 'DEM'))
    ) {
      return false;
    }
    if (prev.isConstructBare && !(cur.pos === 'N' && canTakeCase(cur, 'Gen'))) return false;

    if (prev.pos === 'OP') {
      if (
        prev.pattern === 'KANA_OP' &&
        !((cur.pos === 'N' && canTakeCase(cur, 'Nom')) || (cur.pos === 'OP' && cur.operatorFamily === 'DEM'))
      ) {
        return false;
      }
      if (
        prev.pattern === 'INNA_OP' &&
        !((cur.pos === 'N' && canTakeCase(cur, 'Acc')) || (cur.pos === 'OP' && cur.operatorFamily === 'DEM'))
      ) {
        return false;
      }
      if (prev.operatorFamily === 'REL' && !(cur.pos === 'V' || cur.pos === 'P')) return false;
      if (prev.operatorFamily === 'DEM' && !(cur.pos === 'N' || cur.pos === 'P')) return false;
    }

    if (cur.pos === 'OP' && cur.operatorFamily === 'REL') {
      if (prev.pos !== 'N' || prev.isConstructBare || !prev.definite) return false;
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

    // Nominal clause prefix without preceding verb or Kāna/Inna operator:
    // prevent indefinite non-construct Mubtada + definite Khabar and unlicensed Acc/Gen
    if (
      prev.pos === 'N' &&
      canTakeCase(prev, 'Nom') &&
      !prev.isConstructBare &&
      cur.pos === 'N' &&
      !cur.hasPrepProclitic
    ) {
      const hasLicensorBefore = current
        .slice(0, idx - 1)
        .some(
          (t) =>
            t.pos === 'V' ||
            (t.pos === 'OP' && (t.pattern === 'KANA_OP' || t.pattern === 'INNA_OP'))
        );
      if (!hasLicensorBefore) {
        if (!canTakeCase(cur, 'Nom')) return false;
        if (!prev.definite && cur.definite) return false;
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
  if (n === 2) {
    const [a, b] = combo;
    // Verbal intransitive: V + N(Nom)
    if (a.pos === 'V' && b.pos === 'N' && canTakeCase(b, 'Nom')) return true;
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
      if (b.isConstructBare && canTakeCase(c, 'Gen') && !c.isConstructBare && canTakeCase(b, 'Nom')) return true;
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
    // 3-token Nominal with Iḍāfah or Naʿt subject: N + N + N(Nom)
    if (a.pos === 'N' && b.pos === 'N' && c.pos === 'N') {
      const idafahSubj = !a.definite && a.isConstructBare && canTakeCase(a, 'Nom') && canTakeCase(b, 'Gen') && canTakeCase(c, 'Nom');
      const natSubj = canTakeCase(a, 'Nom') && canTakeCase(b, 'Nom') && a.definite === b.definite && canTakeCase(c, 'Nom');
      return idafahSubj || natSubj;
    }
    // Topic-Comment SVO: N(Nom) + V + N(Acc)
    if (a.pos === 'N' && canTakeCase(a, 'Nom') && !a.isConstructBare && b.pos === 'V' && c.pos === 'N' && canTakeCase(c, 'Acc') && !c.isConstructBare) {
      return true;
    }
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

  // Any Acc noun requires a Verb or Kāna/Inna licensor
  if (!hasVerb && !hasInnaOrKana && combo.some((c) => c.pos === 'N' && c.case === 'Acc' && c.pattern !== 'MAQSUR')) {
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
export function disambiguateUnvoweledSentence(
  input: string,
  corpus: LexiconCorpus,
  ontology: ArabicOntologyPack = DEFAULT_ARABIC_ONTOLOGY
): UnvoweledBeamResult {
  const t0 = performance.now();
  const normalized = input.trim().replace(/\s+/g, ' ');
  const wasUnvoweledOrPartial = isUnvoweledOrPartiallyVoweled(normalized);
  const rawTokens = normalized.split(/\s+/).filter(Boolean);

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

  // Coordinated Clause Disambiguation (ثُمَّ / وَ) with optional shared pro-drop subject
  const conjIdx = rawTokens.findIndex((tok, idx) => {
    if (idx < 2 || idx >= rawTokens.length - 1) return false;
    const sk = normalizeSkeleton(tok.replace(/[؟?!.,،؛:()«»"]/g, ''));
    return sk === 'ثم' || sk === 'و';
  });
  if (conjIdx !== -1) {
    const conjSk = normalizeSkeleton(rawTokens[conjIdx].replace(/[؟?!.,،؛:()«»"]/g, ''));
    const conjSurface = conjSk === 'ثم' ? 'ثُمَّ' : 'وَ';
    const leftStr = rawTokens.slice(0, conjIdx).join(' ');
    const rightRaw = rawTokens.slice(conjIdx + 1);
    const leftRes = disambiguateUnvoweledSentence(leftStr, corpus, ontology);

    if (leftRes.status !== 'DISAMBIGUATED' || !leftRes.restoredVocalization || !leftRes.winnerVerification?.winner) {
      return {
        ...leftRes,
        originalInput: normalized,
        wasUnvoweledOrPartial,
        latencyMs: Number(Math.max(0.01, performance.now() - t0).toFixed(2)),
      };
    }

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

    return {
      ...rightRes,
      originalInput: normalized,
      wasUnvoweledOrPartial,
      latencyMs: Number(Math.max(0.01, performance.now() - t0).toFixed(2)),
    };
  }

  const perTokenCandidates = rawTokens.map((tok) =>
    generateTokenVocalizations(tok, corpus, ontology)
  );
  const tokenCandidateCounts = perTokenCandidates.map((c) => c.length);
  const totalLatticeSize = tokenCandidateCounts.reduce((acc, c) => acc * Math.max(c, 1), 1);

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
      haltReason: `Unvoweled OOV halt: token "${rawTokens[missingIdx]}" matched 0 consonant-skeleton candidates in the indexed lexicon.`,
    };
  }

  // Build slot-compatible candidate combinations using chart-cell beam pruning per
  // (depth, agreementSignature) so 5-7 word OOD sentences never blow up exponentially!
  const MAX_COLLECT_COMBOS = 192;
  const CELL_BEAM_K = 6;
  const totalLen = perTokenCandidates.length;

  interface PrefixBeamState {
    combo: BeamTokenCandidate[];
    lowerMorph: number;
    hasVerb: boolean;
    hasNom: boolean;
    hasPrep: boolean;
    hasRel: boolean;
  }

  let frontier: PrefixBeamState[] = [
    { combo: [], lowerMorph: 0, hasVerb: false, hasNom: false, hasPrep: false, hasRel: false },
  ];

  for (let depth = 0; depth < totalLen; depth++) {
    const nextByCell = new Map<string, PrefixBeamState[]>();
    const tokenCands = perTokenCandidates[depth];
    for (const state of frontier) {
      for (const cand of tokenCands) {
        const nextCombo = [...state.combo, cand];
        if (!isPlausiblePrefix(nextCombo, totalLen)) continue;
        const effC = cand.isConstructBare ? Math.max(0, cand.morphCost - 0.05) : cand.morphCost;
        const nextState: PrefixBeamState = {
          combo: nextCombo,
          lowerMorph: Number((state.lowerMorph + effC).toFixed(4)),
          hasVerb: state.hasVerb || cand.pos === 'V',
          hasNom: state.hasNom || (cand.pos === 'N' && canTakeCase(cand, 'Nom')),
          hasPrep: state.hasPrep || cand.pos === 'P',
          hasRel: state.hasRel || (cand.pos === 'OP' && cand.operatorFamily === 'REL'),
        };
        const cellKey = `${cand.pos}|${cand.case}|${cand.gender}|${cand.number}|${cand.definite ? 1 : 0}|${cand.isConstructBare ? 1 : 0}|${nextState.hasVerb ? 1 : 0}|${nextState.hasNom ? 1 : 0}|${nextState.hasPrep ? 1 : 0}|${nextState.hasRel ? 1 : 0}`;
        const cellList = nextByCell.get(cellKey);
        if (cellList) {
          cellList.push(nextState);
        } else {
          nextByCell.set(cellKey, [nextState]);
        }
      }
    }

    const prunedNext: PrefixBeamState[] = [];
    for (const cellList of nextByCell.values()) {
      cellList.sort((a, b) => a.lowerMorph - b.lowerMorph);
      for (let k = 0; k < Math.min(cellList.length, CELL_BEAM_K); k++) {
        prunedNext.push(cellList[k]);
      }
    }
    prunedNext.sort((a, b) => a.lowerMorph - b.lowerMorph);
    frontier = prunedNext.slice(0, MAX_COLLECT_COMBOS);

    // Early fail-fast on impossible span: 0 surviving prefix states -> HALT rapidly!
    if (frontier.length === 0) break;
  }

  const candidateCombos: Array<{ combo: BeamTokenCandidate[]; lowerMorph: number }> = frontier
    .filter((s) => isPlausibleSlotCombo(s.combo))
    .map((s) => ({ combo: s.combo, lowerMorph: s.lowerMorph }));

  // Score plausible vocalized sentences through the Tropical Semiring Verifier
  // with exact Branch-and-Bound pruning (every verified sentence has minCost >= 1).
  const survivors: TiedReading[] = [];
  const seenSent = new Set<string>();
  let evaluatedReadings = 0;
  let sawUngrammaticalHypothesis = false;
  let bestTotalCost = Infinity;
  const MAX_EVALUATIONS = 24;

  for (const { combo, lowerMorph } of candidateCombos) {
    if (evaluatedReadings >= MAX_EVALUATIONS) break;
    // Exact Tropical lower bound: since every verified parse has ver.minCost >= 1,
    // once 1 + lowerMorph exceeds bestTotalCost, no remaining combo can tie or beat bestTotalCost.
    if (bestTotalCost < Infinity && 1 + lowerMorph > bestTotalCost + 0.001) {
      break;
    }

    const vocalizedSentence = combo.map((c) => c.surface).join(' ');
    if (seenSent.has(vocalizedSentence)) continue;
    seenSent.add(vocalizedSentence);
    evaluatedReadings++;

    const ver = verifySentence(vocalizedSentence, corpus);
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
      const verbIdx = combo[0]?.pos === 'NEG' ? 1 : 0;
      const verbCand = combo[verbIdx];
      if (wasUnvoweledOrPartial && verbCand?.pos === 'V' && !verbCand.isPassive) {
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
          subj.pattern === 'فَعَال'
        ) {
          agencyCost += 0.1;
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
  const tiedAtMin = pool.filter((s) => Math.abs(s.totalCost - minCost) < 0.001);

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
