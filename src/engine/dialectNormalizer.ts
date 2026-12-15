/**
 * Mīzān Multi-Dialect Arabic & Franco-Arab Normalization Engine (100% Deterministic, Zero-LLM)
 *
 * Bridges major spoken Arabic dialects directly into canonical Classical / MSA Arabic IR
 * before morphological root-unzipping, Tropical verification, and correspondence synthesis:
 *   - Egyptian (المصرية)
 *   - Gulf / Khaleeji (الخليجية)
 *   - Levantine (الشامية)
 *   - Maghrebi (المغاربية)
 *   - Franco-Arab / Arabizi (الفرانكو)
 *
 * STRICT INVARIANT:
 *   Pure Classical/MSA Arabic sentences MUST pass through with `wasNormalized: false`
 *   and `detectedDialect: 'msa'` without altering a single character.
 */

import { stripDiacritics } from './lexicon';
import { V7_BRIDGE_FUNCTION_WORDS } from './v7DialectBridge.generated';

export type ArabicDialectId =
  | 'msa'
  | 'egyptian'
  | 'gulf'
  | 'levantine'
  | 'maghrebi'
  | 'franco';

export interface DialectRewriteItem {
  original: string;
  normalized: string;
  dialect: ArabicDialectId;
  rule: string;
}

export type DialectPragmaticHint =
  | 'GREETING'
  | 'HOW_ARE_YOU'
  | 'THANKS'
  | 'FAREWELL'
  | 'HELP'
  | 'ACKNOWLEDGE'
  | 'REQUEST_DRAFT'
  | 'REQUEST_REPLY';

export interface DialectNormalizationResult {
  detectedDialect: ArabicDialectId;
  dialectLabel: string;
  dialectArabicLabel: string;
  wasNormalized: boolean;
  originalInput: string;
  normalizedArabic: string;
  rewrites: DialectRewriteItem[];
  pragmaticHint?: DialectPragmaticHint;
}

export const DIALECT_LABELS: Record<ArabicDialectId, { en: string; ar: string }> = {
  msa: { en: 'Classical / MSA Arabic', ar: 'العربية الفصحى' },
  egyptian: { en: 'Egyptian Arabic', ar: 'اللهجة المصرية' },
  gulf: { en: 'Gulf / Khaleeji Arabic', ar: 'اللهجة الخليجية' },
  levantine: { en: 'Levantine Arabic', ar: 'اللهجة الشامية' },
  maghrebi: { en: 'Maghrebi Arabic', ar: 'اللهجة المغاربية' },
  franco: { en: 'Franco-Arab (Arabizi)', ar: 'الفرانكو' },
};

interface MultiWordDialectRule {
  pattern: RegExp;
  replacement: string;
  dialect: ArabicDialectId;
  label: string;
  hint?: DialectPragmaticHint;
}

interface SingleWordDialectEntry {
  msa: string;
  dialect: ArabicDialectId;
  gloss: string;
  hint?: DialectPragmaticHint;
}

/**
 * Multi-word dialectal idioms and grammatical constructions normalized BEFORE
 * token-level lexicon replacement.
 */
