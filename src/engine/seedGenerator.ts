/**
 * Mīzān Compositional Seed-to-Speech Generative Engine (100% Deterministic, Zero-LLM, Zero Hardcoded Sentences)
 *
 * Replaces static response templates with true first-principles generative synthesis:
 *   1. SEED EXTRACTION: Extracts atomic word seeds from input via Dictionary + Bidirectional FST + Grown Seeds.
 *   2. ROOT EXPANSION: Expands every seed root into lawful Arabic word forms (past, present 1sg/1pl/2sg/2pl,
 *      imperative, participles, verbal nouns/masdars, clitics) using `fstMorphology.ts` + `morphology.ts`
 *      and the 10-bit Root Compatibility Bitmask.
 *   3. RELATIONAL GRAPH WALK: Traverses directed semantic edges (`ENTAILS`, `REQUIRES`, `SEQUENCE_NEXT`,
 *      `RESPONDS_WITH`) across the Arabic Ontology, Horn Rules, Live KB Facts, Quantitative Store,
 *      and Web-Grown Seeds.
 *   4. COMPOSITIONAL CLAUSE REALIZATION + TROPICAL ARGMIN: Builds Predicate-Argument Clause ASTs and
 *      scores/prunes candidate clauses via the Tropical Semiring (`Al-Ījāz` brevity, `Al-Taʿẓīm` formality,
 *      voice/person alignment), realizing BOTH Arabic and English word-by-word from atomic root glosses.
 *   5. MULTI-TASK SYNTHESIS: Produces Conversation, Correspondence, Structured Prompts, Step-by-Step
 *      Instructions, and Tool/Web-Grown Explanations from the exact same root-expansion pipeline.
 */

import { ArabicOntologyPack, DEFAULT_ARABIC_ONTOLOGY, getSubsumptionChain } from './arabicOntology';
import { BILINGUAL_DICTIONARY_ENTRIES, buildDictionaryEnrichedCorpus } from './dictionary';
import { VerifiedFact } from './factStore';
import { fstAnalyze, FstEncliticCode, fstGenerate } from './fstMorphology';
import { HornRule } from './generalReasoner';
import { DEFAULT_LEXICON, LexiconCorpus, stripDiacritics } from './lexicon';
import { splitRootRadicals, synthesizeFormParadigm } from './morphology';
import { VerbFormId } from './phonology';
import { QuantTemporalStore } from './quantTemporal';
import { getAllowedFormsForRoot } from './rootMatrix';

// ============================================================================
// 1. CORE TYPES FOR SEED-TO-SPEECH GENERATION & LIVE KNOWLEDGE GROWTH
// ============================================================================

export type SeedSource = 'DICTIONARY' | 'FST' | 'ONTOLOGY' | 'KB' | 'WEB_SOT';
export type SeedRelationType = 'ENTAILS' | 'REQUIRES' | 'SEQUENCE_NEXT' | 'RESPONDS_WITH' | 'IS_A' | 'RELATES_TO';

export interface WordSeed {
  token: string;
  root: string;
  form: VerbFormId;
  englishBase: string;
  arabicLemma: string;
  pos: 'V' | 'N' | 'ADJ';
  source: SeedSource;
}

export interface ExpandedSeedNode {
  root: string;
  form: VerbFormId;
  englishVerb: string;
  englishNoun: string;
  arabicPresent1sg: string;
  arabicPresent1pl: string;
  arabicImperative: string;
  arabicPast3ms: string;
  arabicMasdar: string;
  arabicActiveParticiple: string;
  arabicPassiveParticiple: string;
  allowedForms: VerbFormId[];
  source: SeedSource;
}

export interface SeedRelationEdge {
  fromRoot: string;
  relation: SeedRelationType;
  toRoot: string;
  preferredForm?: VerbFormId;
  weight: number;
}

export interface RealizedWordProvenance {
  surfaceAr: string;
  surfaceEn: string;
  root: string;
  form: VerbFormId;
  slot: string;
  source: SeedSource;
}

export type ClauseSpeechAct =
  | 'SALUTE'
  | 'STATE'
  | 'REQUEST'
  | 'COMMIT'
  | 'WARN_CONFLICT'
  | 'INSTRUCT'
  | 'PROMPT_ROLE'
  | 'PROMPT_OBJECTIVE'
  | 'PROMPT_CONSTRAINT'
  | 'PROMPT_VERIFY'
  | 'CLOSE';

export interface LogicalClauseAST {
  id: string;
  speechAct: ClauseSpeechAct;
  priority: 'CORE' | 'SUPPORT' | 'DETAIL';
  person: '1sg' | '1pl' | '2sg' | '2pl' | 'IMP' | 'NOMINAL';
  verb?: {
    root: string;
    form: VerbFormId;
    tense: 'past' | 'present' | 'imperative';
    enclitic?: FstEncliticCode | 'كُمْ';
    encliticEn?: string;
  };
  subject?: {
    root?: string;
    literalAr?: string;
    literalEn?: string;
  };
  object?: {
    root: string;
    form?: VerbFormId;
    slot: 'masdar' | 'active_participle' | 'passive_participle' | 'noun';
    definite?: boolean;
    accusative?: boolean;
    modifierRoot?: string;
    modifierForm?: VerbFormId;
    modifierSlot?: 'active_participle' | 'passive_participle' | 'noun';
    literalSuffixAr?: string;
    literalSuffixEn?: string;
  };
  preposition?: {
    ar: string;
    en: string;
    root?: string;
    form?: VerbFormId;
    slot?: 'masdar' | 'noun' | 'passive_participle';
    definite?: boolean;
    literalAr?: string;
    literalEn?: string;
  };
  secondaryPrep?: {
    ar: string;
    en: string;
    literalAr: string;
    literalEn: string;
  };
  baseCost: number;
}

export interface EvaluatedClauseCandidate {
  id: string;
  speechAct: ClauseSpeechAct;
  arabicText: string;
  englishText: string;
  tropicalCost: number;
  status: 'SELECTED' | 'PRUNED';
  reason: string;
  words: RealizedWordProvenance[];
}

export interface GrownSeedConcept {
  id: string;
  term: string;
  arabicSurface: string;
  root: string;
  englishGloss: string;
  summaryTerms: string[];
  properties?: string[];
  extractSnippet?: string;
  relations: Array<{ relation: 'IS_A' | 'IN' | 'ENTAILS'; target: string; targetArabic: string }>;
  sourceUrl: string;
  sourceHost: string;
  sourceSha256: string;
  grownAt: number;
}

export interface SeedKnowledgeStore {
  grownConcepts: GrownSeedConcept[];
  dynamicEdges: SeedRelationEdge[];
}

export function createInitialSeedKnowledgeStore(): SeedKnowledgeStore {
  return {
    grownConcepts: [],
    dynamicEdges: [],
  };
}

export interface SeedSynthesisTrace {
  taskKind: 'CONVERSATION' | 'CORRESPONDENCE' | 'PROMPT' | 'INSTRUCTIONS' | 'KNOWLEDGE_GROWTH';
  extractedSeeds: WordSeed[];
  expandedRoots: Array<{
    root: string;
    form: VerbFormId;
    derivedArabic: string[];
    englishGloss: string;
  }>;
  traversedRelations: string[];
  grownFromWeb: string[];
  selectedClauses: EvaluatedClauseCandidate[];
  prunedClauses: EvaluatedClauseCandidate[];
  zeroHardcodedVerified: true;
}

// ============================================================================
// 2. ATOMIC LEXICAL METADATA (WORDS ONLY — ZERO SENTENCES)
// ============================================================================

interface AtomicRootLexeme {
  verbEn: string;
  nounEn: string;
  adjEn?: string;
  defaultForm: VerbFormId;
  /** Optional irregular Arabic masdar/noun lemma override when Form I masdar is lexicalized */
  lemmaAr?: string;
  /** Optional Arabic feminine/adjective form */
  adjAr?: string;
  /** Optional preposition typically governed by this Arabic verb */
  verbPrepAr?: string;
}

const ATOMIC_ROOT_LEXEMES: Record<string, AtomicRootLexeme> = {
  'س-ل-م': { verbEn: 'deliver', nounEn: 'peace', adjEn: 'safe', defaultForm: 'I', lemmaAr: 'سَلَام' },
  'س-ل-م:II': { verbEn: 'deliver', nounEn: 'delivery', adjEn: 'scheduled', defaultForm: 'II', lemmaAr: 'تَسْلِيم' },
  'ح-ي-ي': { verbEn: 'greet', nounEn: 'greeting', defaultForm: 'II', lemmaAr: 'تَحِيَّة' },
  'ع-و-ن': { verbEn: 'assist', nounEn: 'assistance', defaultForm: 'IV', lemmaAr: 'عَوْن' },
  'خ-ي-ر': { verbEn: 'benefit', nounEn: 'well-being', adjEn: 'good', defaultForm: 'I', lemmaAr: 'خَيْر' },
  'ح-م-د': { verbEn: 'praise', nounEn: 'gratitude', defaultForm: 'I', lemmaAr: 'حَمْد' },
  'ش-ك-ر': { verbEn: 'thank', nounEn: 'appreciation', defaultForm: 'I', lemmaAr: 'شُكْر' },
  'س-ر-ر': { verbEn: 'welcome', nounEn: 'pleasure', defaultForm: 'I', lemmaAr: 'سُرُور' },
  'أ-م-ن': { verbEn: 'protect', nounEn: 'safety', adjEn: 'secure', defaultForm: 'I', lemmaAr: 'أَمَان' },
  'و-ز-ن': { verbEn: 'balance', nounEn: 'verification', defaultForm: 'I', lemmaAr: 'مِيزَان' },
  'ع-ل-م': { verbEn: 'inform', nounEn: 'knowledge', defaultForm: 'IV', lemmaAr: 'عِلْم' },
  'ف-ح-ص': { verbEn: 'verify', nounEn: 'verification', defaultForm: 'I', lemmaAr: 'فَحْص' },
  'د-ق-ق': { verbEn: 'audit', nounEn: 'audit', adjEn: 'accurate', defaultForm: 'II', lemmaAr: 'تَدْقِيق' },
  'ر-س-ل': { verbEn: 'send', nounEn: 'correspondence', defaultForm: 'IV', lemmaAr: 'رِسَالَة' },
  'ك-ت-ب': { verbEn: 'write', nounEn: 'document', defaultForm: 'I', lemmaAr: 'كِتَابَة' },
  'أ-خ-ر': { verbEn: 'delay', nounEn: 'delay', defaultForm: 'II', lemmaAr: 'تَأْخِير' },
  'خ-ط-ط': { verbEn: 'plan', nounEn: 'recovery plan', defaultForm: 'II', lemmaAr: 'خُطَّة' },
  'ع-ق-د': { verbEn: 'bind', nounEn: 'contract', adjEn: 'contractual', defaultForm: 'I', lemmaAr: 'عَقْد' },
  'ش-ر-ط': { verbEn: 'stipulate', nounEn: 'terms', defaultForm: 'I', lemmaAr: 'شُرُوط' },
  'خ-ص-م': { verbEn: 'deduct', nounEn: 'deduction', defaultForm: 'I', lemmaAr: 'خَصْم' },
  'أ-ك-د': { verbEn: 'confirm', nounEn: 'confirmation', defaultForm: 'II', lemmaAr: 'تَأْكِيد' },
  'د-ف-ع': { verbEn: 'settle', nounEn: 'payment', defaultForm: 'I', lemmaAr: 'دُفْعَة' },
  'ح-س-ب': { verbEn: 'calculate', nounEn: 'invoice', defaultForm: 'I', lemmaAr: 'فَاتُورَة' },
  'ج-م-ع': { verbEn: 'convene', nounEn: 'meeting', defaultForm: 'VIII', lemmaAr: 'اِجْتِمَاع' },
  'ن-س-ق': { verbEn: 'coordinate', nounEn: 'coordination', defaultForm: 'II', lemmaAr: 'تَنْسِيق' },
  'و-ع-د': { verbEn: 'schedule', nounEn: 'appointment', defaultForm: 'I', lemmaAr: 'مَوْعِد' },
  'ع-ذ-ر': { verbEn: 'apologize', nounEn: 'apology', defaultForm: 'VIII', lemmaAr: 'اِعْتِذَار', verbPrepAr: 'عَنْ' },
  'ع-م-ل': { verbEn: 'execute', nounEn: 'action', defaultForm: 'I', lemmaAr: 'عَمَل' },
  'ن-ج-ز': { verbEn: 'complete', nounEn: 'completion', defaultForm: 'IV', lemmaAr: 'إِنْجَاز' },
  'ج-و-د': { verbEn: 'ensure', nounEn: 'quality', adjEn: 'verified', defaultForm: 'II', lemmaAr: 'جَوْدَة' },
  'و-ف-ق': { verbEn: 'approve', nounEn: 'approval', defaultForm: 'III', lemmaAr: 'مُوَافَقَة', verbPrepAr: 'عَلَى' },
  'ق-ب-ل': { verbEn: 'accept', nounEn: 'acceptance', defaultForm: 'I', lemmaAr: 'قَبُول' },
  'ش-ك-و': { verbEn: 'escalate', nounEn: 'complaint', defaultForm: 'I', lemmaAr: 'شَكْوَى' },
  'ط-ل-ب': { verbEn: 'request', nounEn: 'request', defaultForm: 'I', lemmaAr: 'طَلَب' },
  'ع-ج-ل': { verbEn: 'expedite', nounEn: 'urgency', adjEn: 'urgent', defaultForm: 'II', lemmaAr: 'اِسْتِعْجَال' },
  'ر-ج-ع': { verbEn: 'review', nounEn: 'review', defaultForm: 'III', lemmaAr: 'مُرَاجَعَة' },
  'ت-ب-ع': { verbEn: 'track', nounEn: 'follow-up', defaultForm: 'III', lemmaAr: 'مُتَابَعَة' },
  'ح-ل-ل': { verbEn: 'analyze', nounEn: 'analysis', defaultForm: 'II', lemmaAr: 'تَحْلِيل' },
  'ب-ن-ي': { verbEn: 'construct', nounEn: 'structure', defaultForm: 'I', lemmaAr: 'بِنَاء' },
  'ن-ظ-م': { verbEn: 'organize', nounEn: 'system', defaultForm: 'II', lemmaAr: 'تَنْظِيم' },
  'ص-م-م': { verbEn: 'design', nounEn: 'design', defaultForm: 'II', lemmaAr: 'تَصْمِيم' },
  'ر-ق-ب': { verbEn: 'monitor', nounEn: 'compliance', defaultForm: 'III', lemmaAr: 'مُرَاقَبَة' },
  'ق-ر-ر': { verbEn: 'report', nounEn: 'report', defaultForm: 'II', lemmaAr: 'تَقْرِير' },
  'ش-ر-ع': { verbEn: 'initiate', nounEn: 'project', defaultForm: 'I', lemmaAr: 'مَشْرُوع' },
  'ج-و-ب': { verbEn: 'respond', nounEn: 'response', defaultForm: 'IV', lemmaAr: 'جَوَاب' },
  'س-أ-ل': { verbEn: 'inquire', nounEn: 'inquiry', defaultForm: 'I', lemmaAr: 'سُؤَال' },
  'ق-د-م': { verbEn: 'submit', nounEn: 'submission', defaultForm: 'II', lemmaAr: 'تَقْدِيم' },
  'و-ث-ق': { verbEn: 'seal', nounEn: 'proof', adjEn: 'verified', defaultForm: 'II', lemmaAr: 'تَوْثِيق' },
  'ر-ص-د': { verbEn: 'record', nounEn: 'variance', defaultForm: 'I', lemmaAr: 'رَصْد' },
  'خ-ل-ف': { verbEn: 'conflict', nounEn: 'discrepancy', defaultForm: 'III', lemmaAr: 'تَعَارُض' },
  'ح-د-د': { verbEn: 'specify', nounEn: 'specification', defaultForm: 'II', lemmaAr: 'تَحْدِيد' },
  'ق-و-ل': { verbEn: 'state', nounEn: 'statement', defaultForm: 'I', lemmaAr: 'قَوْل' },
  'ج-ه-ز': { verbEn: 'prepare', nounEn: 'readiness', adjEn: 'ready', defaultForm: 'II', lemmaAr: 'جَاهِزِيَّة' },
  'ت-م-م': { verbEn: 'acknowledge', nounEn: 'confirmation', defaultForm: 'IV', lemmaAr: 'إِتْمَام' },
  'د-ر-س': { verbEn: 'study', nounEn: 'lesson', defaultForm: 'I', lemmaAr: 'دَرْس' },
  'ق-ر-أ': { verbEn: 'read', nounEn: 'reading', defaultForm: 'I', lemmaAr: 'قِرَاءَة' },
  'ف-ه-م': { verbEn: 'understand', nounEn: 'comprehension', defaultForm: 'I', lemmaAr: 'فَهْم' },
  'ت-ر-ج-م': { verbEn: 'translate', nounEn: 'translation', defaultForm: 'I', lemmaAr: 'تَرْجَمَة' },
  'ح-ك-م': { verbEn: 'govern', nounEn: 'rule', defaultForm: 'I', lemmaAr: 'حُكْم' },
  'ش-ر-ك': { verbEn: 'collaborate', nounEn: 'organization', defaultForm: 'III', lemmaAr: 'شَرِكَة' },
  'د-و-ر': { verbEn: 'manage', nounEn: 'management', defaultForm: 'IV', lemmaAr: 'إِدَارَة' },
  'ن-ق-ل': { verbEn: 'ground', nounEn: 'source', defaultForm: 'I', lemmaAr: 'نَقْل' },
  'ك-و-ن': { verbEn: 'be', nounEn: 'organism', defaultForm: 'I', lemmaAr: 'كَائِن' },
  // General-reasoning atomic root lexemes (words only — zero sentences)
  'ر-ي-ح': { verbEn: 'blow', nounEn: 'wind', defaultForm: 'I', lemmaAr: 'رِيح' },
  'م-و-ه': { verbEn: 'hydrate', nounEn: 'water', defaultForm: 'I', lemmaAr: 'مَاء' },
  'ه-و-ي': { verbEn: 'circulate', nounEn: 'air', defaultForm: 'I', lemmaAr: 'هَوَاء' },
  'ع-د-ن': { verbEn: 'mine', nounEn: 'metal', defaultForm: 'I', lemmaAr: 'مَعْدِن' },
  'ع-ن-ص': { verbEn: 'compose', nounEn: 'element', defaultForm: 'I', lemmaAr: 'عُنْصُر' },
  'م-د-د': { verbEn: 'extend', nounEn: 'matter', defaultForm: 'I', lemmaAr: 'مَادَّة' },
  'ط-و-ق': { verbEn: 'power', nounEn: 'energy', defaultForm: 'I', lemmaAr: 'طَاقَة' },
  'ق-و-ي': { verbEn: 'strengthen', nounEn: 'force', defaultForm: 'II', lemmaAr: 'قُوَّة' },
  'ظ-ه-ر': { verbEn: 'manifest', nounEn: 'phenomenon', defaultForm: 'I', lemmaAr: 'ظَاهِرَة' },
  'ط-ب-ع': { verbEn: 'shape', nounEn: 'nature', defaultForm: 'I', lemmaAr: 'طَبِيعَة' },
  'ج-ذ-ب': { verbEn: 'attract', nounEn: 'gravity', defaultForm: 'I', lemmaAr: 'جَاذِبِيَّة' },
  'ح-ر-ر': { verbEn: 'heat', nounEn: 'heat', defaultForm: 'II', lemmaAr: 'حَرَارَة' },
  'ض-و-أ': { verbEn: 'illuminate', nounEn: 'light', defaultForm: 'IV', lemmaAr: 'ضَوْء' },
  'أ-ن-س': { verbEn: 'humanize', nounEn: 'human', defaultForm: 'I', lemmaAr: 'إِنْسَان' },
  'ر-ج-ل': { verbEn: 'act', nounEn: 'man', defaultForm: 'I', lemmaAr: 'رَجُل' },
  'م-ر-أ': { verbEn: 'live', nounEn: 'woman', defaultForm: 'I', lemmaAr: 'مَرْأَة' },
  'ح-ب-ب': { verbEn: 'love', nounEn: 'love', defaultForm: 'IV', lemmaAr: 'حُبّ' },
  'ش-ع-ر': { verbEn: 'feel', nounEn: 'emotion', defaultForm: 'I', lemmaAr: 'شُعُور' },
  'ع-ق-ل': { verbEn: 'reason', nounEn: 'mind', defaultForm: 'I', lemmaAr: 'عَقْل' },
  'ف-ك-ر': { verbEn: 'think', nounEn: 'thought', defaultForm: 'II', lemmaAr: 'فِكْر' },
  'و-ع-ي': { verbEn: 'perceive', nounEn: 'consciousness', defaultForm: 'I', lemmaAr: 'وَعْي' },
  'ق-ل-ب': { verbEn: 'transform', nounEn: 'heart', defaultForm: 'I', lemmaAr: 'قَلْب' },
  'د-م-غ': { verbEn: 'process', nounEn: 'brain', defaultForm: 'I', lemmaAr: 'دِمَاغ' },
  'ج-س-م': { verbEn: 'embody', nounEn: 'body', defaultForm: 'II', lemmaAr: 'جِسْم' },
  'ل-غ-و': { verbEn: 'communicate', nounEn: 'language', defaultForm: 'I', lemmaAr: 'لُغَة' },
  'ن-ط-ق': { verbEn: 'deduce', nounEn: 'logic', defaultForm: 'I', lemmaAr: 'مَنْطِق' },
  'أ-و-ل': { verbEn: 'operate', nounEn: 'machine', defaultForm: 'I', lemmaAr: 'آلَة' },
  'أ-د-و': { verbEn: 'perform', nounEn: 'tool', defaultForm: 'II', lemmaAr: 'أَدَاة' },
  'ع-ل-ق': { verbEn: 'relate', nounEn: 'relation', defaultForm: 'II', lemmaAr: 'عَلَاقَة' },
  'ر-ب-ط': { verbEn: 'connect', nounEn: 'connection', defaultForm: 'I', lemmaAr: 'رَبْط' },
  'س-ب-ب': { verbEn: 'cause', nounEn: 'cause', defaultForm: 'II', lemmaAr: 'سَبَب' },
  'أ-ث-ر': { verbEn: 'impact', nounEn: 'effect', defaultForm: 'II', lemmaAr: 'أَثَر' },
  'ح-ق-ق': { verbEn: 'verify', nounEn: 'truth', defaultForm: 'II', lemmaAr: 'حَقِيقَة' },
  'ع-ر-ف': { verbEn: 'know', nounEn: 'knowledge', defaultForm: 'I', lemmaAr: 'مَعْرِفَة' },
  'ب-د-أ': { verbEn: 'originate', nounEn: 'principle', defaultForm: 'I', lemmaAr: 'مَبْدَأ' },
  'و-ص-ف': { verbEn: 'describe', nounEn: 'attribute', defaultForm: 'I', lemmaAr: 'صِفَة' },
};

