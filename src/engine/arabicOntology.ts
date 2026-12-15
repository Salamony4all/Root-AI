import { VerifiedFact } from './factStore';
import { HornRule, normalizeEntityKey } from './generalReasoner';
import { canonicalStringify, sha256Hex } from './proof';
import { stripDiacritics } from './lexicon';

export interface NominalSubsumptionEdge {
  id: string;
  childArabic: string;
  parentArabic: string;
  childGloss: string;
  parentGloss: string;
}

export type CrossRootBridgeKind = 'ENTAILS' | 'OPPOSES';

export interface CrossRootVerbBridge {
  id: string;
  kind: CrossRootBridgeKind;
  fromRoot: string;
  toRoot: string;
  name: string;
  description: string;
  formalNotation: string;
}

export interface DisjointPlaceGroup {
  id: string;
  name: string;
  places: string[];
}

export interface ArabicOntologyPack {
  version: string;
  name: string;
  subsumptions: NominalSubsumptionEdge[];
  verbBridges: CrossRootVerbBridge[];
  disjointGroups?: DisjointPlaceGroup[];
}

export interface OntologyJumpTraceItem {
  kind: 'IS_A_SUBSUMPTION' | 'ENTAILS' | 'OPPOSES';
  id: string;
  from: string;
  to: string;
  chain?: string[];
  label: string;
  halted?: boolean;
}

export interface OntologyOppositionConflict {
  bridge: CrossRootVerbBridge;
  conflictingFactId: string;
  conflictingFactSentence: string;
  conflictingFactHash: string;
  reason: string;
}

export interface OntologyImportResult {
  valid: boolean;
  ontology?: ArabicOntologyPack;
  errors: string[];
}

/**
 * Formal Set-Theoretic Arabic Ontology (IS_A subsumption ⊑ + Cross-Root ENTAILS/OPPOSES bridges)
 * seeded for Mīzān's 70+ root Classical/MSA lexicon.
 */
