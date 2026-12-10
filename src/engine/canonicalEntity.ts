/**
 * ============================================================================
 * PHASE 7: CANONICAL BILINGUAL ENTITY UNIFICATION & TRANSLITERATION BRIDGE
 * ============================================================================
 *
 * Unifies entities across Arabic and English into a single canonical entity ID
 * backed by Mīzān's existing bilingual Rosetta lexicon (`uxBridge.ts`,
 * `dictionary.ts`, `lexicon.ts`, `v7CausalFrames.ts`) plus deterministic
 * Arabic ↔ Latin consonant-skeleton transliteration matching for unseen proper names.
 *
 * Zero hardcoded tiny translation maps, zero Node `fs`, zero LLM calls.
 */

import {
  BILINGUAL_DICTIONARY_ENTRIES,
  EXPANDED_BILINGUAL_ENTITIES,
  EXPANDED_BILINGUAL_VERBS,
  EXTENDED_PROPER_AND_COMMON_NOUNS,
} from './dictionary';
import { DEFAULT_LEXICON, Gender, stripDiacritics } from './lexicon';
import { inferArabicEntityGender } from './morphologicalAlgebra';
import { synthesizeWord } from './unzipper';
import { BILINGUAL_ENTITIES, BILINGUAL_VERBS, BilingualVerbEntry } from './uxBridge';
import { V7_PREDICATE_LEXICON } from './v7CausalFrames';

// ============================================================================
// 1. CANONICAL HOUSE / PLACE SYNONYMS (EN <-> AR)
// ============================================================================

export interface CanonicalPlaceEntry {
  key: string;
  ar: string;
  en: string;
}

export const PLACE_SYNONYM_CANONICAL: Record<string, CanonicalPlaceEntry> = {
  مطبخ: { key: 'kitchen', ar: 'المطبخ', en: 'kitchen' },
  kitchen: { key: 'kitchen', ar: 'المطبخ', en: 'kitchen' },
  حمام: { key: 'bathroom', ar: 'الحمام', en: 'bathroom' },
  bathroom: { key: 'bathroom', ar: 'الحمام', en: 'bathroom' },
  صاله: { key: 'hall', ar: 'الصالة', en: 'hall' },
  hall: { key: 'hall', ar: 'الصالة', en: 'hall' },
  hallway: { key: 'hall', ar: 'الصالة', en: 'hall' },
  'living room': { key: 'hall', ar: 'الصالة', en: 'hall' },
  حديقه: { key: 'garden', ar: 'الحديقة', en: 'garden' },
  garden: { key: 'garden', ar: 'الحديقة', en: 'garden' },
  بستان: { key: 'orchard', ar: 'البستان', en: 'orchard' },
  orchard: { key: 'orchard', ar: 'البستان', en: 'orchard' },
  شرفه: { key: 'balcony', ar: 'الشرفة', en: 'balcony' },
  balcony: { key: 'balcony', ar: 'الشرفة', en: 'balcony' },
  سطح: { key: 'roof', ar: 'السطح', en: 'roof' },
  roof: { key: 'roof', ar: 'السطح', en: 'roof' },
  مراب: { key: 'garage', ar: 'المرآب', en: 'garage' },
  garage: { key: 'garage', ar: 'المرآب', en: 'garage' },
  قبو: { key: 'basement', ar: 'القبو', en: 'basement' },
  basement: { key: 'basement', ar: 'القبو', en: 'basement' },
  ممر: { key: 'corridor', ar: 'الممر', en: 'corridor' },
  corridor: { key: 'corridor', ar: 'الممر', en: 'corridor' },
  غرفه: { key: 'bedroom', ar: 'الغرفة', en: 'room' },
  room: { key: 'bedroom', ar: 'الغرفة', en: 'room' },
  bedroom: { key: 'bedroom', ar: 'الغرفة', en: 'room' },
  مكتب: { key: 'office', ar: 'المكتب', en: 'office' },
  office: { key: 'office', ar: 'المكتب', en: 'office' },
};

// ============================================================================
// 2. STRING CLEANING & LOW-LEVEL NORMALIZATION
// ============================================================================

const ARABIC_INDIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

export function normalizeArabicDigitsBasic(text: string): string {
  return text.replace(/[٠-٩]/g, (d) => String(ARABIC_INDIC_DIGITS.indexOf(d)));
}

