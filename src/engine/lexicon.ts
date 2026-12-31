export type PartOfSpeech = 'V' | 'N' | 'P' | 'NEG' | 'OP';
export type Gender = 'M' | 'F';
export type GrammaticalCase = 'Nom' | 'Acc' | 'Gen' | 'None';
export type CaseMarkingType = 'explicit' | 'taqdiri' | 'unmarked';

export interface RootEntry {
  root: string;
  core_meaning: string;
  /** Classical Arabic Form I past stem vowel class ("fa3ala" default, "fa3ila" e.g. عَلِمَ) */
  verb_class?: 'fa3ala' | 'fa3ila';
  /** Classical Arabic Form I jussive/present middle vowel ("kasra" يَضْرِبْ, "damma" يَكْتُبْ, "fatha" يَعْلَمْ) */
  jussive_vowel?: 'kasra' | 'damma' | 'fatha';
  /** Optional 10-bit Form I–X compatibility bitmask (for bulk-imported root packs) */
  bitmask10?: number;
  /** Optional ontology-aligned humanness hint ([+human] / [-human]) */
  human?: boolean;
  /** True when root was added from a bulk root pack rather than the curated core dictionary */
  isBulkImported?: boolean;
}

// Pure function; bounded memo (latency round 2026-12-30). Exact same output.
const stripDiacriticsMemo = new Map<string, string>();
export function stripDiacritics(word: string): string {
  const hit = stripDiacriticsMemo.get(word);
  if (hit !== undefined) return hit;
  const stripped = word.replace(/[\u064B-\u0655\u0670\u0640]/g, '');
  if (stripDiacriticsMemo.size >= 16384) stripDiacriticsMemo.clear();
  stripDiacriticsMemo.set(word, stripped);
  return stripped;
}

export interface PatternEntry {
  pattern: string;
  pos: PartOfSpeech;
  gender: Gender;
  role: string;
  vowel_template: string;
  is_maqsur?: boolean;
}

export interface ProperNounEntry {
  surface: string;
  gender: Gender;
  implicit_cases: GrammaticalCase[];
  root?: string;
  gloss?: string;
  /** Diptote noun (ممنوع من الصرف) where fatha marks both Acc and Gen (e.g. مَسْقَطَ, عُمَانَ) */
  diptote?: boolean;
  /** Semantic category: proper person, location, or common triptote noun (takes الـ and tanwīn) */
  category?: 'proper' | 'location' | 'common' | 'attested' | 'attested-verb';
}

export interface LexiconCorpus {
  roots: RootEntry[];
  patterns: PatternEntry[];
  proper_nouns: ProperNounEntry[];
}

export interface CorpusValidationResult {
  valid: boolean;
  corpus?: LexiconCorpus;
  errors: string[];
}

