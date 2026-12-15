/**
 * Mīzān Complete Bilingual Arabic-English Root & Lexicon Dictionary (100% Deterministic, Zero-LLM)
 *
 * Provides:
 * 1. Curated comprehensive Arabic-English lexicon (everyday, conversational, academic,
 *    business, legal, correspondence, medical, and engineering vocabulary) mapped to
 *    Classical Arabic triliteral roots, morphological patterns, and irregular English forms.
 * 2. Bidirectional O(1) lookup (`lookupArabicWord` / `lookupEnglishWord`) backed by the
 *    Bidirectional FST (`analyzeWordFst` + `generateWordFst`), 10-bit Form compatibility
 *    bitmask, broken plurals, and Arabic Ontology subsumptions.
 * 3. Natural dictionary queries (`/dict <term>`, `define <term>`, `what does <term> mean`,
 *    `translate <term>`, `ما معنى <term>`, `معنى <term>`, `جذر <term>`, `ترجم <term>`).
 */

import {
  ArabicOntologyPack,
  DEFAULT_ARABIC_ONTOLOGY,
  getSubsumptionChain,
} from './arabicOntology';
import {
  fstAnalyze,
  FstAnalysisResult,
  fstGenerate,
} from './fstMorphology';
import { LexiconCorpus, ProperNounEntry, RootEntry, stripDiacritics } from './lexicon';
import { synthesizeFormParadigm } from './morphology';
import { VerbFormId } from './phonology';
import { getAllowedFormsForRoot } from './rootMatrix';
import type { BilingualEntityEntry, BilingualVerbEntry } from './uxBridge';

export interface DictionaryRichEntry {
  id: string;
  root: string;
  arabicSurface: string;
  arabicPlural?: string;
  pos: 'V' | 'N' | 'ADJ' | 'PREP' | 'EXPR';
  englishGlosses: string[];
  domain: 'core' | 'everyday' | 'correspondence' | 'business' | 'legal' | 'engineering' | 'academic';
  exampleArabic?: string;
  exampleEnglish?: string;
}

export interface DictionaryLookupResult {
  found: boolean;
  query: string;
  direction: 'AR_TO_EN' | 'EN_TO_AR';
  root?: string;
  rootMeaning?: string;
  arabicVocalized?: string;
  englishMeanings: string[];
  pos?: string;
  verbForm?: string;
  pattern?: string;
  allowedForms: VerbFormId[];
  paradigmPreview: Array<{ label: string; arabic: string }>;
  ontologyParents: string[];
  examples: Array<{ arabic: string; english: string }>;
  fstAnalyses: FstAnalysisResult[];
  summaryText: string;
  arabicHeadline: string;
}

/**
 * Additional high-frequency Classical/MSA roots covering everyday speech,
 * correspondence, business, medicine, law, technology, and engineering.
 * Merged additively without altering DEFAULT_LEXICON's base seed ordering.
 */
export const EXTENDED_DICTIONARY_ROOTS: RootEntry[] = [
  // Correspondence & communication
  { root: 'ر-س-ل', core_meaning: 'send / message / letter', jussive_vowel: 'kasra' },
  { root: 'ب-ع-ث', core_meaning: 'send / dispatch', jussive_vowel: 'fatha' },
  { root: 'خ-ط-ب', core_meaning: 'address / official letter', jussive_vowel: 'damma' },
  { root: 'ب-ل-غ', core_meaning: 'notify / reach / amount', jussive_vowel: 'damma' },
  { root: 'خ-ب-ر', core_meaning: 'inform / news / expert', jussive_vowel: 'damma' },
  { root: 'ش-ك-ر', core_meaning: 'thank / gratitude', jussive_vowel: 'damma' },
  { root: 'ع-ذ-ر', core_meaning: 'apologize / excuse', jussive_vowel: 'kasra' },
  { root: 'ح-ي-ي', core_meaning: 'greet / salutation / life', jussive_vowel: 'fatha' },
  { root: 'أ-ك-د', core_meaning: 'confirm / assure', jussive_vowel: 'kasra' },
  { root: 'و-ف-ق', core_meaning: 'approve / agree / align', jussive_vowel: 'kasra' },
  { root: 'ر-ف-ض', core_meaning: 'reject / decline', jussive_vowel: 'damma' },
  { root: 'ق-ب-ل', core_meaning: 'accept / receive / before', verb_class: 'fa3ila', jussive_vowel: 'fatha' },
  { root: 'ت-ب-ع', core_meaning: 'follow up / track', verb_class: 'fa3ila', jussive_vowel: 'fatha' },
  { root: 'و-ق-ع', core_meaning: 'sign / occur / site', jussive_vowel: 'fatha' },
  { root: 'أ-ج-ل', core_meaning: 'postpone / deadline', jussive_vowel: 'damma' },
  { root: 'ع-ج-ل', core_meaning: 'urgent / expedite', verb_class: 'fa3ila', jussive_vowel: 'fatha' },
  { root: 'ن-س-ق', core_meaning: 'coordinate / format', jussive_vowel: 'damma' },
  { root: 'ع-و-ن', core_meaning: 'assist / cooperate', jussive_vowel: 'damma' },
  { root: 'ق-د-م', core_meaning: 'submit / present / offer', verb_class: 'fa3ila', jussive_vowel: 'fatha' },
  { root: 'ح-ض-ر', core_meaning: 'attend / prepare / meeting', jussive_vowel: 'damma' },
  { root: 'ج-م-ع', core_meaning: 'meet / gather / meeting', jussive_vowel: 'fatha' },
  { root: 'ش-ك-و', core_meaning: 'complain / complaint', jussive_vowel: 'damma' },
  // Business, finance, contracts & management
  { root: 'د-ف-ع', core_meaning: 'pay / payment / push', jussive_vowel: 'fatha' },
  { root: 'ح-س-ب', core_meaning: 'calculate / invoice / account', jussive_vowel: 'damma' },
  { root: 'ك-ل-ف', core_meaning: 'cost / assign / charge', jussive_vowel: 'kasra' },
  { root: 'م-و-ل', core_meaning: 'finance / fund / money', jussive_vowel: 'damma' },
  { root: 'ش-ر-ك', core_meaning: 'company / partner / share', verb_class: 'fa3ila', jussive_vowel: 'fatha' },
  { root: 'د-و-ر', core_meaning: 'manage / director / role', jussive_vowel: 'damma' },
  { root: 'و-ظ-ف', core_meaning: 'employ / employee / job', jussive_vowel: 'kasra' },
  { root: 'ن-ج-ز', core_meaning: 'complete / accomplish', jussive_vowel: 'kasra' },
  { root: 'خ-ط-ط', core_meaning: 'plan / schedule', jussive_vowel: 'damma' },
  { root: 'ش-ر-ع', core_meaning: 'project / initiate / legislate', jussive_vowel: 'fatha' },
  { root: 'ق-ر-ر', core_meaning: 'report / decide / resolution', jussive_vowel: 'damma' },
  { root: 'ر-ج-ع', core_meaning: 'review / return / reference', jussive_vowel: 'kasra' },
  { root: 'د-ق-ق', core_meaning: 'audit / inspect / accurate', jussive_vowel: 'damma' },
  { root: 'ر-ق-ب', core_meaning: 'monitor / quality control', jussive_vowel: 'damma' },
  { root: 'ص-د-ر', core_meaning: 'issue / export / publish', jussive_vowel: 'damma' },
  // Everyday life, travel, health, society & tech
  { root: 'ح-ب-ب', core_meaning: 'love / like / prefer', jussive_vowel: 'damma' },
  { root: 'أ-ك-ل', core_meaning: 'eat / food', jussive_vowel: 'damma' },
  { root: 'ش-ر-ب', core_meaning: 'drink / beverage', verb_class: 'fa3ila', jussive_vowel: 'fatha' },
  { root: 'س-ف-ر', core_meaning: 'travel / journey', jussive_vowel: 'kasra' },
  { root: 'ط-ب-ب', core_meaning: 'medicine / doctor / treat', jussive_vowel: 'damma' },
  { root: 'ش-ف-ي', core_meaning: 'heal / hospital / recover', jussive_vowel: 'kasra' },
  { root: 'ب-ي-ت', core_meaning: 'house / home / stay', jussive_vowel: 'kasra' },
  { root: 'س-ك-ن', core_meaning: 'live / reside / address', jussive_vowel: 'damma' },
  { root: 'ص-د-ق', core_meaning: 'friend / honest / truth', jussive_vowel: 'damma' },
  { root: 'أ-س-ر', core_meaning: 'family / household', jussive_vowel: 'kasra' },
  { root: 'و-ق-ت', core_meaning: 'time / schedule', jussive_vowel: 'kasra' },
  { root: 'ي-و-م', core_meaning: 'day / daily / today', jussive_vowel: 'damma' },
  { root: 'ش-ه-ر', core_meaning: 'month / famous', jussive_vowel: 'fatha' },
  { root: 'س-ن-و', core_meaning: 'year / annual', jussive_vowel: 'damma' },
  { root: 'ح-ل-ل', core_meaning: 'solve / analyze / solution', jussive_vowel: 'damma' },
  { root: 'ص-م-م', core_meaning: 'design / engineer', jussive_vowel: 'damma' },
  { root: 'ب-ر-م', core_meaning: 'program / finalize', jussive_vowel: 'damma' },
  { root: 'ن-ظ-م', core_meaning: 'system / organize', jussive_vowel: 'kasra' },
  { root: 'ش-ب-ك', core_meaning: 'network / connect', jussive_vowel: 'kasra' },
  { root: 'أ-م-ن', core_meaning: 'security / trust / safe', verb_class: 'fa3ila', jussive_vowel: 'fatha' },
  { root: 'خ-د-م', core_meaning: 'serve / service', jussive_vowel: 'damma' },
  { root: 'ج-و-د', core_meaning: 'quality / excellence / good', jussive_vowel: 'damma' },
  { root: 'خ-ي-ر', core_meaning: 'good / well-being / best', jussive_vowel: 'kasra' },
  { root: 'غ-ل-ق', core_meaning: 'close / lock', jussive_vowel: 'kasra' },
  { root: 'ر-أ-ي', core_meaning: 'see / opinion / view', jussive_vowel: 'fatha' },
  { root: 'ح-د-ث', core_meaning: 'speak / happen / update', jussive_vowel: 'damma' },
  { root: 'س-أ-ل', core_meaning: 'ask / question / inquiry', jussive_vowel: 'fatha' },
  { root: 'ج-و-ب', core_meaning: 'answer / reply / response', jussive_vowel: 'damma' },
  // General reasoning: nature, physics, human, mind, language, logic & machines
  { root: 'ر-ي-ح', core_meaning: 'wind / air current / breeze', jussive_vowel: 'kasra' },
  { root: 'م-و-ه', core_meaning: 'water / liquid / fluid', jussive_vowel: 'damma' },
  { root: 'ه-و-ي', core_meaning: 'air / atmosphere / wind', jussive_vowel: 'kasra' },
  { root: 'ح-د-د', core_meaning: 'iron / define / limit / specify', jussive_vowel: 'damma' },
  { root: 'ع-د-ن', core_meaning: 'metal / mineral / ore', jussive_vowel: 'kasra' },
  { root: 'ع-ن-ص', core_meaning: 'element / fundamental component', jussive_vowel: 'damma' },
  { root: 'م-د-د', core_meaning: 'matter / material / substance', jussive_vowel: 'damma' },
  { root: 'ط-و-ق', core_meaning: 'energy / capacity / power', jussive_vowel: 'damma' },
  { root: 'ق-و-ي', core_meaning: 'force / strength / power', jussive_vowel: 'fatha' },
  { root: 'ظ-ه-ر', core_meaning: 'phenomenon / appear / manifest', jussive_vowel: 'fatha' },
  { root: 'ط-ب-ع', core_meaning: 'nature / natural / imprint', jussive_vowel: 'fatha' },
  { root: 'ج-ذ-ب', core_meaning: 'gravity / attract / pull', jussive_vowel: 'kasra' },
  { root: 'ح-ر-ر', core_meaning: 'heat / temperature / free', jussive_vowel: 'damma' },
  { root: 'ض-و-أ', core_meaning: 'light / illuminate / shine', jussive_vowel: 'damma' },
  { root: 'أ-ن-س', core_meaning: 'human / humanity / social', verb_class: 'fa3ila', jussive_vowel: 'fatha' },
  { root: 'ر-ج-ل', core_meaning: 'man / adult male human', jussive_vowel: 'damma' },
  { root: 'م-ر-أ', core_meaning: 'woman / person / human', jussive_vowel: 'fatha' },
  { root: 'ع-ق-ل', core_meaning: 'mind / intellect / reason', jussive_vowel: 'kasra' },
  { root: 'ف-ك-ر', core_meaning: 'thought / think / reflection', jussive_vowel: 'kasra' },
  { root: 'ش-ع-ر', core_meaning: 'emotion / feeling / perceive', jussive_vowel: 'damma' },
  { root: 'و-ع-ي', core_meaning: 'consciousness / awareness', jussive_vowel: 'kasra' },
  { root: 'ق-ل-ب', core_meaning: 'heart / core / transform', jussive_vowel: 'kasra' },
  { root: 'د-م-غ', core_meaning: 'brain / intellect', jussive_vowel: 'fatha' },
  { root: 'ج-س-م', core_meaning: 'body / physical form', jussive_vowel: 'damma' },
  { root: 'ل-غ-و', core_meaning: 'language / speech / expression', jussive_vowel: 'damma' },
  { root: 'ن-ط-ق', core_meaning: 'logic / articulate / speak', jussive_vowel: 'kasra' },
  { root: 'أ-و-ل', core_meaning: 'machine / instrument / return / first', jussive_vowel: 'damma' },
  { root: 'أ-د-و', core_meaning: 'tool / instrument / perform', jussive_vowel: 'damma' },
  { root: 'ع-ل-ق', core_meaning: 'relation / relationship / connect', verb_class: 'fa3ila', jussive_vowel: 'fatha' },
  { root: 'س-ب-ب', core_meaning: 'cause / reason / factor', jussive_vowel: 'damma' },
  { root: 'أ-ث-ر', core_meaning: 'effect / impact / trace', jussive_vowel: 'damma' },
  { root: 'ح-ق-ق', core_meaning: 'truth / reality / verify', jussive_vowel: 'kasra' },
  { root: 'ع-ر-ف', core_meaning: 'knowledge / recognize / define', jussive_vowel: 'kasra' },
  { root: 'ب-د-أ', core_meaning: 'principle / begin / origin', jussive_vowel: 'fatha' },
  { root: 'و-ص-ف', core_meaning: 'attribute / property / describe', jussive_vowel: 'kasra' },
];

/**
 * Extended common nouns & proper nouns so English/Arabic everyday & business
 * sentences verify cleanly through the core syntactic verifier.
 */