export const DEFAULT_ARABIC_ONTOLOGY: ArabicOntologyPack = {
  version: '1.0.0',
    name: 'Mīzān Classical Arabic Core Ontology',
    // v7 commonsense: house parts are mutually exclusive locations
    disjointGroups: [
      {
        id: 'D-1',
        name: 'house_parts',
        places: ['مطبخ', 'حمام', 'صالة', 'حديقة', 'بستان', 'شرفة', 'سطح', 'مرآب', 'قبو', 'ممر'],
      },
    ],
    subsumptions: [
    // Human / Agentive hierarchy: طَالِب ⊑ إِنْسَان ⊑ كَائِن
    { id: 'SUB-01', childArabic: 'طَالِب', parentArabic: 'إِنْسَان', childGloss: 'student', parentGloss: 'human' },
    { id: 'SUB-02', childArabic: 'إِنْسَان', parentArabic: 'كَائِن', childGloss: 'human', parentGloss: 'being' },
    { id: 'SUB-03', childArabic: 'عَالِم', parentArabic: 'إِنْسَان', childGloss: 'scholar', parentGloss: 'human' },
    { id: 'SUB-04', childArabic: 'مُعَلِّم', parentArabic: 'إِنْسَان', childGloss: 'teacher', parentGloss: 'human' },
    { id: 'SUB-05', childArabic: 'كَاتِب', parentArabic: 'إِنْسَان', childGloss: 'writer', parentGloss: 'human' },
    // Written / Artifact hierarchy: كِتَاب ⊑ مَكْتُوب ⊑ أَثَر
    { id: 'SUB-06', childArabic: 'كِتَاب', parentArabic: 'مَكْتُوب', childGloss: 'book', parentGloss: 'written_work' },
    { id: 'SUB-07', childArabic: 'مَكْتُوب', parentArabic: 'أَثَر', childGloss: 'written_work', parentGloss: 'artifact' },
    // Epistemic / Knowledge hierarchy: دَرْس ⊑ عِلْم ⊑ مَعْرِفَة
    { id: 'SUB-08', childArabic: 'دَرْس', parentArabic: 'عِلْم', childGloss: 'lesson', parentGloss: 'knowledge' },
    { id: 'SUB-09', childArabic: 'عِلْم', parentArabic: 'مَعْرِفَة', childGloss: 'knowledge', parentGloss: 'cognition' },
    // Spatial hierarchy: مَسْقَط ⊑ مَدِينَة ⊑ مَكَان
    { id: 'SUB-10', childArabic: 'مَسْقَط', parentArabic: 'مَدِينَة', childGloss: 'Muscat', parentGloss: 'city' },
    { id: 'SUB-11', childArabic: 'مَدِينَة', parentArabic: 'مَكَان', childGloss: 'city', parentGloss: 'location' },
    { id: 'SUB-12', childArabic: 'عُمَان', parentArabic: 'بَلَد', childGloss: 'Oman', parentGloss: 'country' },
    { id: 'SUB-13', childArabic: 'بَلَد', parentArabic: 'مَكَان', childGloss: 'country', parentGloss: 'location' },
    // Judicial / Speech hierarchy: حُكْم ⊑ قَوْل ⊑ كَلَام
    { id: 'SUB-14', childArabic: 'حُكْم', parentArabic: 'قَوْل', childGloss: 'ruling', parentGloss: 'speech' },
    { id: 'SUB-15', childArabic: 'قَوْل', parentArabic: 'كَلَام', childGloss: 'speech', parentGloss: 'utterance' },
    // Broken Plural subsumption links (جمع التكسير → singular concept for [±human] derivation)
    { id: 'SUB-16', childArabic: 'طُلَّاب', parentArabic: 'طَالِب', childGloss: 'students', parentGloss: 'student' },
    { id: 'SUB-17', childArabic: 'عُلَمَاء', parentArabic: 'عَالِم', childGloss: 'scholars', parentGloss: 'scholar' },
    { id: 'SUB-18', childArabic: 'كُتَّاب', parentArabic: 'كَاتِب', childGloss: 'writers', parentGloss: 'writer' },
    { id: 'SUB-19', childArabic: 'عُمَّال', parentArabic: 'إِنْسَان', childGloss: 'workers', parentGloss: 'human' },
    { id: 'SUB-20', childArabic: 'حُكَّام', parentArabic: 'إِنْسَان', childGloss: 'rulers', parentGloss: 'human' },
    { id: 'SUB-21', childArabic: 'كُرَمَاء', parentArabic: 'إِنْسَان', childGloss: 'nobles', parentGloss: 'human' },
    { id: 'SUB-22', childArabic: 'رُسُل', parentArabic: 'إِنْسَان', childGloss: 'messengers', parentGloss: 'human' },
    { id: 'SUB-23', childArabic: 'كُتُب', parentArabic: 'كِتَاب', childGloss: 'books', parentGloss: 'book' },
    { id: 'SUB-24', childArabic: 'دُرُوس', parentArabic: 'دَرْس', childGloss: 'lessons', parentGloss: 'lesson' },
    { id: 'SUB-25', childArabic: 'عُلُوم', parentArabic: 'عِلْم', childGloss: 'sciences', parentGloss: 'knowledge' },
    { id: 'SUB-26', childArabic: 'أَحْكَام', parentArabic: 'حُكْم', childGloss: 'rulings', parentGloss: 'ruling' },
    { id: 'SUB-27', childArabic: 'أَقْوَال', parentArabic: 'قَوْل', childGloss: 'sayings', parentGloss: 'speech' },
    { id: 'SUB-28', childArabic: 'أَعْمَال', parentArabic: 'أَثَر', childGloss: 'deeds', parentGloss: 'artifact' },
    { id: 'SUB-29', childArabic: 'رَسَائِل', parentArabic: 'مَكْتُوب', childGloss: 'letters', parentGloss: 'written_work' },
    { id: 'SUB-30', childArabic: 'مَكَاتِيب', parentArabic: 'مَكْتُوب', childGloss: 'correspondences', parentGloss: 'written_work' },
    // General-reasoning ontological hierarchy (nature, matter, human, mind, language, machines)
    { id: 'SUB-31', childArabic: 'رَجُل', parentArabic: 'إِنْسَان', childGloss: 'man', parentGloss: 'human' },
    { id: 'SUB-32', childArabic: 'مَرْأَة', parentArabic: 'إِنْسَان', childGloss: 'woman', parentGloss: 'human' },
    { id: 'SUB-33', childArabic: 'اِمْرَأَة', parentArabic: 'إِنْسَان', childGloss: 'woman', parentGloss: 'human' },
    { id: 'SUB-34', childArabic: 'حَدِيد', parentArabic: 'مَعْدِن', childGloss: 'iron', parentGloss: 'metal' },
    { id: 'SUB-35', childArabic: 'مَعْدِن', parentArabic: 'عُنْصُر', childGloss: 'metal', parentGloss: 'element' },
    { id: 'SUB-36', childArabic: 'عُنْصُر', parentArabic: 'مَادَّة', childGloss: 'element', parentGloss: 'matter' },
    { id: 'SUB-37', childArabic: 'مَاء', parentArabic: 'مُرَكَّب', childGloss: 'water', parentGloss: 'compound' },
    { id: 'SUB-38', childArabic: 'مُرَكَّب', parentArabic: 'مَادَّة', childGloss: 'compound', parentGloss: 'matter' },
    { id: 'SUB-39', childArabic: 'رِيح', parentArabic: 'ظَاهِرَة', childGloss: 'wind', parentGloss: 'phenomenon' },
    { id: 'SUB-40', childArabic: 'ظَاهِرَة', parentArabic: 'طَبِيعَة', childGloss: 'phenomenon', parentGloss: 'nature' },
    { id: 'SUB-41', childArabic: 'لُغَة', parentArabic: 'نِظَام', childGloss: 'language', parentGloss: 'system' },
    { id: 'SUB-42', childArabic: 'آلَة', parentArabic: 'نِظَام', childGloss: 'machine', parentGloss: 'system' },
    { id: 'SUB-43', childArabic: 'حَاسُوب', parentArabic: 'آلَة', childGloss: 'computer', parentGloss: 'machine' },
    { id: 'SUB-44', childArabic: 'حُبّ', parentArabic: 'شُعُور', childGloss: 'love', parentGloss: 'emotion' },
    { id: 'SUB-45', childArabic: 'تَحْلِيل', parentArabic: 'مَنْهَج', childGloss: 'analysis', parentGloss: 'method' },
    { id: 'SUB-46', childArabic: 'مَنْطِق', parentArabic: 'عِلْم', childGloss: 'logic', parentGloss: 'science' },
    { id: 'SUB-47', childArabic: 'طَاقَة', parentArabic: 'ظَاهِرَة', childGloss: 'energy', parentGloss: 'phenomenon' },
    { id: 'SUB-48', childArabic: 'جَاذِبِيَّة', parentArabic: 'قُوَّة', childGloss: 'gravity', parentGloss: 'force' },
        { id: 'SUB-49', childArabic: 'قَلْب', parentArabic: 'عُضْو', childGloss: 'heart', parentGloss: 'organ' },
        { id: 'SUB-50', childArabic: 'دِمَاغ', parentArabic: 'عُضْو', childGloss: 'brain', parentGloss: 'organ' },
        // v7 commonsense partitions: طفل = ولد + بنت (each part is-a the whole)
        { id: 'PART-1', childArabic: 'ولد', parentArabic: 'طفل', childGloss: 'boy', parentGloss: 'child' },
        { id: 'PART-2', childArabic: 'بنت', parentArabic: 'طفل', childGloss: 'girl', parentGloss: 'child' },
      ],
  verbBridges: [
    // Acyclic Cross-Root ENTAILS bridges
    {
      id: 'ONT-E1',
      kind: 'ENTAILS',
      fromRoot: 'ك-ت-ب',
      toRoot: 'ع-ل-م',
      name: 'Writing Entails Knowing',
      description: 'Authoring an object entails epistemic knowledge of it.',
      formalNotation: 'ك-ت-ب(?X, ?Y) ⇒ ع-ل-م(?X, ?Y)',
    },
    {
      id: 'ONT-E2',
      kind: 'ENTAILS',
      fromRoot: 'د-ر-س',
      toRoot: 'ع-ل-م',
      name: 'Studying Entails Knowing',
      description: 'Studying a discipline entails knowing it.',
      formalNotation: 'د-ر-س(?X, ?Y) ⇒ ع-ل-م(?X, ?Y)',
    },
    {
      id: 'ONT-E3',
      kind: 'ENTAILS',
      fromRoot: 'ط-ل-ب',
      toRoot: 'د-ر-س',
      name: 'Seeking Entails Studying',
      description: 'Seeking a discipline initiates studying it.',
      formalNotation: 'ط-ل-ب(?X, ?Y) ⇒ د-ر-س(?X, ?Y)',
    },
    {
      id: 'ONT-E4',
      kind: 'ENTAILS',
      fromRoot: 'ض-ر-ب',
      toRoot: 'أ-ذ-ى',
      name: 'Striking Entails Harming',
      description: 'Physical striking entails causing harm to the patient.',
      formalNotation: 'ض-ر-ب(?X, ?Y) ⇒ أ-ذ-ى(?X, ?Y)',
    },
    {
      id: 'ONT-E5',
      kind: 'ENTAILS',
      fromRoot: 'ب-ي-ع',
      toRoot: 'م-ل-ك',
      name: 'Selling Entails Ownership Transfer',
      description: 'Selling an item presupposes/transfers ownership.',
      formalNotation: 'ب-ي-ع(?X, ?Y) ⇒ م-ل-ك(?X, ?Y)',
    },
    {
      id: 'ONT-E6',
      kind: 'ENTAILS',
      fromRoot: 'ق-ر-أ',
      toRoot: 'ف-ه-م',
      name: 'Reading Entails Understanding',
      description: 'Reading a text entails comprehension.',
      formalNotation: 'ق-ر-أ(?X, ?Y) ⇒ ف-ه-م(?X, ?Y)',
    },
    {
      id: 'ONT-E7',
      kind: 'ENTAILS',
      fromRoot: 'ع-ل-م',
      toRoot: 'ف-ه-م',
      name: 'Knowing Entails Understanding',
      description: 'Verified knowledge entails understanding.',
      formalNotation: 'ع-ل-م(?X, ?Y) ⇒ ف-ه-م(?X, ?Y)',
    },
    {
      id: 'ONT-E8',
      kind: 'ENTAILS',
      fromRoot: 'ح-ف-ظ',
      toRoot: 'ع-ل-م',
      name: 'Memorizing Entails Knowing',
      description: 'Preserving a lesson in memory entails knowing it.',
      formalNotation: 'ح-ف-ظ(?X, ?Y) ⇒ ع-ل-م(?X, ?Y)',
    },
    {
      id: 'ONT-E9',
      kind: 'ENTAILS',
      fromRoot: 'ش-ر-ح',
      toRoot: 'ع-ل-م',
      name: 'Explaining Entails Knowing',
      description: 'Explaining a subject entails prior knowledge of it.',
      formalNotation: 'ش-ر-ح(?X, ?Y) ⇒ ع-ل-م(?X, ?Y)',
    },
    {
      id: 'ONT-E10',
      kind: 'ENTAILS',
      fromRoot: 'ج-ه-د',
      toRoot: 'ع-م-ل',
      name: 'Striving Entails Working',
      description: 'Diligent striving entails active work.',
      formalNotation: 'ج-ه-د(?X, ?Y) ⇒ ع-م-ل(?X, ?Y)',
    },
    // Symmetric Cross-Root OPPOSES contradiction bridges
    {
      id: 'ONT-O1',
      kind: 'OPPOSES',
      fromRoot: 'س-ل-م',
      toRoot: 'أ-ذ-ى',
      name: 'Sparing Opposes Harming',
      description: 'Sparing/peace (س-ل-م) strictly contradicts harming (أ-ذ-ى) for the same (X, Y).',
      formalNotation: 'س-ل-م(?X, ?Y) ⊥ أ-ذ-ى(?X, ?Y)',
    },
    {
      id: 'ONT-O2',
      kind: 'OPPOSES',
      fromRoot: 'ص-د-ق',
      toRoot: 'ك-ذ-ب',
      name: 'Truthfulness Opposes Lying',
      description: 'Being truthful (ص-د-ق) strictly contradicts falsifying (ك-ذ-ب).',
      formalNotation: 'ص-د-ق(?X, ?Y) ⊥ ك-ذ-ب(?X, ?Y)',
    },
    {
      id: 'ONT-O3',
      kind: 'OPPOSES',
      fromRoot: 'ع-د-ل',
      toRoot: 'ظ-ل-م',
      name: 'Justice Opposes Oppression',
      description: 'Acting justly (ع-د-ل) strictly contradicts oppressing (ظ-ل-م).',
      formalNotation: 'ع-د-ل(?X, ?Y) ⊥ ظ-ل-م(?X, ?Y)',
    },
    {
      id: 'ONT-O4',
      kind: 'OPPOSES',
      fromRoot: 'د-خ-ل',
      toRoot: 'خ-ر-ج',
      name: 'Entering Opposes Exiting',
      description: 'Entering (د-خ-ل) strictly contradicts exiting (خ-ر-ج) at the same event.',
      formalNotation: 'د-خ-ل(?X, ?Y) ⊥ خ-ر-ج(?X, ?Y)',
    },
  ],
};

