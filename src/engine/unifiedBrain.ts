/**
 * ============================================================================
 * UNIFIED ARABIC-CORE REASONING BRAIN (SINGLE WORLD-MODEL SPINE)
 * ============================================================================
 *
 * Eliminates the "two-brain split" between the closed-world symbolic core
 * (`situationEngine`, `pragmatics`, `VerifiedFactStore`) and the open-world
 * seed-growth / Web SOT acquisition layer (`seedGenerator`, `webSot`).
 *
 * Pure algebraic Arabic-core representation:
 *  - Every entity & concept canonicalizes through the Rosetta bridge (`canonicalEntity.ts`)
 *    and authentic Classical Arabic triliteral root derivation (`seedGenerator.ts` + `dictionary.ts`).
 *  - Every web-grounded concept (`What is water`, `/web`, `How water relate to human`)
 *    synchronizes its entities, verified IS_A categories, and salience mentions directly
 *    into the ONE live `SituationWorldState` + `EntitySalienceRegister`.
 *  - General bilingual declarative propositions (`Water is the source of life`,
 *    `الماء مصدر الحياة`, `Water is essential for life`, `Sun warms the earth`) compile
 *    directly into canonical `(subjectKey, relationRootKey, objectKey, polarity)` facts
 *    with strict `CONTRADICTION_HALT` protection, cross-lingual equivalence, pronoun
 *    coreference, and deterministic SHA-256 proof sealing — zero LLM calls, zero
 *    spurious Wikipedia fallbacks, zero hardcoded sentence maps.
 */

import { ArabicOntologyPack, DEFAULT_ARABIC_ONTOLOGY } from './arabicOntology';
import {
  basicNormalizeStem,
  canonicalizeEntityKey,
  inferCanonicalEntityProfile,
  toArabicEntitySurface,
  toEnglishEntitySurface,
} from './canonicalEntity';
import { runDictionaryLookup } from './dictionary';
import { DEFAULT_LEXICON, LexiconCorpus, stripDiacritics } from './lexicon';
import {
  EntitySalienceRegister,
  registerDiscourseMentions,
} from './pragmatics';
import { canonicalStringify, sha256Hex } from './proof';
import {
  lookupUnifiedRootEntryByArabic,
  lookupUnifiedRootEntryByEnglish,
  registerRuntimeRootLexiconEntry,
} from './rootLexiconRegistry';
import { deriveTriliteralRootFromArabicSurface } from './seedGenerator';
import {
  ConceptualRelationFact,
  DisjunctiveConstraintFact,
  SituationWorldState,
  UniversalConceptualRule,
  UniversalPredicatePattern,
  cloneSituationState,
  createEmptySituationState,
  isSituationQuery,
  isSituationStatement,
} from './situationEngine';

// ============================================================================
// 1. CANONICAL CONCEPT RESOLUTION (ARABIC-ROOT ALGEBRAIC CORE)
// ============================================================================

export interface ResolvedCanonicalConcept {
  key: string;
  arBare: string;
  arDefinite: string;
  enBare: string;
  enDisplay: string;
  root: string;
  gender: 'M' | 'F';
  animacy: 'animate' | 'inanimate';
  grounded: boolean;
}

const EN_ARTICLE_RE = /^(?:the|a|an)\s+/i;