export const EXTENDED_PROPER_AND_COMMON_NOUNS: ProperNounEntry[] = [
  { surface: 'أَحْمَد', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], diptote: true, category: 'proper', gloss: 'Ahmed' },
  { surface: 'مُحَمَّد', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], category: 'proper', gloss: 'Mohammed' },
  { surface: 'عَلِي', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], category: 'proper', gloss: 'Ali' },
  { surface: 'خَالِد', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], category: 'proper', gloss: 'Khalid' },
  { surface: 'عُمَر', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], diptote: true, category: 'proper', gloss: 'Omar' },
  { surface: 'فَاطِمَة', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], diptote: true, category: 'proper', gloss: 'Fatima' },
  { surface: 'سَارَة', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], diptote: true, category: 'proper', gloss: 'Sarah' },
  { surface: 'مَرْيَم', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], diptote: true, category: 'proper', gloss: 'Maryam' },
  { surface: 'لَيْلَى', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], category: 'proper', gloss: 'Layla' },
  { surface: 'الْقَاهِرَة', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], category: 'location', gloss: 'Cairo' },
  { surface: 'الرِّيَاض', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], category: 'location', gloss: 'Riyadh' },
  { surface: 'دُبَي', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], diptote: true, category: 'location', gloss: 'Dubai' },
  { surface: 'بَيْرُوت', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], diptote: true, category: 'location', gloss: 'Beirut' },
  { surface: 'عَمَّان', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], diptote: true, category: 'location', gloss: 'Amman' },
  { surface: 'الدَّوْحَة', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], category: 'location', gloss: 'Doha' },
  { surface: 'لَنْدَن', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], diptote: true, category: 'location', gloss: 'London' },
  { surface: 'رِسَالَة', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ر-س-ل', category: 'common', gloss: 'letter / message / email' },
  { surface: 'خِطَاب', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'خ-ط-ب', category: 'common', gloss: 'official letter' },
  { surface: 'تَقْرِير', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ق-ر-ر', category: 'common', gloss: 'report' },
  { surface: 'مَشْرُوع', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ش-ر-ع', category: 'common', gloss: 'project' },
  { surface: 'مُدِير', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'د-و-ر', category: 'common', gloss: 'manager / director' },
  { surface: 'عَمِيل', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ع-م-ل', category: 'common', gloss: 'client / customer' },
  { surface: 'مُهَنْدِس', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ص-م-م', category: 'common', gloss: 'engineer' },
  { surface: 'طَبِيب', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ط-ب-ب', category: 'common', gloss: 'doctor / physician' },
  { surface: 'شَرِكَة', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ش-ر-ك', category: 'common', gloss: 'company' },
  { surface: 'عَقْد', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ع-ق-د', category: 'common', gloss: 'contract' },
  { surface: 'فَاتُورَة', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ح-س-ب', category: 'common', gloss: 'invoice' },
  { surface: 'اِجْتِمَاع', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ج-م-ع', category: 'common', gloss: 'meeting' },
  { surface: 'مَوْعِد', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'و-ع-د', category: 'common', gloss: 'appointment / deadline' },
  { surface: 'مُسْتَشْفَى', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ش-ف-ي', category: 'common', gloss: 'hospital' },
  { surface: 'بَيْت', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ب-ي-ت', category: 'common', gloss: 'house / home' },
  { surface: 'مَكْتَب', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ك-ت-ب', category: 'common', gloss: 'office / desk' },
  { surface: 'مَدْرَسَة', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'د-ر-س', category: 'common', gloss: 'school' },
  { surface: 'جَامِعَة', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ج-م-ع', category: 'common', gloss: 'university' },
  { surface: 'صَدِيق', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ص-د-ق', category: 'common', gloss: 'friend' },
  { surface: 'خُطَّة', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'خ-ط-ط', category: 'common', gloss: 'plan' },
  { surface: 'دُفْعَة', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'د-ف-ع', category: 'common', gloss: 'payment' },
  { surface: 'مُوَظَّف', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'و-ظ-ف', category: 'common', gloss: 'employee' },
  { surface: 'شَكْوَى', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ش-ك-و', category: 'common', gloss: 'complaint' },
  // General-reasoning ontological common nouns
  { surface: 'رِيح', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ر-ي-ح', category: 'common', gloss: 'wind' },
  { surface: 'مَاء', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'م-و-ه', category: 'common', gloss: 'water' },
  { surface: 'هَوَاء', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ه-و-ي', category: 'common', gloss: 'air' },
  { surface: 'حَدِيد', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ح-د-د', category: 'common', gloss: 'iron' },
  { surface: 'مَعْدِن', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ع-د-ن', category: 'common', gloss: 'metal' },
  { surface: 'عُنْصُر', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ع-ن-ص', category: 'common', gloss: 'element' },
  { surface: 'مَادَّة', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'م-د-د', category: 'common', gloss: 'matter / material' },
  { surface: 'مُرَكَّب', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ر-ك-ب', category: 'common', gloss: 'compound' },
  { surface: 'ظَاهِرَة', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ظ-ه-ر', category: 'common', gloss: 'phenomenon' },
  { surface: 'طَبِيعَة', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ط-ب-ع', category: 'common', gloss: 'nature' },
  { surface: 'طَاقَة', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ط-و-ق', category: 'common', gloss: 'energy' },
  { surface: 'قُوَّة', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ق-و-ي', category: 'common', gloss: 'force' },
  { surface: 'إِنْسَان', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'أ-ن-س', category: 'common', gloss: 'human' },
  { surface: 'كَائِن', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ك-و-ن', category: 'common', gloss: 'organism / being' },
  { surface: 'رَجُل', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ر-ج-ل', category: 'common', gloss: 'man' },
  { surface: 'مَرْأَة', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'م-ر-أ', category: 'common', gloss: 'woman' },
  { surface: 'حُبّ', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ح-ب-ب', category: 'common', gloss: 'love' },
  { surface: 'شُعُور', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ش-ع-ر', category: 'common', gloss: 'emotion / feeling' },
  { surface: 'عَقْل', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ع-ق-ل', category: 'common', gloss: 'mind / reason' },
  { surface: 'لُغَة', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ل-غ-و', category: 'common', gloss: 'language' },
  { surface: 'آلَة', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'أ-و-ل', category: 'common', gloss: 'machine' },
  { surface: 'نِظَام', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ن-ظ-م', category: 'common', gloss: 'system' },
  { surface: 'تَحْلِيل', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ح-ل-ل', category: 'common', gloss: 'analysis' },
  { surface: 'مَنْطِق', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ن-ط-ق', category: 'common', gloss: 'logic' },
  { surface: 'مَفْهُوم', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ف-ه-م', category: 'common', gloss: 'concept' },
  { surface: 'عَمَلِيَّة', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ع-م-ل', category: 'common', gloss: 'process' },
  { surface: 'مَنْهَج', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ن-ه-ج', category: 'common', gloss: 'method' },
  { surface: 'سَبَب', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'س-ب-ب', category: 'common', gloss: 'cause' },
  { surface: 'أَثَر', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'أ-ث-ر', category: 'common', gloss: 'effect' },
  { surface: 'عَلَاقَة', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ع-ل-ق', category: 'common', gloss: 'relation' },
  // Everyday physical entities & proper names for bilingual situation reasoning
  { surface: 'زَيْد', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], category: 'proper', gloss: 'Zayd' },
  { surface: 'طَارِق', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], category: 'proper', gloss: 'Tariq' },
  { surface: 'سَالِم', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], category: 'proper', gloss: 'Salim' },
  { surface: 'عَمْرُو', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], category: 'proper', gloss: 'Amr' },
  { surface: 'سَعِيد', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], category: 'proper', gloss: 'Saeed' },
  { surface: 'يُوسُف', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], diptote: true, category: 'proper', gloss: 'Yusuf' },
  { surface: 'حَسَن', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], category: 'proper', gloss: 'Hasan' },
  { surface: 'هِنْد', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], category: 'proper', gloss: 'Hind' },
  { surface: 'زَيْنَب', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], diptote: true, category: 'proper', gloss: 'Zaynab' },
  { surface: 'نُورَة', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], diptote: true, category: 'proper', gloss: 'Noura' },
  { surface: 'عَائِشَة', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], diptote: true, category: 'proper', gloss: 'Aisha' },
  { surface: 'بَاب', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ب-و-ب', category: 'common', gloss: 'door' },
  { surface: 'زُجَاج', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ز-ج-ج', category: 'common', gloss: 'glass' },
  { surface: 'غُرْفَة', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'غ-ر-ف', category: 'common', gloss: 'room' },
  { surface: 'سَيَّارَة', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'س-ي-ر', category: 'common', gloss: 'car' },
  { surface: 'نَافِذَة', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ن-ف-ذ', category: 'common', gloss: 'window' },
  { surface: 'كُوب', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ك-و-ب', category: 'common', gloss: 'cup' },
  { surface: 'وَرَق', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'و-ر-ق', category: 'common', gloss: 'paper' },
  { surface: 'خَبَر', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'خ-ب-ر', category: 'common', gloss: 'news' },
  { surface: 'مِفْتَاح', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ف-ت-ح', category: 'common', gloss: 'key' },
  { surface: 'تُفَّاحَة', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], category: 'common', gloss: 'apple' },
  { surface: 'جِهَاز', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ج-ه-ز', category: 'common', gloss: 'device' },
  { surface: 'بَطَّارِيَّة', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], category: 'common', gloss: 'battery' },
  { surface: 'وَلَد', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'و-ل-د', category: 'common', gloss: 'boy / child' },
  { surface: 'لَوْحَة', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ل-و-ح', category: 'common', gloss: 'painting' },
  { surface: 'سِرّ', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'س-ر-ر', category: 'common', gloss: 'secret' },
  // Core Classical/MSA everyday & academic vocalized common nouns for disambiguation attestation
  { surface: 'نُور', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ن-و-ر', category: 'common', gloss: 'light' },
  { surface: 'سُوق', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'س-و-ق', category: 'common', gloss: 'market' },
  { surface: 'أَرْض', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'أ-ر-ض', category: 'common', gloss: 'land / earth' },
  { surface: 'قَمْح', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ق-م-ح', category: 'common', gloss: 'wheat' },
  { surface: 'فَلَّاح', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ف-ل-ح', category: 'common', gloss: 'farmer' },
  { surface: 'سُؤَال', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'س-أ-ل', category: 'common', gloss: 'question' },
  { surface: 'مَسْأَلَة', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'س-أ-ل', category: 'common', gloss: 'issue / problem' },
  { surface: 'جَوَاب', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ج-و-ب', category: 'common', gloss: 'answer' },
  { surface: 'بَحْر', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ب-ح-ر', category: 'common', gloss: 'sea' },
  { surface: 'شَمْس', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ش-م-س', category: 'common', gloss: 'sun' },
  { surface: 'قَمَر', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ق-م-ر', category: 'common', gloss: 'moon' },
  { surface: 'نَهْر', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ن-ه-ر', category: 'common', gloss: 'river' },
  { surface: 'جَبَل', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ج-ب-ل', category: 'common', gloss: 'mountain' },
  { surface: 'شَجَرَة', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ش-ج-ر', category: 'common', gloss: 'tree' },
  { surface: 'وَرْدَة', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'و-ر-د', category: 'common', gloss: 'rose / flower' },
  { surface: 'طَعَام', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ط-ع-م', category: 'common', gloss: 'food' },
  { surface: 'خُبْز', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'خ-ب-ز', category: 'common', gloss: 'bread' },
  { surface: 'قَلَم', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ق-ل-م', category: 'common', gloss: 'pen' },
  { surface: 'فَصْل', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ف-ص-ل', category: 'common', gloss: 'classroom / chapter / season' },
  { surface: 'مَدِينَة', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'م-د-ن', category: 'common', gloss: 'city' },
  { surface: 'قَرْيَة', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ق-ر-ي', category: 'common', gloss: 'village' },
  { surface: 'مَكْتَبَة', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ك-ت-ب', category: 'common', gloss: 'library / bookstore' },
  { surface: 'حَدِيقَة', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ح-د-ق', category: 'common', gloss: 'garden / park' },
  { surface: 'مَسْجِد', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'س-ج-د', category: 'common', gloss: 'mosque' },
  { surface: 'طَرِيق', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ط-ر-ق', category: 'common', gloss: 'road / path' },
  { surface: 'صَوْت', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ص-و-ت', category: 'common', gloss: 'voice / sound' },
  { surface: 'كَلَام', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ك-ل-م', category: 'common', gloss: 'speech' },
  { surface: 'فَتَى', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ف-ت-ي', category: 'common', gloss: 'youth / young man' },
  { surface: 'مَعْنَى', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ع-ن-ي', category: 'common', gloss: 'meaning' },
  { surface: 'مَبْنَى', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ب-ن-ي', category: 'common', gloss: 'building' },
  { surface: 'جَائِزَة', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ج-و-ز', category: 'common', gloss: 'prize / award' },
  { surface: 'بِنْت', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ب-ن-ي', category: 'common', gloss: 'girl / daughter' },
  { surface: 'طِفْل', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ط-ف-ل', category: 'common', gloss: 'child' },
  { surface: 'مَلِك', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'م-ل-ك', category: 'common', gloss: 'king' },
  { surface: 'قِطَار', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ق-ط-ر', category: 'common', gloss: 'train' },
  { surface: 'طَائِرَة', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ط-ي-ر', category: 'common', gloss: 'airplane' },
];

/**
 * Expanded Bilingual Verbs for English -> Arabic IR compilation (`uxBridge.ts`).
 */
export const EXPANDED_BILINGUAL_VERBS: BilingualVerbEntry[] = [
  { root: 'ق-ر-أ', englishForms: ['read', 'reads', 'recited', 'recite'], egressPast: 'read', egressPresent: 'reads', egressBase: 'read', agentNoun: 'reader', patientNoun: 'read text' },
  { root: 'ف-ه-م', englishForms: ['understood', 'understand', 'understands', 'comprehended'], egressPast: 'understood', egressPresent: 'understands', egressBase: 'understand', agentNoun: 'understander', patientNoun: 'understood concept' },
  { root: 'س-م-ع', englishForms: ['heard', 'hear', 'hears', 'listened', 'listen'], egressPast: 'heard', egressPresent: 'hears', egressBase: 'hear', agentNoun: 'listener', patientNoun: 'heard message' },
  { root: 'ش-ر-ح', englishForms: ['explained', 'explain', 'explains', 'clarified', 'clarify'], egressPast: 'explained', egressPresent: 'explains', egressBase: 'explain', agentNoun: 'explainer', patientNoun: 'explained matter' },
  { root: 'ر-س-ل', englishForms: ['sent', 'send', 'sends', 'emailed', 'email', 'dispatched', 'dispatch'], egressPast: 'sent', egressPresent: 'sends', egressBase: 'send', agentNoun: 'sender', patientNoun: 'sent message' },
  { root: 'ب-ع-ث', englishForms: ['forwarded', 'forward', 'mailed', 'mail'], egressPast: 'forwarded', egressPresent: 'forwards', egressBase: 'forward', agentNoun: 'dispatcher', patientNoun: 'dispatched item' },
  { root: 'و-ف-ق', englishForms: ['approved', 'approve', 'approves', 'agreed', 'agree', 'agrees'], egressPast: 'approved', egressPresent: 'approves', egressBase: 'approve', agentNoun: 'approver', patientNoun: 'approved item' },
  { root: 'ر-ف-ض', englishForms: ['rejected', 'reject', 'rejects', 'declined', 'decline', 'refused'], egressPast: 'rejected', egressPresent: 'rejects', egressBase: 'reject', agentNoun: 'rejector', patientNoun: 'rejected item' },
  { root: 'ق-ب-ل', englishForms: ['accepted', 'accept', 'accepts', 'received', 'receive', 'receives'], egressPast: 'accepted', egressPresent: 'accepts', egressBase: 'accept', agentNoun: 'recipient', patientNoun: 'accepted item' },
  { root: 'و-ق-ع', englishForms: ['signed', 'sign', 'signs'], egressPast: 'signed', egressPresent: 'signs', egressBase: 'sign', agentNoun: 'signatory', patientNoun: 'signed document' },
  { root: 'د-ف-ع', englishForms: ['paid', 'pay', 'pays', 'settled', 'settle'], egressPast: 'paid', egressPresent: 'pays', egressBase: 'pay', agentNoun: 'payer', patientNoun: 'paid amount' },
  { root: 'ب-ن-ي', englishForms: ['built', 'build', 'builds', 'constructed', 'construct'], egressPast: 'built', egressPresent: 'builds', egressBase: 'build', agentNoun: 'builder', patientNoun: 'built structure' },
  { root: 'ز-و-ر', englishForms: ['visited', 'visit', 'visits'], egressPast: 'visited', egressPresent: 'visits', egressBase: 'visit', agentNoun: 'visitor', patientNoun: 'visited place' },
  { root: 'ف-ت-ح', englishForms: ['opened', 'open', 'opens'], egressPast: 'opened', egressPresent: 'opens', egressBase: 'open', agentNoun: 'opener', patientNoun: 'opened item' },
  { root: 'غ-ل-ق', englishForms: ['closed', 'close', 'closes'], egressPast: 'closed', egressPresent: 'closes', egressBase: 'close', agentNoun: 'closer', patientNoun: 'closed item' },
  { root: 'ن-ص-ر', englishForms: ['helped', 'help', 'helps', 'assisted', 'assist', 'supported', 'support'], egressPast: 'helped', egressPresent: 'helps', egressBase: 'help', agentNoun: 'helper', patientNoun: 'supported one' },
  { root: 'ش-ك-ر', englishForms: ['thanked', 'thank', 'thanks'], egressPast: 'thanked', egressPresent: 'thanks', egressBase: 'thank', agentNoun: 'thankful one', patientNoun: 'thanked one' },
  { root: 'أ-ك-د', englishForms: ['confirmed', 'confirm', 'confirms', 'verified', 'verify'], egressPast: 'confirmed', egressPresent: 'confirms', egressBase: 'confirm', agentNoun: 'confirmer', patientNoun: 'confirmed item' },
  { root: 'ن-ج-ز', englishForms: ['completed', 'complete', 'completes', 'finished', 'finish'], egressPast: 'completed', egressPresent: 'completes', egressBase: 'complete', agentNoun: 'completer', patientNoun: 'completed work' },
  { root: 'ح-ض-ر', englishForms: ['attended', 'attend', 'attends', 'prepared', 'prepare'], egressPast: 'attended', egressPresent: 'attends', egressBase: 'attend', agentNoun: 'attendee', patientNoun: 'attended session' },
  { root: 'ق-د-م', englishForms: ['submitted', 'submit', 'submits', 'presented', 'present'], egressPast: 'submitted', egressPresent: 'submits', egressBase: 'submit', agentNoun: 'submitter', patientNoun: 'submitted item' },
  { root: 'ر-ج-ع', englishForms: ['reviewed', 'review', 'reviews', 'checked', 'check'], egressPast: 'reviewed', egressPresent: 'reviews', egressBase: 'review', agentNoun: 'reviewer', patientNoun: 'reviewed item' },
  { root: 'ح-ف-ظ', englishForms: ['saved', 'save', 'saves', 'memorized', 'memorize', 'preserved'], egressPast: 'saved', egressPresent: 'saves', egressBase: 'save', agentNoun: 'keeper', patientNoun: 'saved item' },
  { root: 'و-ج-د', englishForms: ['found', 'find', 'finds'], egressPast: 'found', egressPresent: 'finds', egressBase: 'find', agentNoun: 'finder', patientNoun: 'found item' },
  { root: 'ق-و-ل', englishForms: ['said', 'say', 'says', 'stated', 'state'], egressPast: 'said', egressPresent: 'says', egressBase: 'say', agentNoun: 'speaker', patientNoun: 'statement' },
  { root: 'ذ-ه-ب', englishForms: ['went', 'go', 'goes'], egressPast: 'went', egressPresent: 'goes', egressBase: 'go', agentNoun: 'goer', patientNoun: 'destination' },
  { root: 'د-خ-ل', englishForms: ['entered', 'enter', 'enters'], egressPast: 'entered', egressPresent: 'enters', egressBase: 'enter', agentNoun: 'entrant', patientNoun: 'entered place' },
  { root: 'خ-ر-ج', englishForms: ['exited', 'exit', 'exits', 'left', 'leave'], egressPast: 'exited', egressPresent: 'exits', egressBase: 'exit', agentNoun: 'departing one', patientNoun: 'output' },
  { root: 'س-أ-ل', englishForms: ['asked', 'ask', 'asks'], egressPast: 'asked', egressPresent: 'asks', egressBase: 'ask', agentNoun: 'asker', patientNoun: 'asked one' },
  { root: 'ر-د-د', englishForms: ['replied', 'reply', 'replies', 'answered', 'answer', 'responded'], egressPast: 'replied', egressPresent: 'replies', egressBase: 'reply', agentNoun: 'responder', patientNoun: 'response' },
  { root: 'ع-م-ل', englishForms: ['worked', 'work', 'works'], egressPast: 'worked', egressPresent: 'works', egressBase: 'work', agentNoun: 'worker', patientNoun: 'work' },
  { root: 'ش-ه-د', englishForms: ['witnessed', 'witness', 'saw', 'see', 'sees'], egressPast: 'witnessed', egressPresent: 'witnesses', egressBase: 'witness', agentNoun: 'witness', patientNoun: 'witnessed event' },
  { root: 'ح-ل-ل', englishForms: ['solved', 'solve', 'solves', 'analyzed', 'analyze'], egressPast: 'solved', egressPresent: 'solves', egressBase: 'solve', agentNoun: 'analyst', patientNoun: 'solved problem' },
  { root: 'ك-س-ر', englishForms: ['broke', 'break', 'breaks', 'broken', 'shattered', 'shatter'], egressPast: 'broke', egressPresent: 'breaks', egressBase: 'break', agentNoun: 'breaker', patientNoun: 'broken item' },
  { root: 'ن-ظ-ف', englishForms: ['cleaned', 'clean', 'cleans'], egressPast: 'cleaned', egressPresent: 'cleans', egressBase: 'clean', agentNoun: 'cleaner', patientNoun: 'cleaned item' },
  { root: 'غ-س-ل', englishForms: ['washed', 'wash', 'washes'], egressPast: 'washed', egressPresent: 'washes', egressBase: 'wash', agentNoun: 'washer', patientNoun: 'washed item' },
  { root: 'ح-ر-ق', englishForms: ['burned', 'burnt', 'burn', 'burns'], egressPast: 'burned', egressPresent: 'burns', egressBase: 'burn', agentNoun: 'burner', patientNoun: 'burned item' },
  { root: 'م-ل-أ', englishForms: ['filled', 'fill', 'fills'], egressPast: 'filled', egressPresent: 'fills', egressBase: 'fill', agentNoun: 'filler', patientNoun: 'filled container' },
  { root: 'ش-ح-ن', englishForms: ['charged', 'charge', 'charges'], egressPast: 'charged', egressPresent: 'charges', egressBase: 'charge', agentNoun: 'charger', patientNoun: 'charged device' },
  { root: 'ر-س-م', englishForms: ['painted', 'paint', 'paints', 'drew', 'draw', 'draws'], egressPast: 'painted', egressPresent: 'paints', egressBase: 'paint', agentNoun: 'painter', patientNoun: 'painted work' },
  { root: 'ق-ط-ع', englishForms: ['cut', 'cuts', 'severed', 'sever'], egressPast: 'cut', egressPresent: 'cuts', egressBase: 'cut', agentNoun: 'cutter', patientNoun: 'cut item' },
  { root: 'ج-ل-س', englishForms: ['sat', 'sit', 'sits', 'seated', 'seat'], egressPast: 'sat', egressPresent: 'sits', egressBase: 'sit', agentNoun: 'sitter', patientNoun: 'seated one' },
  { root: 'أ-ك-ل', englishForms: ['ate', 'eat', 'eats'], egressPast: 'ate', egressPresent: 'eats', egressBase: 'eat', agentNoun: 'eater', patientNoun: 'eaten food' },
  { root: 'ش-ر-ب', englishForms: ['drank', 'drink', 'drinks'], egressPast: 'drank', egressPresent: 'drinks', egressBase: 'drink', agentNoun: 'drinker', patientNoun: 'beverage' },
  { root: 'ق-ت-ل', englishForms: ['killed', 'kill', 'kills'], egressPast: 'killed', egressPresent: 'kills', egressBase: 'kill', agentNoun: 'killer', patientNoun: 'killed one' },
  { root: 'و-ص-ل', englishForms: ['conduct', 'conducts', 'conducted', 'connect', 'connects', 'connected'], egressPast: 'conducted', egressPresent: 'conducts', egressBase: 'conduct', agentNoun: 'conductor', patientNoun: 'conducted' },
  { root: 'ط-ي-ر', englishForms: ['fly', 'flies', 'flew'], egressPast: 'flew', egressPresent: 'flies', egressBase: 'fly', agentNoun: 'flyer', patientNoun: 'flown' },
  { root: 'م-ط-ر', englishForms: ['rain', 'rains', 'rained'], egressPast: 'rained', egressPresent: 'rains', egressBase: 'rain', agentNoun: 'rain', patientNoun: 'rained' },
  { root: 'س-ب-ح', englishForms: ['swim', 'swims', 'swam'], egressPast: 'swam', egressPresent: 'swims', egressBase: 'swim', agentNoun: 'swimmer', patientNoun: 'swum' },
  { root: 'ذ-و-ب', englishForms: ['melt', 'melts', 'melted'], egressPast: 'melted', egressPresent: 'melts', egressBase: 'melt', agentNoun: 'melter', patientNoun: 'melted' },
  { root: 'ج-م-د', englishForms: ['freeze', 'freezes', 'froze'], egressPast: 'froze', egressPresent: 'freezes', egressBase: 'freeze', agentNoun: 'freezer', patientNoun: 'frozen' },
  { root: 'غ-ل-ي', englishForms: ['boil', 'boils', 'boiled'], egressPast: 'boiled', egressPresent: 'boils', egressBase: 'boil', agentNoun: 'boiler', patientNoun: 'boiled' },
  { root: 'ن-ت-ج', englishForms: ['produce', 'produces', 'produced'], egressPast: 'produced', egressPresent: 'produces', egressBase: 'produce', agentNoun: 'producer', patientNoun: 'product' },
  { root: 'ع-ي-ش', englishForms: ['live', 'lives', 'lived'], egressPast: 'lived', egressPresent: 'lives', egressBase: 'live', agentNoun: 'living', patientNoun: 'lived' },
  { root: 'ن-م-و', englishForms: ['grow', 'grows', 'grew'], egressPast: 'grew', egressPresent: 'grows', egressBase: 'grow', agentNoun: 'grower', patientNoun: 'grown' },
];

/**
 * Expanded Bilingual Entities for English -> Arabic IR compilation (`uxBridge.ts`).
 */
export const EXPANDED_BILINGUAL_ENTITIES: BilingualEntityEntry[] = [
  { id: 'ahmed', englishAliases: ['ahmed', 'ahmad'], egressLabel: 'Ahmed', gender: 'M', definite: true, properSurface: 'أَحْمَد', diptote: true },
  { id: 'mohammed', englishAliases: ['mohammed', 'muhammad', 'mohamed'], egressLabel: 'Mohammed', gender: 'M', definite: true, properSurface: 'مُحَمَّد' },
  { id: 'ali', englishAliases: ['ali'], egressLabel: 'Ali', gender: 'M', definite: true, properSurface: 'عَلِي' },
  { id: 'khalid', englishAliases: ['khalid', 'khaled'], egressLabel: 'Khalid', gender: 'M', definite: true, properSurface: 'خَالِد' },
  { id: 'omar', englishAliases: ['omar', 'umar'], egressLabel: 'Omar', gender: 'M', definite: true, properSurface: 'عُمَر', diptote: true },
  { id: 'fatima', englishAliases: ['fatima', 'fatimah'], egressLabel: 'Fatima', gender: 'F', definite: true, properSurface: 'فَاطِمَة', diptote: true },
  { id: 'sarah', englishAliases: ['sarah', 'sara'], egressLabel: 'Sarah', gender: 'F', definite: true, properSurface: 'سَارَة', diptote: true },
  { id: 'maryam', englishAliases: ['maryam', 'mariam'], egressLabel: 'Maryam', gender: 'F', definite: true, properSurface: 'مَرْيَم', diptote: true },
  { id: 'layla', englishAliases: ['layla', 'leila'], egressLabel: 'Layla', gender: 'F', definite: true, properSurface: 'لَيْلَى' },
  { id: 'cairo', englishAliases: ['cairo'], egressLabel: 'Cairo', gender: 'F', definite: true, properSurface: 'الْقَاهِرَة' },
  { id: 'riyadh', englishAliases: ['riyadh'], egressLabel: 'Riyadh', gender: 'M', definite: true, properSurface: 'الرِّيَاض' },
  { id: 'dubai', englishAliases: ['dubai'], egressLabel: 'Dubai', gender: 'F', definite: true, properSurface: 'دُبَي', diptote: true },
  { id: 'beirut', englishAliases: ['beirut'], egressLabel: 'Beirut', gender: 'F', definite: true, properSurface: 'بَيْرُوت', diptote: true },
  { id: 'amman', englishAliases: ['amman'], egressLabel: 'Amman', gender: 'F', definite: true, properSurface: 'عَمَّان', diptote: true },
  { id: 'doha', englishAliases: ['doha'], egressLabel: 'Doha', gender: 'F', definite: true, properSurface: 'الدَّوْحَة' },
  { id: 'london', englishAliases: ['london'], egressLabel: 'London', gender: 'F', definite: true, properSurface: 'لَنْدَن', diptote: true },
  { id: 'manager', englishAliases: ['manager', 'the manager', 'a manager', 'director', 'the director'], egressLabel: 'the manager', egressIndefinite: 'a manager', gender: 'M', definite: true, properSurface: 'مُدِير', isCommon: true },
  { id: 'client', englishAliases: ['client', 'the client', 'a client', 'customer', 'the customer'], egressLabel: 'the client', egressIndefinite: 'a client', gender: 'M', definite: true, properSurface: 'عَمِيل', isCommon: true },
  { id: 'engineer', englishAliases: ['engineer', 'the engineer', 'an engineer'], egressLabel: 'the engineer', egressIndefinite: 'an engineer', gender: 'M', definite: true, properSurface: 'مُهَنْدِس', isCommon: true },
  { id: 'doctor', englishAliases: ['doctor', 'the doctor', 'a doctor', 'physician'], egressLabel: 'the doctor', egressIndefinite: 'a doctor', gender: 'M', definite: true, properSurface: 'طَبِيب', isCommon: true },
  { id: 'employee', englishAliases: ['employee', 'the employee', 'an employee', 'staff'], egressLabel: 'the employee', egressIndefinite: 'an employee', gender: 'M', definite: true, properSurface: 'مُوَظَّف', isCommon: true },
  { id: 'friend', englishAliases: ['friend', 'the friend', 'a friend'], egressLabel: 'the friend', egressIndefinite: 'a friend', gender: 'M', definite: true, properSurface: 'صَدِيق', isCommon: true },
  { id: 'company', englishAliases: ['company', 'the company', 'a company', 'firm'], egressLabel: 'the company', egressIndefinite: 'a company', gender: 'F', definite: true, properSurface: 'شَرِكَة', isCommon: true },
  { id: 'contract', englishAliases: ['contract', 'the contract', 'a contract', 'agreement'], egressLabel: 'the contract', egressIndefinite: 'a contract', gender: 'M', definite: true, properSurface: 'عَقْد', isCommon: true },
  { id: 'report', englishAliases: ['report', 'the report', 'a report'], egressLabel: 'the report', egressIndefinite: 'a report', gender: 'M', definite: true, properSurface: 'تَقْرِير', isCommon: true },
  { id: 'letter', englishAliases: ['letter', 'the letter', 'a letter', 'message', 'the message', 'a message', 'email', 'the email', 'an email'], egressLabel: 'the letter', egressIndefinite: 'a letter', gender: 'F', definite: true, properSurface: 'رِسَالَة', isCommon: true },
  { id: 'project', englishAliases: ['project', 'the project', 'a project'], egressLabel: 'the project', egressIndefinite: 'a project', gender: 'M', definite: true, properSurface: 'مَشْرُوع', isCommon: true },
  { id: 'invoice', englishAliases: ['invoice', 'the invoice', 'an invoice', 'bill'], egressLabel: 'the invoice', egressIndefinite: 'an invoice', gender: 'F', definite: true, properSurface: 'فَاتُورَة', isCommon: true },
  { id: 'payment', englishAliases: ['payment', 'the payment', 'a payment'], egressLabel: 'the payment', egressIndefinite: 'a payment', gender: 'F', definite: true, properSurface: 'دُفْعَة', isCommon: true },
  { id: 'meeting', englishAliases: ['meeting', 'the meeting', 'a meeting'], egressLabel: 'the meeting', egressIndefinite: 'a meeting', gender: 'M', definite: true, properSurface: 'اِجْتِمَاع', isCommon: true },
  { id: 'plan', englishAliases: ['plan', 'the plan', 'a plan'], egressLabel: 'the plan', egressIndefinite: 'a plan', gender: 'F', definite: true, properSurface: 'خُطَّة', isCommon: true },
  { id: 'hospital', englishAliases: ['hospital', 'the hospital', 'a hospital'], egressLabel: 'the hospital', egressIndefinite: 'a hospital', gender: 'M', definite: true, properSurface: 'مُسْتَشْفَى', isCommon: true },
  { id: 'office', englishAliases: ['office', 'the office', 'an office', 'desk'], egressLabel: 'the office', egressIndefinite: 'an office', gender: 'M', definite: true, properSurface: 'مَكْتَب', isCommon: true },
  { id: 'house', englishAliases: ['house', 'the house', 'a house', 'home', 'the home'], egressLabel: 'the house', egressIndefinite: 'a house', gender: 'M', definite: true, properSurface: 'بَيْت', isCommon: true },
  { id: 'school', englishAliases: ['school', 'the school', 'a school'], egressLabel: 'the school', egressIndefinite: 'a school', gender: 'F', definite: true, properSurface: 'مَدْرَسَة', isCommon: true },
  { id: 'university', englishAliases: ['university', 'the university', 'a university'], egressLabel: 'the university', egressIndefinite: 'a university', gender: 'F', definite: true, properSurface: 'جَامِعَة', isCommon: true },
  { id: 'book', englishAliases: ['book', 'the book', 'a book'], egressLabel: 'the book', egressIndefinite: 'a book', gender: 'M', definite: true, root: 'ك-ت-ب', pattern: 'فِعَال' },
  { id: 'teacher', englishAliases: ['teacher', 'the teacher', 'a teacher'], egressLabel: 'the teacher', egressIndefinite: 'a teacher', gender: 'M', definite: true, properSurface: 'مُعَلِّم', isCommon: true },
  { id: 'complaint', englishAliases: ['complaint', 'the complaint', 'a complaint'], egressLabel: 'the complaint', egressIndefinite: 'a complaint', gender: 'F', definite: true, properSurface: 'شَكْوَى', isCommon: true },
  { id: 'zayd', englishAliases: ['zayd', 'zaid'], egressLabel: 'Zayd', gender: 'M', definite: true, properSurface: 'زَيْد' },
  { id: 'tariq', englishAliases: ['tariq', 'tarek'], egressLabel: 'Tariq', gender: 'M', definite: true, properSurface: 'طَارِق' },
  { id: 'salim', englishAliases: ['salim', 'saleem'], egressLabel: 'Salim', gender: 'M', definite: true, properSurface: 'سَالِم' },
  { id: 'amr', englishAliases: ['amr'], egressLabel: 'Amr', gender: 'M', definite: true, properSurface: 'عَمْرُو' },
  { id: 'saeed', englishAliases: ['saeed', 'said'], egressLabel: 'Saeed', gender: 'M', definite: true, properSurface: 'سَعِيد' },
  { id: 'yusuf', englishAliases: ['yusuf', 'youssef', 'joseph'], egressLabel: 'Yusuf', gender: 'M', definite: true, properSurface: 'يُوسُف', diptote: true },
  { id: 'hasan', englishAliases: ['hasan', 'hassan'], egressLabel: 'Hasan', gender: 'M', definite: true, properSurface: 'حَسَن' },
  { id: 'hind', englishAliases: ['hind'], egressLabel: 'Hind', gender: 'F', definite: true, properSurface: 'هِنْد' },
  { id: 'zaynab', englishAliases: ['zaynab', 'zeinab'], egressLabel: 'Zaynab', gender: 'F', definite: true, properSurface: 'زَيْنَب', diptote: true },
  { id: 'noura', englishAliases: ['noura', 'noora', 'nora'], egressLabel: 'Noura', gender: 'F', definite: true, properSurface: 'نُورَة', diptote: true },
  { id: 'aisha', englishAliases: ['aisha', 'aysha'], egressLabel: 'Aisha', gender: 'F', definite: true, properSurface: 'عَائِشَة', diptote: true },
  { id: 'door', englishAliases: ['door', 'the door', 'a door'], egressLabel: 'the door', egressIndefinite: 'a door', gender: 'M', definite: true, properSurface: 'بَاب', isCommon: true },
  { id: 'glass', englishAliases: ['glass', 'the glass', 'a glass'], egressLabel: 'the glass', egressIndefinite: 'a glass', gender: 'M', definite: true, properSurface: 'زُجَاج', isCommon: true },
  { id: 'room', englishAliases: ['room', 'the room', 'a room', 'bedroom', 'the bedroom'], egressLabel: 'the room', egressIndefinite: 'a room', gender: 'F', definite: true, properSurface: 'غُرْفَة', isCommon: true },
  { id: 'car', englishAliases: ['car', 'the car', 'a car', 'vehicle', 'the vehicle'], egressLabel: 'the car', egressIndefinite: 'a car', gender: 'F', definite: true, properSurface: 'سَيَّارَة', isCommon: true },
  { id: 'window', englishAliases: ['window', 'the window', 'a window'], egressLabel: 'the window', egressIndefinite: 'a window', gender: 'F', definite: true, properSurface: 'نَافِذَة', isCommon: true },
  { id: 'cup', englishAliases: ['cup', 'the cup', 'a cup'], egressLabel: 'the cup', egressIndefinite: 'a cup', gender: 'M', definite: true, properSurface: 'كُوب', isCommon: true },
  { id: 'paper', englishAliases: ['paper', 'the paper', 'a paper'], egressLabel: 'the paper', egressIndefinite: 'a paper', gender: 'M', definite: true, properSurface: 'وَرَق', isCommon: true },
  { id: 'news', englishAliases: ['news', 'the news'], egressLabel: 'the news', egressIndefinite: 'news', gender: 'M', definite: true, properSurface: 'خَبَر', isCommon: true },
  { id: 'key', englishAliases: ['key', 'the key', 'a key'], egressLabel: 'the key', egressIndefinite: 'a key', gender: 'M', definite: true, properSurface: 'مِفْتَاح', isCommon: true },
  { id: 'apple', englishAliases: ['apple', 'the apple', 'an apple'], egressLabel: 'the apple', egressIndefinite: 'an apple', gender: 'F', definite: true, properSurface: 'تُفَّاحَة', isCommon: true },
  { id: 'device', englishAliases: ['device', 'the device', 'a device'], egressLabel: 'the device', egressIndefinite: 'a device', gender: 'M', definite: true, properSurface: 'جِهَاز', isCommon: true },
  { id: 'battery', englishAliases: ['battery', 'the battery', 'a battery'], egressLabel: 'the battery', egressIndefinite: 'a battery', gender: 'F', definite: true, properSurface: 'بَطَّارِيَّة', isCommon: true },
  { id: 'painting', englishAliases: ['painting', 'the painting', 'a painting', 'picture', 'the picture'], egressLabel: 'the painting', egressIndefinite: 'a painting', gender: 'F', definite: true, properSurface: 'لَوْحَة', isCommon: true },
  { id: 'secret', englishAliases: ['secret', 'the secret', 'a secret'], egressLabel: 'the secret', egressIndefinite: 'a secret', gender: 'M', definite: true, properSurface: 'سِرّ', isCommon: true },
  { id: 'metal', englishAliases: ['metal', 'metals', 'the metal', 'a metal'], egressLabel: 'the metal', egressIndefinite: 'a metal', gender: 'M', definite: true, properSurface: 'مَعْدِن', isCommon: true },
  { id: 'copper', englishAliases: ['copper', 'the copper'], egressLabel: 'copper', egressIndefinite: 'copper', gender: 'M', definite: true, properSurface: 'نُحَاس', isCommon: true },
  { id: 'gold', englishAliases: ['gold', 'the gold'], egressLabel: 'gold', egressIndefinite: 'gold', gender: 'M', definite: true, properSurface: 'ذَهَب', isCommon: true },
  { id: 'silver', englishAliases: ['silver', 'the silver'], egressLabel: 'silver', egressIndefinite: 'silver', gender: 'F', definite: true, properSurface: 'فِضَّة', isCommon: true },
  { id: 'iron', englishAliases: ['iron', 'the iron'], egressLabel: 'iron', egressIndefinite: 'iron', gender: 'M', definite: true, properSurface: 'حَدِيد', isCommon: true },
  { id: 'electricity', englishAliases: ['electricity', 'the electricity'], egressLabel: 'electricity', egressIndefinite: 'electricity', gender: 'F', definite: true, properSurface: 'كَهْرَبَاء', isCommon: true },
  { id: 'bird', englishAliases: ['bird', 'birds', 'the bird', 'a bird'], egressLabel: 'the bird', egressIndefinite: 'a bird', gender: 'M', definite: true, properSurface: 'طَائِر', isCommon: true },
  { id: 'eagle', englishAliases: ['eagle', 'eagles', 'the eagle', 'an eagle'], egressLabel: 'the eagle', egressIndefinite: 'an eagle', gender: 'M', definite: true, properSurface: 'نَسْر', isCommon: true },
  { id: 'hawk', englishAliases: ['hawk', 'falcon', 'the hawk', 'a hawk'], egressLabel: 'the hawk', egressIndefinite: 'a hawk', gender: 'M', definite: true, properSurface: 'صَقْر', isCommon: true },
  { id: 'fish', englishAliases: ['fish', 'fishes', 'the fish', 'a fish'], egressLabel: 'the fish', egressIndefinite: 'a fish', gender: 'F', definite: true, properSurface: 'سَمَكَة', isCommon: true },
  { id: 'whale', englishAliases: ['whale', 'whales', 'the whale', 'a whale'], egressLabel: 'the whale', egressIndefinite: 'a whale', gender: 'M', definite: true, properSurface: 'حُوت', isCommon: true },
  { id: 'mammal', englishAliases: ['mammal', 'mammals', 'the mammal', 'a mammal'], egressLabel: 'the mammal', egressIndefinite: 'a mammal', gender: 'M', definite: true, properSurface: 'ثَدْيِي', isCommon: true },
  { id: 'animal', englishAliases: ['animal', 'animals', 'the animal', 'an animal'], egressLabel: 'the animal', egressIndefinite: 'an animal', gender: 'M', definite: true, properSurface: 'حَيَوَان', isCommon: true },
  { id: 'plant', englishAliases: ['plant', 'plants', 'the plant', 'a plant'], egressLabel: 'the plant', egressIndefinite: 'a plant', gender: 'M', definite: true, properSurface: 'نَبَات', isCommon: true },
  { id: 'tree', englishAliases: ['tree', 'trees', 'the tree', 'a tree'], egressLabel: 'the tree', egressIndefinite: 'a tree', gender: 'F', definite: true, properSurface: 'شَجَرَة', isCommon: true },
  { id: 'planet', englishAliases: ['planet', 'planets', 'the planet', 'a planet'], egressLabel: 'the planet', egressIndefinite: 'a planet', gender: 'M', definite: true, properSurface: 'كَوْكَب', isCommon: true },
  { id: 'mars', englishAliases: ['mars'], egressLabel: 'Mars', gender: 'M', definite: true, properSurface: 'الْمِرِّيخ' },
  { id: 'star', englishAliases: ['star', 'stars', 'the star', 'a star'], egressLabel: 'the star', egressIndefinite: 'a star', gender: 'M', definite: true, properSurface: 'نَجْم', isCommon: true },
  { id: 'sun', englishAliases: ['sun', 'the sun'], egressLabel: 'the sun', egressIndefinite: 'a sun', gender: 'F', definite: true, properSurface: 'شَمْس', isCommon: true },
  { id: 'moon', englishAliases: ['moon', 'the moon'], egressLabel: 'the moon', egressIndefinite: 'a moon', gender: 'M', definite: true, properSurface: 'قَمَر', isCommon: true },
  { id: 'earth', englishAliases: ['earth', 'the earth'], egressLabel: 'the earth', egressIndefinite: 'earth', gender: 'F', definite: true, properSurface: 'أَرْض', isCommon: true },
  { id: 'water', englishAliases: ['water', 'the water'], egressLabel: 'water', egressIndefinite: 'water', gender: 'M', definite: true, properSurface: 'مَاء', isCommon: true },
  { id: 'fire', englishAliases: ['fire', 'the fire'], egressLabel: 'fire', egressIndefinite: 'fire', gender: 'F', definite: true, properSurface: 'نَار', isCommon: true },
  { id: 'ice', englishAliases: ['ice', 'the ice'], egressLabel: 'ice', egressIndefinite: 'ice', gender: 'M', definite: true, properSurface: 'جَلِيد', isCommon: true },
  { id: 'rain', englishAliases: ['rain', 'the rain'], egressLabel: 'rain', egressIndefinite: 'rain', gender: 'M', definite: true, properSurface: 'مَطَر', isCommon: true },
  { id: 'street', englishAliases: ['street', 'streets', 'the street', 'a street'], egressLabel: 'the street', egressIndefinite: 'a street', gender: 'M', definite: true, properSurface: 'شَارِع', isCommon: true },
  { id: 'road', englishAliases: ['road', 'roads', 'the road', 'a road'], egressLabel: 'the road', egressIndefinite: 'a road', gender: 'M', definite: true, properSurface: 'طَرِيق', isCommon: true },
  { id: 'oxygen', englishAliases: ['oxygen', 'the oxygen'], egressLabel: 'oxygen', egressIndefinite: 'oxygen', gender: 'M', definite: true, properSurface: 'أُكْسُجِين', isCommon: true },
  { id: 'heat', englishAliases: ['heat', 'the heat'], egressLabel: 'heat', egressIndefinite: 'heat', gender: 'F', definite: true, properSurface: 'حَرَارَة', isCommon: true },
  { id: 'light', englishAliases: ['light', 'the light'], egressLabel: 'light', egressIndefinite: 'light', gender: 'M', definite: true, properSurface: 'ضَوْء', isCommon: true },
  { id: 'reptile', englishAliases: ['reptile', 'reptiles', 'the reptile', 'a reptile'], egressLabel: 'the reptile', egressIndefinite: 'a reptile', gender: 'M', definite: true, properSurface: 'زَاحِف', isCommon: true },
  { id: 'snake', englishAliases: ['snake', 'snakes', 'the snake', 'a snake'], egressLabel: 'the snake', egressIndefinite: 'a snake', gender: 'M', definite: true, properSurface: 'ثُعْبَان', isCommon: true },
  { id: 'lion', englishAliases: ['lion', 'lions', 'the lion', 'a lion'], egressLabel: 'the lion', egressIndefinite: 'a lion', gender: 'M', definite: true, properSurface: 'أَسَد', isCommon: true },
  { id: 'cat', englishAliases: ['cat', 'cats', 'the cat', 'a cat'], egressLabel: 'the cat', egressIndefinite: 'a cat', gender: 'M', definite: true, properSurface: 'قِطّ', isCommon: true },
  { id: 'dog', englishAliases: ['dog', 'dogs', 'the dog', 'a dog'], egressLabel: 'the dog', egressIndefinite: 'a dog', gender: 'M', definite: true, properSurface: 'كَلْب', isCommon: true },
  { id: 'horse', englishAliases: ['horse', 'horses', 'the horse', 'a horse'], egressLabel: 'the horse', egressIndefinite: 'a horse', gender: 'M', definite: true, properSurface: 'حِصَان', isCommon: true },
];

/**
 * Rich bilingual dictionary entries (for fast bidirectional lookup, glosses, plurals, and examples).
 */
export const BILINGUAL_DICTIONARY_ENTRIES: DictionaryRichEntry[] = [
  { id: 'd-salam', root: 'س-ل-م', arabicSurface: 'سَلَامٌ', pos: 'N', englishGlosses: ['peace', 'greeting', 'hello', 'salutation', 'safety'], domain: 'core', exampleArabic: 'السَّلَامُ عَلَيْكُمْ وَرَحْمَةُ اللَّهِ', exampleEnglish: 'Peace and greetings be upon you.' },
  { id: 'd-tahiyya', root: 'ح-ي-ي', arabicSurface: 'تَحِيَّةٌ', arabicPlural: 'تَحِيَّاتٌ', pos: 'N', englishGlosses: ['greeting', 'regards', 'salutation', 'welcome'], domain: 'correspondence', exampleArabic: 'تَحِيَّةً طَيِّبَةً وَبَعْدُ', exampleEnglish: 'Kind regards and greetings.' },
  { id: 'd-kitab', root: 'ك-ت-ب', arabicSurface: 'كِتَابٌ', arabicPlural: 'كُتُبٌ', pos: 'N', englishGlosses: ['book', 'letter', 'document', 'writing', 'write'], domain: 'core', exampleArabic: 'كَتَبَ الطَّالِبُ الدَّرْسَ', exampleEnglish: 'The student wrote the lesson.' },
  { id: 'd-maktab', root: 'ك-ت-ب', arabicSurface: 'مَكْتَبٌ', arabicPlural: 'مَكَاتِبُ', pos: 'N', englishGlosses: ['office', 'desk', 'bureau'], domain: 'business', exampleArabic: 'الْمُدِيرُ فِي الْمَكْتَبِ', exampleEnglish: 'The manager is in the office.' },
  { id: 'd-risala', root: 'ر-س-ل', arabicSurface: 'رِسَالَةٌ', arabicPlural: 'رَسَائِلُ', pos: 'N', englishGlosses: ['letter', 'message', 'email', 'correspondence', 'send'], domain: 'correspondence', exampleArabic: 'أَرْسَلَ الْمُدِيرُ الرِّسَالَةَ', exampleEnglish: 'The manager sent the letter.' },
  { id: 'd-khitab', root: 'خ-ط-ب', arabicSurface: 'خِطَابٌ', arabicPlural: 'خِطَابَاتٌ', pos: 'N', englishGlosses: ['official letter', 'speech', 'address', 'memo'], domain: 'correspondence', exampleArabic: 'خِطَابٌ رَسْمِيٌّ إِلَى الْعَمِيلِ', exampleEnglish: 'An official letter to the client.' },
  { id: 'd-aqd', root: 'ع-ق-د', arabicSurface: 'عَقْدٌ', arabicPlural: 'عُقُودٌ', pos: 'N', englishGlosses: ['contract', 'agreement', 'covenant', 'bind'], domain: 'legal', exampleArabic: 'وَقَّعَ الْعَمِيلُ الْعَقْدَ', exampleEnglish: 'The client signed the contract.' },
  { id: 'd-mashru', root: 'ش-ر-ع', arabicSurface: 'مَشْرُوعٌ', arabicPlural: 'مَشَارِيعُ', pos: 'N', englishGlosses: ['project', 'enterprise', 'plan', 'lawful'], domain: 'engineering', exampleArabic: 'تَسْلِيمُ الْمَشْرُوعِ فِي الْمَوْعِدِ', exampleEnglish: 'Project delivery on schedule.' },
  { id: 'd-taqrir', root: 'ق-ر-ر', arabicSurface: 'تَقْرِيرٌ', arabicPlural: 'تَقَارِيرُ', pos: 'N', englishGlosses: ['report', 'decision', 'brief', 'statement'], domain: 'business', exampleArabic: 'رَاجَعَ الْمُدِيرُ التَّقْرِيرَ', exampleEnglish: 'The manager reviewed the report.' },
  { id: 'd-mujtahid', root: 'ج-ه-د', arabicSurface: 'مُجْتَهِدٌ', arabicPlural: 'مُجْتَهِدُونَ', pos: 'ADJ', englishGlosses: ['diligent', 'hardworking', 'industrious', 'striving'], domain: 'academic', exampleArabic: 'كَانَ الطَّالِبُ مُجْتَهِدًا', exampleEnglish: 'The student was diligent.' },
  { id: 'd-ilm', root: 'ع-ل-م', arabicSurface: 'عِلْمٌ', arabicPlural: 'عُلُومٌ', pos: 'N', englishGlosses: ['knowledge', 'science', 'know', 'scholar', 'learn'], domain: 'academic', exampleArabic: 'عَلِمَ الطَّالِبُ الدَّرْسَ', exampleEnglish: 'The student knew the lesson.' },
  { id: 'd-talib', root: 'ط-ل-ب', arabicSurface: 'طَالِبٌ', arabicPlural: 'طُلَّابٌ', pos: 'N', englishGlosses: ['student', 'seeker', 'applicant', 'request'], domain: 'academic', exampleArabic: 'الطُّلَّابُ مُجْتَهِدُونَ', exampleEnglish: 'The students are diligent.' },
  { id: 'd-dars', root: 'د-ر-س', arabicSurface: 'دَرْسٌ', arabicPlural: 'دُرُوسٌ', pos: 'N', englishGlosses: ['lesson', 'study', 'course', 'lecture'], domain: 'academic', exampleArabic: 'قَرَأَ الطَّالِبُ الدَّرْسَ', exampleEnglish: 'The student read the lesson.' },
  { id: 'd-shukr', root: 'ش-ك-ر', arabicSurface: 'شُكْرٌ', pos: 'N', englishGlosses: ['thanks', 'thank', 'gratitude', 'appreciation'], domain: 'correspondence', exampleArabic: 'شُكْرًا جَزِيلًا لِتَعَاوُنِكُمْ', exampleEnglish: 'Thank you very much for your cooperation.' },
  { id: 'd-udhr', root: 'ع-ذ-ر', arabicSurface: 'اِعْتِذَارٌ', pos: 'N', englishGlosses: ['apology', 'apologize', 'excuse', 'regret'], domain: 'correspondence', exampleArabic: 'نَعْتَذِرُ عَنِ التَّأْخِيرِ', exampleEnglish: 'We apologize for the delay.' },
  { id: 'd-muwafaqa', root: 'و-ف-ق', arabicSurface: 'مُوَافَقَةٌ', pos: 'N', englishGlosses: ['approval', 'approve', 'consent', 'agreement', 'agree'], domain: 'business', exampleArabic: 'وَافَقَ الْمُدِيرُ عَلَى الْخُطَّةِ', exampleEnglish: 'The manager approved the plan.' },
  { id: 'd-rafd', root: 'ر-ف-ض', arabicSurface: 'رَفْضٌ', pos: 'N', englishGlosses: ['rejection', 'reject', 'decline', 'refusal'], domain: 'business', exampleArabic: 'رَفَضَ الْمُدِيرُ التَّأْخِيرَ', exampleEnglish: 'The manager rejected the delay.' },
  { id: 'd-fatura', root: 'ح-س-ب', arabicSurface: 'فَاتُورَةٌ', arabicPlural: 'فَوَاتِيرُ', pos: 'N', englishGlosses: ['invoice', 'bill', 'statement', 'account'], domain: 'business', exampleArabic: 'دَفَعَ الْعَمِيلُ الْفَاتُورَةَ', exampleEnglish: 'The client paid the invoice.' },
  { id: 'd-ijtima', root: 'ج-م-ع', arabicSurface: 'اِجْتِمَاعٌ', arabicPlural: 'اِجْتِمَاعَاتٌ', pos: 'N', englishGlosses: ['meeting', 'assembly', 'gathering', 'conference'], domain: 'correspondence', exampleArabic: 'حَضَرَ الْمُهَنْدِسُ الاِجْتِمَاعَ', exampleEnglish: 'The engineer attended the meeting.' },
  { id: 'd-mawid', root: 'و-ع-د', arabicSurface: 'مَوْعِدٌ', arabicPlural: 'مَوَاعِيدُ', pos: 'N', englishGlosses: ['deadline', 'appointment', 'schedule', 'date', 'promise'], domain: 'correspondence', exampleArabic: 'الاِلْتِزَامُ بِالْمَوْعِدِ الْمُحَدَّدِ', exampleEnglish: 'Commitment to the scheduled deadline.' },
  { id: 'd-mudir', root: 'د-و-ر', arabicSurface: 'مُدِيرٌ', arabicPlural: 'مُدَرَاءُ', pos: 'N', englishGlosses: ['manager', 'director', 'executive', 'head'], domain: 'business', exampleArabic: 'أَرْسَلَ الْمُدِيرُ التَّقْرِيرَ', exampleEnglish: 'The manager sent the report.' },
  { id: 'd-muhandis', root: 'ص-م-م', arabicSurface: 'مُهَنْدِسٌ', arabicPlural: 'مُهَنْدِسُونَ', pos: 'N', englishGlosses: ['engineer', 'architect', 'designer'], domain: 'engineering', exampleArabic: 'رَاجَعَ الْمُهَنْدِسُ الْمُوَاصَفَاتِ', exampleEnglish: 'The engineer reviewed the specifications.' },
  { id: 'd-tabib', root: 'ط-ب-ب', arabicSurface: 'طَبِيبٌ', arabicPlural: 'أَطِبَّاءُ', pos: 'N', englishGlosses: ['doctor', 'physician', 'medic'], domain: 'everyday', exampleArabic: 'الطَّبِيبُ فِي الْمُسْتَشْفَى', exampleEnglish: 'The doctor is in the hospital.' },
  { id: 'd-mustashfa', root: 'ش-ف-ي', arabicSurface: 'مُسْتَشْفَى', arabicPlural: 'مُسْتَشْفَيَاتٌ', pos: 'N', englishGlosses: ['hospital', 'clinic', 'medical center'], domain: 'everyday', exampleArabic: 'زَارَ الطَّبِيبُ الْمُسْتَشْفَى', exampleEnglish: 'The doctor visited the hospital.' },
  { id: 'd-istakhraja', root: 'خ-ر-ج', arabicSurface: 'اِسْتَخْرَجَ', pos: 'V', englishGlosses: ['extract', 'extracted', 'derive', 'output', 'exit'], domain: 'engineering', exampleArabic: 'اِسْتَخْرَجَ الْمُهَنْدِسُ النَّتِيجَةَ', exampleEnglish: 'The engineer extracted the result.' },
  { id: 'd-fahima', root: 'ف-ه-م', arabicSurface: 'فَهِمَ', pos: 'V', englishGlosses: ['understand', 'understood', 'comprehend', 'grasp'], domain: 'core', exampleArabic: 'فَهِمَ الطَّالِبُ الدَّرْسَ', exampleEnglish: 'The student understood the lesson.' },
  { id: 'd-qaraa', root: 'ق-ر-أ', arabicSurface: 'قَرَأَ', pos: 'V', englishGlosses: ['read', 'recite', 'peruse'], domain: 'core', exampleArabic: 'قَرَأَ الطَّالِبُ الْكِتَابَ', exampleEnglish: 'The student read the book.' },
  { id: 'd-dafa', root: 'د-ف-ع', arabicSurface: 'دَفَعَ', pos: 'V', englishGlosses: ['pay', 'paid', 'payment', 'settle', 'push'], domain: 'business', exampleArabic: 'دَفَعَ الْعَمِيلُ الدُّفْعَةَ', exampleEnglish: 'The client paid the payment.' },
  { id: 'd-takhir', root: 'أ-خ-ر', arabicSurface: 'تَأْخِيرٌ', pos: 'N', englishGlosses: ['delay', 'late', 'postponement', 'overdue'], domain: 'legal', exampleArabic: 'إِذَا تَأَخَّرَ الْمُقَاوِلُ وَجَبَ الْخَصْمُ', exampleEnglish: 'If the contractor is delayed, a deduction is mandatory.' },
  { id: 'd-khasm', root: 'خ-ص-م', arabicSurface: 'خَصْمٌ', arabicPlural: 'خُصُومَاتٌ', pos: 'N', englishGlosses: ['deduction', 'penalty', 'discount', 'opponent'], domain: 'legal', exampleArabic: 'وَجَبَ الْخَصْمُ عِنْدَ التَّأْخِيرِ', exampleEnglish: 'A deduction applies upon delay.' },
  { id: 'd-jawda', root: 'ج-و-د', arabicSurface: 'جَوْدَةٌ', pos: 'N', englishGlosses: ['quality', 'excellence', 'standard', 'good'], domain: 'engineering', exampleArabic: 'مُرَاقَبَةُ جَوْدَةِ الْمَشْرُوعِ', exampleEnglish: 'Project quality control.' },
  { id: 'd-sharika', root: 'ش-ر-ك', arabicSurface: 'شَرِكَةٌ', arabicPlural: 'شَرِكَاتٌ', pos: 'N', englishGlosses: ['company', 'corporation', 'firm', 'partnership'], domain: 'business', exampleArabic: 'تَعَاوُنٌ بَيْنَ الشَّرِكَاتِ', exampleEnglish: 'Cooperation between companies.' },
  { id: 'd-sadiq', root: 'ص-د-ق', arabicSurface: 'صَدِيقٌ', arabicPlural: 'أَصْدِقَاءُ', pos: 'N', englishGlosses: ['friend', 'companion', 'honest', 'truthful'], domain: 'everyday', exampleArabic: 'زَارَ الصَّدِيقُ الْبَيْتَ', exampleEnglish: 'The friend visited the house.' },
  { id: 'd-bayt', root: 'ب-ي-ت', arabicSurface: 'بَيْتٌ', arabicPlural: 'بُيُوتٌ', pos: 'N', englishGlosses: ['house', 'home', 'residence', 'verse'], domain: 'everyday', exampleArabic: 'الْأُسْرَةُ فِي الْبَيْتِ', exampleEnglish: 'The family is at home.' },
  { id: 'd-waqt', root: 'و-ق-ت', arabicSurface: 'وَقْتٌ', arabicPlural: 'أَوْقَاتٌ', pos: 'N', englishGlosses: ['time', 'timing', 'period', 'schedule'], domain: 'everyday', exampleArabic: 'الْوَقْتُ ثَمِينٌ', exampleEnglish: 'Time is valuable.' },
  { id: 'd-qalam', root: 'ق-ل-م', arabicSurface: 'قَلَمٌ', arabicPlural: 'أَقْلَامٌ', pos: 'N', englishGlosses: ['pen', 'pencil', 'stylus'], domain: 'everyday', exampleArabic: 'كَتَبَ بِالْقَلَمِ', exampleEnglish: 'He wrote with the pen.' },
  { id: 'd-aman', root: 'أ-م-ن', arabicSurface: 'أَمَانٌ', pos: 'N', englishGlosses: ['security', 'safety', 'trust', 'faithfulness'], domain: 'core', exampleArabic: 'فِي أَمَانِ اللَّهِ', exampleEnglish: 'In safe keeping (farewell).' },
  { id: 'd-khidma', root: 'خ-د-م', arabicSurface: 'خِدْمَةٌ', arabicPlural: 'خَدَمَاتٌ', pos: 'N', englishGlosses: ['service', 'assistance', 'serve'], domain: 'business', exampleArabic: 'تَقْدِيمُ خِدْمَةٍ مُمْتَازَةٍ', exampleEnglish: 'Delivering an excellent service.' },
  { id: 'd-hall', root: 'ح-ل-ل', arabicSurface: 'تَحْلِيلٌ', arabicPlural: 'تَحَالِيلُ', pos: 'N', englishGlosses: ['analysis', 'analyze', 'analyse', 'solution', 'solve', 'resolve'], domain: 'engineering', exampleArabic: 'تَحْلِيلُ الْمُشْكِلَةِ بِالْمَنْطِقِ', exampleEnglish: 'Analyzing the problem with logic.' },
  { id: 'd-khutta', root: 'خ-ط-ط', arabicSurface: 'خُطَّةٌ', arabicPlural: 'خُطَطٌ', pos: 'N', englishGlosses: ['plan', 'strategy', 'schedule', 'blueprint'], domain: 'business', exampleArabic: 'خُطَّةُ تَنْفِيذِ الْمَشْرُوعِ', exampleEnglish: 'Project execution plan.' },
  { id: 'd-shakwa', root: 'ش-ك-و', arabicSurface: 'شَكْوَى', arabicPlural: 'شَكَاوَى', pos: 'N', englishGlosses: ['complaint', 'grievance', 'claim'], domain: 'correspondence', exampleArabic: 'تَقْدِيمُ شَكْوَى رَسْمِيَّةٍ', exampleEnglish: 'Submitting a formal complaint.' },
  // General-reasoning foundational concepts (nature, human, mind, language, logic, machines)
  { id: 'd-rih', root: 'ر-ي-ح', arabicSurface: 'رِيحٌ', arabicPlural: 'رِيَاحٌ', pos: 'N', englishGlosses: ['wind', 'breeze', 'airflow'], domain: 'core', exampleArabic: 'الرِّيحُ ظَاهِرَةٌ طَبِيعِيَّةٌ', exampleEnglish: 'Wind is a natural phenomenon.' },
  { id: 'd-maa', root: 'م-و-ه', arabicSurface: 'مَاءٌ', arabicPlural: 'مِيَاهٌ', pos: 'N', englishGlosses: ['water', 'aqua', 'liquid'], domain: 'core', exampleArabic: 'الْمَاءُ أَسَاسُ الْحَيَاةِ', exampleEnglish: 'Water is the foundation of life.' },
  { id: 'd-hawa', root: 'ه-و-ي', arabicSurface: 'هَوَاءٌ', pos: 'N', englishGlosses: ['air', 'atmosphere'], domain: 'core', exampleArabic: 'الرِّيحُ حَرَكَةُ الْهَوَاءِ', exampleEnglish: 'Wind is the movement of air.' },
  { id: 'd-hadid', root: 'ح-د-د', arabicSurface: 'حَدِيدٌ', pos: 'N', englishGlosses: ['iron', 'ferrous'], domain: 'engineering', exampleArabic: 'الْحَدِيدُ عُنْصُرٌ مَعْدِنِيٌّ', exampleEnglish: 'Iron is a metallic element.' },
  { id: 'd-madin', root: 'ع-د-ن', arabicSurface: 'مَعْدِنٌ', arabicPlural: 'مَعَادِنُ', pos: 'N', englishGlosses: ['metal', 'mineral', 'ore'], domain: 'engineering', exampleArabic: 'الْحَدِيدُ مَعْدِنٌ قَوِيٌّ', exampleEnglish: 'Iron is a strong metal.' },
  { id: 'd-unsur', root: 'ع-ن-ص', arabicSurface: 'عُنْصُرٌ', arabicPlural: 'عَنَاصِرُ', pos: 'N', englishGlosses: ['element', 'chemical element', 'component'], domain: 'academic', exampleArabic: 'الْحَدِيدُ عُنْصُرٌ', exampleEnglish: 'Iron is an element.' },
  { id: 'd-madda', root: 'م-د-د', arabicSurface: 'مَادَّةٌ', arabicPlural: 'مَوَادُّ', pos: 'N', englishGlosses: ['matter', 'material', 'substance'], domain: 'academic', exampleArabic: 'الْمَاءُ مَادَّةٌ سَائِلَةٌ', exampleEnglish: 'Water is a liquid substance.' },
  { id: 'd-zahira', root: 'ظ-ه-ر', arabicSurface: 'ظَاهِرَةٌ', arabicPlural: 'ظَوَاهِرُ', pos: 'N', englishGlosses: ['phenomenon', 'natural phenomenon'], domain: 'academic', exampleArabic: 'الرِّيحُ ظَاهِرَةٌ', exampleEnglish: 'Wind is a phenomenon.' },
  { id: 'd-tabia', root: 'ط-ب-ع', arabicSurface: 'طَبِيعَةٌ', pos: 'N', englishGlosses: ['nature', 'natural world'], domain: 'core', exampleArabic: 'الظَّاهِرَةُ فِي الطَّبِيعَةِ', exampleEnglish: 'The phenomenon is in nature.' },
  { id: 'd-taqa', root: 'ط-و-ق', arabicSurface: 'طَاقَةٌ', arabicPlural: 'طَاقَاتٌ', pos: 'N', englishGlosses: ['energy', 'power', 'capacity'], domain: 'engineering', exampleArabic: 'الرِّيحُ مَصْدَرُ طَاقَةٍ', exampleEnglish: 'Wind is a source of energy.' },
  { id: 'd-quwwa', root: 'ق-و-ي', arabicSurface: 'قُوَّةٌ', arabicPlural: 'قُوًى', pos: 'N', englishGlosses: ['force', 'strength', 'power'], domain: 'academic', exampleArabic: 'الْجَاذِبِيَّةُ قُوَّةٌ', exampleEnglish: 'Gravity is a force.' },
  { id: 'd-insan', root: 'أ-ن-س', arabicSurface: 'إِنْسَانٌ', arabicPlural: 'نَاسٌ', pos: 'N', englishGlosses: ['human', 'humans', 'person', 'mankind', 'humanity'], domain: 'core', exampleArabic: 'الْإِنْسَانُ كَائِنٌ عَاقِلٌ', exampleEnglish: 'The human is a rational being.' },
  { id: 'd-kain', root: 'ك-و-ن', arabicSurface: 'كَائِنٌ', arabicPlural: 'كَائِنَاتٌ', pos: 'N', englishGlosses: ['organism', 'being', 'creature', 'living thing'], domain: 'academic', exampleArabic: 'الْإِنْسَانُ كَائِنٌ', exampleEnglish: 'The human is an organism.' },
  { id: 'd-rajul', root: 'ر-ج-ل', arabicSurface: 'رَجُلٌ', arabicPlural: 'رِجَالٌ', pos: 'N', englishGlosses: ['man', 'male', 'adult male'], domain: 'core', exampleArabic: 'الرَّجُلُ إِنْسَانٌ', exampleEnglish: 'The man is a human.' },
  { id: 'd-marah', root: 'م-ر-أ', arabicSurface: 'مَرْأَةٌ', arabicPlural: 'نِسَاءٌ', pos: 'N', englishGlosses: ['woman', 'female', 'adult female'], domain: 'core', exampleArabic: 'الْمَرْأَةُ إِنْسَانٌ', exampleEnglish: 'The woman is a human.' },
  { id: 'd-hubb', root: 'ح-ب-ب', arabicSurface: 'حُبٌّ', pos: 'N', englishGlosses: ['love', 'affection', 'fondness'], domain: 'core', exampleArabic: 'الْحُبُّ شُعُورٌ إِنْسَانِيٌّ', exampleEnglish: 'Love is a human emotion.' },
  { id: 'd-shuur', root: 'ش-ع-ر', arabicSurface: 'شُعُورٌ', arabicPlural: 'مَشَاعِرُ', pos: 'N', englishGlosses: ['emotion', 'feeling', 'sentiment', 'awareness'], domain: 'core', exampleArabic: 'الْحُبُّ شُعُورٌ', exampleEnglish: 'Love is an emotion.' },
  { id: 'd-aql', root: 'ع-ق-ل', arabicSurface: 'عَقْلٌ', arabicPlural: 'عُقُولٌ', pos: 'N', englishGlosses: ['mind', 'intellect', 'reason', 'rationality'], domain: 'academic', exampleArabic: 'الْعَقْلُ أَسَاسُ الْفِكْرِ', exampleEnglish: 'Mind is the basis of thought.' },
  { id: 'd-fikr', root: 'ف-ك-ر', arabicSurface: 'فِكْرٌ', arabicPlural: 'أَفْكَارٌ', pos: 'N', englishGlosses: ['thought', 'idea', 'thinking', 'concept'], domain: 'academic', exampleArabic: 'اللُّغَةُ تُعَبِّرُ عَنِ الْفِكْرِ', exampleEnglish: 'Language expresses thought.' },
  { id: 'd-lugha', root: 'ل-غ-و', arabicSurface: 'لُغَةٌ', arabicPlural: 'لُغَاتٌ', pos: 'N', englishGlosses: ['language', 'tongue', 'speech'], domain: 'core', exampleArabic: 'اللُّغَةُ نِظَامُ تَوَاصُلٍ', exampleEnglish: 'Language is a communication system.' },
  { id: 'd-ala', root: 'أ-و-ل', arabicSurface: 'آلَةٌ', arabicPlural: 'آلَاتٌ', pos: 'N', englishGlosses: ['machine', 'device', 'apparatus', 'mechanism', 'engine'], domain: 'engineering', exampleArabic: 'الْآلَةُ نِظَامٌ مِيكَانِيكِيٌّ', exampleEnglish: 'The machine is a mechanical system.' },
  { id: 'd-nizam', root: 'ن-ظ-م', arabicSurface: 'نِظَامٌ', arabicPlural: 'أَنْظِمَةٌ', pos: 'N', englishGlosses: ['system', 'order', 'structure', 'organization'], domain: 'engineering', exampleArabic: 'اللُّغَةُ نِظَامٌ', exampleEnglish: 'Language is a system.' },
  { id: 'd-mantiq', root: 'ن-ط-ق', arabicSurface: 'مَنْطِقٌ', pos: 'N', englishGlosses: ['logic', 'reasoning', 'deduction'], domain: 'academic', exampleArabic: 'الْمَنْطِقُ عِلْمُ الاِسْتِدْلَالِ', exampleEnglish: 'Logic is the science of deduction.' },
  { id: 'd-alaqa', root: 'ع-ل-ق', arabicSurface: 'عَلَاقَةٌ', arabicPlural: 'عَلَاقَاتٌ', pos: 'N', englishGlosses: ['relation', 'relationship', 'connection', 'link'], domain: 'academic', exampleArabic: 'عَلَاقَةُ السَّبَبِ بِالْأَثَرِ', exampleEnglish: 'The relationship between cause and effect.' },
  { id: 'd-sabab', root: 'س-ب-ب', arabicSurface: 'سَبَبٌ', arabicPlural: 'أَسْبَابٌ', pos: 'N', englishGlosses: ['cause', 'reason', 'motive', 'factor'], domain: 'academic', exampleArabic: 'لِكُلِّ أَثَرٍ سَبَبٌ', exampleEnglish: 'Every effect has a cause.' },
  { id: 'd-athar', root: 'أ-ث-ر', arabicSurface: 'أَثَرٌ', arabicPlural: 'آثَارٌ', pos: 'N', englishGlosses: ['effect', 'impact', 'trace', 'artifact'], domain: 'academic', exampleArabic: 'الْأَثَرُ نَتِيجَةُ السَّبَبِ', exampleEnglish: 'The effect is the result of the cause.' },
  { id: 'd-haqiqa', root: 'ح-ق-ق', arabicSurface: 'حَقِيقَةٌ', arabicPlural: 'حَقَائِقُ', pos: 'N', englishGlosses: ['truth', 'fact', 'reality'], domain: 'core', exampleArabic: 'الْمِيزَانُ يُوَثِّقُ الْحَقِيقَةَ', exampleEnglish: 'Mīzān verifies truth.' },
  { id: 'd-marifa', root: 'ع-ر-ف', arabicSurface: 'مَعْرِفَةٌ', arabicPlural: 'مَعَارِفُ', pos: 'N', englishGlosses: ['knowledge', 'cognition', 'epistemology'], domain: 'academic', exampleArabic: 'الْعِلْمُ طَرِيقُ الْمَعْرِفَةِ', exampleEnglish: 'Science is the path of knowledge.' },
  { id: 'd-hayat', root: 'ح-ي-ي', arabicSurface: 'حَيَاةٌ', pos: 'N', englishGlosses: ['life', 'living', 'vitality'], domain: 'core', exampleArabic: 'الْمَاءُ يَحْفَظُ الْحَيَاةَ', exampleEnglish: 'Water sustains life.' },
  { id: 'd-qalb', root: 'ق-ل-ب', arabicSurface: 'قَلْبٌ', arabicPlural: 'قُلُوبٌ', pos: 'N', englishGlosses: ['heart', 'core'], domain: 'core', exampleArabic: 'الْقَلْبُ عُضْوٌ حَيَوِيٌّ', exampleEnglish: 'The heart is a vital organ.' },
  { id: 'd-dimagh', root: 'د-م-غ', arabicSurface: 'دِمَاغٌ', arabicPlural: 'أَدْمِغَةٌ', pos: 'N', englishGlosses: ['brain', 'cerebrum'], domain: 'academic', exampleArabic: 'الدِّمَاغُ مَرْكَزُ الْوَعْيِ', exampleEnglish: 'The brain is the center of consciousness.' },
  { id: 'd-hasub', root: 'ح-س-ب', arabicSurface: 'حَاسُوبٌ', arabicPlural: 'حَوَاسِيبُ', pos: 'N', englishGlosses: ['computer', 'computing machine'], domain: 'engineering', exampleArabic: 'الْحَاسُوبُ آلَةُ حِسَابٍ', exampleEnglish: 'The computer is a computing machine.' },
  { id: 'd-ada', root: 'أ-د-و', arabicSurface: 'أَدَاةٌ', arabicPlural: 'أَدَوَاتٌ', pos: 'N', englishGlosses: ['tool', 'instrument', 'utility'], domain: 'engineering', exampleArabic: 'الْأَدَاةُ تُسَاعِدُ الْإِنْسَانَ', exampleEnglish: 'The tool assists the human.' },
  { id: 'd-jadhbiya', root: 'ج-ذ-ب', arabicSurface: 'جَاذِبِيَّةٌ', pos: 'N', englishGlosses: ['gravity', 'gravitation', 'attraction'], domain: 'academic', exampleArabic: 'الْجَاذِبِيَّةُ قُوَّةٌ طَبِيعِيَّةٌ', exampleEnglish: 'Gravity is a natural force.' },
  { id: 'd-amaliya', root: 'ع-م-ل', arabicSurface: 'عَمَلِيَّةٌ', arabicPlural: 'عَمَلِيَّاتٌ', pos: 'N', englishGlosses: ['process', 'operation', 'workflow'], domain: 'engineering', exampleArabic: 'الْعَمَلِيَّةُ تَسَلْسُلُ خُطُوَاتٍ مُنَظَّمَةٍ', exampleEnglish: 'A process is an organized sequence of steps.' },
  { id: 'd-ijra', root: 'ج-ر-ي', arabicSurface: 'إِجْرَاءٌ', arabicPlural: 'إِجْرَاءَاتٌ', pos: 'N', englishGlosses: ['procedure', 'execution', 'routine'], domain: 'engineering', exampleArabic: 'الْإِجْرَاءُ خُطْوَةٌ تَنْفِيذِيَّةٌ', exampleEnglish: 'A procedure is an executable step.' },
  { id: 'd-malumat', root: 'ع-ل-م', arabicSurface: 'مَعْلُومَاتٌ', pos: 'N', englishGlosses: ['information', 'facts', 'details'], domain: 'academic', exampleArabic: 'الْمَعْلُومَاتُ أَسَاسُ الْمَعْرِفَةِ', exampleEnglish: 'Information is the foundation of knowledge.' },
  { id: 'd-bayanat', root: 'ب-ي-ن', arabicSurface: 'بَيَانَاتٌ', pos: 'N', englishGlosses: ['data', 'records', 'evidence'], domain: 'engineering', exampleArabic: 'تَحْلِيلُ الْبَيَانَاتِ يَكْشِفُ الْأَنْمَاطَ', exampleEnglish: 'Data analysis reveals patterns.' },
  { id: 'd-mualaja', root: 'ع-ل-ج', arabicSurface: 'مُعَالَجَةٌ', pos: 'N', englishGlosses: ['processing', 'handling', 'treatment'], domain: 'engineering', exampleArabic: 'مُعَالَجَةُ الْمَعْلُومَاتِ بِدِقَّةٍ', exampleEnglish: 'Accurate information processing.' },
  { id: 'd-bab', root: 'ب-و-ب', arabicSurface: 'بَابٌ', arabicPlural: 'أَبْوَابٌ', pos: 'N', englishGlosses: ['door', 'gate'], domain: 'everyday', exampleArabic: 'فَتَحَ عَلِيٌّ الْبَابَ', exampleEnglish: 'Ali opened the door.' },
  { id: 'd-zujaj', root: 'ز-ج-ج', arabicSurface: 'زُجَاجٌ', pos: 'N', englishGlosses: ['glass', 'pane'], domain: 'everyday', exampleArabic: 'اِنْكَسَرَ الزُّجَاجُ', exampleEnglish: 'The glass broke.' },
  { id: 'd-ghurfa', root: 'غ-ر-ف', arabicSurface: 'غُرْفَةٌ', arabicPlural: 'غُرَفٌ', pos: 'N', englishGlosses: ['room', 'chamber', 'bedroom'], domain: 'everyday', exampleArabic: 'تَنَظَّفَتِ الْغُرْفَةُ', exampleEnglish: 'The room was cleaned.' },
  { id: 'd-sayyara', root: 'س-ي-ر', arabicSurface: 'سَيَّارَةٌ', arabicPlural: 'سَيَّارَاتٌ', pos: 'N', englishGlosses: ['car', 'automobile', 'vehicle'], domain: 'everyday', exampleArabic: 'تَنَظَّفَتِ السَّيَّارَةُ', exampleEnglish: 'The car became clean.' },
  { id: 'd-miftah', root: 'ف-ت-ح', arabicSurface: 'مِفْتَاحٌ', arabicPlural: 'مَفَاتِيحُ', pos: 'N', englishGlosses: ['key'], domain: 'everyday', exampleArabic: 'أَخَذَ مُوسَى الْمِفْتَاحَ', exampleEnglish: 'Musa took the key.' },
  { id: 'd-khabar', root: 'خ-ب-ر', arabicSurface: 'خَبَرٌ', arabicPlural: 'أَخْبَارٌ', pos: 'N', englishGlosses: ['news', 'report', 'information'], domain: 'everyday', exampleArabic: 'اِسْتَعْلَمَ زَيْدٌ الْخَبَرَ', exampleEnglish: 'Zayd inquired about the news.' },
  { id: 'd-masdar', root: 'ص-د-ر', arabicSurface: 'مَصْدَرٌ', arabicPlural: 'مَصَادِرُ', pos: 'N', englishGlosses: ['source', 'origin', 'wellspring'], domain: 'core', exampleArabic: 'الْمَاءُ مَصْدَرُ الْحَيَاةِ', exampleEnglish: 'Water is the source of life.' },
  { id: 'd-asas', root: 'أ-س-س', arabicSurface: 'أَسَاسٌ', arabicPlural: 'أُسُسٌ', pos: 'N', englishGlosses: ['foundation', 'basis', 'cornerstone'], domain: 'core', exampleArabic: 'الْمَاءُ أَسَاسُ الْحَيَاةِ', exampleEnglish: 'Water is the foundation of life.' },
  { id: 'd-murakkab', root: 'ر-ك-ب', arabicSurface: 'مُرَكَّبٌ', arabicPlural: 'مُرَكَّبَاتٌ', pos: 'N', englishGlosses: ['compound', 'chemical compound'], domain: 'academic', exampleArabic: 'الْمَاءُ مُرَكَّبٌ', exampleEnglish: 'Water is a compound.' },
  { id: 'd-shams', root: 'ش-م-س', arabicSurface: 'شَمْسٌ', arabicPlural: 'شُمُوسٌ', pos: 'N', englishGlosses: ['sun'], domain: 'core', exampleArabic: 'الشَّمْسُ نَجْمٌ', exampleEnglish: 'The sun is a star.' },
  { id: 'd-ard', root: 'أ-ر-ض', arabicSurface: 'أَرْضٌ', arabicPlural: 'أَرَاضٍ', pos: 'N', englishGlosses: ['earth', 'ground', 'land'], domain: 'core', exampleArabic: 'الشَّمْسُ تُدْفِئُ الْأَرْضَ', exampleEnglish: 'The sun warms the earth.' },
  { id: 'd-najm', root: 'ن-ج-م', arabicSurface: 'نَجْمٌ', arabicPlural: 'نُجُومٌ', pos: 'N', englishGlosses: ['star'], domain: 'academic', exampleArabic: 'الشَّمْسُ نَجْمٌ', exampleEnglish: 'The sun is a star.' },
  { id: 'd-juz', root: 'ج-ز-أ', arabicSurface: 'جُزْءٌ', arabicPlural: 'أَجْزَاءٌ', pos: 'N', englishGlosses: ['part', 'portion', 'segment'], domain: 'core', exampleArabic: 'الْمَاءُ جُزْءٌ مِنَ الْجِسْمِ', exampleEnglish: 'Water is part of the body.' },
  { id: 'd-asl', root: 'أ-ص-ل', arabicSurface: 'أَصْلٌ', arabicPlural: 'أُصُولٌ', pos: 'N', englishGlosses: ['origin', 'root'], domain: 'core', exampleArabic: 'الْمَاءُ أَصْلُ الْحَيَاةِ', exampleEnglish: 'Water is the origin of life.' },
  { id: 'd-dhahab', root: 'ذ-ه-ب', arabicSurface: 'ذَهَبٌ', pos: 'N', englishGlosses: ['gold'], domain: 'engineering', exampleArabic: 'الذَّهَبُ مَعْدِنٌ', exampleEnglish: 'Gold is a metal.' },
  { id: 'd-daruri', root: 'ض-ر-ر', arabicSurface: 'ضَرُورِيٌّ', pos: 'ADJ', englishGlosses: ['essential', 'vital', 'necessary'], domain: 'core', exampleArabic: 'الْمَاءُ ضَرُورِيٌّ لِلْحَيَاةِ', exampleEnglish: 'Water is essential for life.' },
];

function normAr(text: string): string {
  return stripDiacritics(text)
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[^\u0621-\u064A-]/g, '')
    .trim();
}

// Pre-indexed O(1) dictionary maps
const EN_TO_ENTRIES = new Map<string, DictionaryRichEntry[]>();
const AR_TO_ENTRIES = new Map<string, DictionaryRichEntry[]>();
const ROOT_TO_ENTRIES = new Map<string, DictionaryRichEntry[]>();

for (const entry of BILINGUAL_DICTIONARY_ENTRIES) {
  for (const g of entry.englishGlosses) {
    const key = g.toLowerCase().trim();
    const list = EN_TO_ENTRIES.get(key) ?? [];
    list.push(entry);
    EN_TO_ENTRIES.set(key, list);
  }
  for (const arForm of [entry.arabicSurface, entry.arabicPlural].filter((s): s is string => Boolean(s))) {
    const key = normAr(arForm);
    const list = AR_TO_ENTRIES.get(key) ?? [];
    list.push(entry);
    AR_TO_ENTRIES.set(key, list);
    // Also index with definite article الـ
    const defKey = normAr(`ال${stripDiacritics(arForm)}`);
    const defList = AR_TO_ENTRIES.get(defKey) ?? [];
    defList.push(entry);
    AR_TO_ENTRIES.set(defKey, defList);
  }
  const rList = ROOT_TO_ENTRIES.get(entry.root) ?? [];
  rList.push(entry);
  ROOT_TO_ENTRIES.set(entry.root, rList);
}

/**
 * Returns a corpus enriched with all extended dictionary roots & nouns without mutating
 * or reordering the original corpus entries.
 */
export function buildDictionaryEnrichedCorpus(baseCorpus: LexiconCorpus): LexiconCorpus {
  const existingRoots = new Set(baseCorpus.roots.map((r) => r.root));
  const extraRoots = EXTENDED_DICTIONARY_ROOTS.filter((r) => !existingRoots.has(r.root));

  const existingNouns = new Set(baseCorpus.proper_nouns.map((p) => stripDiacritics(p.surface)));
  const extraNouns = EXTENDED_PROPER_AND_COMMON_NOUNS.filter(
    (p) => !existingNouns.has(stripDiacritics(p.surface))
  );

  return {
    roots: [...baseCorpus.roots, ...extraRoots],
    patterns: baseCorpus.patterns,
    proper_nouns: [...baseCorpus.proper_nouns, ...extraNouns],
  };
}

/**
 * Detects whether a user input is an explicit or natural-language dictionary lookup.
 */
export function parseDictionaryQuery(rawInput: string): { isQuery: boolean; term: string } {
  const trimmed = rawInput.trim();
  if (!trimmed) return { isQuery: false, term: '' };

  // Slash commands: /dict <term>, /define <term>, /translate <term>, /root <term>
  const slashMatch = trimmed.match(/^\/(?:dict|dictionary|define|translate|root|قاموس|معنى)\s+(.+)$/i);
  if (slashMatch) {
    return { isQuery: true, term: slashMatch[1].replace(/[؟?!."'«»]+/g, '').trim() };
  }

  // Never hijack correspondence draft refinement commands like "translate to Arabic" or "ترجمها للإنجليزي"
  if (/^(?:translate\s+(?:it\s+|this\s+|that\s+)?(?:to|into)\s+(?:arabic|english)|ترجم(?:ها|ه)?\s+(?:إلى|الى|ل)?(?:العربية|عربي|الإنجليزية|انجليزي|إنجليزي))/i.test(trimmed)) {
    return { isQuery: false, term: '' };
  }

  // Natural English dictionary queries
  const enPatterns = [
    /^(?:what\s+does|what\s+is\s+the\s+meaning\s+of|what(?:'s|\s+is)\s+the\s+root\s+of)\s+["']?(.+?)["']?(?:\s+mean)?[؟?!.]*$/i,
    /^(?:define|translate|meaning\s+of|root\s+of|arabic\s+for|english\s+for)\s+["']?(.+?)["']?[؟?!.]*$/i,
  ];
  for (const pat of enPatterns) {
    const m = trimmed.match(pat);
    if (m && m[1]) {
      const candidate = m[1].trim();
      // Don't hijack full correspondence drafting or long multi-clause sentences
      if (candidate.split(/\s+/).length <= 3) {
        return { isQuery: true, term: candidate };
      }
    }
  }

  // Natural Arabic dictionary queries
  const arPatterns = [
    /^(?:ما\s+معنى|معنى|ما\s+جذر|جذر|ترجم|ترجمة|عرف|عرّف|ايش\s+معنى|إيه\s+معنى|شو\s+معنى|وش\s+معنى)\s+["'«]?(.+?)["'»]?[؟?!.]*$/,
  ];
  for (const pat of arPatterns) {
    const m = trimmed.match(pat);
    if (m && m[1]) {
      const candidate = m[1].trim();
      if (candidate.split(/\s+/).length <= 3) {
        return { isQuery: true, term: candidate };
      }
    }
  }

  return { isQuery: false, term: '' };
}

function buildParadigmPreview(root: string, _corpus: LexiconCorpus): Array<{ label: string; arabic: string }> {
  const preview: Array<{ label: string; arabic: string }> = [];
  const allowed = getAllowedFormsForRoot(root);
  const formsToShow = allowed.slice(0, 3);

  for (const form of formsToShow) {
    try {
      const p = synthesizeFormParadigm(root, form);
      if (!p) continue;
      if (form === 'I') {
        preview.push({ label: 'Form I Past', arabic: p.pastActive.surface });
        preview.push({ label: 'Form I Present', arabic: p.presentActive.surface });
        preview.push({ label: 'Active Participle (فَاعِل)', arabic: p.activeParticiple.surface });
        preview.push({ label: 'Passive Participle (مَفْعُول)', arabic: p.passiveParticiple.surface });
        preview.push({ label: 'Verbal Noun (مَصْدَر)', arabic: p.masdar.surface });
      } else {
        preview.push({ label: `Form ${form} Past`, arabic: p.pastActive.surface });
        preview.push({ label: `Form ${form} Participle`, arabic: p.activeParticiple.surface });
      }
    } catch {
      // Skip if root lacks a valid paradigm in that form
    }
  }

  if (preview.length === 0) {
    try {
      const gen = fstGenerate({ root, form: 'I', slot: 'past_active_3ms' });
      if (gen.surface) preview.push({ label: 'Form I Past', arabic: gen.surface });
    } catch {
      // Ignore unsupported root shape
    }
  }

  return preview.slice(0, 7);
}

/**
 * Deterministic bidirectional Arabic ↔ English dictionary & morphological root lookup.
 */
export function runDictionaryLookup(
  rawTerm: string,
  baseCorpus: LexiconCorpus,
  ontology: ArabicOntologyPack = DEFAULT_ARABIC_ONTOLOGY
): DictionaryLookupResult {
  const term = rawTerm.replace(/[؟?!."'«»]+/g, '').trim();
  const corpus = buildDictionaryEnrichedCorpus(baseCorpus);
  const isArabic = /[\u0600-\u06FF]/.test(term);

  if (isArabic) {
    // 1. Check direct root syntax (e.g. ك-ت-ب)
    const rootEntryDirect = corpus.roots.find((r) => r.root === term);
    // 2. Check dictionary entries by normalized surface
    const termNorm = normAr(term);
    const termBareNorm = termNorm.replace(/^ال/, '');
    const dictMatches = AR_TO_ENTRIES.get(termNorm) ?? AR_TO_ENTRIES.get(termBareNorm) ?? [];
    const expandedEntityMatch = EXPANDED_BILINGUAL_ENTITIES.find(
      (e) =>
        Boolean(e.properSurface) &&
        (normAr(e.properSurface!) === termNorm ||
          normAr(e.properSurface!).replace(/^ال/, '') === termBareNorm)
    );
    const expandedVerbByRootDirect = rootEntryDirect
      ? EXPANDED_BILINGUAL_VERBS.find((v) => v.root === rootEntryDirect.root)
      : EXPANDED_BILINGUAL_VERBS.find((v) => v.root === term.trim());
    // 3. Run Bidirectional FST upward analysis
    const fstAnalyses = rootEntryDirect ? [] : fstAnalyze(term, corpus);
    const primaryFst = fstAnalyses[0];

    const resolvedRoot =
      rootEntryDirect?.root ??
      expandedVerbByRootDirect?.root ??
      dictMatches[0]?.root ??
      expandedEntityMatch?.root ??
      (primaryFst && primaryFst.root.includes('-') ? primaryFst.root : undefined);

    const expandedVerbMatch =
      expandedVerbByRootDirect ??
      (resolvedRoot ? EXPANDED_BILINGUAL_VERBS.find((v) => v.root === resolvedRoot) : undefined);

    const rootObj = resolvedRoot ? corpus.roots.find((r) => r.root === resolvedRoot) : undefined;
    const rootDictEntries = resolvedRoot ? ROOT_TO_ENTRIES.get(resolvedRoot) ?? [] : [];

    // Check proper / common nouns in corpus
    const nounMatch = corpus.proper_nouns.find(
      (p) => normAr(p.surface) === termNorm || normAr(`ال${p.surface}`) === termNorm
    );

    const englishSet = new Set<string>();
    for (const d of [...dictMatches, ...rootDictEntries]) {
      for (const g of d.englishGlosses) englishSet.add(g);
    }
    if (expandedEntityMatch) {
      for (const alias of expandedEntityMatch.englishAliases) englishSet.add(alias);
    }
    if (expandedVerbMatch) {
      for (const form of expandedVerbMatch.englishForms) englishSet.add(form);
    }
    if (nounMatch?.gloss) englishSet.add(nounMatch.gloss);
    if (rootObj?.core_meaning) {
      for (const part of rootObj.core_meaning.split('/').map((s) => s.trim())) {
        if (part) englishSet.add(part);
      }
    }

    const englishMeanings = Array.from(englishSet).slice(0, 8);
    const allowedForms = resolvedRoot ? getAllowedFormsForRoot(resolvedRoot) : [];
    const paradigmPreview = resolvedRoot ? buildParadigmPreview(resolvedRoot, corpus) : [];
    const ontologyChain = getSubsumptionChain(term, ontology);
    const ontologyParents =
      ontologyChain.length >= 2
        ? ontologyChain.slice(0, -1).map((child, idx) => `${child} ⊑ ${ontologyChain[idx + 1]}`)
        : [];
    const examples = [...dictMatches, ...rootDictEntries]
      .filter((d) => d.exampleArabic && d.exampleEnglish)
      .slice(0, 2)
      .map((d) => ({ arabic: d.exampleArabic!, english: d.exampleEnglish! }));

    const found = Boolean(
      resolvedRoot ||
      nounMatch ||
      dictMatches.length > 0 ||
      expandedEntityMatch ||
      expandedVerbMatch ||
      fstAnalyses.length > 0
    );
    const vocalized =
      dictMatches[0]?.arabicSurface ??
      expandedEntityMatch?.properSurface ??
      nounMatch?.surface ??
      primaryFst?.surface ??
      term;

    if (!found) {
      return {
        found: false,
        query: term,
        direction: 'AR_TO_EN',
        englishMeanings: [],
        allowedForms: [],
        paradigmPreview: [],
        ontologyParents: [],
        examples: [],
        fstAnalyses: [],
        arabicHeadline: term,
        summaryText: `Dictionary Lookup: "${term}" was not found in the active lexicon (${corpus.roots.length} roots). Try loading the 500-Root Pack or Domain Packs in Tests & KB.`,
      };
    }

    const parts: string[] = [];
    parts.push(
      `Dictionary (${vocalized}): ${englishMeanings.length > 0 ? englishMeanings.join(', ') : rootObj?.core_meaning ?? 'Verified lexical entry'}.`
    );
    if (resolvedRoot) {
      parts.push(`Root: (${resolvedRoot})${rootObj ? ` — "${rootObj.core_meaning}"` : ''}.`);
    }
    if (primaryFst) {
      parts.push(
        `Morphology: Form ${primaryFst.form} · Pattern ${primaryFst.pattern} · POS ${primaryFst.features.pos}${primaryFst.features.case !== 'None' ? ` · Case ${primaryFst.features.case}` : ''}.`
      );
    }
    if (dictMatches[0]?.arabicPlural) {
      parts.push(`Plural: ${dictMatches[0].arabicPlural}.`);
    }
    if (allowedForms.length > 0) {
      parts.push(`Valid Verb Forms: ${allowedForms.join(', ')}.`);
    }
    if (ontologyParents.length > 0) {
      parts.push(`Ontology: ${ontologyParents.join(' ; ')}.`);
    }
    if (paradigmPreview.length > 0) {
      parts.push(
        `Derivations: ${paradigmPreview.slice(0, 5).map((p) => `${p.label}: ${p.arabic}`).join(' · ')}.`
      );
    }
    if (examples.length > 0) {
      parts.push(`Example: ${examples[0].arabic} — "${examples[0].english}"`);
    }

    return {
      found: true,
      query: term,
      direction: 'AR_TO_EN',
      root: resolvedRoot,
      rootMeaning: rootObj?.core_meaning,
      arabicVocalized: vocalized,
      englishMeanings,
      pos: primaryFst?.features.pos ?? dictMatches[0]?.pos ?? (nounMatch ? 'N' : undefined),
      verbForm: primaryFst?.form,
      pattern: primaryFst?.pattern,
      allowedForms,
      paradigmPreview,
      ontologyParents,
      examples,
      fstAnalyses,
      arabicHeadline: `${vocalized}${resolvedRoot ? ` (${resolvedRoot})` : ''}`,
      summaryText: parts.join('\n'),
    };
  }

  // English -> Arabic Lookup
  const lower = term.toLowerCase();
  const cleanEn = lower.replace(/^(?:the|a|an|to)\s+/, '').trim();
  const dictMatches = EN_TO_ENTRIES.get(cleanEn) ?? EN_TO_ENTRIES.get(lower) ?? [];

  // Also check expanded bilingual verbs, entities, and root core_meaning substrings
  const verbMatch = EXPANDED_BILINGUAL_VERBS.find((v) => v.englishForms.includes(cleanEn));
  const entityMatch = EXPANDED_BILINGUAL_ENTITIES.find(
    (e) => e.englishAliases.includes(lower) || e.englishAliases.includes(cleanEn)
  );
  const rootMeaningMatches = corpus.roots.filter((r) =>
    (r.core_meaning ?? '')
      .toLowerCase()
      .split(/[/,;\s]+/)
      .some((tok) => tok === cleanEn || (cleanEn.length >= 4 && tok.startsWith(cleanEn)))
  );

  const resolvedRoot =
    dictMatches[0]?.root ??
    verbMatch?.root ??
    entityMatch?.root ??
    rootMeaningMatches[0]?.root;

  const rootObj = resolvedRoot ? corpus.roots.find((r) => r.root === resolvedRoot) : undefined;
  const arabicVocalized =
    dictMatches[0]?.arabicSurface ??
    entityMatch?.properSurface ??
    (resolvedRoot ? buildParadigmPreview(resolvedRoot, corpus)[0]?.arabic : undefined);

  const found = Boolean(dictMatches.length > 0 || verbMatch || entityMatch || rootMeaningMatches.length > 0);
  if (!found) {
    return {
      found: false,
      query: term,
      direction: 'EN_TO_AR',
      englishMeanings: [],
      allowedForms: [],
      paradigmPreview: [],
      ontologyParents: [],
      examples: [],
      fstAnalyses: [],
      arabicHeadline: term,
      summaryText: `Dictionary Lookup: "${term}" was not found in the active English-Arabic lexicon (${corpus.roots.length} roots). Try a base English word (e.g., "contract", "student", "write", "delay", "meeting") or any Arabic word.`,
    };
  }

  const allowedForms = resolvedRoot ? getAllowedFormsForRoot(resolvedRoot) : [];
  const paradigmPreview = resolvedRoot ? buildParadigmPreview(resolvedRoot, corpus) : [];
  const ontologyChain = arabicVocalized ? getSubsumptionChain(arabicVocalized, ontology) : [];
  const ontologyParents =
    ontologyChain.length >= 2
      ? ontologyChain.slice(0, -1).map((child, idx) => `${child} ⊑ ${ontologyChain[idx + 1]}`)
      : [];
  const examples = dictMatches
    .filter((d) => d.exampleArabic && d.exampleEnglish)
    .slice(0, 2)
    .map((d) => ({ arabic: d.exampleArabic!, english: d.exampleEnglish! }));

  const englishMeanings = Array.from(
    new Set([
      cleanEn,
      ...dictMatches.flatMap((d) => d.englishGlosses),
      ...(rootObj ? rootObj.core_meaning.split('/').map((s) => s.trim()) : []),
    ])
  ).slice(0, 8);

  const parts: string[] = [];
  parts.push(
    `English → Arabic ("${term}"): ${arabicVocalized ?? resolvedRoot}${dictMatches[0]?.arabicPlural ? ` (pl. ${dictMatches[0].arabicPlural})` : ''}.`
  );
  if (resolvedRoot) {
    parts.push(`Arabic Root: (${resolvedRoot})${rootObj ? ` — "${rootObj.core_meaning}"` : ''}.`);
  }
  if (allowedForms.length > 0) {
    parts.push(`Valid Verb Forms: ${allowedForms.join(', ')}.`);
  }
  if (paradigmPreview.length > 0) {
    parts.push(
      `Root Derivations: ${paradigmPreview.slice(0, 5).map((p) => `${p.label}: ${p.arabic}`).join(' · ')}.`
    );
  }
  if (ontologyParents.length > 0) {
    parts.push(`Ontology: ${ontologyParents.join(' ; ')}.`);
  }
  if (examples.length > 0) {
    parts.push(`Example: ${examples[0].arabic} — "${examples[0].english}"`);
  }

  return {
    found: true,
    query: term,
    direction: 'EN_TO_AR',
    root: resolvedRoot,
    rootMeaning: rootObj?.core_meaning,
    arabicVocalized,
    englishMeanings,
    pos: dictMatches[0]?.pos ?? (verbMatch ? 'V' : entityMatch ? 'N' : undefined),
    allowedForms,
    paradigmPreview,
    ontologyParents,
    examples,
    fstAnalyses: arabicVocalized ? fstAnalyze(arabicVocalized, corpus) : [],
    arabicHeadline: `${arabicVocalized ?? ''}${resolvedRoot ? ` (${resolvedRoot})` : ''}`.trim(),
    summaryText: parts.join('\n'),
  };
}