const PROTECTED_AN_STEMS = new Set(['انسان', 'عمان', 'سلطان', 'بنيان', 'برهان', 'لسان', 'مكان', 'زمان']);
const SHORT_VOWELS_ONT = new Set(['\u064E', '\u064F', '\u0650', '\u0652', '\u064B', '\u064C', '\u064D']);

export function normalizeBareNominal(surface: string): string {
  const withoutAccAlif = surface.trim().replace(/(?:\u064Bا|ا\u064B)$/, '');
  const base = stripDiacritics(withoutAccAlif)
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/^ال/, '')
    .trim();
  if (PROTECTED_AN_STEMS.has(base)) {
    return base;
  }
  return base.replace(/(ان|ين|ون|ات)$/, '').trim();
}

/**
 * Checks whether a vocalized surface stem (after stripping الـ and final case ending)
 * is phonologically compatible with a vocalized ontology concept (e.g. كِتَاب vs كُتَّاب,
 * طُلَّاب vs طِلَاب). Unvoweled surfaces remain compatible with any matching skeleton.
 */
export function isVocalizedStemCompatible(surface: string, conceptArabic: string): boolean {
  const extractSlots = (word: string) => {
    // Strip leading definite article الـ (with optional sukun/sun-letter shadda handled below)
    // and trailing accusative tanwīn orthographic alif (ـًا / اً)
    let cleaned = word.trim().replace(/(?:\u064Bا|ا\u064B)$/, '');
    const hadAl = stripDiacritics(cleaned).startsWith('ال') && stripDiacritics(cleaned).length >= 4;
    if (hadAl) {
      // Remove first two base letters (ا and ل) plus their attached diacritics
      let baseSeen = 0;
      let idx = 0;
      while (idx < cleaned.length && baseSeen < 2) {
        if (!/[\u064B-\u0655\u0670\u0640]/.test(cleaned[idx])) {
          baseSeen++;
        }
        idx++;
      }
      while (idx < cleaned.length && /[\u064B-\u0655\u0670\u0640]/.test(cleaned[idx])) {
        idx++;
      }
      cleaned = cleaned.slice(idx);
    }

    const slots: Array<{ letter: string; vowel: string | null; shadda: boolean }> = [];
    for (const ch of cleaned) {
      if (ch === '\u0651') {
        if (slots.length > 0) slots[slots.length - 1].shadda = true;
        continue;
      }
      if (SHORT_VOWELS_ONT.has(ch)) {
        if (slots.length > 0) slots[slots.length - 1].vowel = ch;
        continue;
      }
      if (/[\u064B-\u0655\u0670\u0640]/.test(ch)) continue;
      slots.push({ letter: ch.replace(/[أإآٱ]/g, 'ا'), vowel: null, shadda: false });
    }
    // Clear sun-letter assimilation shadda on slot 0 when الـ was stripped
    if (hadAl && slots.length > 0) {
      slots[0].shadda = false;
    }
    // Strip dual/sound-plural suffixes on non-protected stems
    const bare = slots.map((s) => s.letter).join('');
    if (!PROTECTED_AN_STEMS.has(bare) && /(ان|ين|ون|ات)$/.test(bare) && slots.length >= 4) {
      slots.splice(slots.length - 2, 2);
    }
    return slots;
  };

  const sSlots = extractSlots(surface);
  const cSlots = extractSlots(conceptArabic);
  if (sSlots.length !== cSlots.length || sSlots.length === 0) return false;

  // Check if surface actually carries internal diacritics (excluding final case vowel on last letter)
  let hasInternalDiacritics = false;
  for (let i = 0; i < sSlots.length - 1; i++) {
    if (sSlots[i].vowel || sSlots[i].shadda) {
      hasInternalDiacritics = true;
      break;
    }
  }
  if (!hasInternalDiacritics) return true;

  // Compare internal slots (0 .. len-2): vowels & shadda must match!
  for (let i = 0; i < sSlots.length - 1; i++) {
    if (sSlots[i].letter !== cSlots[i].letter) return false;
    if (sSlots[i].shadda !== cSlots[i].shadda) return false;
    if (sSlots[i].vowel && cSlots[i].vowel && sSlots[i].vowel !== cSlots[i].vowel) {
      return false;
    }
  }
  return true;
}

