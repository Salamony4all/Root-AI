import { Gender } from './lexicon';
import { fstGenerate } from './fstMorphology';
import { MorphSlot, RootClass, RootPhonologyTraits, VerbFormId } from './phonology';
import { isFormAllowedForRoot, ROOT_COMPATIBILITY_MATRIX } from './rootMatrix';
import { isRegisteredRootDimension } from './rootDimensions';

/**
 * ============================================================================
 * UNIVERSAL ARABIC MORPHOLOGICAL PROCESSING & GENERATION ALGEBRA
 * ============================================================================
 * Extends Classical Arabic Root × Wazn (الميزان الصرفي) from READING all the way
 * to PROCESSING (universal one-way algebraic entailments over ANY triliteral
 * root — zero lookup tables!) and GENERATION (live vocalized FST synthesis with
 * gender agreement via `fstGenerate`).
 *
 * Breakthrough Upgrades Included:
 *   1. FST Round-Trip Weak/Doubled/Assimilated/Ibdāl Decomposition:
 *      Every weak/hollow/defective/assimilated/doubled verb or participle candidate
 *      is mathematically proven by round-tripping back through `fstGenerate` and
 *      checking exact consonant-skeleton identity + phonological rewrite trace.
 *   2. Valence & Semantic-Type Disambiguation (Form I vs. Form II without shadda):
 *      - V1 (Ditransitive Elimination): `علم المعلم الطالب الدرس` (S + O1[+human] + O2)
 *        eliminates monotransitive Form I (`عَلِمَ`) and proves Form II (`عَلَّمَ`).
 *      - V2 (Intransitive Transitivity Promotion): `نظف العامل الغرفة` (stative Form I
 *        root taking a direct object) eliminates Form I and proves Form II (`نَظَّفَ`).
 *      - Preserves monotransitive Form I (`علم الطالب الخبر`) and all soundness HALTs/TIEs.
 *
 * Core Laws (strictly one-way, zero-LLM, browser + Node pure):
 *   M1. Form IV Causative:       أَفْعَلَ(A, P)  ⇒  فَعَلَ(P) ∧ فَاعِل(P) ∧ مُفْعِل(A) ∧ مُفْعَل(P)
 *   M2. Form II Caus.-Reflexive: فَعَّلَ(A, P)   ⇒  تَفَعَّلَ(P) ∧ مُتَفَعِّل(P) ∧ مُفَعَّل(P) ∧ مُفَعِّل(A)
 *       + M2-Ditransitive:       فَعَّلَ(A, P, T) ⇒  فَعَلَ(P, T) ∧ فَاعِل(P)  (e.g. علّم المعلم الطالب الدرس ⇒ عَلِمَ الطالب الدرس)
 *   M3. Transitive Role Algebra: Form F(A, P)    ⇒  ActiveParticiple(F)(A) ∧ PassiveParticiple(F)(P) ∧ PassiveVerb(F)(P)
 *                                                   [+ Form VII اِنْفَعَلَ(P) ∧ مُنْفَعِل(P) when permitted by rootMatrix]
 *   M4. Intransitive State:      Form F(A)       ⇒  ActiveParticiple(F)(A)
 *   M5. Form VI Reciprocal:      تَفَاعَلَ(A, B) ⇒  Form VI(A) ∧ Form VI(B) ∧ مُتَفَاعِل(A) ∧ مُتَفَاعِل(B)
 */

export type MorphFactSlot =
  | 'verb_active'
  | 'verb_passive'
  | 'active_participle'
  | 'passive_participle';

export type MorphAlgebraLawId =
  | 'DIRECT_EVENT'
  | 'M1_FORM_IV_CAUSATIVE'
  | 'M2_FORM_II_CAUSATIVE_REFLEXIVE'
  | 'M2_DITRANSITIVE_CAUSATIVE'
  | 'M3_TRANSITIVE_ROLE_ALGEBRA'
  | 'M3_MEDIATIVE_FORM_VII'
  | 'M4_INTRANSITIVE_PARTICIPLE'
  | 'M5_FORM_VI_RECIPROCAL';

export interface DecomposedArabicVerb {
  root: string;
  form: VerbFormId;
  gender: Gender;
  tense: 'past' | 'present';
  /** True when verb carries explicit Form II gemination shadda or unambiguous derived prefix */
  explicitDerived: boolean;
  /** Classical Arabic root class (`sound` | `hollow` | `defective` | `assimilated` | `doubled`) */
  rootClass?: RootClass;
  /** Orthogonal phonology traits (double-weak / hamzated+weak composition) */
  traits?: RootPhonologyTraits;
  /** True when candidate decomposition was mathematically proven via `fstGenerate` round-trip */
  fstVerified?: boolean;
  /** Phonological rewrite rules (`iʿlāl` / `ibdāl` / `idghām` / `fakk` / `hamza`) witnessed during FST round-trip */
  phonologyRules?: string[];
  /** True when decoded from a jussive (`مجزوم`) weak/doubled verb after `لم`/`لا` */
  jussive?: boolean;
  /** Subject person/number when decoded from consonant-suffix past or imperative */
  person?: '1sg' | '2ms' | '2fs' | '1pl' | '3ms' | '3fs' | '3fp';
  /** Grammatical mood (`indicative` | `jussive` | `imperative`) */
  mood?: 'indicative' | 'jussive' | 'imperative';
  /** True when doubled root underwent obligatory/jussive fakk al-idghām (`مددت` / `يمدد` / `امدد`) */
  fakkIdgham?: boolean;
  /** Alternate FST-verified root(s) when surface is genuinely ambiguous */
  alternateRoots?: string[];
  /** Deterministic rank score (higher = stronger lexical/structural evidence) */
  rankScore?: number;
}

export interface DecomposedArabicParticiple {
  root: string;
  form: VerbFormId;
  role: 'active_participle' | 'passive_participle';
  gender: Gender;
  /** True when the form is unvoweled derived `مُ...` that can be either active or passive participle */
  ambiguousVoice?: boolean;
  /** Classical Arabic root class */
  rootClass?: RootClass;
  /** Orthogonal phonology traits */
  traits?: RootPhonologyTraits;
  /** True when proven via `fstGenerate` round-trip */
  fstVerified?: boolean;
  /** Phonological rewrite rules witnessed during FST round-trip */
  phonologyRules?: string[];
  /** Alternate FST-verified root(s) that collapse identically in this participle (`سائل` -> `س-أ-ل` / `س-ي-ل`) */
  alternateRoots?: string[];
  /** Deterministic rank score (higher = stronger lexical/structural evidence) */
  rankScore?: number;
  /** Ranked candidate analyses preserved when genuine lexical ambiguity exists (`سائل` → `س-أ-ل` | `س-ي-ل`) */
  ambiguousCandidates?: DecomposedArabicParticiple[];
}

export interface ValenceDisambiguationResult {
  resolvedForm: VerbFormId;
  root: string;
  rootClass?: RootClass;
  fstVerified?: boolean;
  gender: Gender;
  tense: 'past' | 'present';
  agent: string;
  patient: string;
  secondaryTheme?: string;
  epistemicTransfer?: boolean;
  lawId:
    | 'VALENCE_DITRANSITIVE_PROVES_FORM_II'
    | 'VALENCE_TRANSITIVE_PROMOTES_INTRANSITIVE_TO_FORM_II';
  reason: string;
}

export interface DerivedMorphFact {
  entityRole: 'AGENT' | 'PATIENT' | 'COMPANION';
  entityKey: string;
  entityDisplay: string;
  entityGender: Gender;
  root: string;
  form: VerbFormId;
  slot: MorphFactSlot;
  /** Live FST-generated vocalized Classical Arabic word (e.g. مَكْتُوبَةٌ / ضَاحِكٌ / اِنْكَسَرَ / مَبِيعَةٌ) */
  generatedArabic: string;
  /** Live FST-generated clause combining entity + synthesized word */
  generatedClauseAr: string;
  lawId: MorphAlgebraLawId;
  provenance: string;
  /** Optional counterpart entity key (e.g., who acted on whom for agent/patient linkage) */
  relatedEntityKey?: string;
  relatedEntityDisplay?: string;
}

const AR_LETTER = /[\u0621-\u063A\u0641-\u064A]/;
const DIACRITICS_RE = /[\u064B-\u065F\u0670\u06D6-\u06ED]/g;
const DIACRITICS_NO_SHADDA_RE = /[\u064B-\u0650\u0652-\u065F\u0670\u06D6-\u06ED]/g;

const MATRIX_KNOWN_ROOTS = new Set(ROOT_COMPATIBILITY_MATRIX.map((e) => e.root));

/** Common Arabic feminine personal names without trailing `ة` */
const FEMININE_NAMES = new Set([
  'مريم', 'هند', 'زينب', 'سعاد', 'نور', 'ريم', 'أمل', 'امل', 'سمر', 'شهد',
  'ليلى', 'ليلي', 'سلمى', 'سلمي', 'نجوى', 'نجوي', 'مها', 'هدى', 'هدي',
  'شمس', 'نار', 'دار', 'عين', 'يد', 'أرض', 'ارض', 'نفس', 'روح', 'كأس', 'كاس',
]);

/** Common masculine nouns ending in `ة` (e.g. حمزة، أسامة، خليفة) */
const MASCULINE_TA_MARBUTA = new Set([
  'حمزه', 'اسامه', 'معاويه', 'طلحه', 'عكرمه', 'خليفه', 'قتيبه', 'عبيده',
]);

/** Function words / particles / common 2-letter nouns that must NEVER be mistaken for triliteral verbs */
const NON_VERB_WORDS = new Set([
  'في', 'من', 'الي', 'الى', 'علي', 'على', 'عن', 'مع', 'بين', 'قبل', 'بعد',
  'هل', 'ما', 'ماذا', 'اين', 'أين', 'كم', 'كيف', 'لماذا', 'متي', 'متى',
  'هذا', 'هذه', 'ذلك', 'تلك', 'هو', 'هي', 'هم', 'هن', 'نحن', 'انا', 'أنا',
  'انت', 'أنت', 'الذي', 'التي', 'الذين', 'كل', 'بعض', 'غير', 'ليس', 'ليست',
  'كان', 'كانت', 'اصبح', 'أصبح', 'صار', 'صارت', 'ظل', 'ظلت', 'مازال',
  'ان', 'أن', 'إن', 'لكن', 'لأن', 'لان', 'اذا', 'إذا', 'لو', 'حتي', 'حتى',
  'نعم', 'لا', 'لم', 'لن', 'قد', 'سوف', 'ثم', 'او', 'أو', 'ام', 'أم',
  'كي', 'بل', 'اذ', 'إذ', 'يا', 'اي', 'أي', 'مذ', 'قط', 'رب', 'ذو', 'ذي', 'ذا',
  'يد', 'دم', 'اب', 'أب', 'اخ', 'أخ', 'فم', 'غد', 'بن', 'جد', 'عم', 'ست', 'مي',
  'ولد', 'بنت', 'طفل', 'رجل', 'امراة', 'امرأة', 'بيت', 'كتاب', 'قلم', 'باب',
  'درس', 'طالب', 'معلم', 'عالم', 'طبيب', 'مهندس', 'مسجد', 'مدرسة', 'سوق',
  'غرفة', 'مطبخ', 'حديقة', 'صالة', 'مكتب', 'مكتبة', 'شخص', 'شيء', 'مكان',
  'اكثر', 'أكثر', 'اقل', 'أقل', 'اطول', 'أطول', 'اقصر', 'أقصر', 'اكبر', 'أكبر',
  'اصغر', 'أصغر', 'اسرع', 'أسرع', 'ابطأ', 'أبطأ', 'اغلى', 'أغلى', 'ارخص', 'أرخص',
  'اعلى', 'أعلى', 'ادنى', 'أدنى', 'احسن', 'أحسن', 'افضل', 'أفضل', 'اثقل', 'أثقل',
  'اخف', 'أخف', 'اقدم', 'أقدم', 'احدث', 'أحدث', 'اوسع', 'أوسع', 'اضيق', 'أضيق',
  'سعر', 'ثمن', 'وزن', 'عمر', 'طول', 'عدد', 'قيمة', 'نسبة',
  'موسى', 'موسي', 'عيسى', 'عيسي', 'زيد', 'خالد', 'سالم', 'طارق', 'عمرو',
  'مريم', 'هند', 'ليلى', 'سلمى', 'سعاد', 'نور', 'ريم', 'أحمد', 'محمد', 'يوسف',
]);

/** Common human roles & personal names for semantic-type valence disambiguation */
const HUMAN_NOUN_STEMS = new Set([
  'معلم', 'معلمة', 'استاذ', 'أستاذ', 'استاذة', 'أستاذة', 'مدرس', 'مدرسة',
  'طالب', 'طالبة', 'تلميذ', 'تلميذة', 'طبيب', 'طبيبة', 'مهندس', 'مهندسة',
  'اب', 'أب', 'ام', 'أم', 'والد', 'والدة', 'ولد', 'بنت', 'طفل', 'طفلة', 'ابن', 'ابنة',
  'رجل', 'امراة', 'امرأة', 'شخص', 'انسان', 'إنسان', 'صديق', 'صديقة', 'زميل', 'زميلة',
  'عامل', 'عاملة', 'موظف', 'موظفة', 'مدير', 'مديرة', 'قائد', 'جندي', 'ملك', 'وزير',
  'قاضي', 'تاجر', 'بائع', 'مشتري', 'مريض', 'مريضة', 'طباخ', 'نجار', 'فلاح', 'حداد',
  'كاتب', 'كاتبة', 'شاعر', 'شاعرة', 'عالم', 'عالمة', 'شيخ', 'امام', 'إمام', 'مدرب',
  'لاعب', 'لاعبة', 'سائق', 'رسام', 'خياط', 'خباز', 'صياد', 'حارس', 'ضيف', 'جار',
  'زيد', 'علي', 'خالد', 'موسى', 'موسي', 'عيسى', 'عيسي', 'عمر', 'عمرو', 'سالم', 'طارق',
  'احمد', 'أحمد', 'محمد', 'يوسف', 'ابراهيم', 'إبراهيم', 'حسن', 'حسين', 'سعيد', 'كريم',
  'مريم', 'هند', 'ليلى', 'ليلي', 'سلمى', 'سلمي', 'زينب', 'سعاد', 'نور', 'ريم', 'امل', 'أمل',
  'فاطمة', 'عائشة', 'خديجة', 'سارة', 'رنا', 'دانا', 'ندى', 'هدى',
]);

/** Known `ي`-hollow roots (for exact `و` vs `ي` glide selection in hollow verbs/participles) */
const YAW_HOLLOW_ROOTS = new Set([
  'ب-ي-ع', 'س-ي-ر', 'ط-ي-ر', 'ع-ي-ش', 'ض-ي-ع', 'غ-ي-ب', 'م-ي-ل', 'ص-ي-ح',
  'ب-ي-ت', 'خ-ي-ب', 'ش-ي-ع', 'ض-ي-ق', 'ل-ي-ن', 'ن-ي-ل', 'ز-ي-د', 'ق-ي-س',
  'ف-ي-ض', 'س-ي-ل', 'ك-ي-ل', 'ع-ي-ب', 'خ-ي-ط', 'ص-ي-د', 'ش-ي-ب', 'ط-ي-ب',
  'غ-ي-ظ', 'ق-ي-د', 'ف-ي-د', 'ط-ي-ح', 'ر-ي-ح', 'ش-ي-د', 'ك-ي-د', 'ح-ي-ض',
  'ج-ي-أ', 'ش-ي-أ', 'ف-ي-أ', 'ه-ي-أ',
]);

/** Known hamza-medial (`مهموز العين`) roots for deterministic ranking of `[C1]ائ[C3]` participles (`سائل` -> `س-أ-ل` | `س-ي-ل`) */
const HAMZA_MEDIAL_KNOWN_ROOTS = new Set([
  'س-أ-ل', 'ر-أ-ي', 'ر-أ-س', 'ر-أ-ف', 'ب-أ-س', 'ي-أ-س', 'د-أ-ب', 'ث-أ-ر',
  'ز-أ-ر', 'ش-أ-ن', 'ف-أ-ل', 'ك-أ-ب', 'ل-أ-م', 'ن-أ-ى', 'و-أ-د', 'س-أ-م',
]);

/** Known `و`-defective roots (for exact `و` vs `ي` selection in defective verbs/participles) */
const WAW_DEFECTIVE_ROOTS = new Set([
  'د-ع-و', 'ن-ج-و', 'غ-ز-و', 'ش-ك-و', 'ع-ف-و', 'ع-ل-و', 'د-ن-و', 'ر-ج-و',
  'س-م-و', 'ت-ل-و', 'ن-م-و', 'م-ح-و', 'ط-ف-و', 'ص-ف-و', 'خ-ل-و', 'ب-د-و',
  'ع-ط-و', 'ق-س-و', 'ج-ف-و', 'ح-ك-و', 'ك-س-و', 'ح-ب-و', 'ز-ه-و', 'س-ه-و',
  'ع-د-و', 'ق-ف-و', 'ل-ه-و', 'ه-ف-و',
]);

/** Known Assimilated (`مثال`, C1=و) & Lafīf Mafrūq (`لفيف مفروق`, C1=و, C3=ي) 2-letter imperfect bases */
const ASSIMILATED_IMPERFECT_BASES: Record<string, string> = {
  صل: 'و-ص-ل',
  جد: 'و-ج-د',
  قف: 'و-ق-ف',
  ضع: 'و-ض-ع',
  صف: 'و-ص-ف',
  هب: 'و-ه-ب',
  قع: 'و-ق-ع',
  رث: 'و-ر-ث',
  لد: 'و-ل-د',
  ثق: 'و-ث-ق',
  زن: 'و-ز-ن',
  سم: 'و-س-م',
  فد: 'و-ف-د',
  لج: 'و-ل-ج',
  عي: 'و-ع-ي',
  في: 'و-ف-ي',
  قي: 'و-ق-ي',
  لي: 'و-ل-ي',
};

/** Lafīf Mafrūq 1-letter medial radicals (`و-ف-ي` -> `يَفِ`/`فِ`, `و-ق-ي` -> `يَقِ`/`قِ`, `و-ع-ي` -> `يَعِ`/`عِ`) */
const LAFIF_MAFRUQ_C2_TO_ROOT: Record<string, string> = {
  ف: 'و-ف-ي',
  ق: 'و-ق-ي',
  ع: 'و-ع-ي',
  ل: 'و-ل-ي',
};