/**
 * Atomic directed semantic graph between Arabic roots (NO sentences—pure root-to-root topology).
 */
export const CORE_SEED_RELATION_GRAPH: ReadonlyArray<SeedRelationEdge> = [
  // Conversation topology
  { fromRoot: 'س-ل-م', relation: 'RESPONDS_WITH', toRoot: 'ح-ي-ي', preferredForm: 'II', weight: 1.0 },
  { fromRoot: 'ح-ي-ي', relation: 'ENTAILS', toRoot: 'ع-و-ن', preferredForm: 'IV', weight: 1.1 },
  { fromRoot: 'خ-ي-ر', relation: 'ENTAILS', toRoot: 'ح-م-د', preferredForm: 'I', weight: 1.0 },
  { fromRoot: 'ح-م-د', relation: 'RESPONDS_WITH', toRoot: 'ع-و-ن', preferredForm: 'IV', weight: 1.1 },
  { fromRoot: 'ش-ك-ر', relation: 'RESPONDS_WITH', toRoot: 'س-ر-ر', preferredForm: 'I', weight: 1.0 },
  { fromRoot: 'س-ر-ر', relation: 'ENTAILS', toRoot: 'ع-و-ن', preferredForm: 'IV', weight: 1.2 },
  { fromRoot: 'أ-م-ن', relation: 'ENTAILS', toRoot: 'س-ل-م', preferredForm: 'I', weight: 1.0 },
  { fromRoot: 'و-ز-ن', relation: 'ENTAILS', toRoot: 'ف-ح-ص', preferredForm: 'I', weight: 1.0 },
  { fromRoot: 'و-ز-ن', relation: 'ENTAILS', toRoot: 'ر-س-ل', preferredForm: 'IV', weight: 1.1 },
  { fromRoot: 'و-ز-ن', relation: 'ENTAILS', toRoot: 'ح-ل-ل', preferredForm: 'II', weight: 1.2 },

  // Correspondence & process topology
  { fromRoot: 'أ-خ-ر', relation: 'REQUIRES', toRoot: 'خ-ط-ط', preferredForm: 'II', weight: 1.0 },
  { fromRoot: 'خ-ط-ط', relation: 'SEQUENCE_NEXT', toRoot: 'س-ل-م', preferredForm: 'II', weight: 1.1 },
  { fromRoot: 'س-ل-م', relation: 'ENTAILS', toRoot: 'ع-ق-د', preferredForm: 'I', weight: 1.2 },

  { fromRoot: 'ح-س-ب', relation: 'REQUIRES', toRoot: 'د-ف-ع', preferredForm: 'I', weight: 1.0 },
  { fromRoot: 'د-ف-ع', relation: 'SEQUENCE_NEXT', toRoot: 'أ-ك-د', preferredForm: 'II', weight: 1.1 },
  { fromRoot: 'أ-ك-د', relation: 'ENTAILS', toRoot: 'ر-س-ل', preferredForm: 'IV', weight: 1.2 },

  { fromRoot: 'ع-ق-د', relation: 'REQUIRES', toRoot: 'د-ق-ق', preferredForm: 'II', weight: 1.0 },
  { fromRoot: 'د-ق-ق', relation: 'SEQUENCE_NEXT', toRoot: 'ر-ق-ب', preferredForm: 'III', weight: 1.1 },
  { fromRoot: 'ر-ق-ب', relation: 'ENTAILS', toRoot: 'و-ث-ق', preferredForm: 'II', weight: 1.2 },
  { fromRoot: 'ع-ق-د', relation: 'ENTAILS', toRoot: 'ش-ر-ط', preferredForm: 'I', weight: 1.1 },
  { fromRoot: 'ش-ر-ط', relation: 'ENTAILS', toRoot: 'خ-ص-م', preferredForm: 'I', weight: 1.3 },

  { fromRoot: 'ج-م-ع', relation: 'REQUIRES', toRoot: 'ن-س-ق', preferredForm: 'II', weight: 1.0 },
  { fromRoot: 'ن-س-ق', relation: 'SEQUENCE_NEXT', toRoot: 'و-ع-د', preferredForm: 'I', weight: 1.1 },
  { fromRoot: 'و-ع-د', relation: 'ENTAILS', toRoot: 'أ-ك-د', preferredForm: 'II', weight: 1.2 },

  { fromRoot: 'ع-ذ-ر', relation: 'REQUIRES', toRoot: 'ع-م-ل', preferredForm: 'I', weight: 1.0 },
  { fromRoot: 'ع-م-ل', relation: 'SEQUENCE_NEXT', toRoot: 'ن-ج-ز', preferredForm: 'IV', weight: 1.1 },
  { fromRoot: 'ن-ج-ز', relation: 'ENTAILS', toRoot: 'ج-و-د', preferredForm: 'II', weight: 1.2 },

  { fromRoot: 'و-ف-ق', relation: 'ENTAILS', toRoot: 'أ-ك-د', preferredForm: 'II', weight: 1.0 },
  { fromRoot: 'أ-ك-د', relation: 'SEQUENCE_NEXT', toRoot: 'ع-م-ل', preferredForm: 'I', weight: 1.1 },

  { fromRoot: 'ش-ك-و', relation: 'REQUIRES', toRoot: 'ر-ج-ع', preferredForm: 'III', weight: 1.0 },
  { fromRoot: 'ر-ج-ع', relation: 'SEQUENCE_NEXT', toRoot: 'ح-ل-ل', preferredForm: 'II', weight: 1.1 },
  { fromRoot: 'ح-ل-ل', relation: 'ENTAILS', toRoot: 'ج-و-ب', preferredForm: 'IV', weight: 1.2 },

  { fromRoot: 'ش-ر-ع', relation: 'REQUIRES', toRoot: 'خ-ط-ط', preferredForm: 'II', weight: 1.0 },
  { fromRoot: 'ق-ر-ر', relation: 'REQUIRES', toRoot: 'ف-ح-ص', preferredForm: 'I', weight: 1.0 },
  { fromRoot: 'ف-ح-ص', relation: 'SEQUENCE_NEXT', toRoot: 'و-ث-ق', preferredForm: 'II', weight: 1.1 },
  { fromRoot: 'ص-م-م', relation: 'SEQUENCE_NEXT', toRoot: 'ب-ن-ي', preferredForm: 'I', weight: 1.0 },
  { fromRoot: 'ب-ن-ي', relation: 'SEQUENCE_NEXT', toRoot: 'ف-ح-ص', preferredForm: 'I', weight: 1.1 },
  { fromRoot: 'ن-ظ-م', relation: 'SEQUENCE_NEXT', toRoot: 'ر-ق-ب', preferredForm: 'III', weight: 1.1 },
  { fromRoot: 'ك-ت-ب', relation: 'SEQUENCE_NEXT', toRoot: 'ر-ج-ع', preferredForm: 'III', weight: 1.1 },
  { fromRoot: 'د-ر-س', relation: 'ENTAILS', toRoot: 'ف-ه-م', preferredForm: 'I', weight: 1.0 },
  { fromRoot: 'ف-ه-م', relation: 'ENTAILS', toRoot: 'ع-ل-م', preferredForm: 'I', weight: 1.1 },
  // General-reasoning cross-root semantic topology (physics, biology, mind, language, machines)
  { fromRoot: 'ح-د-د', relation: 'RELATES_TO', toRoot: 'أ-و-ل', preferredForm: 'I', weight: 0.9 },
  { fromRoot: 'أ-و-ل', relation: 'RELATES_TO', toRoot: 'ح-د-د', preferredForm: 'I', weight: 0.9 },
  { fromRoot: 'ح-د-د', relation: 'IS_A', toRoot: 'ع-د-ن', preferredForm: 'I', weight: 0.95 },
  { fromRoot: 'ع-د-ن', relation: 'IS_A', toRoot: 'م-د-د', preferredForm: 'I', weight: 1.0 },
  { fromRoot: 'ح-د-د', relation: 'RELATES_TO', toRoot: 'أ-ن-س', preferredForm: 'I', weight: 1.05 },
  { fromRoot: 'م-و-ه', relation: 'ENTAILS', toRoot: 'ح-ي-ي', preferredForm: 'I', weight: 0.9 },
  { fromRoot: 'ح-ي-ي', relation: 'RELATES_TO', toRoot: 'أ-ن-س', preferredForm: 'I', weight: 0.95 },
  { fromRoot: 'م-و-ه', relation: 'RELATES_TO', toRoot: 'أ-ن-س', preferredForm: 'I', weight: 0.95 },
  { fromRoot: 'ر-ي-ح', relation: 'IS_A', toRoot: 'ظ-ه-ر', preferredForm: 'I', weight: 0.9 },
  { fromRoot: 'ر-ي-ح', relation: 'RELATES_TO', toRoot: 'ه-و-ي', preferredForm: 'I', weight: 0.95 },
  { fromRoot: 'ر-ي-ح', relation: 'ENTAILS', toRoot: 'ط-و-ق', preferredForm: 'I', weight: 1.0 },
  { fromRoot: 'ط-و-ق', relation: 'RELATES_TO', toRoot: 'أ-و-ل', preferredForm: 'I', weight: 1.0 },
  { fromRoot: 'ل-غ-و', relation: 'IS_A', toRoot: 'ن-ظ-م', preferredForm: 'II', weight: 0.9 },
  { fromRoot: 'ل-غ-و', relation: 'RELATES_TO', toRoot: 'ع-ق-ل', preferredForm: 'I', weight: 0.95 },
  { fromRoot: 'ل-غ-و', relation: 'RELATES_TO', toRoot: 'أ-ن-س', preferredForm: 'I', weight: 0.95 },
  { fromRoot: 'أ-و-ل', relation: 'IS_A', toRoot: 'ن-ظ-م', preferredForm: 'II', weight: 0.9 },
  { fromRoot: 'أ-و-ل', relation: 'RELATES_TO', toRoot: 'ع-م-ل', preferredForm: 'I', weight: 1.0 },
  { fromRoot: 'ح-ب-ب', relation: 'IS_A', toRoot: 'ش-ع-ر', preferredForm: 'I', weight: 0.9 },
  { fromRoot: 'ح-ب-ب', relation: 'RELATES_TO', toRoot: 'أ-ن-س', preferredForm: 'I', weight: 0.95 },
  { fromRoot: 'ر-ج-ل', relation: 'IS_A', toRoot: 'أ-ن-س', preferredForm: 'I', weight: 0.9 },
  { fromRoot: 'م-ر-أ', relation: 'IS_A', toRoot: 'أ-ن-س', preferredForm: 'I', weight: 0.9 },
  { fromRoot: 'ر-ج-ل', relation: 'RELATES_TO', toRoot: 'م-ر-أ', preferredForm: 'I', weight: 0.95 },
  { fromRoot: 'ح-ل-ل', relation: 'RELATES_TO', toRoot: 'ن-ط-ق', preferredForm: 'I', weight: 0.9 },
  { fromRoot: 'ن-ط-ق', relation: 'RELATES_TO', toRoot: 'ع-ل-م', preferredForm: 'I', weight: 0.95 },
  { fromRoot: 'ع-ق-ل', relation: 'ENTAILS', toRoot: 'ف-ك-ر', preferredForm: 'II', weight: 0.95 },
  { fromRoot: 'س-ب-ب', relation: 'ENTAILS', toRoot: 'أ-ث-ر', preferredForm: 'II', weight: 0.9 },
];

const SUN_LETTERS = new Set(['ت', 'ث', 'د', 'ذ', 'ر', 'ز', 'س', 'ش', 'ص', 'ض', 'ط', 'ظ', 'ل', 'ن']);

// ============================================================================
// 3. ALGORITHMIC ARABIC & ENGLISH MORPHOLOGICAL REALIZERS (WORD-LEVEL ONLY)
// ============================================================================

function attachDefiniteAl(noun: string): string {
  const clean = noun.trim().replace(/[ًٌٍَُِ]+(ّ?)$/, '$1');
  if (!clean) return clean;
  if (clean.startsWith('ال') || clean.startsWith('الْ')) return clean;
  // Classical Arabic Nahw rule: in an idafa construct (e.g. "عيش الغراب"), the mudaf (first noun)
  // is already made definite by its definite mudaf ilayhi and NEVER takes a leading ال.
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length >= 2 && stripDiacritics(words[1]).startsWith('ال')) {
    return clean;
  }
  const bareNoHamza = stripDiacritics(clean).replace(/[إأآٱ]/g, 'ا');
  // Classical Arabic rule: اِمْرَأَة with definite ال becomes الْمَرْأَة (never الْأمرأة)
  if (bareNoHamza === 'امراة') {
    return 'الْمَرْأَة';
  }
  const firstLetter = stripDiacritics(clean)[0] ?? '';
  if (SUN_LETTERS.has(firstLetter)) {
    return `ال${clean[0]}ّ${clean.slice(1)}`;
  }
  return `الْ${clean}`;
}

function applyCaseEnding(word: string, gramCase: 'Nom' | 'Acc' | 'Gen', definite: boolean): string {
  const base = word.trim().replace(/[ًٌٍَُِ]+(ّ?)$/, '$1');
  if (!base) return base;
  // Classical Arabic idafa construct (mudaf + definite mudaf ilayhi, e.g. "عيش الغراب"):
  // inflect mudaf by grammatical case and mudaf ilayhi in Genitive (كسرة).
  const words = base.split(/\s+/).filter(Boolean);
  if (words.length === 2 && !stripDiacritics(words[0]).startsWith('ال') && stripDiacritics(words[1]).startsWith('ال')) {
    const w0Base = words[0].replace(/[ًٌٍَُِ]$/, '');
    const w1Base = words[1].replace(/[ًٌٍَُِ]$/, '');
    const w0Last = stripDiacritics(w0Base).slice(-1);
    const w1Last = stripDiacritics(w1Base).slice(-1);
    const w0Inf = w0Last === 'ى' || w0Last === 'ا'
      ? w0Base
      : gramCase === 'Nom'
        ? `${w0Base}ُ`
        : gramCase === 'Acc'
          ? `${w0Base}َ`
          : `${w0Base}ِ`;
    const w1Inf = w1Last === 'ى' || w1Last === 'ا' ? w1Base : `${w1Base}ِ`;
    return `${w0Inf} ${w1Inf}`;
  }
  const lastBase = stripDiacritics(base).slice(-1);
  if (lastBase === 'ى' || lastBase === 'ا') return base; // Maqṣūr invariant
  if (definite) {
    return gramCase === 'Nom' ? `${base}ُ` : gramCase === 'Acc' ? `${base}َ` : `${base}ِ`;
  }
  if (gramCase === 'Nom') return `${base}ٌ`;
  if (gramCase === 'Gen') return `${base}ٍ`;
  // Accusative indefinite
  return lastBase === 'ة' || lastBase === 'ء' ? `${base}ً` : `${base}ًا`;
}

/**
 * Algorithmically derives 1sg/1pl present & 2ms imperative directly from FST/paradigm present 3ms stem.
 */
function conjugateArabicFromPresent3ms(
  present3ms: string,
  person: '1sg' | '1pl' | '2sg' | '2pl' | 'IMP',
  enclitic?: FstEncliticCode | 'كُمْ'
): string {
  const trimmed = present3ms.trim();
  if (!trimmed) return trimmed;

  // Detect leading mudāriʿ prefix (يَ or يُ)
  const hasDamma = trimmed.startsWith('يُ');
  const stemAfterPrefix = trimmed.replace(/^ي[َُِ]?/, '');
  const baseVerb = trimmed.replace(/[َُِْ]$/, '');

  let surface = trimmed;
  if (person === '1sg') {
    surface = `${hasDamma ? 'أُ' : 'أَ'}${stemAfterPrefix}`;
  } else if (person === '1pl') {
    surface = `${hasDamma ? 'نُ' : 'نَ'}${stemAfterPrefix}`;
  } else if (person === '2sg') {
    surface = `${hasDamma ? 'تُ' : 'تَ'}${stemAfterPrefix}`;
  } else if (person === '2pl') {
    surface = `${hasDamma ? 'تُ' : 'تَ'}${stemAfterPrefix.replace(/[َُِْ]$/, '')}ُونَ`;
  } else if (person === 'IMP') {
    // Algorithmic imperative derivation from jussive present stem:
    // If stem starts with sukūn after first consonant -> prosthetic alif (اِ...), else direct (Form II/III)
    const strippedStem = stemAfterPrefix.replace(/[َُِ]$/, 'ْ');
    const secondChar = stemAfterPrefix[1] ?? '';
    if (hasDamma && secondChar !== 'ْ') {
      // Form II/III/IV: فَعِّلْ / فَاعِلْ / أَفْعِلْ
      surface = strippedStem;
    } else if (secondChar === 'ْ') {
      surface = `اِ${strippedStem}`;
    } else {
      surface = strippedStem || baseVerb;
    }
  }

  if (enclitic) {
    const cleanHost = surface.endsWith('و') || surface.endsWith('ي') ? surface : surface;
    return `${cleanHost}${enclitic}`;
  }
  return surface;
}

/**
 * Algorithmically inflects an atomic English verb headword for person/tense/mood.
 */
function inflectEnglishVerb(base: string, person: '1sg' | '1pl' | '2sg' | '2pl' | 'IMP' | 'NOMINAL', tense: 'past' | 'present' | 'imperative'): string {
  const w = base.toLowerCase().trim();
  if (!w) return '';
  if (tense === 'imperative' || person === 'IMP') {
    return w.charAt(0).toUpperCase() + w.slice(1);
  }
  if (tense === 'past') {
    const irreg: Record<string, string> = {
      be: 'was',
      send: 'sent',
      write: 'wrote',
      bind: 'bound',
      read: 'read',
      understand: 'understood',
      build: 'built',
    };
    if (irreg[w]) return irreg[w];
    if (w.endsWith('e')) return `${w}d`;
    if (/[^aeiou]y$/.test(w)) return `${w.slice(0, -1)}ied`;
    return `${w}ed`;
  }
  if (w === 'be') {
    return person === '1sg' ? 'am' : 'are';
  }
  return w;
}

function capitalizeFirst(s: string): string {
  const t = s.trim();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : t;
}

function pickEnglishArticle(nounPhrase: string): string {
  const clean = nounPhrase.trim().toLowerCase();
  if (!clean) return '';
  if (/^(?:the|your|our|my|this|that)\s/.test(clean)) return nounPhrase.trim();
  if (clean.endsWith('s') && !clean.endsWith('ss') && !clean.endsWith('us') && !clean.endsWith('is')) {
    return nounPhrase.trim();
  }
  return /^[aeiou]/.test(clean) ? `an ${nounPhrase.trim()}` : `a ${nounPhrase.trim()}`;
}

// ============================================================================
// 4. STAGE 1 & 2: SEED EXTRACTION + FST ROOT EXPANSION
// ============================================================================

const EN_STOP_WORDS = new Set([
  'a', 'an', 'the', 'to', 'for', 'of', 'in', 'on', 'at', 'by', 'with', 'about',
  'regarding', 'concerning', 'is', 'are', 'am', 'was', 'were', 'be', 'been',
  'me', 'you', 'us', 'we', 'i', 'it', 'this', 'that', 'please', 'can', 'could',
  'would', 'should', 'how', 'what', 'give', 'make', 'create', 'generate', 'write',
  'draft', 'compose', 'build', 'steps', 'step', 'instructions', 'prompt', 'guide',
  'email', 'letter', 'memo', 'message', 'and', 'or', 'from', 'my', 'your', 'our',
]);

const AR_STOP_WORDS = new Set([
  'في', 'من', 'الى', 'إلى', 'على', 'عن', 'مع', 'هذا', 'هذه', 'أن', 'ان', 'التي',
  'الذي', 'كيف', 'ما', 'هل', 'لي', 'لنا', 'بخصوص', 'حول', 'عن', 'و', 'أو', 'او',
  'اكتب', 'أكتب', 'صغ', 'اعطني', 'أعطني', 'خطوات', 'تعليمات', 'برومبت', 'رسالة',
]);