export const DEFAULT_LEXICON: LexiconCorpus = {
  roots: [
    // Core original 8 seed roots (preserved in exact order)
    { root: 'ض-ر-ب', core_meaning: 'strike', jussive_vowel: 'kasra' },
    { root: 'ك-ت-ب', core_meaning: 'write / book', jussive_vowel: 'damma' },
    { root: 'ط-ل-ب', core_meaning: 'seek / student', jussive_vowel: 'damma' },
    { root: 'د-ر-س', core_meaning: 'study / lesson', jussive_vowel: 'damma' },
    { root: 'س-ل-م', core_meaning: 'peace / Salma', jussive_vowel: 'fatha' },
    { root: 'ف-ل-ق', core_meaning: 'split / dawn', jussive_vowel: 'kasra' },
    { root: 'ع-ل-م', core_meaning: 'know / knowledge', verb_class: 'fa3ila', jussive_vowel: 'fatha' },
    { root: 'أ-ذ-ى', core_meaning: 'harm', jussive_vowel: 'kasra' },
    // High-frequency Hollow roots (أجوف)
    { root: 'ق-و-ل', core_meaning: 'say / speech', jussive_vowel: 'damma' },
    { root: 'ك-و-ن', core_meaning: 'be / exist', jussive_vowel: 'damma' },
    { root: 'ب-ي-ع', core_meaning: 'sell / trade', jussive_vowel: 'kasra' },
    { root: 'ق-و-م', core_meaning: 'stand / establish', jussive_vowel: 'damma' },
    { root: 'ع-و-د', core_meaning: 'return', jussive_vowel: 'damma' },
    { root: 'س-ي-ر', core_meaning: 'walk / journey', jussive_vowel: 'kasra' },
    { root: 'ز-و-ر', core_meaning: 'visit', jussive_vowel: 'damma' },
    { root: 'ن-و-م', core_meaning: 'sleep', jussive_vowel: 'fatha' },
    { root: 'خ-و-ف', core_meaning: 'fear', jussive_vowel: 'fatha' },
    // High-frequency Defective roots (ناقص)
    { root: 'د-ع-و', core_meaning: 'call / invite', jussive_vowel: 'damma' },
    { root: 'ر-م-ي', core_meaning: 'throw / shoot', jussive_vowel: 'kasra' },
    { root: 'م-ش-ي', core_meaning: 'walk', jussive_vowel: 'kasra' },
    { root: 'ب-ن-ي', core_meaning: 'build / construct', jussive_vowel: 'kasra' },
    { root: 'ه-د-ي', core_meaning: 'guide / gift', jussive_vowel: 'kasra' },
    { root: 'ج-ر-ي', core_meaning: 'run / flow', jussive_vowel: 'kasra' },
    { root: 'ق-ض-ي', core_meaning: 'judge / decree', jussive_vowel: 'kasra' },
    { root: 'ل-ق-ي', core_meaning: 'meet / encounter', verb_class: 'fa3ila', jussive_vowel: 'fatha' },
    // High-frequency Assimilated roots (مثال)
    { root: 'و-ص-ل', core_meaning: 'arrive / connect', jussive_vowel: 'kasra' },
    { root: 'و-ج-د', core_meaning: 'find / exist', jussive_vowel: 'kasra' },
    { root: 'و-ض-ع', core_meaning: 'place / put', jussive_vowel: 'fatha' },
    { root: 'و-ق-ف', core_meaning: 'stop / stand', jussive_vowel: 'kasra' },
    { root: 'و-ع-د', core_meaning: 'promise', jussive_vowel: 'kasra' },
    { root: 'و-ل-د', core_meaning: 'beget / child', jussive_vowel: 'kasra' },
    { root: 'و-ص-ف', core_meaning: 'describe', jussive_vowel: 'kasra' },
    // High-frequency Doubled roots (مضعّف)
    { root: 'م-د-د', core_meaning: 'extend / stretch', jussive_vowel: 'damma' },
    { root: 'ع-د-د', core_meaning: 'count / prepare', jussive_vowel: 'damma' },
    { root: 'ر-د-د', core_meaning: 'return / reply', jussive_vowel: 'damma' },
    { root: 'ح-ق-ق', core_meaning: 'verify / truth', jussive_vowel: 'damma' },
    { root: 'ظ-ن-ن', core_meaning: 'think / assume', jussive_vowel: 'damma' },
    { root: 'م-ر-ر', core_meaning: 'pass / continue', jussive_vowel: 'damma' },
    { root: 'ج-د-د', core_meaning: 'renew / new', jussive_vowel: 'damma' },
    // High-frequency Sound Classical/MSA roots (سالم & مهموز)
    { root: 'ج-ه-د', core_meaning: 'strive / diligent', jussive_vowel: 'fatha' },
    { root: 'ن-ص-ر', core_meaning: 'assist / victory', jussive_vowel: 'damma' },
    { root: 'ف-ت-ح', core_meaning: 'open / conquer', jussive_vowel: 'fatha' },
    { root: 'س-م-ع', core_meaning: 'hear / listen', verb_class: 'fa3ila', jussive_vowel: 'fatha' },
    { root: 'ق-ر-أ', core_meaning: 'read / recite', jussive_vowel: 'fatha' },
    { root: 'ذ-ه-ب', core_meaning: 'go / depart', jussive_vowel: 'fatha' },
    { root: 'ر-ج-ع', core_meaning: 'return', jussive_vowel: 'kasra' },
    { root: 'أ-خ-ذ', core_meaning: 'take / seize', jussive_vowel: 'damma' },
    { root: 'ع-م-ل', core_meaning: 'work / act', verb_class: 'fa3ila', jussive_vowel: 'fatha' },
    { root: 'ح-ك-م', core_meaning: 'judge / rule', jussive_vowel: 'damma' },
    { root: 'ش-ه-د', core_meaning: 'witness / testify', verb_class: 'fa3ila', jussive_vowel: 'fatha' },
    { root: 'خ-ر-ج', core_meaning: 'exit / extract', jussive_vowel: 'damma' },
    { root: 'د-خ-ل', core_meaning: 'enter', jussive_vowel: 'damma' },
    { root: 'ج-ل-س', core_meaning: 'sit / council', jussive_vowel: 'kasra' },
    { root: 'ف-ه-م', core_meaning: 'understand', verb_class: 'fa3ila', jussive_vowel: 'fatha' },
    { root: 'ش-ر-ح', core_meaning: 'explain', jussive_vowel: 'fatha' },
    { root: 'ن-ظ-ر', core_meaning: 'look / examine', jussive_vowel: 'damma' },
    { root: 'ح-ف-ظ', core_meaning: 'preserve / memorize', verb_class: 'fa3ila', jussive_vowel: 'fatha' },
    { root: 'ك-ر-م', core_meaning: 'noble / honor', jussive_vowel: 'damma' },
    { root: 'ك-ب-ر', core_meaning: 'great / large', jussive_vowel: 'damma' },
    { root: 'ع-ظ-م', core_meaning: 'mighty / magnificent', jussive_vowel: 'damma' },
    { root: 'ص-د-ق', core_meaning: 'truthful / confirm', jussive_vowel: 'damma' },
    { root: 'ع-د-ل', core_meaning: 'justice / fair', jussive_vowel: 'kasra' },
    { root: 'ن-ج-ح', core_meaning: 'succeed', jussive_vowel: 'fatha' },
    { root: 'ر-س-ل', core_meaning: 'send / message', jussive_vowel: 'kasra' },
    { root: 'ق-ب-ل', core_meaning: 'accept / receive', verb_class: 'fa3ila', jussive_vowel: 'fatha' },
    { root: 'ح-س-ن', core_meaning: 'good / excel', jussive_vowel: 'damma' },
    { root: 'ح-م-ر', core_meaning: 'red / redden', jussive_vowel: 'fatha' },
    { root: 'ك-س-ر', core_meaning: 'break', jussive_vowel: 'kasra' },
    { root: 'م-ل-ك', core_meaning: 'own / possess', jussive_vowel: 'kasra' },
    { root: 'ك-ذ-ب', core_meaning: 'lie / falsify', jussive_vowel: 'kasra' },
    { root: 'ظ-ل-م', core_meaning: 'oppress / wrong', jussive_vowel: 'kasra' },
    { root: 'ف-ر-ح', core_meaning: 'rejoice / be glad', verb_class: 'fa3ila', jussive_vowel: 'fatha' },
    // High-frequency modern/MSA roots (titles, institutions, abstract nouns)
    { root: 'س-ي-د', core_meaning: 'master / sir', jussive_vowel: 'fatha' },
    { root: 'و-ز-ر', core_meaning: 'minister / burden', jussive_vowel: 'kasra' },
    { root: 'ر-أ-س', core_meaning: 'head / president', jussive_vowel: 'fatha' },
    { root: 'ص-ح-ح', core_meaning: 'health / correct', verb_class: 'fa3ila', jussive_vowel: 'fatha' },
    { root: 'ح-ي-ي', core_meaning: 'life / live', verb_class: 'fa3ila', jussive_vowel: 'fatha' },
    { root: 'ف-ي-د', core_meaning: 'benefit / useful', jussive_vowel: 'kasra' },
    { root: 'د-و-ل', core_meaning: 'state / turn', jussive_vowel: 'damma' },
    { root: 'س-ي-س', core_meaning: 'policy / politics', jussive_vowel: 'kasra' },
    { root: 'ق-ص-د', core_meaning: 'intend / economy', jussive_vowel: 'kasra' },
    { root: 'ش-ر-ب', core_meaning: 'drink', verb_class: 'fa3ila', jussive_vowel: 'fatha' },
    { root: 'أ-ك-د', core_meaning: 'confirm / emphasize', jussive_vowel: 'kasra' },
    { root: 'ح-ر-ص', core_meaning: 'eagerness / care', verb_class: 'fa3ila', jussive_vowel: 'fatha' },
    { root: 'أ-ز-م', core_meaning: 'crisis', jussive_vowel: 'kasra' },
    { root: 'ث-ن-ي', core_meaning: 'two / fold / second', jussive_vowel: 'kasra' },
    { root: 'س-ن-و', core_meaning: 'year', jussive_vowel: 'fatha' },
  ],
  patterns: [
    {
      pattern: 'فَعَلَ',
      pos: 'V',
      gender: 'M',
      role: 'past_verb',
      vowel_template: 'C1َC2َC3َ',
    },
    {
      pattern: 'فَعَلَتْ',
      pos: 'V',
      gender: 'F',
      role: 'past_verb',
      vowel_template: 'C1َC2َC3َتْ',
    },
    {
      pattern: 'فَعِلَ',
      pos: 'V',
      gender: 'M',
      role: 'past_verb_fa3ila',
      vowel_template: 'C1َC2ِC3َ',
    },
    {
      pattern: 'فَعِلَتْ',
      pos: 'V',
      gender: 'F',
      role: 'past_verb_fa3ila',
      vowel_template: 'C1َC2ِC3َتْ',
    },
    {
      pattern: 'يَفْعِلْ',
      pos: 'V',
      gender: 'M',
      role: 'jussive_verb_i',
      vowel_template: 'يَC1ْC2ِC3ْ',
    },
    {
      pattern: 'تَفْعِلْ',
      pos: 'V',
      gender: 'F',
      role: 'jussive_verb_i',
      vowel_template: 'تَC1ْC2ِC3ْ',
    },
    {
      pattern: 'يَفْعُلْ',
      pos: 'V',
      gender: 'M',
      role: 'jussive_verb_u',
      vowel_template: 'يَC1ْC2ُC3ْ',
    },
    {
      pattern: 'تَفْعُلْ',
      pos: 'V',
      gender: 'F',
      role: 'jussive_verb_u',
      vowel_template: 'تَC1ْC2ُC3ْ',
    },
    {
      pattern: 'يَفْعَلْ',
      pos: 'V',
      gender: 'M',
      role: 'jussive_verb_a',
      vowel_template: 'يَC1ْC2َC3ْ',
    },
    {
      pattern: 'تَفْعَلْ',
      pos: 'V',
      gender: 'F',
      role: 'jussive_verb_a',
      vowel_template: 'تَC1ْC2َC3ْ',
    },
    {
      pattern: 'فَاعِل',
      pos: 'N',
      gender: 'M',
      role: 'doer',
      vowel_template: 'C1َاC2ِC3',
    },
    {
      pattern: 'فَعْل',
      pos: 'N',
      gender: 'M',
      role: 'action',
      vowel_template: 'C1َC2ْC3',
    },
    {
      pattern: 'فَعَل',
      pos: 'N',
      gender: 'M',
      role: 'result',
      vowel_template: 'C1َC2َC3',
    },
    {
      pattern: 'مَفْعُول',
      pos: 'N',
      gender: 'M',
      role: 'patient',
      vowel_template: 'مَC1ْC2ُوC3',
    },
    {
      pattern: 'فَعْلَى',
      pos: 'N',
      gender: 'F',
      role: 'maqsur',
      vowel_template: 'C1َC2ْC3َى',
      is_maqsur: true,
    },
  ],
  proper_nouns: [
    {
      surface: 'مُوسَى',
      gender: 'M',
      implicit_cases: ['Nom', 'Acc'],
      gloss: 'Moses (Maqsur)',
      category: 'proper',
    },
    {
      surface: 'عِيسَى',
      gender: 'M',
      implicit_cases: ['Nom', 'Acc'],
      gloss: 'Jesus (Maqsur)',
      category: 'proper',
    },
    {
      surface: 'سَلْمَى',
      gender: 'F',
      implicit_cases: ['Nom', 'Acc'],
      root: 'س-ل-م',
      gloss: 'Salma (Maqsur)',
      category: 'proper',
    },
    {
      surface: 'إِنْسَان',
      gender: 'M',
      implicit_cases: ['Nom', 'Acc', 'Gen'],
      root: 'أ-ن-س',
      gloss: 'Human (Common Triptote)',
      category: 'common',
    },
    {
      surface: 'مَسْقَط',
      gender: 'M',
      implicit_cases: ['Nom', 'Acc', 'Gen'],
      gloss: 'Muscat (Diptote Location)',
      diptote: true,
      category: 'location',
    },
    {
      surface: 'عُمَان',
      gender: 'M',
      implicit_cases: ['Nom', 'Acc', 'Gen'],
      gloss: 'Oman (Diptote Location)',
      diptote: true,
      category: 'location',
    },
    // Loanwords / modern common nouns (non-derived, triptote)
    { surface: 'دُكْتُور', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], gloss: 'doctor', category: 'common' },
    { surface: 'بَنْك', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], gloss: 'bank', category: 'common' },
    { surface: 'دُولَار', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], gloss: 'dollar', category: 'common' },
    { surface: 'مِلْيَار', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], gloss: 'billion', category: 'common' },
    { surface: 'بَرْلَمَان', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], gloss: 'parliament', category: 'common' },
    { surface: 'صِحَّة', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ص-ح-ح', gloss: 'health', category: 'common' },
    { surface: 'حَيَاة', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ح-ي-ي', gloss: 'life', category: 'common' },
    { surface: 'سَيِّد', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'س-ي-د', gloss: 'sir / master (title)', category: 'common' },
    { surface: 'صَلَاح', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ص-ل-ح', gloss: 'Salah (proper name)', category: 'proper' },
    { surface: 'صَحْرَاء', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ص-ح-ر', gloss: 'desert', category: 'common' },
    { surface: 'أَزَمَة', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'أ-ز-م', gloss: 'crisis', category: 'common' },
    { surface: 'اِقْتِصَاد', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ق-ص-د', gloss: 'economy', category: 'common' },
    { surface: 'أَجْنَبِيّ', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ج-ن-ب', gloss: 'foreign', category: 'common' },
    { surface: 'مَايُو', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], gloss: 'May', category: 'common' },
    { surface: 'سِبْتَمْبِر', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], gloss: 'September', category: 'common' },
    { surface: 'يَنَايِر', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], gloss: 'January', category: 'common' },
    { surface: 'فِبْرَايِر', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], gloss: 'February', category: 'common' },
    { surface: 'مَارِس', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], gloss: 'March', category: 'common' },
    { surface: 'أَبْرِيل', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], gloss: 'April', category: 'common' },
    { surface: 'يُونِيُو', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], gloss: 'June', category: 'common' },
    { surface: 'يُولِيُو', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], gloss: 'July', category: 'common' },
    { surface: 'أَغُسْطُس', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], gloss: 'August', category: 'common' },
    { surface: 'أُكْتُوبِر', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], gloss: 'October', category: 'common' },
    { surface: 'نُوفَمْبِر', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], gloss: 'November', category: 'common' },
    { surface: 'دِيسَمْبِر', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], gloss: 'December', category: 'common' },
    { surface: 'ضَحِيَّة', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ض-ح-ي', gloss: 'victim', category: 'common' },
    { surface: 'أُسْبُوع', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'س-ب-ع', gloss: 'week', category: 'common' },
    { surface: 'عَام', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ع-و-م', gloss: 'year', category: 'common' },
    { surface: 'سَنَة', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'س-ن-و', gloss: 'year', category: 'common' },
    { surface: 'شَهْر', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ش-ه-ر', gloss: 'month', category: 'common' },
    { surface: 'يَوْم', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ي-و-م', gloss: 'day', category: 'common' },
    { surface: 'تَيَّار', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ت-ي-ر', gloss: 'current / movement', category: 'common' },
    { surface: 'مَسْؤُولِيَّة', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'س-أ-ل', gloss: 'responsibility', category: 'common' },
    { surface: 'دِيمُوقْرَاطِيَّة', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], gloss: 'democracy', category: 'common' },
    { surface: 'حُرَّة', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ح-ر-ر', gloss: 'free (f)', category: 'common' },
    { surface: 'يَهُود', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], gloss: 'Jews', category: 'common' },
    { surface: 'زُعَمَاء', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ز-ع-م', gloss: 'leaders', category: 'common' },
    { surface: 'أَجَانِب', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ج-ن-ب', gloss: 'foreigners', category: 'common' },
    { surface: 'مُنْتَدَى', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ن-د-ي', gloss: 'forum', category: 'common' },
    { surface: 'اِحْتِيَاطِيّ', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'ح-و-ط', gloss: 'reserve', category: 'common' },
    { surface: 'إِمَارَات', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], root: 'أ-م-ر', gloss: 'emirates', category: 'common' },
    { surface: 'أُوكْرَانِيَا', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], gloss: 'Ukraine', diptote: true, category: 'location' },
    { surface: 'بِرِيطَانِيَا', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], gloss: 'Britain', diptote: true, category: 'location' },
    { surface: 'أُسْتْرَالِيَا', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], gloss: 'Australia', diptote: true, category: 'location' },
    { surface: 'دُبَيّ', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], gloss: 'Dubai', category: 'location' },
    { surface: 'دِلْهِي', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], gloss: 'Delhi', category: 'location' },
    { surface: 'نِيُو', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], gloss: 'New (loanword)', category: 'common' },
    { surface: 'بِكِين', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], gloss: 'Beijing', category: 'location' },
    { surface: 'مَاكَاو', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], gloss: 'Macau', category: 'location' },
    // Country / place names (diptote locations unless definite by ال)
    { surface: 'مِصْر', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], gloss: 'Egypt', diptote: true, category: 'location' },
    { surface: 'سُورِيَا', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], gloss: 'Syria', diptote: true, category: 'location' },
    { surface: 'غَزَّة', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], gloss: 'Gaza', diptote: true, category: 'location' },
    { surface: 'فِلَسْطِين', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], gloss: 'Palestine', diptote: true, category: 'location' },
    { surface: 'إِيرَان', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], gloss: 'Iran', diptote: true, category: 'location' },
    { surface: 'أَمْرِيكَا', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], gloss: 'America', diptote: true, category: 'location' },
    { surface: 'تُرْكِيَا', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], gloss: 'Turkey', diptote: true, category: 'location' },
    { surface: 'إِسْرَائِيل', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], gloss: 'Israel', diptote: true, category: 'location' },
    { surface: 'لُبْنَان', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], gloss: 'Lebanon', diptote: true, category: 'location' },
    { surface: 'صِين', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], gloss: 'China', diptote: true, category: 'location' },
    { surface: 'أُورُوبَّا', gender: 'F', implicit_cases: ['Nom', 'Acc', 'Gen'], gloss: 'Europe', diptote: true, category: 'location' },
    { surface: 'أَزْهَر', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], gloss: 'al-Azhar', category: 'proper' },
    { surface: 'يُورَانِيُوم', gender: 'M', implicit_cases: ['Nom', 'Acc', 'Gen'], gloss: 'uranium (loanword)', category: 'common' },
  ],
};