const ontologyEdgeBucketCache = new WeakMap<
  ArabicOntologyPack,
  { len: number; buckets: Map<string, NominalSubsumptionEdge[]> }
>();

function getOntologyEdgeBuckets(
  ontology: ArabicOntologyPack
): Map<string, NominalSubsumptionEdge[]> {
  const cached = ontologyEdgeBucketCache.get(ontology);
  if (cached && cached.len === ontology.subsumptions.length) {
    return cached.buckets;
  }
  const buckets = new Map<string, NominalSubsumptionEdge[]>();
  for (const edge of ontology.subsumptions) {
    const key = normalizeBareNominal(edge.childArabic);
    const list = buckets.get(key) ?? [];
    list.push(edge);
    buckets.set(key, list);
  }
  ontologyEdgeBucketCache.set(ontology, { len: ontology.subsumptions.length, buckets });
  return buckets;
}

/**
 * Computes the transitive `IS_A` subsumption chain (e.g. `طَالِب ⊑ إِنْسَان ⊑ كَائِن`)
 * for a given Arabic noun surface from the active set-theoretic ontology.
 * Disambiguates vocalized homonyms (e.g. كِتَاب vs كُتَّاب, طُلَّاب vs طِلَاب) accurately.
 */
export function getSubsumptionChain(
  arabicSurface: string,
  ontology: ArabicOntologyPack = DEFAULT_ARABIC_ONTOLOGY
): string[] {
  const startKey = normalizeBareNominal(arabicSurface);
  if (!startKey) return [];

  const edgeBuckets = getOntologyEdgeBuckets(ontology);

  const pickMatchingEdge = (surface: string): NominalSubsumptionEdge | undefined => {
    const key = normalizeBareNominal(surface);
    const bucket = edgeBuckets.get(key);
    if (!bucket || bucket.length === 0) return undefined;
    // Prefer exact vocalization-compatible match
    const compat = bucket.find((e) => isVocalizedStemCompatible(surface, e.childArabic));
    return compat;
  };

  const first = pickMatchingEdge(arabicSurface);
  if (!first) return [];

  const chain: string[] = [first.childArabic];
  const visited = new Set<string>([first.childArabic]);
  let current: NominalSubsumptionEdge | undefined = first;

  while (current) {
    chain.push(current.parentArabic);
    if (visited.has(current.parentArabic)) break;
    visited.add(current.parentArabic);
    current = pickMatchingEdge(current.parentArabic);
  }

  return chain;
}