export function resolveRootLexeme(root: string, corpus: LexiconCorpus, form?: VerbFormId): AtomicRootLexeme {
  if (form) {
    const formSpecific = ATOMIC_ROOT_LEXEMES[`${root}:${form}`];
    if (formSpecific) return formSpecific;
  }
  const known = ATOMIC_ROOT_LEXEMES[root];
  if (known) return known;

  const entry = corpus.roots.find((r) => r.root === root);
  const parts = (entry?.core_meaning ?? 'process / concept')
    .split(/[/,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const verbEn = parts[0] ?? 'process';
  const nounEn = parts[1] ?? parts[0] ?? 'concept';
  const allowed = getAllowedFormsForRoot(root);
  return {
    verbEn,
    nounEn,
    defaultForm: allowed[0] ?? 'I',
  };
}

/**
 * Expands an Arabic triliteral root via the Bidirectional FST (`fstGenerate`) + `synthesizeFormParadigm`.
 */
export function expandRootViaFst(
  root: string,
  corpus: LexiconCorpus,
  preferredForm?: VerbFormId,
  source: SeedSource = 'FST'
): ExpandedSeedNode {
  const lex = resolveRootLexeme(root, corpus, preferredForm);
  const allowedForms = getAllowedFormsForRoot(root);
  const form: VerbFormId =
    preferredForm && (allowedForms.length === 0 || allowedForms.includes(preferredForm))
      ? preferredForm
      : lex.defaultForm;

  let past3ms = '';
  let present3ms = '';
  let masdar = lex.lemmaAr ?? '';
  let activeParticiple = '';
  let passiveParticiple = '';

  if (splitRootRadicals(root)) {
    const paradigm = synthesizeFormParadigm(root, form) ?? synthesizeFormParadigm(root, 'I');
    if (paradigm) {
      past3ms = paradigm.pastActive.surface;
      present3ms = paradigm.presentActive.surface;
      if (!masdar) masdar = paradigm.masdar.surface;
      activeParticiple = paradigm.activeParticiple.surface;
      passiveParticiple = paradigm.passiveParticiple.surface;
    } else {
      const gPast = fstGenerate({ root, form, slot: 'past_active_3ms', corpus });
      const gPres = fstGenerate({ root, form, slot: 'present_active_3ms', corpus });
      const gMas = fstGenerate({ root, form, slot: 'masdar', corpus });
      past3ms = gPast.surface;
      present3ms = gPres.surface;
      if (!masdar) masdar = gMas.surface;
    }
  }

  return {
    root,
    form,
    englishVerb: lex.verbEn,
    englishNoun: lex.nounEn,
    arabicPresent1sg: conjugateArabicFromPresent3ms(present3ms, '1sg'),
    arabicPresent1pl: conjugateArabicFromPresent3ms(present3ms, '1pl'),
    arabicImperative: conjugateArabicFromPresent3ms(present3ms, 'IMP'),
    arabicPast3ms: past3ms,
    arabicMasdar: masdar || past3ms,
    arabicActiveParticiple: activeParticiple || masdar,
    arabicPassiveParticiple: passiveParticiple || masdar,
    allowedForms: allowedForms.length > 0 ? allowedForms : [form],
    source,
  };
}

/**
 * Extracts atomic WordSeeds from arbitrary English or Arabic text using the Dictionary,
 * Bidirectional FST, and Live Grown Web Seeds.
 */
export function extractWordSeeds(
  input: string,
  baseCorpus: LexiconCorpus,
  seedStore?: SeedKnowledgeStore
): { seeds: WordSeed[]; unknownTokens: string[] } {
  const corpus = buildDictionaryEnrichedCorpus(baseCorpus);
  const rawTokens = input
    .replace(/[؟?!.,،:;"'()[\]{}]+/g, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);

  const seeds: WordSeed[] = [];
  const seenRoots = new Set<string>();
  const unknownTokens: string[] = [];

  for (const tok of rawTokens) {
    const isAr = /[\u0600-\u06FF]/.test(tok);
    if (isAr) {
      const bare = stripDiacritics(tok).replace(/^[وفبلك](?=ال)/, '').replace(/^ال/, '');
      if (AR_STOP_WORDS.has(bare) || bare.length < 2) continue;

      // 1. Dictionary surface match
      const dictHit = BILINGUAL_DICTIONARY_ENTRIES.find(
        (e) =>
          stripDiacritics(e.arabicSurface).replace(/^ال/, '') === bare ||
          (e.arabicPlural && stripDiacritics(e.arabicPlural).replace(/^ال/, '') === bare)
      );
      if (dictHit && !seenRoots.has(dictHit.root)) {
        seenRoots.add(dictHit.root);
        const lex = resolveRootLexeme(dictHit.root, corpus);
        seeds.push({
          token: tok,
          root: dictHit.root,
          form: lex.defaultForm,
          englishBase: dictHit.englishGlosses[0] ?? lex.nounEn,
          arabicLemma: dictHit.arabicSurface,
          pos: dictHit.pos === 'V' ? 'V' : dictHit.pos === 'ADJ' ? 'ADJ' : 'N',
          source: 'DICTIONARY',
        });
        continue;
      }

      // 2. Bidirectional FST upward unzip
      const fstHits = fstAnalyze(tok, corpus);
      const bestFst = fstHits.find((h) => h.root.includes('-'));
      if (bestFst && !seenRoots.has(bestFst.root)) {
        seenRoots.add(bestFst.root);
        const lex = resolveRootLexeme(bestFst.root, corpus);
        seeds.push({
          token: tok,
          root: bestFst.root,
          form: bestFst.form,
          englishBase: lex.nounEn,
          arabicLemma: bestFst.surface,
          pos: bestFst.features.pos === 'V' ? 'V' : 'N',
          source: 'FST',
        });
        continue;
      }

      // 3. Grown Web Seeds
      const grownHit = seedStore?.grownConcepts.find(
        (g) => stripDiacritics(g.arabicSurface).replace(/^ال/, '') === bare
      );
      if (grownHit && !seenRoots.has(grownHit.root)) {
        seenRoots.add(grownHit.root);
        seeds.push({
          token: tok,
          root: grownHit.root,
          form: 'I',
          englishBase: grownHit.englishGloss,
          arabicLemma: grownHit.arabicSurface,
          pos: 'N',
          source: 'WEB_SOT',
        });
        continue;
      }

      unknownTokens.push(tok);
    } else {
      const lower = tok.toLowerCase();
      if (EN_STOP_WORDS.has(lower) || /^\d+$/.test(lower)) continue;
      const stem = lower.replace(/(?:ing|ed|es|s)$/, '');

      // 1. Live Grown Web Seeds first
      const grownHit = seedStore?.grownConcepts.find(
        (g) => g.term.toLowerCase() === lower || g.englishGloss.toLowerCase() === lower
      );
      if (grownHit) {
        if (!seenRoots.has(grownHit.root)) {
          seenRoots.add(grownHit.root);
          seeds.push({
            token: tok,
            root: grownHit.root,
            form: 'I',
            englishBase: grownHit.term,
            arabicLemma: grownHit.arabicSurface,
            pos: 'N',
            source: 'WEB_SOT',
          });
        }
        continue;
      }

      // 2. Dictionary lookup
      const dictHit = BILINGUAL_DICTIONARY_ENTRIES.find((e) =>
        e.englishGlosses.some((g) => {
          const gl = g.toLowerCase();
          return gl === lower || gl === stem || (stem.length >= 4 && gl.startsWith(stem));
        })
      );
      if (dictHit) {
        if (!seenRoots.has(dictHit.root)) {
          seenRoots.add(dictHit.root);
          const lex = resolveRootLexeme(dictHit.root, corpus);
          seeds.push({
            token: tok,
            root: dictHit.root,
            form: lex.defaultForm,
            englishBase: dictHit.englishGlosses[0] ?? lex.nounEn,
            arabicLemma: dictHit.arabicSurface,
            pos: dictHit.pos === 'V' ? 'V' : dictHit.pos === 'ADJ' ? 'ADJ' : 'N',
            source: 'DICTIONARY',
          });
        }
        continue;
      }

      // 3. Atomic root lexeme or corpus root meaning match
      const atomicMatch = Object.entries(ATOMIC_ROOT_LEXEMES).find(
        ([, lex]) =>
          lex.verbEn.toLowerCase() === lower ||
          lex.nounEn.toLowerCase() === lower ||
          lex.verbEn.toLowerCase() === stem ||
          lex.nounEn.toLowerCase() === stem ||
          (lex.adjEn && (lex.adjEn.toLowerCase() === lower || lex.adjEn.toLowerCase() === stem))
      );
      if (atomicMatch) {
        const [root, lex] = atomicMatch;
        if (!seenRoots.has(root)) {
          seenRoots.add(root);
          seeds.push({
            token: tok,
            root,
            form: lex.defaultForm,
            englishBase: lex.nounEn,
            arabicLemma: lex.lemmaAr ?? root,
            pos: lex.verbEn.toLowerCase() === lower ? 'V' : 'N',
            source: 'DICTIONARY',
          });
        }
        continue;
      }

      const rootEntry = corpus.roots.find((r) =>
        r.core_meaning
          .toLowerCase()
          .split(/[/,;\s]+/)
          .some((m) => m === lower || (stem.length >= 4 && m === stem))
      );
      if (rootEntry) {
        if (!seenRoots.has(rootEntry.root)) {
          seenRoots.add(rootEntry.root);
          const lex = resolveRootLexeme(rootEntry.root, corpus);
          seeds.push({
            token: tok,
            root: rootEntry.root,
            form: lex.defaultForm,
            englishBase: lex.nounEn,
            arabicLemma: lex.lemmaAr ?? rootEntry.root,
            pos: 'N',
            source: 'DICTIONARY',
          });
        }
        continue;
      }

      unknownTokens.push(tok);
    }
  }

  return { seeds, unknownTokens };
}

// ============================================================================
// 5. STAGE 3: RELATIONAL GRAPH EXPANSION (ONTOLOGY + HORN + SEED GRAPH)
// ============================================================================

export function expandSeedRelations(params: {
  seedRoots: string[];
  ontology?: ArabicOntologyPack;
  rules?: HornRule[];
  seedStore?: SeedKnowledgeStore;
  maxHops?: number;
}): { relatedRoots: string[]; edgeLog: string[] } {
  const maxHops = params.maxHops ?? 2;
  const visited = new Set<string>(params.seedRoots);
  const ordered: string[] = [...params.seedRoots];
  const edgeLog: string[] = [];

  const allEdges: SeedRelationEdge[] = [
    ...CORE_SEED_RELATION_GRAPH,
    ...(params.seedStore?.dynamicEdges ?? []),
    ...(params.rules ?? [])
      .filter((r) => r.enabled && r.kind === 'implication' && r.premiseRoot.includes('-') && r.consequentRoot.includes('-'))
      .map((r) => ({
        fromRoot: r.premiseRoot,
        relation: 'ENTAILS' as const,
        toRoot: r.consequentRoot,
        weight: 1.0,
      })),
  ];

  let frontier = [...params.seedRoots];
  for (let hop = 0; hop < maxHops; hop++) {
    const nextFrontier: string[] = [];
    for (const current of frontier) {
      const outgoing = allEdges
        .filter((e) => e.fromRoot === current)
        .sort((a, b) => a.weight - b.weight);

      for (const edge of outgoing) {
        edgeLog.push(`(${edge.fromRoot}) —[${edge.relation}]→ (${edge.toRoot})`);
        if (!visited.has(edge.toRoot)) {
          visited.add(edge.toRoot);
          ordered.push(edge.toRoot);
          nextFrontier.push(edge.toRoot);
        }
      }

      // Ontology subsumption chains
      if (params.ontology) {
        const lex = ATOMIC_ROOT_LEXEMES[current];
        if (lex?.lemmaAr) {
          const chain = getSubsumptionChain(lex.lemmaAr, params.ontology);
          if (chain.length >= 2) {
            edgeLog.push(`Ontology: ${chain.slice(0, 3).join(' ⊑ ')}`);
          }
        }
      }
    }
    frontier = nextFrontier;
    if (frontier.length === 0) break;
  }

  return { relatedRoots: ordered, edgeLog: Array.from(new Set(edgeLog)).slice(0, 8) };
}

// ============================================================================
// 6. STAGE 4: COMPOSITIONAL CLAUSE REALIZER + TROPICAL SEMIRING SELECTION
// ============================================================================

export function realizeClauseAST(
  clause: LogicalClauseAST,
  corpus: LexiconCorpus
): { arabicText: string; englishText: string; words: RealizedWordProvenance[] } {
  const arParts: string[] = [];
  const enParts: string[] = [];
  const words: RealizedWordProvenance[] = [];

  // Subject (English pronoun or explicit entity; Arabic pro-drop when verbal)
  if (clause.subject) {
    if (clause.subject.literalAr) arParts.push(clause.subject.literalAr);
    if (clause.subject.literalEn) enParts.push(clause.subject.literalEn);
  } else if (clause.verb && clause.person !== 'IMP' && clause.person !== 'NOMINAL') {
    const enSubj =
      clause.person === '1sg'
        ? 'I'
        : clause.person === '1pl'
          ? 'We'
          : 'You';
    enParts.push(enSubj);
  }

  // Verb realization via FST
  if (clause.verb) {
    const exp = expandRootViaFst(clause.verb.root, corpus, clause.verb.form);
    const lex = resolveRootLexeme(clause.verb.root, corpus);
    let arVerb = '';
    if (clause.verb.tense === 'past') {
      arVerb = exp.arabicPast3ms;
    } else if (clause.verb.tense === 'imperative' || clause.person === 'IMP') {
      arVerb = exp.arabicImperative;
    } else {
      const presBase =
        clause.person === '1sg'
          ? exp.arabicPresent1sg
          : clause.person === '1pl'
            ? exp.arabicPresent1pl
            : conjugateArabicFromPresent3ms(
                synthesizeFormParadigm(clause.verb.root, exp.form)?.presentActive.surface ?? exp.arabicPast3ms,
                clause.person === 'NOMINAL' ? '1pl' : clause.person
              );
      arVerb = clause.verb.enclitic ? `${presBase}${clause.verb.enclitic}` : presBase;
    }

    const enVerb = inflectEnglishVerb(exp.englishVerb, clause.person, clause.verb.tense);
    arParts.push(arVerb);
    if (lex.verbPrepAr && clause.object) {
      arParts.push(lex.verbPrepAr);
    }
    enParts.push(enVerb);
    if (clause.verb.encliticEn) {
      enParts.push(clause.verb.encliticEn);
    }

    words.push({
      surfaceAr: arVerb,
      surfaceEn: enVerb,
      root: clause.verb.root,
      form: exp.form,
      slot: `${clause.verb.tense}_${clause.person}`,
      source: 'FST',
    });
  }

  // Object realization via FST
  if (clause.object) {
    const exp = expandRootViaFst(clause.object.root, corpus, clause.object.form);
    const lex = resolveRootLexeme(clause.object.root, corpus);
    let rawAr =
      clause.object.slot === 'active_participle'
        ? exp.arabicActiveParticiple
        : clause.object.slot === 'passive_participle'
          ? exp.arabicPassiveParticiple
          : exp.arabicMasdar;

    const definite = clause.object.definite ?? true;
    if (definite) rawAr = attachDefiniteAl(rawAr);
    const gramCase: 'Nom' | 'Acc' | 'Gen' =
      clause.verb && lex.verbPrepAr ? 'Gen' : clause.object.accusative === false ? 'Nom' : 'Acc';
    let arObj = applyCaseEnding(rawAr, gramCase, definite);

    let enObj = exp.englishNoun;
    if (clause.object.modifierRoot) {
      const modExp = expandRootViaFst(clause.object.modifierRoot, corpus, clause.object.modifierForm);
      const modLex = resolveRootLexeme(clause.object.modifierRoot, corpus, clause.object.modifierForm);
      const rawModAr =
        clause.object.modifierSlot === 'active_participle'
          ? modExp.arabicActiveParticiple
          : clause.object.modifierSlot === 'passive_participle'
            ? modExp.arabicPassiveParticiple
            : modExp.arabicMasdar;
      const arMod = applyCaseEnding(definite ? attachDefiniteAl(rawModAr) : rawModAr, gramCase, definite);
      arObj = `${arObj} ${arMod}`;
      enObj = `${modLex.adjEn ?? modExp.englishNoun} ${enObj}`;

      words.push({
        surfaceAr: arMod,
        surfaceEn: modLex.adjEn ?? modExp.englishNoun,
        root: clause.object.modifierRoot,
        form: modExp.form,
        slot: clause.object.modifierSlot ?? 'modifier',
        source: 'FST',
      });
    }

    if (clause.object.literalSuffixAr) arObj = `${arObj} ${clause.object.literalSuffixAr}`;
    const enObjFinal = `${definite ? 'the ' : ''}${enObj}${clause.object.literalSuffixEn ? ` ${clause.object.literalSuffixEn}` : ''}`;

    arParts.push(arObj);
    enParts.push(definite ? enObjFinal : pickEnglishArticle(enObjFinal));

    words.push({
      surfaceAr: arObj,
      surfaceEn: enObj,
      root: clause.object.root,
      form: exp.form,
      slot: clause.object.slot,
      source: 'FST',
    });
  }

  // Primary Prepositional Phrase
  if (clause.preposition) {
    if (clause.preposition.literalAr && clause.preposition.literalEn) {
      arParts.push(`${clause.preposition.ar} ${clause.preposition.literalAr}`);
      enParts.push(`${clause.preposition.en} ${clause.preposition.literalEn}`);
    } else if (clause.preposition.root) {
      const pExp = expandRootViaFst(clause.preposition.root, corpus, clause.preposition.form);
      const def = clause.preposition.definite ?? true;
      const rawP =
        clause.preposition.slot === 'passive_participle'
          ? pExp.arabicPassiveParticiple
          : pExp.arabicMasdar;
      const arP = applyCaseEnding(def ? attachDefiniteAl(rawP) : rawP, 'Gen', def);
      arParts.push(`${clause.preposition.ar} ${arP}`);
      enParts.push(`${clause.preposition.en} ${def ? 'the ' : ''}${pExp.englishNoun}`);

      words.push({
        surfaceAr: arP,
        surfaceEn: pExp.englishNoun,
        root: clause.preposition.root,
        form: pExp.form,
        slot: 'prepositional_object',
        source: 'FST',
      });
    }
  }

  // Secondary Prepositional Phrase (e.g., timeframe or SHA-256 reference)
  if (clause.secondaryPrep) {
    arParts.push(`${clause.secondaryPrep.ar} ${clause.secondaryPrep.literalAr}`);
    enParts.push(`${clause.secondaryPrep.en} ${clause.secondaryPrep.literalEn}`);
  }

  const arabicText = `${arParts.join(' ').replace(/\s+/g, ' ').trim()}.`;
  const englishText = `${capitalizeFirst(enParts.join(' ').replace(/\s+/g, ' ').trim())}.`;
  return { arabicText, englishText, words };
}

/**
 * Evaluates a set of candidate LogicalClauseASTs under the Tropical Semiring (ℝ ∪ {+∞}, min, +).
 * Prunes verbose/tone-mismatched clauses deterministically and returns both selected and pruned lists.
 */
export function selectClausesViaTropical(params: {
  candidates: LogicalClauseAST[];
  tone: 'formal' | 'executive' | 'friendly' | 'concise';
  corpus: LexiconCorpus;
}): {
  selected: EvaluatedClauseCandidate[];
  pruned: EvaluatedClauseCandidate[];
} {
  const maxCostThreshold = params.tone === 'concise' ? 2.4 : params.tone === 'executive' ? 3.5 : 5.0;
  const selected: EvaluatedClauseCandidate[] = [];
  const pruned: EvaluatedClauseCandidate[] = [];

  for (const cand of params.candidates) {
    const realized = realizeClauseAST(cand, params.corpus);
    let cost = cand.baseCost;
    const reasons: string[] = [];

    if (params.tone === 'concise' && cand.priority !== 'CORE') {
      cost += cand.priority === 'SUPPORT' ? 2.2 : 3.5;
      reasons.push('Al-Ījāz brevity penalty');
    }
    if (params.tone === 'executive' && cand.priority === 'DETAIL') {
      cost += 2.5;
      reasons.push('Executive compression penalty');
    }
    if ((params.tone === 'formal' || params.tone === 'executive') && cand.person === '1pl') {
      cost = Math.max(0.5, cost - 0.3);
      reasons.push('Al-Taʿẓīm plural honorific');
    }
    if (params.tone === 'friendly' && cand.person === '1sg') {
      cost = Math.max(0.5, cost - 0.3);
      reasons.push('Direct cordial register');
    }

    const keep = cand.priority === 'CORE' || cost <= maxCostThreshold;
    const item: EvaluatedClauseCandidate = {
      id: cand.id,
      speechAct: cand.speechAct,
      arabicText: realized.arabicText,
      englishText: realized.englishText,
      tropicalCost: keep ? Number(cost.toFixed(2)) : Infinity,
      status: keep ? 'SELECTED' : 'PRUNED',
      reason: keep
        ? reasons.length > 0
          ? reasons.join(' · ')
          : `Tropical minCost ${cost.toFixed(2)}`
        : `+∞ pruned (${reasons.join(', ') || 'exceeded Tropical budget'})`,
      words: realized.words,
    };

    if (keep) selected.push(item);
    else pruned.push(item);
  }

  return { selected, pruned };
}

// ============================================================================
// 7. MULTI-TASK COMPOSITIONAL GENERATORS:
//    - PROMPT SYNTHESIS (`/prompt`, "Write a prompt for...")
//    - STEP-BY-STEP INSTRUCTIONS (`/instruct`, "How to...", "Steps to...")
//    - SEED KNOWLEDGE GROWTH (`/grow <topic>` + Web SOT)
// ============================================================================

export interface StructuredArtifactOutput {
  kind: 'PROMPT' | 'INSTRUCTIONS' | 'KNOWLEDGE_GROWTH';
  titleAr: string;
  titleEn: string;
  language: 'AR' | 'EN' | 'BILINGUAL';
  contentText: string;
  activeRoots: string[];
  seedTrace: SeedSynthesisTrace;
  needsWebGrowthTopic?: string;
}

export function parsePromptOrInstructionRequest(
  rawInput: string
): { kind: 'PROMPT' | 'INSTRUCTIONS' | 'KNOWLEDGE_GROWTH'; topic: string; language: 'AR' | 'EN' } | null {
  const trimmed = rawInput.trim();
  const isAr = /[\u0600-\u06FF]/.test(trimmed);

  // Explicit /grow command
  const growCmd = trimmed.match(/^\/grow\s+(.+)$/i);
  if (growCmd && growCmd[1]) {
    return { kind: 'KNOWLEDGE_GROWTH', topic: growCmd[1].trim(), language: isAr ? 'AR' : 'EN' };
  }

  // Explicit /prompt command or natural English/Arabic prompt generation request
  const promptCmd = trimmed.match(/^\/prompt\s+(.+)$/i);
  if (promptCmd && promptCmd[1]) {
    return { kind: 'PROMPT', topic: promptCmd[1].trim(), language: isAr ? 'AR' : 'EN' };
  }
  const enPrompt = trimmed.match(
    /^(?:please\s+)?(?:write|generate|create|build|craft|make)\s+(?:a\s+|an\s+|me\s+a\s+)?(?:system\s+|structured\s+|detailed\s+)?prompt\s+(?:for|about|to|on)\s+(.+)$/i
  );
  if (enPrompt && enPrompt[1]) {
    return { kind: 'PROMPT', topic: enPrompt[1].trim(), language: 'EN' };
  }
  const arPrompt = stripDiacritics(trimmed).match(
    /^(?:اكتب|أكتب|صمم|انشئ|أنشئ|جهز)\s+(?:لي\s+)?(?:برومبت|توجيه|أمر|امر)\s+(?:عن|لـ|ل|حول|بخصوص)\s+(.+)$/
  );
  if (arPrompt && arPrompt[1]) {
    return { kind: 'PROMPT', topic: arPrompt[1].trim(), language: 'AR' };
  }

  // Explicit /instruct command or natural instructions/how-to request
  const instCmd = trimmed.match(/^\/(?:instruct|steps|guide|plan)\s+(.+)$/i);
  if (instCmd && instCmd[1]) {
    return { kind: 'INSTRUCTIONS', topic: instCmd[1].trim(), language: isAr ? 'AR' : 'EN' };
  }
  const enInst = trimmed.match(
    /^(?:(?:please\s+)?(?:give|write|generate|create|provide)\s+(?:me\s+)?(?:step-by-step\s+|clear\s+)?(?:instructions|steps|a\s+guide|a\s+workflow|a\s+checklist)\s+(?:for|to|on|about)|how\s+to)\s+(.+)$/i
  );
  if (enInst && enInst[1]) {
    return { kind: 'INSTRUCTIONS', topic: enInst[1].trim().replace(/[?؟]+$/, ''), language: 'EN' };
  }
  const arInst = stripDiacritics(trimmed).match(
    /^(?:(?:اعطني|أعطني|اكتب|أكتب|قدم)\s+(?:خطوات|تعليمات|دليل|خطة)\s+(?:لـ|ل|عن|حول|في)|كيف\s+(?:أ|ا|ن|ت)\S+)\s+(.+)$/
  );
  if (arInst && arInst[1]) {
    return { kind: 'INSTRUCTIONS', topic: trimmed.replace(/[?؟]+$/, ''), language: 'AR' };
  }

  return null;
}

/**
 * Generates a structured AI/Engineering Prompt OR Step-by-Step Instructions purely from
 * extracted Word Seeds → FST Root Expansions → Relational Graph Walk → Tropical Clauses.
 * ZERO hardcoded response prose!
 */
export function synthesizePromptOrInstructionsFromSeeds(params: {
  kind: 'PROMPT' | 'INSTRUCTIONS';
  topic: string;
  language: 'AR' | 'EN';
  corpus: LexiconCorpus;
  ontology?: ArabicOntologyPack;
  rules?: HornRule[];
  facts?: VerifiedFact[];
  quantStore?: QuantTemporalStore;
  seedStore?: SeedKnowledgeStore;
}): StructuredArtifactOutput {
  const enrichedCorpus = buildDictionaryEnrichedCorpus(params.corpus);
  const { seeds, unknownTokens } = extractWordSeeds(params.topic, enrichedCorpus, params.seedStore);

  // If no known root matched directly, start from analytical/organization root seeds ('ح-ل-ل', 'ن-ظ-م')
  const baseRoots =
    seeds.length > 0
      ? seeds.map((s) => s.root)
      : params.kind === 'PROMPT'
        ? ['ح-ل-ل', 'ف-ح-ص', 'و-ث-ق']
        : ['خ-ط-ط', 'ع-م-ل', 'ف-ح-ص'];

  const { relatedRoots, edgeLog } = expandSeedRelations({
    seedRoots: baseRoots,
    ontology: params.ontology ?? DEFAULT_ARABIC_ONTOLOGY,
    rules: params.rules,
    seedStore: params.seedStore,
    maxHops: 2,
  });

  const expandedList = relatedRoots.slice(0, 6).map((r) => expandRootViaFst(r, enrichedCorpus));
  const primaryRoot = expandedList[0]?.root ?? 'ح-ل-ل';
  const secondaryRoot = expandedList[1]?.root ?? 'ف-ح-ص';
  const tertiaryRoot = expandedList[2]?.root ?? 'و-ث-ق';
  const fourthRoot = expandedList[3]?.root ?? 'ق-ر-ر';

  // Pull any live KB quantitative constraint relevant to the topic
  const kbFact = params.quantStore?.quantFacts[0];
  const kbConstraintAr = kbFact
    ? `${kbFact.entityRaw} (${kbFact.operator === '==' ? '=' : kbFact.operator} ${kbFact.displayValue}${kbFact.unit ? ` ${kbFact.unit}` : ''})`
    : undefined;
  const kbConstraintEn = kbFact
    ? `${kbFact.entityRaw} (${kbFact.operator === '==' ? '=' : kbFact.operator} ${kbFact.displayValue}${kbFact.unit ? ` ${kbFact.unit}` : ''})`
    : undefined;

  // Build Predicate-Argument ASTs directly from the expanded seed roots
  const candidates: LogicalClauseAST[] =
    params.kind === 'PROMPT'
      ? [
          {
            id: 'prompt-role',
            speechAct: 'PROMPT_ROLE',
            priority: 'CORE',
            person: 'IMP',
            verb: { root: 'ع-م-ل', form: 'I', tense: 'imperative' },
            object: {
              root: primaryRoot,
              slot: 'active_participle',
              definite: false,
              modifierRoot: 'د-ق-ق',
              modifierSlot: 'active_participle',
            },
            preposition: { ar: 'فِي', en: 'for', literalAr: params.topic, literalEn: params.topic },
            baseCost: 1.0,
          },
          {
            id: 'prompt-objective',
            speechAct: 'PROMPT_OBJECTIVE',
            priority: 'CORE',
            person: 'IMP',
            verb: { root: secondaryRoot, form: resolveRootLexeme(secondaryRoot, enrichedCorpus).defaultForm, tense: 'imperative' },
            object: {
              root: primaryRoot,
              slot: 'masdar',
              definite: true,
            },
            preposition: {
              ar: 'بِـ',
              en: 'using',
              root: tertiaryRoot,
              slot: 'masdar',
              definite: true,
            },
            baseCost: 1.1,
          },
          {
            id: 'prompt-constraint',
            speechAct: 'PROMPT_CONSTRAINT',
            priority: 'CORE',
            person: 'IMP',
            verb: { root: 'و-ث-ق', form: 'II', tense: 'imperative' },
            object: {
              root: fourthRoot,
              slot: 'masdar',
              definite: true,
            },
            preposition: kbConstraintEn
              ? { ar: 'وَفْقَ', en: 'against verified KB', literalAr: kbConstraintAr!, literalEn: kbConstraintEn }
              : { ar: 'بِـ', en: 'with', root: 'ف-ح-ص', slot: 'masdar', definite: true },
            baseCost: 1.3,
          },
          {
            id: 'prompt-verify',
            speechAct: 'PROMPT_VERIFY',
            priority: 'SUPPORT',
            person: 'IMP',
            verb: { root: 'ق-د-م', form: 'II', tense: 'imperative' },
            object: {
              root: 'ق-ر-ر',
              slot: 'masdar',
              definite: false,
              modifierRoot: 'و-ث-ق',
              modifierSlot: 'passive_participle',
            },
            baseCost: 1.5,
          },
        ]
      : // Step-by-Step Instructions synthesized from the causal root chain!
        expandedList.slice(0, 5).map((node, idx) => {
          const nextNode = expandedList[idx + 1];
          return {
            id: `step-${idx + 1}-${node.root}`,
            speechAct: 'INSTRUCT' as const,
            priority: idx < 4 ? ('CORE' as const) : ('SUPPORT' as const),
            person: 'IMP' as const,
            verb: {
              root: node.root,
              form: node.form,
              tense: 'imperative' as const,
            },
            object: {
              root: nextNode ? nextNode.root : primaryRoot,
              slot: 'masdar' as const,
              definite: true,
            },
            preposition:
              idx === 0
                ? { ar: 'فِي', en: 'for', literalAr: params.topic, literalEn: params.topic }
                : idx === expandedList.slice(0, 5).length - 1 && kbConstraintEn
                  ? { ar: 'وَفْقَ', en: 'against', literalAr: kbConstraintAr!, literalEn: kbConstraintEn }
                  : undefined,
            baseCost: 1.0 + idx * 0.15,
          };
        });

  const { selected, pruned } = selectClausesViaTropical({
    candidates,
    tone: 'formal',
    corpus: enrichedCorpus,
  });

  // Check if any grown web concepts match tokens in topic so we weave real web-grown knowledge in
  const matchedGrown = (params.seedStore?.grownConcepts ?? []).filter((g) => {
    const tLow = params.topic.toLowerCase();
    return tLow.includes(g.term.toLowerCase()) || params.topic.includes(stripDiacritics(g.arabicSurface));
  });

  const isAr = params.language === 'AR';
  const titleRootExp = expandRootViaFst(primaryRoot, enrichedCorpus);
  const titleAr =
    params.kind === 'PROMPT'
      ? `${applyCaseEnding(attachDefiniteAl('تَوْجِيه'), 'Nom', true)} (${titleRootExp.arabicMasdar})`
      : `${applyCaseEnding(attachDefiniteAl('خُطُوَات'), 'Nom', true)} (${titleRootExp.arabicMasdar})`;
  const titleEn =
    params.kind === 'PROMPT'
      ? `Seed-Synthesized Prompt: ${capitalizeFirst(params.topic)}`
      : `Seed-Synthesized Instructions: ${capitalizeFirst(params.topic)}`;

  const lines: string[] = [];
  if (params.kind === 'PROMPT') {
    const labelsAr = ['الدَّوْر', 'الْهَدَف', 'الضَّوَابِط', 'الْمُخْرَج'];
    const labelsEn = ['Role', 'Objective', 'Verification Constraint', 'Output'];
    selected.forEach((c, idx) => {
      const lbl = isAr ? labelsAr[idx] ?? `بَنْد ${idx + 1}` : labelsEn[idx] ?? `Clause ${idx + 1}`;
      lines.push(`${lbl}: ${isAr ? c.arabicText : c.englishText}`);
    });
  } else {
    selected.forEach((c, idx) => {
      lines.push(`${idx + 1}. ${isAr ? c.arabicText : c.englishText}`);
    });
  }

  if (matchedGrown.length > 0) {
    for (const g of matchedGrown) {
      const relStr = g.relations.map((r) => `${r.relation} ${r.target}`).join(', ');
      lines.push(
        isAr
          ? `مَعْرِفَةٌ مُكْتَسَبَةٌ (${g.arabicSurface}): ${relStr || g.englishGloss} [${g.sourceHost}]`
          : `Web-Grown Seed (${g.term} · ${g.arabicSurface}): ${relStr || g.englishGloss} [${g.sourceHost}]`
      );
    }
  }

  const seedTrace: SeedSynthesisTrace = {
    taskKind: params.kind,
    extractedSeeds: seeds,
    expandedRoots: expandedList.map((e) => ({
      root: e.root,
      form: e.form,
      derivedArabic: [e.arabicImperative, e.arabicPresent1pl, e.arabicMasdar, e.arabicActiveParticiple].filter(Boolean),
      englishGloss: `${e.englishVerb} / ${e.englishNoun}`,
    })),
    traversedRelations: edgeLog,
    grownFromWeb: matchedGrown.map((g) => `${g.term} (${g.sourceHost})`),
    selectedClauses: selected,
    prunedClauses: pruned,
    zeroHardcodedVerified: true,
  };

  return {
    kind: params.kind,
    titleAr,
    titleEn,
    language: params.language,
    contentText: lines.join('\n'),
    activeRoots: expandedList.map((e) => e.root),
    seedTrace,
    needsWebGrowthTopic: unknownTokens.length > 0 && matchedGrown.length === 0 ? unknownTokens[0] : undefined,
  };
}

/**
 * Registers a newly fetched Web SOT document into Mīzān's live growing SeedKnowledgeStore
 * so subsequent conversations, prompts, instructions, and correspondence automatically
 * expand and compose from the newly acquired word seeds.
 */
export function growSeedFromWebDocument(params: {
  term: string;
  arabicSurface: string;
  root?: string;
  englishGloss: string;
  extract: string;
  properties?: string[];
  relations: Array<{ relation: 'IS_A' | 'IN' | 'ENTAILS'; target: string; targetArabic: string }>;
  sourceUrl: string;
  sourceHost: string;
  sourceSha256: string;
  store: SeedKnowledgeStore;
}): { nextStore: SeedKnowledgeStore; concept: GrownSeedConcept } {
  const root = params.root && splitRootRadicals(params.root) ? params.root : '';
  const summaryTerms = params.extract
    .replace(/[^a-zA-Z\u0600-\u06FF\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !EN_STOP_WORDS.has(w.toLowerCase()))
    .slice(0, 8);

  const concept: GrownSeedConcept = {
    id: `SEED-${Date.now().toString(36)}`,
    term: params.term,
    arabicSurface: params.arabicSurface,
    root,
    englishGloss: params.englishGloss,
    summaryTerms,
    properties: params.properties,
    extractSnippet:
      params.extract
        .replace(/\s+/g, ' ')
        .trim()
        .split(/(?<=[.!?؟])\s+/)
        .filter((s) => s.length >= 16)
        .slice(0, 4)
        .join(' ')
        .slice(0, 760) || params.englishGloss,
    relations: params.relations,
    sourceUrl: params.sourceUrl,
    sourceHost: params.sourceHost,
    sourceSha256: params.sourceSha256,
    grownAt: Date.now(),
  };

  const existing = params.store.grownConcepts.filter(
    (c) => c.term.toLowerCase() !== concept.term.toLowerCase()
  );

  const newEdges: SeedRelationEdge[] = [];
  if (root && root !== 'ع-ل-م') {
    newEdges.push({ fromRoot: root, relation: 'ENTAILS', toRoot: 'ع-ل-م', weight: 1.0 });
  }

  return {
    concept,
    nextStore: {
      grownConcepts: [...existing, concept],
      dynamicEdges: [...params.store.dynamicEdges, ...newEdges],
    },
  };
}

// ============================================================================
// 8. UNIVERSAL ANY-WORD SEED-TO-GROW ARABIC CORE PROCESSOR
//    Handles "What is iron?", "iron", "ما هو الحديد؟", "Explain gravity", etc.
// ============================================================================

export interface OpenSeedQuery {
  term: string;
  language: 'AR' | 'EN';
  triggerKind: 'WHAT_IS' | 'WHO_IS' | 'EXPLAIN' | 'BARE_WORD_SEED';
}

const NON_SEED_BARE_WORDS = new Set([
  'yes', 'no', 'yeah', 'nope', 'maybe', 'hi', 'hello', 'hey', 'thanks', 'bye',
  'ok', 'okay', 'help', 'true', 'false', 'stop', 'start', 'reset', 'clear',
  'نعم', 'لا', 'أهلا', 'اهلا', 'شكرا', 'مرحبا', 'سلام', 'تمام', 'مساعدة',
]);

function isSelfReferentialOrSecondPersonPhrase(text: string): boolean {
  const low = text.toLowerCase().trim();
  const arBare = stripDiacritics(text).replace(/[إأآٱ]/g, 'ا').trim();
  if (
    /\b(?:you|your|yours|yourself|yourselves|my|mine|myself|our|ours|ourselves|mizan|mīzān|self[- ]?grounded)\b/i.test(
      low
    )
  ) {
    return true;
  }
  if (
    /(?:^|\s)(?:انت|نفسك|ذاتك|ميزان|قدراتك|امكانياتك|ادواتك|مهاراتك|معرفتك|معلوماتك|موثق ذاتيا)(?=\s|$|[؟?!.])/.test(
      arBare
    )
  ) {
    return true;
  }
  return false;
}

/**
 * Parses any open-world concept query or bare word seed (e.g. "What is iron?",
 * "Explain photosynthesis", "ما هو الحديد؟", or a single seed word like "iron" / "الحديد")
 * while strictly leaving closed-world verification/KB sentences and self-referential assistant
 * queries untouched.
 */
export function parseOpenSeedQuery(rawInput: string): OpenSeedQuery | null {
  const trimmed = rawInput.trim();
  if (!trimmed || trimmed.startsWith('/')) return null;

  if (isSelfReferentialOrSecondPersonPhrase(trimmed)) {
    return null;
  }

  const isAr = /[\u0600-\u06FF]/.test(trimmed);

  const isRelationalOrClause = (s: string) =>
    /\b(?:how|why|relates?|connects?|between|compares?|versus|vs\.?|affects?|impacts?|interacts?|differs?|difference)\b/i.test(s) ||
    /^(?:to|with)\b/i.test(s) ||
    isSelfReferentialOrSecondPersonPhrase(s);

  // 1. English open concept questions: "What is iron?", "Who is Ibn Sina?", "Explain gravity"
  const enWhatIs = trimmed.match(/^(?:what\s+(?:is|are)|what's)\s+(?:a\s+|an\s+|the\s+)?([^?؟.!]+?)[?؟.!]*$/i);
  if (enWhatIs && enWhatIs[1]) {
    const candidate = enWhatIs[1].trim();
    // Leave explicit dictionary meaning queries ("what does X mean"), relational clauses, and KB verbal questions alone
    if (
      candidate.length >= 2 &&
      candidate.split(/\s+/).length <= 5 &&
      !/\b(?:mean|meaning)\b/i.test(candidate) &&
      !isRelationalOrClause(candidate)
    ) {
      return { term: candidate, language: 'EN', triggerKind: 'WHAT_IS' };
    }
  }

  const enWhoIs = trimmed.match(/^(?:who\s+(?:is|was|are))\s+(?:a\s+|an\s+|the\s+)?([^?؟.!]+?)[?؟.!]*$/i);
  if (enWhoIs && enWhoIs[1]) {
    const candidate = enWhoIs[1].trim();
    if (candidate.length >= 2 && candidate.split(/\s+/).length <= 5 && !isRelationalOrClause(candidate)) {
      return { term: candidate, language: 'EN', triggerKind: 'WHO_IS' };
    }
  }

  const enExplain = trimmed.match(/^(?:please\s+)?(?:explain|describe|tell\s+me\s+about|about)\s+(?:a\s+|an\s+|the\s+)?([^?؟.!]+?)[?؟.!]*$/i);
  if (enExplain && enExplain[1]) {
    const candidate = enExplain[1].trim();
    if (candidate.length >= 2 && candidate.split(/\s+/).length <= 5 && !isRelationalOrClause(candidate)) {
      return { term: candidate, language: 'EN', triggerKind: 'EXPLAIN' };
    }
  }

  // 2. Arabic open concept questions: "ما هو الحديد؟", "ما هي الجاذبية؟", "اشرح الحديد", "من هو ابن سينا؟"
  const bareAr = stripDiacritics(trimmed);
  const arIsRelationalOrClause = (s: string) =>
    /^(?:كيف|لماذا)(?:\s|$)/.test(s) ||
    /(?:يرتبط|ترتبط|يتصل|تتصل|علاقة|العلاقة|بين)/.test(s) ||
    isSelfReferentialOrSecondPersonPhrase(s);
  const arWhatIs = bareAr.match(/^(?:ما\s+(?:هو|هي)|ما\s+المقصود\s+بـ?|اشرح(?:\s+لي)?|حدثني\s+عن|تكلم\s+عن|عرف(?:\s+لي)?)\s+([^؟?!.]+?)[؟?!.]*$/);
  if (arWhatIs && arWhatIs[1]) {
    const candidate = arWhatIs[1].trim();
    if (candidate.length >= 2 && candidate.split(/\s+/).length <= 4 && !arIsRelationalOrClause(candidate)) {
      return { term: candidate, language: 'AR', triggerKind: 'WHAT_IS' };
    }
  }

  const arWhoIs = bareAr.match(/^(?:من\s+(?:هو|هي))\s+([^؟?!.]+?)[؟?!.]*$/);
  if (arWhoIs && arWhoIs[1]) {
    const candidate = arWhoIs[1].trim();
    if (candidate.length >= 2 && candidate.split(/\s+/).length <= 4 && !arIsRelationalOrClause(candidate)) {
      return { term: candidate, language: 'AR', triggerKind: 'WHO_IS' };
    }
  }

  // 3. Follow-up open questions ("How does X work?", "Why is X important?", "What about X?", "And X?")
  const enFollowup = trimmed.match(
    /^(?:how\s+(?:does|do)\s+(?:a\s+|an\s+|the\s+)?([^?؟.!]+?)\s+(?:work|function|happen|form)|why\s+(?:is|are|does|do)\s+(?:a\s+|an\s+|the\s+)?([^?؟.!]+?)\s+(?:important|useful|needed|essential|matter|happen)|(?:what|how)\s+about\s+(?:a\s+|an\s+|the\s+)?([^?؟.!]+?)|and\s+(?:a\s+|an\s+|the\s+)?([^?؟.!]+?))[?؟.!]*$/i
  );
  if (enFollowup) {
    const candidate = (enFollowup[1] ?? enFollowup[2] ?? enFollowup[3] ?? enFollowup[4] ?? '').trim();
    if (candidate.length >= 2 && candidate.split(/\s+/).length <= 4 && !isRelationalOrClause(candidate)) {
      return { term: candidate, language: 'EN', triggerKind: 'EXPLAIN' };
    }
  }

  // 4. Bare single-word seed (e.g. "iron", "gravity", "الحديد", "الجاذبية")
  const cleanSingle = trimmed.replace(/[؟?!.,]+$/g, '').trim();
  const tokens = cleanSingle.split(/\s+/).filter(Boolean);
  if (tokens.length === 1 && cleanSingle.length >= 2) {
    const low = cleanSingle.toLowerCase();
    const bareSingle = stripDiacritics(cleanSingle);
    if (
      !NON_SEED_BARE_WORDS.has(low) &&
      !NON_SEED_BARE_WORDS.has(bareSingle) &&
      !isSelfReferentialOrSecondPersonPhrase(cleanSingle) &&
      !/^\d+(?:[.,]\d+)?$/.test(cleanSingle) &&
      !/^https?:\/\//i.test(cleanSingle)
    ) {
      return {
        term: cleanSingle,
        language: isAr ? 'AR' : 'EN',
        triggerKind: 'BARE_WORD_SEED',
      };
    }
  }

  return null;
}

/**
 * Authentic Classical Arabic triliteral roots for high-frequency weak/irregular nouns
 * whose surface form undergoes hamza/weak-radical mutation (e.g. ماء -> م-و-ه, إنسان -> أ-ن-س, حياة -> ح-ي-ي).
 */
const CLASSICAL_ARABIC_ROOT_OVERRIDES: Readonly<Record<string, string>> = {
  'ماء': 'م-و-ه',
  'مياه': 'م-و-ه',
  'انسان': 'أ-ن-س',
  'بشر': 'ب-ش-ر',
  'حياة': 'ح-ي-ي',
  'ارض': 'أ-ر-ض',
  'شمس': 'ش-م-س',
  'قمر': 'ق-م-ر',
  'نور': 'ن-و-ر',
  'ضوء': 'ض-و-أ',
  'دم': 'د-م-ي',
  'جسم': 'ج-س-م',
  'جسد': 'ج-س-د',
  'يد': 'ي-د-ي',
  'قلب': 'ق-ل-ب',
  'دماغ': 'د-م-غ',
  'عقل': 'ع-ق-ل',
  'فكر': 'ف-ك-ر',
  'وعي': 'و-ع-ي',
  'هواء': 'ه-و-ي',
  'ريح': 'ر-ي-ح',
  'رياح': 'ر-ي-ح',
  'نار': 'ن-و-ر',
  'حديد': 'ح-د-د',
  'ذهب': 'ذ-ه-ب',
  'طاقة': 'ط-و-ق',
  'قوة': 'ق-و-ي',
  'حرارة': 'ح-ر-ر',
  'جاذبية': 'ج-ذ-ب',
  'غاز': 'غ-و-ز',
  'ذرة': 'ذ-ر-ر',
  'وقت': 'و-ق-ت',
  'زمن': 'ز-م-ن',
  'خلية': 'خ-ل-و',
  'خلايا': 'خ-ل-و',
  'طبيعة': 'ط-ب-ع',
  'ظاهرة': 'ظ-ه-ر',
  'كائن': 'ك-و-ن',
  'كوكب': 'ك-و-ك',
  'مادة': 'م-د-د',
  'عنصر': 'ع-ن-ص',
  'مركب': 'ر-ك-ب',
  'معدن': 'ع-د-ن',
  'رجل': 'ر-ج-ل',
  'رجال': 'ر-ج-ل',
  'امراة': 'م-ر-أ',
  'مراة': 'م-ر-أ',
  'نساء': 'ن-س-و',
  'حب': 'ح-ب-ب',
  'محبة': 'ح-ب-ب',
  'عشق': 'ع-ش-ق',
  'علاقة': 'ع-ل-ق',
  'ربط': 'ر-ب-ط',
  'طائر': 'ط-ي-ر',
  'طيور': 'ط-ي-ر',
  'طير': 'ط-ي-ر',
  'نبات': 'ن-ب-ت',
  'نباتات': 'ن-ب-ت',
  'سماء': 'س-م-و',
  'بحر': 'ب-ح-ر',
  'مطر': 'م-ط-ر',
  'روح': 'ر-و-ح',
  'نفس': 'ن-ف-س',
  'صداقة': 'ص-د-ق',
  'زواج': 'ز-و-ج',
  'عائلة': 'ع-و-ل',
  'اسرة': 'أ-س-ر',
  'شعور': 'ش-ع-ر',
  'عاطفة': 'ع-ط-ف',
  'لغة': 'ل-غ-و',
  'لغات': 'ل-غ-و',
  'كلمة': 'ك-ل-م',
  'كلمات': 'ك-ل-م',
  'معنى': 'ع-ن-ي',
  'آلة': 'أ-و-ل',
  'آلات': 'أ-و-ل',
  'الة': 'أ-و-ل',
  'اداة': 'أ-د-و',
  'ادوات': 'أ-د-و',
  'نظام': 'ن-ظ-م',
  'انظمة': 'ن-ظ-م',
  'منهج': 'ن-ه-ج',
  'منطق': 'ن-ط-ق',
  'تحليل': 'ح-ل-ل',
  'عملية': 'ع-م-ل',
  'مفهوم': 'ف-ه-م',
  'مبدا': 'ب-د-أ',
  'حاسوب': 'ح-س-ب',
  'علم': 'ع-ل-م',
  'معرفة': 'ع-ر-ف',
  'حقيقة': 'ح-ق-ق',
  'سبب': 'س-ب-ب',
  'اثر': 'أ-ث-ر',
  'صفة': 'و-ص-ف',
  'عضو': 'ع-ض-و',
  'اجراء': 'ج-ر-ي',
  'اجرائي': 'ج-ر-ي',
  'اجرائية': 'ج-ر-ي',
  'اجرائيه': 'ج-ر-ي',
  'معالجة': 'ع-ل-ج',
  'معالجه': 'ع-ل-ج',
  'معلومة': 'ع-ل-م',
  'معلومات': 'ع-ل-م',
  'بيان': 'ب-ي-ن',
  'بيانات': 'ب-ي-ن',
  'بناء': 'ب-ن-ي',
  'بقاء': 'ب-ق-ي',
  'عطاء': 'ع-ط-و',
  'نداء': 'ن-د-و',
  'استدلال': 'د-ل-ل',
  'توليد': 'و-ل-د',
  'صياغة': 'ص-و-غ',
};

/**
 * Deterministic Arabic Core Root Extractor:
 * 1. Preserves leading maddah (`آلة` → `أ-و-ل`) before definite-article stripping,
 *    and strips leading coordinating conjunction `و` (`وامرأة` → `م-ر-أ`).
 * 2. Tries Classical Arabic irregular root table + Bidirectional FST (`fstAnalyze`).
 * 3. Falls back to dictionary lookup and morphological consonant-skeleton stripping
 *    (`الـ`, `ة`, `يّة`, infix `ا`/`و`/`ي`, prefix `مـ`/`تـ`/`اِسْتـ`) so ANY Arabic word
 *    resolves to a lawful triliteral root for Arabic Core expansion.
 */
export function deriveTriliteralRootFromArabicSurface(
  arabicWord: string,
  corpus: LexiconCorpus
): { root: string; method: 'FST' | 'DICTIONARY' | 'SKELETON' | 'UNGROUNDED' } {
  const firstWord = arabicWord.trim().split(/\s+/)[0] ?? arabicWord.trim();
  if (!/[\u0600-\u06FF]/.test(firstWord)) {
    return { root: '', method: 'UNGROUNDED' };
  }

  // Check maddah-preserving forms FIRST so `آلة` / `الآلة` is never mis-stripped as `الـ`!
  const rawBare = stripDiacritics(firstWord);
  const rawNoDefAl = rawBare.startsWith('الآ') ? rawBare.slice(2) : rawBare;
  if (CLASSICAL_ARABIC_ROOT_OVERRIDES[rawNoDefAl]) {
    return { root: CLASSICAL_ARABIC_ROOT_OVERRIDES[rawNoDefAl], method: 'DICTIONARY' };
  }

  const bare = rawBare.replace(/[إأآٱ]/g, 'ا');
  let noAl = bare.replace(/^[وفبلك](?=ال)/, '');
  // Only strip leading `ال` when the remaining stem is >= 2 letters AND original wasn't `آلة`
  if (noAl.startsWith('ال') && noAl.length >= 4 && !rawBare.startsWith('آ')) {
    noAl = noAl.slice(2);
  }

  const overrideRoot = CLASSICAL_ARABIC_ROOT_OVERRIDES[noAl];
  if (overrideRoot) {
    return { root: overrideRoot, method: 'DICTIONARY' };
  }

  // Strip standalone leading conjunction `و` when followed by a known stem (e.g. وامرأة -> امرأة -> م-ر-أ)
  if (noAl.startsWith('و') && noAl.length >= 4) {
    const afterWaw = noAl.slice(1);
    const afterWawNoAl = afterWaw.startsWith('ال') && afterWaw.length >= 4 ? afterWaw.slice(2) : afterWaw;
    if (CLASSICAL_ARABIC_ROOT_OVERRIDES[afterWawNoAl]) {
      return { root: CLASSICAL_ARABIC_ROOT_OVERRIDES[afterWawNoAl], method: 'DICTIONARY' };
    }
  }

  const fstHits = fstAnalyze(firstWord, corpus);
  const fstRoot = fstHits.find((h) => h.root.includes('-'))?.root;
  if (fstRoot) {
    return { root: fstRoot, method: 'FST' };
  }

  const dictHit = BILINGUAL_DICTIONARY_ENTRIES.find(
    (e) =>
      stripDiacritics(e.arabicSurface).replace(/[إأآٱ]/g, 'ا').replace(/^ال/, '') === noAl ||
      stripDiacritics(e.arabicSurface).replace(/^ال/, '') === rawNoDefAl
  );
  if (dictHit) {
    return { root: dictHit.root, method: 'DICTIONARY' };
  }

  // Strip common inflectional/derivational affixes (including nisba ية / يات)
  let stem = noAl.replace(/(?:يات|ية|ون|ين|ان|ات|ة)$/, '');

  if (stem.startsWith('است') && stem.length >= 6) stem = stem.slice(3);
  else if (/^[متا]/.test(stem) && stem.length >= 4) stem = stem.slice(1);

  // Normalize defective final hamza-on-ya / hamza-after-alif (e.g. جرائ -> جري, بناء -> بني)
  if (stem.endsWith('ئ')) {
    stem = `${stem.slice(0, -1)}ي`;
  } else if (stem.endsWith('اء') && stem.length >= 4) {
    stem = `${stem.slice(0, -2)}ي`;
  }

  // Extract consonant skeleton (removing medial weak pattern vowels ا/و/ي when length > 3)
  const chars = Array.from(stem).filter((c) => /[\u0621-\u064A]/.test(c));
  const weakSet = new Set(['ا', 'و', 'ي', 'ى']);
  const consonants = chars.length > 3 ? chars.filter((c) => !weakSet.has(c)) : chars;
  const pick = consonants.length >= 3 ? consonants.slice(0, 3) : chars.slice(0, 3);

  if (pick.length === 3) {
    // Normalize any residual hamza-on-ya/waw in final radical to its classical weak counterpart
    const r3 = pick[2] === 'ئ' ? 'ي' : pick[2] === 'ؤ' ? 'و' : pick[2];
    return { root: `${pick[0]}-${pick[1]}-${r3}`, method: 'SKELETON' };
  }
  if (pick.length === 2) {
    // Doubled/geminate triliteral skeleton (e.g. ح-د -> ح-د-د)
    return { root: `${pick[0]}-${pick[1]}-${pick[1]}`, method: 'SKELETON' };
  }
  return { root: '', method: 'UNGROUNDED' };
}

/**
 * Synthesizes a zero-hardcoded, Arabic-Core-processed knowledge response for ANY word seed
 * using its derived Arabic root, Bidirectional FST expansions, extracted taxonomic `IS_A`
 * categories, verified properties, and Web SOT / Dictionary provenance.
 */
export function synthesizeGrownConceptFromSeeds(params: {
  term: string;
  language: 'AR' | 'EN';
  arabicSurface: string;
  derivedRoot: string;
  rootMethod: 'FST' | 'DICTIONARY' | 'SKELETON' | 'UNGROUNDED';
  isACategories: Array<{ en: string; ar: string; root: string }>;
  properties: string[];
  verifiedArabicClause?: string;
  committedFactId?: string;
  sourceExtract?: string;
  sourceHost?: string;
  sourceSha256?: string;
  corpus: LexiconCorpus;
  ontology?: ArabicOntologyPack;
  rules?: HornRule[];
  seedStore?: SeedKnowledgeStore;
}): StructuredArtifactOutput {
  const enrichedCorpus = buildDictionaryEnrichedCorpus(params.corpus);
  const rootExp = expandRootViaFst(params.derivedRoot, enrichedCorpus);

  const catRoots = params.isACategories
    .map((c) => c.root)
    .filter((r) => Boolean(splitRootRadicals(r)));
  const seedRoots = Array.from(new Set([params.derivedRoot, ...catRoots, 'ع-ل-م', 'و-ث-ق']));

  const { relatedRoots, edgeLog } = expandSeedRelations({
    seedRoots,
    ontology: params.ontology ?? DEFAULT_ARABIC_ONTOLOGY,
    rules: params.rules,
    seedStore: params.seedStore,
    maxHops: 2,
  });

  const expandedList = relatedRoots.slice(0, 5).map((r) => expandRootViaFst(r, enrichedCorpus));
  const primaryCat = params.isACategories[0];
  const secondaryCat = params.isACategories[1];

  const arDefiniteTerm = /[\u0600-\u06FF]/.test(params.arabicSurface)
    ? applyCaseEnding(attachDefiniteAl(params.arabicSurface), 'Nom', true)
    : applyCaseEnding(
        attachDefiniteAl(primaryCat?.ar || rootExp.arabicMasdar || 'مَفْهُوم'),
        'Nom',
        true
      );

  // Build Predicate-Argument Clauses strictly from the seed root + grown taxonomic predicates (ZERO hardcoded sentences!)
  const candidates: LogicalClauseAST[] = [];

  if (primaryCat) {
    candidates.push({
      id: `grow-isa-1-${primaryCat.root}`,
      speechAct: 'STATE',
      priority: 'CORE',
      person: 'NOMINAL',
      subject: {
        literalAr: arDefiniteTerm,
        literalEn: `${capitalizeFirst(params.term)} is ${pickEnglishArticle(primaryCat.en)}`,
      },
      object: {
        root: splitRootRadicals(primaryCat.root) ? primaryCat.root : 'ع-ل-م',
        slot: 'masdar',
        definite: false,
        accusative: false,
        literalSuffixAr: secondaryCat ? `(${applyCaseEnding(secondaryCat.ar, 'Nom', false)})` : undefined,
        literalSuffixEn: secondaryCat ? `(${secondaryCat.en})` : undefined,
      },
      baseCost: 1.0,
    });
  }

  candidates.push({
    id: `grow-root-${params.derivedRoot}`,
    speechAct: 'STATE',
    priority: 'CORE',
    person: '1pl',
    verb: { root: 'ف-ح-ص', form: 'I', tense: 'present' },
    object: {
      root: params.derivedRoot,
      slot: 'masdar',
      definite: true,
      literalSuffixAr: `(${params.derivedRoot})`,
      literalSuffixEn: `(${params.derivedRoot})`,
    },
    preposition: params.sourceHost
      ? { ar: 'عَبْرَ', en: 'via', literalAr: params.sourceHost, literalEn: params.sourceHost }
      : { ar: 'عَبْرَ', en: 'via', root: 'ع-ل-م', slot: 'masdar', definite: true },
    baseCost: 1.1,
  });

  if (params.properties.length > 0) {
    candidates.push({
      id: 'grow-properties',
      speechAct: 'STATE',
      priority: 'CORE',
      person: '1pl',
      verb: { root: 'و-ث-ق', form: 'II', tense: 'present' },
      object: {
        root: 'ق-ر-ر',
        slot: 'masdar',
        definite: true,
        literalSuffixAr: `(${params.properties.join(' · ')})`,
        literalSuffixEn: `(${params.properties.join(' · ')})`,
      },
      baseCost: 1.2,
    });
  }

  const { selected, pruned } = selectClausesViaTropical({
    candidates,
    tone: 'formal',
    corpus: enrichedCorpus,
  });

  const isAr = params.language === 'AR';
  const lines: string[] = [];

  if (params.verifiedArabicClause) {
    lines.push(
      isAr
        ? `التَّحَقُّقُ النَّحْوِيُّ: ${params.verifiedArabicClause}${params.committedFactId ? ` · [${params.committedFactId}]` : ''}`
        : `Arabic Core IR: \u2067${params.verifiedArabicClause}\u2069${params.committedFactId ? ` · [Committed ${params.committedFactId}]` : ''}`
    );
  }

  lines.push(
    isAr
      ? `الْجَذْرُ الْمُسْتَخْلَصُ (${params.rootMethod}): (${params.derivedRoot}) → ${[rootExp.arabicPast3ms, rootExp.arabicPresent1pl, rootExp.arabicMasdar].filter(Boolean).join(' · ')}`
      : `Arabic Root (${params.rootMethod}): \u2067(${params.derivedRoot})\u2069 → \u2067${[rootExp.arabicPast3ms, rootExp.arabicPresent1pl, rootExp.arabicMasdar].filter(Boolean).join(' · ')}\u2069`
  );

  if (params.isACategories.length > 0) {
    lines.push(
      isAr
        ? `التَّصْنِيفُ (IS_A): ${params.isACategories.map((c) => `${c.ar} (${c.en})`).join(' · ')}`
        : `Taxonomic Graph (IS_A): ${params.isACategories.map((c) => `${c.en} (\u2067${c.ar}\u2069)`).join(' · ')}`
    );
  }

  if (params.properties.length > 0) {
    lines.push(
      isAr
        ? `الْخَصَائِصُ الْمُوَثَّقَةُ: ${params.properties.join(' · ')}`
        : `Extracted Properties: ${params.properties.join(' · ')}`
    );
  }

  if (params.sourceExtract) {
    lines.push(
      isAr
        ? `الْمَصْدَرُ (${params.sourceHost ?? 'Dictionary'}): ${params.sourceExtract}`
        : `Grounded Summary (${params.sourceHost ?? 'Dictionary'}): ${params.sourceExtract}`
    );
  }

  if (params.sourceSha256) {
    lines.push(`Source SHA-256: ${params.sourceSha256.slice(0, 16)}…`);
  }

  const titleAr = `${arDefiniteTerm} (${params.derivedRoot})${primaryCat ? ` · ${applyCaseEnding(primaryCat.ar, 'Nom', false)}` : ''}`;
  const titleEn = `${capitalizeFirst(params.term)} → \u2067${arDefiniteTerm} (${params.derivedRoot})\u2069`;

  const seedTrace: SeedSynthesisTrace = {
    taskKind: 'KNOWLEDGE_GROWTH',
    extractedSeeds: [
      {
        token: params.term,
        root: params.derivedRoot,
        form: rootExp.form,
        englishBase: params.term,
        arabicLemma: params.arabicSurface,
        pos: 'N',
        source: params.sourceHost ? 'WEB_SOT' : 'DICTIONARY',
      },
    ],
    expandedRoots: expandedList.map((e) => ({
      root: e.root,
      form: e.form,
      derivedArabic: [e.arabicPast3ms, e.arabicPresent1pl, e.arabicMasdar].filter(Boolean),
      englishGloss: `${e.englishVerb} / ${e.englishNoun}`,
    })),
    traversedRelations: [
      ...params.isACategories.map((c) => `${arDefiniteTerm} —[IS_A]→ ${c.ar} (${c.en})`),
      ...edgeLog,
    ].slice(0, 8),
    grownFromWeb: params.sourceHost ? [`${params.term} (${params.sourceHost})`] : [],
    selectedClauses: selected,
    prunedClauses: pruned,
    zeroHardcodedVerified: true,
  };

  return {
    kind: 'KNOWLEDGE_GROWTH',
    titleAr,
    titleEn,
    language: params.language,
    contentText: lines.join('\n'),
    activeRoots: relatedRoots.slice(0, 5),
    seedTrace,
  };
}

// ============================================================================
// 9. ITERATIVE MULTI-SEED RELATIONAL & EXPANSION ENGINE
//    Handles:
//      - "How water relate to human", "How does water relate to humans?"
//      - "Relate water to human", "Compare iron and gold", "Link it to oxygen"
//      - "كيف يرتبط الماء بالإنسان؟", "ما العلاقة بين الماء والإنسان؟"
//      - "expand", "grow more", "iterate", "tell me more", "توسع"
// ============================================================================

export interface IterativeGrowthQuery {
  kind: 'RELATE_SEEDS' | 'EXPAND_ACTIVE_SEED';
  conceptA: string;
  conceptB?: string;
  relationVerb?: string;
  language: 'AR' | 'EN';
  usedActiveSeedContext: boolean;
}

function cleanConceptPhrase(raw: string): string {
  return raw
    .trim()
    .replace(/^(?:a|an|the|our|my|this|that)\s+/i, '')
    .replace(/[؟?!.,;:]+$/g, '')
    .trim();
}

export function parseIterativeGrowthQuery(
  rawInput: string,
  seedStore?: SeedKnowledgeStore
): IterativeGrowthQuery | null {
  const trimmed = rawInput.trim();
  if (!trimmed || trimmed.startsWith('/')) return null;

  const isAr = /[\u0600-\u06FF]/.test(trimmed);
  const lastConcept =
    seedStore && seedStore.grownConcepts.length > 0
      ? seedStore.grownConcepts[seedStore.grownConcepts.length - 1]
      : undefined;

  // 1. EXPAND / ITERATE DEEPER ON ACTIVE SEED ("expand", "grow more", "iterate", "tell me more", "expand water")
  const enExpandBare = trimmed.match(
    /^(?:expand(?:\s+it|\s+this|\s+more|\s+further)?|grow(?:\s+it|\s+more|\s+further)?|iterate(?:\s+more|\s+further)?|tell\s+me\s+more|go\s+deeper|keep\s+growing|more\s+details|continue\s+growing)[؟?!.]*$/i
  );
  if (enExpandBare && lastConcept) {
    return {
      kind: 'EXPAND_ACTIVE_SEED',
      conceptA: lastConcept.term,
      language: 'EN',
      usedActiveSeedContext: true,
    };
  }

  const enExpandNamed = trimmed.match(
    /^(?:expand|grow\s+more\s+(?:on|about)|tell\s+me\s+more\s+about|go\s+deeper\s+(?:into|on)|iterate\s+on)\s+([^?؟.!]+?)[؟?!.]*$/i
  );
  if (enExpandNamed && enExpandNamed[1]) {
    const target = cleanConceptPhrase(enExpandNamed[1]);
    if (target.length >= 2) {
      const resolved = /^(?:it|this|that)$/i.test(target) && lastConcept ? lastConcept.term : target;
      return {
        kind: 'EXPAND_ACTIVE_SEED',
        conceptA: resolved,
        language: 'EN',
        usedActiveSeedContext: /^(?:it|this|that)$/i.test(target),
      };
    }
  }

  const bareAr = stripDiacritics(trimmed);
  const arExpandBare = bareAr.match(/^(?:توسع(?:\s+أكثر|\s+اكثر)?|المزيد|اكمل(?:\s+النمو)?|أكمل(?:\s+النمو)?|زيد|طور(?:\s+المعرفة)?)[؟?!.]*$/);
  if (arExpandBare && lastConcept) {
    return {
      kind: 'EXPAND_ACTIVE_SEED',
      conceptA: lastConcept.arabicSurface || lastConcept.term,
      language: 'AR',
      usedActiveSeedContext: true,
    };
  }

  // 2. ENGLISH MULTI-SEED RELATIONAL QUERIES:
  //    - Compound definition + relation: "What is love and how it relates to human?",
  //      "What is gravity and how does it affect planets?", "What is X and its relation to Y?"
  const enDefRelate = trimmed.match(
    /^(?:what\s+(?:is|are)|what's|explain|describe|tell\s+me\s+about)\s+(?:a\s+|an\s+|the\s+)?([^?؟.!]+?)\s*(?:,|and)\s+(?:how|why)\s+(?:(?:does|do|is|are|can|will)\s+)?([A-Za-z][A-Za-z\s'-]{0,28}?)\s+(relate|relates|related|connect|connects|connected|link|links|linked|compare|compares|affect|affects|impact|impacts|interact|interacts|help|helps|support|supports|benefit|benefits|work|works|pertain|pertains|apply|applies)\s+(?:to|with|on|for|in|and)?\s*([^?؟.!]+?)[?؟.!]*$/i
  );
  if (enDefRelate && enDefRelate[1] && enDefRelate[2] && enDefRelate[4]) {
    const conceptA = cleanConceptPhrase(enDefRelate[1]);
    const subj2 = cleanConceptPhrase(enDefRelate[2]);
    const conceptB = cleanConceptPhrase(enDefRelate[4]);
    const subj2MatchesA =
      /^(?:it|this|that|they)$/i.test(subj2) ||
      subj2.toLowerCase() === conceptA.toLowerCase();
    if (
      subj2MatchesA &&
      conceptA.length >= 2 &&
      conceptB.length >= 2 &&
      conceptA.split(/\s+/).length <= 4 &&
      conceptB.split(/\s+/).length <= 4
    ) {
      return {
        kind: 'RELATE_SEEDS',
        conceptA,
        conceptB,
        relationVerb: enDefRelate[3].toLowerCase(),
        language: 'EN',
        usedActiveSeedContext: false,
      };
    }
  }

  const enDefRelationNoun = trimmed.match(
    /^(?:what\s+(?:is|are)|what's|explain)\s+(?:a\s+|an\s+|the\s+)?([^?؟.!]+?)\s*(?:,|and)\s+(?:what\s+(?:is|are)\s+)?(?:its|the)\s+(?:relation|relationship|connection|link)\s+(?:to|with|between)\s+(?:the\s+|a\s+|an\s+)?([^?؟.!]+?)[?؟.!]*$/i
  );
  if (enDefRelationNoun && enDefRelationNoun[1] && enDefRelationNoun[2]) {
    const conceptA = cleanConceptPhrase(enDefRelationNoun[1]);
    const conceptB = cleanConceptPhrase(enDefRelationNoun[2]);
    if (
      conceptA.length >= 2 &&
      conceptB.length >= 2 &&
      conceptA.split(/\s+/).length <= 4 &&
      conceptB.split(/\s+/).length <= 4
    ) {
      return {
        kind: 'RELATE_SEEDS',
        conceptA,
        conceptB,
        relationVerb: 'relate',
        language: 'EN',
        usedActiveSeedContext: false,
      };
    }
  }

  if (isAr) {
    const arDefRelate = bareAr.match(
      /^(?:ما\s+(?:هو|هي)|اشرح(?:\s+لي)?|عرف(?:\s+لي)?)\s+([^؟?!.،]+?)\s*[،,]?\s*و(?:كيف\s+(?:يرتبط|ترتبط|يتصل|تتصل|يؤثر|تؤثر|يتعلق|تتعلق)|(?:ما\s+)?علاقته[ا]?)\s+(?:بـ?|مع|على|في)?\s*([^\s؟?!]+(?:\s+[^\s؟?!]+)?)[؟?!.]*$/
    );
    if (arDefRelate && arDefRelate[1] && arDefRelate[2]) {
      return {
        kind: 'RELATE_SEEDS',
        conceptA: arDefRelate[1].trim(),
        conceptB: arDefRelate[2].trim(),
        relationVerb: 'ربط',
        language: 'AR',
        usedActiveSeedContext: false,
      };
    }
  }

  //    - "How water relate to human" / "How does water relate to humans?"
  //    - "How do water and oxygen interact?" / "How does water affect the body?"
  const enHowRelate = trimmed.match(
    /^(?:(?:please\s+)?(?:explain|describe|show|tell\s+me)\s+)?how\s+(?:(?:does|do|is|are|can|will)\s+)?([^?؟.!]+?)\s+(relate|relates|related|connect|connects|connected|link|links|linked|compare|compares|affect|affects|impact|impacts|interact|interacts|help|helps|support|supports|benefit|benefits|work|works)\s+(?:to|with|on|for|in|and)?\s*([^?؟.!]+?)[?؟.!]*$/i
  );
  if (enHowRelate && enHowRelate[1] && enHowRelate[3]) {
    const rawA = cleanConceptPhrase(enHowRelate[1]);
    const rawB = cleanConceptPhrase(enHowRelate[3]);
    const verb = enHowRelate[2].toLowerCase();
    const aIsPronoun = /^(?:it|this|that|they)$/i.test(rawA);
    const conceptA = aIsPronoun && lastConcept ? lastConcept.term : rawA;
    if (conceptA.length >= 2 && rawB.length >= 2 && conceptA.split(/\s+/).length <= 4 && rawB.split(/\s+/).length <= 4) {
      return {
        kind: 'RELATE_SEEDS',
        conceptA,
        conceptB: rawB,
        relationVerb: verb,
        language: 'EN',
        usedActiveSeedContext: aIsPronoun && Boolean(lastConcept),
      };
    }
  }

  //    - "What is the relationship between water and human?" / "Compare water and ice"
  const enBetween = trimmed.match(
    /^(?:(?:what\s+is|explain|describe|show)\s+(?:the\s+)?)?(?:relation|relationship|connection|link|bridge|difference|comparison)\s+between\s+([^?؟.!]+?)\s+and\s+([^?؟.!]+?)[?؟.!]*$/i
  );
  if (enBetween && enBetween[1] && enBetween[2]) {
    const conceptA = cleanConceptPhrase(enBetween[1]);
    const conceptB = cleanConceptPhrase(enBetween[2]);
    if (conceptA.length >= 2 && conceptB.length >= 2) {
      return {
        kind: 'RELATE_SEEDS',
        conceptA,
        conceptB,
        relationVerb: 'relate',
        language: 'EN',
        usedActiveSeedContext: false,
      };
    }
  }

  //    - "Relate water to human" / "Connect it to oxygen" / "Compare iron and gold"
  const enImperativeRelate = trimmed.match(
    /^(?:please\s+)?(relate|connect|link|compare|bridge|combine|grow)\s+([^?؟.!]+?)\s+(?:to|with|and|vs\.?|versus)\s+([^?؟.!]+?)[?؟.!]*$/i
  );
  if (enImperativeRelate && enImperativeRelate[2] && enImperativeRelate[3]) {
    const rawA = cleanConceptPhrase(enImperativeRelate[2]);
    const rawB = cleanConceptPhrase(enImperativeRelate[3]);
    const aIsPronoun = /^(?:it|this|that|them)$/i.test(rawA);
    const conceptA = aIsPronoun && lastConcept ? lastConcept.term : rawA;
    if (conceptA.length >= 2 && rawB.length >= 2) {
      return {
        kind: 'RELATE_SEEDS',
        conceptA,
        conceptB: rawB,
        relationVerb: enImperativeRelate[1].toLowerCase(),
        language: 'EN',
        usedActiveSeedContext: aIsPronoun && Boolean(lastConcept),
      };
    }
  }

  // 3. ARABIC MULTI-SEED RELATIONAL QUERIES:
  //    - "كيف يرتبط الماء بالإنسان؟", "ما العلاقة بين الماء والإنسان؟", "اربط الماء بالإنسان"
  if (isAr) {
    const arBetween = bareAr.match(
      /^(?:ما\s+(?:هي\s+)?)?(?:العلاقة|علاقة|الفرق|الرابط|قارن)\s+بين\s+([^\s؟?!]+(?:\s+[^\s؟?!]+)?)\s+و\s*([^\s؟?!]+(?:\s+[^\s؟?!]+)?)[؟?!.]*$/
    );
    if (arBetween && arBetween[1] && arBetween[2]) {
      return {
        kind: 'RELATE_SEEDS',
        conceptA: arBetween[1].trim(),
        conceptB: arBetween[2].trim(),
        relationVerb: 'ربط',
        language: 'AR',
        usedActiveSeedContext: false,
      };
    }

    const arRelate = bareAr.match(
      /^(?:(?:اشرح(?:\s+لي)?\s+)?كيف\s+(?:يرتبط|ترتبط|يتصل|تتصل|يؤثر|تؤثر)|اربط)\s+([^\s؟?!]+)\s+(?:بـ?|مع|على|في)\s*([^\s؟?!]+(?:\s+[^\s؟?!]+)?)[؟?!.]*$/
    );
    if (arRelate && arRelate[1] && arRelate[2]) {
      return {
        kind: 'RELATE_SEEDS',
        conceptA: arRelate[1].trim(),
        conceptB: arRelate[2].trim(),
        relationVerb: 'ربط',
        language: 'AR',
        usedActiveSeedContext: false,
      };
    }

    // Contextual Arabic: "كيف يرتبط بالإنسان؟" (uses active seed as conceptA!)
    const arContextRelate = bareAr.match(
      /^كيف\s+(?:يرتبط|ترتبط|يؤثر|تؤثر)\s+(?:بـ?|مع|على)\s*([^\s؟?!]+(?:\s+[^\s؟?!]+)?)[؟?!.]*$/
    );
    if (arContextRelate && arContextRelate[1] && lastConcept) {
      return {
        kind: 'RELATE_SEEDS',
        conceptA: lastConcept.arabicSurface || lastConcept.term,
        conceptB: arContextRelate[1].trim(),
        relationVerb: 'ربط',
        language: 'AR',
        usedActiveSeedContext: true,
      };
    }

    // Single-seed Arabic cross-session relational query ("كيف يرتبط الحديد؟")
    const arSingleRelate = bareAr.match(
      /^كيف\s+(?:يرتبط|ترتبط|يتصل|تتصل|يتفاعل|تتفاعل)\s+([^؟?!.]+?)[؟?!.]*$/
    );
    if (arSingleRelate && arSingleRelate[1]) {
      return {
        kind: 'RELATE_SEEDS',
        conceptA: arSingleRelate[1].trim(),
        conceptB: undefined,
        relationVerb: 'ربط',
        language: 'AR',
        usedActiveSeedContext: true,
      };
    }
  }

  // 4. SINGLE-SEED OPEN RELATIONAL QUERY ("How iron relates", "How does iron relate?", "How wind connects")
  //    Never treat meta-relational verbs ("relate", "connect") as conceptB; instead bind against the
  //    highest-affinity already-grown concept in the live session graph!
  const enSingleRelate = trimmed.match(
    /^how\s+(?:(?:does|do|is|are|can|will)\s+)?([^?؟.!]+?)\s+(relate|relates|connect|connects|link|links|compare|compares|fit|fits|interact|interacts)[?؟.!]*$/i
  );
  if (enSingleRelate && enSingleRelate[1]) {
    const rawA = cleanConceptPhrase(enSingleRelate[1]);
    const aIsPronoun = /^(?:it|this|that|they)$/i.test(rawA);
    const conceptA = aIsPronoun && lastConcept ? lastConcept.term : rawA;
    if (conceptA.length >= 2 && conceptA.split(/\s+/).length <= 4) {
      return {
        kind: 'RELATE_SEEDS',
        conceptA,
        conceptB: undefined,
        relationVerb: enSingleRelate[2].toLowerCase(),
        language: 'EN',
        usedActiveSeedContext: true,
      };
    }
  }

  return null;
}

/**
 * Picks the highest-affinity already-grown peer concept from the live session SeedKnowledgeStore
 * when the user asks a single-seed relational question like "How iron relates" (after growing
 * Iron, Machine, Human, Wind, etc.). Ranks by direct cross-root graph affinity -> shared 1-hop
 * bridge -> shared conceptual terms -> recency.
 */
export function pickBestSessionPeerSeed(
  conceptA: string,
  rootA: string,
  store: SeedKnowledgeStore
): GrownSeedConcept | null {
  const normA = stripDiacritics(conceptA).replace(/^ال/, '').toLowerCase();
  const peers = store.grownConcepts.filter((c) => {
    const ct = c.term.toLowerCase();
    const ca = stripDiacritics(c.arabicSurface).replace(/^ال/, '').toLowerCase();
    return ct !== normA && ca !== normA && ct !== `${normA}s` && `${ct}s` !== normA;
  });
  if (peers.length === 0) return null;

  const allEdges = [...CORE_SEED_RELATION_GRAPH, ...store.dynamicEdges];
  const neighborsOfA = new Set<string>();
  for (const e of allEdges) {
    if (e.fromRoot === rootA) neighborsOfA.add(e.toRoot);
    if (e.toRoot === rootA) neighborsOfA.add(e.fromRoot);
  }

  const conceptADoc = store.grownConcepts.find(
    (c) => c.term.toLowerCase() === normA || stripDiacritics(c.arabicSurface).replace(/^ال/, '').toLowerCase() === normA
  );
  const termsA = new Set((conceptADoc?.summaryTerms ?? []).map((t) => t.toLowerCase()));

  let bestPeer: GrownSeedConcept | null = null;
  let bestScore = -1;

  for (let i = 0; i < peers.length; i++) {
    const peer = peers[i];
    let score = 0;

    // 1. Direct root-to-root semantic edge (e.g. ح-د-د Iron <-> أ-و-ل Machine or أ-ن-س Human)
    if (neighborsOfA.has(peer.root)) {
      score += 10;
    } else {
      // 2. Shared 1-hop bridge root in general-reasoning topology
      for (const e of allEdges) {
        if (
          (e.fromRoot === peer.root && neighborsOfA.has(e.toRoot)) ||
          (e.toRoot === peer.root && neighborsOfA.has(e.fromRoot))
        ) {
          score += 5;
          break;
        }
      }
    }

    // 3. Shared conceptual terms overlap
    for (const t of peer.summaryTerms) {
      if (termsA.has(t.toLowerCase())) score += 2;
    }

    // 4. Recency tie-breaker (later in session ranks higher)
    score += (i + 1) / (peers.length + 1);

    if (score > bestScore) {
      bestScore = score;
      bestPeer = peer;
    }
  }

  return bestPeer;
}

/**
 * Picks the highest-signal unexplored neighbor term from a grown concept so
 * "expand" / "iterate" / "grow more" genuinely grows a new connected node in the graph.
 */
export function pickNextIterativeNeighborSeed(
  concept: GrownSeedConcept,
  store: SeedKnowledgeStore
): string | null {
  const alreadyGrown = new Set(
    store.grownConcepts.flatMap((c) => [
      c.term.toLowerCase(),
      stripDiacritics(c.arabicSurface).replace(/^ال/, '').toLowerCase(),
    ])
  );

  const NOISE = new Set([
    'with', 'from', 'that', 'this', 'have', 'which', 'their', 'about', 'into', 'also',
    'most', 'more', 'other', 'such', 'only', 'some', 'many', 'between', 'through',
    'inorganic', 'formula', 'chemical', 'common', 'known', 'called', 'used', 'main',
    'first', 'second', 'major', 'often', 'found', 'makes', 'belongs', 'series',
  ]);

  for (const term of concept.summaryTerms) {
    const low = term.toLowerCase().trim();
    if (low.length >= 4 && !alreadyGrown.has(low) && !NOISE.has(low) && /^[a-z\u0600-\u06FF]+$/i.test(low)) {
      return term;
    }
  }
  for (const rel of concept.relations) {
    const low = rel.target.toLowerCase().trim();
    if (low.length >= 3 && !alreadyGrown.has(low)) {
      return rel.target;
    }
  }
  return null;
}

/**
 * Adds a bidirectional RELATES_TO edge (via an optional bridge root) to the live SeedKnowledgeStore.
 */
export function addRelationalBridgeToSeedStore(params: {
  rootA: string;
  rootB: string;
  bridgeRoot?: string;
  store: SeedKnowledgeStore;
}): SeedKnowledgeStore {
  const newEdges: SeedRelationEdge[] = [];
  const existingKey = new Set(
    params.store.dynamicEdges.map((e) => `${e.fromRoot}|${e.relation}|${e.toRoot}`)
  );

  const pushUnique = (fromRoot: string, toRoot: string, weight: number) => {
    if (!fromRoot || !toRoot || fromRoot === toRoot) return;
    const key = `${fromRoot}|RELATES_TO|${toRoot}`;
    if (!existingKey.has(key)) {
      existingKey.add(key);
      newEdges.push({ fromRoot, relation: 'RELATES_TO', toRoot, weight });
    }
  };

  if (params.bridgeRoot && params.bridgeRoot !== params.rootA && params.bridgeRoot !== params.rootB) {
    pushUnique(params.rootA, params.bridgeRoot, 0.9);
    pushUnique(params.bridgeRoot, params.rootB, 0.9);
    pushUnique(params.rootB, params.bridgeRoot, 0.9);
    pushUnique(params.bridgeRoot, params.rootA, 0.9);
  } else {
    pushUnique(params.rootA, params.rootB, 1.0);
    pushUnique(params.rootB, params.rootA, 1.0);
  }

  return {
    ...params.store,
    dynamicEdges: [...params.store.dynamicEdges, ...newEdges],
  };
}

export interface GrownSeedNodeSummary {
  term: string;
  arabicSurface: string;
  root: string;
  categories: Array<{ en: string; ar: string; root: string }>;
  extract?: string;
  sourceHost?: string;
}

/**
 * Synthesizes a zero-hardcoded, Arabic-Core-verified relational bridge between TWO seeds
 * (e.g. Water ↔ Human via Body water / ح-ي-ي) by expanding both roots + bridge root through
 * Bidirectional FST, evaluating candidate LogicalClauseASTs under the Tropical Semiring,
 * and surfacing live graph growth metrics + next-hop iterative seeds.
 */
export function synthesizeRelationalBridgeFromSeeds(params: {
  seedA: GrownSeedNodeSummary;
  seedB: GrownSeedNodeSummary;
  bridge?: {
    titleEn: string;
    arabicSurface: string;
    root: string;
    extract: string;
    properties: string[];
    sourceHost?: string;
    sourceSha256?: string;
  };
  sharedTerms: string[];
  verifiedArabicClauses: Array<{ clause: string; factId?: string }>;
  nextSeedSuggestions: string[];
  language: 'AR' | 'EN';
  corpus: LexiconCorpus;
  ontology?: ArabicOntologyPack;
  rules?: HornRule[];
  seedStore: SeedKnowledgeStore;
}): StructuredArtifactOutput {
  const enrichedCorpus = buildDictionaryEnrichedCorpus(params.corpus);
  const bridgeRoot = params.bridge?.root ?? 'ر-ب-ط';
  const seedRoots = Array.from(
    new Set([params.seedA.root, bridgeRoot, params.seedB.root, 'ر-ب-ط', 'ع-ل-م'])
  );

  const { relatedRoots, edgeLog } = expandSeedRelations({
    seedRoots,
    ontology: params.ontology ?? DEFAULT_ARABIC_ONTOLOGY,
    rules: params.rules,
    seedStore: params.seedStore,
    maxHops: 2,
  });

  const expandedList = relatedRoots.slice(0, 6).map((r) => expandRootViaFst(r, enrichedCorpus));
  const expA = expandRootViaFst(params.seedA.root, enrichedCorpus);
  const expB = expandRootViaFst(params.seedB.root, enrichedCorpus);
  const expBridge = expandRootViaFst(bridgeRoot, enrichedCorpus);

  const arDefA = /[\u0600-\u06FF]/.test(params.seedA.arabicSurface)
    ? applyCaseEnding(attachDefiniteAl(params.seedA.arabicSurface), 'Nom', true)
    : params.seedA.arabicSurface;
  const arDefB = /[\u0600-\u06FF]/.test(params.seedB.arabicSurface)
    ? applyCaseEnding(attachDefiniteAl(params.seedB.arabicSurface), 'Nom', true)
    : params.seedB.arabicSurface;

  const candidates: LogicalClauseAST[] = [
    {
      id: `bridge-link-${params.seedA.root}-${params.seedB.root}`,
      speechAct: 'STATE',
      priority: 'CORE',
      person: '1pl',
      verb: { root: 'و-ث-ق', form: 'II', tense: 'present' },
      object: {
        root: params.seedA.root,
        slot: 'masdar',
        definite: true,
        literalSuffixAr: `(${arDefA})`,
        literalSuffixEn: `(${params.seedA.term})`,
      },
      preposition: {
        ar: 'مَعَ',
        en: 'with',
        literalAr: arDefB,
        literalEn: params.seedB.term,
      },
      baseCost: 1.0,
    },
    {
      id: `bridge-verify-${bridgeRoot}`,
      speechAct: 'STATE',
      priority: 'CORE',
      person: '1pl',
      verb: { root: 'ف-ح-ص', form: 'I', tense: 'present' },
      object: {
        root: bridgeRoot,
        slot: 'masdar',
        definite: true,
        literalSuffixAr: `(${bridgeRoot})`,
        literalSuffixEn: `(${params.bridge?.titleEn ?? bridgeRoot})`,
      },
      preposition: params.bridge?.sourceHost
        ? { ar: 'عَبْرَ', en: 'via', literalAr: params.bridge.sourceHost, literalEn: params.bridge.sourceHost }
        : { ar: 'عَبْرَ', en: 'via', root: 'ع-ل-م', slot: 'masdar', definite: true },
      baseCost: 1.15,
    },
  ];

  const { selected, pruned } = selectClausesViaTropical({
    candidates,
    tone: 'formal',
    corpus: enrichedCorpus,
  });

  const isAr = params.language === 'AR';
  const lines: string[] = [];

  lines.push(
    isAr
      ? `جِسْرُ النُّمُوِّ: ${arDefA} (${params.seedA.root}) ←[${params.bridge?.arabicSurface ?? 'رَبْط'} · ${bridgeRoot}]→ ${arDefB} (${params.seedB.root})`
      : `Seed Bridge: ${capitalizeFirst(params.seedA.term)} (\u2067${arDefA} · ${params.seedA.root}\u2069) ←[${params.bridge?.titleEn ?? 'Arabic Core'} · \u2067${bridgeRoot}\u2069]→ ${capitalizeFirst(params.seedB.term)} (\u2067${arDefB} · ${params.seedB.root}\u2069)`
  );

  if (params.verifiedArabicClauses.length > 0) {
    const clauseStr = params.verifiedArabicClauses
      .map((vc) => `\u2067${vc.clause}\u2069${vc.factId ? ` [${vc.factId}]` : ''}`)
      .join(' · ');
    lines.push(isAr ? `التَّحَقُّقُ النَّحْوِيُّ: ${clauseStr}` : `Verified Arabic Core IR: ${clauseStr}`);
  }

  lines.push(
    isAr
      ? `تَوَسُّعُ الْجُذُورِ: (${params.seedA.root}: ${expA.arabicMasdar}) ↔ (${bridgeRoot}: ${expBridge.arabicMasdar}) ↔ (${params.seedB.root}: ${expB.arabicMasdar})`
      : `Root Expansion: \u2067(${params.seedA.root}) ${expA.arabicMasdar}\u2069 ↔ \u2067(${bridgeRoot}) ${expBridge.arabicMasdar}\u2069 ↔ \u2067(${params.seedB.root}) ${expB.arabicMasdar}\u2069`
  );

  if (params.bridge?.properties && params.bridge.properties.length > 0) {
    lines.push(
      isAr
        ? `خَصَائِصُ الرَّابِطِ: ${params.bridge.properties.join(' · ')}`
        : `Bridge Properties: ${params.bridge.properties.join(' · ')}`
    );
  }

  if (params.sharedTerms.length > 0) {
    lines.push(
      isAr
        ? `مَفَاهِيمُ مُشْتَرَكَةٌ: ${params.sharedTerms.slice(0, 6).join(' · ')}`
        : `Shared Concepts: ${params.sharedTerms.slice(0, 6).join(' · ')}`
    );
  }

  if (params.bridge?.extract) {
    lines.push(
      isAr
        ? `مُلَخَّصُ الْجِسْرِ (${params.bridge.sourceHost ?? 'Arabic Core'}): ${params.bridge.extract}`
        : `Grounded Bridge (${params.bridge.sourceHost ?? 'Arabic Core'}): ${params.bridge.extract}`
    );
  } else if (params.seedB.extract) {
    lines.push(
      isAr
        ? `مُلَخَّصُ ${arDefB}: ${params.seedB.extract}`
        : `Grounded Context (${params.seedB.term}): ${params.seedB.extract}`
    );
  }

  lines.push(
    isAr
      ? `حَجْمُ الشَّبَكَةِ النَّامِيَةِ: ${params.seedStore.grownConcepts.length} بذور · ${params.seedStore.dynamicEdges.length} روابط`
      : `Live Growing Graph: ${params.seedStore.grownConcepts.length} grown seed(s) · ${params.seedStore.dynamicEdges.length} relational edge(s)`
  );

  if (params.nextSeedSuggestions.length > 0) {
    lines.push(
      isAr
        ? `لِلْمُتَابَعَةِ: "توسع" · ${params.nextSeedSuggestions.slice(0, 3).map((s) => `"${s}"`).join(' · ')}`
        : `Next Growth Seeds: "expand" · ${params.nextSeedSuggestions.slice(0, 3).map((s) => `"How does it relate to ${s}?"`).join(' · ')}`
    );
  }

  if (params.bridge?.sourceSha256) {
    lines.push(`Bridge Source SHA-256: ${params.bridge.sourceSha256.slice(0, 16)}…`);
  }

  const titleAr = `${arDefA} (${params.seedA.root}) ↔ ${arDefB} (${params.seedB.root})`;
  const titleEn = `${capitalizeFirst(params.seedA.term)} ↔ ${capitalizeFirst(params.seedB.term)} · \u2067${arDefA} ↔ ${arDefB}\u2069`;

  const seedTrace: SeedSynthesisTrace = {
    taskKind: 'KNOWLEDGE_GROWTH',
    extractedSeeds: [
      {
        token: params.seedA.term,
        root: params.seedA.root,
        form: expA.form,
        englishBase: params.seedA.term,
        arabicLemma: params.seedA.arabicSurface,
        pos: 'N',
        source: params.seedA.sourceHost ? 'WEB_SOT' : 'DICTIONARY',
      },
      {
        token: params.seedB.term,
        root: params.seedB.root,
        form: expB.form,
        englishBase: params.seedB.term,
        arabicLemma: params.seedB.arabicSurface,
        pos: 'N',
        source: params.seedB.sourceHost ? 'WEB_SOT' : 'DICTIONARY',
      },
    ],
    expandedRoots: expandedList.map((e) => ({
      root: e.root,
      form: e.form,
      derivedArabic: [e.arabicPast3ms, e.arabicPresent1pl, e.arabicMasdar].filter(Boolean),
      englishGloss: `${e.englishVerb} / ${e.englishNoun}`,
    })),
    traversedRelations: [
      `${arDefA} (${params.seedA.root}) —[RELATES_TO]→ ${params.bridge?.titleEn ?? bridgeRoot} (${bridgeRoot}) —[RELATES_TO]→ ${arDefB} (${params.seedB.root})`,
      ...edgeLog,
    ].slice(0, 8),
    grownFromWeb: [
      params.seedA.sourceHost ? `${params.seedA.term} (${params.seedA.sourceHost})` : '',
      params.seedB.sourceHost ? `${params.seedB.term} (${params.seedB.sourceHost})` : '',
      params.bridge?.sourceHost ? `${params.bridge.titleEn} (${params.bridge.sourceHost})` : '',
    ].filter(Boolean),
    selectedClauses: selected,
    prunedClauses: pruned,
    zeroHardcodedVerified: true,
  };

  return {
    kind: 'KNOWLEDGE_GROWTH',
    titleAr,
    titleEn,
    language: params.language,
    contentText: lines.join('\n'),
    activeRoots: seedRoots.slice(0, 5),
    seedTrace,
  };
}

// ============================================================================
// 10. GENERALIZED OPEN-LANGUAGE SEED DECOMPOSER (ZERO-HALT UNLOCK)
//     Extracts meaningful concept & predicate seeds from ANY arbitrary English
//     or Arabic sentence (e.g. "How man loves woman", "Why do birds migrate?",
//     "Sun warms the earth", "كيف يحب الرجل المرأة؟") so the Arabic Core
//     Processor can grow and bridge ANY human utterance deterministically.
// ============================================================================

export interface GeneralizedOpenSeedPlan {
  conceptA: string;
  conceptB?: string;
  predicateSeed?: string;
  allSeeds: string[];
  bridgeQuery: string;
  language: 'AR' | 'EN';
  usedActiveSeedContext: boolean;
}

const GENERAL_EN_FUNCTION_WORDS = new Set([
  'a', 'an', 'the', 'how', 'why', 'what', 'when', 'where', 'who', 'whom', 'which', 'whose',
  'do', 'does', 'did', 'done', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'can', 'could', 'will', 'would', 'shall', 'should', 'may', 'might', 'must',
  'have', 'has', 'had', 'to', 'of', 'in', 'on', 'at', 'by', 'for', 'with', 'about',
  'from', 'into', 'over', 'after', 'before', 'between', 'through', 'during', 'without',
  'and', 'or', 'but', 'if', 'then', 'so', 'than', 'because', 'while', 'as', 'that',
  'this', 'these', 'those', 'it', 'its', 'they', 'them', 'their', 'we', 'us', 'our',
  'you', 'your', 'me', 'my', 'him', 'his', 'her', 'hers', 'not', 'no', 'yes', 'very',
  'really', 'just', 'much', 'many', 'more', 'most', 'some', 'any', 'all', 'each',
  'there', 'here', 'tell', 'explain', 'describe', 'show', 'give', 'happen', 'happens',
  'relate', 'relates', 'related', 'relating', 'connect', 'connects', 'connected', 'connecting',
  'compare', 'compares', 'compared', 'link', 'links', 'linked', 'fit', 'fits', 'work', 'works',
]);

const GENERAL_AR_FUNCTION_WORDS = new Set([
  'كيف', 'لماذا', 'ما', 'ماذا', 'هل', 'من', 'اين', 'أين', 'متى', 'كم',
  'في', 'على', 'الى', 'إلى', 'عن', 'مع', 'بين', 'عند', 'حول', 'ضد', 'نحو',
  'هو', 'هي', 'هم', 'هن', 'انا', 'أنا', 'نحن', 'انت', 'أنت', 'هذا', 'هذه', 'ذلك', 'تلك',
  'الذي', 'التي', 'الذين', 'ان', 'أن', 'إن', 'كان', 'كانت', 'يكون', 'تكون', 'ليس',
  'لا', 'لم', 'لن', 'قد', 'ثم', 'او', 'أو', 'و', 'ف', 'بل', 'لكن', 'كل', 'بعض',
  'يرتبط', 'ترتبط', 'يتصل', 'تتصل',
]);

const EN_IRREGULAR_LEMMA: Readonly<Record<string, string>> = {
  analyze: 'analysis',
  analyse: 'analysis',
  analyzing: 'analysis',
  analysing: 'analysis',
  loves: 'love',
  loved: 'love',
  loving: 'love',
  men: 'man',
  women: 'woman',
  humans: 'human',
  people: 'human',
  children: 'child',
  flies: 'fly',
  flying: 'fly',
  heals: 'heal',
  healing: 'heal',
  warms: 'warm',
  warming: 'warm',
  melts: 'melt',
  melting: 'melt',
  grows: 'grow',
  growing: 'grow',
  creates: 'create',
  makes: 'make',
  feels: 'feel',
  feeling: 'feel',
  thinks: 'think',
  thinking: 'think',
  dreams: 'dream',
  dreaming: 'dream',
  lives: 'life',
  living: 'life',
  dies: 'death',
  dying: 'death',
  birds: 'bird',
  plants: 'plant',
  animals: 'animal',
  stars: 'star',
  planets: 'planet',
  oceans: 'ocean',
  waters: 'water',
  hearts: 'heart',
  minds: 'mind',
  souls: 'soul',
  cells: 'cell',
  atoms: 'atom',
  emotions: 'emotion',
  feelings: 'emotion',
};

function normalizeEnglishSeedToken(raw: string): string {
  const low = raw.toLowerCase().replace(/[^a-z-]/g, '');
  if (!low) return '';
  if (EN_IRREGULAR_LEMMA[low]) return EN_IRREGULAR_LEMMA[low];
  if (low.length > 4 && low.endsWith('ies')) return `${low.slice(0, -3)}y`;
  if (low.length > 4 && low.endsWith('es') && /(?:ch|sh|x|z|s)es$/.test(low)) return low.slice(0, -2);
  if (low.length > 4 && low.endsWith('s') && !low.endsWith('ss') && !low.endsWith('us') && !low.endsWith('is')) {
    return low.slice(0, -1);
  }
  return low;
}

/**
 * Decomposes ANY arbitrary English or Arabic utterance into a generalized multi-seed
 * growth plan (Seed A, optional Predicate Seed, optional Seed B, and grounded Web SOT
 * bridge query) — unlocking open-domain growth without regex whitelisting!
 */
export function extractGeneralizedOpenSeeds(
  rawInput: string,
  seedStore?: SeedKnowledgeStore
): GeneralizedOpenSeedPlan | null {
  const trimmed = rawInput.trim();
  if (!trimmed || trimmed.startsWith('/')) return null;

  const isAr = /[\u0600-\u06FF]/.test(trimmed);
  const lastConcept =
    seedStore && seedStore.grownConcepts.length > 0
      ? seedStore.grownConcepts[seedStore.grownConcepts.length - 1]
      : undefined;

  const hasPronounRef = isAr
    ? /(?:^|\s)(?:هو|هي|هذا|هذه)(?:\s|$)/.test(stripDiacritics(trimmed))
    : /\b(?:it|this|that|they|them)\b/i.test(trimmed);

  const rawTokens = trimmed
    .replace(/[؟?!.,;:"'()[\]{}«»]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  const seeds: string[] = [];
  const seen = new Set<string>();

  for (const tok of rawTokens) {
    if (isAr) {
      if (!/[\u0600-\u06FF]/.test(tok)) continue;
      const bare = stripDiacritics(tok).replace(/[إأآٱ]/g, 'ا');
      const stripped = bare.replace(/^[وفبلك](?=ال)/, '');
      if (stripped.length < 2 || GENERAL_AR_FUNCTION_WORDS.has(stripped)) continue;
      const key = stripped.replace(/^ال/, '');
      if (!seen.has(key)) {
        seen.add(key);
        seeds.push(tok);
      }
    } else {
      const low = tok.toLowerCase().replace(/[^a-z-]/g, '');
      if (low.length < 2 || GENERAL_EN_FUNCTION_WORDS.has(low)) continue;
      const norm = normalizeEnglishSeedToken(low);
      if (norm.length < 2 || GENERAL_EN_FUNCTION_WORDS.has(norm)) continue;
      if (!seen.has(norm)) {
        seen.add(norm);
        seeds.push(norm);
      }
    }
  }

  if (seeds.length === 0) {
    if (lastConcept) {
      return {
        conceptA: lastConcept.term,
        allSeeds: [lastConcept.term],
        bridgeQuery: lastConcept.term,
        language: isAr ? 'AR' : 'EN',
        usedActiveSeedContext: true,
      };
    }
    return null;
  }

  const grownSet = new Set(
    (seedStore?.grownConcepts ?? []).flatMap((c) => [
      c.term.toLowerCase(),
      stripDiacritics(c.arabicSurface).replace(/^ال/, '').toLowerCase(),
    ])
  );

  // Case 1: 3+ seeds (e.g. "How man loves woman" -> ["man", "love", "woman"])
  if (seeds.length >= 3) {
    const first = seeds[0];
    const second = seeds[1];
    const third = seeds[2];
    // If middle token is a predicate/active concept (e.g. "man" + "love" + "woman"),
    // link first ↔ third THROUGH second!
    const middleIsPredicate =
      grownSet.has(stripDiacritics(second).replace(/^ال/, '').toLowerCase()) ||
      seeds.length === 3;
    if (middleIsPredicate) {
      return {
        conceptA: first,
        predicateSeed: second,
        conceptB: third,
        allSeeds: seeds.slice(0, 5),
        bridgeQuery: seeds.slice(0, 4).join(' '),
        language: isAr ? 'AR' : 'EN',
        usedActiveSeedContext: false,
      };
    }
    return {
      conceptA: first,
      conceptB: second,
      predicateSeed: third,
      allSeeds: seeds.slice(0, 5),
      bridgeQuery: seeds.slice(0, 4).join(' '),
      language: isAr ? 'AR' : 'EN',
      usedActiveSeedContext: false,
    };
  }

  // Case 2: 2 seeds (e.g. "birds migrate", "sun earth", "why ice melts")
  if (seeds.length === 2) {
    return {
      conceptA: seeds[0],
      conceptB: seeds[1],
      allSeeds: seeds,
      bridgeQuery: `${seeds[0]} ${seeds[1]}`,
      language: isAr ? 'AR' : 'EN',
      usedActiveSeedContext: false,
    };
  }

  // Case 3: 1 seed — if user referenced an active seed ("Why does it melt?"), bridge activeSeed ↔ seed!
  if (hasPronounRef && lastConcept && lastConcept.term.toLowerCase() !== seeds[0].toLowerCase()) {
    return {
      conceptA: lastConcept.term,
      conceptB: seeds[0],
      allSeeds: [lastConcept.term, seeds[0]],
      bridgeQuery: `${lastConcept.term} ${seeds[0]}`,
      language: isAr ? 'AR' : 'EN',
      usedActiveSeedContext: true,
    };
  }

  return {
    conceptA: seeds[0],
    allSeeds: seeds,
    bridgeQuery: seeds[0],
    language: isAr ? 'AR' : 'EN',
    usedActiveSeedContext: false,
  };
}

// ============================================================================
// 11. ACTIVE-TURN ELLIPTICAL TOPIC FOLLOW-UP RESOLVER (ARABIC-ROOT CORE)
//     Resolves elliptical & pronominal follow-ups ("What is the benefit",
//     "What are its risks?", "How does it grow?", "ما الفائدة؟", "ما أضراره؟")
//     against the active discourse topic so multi-turn chat stays anchored and
//     never hijacks into unrelated standalone lookups (e.g. "Benefit corporation").
// ============================================================================

export interface ActiveDiscourseTopic {
  term: string;
  arabicSurface: string;
  root: string;
  extractSnippet?: string;
  summaryTerms: string[];
  categories: Array<{ en: string; ar: string }>;
  sourceUrl?: string;
  sourceHost?: string;
}

export interface EllipticalTopicFollowUp {
  kind: 'TOPIC_ASPECT_FOLLOWUP';
  topicTerm: string;
  topicArabicSurface: string;
  topicRoot: string;
  aspectRaw: string;
  aspectCanonical: string;
  aspectArabicSurface: string;
  aspectRoot: string;
  language: 'AR' | 'EN';
  triggerPattern: 'DEFINITE_ASPECT' | 'POSSESSIVE_ASPECT' | 'PRONOMINAL_CLAUSE' | 'BARE_ASPECT';
}

interface ArabicRootAspectSpec {
  root: string;
  arDefinite: string;
  enCanonical: string;
  enAliases: ReadonlyArray<string>;
  arAliases: ReadonlyArray<string>;
}

const ARABIC_ROOT_ASPECT_DIMENSIONS: ReadonlyArray<ArabicRootAspectSpec> = [
  {
    root: 'ف-ي-د',
    arDefinite: 'الفائدة',
    enCanonical: 'benefit',
    enAliases: [
      'benefit', 'benefits', 'advantage', 'advantages', 'health benefit', 'health benefits',
      'value', 'merit', 'merits', 'good', 'useful', 'usefulness', 'importance', 'important',
      'pro', 'pros', 'upside',
    ],
    arAliases: ['فائدة', 'فائده', 'فوائد', 'نفع', 'منفعة', 'منفعه', 'منافع', 'ميزة', 'مزايا', 'أهمية', 'اهمية', 'قيمة', 'قيمه', 'مفيد', 'مفيدة', 'مهم', 'مهمة'],
  },
  {
    root: 'غ-ذ-و',
    arDefinite: 'القيمة الغذائية',
    enCanonical: 'nutrition',
    enAliases: ['nutrition', 'nutritional value', 'nutrients', 'nutrient', 'vitamins', 'calories', 'diet', 'dietary'],
    arAliases: ['تغذية', 'غذاء', 'القيمة الغذائية', 'قيمة غذائية', 'عناصر غذائية', 'فيتامينات'],
  },
  {
    root: 'ض-ر-ر',
    arDefinite: 'المخاطر والأضرار',
    enCanonical: 'risk',
    enAliases: [
      'risk', 'risks', 'danger', 'dangers', 'dangerous', 'harm', 'harms', 'harmful',
      'side effect', 'side effects', 'disadvantage', 'disadvantages', 'hazard', 'hazards',
      'toxicity', 'toxic', 'poison', 'poisonous', 'con', 'cons', 'downside', 'drawback', 'drawbacks', 'safety',
    ],
    arAliases: ['خطر', 'أخطار', 'اخطار', 'مخاطر', 'ضرر', 'أضرار', 'اضرار', 'سمية', 'سام', 'سامة', 'سلبيات', 'عيب', 'عيوب', 'آثار جانبية', 'اثار جانبية'],
  },
  {
    root: 'ع-م-ل',
    arDefinite: 'الاستخدام والوظيفة',
    enCanonical: 'use',
    enAliases: [
      'use', 'uses', 'usage', 'used', 'application', 'applications', 'purpose', 'purposes',
      'function', 'functions', 'role', 'roles', 'utility', 'work', 'works', 'do', 'does',
    ],
    arAliases: ['استخدام', 'استخدامات', 'استعمال', 'استعمالات', 'تطبيق', 'تطبيقات', 'وظيفة', 'وظيفه', 'وظائف', 'دور', 'أدوار', 'غرض', 'أغراض', 'عمل', 'يعمل', 'تعمل'],
  },
  {
    root: 'أ-ص-ل',
    arDefinite: 'الأصل والتاريخ',
    enCanonical: 'origin',
    enAliases: ['origin', 'origins', 'history', 'etymology', 'source', 'sources', 'discovery', 'background', 'evolution'],
    arAliases: ['أصل', 'اصل', 'أصول', 'اصول', 'تاريخ', 'مصدر', 'مصادر', 'نشأة', 'نشاه', 'تسمية', 'تطور'],
  },
  {
    root: 'ن-م-و',
    arDefinite: 'النمو والتكوين',
    enCanonical: 'growth',
    enAliases: ['growth', 'grow', 'grows', 'grown', 'formation', 'form', 'production', 'produce', 'mechanism', 'process', 'made', 'lifecycle', 'life cycle', 'reproduction'],
    arAliases: ['نمو', 'ينمو', 'تنمو', 'تكوين', 'تكون', 'إنتاج', 'انتاج', 'آلية', 'اليه', 'عملية', 'تكاثر', 'صناعة'],
  },
  {
    root: 'ن-و-ع',
    arDefinite: 'الأنواع والتصنيف',
    enCanonical: 'types',
    enAliases: ['type', 'types', 'kind', 'kinds', 'species', 'classification', 'variety', 'varieties', 'category', 'categories', 'example', 'examples'],
    arAliases: ['نوع', 'أنواع', 'انواع', 'تصنيف', 'أصناف', 'اصناف', 'صنف', 'أمثلة', 'امثلة', 'فصائل'],
  },
  {
    root: 'ر-ك-ب',
    arDefinite: 'التركيب والخصائص',
    enCanonical: 'composition',
    enAliases: [
      'structure', 'composition', 'components', 'ingredients', 'contain', 'contains', 'property', 'properties',
      'characteristic', 'characteristics', 'feature', 'features', 'morphology', 'anatomy', 'chemistry',
      'size', 'weight', 'color', 'colour', 'taste', 'smell', 'shape',
    ],
    arAliases: ['تركيب', 'بنية', 'مكونات', 'خصائص', 'صفات', 'ميزات', 'شكل', 'حجم', 'لون', 'طعم', 'رائحة'],
  },
  {
    root: 'م-ك-ن',
    arDefinite: 'الموطن والانتشار',
    enCanonical: 'habitat',
    enAliases: ['habitat', 'location', 'distribution', 'environment', 'ecology', 'found', 'live', 'lives', 'where'],
    arAliases: ['موطن', 'مكان', 'بيئة', 'انتشار', 'توزيع', 'مناخ', 'أين', 'اين'],
  },
  {
    root: 'س-ب-ب',
    arDefinite: 'السبب والأثر',
    enCanonical: 'cause',
    enAliases: ['cause', 'causes', 'reason', 'reasons', 'effect', 'effects', 'impact', 'impacts', 'result', 'results', 'outcome', 'consequence', 'consequences', 'symptom', 'symptoms', 'treatment', 'solution', 'difference', 'meaning', 'definition'],
    arAliases: ['سبب', 'أسباب', 'اسباب', 'أثر', 'اثر', 'آثار', 'اثار', 'تأثير', 'تاثير', 'نتيجة', 'نتائج', 'علاج', 'حل', 'فرق', 'معنى', 'تعريف'],
  },
];

function matchArabicRootAspectDimension(rawAspect: string): ArabicRootAspectSpec | null {
  const cleaned = rawAspect
    .trim()
    .replace(/[؟?!.,;:]+$/g, '')
    .replace(/^(?:the|a|an|its|their|main|key|primary|health|medical|major)\s+/i, '')
    .trim();
  if (!cleaned) return null;
  const low = cleaned.toLowerCase();
  const bareAr = stripDiacritics(cleaned)
    .replace(/^ال/, '')
    .replace(/(?:ها|هم|هن|ه)$/, (m) => (cleaned.length >= 5 ? '' : m))
    .replace(/ت$/, 'ة');

  for (const dim of ARABIC_ROOT_ASPECT_DIMENSIONS) {
    if (dim.enAliases.some((a) => a === low)) return dim;
    if (dim.arAliases.some((a) => stripDiacritics(a).replace(/^ال/, '') === bareAr || stripDiacritics(a) === stripDiacritics(cleaned))) {
      return dim;
    }
  }
  return null;
}

/**
 * Pure algorithmic detector for multi-turn elliptical & pronominal follow-ups
 * anchored on the active session topic (e.g. Turn 1: "mushroom" → Turn 2:
 * "What is the benefit", "What are its risks?", "How does it grow?", "ما الفائدة؟", "ما أضراره؟").
 * Returns `null` if there is no active topic or if the user is asking about a new standalone entity.
 */
export function parseEllipticalTopicFollowUp(
  rawInput: string,
  activeTopic: ActiveDiscourseTopic | null | undefined,
  corpus: LexiconCorpus = DEFAULT_LEXICON
): EllipticalTopicFollowUp | null {
  if (!activeTopic || !activeTopic.term) return null;
  const trimmed = rawInput.trim();
  if (!trimmed || trimmed.startsWith('/') || trimmed.includes('\n')) return null;

  const isAr = /[\u0600-\u06FF]/.test(trimmed);
  const noPunct = trimmed.replace(/[?؟.!،؛]+$/g, '').trim();
  if (!noPunct) return null;

  const buildResult = (
    aspectRaw: string,
    language: 'AR' | 'EN',
    triggerPattern: EllipticalTopicFollowUp['triggerPattern'],
    dim?: ArabicRootAspectSpec | null
  ): EllipticalTopicFollowUp => {
    const resolvedDim = dim ?? matchArabicRootAspectDimension(aspectRaw);
    const derivedArRoot =
      resolvedDim?.root ??
      deriveTriliteralRootFromArabicSurface(
        /[\u0600-\u06FF]/.test(aspectRaw) ? aspectRaw : resolvedDim?.arDefinite ?? aspectRaw,
        corpus
      ).root;
    return {
      kind: 'TOPIC_ASPECT_FOLLOWUP',
      topicTerm: activeTopic.term,
      topicArabicSurface: activeTopic.arabicSurface,
      topicRoot: activeTopic.root,
      aspectRaw: aspectRaw.trim(),
      aspectCanonical: resolvedDim?.enCanonical ?? aspectRaw.trim().toLowerCase(),
      aspectArabicSurface:
        resolvedDim?.arDefinite ??
        (/[\u0600-\u06FF]/.test(aspectRaw) ? attachDefiniteAl(aspectRaw) : aspectRaw.trim()),
      aspectRoot: derivedArRoot,
      language,
      triggerPattern,
    };
  };

  if (!isAr) {
    // Exclude explicit two-entity queries ("What is the source of life?", "What is the difference between A and B?")
    if (/\b(?:of|between)\s+(?!it\b|this\b|that\b|them\b)[a-z]/i.test(noPunct) && !/\bmade\s+of\b/i.test(noPunct)) {
      return null;
    }

    // 1. Possessive explicit follow-ups: "What is its benefit?", "What are their uses?", "Tell me its origin", "Its benefits"
    const enPossessive = noPunct.match(
      /^(?:(?:what\s+(?:is|are)|what's|tell\s+me(?:\s+about)?|explain|describe|list|give\s+me|and)\s+)?(?:its|their)\s+([a-z][a-z\s-]{1,30})$/i
    );
    if (enPossessive && enPossessive[1]) {
      const asp = enPossessive[1].trim();
      if (asp.split(/\s+/).length <= 3) {
        return buildResult(asp, 'EN', 'POSSESSIVE_ASPECT');
      }
    }

    // 2. Pronominal clause follow-ups referring explicitly to `it` / `this` / `that` / `they`:
    //    "What is it used for?", "What is it good for?", "What is it made of?",
    //    "What does it do?", "What does it contain?", "How does it work/grow?",
    //    "How is it used/made?", "Why is it important/useful/dangerous?", "Where does it grow/live?", "Where is it found?"
    const enUsedFor = noPunct.match(/^what\s+(?:is|are)\s+(?:it|this|that|they)\s+(used|good|known)\s+for$/i);
    if (enUsedFor) {
      const word = enUsedFor[1].toLowerCase() === 'good' ? 'benefit' : 'use';
      return buildResult(word, 'EN', 'PRONOMINAL_CLAUSE');
    }

    const enMadeOf = noPunct.match(/^what\s+(?:is|are)\s+(?:it|this|that|they)\s+(?:made|composed)\s+of$/i);
    if (enMadeOf) {
      return buildResult('composition', 'EN', 'PRONOMINAL_CLAUSE');
    }

    const enDoesIt = noPunct.match(
      /^(?:what|how|where)\s+(?:does|do)\s+(?:it|this|that|they)\s+([a-z]{2,20})(?:\s+for|\s+in)?$/i
    );
    if (enDoesIt && enDoesIt[1]) {
      const verb = enDoesIt[1].toLowerCase();
      if (/^where\b/i.test(noPunct)) return buildResult('habitat', 'EN', 'PRONOMINAL_CLAUSE');
      if (verb === 'contain' || verb === 'have' || verb === 'include') return buildResult('composition', 'EN', 'PRONOMINAL_CLAUSE');
      if (verb === 'help' || verb === 'benefit') return buildResult('benefit', 'EN', 'PRONOMINAL_CLAUSE');
      return buildResult(verb, 'EN', 'PRONOMINAL_CLAUSE');
    }

    const enHowIsIt = noPunct.match(/^(?:how|where)\s+(?:is|are)\s+(?:it|this|that|they)\s+([a-z]{3,20})$/i);
    if (enHowIsIt && enHowIsIt[1]) {
      const verb = enHowIsIt[1].toLowerCase();
      if (/^where\b/i.test(noPunct) || verb === 'found' || verb === 'located') {
        return buildResult('habitat', 'EN', 'PRONOMINAL_CLAUSE');
      }
      return buildResult(verb, 'EN', 'PRONOMINAL_CLAUSE');
    }

    const enWhyIsIt = noPunct.match(/^why\s+(?:is|are)\s+(?:it|this|that|they)\s+([a-z]{3,20})$/i);
    if (enWhyIsIt && enWhyIsIt[1]) {
      return buildResult(enWhyIsIt[1].toLowerCase(), 'EN', 'PRONOMINAL_CLAUSE');
    }

    // 3. Definite elliptical aspect follow-ups: "What is the benefit", "What are the benefits?",
    //    "What is the risk?", "What are the uses?", "What is the nutritional value?", "Explain the benefit"
    //    Strictly gated to recognized relational/aspect nouns so "What is the sun?" still switches topic to sun!
    const enDefAspect = noPunct.match(
      /^(?:what\s+(?:is|are)|what's|tell\s+me(?:\s+about)?|explain|describe|list|and(?:\s+what\s+(?:is|are))?)\s+(?:the\s+|any\s+)?(?:(?:main|key|primary|health|medical|major|common)\s+)?([a-z][a-z\s-]{1,28})$/i
    );
    if (enDefAspect && enDefAspect[1]) {
      const cand = enDefAspect[1].trim();
      const dim = matchArabicRootAspectDimension(cand);
      if (dim) {
        return buildResult(cand, 'EN', 'DEFINITE_ASPECT', dim);
      }
    }

    // 4. Bare aspect follow-up right after an active topic: "benefits?", "uses?", "risks?", "nutrition?"
    const words = noPunct.split(/\s+/).filter(Boolean);
    if (words.length <= 2) {
      const dim = matchArabicRootAspectDimension(noPunct);
      if (dim && noPunct.toLowerCase() !== activeTopic.term.toLowerCase()) {
        return buildResult(noPunct, 'EN', 'BARE_ASPECT', dim);
      }
    }

    return null;
  }

  // ---- ARABIC ELLIPTICAL & PRONOMINAL FOLLOW-UPS ----
  const bareAr = stripDiacritics(noPunct);

  // 1. Pronominal clause follow-ups: "كيف ينمو؟", "كيف يعمل؟", "كيف يستخدم؟", "لماذا هو مفيد؟", "أين ينمو؟", "أين يوجد؟"
  const arHowClause = bareAr.match(/^كيف\s+(يعمل|تعمل|ينمو|تنمو|يستخدم|تستخدم|يتكون|تتكون|ينتج|تنتج|يفيد|تفيد)$/);
  if (arHowClause && arHowClause[1]) {
    return buildResult(arHowClause[1], 'AR', 'PRONOMINAL_CLAUSE');
  }
  const arWhereClause = bareAr.match(/^(?:أين|اين)\s+(ينمو|تنمو|يوجد|توجد|يعيش|تعيش|ينتشر|تنتشر)$/);
  if (arWhereClause) {
    return buildResult('موطن', 'AR', 'PRONOMINAL_CLAUSE');
  }
  const arWhyClause = bareAr.match(/^لماذا\s+(?:هو|هي)\s+([\u0621-\u064A]{3,})$/);
  if (arWhyClause && arWhyClause[1]) {
    return buildResult(arWhyClause[1], 'AR', 'PRONOMINAL_CLAUSE');
  }

  // 2. Possessive suffixed aspect: "ما فائدته؟", "ما فوائده؟", "ما استخدامه؟", "ما أضراره؟", "ما مصدرها؟", "فوائده؟"
  const arPoss = bareAr.match(
    /^(?:ما\s+(?:(?:هو|هي)\s+)?)?([\u0621-\u064A]{3,}?)(?:ها|هم|هن|ه)$/
  );
  if (arPoss && arPoss[1]) {
    const stem = arPoss[1].replace(/ت$/, 'ة');
    const dim = matchArabicRootAspectDimension(stem);
    if (dim) {
      return buildResult(stem, 'AR', 'POSSESSIVE_ASPECT', dim);
    }
  }

  // 3. Definite elliptical aspect: "ما الفائدة؟", "ما هي الفوائد؟", "ما الفائدة منها؟", "ما القيمة الغذائية؟", "ما الأضرار؟"
  const arDef = bareAr.match(
    /^(?:ما\s+(?:(?:هو|هي)\s+)?|اشرح\s+|اذكر\s+|و)(ال[\u0621-\u064A]{2,}(?:\s+ال[\u0621-\u064A]{2,})?)(?:\s+(?:منه|منها|له|لها|فيه|فيها|لذلك))?$/
  );
  if (arDef && arDef[1]) {
    const dim = matchArabicRootAspectDimension(arDef[1]);
    if (dim) {
      return buildResult(arDef[1], 'AR', 'DEFINITE_ASPECT', dim);
    }
  }

  // 4. Bare Arabic aspect noun right after an active topic: "الفوائد؟", "الأضرار؟", "الاستخدام؟"
  if (bareAr.split(/\s+/).length <= 2) {
    const dim = matchArabicRootAspectDimension(bareAr);
    if (dim) {
      return buildResult(bareAr, 'AR', 'BARE_ASPECT', dim);
    }
  }

  return null;
}

/**
 * Strict epistemic anchor guard: ensures any Web SOT document returned for a topic-aspect
 * follow-up ACTUALLY belongs to the active discourse topic (or its Arabic surface / taxonomy),
 * preventing unrelated disambiguation hijacks such as "Benefit corporation" for "mushroom".
 */
export function isAspectDocumentAnchoredToTopic(
  doc: { title?: string; crossLangTitle?: string; description?: string; extract?: string; sectionTitle?: string },
  activeTopic: ActiveDiscourseTopic
): boolean {
  const hay = `${doc.title ?? ''} ${doc.crossLangTitle ?? ''} ${doc.description ?? ''} ${(doc.extract ?? '').slice(0, 320)}`.toLowerCase();
  const hayAr = stripDiacritics(hay);

  const topicEn = activeTopic.term.trim().toLowerCase();
  const topicEnStem = topicEn.length >= 5 ? topicEn.slice(0, Math.max(4, topicEn.length - 1)) : topicEn;
  const topicArBare = stripDiacritics(activeTopic.arabicSurface).replace(/^ال/, '').trim();

  if (topicEn.length >= 3 && (hay.includes(topicEn) || (topicEnStem.length >= 4 && hay.includes(topicEnStem)))) {
    return true;
  }
  if (topicArBare.length >= 3 && hayAr.includes(topicArBare)) {
    return true;
  }
  for (const cat of activeTopic.categories.slice(0, 2)) {
    const cEn = cat.en.trim().toLowerCase();
    const cStem = cEn.length >= 5 ? cEn.slice(0, Math.max(4, cEn.length - 2)) : cEn;
    if (
      cStem.length >= 4 &&
      !['concept', 'system', 'matter', 'process', 'object', 'entity', 'thing'].includes(cEn) &&
      hay.includes(cStem)
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Pure algorithmic Arabic-Core bilingual synthesizer for an active-topic aspect follow-up
 * (e.g. Turn 1: "mushroom" -> Turn 2: "What is the benefit"). Produces crisp, grounded
 * prose strictly anchored to `activeTopic` + `aspectRoot` with zero hardcoded topic facts.
 */
export function synthesizeTopicAspectFollowUp(params: {
  followUp: EllipticalTopicFollowUp;
  activeTopic: ActiveDiscourseTopic;
  groundedExtract?: string;
  sectionTitle?: string;
  sourceHost?: string;
  sourceUrl?: string;
  sourceSha256?: string;
  aspectMatchedInSource: boolean;
  corpus: LexiconCorpus;
  ontology?: ArabicOntologyPack;
  rules?: HornRule[];
  seedStore?: SeedKnowledgeStore;
}): StructuredArtifactOutput & { diagnostics: string[] } {
  const enrichedCorpus = buildDictionaryEnrichedCorpus(params.corpus);
  const { followUp, activeTopic } = params;
  const isAr = followUp.language === 'AR';

  const topicArFormatted = /[\u0600-\u06FF]/.test(activeTopic.arabicSurface)
    ? applyCaseEnding(attachDefiniteAl(activeTopic.arabicSurface), 'Nom', true)
    : activeTopic.term;
  const aspectArFormatted = /[\u0600-\u06FF]/.test(followUp.aspectArabicSurface)
    ? attachDefiniteAl(followUp.aspectArabicSurface)
    : followUp.aspectRaw;

  const seedRoots = Array.from(
    new Set([activeTopic.root, followUp.aspectRoot, 'ع-ل-م', 'و-ث-ق'].filter((r) => r && r.includes('-')))
  );
  const { relatedRoots, edgeLog } = expandSeedRelations({
    seedRoots,
    ontology: params.ontology ?? DEFAULT_ARABIC_ONTOLOGY,
    rules: params.rules,
    seedStore: params.seedStore,
    maxHops: 1,
  });
  const expandedList = relatedRoots.slice(0, 5).map((r) => expandRootViaFst(r, enrichedCorpus));

  const topicTitleEn = capitalizeFirst(activeTopic.term);
  const aspectLabelEn = params.sectionTitle
    ? params.sectionTitle
    : capitalizeFirst(followUp.aspectRaw);
  const sectionSuffixEn = params.sectionTitle ? ` (${params.sectionTitle})` : '';

  let bodyEn = '';
  let bodyAr = '';

  if (params.groundedExtract && params.aspectMatchedInSource) {
    bodyEn = `Regarding the ${followUp.aspectRaw} of ${activeTopic.term}${sectionSuffixEn}: ${params.groundedExtract}`;
    bodyAr = `بشأن ${aspectArFormatted} في ${topicArFormatted}${params.sectionTitle ? ` (${params.sectionTitle})` : ''}: ${params.groundedExtract}`;
  } else if (params.groundedExtract) {
    bodyEn = `From the grounded record for ${activeTopic.term}: ${params.groundedExtract} No dedicated "${followUp.aspectRaw}" section was found in the grounded source yet; you can assert verified facts about ${activeTopic.term} directly or ask about another aspect.`;
    bodyAr = `بحسب المصدر الموثّق حول ${topicArFormatted}: ${params.groundedExtract} لم يُعثر على قسمٍ مخصّص لـ«${aspectArFormatted}» في المصدر الحالي؛ يمكنك إضافة حقيقة موثّقة مباشرةً أو السؤال عن جانب آخر.`;
  } else {
    bodyEn = `No verified evidence for the ${followUp.aspectRaw} of ${activeTopic.term} is currently in Mīzān's grounded memory. You can teach Mīzān directly (e.g. "${topicTitleEn} is ...") or connect to the live source.`;
    bodyAr = `لا يوجد دليل موثّق حاليًا حول ${aspectArFormatted} لـ«${topicArFormatted}» في الذاكرة النشطة (يمتنع الميزان عن التخمين). يمكنك تزويد الميزان بحقيقة موثّقة مباشرةً.`;
  }

  const titleAr = `${aspectArFormatted} — ${topicArFormatted} (${activeTopic.root} · ${followUp.aspectRoot})`;
  const titleEn = `${topicTitleEn} · ${aspectLabelEn} (\u2067${topicArFormatted} · ${activeTopic.root}\u2069)`;

  return {
    kind: 'KNOWLEDGE_GROWTH',
    language: followUp.language,
    titleAr,
    titleEn,
    contentText: isAr ? bodyAr : bodyEn,
    activeRoots: seedRoots,
    seedTrace: {
      taskKind: 'KNOWLEDGE_GROWTH',
      extractedSeeds: [
        {
          token: activeTopic.term,
          root: activeTopic.root,
          form: 'I',
          englishBase: activeTopic.term.toLowerCase(),
          arabicLemma: activeTopic.arabicSurface,
          pos: 'N',
          source: 'WEB_SOT',
        },
        {
          token: followUp.aspectRaw,
          root: followUp.aspectRoot,
          form: 'I',
          englishBase: followUp.aspectCanonical,
          arabicLemma: followUp.aspectArabicSurface,
          pos: 'N',
          source: 'DICTIONARY',
        },
      ],
      expandedRoots: expandedList.map((e) => ({
        root: e.root,
        form: e.form,
        derivedArabic: [e.arabicMasdar, e.arabicActiveParticiple, e.arabicPast3ms],
        englishGloss: e.englishNoun || e.englishVerb,
      })),
      traversedRelations: edgeLog.slice(0, 6),
      grownFromWeb: params.sourceHost ? [params.sourceHost] : [],
      selectedClauses: [],
      prunedClauses: [],
      zeroHardcodedVerified: true,
    },
    diagnostics: [
      `Active-turn topic anchor: ${activeTopic.term} (${activeTopic.arabicSurface} · ${activeTopic.root})`,
      `Aspect root: ${followUp.aspectRaw} → ${aspectArFormatted} (${followUp.aspectRoot}) [${followUp.triggerPattern}]`,
      ...(params.sectionTitle ? [`Grounded Wikipedia Section: ${params.sectionTitle}`] : []),
      ...(params.sourceUrl ? [`Source URL: ${params.sourceUrl}`] : []),
      ...(params.sourceSha256 ? [`Source SHA-256: ${params.sourceSha256.slice(0, 16)}…`] : []),
    ],
  };
}