const MULTI_WORD_DIALECT_RULES: MultiWordDialectRule[] = [
  // Egyptian idioms & verbal constructions
  { pattern: /(?:^|\s)عامل\s+[إا]يه(?=\s|[؟?!.,،]|$)/g, replacement: ' كيف حالك', dialect: 'egyptian', label: 'Egyptian greeting idiom', hint: 'HOW_ARE_YOU' },
  { pattern: /(?:^|\s)عاملة\s+[إا]يه(?=\s|[؟?!.,،]|$)/g, replacement: ' كيف حالك', dialect: 'egyptian', label: 'Egyptian greeting idiom', hint: 'HOW_ARE_YOU' },
  { pattern: /(?:^|\s)أخبارك\s+[إا]يه(?=\s|[؟?!.,،]|$)/g, replacement: ' ما أخبارك', dialect: 'egyptian', label: 'Egyptian inquiry idiom', hint: 'HOW_ARE_YOU' },
  { pattern: /(?:^|\s)اخبارك\s+[إا]يه(?=\s|[؟?!.,،]|$)/g, replacement: ' ما أخبارك', dialect: 'egyptian', label: 'Egyptian inquiry idiom', hint: 'HOW_ARE_YOU' },
  { pattern: /(?:^|\s)تقدر\s+تعمل\s+[إا]يه(?=\s|[؟?!.,،]|$)/g, replacement: ' ماذا تستطيع أن تفعل', dialect: 'egyptian', label: 'Egyptian capability query', hint: 'HELP' },
  { pattern: /(?:^|\s)عايز\s+[أا]كتب(?=\s|$)/g, replacement: ' أريد أن أكتب', dialect: 'egyptian', label: 'Egyptian volitive construction', hint: 'REQUEST_DRAFT' },
  { pattern: /(?:^|\s)عاوز\s+[أا]كتب(?=\s|$)/g, replacement: ' أريد أن أكتب', dialect: 'egyptian', label: 'Egyptian volitive construction', hint: 'REQUEST_DRAFT' },
  { pattern: /(?:^|\s)عايز\s+[أا]رد(?=\s|$)/g, replacement: ' أريد أن أرد', dialect: 'egyptian', label: 'Egyptian reply request', hint: 'REQUEST_REPLY' },
  { pattern: /(?:^|\s)مش\s+فاهم(?=\s|[؟?!.,،]|$)/g, replacement: ' لا أفهم', dialect: 'egyptian', label: 'Egyptian negation' },
  { pattern: /(?:^|\s)مش\s+عارف(?=\s|[؟?!.,،]|$)/g, replacement: ' لا أعرف', dialect: 'egyptian', label: 'Egyptian negation' },
  { pattern: /(?:^|\s)ما\s+فيش(?=\s|[؟?!.,،]|$)/g, replacement: ' لا يوجد', dialect: 'egyptian', label: 'Egyptian existential negation' },
  { pattern: /(?:^|\s)مفيش(?=\s|[؟?!.,،]|$)/g, replacement: ' لا يوجد', dialect: 'egyptian', label: 'Egyptian existential negation' },

  // Gulf / Khaleeji idioms
  { pattern: /(?:^|\s)يا\s+طويل\s+العمر(?=\s|[؟?!.,،]|$)/g, replacement: ' سيدي الكريم', dialect: 'gulf', label: 'Gulf honorific' },
  { pattern: /(?:^|\s)ما\s+قصرت(?=\s|[؟?!.,،]|$)/g, replacement: ' شكرا جزيلا', dialect: 'gulf', label: 'Gulf gratitude idiom', hint: 'THANKS' },
  { pattern: /(?:^|\s)وش\s+تقدر\s+تسوي(?=\s|[؟?!.,،]|$)/g, replacement: ' ماذا تستطيع أن تفعل', dialect: 'gulf', label: 'Gulf capability query', hint: 'HELP' },
  { pattern: /(?:^|\s)الله\s+يعطيك\s+العافية(?=\s|[؟?!.,،]|$)/g, replacement: ' شكرا جزيلا', dialect: 'gulf', label: 'Gulf/Pan-Arab gratitude', hint: 'THANKS' },
  { pattern: /(?:^|\s)أبي\s+[أا]كتب(?=\s|$)/g, replacement: ' أريد أن أكتب', dialect: 'gulf', label: 'Gulf volitive', hint: 'REQUEST_DRAFT' },
  { pattern: /(?:^|\s)ابي\s+[أا]كتب(?=\s|$)/g, replacement: ' أريد أن أكتب', dialect: 'gulf', label: 'Gulf volitive', hint: 'REQUEST_DRAFT' },
  { pattern: /(?:^|\s)أبغى\s+[أا]كتب(?=\s|$)/g, replacement: ' أريد أن أكتب', dialect: 'gulf', label: 'Gulf volitive', hint: 'REQUEST_DRAFT' },
  { pattern: /(?:^|\s)ابغى\s+[أا]كتب(?=\s|$)/g, replacement: ' أريد أن أكتب', dialect: 'gulf', label: 'Gulf volitive', hint: 'REQUEST_DRAFT' },
  { pattern: /(?:^|\s)ودي\s+[أا]كتب(?=\s|$)/g, replacement: ' أريد أن أكتب', dialect: 'gulf', label: 'Gulf volitive', hint: 'REQUEST_DRAFT' },

  // Levantine idioms
  { pattern: /(?:^|\s)يعطيك\s+العافية(?=\s|[؟?!.,،]|$)/g, replacement: ' شكرا جزيلا', dialect: 'levantine', label: 'Levantine gratitude', hint: 'THANKS' },
  { pattern: /(?:^|\s)شو\s+[أا]خبارك(?=\s|[؟?!.,،]|$)/g, replacement: ' كيف حالك', dialect: 'levantine', label: 'Levantine greeting', hint: 'HOW_ARE_YOU' },
  { pattern: /(?:^|\s)شو\s+بتعمل(?=\s|[؟?!.,،]|$)/g, replacement: ' ماذا تستطيع أن تفعل', dialect: 'levantine', label: 'Levantine capability query', hint: 'HELP' },
  { pattern: /(?:^|\s)بدي\s+[أا]كتب(?=\s|$)/g, replacement: ' أريد أن أكتب', dialect: 'levantine', label: 'Levantine volitive', hint: 'REQUEST_DRAFT' },
  { pattern: /(?:^|\s)بدي\s+[أا]رد(?=\s|$)/g, replacement: ' أريد أن أرد', dialect: 'levantine', label: 'Levantine reply request', hint: 'REQUEST_REPLY' },
  { pattern: /(?:^|\s)ما\s+في(?=\s|[؟?!.,،]|$)/g, replacement: ' لا يوجد', dialect: 'levantine', label: 'Levantine existential negation' },
  { pattern: /(?:^|\s)عم\s+([\u0621-\u064A]{3,})(?=\s|[؟?!.,،]|$)/g, replacement: ' $1', dialect: 'levantine', label: 'Levantine progressive aspect عم' },
  { pattern: /(?:^|\s)رح\s+([\u0621-\u064A]{3,})(?=\s|[؟?!.,،]|$)/g, replacement: ' س$1', dialect: 'levantine', label: 'Levantine future marker رح' },

  // Maghrebi idioms
  { pattern: /(?:^|\s)واش\s+راك(?=\s|[؟?!.,،]|$)/g, replacement: ' كيف حالك', dialect: 'maghrebi', label: 'Maghrebi greeting', hint: 'HOW_ARE_YOU' },
  { pattern: /(?:^|\s)لاباس\s+عليك(?=\s|[؟?!.,،]|$)/g, replacement: ' كيف حالك', dialect: 'maghrebi', label: 'Maghrebi greeting', hint: 'HOW_ARE_YOU' },
  { pattern: /(?:^|\s)بغيت\s+نكتب(?=\s|$)/g, replacement: ' أريد أن أكتب', dialect: 'maghrebi', label: 'Maghrebi volitive', hint: 'REQUEST_DRAFT' },
  { pattern: /(?:^|\s)بغيت\s+[أا]كتب(?=\s|$)/g, replacement: ' أريد أن أكتب', dialect: 'maghrebi', label: 'Maghrebi volitive', hint: 'REQUEST_DRAFT' },

  // Generalized pan-Arabic volitive construction ("عايز اشرب" / "بدي اروح" / "أبي آكل" / "بغيت نشرب" -> "أريد أن أ<verb>")
  { pattern: /(?:^|\s)(?:عايز|عاوز|عايزة|عاوزة)\s+[أا]([\u0621-\u064A]{2,})(?=\s|[؟?!.,،]|$)/g, replacement: ' أريد أن أ$1', dialect: 'egyptian', label: 'Egyptian generalized volitive' },
  { pattern: /(?:^|\s)(?:أبي|ابي|أبغى|ابغى|ودي)\s+[أا]([\u0621-\u064A]{2,})(?=\s|[؟?!.,،]|$)/g, replacement: ' أريد أن أ$1', dialect: 'gulf', label: 'Gulf generalized volitive' },
  { pattern: /(?:^|\s)بدي\s+[أا]([\u0621-\u064A]{2,})(?=\s|[؟?!.,،]|$)/g, replacement: ' أريد أن أ$1', dialect: 'levantine', label: 'Levantine generalized volitive' },
  { pattern: /(?:^|\s)بغيت\s+[نأا]([\u0621-\u064A]{2,})(?=\s|[؟?!.,،]|$)/g, replacement: ' أريد أن أ$1', dialect: 'maghrebi', label: 'Maghrebi generalized volitive' },
];