const HUMAN_AGENTIVE_BROKEN_PATTERNS = new Set(['فُعَّال', 'فُعَلَاء']);
const NON_HUMAN_DEFAULT_BROKEN_PATTERNS = new Set(['أَفْعَال', 'فُعُول', 'فُعُل', 'فَعَائِل', 'مَفَاعِيل']);

/**
 * Derives `[+human]` / `[-human]` deterministically from the Arabic Ontology (`IS_A ⊑ إِنْسَان`).
 * Falls back cleanly to morphological pattern class (e.g. `فُعَّال` / `فُعَلَاء` = `[+human]`,
 * `أَفْعَال` / `فُعُول` / `فَعَائِل` / `مَفَاعِيل` = `[-human]`) and root metadata.
 */
export function deriveHumannessFromOntology(params: {
  surface: string;
  stem?: string;
  pattern?: string;
  role?: string;
  isBrokenPlural?: boolean;
  rootHumanHint?: boolean;
  ontology?: ArabicOntologyPack;
}): boolean {
  const ontology = params.ontology ?? DEFAULT_ARABIC_ONTOLOGY;
  const targets = [params.surface, ...(params.stem ? [params.stem] : [])];

  for (const t of targets) {
    const bare = normalizeBareNominal(t);
    if (bare === 'انسان') return true;
    const chain = getSubsumptionChain(t, ontology);
    if (chain.length > 0) {
      return chain.some((node) => normalizeBareNominal(node) === 'انسان');
    }
  }

  if (params.role === 'proper_noun') return true;

  if (params.isBrokenPlural && params.pattern) {
    if (HUMAN_AGENTIVE_BROKEN_PATTERNS.has(params.pattern)) return true;
    if (NON_HUMAN_DEFAULT_BROKEN_PATTERNS.has(params.pattern)) {
      return params.rootHumanHint === true;
    }
  }

  if (params.role === 'doer' || params.pattern === 'فَاعِل') {
    return true;
  }

  return params.rootHumanHint ?? false;
}