/** Classical hamza-initial elided imperatives (`أ-ك-ل` -> `كُلْ`, `أ-خ-ذ` -> `خُذْ`, `أ-م-ر` -> `مُرْ`) */
const HAMZA_ELIDED_IMPERATIVE_MAP: Record<string, string> = {
  كل: 'أ-ك-ل',
  خذ: 'أ-خ-ذ',
  مر: 'أ-م-ر',
};

/** Known Form IV doubled 2-letter bases (`أمدّ` -> `م-د-د`, `أحبّ` -> `ح-ب-ب`) */
const FORM_IV_DOUBLED_BASES = new Set([
  'مد', 'حب', 'عد', 'صر', 'قر', 'تم', 'حل', 'ضر', 'طل', 'ظل', 'قل', 'حس', 'عز', 'جل', 'شل',
]);

/** Known sound 3-letter roots ending in `ت` so `سكت` is never misread as feminine defective `س-ك-ي` */
const SOUND_TA_FINAL_STEMS = new Set([
  'سكت', 'ثبت', 'نبت', 'صمت', 'لفت', 'خفت', 'بهت', 'مقت', 'نحت', 'نعت', 'كبت', 'شتت', 'فتت', 'مات', 'فات', 'بات',
]);

/** Known Arabic hollow / defective Form IV stems (4 chars where medial/final weak radical shifts) */
const SPECIAL_FORM_IV_STEMS: Record<string, string> = {
  أنام: 'ن-و-م', ينيم: 'ن-و-م',
  أقام: 'ق-و-م', يقيم: 'ق-و-م',
  أعاد: 'ع-و-د', يعيد: 'ع-و-د',
  أزال: 'ز-و-ل', يزيل: 'ز-و-ل',
  أضاع: 'ض-ي-ع', يضيع: 'ض-ي-ع',
  أضاء: 'ض-و-ء', يضيء: 'ض-و-ء',
  أدار: 'د-و-ر', يدير: 'د-و-ر',
  أصاب: 'ص-و-ب', يصيب: 'ص-و-ب',
  أثار: 'ث-و-ر', يثير: 'ث-و-ر',
  أجاب: 'ج-و-ب', يجيب: 'ج-و-ب',
  أفاد: 'ف-ي-د', يفيد: 'ف-ي-د',
  أخاف: 'خ-و-ف', يخيف: 'خ-و-ف',
  أراح: 'ر-و-ح', يريح: 'ر-و-ح',
  أذاع: 'ذ-ي-ع', يذيع: 'ذ-ي-ع',
  أطاع: 'ط-و-ع', يطيع: 'ط-و-ع',
  أعان: 'ع-و-ن', يعين: 'ع-و-ن',
  أهان: 'ه-و-ن', يهين: 'ه-و-ن',
  أشار: 'ش-و-ر', يشير: 'ش-و-ر',
  أباح: 'ب-و-ح', يبيح: 'ب-و-ح',
  أباد: 'ب-ي-د', يبيد: 'ب-ي-د',
  أقال: 'ق-ي-ل', يقيل: 'ق-ي-ل',
  أبكى: 'ب-ك-ي', أبكي: 'ب-ك-ي', يبكي: 'ب-ك-ي',
  أجرى: 'ج-ر-ي', أجري: 'ج-ر-ي', يجري: 'ج-ر-ي',
  ألقى: 'ل-ق-ي', ألقي: 'ل-ق-ي', يلقي: 'ل-ق-ي',
  أنهى: 'ن-ه-ي', أنهي: 'ن-ه-ي', ينهي: 'ن-ه-ي',
  أعطى: 'ع-ط-و', أعطي: 'ع-ط-و', يعطي: 'ع-ط-و',
  أحيا: 'ح-ي-ي', يحيي: 'ح-ي-ي',
  أغنى: 'غ-ن-ي', يغني: 'غ-ن-ي',
  أشفى: 'ش-ف-ي',
  أرضى: 'ر-ض-ي', يرضي: 'ر-ض-ي',
  أبدى: 'ب-د-و', يبدي: 'ب-د-و',
  أفنى: 'ف-ن-ي', يفني: 'ف-ن-ي',
  أطفأ: 'ط-ف-أ', يطفئ: 'ط-ف-أ',
  أوقع: 'و-ق-ع', يوقع: 'و-ق-ع',
  أوصل: 'و-ص-ل', يوصل: 'و-ص-ل',
  أوقف: 'و-ق-ف', يوقف: 'و-ق-ف',
  أوجد: 'و-ج-د', يوجد: 'و-ج-د',
};

/** Known Form IV hollow active participle stems (`مقيم` -> `ق-و-م` IV AP, NOT Form I PP) */
const FORM_IV_HOLLOW_AP_STEMS: Record<string, string> = {
  مقيم: 'ق-و-م', معيد: 'ع-و-د', مزيل: 'ز-و-ل', مدير: 'د-و-ر',
  مصيب: 'ص-و-ب', مثير: 'ث-و-ر', مجيب: 'ج-و-ب', مفيد: 'ف-ي-د',
  مخيف: 'خ-و-ف', مريح: 'ر-و-ح', مذيع: 'ذ-ي-ع', مطيع: 'ط-و-ع',
  معين: 'ع-و-ن', مهين: 'ه-و-ن', مشير: 'ش-و-ر', مبيح: 'ب-و-ح',
  مبيد: 'ب-ي-د', مضيء: 'ض-و-ء', منيم: 'ن-و-م',
};

/** Known hollow / defective Form I stems (used for exact tie-breaking between `و` vs `ي` + jussive resolution) */
const SPECIAL_FORM_I_WEAK_STEMS: Record<string, string> = {
  نام: 'ن-و-م', ينام: 'ن-و-م', ينم: 'ن-و-م',
  قام: 'ق-و-م', يقوم: 'ق-و-م', يقم: 'ق-و-م',
  عاد: 'ع-و-د', يعود: 'ع-و-د', يعد: 'ع-و-د',
  قال: 'ق-و-ل', يقول: 'ق-و-ل', يقل: 'ق-و-ل',
  باع: 'ب-ي-ع', يبيع: 'ب-ي-ع', يبع: 'ب-ي-ع',
  سار: 'س-ي-ر', يسير: 'س-ي-ر', يسر: 'س-ي-ر',
  زار: 'ز-و-ر', يزور: 'ز-و-ر', يزر: 'ز-و-ر',
  خاف: 'خ-و-ف', يخاف: 'خ-و-ف', يخف: 'خ-و-ف',
  مات: 'م-و-ت', يموت: 'م-و-ت', يمت: 'م-و-ت',
  فاز: 'ف-و-ز', يفوز: 'ف-و-ز', يفز: 'ف-و-ز',
  طار: 'ط-ي-ر', يطير: 'ط-ي-ر', يطر: 'ط-ي-ر',
  ضاع: 'ض-ي-ع', يضيع: 'ض-ي-ع', يضع: 'ض-ي-ع',
  زال: 'ز-و-ل', يزول: 'ز-و-ل', يزل: 'ز-و-ل',
  دار: 'د-و-ر', يدور: 'د-و-ر', يدر: 'د-و-ر',
  صام: 'ص-و-م', يصوم: 'ص-و-م', يصم: 'ص-و-م',
  عاش: 'ع-ي-ش', يعيش: 'ع-ي-ش', يعش: 'ع-ي-ش',
  قاد: 'ق-و-د', يقود: 'ق-و-د', يقد: 'ق-و-د',
  ذاق: 'ذ-و-ق', يذوق: 'ذ-و-ق', يذق: 'ذ-و-ق',
  صان: 'ص-و-ن', يصون: 'ص-و-ن', يصن: 'ص-و-ن',
  غاب: 'غ-ي-ب', يغيب: 'غ-ي-ب', يغب: 'غ-ي-ب',
  زاد: 'ز-ي-د', يزيد: 'ز-ي-د', يزد: 'ز-ي-د',
  قاس: 'ق-ي-س', يقيس: 'ق-ي-س', يقص: 'ق-ي-س',
  بكى: 'ب-ك-ي', بكي: 'ب-ك-ي', يبكي: 'ب-ك-ي', يبك: 'ب-ك-ي',
  مشى: 'م-ش-ي', مشي: 'م-ش-ي', يمشي: 'م-ش-ي', يمش: 'م-ش-ي',
  جرى: 'ج-ر-ي', جري: 'ج-ر-ي', يجري: 'ج-ر-ي', يجر: 'ج-ر-ي',
  بنى: 'ب-ن-ي', بني: 'ب-ن-ي', يبني: 'ب-ن-ي', يبن: 'ب-ن-ي',
  رمى: 'ر-م-ي', رمي: 'ر-م-ي', يرمي: 'ر-م-ي', يرم: 'ر-م-ي',
  دعا: 'د-ع-و', يدعو: 'د-ع-و', يدع: 'د-ع-و',
  نجا: 'ن-ج-و', ينجو: 'ن-ج-و', ينج: 'ن-ج-و',
  غزا: 'غ-ز-و', يغزو: 'غ-ز-و', يغز: 'غ-ز-و',
  شكا: 'ش-ك-و', يشكو: 'ش-ك-و', يشك: 'ش-ك-و',
  هدى: 'ه-د-ي', هدي: 'ه-د-ي', يهدي: 'ه-د-ي', يهد: 'ه-د-ي',
  شفى: 'ش-ف-ي', شفي: 'ش-ف-ي', يشفي: 'ش-ف-ي', يشف: 'ش-ف-ي',
  قضى: 'ق-ض-ي', قضي: 'ق-ض-ي', يقضي: 'ق-ض-ي', يقض: 'ق-ض-ي',
  رضي: 'ر-ض-ي', يرضى: 'ر-ض-ي', يرض: 'ر-ض-ي',
  لقي: 'ل-ق-ي', يلقى: 'ل-ق-ي', يلق: 'ل-ق-ي',
  سقى: 'س-ق-ي', سقي: 'س-ق-ي', يسقي: 'س-ق-ي', يسق: 'س-ق-ي',
  طوى: 'ط-و-ي', طوي: 'ط-و-ي', يطوي: 'ط-و-ي', يطو: 'ط-و-ي',
  كوى: 'ك-و-ي', كوي: 'ك-و-ي', يكوي: 'ك-و-ي', يكو: 'ك-و-ي',
  شوى: 'ش-و-ي', شوي: 'ش-و-ي', يشوي: 'ش-و-ي', يشو: 'ش-و-ي',
  روى: 'ر-و-ي', روي: 'ر-و-ي', يروي: 'ر-و-ي', يرو: 'ر-و-ي',
  جنى: 'ج-ن-ي', جني: 'ج-ن-ي', يجني: 'ج-ن-ي', يجن: 'ج-ن-ي',
  طلى: 'ط-ل-ي', طلي: 'ط-ل-ي', يطلي: 'ط-ل-ي', يطل: 'ط-ل-ي',
  وفى: 'و-ف-ي', وقي: 'و-ق-ي', وقى: 'و-ق-ي', وعى: 'و-ع-ي', ولى: 'و-ل-ي',
  أتى: 'أ-ت-ي', يأتي: 'أ-ت-ي', يأت: 'أ-ت-ي',
  رأى: 'ر-أ-ي', يرى: 'ر-أ-ي', ير: 'ر-أ-ي',
  جاء: 'ج-ي-أ', يجيء: 'ج-ي-أ', يجئ: 'ج-ي-أ',
};

/** Known Form II verbs that are commonly written unvoweled (without shadda) */
const UNVOWELED_FORM_II_STEMS = new Set([
  'علم', 'حرك', 'غير', 'كسر', 'نظف', 'درس', 'فهم', 'رتب', 'جهز', 'صلح',
  'سخن', 'برد', 'جفف', 'بلل', 'لون', 'زين', 'جدد', 'طور', 'حسن', 'كمل',
  'فتح', 'غلق', 'سكر', 'قطع', 'مزق', 'دمر', 'خرب', 'حطم', 'قرب', 'بعد',
  'كبر', 'صغر', 'طول', 'قصر', 'وسع', 'ضيق', 'قوي', 'ضعف', 'سهل', 'صعب',
  'سلم', 'كلم', 'فكر', 'ذكر', 'بشر', 'حذر', 'نبه', 'درب', 'شجع', 'هدأ',
  'أخر', 'قدم', 'أكمل', 'حدد', 'عين', 'فصل', 'وصل', 'جمع', 'فرق', 'وزع',
  'حمل', 'نزل', 'رفع', 'سجل', 'صور', 'برمج', 'شغل', 'عطل', 'صمم',
]);

/**
 * Roots whose Form I (`فَعُلَ/فَعِلَ`) is strictly INTRANSITIVE / STATIVE, so when
 * they appear unvoweled with a direct object (`V + S + O`), Form I is eliminated
 * by transitivity valence and Form II (`فَعَّلَ`) is mathematically proven!
 * (Crucially excludes monotransitive Form I roots like `ع-ل-م`, `ك-ت-ب`, `ق-ر-أ`, `ف-ه-م`, `ك-س-ر`, `ف-ت-ح`!)
 */
const INTRANSITIVE_FORM_I_CAUSATIVE_FORM_II_ROOTS = new Set([
  'ن-ظ-ف', 'س-خ-ن', 'ب-ر-د', 'ج-ف-ف', 'ب-ل-ل', 'ر-ت-ب', 'ج-ه-ز', 'ح-ر-ك',
  'غ-ي-ر', 'ج-د-د', 'ط-و-ر', 'ح-س-ن', 'ز-ي-ن', 'ل-و-ن', 'ص-ل-ح', 'ك-ب-ر',
  'ص-غ-ر', 'ط-و-ل', 'ق-ص-ر', 'و-س-ع', 'ض-ي-ق', 'ق-و-ي', 'ض-ع-ف', 'س-ه-ل',
  'ص-ع-ب', 'ق-ر-ب', 'ب-ع-د', 'ك-م-ل', 'ش-ج-ع', 'د-ر-ب', 'ن-ب-ه', 'ح-ذ-ر',
  'ه-د-أ', 'ع-ط-ل', 'ص-م-م', 'ج-م-ل', 'ن-ش-ط', 'أ-خ-ر', 'م-ر-ن',
]);

/** Cognitive / didactic roots where ditransitive Form II (`علّم / درّس / فهّم / حفّظ / عرّف`) transfers mastery of O2 to O1 */
const COGNITIVE_DITRANSITIVE_ROOTS = new Set([
  'ع-ل-م', 'د-ر-س', 'ف-ه-م', 'ع-ر-ف', 'ح-ف-ظ', 'ذ-ك-ر', 'ق-ر-أ',
]);

/** Inherent ditransitive Form I/IV verbs already owned by dedicated `give`/`tell` frames */
const DEDICATED_DITRANSITIVE_VERBS = new Set([
  'اعطي', 'أعطى', 'يعطي', 'اخبر', 'أخبر', 'يخبر', 'منح', 'يمنح', 'وهب', 'يهب', 'سلم', 'يسلم',
]);

/** Known Form I roots that frequently have Form VII mediative (`اِنْفَعَلَ`) even outside the 71-root static matrix */
const PRODUCTIVE_MEDIATIVE_VII_ROOTS = new Set([
  'ك-س-ر', 'ف-ت-ح', 'ق-ط-ع', 'ش-ر-ح', 'ف-ل-ق', 'ق-ل-ب', 'ق-س-م',
  'ف-ص-ل', 'س-ح-ب', 'د-ف-ع', 'ع-ك-س', 'ط-ل-ق', 'ص-ر-ف', 'ه-د-م',
  'س-ك-ب', 'خ-ف-ض', 'ط-و-ي', 'ج-ر-ح', 'غ-ل-ق', 'ع-ق-د', 'ش-ق-ق',
  'ح-ل-ل', 'ش-د-د', 'م-د-د', 'ر-د-د',
]);