/**
 * Single-word regional dialect -> Canonical MSA dictionary.
 * Keys are bare (diacritic-stripped) Arabic strings.
 */
const SINGLE_WORD_DIALECT_MAP: Record<string, SingleWordDialectEntry> = {
  // Egyptian (المصرية)
  'إزيك': { msa: 'كيف حالك', dialect: 'egyptian', gloss: 'how are you', hint: 'HOW_ARE_YOU' },
  'ازيك': { msa: 'كيف حالك', dialect: 'egyptian', gloss: 'how are you', hint: 'HOW_ARE_YOU' },
  'إزيكم': { msa: 'كيف حالكم', dialect: 'egyptian', gloss: 'how are you all', hint: 'HOW_ARE_YOU' },
  'ازيكم': { msa: 'كيف حالكم', dialect: 'egyptian', gloss: 'how are you all', hint: 'HOW_ARE_YOU' },
  'عايز': { msa: 'أريد', dialect: 'egyptian', gloss: 'want' },
  'عاوز': { msa: 'أريد', dialect: 'egyptian', gloss: 'want' },
  'عايزة': { msa: 'أريد', dialect: 'egyptian', gloss: 'want (f)' },
  'عاوزة': { msa: 'أريد', dialect: 'egyptian', gloss: 'want (f)' },
  'مش': { msa: 'ليس', dialect: 'egyptian', gloss: 'not' },
  'عشان': { msa: 'لأن', dialect: 'egyptian', gloss: 'because / for' },
  'علشان': { msa: 'لأن', dialect: 'egyptian', gloss: 'because / for' },
  'ليه': { msa: 'لماذا', dialect: 'egyptian', gloss: 'why' },
  'إيه': { msa: 'ماذا', dialect: 'egyptian', gloss: 'what' },
  'ايه': { msa: 'ماذا', dialect: 'egyptian', gloss: 'what' },
  'فين': { msa: 'أين', dialect: 'egyptian', gloss: 'where' },
  'إمتى': { msa: 'متى', dialect: 'egyptian', gloss: 'when' },
  'امتى': { msa: 'متى', dialect: 'egyptian', gloss: 'when' },
  'مين': { msa: 'من', dialect: 'egyptian', gloss: 'who' },
  'كده': { msa: 'هكذا', dialect: 'egyptian', gloss: 'like this' },
  'كدا': { msa: 'هكذا', dialect: 'egyptian', gloss: 'like this' },
  'دلوقتي': { msa: 'الآن', dialect: 'egyptian', gloss: 'now' },
  'دلوقت': { msa: 'الآن', dialect: 'egyptian', gloss: 'now' },
  'بكرة': { msa: 'غدا', dialect: 'egyptian', gloss: 'tomorrow' },
  'امبارح': { msa: 'أمس', dialect: 'egyptian', gloss: 'yesterday' },
  'إمبارح': { msa: 'أمس', dialect: 'egyptian', gloss: 'yesterday' },
  'الواد': { msa: 'الولد', dialect: 'egyptian', gloss: 'the boy' },
  'حاجة': { msa: 'شيء', dialect: 'egyptian', gloss: 'thing' },
  'شغل': { msa: 'عمل', dialect: 'egyptian', gloss: 'work' },
  'فلوس': { msa: 'مال', dialect: 'egyptian', gloss: 'money' },
  'كتير': { msa: 'كثير', dialect: 'egyptian', gloss: 'much / many' },
  'أوي': { msa: 'جدا', dialect: 'egyptian', gloss: 'very' },
  'اوي': { msa: 'جدا', dialect: 'egyptian', gloss: 'very' },
  'قوي': { msa: 'جدا', dialect: 'egyptian', gloss: 'very' },
  'شوية': { msa: 'قليلا', dialect: 'egyptian', gloss: 'a little' },
  'بتاع': { msa: 'خاص بـ', dialect: 'egyptian', gloss: 'belonging to' },
  'بتاعة': { msa: 'خاصة بـ', dialect: 'egyptian', gloss: 'belonging to (f)' },
  'دي': { msa: 'هذه', dialect: 'egyptian', gloss: 'this (f)' },
  'ده': { msa: 'هذا', dialect: 'egyptian', gloss: 'this (m)' },
  'مية': { msa: 'ماء', dialect: 'egyptian', gloss: 'water' },
  'ميه': { msa: 'ماء', dialect: 'egyptian', gloss: 'water' },
  'ماية': { msa: 'ماء', dialect: 'egyptian', gloss: 'water' },
  'مايه': { msa: 'ماء', dialect: 'egyptian', gloss: 'water' },
  'احنا': { msa: 'نحن', dialect: 'egyptian', gloss: 'we' },
  'إحنا': { msa: 'نحن', dialect: 'egyptian', gloss: 'we' },
  'اشرب': { msa: 'أشرب', dialect: 'egyptian', gloss: 'drink (1sg)' },
  'اروح': { msa: 'أذهب', dialect: 'egyptian', gloss: 'go (1sg)' },
  'أروح': { msa: 'أذهب', dialect: 'egyptian', gloss: 'go (1sg)' },
  'انزل': { msa: 'أنزل', dialect: 'egyptian', gloss: 'go down (1sg)' },
  'اجي': { msa: 'آتي', dialect: 'egyptian', gloss: 'come (1sg)' },
  'أجي': { msa: 'آتي', dialect: 'egyptian', gloss: 'come (1sg)' },
  'اتعلم': { msa: 'أتعلم', dialect: 'egyptian', gloss: 'learn (1sg)' },
  'دول': { msa: 'هؤلاء', dialect: 'egyptian', gloss: 'these' },
  'ماشي': { msa: 'حسنا', dialect: 'egyptian', gloss: 'okay', hint: 'ACKNOWLEDGE' },
  'كويس': { msa: 'جيد', dialect: 'egyptian', gloss: 'good' },
  'كويسة': { msa: 'جيدة', dialect: 'egyptian', gloss: 'good (f)' },
  'تسلم': { msa: 'شكرا لك', dialect: 'egyptian', gloss: 'thank you', hint: 'THANKS' },
  'ابعتلي': { msa: 'أرسل لي', dialect: 'egyptian', gloss: 'send me' },
  'ابعت': { msa: 'أرسل', dialect: 'egyptian', gloss: 'send' },
  'بعت': { msa: 'أرسل', dialect: 'egyptian', gloss: 'sent' },
  'خليها': { msa: 'اجعلها', dialect: 'egyptian', gloss: 'make it (f)' },
  'خليه': { msa: 'اجعله', dialect: 'egyptian', gloss: 'make it (m)' },
  'أكتر': { msa: 'أكثر', dialect: 'egyptian', gloss: 'more' },
  'اكتر': { msa: 'أكثر', dialect: 'egyptian', gloss: 'more' },
  'إيميل': { msa: 'رسالة بريد إلكتروني', dialect: 'egyptian', gloss: 'email' },
  'ايميل': { msa: 'رسالة بريد إلكتروني', dialect: 'egyptian', gloss: 'email' },

  // Gulf / Khaleeji (الخليجية)
  'شلونك': { msa: 'كيف حالك', dialect: 'gulf', gloss: 'how are you', hint: 'HOW_ARE_YOU' },
  'شلونكم': { msa: 'كيف حالكم', dialect: 'gulf', gloss: 'how are you all', hint: 'HOW_ARE_YOU' },
  'شحالك': { msa: 'كيف حالك', dialect: 'gulf', gloss: 'how are you', hint: 'HOW_ARE_YOU' },
  'شخبارك': { msa: 'كيف حالك', dialect: 'gulf', gloss: 'what is your news', hint: 'HOW_ARE_YOU' },
  'وش': { msa: 'ماذا', dialect: 'gulf', gloss: 'what' },
  'شنو': { msa: 'ماذا', dialect: 'gulf', gloss: 'what' },
  'ايش': { msa: 'ماذا', dialect: 'gulf', gloss: 'what' },
  'إيش': { msa: 'ماذا', dialect: 'gulf', gloss: 'what' },
  'وين': { msa: 'أين', dialect: 'gulf', gloss: 'where' },
  'ليش': { msa: 'لماذا', dialect: 'gulf', gloss: 'why' },
  'منو': { msa: 'من', dialect: 'gulf', gloss: 'who' },
  'أبي': { msa: 'أريد', dialect: 'gulf', gloss: 'I want' },
  'ابي': { msa: 'أريد', dialect: 'gulf', gloss: 'I want' },
  'أبغى': { msa: 'أريد', dialect: 'gulf', gloss: 'I want' },
  'ابغى': { msa: 'أريد', dialect: 'gulf', gloss: 'I want' },
  'ابغي': { msa: 'أريد', dialect: 'gulf', gloss: 'I want' },
  'يبي': { msa: 'يريد', dialect: 'gulf', gloss: 'he wants' },
  'يبغى': { msa: 'يريد', dialect: 'gulf', gloss: 'he wants' },
  'ودي': { msa: 'أود', dialect: 'gulf', gloss: 'I would like' },
  'زين': { msa: 'جيد', dialect: 'gulf', gloss: 'good', hint: 'ACKNOWLEDGE' },
  'واجد': { msa: 'كثير', dialect: 'gulf', gloss: 'a lot' },
  'وايد': { msa: 'كثير', dialect: 'gulf', gloss: 'a lot' },
  'الحين': { msa: 'الآن', dialect: 'gulf', gloss: 'now' },
  'هالحين': { msa: 'الآن', dialect: 'gulf', gloss: 'right now' },
  'باجر': { msa: 'غدا', dialect: 'gulf', gloss: 'tomorrow' },
  'مشكور': { msa: 'شكرا جزيلا', dialect: 'gulf', gloss: 'thank you', hint: 'THANKS' },
  'طرش': { msa: 'أرسل', dialect: 'gulf', gloss: 'send' },
  'طرشت': { msa: 'أرسلت', dialect: 'gulf', gloss: 'I sent' },
  'طرشلي': { msa: 'أرسل لي', dialect: 'gulf', gloss: 'send me' },
  'عطني': { msa: 'أعطني', dialect: 'gulf', gloss: 'give me' },
  'صج': { msa: 'حقا', dialect: 'gulf', gloss: 'really' },
  'خوش': { msa: 'ممتاز', dialect: 'gulf', gloss: 'excellent' },
  'كفو': { msa: 'أحسنت', dialect: 'gulf', gloss: 'well done' },
  'هلا': { msa: 'أهلا وسهلا', dialect: 'gulf', gloss: 'welcome / hello', hint: 'GREETING' },
  'هلاوالله': { msa: 'أهلا وسهلا', dialect: 'gulf', gloss: 'welcome', hint: 'GREETING' },

  // Levantine (الشامية)
  'كيفك': { msa: 'كيف حالك', dialect: 'levantine', gloss: 'how are you', hint: 'HOW_ARE_YOU' },
  'كيفكن': { msa: 'كيف حالكم', dialect: 'levantine', gloss: 'how are you all', hint: 'HOW_ARE_YOU' },
  'شو': { msa: 'ماذا', dialect: 'levantine', gloss: 'what' },
  'إيمتى': { msa: 'متى', dialect: 'levantine', gloss: 'when' },
  'بدي': { msa: 'أريد', dialect: 'levantine', gloss: 'I want' },
  'بدك': { msa: 'تريد', dialect: 'levantine', gloss: 'you want' },
  'بده': { msa: 'يريد', dialect: 'levantine', gloss: 'he wants' },
  'بدها': { msa: 'تريد', dialect: 'levantine', gloss: 'she wants' },
  'بدنا': { msa: 'نريد', dialect: 'levantine', gloss: 'we want' },
  'هلق': { msa: 'الآن', dialect: 'levantine', gloss: 'now' },
  'هلأ': { msa: 'الآن', dialect: 'levantine', gloss: 'now' },
  'بكرا': { msa: 'غدا', dialect: 'levantine', gloss: 'tomorrow' },
  'مبارح': { msa: 'أمس', dialect: 'levantine', gloss: 'yesterday' },
  'منيح': { msa: 'جيد', dialect: 'levantine', gloss: 'good', hint: 'ACKNOWLEDGE' },
  'منيحة': { msa: 'جيدة', dialect: 'levantine', gloss: 'good (f)' },
  'شوي': { msa: 'قليلا', dialect: 'levantine', gloss: 'a little' },
  'هيك': { msa: 'هكذا', dialect: 'levantine', gloss: 'like this' },
  'مشان': { msa: 'من أجل', dialect: 'levantine', gloss: 'for / because' },
  'كرمال': { msa: 'من أجل', dialect: 'levantine', gloss: 'for the sake of' },
  'يسلمو': { msa: 'شكرا لك', dialect: 'levantine', gloss: 'thank you', hint: 'THANKS' },
  'بعتلي': { msa: 'أرسل لي', dialect: 'levantine', gloss: 'send me' },
  'خبرني': { msa: 'أخبرني', dialect: 'levantine', gloss: 'tell me' },
  'مرحبا': { msa: 'مرحبا بك', dialect: 'levantine', gloss: 'hello', hint: 'GREETING' },

  // Maghrebi (المغاربية)
  'لاباس': { msa: 'كيف حالك', dialect: 'maghrebi', gloss: 'how are you / all good', hint: 'HOW_ARE_YOU' },
  'لباس': { msa: 'كيف حالك', dialect: 'maghrebi', gloss: 'all good', hint: 'HOW_ARE_YOU' },
  'كيداير': { msa: 'كيف حالك', dialect: 'maghrebi', gloss: 'how are you', hint: 'HOW_ARE_YOU' },
  'شنحوالك': { msa: 'كيف حالك', dialect: 'maghrebi', gloss: 'how are you', hint: 'HOW_ARE_YOU' },
  'علاش': { msa: 'لماذا', dialect: 'maghrebi', gloss: 'why' },
  'وقتاش': { msa: 'متى', dialect: 'maghrebi', gloss: 'when' },
  'شكون': { msa: 'من', dialect: 'maghrebi', gloss: 'who' },
  'بغيت': { msa: 'أريد', dialect: 'maghrebi', gloss: 'I want' },
  'نبغي': { msa: 'أريد', dialect: 'maghrebi', gloss: 'I want' },
  'بزاف': { msa: 'كثير جدا', dialect: 'maghrebi', gloss: 'very much' },
  'برشا': { msa: 'كثير جدا', dialect: 'maghrebi', gloss: 'a lot (Tunisian)' },
  'دابا': { msa: 'الآن', dialect: 'maghrebi', gloss: 'now' },
  'دروك': { msa: 'الآن', dialect: 'maghrebi', gloss: 'now (Algerian)' },
  'غدوة': { msa: 'غدا', dialect: 'maghrebi', gloss: 'tomorrow' },
  'البارح': { msa: 'أمس', dialect: 'maghrebi', gloss: 'yesterday' },
  'مزيان': { msa: 'جيد', dialect: 'maghrebi', gloss: 'good', hint: 'ACKNOWLEDGE' },
  'باهي': { msa: 'جيد', dialect: 'maghrebi', gloss: 'good (Tunisian)', hint: 'ACKNOWLEDGE' },
  'يعيشك': { msa: 'شكرا لك', dialect: 'maghrebi', gloss: 'thank you', hint: 'THANKS' },
  'صحيت': { msa: 'شكرا لك', dialect: 'maghrebi', gloss: 'thank you', hint: 'THANKS' },
  'صيفطلي': { msa: 'أرسل لي', dialect: 'maghrebi', gloss: 'send me' },
};