export interface AgreementTarget {
  expectedGender: 'M' | 'F';
  expectedNumber: 'SG' | 'DU' | 'PL';
  nonHumanPluralRuleApplied: boolean;
}

/**
 * Classical Arabic Humanness Agreement Rule:
 * - `[-human]` Plurals (especially broken plurals like الْكُتُبُ, الدُّرُوسُ, الرَّسَائِلُ)
 *   require Feminine Singular (`F`, `SG`) agreement for predicates, adjectives (Naʿt), and verbs.
 * - `[+human]` Plurals (e.g. الطُّلَّابُ, الْعُلَمَاءُ) require Masculine/Feminine Plural (`PL`)
 *   agreement for nominal predicates/adjectives, and matching gender (Singular) for preceding VSO verbs.
 */
export function resolveNominalAgreementTarget(subject: {
  gender: 'M' | 'F';
  number?: 'SG' | 'DU' | 'PL';
  isHuman?: boolean;
  isBrokenPlural?: boolean;
}): AgreementTarget {
  const num = subject.number ?? 'SG';
  if (num === 'PL' && subject.isHuman === false) {
    return {
      expectedGender: 'F',
      expectedNumber: 'SG',
      nonHumanPluralRuleApplied: true,
    };
  }
  return {
    expectedGender: subject.gender,
    expectedNumber: num,
    nonHumanPluralRuleApplied: false,
  };
}

export function resolveVerbAgreementGender(subject: {
  gender: 'M' | 'F';
  number?: 'SG' | 'DU' | 'PL';
  isHuman?: boolean;
}): { expectedGender: 'M' | 'F'; nonHumanPluralRuleApplied: boolean } {
  const num = subject.number ?? 'SG';
  if (num === 'PL' && subject.isHuman === false) {
    return { expectedGender: 'F', nonHumanPluralRuleApplied: true };
  }
  return { expectedGender: subject.gender, nonHumanPluralRuleApplied: false };
}

/**
 * Finds all matching nominal `IS_A` subsumptions and cross-root `ENTAILS`/`OPPOSES`
 * bridges relevant to a clause's tokens and active root.
 */