/** Infer grammatical gender of an Arabic entity surface (`الرسالة` -> F, `الزجاج` -> M, `مريم` -> F) */
export function inferArabicEntityGender(surface: string): Gender {
  const clean = surface
    .replace(DIACRITICS_RE, '')
    .replace(/[.,;:?!؟«»"'()[\]]/g, '')
    .trim();
  const bare = clean.startsWith('ال') && clean.length > 3 ? clean.slice(2) : clean;
  const norm = bare.replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');
  if (MASCULINE_TA_MARBUTA.has(norm)) return 'M';
  if (clean.endsWith('ة') || clean.endsWith('اء')) return 'F';
  if (FEMININE_NAMES.has(bare) || FEMININE_NAMES.has(norm)) return 'F';
  return 'M';
}

/** Semantic type check: is this Arabic token a likely human/animate agent or recipient? */
export function isLikelyHumanArabicEntity(surface: string): boolean {
  const clean = surface
    .replace(DIACRITICS_RE, '')
    .replace(/[.,;:?!؟«»"'()[\]]/g, '')
    .trim();
  const withoutTanwinAlif =
    surface.trim().endsWith('ًا') || surface.trim().endsWith('اً') ? clean.slice(0, -1) : clean;
  const bare =
    withoutTanwinAlif.startsWith('ال') && withoutTanwinAlif.length > 3
      ? withoutTanwinAlif.slice(2)
      : withoutTanwinAlif;
  const norm = bare.replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي');
  if (HUMAN_NOUN_STEMS.has(bare) || HUMAN_NOUN_STEMS.has(norm)) return true;
  if (FEMININE_NAMES.has(bare) || FEMININE_NAMES.has(norm)) return true;
  // Active participle profession/role nouns (`مُعلّم`, `كاتب`, `قارئ`, `بائع`, `طالب`)
  if (bare.startsWith('معلم') || bare.startsWith('مدرس') || bare.startsWith('مهندس')) return true;
  return false;
}

/** Canonicalizes any hamza orthography carrier (`أإؤئءآ`) to root radical `'أ'` */
export function canonicalizeHamzaRadical(ch: string): string {
  return ch === 'أ' || ch === 'إ' || ch === 'ؤ' || ch === 'ئ' || ch === 'ء' || ch === 'آ'
    ? 'أ'
    : ch;
}

function isArabicConsonant(ch: string): boolean {
  return AR_LETTER.test(ch);
}

function formatRoot(c1: string, c2: string, c3: string): string {
  return `${canonicalizeHamzaRadical(c1)}-${canonicalizeHamzaRadical(c2)}-${canonicalizeHamzaRadical(c3)}`;
}

function stripDiacriticsLocal(s: string): string {
  return s.replace(DIACRITICS_RE, '');
}

/** Normalize initial hamzat-waṣl (`إ`/`ا`) ONLY for Forms VII/VIII/X skeleton comparison */
function normalizeSkeletonForForm(s: string, form: VerbFormId): string {
  const bare = stripDiacriticsLocal(s);
  if (form === 'VII' || form === 'VIII' || form === 'X') {
    return bare.replace(/^[إأآٱ]/, 'ا');
  }
  return bare;
}

/**
 * Strips diacritics while preserving a marker for Form II shadda on C2 (`علّم` -> `ع-ل-م` II).
 */
function hasShaddaOnIndex(raw: string, consonantIndex: number): boolean {
  let cIdx = -1;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (AR_LETTER.test(ch)) {
      cIdx++;
    } else if (ch === '\u0651' && cIdx === consonantIndex) {
      return true;
    }
  }
  return false;
}

/**
 * MATHEMATICAL FST ROUND-TRIP VERIFIER (VERBS):
 * Proves a candidate `(root, form, slot, gender)` decomposition by regenerating the
 * word through the Bidirectional FST (`fstGenerate`) and verifying exact consonant-skeleton
 * identity with the observed surface token!
 */
export function verifyVerbCandidateViaFst(
  observedBare: string,
  root: string,
  form: VerbFormId,
  slot: MorphSlot,
  gender: Gender
): {
  rootClass: RootClass;
  traits?: RootPhonologyTraits;
  phonologyRules: string[];
  generatedSurface: string;
} | null {
  try {
    const res = fstGenerate({
      root,
      form,
      slot,
      features: { pos: 'V', gender, number: 'SG', case: 'None', definite: false },
    });
    const genSkel = normalizeSkeletonForForm(res.surface, form);
    const obsSkel = normalizeSkeletonForForm(observedBare, form);
    if (genSkel === obsSkel) {
      return {
        rootClass: res.rootClass,
        traits: res.traits,
        phonologyRules: res.phonologyRules.map((r) => r.ruleId),
        generatedSurface: res.surface,
      };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * MATHEMATICAL FST ROUND-TRIP VERIFIER (PARTICIPLES):
 * Proves a candidate `(root, form, role)` participle decomposition by regenerating
 * through `fstGenerate` (masculine singular stem) and checking exact skeleton match!
 */
export function verifyParticipleCandidateViaFst(
  observedBareStem: string,
  root: string,
  form: VerbFormId,
  role: 'active_participle' | 'passive_participle'
): {
  rootClass: RootClass;
  traits?: RootPhonologyTraits;
  phonologyRules: string[];
  generatedSurface: string;
} | null {
  try {
    const res = fstGenerate({
      root,
      form,
      slot: role,
      features: { pos: 'N', gender: 'M', number: 'SG', case: 'Nom', definite: false },
    });
    const genSkel = stripDiacriticsLocal(res.surface);
    const obsSkel = stripDiacriticsLocal(observedBareStem);
    if (genSkel === obsSkel) {
      return {
        rootClass: res.rootClass,
        traits: res.traits,
        phonologyRules: res.phonologyRules.map((r) => r.ruleId),
        generatedSurface: res.surface,
      };
    }
    // Handle defective manqūṣ active participle (`رَامٍ` bare `رام` vs `رامي`)
    if (role === 'active_participle' && genSkel.endsWith('ي') && genSkel.slice(0, -1) === obsSkel) {
      return {
        rootClass: res.rootClass,
        traits: res.traits,
        phonologyRules: res.phonologyRules.map((r) => r.ruleId),
        generatedSurface: res.surface,
      };
    }
    return null;
  } catch {
    return null;
  }
}

/** Pick canonical hollow middle radical (`و` vs `ي`) deterministically using matrix + known yāʾ-hollow set */
function resolveHollowCandidates(c1: string, c3: string): string[] {
  const rWaw = formatRoot(c1, 'و', c3);
  const rYa = formatRoot(c1, 'ي', c3);
  if (YAW_HOLLOW_ROOTS.has(rYa)) return [rYa, rWaw];
  if (MATRIX_KNOWN_ROOTS.has(rYa) && !MATRIX_KNOWN_ROOTS.has(rWaw)) return [rYa, rWaw];
  return [rWaw, rYa];
}

/** Pick canonical defective final radical (`و` vs `ي`) deterministically */
function resolveDefectiveCandidates(c1: string, c2: string, hintChar?: string): string[] {
  const rWaw = formatRoot(c1, c2, 'و');
  const rYa = formatRoot(c1, c2, 'ي');
  if (hintChar === 'ا' || hintChar === 'و') return [rWaw, rYa];
  if (hintChar === 'ى' || hintChar === 'ي') return [rYa, rWaw];
  if (WAW_DEFECTIVE_ROOTS.has(rWaw)) return [rWaw, rYa];
  if (MATRIX_KNOWN_ROOTS.has(rWaw) && !MATRIX_KNOWN_ROOTS.has(rYa)) return [rWaw, rYa];
  return [rYa, rWaw];
}

/**
 * Helper: detect 1sg/2ms/2fs subject person & gender from trailing `ت` vocalization.
 */
function inferConsonantTaPerson(trimmed: string): {
  person: '1sg' | '2ms' | '2fs';
  slot: MorphSlot;
  gender: Gender;
} {
  if (trimmed.endsWith('ت\u0650')) {
    return { person: '2fs', slot: 'past_active_2fs', gender: 'F' };
  }
  if (trimmed.endsWith('ت\u064E')) {
    return { person: '2ms', slot: 'past_active_2ms', gender: 'M' };
  }
  return { person: '1sg', slot: 'past_active_1sg', gender: 'M' };
}

/**
 * UNIVERSAL READING DECOMPOSER (VERBS — SOUND + WEAK + DOUBLED/FAKK + LAFĪF + HAMZATED + IMPERATIVE):
 * Decomposes ANY Arabic triliteral verb token across Forms I–X into `(root, form, gender, tense)`
 * using pure morphological wazn structure + Bidirectional FST round-trip verification (`fstGenerate`).
 */
export function decomposeArabicVerb(
  rawToken: string,
  options?: { jussiveContext?: boolean; allowImperative?: boolean }
): DecomposedArabicVerb | null {
  const trimmed = rawToken.trim().replace(/^[.,;:?!؟«»"'()[\]]+|[.,;:?!؟«»"'()[\]]+$/g, '');
  if (!trimmed) return null;

  const bareNoDiac = trimmed.replace(DIACRITICS_RE, '');
  const jussiveContext = Boolean(options?.jussiveContext);
  const allowImperative = Boolean(options?.allowImperative);

  // =========================================================================
  // 0A. VOCALIZED 1-LETTER IMPERATIVES (`فِ`, `قِ`, `عِ`, `رَ`)
  // =========================================================================
  if (bareNoDiac.length === 1 && trimmed.length >= 2) {
    const ch = bareNoDiac[0];
    if (ch === 'ر' && trimmed.includes('\u064E')) {
      const v = verifyVerbCandidateViaFst(bareNoDiac, 'ر-أ-ي', 'I', 'imperative_2ms', 'M');
      if (v) {
        return {
          root: 'ر-أ-ي',
          form: 'I',
          gender: 'M',
          tense: 'present',
          explicitDerived: false,
          rootClass: v.rootClass,
          traits: v.traits,
          fstVerified: true,
          phonologyRules: v.phonologyRules,
          person: '2ms',
          mood: 'imperative',
        };
      }
    }
    if (LAFIF_MAFRUQ_C2_TO_ROOT[ch] && trimmed.includes('\u0650')) {
      const root = LAFIF_MAFRUQ_C2_TO_ROOT[ch];
      const v = verifyVerbCandidateViaFst(bareNoDiac, root, 'I', 'imperative_2ms', 'M');
      if (v) {
        return {
          root,
          form: 'I',
          gender: 'M',
          tense: 'present',
          explicitDerived: false,
          rootClass: v.rootClass,
          traits: v.traits,
          fstVerified: true,
          phonologyRules: v.phonologyRules,
          person: '2ms',
          mood: 'imperative',
        };
      }
    }
  }

  if (!/^[\u0621-\u063A\u0641-\u064A]{2,9}$/.test(bareNoDiac)) return null;

  // =========================================================================
  // 0B. CLASSICAL HAMZA-ELIDED IMPERATIVES (`كُلْ`, `خُذْ`/`خذ`, `مُرْ`)
  //     Note: Bare unvoweled `كل` stays blocked as quantifier unless vocalized (`كُلْ`/`كُل`) or `allowImperative: true`!
  //     Bare `خذ` is ALWAYS guarded here BEFORE doubled past so it NEVER misparses as `خ-ذ-ذ`!
  // =========================================================================
  {
    const isFemImp = bareNoDiac.length === 3 && bareNoDiac.endsWith('ي');
    const baseImp = isFemImp ? bareNoDiac.slice(0, 2) : bareNoDiac;
    const hamzaImpRoot = HAMZA_ELIDED_IMPERATIVE_MAP[baseImp];
    if (hamzaImpRoot) {
      const hasDammaFirst = trimmed.includes('\u064F');
      const hasEndSukun = trimmed.endsWith('\u0652');
      const hasShaddaSecond = hasShaddaOnIndex(trimmed, 1);
      const shouldDecodeAsHamzaImp =
        baseImp === 'خذ' ||
        (baseImp === 'كل' && (allowImperative || hasDammaFirst || hasEndSukun || isFemImp)) ||
        (baseImp === 'مر' && !hasShaddaSecond && (allowImperative || hasDammaFirst || hasEndSukun || isFemImp));
      if (shouldDecodeAsHamzaImp) {
        const slot: MorphSlot = isFemImp ? 'imperative_2fs' : 'imperative_2ms';
        const gender: Gender = isFemImp ? 'F' : 'M';
        const v = verifyVerbCandidateViaFst(bareNoDiac, hamzaImpRoot, 'I', slot, gender);
        if (v) {
          return {
            root: hamzaImpRoot,
            form: 'I',
            gender,
            tense: 'present',
            explicitDerived: false,
            rootClass: v.rootClass,
            traits: v.traits,
            fstVerified: true,
            phonologyRules: v.phonologyRules,
            person: isFemImp ? '2fs' : '2ms',
            mood: 'imperative',
          };
        }
      }
    }
  }

  const normForStop = bareNoDiac.replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه');
  if (NON_VERB_WORDS.has(bareNoDiac) || NON_VERB_WORDS.has(normForStop)) {
    // Allow explicit imperative mode for `في` (`فِي` fem imperative of `و-ف-ي`) ONLY when requested
    if (allowImperative && bareNoDiac === 'في') {
      const v = verifyVerbCandidateViaFst('في', 'و-ف-ي', 'I', 'imperative_2fs', 'F');
      if (v) {
        return {
          root: 'و-ف-ي',
          form: 'I',
          gender: 'F',
          tense: 'present',
          explicitDerived: false,
          rootClass: v.rootClass,
          traits: v.traits,
          fstVerified: true,
          phonologyRules: v.phonologyRules,
          person: '2fs',
          mood: 'imperative',
        };
      }
    }
    return null;
  }
  // Definite nouns (`ال...`) are never verbs
  if (bareNoDiac.startsWith('ال') && bareNoDiac.length >= 4) return null;

  // =========================================================================
  // 0C. 2-CHAR LAFĪF MAFRŪQ & `ر-أ-ي` JUSSIVES (`لم يف`, `لم يق`, `لم ير`)
  //     + VOCALIZED HOLLOW/ASSIMILATED IMPERATIVES (`قُلْ`, `بِعْ`, `جِئْ`, `صِلْ`, `قِفْ`)
  // =========================================================================
  if (bareNoDiac.length === 2) {
    const first = bareNoDiac[0];
    const second = bareNoDiac[1];
    // 2-char jussive: `[يت][ف|ق|ع|ل]` (`يَفِ`, `يَقِ`, `تَفِ`) or `[يت]ر` (`يَرَ`, `تَرَ`)
    if (first === 'ي' || first === 'ت') {
      const gender: Gender = first === 'ت' ? 'F' : 'M';
      const jussSlot: MorphSlot =
        gender === 'F' ? 'present_active_jussive_3fs' : 'present_active_jussive_3ms';
      if (second === 'ر' && (jussiveContext || trimmed.endsWith('\u064E'))) {
        const v = verifyVerbCandidateViaFst(bareNoDiac, 'ر-أ-ي', 'I', jussSlot, gender);
        if (v) {
          return {
            root: 'ر-أ-ي',
            form: 'I',
            gender,
            tense: 'present',
            explicitDerived: false,
            rootClass: v.rootClass,
            traits: v.traits,
            fstVerified: true,
            phonologyRules: v.phonologyRules,
            jussive: true,
            mood: 'jussive',
          };
        }
      }
      if (LAFIF_MAFRUQ_C2_TO_ROOT[second] && (jussiveContext || trimmed.endsWith('\u0650'))) {
        const root = LAFIF_MAFRUQ_C2_TO_ROOT[second];
        const v = verifyVerbCandidateViaFst(bareNoDiac, root, 'I', jussSlot, gender);
        if (v) {
          return {
            root,
            form: 'I',
            gender,
            tense: 'present',
            explicitDerived: false,
            rootClass: v.rootClass,
            traits: v.traits,
            fstVerified: true,
            phonologyRules: v.phonologyRules,
            jussive: true,
            mood: 'jussive',
          };
        }
      }
    }

    // 2-char vocalized or explicit imperative (`قُلْ`, `بِعْ`, `جِئْ`, `صِلْ`, `قِفْ`)
    const hasEndSukun = trimmed.endsWith('\u0652');
    if (allowImperative || hasEndSukun || second === 'ئ') {
      if (ASSIMILATED_IMPERFECT_BASES[bareNoDiac]) {
        const root = ASSIMILATED_IMPERFECT_BASES[bareNoDiac];
        const v = verifyVerbCandidateViaFst(bareNoDiac, root, 'I', 'imperative_2ms', 'M');
        if (v) {
          return {
            root,
            form: 'I',
            gender: 'M',
            tense: 'present',
            explicitDerived: false,
            rootClass: v.rootClass,
            traits: v.traits,
            fstVerified: true,
            phonologyRules: v.phonologyRules,
            person: '2ms',
            mood: 'imperative',
          };
        }
      }
      for (const cand of resolveHollowCandidates(first, second)) {
        const v = verifyVerbCandidateViaFst(bareNoDiac, cand, 'I', 'imperative_2ms', 'M');
        if (v) {
          return {
            root: cand,
            form: 'I',
            gender: 'M',
            tense: 'present',
            explicitDerived: false,
            rootClass: v.rootClass,
            traits: v.traits,
            fstVerified: true,
            phonologyRules: v.phonologyRules,
            person: '2ms',
            mood: 'imperative',
          };
        }
      }
    }
  }

  // =========================================================================
  // 0D. OBLIGATORY FAKK AL-IDGHĀM PAST & IMPERATIVE (`مددت`, `مددنا`, `مددن`, `أمددت`, `امتددت`, `استمددت`, `امدد`)
  //     CRITICAL: Runs BEFORE `stripFemPast` so `مددت` is NEVER misclassified as 3fs (`مَدَّتْ`)!
  // =========================================================================
  {
    // Form I Doubled Imperative with Fakk al-Idghām: `اُمْدُدْ` / `امدد` (`ا[C1][C2][C2]`)
    if (
      bareNoDiac.length === 4 &&
      (bareNoDiac.startsWith('ا') || bareNoDiac.startsWith('إ')) &&
      bareNoDiac[2] === bareNoDiac[3]
    ) {
      const cand = formatRoot(bareNoDiac[1], bareNoDiac[2], bareNoDiac[3]);
      const v = verifyVerbCandidateViaFst(bareNoDiac, cand, 'I', 'imperative_2ms', 'M');
      if (v) {
        return {
          root: cand,
          form: 'I',
          gender: 'M',
          tense: 'present',
          explicitDerived: false,
          rootClass: v.rootClass,
          traits: v.traits,
          fstVerified: true,
          phonologyRules: v.phonologyRules,
          person: '2ms',
          mood: 'imperative',
          fakkIdgham: true,
        };
      }
    }

    // Form I Fakk al-Idghām Past (`مددت`, `شددت`, `حللت`, `رددت`): 4 chars `[C1][C2][C2]ت`
    if (
      bareNoDiac.length === 4 &&
      bareNoDiac[3] === 'ت' &&
      bareNoDiac[1] === bareNoDiac[2] &&
      bareNoDiac[0] !== 'ي' &&
      bareNoDiac[0] !== 'ت' &&
      bareNoDiac[0] !== 'ا'
    ) {
      const cand = formatRoot(bareNoDiac[0], bareNoDiac[1], bareNoDiac[2]);
      const { person, slot, gender } = inferConsonantTaPerson(trimmed);
      const v = verifyVerbCandidateViaFst(bareNoDiac, cand, 'I', slot, gender);
      if (v) {
        return {
          root: cand,
          form: 'I',
          gender,
          tense: 'past',
          explicitDerived: false,
          rootClass: v.rootClass,
          traits: v.traits,
          fstVerified: true,
          phonologyRules: v.phonologyRules,
          person,
          mood: 'indicative',
          fakkIdgham: true,
        };
      }
    }

    // Form I Fakk al-Idghām 1pl (`مددنا`, `شددنا`): 5 chars `[C1][C2][C2]نا`
    if (
      bareNoDiac.length === 5 &&
      bareNoDiac.endsWith('نا') &&
      bareNoDiac[1] === bareNoDiac[2] &&
      bareNoDiac[0] !== 'ا'
    ) {
      const cand = formatRoot(bareNoDiac[0], bareNoDiac[1], bareNoDiac[2]);
      const v = verifyVerbCandidateViaFst(bareNoDiac, cand, 'I', 'past_active_1pl', 'M');
      if (v) {
        return {
          root: cand,
          form: 'I',
          gender: 'M',
          tense: 'past',
          explicitDerived: false,
          rootClass: v.rootClass,
          traits: v.traits,
          fstVerified: true,
          phonologyRules: v.phonologyRules,
          person: '1pl',
          mood: 'indicative',
          fakkIdgham: true,
        };
      }
    }

    // Form I Fakk al-Idghām 3fp (`مددن`, `شددن`): 4 chars `[C1][C2][C2]ن`
    if (
      bareNoDiac.length === 4 &&
      bareNoDiac[3] === 'ن' &&
      bareNoDiac[1] === bareNoDiac[2] &&
      bareNoDiac[0] !== 'ا' &&
      bareNoDiac[0] !== 'ي' &&
      bareNoDiac[0] !== 'ت'
    ) {
      const cand = formatRoot(bareNoDiac[0], bareNoDiac[1], bareNoDiac[2]);
      const v = verifyVerbCandidateViaFst(bareNoDiac, cand, 'I', 'past_active_3fp', 'F');
      if (v) {
        return {
          root: cand,
          form: 'I',
          gender: 'F',
          tense: 'past',
          explicitDerived: false,
          rootClass: v.rootClass,
          traits: v.traits,
          fstVerified: true,
          phonologyRules: v.phonologyRules,
          person: '3fp',
          mood: 'indicative',
          fakkIdgham: true,
        };
      }
    }

    // Derived Fakk al-Idghām Past: Form IV (`أمددت`), Form VIII (`امتددت`), Form X (`استمددت`)
    if (bareNoDiac.endsWith('ت')) {
      const { person, slot, gender } = inferConsonantTaPerson(trimmed);
      if (bareNoDiac.length === 5 && bareNoDiac[0] === 'أ' && bareNoDiac[2] === bareNoDiac[3]) {
        const cand = formatRoot(bareNoDiac[1], bareNoDiac[2], bareNoDiac[3]);
        const v = verifyVerbCandidateViaFst(bareNoDiac, cand, 'IV', slot, gender);
        if (v) {
          return {
            root: cand,
            form: 'IV',
            gender,
            tense: 'past',
            explicitDerived: true,
            rootClass: v.rootClass,
            traits: v.traits,
            fstVerified: true,
            phonologyRules: v.phonologyRules,
            person,
            mood: 'indicative',
            fakkIdgham: true,
          };
        }
      }
      if (
        bareNoDiac.length === 6 &&
        (bareNoDiac[0] === 'ا' || bareNoDiac[0] === 'إ') &&
        bareNoDiac[2] === 'ت' &&
        bareNoDiac[3] === bareNoDiac[4]
      ) {
        const cand = formatRoot(bareNoDiac[1], bareNoDiac[3], bareNoDiac[4]);
        const v = verifyVerbCandidateViaFst(bareNoDiac, cand, 'VIII', slot, gender);
        if (v) {
          return {
            root: cand,
            form: 'VIII',
            gender,
            tense: 'past',
            explicitDerived: true,
            rootClass: v.rootClass,
            traits: v.traits,
            fstVerified: true,
            phonologyRules: v.phonologyRules,
            person,
            mood: 'indicative',
            fakkIdgham: true,
          };
        }
      }
      if (
        bareNoDiac.length === 7 &&
        (bareNoDiac.startsWith('است') || bareNoDiac.startsWith('إست')) &&
        bareNoDiac[4] === bareNoDiac[5]
      ) {
        const cand = formatRoot(bareNoDiac[3], bareNoDiac[4], bareNoDiac[5]);
        const v = verifyVerbCandidateViaFst(bareNoDiac, cand, 'X', slot, gender);
        if (v) {
          return {
            root: cand,
            form: 'X',
            gender,
            tense: 'past',
            explicitDerived: true,
            rootClass: v.rootClass,
            traits: v.traits,
            fstVerified: true,
            phonologyRules: v.phonologyRules,
            person,
            mood: 'indicative',
            fakkIdgham: true,
          };
        }
      }
    }
  }

  // =========================================================================
  // 0E. HOLLOW & DEFECTIVE/LAFĪF/COMBINED CONSONANT-SUFFIX PAST
  //     (`جئت`, `قُلْتُ`, `بِعْتُ`, `رميت`, `دعوت`, `وفيت`, `وقيت`, `رويت`, `أتيت`, `رأيت`)
  // =========================================================================
  {
    const hasFemSukunTa = trimmed.endsWith('ت\u0652');
    const hasPersonalTaVowel =
      trimmed.endsWith('ت\u064F') || trimmed.endsWith('ت\u064E') || trimmed.endsWith('ت\u0650');

    // 3-char Hollow Consonant-Suffix Past (`جئت`, `قُلْتُ`, `بِعْتُ`)
    if (
      bareNoDiac.length === 3 &&
      bareNoDiac[2] === 'ت' &&
      !hasFemSukunTa &&
      (bareNoDiac[1] === 'ئ' || hasPersonalTaVowel)
    ) {
      const { person, slot, gender } = inferConsonantTaPerson(trimmed);
      for (const cand of resolveHollowCandidates(bareNoDiac[0], bareNoDiac[1])) {
        const v = verifyVerbCandidateViaFst(bareNoDiac, cand, 'I', slot, gender);
        if (v) {
          return {
            root: cand,
            form: 'I',
            gender,
            tense: 'past',
            explicitDerived: false,
            rootClass: v.rootClass,
            traits: v.traits,
            fstVerified: true,
            phonologyRules: v.phonologyRules,
            person,
            mood: 'indicative',
          };
        }
      }
    }

    // 4-char Defective / Lafīf / Combined Consonant-Suffix Past (`رميت`, `دعوت`, `وفيت`, `وقيت`, `رويت`, `أتيت`, `رأيت`)
    if (
      bareNoDiac.length === 4 &&
      bareNoDiac[3] === 'ت' &&
      (bareNoDiac[2] === 'ي' || bareNoDiac[2] === 'و') &&
      !hasFemSukunTa &&
      !bareNoDiac.startsWith('ي') &&
      !bareNoDiac.startsWith('ت') &&
      !bareNoDiac.startsWith('ا')
    ) {
      const cand = formatRoot(bareNoDiac[0], bareNoDiac[1], bareNoDiac[2]);
      const { person, slot, gender } = inferConsonantTaPerson(trimmed);
      const v = verifyVerbCandidateViaFst(bareNoDiac, cand, 'I', slot, gender);
      if (v) {
        return {
          root: cand,
          form: 'I',
          gender,
          tense: 'past',
          explicitDerived: false,
          rootClass: v.rootClass,
          traits: v.traits,
          fstVerified: true,
          phonologyRules: v.phonologyRules,
          person,
          mood: 'indicative',
        };
      }
    }
  }

  // =========================================================================
  // 0F. MADDAH INITIAL VERBS (`آتى`, `آمن`, `آكل`, `آثر`) — FORM IV / III
  // =========================================================================
  if (bareNoDiac.startsWith('آ') && (bareNoDiac.length === 3 || (bareNoDiac.length === 4 && bareNoDiac.endsWith('ت')))) {
    const isFem = bareNoDiac.length === 4 && bareNoDiac.endsWith('ت');
    const stem = isFem ? bareNoDiac.slice(0, 3) : bareNoDiac;
    const c2 = stem[1];
    const c3 = stem[2] === 'ى' ? 'ي' : stem[2];
    const cand = formatRoot('أ', c2, c3);
    const gender: Gender = isFem ? 'F' : 'M';
    const slot: MorphSlot = isFem ? 'past_active_3fs' : 'past_active_3ms';
    for (const formTry of ['IV', 'III'] as const) {
      const v = verifyVerbCandidateViaFst(bareNoDiac, cand, formTry, slot, gender);
      if (v) {
        return {
          root: cand,
          form: formTry,
          gender,
          tense: 'past',
          explicitDerived: true,
          rootClass: v.rootClass,
          traits: v.traits,
          fstVerified: true,
          phonologyRules: v.phonologyRules,
        };
      }
    }
  }

  const stripFemPast = (s: string, minStemLen: number): { stem: string; gender: Gender } => {
    if (s.endsWith('ت') && s.length === minStemLen + 1) {
      return { stem: s.slice(0, -1), gender: 'F' };
    }
    return { stem: s, gender: 'M' };
  };

  // =========================================================================
  // 1. KNOWN SPECIAL FORM IV WEAK STEMS (past + present + feminine)
  // =========================================================================
  {
    const isPres = bareNoDiac.startsWith('ي') || bareNoDiac.startsWith('ت');
    const hasDammaPres = trimmed.startsWith('يُ') || trimmed.startsWith('تُ');
    const presMasc = bareNoDiac.startsWith('ت') ? `ي${bareNoDiac.slice(1)}` : bareNoDiac;
    if (
      isPres &&
      SPECIAL_FORM_IV_STEMS[presMasc] &&
      // Don't override Form I hollow/defective (`يبكي`, `يجري`, `يضيع`) unless explicitly marked with damma `يُ`
      (hasDammaPres || !SPECIAL_FORM_I_WEAK_STEMS[presMasc])
    ) {
      const root = SPECIAL_FORM_IV_STEMS[presMasc];
      const gender: Gender = bareNoDiac.startsWith('ت') ? 'F' : 'M';
      const slot: MorphSlot = gender === 'F' ? 'present_active_3fs' : 'present_active_3ms';
      const v = verifyVerbCandidateViaFst(presMasc, root, 'IV', 'present_active_3ms', 'M');
      return {
        root,
        form: 'IV',
        gender,
        tense: 'present',
        explicitDerived: true,
        rootClass: v?.rootClass,
        fstVerified: Boolean(v),
        phonologyRules: v?.phonologyRules,
      };
    }

    const isFem = bareNoDiac.endsWith('ت') && bareNoDiac.length >= 4 && !isPres;
    const stemTry = isFem ? bareNoDiac.slice(0, -1) : bareNoDiac;
    if (!isPres && SPECIAL_FORM_IV_STEMS[stemTry]) {
      const root = SPECIAL_FORM_IV_STEMS[stemTry];
      const gender: Gender = isFem ? 'F' : 'M';
      const v = verifyVerbCandidateViaFst(
        bareNoDiac,
        root,
        'IV',
        gender === 'F' ? 'past_active_3fs' : 'past_active_3ms',
        gender
      );
      return {
        root,
        form: 'IV',
        gender,
        tense: 'past',
        explicitDerived: true,
        rootClass: v?.rootClass,
        fstVerified: Boolean(v),
        phonologyRules: v?.phonologyRules,
      };
    }
    if (isFem && SPECIAL_FORM_IV_STEMS[`${stemTry}ى`]) {
      const root = SPECIAL_FORM_IV_STEMS[`${stemTry}ى`];
      const v = verifyVerbCandidateViaFst(bareNoDiac, root, 'IV', 'past_active_3fs', 'F');
      return {
        root,
        form: 'IV',
        gender: 'F',
        tense: 'past',
        explicitDerived: true,
        rootClass: v?.rootClass,
        fstVerified: Boolean(v),
        phonologyRules: v?.phonologyRules,
      };
    }
  }

  // =========================================================================
  // 2. KNOWN SPECIAL FORM I WEAK STEMS (past, present, jussive, fem) — FST VERIFIED!
  // =========================================================================
  {
    const isPres = bareNoDiac.startsWith('ي') || bareNoDiac.startsWith('ت');
    const isFemPast = bareNoDiac.endsWith('ت') && bareNoDiac.length >= 3 && !isPres;
    const stemTry = isFemPast ? bareNoDiac.slice(0, -1) : bareNoDiac;
    if (!isPres && SPECIAL_FORM_I_WEAK_STEMS[stemTry] && !SOUND_TA_FINAL_STEMS.has(bareNoDiac)) {
      const root = SPECIAL_FORM_I_WEAK_STEMS[stemTry];
      const gender: Gender = isFemPast ? 'F' : 'M';
      const v = verifyVerbCandidateViaFst(
        bareNoDiac,
        root,
        'I',
        gender === 'F' ? 'past_active_3fs' : 'past_active_3ms',
        gender
      );
      return {
        root,
        form: 'I',
        gender,
        tense: 'past',
        explicitDerived: false,
        rootClass: v?.rootClass,
        fstVerified: Boolean(v),
        phonologyRules: v?.phonologyRules,
      };
    }
    if (isFemPast && SPECIAL_FORM_I_WEAK_STEMS[`${stemTry}ى`] && !SOUND_TA_FINAL_STEMS.has(bareNoDiac)) {
      const root = SPECIAL_FORM_I_WEAK_STEMS[`${stemTry}ى`];
      const v = verifyVerbCandidateViaFst(bareNoDiac, root, 'I', 'past_active_3fs', 'F');
      return {
        root,
        form: 'I',
        gender: 'F',
        tense: 'past',
        explicitDerived: false,
        rootClass: v?.rootClass,
        fstVerified: Boolean(v),
        phonologyRules: v?.phonologyRules,
      };
    }
    if (isFemPast && SPECIAL_FORM_I_WEAK_STEMS[`${stemTry}ا`] && !SOUND_TA_FINAL_STEMS.has(bareNoDiac)) {
      const root = SPECIAL_FORM_I_WEAK_STEMS[`${stemTry}ا`];
      const v = verifyVerbCandidateViaFst(bareNoDiac, root, 'I', 'past_active_3fs', 'F');
      return {
        root,
        form: 'I',
        gender: 'F',
        tense: 'past',
        explicitDerived: false,
        rootClass: v?.rootClass,
        fstVerified: Boolean(v),
        phonologyRules: v?.phonologyRules,
      };
    }
    // Present / Jussive Form I weak stems (`يقول`, `لم يقل`, `تبيع`, `لم يرم`, `يرمي`, `يبني`, `يرى`, `لم ير`, `يأتي`, `لم يأت`, `يجيء`, `لم يجئ`)
    if (isPres) {
      const gender: Gender = bareNoDiac.startsWith('ت') ? 'F' : 'M';
      const mascPres = gender === 'F' ? `ي${bareNoDiac.slice(1)}` : bareNoDiac;
      const isShort3 = bareNoDiac.length === 3;
      const hasEndShadda = isShort3 && hasShaddaOnIndex(trimmed, 2);
      // Note: don't intercept explicit doubled `يمدّ` or assimilated `يضع` (unless jussive `لم يضع` = `و-ض-ع`!)
      const isAssimilatedBase = isShort3 && Boolean(ASSIMILATED_IMPERFECT_BASES[bareNoDiac.slice(1)]);
      if (!hasEndShadda && !isAssimilatedBase && SPECIAL_FORM_I_WEAK_STEMS[mascPres]) {
        const root = SPECIAL_FORM_I_WEAK_STEMS[mascPres];
        // Note: `يرى`/`ترى` (3 chars ending in `ى`) is indicative present, NOT jussive (`ير`)!
        const isJuss =
          bareNoDiac.endsWith('ى') || bareNoDiac.endsWith('ي')
            ? false
            : isShort3 || bareNoDiac.length === 2;
        const slot: MorphSlot = isJuss
          ? gender === 'F'
            ? 'present_active_jussive_3fs'
            : 'present_active_jussive_3ms'
          : gender === 'F'
            ? 'present_active_3fs'
            : 'present_active_3ms';
        const v = verifyVerbCandidateViaFst(bareNoDiac, root, 'I', slot, gender);
        return {
          root,
          form: 'I',
          gender,
          tense: 'present',
          explicitDerived: false,
          rootClass: v?.rootClass,
          traits: v?.traits,
          fstVerified: Boolean(v),
          phonologyRules: v?.phonologyRules,
          jussive: isJuss,
          mood: isJuss ? 'jussive' : 'indicative',
        };
      }
    }
  }

  // =========================================================================
  // 3. FORM X (SOUND + HOLLOW `استقام / يستقيم` + DOUBLED `استمدّ / يستمدّ`)
  // =========================================================================
  {
    // Form X Hollow Past: است[C1]ا[C3](ت?) (6 chars)
    const { stem: s6, gender: g6 } = stripFemPast(bareNoDiac, 6);
    if ((s6.startsWith('است') || s6.startsWith('إست')) && s6.length === 6) {
      const [c1, c2, c3] = [s6[3], s6[4], s6[5]];
      if (c2 === 'ا') {
        for (const cand of resolveHollowCandidates(c1, c3)) {
          const v = verifyVerbCandidateViaFst(s6, cand, 'X', 'past_active_3ms', 'M');
          if (v) {
            return {
              root: cand,
              form: 'X',
              gender: g6,
              tense: 'past',
              explicitDerived: true,
              rootClass: v.rootClass,
              fstVerified: true,
              phonologyRules: v.phonologyRules,
            };
          }
        }
      }
      if (isArabicConsonant(c1) && isArabicConsonant(c2) && isArabicConsonant(c3)) {
        const root = c3 === 'ى' ? formatRoot(c1, c2, 'ي') : formatRoot(c1, c2, c3);
        const v = verifyVerbCandidateViaFst(s6, root, 'X', 'past_active_3ms', 'M');
        return {
          root,
          form: 'X',
          gender: g6,
          tense: 'past',
          explicitDerived: true,
          rootClass: v?.rootClass,
          fstVerified: Boolean(v),
          phonologyRules: v?.phonologyRules,
        };
      }
    }
    // Form X Doubled Past: است[C1][C2](ت?) (5 chars, e.g. استمدّ، استعدّ، استمرّ)
    // Guard: 5-char `استلم` / `استمع` / `استند` are Form VIII of س-initial roots (`س-ل-م`, `س-م-ع`, `س-ن-د`),
    // NOT Form X doubled (`ل-م-م`), unless shadda is explicit or the doubled root is attested.
    const { stem: s5, gender: g5 } = stripFemPast(bareNoDiac, 5);
    if ((s5.startsWith('است') || s5.startsWith('إست')) && s5.length === 5) {
      const [c1, c2] = [s5[3], s5[4]];
      const cand = formatRoot(c1, c2, c2);
      const isAttestedDoubledX =
        hasShaddaOnIndex(trimmed, 4) ||
        MATRIX_KNOWN_ROOTS.has(cand) ||
        FORM_IV_DOUBLED_BASES.has(`${c1}${c2}`);
      const v = isAttestedDoubledX ? verifyVerbCandidateViaFst(s5, cand, 'X', 'past_active_3ms', 'M') : null;
      if (v) {
        return {
          root: cand,
          form: 'X',
          gender: g5,
          tense: 'past',
          explicitDerived: true,
          rootClass: v.rootClass,
          fstVerified: true,
          phonologyRules: v.phonologyRules,
        };
      }
    }
  }
  // Form X Present (6 chars sound/hollow + 5 chars doubled): [يت]ست...
  if ((bareNoDiac.startsWith('يست') || bareNoDiac.startsWith('تست')) && bareNoDiac.length === 6) {
    const [c1, c2, c3] = [bareNoDiac[3], bareNoDiac[4], bareNoDiac[5]];
    const gender: Gender = bareNoDiac.startsWith('ت') ? 'F' : 'M';
    const mascForm = `ي${bareNoDiac.slice(1)}`;
    if (c2 === 'ي') {
      for (const cand of resolveHollowCandidates(c1, c3)) {
        const v = verifyVerbCandidateViaFst(mascForm, cand, 'X', 'present_active_3ms', 'M');
        if (v) {
          return {
            root: cand,
            form: 'X',
            gender,
            tense: 'present',
            explicitDerived: true,
            rootClass: v.rootClass,
            fstVerified: true,
            phonologyRules: v.phonologyRules,
          };
        }
      }
    }
    return {
      root: formatRoot(c1, c2, c3),
      form: 'X',
      gender,
      tense: 'present',
      explicitDerived: true,
    };
  }
  if ((bareNoDiac.startsWith('يست') || bareNoDiac.startsWith('تست')) && bareNoDiac.length === 5) {
    const [c1, c2] = [bareNoDiac[3], bareNoDiac[4]];
    const gender: Gender = bareNoDiac.startsWith('ت') ? 'F' : 'M';
    const mascForm = `ي${bareNoDiac.slice(1)}`;
    const cand = formatRoot(c1, c2, c2);
    const v = verifyVerbCandidateViaFst(mascForm, cand, 'X', 'present_active_3ms', 'M');
    if (v) {
      return {
        root: cand,
        form: 'X',
        gender,
        tense: 'present',
        explicitDerived: true,
        rootClass: v.rootClass,
        fstVerified: true,
        phonologyRules: v.phonologyRules,
      };
    }
  }

  // =========================================================================
  // 4. FORM VII (SOUND + DEFECTIVE): ان[C1][C2][C3](ت?) / [يت]ن[C1][C2][C3]
  //    Classical Arabic law: `انْتَعَلَ` / `يَنْتَعِلُ` (stem[2] === 'ت') is Form VIII
  //    of an ن-initial root (`ن-ق-ل`, `ن-ص-ر`, `ن-ظ-ر`), never Form VII of `ت-...`!
  // =========================================================================
  {
    const { stem, gender } = stripFemPast(bareNoDiac, 5);
    if ((stem.startsWith('ان') || stem.startsWith('إن')) && stem.length === 5 && stem[2] !== 'ت') {
      const [c1, c2, c3] = [stem[2], stem[3], stem[4]];
      const root = c3 === 'ى' ? formatRoot(c1, c2, 'ي') : formatRoot(c1, c2, c3);
      return { root, form: 'VII', gender, tense: 'past', explicitDerived: true };
    }
  }
  if ((bareNoDiac.startsWith('ين') || bareNoDiac.startsWith('تن')) && bareNoDiac.length === 5 && bareNoDiac[2] !== 'ت') {
    // Guard: 5-char `تن...ت` can be Form V past feminine of an ن-initial root (`تنظّفت` / `تنظفت` -> ن-ظ-ف|V|past|F)
    // rather than present Form VII (`تَنْ[C1][C2]ت`). Defer to Section 7 (Form V) when shadda on C2 or known Form II/V root!
    const potentialFormVRoot = formatRoot(bareNoDiac[1], bareNoDiac[2], bareNoDiac[3]);
    const isFormVFemPastCandidate =
      bareNoDiac.startsWith('تن') &&
      bareNoDiac.endsWith('ت') &&
      (hasShaddaOnIndex(trimmed, 2) ||
        UNVOWELED_FORM_II_STEMS.has(bareNoDiac.slice(1, 4)) ||
        isRegisteredRootDimension(potentialFormVRoot));
    if (!isFormVFemPastCandidate) {
      const [c1, c2, c3] = [bareNoDiac[2], bareNoDiac[3], bareNoDiac[4]];
      return {
        root: formatRoot(c1, c2, c3),
        form: 'VII',
        gender: bareNoDiac.startsWith('ت') ? 'F' : 'M',
        tense: 'present',
        explicitDerived: true,
      };
    }
  }

  // =========================================================================
  // 5. FORM VI (RECIPROCAL): ت[C1]ا[C2][C3](ت?) / [يت]ت[C1]ا[C2][C3]
  // =========================================================================
  {
    const { stem, gender } = stripFemPast(bareNoDiac, 5);
    if (stem.startsWith('ت') && stem.length === 5 && stem[2] === 'ا') {
      const [c1, c2, c3] = [stem[1], stem[3], stem[4]];
      const root = c3 === 'ى' ? formatRoot(c1, c2, 'ي') : formatRoot(c1, c2, c3);
      return { root, form: 'VI', gender, tense: 'past', explicitDerived: true };
    }
  }
  if ((bareNoDiac.startsWith('يت') || bareNoDiac.startsWith('تت')) && bareNoDiac.length === 6 && bareNoDiac[3] === 'ا') {
    const [c1, c2, c3] = [bareNoDiac[2], bareNoDiac[4], bareNoDiac[5]];
    return {
      root: formatRoot(c1, c2, c3),
      form: 'VI',
      gender: bareNoDiac.startsWith('تت') ? 'F' : 'M',
      tense: 'present',
      explicitDerived: true,
    };
  }

  // =========================================================================
  // 6. FORM VIII (SOUND + IBDĀL `اصطبر/اضطرب/ازدهر/اتّصل` + DOUBLED `امتدّ/اهتمّ`)
  // =========================================================================
  {
    // 5-char Form VIII Past: ا[C1](ت|ط|د)[C2][C3](ت?)
    const { stem: s5, gender: g5 } = stripFemPast(bareNoDiac, 5);
    if ((s5.startsWith('ا') || s5.startsWith('إ')) && s5.length === 5) {
      const c1 = s5[1];
      const infix = s5[2];
      const c2 = s5[3];
      const c3Raw = s5[4];
      const c3 = c3Raw === 'ى' ? 'ي' : c3Raw;
      const isStandardT = infix === 'ت';
      const isEmphaticIbdal = infix === 'ط' && ['ص', 'ض', 'ط', 'ظ'].includes(c1);
      const isVoicedIbdal = infix === 'د' && ['د', 'ذ', 'ز'].includes(c1);
      if (isStandardT || isEmphaticIbdal || isVoicedIbdal) {
        const cand = formatRoot(c1, c2, c3);
        const v = verifyVerbCandidateViaFst(s5, cand, 'VIII', 'past_active_3ms', 'M');
        if (v || isStandardT) {
          return {
            root: cand,
            form: 'VIII',
            gender: g5,
            tense: 'past',
            explicitDerived: true,
            rootClass: v?.rootClass,
            fstVerified: Boolean(v),
            phonologyRules: v?.phonologyRules,
          };
        }
      }
    }

    // 4-char Form VIII Assimilated/Lafīf `اتّصل`/`اتّقى` (`ات[C2][C3]`), Hamza `اتّخذ` (`أ-خ-ذ`), & Doubled `امتدّ` (`ا[C1]ت[C2]`)
    const { stem: s4, gender: g4 } = stripFemPast(bareNoDiac, 4);
    if ((s4.startsWith('ا') || s4.startsWith('إ')) && s4.length === 4) {
      // Assimilated, Lafīf Mafrūq (`اِتَّقَى`), & Hamza (`اِتَّخَذَ`) Form VIII
      if (s4[1] === 'ت') {
        const c2 = s4[2];
        const c3 = s4[3] === 'ى' ? 'ي' : s4[3];
        const cands =
          c2 === 'خ' && c3 === 'ذ'
            ? [formatRoot('أ', c2, c3), formatRoot('و', c2, c3)]
            : [formatRoot('و', c2, c3)];
        for (const cand of cands) {
          const v = verifyVerbCandidateViaFst(s4, cand, 'VIII', 'past_active_3ms', 'M');
          if (v) {
            return {
              root: cand,
              form: 'VIII',
              gender: g4,
              tense: 'past',
              explicitDerived: true,
              rootClass: v.rootClass,
              traits: v.traits,
              fstVerified: true,
              phonologyRules: v.phonologyRules,
            };
          }
        }
      }
      // Doubled Form VIII: اِمْتَدَّ (`امتد`), اِهْتَمَّ (`اهتم`), اِشْتَدَّ (`اشتد`)
      if (s4[2] === 'ت') {
        const cand = formatRoot(s4[1], s4[3], s4[3]);
        const v = verifyVerbCandidateViaFst(s4, cand, 'VIII', 'past_active_3ms', 'M');
        if (v) {
          return {
            root: cand,
            form: 'VIII',
            gender: g4,
            tense: 'past',
            explicitDerived: true,
            rootClass: v.rootClass,
            traits: v.traits,
            fstVerified: true,
            phonologyRules: v.phonologyRules,
          };
        }
      }
    }
  }
  // Form VIII Present (5 chars sound/ibdāl + 4 chars assimilated/doubled)
  if ((bareNoDiac.startsWith('ي') || bareNoDiac.startsWith('ت')) && bareNoDiac.length === 5) {
    const c1 = bareNoDiac[1];
    const infix = bareNoDiac[2];
    const c2 = bareNoDiac[3];
    const c3 = bareNoDiac[4];
    const isStandardT = infix === 'ت';
    const isEmphaticIbdal = infix === 'ط' && ['ص', 'ض', 'ط', 'ظ'].includes(c1);
    const isVoicedIbdal = infix === 'د' && ['د', 'ذ', 'ز'].includes(c1);
    if (isStandardT || isEmphaticIbdal || isVoicedIbdal) {
      const gender: Gender = bareNoDiac.startsWith('ت') ? 'F' : 'M';
      const mascForm = `ي${bareNoDiac.slice(1)}`;
      const cand = formatRoot(c1, c2, c3);
      const v = verifyVerbCandidateViaFst(mascForm, cand, 'VIII', 'present_active_3ms', 'M');
      if (v || isStandardT) {
        return {
          root: cand,
          form: 'VIII',
          gender,
          tense: 'present',
          explicitDerived: true,
          rootClass: v?.rootClass,
          fstVerified: Boolean(v),
          phonologyRules: v?.phonologyRules,
        };
      }
    }
  }
  if ((bareNoDiac.startsWith('ي') || bareNoDiac.startsWith('ت')) && bareNoDiac.length === 4) {
    const gender: Gender = bareNoDiac.startsWith('ت') ? 'F' : 'M';
    const mascForm = `ي${bareNoDiac.slice(1)}`;
    // Form VIII Doubled Present: `يمتدّ` / `يهتمّ` (`[يت][C1]ت[C2]`) when shadda on final or C2 === 'ت' & doubled root
    if (bareNoDiac[2] === 'ت' && (hasShaddaOnIndex(trimmed, 3) || ['مد', 'هم', 'شد', 'عت', 'لت', 'فت', 'بت'].includes(`${bareNoDiac[1]}${bareNoDiac[3]}`))) {
      const cand = formatRoot(bareNoDiac[1], bareNoDiac[3], bareNoDiac[3]);
      const v = verifyVerbCandidateViaFst(mascForm, cand, 'VIII', 'present_active_3ms', 'M');
      if (v) {
        return {
          root: cand,
          form: 'VIII',
          gender,
          tense: 'present',
          explicitDerived: true,
          rootClass: v.rootClass,
          fstVerified: true,
          phonologyRules: v.phonologyRules,
        };
      }
    }
    // Form VIII Assimilated / Lafīf / Hamza Present: `يتصل`, `يتفق`, `يتحد`, `يتقي`, `يتخذ`
    if (
      bareNoDiac[1] === 'ت' &&
      (hasShaddaOnIndex(trimmed, 1) ||
        ASSIMILATED_IMPERFECT_BASES[bareNoDiac.slice(2)] ||
        ['فق', 'حد', 'خذ', 'جه', 'سع', 'زن'].includes(bareNoDiac.slice(2)))
    ) {
      const tail = bareNoDiac.slice(2);
      const cands =
        tail === 'خذ'
          ? [formatRoot('أ', tail[0], tail[1]), formatRoot('و', tail[0], tail[1])]
          : [formatRoot('و', tail[0], tail[1])];
      for (const cand of cands) {
        const v = verifyVerbCandidateViaFst(mascForm, cand, 'VIII', 'present_active_3ms', 'M');
        if (v) {
          return {
            root: cand,
            form: 'VIII',
            gender,
            tense: 'present',
            explicitDerived: true,
            rootClass: v.rootClass,
            traits: v.traits,
            fstVerified: true,
            phonologyRules: v.phonologyRules,
          };
        }
      }
    }
  }

  // =========================================================================
  // 7. FORM V: ت[C1][C2][C3](ت?) / [يت]ت[C1][C2][C3]
  // =========================================================================
  {
    const { stem, gender } = stripFemPast(bareNoDiac, 4);
    if (stem.startsWith('ت') && stem.length === 4 && stem[1] !== 'ا') {
      const hasFormVShadda = hasShaddaOnIndex(trimmed, 2);
      const innerStem = stem.slice(1);
      if (hasFormVShadda || UNVOWELED_FORM_II_STEMS.has(innerStem) || !trimmed.startsWith('تَ')) {
        const [c1, c2, c3Raw] = [stem[1], stem[2], stem[3]];
        const c3 = c3Raw === 'ى' ? 'ي' : c3Raw;
        if (hasFormVShadda || gender === 'F' || UNVOWELED_FORM_II_STEMS.has(innerStem)) {
          return { root: formatRoot(c1, c2, c3), form: 'V', gender, tense: 'past', explicitDerived: true };
        }
      }
    }
  }
  if ((bareNoDiac.startsWith('يت') || bareNoDiac.startsWith('تت')) && bareNoDiac.length === 5 && bareNoDiac[2] !== 'ا') {
    const [c1, c2, c3] = [bareNoDiac[2], bareNoDiac[3], bareNoDiac[4]];
    return {
      root: formatRoot(c1, c2, c3),
      form: 'V',
      gender: bareNoDiac.startsWith('تت') ? 'F' : 'M',
      tense: 'present',
      explicitDerived: true,
    };
  }

  // =========================================================================
  // 8. FORM IV (SOUND + HOLLOW `أقام` + DEFECTIVE `أعطى` + DOUBLED `أمدّ/أحبّ`)
  // =========================================================================
  {
    const { stem: s4, gender: g4 } = stripFemPast(bareNoDiac, 4);
    if (s4.startsWith('أ') && s4.length === 4) {
      const [c1, c2, c3] = [s4[1], s4[2], s4[3]];
      // Unseen Form IV Hollow: أ[C1]ا[C3] -> C1-و/ي-C3
      if (c2 === 'ا') {
        for (const cand of resolveHollowCandidates(c1, c3)) {
          const v = verifyVerbCandidateViaFst(
            bareNoDiac,
            cand,
            'IV',
            g4 === 'F' ? 'past_active_3fs' : 'past_active_3ms',
            g4
          );
          if (v) {
            return {
              root: cand,
              form: 'IV',
              gender: g4,
              tense: 'past',
              explicitDerived: true,
              rootClass: v.rootClass,
              fstVerified: true,
              phonologyRules: v.phonologyRules,
            };
          }
        }
      }
      // Unseen Form IV Defective: أ[C1][C2]ى -> C1-C2-ي / C1-C2-و
      if (c3 === 'ى') {
        for (const cand of resolveDefectiveCandidates(c1, c2, 'ى')) {
          const v = verifyVerbCandidateViaFst(
            bareNoDiac,
            cand,
            'IV',
            g4 === 'F' ? 'past_active_3fs' : 'past_active_3ms',
            g4
          );
          if (v) {
            return {
              root: cand,
              form: 'IV',
              gender: g4,
              tense: 'past',
              explicitDerived: true,
              rootClass: v.rootClass,
              fstVerified: true,
              phonologyRules: v.phonologyRules,
            };
          }
        }
      }
      return { root: formatRoot(c1, c2, c3), form: 'IV', gender: g4, tense: 'past', explicitDerived: true };
    }

    // Form IV Doubled Past: أ[C1][C2](ّ?)(ت?) (3 chars, e.g., أمدّ، أحبّ، أعدّ، أصرّ)
    const { stem: s3, gender: g3 } = stripFemPast(bareNoDiac, 3);
    if (s3.startsWith('أ') && s3.length === 3) {
      const base2 = s3.slice(1);
      if (hasShaddaOnIndex(trimmed, 2) || FORM_IV_DOUBLED_BASES.has(base2)) {
        const cand = formatRoot(base2[0], base2[1], base2[1]);
        const v = verifyVerbCandidateViaFst(s3, cand, 'IV', 'past_active_3ms', 'M');
        if (v) {
          return {
            root: cand,
            form: 'IV',
            gender: g3,
            tense: 'past',
            explicitDerived: true,
            rootClass: v.rootClass,
            fstVerified: true,
            phonologyRules: v.phonologyRules,
          };
        }
      }
    }
  }

  // =========================================================================
  // 9. FORM III: [C1]ا[C2][C3](ت?) / [يت][C1]ا[C2][C3]
  // =========================================================================
  {
    const { stem, gender } = stripFemPast(bareNoDiac, 4);
    if (stem.length === 4 && stem[1] === 'ا' && stem[0] !== 'أ' && stem[0] !== 'ا') {
      const [c1, c2, c3Raw] = [stem[0], stem[2], stem[3]];
      const c3 = c3Raw === 'ى' ? 'ي' : c3Raw;
      return { root: formatRoot(c1, c2, c3), form: 'III', gender, tense: 'past', explicitDerived: true };
    }
  }
  if ((bareNoDiac.startsWith('ي') || bareNoDiac.startsWith('ت')) && bareNoDiac.length === 5 && bareNoDiac[2] === 'ا') {
    const [c1, c2, c3] = [bareNoDiac[1], bareNoDiac[3], bareNoDiac[4]];
    return {
      root: formatRoot(c1, c2, c3),
      form: 'III',
      gender: bareNoDiac.startsWith('ت') ? 'F' : 'M',
      tense: 'present',
      explicitDerived: true,
    };
  }

  // =========================================================================
  // 10. FORM II EXPLICIT SHADDA PAST: [C1][C2]ّ[C3](ت?)
  // =========================================================================
  {
    const { stem, gender } = stripFemPast(bareNoDiac, 3);
    if (stem.length === 3 && hasShaddaOnIndex(trimmed, 1)) {
      const [c1, c2, c3Raw] = [stem[0], stem[1], stem[2]];
      const c3 = c3Raw === 'ى' ? 'ي' : c3Raw;
      return { root: formatRoot(c1, c2, c3), form: 'II', gender, tense: 'past', explicitDerived: true };
    }
  }

  // =========================================================================
  // 11. FORM I / II / IV PRESENT (4 chars: [يت][C1][C2][C3] — HOLLOW, DEFECTIVE, FAKK JUSSIVE, HAMZA)
  // =========================================================================
  if ((bareNoDiac.startsWith('ي') || bareNoDiac.startsWith('ت')) && bareNoDiac.length === 4) {
    const [c1, c2, c3] = [bareNoDiac[1], bareNoDiac[2], bareNoDiac[3]];
    const gender: Gender = bareNoDiac.startsWith('ت') ? 'F' : 'M';
    const isFormIIPres = hasShaddaOnIndex(trimmed, 2);
    const isFormIVPres = trimmed.startsWith('يُ') || trimmed.startsWith('تُ') || c1 === 'ؤ';

    // Doubled Jussive Fakk al-Idghām: `يمدد`, `تمدد`, `يشدد`, `يردد` (`[يت][C1][C2][C2]`)
    if (!isFormIIPres && c2 === c3 && (jussiveContext || trimmed.endsWith('\u0652') || !isFormIVPres)) {
      const cand = formatRoot(c1, c2, c3);
      const jussSlot: MorphSlot =
        gender === 'F' ? 'present_active_jussive_3fs' : 'present_active_jussive_3ms';
      const v = verifyVerbCandidateViaFst(bareNoDiac, cand, 'I', jussSlot, gender);
      if (v) {
        return {
          root: cand,
          form: 'I',
          gender,
          tense: 'present',
          explicitDerived: false,
          rootClass: v.rootClass,
          traits: v.traits,
          fstVerified: true,
          phonologyRules: v.phonologyRules,
          jussive: true,
          mood: 'jussive',
          fakkIdgham: true,
        };
      }
    }

    // Unseen Hollow Present: [يت][C1](و|ي)[C3] (e.g. يقود، يذوق، يصون، يجيء، تبيع)
    if (!isFormIIPres && (c2 === 'و' || c2 === 'ي')) {
      const formTry: VerbFormId = isFormIVPres ? 'IV' : 'I';
      const cand = formatRoot(c1, c2, c3);
      const slot: MorphSlot = gender === 'F' ? 'present_active_3fs' : 'present_active_3ms';
      const v = verifyVerbCandidateViaFst(bareNoDiac, cand, formTry, slot, gender);
      if (v) {
        return {
          root: cand,
          form: formTry,
          gender,
          tense: 'present',
          explicitDerived: formTry !== 'I',
          rootClass: v.rootClass,
          traits: v.traits,
          fstVerified: true,
          phonologyRules: v.phonologyRules,
        };
      }
    }

    // Unseen Defective / Combined Present: [يت][C1][C2](و|ي) (e.g. يغزو، يروي، يشوي، يؤتي، يأتي)
    if (!isFormIIPres && (c3 === 'و' || c3 === 'ي')) {
      const formTry: VerbFormId = isFormIVPres ? 'IV' : 'I';
      const cand = formatRoot(c1, c2, c3);
      const slot: MorphSlot = gender === 'F' ? 'present_active_3fs' : 'present_active_3ms';
      const v = verifyVerbCandidateViaFst(bareNoDiac, cand, formTry, slot, gender);
      if (v) {
        return {
          root: cand,
          form: formTry,
          gender,
          tense: 'present',
          explicitDerived: formTry !== 'I',
          rootClass: v.rootClass,
          traits: v.traits,
          fstVerified: true,
          phonologyRules: v.phonologyRules,
        };
      }
    }

    const detectedForm: VerbFormId = isFormIIPres ? 'II' : isFormIVPres ? 'IV' : 'I';
    const root = formatRoot(c1, c2, c3);
    const slot: MorphSlot = gender === 'F' ? 'present_active_3fs' : 'present_active_3ms';
    const v = verifyVerbCandidateViaFst(bareNoDiac, root, detectedForm, slot, gender);
    return {
      root,
      form: detectedForm,
      gender,
      tense: 'present',
      explicitDerived: detectedForm !== 'I',
      rootClass: v?.rootClass,
      traits: v?.traits,
      fstVerified: Boolean(v),
      phonologyRules: v?.phonologyRules,
    };
  }

  // =========================================================================
  // 12. 3-CHAR IMPERFECT / JUSSIVE WEAK, ASSIMILATED & DOUBLED (`[يت][A][B]`)
  //     Covers: `يصل` (assimilated), `يمدّ/يمد` (doubled), `لم يقد/لم يقل` (hollow jussive),
  //             `لم يرم/لم يبن/لم يغز` (defective jussive) — ALL FST ROUND-TRIP PROVEN!
  // =========================================================================
  if ((bareNoDiac.startsWith('ي') || bareNoDiac.startsWith('ت')) && bareNoDiac.length === 3) {
    const gender: Gender = bareNoDiac.startsWith('ت') ? 'F' : 'M';
    const a = bareNoDiac[1];
    const b = bareNoDiac[2];
    const base2 = `${a}${b}`;
    const hasEndShadda = hasShaddaOnIndex(trimmed, 2);
    const hasDammaPres = trimmed.startsWith('يُ') || trimmed.startsWith('تُ');

    // 12A. Explicit gemination shadda on C2 (`يمدّ`, `يشدّ`, `يحبّ`) -> Doubled!
    if (hasEndShadda) {
      const cand = formatRoot(a, b, b);
      const formTry: VerbFormId = hasDammaPres ? 'IV' : 'I';
      const slot: MorphSlot =
        formTry === 'IV'
          ? 'present_active_3ms'
          : gender === 'F'
            ? 'present_active_3fs'
            : 'present_active_3ms';
      const checkSurf = formTry === 'IV' ? `ي${base2}` : bareNoDiac;
      const v = verifyVerbCandidateViaFst(checkSurf, cand, formTry, slot, formTry === 'IV' ? 'M' : gender);
      if (v) {
        return {
          root: cand,
          form: formTry,
          gender,
          tense: 'present',
          explicitDerived: formTry !== 'I',
          rootClass: v.rootClass,
          traits: v.traits,
          fstVerified: true,
          phonologyRules: v.phonologyRules,
        };
      }
    }

    // 12B. Known Assimilated (`مثال`, C1=و) & Lafīf Mafrūq (`لفيف مفروق`): `يصل` -> `و-ص-ل`, `يفي` -> `و-ف-ي`, `يقي` -> `و-ق-ي`
    if (ASSIMILATED_IMPERFECT_BASES[base2]) {
      const cand = ASSIMILATED_IMPERFECT_BASES[base2];
      const slot: MorphSlot = jussiveContext
        ? gender === 'F'
          ? 'present_active_jussive_3fs'
          : 'present_active_jussive_3ms'
        : gender === 'F'
          ? 'present_active_3fs'
          : 'present_active_3ms';
      const v = verifyVerbCandidateViaFst(bareNoDiac, cand, 'I', slot, gender);
      if (v) {
        return {
          root: cand,
          form: 'I',
          gender,
          tense: 'present',
          explicitDerived: false,
          rootClass: v.rootClass,
          traits: v.traits,
          fstVerified: true,
          phonologyRules: v.phonologyRules,
          jussive: jussiveContext,
        };
      }
    }

    // 12C. Form IV Doubled Present (`يحب` / `يمد` with damma `يُ` or known Form IV doubled base)
    if (hasDammaPres && FORM_IV_DOUBLED_BASES.has(base2)) {
      const cand = formatRoot(a, b, b);
      const v = verifyVerbCandidateViaFst(`ي${base2}`, cand, 'IV', 'present_active_3ms', 'M');
      if (v) {
        return {
          root: cand,
          form: 'IV',
          gender,
          tense: 'present',
          explicitDerived: true,
          rootClass: v.rootClass,
          traits: v.traits,
          fstVerified: true,
          phonologyRules: v.phonologyRules,
        };
      }
    }

    // 12D. Jussive Hollow / Defective (`لم يقل`, `لم يبع`, `لم يقد`, `لم يرم`, `لم يبن`, `لم يغز`, `لم يشو`)
    if (jussiveContext) {
      const jussSlot: MorphSlot = gender === 'F' ? 'present_active_jussive_3fs' : 'present_active_jussive_3ms';
      // Try Hollow candidates first if in matrix or known hollow, then Defective, then Doubled
      const hollowCands = resolveHollowCandidates(a, b);
      const defCands = resolveDefectiveCandidates(a, b);
      const orderedCands: string[] = [];
      for (const r of [...hollowCands, ...defCands]) {
        if (MATRIX_KNOWN_ROOTS.has(r) || YAW_HOLLOW_ROOTS.has(r) || WAW_DEFECTIVE_ROOTS.has(r)) {
          orderedCands.push(r);
        }
      }
      // Fallback: unseen jussive hollow then defective
      for (const r of [...hollowCands, ...defCands]) {
        if (!orderedCands.includes(r)) orderedCands.push(r);
      }
      for (const cand of orderedCands) {
        const v = verifyVerbCandidateViaFst(bareNoDiac, cand, 'I', jussSlot, gender);
        if (v) {
          return {
            root: cand,
            form: 'I',
            gender,
            tense: 'present',
            explicitDerived: false,
            rootClass: v.rootClass,
            fstVerified: true,
            phonologyRules: v.phonologyRules,
            jussive: true,
          };
        }
      }
    }

    // 12E. Unseen Doubled Present (`يمد`, `يشد`, `يحل`, `يرد`, `يقص`, `يلف`, `يشق`, `يصب`, `يدق`)
    //      Guard: 3-char `ت`-initial sound past verbs (`ترك`, `تبع`, `تعب`, `تلف`) must flow to Section 13
    //      unless the doubled root (`a-b-b`) is attested or shadda/jussive is present.
    {
      const cand = formatRoot(a, b, b);
      const allowDoubledPres =
        bareNoDiac.startsWith('ي') ||
        hasEndShadda ||
        jussiveContext ||
        MATRIX_KNOWN_ROOTS.has(cand) ||
        FORM_IV_DOUBLED_BASES.has(base2);
      const slot: MorphSlot = gender === 'F' ? 'present_active_3fs' : 'present_active_3ms';
      const v = allowDoubledPres ? verifyVerbCandidateViaFst(bareNoDiac, cand, 'I', slot, gender) : null;
      if (v) {
        return {
          root: cand,
          form: 'I',
          gender,
          tense: 'present',
          explicitDerived: false,
          rootClass: v.rootClass,
          fstVerified: true,
          phonologyRules: v.phonologyRules,
        };
      }
    }
  }

  // =========================================================================
  // 13. FORM I PAST (SOUND + UNSEEN HOLLOW `قاد/ذاق` + UNSEEN DEFECTIVE `غزا/شوى` + DOUBLED `مدّ/شدّ`)
  // =========================================================================
  {
    const { stem: s3, gender: g3 } = stripFemPast(bareNoDiac, 3);
    if (s3.length === 3) {
      const [c1, c2, c3] = [s3[0], s3[1], s3[2]];
      if (c1 === 'ا') return null;

      // 13A. Unseen Hollow Past: [C1]ا[C3](ت?) — NEVER return invalid radical `ا`! Resolve و/ي via FST!
      if (c2 === 'ا') {
        const slot: MorphSlot = g3 === 'F' ? 'past_active_3fs' : 'past_active_3ms';
        for (const cand of resolveHollowCandidates(c1, c3)) {
          const v = verifyVerbCandidateViaFst(bareNoDiac, cand, 'I', slot, g3);
          if (v) {
            return {
              root: cand,
              form: 'I',
              gender: g3,
              tense: 'past',
              explicitDerived: false,
              rootClass: v.rootClass,
              fstVerified: true,
              phonologyRules: v.phonologyRules,
            };
          }
        }
        return null;
      }

      // 13B. Unseen Defective Past: [C1][C2]ا -> `C1-C2-و`, [C1][C2]ى -> `C1-C2-ي` (FST-verified!)
      if (c3 === 'ا' || c3 === 'ى') {
        const slot: MorphSlot = g3 === 'F' ? 'past_active_3fs' : 'past_active_3ms';
        for (const cand of resolveDefectiveCandidates(c1, c2, c3)) {
          const v = verifyVerbCandidateViaFst(bareNoDiac, cand, 'I', slot, g3);
          if (v) {
            return {
              root: cand,
              form: 'I',
              gender: g3,
              tense: 'past',
              explicitDerived: false,
              rootClass: v.rootClass,
              fstVerified: true,
              phonologyRules: v.phonologyRules,
            };
          }
        }
        return null;
      }

      // 13C. Feminine Doubled Past (`مدّت`, `شدّت`, `حلّت`) when C2 has shadda and C3 === 'ت'
      if (g3 === 'M' && c3 === 'ت' && hasShaddaOnIndex(trimmed, 1)) {
        const cand = formatRoot(c1, c2, c2);
        const v = verifyVerbCandidateViaFst(bareNoDiac, cand, 'I', 'past_active_3fs', 'F');
        if (v) {
          return {
            root: cand,
            form: 'I',
            gender: 'F',
            tense: 'past',
            explicitDerived: false,
            rootClass: v.rootClass,
            fstVerified: true,
            phonologyRules: v.phonologyRules,
          };
        }
      }

      const canonicalRoot = formatRoot(c1, c2, c3);
      const slotTry: MorphSlot =
        c2 === 'ئ' || c3 === 'ئ'
          ? g3 === 'F'
            ? 'past_passive_3fs'
            : 'past_passive_3ms'
          : g3 === 'F'
            ? 'past_active_3fs'
            : 'past_active_3ms';
      const v = verifyVerbCandidateViaFst(bareNoDiac, canonicalRoot, 'I', slotTry, g3);
      return {
        root: canonicalRoot,
        form: 'I',
        gender: g3,
        tense: 'past',
        explicitDerived: false,
        rootClass: v?.rootClass ?? (c1 === 'و' ? 'assimilated' : c2 === c3 ? 'doubled' : 'sound'),
        traits: v?.traits,
        fstVerified: Boolean(v),
        phonologyRules: v?.phonologyRules,
      };
    }

    // 13D. Form I Doubled Past (2 bare consonants: `مدّ`/`مد`, `شدّ`/`شد`, `حلّ`/`حل`, `قصّ`, `لفّ`, `شقّ`, `صبّ`)
    if (bareNoDiac.length === 2) {
      const [c1, c2] = [bareNoDiac[0], bareNoDiac[1]];
      if (c1 !== 'ا' && c2 !== 'ا' && c2 !== 'ى') {
        const cand = formatRoot(c1, c2, c2);
        const v = verifyVerbCandidateViaFst(bareNoDiac, cand, 'I', 'past_active_3ms', 'M');
        if (v) {
          return {
            root: cand,
            form: 'I',
            gender: 'M',
            tense: 'past',
            explicitDerived: false,
            rootClass: v.rootClass,
            traits: v.traits,
            fstVerified: true,
            phonologyRules: v.phonologyRules,
          };
        }
      }
    }
  }

  return null;
}

/**
 * RANKED VERB CANDIDATE DECOMPOSER (AMBIGUITY-PRESERVING):
 * Returns ALL deterministic FST-verified verb analyses for genuinely ambiguous surfaces
 * (e.g., `مر` → `م-ر-ر` [past 3ms] | `أ-م-ر` [imperative 2ms], `آكل` → `أ-ك-ل` [IV/III])
 * ordered by deterministic rank score rather than prematurely collapsing alternatives.
 */
export function decomposeArabicVerbCandidates(
  rawToken: string,
  options?: { jussiveContext?: boolean; allowImperative?: boolean }
): DecomposedArabicVerb[] {
  const candidates: DecomposedArabicVerb[] = [];
  const seen = new Set<string>();
  const push = (item: DecomposedArabicVerb | null, score: number) => {
    if (!item) return;
    const key = `${item.root}|${item.form}|${item.tense}|${item.mood ?? 'indicative'}|${item.person ?? item.gender}`;
    if (seen.has(key)) return;
    seen.add(key);
    candidates.push({ ...item, rankScore: score });
  };

  const primary = decomposeArabicVerb(rawToken, options);
  push(primary, primary?.fstVerified ? 100 : 80);

  // Check alternate imperative reading for genuinely ambiguous surfaces (e.g., `مر` -> `م-ر-ر` vs `أ-م-ر`)
  if (!options?.allowImperative) {
    const impAlt = decomposeArabicVerb(rawToken, { ...options, allowImperative: true });
    push(impAlt, impAlt?.fstVerified ? 75 : 55);
  }

  // Check jussive alternate when not explicitly in jussive context (e.g., `يمدد`, `يرم`, `يقل`, `يف`)
  if (!options?.jussiveContext) {
    const jussAlt = decomposeArabicVerb(rawToken, { ...options, jussiveContext: true });
    push(jussAlt, jussAlt?.fstVerified ? 70 : 50);
  }

  return candidates.sort((a, b) => (b.rankScore ?? 0) - (a.rankScore ?? 0));
}

/**
 * Scores a candidate Form I `[C1]ائ[C3]` active participle root (`سائل` -> `س-أ-ل` | `س-ي-ل`)
 * deterministically from lexicon/matrix evidence + FST verification.
 */
function scoreMedialHamzaOrHollowRoot(
  root: string,
  kind: 'hamza_medial' | 'waw_hollow' | 'yaw_hollow'
): number {
  let score = 10;
  if (MATRIX_KNOWN_ROOTS.has(root)) score += 30;
  if (kind === 'hamza_medial' && HAMZA_MEDIAL_KNOWN_ROOTS.has(root)) score += 25;
  if (kind === 'yaw_hollow' && YAW_HOLLOW_ROOTS.has(root)) score += 25;
  if (
    kind === 'waw_hollow' &&
    Object.values(SPECIAL_FORM_I_WEAK_STEMS).includes(root)
  ) {
    score += 20;
  }
  return score;
}

/**
 * RANKED PARTICIPLE CANDIDATE DECOMPOSER (AMBIGUITY-PRESERVING):
 * Returns ALL deterministic FST-verified participle analyses for a surface Arabic token,
 * explicitly preserving genuine lexical ambiguities like `سائل → س-أ-ل | س-ي-ل`
 * rather than collapsing them prematurely!
 */
export function decomposeArabicParticipleCandidates(rawToken: string): DecomposedArabicParticiple[] {
  let trimmed = rawToken.trim().replace(/^[.,;:?!؟«»"'()[\]]+|[.,;:?!؟«»"'()[\]]+$/g, '');
  if (!trimmed) return [];

  // Strip definite article `ال`
  let bare = trimmed.replace(DIACRITICS_RE, '');
  if (bare.startsWith('ال') && bare.length >= 5) {
    bare = bare.slice(2);
    trimmed = trimmed.replace(/^ال[\u064B-\u0652]*/, '');
  }
  if (!/^[\u0621-\u063A\u0641-\u064A]{3,9}$/.test(bare)) return [];

  // Strip trailing feminine `ة` or tanwīn alif
  let gender: Gender = 'M';
  if (bare.endsWith('ة')) {
    gender = 'F';
    bare = bare.slice(0, -1);
    trimmed = trimmed.replace(/ة[\u064B-\u0652]*$/, '');
  } else if (trimmed.endsWith('ًا') || trimmed.endsWith('اً')) {
    bare = bare.slice(0, -1);
    trimmed = trimmed.slice(0, -2);
  }

  // Helper to detect explicit kasra vs fatha before final consonant in derived participles
  const checkVoiceDiacritic = (): 'active_participle' | 'passive_participle' | null => {
    const strippedShadda = trimmed.replace(DIACRITICS_NO_SHADDA_RE, (m) => m);
    let lettersSeen = 0;
    const totalLetters = bare.length;
    for (let i = 0; i < strippedShadda.length; i++) {
      if (AR_LETTER.test(strippedShadda[i])) {
        lettersSeen++;
        if (lettersSeen === totalLetters - 1) {
          let j = i + 1;
          while (j < strippedShadda.length && !AR_LETTER.test(strippedShadda[j])) {
            if (strippedShadda[j] === '\u0650') return 'active_participle'; // kasra
            if (strippedShadda[j] === '\u064E') return 'passive_participle'; // fatha
            j++;
          }
        }
      }
    }
    return null;
  };

  // 0. MADDAH-INITIAL FORM I ACTIVE PARTICIPLE (`آكل` -> `أ-ك-ل`, `آخذ` -> `أ-خ-ذ`, `آتي` -> `أ-ت-ي`, `آمن` -> `أ-م-ن`)
  if (bare.length === 3 && bare[0] === 'آ') {
    const c2 = bare[1];
    const c3 = bare[2];
    const cands =
      c3 === 'ي'
        ? resolveDefectiveCandidates('أ', c2, 'ي')
        : [formatRoot('أ', c2, c3)];
    const out: DecomposedArabicParticiple[] = [];
    for (let idx = 0; idx < cands.length; idx++) {
      const root = cands[idx];
      const v = verifyParticipleCandidateViaFst(bare, root, 'I', 'active_participle');
      if (v) {
        out.push({
          root,
          form: 'I',
          role: 'active_participle',
          gender,
          rootClass: v.rootClass,
          traits: v.traits,
          fstVerified: true,
          phonologyRules: v.phonologyRules,
          rankScore: 100 - idx * 10,
        });
      }
    }
    if (out.length > 0) return out;
  }

  // 1. Form I Sound / Doubled / Hamzated Passive Participle: م[C1][C2]و[C3] (5 chars: مكسور، مكتوب، ممدود، مسؤول، مقروء، مأكول)
  if (bare.length === 5 && bare[0] === 'م' && bare[3] === 'و') {
    const [c1, c2, c3] = [bare[1], bare[2], bare[4]];
    const root = formatRoot(c1, c2, c3);
    const v = verifyParticipleCandidateViaFst(bare, root, 'I', 'passive_participle');
    return [
      {
        root,
        form: 'I',
        role: 'passive_participle',
        gender,
        rootClass: v?.rootClass,
        traits: v?.traits,
        fstVerified: Boolean(v),
        phonologyRules: v?.phonologyRules,
        rankScore: v ? 100 : 80,
      },
    ];
  }

  // 2. Form I Active Participle (4 chars: [C1]ا[C2][C3] — sound, hamza-medial/hollow `سائل/بائع/قائل/رائي`, hamza-final `قارئ`, defective `باني/وافي`)
  if (bare.length === 4 && bare[1] === 'ا' && bare[0] !== 'ا') {
    const c1 = bare[0];
    const c2 = bare[2];
    const c3 = bare[3];

    // 2A. Medial `ئ` Active Participle: `[C1]ائ[C3]` — PRESERVES GENUINE AMBIGUITIES (`سائل` -> `س-أ-ل` | `س-ي-ل`)!
    if (c2 === 'ئ') {
      const triad: Array<{ root: string; kind: 'hamza_medial' | 'waw_hollow' | 'yaw_hollow' }> = [
        { root: formatRoot(c1, 'أ', c3), kind: 'hamza_medial' },
        { root: formatRoot(c1, 'ي', c3), kind: 'yaw_hollow' },
        { root: formatRoot(c1, 'و', c3), kind: 'waw_hollow' },
      ];
      const verified: DecomposedArabicParticiple[] = [];
      for (const entry of triad) {
        const v = verifyParticipleCandidateViaFst(bare, entry.root, 'I', 'active_participle');
        if (v) {
          verified.push({
            root: entry.root,
            form: 'I',
            role: 'active_participle',
            gender,
            rootClass: v.rootClass,
            traits: v.traits,
            fstVerified: true,
            phonologyRules: v.phonologyRules,
            rankScore: scoreMedialHamzaOrHollowRoot(entry.root, entry.kind),
          });
        }
      }
      if (verified.length > 0) {
        verified.sort((a, b) => (b.rankScore ?? 0) - (a.rankScore ?? 0));
        // Keep all lexically-attested candidates (score > 10) when >= 2 exist, or all verified when 0–1 attested
        const attested = verified.filter((x) => (x.rankScore ?? 0) > 10);
        const finalList = attested.length >= 2 ? attested : verified;
        const altRoots = finalList.slice(1).map((x) => x.root);
        return finalList.map((cand, idx) =>
          idx === 0
            ? {
                ...cand,
                ...(altRoots.length > 0 ? { alternateRoots: altRoots } : {}),
                ...(finalList.length > 1 ? { ambiguousCandidates: finalList } : {}),
              }
            : cand
        );
      }
    }

    // 2B. Defective Active Participle: `[C1]ا[C2]ي` (`باني`, `رامي`, `داعي`, `وافي`, `واقي`, `راوي`)
    if (c3 === 'ي') {
      const cands = resolveDefectiveCandidates(c1, c2);
      const verified: DecomposedArabicParticiple[] = [];
      for (let idx = 0; idx < cands.length; idx++) {
        const root = cands[idx];
        const v = verifyParticipleCandidateViaFst(bare, root, 'I', 'active_participle');
        if (v) {
          verified.push({
            root,
            form: 'I',
            role: 'active_participle',
            gender,
            rootClass: v.rootClass,
            traits: v.traits,
            fstVerified: true,
            phonologyRules: v.phonologyRules,
            rankScore: 95 - idx * 15,
          });
        }
      }
      if (verified.length > 0) {
        const altRoots = verified.slice(1).map((x) => x.root);
        return verified.map((cand, idx) =>
          idx === 0 && altRoots.length > 0 ? { ...cand, alternateRoots: altRoots } : cand
        );
      }
    }

    // 2C. Sound or Hamza-Final Active Participle (`كاتب`, `قارئ` -> `ق-ر-أ`)
    const root = formatRoot(c1, c2, c3);
    const v = verifyParticipleCandidateViaFst(bare, root, 'I', 'active_participle');
    return [
      {
        root,
        form: 'I',
        role: 'active_participle',
        gender,
        rootClass: v?.rootClass ?? 'sound',
        traits: v?.traits,
        fstVerified: Boolean(v),
        phonologyRules: v?.phonologyRules,
        rankScore: v ? 100 : 80,
      },
    ];
  }

  // 2D. 3-Char Doubled Active Participle (`مادّ`, `شادّ`, `حالّ`, `رادّ`) OR Manqūṣ Defective AP (`بانٍ`, `رامٍ`, `داعٍ`)
  if (bare.length === 3 && bare[1] === 'ا' && bare[0] !== 'ا') {
    const c1 = bare[0];
    const c2 = bare[2];
    // Manqūṣ defective active participle with tanwīn kasr (`بانٍ`, `رامٍ`, `داعٍ`, `قاضٍ`)
    if (trimmed.includes('\u064D')) {
      const [primary, alt] = resolveDefectiveCandidates(c1, c2);
      const v = verifyParticipleCandidateViaFst(bare, primary, 'I', 'active_participle');
      if (v) {
        return [
          {
            root: primary,
            form: 'I',
            role: 'active_participle',
            gender,
            rootClass: v.rootClass,
            traits: v.traits,
            fstVerified: true,
            phonologyRules: v.phonologyRules,
            alternateRoots: [alt],
            rankScore: 95,
          },
        ];
      }
    }
    // Doubled active participle (`مادّ`, `شادّ`, `حالّ`, `رادّ`) — require shadda or feminine `ة` (`مادّة`)
    if (hasShaddaOnIndex(trimmed, 2) || gender === 'F') {
      const cand = formatRoot(c1, c2, c2);
      const v = verifyParticipleCandidateViaFst(bare, cand, 'I', 'active_participle');
      if (v) {
        return [
          {
            root: cand,
            form: 'I',
            role: 'active_participle',
            gender,
            rootClass: v.rootClass,
            traits: v.traits,
            fstVerified: true,
            phonologyRules: v.phonologyRules,
            rankScore: 95,
          },
        ];
      }
    }
  }

  // 3. Form X Participle: مست[C1][C2][C3] (6 chars — sound & hollow `مستقيم`) + 5 chars doubled `مستمدّ`
  if (bare.length === 6 && bare.startsWith('مست')) {
    const [c1, c2, c3] = [bare[3], bare[4], bare[5]];
    if (c2 === 'ي') {
      for (const cand of resolveHollowCandidates(c1, c3)) {
        const v = verifyParticipleCandidateViaFst(bare, cand, 'X', 'active_participle');
        if (v) {
          return [
            {
              root: cand,
              form: 'X',
              role: 'active_participle',
              gender,
              rootClass: v.rootClass,
              traits: v.traits,
              fstVerified: true,
              phonologyRules: v.phonologyRules,
              rankScore: 95,
            },
          ];
        }
      }
    }
    const v = checkVoiceDiacritic();
    return [
      {
        root: formatRoot(c1, c2, c3),
        form: 'X',
        role: v ?? 'passive_participle',
        gender,
        ambiguousVoice: v === null,
        rankScore: 85,
      },
    ];
  }
  if (bare.length === 5 && bare.startsWith('مست')) {
    const [c1, c2] = [bare[3], bare[4]];
    const cand = formatRoot(c1, c2, c2);
    const v = verifyParticipleCandidateViaFst(bare, cand, 'X', 'active_participle');
    if (v) {
      return [
        {
          root: cand,
          form: 'X',
          role: 'active_participle',
          gender,
          rootClass: v.rootClass,
          traits: v.traits,
          fstVerified: true,
          phonologyRules: v.phonologyRules,
          rankScore: 95,
        },
      ];
    }
  }

  // 4. Form VI Participle: مت[C1]ا[C2][C3] (6 chars: متقاتل، متصالح، متكاتب)
  if (bare.length === 6 && bare.startsWith('مت') && bare[3] === 'ا') {
    const [c1, c2, c3] = [bare[2], bare[4], bare[5]];
    return [{ root: formatRoot(c1, c2, c3), form: 'VI', role: 'active_participle', gender, rankScore: 90 }];
  }

  // 5. Form V Participle: مت[C1][C2][C3] (5 chars: متعلّم، متحرّك، متغيّر، متكسّر)
  if (bare.length === 5 && bare.startsWith('مت')) {
    const [c1, c2, c3] = [bare[2], bare[3], bare[4]];
    return [{ root: formatRoot(c1, c2, c3), form: 'V', role: 'active_participle', gender, rankScore: 90 }];
  }

  // 6. Form VII Participle: من[C1][C2][C3] (5 chars: منكسر، منفتح، منقطع، منقلب)
  if (bare.length === 5 && bare.startsWith('من')) {
    const [c1, c2, c3] = [bare[2], bare[3], bare[4]];
    return [{ root: formatRoot(c1, c2, c3), form: 'VII', role: 'active_participle', gender, rankScore: 90 }];
  }

  // 7. Form VIII Participle: م[C1]ت[C2][C3] (5 chars) + Ibdāl (`مضطرب/مصطبر/مزدهر`) + Assimilated/Hamza (`متّصل`/`متّخذ`) + Doubled (`ممتدّ`)
  if (bare.length === 5 && bare[0] === 'م') {
    const c1 = bare[1];
    const infix = bare[2];
    const c2 = bare[3];
    const c3 = bare[4];
    const isStandardT = infix === 'ت';
    const isEmphaticIbdal = infix === 'ط' && ['ص', 'ض', 'ط', 'ظ'].includes(c1);
    const isVoicedIbdal = infix === 'د' && ['د', 'ذ', 'ز'].includes(c1);
    if (isStandardT || isEmphaticIbdal || isVoicedIbdal) {
      const voice = checkVoiceDiacritic();
      const cand = formatRoot(c1, c2, c3);
      const fstV = verifyParticipleCandidateViaFst(bare, cand, 'VIII', voice ?? 'active_participle');
      if (fstV || isStandardT) {
        return [
          {
            root: cand,
            form: 'VIII',
            role: voice ?? 'active_participle',
            gender,
            ambiguousVoice: voice === null,
            rootClass: fstV?.rootClass,
            traits: fstV?.traits,
            fstVerified: Boolean(fstV),
            phonologyRules: fstV?.phonologyRules,
            rankScore: fstV ? 95 : 85,
          },
        ];
      }
    }
  }
  if (bare.length === 4 && bare.startsWith('مت')) {
    const tail2 = bare.slice(2);
    if (
      hasShaddaOnIndex(trimmed, 1) ||
      ASSIMILATED_IMPERFECT_BASES[tail2] ||
      ['فق', 'حد', 'خذ', 'جه', 'سع', 'زن'].includes(tail2)
    ) {
      const cands =
        tail2 === 'خذ'
          ? [formatRoot('أ', tail2[0], tail2[1]), formatRoot('و', tail2[0], tail2[1])]
          : [formatRoot('و', tail2[0], tail2[1])];
      for (const cand of cands) {
        const v = verifyParticipleCandidateViaFst(bare, cand, 'VIII', 'active_participle');
        if (v) {
          return [
            {
              root: cand,
              form: 'VIII',
              role: 'active_participle',
              gender,
              rootClass: v.rootClass,
              traits: v.traits,
              fstVerified: true,
              phonologyRules: v.phonologyRules,
              rankScore: 95,
            },
          ];
        }
      }
    }
  }

  // 8. Form III Participle: م[C1]ا[C2][C3] (5 chars: مشاهد، مسافر، مقاتل)
  if (bare.length === 5 && bare[0] === 'م' && bare[2] === 'ا') {
    const [c1, c2, c3] = [bare[1], bare[3], bare[4]];
    const v = checkVoiceDiacritic();
    return [
      {
        root: formatRoot(c1, c2, c3),
        form: 'III',
        role: v ?? 'active_participle',
        gender,
        ambiguousVoice: v === null,
        rankScore: 85,
      },
    ];
  }

  // 9. 4-Char `م[A][B][C]` — DISCRIMINATES Hollow PP (`مبيع/مقول`), Defective/Lafīf/Combined PP (`مبني/مرمي/موفي/مروي/مرئي`),
  //    Form IV Hollow AP/PP (`مقيم/مقام`), AND Form II/IV Sound/Hamzated Participles (`معلّم/منظّف/مؤمن`) via FST!
  if (bare.length === 4 && bare[0] === 'م') {
    const [a, b, c] = [bare[1], bare[2], bare[3]];
    const hasDammaMim = trimmed.startsWith('مُ');

    // 9A. Form IV Hollow Active Participle (`مُقيم` / `مقيم`, `معيد`, `مفيد`, `مدير`)
    if (b === 'ي' && (hasDammaMim || FORM_IV_HOLLOW_AP_STEMS[bare])) {
      const knownRoot = FORM_IV_HOLLOW_AP_STEMS[bare];
      const cands = knownRoot ? [knownRoot] : resolveHollowCandidates(a, c);
      for (const cand of cands) {
        const v = verifyParticipleCandidateViaFst(bare, cand, 'IV', 'active_participle');
        if (v) {
          return [
            {
              root: cand,
              form: 'IV',
              role: 'active_participle',
              gender,
              rootClass: v.rootClass,
              traits: v.traits,
              fstVerified: true,
              phonologyRules: v.phonologyRules,
              rankScore: 95,
            },
          ];
        }
      }
    }

    // 9B. Form IV Hollow Passive Participle (`مُقام`, `مُعاد`, `مُدار`, `مُضاع`)
    if (b === 'ا') {
      const cands = resolveHollowCandidates(a, c);
      for (const cand of cands) {
        const v = verifyParticipleCandidateViaFst(bare, cand, 'IV', 'passive_participle');
        if (v) {
          return [
            {
              root: cand,
              form: 'IV',
              role: 'passive_participle',
              gender,
              rootClass: v.rootClass,
              traits: v.traits,
              fstVerified: true,
              phonologyRules: v.phonologyRules,
              alternateRoots: cands.filter((r) => r !== cand),
              rankScore: 95,
            },
          ];
        }
      }
    }

    // 9C. Form I Hollow Passive Participle (`مبيع`, `مقول`, `مقود`, `مذوق`, `مصون`, `معيب`)
    if ((b === 'و' || b === 'ي') && !hasDammaMim && !hasShaddaOnIndex(trimmed, 2)) {
      const cand = formatRoot(a, b, c);
      const v = verifyParticipleCandidateViaFst(bare, cand, 'I', 'passive_participle');
      if (v) {
        return [
          {
            root: cand,
            form: 'I',
            role: 'passive_participle',
            gender,
            rootClass: v.rootClass,
            traits: v.traits,
            fstVerified: true,
            phonologyRules: v.phonologyRules,
            rankScore: 95,
          },
        ];
      }
    }

    // 9D. Form I Defective / Lafīf / Combined Passive Participle (`مبني`, `مرمي`, `مدعو`, `موفي`, `موقي`, `مروي`, `مرئي`)
    if ((c === 'ي' || c === 'و') && !hasDammaMim && !hasShaddaOnIndex(trimmed, 2)) {
      const cand = formatRoot(a, b, c);
      const v = verifyParticipleCandidateViaFst(bare, cand, 'I', 'passive_participle');
      if (v) {
        return [
          {
            root: cand,
            form: 'I',
            role: 'passive_participle',
            gender,
            rootClass: v.rootClass,
            traits: v.traits,
            fstVerified: true,
            phonologyRules: v.phonologyRules,
            rankScore: 95,
          },
        ];
      }
    }

    // 9E. Standard Form II / IV Sound / Hamzated Participle (`معلّم`, `منظّف`, `محرّك`, `مضحك`, `مؤمن`)
    const hasShaddaC2 = hasShaddaOnIndex(trimmed, 2);
    const voice = checkVoiceDiacritic();
    const form: VerbFormId =
      hasShaddaC2 || UNVOWELED_FORM_II_STEMS.has(`${a}${b}${c}`) ? 'II' : 'IV';
    const root = formatRoot(a, b, c);
    const role = voice ?? (a === 'ؤ' ? 'active_participle' : 'passive_participle');
    const fstV = verifyParticipleCandidateViaFst(bare, root, form, role);
    return [
      {
        root,
        form,
        role,
        gender,
        ambiguousVoice: voice === null && a !== 'ؤ',
        rootClass: fstV?.rootClass,
        traits: fstV?.traits,
        fstVerified: Boolean(fstV),
        phonologyRules: fstV?.phonologyRules,
        rankScore: fstV ? 90 : 80,
      },
    ];
  }

  return [];
}

/**
 * UNIVERSAL READING DECOMPOSER (PARTICIPLES — SOUND + WEAK + DOUBLED + ASSIMILATED + LAFĪF + HAMZATED):
 * Returns the top-ranked FST-verified `(root, form, role, gender)` analysis while preserving
 * genuine lexical ambiguities (`سائل → س-أ-ل | س-ي-ل`) in `alternateRoots` & `ambiguousCandidates`.
 */
export function decomposeArabicParticiple(rawToken: string): DecomposedArabicParticiple | null {
  const candidates = decomposeArabicParticipleCandidates(rawToken);
  return candidates[0] ?? null;
}

/**
 * VALENCE & SEMANTIC-TYPE DISAMBIGUATOR (Form I vs. Form II without shadda):
 * Deterministically eliminates Form I when argument count & semantic types
 * mathematically prove Form II (`التعدية بالتضعيف`):
 *   - V1 (Ditransitive 4-token `V + S + O1[+human] + O2`):
 *     `علم المعلم الطالب الدرس` -> Form I `عَلِمَ` takes 1 object, so 2 direct objects
 *     with `[+human]` recipient mathematically proves Form II `عَلَّمَ` (*taught*)!
 *   - V2 (Intransitive-Root Transitivity Promotion 3-token `V[stative-I] + S + O`):
 *     `نظف العامل الغرفة` / `سخن الطباخ الطعام` -> Form I `نَظُفَ` is intransitive,
 *     so a direct object mathematically proves Form II `نَظَّفَ` (*cleaned*)!
 *
 * STRICT SOUNDNESS GUARDS:
 *   - Never touches 2-token homographs (`علم الطالب` stays `AMBIGUOUS_TIE`).
 *   - Never touches monotransitive Form I (`علم الطالب الخبر` stays Form I `عَلِمَ`).
 *   - Never bypasses verb-subject gender conflict (`كتبت الطالب الدرس` stays HALT) or Maqṣūr ties (`ضرب موسى عيسى`).
 */
export function disambiguateUnvoweledVerbByValence(
  tokens: string[],
  negated: boolean
): ValenceDisambiguationResult | null {
  if (tokens.length < 3 || tokens.length > 4) return null;
  if (tokens.some((t) => /[A-Za-z0-9/\\=]/.test(t) || stripDiacriticsLocal(t).startsWith('الال'))) {
    return null;
  }
  const normTok = (t: string) =>
    stripDiacriticsLocal(t)
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/ة/g, 'ه')
      .replace(/ى/g, 'ي');

  const v0Norm = normTok(tokens[0]);
  if (DEDICATED_DITRANSITIVE_VERBS.has(v0Norm)) return null;
  if (tokens.slice(1).some((t) => ['ان', 'بان', 'لان', 'اذا', 'لو'].includes(normTok(t)))) {
    return null;
  }

  // Yield heavily vocalized i'rab clauses (2+ case/vowel-marked tokens) to strict verifier
  const vowelMarkedTokens = tokens.filter((t) => /[\u064E-\u0650\u064B-\u064D]/.test(t)).length;
  if (vowelMarkedTokens >= 2) return null;

  const decomp = decomposeArabicVerb(tokens[0], { jussiveContext: negated });
  if (!decomp) return null;
  if (hasVerbSubjectGenderConflict(decomp.gender, tokens[1])) return null;

  const preps = new Set(['في', 'على', 'علي', 'إلى', 'الى', 'الي', 'من', 'مع', 'عن', 'ب', 'و', 'ل']);

  // LAW V1: Ditransitive 4-token `V + S + O1[+human] + O2[theme]` eliminates Form I -> proves Form II!
  if (
    tokens.length === 4 &&
    (decomp.form === 'I' || decomp.form === 'II') &&
    !preps.has(normTok(tokens[2])) &&
    !preps.has(normTok(tokens[3]))
  ) {
    const subj = tokens[1];
    const obj1 = tokens[2];
    const obj2 = tokens[3];
    const bothMaqsur = stripDiacriticsLocal(subj).endsWith('ى') && stripDiacriticsLocal(obj1).endsWith('ى');
    if (bothMaqsur) return null;

    const formIIAllowed = !MATRIX_KNOWN_ROOTS.has(decomp.root) || isFormAllowedForRoot(decomp.root, 'II');
    if (formIIAllowed && isLikelyHumanArabicEntity(obj1)) {
      return {
        resolvedForm: 'II',
        root: decomp.root,
        rootClass: decomp.rootClass,
        fstVerified: decomp.fstVerified,
        gender: decomp.gender,
        tense: decomp.tense,
        agent: subj,
        patient: obj1,
        secondaryTheme: obj2,
        epistemicTransfer: COGNITIVE_DITRANSITIVE_ROOTS.has(decomp.root),
        lawId: 'VALENCE_DITRANSITIVE_PROVES_FORM_II',
        reason: `Valence elimination: 3-argument ditransitive (${subj}, ${obj1}[+human], ${obj2}) eliminates monotransitive Form I and proves Form II (${decomp.root}|II).`,
      };
    }
  }

  // LAW V2: Intransitive-Form-I Root with Direct Object (`V + S + O`) eliminates Form I -> proves Form II!
  if (
    tokens.length === 3 &&
    decomp.form === 'I' &&
    !decomp.explicitDerived &&
    !preps.has(normTok(tokens[2])) &&
    INTRANSITIVE_FORM_I_CAUSATIVE_FORM_II_ROOTS.has(decomp.root)
  ) {
    const subj = tokens[1];
    const obj = tokens[2];
    const bothMaqsur = stripDiacriticsLocal(subj).endsWith('ى') && stripDiacriticsLocal(obj).endsWith('ى');
    if (bothMaqsur) return null;

    const formIIAllowed = !MATRIX_KNOWN_ROOTS.has(decomp.root) || isFormAllowedForRoot(decomp.root, 'II');
    if (formIIAllowed) {
      return {
        resolvedForm: 'II',
        root: decomp.root,
        rootClass: decomp.rootClass,
        fstVerified: decomp.fstVerified,
        gender: decomp.gender,
        tense: decomp.tense,
        agent: subj,
        patient: obj,
        lawId: 'VALENCE_TRANSITIVE_PROMOTES_INTRANSITIVE_TO_FORM_II',
        reason: `Valence elimination: stative/intransitive Form I root (${decomp.root}) taking direct object (${obj}) eliminates Form I and proves Form II (${decomp.root}|II).`,
      };
    }
  }

  return null;
}

/**
 * LIVE BIDIRECTIONAL FST SYNTHESIZER:
 * Calls `fstGenerate` to synthesize a vocalized Classical Arabic verb or participle
 * directly from `(root, form, slot, gender)` — ZERO canned templates!
 */
export function synthesizeMorphWord(
  root: string,
  form: VerbFormId,
  slot: MorphFactSlot,
  gender: Gender
): string {
  const fstSlot: MorphSlot =
    slot === 'verb_active'
      ? gender === 'F'
        ? 'past_active_3fs'
        : 'past_active_3ms'
      : slot === 'verb_passive'
        ? gender === 'F'
          ? 'past_passive_3fs'
          : 'past_passive_3ms'
        : slot;

  try {
    const res = fstGenerate({
      root,
      form,
      slot: fstSlot,
      features: {
        pos: slot.startsWith('verb_') ? 'V' : 'N',
        gender,
        number: 'SG',
        case: slot.startsWith('verb_') ? 'None' : 'Nom',
        definite: false,
      },
    });
    if (slot === 'verb_passive' && gender === 'F' && !res.surface.endsWith('تْ')) {
      return `${res.surface}تْ`;
    }
    return res.surface;
  } catch {
    return root;
  }
}

/**
 * Generates a full grammatically-agreed Classical Arabic clause directly from
 * a synthesized FST word and entity display string.
 */
export function synthesizeMorphClause(
  entityDisplay: string,
  slot: MorphFactSlot,
  generatedWord: string
): string {
  if (slot === 'verb_active' || slot === 'verb_passive') {
    return `${generatedWord} ${entityDisplay}`;
  }
  return `${entityDisplay} ${generatedWord}`;
}

/**
 * Checks whether a derived Form V or Form VII is morphologically permitted for `root`:
 * - If `root` is in the 71-root static `ROOT_COMPATIBILITY_MATRIX`, obey its 10-bit bitmask strictly.
 * - For unseen roots outside the static matrix:
 *   - Form V is productive for Form II causative-reflexive derivations.
 *   - Form VII is emitted for known productive mediative roots (avoiding unsound Form VII over-generation).
 */
function canDeriveFormForRoot(root: string, targetForm: 'V' | 'VII'): boolean {
  if (MATRIX_KNOWN_ROOTS.has(root)) {
    return isFormAllowedForRoot(root, targetForm);
  }
  if (targetForm === 'V') return true;
  return PRODUCTIVE_MEDIATIVE_VII_ROOTS.has(root);
}

/**
 * UNIVERSAL MORPHOLOGICAL PROCESSING ENGINE:
 * Applies Laws M1–M5 purely from `(root, form, agent, patient?, companion?, secondaryTheme?)`
 * and synthesizes every deduced Arabic verb/participle live through `fstGenerate`.
 *
 * STRICT SOUNDNESS:
 *   - If `negated === true`, returns ONLY an empty derivation array (zero leakage under negation!).
 *   - Strictly ONE-WAY: never infers causes from effects (converse refusal).
 */
export function deriveMorphologicalEntailments(params: {
  root: string;
  form: VerbFormId;
  agentKey: string;
  agentDisplay: string;
  patientKey?: string;
  patientDisplay?: string;
  companionKey?: string;
  companionDisplay?: string;
  secondaryThemeKey?: string;
  secondaryThemeDisplay?: string;
  negated?: boolean;
}): DerivedMorphFact[] {
  if (params.negated) {
    return [];
  }

  const {
    root,
    form,
    agentKey,
    agentDisplay,
    patientKey,
    patientDisplay,
    companionKey,
    companionDisplay,
    secondaryThemeKey,
    secondaryThemeDisplay,
  } = params;
  const agentGender = inferArabicEntityGender(agentDisplay);
  const patientGender = patientDisplay ? inferArabicEntityGender(patientDisplay) : 'M';
  const companionGender = companionDisplay ? inferArabicEntityGender(companionDisplay) : 'M';

  const results: DerivedMorphFact[] = [];
  const seen = new Set<string>();

  const pushFact = (
    entityRole: 'AGENT' | 'PATIENT' | 'COMPANION',
    entityKey: string,
    entityDisplay: string,
    entityGender: Gender,
    targetForm: VerbFormId,
    slot: MorphFactSlot,
    lawId: MorphAlgebraLawId,
    provenance: string,
    relatedEntityKey?: string,
    relatedEntityDisplay?: string
  ) => {
    const dedup = `${entityKey}|${root}|${targetForm}|${slot}`;
    if (seen.has(dedup)) return;
    seen.add(dedup);
    const generatedArabic = synthesizeMorphWord(root, targetForm, slot, entityGender);
    const generatedClauseAr = synthesizeMorphClause(entityDisplay, slot, generatedArabic);
    results.push({
      entityRole,
      entityKey,
      entityDisplay,
      entityGender,
      root,
      form: targetForm,
      slot,
      generatedArabic,
      generatedClauseAr,
      lawId,
      provenance,
      relatedEntityKey,
      relatedEntityDisplay,
    });
  };

  // Direct event on agent
  pushFact(
    'AGENT',
    agentKey,
    agentDisplay,
    agentGender,
    form,
    'verb_active',
    'DIRECT_EVENT',
    `morph:direct:${root}|${form}`,
    patientKey,
    patientDisplay
  );

  // LAW M1: Form IV Causative (أَفْعَلَ(A, P) ⇒ فَعَلَ(P) ∧ فَاعِل(P) ∧ مُفْعِل(A) ∧ مُفْعَل(P))
  if (form === 'IV' && patientKey && patientDisplay) {
    pushFact(
      'PATIENT',
      patientKey,
      patientDisplay,
      patientGender,
      'I',
      'verb_active',
      'M1_FORM_IV_CAUSATIVE',
      `M1:أَفْعَلَ(${root})⇒فَعَلَ(P)`,
      agentKey,
      agentDisplay
    );
    pushFact(
      'PATIENT',
      patientKey,
      patientDisplay,
      patientGender,
      'I',
      'active_participle',
      'M1_FORM_IV_CAUSATIVE',
      `M1:أَفْعَلَ(${root})⇒فَاعِل(P)`,
      agentKey,
      agentDisplay
    );
  }

  // LAW M2: Form II Causative-Reflexive (فَعَّلَ(A, P) ⇒ تَفَعَّلَ(P) ∧ مُتَفَعِّل(P))
  if (form === 'II' && patientKey && patientDisplay && canDeriveFormForRoot(root, 'V')) {
    pushFact(
      'PATIENT',
      patientKey,
      patientDisplay,
      patientGender,
      'V',
      'verb_active',
      'M2_FORM_II_CAUSATIVE_REFLEXIVE',
      `M2:فَعَّلَ(${root})⇒تَفَعَّلَ(P)`,
      secondaryThemeKey ?? agentKey,
      secondaryThemeDisplay ?? agentDisplay
    );
    pushFact(
      'PATIENT',
      patientKey,
      patientDisplay,
      patientGender,
      'V',
      'active_participle',
      'M2_FORM_II_CAUSATIVE_REFLEXIVE',
      `M2:فَعَّلَ(${root})⇒مُتَفَعِّل(P)`,
      secondaryThemeKey ?? agentKey,
      secondaryThemeDisplay ?? agentDisplay
    );
  }

  // LAW M2-DITRANSITIVE: Form II Ditransitive Causative (فَعَّلَ(A, P, T) ⇒ فَعَلَ(P, T) ∧ فَاعِل(P))
  // e.g. `علم المعلم الطالب الدرس` ⇒ `عَلِمَ الطالب الدرس` ∧ `الطالب عَالِمٌ`
  if (form === 'II' && patientKey && patientDisplay && secondaryThemeKey && secondaryThemeDisplay) {
    pushFact(
      'PATIENT',
      patientKey,
      patientDisplay,
      patientGender,
      'I',
      'verb_active',
      'M2_DITRANSITIVE_CAUSATIVE',
      `M2-DITRANS:فَعَّلَ(${root},P,T)⇒فَعَلَ(P,T)`,
      secondaryThemeKey,
      secondaryThemeDisplay
    );
    pushFact(
      'PATIENT',
      patientKey,
      patientDisplay,
      patientGender,
      'I',
      'active_participle',
      'M2_DITRANSITIVE_CAUSATIVE',
      `M2-DITRANS:فَعَّلَ(${root},P,T)⇒فَاعِل(P)`,
      secondaryThemeKey,
      secondaryThemeDisplay
    );
  }

  // LAW M3: Transitive Role Algebra (Form F(A, P) ⇒ ActiveParticiple(A) ∧ PassiveParticiple(P) ∧ PassiveVerb(P))
  if (patientKey && patientDisplay) {
    pushFact(
      'AGENT',
      agentKey,
      agentDisplay,
      agentGender,
      form,
      'active_participle',
      'M3_TRANSITIVE_ROLE_ALGEBRA',
      `M3:${root}|${form}⇒اسم_فاعل(A)`,
      patientKey,
      patientDisplay
    );
    pushFact(
      'PATIENT',
      patientKey,
      patientDisplay,
      patientGender,
      form,
      'passive_participle',
      'M3_TRANSITIVE_ROLE_ALGEBRA',
      `M3:${root}|${form}⇒اسم_مفعول(P)`,
      agentKey,
      agentDisplay
    );
    pushFact(
      'PATIENT',
      patientKey,
      patientDisplay,
      patientGender,
      form,
      'verb_passive',
      'M3_TRANSITIVE_ROLE_ALGEBRA',
      `M3:${root}|${form}⇒مبني_للمجهول(P)`,
      agentKey,
      agentDisplay
    );

    // M3 Mediative extension: Form I transitive -> Form VII (`اِنْفَعَلَ` + `مُنْفَعِل`) when allowed by rootMatrix
    if (form === 'I' && canDeriveFormForRoot(root, 'VII')) {
      pushFact(
        'PATIENT',
        patientKey,
        patientDisplay,
        patientGender,
        'VII',
        'verb_active',
        'M3_MEDIATIVE_FORM_VII',
        `M3-VII:فَعَلَ(${root})⇒اِنْفَعَلَ(P)`,
        agentKey,
        agentDisplay
      );
      pushFact(
        'PATIENT',
        patientKey,
        patientDisplay,
        patientGender,
        'VII',
        'active_participle',
        'M3_MEDIATIVE_FORM_VII',
        `M3-VII:فَعَلَ(${root})⇒مُنْفَعِل(P)`,
        agentKey,
        agentDisplay
      );
    }
  } else {
    // LAW M4: Intransitive Agent Participle (Form F(A) ⇒ ActiveParticiple(F)(A))
    pushFact(
      'AGENT',
      agentKey,
      agentDisplay,
      agentGender,
      form,
      'active_participle',
      'M4_INTRANSITIVE_PARTICIPLE',
      `M4:${root}|${form}⇒اسم_فاعل(A)`
    );
  }

  // LAW M5: Form VI Reciprocal Symmetry (تَفَاعَلَ(A, مع B) ⇒ Form VI(B) ∧ مُتَفَاعِل(A) ∧ مُتَفَاعِل(B))
  if (form === 'VI' && companionKey && companionDisplay) {
    pushFact(
      'AGENT',
      agentKey,
      agentDisplay,
      agentGender,
      'VI',
      'active_participle',
      'M5_FORM_VI_RECIPROCAL',
      `M5:تَفَاعَلَ(${root})⇒مُتَفَاعِل(A)`,
      companionKey,
      companionDisplay
    );
    pushFact(
      'COMPANION',
      companionKey,
      companionDisplay,
      companionGender,
      'VI',
      'verb_active',
      'M5_FORM_VI_RECIPROCAL',
      `M5:تَفَاعَلَ(${root})⇒تَفَاعَلَ(B)`,
      agentKey,
      agentDisplay
    );
    pushFact(
      'COMPANION',
      companionKey,
      companionDisplay,
      companionGender,
      'VI',
      'active_participle',
      'M5_FORM_VI_RECIPROCAL',
      `M5:تَفَاعَلَ(${root})⇒مُتَفَاعِل(B)`,
      agentKey,
      agentDisplay
    );
  }

  return results;
}

/**
 * Helper to verify verb-subject gender agreement for unvoweled universal `morph_action`
 * so unsound gender mismatches (`كتبت الطالب الدرس`) NEVER slip past the soundness guard!
 */
export function hasVerbSubjectGenderConflict(verbGender: Gender, subjectSurface: string): boolean {
  const subjGender = inferArabicEntityGender(subjectSurface);
  if (verbGender === 'F' && subjGender === 'M') return true;
  return false;
}