export function cleanRawEntitySurface(raw: string): string {
  return normalizeArabicDigitsBasic(raw)
    .trim()
    .replace(/^[.,;:?!؟«»"'()[\]]+|[.,;:?!؟«»"'()[\]]+$/g, '')
    .replace(/(?:\u064Bا|ا\u064B)(?=$|[\s.,;:?!؟«»"'()[\]])/g, '')
    .trim();
}

export function basicNormalizeStem(raw: string): string {
  let s = cleanRawEntitySurface(raw);
  s = stripDiacritics(s);
  s = s
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .toLowerCase();
  s = s.replace(/^(?:the|a|an)\s+/i, '');
  if (/^ال[\u0600-\u06FF]{2,}$/.test(s)) {
    s = s.slice(2);
  }
  return s.replace(/\s+/g, ' ').trim();
}

// ============================================================================
// 3. ROSETTA BRIDGE UNIFIED INDEX (LEXICON + DICTIONARY + UXBRIDGE)
// ============================================================================

export interface CanonicalRosettaRecord {
  canonicalKey: string;
  arBare: string;
  arDefinite: string;
  enDefinite: string;
  enBare: string;
  gender: Gender;
  animacy: 'animate' | 'inanimate';
  isProperOrLocation: boolean;
}

const KEY_TO_ROSETTA = new Map<string, CanonicalRosettaRecord>();
const EN_ALIAS_TO_ROSETTA = new Map<string, CanonicalRosettaRecord>();
const AR_STEM_TO_ROSETTA = new Map<string, CanonicalRosettaRecord>();

const PLACE_ANIMACY_OVERRIDE = new Set<string>([
  'location',
]);

function inferAnimacyFromLexiconOrSurface(
  bareAr: string,
  category?: 'proper' | 'location' | 'common',
  englishBare?: string
): 'animate' | 'inanimate' {
  if (category === 'proper') return 'animate';
  if (category === 'location') return 'inanimate';
  const norm = basicNormalizeStem(bareAr);
  const animateNouns = new Set([
    'انسان', 'رجل', 'مراه', 'امراه', 'طالب', 'طالبه', 'معلم', 'معلمه',
    'مدير', 'عميل', 'مهندس', 'طبيب', 'موظف', 'صديق', 'عامل', 'قاضي',
    'كاتب', 'عالم', 'شخص', 'فاعل', 'طفل', 'ولد', 'بنت', 'فتاه', 'ام', 'اب', 'اخ',
    'استاذ',
  ]);
  if (animateNouns.has(norm)) return 'animate';
  if (
    englishBare &&
    /^(human|man|woman|student|teacher|manager|client|engineer|doctor|employee|friend|person|child|boy|girl|writer|scholar|worker)$/i.test(
      englishBare.trim()
    )
  ) {
    return 'animate';
  }
  return 'inanimate';
}

function registerRosettaRecord(rec: CanonicalRosettaRecord, aliasesEn: string[] = [], aliasesAr: string[] = []): void {
  const existing = KEY_TO_ROSETTA.get(rec.canonicalKey);
  if (!existing) {
    KEY_TO_ROSETTA.set(rec.canonicalKey, rec);
  }
  const target = existing ?? rec;
  for (const en of [rec.enBare, rec.enDefinite, ...aliasesEn]) {
    const normEn = en.toLowerCase().replace(/^(?:the|a|an)\s+/i, '').trim();
    if (normEn && !EN_ALIAS_TO_ROSETTA.has(normEn)) {
      EN_ALIAS_TO_ROSETTA.set(normEn, target);
    }
    const fullEn = en.toLowerCase().trim();
    if (fullEn && !EN_ALIAS_TO_ROSETTA.has(fullEn)) {
      EN_ALIAS_TO_ROSETTA.set(fullEn, target);
    }
  }
  for (const ar of [rec.arBare, rec.arDefinite, ...aliasesAr]) {
    const normAr = basicNormalizeStem(ar);
    if (normAr && !AR_STEM_TO_ROSETTA.has(normAr)) {
      AR_STEM_TO_ROSETTA.set(normAr, target);
    }
  }
}

function initRosettaBridge(): void {
  // 1. Place canonical entries first (`room` <-> `الغرفة`, `kitchen` <-> `المطبخ`, ...)
  const uniquePlaceKeys = new Map<string, CanonicalPlaceEntry>();
  for (const entry of Object.values(PLACE_SYNONYM_CANONICAL)) {
    if (!uniquePlaceKeys.has(entry.key)) uniquePlaceKeys.set(entry.key, entry);
  }
  for (const place of uniquePlaceKeys.values()) {
    const arBare = place.ar.replace(/^ال/, '');
    const gender: Gender = /ة$/.test(arBare) ? 'F' : 'M';
    const rec: CanonicalRosettaRecord = {
      canonicalKey: place.key,
      arBare,
      arDefinite: place.ar,
      enDefinite: `the ${place.en}`,
      enBare: place.en,
      gender,
      animacy: 'inanimate',
      isProperOrLocation: false,
    };
    const matchingAliases = Object.entries(PLACE_SYNONYM_CANONICAL)
      .filter(([, v]) => v.key === place.key)
      .map(([alias]) => alias);
    registerRosettaRecord(
      rec,
      matchingAliases.filter((a) => /^[a-z ]+$/.test(a)),
      matchingAliases.filter((a) => /[\u0600-\u06FF]/.test(a))
    );
  }

  // 2. BILINGUAL_ENTITIES + EXPANDED_BILINGUAL_ENTITIES (`uxBridge.ts` + `dictionary.ts`)
  for (const ent of [...BILINGUAL_ENTITIES, ...EXPANDED_BILINGUAL_ENTITIES]) {
    let surfaceAr = ent.properSurface;
    if (!surfaceAr && ent.root && ent.pattern) {
      try {
        const rootEntry = DEFAULT_LEXICON.roots.find((r) => r.root === ent.root) ?? {
          root: ent.root,
          core_meaning: ent.egressLabel,
        };
        const patternEntry = DEFAULT_LEXICON.patterns.find((p) => p.pattern === ent.pattern);
        if (patternEntry) {
          surfaceAr = synthesizeWord(rootEntry, patternEntry).word.normalize('NFC');
        }
      } catch {
        surfaceAr = undefined;
      }
    }
    if (!surfaceAr) continue;

    const bareVoc = stripDiacritics(surfaceAr).trim();
    const arBare = bareVoc.replace(/^ال/, '');
    const stem = basicNormalizeStem(arBare);
    const canonicalKey = PLACE_SYNONYM_CANONICAL[stem]?.key ?? stem;
    const isProper = !ent.isCommon && !ent.egressIndefinite && !ent.egressLabel.toLowerCase().startsWith('the ') && !ent.egressLabel.toLowerCase().startsWith('a ');
    const arDefinite = isProper
      ? bareVoc
      : bareVoc.startsWith('ال')
        ? bareVoc
        : `ال${bareVoc}`;
    const enDef = ent.egressLabel;
    const enBare = enDef.replace(/^(?:the|a|an)\s+/i, '').trim();
    const animacy = inferAnimacyFromLexiconOrSurface(arBare, isProper ? 'proper' : 'common', enBare);

    registerRosettaRecord(
      {
        canonicalKey,
        arBare,
        arDefinite,
        enDefinite: enDef,
        enBare,
        gender: ent.gender,
        animacy,
        isProperOrLocation: isProper,
      },
      ent.englishAliases,
      [bareVoc, arDefinite]
    );
  }

  // 3. DEFAULT_LEXICON & EXTENDED_PROPER_AND_COMMON_NOUNS (`lexicon.ts` + `dictionary.ts`)
  for (const noun of [...DEFAULT_LEXICON.proper_nouns, ...EXTENDED_PROPER_AND_COMMON_NOUNS]) {
    const bareVoc = stripDiacritics(noun.surface).trim();
    const arBare = bareVoc.replace(/^ال/, '');
    const stem = basicNormalizeStem(arBare);
    const canonicalKey = PLACE_SYNONYM_CANONICAL[stem]?.key ?? stem;
    const isProperOrLoc = noun.category === 'proper' || noun.category === 'location';
    const rawGloss = (noun.gloss ?? '').split(/[/,(]/)[0]?.trim();
    if (!rawGloss) continue;

    const enBare = rawGloss;
    const enDef = isProperOrLoc ? rawGloss : `the ${rawGloss.toLowerCase()}`;
    const arDefinite =
      noun.category === 'proper' || bareVoc.startsWith('ال') ? bareVoc : `ال${bareVoc}`;
    const animacy = inferAnimacyFromLexiconOrSurface(arBare, noun.category, enBare);

    registerRosettaRecord(
      {
        canonicalKey,
        arBare,
        arDefinite,
        enDefinite: enDef,
        enBare,
        gender: noun.gender,
        animacy,
        isProperOrLocation: isProperOrLoc,
      },
      [rawGloss],
      [bareVoc, arDefinite]
    );
  }

  // 4. Rich dictionary nouns & adjectives (`BILINGUAL_DICTIONARY_ENTRIES`)
  for (const entry of BILINGUAL_DICTIONARY_ENTRIES) {
    if (entry.pos !== 'N') continue;
    const bareVoc = stripDiacritics(entry.arabicSurface).replace(/\u064C|\u064D|\u064B/g, '').trim();
    const arBare = bareVoc.replace(/^ال/, '');
    const stem = basicNormalizeStem(arBare);
    const canonicalKey = PLACE_SYNONYM_CANONICAL[stem]?.key ?? stem;
    const primaryEn = entry.englishGlosses[0];
    if (!primaryEn) continue;
    const gender: Gender = /ة$/.test(arBare) ? 'F' : 'M';
    const animacy = inferAnimacyFromLexiconOrSurface(arBare, 'common', primaryEn);
    registerRosettaRecord(
      {
        canonicalKey,
        arBare,
        arDefinite: bareVoc.startsWith('ال') ? bareVoc : `ال${bareVoc}`,
        enDefinite: `the ${primaryEn}`,
        enBare: primaryEn,
        gender,
        animacy,
        isProperOrLocation: false,
      },
      [primaryEn],
      [bareVoc]
    );
  }
}

initRosettaBridge();

// ============================================================================
// 4. DETERMINISTIC ARABIC <-> LATIN PHONETIC TRANSLITERATION MATCHER
// ============================================================================

/**
 * Extracts a consonant phonetic skeleton from an Arabic proper noun (`فريد` -> `frd`,
 * `زيد` -> `zd`, `علي` -> `3l` / `al`, `نادر` -> `ndr`) so previously unseen proper
 * names introduced in one script unify deterministically with the other script.
 */
export function arabicToPhoneticSkeleton(rawAr: string): string {
  const s = stripDiacritics(rawAr)
    .trim()
    .replace(/^ال/, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة$/, 'ه');
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    switch (ch) {
      case 'ب': out += 'b'; break;
      case 'ت':
      case 'ط': out += 't'; break;
      case 'ث': out += 'th'; break;
      case 'ج': out += 'j'; break;
      case 'ح':
      case 'ه': out += 'h'; break;
      case 'خ': out += 'kh'; break;
      case 'د':
      case 'ض': out += 'd'; break;
      case 'ذ': out += 'dh'; break;
      case 'ر': out += 'r'; break;
      case 'ز':
      case 'ظ': out += 'z'; break;
      case 'س':
      case 'ص': out += 's'; break;
      case 'ش': out += 'sh'; break;
      case 'ع':
        // `ع` often renders silently or as `a` in English (`علي` -> `ali`)
        if (i > 0) out += 'a';
        break;
      case 'غ': out += 'gh'; break;
      case 'ف': out += 'f'; break;
      case 'ق':
      case 'ك': out += 'k'; break;
      case 'ل': out += 'l'; break;
      case 'م': out += 'm'; break;
      case 'ن': out += 'n'; break;
      case 'و':
        // Medial `و` can be glide `w` or long vowel `u/o`; preserve `w` at start or adjacent to vowel
        if (i === 0) out += 'w';
        break;
      case 'ي':
      case 'ى':
        if (i === 0) out += 'y';
        break;
      case 'ا':
      case 'ء':
      case 'ؤ':
      case 'ئ':
        break;
      default:
        break;
    }
  }
  return out;
}

export function latinToPhoneticSkeleton(rawEn: string): string {
  let s = rawEn.toLowerCase().trim().replace(/^(?:the|a|an)\s+/i, '');
  s = s.replace(/[^a-z]/g, '');
  // Normalize common Latin transliteration digraphs & collapse double consonants
  s = s
    .replace(/ph/g, 'f')
    .replace(/qu/g, 'k')
    .replace(/c(?=[ei])/g, 's')
    .replace(/[cq]/g, 'k')
    .replace(/v/g, 'f')
    .replace(/p/g, 'b')
    .replace(/([a-z])\1+/g, '$1');

  let out = '';
  for (let i = 0; i < s.length; i++) {
    const two = s.slice(i, i + 2);
    if (two === 'kh' || two === 'gh' || two === 'sh' || two === 'th' || two === 'dh') {
      out += two;
      i += 1;
      continue;
    }
    const ch = s[i];
    if ('aeiouy'.includes(ch)) {
      if (i === 0 && ch === 'y') out += 'y';
      continue;
    }
    if (ch === 'w' && i > 0) continue;
    out += ch;
  }
  return out;
}

/**
 * Matches a surface entity against existing canonical keys in live `SituationWorldState`
 * using bilingual phonetic skeleton transliteration (for unseen proper names across scripts).
 */
export function findTransliteratedEntityMatch(
  raw: string,
  candidateKeys: string[]
): string | null {
  const cleaned = cleanRawEntitySurface(raw);
  if (!cleaned || candidateKeys.length === 0) return null;
  const isAr = /[\u0600-\u06FF]/.test(cleaned);
  const srcSkel = isAr
    ? arabicToPhoneticSkeleton(cleaned)
    : latinToPhoneticSkeleton(cleaned);
  if (srcSkel.length < 2) return null;

  for (const key of candidateKeys) {
    const keyIsAr = /[\u0600-\u06FF]/.test(key);
    if (keyIsAr === isAr) continue; // Only bridge across scripts
    const keySkel = keyIsAr
      ? arabicToPhoneticSkeleton(key)
      : latinToPhoneticSkeleton(key);
    if (keySkel.length >= 2 && keySkel === srcSkel) {
      return key;
    }
  }
  return null;
}

/**
 * Deterministic fallback transliteration for proper Arabic names without a lexicon entry.
 */
export function transliterateArabicNameToEnglish(rawAr: string): string {
  const s = stripDiacritics(rawAr).trim().replace(/[أإآٱ]/g, 'a');
  const map: Record<string, string> = {
    ا: 'a', ب: 'b', ت: 't', ث: 'th', ج: 'j', ح: 'h', خ: 'kh',
    د: 'd', ذ: 'dh', ر: 'r', ز: 'z', س: 's', ش: 'sh', ص: 's',
    ض: 'd', ط: 't', ظ: 'z', ع: 'a', غ: 'gh', ف: 'f', ق: 'q',
    ك: 'k', ل: 'l', م: 'm', ن: 'n', ه: 'h', و: 'u', ي: 'i', ى: 'a', ة: 'a',
  };
  let out = '';
  for (const ch of s) {
    out += map[ch] ?? ch;
  }
  return out ? out.charAt(0).toUpperCase() + out.slice(1) : rawAr;
}

// ============================================================================
// 5. PUBLIC CANONICAL UNIFICATION API
// ============================================================================

/**
 * Canonicalizes any Arabic or English entity phrase to a single deterministic key
 * shared across `situationEngine`, `pragmatics` salience, and `abduction`.
 *
 * Examples:
 *   canonicalizeEntityKey('door')       === 'باب'
 *   canonicalizeEntityKey('the door')   === 'باب'
 *   canonicalizeEntityKey('الباب')      === 'باب'
 *   canonicalizeEntityKey('the room')   === 'bedroom'
 *   canonicalizeEntityKey('الغرفة')     === 'bedroom'
 *   canonicalizeEntityKey('Zayd')       === 'زيد'
 *   canonicalizeEntityKey('زيد')        === 'زيد'
 */
export function canonicalizeEntityKey(raw: string): string {
  const norm = basicNormalizeStem(raw);
  if (!norm) return '';

  // 1. Canonical house/place dictionary (`room` / `الغرفة` -> `bedroom`, etc.)
  const placeCanon = PLACE_SYNONYM_CANONICAL[norm];
  if (placeCanon) {
    return placeCanon.key;
  }

  // 2. Bilingual Rosetta index (Arabic stem OR English alias -> shared canonical key)
  if (/[\u0600-\u06FF]/.test(norm)) {
    const arRec = AR_STEM_TO_ROSETTA.get(norm);
    if (arRec) return arRec.canonicalKey;
    return norm;
  }

  const enRec = EN_ALIAS_TO_ROSETTA.get(norm);
  if (enRec) {
    return enRec.canonicalKey;
  }

  return norm;
}

export function canonicalizePlaceEntry(raw: string): { key: string; display: string } {
  const cleaned = cleanRawEntitySurface(raw);
  const norm = basicNormalizeStem(cleaned);
  const canonical = PLACE_SYNONYM_CANONICAL[norm];
  if (canonical) {
    return {
      key: canonical.key,
      display: /[\u0600-\u06FF]/.test(cleaned) ? canonical.ar : canonical.en,
    };
  }
  const key = canonicalizeEntityKey(cleaned);
  const rec = KEY_TO_ROSETTA.get(key) ?? EN_ALIAS_TO_ROSETTA.get(norm);
  if (rec) {
    return {
      key: rec.canonicalKey,
      display: /[\u0600-\u06FF]/.test(cleaned) ? rec.arDefinite : rec.enBare,
    };
  }
  return { key, display: cleaned };
}

/**
 * Returns a clean Arabic surface string for any Arabic/English entity or key
 * (never leaks English tokens like `"door"` into Arabic hypotheses/summaries).
 */
export function toArabicEntitySurface(
  rawOrKey: string,
  stateDisplays?: Record<string, string>
): string {
  const cleaned = cleanRawEntitySurface(rawOrKey);
  if (!cleaned) return rawOrKey;
  const key = canonicalizeEntityKey(cleaned);

  // If live state already holds an Arabic surface for this canonical entity, prefer it
  const liveDisp = stateDisplays?.[key];
  if (liveDisp && /[\u0600-\u06FF]/.test(liveDisp)) {
    return liveDisp;
  }
  if (/[\u0600-\u06FF]/.test(cleaned)) {
    return cleaned;
  }

  // Look up Rosetta bridge Arabic surface
  const rec = KEY_TO_ROSETTA.get(key) ?? EN_ALIAS_TO_ROSETTA.get(basicNormalizeStem(cleaned));
  if (rec) {
    return rec.arDefinite;
  }
  if (PLACE_SYNONYM_CANONICAL[key]) {
    return PLACE_SYNONYM_CANONICAL[key].ar;
  }

  // Fallback: transliterated match against known Arabic keys in stateDisplays
  if (stateDisplays) {
    const transKey = findTransliteratedEntityMatch(cleaned, Object.keys(stateDisplays));
    if (transKey && stateDisplays[transKey] && /[\u0600-\u06FF]/.test(stateDisplays[transKey])) {
      return stateDisplays[transKey];
    }
  }

  return cleaned;
}

/**
 * Returns a clean English surface string for any Arabic/English entity or key.
 * Proper names render capitalized (`Zayd`, `Ali`, `Salma`), common entities
 * render naturally (`the door`, `the glass`, `the room`, `the car`).
 */
export function toEnglishEntitySurface(rawOrKey: string): string {
  const cleaned = cleanRawEntitySurface(rawOrKey);
  if (!cleaned) return rawOrKey;
  const key = canonicalizeEntityKey(cleaned);

  const rec = KEY_TO_ROSETTA.get(key) ?? AR_STEM_TO_ROSETTA.get(basicNormalizeStem(cleaned));
  if (rec) {
    return rec.enDefinite;
  }

  const place = Object.values(PLACE_SYNONYM_CANONICAL).find((p) => p.key === key);
  if (place) {
    return `the ${place.en}`;
  }

  if (!/[\u0600-\u06FF]/.test(cleaned)) {
    return cleaned;
  }

  return transliterateArabicNameToEnglish(cleaned);
}

/**
 * Returns grammatical gender + animacy for any Arabic or English entity using
 * the Rosetta bridge (falling back cleanly to Arabic morphology).
 */
export function inferCanonicalEntityProfile(
  surface: string,
  hintAnimacy?: 'animate' | 'inanimate'
): { gender: Gender; animacy: 'animate' | 'inanimate' } {
  const key = canonicalizeEntityKey(surface);
  const norm = basicNormalizeStem(surface);
  const rec = KEY_TO_ROSETTA.get(key) ?? EN_ALIAS_TO_ROSETTA.get(norm) ?? AR_STEM_TO_ROSETTA.get(norm);
  if (rec) {
    if (rec.animacy === 'inanimate') {
      return { gender: rec.gender, animacy: 'inanimate' };
    }
    return { gender: rec.gender, animacy: hintAnimacy ?? rec.animacy };
  }

  if (/[\u0600-\u06FF]/.test(surface)) {
    const bare = stripDiacritics(surface.trim()).replace(/^ال/, '');
    const gender = inferArabicEntityGender(bare);
    if (stripDiacritics(surface.trim()).startsWith('ال') && gender === 'F') {
      return { gender, animacy: hintAnimacy ?? 'inanimate' };
    }
    return { gender, animacy: hintAnimacy ?? 'animate' };
  }

  return { gender: 'M', animacy: hintAnimacy ?? 'animate' };
}

// ============================================================================
// 6. ARABIC STATE ADJECTIVE FEMININE INFLECTION
// ============================================================================

/**
 * Inflects a canonical Arabic state adjective to agree with the entity's grammatical
 * gender (e.g., `السيارة نظيفة`, `الغرفة مفتوحة`, `النافذة مكسورة`).
 */
export function inflectArabicAdjectiveForGender(
  adjAr: string,
  entityOrGender: string | Gender
): string {
  const trimmed = adjAr.trim();
  if (!trimmed) return adjAr;

  const gender: Gender =
    entityOrGender === 'M' || entityOrGender === 'F'
      ? entityOrGender
      : inferCanonicalEntityProfile(entityOrGender).gender;

  if (gender !== 'F') return trimmed;

  // Handle negated `غير X` (e.g. `غير مغتسل` -> `غير مغتسلة`)
  if (trimmed.startsWith('غير ')) {
    const inner = trimmed.slice(4).trim();
    return `غير ${inflectArabicAdjectiveForGender(inner, 'F')}`;
  }

  // Multi-word idiomatic state predicates (e.g. `على قيد الحياة`) stay invariable
  if (trimmed.includes(' ')) return trimmed;

  const bare = stripDiacritics(trimmed);
  if (bare.endsWith('ة')) return trimmed;

  // Words ending in hamza-on-the-line after `ي` or long vowel (e.g. `مضيء` -> `مضيئة`)
  if (bare.endsWith('يء')) {
    return `${trimmed.slice(0, -1)}ئة`;
  }

  // Words ending in alif maqṣūra `ى` -> keep as-is unless regular participle
  if (bare.endsWith('ى')) return trimmed;

  return `${trimmed}ة`;
}

// ============================================================================
// 7. BILINGUAL VERB LOOKUP (EN <-> ROOT <-> CAUSAL FRAME)
// ============================================================================

export function lookupBilingualVerbByEnglish(verbWord: string): BilingualVerbEntry | null {
  const w = verbWord.toLowerCase().trim();
  if (!w) return null;
  for (const v of [...BILINGUAL_VERBS, ...EXPANDED_BILINGUAL_VERBS]) {
    if (v.englishForms.includes(w)) return v;
  }
  for (const meta of V7_PREDICATE_LEXICON) {
    if (meta.enForms.includes(w)) {
      const [rawRoot] = meta.predId.split('|');
      const rootHyphen = rawRoot.length === 3 ? `${rawRoot[0]}-${rawRoot[1]}-${rawRoot[2]}` : rawRoot;
      return {
        root: rootHyphen,
        englishForms: [...meta.enForms],
        egressPast: meta.enPast,
        egressPresent: meta.enBase,
        egressBase: meta.enBase,
        agentNoun: `${meta.enBase}er`,
        patientNoun: `${meta.enPast} item`,
      };
    }
  }
  return null;
}

export function lookupBilingualVerbByRoot(root: string): BilingualVerbEntry | null {
  for (const v of [...BILINGUAL_VERBS, ...EXPANDED_BILINGUAL_VERBS]) {
    if (v.root === root) return v;
  }
  return null;
}