export interface PresetSentence {
  id: string;
  arabic: string;
  label: string;
  expectedBehavior: string;
}

export const PRESET_SENTENCES: PresetSentence[] = [
  {
    id: 'preset-vso-tiebreak',
    arabic: 'ضَرَبَ مُوسَى عِيسَى',
    label: 'Maqsur VSO Tie-Break',
    expectedBehavior: 'VSO wins uniquely (cost 1 vs 5)',
  },
  {
    id: 'preset-vos-gender',
    arabic: 'ضَرَبَتْ مُوسَى سَلْمَى',
    label: 'Gender-Disambiguated VOS',
    expectedBehavior: 'VOS wins uniquely (cost 5)',
  },
  {
    id: 'preset-halt-agreement',
    arabic: 'كَتَبَتْ الطَّالِبُ الدَّرْسَ',
    label: 'Agreement Violation',
    expectedBehavior: '0 valid parses → HALT',
  },
  {
    id: 'preset-explicit-vso',
    arabic: 'كَتَبَ الطَّالِبُ الدَّرْسَ',
    label: 'Explicit Case VSO',
    expectedBehavior: 'VSO wins uniquely (cost 1)',
  },
  {
    id: 'preset-nominal-isa',
    arabic: 'الطَّالِبُ إِنْسَانٌ',
    label: 'Nominal IS-A (مبتدأ وخبر)',
    expectedBehavior: 'IS_A verified (Nom + Gender)',
  },
  {
    id: 'preset-prep-in',
    arabic: 'مُوسَى فِي مَسْقَطَ',
    label: 'Location IN (جار ومجرور)',
    expectedBehavior: 'IN verified (Diptote Gen)',
  },
  {
    id: 'preset-negation-guard',
    arabic: 'لَمْ يَضْرِبْ مُوسَى عِيسَى',
    label: 'Negation Guard (لَمْ)',
    expectedBehavior: 'NOT(fact) → Contradiction Guard',
  },
];