/**
 * Common dialect past-verb negation circumfix stems (`ما كتبش` / `مكتبش` -> `لَمْ يَكْتُبْ`)
 */
const DIALECT_NEG_VERB_STEMS: Record<string, string> = {
  'كتب': 'يَكْتُبْ',
  'قرا': 'يَقْرَأْ',
  'قرأ': 'يَقْرَأْ',
  'فهم': 'يَفْهَمْ',
  'سمع': 'يَسْمَعْ',
  'درس': 'يَدْرُسْ',
  'ضرب': 'يَضْرِبْ',
  'علم': 'يَعْلَمْ',
  'عرف': 'يَعْرِفْ',
  'وصل': 'يَصِلْ',
  'بعت': 'يُرْسِلْ',
  'ارسل': 'يُرْسِلْ',
  'أرسل': 'يُرْسِلْ',
  'دفع': 'يَدْفَعْ',
  'وافق': 'يُوَافِقْ',
  'وقع': 'يُوَقِّعْ',
  'حضر': 'يَحْضُرْ',
  'راح': 'يَذْهَبْ',
  'جاء': 'يَجِئْ',
  'جه': 'يَجِئْ',
  'قال': 'يَقُلْ',
  'عمل': 'يَعْمَلْ',
};

/**
 * Common Egyptian/Levantine `بـ` progressive & `هـ`/`حـ` future verb mappings
 */