export function resolveOntologyBridgesForClause(params: {
  activeRoot: string;
  tokenSurfaces: string[];
  ontology?: ArabicOntologyPack;
  oppositionConflict?: OntologyOppositionConflict | null;
}): OntologyJumpTraceItem[] {
  const ontology = params.ontology ?? DEFAULT_ARABIC_ONTOLOGY;
  const items: OntologyJumpTraceItem[] = [];
  const seenKeys = new Set<string>();

  // 1. Nominal IS_A subsumption chains (e.g. طَالِب ⊑ إِنْسَان ⊑ كَائِن)
  for (const surface of params.tokenSurfaces) {
    const chain = getSubsumptionChain(surface, ontology);
    if (chain.length >= 2) {
      const key = `SUB:${chain.join('⊑')}`;
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        items.push({
          kind: 'IS_A_SUBSUMPTION',
          id: 'IS_A',
          from: chain[0],
          to: chain[chain.length - 1],
          chain,
          label: chain.join(' ⊑ '),
        });
      }
    }
  }

  // 2. Cross-root ENTAILS bridges originating from activeRoot
  for (const bridge of ontology.verbBridges) {
    if (bridge.kind === 'ENTAILS' && bridge.fromRoot === params.activeRoot) {
      const key = `ENT:${bridge.fromRoot}->${bridge.toRoot}`;
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        items.push({
          kind: 'ENTAILS',
          id: bridge.id,
          from: bridge.fromRoot,
          to: bridge.toRoot,
          label: `${bridge.fromRoot} → ${bridge.toRoot} (${bridge.name})`,
        });
      }
    }
  }

  // 3. Cross-root OPPOSES contradiction (if triggered) or active opposition guard
  if (params.oppositionConflict) {
    const b = params.oppositionConflict.bridge;
    items.push({
      kind: 'OPPOSES',
      id: b.id,
      from: b.fromRoot,
      to: b.toRoot,
      label: `${b.fromRoot} ⊥ ${b.toRoot} — ${params.oppositionConflict.reason}`,
      halted: true,
    });
  } else {
    for (const bridge of ontology.verbBridges) {
      if (
        bridge.kind === 'OPPOSES' &&
        (bridge.fromRoot === params.activeRoot || bridge.toRoot === params.activeRoot)
      ) {
        const peer = bridge.fromRoot === params.activeRoot ? bridge.toRoot : bridge.fromRoot;
        const key = `OPP:${params.activeRoot}!=${peer}`;
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          items.push({
            kind: 'OPPOSES',
            id: bridge.id,
            from: params.activeRoot,
            to: peer,
            label: `${params.activeRoot} ⊥ ${peer} (Opposition Guard active)`,
            halted: false,
          });
        }
      }
    }
  }

  return items;
}

/**
 * Checks whether asserting `newVerbRoot(subject, object)` violates any ontology `OPPOSES`
 * relation against existing facts or their transitive `ENTAILS` closures (e.g.
 * `س-ل-م(Musa, Isa)` contradicts `أ-ذ-ى(Musa, Isa)` or `ض-ر-ب(Musa, Isa)` since `ض-ر-ب ⇒ أ-ذ-ى`).
 */
export function checkOntologyOpposition(params: {
  newVerbRoot: string;
  subjectArabic: string;
  objectArabic: string;
  polarity?: 'POSITIVE' | 'NEGATIVE';
  existingFacts: VerifiedFact[];
  ontology?: ArabicOntologyPack;
}): OntologyOppositionConflict | null {
  if (params.polarity === 'NEGATIVE') return null;
  const ontology = params.ontology ?? DEFAULT_ARABIC_ONTOLOGY;
  const newSubj = normalizeEntityKey(params.subjectArabic);
    const newObj = normalizeEntityKey(params.objectArabic);

    // v7 commonsense: disjoint places (same entity cannot be in two exclusive locations)
    if (params.newVerbRoot === 'IN') {
      const newPlace = newObj;
      const syntheticBridge: CrossRootVerbBridge = {
        id: 'DISJOINT-PLACES',
        kind: 'OPPOSES',
        fromRoot: 'IN',
        toRoot: 'IN',
        name: 'Disjoint places',
        description: 'The same entity cannot be in two mutually exclusive places at once.',
        formalNotation: 'placeA ⊥ placeB',
      };
      for (const fact of params.existingFacts) {
        if ((fact.clauseType ?? '') !== 'IN') continue;
        if (normalizeEntityKey(fact.subject) !== newSubj) continue;
        for (const group of ontology.disjointGroups ?? []) {
          const places = group.places.map(normalizeEntityKey);
          if (places.includes(newPlace) && places.includes(normalizeEntityKey(fact.object))) {
            return {
              bridge: syntheticBridge,
              conflictingFactId: fact.id,
              conflictingFactSentence: fact.sentence,
              conflictingFactHash: fact.proofHash,
              reason: `DISJOINT PLACES HALT (${group.id}): ${params.subjectArabic} cannot be in both ${params.objectArabic} and ${fact.object} at once.`,
            };
          }
        }
      }
    }

  // Expand a root into itself + all roots it transitively ENTAILS
  const expandEntailedRoots = (startRoot: string): Set<string> => {
    const closure = new Set<string>([startRoot]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const b of ontology.verbBridges) {
        if (b.kind === 'ENTAILS' && closure.has(b.fromRoot) && !closure.has(b.toRoot)) {
          closure.add(b.toRoot);
          changed = true;
        }
      }
    }
    return closure;
  };

  const newRoots = expandEntailedRoots(params.newVerbRoot);
  const opposesBridges = ontology.verbBridges.filter((b) => b.kind === 'OPPOSES');

  for (const fact of params.existingFacts) {
    if ((fact.polarity ?? 'POSITIVE') !== 'POSITIVE') continue;
    if (
      normalizeEntityKey(fact.subject) !== newSubj ||
      normalizeEntityKey(fact.object) !== newObj
    ) {
      continue;
    }

    const existingRoots = expandEntailedRoots(fact.verbRoot);
    for (const opp of opposesBridges) {
      const conflictForward =
        newRoots.has(opp.fromRoot) && existingRoots.has(opp.toRoot);
      const conflictReverse =
        newRoots.has(opp.toRoot) && existingRoots.has(opp.fromRoot);

      if (conflictForward || conflictReverse) {
        return {
          bridge: opp,
          conflictingFactId: fact.id,
          conflictingFactSentence: fact.sentence,
          conflictingFactHash: fact.proofHash,
          reason: `ONTOLOGY OPPOSES HALT (${opp.id}): ${params.newVerbRoot} contradicts committed ${fact.id} (${fact.sentence}) via ${opp.formalNotation}.`,
        };
      }
    }
  }

  return null;
}

