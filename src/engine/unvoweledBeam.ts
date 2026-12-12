import {
  ArabicOntologyPack,
  DEFAULT_ARABIC_ONTOLOGY,
  getSubsumptionChain,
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
import { getOrBuildLexiconIndex } from './lexiconIndex';
import { GrammaticalNumber, normalizeSkeleton } from './morphology';
import { VerificationResult, verifySentence } from './verifier';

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
  rawSkeleton: string
): boolean {
  if (c.pos !== 'N' || c.definite || c.case !== 'Acc' || c.isConstructBare) {
    return false;
  }
  if (!/(?:\u064Bا|ا\u064B)$/.test(c.surface)) {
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
    // Asymmetric hamza preservation: if user explicitly wrote أ / إ / آ (e.g. قرأ),
    // reject bare-alif homographs (e.g. قَرَا / قَرَّا) while still allowing bare ا -> أ/إ/آ.
    if (/[أإآ]/.test(userSlots[i].rawLetter) && candSlots[i].rawLetter === 'ا') return false;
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
  لا: [{ surface: 'لَا', pos: 'NEG', case: 'None', gender: 'M', number: 'SG', definite: false, root: 'NOT', pattern: 'NEG', morphCost: 0 }],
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
  const rawSkeleton = normalizeSkeleton(clean);
  const candidates: BeamTokenCandidate[] = [];
  const seenSurface = new Map<string, BeamTokenCandidate>();

  const pushCand = (c: BeamTokenCandidate) => {
    const canonicalSurface = c.surface.replace(/\u0651([\u064B-\u0650\u0652])/g, '$1\u0651');
    const normalizedCand =
      canonicalSurface === c.surface ? c : { ...c, surface: canonicalSurface };
    const exactSkeleton = normalizeSkeleton(normalizedCand.surface) === rawSkeleton;
    const accAlifExt =
      !exactSkeleton && isIndefiniteAccusativeAlifExtension(normalizedCand, rawSkeleton);
    if (!exactSkeleton && !accAlifExt) return;
    if (!isCompatibleWithUserDiacritics(normalizedCand.surface, clean, accAlifExt)) return;
    const prev = seenSurface.get(normalizedCand.surface);
    if (!prev || normalizedCand.morphCost < prev.morphCost) {
      seenSurface.set(normalizedCand.surface, normalizedCand);
    }
  };

  // 1. Closed-class grammatical particles & Kāna/Inna operators (O(1))
  if (rawSkeleton in CLOSED_CLASS_VOCALIZATIONS) {
    for (const cc of CLOSED_CLASS_VOCALIZATIONS[rawSkeleton]) {
      pushCand(cc);
    }
  }

  // 2. O(1) Proper / Location / Common Nouns in corpus.proper_nouns
  const hasAl = rawSkeleton.startsWith('ال') && rawSkeleton.length >= 4;
  const bareWithoutAl = hasAl ? rawSkeleton.slice(2) : rawSkeleton;
  const pnHits = index.properBySkeleton.get(bareWithoutAl) ?? [];
  for (const pn of pnHits) {
    if (pn.surface.endsWith('ى') && !hasAl) {
      pushCand({
        surface: pn.surface,
        pos: 'N',
        case: 'Nom',
        gender: pn.gender,
        number: 'SG',
        definite: true,
        root: pn.root ?? 'NON-DERIVED',
        pattern: 'MAQSUR',
        morphCost: 0,
        isHuman: true,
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
      // fallback (+0.25) so fully vocalized FST/dictionary realizations strictly win.
      const commonMorphCost = /[\u064E-\u0650\u0652]/.test(pn.surface) ? 0 : 0.25;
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
    const isDerivedForm = a.form !== 'I';
    // When the user did not type a shadda, geminated broken plural فُعَّال (e.g. كُتَّاب)
    // carries a slight markedness cost (+0.05) relative to non-geminated attested singulars
    // (e.g. كِتَاب), while still beating unattested homographs (+0.15, e.g. طُلَّاب vs طِلَاب).
    const unwrittenGeminateBrokenPlural =
      !clean.includes('\u0651') && a.slot === 'broken_plural' && a.pattern === 'فُعَّال';
    const baseMorphCost =
      (isPassiveVerb ? 3.0 : 0) +
      (isDerivedPassiveParticiple ? 0.35 : 0) +
      (isDerivedForm ? 0.25 : 0) +
      (unwrittenGeminateBrokenPlural ? 0.05 : 0) +
      (a.clitics.proclitics.filter((p) => p.kind !== 'DEF').length * 0.2) +
      (enclitic ? 0.15 : 0);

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

      const isAttestedDerivedNominal =
        a.features.pos === 'N' &&
        isDerivedForm &&
        !isDerivedPassiveParticiple &&
        getSubsumptionChain(gen.surface, ontology).length > 0;
      const effectiveBaseMorphCost = isAttestedDerivedNominal
        ? Math.max(0, baseMorphCost - 0.25)
        : baseMorphCost;

      pushCand({
        surface: gen.surface,
        pos: a.features.pos,
        case: a.features.case,
        gender: a.features.gender,
        number: a.features.number,
        definite: Boolean(a.features.definite),
        root: a.root,
        pattern: a.pattern,
        morphCost: Number(effectiveBaseMorphCost.toFixed(2)),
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

  // Within-token nominal disambiguation: if a consonant skeleton (e.g. الطلاب) matches
  // an ontology-attested nominal concept (طُلَّاب ⊑ طَالِب ⊑ إِنْسَان), add a mild +0.15
  // markedness cost to competing unattested nominal readings (e.g. rare فِعَال طِلَاب)
  // without skewing Verb vs Noun AMBIGUOUS_TIE candidates.
  const hasAttestedNominal = candidates.some(
    (c) => c.pos === 'N' && getSubsumptionChain(c.surface, ontology).length > 0
  );
  if (hasAttestedNominal) {
    for (const c of candidates) {
      if (c.pos === 'N' && getSubsumptionChain(c.surface, ontology).length === 0) {
        c.morphCost = Number((c.morphCost + 0.15).toFixed(2));
      }
    }
  }

  // Sort by morphological markedness cost and cap per-token beam cleanly
  candidates.sort((a, b) => a.morphCost - b.morphCost || a.surface.localeCompare(b.surface));

  // Keep best candidates per (pos, case, gender, number, definite, isConstructBare) bucket, max 12 per token
  const bucketed: BeamTokenCandidate[] = [];
  const bucketCount = new Map<string, number>();
  for (const c of candidates) {
    const bKey = `${c.pos}|${c.case}|${c.gender}|${c.number}|${c.definite ? 1 : 0}|${c.isConstructBare ? 1 : 0}`;
    const cnt = bucketCount.get(bKey) ?? 0;
    if (cnt >= 2) continue;
    bucketCount.set(bKey, cnt + 1);
    bucketed.push(c);
    if (bucketed.length >= 14) break;
  }

  return bucketed;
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
    if (a.pos === 'V' && b.pos === 'N' && b.case === 'Nom') return true;
    // Nominal IS_A or Naʿt: N(Nom) + N(Nom) (Classical Arabic forbids bare indefinite Mubtada + definite Khabar)
    if (a.pos === 'N' && b.pos === 'N') {
      if (
        a.case === 'Nom' &&
        b.case === 'Nom' &&
        !a.isConstructBare &&
        !b.isConstructBare &&
        (a.definite || !b.definite)
      ) {
        return true;
      }
      // Iḍāfah construct: bare indefinite construct N + N(Gen)
      if (!a.definite && a.isConstructBare && b.case === 'Gen' && !b.isConstructBare) return true;
    }
    return false;
  }

  if (n === 3) {
    const [a, b, c] = combo;
    // Verbal VSO / VOS: V + N + N (one Nom, one Acc; or Maqsur whose Nom/Acc are identical)
    if (a.pos === 'V' && b.pos === 'N' && c.pos === 'N') {
      if (b.isConstructBare || c.isConstructBare) return false;
      const bCanNom = b.case === 'Nom' || b.pattern === 'MAQSUR';
      const bCanAcc = b.case === 'Acc' || b.pattern === 'MAQSUR';
      const cCanNom = c.case === 'Nom' || c.pattern === 'MAQSUR';
      const cCanAcc = c.case === 'Acc' || c.pattern === 'MAQSUR';
      return (bCanNom && cCanAcc) || (bCanAcc && cCanNom);
    }
    // Prepositional clause: N(Nom) + P + N(Gen)
    if (a.pos === 'N' && b.pos === 'P' && c.pos === 'N') {
      return a.case === 'Nom' && !a.isConstructBare && c.case === 'Gen' && !c.isConstructBare;
    }
    // Kāna / Inna: OP + N + N
    if (a.pos === 'OP' && b.pos === 'N' && c.pos === 'N') {
      if (a.pattern === 'KANA_OP') {
        return b.case === 'Nom' && c.case === 'Acc' && !b.isConstructBare && !c.isConstructBare;
      }
      if (a.pattern === 'INNA_OP') {
        return b.case === 'Acc' && c.case === 'Nom' && !b.isConstructBare && !c.isConstructBare;
      }
    }
    // 3-token Nominal with Iḍāfah or Naʿt subject: N + N + N(Nom)
    if (a.pos === 'N' && b.pos === 'N' && c.pos === 'N') {
      const idafahSubj = !a.definite && a.isConstructBare && a.case === 'Nom' && b.case === 'Gen' && c.case === 'Nom';
      const natSubj = a.case === 'Nom' && b.case === 'Nom' && a.definite === b.definite && c.case === 'Nom';
      return idafahSubj || natSubj;
    }
    return false;
  }

  if (n === 4) {
    const [a, b, c, d] = combo;
    // Negated verbal: NEG + V + N + N
    if (a.pos === 'NEG' && b.pos === 'V' && c.pos === 'N' && d.pos === 'N') {
      return (c.case === 'Nom' && d.case === 'Acc') || (c.case === 'Acc' && d.case === 'Nom');
    }
    // V + N(Nom) + P + N(Gen)
    if (a.pos === 'V' && b.pos === 'N' && c.pos === 'P' && d.pos === 'N') {
      return b.case === 'Nom' && d.case === 'Gen';
    }
    return true;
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

  const perTokenCandidates = rawTokens.map((tok) =>
    generateTokenVocalizations(tok, corpus, ontology)
  );
  const tokenCandidateCounts = perTokenCandidates.map((c) => c.length);
  const totalLatticeSize = tokenCandidateCounts.reduce((acc, c) => acc * Math.max(c, 1), 1);

  const missingIdx = perTokenCandidates.findIndex((c) => c.length === 0);
  if (missingIdx !== -1) {
    return {
      status: 'HALT',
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

  // Build slot-compatible candidate combinations ordered by exact morphological lower bound
  const MAX_COLLECT_COMBOS = 96;
  const candidateCombos: Array<{ combo: BeamTokenCandidate[]; lowerMorph: number }> = [];

  const buildCombos = (depth: number, current: BeamTokenCandidate[], lowerMorph: number) => {
    if (candidateCombos.length >= MAX_COLLECT_COMBOS) return;
    if (depth === perTokenCandidates.length) {
      if (isPlausibleSlotCombo(current)) {
        candidateCombos.push({ combo: [...current], lowerMorph });
      }
      return;
    }
    for (const cand of perTokenCandidates[depth]) {
      current.push(cand);
      const effC = cand.isConstructBare ? Math.max(0, cand.morphCost - 0.05) : cand.morphCost;
      buildCombos(depth + 1, current, lowerMorph + effC);
      current.pop();
      if (candidateCombos.length >= MAX_COLLECT_COMBOS) return;
    }
  };
  buildCombos(0, [], 0);
  candidateCombos.sort((a, b) => a.lowerMorph - b.lowerMorph);

  // Score plausible vocalized sentences through the Tropical Semiring Verifier
  // with exact Branch-and-Bound pruning (every verified sentence has minCost >= 1).
  const survivors: TiedReading[] = [];
  const seenSent = new Set<string>();
  let evaluatedReadings = 0;
  let bestTotalCost = Infinity;
  const MAX_EVALUATIONS = 28;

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
      // Allow bare-construct Iḍāfah (`عِلْمُ الطَّالِبِ`) to tie cleanly with active VSO (`عَلِمَ الطَّالِبُ`)
      const effectiveMorph =
        ver.winner.order === 'PHRASE_IDAFAH'
          ? combo.reduce((sum, c) => sum + (c.isConstructBare ? c.morphCost - 0.05 : c.morphCost), 0)
          : morphSum;

      const totalCost = Number((ver.minCost + effectiveMorph).toFixed(3));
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
    return {
      status: 'HALT',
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
      haltReason: `Tropical Ambiguity Beam HALT: all ${Math.max(totalLatticeSize, evaluatedReadings)} candidate vocalizations pruned to +∞ (grammatical or humanness agreement violation).`,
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