const DIALECT_IMPERFECT_STEMS: Record<string, string> = {
  'يكتب': 'يَكْتُبُ',
  'تكتب': 'تَكْتُبُ',
  'اكتب': 'أَكْتُبُ',
  'أكتب': 'أَكْتُبُ',
  'نكتب': 'نَكْتُبُ',
  'يقرأ': 'يَقْرَأُ',
  'يقرا': 'يَقْرَأُ',
  'يدرس': 'يَدْرُسُ',
  'يفهم': 'يَفْهَمُ',
  'يعرف': 'يَعْرِفُ',
  'يعلم': 'يَعْلَمُ',
  'يشتغل': 'يَعْمَلُ',
  'يعمل': 'يَعْمَلُ',
  'يرسل': 'يُرْسِلُ',
  'يبعت': 'يُرْسِلُ',
  'يدفع': 'يَدْفَعُ',
  'يوافق': 'يُوَافِقُ',
  'يرفض': 'يَرْفُضُ',
  'يحضر': 'يَحْضُرُ',
  'يسلم': 'يُسَلِّمُ',
  'يروح': 'يَذْهَبُ',
};

/**
 * Franco-Arab / Arabizi phrases & tokens mapped to Arabic + pragmatic hints.
 */
const FRANCO_MAP: Record<string, { arabic: string; hint?: DialectPragmaticHint }> = {
  'salam': { arabic: 'السَّلَامُ عَلَيْكُمْ', hint: 'GREETING' },
  'salaam': { arabic: 'السَّلَامُ عَلَيْكُمْ', hint: 'GREETING' },
  'alsalam alaykum': { arabic: 'السَّلَامُ عَلَيْكُمْ', hint: 'GREETING' },
  'assalamu alaikum': { arabic: 'السَّلَامُ عَلَيْكُمْ', hint: 'GREETING' },
  'marhaba': { arabic: 'مَرْحَبًا بِكَ', hint: 'GREETING' },
  'ahlan': { arabic: 'أَهْلًا وَسَهْلًا', hint: 'GREETING' },
  'hala': { arabic: 'أَهْلًا وَسَهْلًا', hint: 'GREETING' },
  'ezayak': { arabic: 'كَيْفَ حَالُكَ', hint: 'HOW_ARE_YOU' },
  'ezayek': { arabic: 'كَيْفَ حَالُكِ', hint: 'HOW_ARE_YOU' },
  'izayak': { arabic: 'كَيْفَ حَالُكَ', hint: 'HOW_ARE_YOU' },
  'shlonak': { arabic: 'كَيْفَ حَالُكَ', hint: 'HOW_ARE_YOU' },
  'shlonek': { arabic: 'كَيْفَ حَالُكِ', hint: 'HOW_ARE_YOU' },
  'keefak': { arabic: 'كَيْفَ حَالُكَ', hint: 'HOW_ARE_YOU' },
  'kifak': { arabic: 'كَيْفَ حَالُكَ', hint: 'HOW_ARE_YOU' },
  'labas': { arabic: 'كَيْفَ حَالُكَ', hint: 'HOW_ARE_YOU' },
  'shukran': { arabic: 'شُكْرًا جَزِيلًا', hint: 'THANKS' },
  'shokran': { arabic: 'شُكْرًا جَزِيلًا', hint: 'THANKS' },
  'teslam': { arabic: 'شُكْرًا لَكَ', hint: 'THANKS' },
  'yislamo': { arabic: 'شُكْرًا لَكَ', hint: 'THANKS' },
  'mashy': { arabic: 'حَسَنًا', hint: 'ACKNOWLEDGE' },
  'tamam': { arabic: 'تَمَامٌ', hint: 'ACKNOWLEDGE' },
  'ma3a elsalama': { arabic: 'مَعَ السَّلَامَةِ', hint: 'FAREWELL' },
  'yalla bye': { arabic: 'مَعَ السَّلَامَةِ', hint: 'FAREWELL' },
};