/**
 * Auto-compiles all ontology `ENTAILS` verb bridges into sealed Datalog `HornRule`
 * records, deduplicating against already-present rules (such as `R1`–`R6`).
 */
export async function compileOntologyToHornRules(
  ontology: ArabicOntologyPack = DEFAULT_ARABIC_ONTOLOGY,
  existingRules: HornRule[] = []
): Promise<HornRule[]> {
  const merged: HornRule[] = [...existingRules];

  for (const bridge of ontology.verbBridges) {
    if (bridge.kind !== 'ENTAILS') continue;
    const duplicate = merged.some(
      (r) =>
        r.kind === 'implication' &&
        r.premiseRoot === bridge.fromRoot &&
        r.consequentRoot === bridge.toRoot
    );
    if (duplicate) continue;

    const ruleHash = await sha256Hex(
      canonicalStringify({
        consequentRoot: bridge.toRoot,
        id: bridge.id,
        kind: 'implication',
        premiseRoot: bridge.fromRoot,
        source: 'ontology',
      })
    );

    merged.push({
      id: bridge.id,
      name: bridge.name,
      kind: 'implication',
      enabled: true,
      premiseRoot: bridge.fromRoot,
      consequentRoot: bridge.toRoot,
      description: bridge.description,
      formalNotation: `Fact(${bridge.fromRoot}, ?X, ?Y) ⇒ Entails(${bridge.toRoot}, ?X, ?Y)`,
      ruleHash,
      source: 'ontology',
    });
  }

  return merged;
}

export function exportOntologyJson(
  ontology: ArabicOntologyPack = DEFAULT_ARABIC_ONTOLOGY
): string {
  return JSON.stringify(ontology, null, 2);
}

export function importOntologyJson(rawJson: string): OntologyImportResult {
  const errors: string[] = [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch (err) {
    return {
      valid: false,
      errors: [`Invalid JSON syntax: ${err instanceof Error ? err.message : String(err)}`],
    };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { valid: false, errors: ['Ontology JSON must be an object.'] };
  }

  const obj = parsed as Record<string, unknown>;
  if (!Array.isArray(obj.subsumptions)) {
    errors.push('Missing "subsumptions" array.');
  }
  if (!Array.isArray(obj.verbBridges)) {
    errors.push('Missing "verbBridges" array.');
  }
  if (errors.length > 0) {
    return { valid: false, errors };
  }

  const subsumptions: NominalSubsumptionEdge[] = [];
  for (const item of obj.subsumptions as Array<Record<string, unknown>>) {
    if (typeof item?.childArabic !== 'string' || typeof item?.parentArabic !== 'string') {
      errors.push('Each subsumption edge requires string childArabic and parentArabic.');
      continue;
    }
    subsumptions.push({
      id: typeof item.id === 'string' ? item.id : `SUB-${subsumptions.length + 1}`,
      childArabic: item.childArabic,
      parentArabic: item.parentArabic,
      childGloss: typeof item.childGloss === 'string' ? item.childGloss : item.childArabic,
      parentGloss: typeof item.parentGloss === 'string' ? item.parentGloss : item.parentArabic,
    });
  }

  const verbBridges: CrossRootVerbBridge[] = [];
  for (const item of obj.verbBridges as Array<Record<string, unknown>>) {
    if (
      (item?.kind !== 'ENTAILS' && item?.kind !== 'OPPOSES') ||
      typeof item?.fromRoot !== 'string' ||
      typeof item?.toRoot !== 'string'
    ) {
      errors.push('Each verbBridge requires kind ("ENTAILS"|"OPPOSES"), fromRoot, and toRoot.');
      continue;
    }
    verbBridges.push({
      id: typeof item.id === 'string' ? item.id : `ONT-${verbBridges.length + 1}`,
      kind: item.kind,
      fromRoot: item.fromRoot,
      toRoot: item.toRoot,
      name: typeof item.name === 'string' ? item.name : `${item.fromRoot} ${item.kind} ${item.toRoot}`,
      description: typeof item.description === 'string' ? item.description : '',
      formalNotation:
        typeof item.formalNotation === 'string'
          ? item.formalNotation
          : `${item.fromRoot} ${item.kind === 'ENTAILS' ? '⇒' : '⊥'} ${item.toRoot}`,
    });
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    ontology: {
      version: typeof obj.version === 'string' ? obj.version : '1.0.0',
      name: typeof obj.name === 'string' ? obj.name : 'Imported Arabic Ontology',
      subsumptions,
      verbBridges,
    },
    errors: [],
  };
}