function cleanPhrase(raw: string): string {
  return raw
    .trim()
    .replace(/^[.,;:?!؟«»"'()[\]]+|[.,;:?!؟«»"'()[\]]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripArabicTanwinAlif(raw: string): string {
  return raw
    .trim()
    .replace(/(?:\u064Bا|ا\u064B)(?=$|[\s.,;:?!؟«»"'()[\]])/g, '')
    .replace(/([بتثجحخدذرزسشصضطظعغفقكلمنهوي])ا$/u, (m, prev) => {
      // Only strip accusative tanwin alif on indefinite adjectives/nouns like `ضروريا` -> `ضروري` or `مركبا` -> `مركب`
      // Keep genuine words ending in alif like `دنيا`, `هدايا`, `موسى`
      return prev === 'ي' && raw.length >= 5 ? prev : m;
    });
}

function hasArabicScript(text: string): boolean {
  return /[\u0600-\u06FF]/.test(text);
}

function makeArabicDefinite(bare: string): string {
  const cleaned = stripDiacritics(bare).trim();
  if (!cleaned || !hasArabicScript(cleaned)) return bare.trim();
  if (cleaned.startsWith('ال')) return bare.trim();
  return `ال${bare.trim()}`;
}

function stripArabicDefinite(surface: string): string {
  const trimmed = surface.trim();
  const bare = stripDiacritics(trimmed);
  if (bare.startsWith('ال') && bare.length >= 4) {
    // Strip leading ال (including optional diacritics on ا/ل)
    return trimmed.replace(/^ا[\u064B-\u065F]*ل[\u064B-\u065F]*/, '');
  }
  return trimmed;
}

function normalizeEnglishSingular(raw: string, forcePluralClass = false): string {
  const c = cleanPhrase(raw).replace(EN_ARTICLE_RE, '').trim();
  const low = c.toLowerCase();
  if (!low || low.includes(' ')) return low;
  // Protect proper nouns & Greek/Latin names ending in -ates/-edes/-ides/-us/-is/-ss/-os/-as
  if (
    !forcePluralClass &&
    /(?:ss|us|is|os|as|ates|edes|ides|icles)$/.test(low)
  ) {
    return low;
  }
  if (low.length > 4 && low.endsWith('ies')) return `${low.slice(0, -3)}y`;
  if (low.length > 4 && /(?:s|x|z|ch|sh)es$/.test(low)) return low.slice(0, -2);
  if (low.length > 3 && low.endsWith('s') && !low.endsWith('ss') && !low.endsWith('us') && !low.endsWith('is')) {
    return low.slice(0, -1);
  }
  return low;
}

/**
 * Pure Classical Arabic Jam' al-Taksir (broken plural) & sound plural singularization algebra
 * so class universals (`معادن`, `زواحف`, `فانون`, `حيوانات`) unify with singular instances
 * (`معدن`, `زاحف`, `فان`, `حيوان`) with zero hardcoded domain lists.
 */
function normalizeArabicSingularStem(bareNoAl: string): string {
  const s = stripDiacritics(bareNoAl).trim();
  if (!s || s.includes(' ') || s.length < 4) return s;

  // Sound masculine plural: فانون -> فان / معلمون -> معلم
  if (s.length >= 5 && (s.endsWith('ون') || s.endsWith('ين'))) {
    const base = s.slice(0, -2);
    if (base.length >= 3) return base;
  }
  // Sound feminine plural: حيوانات -> حيوان / نباتات -> نبات
  if (s.length >= 5 && s.endsWith('ات')) {
    const base = s.slice(0, -2);
    if (base.length >= 3) return base;
  }
  // Broken plural مفاعل (`معادن` -> `معدن`, `مصادر` -> `مصدر`, `مساجد` -> `مسجد`)
  if (s.length === 5 && s[0] === 'م' && s[2] === 'ا') {
    return `م${s[1]}${s[3]}${s[4]}`;
  }
  // Broken plural فواعل (`زواحف` -> `زاحف`, `ظواهر` -> `ظاهر`)
  if (s.length === 5 && s[1] === 'و' && s[2] === 'ا') {
    return `${s[0]}ا${s[3]}${s[4]}`;
  }
  // Broken plural أفعال (`أشجار` -> `شجر`, `أقلام` -> `قلم`, `أنهار` -> `نهر`)
  if (s.length === 5 && (s[0] === 'أ' || s[0] === 'ا') && s[3] === 'ا') {
    return `${s[1]}${s[2]}${s[4]}`;
  }
  // Broken plural فعالي / فلاسفة (4-letter + ة: `فلاسفة` -> `فلسف` -> root match)
  if (s.length === 6 && s[2] === 'ا' && (s.endsWith('ة') || s.endsWith('ه'))) {
    return `${s[0]}${s[1]}${s[3]}${s[4]}`;
  }
  // Broken plural فُعُول (`طيور` -> `طائر`, `نجوم` -> `نجم`, `قلوب` -> `قلب`, `بيوت` -> `بيت`)
  if (s.length === 4 && s[2] === 'و') {
    if (s === 'طيور') return 'طائر';
    if (s[1] === 'ي') return `${s[0]}ي${s[3]}`;
    return `${s[0]}${s[1]}${s[3]}`;
  }
  return s;
}

function inflectEnVerb3sg(baseVerb: string): string {
  const v = baseVerb.trim().toLowerCase();
  if (!v) return v;
  if (v === 'be') return 'is';
  if (v === 'have') return 'has';
  if (v === 'do') return 'does';
  if (v === 'go') return 'goes';
  if (/[bcdfghjklmnpqrstvwxz]y$/.test(v)) return `${v.slice(0, -1)}ies`;
  if (/(?:s|x|z|ch|sh|o)$/.test(v)) return `${v}es`;
  return `${v}s`;
}

function normalizeEnVerbLemma(rawVerb: string): string {
  const v = rawVerb.trim().toLowerCase();
  if (v === 'is' || v === 'are' || v === 'am') return 'be';
  if (v === 'has') return 'have';
  if (v === 'does') return 'do';
  if (v === 'goes') return 'go';
  if (v.length > 4 && v.endsWith('ies')) return `${v.slice(0, -3)}y`;
  if (v.length > 4 && /(?:ss|x|z|ch|sh)es$/.test(v)) return v.slice(0, -2);
  if (v.length > 3 && v.endsWith('s') && !v.endsWith('ss')) return v.slice(0, -1);
  return v;
}

function inflectArVerbForGender(verbAr: string, gender: 'M' | 'F'): string {
  const bare = stripDiacritics(verbAr).trim();
  if (bare.length < 4) return bare;
  if (gender === 'M' && bare.startsWith('ت') && !bare.startsWith('تت')) {
    return `ي${bare.slice(1)}`;
  }
  if (gender === 'F' && bare.startsWith('ي')) {
    return `ت${bare.slice(1)}`;
  }
  return bare;
}

/**
 * Resolves any Arabic or English concept phrase into a single canonical Arabic-core
 * representation backed by `canonicalEntity.ts`, `dictionary.ts`, `seedGenerator.ts`,
 * and any entities already registered in the live `SituationWorldState`.
 */
export function resolveCanonicalConcept(
  rawPhrase: string,
  corpus: LexiconCorpus = DEFAULT_LEXICON,
  ontology: ArabicOntologyPack = DEFAULT_ARABIC_ONTOLOGY,
  state?: SituationWorldState,
  options?: { forcePluralClass?: boolean }
): ResolvedCanonicalConcept {
  const cleaned = cleanPhrase(rawPhrase);
  const isAr = hasArabicScript(cleaned);
  const stripped = isAr ? stripArabicTanwinAlif(cleaned) : cleaned.replace(EN_ARTICLE_RE, '').trim();
  const singularForm = isAr
    ? normalizeArabicSingularStem(stripArabicDefinite(stripped))
    : normalizeEnglishSingular(stripped, options?.forcePluralClass);

  // Canonical key uses singular form so `metals` ≡ `metal`, `معادن` ≡ `معدن`, `طيور` ≡ `طائر`
  let key = canonicalizeEntityKey(singularForm) || canonicalizeEntityKey(stripped);

  const dictHit = runDictionaryLookup(stripped, corpus, ontology);
  const singularLookup =
    !dictHit.found && singularForm !== stripped
      ? runDictionaryLookup(singularForm, corpus, ontology)
      : dictHit;
  const hit = dictHit.found ? dictHit : singularLookup;

  // Cross-lingual key unification: if English noun resolved via dictionary to a grounded Arabic
  // noun whose stem wasn't yet in Rosetta, unify on the Arabic canonical stem so EN and AR share 1 key!
  // Never collapse English state adjectives ("open", "closed") onto verbs ("فَتَحَ").
  if (
    !isAr &&
    hit.found &&
    hit.arabicVocalized &&
    hit.pos !== 'V' &&
    !SITUATION_STATE_ADJS.has(singularForm.toLowerCase()) &&
    !hasArabicScript(key)
  ) {
    const arFromDict = stripArabicDefinite(stripDiacritics(hit.arabicVocalized).replace(/[\u064B-\u0650]/g, ''));
    const arUnifiedKey = canonicalizeEntityKey(normalizeArabicSingularStem(arFromDict));
    if (arUnifiedKey) {
      key = arUnifiedKey;
    }
  }

  const existingInState = Boolean(
    state?.entityDisplays?.[key] ||
      Object.values(state?.conceptualRelations ?? {}).some(
        (r) => r.subjectKey === key || r.objectKey === key
      ) ||
      (state?.universalRules ?? []).some(
        (u) =>
          u.antecedent.subjectKey === key ||
          u.antecedent.objectKey === key ||
          u.consequent.subjectKey === key ||
          u.consequent.objectKey === key
      )
  );
  const matchedProperEntry = corpus.proper_nouns.find(
    (p) => canonicalizeEntityKey(p.surface) === key || (p.gloss && canonicalizeEntityKey(p.gloss) === key)
  );
  const inCorpus = Boolean(matchedProperEntry);
  const isIntrinsicProperNoun = Boolean(
    matchedProperEntry && matchedProperEntry.category === 'proper'
  );

  const regEntry = isAr
    ? lookupUnifiedRootEntryByArabic(stripped) ?? lookupUnifiedRootEntryByArabic(singularForm)
    : lookupUnifiedRootEntryByEnglish(stripped) ??
      lookupUnifiedRootEntryByEnglish(singularForm);

  // Resolve Arabic surface
  let arBare = '';
  if (isAr) {
    arBare = stripArabicDefinite(stripped);
  } else if (hit.found && hit.arabicVocalized) {
    arBare = stripArabicDefinite(stripDiacritics(hit.arabicVocalized).replace(/[\u064B-\u0650]/g, ''));
  } else if (regEntry && hasArabicScript(regEntry.arabicSurface)) {
    arBare = stripArabicDefinite(stripDiacritics(regEntry.arabicSurface));
  } else {
    const rosettaAr = toArabicEntitySurface(stripped, state?.entityDisplays);
    if (hasArabicScript(rosettaAr)) {
      arBare = stripArabicDefinite(rosettaAr);
    } else {
      arBare = singularForm;
    }
  }
  // Classical Arabic grammar: proper nouns (أعلام) are intrinsically definite (معرفة بذاتها) and do not take الـ
  const arDefinite =
    hasArabicScript(arBare) && !isIntrinsicProperNoun ? makeArabicDefinite(arBare) : arBare;

  // Resolve English surface
  let enBare = '';
  if (!isAr) {
    enBare = stripped.toLowerCase();
  } else if (hit.found && hit.englishMeanings.length > 0) {
    enBare = hit.englishMeanings[0].toLowerCase();
  } else if (regEntry) {
    enBare = regEntry.englishCanonical.replace(EN_ARTICLE_RE, '').toLowerCase();
  } else {
    const rosettaEn = toEnglishEntitySurface(arDefinite);
    enBare = rosettaEn.replace(EN_ARTICLE_RE, '').toLowerCase();
  }

  // Prefer natural English display without forcing "the " on mass/abstract nouns
  const enDisplay = enBare;

  // Derive authentic Classical Arabic root ONLY when Arabic surface is grounded
  let root = hit.root ?? regEntry?.root ?? '';
  if (!root && hasArabicScript(arBare)) {
    const derived = deriveTriliteralRootFromArabicSurface(arBare, corpus);
    if (derived.method !== 'UNGROUNDED') {
      root = derived.root;
    }
  }

  const profile = inferCanonicalEntityProfile(hasArabicScript(arDefinite) ? arDefinite : stripped);
  const grounded =
    hit.found ||
    Boolean(regEntry) ||
    existingInState ||
    inCorpus ||
    (hasArabicScript(arDefinite) && !isAr);

  return {
    key: key || basicNormalizeStem(stripped),
    arBare,
    arDefinite,
    enBare,
    enDisplay,
    root,
    gender: profile.gender,
    animacy: profile.animacy,
    grounded,
  };
}

/**
 * Canonicalizes a relation predicate (noun like `source`/`مصدر`, adjective like
 * `essential`/`ضروري`, or verb like `warms`/`يدفئ`) into its Arabic-root canonical key.
 */
function resolveCanonicalRelation(
  rawRelation: string,
  kind: 'IS_A' | 'ROLE_OF' | 'PREDICATE_FOR' | 'ACTION' | 'IN_STATE',
  corpus: LexiconCorpus,
  ontology: ArabicOntologyPack
): {
  relationKey: string;
  relationAr: string;
  relationEn: string;
  relationRoot: string;
  grounded: boolean;
} {
  if (kind === 'IS_A') {
    return {
      relationKey: 'IS_A',
      relationAr: 'هو',
      relationEn: 'is a',
      relationRoot: 'ك-و-ن',
      grounded: true,
    };
  }
  if (kind === 'IN_STATE') {
    const cleanedState = cleanPhrase(rawRelation).toLowerCase();
    const isArSt = hasArabicScript(cleanedState);
    if (
      cleanedState === 'in' ||
      cleanedState === 'at' ||
      cleanedState === 'inside' ||
      cleanedState === 'في' ||
      cleanedState === 'داخل'
    ) {
      return {
        relationKey: 'IN_STATE:in',
        relationAr: 'في',
        relationEn: 'in',
        relationRoot: 'ك-و-ن',
        grounded: true,
      };
    }
    const normSt = isArSt
      ? stripDiacritics(stripArabicTanwinAlif(cleanedState)).replace(/[ةه]$/, '')
      : cleanedState;
    return {
      relationKey: `IN_STATE:${normSt}`,
      relationAr: isArSt ? stripDiacritics(cleanedState) : cleanedState,
      relationEn: cleanedState,
      relationRoot: isArSt
        ? deriveTriliteralRootFromArabicSurface(cleanedState, corpus).root
        : 'ك-و-ن',
      grounded: true,
    };
  }

  const cleaned = cleanPhrase(rawRelation);
  const isAr = hasArabicScript(cleaned);
  // Normalize English verb to base lemma (`warms` -> `warm`, `conducts` -> `conduct`, `flies` -> `fly`)
  // and Arabic imperfect verb prefix (`توصل` <-> `يوصل`) so singular & plural rules match identically!
  const lookupSurface =
    kind === 'ACTION' && !isAr
      ? normalizeEnVerbLemma(cleaned)
      : isAr
        ? stripArabicTanwinAlif(cleaned)
        : cleaned.toLowerCase();

  const arImperfectStem =
    kind === 'ACTION' && isAr
      ? stripDiacritics(lookupSurface).replace(/^[يتنأ]/, '')
      : '';

  const hit = runDictionaryLookup(lookupSurface, corpus, ontology);
  const fallbackHit =
    !hit.found && !isAr
      ? runDictionaryLookup(cleaned.toLowerCase(), corpus, ontology)
      : !hit.found && isAr && arImperfectStem.length >= 3
        ? runDictionaryLookup(arImperfectStem, corpus, ontology)
        : hit;
  const matched = hit.found ? hit : fallbackHit;

  const provisionalArSurface = isAr
    ? stripDiacritics(stripArabicTanwinAlif(cleaned))
    : matched.found && matched.arabicVocalized
      ? stripDiacritics(matched.arabicVocalized).replace(/[\u064B-\u0650]/g, '')
      : lookupSurface;

  const derivedRoot =
    matched.root ??
    (hasArabicScript(provisionalArSurface)
      ? deriveTriliteralRootFromArabicSurface(provisionalArSurface, corpus).root
      : '');

  // When an Arabic imperfect or hollow verb surface (e.g. `تطير`, `يذوب`, `يعيش`) isn't stored
  // verbatim as a headword, resolve its derived triliteral root (`ط-ي-ر`, `ذ-و-ب`, `ع-ي-ش`)
  // against the bilingual dictionary and corpus.roots so AR rules (`كل الطيور تطير`) unify with EN queries (`Does an eagle fly?`).
  const rootFallbackHit =
    !matched.found && isAr && derivedRoot && derivedRoot.includes('-')
      ? runDictionaryLookup(derivedRoot, corpus, ontology)
      : matched;
  const corpusRootEntry =
    !matched.found && !rootFallbackHit.found && isAr && derivedRoot && derivedRoot.includes('-')
      ? corpus.roots.find((r) => r.root === derivedRoot)
      : undefined;
  const resolvedHit = matched.found ? matched : rootFallbackHit;
  const rootGrounded = resolvedHit.found || Boolean(corpusRootEntry);

  const arSurface = provisionalArSurface;

  const rootMeaningEn = corpusRootEntry?.core_meaning
    ? corpusRootEntry.core_meaning.replace(/^to\s+/i, '').split(/[;,/]/)[0].trim().toLowerCase()
    : '';

  const enSurface = !isAr
    ? kind === 'ACTION'
      ? lookupSurface
      : cleaned.toLowerCase()
    : resolvedHit.found && resolvedHit.englishMeanings.length > 0
      ? resolvedHit.englishMeanings[0].toLowerCase()
      : rootMeaningEn || arSurface;

  const root = resolvedHit.root ?? (rootGrounded ? derivedRoot : '');

  // Use Arabic root if grounded (so `source` <-> `مصدر` both become `ROLE_OF:ص-د-ر`, and
  // `fly` <-> `تطير` both become `ACTION:ط-ي-ر`!), or strip Arabic imperfective subject prefix
  // (`توصل` <-> `يوصل` -> `وصل`) so feminine plural rules unify with masculine singular instances.
  const canonicalId =
    rootGrounded && root && root.includes('-')
      ? root
      : kind === 'ACTION' && isAr && arImperfectStem.length >= 3
        ? basicNormalizeStem(arImperfectStem)
        : hasArabicScript(arSurface)
          ? basicNormalizeStem(arSurface)
          : lookupSurface;

  // Non-negotiable Kernel Invariant #2: NEVER default ungrounded verbs/predicates to 'ع-ل-م'.
  return {
    relationKey: `${kind}:${canonicalId}`,
    relationAr: arSurface,
    relationEn: enSurface,
    relationRoot: rootGrounded && root && root.includes('-') ? root : '',
    grounded: rootGrounded || (isAr && arSurface.length >= 3),
  };
}

// ============================================================================
// 2. WEB-SEED -> UNIFIED WORLD STATE SYNCHRONIZER (COLLAPSES BRAIN B INTO BRAIN A)
// ============================================================================

export interface SyncConceptToUnifiedInput {
  term: string;
  arabicSurface: string;
  root: string;
  categories?: Array<{ en: string; ar: string; root: string }>;
  premise: string;
  source: 'WEB_SOT_GROUNDING' | 'DICTIONARY_SEED';
}

/**
 * Synchronizes a concept grounded by Web SOT or Dictionary lookup (`What is water`,
 * `How water relate to human`, `/web`) directly into the ONE unified `SituationWorldState`
 * and `EntitySalienceRegister` so follow-up queries, pronouns (`it`/`هو`), and
 * contradiction checks share the exact same world model.
 */
export async function syncGroundedConceptToUnifiedState(
  input: SyncConceptToUnifiedInput,
  liveState: SituationWorldState | undefined,
  liveSalience: EntitySalienceRegister,
  corpus: LexiconCorpus = DEFAULT_LEXICON,
  ontology: ArabicOntologyPack = DEFAULT_ARABIC_ONTOLOGY
): Promise<{
  nextState: SituationWorldState;
  nextSalience: EntitySalienceRegister;
  syncedFacts: ConceptualRelationFact[];
}> {
  const baseState = liveState ?? createEmptySituationState();
  const nextEntityDisplays = { ...baseState.entityDisplays };
  const nextConcepts: Record<string, ConceptualRelationFact> = {
    ...(baseState.conceptualRelations ?? {}),
  };
  const nextEventLog = [...baseState.eventLog];
  let stepCounter = baseState.stepCounter;
  const syncedFacts: ConceptualRelationFact[] = [];

  const subjConcept = resolveCanonicalConcept(
    hasArabicScript(input.arabicSurface) ? input.arabicSurface : input.term,
    corpus,
    ontology,
    baseState
  );
  const subjKey = subjConcept.key || canonicalizeEntityKey(input.term);
  const subjArDef = hasArabicScript(input.arabicSurface)
    ? makeArabicDefinite(stripArabicDefinite(stripDiacritics(input.arabicSurface)))
    : subjConcept.arDefinite;
  const subjEn = input.term.trim().toLowerCase();

  nextEntityDisplays[subjKey] = subjArDef;

  // Register newly grounded Web SOT / dictionary concept into the single root-indexed lexicon registry
  registerRuntimeRootLexiconEntry({
    arabicSurface: hasArabicScript(input.arabicSurface) ? input.arabicSurface : subjArDef,
    englishCanonical: subjEn,
    root: input.root || subjConcept.root,
    gender: subjConcept.gender,
  });

  for (const cat of input.categories ?? []) {
    const objConcept = resolveCanonicalConcept(cat.ar || cat.en, corpus, ontology, baseState);
    const objKey = objConcept.key || canonicalizeEntityKey(cat.en);
    const objArBare = stripArabicDefinite(stripDiacritics(cat.ar || objConcept.arBare));
    const objEnBare = (cat.en || objConcept.enBare).toLowerCase().replace(EN_ARTICLE_RE, '');
    const factKey = `${subjKey}|IS_A|${objKey}`;

    // Never overwrite a user's explicit assertion with an automated web classification
    const existing = nextConcepts[factKey];
    if (existing && existing.source === 'USER_ASSERTION') {
      continue;
    }

    stepCounter += 1;
    const article = /^[aeiou]/i.test(objEnBare) ? 'an' : 'a';
    const clauseAr = `${subjArDef} ${objArBare}`;
    const clauseEn = `${subjEn} is ${article} ${objEnBare}`;
    const proofHash = await sha256Hex(
      canonicalStringify({
        kind: 'UNIFIED_CONCEPT_SYNC',
        factKey,
        clauseAr,
        clauseEn,
        source: input.source,
      })
    );
    const fact: ConceptualRelationFact = {
      id: `CF-${stepCounter}`,
      subjectKey: subjKey,
      subjectAr: subjArDef,
      subjectEn: subjEn,
      subjectRoot: input.root || subjConcept.root,
      relationKey: 'IS_A',
      relationKind: 'IS_A',
      relationAr: 'هو',
      relationEn: 'is a',
      relationRoot: 'ك-و-ن',
      objectKey: objKey,
      objectAr: objArBare,
      objectEn: objEnBare,
      objectRoot: cat.root || objConcept.root,
      polarity: 'POSITIVE',
      clauseAr,
      clauseEn,
      source: input.source,
      step: stepCounter,
      premise: input.premise,
      proofHash,
    };
    nextConcepts[factKey] = fact;
    syncedFacts.push(fact);
    nextEventLog.push({
      step: stepCounter,
      kind: 'UNIFIED_CONCEPT_SYNC',
      premise: input.premise,
      summary: `${clauseAr} (${clauseEn})`,
      proofHash,
    });
  }

  // Register entity into the shared salience register so follow-up pronouns ("it", "هو") bind immediately!
  const nextSalience = registerDiscourseMentions(liveSalience, [
    {
      surface: hasArabicScript(subjArDef) ? subjArDef : input.term,
      role: 'subject',
      animacyHint: subjConcept.animacy,
    },
  ]);

  return {
    nextState: {
      ...baseState,
      stepCounter,
      entityDisplays: nextEntityDisplays,
      conceptualRelations: nextConcepts,
      eventLog: nextEventLog,
    },
    nextSalience,
    syncedFacts,
  };
}

// ============================================================================
// 3. SHARED PRONOUN RESOLUTION FOR UNIFIED CONCEPTUAL STATEMENTS & QUERIES
// ============================================================================

export interface UnifiedPronounResolution {
  resolvedSurface: string;
  replacedFrom?: string;
  ambiguousTie?: {
    pronoun: string;
    candidates: string[];
  };
}

const PLEONASTIC_WEATHER_PREDICATES = new Set([
  'rain', 'rains', 'rained', 'raining',
  'snow', 'snows', 'snowed', 'snowing',
  'hail', 'hails', 'hailed', 'hailing',
  'thunder', 'thunders', 'thundered', 'thundering',
  'drizzle', 'drizzles', 'drizzled', 'drizzling',
  'sleet', 'sleets', 'sleeted', 'sleeting',
  'pour', 'pours', 'poured', 'pouring',
  'storm', 'storms', 'stormed', 'storming',
  'freeze', 'freezes', 'freezing',
  'sunny', 'cloudy', 'windy', 'foggy', 'humid', 'stormy',
]);

function resolveUnifiedPronoun(
  rawSubject: string,
  salience: EntitySalienceRegister | undefined,
  state: SituationWorldState | undefined,
  predicateHint?: string
): UnifiedPronounResolution {
  const clean = cleanPhrase(rawSubject);
  const low = clean.toLowerCase();
  const bareAr = stripDiacritics(clean);

  // Linguistic guard: pleonastic / expletive weather "it" ("It rains", "It snows", "It is sunny")
  // is non-referential and MUST NOT bind anaphorically to prior inanimate entities (e.g. "Mars").
  if (low === 'it' && predicateHint && PLEONASTIC_WEATHER_PREDICATES.has(predicateHint.trim().toLowerCase())) {
    return { resolvedSurface: 'it' };
  }

  const isEnInanimatePron = low === 'it' || low === 'this' || low === 'that';
  const isEnMalePron = low === 'he';
  const isEnFemalePron = low === 'she';
  const isArMalePron = bareAr === 'هو' || bareAr === 'هذا' || bareAr === 'ذلك';
  const isArFemalePron = bareAr === 'هي' || bareAr === 'هذه' || bareAr === 'تلك';

  if (!isEnInanimatePron && !isEnMalePron && !isEnFemalePron && !isArMalePron && !isArFemalePron) {
    return { resolvedSurface: clean };
  }

  const entities = salience?.entities ?? [];
  if (entities.length === 0) {
    return { resolvedSurface: clean };
  }

  const filtered = entities.filter((e) => {
    if (isEnInanimatePron) return e.animacy === 'inanimate';
    if (isEnMalePron) return e.gender === 'M' && e.animacy === 'animate';
    if (isEnFemalePron) return e.gender === 'F' && e.animacy === 'animate';
    if (isArMalePron) return e.gender === 'M';
    if (isArFemalePron) return e.gender === 'F';
    return true;
  });

  const pool = filtered.length > 0 ? filtered : isEnInanimatePron ? entities : [];
  if (pool.length === 0) return { resolvedSurface: clean };

  const sorted = [...pool].sort((a, b) => {
    if (b.lastMentionStep !== a.lastMentionStep) return b.lastMentionStep - a.lastMentionStep;
    const roleRank = (r: string) => (r === 'subject' ? 3 : r === 'object' ? 2 : 1);
    return roleRank(b.role) - roleRank(a.role);
  });

  if (
    sorted.length >= 2 &&
    sorted[0].lastMentionStep === sorted[1].lastMentionStep &&
    sorted[0].role === sorted[1].role &&
    sorted[0].gender === sorted[1].gender &&
    sorted[0].animacy === sorted[1].animacy
  ) {
    return {
      resolvedSurface: clean,
      ambiguousTie: {
        pronoun: clean,
        candidates: [sorted[0].display, sorted[1].display],
      },
    };
  }

  const winner = sorted[0];
  const surface =
    isArMalePron || isArFemalePron
      ? toArabicEntitySurface(winner.display, state?.entityDisplays)
      : toEnglishEntitySurface(winner.display).replace(EN_ARTICLE_RE, '');

  return {
    resolvedSurface: surface || winner.display,
    replacedFrom: clean,
  };
}

// ============================================================================
// 4. UNIFIED CONCEPTUAL ASSERTION PARSER (EN & AR — ZERO HARDCODED SENTENCES)
// ============================================================================

export interface ParsedUnifiedAssertion {
  language: 'AR' | 'EN';
  subjectRaw: string;
  relationKind: 'IS_A' | 'ROLE_OF' | 'PREDICATE_FOR' | 'ACTION' | 'IN_STATE';
  relationRaw: string;
  preposition?: string;
  objectRaw: string;
  polarity: 'POSITIVE' | 'NEGATIVE';
  rawText: string;
  resolvedPronounNote?: string;
  ambiguousTie?: { pronoun: string; candidates: string[] };
}

const QUESTION_START_RE = /^(?:what|who|whom|whose|where|when|why|how|is|are|was|were|do|does|did|can|could|will|would|should|has|have|had)\b/i;
const IMPERATIVE_START_RE = /^(?:write|compose|draft|create|generate|make|build|explain|describe|tell|show|list|give|compare|relate|connect|expand|grow|please|help|summarize|translate|audit|compile|run|execute)\b/i;
const AR_QUESTION_OR_CMD_RE = /^(?:هل|أ|ما|ماذا|من|أين|متى|كيف|لماذا|كم|اكتب|اشرح|صف|قارن|اربط|توسع|لخص|ترجم)\s+/;

// Classic physical state adjectives & closed-world situation predicates stay in situationEngine
const SITUATION_STATE_ADJS = new Set([
  'open', 'opened', 'closed', 'clean', 'cleaned', 'dirty', 'broken', 'intact',
  'alive', 'dead', 'hungry', 'full', 'empty', 'sick', 'healthy', 'happy', 'sad',
  'asleep', 'awake', 'wet', 'dry', 'hot', 'cold', 'burning', 'lit', 'dark',
  'paid', 'unpaid', 'confirmed', 'unconfirmed', 'shipped', 'unshipped',
  'valid', 'invalid', 'enabled', 'disabled', 'created', 'deleted', 'cancelled',
  'ready', 'locked', 'unlocked', 'active', 'inactive', 'mutable', 'immutable',
  'مفتوح', 'مفتوحة', 'مغلق', 'مغلقة', 'نظيف', 'نظيفة', 'متسخ', 'متسخة',
  'مكسور', 'مكسورة', 'سليم', 'سليمة', 'ممتلئ', 'فارغ', 'محترق', 'مقترب',
]);

// Classic closed-world uxBridge verbs (keep in uxBridge so strict VSO/Horn proofs run untouched)
const CLASSIC_UXBRIDGE_VERBS = new Set([
  'strike', 'strikes', 'struck', 'hit', 'hits',
  'write', 'writes', 'wrote', 'read', 'reads',
  'know', 'knows', 'knew', 'understand', 'understands', 'understood',
  'teach', 'teaches', 'taught', 'learn', 'learns', 'learned',
  'help', 'helps', 'helped', 'see', 'sees', 'saw',
  'open', 'opens', 'opened', 'close', 'closes', 'closed',
  'break', 'breaks', 'broke', 'clean', 'cleans', 'cleaned',
  'enter', 'enters', 'entered', 'leave', 'leaves', 'left',
  'take', 'takes', 'took', 'give', 'gives', 'gave', 'put', 'puts', 'hold', 'holds', 'held',
  'go', 'goes', 'went', 'buy', 'buys', 'bought', 'sell', 'sells', 'sold',
]);

/**
 * True when a bare Arabic token is a past-tense verb surface whose root is
 * attested in the corpus: Form I فَعَلَ (token = the three radicals, e.g.
 * كتب -> ك-ت-ب) or Form X اِسْتَفْعَلَ (استخرج -> خ-ر-ج). This distinguishes
 * SVO verbal clauses (الطالب كتب الدرس = the student wrote the lesson) from
 * idafa role clauses (الماء مصدر الحياة = water is the source of life),
 * whose middle token is a noun pattern, not a bare root.
 */
export function isAttestedPastVerbSurface(token: string, corpus: LexiconCorpus): boolean {
  const bare = stripDiacritics(token);
  const rootOf = (radicals: string) =>
    radicals.length === 3 ? radicals.split('').join('-') : null;
  const candidates = [
    rootOf(bare),
    bare.startsWith('است') ? rootOf(bare.slice(3)) : null,
  ].filter(Boolean) as string[];
  return candidates.some((root) => corpus.roots.some((r) => r.root === root));
}

export function parseUnifiedConceptualAssertion(
  rawInput: string,
  corpus: LexiconCorpus = DEFAULT_LEXICON,
  ontology: ArabicOntologyPack = DEFAULT_ARABIC_ONTOLOGY,
  state?: SituationWorldState,
  salience?: EntitySalienceRegister,
  options?: { allowConditionalClause?: boolean }
): ParsedUnifiedAssertion | null {
  const trimmed = rawInput.trim();
  if (!trimmed || trimmed.startsWith('/') || trimmed.includes('\n')) return null;
  if (/[?؟]$/.test(trimmed)) return null;

  // Never intercept statements already claimed by specialized situationEngine (unless parsing inside a conditional/hypothetical rule clause)
  if (!options?.allowConditionalClause && (isSituationStatement(trimmed) || isSituationQuery(trimmed))) {
    return null;
  }

  const isAr = hasArabicScript(trimmed);
  const cleaned = trimmed.replace(/[.!،؛]+$/, '').trim();
  if (!cleaned) return null;

  const hasUniversalRules =
    (state?.universalRules?.length ?? 0) > 0 || (state?.disjunctions?.length ?? 0) > 0;

  if (!isAr) {
    if (QUESTION_START_RE.test(cleaned) || IMPERATIVE_START_RE.test(cleaned)) return null;
    if (/^(?:all|every|no|either)\s+/i.test(cleaned)) return null; // leave quantifiers & disjunctions to rule/disjunction parsers
    if (!options?.allowConditionalClause && /\b(?:if|when|then|unless|because|although|while)\b/i.test(cleaned)) {
      return null;
    }
    if (/\d/.test(cleaned)) return null; // leave quantitative facts to quantTemporal

    // 0. EN LOCATION (`IN_STATE:in`): "<Subject> is/are [not] (in|at|inside) [the] <Place>"
    //    Used inside disjunctions/conditionals AND when disjunctions/rules are active ("Ali is not in the kitchen")
    const locEnMatch = cleaned.match(
      /^(?:the\s+|a\s+|an\s+)?([A-Za-z][A-Za-z\s'-]{0,28}?)\s+(?:is|are)\s+(not\s+)?(in|at|inside)\s+(?:the\s+|a\s+|an\s+)?([A-Za-z][A-Za-z\s'-]{1,28})$/i
    );
    if (locEnMatch && (options?.allowConditionalClause || hasUniversalRules)) {
      const rawSubj = locEnMatch[1].trim();
      const polarity: 'POSITIVE' | 'NEGATIVE' = locEnMatch[2] ? 'NEGATIVE' : 'POSITIVE';
      const place = locEnMatch[4].trim();
      if (rawSubj.split(/\s+/).length <= 3 && place.split(/\s+/).length <= 3) {
        const pron = resolveUnifiedPronoun(rawSubj, salience, state);
        return {
          language: 'EN',
          subjectRaw: pron.resolvedSurface,
          relationKind: 'IN_STATE',
          relationRaw: 'in',
          preposition: 'in',
          objectRaw: place,
          polarity,
          rawText: trimmed,
          resolvedPronounNote: pron.replacedFrom
            ? `Resolved "${pron.replacedFrom}" → "${pron.resolvedSurface}" from unified salience register.`
            : undefined,
          ambiguousTie: pron.ambiguousTie,
        };
      }
    }

    // 1. EN ROLE_OF: "<Subject> is/are [not] (the|a|an) <RelationNoun> of <Object>"
    const roleMatch = cleaned.match(
      /^([A-Za-z][A-Za-z\s'-]{0,36}?)\s+(?:is|are)\s+(not\s+)?(?:the|a|an)\s+([A-Za-z][A-Za-z-]{1,28})\s+of\s+(?:the\s+|all\s+)?([A-Za-z][A-Za-z\s'-]{1,36})$/i
    );
    if (roleMatch) {
      const rawSubj = roleMatch[1].trim();
      const polarity: 'POSITIVE' | 'NEGATIVE' = roleMatch[2] ? 'NEGATIVE' : 'POSITIVE';
      const rel = roleMatch[3].trim();
      const obj = roleMatch[4].trim();
      if (rawSubj.split(/\s+/).length <= 4 && obj.split(/\s+/).length <= 4) {
        const pron = resolveUnifiedPronoun(rawSubj, salience, state);
        return {
          language: 'EN',
          subjectRaw: pron.resolvedSurface,
          relationKind: 'ROLE_OF',
          relationRaw: rel,
          preposition: 'of',
          objectRaw: obj,
          polarity,
          rawText: trimmed,
          resolvedPronounNote: pron.replacedFrom
            ? `Resolved "${pron.replacedFrom}" → "${pron.resolvedSurface}" from unified salience register.`
            : undefined,
          ambiguousTie: pron.ambiguousTie,
        };
      }
    }

    // 2. EN PREDICATE_FOR: "<Subject> is/are [not] <Adj> (for|to) <Object>"
    const predForMatch = cleaned.match(
      /^([A-Za-z][A-Za-z\s'-]{0,36}?)\s+(?:is|are)\s+(not\s+)?([A-Za-z][A-Za-z-]{2,28})\s+(for|to)\s+(?:the\s+|all\s+)?([A-Za-z][A-Za-z\s'-]{1,36})$/i
    );
    if (predForMatch) {
      const rawSubj = predForMatch[1].trim();
      const polarity: 'POSITIVE' | 'NEGATIVE' = predForMatch[2] ? 'NEGATIVE' : 'POSITIVE';
      const adj = predForMatch[3].trim();
      const prep = predForMatch[4].toLowerCase();
      const obj = predForMatch[5].trim();
      if (
        (options?.allowConditionalClause || !SITUATION_STATE_ADJS.has(adj.toLowerCase())) &&
        rawSubj.split(/\s+/).length <= 4 &&
        obj.split(/\s+/).length <= 4
      ) {
        const pron = resolveUnifiedPronoun(rawSubj, salience, state);
        return {
          language: 'EN',
          subjectRaw: pron.resolvedSurface,
          relationKind: 'PREDICATE_FOR',
          relationRaw: adj,
          preposition: prep,
          objectRaw: obj,
          polarity,
          rawText: trimmed,
          resolvedPronounNote: pron.replacedFrom
            ? `Resolved "${pron.replacedFrom}" → "${pron.resolvedSurface}" from unified salience register.`
            : undefined,
          ambiguousTie: pron.ambiguousTie,
        };
      }
    }

    // 2B. EN IN_STATE (locational/prepositional or conditional state):
    //     e.g. "Ice cream is in the sun", "The circuit is open" (in conditional/hypothetical context)
    const inLocMatch = cleaned.match(
      /^(?:the\s+|a\s+|an\s+)?([A-Za-z][A-Za-z\s'-]{0,32}?)\s+(?:is|are)\s+(not\s+)?(in|on|under|near|exposed\s+to)\s+(?:the\s+|a\s+|an\s+)?([A-Za-z][A-Za-z\s'-]{1,32})$/i
    );
    if (inLocMatch && (options?.allowConditionalClause || hasUniversalRules)) {
      const rawSubj = inLocMatch[1].trim();
      const polarity: 'POSITIVE' | 'NEGATIVE' = inLocMatch[2] ? 'NEGATIVE' : 'POSITIVE';
      const prep = inLocMatch[3].trim().toLowerCase().replace(/\s+/g, '_');
      const obj = inLocMatch[4].trim();
      if (rawSubj.split(/\s+/).length <= 4 && obj.split(/\s+/).length <= 4) {
        const pron = resolveUnifiedPronoun(rawSubj, salience, state);
        return {
          language: 'EN',
          subjectRaw: pron.resolvedSurface,
          relationKind: 'IN_STATE',
          relationRaw: prep,
          preposition: inLocMatch[3].trim().toLowerCase(),
          objectRaw: obj,
          polarity,
          rawText: trimmed,
          resolvedPronounNote: pron.replacedFrom
            ? `Resolved "${pron.replacedFrom}" → "${pron.resolvedSurface}" from unified salience register.`
            : undefined,
          ambiguousTie: pron.ambiguousTie,
        };
      }
    }

    // 3. EN IS_A (positive or negative): "<Subject> is/are [not] (a|an) <Category>"
    //    e.g. "Water is a compound", "Copper is a metal", "Socrates is a philosopher", "A snake is a reptile"
    const isAMatch = cleaned.match(
      /^(?:the\s+|a\s+|an\s+)?([A-Za-z][A-Za-z\s'-]{0,36}?)\s+(?:is|are)\s+(not\s+)?(?:a|an)\s+([A-Za-z][A-Za-z\s-]{1,32})$/i
    );
    if (isAMatch) {
      const rawSubj = isAMatch[1].trim();
      const polarity: 'POSITIVE' | 'NEGATIVE' = isAMatch[2] ? 'NEGATIVE' : 'POSITIVE';
      const cat = isAMatch[3].trim();
      if (
        rawSubj.split(/\s+/).length <= 3 &&
        cat.split(/\s+/).length <= 3 &&
        !SITUATION_STATE_ADJS.has(cat.toLowerCase())
      ) {
        const pron = resolveUnifiedPronoun(rawSubj, salience, state);
        const subjRes = resolveCanonicalConcept(pron.resolvedSurface, corpus, ontology, state);
        const catRes = resolveCanonicalConcept(cat, corpus, ontology, state);
        const cleanAlpha = /^[A-Za-z][A-Za-z\s'-]{1,}$/.test(pron.resolvedSurface) && /^[A-Za-z][A-Za-z\s-]{1,}$/.test(cat);
        if (subjRes.grounded || catRes.grounded || hasUniversalRules || options?.allowConditionalClause || cleanAlpha) {
          return {
            language: 'EN',
            subjectRaw: pron.resolvedSurface,
            relationKind: 'IS_A',
            relationRaw: 'is a',
            objectRaw: cat,
            polarity,
            rawText: trimmed,
            resolvedPronounNote: pron.replacedFrom
              ? `Resolved "${pron.replacedFrom}" → "${pron.resolvedSurface}" from unified salience register.`
              : undefined,
            ambiguousTie: pron.ambiguousTie,
          };
        }
      }
    }

    // 3B. EN BARE PREDICATE / STATE: "<Subject> is/are/gets/becomes/turns [not] <SingleAdjOrClass>"
    //     e.g. "Socrates is mortal", "The circuit is open", "the street gets wet"
    const barePredMatch = cleaned.match(
      /^(?:the\s+|a\s+|an\s+)?([A-Za-z][A-Za-z\s'-]{0,32}?)\s+(?:is|are|gets|get|becomes|become|turns|turn)\s+(not\s+)?([A-Za-z][A-Za-z-]{2,26})$/i
    );
    if (barePredMatch) {
      const rawSubj = barePredMatch[1].trim();
      const polarity: 'POSITIVE' | 'NEGATIVE' = barePredMatch[2] ? 'NEGATIVE' : 'POSITIVE';
      const pred = barePredMatch[3].trim();
      const predLow = pred.toLowerCase();
      if (rawSubj.split(/\s+/).length <= 3 && !/^(?:a|an|the|not|here|there)$/.test(predLow)) {
        if (options?.allowConditionalClause && SITUATION_STATE_ADJS.has(predLow)) {
          const pron = resolveUnifiedPronoun(rawSubj, salience, state, predLow);
          return {
            language: 'EN',
            subjectRaw: pron.resolvedSurface,
            relationKind: 'IN_STATE',
            relationRaw: predLow,
            objectRaw: predLow,
            polarity,
            rawText: trimmed,
            resolvedPronounNote: pron.replacedFrom
              ? `Resolved "${pron.replacedFrom}" → "${pron.resolvedSurface}" from unified salience register.`
              : undefined,
            ambiguousTie: pron.ambiguousTie,
          };
        }
        if (!SITUATION_STATE_ADJS.has(predLow)) {
          const pron = resolveUnifiedPronoun(rawSubj, salience, state, predLow);
          const subjRes = resolveCanonicalConcept(pron.resolvedSurface, corpus, ontology, state);
          const predRes = resolveCanonicalConcept(pred, corpus, ontology, state);
          if (subjRes.grounded || predRes.grounded || hasUniversalRules || options?.allowConditionalClause) {
            return {
              language: 'EN',
              subjectRaw: pron.resolvedSurface,
              relationKind: 'IS_A',
              relationRaw: 'is',
              objectRaw: pred,
              polarity,
              rawText: trimmed,
              resolvedPronounNote: pron.replacedFrom
                ? `Resolved "${pron.replacedFrom}" → "${pron.resolvedSurface}" from unified salience register.`
                : undefined,
              ambiguousTie: pron.ambiguousTie,
            };
          }
        }
      }
    }

    // 4. EN TRANSITIVE ACTION: "<Subject> [does not | doesn't | do not] <Verb> <Object>"
    //    e.g. "Sun warms the earth", "Copper conducts electricity", "Copper does not conduct electricity"
    const actionMatch = cleaned.match(
      /^(?:the\s+|a\s+|an\s+)?([A-Za-z][A-Za-z\s'-]{0,28}?)\s+(?:(does\s+not|doesn't|do\s+not|don't|cannot|can't)\s+)?([A-Za-z]{3,20})\s+(?:the\s+|a\s+|an\s+|all\s+)?([A-Za-z][A-Za-z\s'-]{1,28})$/i
    );
    if (actionMatch) {
      const rawSubj = actionMatch[1].trim();
      const polarity: 'POSITIVE' | 'NEGATIVE' = actionMatch[2] ? 'NEGATIVE' : 'POSITIVE';
      const verb = actionMatch[3].trim();
      const obj = actionMatch[4].trim();
      const verbLow = verb.toLowerCase();
      const isValidActionVerb =
        !/^(?:a|an|the|all)$/i.test(rawSubj) &&
        !CLASSIC_UXBRIDGE_VERBS.has(verbLow) &&
        !/^(?:is|are|was|were|has|have|had|do|does|did|don't|doesn't|cannot|can't|will|would|should|could|in|of|to|for|and|or|with|from|on|at|by)$/.test(verbLow) &&
        !/^not\s+/i.test(obj) &&
        (polarity === 'NEGATIVE' || /s$/i.test(verbLow) || Boolean(options?.allowConditionalClause));
      if (isValidActionVerb && rawSubj.split(/\s+/).length <= 3 && obj.split(/\s+/).length <= 3) {
        const pron = resolveUnifiedPronoun(rawSubj, salience, state);
        const subjRes = resolveCanonicalConcept(pron.resolvedSurface, corpus, ontology, state);
        const objRes = resolveCanonicalConcept(obj, corpus, ontology, state);
        if ((subjRes.grounded && objRes.grounded) || hasUniversalRules || options?.allowConditionalClause) {
          return {
            language: 'EN',
            subjectRaw: pron.resolvedSurface,
            relationKind: 'ACTION',
            relationRaw: verb,
            objectRaw: obj,
            polarity,
            rawText: trimmed,
            resolvedPronounNote: pron.replacedFrom
              ? `Resolved "${pron.replacedFrom}" → "${pron.resolvedSurface}" from unified salience register.`
              : undefined,
            ambiguousTie: pron.ambiguousTie,
          };
        }
      }
    }

    // 4B. EN INTRANSITIVE ACTION: "<Subject> [does not | doesn't | cannot] <Verb>"
    //     e.g. "A snake flies", "A snake does not fly", "Current stops", "Current does not stop"
    const intransMatch = cleaned.match(
      /^(?:the\s+|a\s+|an\s+)?([A-Za-z][A-Za-z\s'-]{0,28}?)\s+(?:(does\s+not|doesn't|do\s+not|don't|cannot|can't)\s+)?([A-Za-z]{3,20})$/i
    );
    if (intransMatch) {
      const rawSubj = intransMatch[1].trim();
      const polarity: 'POSITIVE' | 'NEGATIVE' = intransMatch[2] ? 'NEGATIVE' : 'POSITIVE';
      const verb = intransMatch[3].trim();
      const verbLow = verb.toLowerCase();
      const isValidIntrans =
        !CLASSIC_UXBRIDGE_VERBS.has(verbLow) &&
        !/^(?:is|are|was|were|has|have|had|do|does|did|in|of|to|for|and|or|not|here|there)$/.test(verbLow) &&
        (polarity === 'NEGATIVE' || /s$/i.test(verbLow) || Boolean(options?.allowConditionalClause));
      if (isValidIntrans && rawSubj.split(/\s+/).length <= 3) {
        const pron = resolveUnifiedPronoun(rawSubj, salience, state, verbLow);
        const subjRes = resolveCanonicalConcept(pron.resolvedSurface, corpus, ontology, state);
        const isWeatherExpletive =
          rawSubj.toLowerCase() === 'it' && PLEONASTIC_WEATHER_PREDICATES.has(verbLow);
        if (hasUniversalRules || options?.allowConditionalClause || subjRes.grounded || isWeatherExpletive) {
          return {
            language: 'EN',
            subjectRaw: pron.resolvedSurface,
            relationKind: 'ACTION',
            relationRaw: verb,
            objectRaw: '__NONE__',
            polarity,
            rawText: trimmed,
            resolvedPronounNote: pron.replacedFrom
              ? `Resolved "${pron.replacedFrom}" → "${pron.resolvedSurface}" from unified salience register.`
              : undefined,
            ambiguousTie: pron.ambiguousTie,
          };
        }
      }
    }

    return null;
  }

  // ---- ARABIC DECLARATIVE CONCEPTUAL PROPOSITIONS ----
  const bareAr = stripDiacritics(cleaned);
  if (AR_QUESTION_OR_CMD_RE.test(bareAr)) return null;
  if (/^(?:كل|جميع|إذا|اذا|لو|إما|اما)\s+/.test(bareAr)) return null;

  // 0. AR LOCATION (`IN_STATE:in`): "علي [ليس/ليست] في المطبخ" / "علي داخل الغرفة"
  const arLocMatch = bareAr.match(
    /^((?:ال)?[\u0621-\u064A]{2,})\s+(?:(ليس|ليست)\s+)?(?:في|داخل)\s+((?:ال)?[\u0621-\u064A]{2,})$/
  );
  if (arLocMatch && (options?.allowConditionalClause || hasUniversalRules)) {
    const rawSubj = arLocMatch[1];
    const polarity: 'POSITIVE' | 'NEGATIVE' = arLocMatch[2] ? 'NEGATIVE' : 'POSITIVE';
    const place = arLocMatch[3];
    const pron = resolveUnifiedPronoun(rawSubj, salience, state);
    return {
      language: 'AR',
      subjectRaw: pron.resolvedSurface,
      relationKind: 'IN_STATE',
      relationRaw: 'في',
      preposition: 'in',
      objectRaw: place,
      polarity,
      rawText: trimmed,
      resolvedPronounNote: pron.replacedFrom
        ? `تم ربط الضمير «${pron.replacedFrom}» بـ«${pron.resolvedSurface}».`
        : undefined,
      ambiguousTie: pron.ambiguousTie,
    };
  }

  // 1. AR ROLE_OF (Idafa): "الماء [ليس/ليست] مصدر الحياة" / "هو مصدر الحياة"
  const arRoleMatch = bareAr.match(
    /^((?:ال[\u0621-\u064A]{2,}|هو|هي))\s+(?:(ليس|ليست)\s+)?([\u0621-\u064A]{3,})\s+(ال[\u0621-\u064A]{2,})$/
  );
  if (arRoleMatch) {
    const rawSubj = arRoleMatch[1];
    const polarity: 'POSITIVE' | 'NEGATIVE' = arRoleMatch[2] ? 'NEGATIVE' : 'POSITIVE';
    const rel = stripArabicTanwinAlif(arRoleMatch[3]);
    const obj = arRoleMatch[4];
    const isImperfectVerb = /^[يت]/.test(rel) && !arRoleMatch[2];
    // A bare attested past verb in the middle slot is an SVO verbal clause
    // (الطالب كتب الدرس), not an idafa role noun (الماء مصدر الحياة).
    const isPastVerb = !arRoleMatch[2] && isAttestedPastVerbSurface(rel, corpus);
    if (!rel.startsWith('ال') && !SITUATION_STATE_ADJS.has(rel) && !isImperfectVerb && !isPastVerb) {
      const pron = resolveUnifiedPronoun(rawSubj, salience, state);
      const subjRes = resolveCanonicalConcept(pron.resolvedSurface, corpus, ontology, state);
      const objRes = resolveCanonicalConcept(obj, corpus, ontology, state);
      if (subjRes.grounded || objRes.grounded || hasUniversalRules) {
        return {
          language: 'AR',
          subjectRaw: pron.resolvedSurface,
          relationKind: 'ROLE_OF',
          relationRaw: rel,
          objectRaw: obj,
          polarity,
          rawText: trimmed,
          resolvedPronounNote: pron.replacedFrom
            ? `تم ربط الضمير «${pron.replacedFrom}» بـ«${pron.resolvedSurface}».`
            : undefined,
          ambiguousTie: pron.ambiguousTie,
        };
      }
    }
  }

  // 1B. AR VERBAL ACTION (transitive or intransitive):
  //     "النحاس يوصل الكهرباء" / "النحاس لا يوصل الكهرباء" / "التيار يتوقف" / "الثعبان لا يطير"
  //     Past-tense SVO: "الطالب كتب الدرس" / "المعلم استخرج الدرس"
  const arActionMatch = bareAr.match(
    /^((?:ال)?[\u0621-\u064A]{2,})\s+(?:(لا)\s+)?([يت][\u0621-\u064A]{2,}|[\u0621-\u064A]{3,})(?:\s+((?:ال)?[\u0621-\u064A]{2,}))?$/
  );
  const arActionVerbOk =
    arActionMatch &&
    (/^[يت]/.test(arActionMatch[3]) ||
      (!arActionMatch[2] && isAttestedPastVerbSurface(arActionMatch[3], corpus)));
  if (arActionMatch && arActionVerbOk && (hasUniversalRules || options?.allowConditionalClause || arActionMatch[1].startsWith('ال'))) {
    const rawSubj = arActionMatch[1];
    const polarity: 'POSITIVE' | 'NEGATIVE' = arActionMatch[2] ? 'NEGATIVE' : 'POSITIVE';
    const verb = arActionMatch[3];
    const obj = arActionMatch[4] ? arActionMatch[4] : '__NONE__';
    const pron = resolveUnifiedPronoun(rawSubj, salience, state);
    return {
      language: 'AR',
      subjectRaw: pron.resolvedSurface,
      relationKind: 'ACTION',
      relationRaw: verb,
      objectRaw: obj,
      polarity,
      rawText: trimmed,
      resolvedPronounNote: pron.replacedFrom
        ? `تم ربط الضمير «${pron.replacedFrom}» بـ«${pron.resolvedSurface}».`
        : undefined,
      ambiguousTie: pron.ambiguousTie,
    };
  }

  // 2. AR PREDICATE_FOR: "الماء [ليس/ليست] ضروري/ضروريا للحياة"
  const arPredForMatch = bareAr.match(
    /^((?:ال[\u0621-\u064A]{2,}|هو|هي))\s+(?:(ليس|ليست)\s+)?([\u0621-\u064A]{3,})\s+(?:لل|ل|في\s+)((?:ال)?[\u0621-\u064A]{2,})$/
  );
  if (arPredForMatch) {
    const rawSubj = arPredForMatch[1];
    const polarity: 'POSITIVE' | 'NEGATIVE' = arPredForMatch[2] ? 'NEGATIVE' : 'POSITIVE';
    const pred = stripArabicTanwinAlif(arPredForMatch[3]);
    const obj = arPredForMatch[4].startsWith('ال') ? arPredForMatch[4] : `ال${arPredForMatch[4]}`;
    if (!SITUATION_STATE_ADJS.has(pred)) {
      const pron = resolveUnifiedPronoun(rawSubj, salience, state);
      return {
        language: 'AR',
        subjectRaw: pron.resolvedSurface,
        relationKind: 'PREDICATE_FOR',
        relationRaw: pred,
        objectRaw: obj,
        polarity,
        rawText: trimmed,
        resolvedPronounNote: pron.replacedFrom
          ? `تم ربط الضمير «${pron.replacedFrom}» بـ«${pron.resolvedSurface}».`
          : undefined,
        ambiguousTie: pron.ambiguousTie,
      };
    }
  }

  // 3. AR NEGATED IS_A: "الماء ليس مركبا" / "الماء ليس مركب" / "سقراط ليس فانيا"
  const arNegIsA = bareAr.match(
    /^((?:ال)?[\u0621-\u064A]{2,})\s+(ليس|ليست)\s+([\u0621-\u064A]{3,})$/
  );
  if (arNegIsA) {
    const rawSubj = arNegIsA[1];
    const pred = stripArabicTanwinAlif(arNegIsA[3]);
    if (!SITUATION_STATE_ADJS.has(pred) && !pred.startsWith('ال')) {
      const pron = resolveUnifiedPronoun(rawSubj, salience, state);
      const subjRes = resolveCanonicalConcept(pron.resolvedSurface, corpus, ontology, state);
      const catRes = resolveCanonicalConcept(pred, corpus, ontology, state);
      if (subjRes.grounded || catRes.grounded || hasUniversalRules || options?.allowConditionalClause) {
        return {
          language: 'AR',
          subjectRaw: pron.resolvedSurface,
          relationKind: 'IS_A',
          relationRaw: 'هو',
          objectRaw: pred,
          polarity: 'NEGATIVE',
          rawText: trimmed,
          resolvedPronounNote: pron.replacedFrom
            ? `تم ربط الضمير «${pron.replacedFrom}» بـ«${pron.resolvedSurface}».`
            : undefined,
          ambiguousTie: pron.ambiguousTie,
        };
      }
    }
  }

  // 4. AR POSITIVE NOMINAL IS_A & CONDITIONAL STATE: "النحاس معدن" / "سقراط فيلسوف" / "كانت الدائرة مفتوحة"
  const arCondState = bareAr.match(
    /^(?:كانت|كان)?\s*((?:ال)?[\u0621-\u064A]{2,})\s+([\u0621-\u064A]{3,})$/
  );
  if (arCondState) {
    const rawSubj = arCondState[1];
    const pred = stripArabicTanwinAlif(arCondState[2]);
    if (options?.allowConditionalClause && SITUATION_STATE_ADJS.has(pred)) {
      const pron = resolveUnifiedPronoun(rawSubj, salience, state);
      return {
        language: 'AR',
        subjectRaw: pron.resolvedSurface,
        relationKind: 'IN_STATE',
        relationRaw: pred,
        objectRaw: pred,
        polarity: 'POSITIVE',
        rawText: trimmed,
      };
    }
    if (
      !pred.startsWith('ال') &&
      !SITUATION_STATE_ADJS.has(pred) &&
      !/^(?:ليس|ليست|لا|كان|كانت|في|من|إلى|على)$/.test(rawSubj) &&
      (hasUniversalRules || options?.allowConditionalClause)
    ) {
      const pron = resolveUnifiedPronoun(rawSubj, salience, state);
      return {
        language: 'AR',
        subjectRaw: pron.resolvedSurface,
        relationKind: 'IS_A',
        relationRaw: 'هو',
        objectRaw: pred,
        polarity: 'POSITIVE',
        rawText: trimmed,
        resolvedPronounNote: pron.replacedFrom
          ? `تم ربط الضمير «${pron.replacedFrom}» بـ«${pron.resolvedSurface}».`
          : undefined,
        ambiguousTie: pron.ambiguousTie,
      };
    }
  }

  return null;
}

// ============================================================================
// 5. UNIFIED CONCEPTUAL ASSERTION COMMIT + STRICT CONTRADICTION GUARD
// ============================================================================

export interface UnifiedAssertionResult {
  status: 'VERIFIED' | 'CONTRADICTION_HALT' | 'AMBIGUOUS_TIE';
  fact?: ConceptualRelationFact;
  nextState: SituationWorldState;
  nextSalience: EntitySalienceRegister;
  arabicText: string;
  englishText: string;
  roots: string[];
  proofHash: string;
  proofSteps: string[];
  contradictionReasonEn?: string;
  contradictionReasonAr?: string;
}

function formatConceptualClauses(
  subj: ResolvedCanonicalConcept,
  rel: ReturnType<typeof resolveCanonicalRelation>,
  kind: 'IS_A' | 'ROLE_OF' | 'PREDICATE_FOR' | 'ACTION' | 'IN_STATE',
  obj: ResolvedCanonicalConcept,
  polarity: 'POSITIVE' | 'NEGATIVE',
  preposition?: string,
  bareIsA?: boolean
): { clauseAr: string; clauseEn: string } {
  const negAr = subj.gender === 'F' ? 'ليست' : 'ليس';
  if (kind === 'IS_A') {
    const article = /^[aeiou]/i.test(obj.enBare) ? 'an' : 'a';
    const useArticle = !bareIsA && !/(?:al|ic|ive|ous|ful|less|able|ible|ent|ant|ed|ing)$/i.test(obj.enBare);
    const clauseEn =
      polarity === 'POSITIVE'
        ? useArticle
          ? `${subj.enDisplay} is ${article} ${obj.enBare}`
          : `${subj.enDisplay} is ${obj.enBare}`
        : useArticle
          ? `${subj.enDisplay} is not ${article} ${obj.enBare}`
          : `${subj.enDisplay} is not ${obj.enBare}`;
    const clauseAr =
      polarity === 'POSITIVE'
        ? `${subj.arDefinite} ${obj.arBare}`
        : `${subj.arDefinite} ${negAr} ${obj.arBare}`;
    return { clauseAr, clauseEn };
  }
  if (kind === 'IN_STATE') {
    if (preposition) {
      const prepEn = preposition === 'in' ? 'in the' : preposition;
      const clauseEn =
        polarity === 'POSITIVE'
          ? `${subj.enDisplay} is ${prepEn} ${obj.enBare}`
          : `${subj.enDisplay} is not ${prepEn} ${obj.enBare}`;
      const clauseAr =
        polarity === 'POSITIVE'
          ? `${subj.arDefinite} في ${obj.arDefinite}`
          : `${subj.arDefinite} ${negAr} في ${obj.arDefinite}`;
      return { clauseAr, clauseEn };
    }
    const clauseEn =
      polarity === 'POSITIVE'
        ? `${subj.enDisplay} is ${rel.relationEn}`
        : `${subj.enDisplay} is not ${rel.relationEn}`;
    const clauseAr =
      polarity === 'POSITIVE'
        ? `${subj.arDefinite} ${rel.relationAr}`
        : `${subj.arDefinite} ${negAr} ${rel.relationAr}`;
    return { clauseAr, clauseEn };
  }
  if (kind === 'ROLE_OF') {
    const clauseEn =
      polarity === 'POSITIVE'
        ? `${subj.enDisplay} is the ${rel.relationEn} of ${obj.enBare}`
        : `${subj.enDisplay} is not the ${rel.relationEn} of ${obj.enBare}`;
    const clauseAr =
      polarity === 'POSITIVE'
        ? `${subj.arDefinite} ${rel.relationAr} ${obj.arDefinite}`
        : `${subj.arDefinite} ${negAr} ${rel.relationAr} ${obj.arDefinite}`;
    return { clauseAr, clauseEn };
  }
  if (kind === 'PREDICATE_FOR') {
    const prepEn = preposition || 'for';
    const objArPrep = obj.arDefinite.startsWith('ال')
      ? `لل${obj.arDefinite.slice(2)}`
      : `لـ${obj.arDefinite}`;
    const clauseEn =
      polarity === 'POSITIVE'
        ? `${subj.enDisplay} is ${rel.relationEn} ${prepEn} ${obj.enBare}`
        : `${subj.enDisplay} is not ${rel.relationEn} ${prepEn} ${obj.enBare}`;
    const clauseAr =
      polarity === 'POSITIVE'
        ? `${subj.arDefinite} ${rel.relationAr} ${objArPrep}`
        : `${subj.arDefinite} ${negAr} ${rel.relationAr} ${objArPrep}`;
    return { clauseAr, clauseEn };
  }
  // ACTION (transitive or intransitive when obj.key === '__NONE__')
  const isIntrans = obj.key === '__NONE__' || !obj.enBare;
  const v3sg = inflectEnVerb3sg(rel.relationEn);
  const vArAgree = hasArabicScript(rel.relationAr)
    ? inflectArVerbForGender(rel.relationAr, subj.gender)
    : rel.relationAr;
  const clauseEn =
    polarity === 'POSITIVE'
      ? isIntrans
        ? `${subj.enDisplay} ${v3sg}`
        : `${subj.enDisplay} ${v3sg} ${obj.enBare}`
      : isIntrans
        ? `${subj.enDisplay} does not ${rel.relationEn}`
        : `${subj.enDisplay} does not ${rel.relationEn} ${obj.enBare}`;
  const clauseAr =
    polarity === 'POSITIVE'
      ? isIntrans
        ? `${subj.arDefinite} ${vArAgree}`
        : `${subj.arDefinite} ${vArAgree} ${obj.arDefinite}`
      : isIntrans
        ? `${subj.arDefinite} لا ${vArAgree}`
        : `${subj.arDefinite} لا ${vArAgree} ${obj.arDefinite}`;
  return { clauseAr, clauseEn };
}

function capitalizeFirst(s: string): string {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

function makeEmptyObjectConcept(): ResolvedCanonicalConcept {
  return {
    key: '__NONE__',
    arBare: '',
    arDefinite: '',
    enBare: '',
    enDisplay: '',
    root: '',
    gender: 'M',
    animacy: 'inanimate',
    grounded: true,
  };
}

// ============================================================================
// 5A. UNIVERSAL SYLLOGISTIC & CAUSAL RULE COMPILER + BOUNDED FIXED-POINT CLOSURE
// ============================================================================

export interface ParsedUniversalRule {
  language: 'AR' | 'EN';
  ruleKind: 'UNIVERSAL_ALL' | 'UNIVERSAL_NO' | 'CONDITIONAL_IF_THEN';
  antecedent: UniversalPredicatePattern;
  consequent: UniversalPredicatePattern;
  clauseAr: string;
  clauseEn: string;
  roots: string[];
  rawText: string;
}

export interface UniversalRuleApplyResult {
  status: 'VERIFIED' | 'CONTRADICTION_HALT';
  rule?: UniversalConceptualRule;
  nextState: SituationWorldState;
  nextSalience: EntitySalienceRegister;
  arabicText: string;
  englishText: string;
  roots: string[];
  proofHash: string;
  proofSteps: string[];
  contradictionReasonEn?: string;
  contradictionReasonAr?: string;
}

export interface DerivedConceptualFact {
  factKey: string;
  fact: ConceptualRelationFact;
  derived: boolean;
  hop: number;
  provenanceSteps: string[];
  sourceIds: string[];
}

export interface UnifiedClosureResult {
  facts: Map<string, DerivedConceptualFact>;
  contradictions: Array<{ factKey: string; existing: DerivedConceptualFact; conflicting: DerivedConceptualFact }>;
}

/**
 * Pure algebraic bounded fixed-point deductive closure (`maxHops = 6`) over:
 *   - All committed facts in `state.conceptualRelations`
 *   - Mirrored physical states & locations from `state.states` and `state.locations`
 *   - All compiled universal syllogistic & causal rules in `state.universalRules`
 * Supports arbitrary-depth Barbara (A-A-A), Celarent (E-A-E), Modus Ponens, and class chains
 * with full provenance tracking and zero domain hardcoding.
 */
export function deriveUnifiedClosure(
  state: SituationWorldState | undefined,
  corpus: LexiconCorpus = DEFAULT_LEXICON,
  ontology: ArabicOntologyPack = DEFAULT_ARABIC_ONTOLOGY,
  maxHops = 6
): UnifiedClosureResult {
  const facts = new Map<string, DerivedConceptualFact>();
  const contradictions: Array<{ factKey: string; existing: DerivedConceptualFact; conflicting: DerivedConceptualFact }> = [];
  if (!state) return { facts, contradictions };

  // 1. Seed directly committed conceptual relations
  for (const [fKey, f] of Object.entries(state.conceptualRelations ?? {})) {
    facts.set(fKey, {
      factKey: fKey,
      fact: f,
      derived: false,
      hop: 0,
      provenanceSteps: [`Premise [${f.id}]: ${capitalizeFirst(f.clauseEn)} ("${f.premise}")`],
      sourceIds: [f.id],
    });
  }

  // 2. Mirror active physical states (`state.states`) so conditional rules &
  //    disjunctions ("If a circuit is open...", "Either the switch is open...")
  //    see BOTH the asserted state (POSITIVE) AND its binary opposite (NEGATIVE).
  const BINARY_STATE_OPPOSITES: Record<string, { oppEn: string; oppAr: string }> = {
    open: { oppEn: 'closed', oppAr: 'مغلق' },
    closed: { oppEn: 'open', oppAr: 'مفتوح' },
    locked: { oppEn: 'unlocked', oppAr: 'غير مقفل' },
    unlocked: { oppEn: 'locked', oppAr: 'مقفل' },
    wet: { oppEn: 'dry', oppAr: 'جاف' },
    dry: { oppEn: 'wet', oppAr: 'مبلل' },
    on: { oppEn: 'off', oppAr: 'مطفأ' },
    off: { oppEn: 'on', oppAr: 'مشتعل' },
    lit: { oppEn: 'unlit', oppAr: 'مطفأ' },
    unlit: { oppEn: 'lit', oppAr: 'مضاء' },
    clean: { oppEn: 'dirty', oppAr: 'متسخ' },
    dirty: { oppEn: 'clean', oppAr: 'نظيف' },
    hot: { oppEn: 'cold', oppAr: 'بارد' },
    cold: { oppEn: 'hot', oppAr: 'ساخن' },
    full: { oppEn: 'empty', oppAr: 'فارغ' },
    empty: { oppEn: 'full', oppAr: 'ممتلئ' },
    broken: { oppEn: 'intact', oppAr: 'سليم' },
    intact: { oppEn: 'broken', oppAr: 'مكسور' },
    alive: { oppEn: 'dead', oppAr: 'ميت' },
    dead: { oppEn: 'alive', oppAr: 'حي' },
  };
  for (const [entityKey, dimMap] of Object.entries(state.states ?? {})) {
    for (const st of Object.values(dimMap)) {
      const subjDisp = state.entityDisplays[entityKey] ?? st.entityDisplay;
      const subjRes = resolveCanonicalConcept(subjDisp, corpus, ontology, state);
      const isLiteralNot = /^not\s+/i.test(st.labelEn.trim());
      const stateWord = st.labelEn.trim().replace(/^not\s+/i, '').toLowerCase();
      const relKey = `IN_STATE:${stateWord}`;
      const fKey = `${subjRes.key}|${relKey}|${stateWord}`;
      const primaryPolarity: 'POSITIVE' | 'NEGATIVE' = isLiteralNot ? 'NEGATIVE' : 'POSITIVE';
      const primaryFact: DerivedConceptualFact = {
        factKey: fKey,
        fact: {
          id: `ST-${st.step}`,
          subjectKey: subjRes.key,
          subjectAr: subjRes.arDefinite,
          subjectEn: subjRes.enDisplay,
          subjectRoot: subjRes.root,
          relationKey: relKey,
          relationKind: 'IN_STATE',
          relationAr: st.labelAr,
          relationEn: stateWord,
          relationRoot: 'ك-و-ن',
          objectKey: stateWord,
          objectAr: st.labelAr,
          objectEn: stateWord,
          objectRoot: 'ك-و-ن',
          polarity: primaryPolarity,
          clauseAr: `${subjRes.arDefinite} ${st.labelAr}`,
          clauseEn: `${subjRes.enDisplay} is ${st.labelEn}`,
          source: 'USER_ASSERTION',
          step: st.step,
          premise: st.premise,
          proofHash: st.proofHash,
        },
        derived: false,
        hop: 0,
        provenanceSteps: [`State [ST-${st.step}]: ${subjRes.enDisplay} is ${st.labelEn} ("${st.premise}")`],
        sourceIds: [`ST-${st.step}`],
      };
      const existingPrimary = facts.get(fKey);
      if (existingPrimary && existingPrimary.fact.polarity !== primaryPolarity) {
        contradictions.push({ factKey: fKey, existing: existingPrimary, conflicting: primaryFact });
      } else if (!existingPrimary) {
        facts.set(fKey, primaryFact);
      }

      // Mirror the binary opposite state as NEGATIVE (e.g. switch is closed => switch is NOT open)
      const opp = !isLiteralNot ? BINARY_STATE_OPPOSITES[stateWord] : undefined;
      if (opp) {
        const oppRelKey = `IN_STATE:${opp.oppEn}`;
        const oppKey = `${subjRes.key}|${oppRelKey}|${opp.oppEn}`;
        const oppFact: DerivedConceptualFact = {
          factKey: oppKey,
          fact: {
            id: `ST-OPP-${st.step}`,
            subjectKey: subjRes.key,
            subjectAr: subjRes.arDefinite,
            subjectEn: subjRes.enDisplay,
            subjectRoot: subjRes.root,
            relationKey: oppRelKey,
            relationKind: 'IN_STATE',
            relationAr: opp.oppAr,
            relationEn: opp.oppEn,
            relationRoot: 'ك-و-ن',
            objectKey: opp.oppEn,
            objectAr: opp.oppAr,
            objectEn: opp.oppEn,
            objectRoot: 'ك-و-ن',
            polarity: 'NEGATIVE',
            clauseAr: `${subjRes.arDefinite} ليس ${opp.oppAr}`,
            clauseEn: `${subjRes.enDisplay} is not ${opp.oppEn}`,
            source: 'USER_ASSERTION',
            step: st.step,
            premise: st.premise,
            proofHash: st.proofHash,
          },
          derived: false,
          hop: 0,
          provenanceSteps: [`Binary State Exclusion [ST-${st.step}]: ${subjRes.enDisplay} is ${st.labelEn} ⇒ ${subjRes.enDisplay} is not ${opp.oppEn}`],
          sourceIds: [`ST-${st.step}`],
        };
        const existingOpp = facts.get(oppKey);
        if (existingOpp && existingOpp.fact.polarity !== 'NEGATIVE') {
          contradictions.push({ factKey: oppKey, existing: existingOpp, conflicting: oppFact });
        } else if (!existingOpp) {
          facts.set(oppKey, oppFact);
        }
      }
    }
  }

  // 3. Mirror active locations (`state.locations`) as `IN_STATE:in` (POSITIVE)
  for (const [, loc] of Object.entries(state.locations ?? {})) {
    const placeRes = resolveCanonicalConcept(loc.placeDisplay, corpus, ontology, state);
    const subjRes = resolveCanonicalConcept(loc.entityDisplay, corpus, ontology, state);
    const fKey = `${subjRes.key}|IN_STATE:in|${placeRes.key}`;
    if (!facts.has(fKey)) {
      facts.set(fKey, {
        factKey: fKey,
        fact: {
          id: `LOC-${loc.step}`,
          subjectKey: subjRes.key,
          subjectAr: subjRes.arDefinite,
          subjectEn: subjRes.enDisplay,
          subjectRoot: subjRes.root,
          relationKey: 'IN_STATE:in',
          relationKind: 'IN_STATE',
          relationAr: 'في',
          relationEn: 'in',
          relationRoot: 'ك-و-ن',
          objectKey: placeRes.key,
          objectAr: placeRes.arDefinite,
          objectEn: placeRes.enBare,
          objectRoot: placeRes.root,
          polarity: 'POSITIVE',
          clauseAr: `${subjRes.arDefinite} في ${placeRes.arDefinite}`,
          clauseEn: `${subjRes.enDisplay} is in the ${placeRes.enBare}`,
          source: 'USER_ASSERTION',
          step: loc.step,
          premise: loc.premise,
          proofHash: loc.proofHash,
        },
        derived: false,
        hop: 0,
        provenanceSteps: [`Location [LOC-${loc.step}]: ${subjRes.enDisplay} is in the ${placeRes.enBare} ("${loc.premise}")`],
        sourceIds: [`LOC-${loc.step}`],
      });
    }
  }

  // 3B. Mirror negated locations (`state.negatedLocations`) as `IN_STATE:in` (NEGATIVE)
  //     Feeds directly into Disjunctive Syllogism elimination (`Either Ali is in the kitchen or garden` + `Ali is not in the kitchen`)!
  for (const [entityKey, placeMap] of Object.entries(state.negatedLocations ?? {})) {
    const subjDisp = state.entityDisplays[entityKey] ?? entityKey;
    const subjRes = resolveCanonicalConcept(subjDisp, corpus, ontology, state);
    const negAr = subjRes.gender === 'F' ? 'ليست' : 'ليس';
    for (const negLoc of Object.values(placeMap)) {
      const placeRes = resolveCanonicalConcept(negLoc.placeDisplay, corpus, ontology, state);
      const fKey = `${subjRes.key}|IN_STATE:in|${placeRes.key}`;
      if (!facts.has(fKey)) {
        facts.set(fKey, {
          factKey: fKey,
          fact: {
            id: `NLOC-${negLoc.step}`,
            subjectKey: subjRes.key,
            subjectAr: subjRes.arDefinite,
            subjectEn: subjRes.enDisplay,
            subjectRoot: subjRes.root,
            relationKey: 'IN_STATE:in',
            relationKind: 'IN_STATE',
            relationAr: 'في',
            relationEn: 'in',
            relationRoot: 'ك-و-ن',
            objectKey: placeRes.key,
            objectAr: placeRes.arDefinite,
            objectEn: placeRes.enBare,
            objectRoot: placeRes.root,
            polarity: 'NEGATIVE',
            clauseAr: `${subjRes.arDefinite} ${negAr} في ${placeRes.arDefinite}`,
            clauseEn: `${subjRes.enDisplay} is not in the ${placeRes.enBare}`,
            source: 'USER_ASSERTION',
            step: negLoc.step,
            premise: negLoc.premise,
            proofHash: '0'.repeat(64),
          },
          derived: false,
          hop: 0,
          provenanceSteps: [`Negated Location [NLOC-${negLoc.step}]: ${subjRes.enDisplay} is not in the ${placeRes.enBare} ("${negLoc.premise}")`],
          sourceIds: [`NLOC-${negLoc.step}`],
        });
      }
    }
  }

  const rules = state.universalRules ?? [];
  const disjunctions = state.disjunctions ?? [];
  if (rules.length === 0 && disjunctions.length === 0) return { facts, contradictions };

  // Helper: construct a DerivedConceptualFact from a bound UniversalPredicatePattern + polarity
  const instantiatePatternFact = (
    pat: UniversalPredicatePattern,
    boundSubj: ResolvedCanonicalConcept,
    polarity: 'POSITIVE' | 'NEGATIVE',
    id: string,
    step: number,
    premise: string,
    proofHash: string,
    hop: number,
    provenanceSteps: string[],
    sourceIds: string[]
  ): DerivedConceptualFact => {
    const boundObj: ResolvedCanonicalConcept =
      pat.objectKind === 'NONE'
        ? makeEmptyObjectConcept()
        : {
            key: pat.objectKey,
            arBare: stripArabicDefinite(pat.objectAr),
            arDefinite: pat.objectAr,
            enBare: pat.objectEn,
            enDisplay: pat.objectEn,
            root: pat.objectRoot,
            gender: 'M',
            animacy: 'inanimate',
            grounded: true,
          };
    const relObj = {
      relationKey: pat.relationKey,
      relationAr: pat.relationAr,
      relationEn: pat.relationEn,
      relationRoot: pat.relationRoot,
      grounded: true,
    };
    const derivedKey = `${boundSubj.key}|${pat.relationKey}|${boundObj.key}`;
    const { clauseAr, clauseEn } = formatConceptualClauses(
      boundSubj,
      relObj,
      pat.relationKind,
      boundObj,
      polarity,
      pat.preposition ?? (pat.relationKey === 'IN_STATE:in' ? 'in the' : undefined),
      pat.relationKind === 'IS_A' && pat.relationEn === 'is'
    );
    return {
      factKey: derivedKey,
      fact: {
        id,
        subjectKey: boundSubj.key,
        subjectAr: boundSubj.arDefinite,
        subjectEn: boundSubj.enDisplay,
        subjectRoot: boundSubj.root,
        relationKey: pat.relationKey,
        relationKind: pat.relationKind,
        relationAr: pat.relationAr,
        relationEn: pat.relationEn,
        relationRoot: pat.relationRoot,
        objectKey: boundObj.key,
        objectAr: pat.relationKind === 'IS_A' ? boundObj.arBare : boundObj.arDefinite,
        objectEn: boundObj.enBare,
        objectRoot: boundObj.root,
        polarity,
        clauseAr,
        clauseEn,
        source: 'USER_ASSERTION',
        step,
        premise,
        proofHash,
      },
      derived: true,
      hop,
      provenanceSteps,
      sourceIds,
    };
  };

  const conceptFromPatternSubject = (
    pat: UniversalPredicatePattern,
    fallbackFact?: ConceptualRelationFact
  ): ResolvedCanonicalConcept => {
    if (pat.subjectKind === 'VAR_X' && fallbackFact) {
      return {
        key: fallbackFact.subjectKey,
        arBare: stripArabicDefinite(fallbackFact.subjectAr),
        arDefinite: fallbackFact.subjectAr,
        enBare: fallbackFact.subjectEn,
        enDisplay: fallbackFact.subjectEn,
        root: fallbackFact.subjectRoot,
        gender: inferCanonicalEntityProfile(fallbackFact.subjectAr || fallbackFact.subjectEn).gender,
        animacy: inferCanonicalEntityProfile(fallbackFact.subjectAr || fallbackFact.subjectEn).animacy,
        grounded: true,
      };
    }
    return {
      key: pat.subjectKey ?? '',
      arBare: stripArabicDefinite(pat.subjectAr ?? ''),
      arDefinite: pat.subjectAr ?? '',
      enBare: pat.subjectEn ?? '',
      enDisplay: pat.subjectEn ?? '',
      root: pat.subjectRoot ?? '',
      gender: inferCanonicalEntityProfile(pat.subjectAr || pat.subjectEn || '').gender,
      animacy: inferCanonicalEntityProfile(pat.subjectAr || pat.subjectEn || '').animacy,
      grounded: true,
    };
  };

  const commitDerived = (derivedEntry: DerivedConceptualFact): boolean => {
    const existing = facts.get(derivedEntry.factKey);
    if (existing) {
      if (existing.fact.polarity !== derivedEntry.fact.polarity) {
        contradictions.push({ factKey: derivedEntry.factKey, existing, conflicting: derivedEntry });
      }
      return false;
    }
    facts.set(derivedEntry.factKey, derivedEntry);
    return true;
  };

  // 4. Bounded fixed-point forward + contrapositive + disjunctive chaining (maxHops = 6)
  for (let hop = 1; hop <= maxHops; hop++) {
    let addedAny = false;
    const currentSnapshot = Array.from(facts.values());

    // 4A. MODUS PONENS & UNIVERSAL INSTANTIATION (Barbara / Celarent)
    for (const rule of rules) {
      const ant = rule.antecedent;
      const cons = rule.consequent;

      for (const entry of currentSnapshot) {
        const f = entry.fact;
        // Forward: antecedent matches -> deduce consequent
        if (
          f.polarity === ant.polarity &&
          f.relationKey === ant.relationKey &&
          (ant.objectKind === 'NONE' || f.objectKey === ant.objectKey) &&
          (ant.subjectKind !== 'CONST' || f.subjectKey === ant.subjectKey)
        ) {
          const boundSubj = conceptFromPatternSubject(cons, f);
          const derivedEntry = instantiatePatternFact(
            cons,
            boundSubj,
            cons.polarity,
            `DER-${rule.id}-${entry.fact.id}`,
            Math.max(f.step, rule.step),
            `${f.premise} + ${rule.premise}`,
            rule.proofHash,
            entry.hop + 1,
            [
              ...entry.provenanceSteps,
              `Rule [${rule.id}]: ${rule.clauseEn} ("${rule.premise}")`,
            ],
            [...entry.sourceIds, rule.id]
          );
          derivedEntry.provenanceSteps.push(
            `⇒ Entailed (hop ${entry.hop + 1}): ${capitalizeFirst(derivedEntry.fact.clauseEn)} (${derivedEntry.fact.clauseAr})`
          );
          if (commitDerived(derivedEntry)) addedAny = true;
        }

        // 4B. MODUS TOLLENS & CAMESTRES CONTRAPOSITION (`(P ⇒ Q) ∧ ¬Q ⊢ ¬P`):
        //     Works for BOTH grounded conditionals ("If a circuit is open, current stops" + "Current does not stop" => "Circuit is not open")
        //     AND universal rules ("All metals conduct electricity" + "Wood does not conduct electricity" => "Wood is not a metal")!
        if (
          f.polarity !== cons.polarity &&
          f.relationKey === cons.relationKey &&
          (cons.objectKind === 'NONE' || f.objectKey === cons.objectKey) &&
          (cons.subjectKind !== 'CONST' || f.subjectKey === cons.subjectKey)
        ) {
          // Avoid degenerate self-class negation when checking a class symbol directly
          const isClassSelfLoop = ant.subjectKind === 'VAR_X' && f.subjectKey === ant.objectKey;
          if (!isClassSelfLoop) {
            const boundAntSubj = conceptFromPatternSubject(ant, f);
            const negatedAntPolarity: 'POSITIVE' | 'NEGATIVE' =
              ant.polarity === 'POSITIVE' ? 'NEGATIVE' : 'POSITIVE';
            const mtEntry = instantiatePatternFact(
              ant,
              boundAntSubj,
              negatedAntPolarity,
              `MT-${rule.id}-${entry.fact.id}`,
              Math.max(f.step, rule.step),
              `¬(${f.premise}) + ${rule.premise}`,
              rule.proofHash,
              entry.hop + 1,
              [
                ...entry.provenanceSteps,
                `Rule [${rule.id}]: ${rule.clauseEn} ("${rule.premise}")`,
              ],
              [...entry.sourceIds, rule.id]
            );
            mtEntry.provenanceSteps.push(
              `⇒ Modus Tollens (contraposition, hop ${entry.hop + 1}): ${capitalizeFirst(mtEntry.fact.clauseEn)} (${mtEntry.fact.clauseAr})`
            );
            if (commitDerived(mtEntry)) addedAny = true;
          }
        }
      }
    }

    // 4C. DISJUNCTIVE SYLLOGISM ELIMINATION (`(A ∨ B) ∧ ¬A ⊢ B`, `(A ∨ B) ∧ ¬B ⊢ A`)
    for (const disj of disjunctions) {
      const refutedBranches: Array<{ branch: UniversalPredicatePattern; witness: DerivedConceptualFact }> = [];
      const survivingBranches: UniversalPredicatePattern[] = [];

      for (const br of disj.branches) {
        const bKey = `${br.subjectKey ?? ''}|${br.relationKey}|${br.objectKind === 'NONE' ? '__NONE__' : br.objectKey}`;
        let refutingWitness: DerivedConceptualFact | undefined;

        const directFact = facts.get(bKey);
        if (directFact && directFact.fact.polarity !== br.polarity) {
          refutingWitness = directFact;
        } else if (br.relationKey === 'IN_STATE:in' && br.polarity === 'POSITIVE' && br.subjectKey) {
          // Exclusive-location elimination: if entity is proven to be at a DIFFERENT place, this location branch is refuted
          for (const entry of facts.values()) {
            if (
              entry.fact.relationKey === 'IN_STATE:in' &&
              entry.fact.polarity === 'POSITIVE' &&
              entry.fact.subjectKey === br.subjectKey &&
              entry.fact.objectKey !== br.objectKey
            ) {
              refutingWitness = entry;
              break;
            }
          }
        }

        if (refutingWitness) {
          refutedBranches.push({ branch: br, witness: refutingWitness });
        } else {
          survivingBranches.push(br);
        }
      }

      if (survivingBranches.length === 0 && refutedBranches.length > 0) {
        // Every disjunct has been refuted -> logical contradiction!
        const lastRef = refutedBranches[refutedBranches.length - 1];
        const bSubj = conceptFromPatternSubject(lastRef.branch);
        const phantomRequired = instantiatePatternFact(
          lastRef.branch,
          bSubj,
          lastRef.branch.polarity,
          `DS-CONFLICT-${disj.id}`,
          disj.step,
          disj.premise,
          disj.proofHash,
          lastRef.witness.hop + 1,
          [`Disjunction [${disj.id}]: ${disj.clauseEn} — all branches refuted.`],
          [disj.id]
        );
        contradictions.push({
          factKey: phantomRequired.factKey,
          existing: lastRef.witness,
          conflicting: phantomRequired,
        });
      } else if (survivingBranches.length === 1 && refutedBranches.length >= 1) {
        const winner = survivingBranches[0];
        const maxRefHop = refutedBranches.reduce((m, r) => Math.max(m, r.witness.hop), 0);
        const maxRefStep = refutedBranches.reduce((m, r) => Math.max(m, r.witness.fact.step), disj.step);
        const wSubj = conceptFromPatternSubject(winner);
        const dsEntry = instantiatePatternFact(
          winner,
          wSubj,
          winner.polarity,
          `DS-${disj.id}`,
          maxRefStep,
          `${disj.premise} + eliminated ${refutedBranches.map((r) => r.witness.fact.clauseEn).join(', ')}`,
          disj.proofHash,
          maxRefHop + 1,
          [
            `Disjunction [${disj.id}]: ${disj.clauseEn} ("${disj.premise}")`,
            ...refutedBranches.flatMap((r) => r.witness.provenanceSteps),
          ],
          [disj.id, ...refutedBranches.flatMap((r) => r.witness.sourceIds)]
        );
        dsEntry.provenanceSteps.push(
          `⇒ Disjunctive Syllogism (hop ${maxRefHop + 1}): ${capitalizeFirst(dsEntry.fact.clauseEn)} (${dsEntry.fact.clauseAr})`
        );
        if (commitDerived(dsEntry)) addedAny = true;
      }
    }

    if (!addedAny) break;
  }

  return { facts, contradictions };
}

/**
 * Compiles bilingual universal syllogisms (`All X ...`, `No X ...`, `كل X ...`, `لا X ...`)
 * and conditional causal rules (`If P, [then] Q`, `إذا P فإن Q`) into first-order
 * Arabic-root canonical `UniversalConceptualRule` structures — zero domain hardcoding.
 */
export function parseUniversalConceptualRule(
  rawInput: string,
  corpus: LexiconCorpus = DEFAULT_LEXICON,
  ontology: ArabicOntologyPack = DEFAULT_ARABIC_ONTOLOGY,
  state?: SituationWorldState
): ParsedUniversalRule | null {
  const trimmed = rawInput.trim();
  if (!trimmed || trimmed.startsWith('/') || trimmed.includes('\n') || /[?؟]$/.test(trimmed)) {
    return null;
  }
  const cleaned = trimmed.replace(/[.!،؛]+$/, '').trim();
  if (!cleaned) return null;

  const isAr = hasArabicScript(cleaned);

  // Helper to convert a parsed consequent phrase (with implicit X subject) into UniversalPredicatePattern
  const buildVarConsequentFromEnPredicate = (
    predRaw: string,
    polarityOverride?: 'POSITIVE' | 'NEGATIVE'
  ): { pattern: UniversalPredicatePattern; roots: string[] } | null => {
    const p = predRaw.trim();
    if (!p) return null;

    // 1. "(are|is) [not] (the|a|an) <Role> of <Obj>"
    const mRole = p.match(/^(?:are|is)\s+(not\s+)?(?:the|a|an)\s+([A-Za-z][A-Za-z-]{1,28})\s+of\s+(?:the\s+|all\s+)?([A-Za-z][A-Za-z\s'-]{1,32})$/i);
    if (mRole) {
      const pol: 'POSITIVE' | 'NEGATIVE' = polarityOverride ?? (mRole[1] ? 'NEGATIVE' : 'POSITIVE');
      const rel = resolveCanonicalRelation(mRole[2], 'ROLE_OF', corpus, ontology);
      const obj = resolveCanonicalConcept(mRole[3], corpus, ontology, state, { forcePluralClass: true });
      return {
        pattern: {
          subjectKind: 'VAR_X',
          relationKey: rel.relationKey,
          relationKind: 'ROLE_OF',
          relationAr: rel.relationAr,
          relationEn: rel.relationEn,
          relationRoot: rel.relationRoot,
          preposition: 'of',
          objectKind: 'CONST',
          objectKey: obj.key,
          objectAr: obj.arDefinite,
          objectEn: obj.enBare,
          objectRoot: obj.root,
          polarity: pol,
        },
        roots: [rel.relationRoot, obj.root],
      };
    }

    // 2. "(are|is) [not] <Adj> (for|to) <Obj>"
    const mPredFor = p.match(/^(?:are|is)\s+(not\s+)?([A-Za-z][A-Za-z-]{2,28})\s+(for|to)\s+(?:the\s+|all\s+)?([A-Za-z][A-Za-z\s'-]{1,32})$/i);
    if (mPredFor) {
      const pol: 'POSITIVE' | 'NEGATIVE' = polarityOverride ?? (mPredFor[1] ? 'NEGATIVE' : 'POSITIVE');
      const rel = resolveCanonicalRelation(mPredFor[2], 'PREDICATE_FOR', corpus, ontology);
      const obj = resolveCanonicalConcept(mPredFor[4], corpus, ontology, state, { forcePluralClass: true });
      return {
        pattern: {
          subjectKind: 'VAR_X',
          relationKey: rel.relationKey,
          relationKind: 'PREDICATE_FOR',
          relationAr: rel.relationAr,
          relationEn: rel.relationEn,
          relationRoot: rel.relationRoot,
          preposition: mPredFor[3].toLowerCase(),
          objectKind: 'CONST',
          objectKey: obj.key,
          objectAr: obj.arDefinite,
          objectEn: obj.enBare,
          objectRoot: obj.root,
          polarity: pol,
        },
        roots: [rel.relationRoot, obj.root],
      };
    }

    // 3. "(are|is) [not] [(a|an)] <TargetClassOrAdj>"
    const mIsA = p.match(/^(?:are|is)\s+(not\s+)?(?:(a|an)\s+)?([A-Za-z][A-Za-z\s-]{1,32})$/i);
    if (mIsA && mIsA[3].trim().split(/\s+/).length <= 3) {
      const pol: 'POSITIVE' | 'NEGATIVE' = polarityOverride ?? (mIsA[1] ? 'NEGATIVE' : 'POSITIVE');
      const hasArticle = Boolean(mIsA[2]);
      const targetWord = mIsA[3].trim();
      const target = resolveCanonicalConcept(targetWord, corpus, ontology, state, { forcePluralClass: true });
      return {
        pattern: {
          subjectKind: 'VAR_X',
          relationKey: 'IS_A',
          relationKind: 'IS_A',
          relationAr: 'هو',
          relationEn: hasArticle ? 'is a' : 'is',
          relationRoot: 'ك-و-ن',
          objectKind: 'CONST',
          objectKey: target.key,
          objectAr: target.arBare,
          objectEn: target.enBare,
          objectRoot: target.root,
          polarity: pol,
        },
        roots: [target.root],
      };
    }

    // 4. "[do not | does not | cannot] <Verb> [<Object>]"
    const mAct = p.match(
      /^(?:(do\s+not|don't|does\s+not|doesn't|cannot|can't|never)\s+)?([A-Za-z]{2,20})(?:\s+(?:the\s+|a\s+|an\s+|all\s+)?([A-Za-z][A-Za-z\s'-]{1,28}))?$/i
    );
    if (mAct && !/^(?:is|are|was|were|be|been|being)$/i.test(mAct[2])) {
      const pol: 'POSITIVE' | 'NEGATIVE' = polarityOverride ?? (mAct[1] ? 'NEGATIVE' : 'POSITIVE');
      const rel = resolveCanonicalRelation(mAct[2], 'ACTION', corpus, ontology);
      const hasObj = Boolean(mAct[3] && mAct[3].trim());
      const obj = hasObj
        ? resolveCanonicalConcept(mAct[3].trim(), corpus, ontology, state)
        : makeEmptyObjectConcept();
      return {
        pattern: {
          subjectKind: 'VAR_X',
          relationKey: rel.relationKey,
          relationKind: 'ACTION',
          relationAr: rel.relationAr,
          relationEn: rel.relationEn,
          relationRoot: rel.relationRoot,
          objectKind: hasObj ? 'CONST' : 'NONE',
          objectKey: obj.key,
          objectAr: obj.arDefinite,
          objectEn: obj.enBare,
          objectRoot: obj.root,
          polarity: pol,
        },
        roots: [rel.relationRoot, ...(hasObj ? [obj.root] : [])],
      };
    }

    return null;
  };

  if (!isAr) {
    // Never intercept what-if questions ("If X, what happens?")
    if (/\bwhat\s+(?:happens|would\s+happen|will\s+happen)\b/i.test(cleaned)) return null;

    // 1. EN UNIVERSAL ALL: "All/Every <Class> <Predicate>"
    const mAll = cleaned.match(/^(?:all|every)\s+([A-Za-z][A-Za-z-]{1,28})\s+(.+)$/i);
    if (mAll) {
      const classConcept = resolveCanonicalConcept(mAll[1], corpus, ontology, state, { forcePluralClass: true });
      const built = buildVarConsequentFromEnPredicate(mAll[2]);
      if (built) {
        const ant: UniversalPredicatePattern = {
          subjectKind: 'VAR_X',
          relationKey: 'IS_A',
          relationKind: 'IS_A',
          relationAr: 'هو',
          relationEn: 'is a',
          relationRoot: 'ك-و-ن',
          objectKind: 'CONST',
          objectKey: classConcept.key,
          objectAr: classConcept.arBare,
          objectEn: classConcept.enBare,
          objectRoot: classConcept.root,
          polarity: 'POSITIVE',
        };
        const roots = Array.from(new Set([classConcept.root, ...built.roots].filter((r) => r && r.includes('-'))));
        return {
          language: 'EN',
          ruleKind: 'UNIVERSAL_ALL',
          antecedent: ant,
          consequent: built.pattern,
          clauseAr: `كل ${classConcept.arBare} ← ${built.pattern.polarity === 'NEGATIVE' ? 'لا ' : ''}${built.pattern.relationKind === 'IS_A' ? built.pattern.objectAr : `${built.pattern.relationAr} ${built.pattern.objectAr}`.trim()}`,
          clauseEn: `∀x: IS_A(x, ${classConcept.enBare}) ⇒ ${built.pattern.polarity === 'NEGATIVE' ? '¬' : ''}${built.pattern.relationKind === 'IS_A' ? `IS_A(x, ${built.pattern.objectEn})` : `${built.pattern.relationEn}(x${built.pattern.objectKind === 'CONST' ? `, ${built.pattern.objectEn}` : ''})`}`,
          roots,
          rawText: trimmed,
        };
      }
    }

    // 2. EN UNIVERSAL NO: "No <Class> <Predicate>"
    const mNo = cleaned.match(/^no\s+([A-Za-z][A-Za-z-]{1,28})\s+(.+)$/i);
    if (mNo) {
      const classConcept = resolveCanonicalConcept(mNo[1], corpus, ontology, state, { forcePluralClass: true });
      const built = buildVarConsequentFromEnPredicate(mNo[2], 'NEGATIVE');
      if (built) {
        const ant: UniversalPredicatePattern = {
          subjectKind: 'VAR_X',
          relationKey: 'IS_A',
          relationKind: 'IS_A',
          relationAr: 'هو',
          relationEn: 'is a',
          relationRoot: 'ك-و-ن',
          objectKind: 'CONST',
          objectKey: classConcept.key,
          objectAr: classConcept.arBare,
          objectEn: classConcept.enBare,
          objectRoot: classConcept.root,
          polarity: 'POSITIVE',
        };
        const roots = Array.from(new Set([classConcept.root, ...built.roots].filter((r) => r && r.includes('-'))));
        return {
          language: 'EN',
          ruleKind: 'UNIVERSAL_NO',
          antecedent: ant,
          consequent: built.pattern,
          clauseAr: `لا ${classConcept.arBare} ${built.pattern.relationKind === 'IS_A' ? built.pattern.objectAr : `${built.pattern.relationAr} ${built.pattern.objectAr}`.trim()}`,
          clauseEn: `∀x: IS_A(x, ${classConcept.enBare}) ⇒ ¬${built.pattern.relationKind === 'IS_A' ? `IS_A(x, ${built.pattern.objectEn})` : `${built.pattern.relationEn}(x${built.pattern.objectKind === 'CONST' ? `, ${built.pattern.objectEn}` : ''})`}`,
          roots,
          rawText: trimmed,
        };
      }
    }

    // 3. EN CONDITIONAL RULE: "If <P>, [then] <Q>" / "If <P> then <Q>"
    const mIf = cleaned.match(/^if\s+(.+?)(?:,\s*(?:then\s+)?|\s+then\s+)(.+)$/i);
    if (mIf) {
      const pRaw = mIf[1].trim();
      let qRaw = mIf[2].trim();
      const pParsed = parseUnifiedConceptualAssertion(pRaw, corpus, ontology, state, undefined, {
        allowConditionalClause: true,
      });
      if (pParsed) {
        const isGenericVar = /^(?:something|anything|someone|anyone|an\s+object|a\s+thing)$/i.test(pParsed.subjectRaw);
        // Resolve anaphoric "it" in consequent to antecedent subject
        const qHasIt = /^it\s+/i.test(qRaw);
        if (qHasIt) {
          qRaw = qRaw.replace(/^it\s+/i, `${pParsed.subjectRaw} `);
        }
        const qParsed = parseUnifiedConceptualAssertion(qRaw, corpus, ontology, state, undefined, {
          allowConditionalClause: true,
        });
        if (qParsed) {
          const pSubj = resolveCanonicalConcept(pParsed.subjectRaw, corpus, ontology, state);
          const pObj = pParsed.objectRaw === '__NONE__' ? makeEmptyObjectConcept() : resolveCanonicalConcept(pParsed.objectRaw, corpus, ontology, state);
          const pRel = resolveCanonicalRelation(pParsed.relationRaw, pParsed.relationKind, corpus, ontology);

          const qSubj = resolveCanonicalConcept(qParsed.subjectRaw, corpus, ontology, state);
          const qObj = qParsed.objectRaw === '__NONE__' ? makeEmptyObjectConcept() : resolveCanonicalConcept(qParsed.objectRaw, corpus, ontology, state);
          const qRel = resolveCanonicalRelation(qParsed.relationRaw, qParsed.relationKind, corpus, ontology);

          const ant: UniversalPredicatePattern = {
            subjectKind: isGenericVar ? 'VAR_X' : 'CONST',
            subjectKey: isGenericVar ? undefined : pSubj.key,
            subjectAr: isGenericVar ? undefined : pSubj.arDefinite,
            subjectEn: isGenericVar ? undefined : pSubj.enDisplay,
            subjectRoot: isGenericVar ? undefined : pSubj.root,
            relationKey: pRel.relationKey,
            relationKind: pParsed.relationKind,
            relationAr: pRel.relationAr,
            relationEn: pRel.relationEn,
            relationRoot: pRel.relationRoot,
            preposition: pParsed.preposition,
            objectKind: pParsed.objectRaw === '__NONE__' ? 'NONE' : 'CONST',
            objectKey: pObj.key,
            objectAr: pObj.arDefinite,
            objectEn: pObj.enBare,
            objectRoot: pObj.root,
            polarity: pParsed.polarity,
          };
          const consIsVar = isGenericVar && (qHasIt || qSubj.key === pSubj.key);
          const cons: UniversalPredicatePattern = {
            subjectKind: consIsVar ? 'VAR_X' : 'CONST',
            subjectKey: consIsVar ? undefined : qSubj.key,
            subjectAr: consIsVar ? undefined : qSubj.arDefinite,
            subjectEn: consIsVar ? undefined : qSubj.enDisplay,
            subjectRoot: consIsVar ? undefined : qSubj.root,
            relationKey: qRel.relationKey,
            relationKind: qParsed.relationKind,
            relationAr: qRel.relationAr,
            relationEn: qRel.relationEn,
            relationRoot: qRel.relationRoot,
            preposition: qParsed.preposition,
            objectKind: qParsed.objectRaw === '__NONE__' ? 'NONE' : 'CONST',
            objectKey: qObj.key,
            objectAr: qObj.arDefinite,
            objectEn: qObj.enBare,
            objectRoot: qObj.root,
            polarity: qParsed.polarity,
          };
          const pCl = formatConceptualClauses(pSubj, pRel, pParsed.relationKind, pObj, pParsed.polarity, pParsed.preposition);
          const qCl = formatConceptualClauses(qSubj, qRel, qParsed.relationKind, qObj, qParsed.polarity, qParsed.preposition);
          const roots = Array.from(
            new Set([pSubj.root, pRel.relationRoot, pObj.root, qSubj.root, qRel.relationRoot, qObj.root].filter((r) => r && r.includes('-')))
          );
          return {
            language: 'EN',
            ruleKind: 'CONDITIONAL_IF_THEN',
            antecedent: ant,
            consequent: cons,
            clauseAr: `إذا ${pCl.clauseAr} فإن ${qCl.clauseAr}`,
            clauseEn: `If ${pCl.clauseEn}, then ${qCl.clauseEn}`,
            roots,
            rawText: trimmed,
          };
        }
      }
    }

    return null;
  }

  // ---- ARABIC UNIVERSAL RULES & CONDITIONALS ----
  const bareAr = stripDiacritics(cleaned);

  // 1. AR UNIVERSAL ALL: "كل/جميع <Class> <Predicate>"
  //    e.g. "كل المعادن توصل الكهرباء", "كل البشر فانون", "كل الفلاسفة بشر"
  const mArAll = bareAr.match(/^(?:كل|جميع)\s+((?:ال)?[\u0621-\u064A]{2,})\s+(.+)$/);
  if (mArAll) {
    const classConcept = resolveCanonicalConcept(mArAll[1], corpus, ontology, state, { forcePluralClass: true });
    const predStr = mArAll[2].trim();
    const predToks = predStr.split(/\s+/);
    let cons: UniversalPredicatePattern | null = null;
    const extraRoots: string[] = [];

    // Negated verbal: "لا تطير" / "لا توصل الكهرباء"
    if (predToks[0] === 'لا' && predToks.length >= 2) {
      const rel = resolveCanonicalRelation(predToks[1], 'ACTION', corpus, ontology);
      const hasObj = predToks.length >= 3;
      const obj = hasObj ? resolveCanonicalConcept(predToks.slice(2).join(' '), corpus, ontology, state) : makeEmptyObjectConcept();
      extraRoots.push(rel.relationRoot, ...(hasObj ? [obj.root] : []));
      cons = {
        subjectKind: 'VAR_X',
        relationKey: rel.relationKey,
        relationKind: 'ACTION',
        relationAr: rel.relationAr,
        relationEn: rel.relationEn,
        relationRoot: rel.relationRoot,
        objectKind: hasObj ? 'CONST' : 'NONE',
        objectKey: obj.key,
        objectAr: obj.arDefinite,
        objectEn: obj.enBare,
        objectRoot: obj.root,
        polarity: 'NEGATIVE',
      };
    } else if (predToks.length >= 2 && /^[يت]/.test(predToks[0])) {
      // Transitive verbal: "توصل الكهرباء"
      const rel = resolveCanonicalRelation(predToks[0], 'ACTION', corpus, ontology);
      const obj = resolveCanonicalConcept(predToks.slice(1).join(' '), corpus, ontology, state);
      extraRoots.push(rel.relationRoot, obj.root);
      cons = {
        subjectKind: 'VAR_X',
        relationKey: rel.relationKey,
        relationKind: 'ACTION',
        relationAr: rel.relationAr,
        relationEn: rel.relationEn,
        relationRoot: rel.relationRoot,
        objectKind: 'CONST',
        objectKey: obj.key,
        objectAr: obj.arDefinite,
        objectEn: obj.enBare,
        objectRoot: obj.root,
        polarity: 'POSITIVE',
      };
    } else if (predToks.length === 1 && /^[يت]/.test(predToks[0]) && predToks[0].length >= 4) {
      // Intransitive verbal: "تطير" / "تذوب"
      const rel = resolveCanonicalRelation(predToks[0], 'ACTION', corpus, ontology);
      extraRoots.push(rel.relationRoot);
      cons = {
        subjectKind: 'VAR_X',
        relationKey: rel.relationKey,
        relationKind: 'ACTION',
        relationAr: rel.relationAr,
        relationEn: rel.relationEn,
        relationRoot: rel.relationRoot,
        objectKind: 'NONE',
        objectKey: '__NONE__',
        objectAr: '',
        objectEn: '',
        objectRoot: '',
        polarity: 'POSITIVE',
      };
    } else if (predToks.length === 1) {
      // Nominal class/adjective: "كل البشر فانون" / "كل الفلاسفة بشر"
      const target = resolveCanonicalConcept(predToks[0], corpus, ontology, state, { forcePluralClass: true });
      extraRoots.push(target.root);
      cons = {
        subjectKind: 'VAR_X',
        relationKey: 'IS_A',
        relationKind: 'IS_A',
        relationAr: 'هو',
        relationEn: 'is',
        relationRoot: 'ك-و-ن',
        objectKind: 'CONST',
        objectKey: target.key,
        objectAr: target.arBare,
        objectEn: target.enBare,
        objectRoot: target.root,
        polarity: 'POSITIVE',
      };
    }

    if (cons) {
      const ant: UniversalPredicatePattern = {
        subjectKind: 'VAR_X',
        relationKey: 'IS_A',
        relationKind: 'IS_A',
        relationAr: 'هو',
        relationEn: 'is a',
        relationRoot: 'ك-و-ن',
        objectKind: 'CONST',
        objectKey: classConcept.key,
        objectAr: classConcept.arBare,
        objectEn: classConcept.enBare,
        objectRoot: classConcept.root,
        polarity: 'POSITIVE',
      };
      const roots = Array.from(new Set([classConcept.root, ...extraRoots].filter((r) => r && r.includes('-'))));
      return {
        language: 'AR',
        ruleKind: 'UNIVERSAL_ALL',
        antecedent: ant,
        consequent: cons,
        clauseAr: cleaned,
        clauseEn: `∀x: IS_A(x, ${classConcept.enBare}) ⇒ ${cons.polarity === 'NEGATIVE' ? '¬' : ''}${cons.relationKind === 'IS_A' ? `IS_A(x, ${cons.objectEn})` : `${cons.relationEn}(x${cons.objectKind === 'CONST' ? `, ${cons.objectEn}` : ''})`}`,
        roots,
        rawText: trimmed,
      };
    }
  }

  // 2. AR UNIVERSAL NO: "لا [يوجد] <Class> <Predicate>"
  //    e.g. "لا زاحف يطير" / "لا معدن غاز"
  const mArNo = bareAr.match(/^لا\s+(?:يوجد\s+)?((?:ال)?[\u0621-\u064A]{2,})\s+(.+)$/);
  if (mArNo) {
    const classConcept = resolveCanonicalConcept(mArNo[1], corpus, ontology, state, { forcePluralClass: true });
    const predToks = mArNo[2].trim().split(/\s+/);
    let cons: UniversalPredicatePattern | null = null;
    const extraRoots: string[] = [];

    if (predToks.length >= 1 && /^[يت]/.test(predToks[0]) && predToks[0].length >= 4) {
      const rel = resolveCanonicalRelation(predToks[0], 'ACTION', corpus, ontology);
      const hasObj = predToks.length >= 2;
      const obj = hasObj ? resolveCanonicalConcept(predToks.slice(1).join(' '), corpus, ontology, state) : makeEmptyObjectConcept();
      extraRoots.push(rel.relationRoot, ...(hasObj ? [obj.root] : []));
      cons = {
        subjectKind: 'VAR_X',
        relationKey: rel.relationKey,
        relationKind: 'ACTION',
        relationAr: rel.relationAr,
        relationEn: rel.relationEn,
        relationRoot: rel.relationRoot,
        objectKind: hasObj ? 'CONST' : 'NONE',
        objectKey: obj.key,
        objectAr: obj.arDefinite,
        objectEn: obj.enBare,
        objectRoot: obj.root,
        polarity: 'NEGATIVE',
      };
    } else if (predToks.length === 1) {
      const target = resolveCanonicalConcept(predToks[0], corpus, ontology, state, { forcePluralClass: true });
      extraRoots.push(target.root);
      cons = {
        subjectKind: 'VAR_X',
        relationKey: 'IS_A',
        relationKind: 'IS_A',
        relationAr: 'هو',
        relationEn: 'is a',
        relationRoot: 'ك-و-ن',
        objectKind: 'CONST',
        objectKey: target.key,
        objectAr: target.arBare,
        objectEn: target.enBare,
        objectRoot: target.root,
        polarity: 'NEGATIVE',
      };
    }

    if (cons) {
      const ant: UniversalPredicatePattern = {
        subjectKind: 'VAR_X',
        relationKey: 'IS_A',
        relationKind: 'IS_A',
        relationAr: 'هو',
        relationEn: 'is a',
        relationRoot: 'ك-و-ن',
        objectKind: 'CONST',
        objectKey: classConcept.key,
        objectAr: classConcept.arBare,
        objectEn: classConcept.enBare,
        objectRoot: classConcept.root,
        polarity: 'POSITIVE',
      };
      const roots = Array.from(new Set([classConcept.root, ...extraRoots].filter((r) => r && r.includes('-'))));
      return {
        language: 'AR',
        ruleKind: 'UNIVERSAL_NO',
        antecedent: ant,
        consequent: cons,
        clauseAr: cleaned,
        clauseEn: `∀x: IS_A(x, ${classConcept.enBare}) ⇒ ¬${cons.relationKind === 'IS_A' ? `IS_A(x, ${cons.objectEn})` : `${cons.relationEn}(x${cons.objectKind === 'CONST' ? `, ${cons.objectEn}` : ''})`}`,
        roots,
        rawText: trimmed,
      };
    }
  }

  // 3. AR CONDITIONAL: "إذا <P> فإن <Q>" / "إذا <P>، <Q>"
  if (!/ماذا\s+يحدث/.test(bareAr)) {
    const mArIf = bareAr.match(/^(?:إذا|اذا|لو)\s+(.+?)\s+(?:فإن|فان|،\s*فإن|،\s*فان|،)\s*(.+)$/);
    if (mArIf) {
      const pParsed = parseUnifiedConceptualAssertion(mArIf[1].trim(), corpus, ontology, state, undefined, {
        allowConditionalClause: true,
      });
      const qParsed = parseUnifiedConceptualAssertion(mArIf[2].trim(), corpus, ontology, state, undefined, {
        allowConditionalClause: true,
      });
      if (pParsed && qParsed) {
        const pSubj = resolveCanonicalConcept(pParsed.subjectRaw, corpus, ontology, state);
        const pObj = pParsed.objectRaw === '__NONE__' ? makeEmptyObjectConcept() : resolveCanonicalConcept(pParsed.objectRaw, corpus, ontology, state);
        const pRel = resolveCanonicalRelation(pParsed.relationRaw, pParsed.relationKind, corpus, ontology);
        const qSubj = resolveCanonicalConcept(qParsed.subjectRaw, corpus, ontology, state);
        const qObj = qParsed.objectRaw === '__NONE__' ? makeEmptyObjectConcept() : resolveCanonicalConcept(qParsed.objectRaw, corpus, ontology, state);
        const qRel = resolveCanonicalRelation(qParsed.relationRaw, qParsed.relationKind, corpus, ontology);

        const ant: UniversalPredicatePattern = {
          subjectKind: 'CONST',
          subjectKey: pSubj.key,
          subjectAr: pSubj.arDefinite,
          subjectEn: pSubj.enDisplay,
          subjectRoot: pSubj.root,
          relationKey: pRel.relationKey,
          relationKind: pParsed.relationKind,
          relationAr: pRel.relationAr,
          relationEn: pRel.relationEn,
          relationRoot: pRel.relationRoot,
          objectKind: pParsed.objectRaw === '__NONE__' ? 'NONE' : 'CONST',
          objectKey: pObj.key,
          objectAr: pObj.arDefinite,
          objectEn: pObj.enBare,
          objectRoot: pObj.root,
          polarity: pParsed.polarity,
        };
        const cons: UniversalPredicatePattern = {
          subjectKind: 'CONST',
          subjectKey: qSubj.key,
          subjectAr: qSubj.arDefinite,
          subjectEn: qSubj.enDisplay,
          subjectRoot: qSubj.root,
          relationKey: qRel.relationKey,
          relationKind: qParsed.relationKind,
          relationAr: qRel.relationAr,
          relationEn: qRel.relationEn,
          relationRoot: qRel.relationRoot,
          objectKind: qParsed.objectRaw === '__NONE__' ? 'NONE' : 'CONST',
          objectKey: qObj.key,
          objectAr: qObj.arDefinite,
          objectEn: qObj.enBare,
          objectRoot: qObj.root,
          polarity: qParsed.polarity,
        };
        const roots = Array.from(
          new Set([pSubj.root, pRel.relationRoot, pObj.root, qSubj.root, qRel.relationRoot, qObj.root].filter((r) => r && r.includes('-')))
        );
        return {
          language: 'AR',
          ruleKind: 'CONDITIONAL_IF_THEN',
          antecedent: ant,
          consequent: cons,
          clauseAr: cleaned,
          clauseEn: `If ${pSubj.enDisplay} ${pRel.relationEn}${pObj.enBare ? ` ${pObj.enBare}` : ''}, then ${qSubj.enDisplay} ${qRel.relationEn}${qObj.enBare ? ` ${qObj.enBare}` : ''}`,
          roots,
          rawText: trimmed,
        };
      }
    }
  }

  return null;
}

/**
 * Pure, immutable commit of a compiled universal/causal rule into `SituationWorldState.universalRules`,
 * enforcing rule-level `CONTRADICTION_HALT` (`All X are Y` ⊥ `No X are Y`).
 */
export async function applyUniversalConceptualRule(
  parsed: ParsedUniversalRule,
  liveState: SituationWorldState | undefined,
  liveSalience: EntitySalienceRegister
): Promise<UniversalRuleApplyResult> {
  const baseState = liveState ?? createEmptySituationState();
  const existingRules = baseState.universalRules ?? [];

  const sameAnt = (a: UniversalPredicatePattern, b: UniversalPredicatePattern) =>
    a.subjectKind === b.subjectKind &&
    a.subjectKey === b.subjectKey &&
    a.relationKey === b.relationKey &&
    a.objectKey === b.objectKey &&
    a.polarity === b.polarity;

  const conflict = existingRules.find(
    (r) =>
      sameAnt(r.antecedent, parsed.antecedent) &&
      r.consequent.subjectKind === parsed.consequent.subjectKind &&
      r.consequent.subjectKey === parsed.consequent.subjectKey &&
      r.consequent.relationKey === parsed.consequent.relationKey &&
      r.consequent.objectKey === parsed.consequent.objectKey &&
      r.consequent.polarity !== parsed.consequent.polarity
  );

  if (conflict) {
    const haltHash = await sha256Hex(
      canonicalStringify({
        status: 'CONTRADICTION_HALT',
        kind: 'UNIVERSAL_RULE_CONFLICT',
        existingId: conflict.id,
        incoming: parsed.rawText,
      })
    );
    const reasonEn = `CONTRADICTION_HALT — Universal rule "${parsed.rawText}" directly contradicts committed rule [${conflict.id}] ("${conflict.premise}"). Live rule base was NOT mutated.`;
    const reasonAr = `توقّف تناقض في القواعد الكلية: «${parsed.clauseAr}» يناقض القاعدة الثابتة [${conflict.id}] («${conflict.premise}»).`;
    return {
      status: 'CONTRADICTION_HALT',
      nextState: baseState,
      nextSalience: liveSalience,
      arabicText: reasonAr,
      englishText: reasonEn,
      roots: parsed.roots,
      proofHash: haltHash,
      proofSteps: [
        `Committed rule [${conflict.id}]: ${conflict.clauseEn} ("${conflict.premise}")`,
        `Incoming rule: ${parsed.clauseEn} → Opposite consequent polarity (${conflict.consequent.polarity} ⊥ ${parsed.consequent.polarity})`,
        `Action: CONTRADICTION_HALT (zero mutation)`,
      ],
      contradictionReasonEn: reasonEn,
      contradictionReasonAr: reasonAr,
    };
  }

  const nextStep = baseState.stepCounter + 1;
  const ruleId = `UR-${existingRules.length + 1}`;
  const proofHash = await sha256Hex(
    canonicalStringify({
      status: 'VERIFIED',
      ruleId,
      ruleKind: parsed.ruleKind,
      antecedent: parsed.antecedent,
      consequent: parsed.consequent,
      step: nextStep,
    })
  );

  const rule: UniversalConceptualRule = {
    id: ruleId,
    ruleKind: parsed.ruleKind,
    antecedent: parsed.antecedent,
    consequent: parsed.consequent,
    clauseAr: parsed.clauseAr,
    clauseEn: parsed.clauseEn,
    roots: parsed.roots,
    step: nextStep,
    premise: parsed.rawText,
    proofHash,
  };

  const nextEntityDisplays = { ...baseState.entityDisplays };
  if (parsed.antecedent.objectKey && parsed.antecedent.objectAr) {
    nextEntityDisplays[parsed.antecedent.objectKey] = parsed.antecedent.objectAr;
  }
  if (parsed.consequent.objectKey && parsed.consequent.objectAr) {
    nextEntityDisplays[parsed.consequent.objectKey] = parsed.consequent.objectAr;
  }

  const nextState: SituationWorldState = {
    ...baseState,
    stepCounter: nextStep,
    entityDisplays: nextEntityDisplays,
    universalRules: [...existingRules, rule],
    eventLog: [
      ...baseState.eventLog,
      {
        step: nextStep,
        kind: parsed.ruleKind,
        premise: parsed.rawText,
        summary: `${ruleId}: ${parsed.clauseEn}`,
        proofHash,
      },
    ],
  };

  const rootsStr = parsed.roots.map((r) => `(${r})`).join(' · ');
  const englishText = `Verified and compiled universal rule [${ruleId}]: ${parsed.clauseEn}.${rootsStr ? ` Anchored in Arabic roots ${rootsStr}.` : ''}`;
  const arabicText = `تمّ تثبيت القاعدة الكلية [${ruleId}]: ${parsed.clauseAr}.`;

  return {
    status: 'VERIFIED',
    rule,
    nextState,
    nextSalience: liveSalience,
    arabicText,
    englishText,
    roots: parsed.roots,
    proofHash,
    proofSteps: [
      `Compiled [${ruleId}] (${parsed.ruleKind}): ${parsed.clauseEn}`,
      `Arabic-Core Canonical Form: ${parsed.clauseAr}`,
      `Premise (step #${nextStep}): "${parsed.rawText}"`,
    ],
  };
}

/**
 * Pure, immutable commit of a parsed conceptual assertion into the ONE unified
 * `SituationWorldState` + `EntitySalienceRegister`, enforcing strict
 * `CONTRADICTION_HALT` against BOTH direct facts AND multi-hop derived closure!
 */
export async function applyUnifiedConceptualAssertion(
  parsed: ParsedUnifiedAssertion,
  liveState: SituationWorldState | undefined,
  liveSalience: EntitySalienceRegister,
  corpus: LexiconCorpus = DEFAULT_LEXICON,
  ontology: ArabicOntologyPack = DEFAULT_ARABIC_ONTOLOGY
): Promise<UnifiedAssertionResult> {
  const baseState = liveState ?? createEmptySituationState();

  if (parsed.ambiguousTie) {
    const tieHash = await sha256Hex(
      canonicalStringify({ status: 'AMBIGUOUS_TIE', tie: parsed.ambiguousTie, raw: parsed.rawText })
    );
    return {
      status: 'AMBIGUOUS_TIE',
      nextState: baseState,
      nextSalience: liveSalience,
      arabicText: `توقّف احترازي (AMBIGUOUS_TIE): الضمير «${parsed.ambiguousTie.pronoun}» يحتمل أكثر من مرجع (${parsed.ambiguousTie.candidates.join(' | ')}).`,
      englishText: `AMBIGUOUS_TIE — Pronoun "${parsed.ambiguousTie.pronoun}" ties between ${parsed.ambiguousTie.candidates.join(' and ')}; refusing to guess.`,
      roots: [],
      proofHash: tieHash,
      proofSteps: [`Ambiguous pronoun "${parsed.ambiguousTie.pronoun}" → [${parsed.ambiguousTie.candidates.join(', ')}]`],
    };
  }

  const subj = resolveCanonicalConcept(parsed.subjectRaw, corpus, ontology, baseState);
  const obj =
    parsed.objectRaw === '__NONE__'
      ? makeEmptyObjectConcept()
      : resolveCanonicalConcept(parsed.objectRaw, corpus, ontology, baseState);
  const rel = resolveCanonicalRelation(parsed.relationRaw, parsed.relationKind, corpus, ontology);
  const factKey = `${subj.key}|${rel.relationKey}|${obj.key}`;
  const roots = Array.from(
    new Set([subj.root, rel.relationRoot, obj.root].filter((r) => r && r.includes('-')))
  );

  const { clauseAr, clauseEn } = formatConceptualClauses(
    subj,
    rel,
    parsed.relationKind,
    obj,
    parsed.polarity,
    parsed.preposition,
    parsed.relationKind === 'IS_A' && parsed.relationRaw === 'is'
  );

  const existingConcepts = baseState.conceptualRelations ?? {};
  const existing = existingConcepts[factKey];

  // STRICT CONTRADICTION GUARD (Direct OR Derived via Universal Closure):
  const closure = deriveUnifiedClosure(baseState, corpus, ontology);
  const entailedEntry = closure.facts.get(factKey);
  const conflictFact = existing && existing.polarity !== parsed.polarity
    ? existing
    : entailedEntry && entailedEntry.fact.polarity !== parsed.polarity
      ? entailedEntry.fact
      : undefined;

  if (conflictFact) {
    const isDerivedConflict = !existing && Boolean(entailedEntry?.derived);
    const haltHash = await sha256Hex(
      canonicalStringify({
        status: 'CONTRADICTION_HALT',
        factKey,
        existing: conflictFact.premise,
        incoming: parsed.rawText,
        derived: isDerivedConflict,
      })
    );
    const reasonEn = isDerivedConflict
      ? `CONTRADICTION_HALT — "${parsed.rawText}" contradicts logically entailed fact "${capitalizeFirst(conflictFact.clauseEn)}" (derived from: ${conflictFact.premise}). Live knowledge base was NOT mutated.`
      : `CONTRADICTION_HALT — "${parsed.rawText}" directly contradicts committed fact "${capitalizeFirst(conflictFact.clauseEn)}" (premise: "${conflictFact.premise}"). Live knowledge base was NOT mutated.`;
    const reasonAr = `توقّف تناقض: «${clauseAr}» يناقض الحقيقة ${isDerivedConflict ? 'المستنتجة' : 'الثابتة'} «${conflictFact.clauseAr}».`;
    return {
      status: 'CONTRADICTION_HALT',
      nextState: baseState, // ZERO MUTATION
      nextSalience: liveSalience,
      arabicText: reasonAr,
      englishText: reasonEn,
      roots,
      proofHash: haltHash,
      proofSteps: [
        ...(isDerivedConflict && entailedEntry
          ? entailedEntry.provenanceSteps
          : [`Committed fact [${conflictFact.id}]: ${conflictFact.clauseAr} / ${conflictFact.clauseEn} (step #${conflictFact.step})`]),
        `Incoming claim: ${clauseAr} / ${clauseEn} → Polarity conflict (${conflictFact.polarity} ⊥ ${parsed.polarity})`,
        `Action: CONTRADICTION_HALT (live state preserved intact)`,
      ],
      contradictionReasonEn: reasonEn,
      contradictionReasonAr: reasonAr,
    };
  }

  const nextStep = baseState.stepCounter + 1;
  const proofHash = await sha256Hex(
    canonicalStringify({
      status: 'VERIFIED',
      factKey,
      clauseAr,
      clauseEn,
      polarity: parsed.polarity,
      roots,
      step: nextStep,
    })
  );

  const fact: ConceptualRelationFact = {
    id: `CF-${nextStep}`,
    subjectKey: subj.key,
    subjectAr: subj.arDefinite,
    subjectEn: subj.enDisplay,
    subjectRoot: subj.root,
    relationKey: rel.relationKey,
    relationKind: parsed.relationKind,
    relationAr: rel.relationAr,
    relationEn: rel.relationEn,
    relationRoot: rel.relationRoot,
    objectKey: obj.key,
    objectAr: parsed.relationKind === 'IS_A' ? obj.arBare : obj.arDefinite,
    objectEn: obj.enBare,
    objectRoot: obj.root,
    polarity: parsed.polarity,
    clauseAr,
    clauseEn,
    source: 'USER_ASSERTION',
    step: nextStep,
    premise: parsed.rawText,
    proofHash,
  };

  const nextEntityDisplays: Record<string, string> = {
    ...baseState.entityDisplays,
    [subj.key]: subj.arDefinite,
  };
  if (obj.key !== '__NONE__') {
    nextEntityDisplays[obj.key] = obj.arDefinite;
  }

  const nextState: SituationWorldState = {
    ...baseState,
    stepCounter: nextStep,
    entityDisplays: nextEntityDisplays,
    conceptualRelations: {
      ...existingConcepts,
      [factKey]: fact,
    },
    eventLog: [
      ...baseState.eventLog,
      {
        step: nextStep,
        kind: `CONCEPT_${parsed.relationKind}`,
        premise: parsed.rawText,
        summary: `${clauseAr} (${clauseEn})`,
        proofHash,
      },
    ],
  };

  const mentions: Array<{ surface: string; role: 'subject' | 'object'; animacyHint?: 'animate' | 'inanimate' }> = [
    {
      surface: hasArabicScript(subj.arDefinite) ? subj.arDefinite : subj.enDisplay,
      role: 'subject',
      animacyHint: subj.animacy,
    },
  ];
  if (obj.key !== '__NONE__') {
    mentions.push({
      surface: hasArabicScript(obj.arDefinite) ? obj.arDefinite : obj.enBare,
      role: 'object',
      animacyHint: obj.animacy,
    });
  }
  const nextSalience = registerDiscourseMentions(liveSalience, mentions);

  const rootsStr = roots.map((r) => `(${r})`).join(' · ');
  const englishText =
    parsed.language === 'EN'
      ? `Verified and recorded in the unified Arabic-core knowledge base: ${capitalizeFirst(clauseEn)}.${rootsStr ? ` Anchored in roots ${rootsStr}.` : ''}`
      : `Verified: ${capitalizeFirst(clauseEn)}.`;
  const arabicText = clauseAr;

  return {
    status: 'VERIFIED',
    fact,
    nextState,
    nextSalience,
    arabicText,
    englishText,
    roots,
    proofHash,
    proofSteps: [
      ...(parsed.resolvedPronounNote ? [parsed.resolvedPronounNote] : []),
      `Canonical Arabic-Core Triple: (${subj.key} [${subj.root}], ${rel.relationKey}, ${obj.key} [${obj.root}]) · polarity=${parsed.polarity}`,
      `Verified Clause [${fact.id}]: ${clauseAr} ↔ ${capitalizeFirst(clauseEn)}`,
    ],
  };
}

// ============================================================================
// 5B. DISJUNCTIVE SYLLOGISM PARSER & APPLIER (`Either A or B`, `إما A أو B`)
// ============================================================================

export interface ParsedDisjunctiveAssertion {
  language: 'AR' | 'EN';
  branches: UniversalPredicatePattern[];
  clauseAr: string;
  clauseEn: string;
  roots: string[];
  rawText: string;
  mentionedEntities: string[];
}

export interface DisjunctiveAssertionResult {
  status: 'VERIFIED' | 'CONTRADICTION_HALT';
  disjunction?: DisjunctiveConstraintFact;
  nextState: SituationWorldState;
  nextSalience: EntitySalienceRegister;
  arabicText: string;
  englishText: string;
  roots: string[];
  proofHash: string;
  proofSteps: string[];
  contradictionReasonEn?: string;
  contradictionReasonAr?: string;
}

export function parseDisjunctiveAssertion(
  rawInput: string,
  corpus: LexiconCorpus = DEFAULT_LEXICON,
  ontology: ArabicOntologyPack = DEFAULT_ARABIC_ONTOLOGY,
  state?: SituationWorldState
): ParsedDisjunctiveAssertion | null {
  const trimmed = rawInput.trim();
  if (!trimmed || trimmed.startsWith('/') || trimmed.includes('\n') || /[?؟]$/.test(trimmed)) {
    return null;
  }
  const cleaned = trimmed.replace(/[.!،؛]+$/, '').trim();
  if (!cleaned) return null;

  const isAr = hasArabicScript(cleaned);
  let branchTexts: string[] = [];

  if (!isAr) {
    // 1. "Either <A> or <B> [or <C>...]"
    const mEither = cleaned.match(/^either\s+(.+)$/i);
    if (mEither) {
      branchTexts = mEither[1]
        .split(/\s+or\s+/i)
        .map((s) => s.trim())
        .filter(Boolean);
    } else {
      // 2. "<Subject> is either <PredA> or <PredB>" (e.g. "Ali is either in the kitchen or in the garden")
      const mSubjEither = cleaned.match(
        /^([A-Za-z][A-Za-z\s'-]{0,28}?)\s+(is|are)\s+either\s+(.+?)\s+or\s+(.+)$/i
      );
      if (mSubjEither) {
        const subj = mSubjEither[1].trim();
        const cop = mSubjEither[2].trim();
        const preds = [mSubjEither[3].trim(), ...mSubjEither[4].split(/\s+or\s+/i).map((s) => s.trim())].filter(Boolean);
        branchTexts = preds.map((p) => `${subj} ${cop} ${p}`);
      }
    }
  } else {
    const bareAr = stripDiacritics(cleaned);
    // 1. "إما [أن] <A> أو <B>"
    const mArEither = bareAr.match(/^(?:إما|اما)\s+(?:أن\s+|ان\s+)?(.+)$/);
    if (mArEither) {
      branchTexts = mArEither[1]
        .split(/\s+(?:أو|او)\s+/)
        .map((s) => s.replace(/^(?:أن|ان)\s+/, '').trim())
        .filter(Boolean);
    } else {
      // 2. "<Subject> إما <PredA> أو <PredB>"
      const mArSubjEither = bareAr.match(/^((?:ال)?[\u0621-\u064A]{2,})\s+(?:إما|اما)\s+(.+?)\s+(?:أو|او)\s+(.+)$/);
      if (mArSubjEither) {
        const subj = mArSubjEither[1].trim();
        const preds = [mArSubjEither[2].trim(), ...mArSubjEither[3].split(/\s+(?:أو|او)\s+/).map((s) => s.trim())].filter(Boolean);
        branchTexts = preds.map((p) => `${subj} ${p}`);
      }
    }
  }

  if (branchTexts.length < 2) return null;

  const branches: UniversalPredicatePattern[] = [];
  const clauseArs: string[] = [];
  const clauseEns: string[] = [];
  const rootSet = new Set<string>();
  const mentionedEntities: string[] = [];

  for (const bText of branchTexts) {
    const parsedB = parseUnifiedConceptualAssertion(bText, corpus, ontology, state, undefined, {
      allowConditionalClause: true,
    });
    if (!parsedB) return null;

    const subj = resolveCanonicalConcept(parsedB.subjectRaw, corpus, ontology, state);
    const rel = resolveCanonicalRelation(parsedB.relationRaw, parsedB.relationKind, corpus, ontology);
    const obj =
      parsedB.objectRaw === '__NONE__'
        ? makeEmptyObjectConcept()
        : resolveCanonicalConcept(parsedB.objectRaw, corpus, ontology, state);

    const pat: UniversalPredicatePattern = {
      subjectKind: 'CONST',
      subjectKey: subj.key,
      subjectAr: subj.arDefinite,
      subjectEn: subj.enDisplay,
      subjectRoot: subj.root,
      relationKey: rel.relationKey,
      relationKind: parsedB.relationKind,
      relationAr: rel.relationAr,
      relationEn: rel.relationEn,
      relationRoot: rel.relationRoot,
      preposition: parsedB.preposition ?? (rel.relationKey === 'IN_STATE:in' ? 'in the' : undefined),
      objectKind: parsedB.objectRaw === '__NONE__' ? 'NONE' : 'CONST',
      objectKey: obj.key,
      objectAr: parsedB.relationKind === 'IS_A' ? obj.arBare : obj.arDefinite,
      objectEn: obj.enBare,
      objectRoot: obj.root,
      polarity: parsedB.polarity,
    };

    const { clauseAr, clauseEn } = formatConceptualClauses(
      subj,
      rel,
      parsedB.relationKind,
      obj,
      parsedB.polarity,
      pat.preposition,
      parsedB.relationKind === 'IS_A' && parsedB.relationRaw === 'is'
    );

    branches.push(pat);
    clauseArs.push(clauseAr);
    clauseEns.push(clauseEn);
    if (subj.root.includes('-')) rootSet.add(subj.root);
    if (rel.relationRoot.includes('-')) rootSet.add(rel.relationRoot);
    if (obj.root.includes('-')) rootSet.add(obj.root);
    mentionedEntities.push(subj.enDisplay);
    if (obj.enBare && obj.key !== '__NONE__') mentionedEntities.push(obj.enBare);
  }

  return {
    language: isAr ? 'AR' : 'EN',
    branches,
    clauseAr: `إما ${clauseArs.join(' أو ')}`,
    clauseEn: `Either ${clauseEns.join(' or ')}`,
    roots: Array.from(rootSet),
    rawText: trimmed,
    mentionedEntities: Array.from(new Set(mentionedEntities)),
  };
}

export async function applyDisjunctiveAssertion(
  parsed: ParsedDisjunctiveAssertion,
  liveState: SituationWorldState | undefined,
  liveSalience: EntitySalienceRegister,
  corpus: LexiconCorpus = DEFAULT_LEXICON,
  ontology: ArabicOntologyPack = DEFAULT_ARABIC_ONTOLOGY
): Promise<DisjunctiveAssertionResult> {
  const baseState = liveState ?? createEmptySituationState();
  const nextState = cloneSituationState(baseState);
  const step = nextState.stepCounter + 1;
  const existingDisjs = nextState.disjunctions ?? [];
  const id = `DJ-${existingDisjs.length + 1}`;
  const proofHash = await sha256Hex(
    canonicalStringify({
      id,
      branches: parsed.branches.map((b) => `${b.subjectKey}|${b.relationKey}|${b.objectKey}|${b.polarity}`),
      step,
    })
  );

  const disjunction: DisjunctiveConstraintFact = {
    id,
    branches: parsed.branches,
    clauseAr: parsed.clauseAr,
    clauseEn: parsed.clauseEn,
    roots: parsed.roots,
    step,
    premise: parsed.rawText,
    proofHash,
  };

  nextState.stepCounter = step;
  nextState.disjunctions = [...existingDisjs, disjunction];
  for (const b of parsed.branches) {
    if (b.subjectKey && b.subjectEn) {
      nextState.entityDisplays[b.subjectKey] = b.subjectEn;
    }
  }
  nextState.eventLog.push({
    step,
    kind: 'DISJUNCTIVE_CONSTRAINT',
    premise: parsed.rawText,
    summary: `[${id}] ${parsed.clauseEn} (${parsed.clauseAr})`,
    proofHash,
  });

  // Verify closure consistency: if every branch is ALREADY refuted -> CONTRADICTION_HALT (no mutation!)
  const closureCheck = deriveUnifiedClosure(nextState, corpus, ontology);
  if (closureCheck.contradictions.length > 0) {
    const conflict = closureCheck.contradictions[0];
    const haltHash = await sha256Hex(
      canonicalStringify({ halt: 'DISJUNCTION_CONTRADICTION', id, conflictKey: conflict.factKey })
    );
    const reasonEn = `CONTRADICTION_HALT — Disjunction "${parsed.rawText}" has all branches refuted by existing verified facts. Live knowledge base was NOT mutated.`;
    const reasonAr = `توقّف تناقض منطقي (CONTRADICTION_HALT): جميع بدائل الجملة الشرطية المنفصلة «${parsed.rawText}» منفية مسبقاً بالحقائق الثابتة.`;
    return {
      status: 'CONTRADICTION_HALT',
      nextState: baseState,
      nextSalience: liveSalience,
      arabicText: reasonAr,
      englishText: reasonEn,
      roots: parsed.roots,
      proofHash: haltHash,
      proofSteps: [reasonEn],
      contradictionReasonEn: reasonEn,
      contradictionReasonAr: reasonAr,
    };
  }

  const nextSalience = registerDiscourseMentions(
    liveSalience,
    parsed.mentionedEntities.map((surface, idx) => ({
      surface,
      role: idx === 0 ? 'subject' : 'object',
    }))
  );

  const rootsTag = parsed.roots.length > 0 ? ` · Roots ${parsed.roots.map((r) => `(${r})`).join(' ')}` : '';
  return {
    status: 'VERIFIED',
    disjunction,
    nextState,
    nextSalience,
    arabicText: `تم التحقق وتسجيل القيد المنفصل [${id}]: ${parsed.clauseAr}.`,
    englishText: `Verified and recorded disjunctive constraint [${id}]: ${parsed.clauseEn}.${rootsTag}`,
    roots: parsed.roots,
    proofHash,
    proofSteps: [
      `Disjunction [${id}] compiled into ${parsed.branches.length} canonical Arabic-core branches.`,
      ...parsed.branches.map(
        (b, i) => `Branch ${i + 1}: (${b.subjectKey}, ${b.relationKey}, ${b.objectKey}) · polarity=${b.polarity}`
      ),
    ],
  };
}

// ============================================================================
// 6. UNIFIED CONCEPTUAL QUERY PARSER & EVALUATOR (EN & AR + PRONOUNS)
// ============================================================================

export type ParsedUnifiedQuery =
  | {
      kind: 'YES_NO_CONCEPT';
      language: 'AR' | 'EN';
      subjectRaw: string;
      relationKind: 'IS_A' | 'ROLE_OF' | 'PREDICATE_FOR' | 'ACTION' | 'IN_STATE';
      relationRaw: string;
      preposition?: string;
      objectRaw: string;
      resolvedPronounNote?: string;
      ambiguousTie?: { pronoun: string; candidates: string[] };
    }
  | {
      kind: 'WHY_CONCEPT';
      language: 'AR' | 'EN';
      subjectRaw: string;
      relationKind: 'IS_A' | 'ROLE_OF' | 'PREDICATE_FOR' | 'ACTION' | 'IN_STATE';
      relationRaw: string;
      preposition?: string;
      objectRaw: string;
    }
  | {
      kind: 'WHAT_IF_CONCEPT';
      language: 'AR' | 'EN';
      hypothesisRaw: string;
    }
  | {
      kind: 'WH_LOCATION';
      language: 'AR' | 'EN';
      subjectRaw: string;
    }
  | {
      kind: 'WH_SUBJECT_BY_ROLE';
      language: 'AR' | 'EN';
      relationKind: 'ROLE_OF' | 'PREDICATE_FOR';
      relationRaw: string;
      objectRaw: string;
    }
  | {
      kind: 'WH_ASPECT_OF_ACTIVE';
      language: 'AR' | 'EN';
      aspectRaw: string;
      activeEntitySurface: string;
    };

export function parseUnifiedConceptualQuery(
  rawInput: string,
  state?: SituationWorldState,
  salience?: EntitySalienceRegister
): ParsedUnifiedQuery | null {
  const trimmed = rawInput.trim();
  if (!trimmed || trimmed.startsWith('/') || trimmed.includes('\n')) return null;

  const isAr = hasArabicScript(trimmed);
  const cleaned = trimmed.replace(/[?؟.!]+$/, '').trim();

  if (!isAr) {
    // 0. NON-MUTATING HYPOTHETICAL WHAT-IF SIMULATION:
    //    "What happens if <P>?", "If <P>, what happens?", "What would happen if <P>?"
    const whatIf1 = cleaned.match(/^what\s+(?:happens|would\s+happen|will\s+happen)\s+(?:if|when)\s+(.+)$/i);
    if (whatIf1) {
      return { kind: 'WHAT_IF_CONCEPT', language: 'EN', hypothesisRaw: whatIf1[1].trim() };
    }
    const whatIf2 = cleaned.match(/^(?:if|suppose|assuming)\s+(.+?)(?:,\s*|\s+)what\s+(?:happens|would\s+happen|will\s+happen)$/i);
    if (whatIf2) {
      return { kind: 'WHAT_IF_CONCEPT', language: 'EN', hypothesisRaw: whatIf2[1].trim() };
    }

    // 0B. WHY PROOF EXPLANATION QUERY:
    //     "Why does copper conduct electricity?", "Why is Socrates mortal?", "Why doesn't a snake fly?"
    const whyEn = cleaned.match(/^why\s+(is|are|isn't|aren't|does|do|doesn't|does\s+not|don't|cannot|can't)\s+(.+)$/i);
    if (whyEn) {
      const aux = whyEn[1].toLowerCase();
      const rest = whyEn[2].trim().replace(/\bnot\s+/i, '');
      const synthYn =
        aux === 'is' || aux === 'are' || aux === "isn't" || aux === "aren't"
          ? `${aux.startsWith('are') ? 'are' : 'is'} ${rest}?`
          : `does ${rest}?`;
      const inner = parseUnifiedConceptualQuery(synthYn, state, salience);
      if (inner && inner.kind === 'YES_NO_CONCEPT') {
        return {
          kind: 'WHY_CONCEPT',
          language: 'EN',
          subjectRaw: inner.subjectRaw,
          relationKind: inner.relationKind,
          relationRaw: inner.relationRaw,
          preposition: inner.preposition,
          objectRaw: inner.objectRaw,
        };
      }
    }

    // 1. WH_SUBJECT_BY_ROLE: "What is the source of life?", "What is essential for life?"
    const whRole = cleaned.match(
      /^what\s+(?:is|are)\s+(?:the|a|an)\s+([A-Za-z][A-Za-z-]{1,28})\s+of\s+(?:the\s+|all\s+)?([A-Za-z][A-Za-z\s'-]{1,36})$/i
    );
    if (whRole) {
      return {
        kind: 'WH_SUBJECT_BY_ROLE',
        language: 'EN',
        relationKind: 'ROLE_OF',
        relationRaw: whRole[1].trim(),
        objectRaw: whRole[2].trim(),
      };
    }

    const whPredFor = cleaned.match(
      /^what\s+(?:is|are)\s+([A-Za-z][A-Za-z-]{2,28})\s+(?:for|to)\s+(?:the\s+|all\s+)?([A-Za-z][A-Za-z\s'-]{1,36})$/i
    );
    if (whPredFor && !SITUATION_STATE_ADJS.has(whPredFor[1].toLowerCase())) {
      return {
        kind: 'WH_SUBJECT_BY_ROLE',
        language: 'EN',
        relationKind: 'PREDICATE_FOR',
        relationRaw: whPredFor[1].trim(),
        objectRaw: whPredFor[2].trim(),
      };
    }

    // 2. YES_NO ROLE_OF: "Is water the source of life?", "Is it the source of life?"
    const ynRole = cleaned.match(
      /^(?:is|are)\s+([A-Za-z][A-Za-z\s'-]{0,36}?)\s+(?:the|a|an)\s+([A-Za-z][A-Za-z-]{1,28})\s+of\s+(?:the\s+|all\s+)?([A-Za-z][A-Za-z\s'-]{1,36})$/i
    );
    if (ynRole) {
      const pron = resolveUnifiedPronoun(ynRole[1].trim(), salience, state);
      return {
        kind: 'YES_NO_CONCEPT',
        language: 'EN',
        subjectRaw: pron.resolvedSurface,
        relationKind: 'ROLE_OF',
        relationRaw: ynRole[2].trim(),
        preposition: 'of',
        objectRaw: ynRole[3].trim(),
        resolvedPronounNote: pron.replacedFrom
          ? `Resolved "${pron.replacedFrom}" → "${pron.resolvedSurface}" from unified salience register.`
          : undefined,
        ambiguousTie: pron.ambiguousTie,
      };
    }

    // 3. YES_NO PREDICATE_FOR: "Is water essential for life?"
    const ynPredFor = cleaned.match(
      /^(?:is|are)\s+([A-Za-z][A-Za-z\s'-]{0,36}?)\s+([A-Za-z][A-Za-z-]{2,28})\s+(for|to)\s+(?:the\s+|all\s+)?([A-Za-z][A-Za-z\s'-]{1,36})$/i
    );
    if (ynPredFor && !SITUATION_STATE_ADJS.has(ynPredFor[2].toLowerCase())) {
      const pron = resolveUnifiedPronoun(ynPredFor[1].trim(), salience, state);
      return {
        kind: 'YES_NO_CONCEPT',
        language: 'EN',
        subjectRaw: pron.resolvedSurface,
        relationKind: 'PREDICATE_FOR',
        relationRaw: ynPredFor[2].trim(),
        preposition: ynPredFor[3].toLowerCase(),
        objectRaw: ynPredFor[4].trim(),
        resolvedPronounNote: pron.replacedFrom
          ? `Resolved "${pron.replacedFrom}" → "${pron.resolvedSurface}" from unified salience register.`
          : undefined,
        ambiguousTie: pron.ambiguousTie,
      };
    }

    // 4. YES_NO IS_A (with a/an): "Is water a compound?", "Is copper a metal?"
    const ynIsA = cleaned.match(
      /^(?:is|are)\s+(?:the\s+|a\s+|an\s+)?([A-Za-z][A-Za-z\s'-]{0,36}?)\s+(?:a|an)\s+([A-Za-z][A-Za-z\s-]{1,32})$/i
    );
    if (ynIsA && !SITUATION_STATE_ADJS.has(ynIsA[2].trim().toLowerCase())) {
      const pron = resolveUnifiedPronoun(ynIsA[1].trim(), salience, state);
      return {
        kind: 'YES_NO_CONCEPT',
        language: 'EN',
        subjectRaw: pron.resolvedSurface,
        relationKind: 'IS_A',
        relationRaw: 'is a',
        objectRaw: ynIsA[2].trim(),
        resolvedPronounNote: pron.replacedFrom
          ? `Resolved "${pron.replacedFrom}" → "${pron.resolvedSurface}" from unified salience register.`
          : undefined,
        ambiguousTie: pron.ambiguousTie,
      };
    }

    // 0C. EN WH_LOCATION: "Where is Ali?" (answers deduced locations from Disjunctive Syllogism / Modus Ponens)
    const whereEn = cleaned.match(/^where\s+(?:is|are)\s+(?:the\s+)?([A-Za-z][A-Za-z\s'-]{0,28})$/i);
    if (whereEn && ((state?.disjunctions?.length ?? 0) > 0 || (state?.universalRules?.length ?? 0) > 0)) {
      const pron = resolveUnifiedPronoun(whereEn[1].trim(), salience, state);
      return {
        kind: 'WH_LOCATION',
        language: 'EN',
        subjectRaw: pron.resolvedSurface,
      };
    }

    // 4B. YES_NO LOCATION: "Is Ali in the garden?", "Is Ali at work?"
    const hasRulesOrDisj =
      (state?.universalRules?.length ?? 0) > 0 || (state?.disjunctions?.length ?? 0) > 0;
    const ynLoc = cleaned.match(
      /^(?:is|are)\s+(?:the\s+|a\s+|an\s+)?([A-Za-z][A-Za-z\s'-]{0,28}?)\s+(in|at|inside)\s+(?:the\s+|a\s+|an\s+)?([A-Za-z][A-Za-z\s'-]{1,28})$/i
    );
    if (ynLoc && hasRulesOrDisj) {
      const pron = resolveUnifiedPronoun(ynLoc[1].trim(), salience, state);
      return {
        kind: 'YES_NO_CONCEPT',
        language: 'EN',
        subjectRaw: pron.resolvedSurface,
        relationKind: 'IN_STATE',
        relationRaw: 'in',
        preposition: 'in the',
        objectRaw: ynLoc[3].trim(),
        resolvedPronounNote: pron.replacedFrom
          ? `Resolved "${pron.replacedFrom}" → "${pron.resolvedSurface}" from unified salience register.`
          : undefined,
        ambiguousTie: pron.ambiguousTie,
      };
    }

    // 4C. YES_NO BARE CLASS/ADJECTIVAL OR DEDUCED STATE: "Is Socrates mortal?", "Are philosophers mortal?", "Is the circuit open?"
    const ynBarePred = cleaned.match(
      /^(?:is|are)\s+(?:the\s+|a\s+|an\s+|all\s+)?([A-Za-z][A-Za-z\s'-]{0,32}?)\s+([A-Za-z][A-Za-z-]{2,26})$/i
    );
    if (ynBarePred) {
      const predWord = ynBarePred[2].trim();
      const isStateAdj = SITUATION_STATE_ADJS.has(predWord.toLowerCase());
      if (!isStateAdj) {
        const pron = resolveUnifiedPronoun(ynBarePred[1].trim(), salience, state);
        return {
          kind: 'YES_NO_CONCEPT',
          language: 'EN',
          subjectRaw: pron.resolvedSurface,
          relationKind: 'IS_A',
          relationRaw: 'is',
          objectRaw: predWord,
          resolvedPronounNote: pron.replacedFrom
            ? `Resolved "${pron.replacedFrom}" → "${pron.resolvedSurface}" from unified salience register.`
            : undefined,
          ambiguousTie: pron.ambiguousTie,
        };
      }
      if (isStateAdj && hasRulesOrDisj) {
        const pron = resolveUnifiedPronoun(ynBarePred[1].trim(), salience, state);
        return {
          kind: 'YES_NO_CONCEPT',
          language: 'EN',
          subjectRaw: pron.resolvedSurface,
          relationKind: 'IN_STATE',
          relationRaw: predWord.toLowerCase(),
          objectRaw: predWord.toLowerCase(),
          resolvedPronounNote: pron.replacedFrom
            ? `Resolved "${pron.replacedFrom}" → "${pron.resolvedSurface}" from unified salience register.`
            : undefined,
          ambiguousTie: pron.ambiguousTie,
        };
      }
    }

    // 5. YES_NO TRANSITIVE ACTION: "Does copper conduct electricity?", "Does the sun warm the earth?"
    const ynAction = cleaned.match(
      /^(?:does|do|can)\s+(?:the\s+|a\s+|an\s+|all\s+)?([A-Za-z][A-Za-z\s'-]{0,28}?)\s+([A-Za-z]{3,20})\s+(?:the\s+|a\s+|an\s+|all\s+)?([A-Za-z][A-Za-z\s'-]{1,28})$/i
    );
    if (
      ynAction &&
      !/^(?:a|an|the|all)$/i.test(ynAction[1].trim()) &&
      !CLASSIC_UXBRIDGE_VERBS.has(ynAction[2].toLowerCase())
    ) {
      const pron = resolveUnifiedPronoun(ynAction[1].trim(), salience, state);
      return {
        kind: 'YES_NO_CONCEPT',
        language: 'EN',
        subjectRaw: pron.resolvedSurface,
        relationKind: 'ACTION',
        relationRaw: ynAction[2].trim(),
        objectRaw: ynAction[3].trim(),
        resolvedPronounNote: pron.replacedFrom
          ? `Resolved "${pron.replacedFrom}" → "${pron.resolvedSurface}" from unified salience register.`
          : undefined,
        ambiguousTie: pron.ambiguousTie,
      };
    }

    // 5B. YES_NO INTRANSITIVE ACTION: "Does a snake fly?", "Does ice cream melt?", "Does current stop?"
    const ynIntrans = cleaned.match(
      /^(?:does|do|can)\s+(?:the\s+|a\s+|an\s+|all\s+)?([A-Za-z][A-Za-z\s'-]{0,28}?)\s+([A-Za-z]{2,20})$/i
    );
    if (ynIntrans && !CLASSIC_UXBRIDGE_VERBS.has(ynIntrans[2].toLowerCase())) {
      const pron = resolveUnifiedPronoun(ynIntrans[1].trim(), salience, state);
      return {
        kind: 'YES_NO_CONCEPT',
        language: 'EN',
        subjectRaw: pron.resolvedSurface,
        relationKind: 'ACTION',
        relationRaw: ynIntrans[2].trim(),
        objectRaw: '__NONE__',
        resolvedPronounNote: pron.replacedFrom
          ? `Resolved "${pron.replacedFrom}" → "${pron.resolvedSurface}" from unified salience register.`
          : undefined,
        ambiguousTie: pron.ambiguousTie,
      };
    }

    // 6. Elliptical WH_ASPECT_OF_ACTIVE against unified memory
    const activeEntities = salience?.entities ?? [];
    if (activeEntities.length > 0) {
      const enEllipAspect = cleaned.match(
        /^what\s+(?:is|are)\s+(?:the|its|their)\s+([A-Za-z][A-Za-z-]{2,24})$/i
      );
      if (enEllipAspect && enEllipAspect[1]) {
        const latest = [...activeEntities].sort((a, b) => b.lastMentionStep - a.lastMentionStep)[0];
        if (latest) {
          return {
            kind: 'WH_ASPECT_OF_ACTIVE',
            language: 'EN',
            aspectRaw: enEllipAspect[1].trim(),
            activeEntitySurface: latest.display,
          };
        }
      }
    }

    return null;
  }

  // ---- ARABIC CONCEPTUAL QUERIES ----
  const bareAr = stripDiacritics(cleaned);

  // 0. AR WHAT-IF SIMULATION: "ماذا يحدث إذا <P>؟" / "إذا <P>، ماذا يحدث؟"
  const arWhatIf1 = bareAr.match(/^ماذا\s+يحدث\s+(?:إذا|اذا|لو)\s+(.+)$/);
  if (arWhatIf1) {
    return { kind: 'WHAT_IF_CONCEPT', language: 'AR', hypothesisRaw: arWhatIf1[1].trim() };
  }
  const arWhatIf2 = bareAr.match(/^(?:إذا|اذا|لو)\s+(.+?)(?:،\s*|\s+)ماذا\s+يحدث$/);
  if (arWhatIf2) {
    return { kind: 'WHAT_IF_CONCEPT', language: 'AR', hypothesisRaw: arWhatIf2[1].trim() };
  }

  // 0B. AR WHY PROOF QUERY: "لماذا النحاس يوصل الكهرباء؟" / "لماذا سقراط فان؟"
  const arWhy = bareAr.match(/^لماذا\s+(.+)$/);
  if (arWhy) {
    const arWhyBody = arWhy[1].trim().replace(/\s+(?:ليس|ليست|لا)\s+/g, ' ');
    const inner = parseUnifiedConceptualQuery(`هل ${arWhyBody}؟`, state, salience);
    if (inner && inner.kind === 'YES_NO_CONCEPT') {
      return {
        kind: 'WHY_CONCEPT',
        language: 'AR',
        subjectRaw: inner.subjectRaw,
        relationKind: inner.relationKind,
        relationRaw: inner.relationRaw,
        preposition: inner.preposition,
        objectRaw: inner.objectRaw,
      };
    }
  }

  // 1. AR WH_SUBJECT_BY_ROLE: "ما مصدر الحياة؟" / "ما هو مصدر الحياة؟"
  const arWhRole = bareAr.match(
    /^ما\s+(?:(?:هو|هي)\s+)?([\u0621-\u064A]{3,})\s+(ال[\u0621-\u064A]{2,})$/
  );
  if (arWhRole && !arWhRole[1].startsWith('ال')) {
    return {
      kind: 'WH_SUBJECT_BY_ROLE',
      language: 'AR',
      relationKind: 'ROLE_OF',
      relationRaw: arWhRole[1],
      objectRaw: arWhRole[2],
    };
  }

  // 2. AR YES_NO VERBAL ACTION (SVO or VSO):
  //    "هل النحاس يوصل الكهرباء؟" / "هل يوصل النحاس الكهرباء؟" / "هل الثعبان يطير؟" / "هل يطير الثعبان؟"
  const arYnSvoAct = bareAr.match(
    /^هل\s+((?:ال)?[\u0621-\u064A]{2,})\s+([يت][\u0621-\u064A]{2,})(?:\s+((?:ال)?[\u0621-\u064A]{2,}))?$/
  );
  if (arYnSvoAct && !SITUATION_STATE_ADJS.has(arYnSvoAct[2])) {
    const pron = resolveUnifiedPronoun(arYnSvoAct[1], salience, state);
    return {
      kind: 'YES_NO_CONCEPT',
      language: 'AR',
      subjectRaw: pron.resolvedSurface,
      relationKind: 'ACTION',
      relationRaw: arYnSvoAct[2],
      objectRaw: arYnSvoAct[3] ?? '__NONE__',
      resolvedPronounNote: pron.replacedFrom
        ? `تم ربط الضمير «${pron.replacedFrom}» بـ«${pron.resolvedSurface}».`
        : undefined,
      ambiguousTie: pron.ambiguousTie,
    };
  }
  const arYnVsoAct = bareAr.match(
    /^هل\s+([يت][\u0621-\u064A]{2,})\s+((?:ال)?[\u0621-\u064A]{2,})(?:\s+((?:ال)?[\u0621-\u064A]{2,}))?$/
  );
  if (arYnVsoAct && !SITUATION_STATE_ADJS.has(arYnVsoAct[1])) {
    const pron = resolveUnifiedPronoun(arYnVsoAct[2], salience, state);
    return {
      kind: 'YES_NO_CONCEPT',
      language: 'AR',
      subjectRaw: pron.resolvedSurface,
      relationKind: 'ACTION',
      relationRaw: arYnVsoAct[1],
      objectRaw: arYnVsoAct[3] ?? '__NONE__',
      resolvedPronounNote: pron.replacedFrom
        ? `تم ربط الضمير «${pron.replacedFrom}» بـ«${pron.resolvedSurface}».`
        : undefined,
      ambiguousTie: pron.ambiguousTie,
    };
  }

  // 2B. AR YES_NO ROLE_OF: "هل الماء مصدر الحياة؟" / "هل هو مصدر الحياة؟"
  const arYnRole = bareAr.match(
    /^هل\s+((?:ال[\u0621-\u064A]{2,}|هو|هي))\s+([\u0621-\u064A]{3,})\s+(ال[\u0621-\u064A]{2,})$/
  );
  if (arYnRole && !arYnRole[2].startsWith('ال') && !SITUATION_STATE_ADJS.has(arYnRole[2])) {
    const pron = resolveUnifiedPronoun(arYnRole[1], salience, state);
    return {
      kind: 'YES_NO_CONCEPT',
      language: 'AR',
      subjectRaw: pron.resolvedSurface,
      relationKind: 'ROLE_OF',
      relationRaw: arYnRole[2],
      objectRaw: arYnRole[3],
      resolvedPronounNote: pron.replacedFrom
        ? `تم ربط الضمير «${pron.replacedFrom}» بـ«${pron.resolvedSurface}».`
        : undefined,
      ambiguousTie: pron.ambiguousTie,
    };
  }

  // 3. AR YES_NO PREDICATE_FOR: "هل الماء ضروري للحياة؟"
  const arYnPredFor = bareAr.match(
    /^هل\s+((?:ال[\u0621-\u064A]{2,}|هو|هي))\s+([\u0621-\u064A]{3,})\s+(?:لل|ل|في\s+)((?:ال)?[\u0621-\u064A]{2,})$/
  );
  if (arYnPredFor && !SITUATION_STATE_ADJS.has(arYnPredFor[2])) {
    const pron = resolveUnifiedPronoun(arYnPredFor[1], salience, state);
    const obj = arYnPredFor[3].startsWith('ال') ? arYnPredFor[3] : `ال${arYnPredFor[3]}`;
    return {
      kind: 'YES_NO_CONCEPT',
      language: 'AR',
      subjectRaw: pron.resolvedSurface,
      relationKind: 'PREDICATE_FOR',
      relationRaw: arYnPredFor[2],
      objectRaw: obj,
      resolvedPronounNote: pron.replacedFrom
        ? `تم ربط الضمير «${pron.replacedFrom}» بـ«${pron.resolvedSurface}».`
        : undefined,
      ambiguousTie: pron.ambiguousTie,
    };
  }

  // 3B. AR WH_LOCATION: "أين علي؟"
  const hasArRulesOrDisj =
    (state?.universalRules?.length ?? 0) > 0 || (state?.disjunctions?.length ?? 0) > 0;
  const arWhere = bareAr.match(/^(?:أين|اين)\s+((?:ال)?[\u0621-\u064A]{2,})$/);
  if (arWhere && hasArRulesOrDisj) {
    const pron = resolveUnifiedPronoun(arWhere[1], salience, state);
    return {
      kind: 'WH_LOCATION',
      language: 'AR',
      subjectRaw: pron.resolvedSurface,
    };
  }

  // 3C. AR YES_NO LOCATION: "هل علي في الحديقة؟"
  const arYnLoc = bareAr.match(/^هل\s+((?:ال)?[\u0621-\u064A]{2,})\s+(?:في|داخل)\s+((?:ال)?[\u0621-\u064A]{2,})$/);
  if (arYnLoc && hasArRulesOrDisj) {
    const pron = resolveUnifiedPronoun(arYnLoc[1], salience, state);
    return {
      kind: 'YES_NO_CONCEPT',
      language: 'AR',
      subjectRaw: pron.resolvedSurface,
      relationKind: 'IN_STATE',
      relationRaw: 'في',
      preposition: 'in the',
      objectRaw: arYnLoc[2],
      resolvedPronounNote: pron.replacedFrom
        ? `تم ربط الضمير «${pron.replacedFrom}» بـ«${pron.resolvedSurface}».`
        : undefined,
      ambiguousTie: pron.ambiguousTie,
    };
  }

  // 4. AR YES_NO IS_A or DEDUCED STATE: "هل الماء مركب؟" / "هل النحاس معدن؟" / "هل الدائرة مفتوحة؟"
  const arYnIsA = bareAr.match(
    /^هل\s+((?:ال)?[\u0621-\u064A]{2,})\s+([\u0621-\u064A]{3,})$/
  );
  if (arYnIsA && !arYnIsA[2].startsWith('ال')) {
    const isArStateAdj = SITUATION_STATE_ADJS.has(arYnIsA[2]);
    if (!isArStateAdj) {
      const pron = resolveUnifiedPronoun(arYnIsA[1], salience, state);
      return {
        kind: 'YES_NO_CONCEPT',
        language: 'AR',
        subjectRaw: pron.resolvedSurface,
        relationKind: 'IS_A',
        relationRaw: 'هو',
        objectRaw: arYnIsA[2],
        resolvedPronounNote: pron.replacedFrom
          ? `تم ربط الضمير «${pron.replacedFrom}» بـ«${pron.resolvedSurface}».`
          : undefined,
        ambiguousTie: pron.ambiguousTie,
      };
    }
    if (isArStateAdj && hasArRulesOrDisj) {
      const pron = resolveUnifiedPronoun(arYnIsA[1], salience, state);
      return {
        kind: 'YES_NO_CONCEPT',
        language: 'AR',
        subjectRaw: pron.resolvedSurface,
        relationKind: 'IN_STATE',
        relationRaw: arYnIsA[2],
        objectRaw: arYnIsA[2],
        resolvedPronounNote: pron.replacedFrom
          ? `تم ربط الضمير «${pron.replacedFrom}» بـ«${pron.resolvedSurface}».`
          : undefined,
        ambiguousTie: pron.ambiguousTie,
      };
    }
  }

  // 5. AR Elliptical WH_ASPECT_OF_ACTIVE: "ما المصدر؟" / "ما مصدره؟" / "ما الفائدة؟"
  const activeArEntities = salience?.entities ?? [];
  if (activeArEntities.length > 0) {
    const arEllipAspect = bareAr.match(
      /^ما\s+(?:(?:هو|هي)\s+)?(?:ال)?([\u0621-\u064A]{3,})(?:ها|هم|ه)?$/
    );
    if (arEllipAspect && arEllipAspect[1]) {
      const latest = [...activeArEntities].sort((a, b) => b.lastMentionStep - a.lastMentionStep)[0];
      if (latest) {
        return {
          kind: 'WH_ASPECT_OF_ACTIVE',
          language: 'AR',
          aspectRaw: arEllipAspect[1].trim().replace(/ت$/, 'ة'),
          activeEntitySurface: latest.display,
        };
      }
    }
  }

  return null;
}

export interface UnifiedQueryResult {
  matched: boolean;
  status: 'PROVEN_YES' | 'PROVEN_NO' | 'PROVEN_VALUE' | 'INSUFFICIENT_EVIDENCE' | 'AMBIGUOUS_TIE';
  arabicText: string;
  englishText: string;
  roots: string[];
  proofHash: string;
  proofSteps: string[];
}

/**
 * Evaluates a conceptual, syllogistic, explanation (`Why ...?`), or non-mutating
 * hypothetical (`What happens if ...?`) query strictly against the ONE unified
 * `SituationWorldState` + bounded fixed-point deductive closure (`deriveUnifiedClosure`).
 */
export async function queryUnifiedConceptualState(
  rawInput: string,
  state: SituationWorldState | undefined,
  salience: EntitySalienceRegister | undefined,
  corpus: LexiconCorpus = DEFAULT_LEXICON,
  ontology: ArabicOntologyPack = DEFAULT_ARABIC_ONTOLOGY
): Promise<UnifiedQueryResult | null> {
  const parsed = parseUnifiedConceptualQuery(rawInput, state, salience);
  if (!parsed) return null;

  const baseState = state ?? createEmptySituationState();

  // ---- A. NON-MUTATING HYPOTHETICAL WHAT-IF SIMULATION ----
  if (parsed.kind === 'WHAT_IF_CONCEPT') {
    const hypParsed = parseUnifiedConceptualAssertion(
      parsed.hypothesisRaw,
      corpus,
      ontology,
      baseState,
      salience,
      { allowConditionalClause: true }
    );
    if (!hypParsed) {
      // Honest epistemic abstention when no causal/universal rules can simulate the hypothesis
      const insHash = await sha256Hex(
        canonicalStringify({ status: 'INSUFFICIENT_EVIDENCE', mode: 'WHAT_IF_UNGROUNDED', query: rawInput })
      );
      return {
        matched: true,
        status: 'INSUFFICIENT_EVIDENCE',
        arabicText: `لا توجد قواعد سببية أو كلية مُثبتة تتنبأ بما يحدث عند «${parsed.hypothesisRaw}» (يمتنع الميزان عن التخمين).`,
        englishText: `INSUFFICIENT_EVIDENCE — No verified causal or universal rule in the knowledge base entails a consequence from "${parsed.hypothesisRaw}". Refusing to guess.`,
        roots: [],
        proofHash: insHash,
        proofSteps: [
          `Hypothetical simulation (non-mutating): "${parsed.hypothesisRaw}"`,
          `Active universal/causal rules: ${(baseState.universalRules ?? []).length} → 0 firing consequences.`,
        ],
      };
    }

    const baseClosure = deriveUnifiedClosure(baseState, corpus, ontology);
    const cloned = cloneSituationState(baseState);
    const hypApply = await applyUnifiedConceptualAssertion(
      hypParsed,
      cloned,
      salience ?? { step: 0, entities: [] },
      corpus,
      ontology
    );

    const hypState = hypApply.status === 'VERIFIED' ? hypApply.nextState : cloned;
    const hypClosure = deriveUnifiedClosure(hypState, corpus, ontology);

    const injectedKey = hypApply.fact
      ? `${hypApply.fact.subjectKey}|${hypApply.fact.relationKey}|${hypApply.fact.objectKey}`
      : '';

    const newlyEntailed: DerivedConceptualFact[] = [];
    for (const [k, entry] of hypClosure.facts.entries()) {
      if (k === injectedKey) continue;
      if (!baseClosure.facts.has(k) && entry.derived) {
        newlyEntailed.push(entry);
      }
    }

    if (newlyEntailed.length === 0) {
      const insHash = await sha256Hex(
        canonicalStringify({ status: 'INSUFFICIENT_EVIDENCE', mode: 'WHAT_IF_NO_ENTAILMENT', query: rawInput })
      );
      return {
        matched: true,
        status: 'INSUFFICIENT_EVIDENCE',
        arabicText: `لا توجد قاعدة سببية مُثبتة تُنتج نتيجة لازمة من فرضية «${parsed.hypothesisRaw}» (لم تتغيّر حالة العالم الحية).`,
        englishText: `INSUFFICIENT_EVIDENCE — Under the hypothetical "${parsed.hypothesisRaw}", no verified causal or universal rule entails a new consequence. Live world state was NOT mutated.`,
        roots: hypApply.roots,
        proofHash: insHash,
        proofSteps: [
          `Hypothetical injection (cloned state only): ${hypApply.fact?.clauseEn ?? parsed.hypothesisRaw}`,
          `Closure evaluated over ${(baseState.universalRules ?? []).length} rule(s) → 0 new consequences.`,
        ],
      };
    }

    const roots = Array.from(
      new Set(
        newlyEntailed.flatMap((e) => [e.fact.subjectRoot, e.fact.relationRoot, e.fact.objectRoot]).filter((r) => r && r.includes('-'))
      )
    );
    const proofHash = await sha256Hex(
      canonicalStringify({
        status: 'PROVEN_VALUE',
        mode: 'WHAT_IF_SIMULATION',
        hypothesis: parsed.hypothesisRaw,
        entailed: newlyEntailed.map((e) => e.factKey),
      })
    );
    const enConseqs = newlyEntailed.map((e) => capitalizeFirst(e.fact.clauseEn)).join('; ');
    const arConseqs = newlyEntailed.map((e) => e.fact.clauseAr).join('، ');
    const steps: string[] = [
      `Non-mutating hypothetical simulation on cloned world state: assume "${hypApply.fact?.clauseEn ?? parsed.hypothesisRaw}"`,
      ...newlyEntailed.flatMap((e) => e.provenanceSteps),
      `Live world state preserved intact (0 mutations).`,
    ];

    return {
      matched: true,
      status: 'PROVEN_VALUE',
      arabicText: `بافتراض أن «${hypApply.fact?.clauseAr ?? parsed.hypothesisRaw}»، يستلزم منطقياً: ${arConseqs}.`,
      englishText: `Under the hypothetical "${hypApply.fact?.clauseEn ?? parsed.hypothesisRaw}", it follows that: ${enConseqs}. (Simulated on a cloned state — live knowledge base unchanged.)`,
      roots,
      proofHash,
      proofSteps: steps,
    };
  }

  // ---- B. ALL OTHER CONCEPTUAL QUERIES REQUIRE EXISTING CONCEPTS, RULES, OR DISJUNCTIONS ----
  const concepts = baseState.conceptualRelations ?? {};
  const rules = baseState.universalRules ?? [];
  const disjunctions = baseState.disjunctions ?? [];
  if (Object.keys(concepts).length === 0 && rules.length === 0 && disjunctions.length === 0) return null;

  const closure = deriveUnifiedClosure(baseState, corpus, ontology);
  const allEntries = Array.from(closure.facts.values());

  // ---- B0. WH_LOCATION ("Where is Ali?" / "أين علي؟") via Disjunctive Syllogism / Closure ----
  if (parsed.kind === 'WH_LOCATION') {
    const subj = resolveCanonicalConcept(parsed.subjectRaw, corpus, ontology, baseState);
    const locMatches = allEntries.filter(
      (e) =>
        e.fact.relationKey === 'IN_STATE:in' &&
        e.fact.polarity === 'POSITIVE' &&
        e.fact.subjectKey === subj.key
    );
    if (locMatches.length > 0) {
      const best = locMatches[locMatches.length - 1];
      const roots = Array.from(
        new Set([best.fact.subjectRoot, best.fact.relationRoot, best.fact.objectRoot].filter((r) => r && r.includes('-')))
      );
      const proofHash = await sha256Hex(
        canonicalStringify({
          status: 'PROVEN_VALUE',
          mode: 'WH_LOCATION',
          query: rawInput,
          factKey: best.factKey,
          sourceIds: best.sourceIds,
        })
      );
      const derivedNoteEn = best.derived ? ` (deduced in ${best.hop} hop${best.hop > 1 ? 's' : ''})` : '';
      const derivedNoteAr = best.derived ? ` (استدلال منطقي عبر ${best.hop} خطوة)` : '';
      return {
        matched: true,
        status: 'PROVEN_VALUE',
        arabicText: `${best.fact.clauseAr}.${derivedNoteAr}`,
        englishText: `${capitalizeFirst(best.fact.clauseEn)}.${derivedNoteEn}`,
        roots,
        proofHash,
        proofSteps: best.provenanceSteps,
      };
    }

    // Check if an uneliminated disjunction still leaves >= 2 possible locations -> honest AMBIGUOUS_TIE!
    for (const disj of disjunctions) {
      const locBranches = disj.branches.filter(
        (b) => b.relationKey === 'IN_STATE:in' && b.polarity === 'POSITIVE' && b.subjectKey === subj.key
      );
      const surviving = locBranches.filter((b) => {
        const fKey = `${b.subjectKey}|IN_STATE:in|${b.objectKey}`;
        const existing = closure.facts.get(fKey);
        return !(existing && existing.fact.polarity === 'NEGATIVE');
      });
      if (surviving.length >= 2) {
        const enOpts = surviving.map((b) => `the ${b.objectEn}`).join(' or ');
        const arOpts = surviving.map((b) => b.objectAr).join(' أو ');
        const tieHash = await sha256Hex(
          canonicalStringify({ status: 'AMBIGUOUS_TIE', mode: 'WH_LOCATION_DISJUNCTION', disjId: disj.id })
        );
        return {
          matched: true,
          status: 'AMBIGUOUS_TIE',
          arabicText: `توقّف احترازي (AMBIGUOUS_TIE): «${subj.arDefinite}» قد يكون في ${arOpts}؛ لم يُنفَ أي بديل بعد، لذا يمتنع الميزان عن التخمين.`,
          englishText: `AMBIGUOUS_TIE — ${subj.enDisplay} could be in ${enOpts} (${disj.id}); neither possibility has been eliminated, so Mīzān refuses to guess.`,
          roots: disj.roots,
          proofHash: tieHash,
          proofSteps: [
            `Active disjunction [${disj.id}]: ${disj.clauseEn}`,
            `Surviving unrefuted locations: ${surviving.map((b) => b.objectEn).join(', ')}`,
          ],
        };
      }
    }
    return null;
  }

  if (parsed.kind === 'WH_SUBJECT_BY_ROLE') {
    const rel = resolveCanonicalRelation(parsed.relationRaw, parsed.relationKind, corpus, ontology);
    const obj = resolveCanonicalConcept(parsed.objectRaw, corpus, ontology, baseState);
    const matches = allEntries.filter(
      (e) =>
        e.fact.polarity === 'POSITIVE' &&
        e.fact.relationKey === rel.relationKey &&
        e.fact.objectKey === obj.key
    );
    if (matches.length === 0) return null;

    const best = matches[matches.length - 1];
    const roots = Array.from(
      new Set([best.fact.subjectRoot, best.fact.relationRoot, best.fact.objectRoot].filter((r) => r && r.includes('-')))
    );
    const proofHash = await sha256Hex(
      canonicalStringify({ status: 'PROVEN_VALUE', query: rawInput, factId: best.fact.id, factHash: best.fact.proofHash })
    );
    const arAns =
      matches.length === 1
        ? `${best.fact.subjectAr} هو ${best.fact.relationAr} ${best.fact.objectAr}.`
        : matches.map((m) => m.fact.clauseAr).join('، ') + '.';
    const enAns =
      matches.length === 1
        ? `${capitalizeFirst(best.fact.clauseEn)}.`
        : matches.map((m) => capitalizeFirst(m.fact.clauseEn)).join('; ') + '.';
    return {
      matched: true,
      status: 'PROVEN_VALUE',
      arabicText: arAns,
      englishText: enAns,
      roots,
      proofHash,
      proofSteps: best.provenanceSteps,
    };
  }

  if (parsed.kind === 'WH_ASPECT_OF_ACTIVE') {
    const relRole = resolveCanonicalRelation(parsed.aspectRaw, 'ROLE_OF', corpus, ontology);
    const activeConcept = resolveCanonicalConcept(parsed.activeEntitySurface, corpus, ontology, baseState);
    const matches = allEntries.filter(
      (e) =>
        e.fact.polarity === 'POSITIVE' &&
        (e.fact.subjectKey === activeConcept.key || e.fact.objectKey === activeConcept.key) &&
        (e.fact.relationKey === relRole.relationKey ||
          (relRole.relationRoot.includes('-') &&
            relRole.relationRoot !== 'ع-ل-م' &&
            e.fact.relationRoot === relRole.relationRoot))
    );
    if (matches.length === 0) return null;

    const best = matches[matches.length - 1];
    const roots = Array.from(
      new Set([best.fact.subjectRoot, best.fact.relationRoot, best.fact.objectRoot].filter((r) => r && r.includes('-')))
    );
    const proofHash = await sha256Hex(
      canonicalStringify({
        status: 'PROVEN_VALUE',
        mode: 'WH_ASPECT_OF_ACTIVE',
        query: rawInput,
        activeKey: activeConcept.key,
        factId: best.fact.id,
        factHash: best.fact.proofHash,
      })
    );
    return {
      matched: true,
      status: 'PROVEN_VALUE',
      arabicText: `${best.fact.clauseAr}.`,
      englishText: `${capitalizeFirst(best.fact.clauseEn)}.`,
      roots,
      proofHash,
      proofSteps: [
        `Active-turn topic binding: "${parsed.activeEntitySurface}" (${activeConcept.key}) · aspect "${parsed.aspectRaw}" (${relRole.relationRoot})`,
        ...best.provenanceSteps,
      ],
    };
  }

  // ---- C. WHY_CONCEPT (EXACT DERIVATION PROOF CHAIN) ----
  if (parsed.kind === 'WHY_CONCEPT') {
    const subj = resolveCanonicalConcept(parsed.subjectRaw, corpus, ontology, baseState);
    const obj =
      parsed.objectRaw === '__NONE__'
        ? makeEmptyObjectConcept()
        : resolveCanonicalConcept(parsed.objectRaw, corpus, ontology, baseState);
    const rel = resolveCanonicalRelation(parsed.relationRaw, parsed.relationKind, corpus, ontology);
    const factKey = `${subj.key}|${rel.relationKey}|${obj.key}`;
    const entry = closure.facts.get(factKey);

    if (!entry) return null;

    const roots = Array.from(
      new Set([entry.fact.subjectRoot, entry.fact.relationRoot, entry.fact.objectRoot].filter((r) => r && r.includes('-')))
    );
    const proofHash = await sha256Hex(
      canonicalStringify({ status: 'PROVEN_VALUE', mode: 'WHY_CONCEPT', factKey, sourceIds: entry.sourceIds })
    );
    const chainEn = entry.provenanceSteps.join(' → ');
    const englishText = `Because ${chainEn}.`;
    const arabicText = `لأن الاستدلال يثبت ذلك عبر: ${entry.provenanceSteps.join(' ← ')}.`;
    return {
      matched: true,
      status: 'PROVEN_VALUE',
      arabicText,
      englishText,
      roots,
      proofHash,
      proofSteps: entry.provenanceSteps,
    };
  }

  // ---- D. YES_NO_CONCEPT (DIRECT + MULTI-HOP DERIVED CLOSURE + CLASS SKOLEMIZATION) ----
  if (parsed.ambiguousTie) {
    const tieHash = await sha256Hex(
      canonicalStringify({ status: 'AMBIGUOUS_TIE', tie: parsed.ambiguousTie, query: rawInput })
    );
    return {
      matched: true,
      status: 'AMBIGUOUS_TIE',
      arabicText: `توقّف احترازي (AMBIGUOUS_TIE): الضمير «${parsed.ambiguousTie.pronoun}» يحتمل أكثر من مرجع (${parsed.ambiguousTie.candidates.join(' | ')}).`,
      englishText: `AMBIGUOUS_TIE — Pronoun "${parsed.ambiguousTie.pronoun}" ties between ${parsed.ambiguousTie.candidates.join(' and ')}; refusing to guess.`,
      roots: [],
      proofHash: tieHash,
      proofSteps: [`Ambiguous pronoun "${parsed.ambiguousTie.pronoun}" → [${parsed.ambiguousTie.candidates.join(', ')}]`],
    };
  }

  const subj = resolveCanonicalConcept(parsed.subjectRaw, corpus, ontology, baseState);
  const obj =
    parsed.objectRaw === '__NONE__'
      ? makeEmptyObjectConcept()
      : resolveCanonicalConcept(parsed.objectRaw, corpus, ontology, baseState);
  const rel = resolveCanonicalRelation(parsed.relationRaw, parsed.relationKind, corpus, ontology);
  const factKey = `${subj.key}|${rel.relationKey}|${obj.key}`;
  let exactEntry = closure.facts.get(factKey);

  // Class-level Skolemization: if querying a universal class directly ("Are philosophers mortal?", "Do metals conduct electricity?"),
  // inject a witness IS_A(subj, subj) on a clone and check closure!
  if (!exactEntry && rules.length > 0) {
    const subjIsRuleClass = rules.some((r) => r.antecedent.relationKey === 'IS_A' && r.antecedent.objectKey === subj.key);
    if (subjIsRuleClass) {
      const skolemState = cloneSituationState(baseState);
      const witnessKey = `${subj.key}|IS_A|${subj.key}`;
      skolemState.conceptualRelations = {
        ...(skolemState.conceptualRelations ?? {}),
        [witnessKey]: {
          id: 'SKOLEM',
          subjectKey: subj.key,
          subjectAr: subj.arDefinite,
          subjectEn: subj.enDisplay,
          subjectRoot: subj.root,
          relationKey: 'IS_A',
          relationKind: 'IS_A',
          relationAr: 'هو',
          relationEn: 'is a',
          relationRoot: 'ك-و-ن',
          objectKey: subj.key,
          objectAr: subj.arBare,
          objectEn: subj.enBare,
          objectRoot: subj.root,
          polarity: 'POSITIVE',
          clauseAr: `${subj.arDefinite} ${subj.arBare}`,
          clauseEn: `${subj.enDisplay} is a ${subj.enBare}`,
          source: 'USER_ASSERTION',
          step: baseState.stepCounter,
          premise: `Class witness (${subj.enDisplay})`,
          proofHash: '0'.repeat(64),
        },
      };
      const skolemClosure = deriveUnifiedClosure(skolemState, corpus, ontology);
      exactEntry = skolemClosure.facts.get(factKey);
    }
  }

  const subjectKnownInUnified =
    allEntries.some((e) => e.fact.subjectKey === subj.key || e.fact.objectKey === subj.key) ||
    rules.some((r) => r.antecedent.subjectKey === subj.key || r.antecedent.objectKey === subj.key);

  if (!exactEntry && !subjectKnownInUnified) {
    return null; // Let classic VerifiedFactStore / uxBridge handle unrelated KB queries (e.g. "Is Musa a student?")
  }

  if (exactEntry) {
    const exact = exactEntry.fact;
    const roots = Array.from(
      new Set([exact.subjectRoot, exact.relationRoot, exact.objectRoot].filter((r) => r && r.includes('-')))
    );
    const isYes = exact.polarity === 'POSITIVE';
    const proofHash = await sha256Hex(
      canonicalStringify({
        status: isYes ? 'PROVEN_YES' : 'PROVEN_NO',
        factKey,
        factId: exact.id,
        derived: exactEntry.derived,
        sourceIds: exactEntry.sourceIds,
        factHash: exact.proofHash,
      })
    );
    const derivedNoteEn = exactEntry.derived ? ` (deduced in ${exactEntry.hop} hop${exactEntry.hop > 1 ? 's' : ''})` : '';
    const derivedNoteAr = exactEntry.derived ? ` (استدلال منطقي عبر ${exactEntry.hop} خطوة)` : '';
    return {
      matched: true,
      status: isYes ? 'PROVEN_YES' : 'PROVEN_NO',
      arabicText: isYes ? `نعم، ${exact.clauseAr}.${derivedNoteAr}` : `لا، ${exact.clauseAr}.${derivedNoteAr}`,
      englishText: isYes ? `Yes, ${exact.clauseEn}.${derivedNoteEn}` : `No, ${exact.clauseEn}.${derivedNoteEn}`,
      roots,
      proofHash,
      proofSteps: [
        ...(parsed.resolvedPronounNote ? [parsed.resolvedPronounNote] : []),
        ...exactEntry.provenanceSteps,
      ],
    };
  }

  // Subject IS known in unified state, but queried relation is NOT proven -> honest INSUFFICIENT_EVIDENCE
  const { clauseAr, clauseEn } = formatConceptualClauses(
    subj,
    rel,
    parsed.relationKind,
    obj,
    'POSITIVE',
    parsed.preposition
  );
  const roots = Array.from(
    new Set([subj.root, rel.relationRoot, obj.root].filter((r) => r && r.includes('-')))
  );
  const insHash = await sha256Hex(
    canonicalStringify({ status: 'INSUFFICIENT_EVIDENCE', factKey, query: rawInput })
  );
  return {
    matched: true,
    status: 'INSUFFICIENT_EVIDENCE',
    arabicText: `لا يوجد دليل كافٍ يثبت أن «${clauseAr}» (يمتنع الميزان عن التخمين).`,
    englishText: `INSUFFICIENT_EVIDENCE — No verified premise or universal rule proves that ${clauseEn}. Refusing to guess.`,
    roots,
    proofHash: insHash,
    proofSteps: [
      ...(parsed.resolvedPronounNote ? [parsed.resolvedPronounNote] : []),
      `Searched unified Arabic-core world state & deductive closure for (${subj.key}, ${rel.relationKey}, ${obj.key}) → 0 matching facts.`,
    ],
  };
}