const VALID_POS = new Set<string>(['V', 'N', 'P', 'NEG', 'OP']);
const VALID_GENDER = new Set<string>(['M', 'F']);
const VALID_CASES = new Set<string>(['Nom', 'Acc', 'Gen', 'None']);

export interface BulkRootImportResult {
  valid: boolean;
  addedCount: number;
  skippedCount: number;
  corpus?: LexiconCorpus;
  errors: string[];
}

/**
 * Exports the current corpus roots as a clean deterministic JSON array pack.
 */
export function exportRootsPackJson(corpus: LexiconCorpus): string {
  return JSON.stringify(
    {
      format: 'mizan-root-pack-v1',
      count: corpus.roots.length,
      roots: corpus.roots,
    },
    null,
    2
  );
}

/**
 * Bulk-imports a JSON array of triliteral roots (or `{ roots: [...] }` object)
 * and merges newly validated roots into the active lexicon corpus.
 */
export function parseAndMergeRootsJson(
  rawJson: string,
  baseCorpus: LexiconCorpus
): BulkRootImportResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch (err) {
    return {
      valid: false,
      addedCount: 0,
      skippedCount: 0,
      errors: [`Invalid JSON: ${err instanceof Error ? err.message : 'parse error'}`],
    };
  }

  const rawList: unknown[] | null = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as Record<string, unknown>).roots)
      ? ((parsed as Record<string, unknown>).roots as unknown[])
      : null;

  if (!rawList) {
    return {
      valid: false,
      addedCount: 0,
      skippedCount: 0,
      errors: ['Expected a JSON array of roots or an object with a "roots" array.'],
    };
  }

  const errors: string[] = [];
  const existingSet = new Set(baseCorpus.roots.map((r) => r.root));
  const merged = [...baseCorpus.roots];
  let addedCount = 0;
  let skippedCount = 0;

  rawList.forEach((item, idx) => {
    if (!item || typeof item !== 'object') {
      errors.push(`roots[${idx}] must be an object.`);
      return;
    }
    const r = item as Record<string, unknown>;
    if (typeof r.root !== 'string' || !extractRadicals(r.root)) {
      errors.push(`roots[${idx}].root must contain 3 hyphen-separated radicals.`);
      return;
    }
    const cleanRoot = r.root.trim();
    const meaning =
      typeof r.core_meaning === 'string' && r.core_meaning.trim()
        ? r.core_meaning.trim()
        : 'custom root';

    if (existingSet.has(cleanRoot)) {
      skippedCount++;
      return;
    }

    existingSet.add(cleanRoot);
    merged.push({
      root: cleanRoot,
      core_meaning: meaning,
      ...(r.verb_class === 'fa3ala' || r.verb_class === 'fa3ila'
        ? { verb_class: r.verb_class }
        : {}),
      ...(r.jussive_vowel === 'kasra' ||
      r.jussive_vowel === 'damma' ||
      r.jussive_vowel === 'fatha'
        ? { jussive_vowel: r.jussive_vowel }
        : {}),
    });
    addedCount++;
  });

  if (errors.length > 0 && addedCount === 0) {
    return { valid: false, addedCount: 0, skippedCount, errors };
  }

  return {
    valid: true,
    addedCount,
    skippedCount,
    corpus: {
      ...baseCorpus,
      roots: merged,
    },
    errors,
  };
}