/**
 * Normalizes Arabic dialects & Franco-Arab into canonical Classical/MSA Arabic
 * while preserving pure Classical/MSA Arabic completely unmodified.
 */
export function normalizeArabicDialect(rawInput: string): DialectNormalizationResult {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return {
      detectedDialect: 'msa',
      dialectLabel: DIALECT_LABELS.msa.en,
      dialectArabicLabel: DIALECT_LABELS.msa.ar,
      wasNormalized: false,
      originalInput: rawInput,
      normalizedArabic: trimmed,
      rewrites: [],
    };
  }

  // 1. Check Franco-Arab / Arabizi first (Latin script Arabic)
  if (!/[\u0600-\u06FF]/.test(trimmed)) {
    const lowerClean = trimmed.toLowerCase().replace(/[?!.,]+/g, '').replace(/\s+/g, ' ').trim();
    const francoHit = FRANCO_MAP[lowerClean];
    if (francoHit) {
      return {
        detectedDialect: 'franco',
        dialectLabel: DIALECT_LABELS.franco.en,
        dialectArabicLabel: DIALECT_LABELS.franco.ar,
        wasNormalized: true,
        originalInput: rawInput,
        normalizedArabic: francoHit.arabic,
        rewrites: [
          {
            original: trimmed,
            normalized: francoHit.arabic,
            dialect: 'franco',
            rule: 'Franco-Arab (Arabizi) → Classical Arabic',
          },
        ],
        pragmaticHint: francoHit.hint,
      };
    }
    return {
      detectedDialect: 'msa',
      dialectLabel: DIALECT_LABELS.msa.en,
      dialectArabicLabel: DIALECT_LABELS.msa.ar,
      wasNormalized: false,
      originalInput: rawInput,
      normalizedArabic: trimmed,
      rewrites: [],
    };
  }

  // If the input already has rich Classical vocalization (>= 3 harakat marks), treat as pure MSA untouched.
  const harakatMatches = trimmed.match(/[\u064B-\u0652]/g);
  if (harakatMatches && harakatMatches.length >= 3) {
    return {
      detectedDialect: 'msa',
      dialectLabel: DIALECT_LABELS.msa.en,
      dialectArabicLabel: DIALECT_LABELS.msa.ar,
      wasNormalized: false,
      originalInput: rawInput,
      normalizedArabic: trimmed,
      rewrites: [],
    };
  }

  let working = trimmed;
  const rewrites: DialectRewriteItem[] = [];
  const dialectVotes = new Map<ArabicDialectId, number>();
  let pragmaticHint: DialectPragmaticHint | undefined;

  const vote = (d: ArabicDialectId, weight = 1) => {
    if (d === 'msa') return;
    dialectVotes.set(d, (dialectVotes.get(d) ?? 0) + weight);
  };

  // 2. Apply Multi-Word Dialectal Idioms
  for (const rule of MULTI_WORD_DIALECT_RULES) {
    const bareWorking = stripDiacritics(working);
    if (rule.pattern.test(bareWorking)) {
      rule.pattern.lastIndex = 0;
      const before = working;
      working = bareWorking.replace(rule.pattern, rule.replacement).replace(/\s+/g, ' ').trim();
      if (working !== before) {
        rewrites.push({
          original: before,
          normalized: working,
          dialect: rule.dialect,
          rule: rule.label,
        });
        vote(rule.dialect, 2);
        if (rule.hint && !pragmaticHint) pragmaticHint = rule.hint;
      }
    }
    rule.pattern.lastIndex = 0;
  }

  // 3. Apply Dialectal Circumfix Negation: `ما <verb>ش` or `م<verb>ش` (Egyptian/Levantine/Maghrebi)
  // Example: "الطالب ما كتبش الدرس" -> "لَمْ يَكْتُبْ الطالب الدرس" or "الطالب لم يكتب الدرس"
  working = working.replace(
    /(?:^|\s)ما\s+([\u0621-\u064A]{2,6})ش(?=\s|[؟?!.,،]|$)/g,
    (match, stem: string) => {
      const bareStem = stripDiacritics(stem);
      const jussive = DIALECT_NEG_VERB_STEMS[bareStem];
      if (jussive) {
        rewrites.push({
          original: match.trim(),
          normalized: `لَمْ ${jussive}`,
          dialect: 'egyptian',
          rule: 'Dialect negation circumfix (ما...ش → لَمْ + jussive)',
        });
        vote('egyptian', 2);
        return ` لَمْ ${jussive}`;
      }
      return match;
    }
  );

  // Merged negation circumfix `ماكتبش` or `مكتبش`
  working = working.replace(
    /(?:^|\s)(?:ما|م)([\u0621-\u064A]{3,5})ش(?=\s|[؟?!.,،]|$)/g,
    (match, stem: string) => {
      const bareStem = stripDiacritics(stem);
      const jussive = DIALECT_NEG_VERB_STEMS[bareStem];
      if (jussive) {
        rewrites.push({
          original: match.trim(),
          normalized: `لَمْ ${jussive}`,
          dialect: 'egyptian',
          rule: 'Merged dialect negation circumfix (مـ...ش → لَمْ + jussive)',
        });
        vote('egyptian', 2);
        return ` لَمْ ${jussive}`;
      }
      return match;
    }
  );

  // 4. Token-by-token dialect lexicon + progressive (بـ) / future (هـ/حـ) normalization
  const tokens = working.split(/\s+/).filter(Boolean);
  const outTokens: string[] = [];

  for (const rawTok of tokens) {
    const punctMatch = rawTok.match(/^([«"'(]*)(.*?)([؟?!.,،»"')]*)$/);
    const leadP = punctMatch?.[1] ?? '';
    const core = punctMatch?.[2] ?? rawTok;
    const trailP = punctMatch?.[3] ?? '';
    const bare = stripDiacritics(core);

    // 4a. Direct dialect lexicon hit
    const hit = SINGLE_WORD_DIALECT_MAP[bare];
    if (hit) {
      rewrites.push({
        original: core,
        normalized: hit.msa,
        dialect: hit.dialect,
        rule: `Dialect lexical map (${hit.gloss})`,
      });
      vote(hit.dialect, 1);
      if (hit.hint && !pragmaticHint) pragmaticHint = hit.hint;
      outTokens.push(`${leadP}${hit.msa}${trailP}`);
      continue;
    }

    // 4a2. v7 function-word bridge (pronouns/prepositions/particles not in the hand map)
    // Soundness guard: NEVER rewrite MSA proper-name coordination `وعلي` ("and Ali") into preposition `على`!
    const bridgeHit = bare === 'وعلي' ? undefined : V7_BRIDGE_FUNCTION_WORDS[bare];
    if (bridgeHit) {
      rewrites.push({
        original: core,
        normalized: bridgeHit,
        dialect: 'msa',
        rule: 'v7 function-word bridge (pronoun/particle/preposition)',
      });
      outTokens.push(`${leadP}${bridgeHit}${trailP}`);
      continue;
    }

    // 4b. Progressive `بـ` + imperfect verb (`بيكتب` -> `يَكْتُبُ`, `بتكتب` -> `تَكْتُبُ`)
    if (bare.startsWith('ب') && bare.length >= 4) {
      const rest = bare.slice(1);
      const msaImp = DIALECT_IMPERFECT_STEMS[rest];
      if (msaImp) {
        rewrites.push({
          original: core,
          normalized: msaImp,
          dialect: 'egyptian',
          rule: 'Dialect progressive prefix بـ → MSA present',
        });
        vote('egyptian', 2);
        outTokens.push(`${leadP}${msaImp}${trailP}`);
        continue;
      }
    }

    // 4c. Future `هـ`/`حـ` + imperfect verb (`هيكتب` -> `سَيَكْتُبُ`)
    if ((bare.startsWith('ه') || bare.startsWith('ح')) && bare.length >= 4) {
      const rest = bare.slice(1);
      const msaImp = DIALECT_IMPERFECT_STEMS[rest];
      if (msaImp) {
        const futureMsa = `سَ${msaImp}`;
        rewrites.push({
          original: core,
          normalized: futureMsa,
          dialect: 'egyptian',
          rule: 'Dialect future prefix هـ/حـ → سَـ + MSA present',
        });
        vote('egyptian', 2);
        outTokens.push(`${leadP}${futureMsa}${trailP}`);
        continue;
      }
    }

    outTokens.push(rawTok);
  }

  let normalizedArabic = outTokens.join(' ').replace(/\s+/g, ' ').trim();

  // 5. Reorder SVO dialectal negation (`الطالب لَمْ يَكْتُبْ الدرس` -> `لَمْ يَكْتُبْ الطالب الدرس`)
  // so Mīzān's Classical Arabic VSO negation verifier parses it cleanly!
  const svoNegMatch = normalizedArabic.match(/^([\u0621-\u064A\u064B-\u0652]+)\s+(لَمْ\s+[\u0621-\u064A\u064B-\u0652]+)\s+(.+)$/);
  if (svoNegMatch && rewrites.length > 0) {
    const [, subj, negVerb, rest] = svoNegMatch;
    const reordered = `${negVerb} ${subj} ${rest}`;
    rewrites.push({
      original: normalizedArabic,
      normalized: reordered,
      dialect: 'egyptian',
      rule: 'SVO → Classical VSO negation alignment',
    });
    normalizedArabic = reordered;
  }

  // Pick dominant dialect
  let detectedDialect: ArabicDialectId = 'msa';
  let bestVotes = 0;
  for (const [d, count] of dialectVotes.entries()) {
    if (count > bestVotes) {
      bestVotes = count;
      detectedDialect = d;
    }
  }

  return {
    detectedDialect,
    dialectLabel: DIALECT_LABELS[detectedDialect].en,
    dialectArabicLabel: DIALECT_LABELS[detectedDialect].ar,
    wasNormalized: rewrites.length > 0,
    originalInput: rawInput,
    normalizedArabic,
    rewrites,
    pragmaticHint,
  };
}