/**
 * Splits a root notation such as "ف-ل-ق" into exactly 3 radical characters.
 */
export function extractRadicals(root: string): [string, string, string] | null {
  const parts = root
    .split(/[-–—\s]+/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
  if (parts.length !== 3) {
    return null;
  }
  return [parts[0], parts[1], parts[2]];
}

/**
 * Validates and normalizes an uploaded custom JSON lexicon corpus.
 */
export function parseAndValidateCorpus(rawJson: string): CorpusValidationResult {
  const errors: string[] = [];
  let parsed: unknown;

  try {
    parsed = JSON.parse(rawJson);
  } catch (err) {
    return {
      valid: false,
      errors: [`Invalid JSON syntax: ${err instanceof Error ? err.message : 'Unable to parse file'}`],
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      valid: false,
      errors: ['Corpus root must be a JSON object with "roots", "patterns", and "proper_nouns" arrays.'],
    };
  }

  const obj = parsed as Record<string, unknown>;

  if (!Array.isArray(obj.roots)) {
    errors.push('Missing or invalid "roots" array.');
  }
  if (!Array.isArray(obj.patterns)) {
    errors.push('Missing or invalid "patterns" array.');
  }
  if (!Array.isArray(obj.proper_nouns)) {
    errors.push('Missing or invalid "proper_nouns" array.');
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  const roots: RootEntry[] = [];
  (obj.roots as unknown[]).forEach((entry, idx) => {
    if (!entry || typeof entry !== 'object') {
      errors.push(`roots[${idx}] must be an object.`);
      return;
    }
    const r = entry as Record<string, unknown>;
    if (typeof r.root !== 'string' || !extractRadicals(r.root)) {
      errors.push(`roots[${idx}].root must contain 3 hyphen-separated radicals (e.g. "ك-ت-ب").`);
      return;
    }
    if (typeof r.core_meaning !== 'string' || r.core_meaning.trim().length === 0) {
      errors.push(`roots[${idx}].core_meaning must be a non-empty string.`);
      return;
    }
    roots.push({ root: r.root.trim(), core_meaning: r.core_meaning.trim() });
  });

  const patterns: PatternEntry[] = [];
  (obj.patterns as unknown[]).forEach((entry, idx) => {
    if (!entry || typeof entry !== 'object') {
      errors.push(`patterns[${idx}] must be an object.`);
      return;
    }
    const p = entry as Record<string, unknown>;
    if (typeof p.pattern !== 'string' || p.pattern.trim().length === 0) {
      errors.push(`patterns[${idx}].pattern must be a non-empty string.`);
      return;
    }
    if (typeof p.pos !== 'string' || !VALID_POS.has(p.pos)) {
      errors.push(`patterns[${idx}].pos must be "V" or "N".`);
      return;
    }
    if (typeof p.gender !== 'string' || !VALID_GENDER.has(p.gender)) {
      errors.push(`patterns[${idx}].gender must be "M" or "F".`);
      return;
    }
    if (typeof p.role !== 'string' || p.role.trim().length === 0) {
      errors.push(`patterns[${idx}].role must be a non-empty string.`);
      return;
    }
    if (
      typeof p.vowel_template !== 'string' ||
      !p.vowel_template.includes('C1') ||
      !p.vowel_template.includes('C2') ||
      !p.vowel_template.includes('C3')
    ) {
      errors.push(`patterns[${idx}].vowel_template must include C1, C2, and C3 placeholders.`);
      return;
    }
    const trimmedTemplate = p.vowel_template.trim();
    const inferredMaqsur =
      typeof p.is_maqsur === 'boolean' ? p.is_maqsur : trimmedTemplate.endsWith('ى');
    patterns.push({
      pattern: p.pattern.trim(),
      pos: p.pos as PartOfSpeech,
      gender: p.gender as Gender,
      role: p.role.trim(),
      vowel_template: trimmedTemplate,
      ...(inferredMaqsur ? { is_maqsur: true } : {}),
    });
  });

  const proper_nouns: ProperNounEntry[] = [];
  (obj.proper_nouns as unknown[]).forEach((entry, idx) => {
    if (!entry || typeof entry !== 'object') {
      errors.push(`proper_nouns[${idx}] must be an object.`);
      return;
    }
    const pn = entry as Record<string, unknown>;
    if (typeof pn.surface !== 'string' || pn.surface.trim().length === 0) {
      errors.push(`proper_nouns[${idx}].surface must be a non-empty string.`);
      return;
    }
    if (typeof pn.gender !== 'string' || !VALID_GENDER.has(pn.gender)) {
      errors.push(`proper_nouns[${idx}].gender must be "M" or "F".`);
      return;
    }
    if (
      !Array.isArray(pn.implicit_cases) ||
      pn.implicit_cases.length === 0 ||
      !pn.implicit_cases.every((c) => typeof c === 'string' && VALID_CASES.has(c))
    ) {
      errors.push(
        `proper_nouns[${idx}].implicit_cases must be a non-empty array of valid cases ("Nom", "Acc", "Gen").`
      );
      return;
    }
    proper_nouns.push({
      surface: pn.surface.trim(),
      gender: pn.gender as Gender,
      implicit_cases: pn.implicit_cases as GrammaticalCase[],
      ...(typeof pn.root === 'string' && pn.root.trim() ? { root: pn.root.trim() } : {}),
      ...(typeof pn.gloss === 'string' && pn.gloss.trim() ? { gloss: pn.gloss.trim() } : {}),
    });
  });

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    corpus: { roots, patterns, proper_nouns },
    errors: [],
  };
}

const corpusSignatureCache = new WeakMap<
  LexiconCorpus,
  { rLen: number; pLen: number; nLen: number; sig: string }
>();

/**
 * Produces a deterministic fingerprint string for cache key isolation whenever
 * a user switches or uploads a custom corpus. Memoized via WeakMap so 500+
 * root O(1) index lookups do not re-serialize the corpus per token.
 *
 * Latency (2026-12-30): the fingerprint is a short dual-FNV hash of the
 * same serialized fields, not the serialization itself. With the full
 * packs loaded the old signature was 332,378 chars, and every
 * generateTokenVocalizations call template-concatenated and compared it
 * (`${index.signature}|${ontology}…`), forcing a flatten+compare of the
 * whole string: ~1.5–2.9 ms per token call, cached or not (GATE3 pays
 * it per token; proof-cache keys likewise). Consumers only ever compare
 * signatures for equality or embed them in cache keys, so the short
 * hash (two independent 32-bit FNV-1a passes + field counts + total
 * serialized length) preserves cache-isolation semantics exactly for
 * any realistic corpus pair.
 */
export function computeCorpusSignature(corpus: LexiconCorpus): string {
  const cached = corpusSignatureCache.get(corpus);
  if (
    cached &&
    cached.rLen === corpus.roots.length &&
    cached.pLen === corpus.patterns.length &&
    cached.nLen === corpus.proper_nouns.length
  ) {
    return cached.sig;
  }
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193 ^ 0x9e3779b9;
  let totalLen = 0;
  const feed = (raw: string) => {
    const s = String(raw ?? '');
    totalLen += s.length + 1;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 0x01000193);
      h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b);
    }
    // Field separator, mirroring the old ':'/'|' joins.
    h1 = Math.imul(h1 ^ 0x7c, 0x01000193);
    h2 = Math.imul(h2 ^ 0x7c, 0x85ebca6b);
  };
  for (const r of corpus.roots) {
    feed(r.root); feed(r.core_meaning);
    feed(String(r.bitmask10 ?? '')); feed(String(r.human ?? ''));
  }
  for (const p of corpus.patterns) {
    feed(p.pattern); feed(p.pos); feed(p.gender);
    feed(p.vowel_template); feed(p.is_maqsur ? '1' : '0');
  }
  for (const n of corpus.proper_nouns) {
    feed(n.surface); feed(n.gender); feed(n.implicit_cases.join(','));
  }
  const sig =
    `sig:${corpus.roots.length}.${corpus.patterns.length}.${corpus.proper_nouns.length}` +
    `:${totalLen}:${(h1 >>> 0).toString(16)}:${(h2 >>> 0).toString(16)}`;
  corpusSignatureCache.set(corpus, {
    rLen: corpus.roots.length,
    pLen: corpus.patterns.length,
    nLen: corpus.proper_nouns.length,
    sig,
  });
  return sig;
}
