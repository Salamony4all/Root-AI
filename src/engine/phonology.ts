export type RootClass = 'sound' | 'hollow' | 'defective' | 'assimilated' | 'doubled';

export type VerbFormId = 'I' | 'II' | 'III' | 'IV' | 'V' | 'VI' | 'VII' | 'VIII' | 'IX' | 'X';

export type MorphSlot =
  | 'past_active_3ms'
  | 'past_active_3fs'
  | 'past_active_3md'
  | 'past_active_3mp'
  | 'past_active_1sg'
  | 'past_active_2ms'
  | 'past_active_2fs'
  | 'past_active_1pl'
  | 'past_active_3fp'
  | 'past_passive_3ms'
  | 'past_passive_3fs'
  | 'present_active_3ms'
  | 'present_active_3fs'
  | 'present_active_jussive_3ms'
  | 'present_active_jussive_3fs'
  | 'present_active_subjunctive_3ms'
  | 'present_active_subjunctive_3fs'
  | 'present_active_3md'
  | 'present_active_3mp'
  | 'present_passive_3ms'
  | 'present_passive_3fs'
  | 'imperative_2ms'
  | 'imperative_2fs'
  | 'active_participle'
  | 'passive_participle'
  | 'masdar'
  | 'noun_template'
  | 'broken_plural';

/**
 * Orthogonal phonological trait vector for ANY triliteral Classical Arabic root.
 * Eliminates scalar-class collisions on double-weak (`اللفيف المفروق والمقرون`)
 * and combined hamzated+weak roots (`أ-ت-ي`, `ج-ي-أ`, `ر-أ-ي`) by decomposing
 * weak-radical and hamza traits independently across ordered rewrite stages.
 */
export interface RootPhonologyTraits {
  primaryClass: RootClass;
  isAssimilatedWaw: boolean;
  isHollow: boolean;
  isDefective: boolean;
  isDoubled: boolean;
  /** C1 === 'و' && C3 weak (لفيف مفروق: و-ف-ي، و-ق-ي، و-ع-ي، و-ل-ي) */
  isLafifMafruq: boolean;
  /** C2 weak && C3 weak && C2 !== C3 (لفيف مقرون: ر-و-ي، ط-و-ي، ش-و-ي) */
  isLafifMaqrun: boolean;
  hamzaInitial: boolean;
  hamzaMedial: boolean;
  hamzaFinal: boolean;
  isHamzated: boolean;
  /** Combined hamzated + weak root (e.g., أ-ت-ي، ج-ي-أ، ر-أ-ي) */
  isCombinedHamzaWeak: boolean;
}

export interface PhonologyRuleTrace {
  ruleId: string;
  ruleName: string;
  arabicTerm: string;
  before: string;
  after: string;
  explanation: string;
}

export interface PhonologyRewriteResult {
  underlying: string;
  surface: string;
  rootClass: RootClass;
  traits?: RootPhonologyTraits;
  rulesApplied: PhonologyRuleTrace[];
}

export interface PhonologyContext {
  form: VerbFormId;
  slot: MorphSlot;
}

const WEAK_LETTERS = new Set(['و', 'ي', 'ى']);
const HAMZA_LETTERS = new Set(['أ', 'إ', 'ؤ', 'ئ', 'ء', 'آ']);
const FORM8_EMPHATICS = new Set(['ص', 'ض', 'ط', 'ظ']);
const FORM8_VOICED_DENTALS = new Set(['د', 'ذ', 'ز']);

/** Classical Arabic hamza-initial verbs whose Form I imperative elides C1 hamza (`أ-ك-ل → كُلْ`, `أ-خ-ذ → خُذْ`, `أ-م-ر → مُرْ`) */
const HAMZA_IMPERATIVE_ELISION_ROOTS = new Set(['أ-ك-ل', 'أ-خ-ذ', 'أ-م-ر']);

/**
 * Classifies any triliteral Arabic root (C1, C2, C3) into its backward-compatible
 * primary morphological-phonological root class.
 */
export function classifyRoot(radicals: [string, string, string]): RootClass {
  const [c1, c2, c3] = radicals;
  if (c2 === c3) return 'doubled';
  if (WEAK_LETTERS.has(c3)) return 'defective';
  if (c2 === 'و' || c2 === 'ي') return 'hollow';
  if (c1 === 'و') return 'assimilated';
  return 'sound';
}

/**
 * Computes the complete orthogonal phonological trait vector for any triliteral root,
 * enabling clean composition of double-weak (`لفيف`) and hamzated+weak (`مهموز + معتل`) rules.
 */
export function analyzeRootTraits(radicals: [string, string, string]): RootPhonologyTraits {
  const [c1, c2, c3] = radicals;
  const isDoubled = c2 === c3;
  const isDefective = WEAK_LETTERS.has(c3) && !isDoubled;
  const isHollow = (c2 === 'و' || c2 === 'ي') && !isDoubled;
  const isAssimilatedWaw = c1 === 'و';
  const isLafifMafruq = isAssimilatedWaw && isDefective;
  const isLafifMaqrun = isHollow && isDefective;
  const hamzaInitial = HAMZA_LETTERS.has(c1);
  const hamzaMedial = HAMZA_LETTERS.has(c2);
  const hamzaFinal = HAMZA_LETTERS.has(c3);
  const isHamzated = hamzaInitial || hamzaMedial || hamzaFinal;
  const isCombinedHamzaWeak = isHamzated && (isAssimilatedWaw || isHollow || isDefective);

  return {
    primaryClass: classifyRoot(radicals),
    isAssimilatedWaw,
    isHollow,
    isDefective,
    isDoubled,
    isLafifMafruq,
    isLafifMaqrun,
    hamzaInitial,
    hamzaMedial,
    hamzaFinal,
    isHamzated,
    isCombinedHamzaWeak,
  };
}

export function rootClassArabicLabel(rootClass: RootClass): string {
  switch (rootClass) {
    case 'sound':
      return 'سالم (Sound)';
    case 'hollow':
      return 'أجوف (Hollow)';
    case 'defective':
      return 'ناقص (Defective)';
    case 'assimilated':
      return 'مثال (Assimilated)';
    case 'doubled':
      return 'مضعّف (Doubled)';
  }
}

function isConsonantPastSuffixSlot(slot: MorphSlot): boolean {
  return (
    slot === 'past_active_1sg' ||
    slot === 'past_active_2ms' ||
    slot === 'past_active_2fs' ||
    slot === 'past_active_1pl' ||
    slot === 'past_active_3fp'
  );
}

function pastPersonSuffix(slot: MorphSlot): string {
  switch (slot) {
    case 'past_active_1sg':
      return 'ت\u064F';
    case 'past_active_2ms':
      return 'ت\u064E';
    case 'past_active_2fs':
      return 'ت\u0650';
    case 'past_active_1pl':
      return 'ن\u064Eا';
    case 'past_active_3fp':
      return 'ن\u064E';
    default:
      return '';
  }
}

/**
 * Deterministic Classical Arabic Hamza Orthography & Maddah Seat-Shift Pass (`قواعد كتابة الهمزة`).
 * Runs STRICTLY AFTER weak-radical `iʿlāl`/`ibdāl`/`idghām` stages so combined
 * hamzated+weak roots (`أ-ت-ي`, `ج-ي-أ`, `ر-أ-ي`) compose with zero rewrite-order collisions.
 */
function applyHamzaOrthographyRules(
  surface: string,
  record: (
    ruleId: string,
    ruleName: string,
    arabicTerm: string,
    next: string,
    explanation: string
  ) => void
): string {
  let out = surface;

  // H1. Maddah contraction & initial double-hamza (`أَ+ا → آ`, `أَ+أْ → آ`, `إِ+أْ → إِي`, `أُ+أْ → أُو`)
  {
    const next = out
      .replace(/أ\u064Eا/g, 'آ')
      .replace(/أ\u064Eأ\u0652/g, 'آ')
      .replace(/إ\u0650أ\u0652/g, 'إ\u0650ي')
      .replace(/أ\u064Fأ\u0652/g, 'أ\u064Fو');
    if (next !== out) {
      record(
        'HAMZA_MADDAH_CONTRACTION',
        'Hamza Maddah / Initial Double-Hamza Contraction',
        'قلب الهمزتين أو الهمزة والألف مدّةً (أَا/أَأْ → آ)',
        next,
        'Initial hamza followed by alif or quiescent hamza contracts into maddah (آ) or long vowel.'
      );
      out = next;
    }
  }

  // H2. Final-position hamza seat shift (before optional trailing short vowel or feminine suffix `تْ`)
  //     - After long vowel `ا` / `و` / `ي` or sukūn -> hamza on the line (`ء`): جَاأَ → جَاءَ، يَجِيأُ → يَجِيءُ، مَقْرُوأ → مَقْرُوء
  //     - After kasra (`ِأ`) -> hamza on yāʾ (`ئ`): قَارِأ → قَارِئ، يَجِأْ → يَجِئْ، قُرِأَ → قُرِئَ
  //     - After damma (`ُأ`) -> hamza on wāw (`ؤ`): يَجْرُأُ → يَجْرُؤُ
  {
    let next = out;
    // After long vowel ا/و/ي or sukūn at word end (or before final vowel / feminine `تْ`)
    next = next.replace(/([اوي\u0652])أ([\u064B-\u0650\u0652]?(?:ت\u0652)?)$/u, '$1ء$2');
    // After kasra at word end (or before final vowel / feminine `تْ`)
    next = next.replace(/\u0650أ([\u064B-\u0650\u0652]?(?:ت\u0652)?)$/u, '\u0650ئ$1');
    // After damma at word end (or before final vowel)
    next = next.replace(/\u064Fأ([\u064B-\u0650\u0652]?)$/u, '\u064Fؤ$1');
    if (next !== out) {
      record(
        'HAMZA_FINAL_SEAT_SHIFT',
        'Final Hamza Seat Orthography (ء / ئ / ؤ)',
        'رسم الهمزة المتطرفة حسب حركة ما قبلها',
        next,
        'Final hamza takes seat ء after long vowel/sukūn, ئ after kasra, and ؤ after ḍamma.'
      );
      out = next;
    }
  }

  // H3. Medial-position hamza seat shift (`قوة الحركات`: kasra > ḍamma > fatḥa > sukūn)
  {
    let next = out;
    // After long alif + kasra -> ئ (سَاأِل → سَائِل, رَاأِي → رَائِي)
    next = next.replace(/اأ\u0650/g, 'ائ\u0650');
    // After long alif + fatḥa -> ء (تَسَاأَلَ → تَسَاءَلَ)
    next = next.replace(/اأ\u064E/g, 'اء\u064E');
    // After long alif + ḍamma -> ؤ (تَسَاأُل → تَسَاؤُل)
    next = next.replace(/اأ\u064F/g, 'اؤ\u064F');
    // After long yāʾ (medial only, must be followed by an Arabic letter) -> ئ (جِيأِي → جِيئِي)
    next = next.replace(/يأ([\u064E-\u0650\u0652])(?=[\u0621-\u064A])/g, 'يئ$1');
    // Medial hamza carrying kasra or preceded by kasra (strictly medial!) -> ئ (سُأِلَ → سُئِلَ, مَرْأِيّ → مَرْئِيّ, جِأْتُ → جِئْتُ)
    next = next.replace(/(?<=.)أ\u0650(?=[\u0621-\u064A])/g, 'ئ\u0650');
    next = next.replace(/\u0650أ([\u064E-\u0652])(?=[\u0621-\u064A])/g, '\u0650ئ$1');
    // Medial hamza carrying ḍamma or preceded by ḍamma (strictly medial, never word-final like يَقْرَأُ / يَقْرَأْ!) -> ؤ (مَسْأُول → مَسْؤُول, يُأْمِنُ → يُؤْمِنُ)
    next = next.replace(/(?<=.)أ\u064F(?=[\u0621-\u064A])/g, 'ؤ\u064F');
    next = next.replace(/\u064Fأ([\u064E\u064F\u0652])(?=[\u0621-\u064A])/g, '\u064Fؤ$1');
    if (next !== out) {
      record(
        'HAMZA_MEDIAL_SEAT_SHIFT',
        'Medial Hamza Seat Orthography (قوة الحركات)',
        'رسم الهمزة المتوسطة حسب قوة الحركات',
        next,
        'Medial hamza shifts to ئ under kasra dominance, ؤ under ḍamma dominance, or ء after long alif.'
      );
      out = next;
    }
  }

  return out;
}

/**
 * Deterministic Classical Arabic phonological rewrite engine (إعلال / إبدال / إدغام / فكّ الإدغام / همز).
 * Uses orthogonal root traits (`analyzeRootTraits`) in a collision-free 7-stage pipeline:
 *   1. Form VIII Ibdāl
 *   2. Hollow (excluding Maqrūn defective)
 *   3. Defective + Combined Lafīf Mafrūq (`و-ف-ي`, `و-ق-ي`) + `ر-أ-ي` elision
 *   4. Assimilated Wāw (non-defective)
 *   5. Doubled Idghām & Fakk al-Idghām (`مَدَّ` vs `مَدَدْتُ / يَمْدُدْ`)
 *   6. Sound 1st/2nd-person past & Imperative (`كُلْ / خُذْ / فِ / قِ / اُمْدُدْ`)
 *   7. Universal Hamza Orthography & Maddah Pass (`آكِل / سَائِل / مَسْؤُول / قَارِئ / جَاءَ / آتِي`)
 */
export function applyPhonologicalRewrites(
  underlying: string,
  radicals: [string, string, string],
  context: PhonologyContext
): PhonologyRewriteResult {
  const [c1, c2, c3] = radicals;
  const rootStr = `${c1}-${c2}-${c3}`;
  const traits = analyzeRootTraits(radicals);
  const rootClass = traits.primaryClass;
  const rulesApplied: PhonologyRuleTrace[] = [];
  let current = underlying;

  const record = (
    ruleId: string,
    ruleName: string,
    arabicTerm: string,
    next: string,
    explanation: string
  ) => {
    if (next !== current) {
      rulesApplied.push({
        ruleId,
        ruleName,
        arabicTerm,
        before: current,
        after: next,
        explanation,
      });
      current = next;
    }
  };

  // =========================================================================
  // STAGE 1. FORM VIII IBDAL (إبدال تاء الافتعال) — runs before weak stages!
  // =========================================================================
  if (context.form === 'VIII') {
    if (c1 === 'و') {
      // Assimilated & Lafīf Mafrūq C1=و in Form VIII: اِوْتَC2َC3َ -> اِتَّC2َC3َ (e.g., اِتَّصَلَ، اِتَّقَى)
      const replaced = current
        .replace('وْتَ', 'تَّ')
        .replace('وْتِ', 'تِّ')
        .replace('وْتُ', 'تُّ');
      record(
        'IBDAL_FORM8_WAW',
        'Assimilated Form VIII Wāw→Tāʾ Idghām',
        'إبدال الواو تاءً وإدغامها',
        replaced,
        `Initial weak radical و before Form VIII infix ت assimilates into geminated تّ.`
      );
    } else if (rootStr === 'أ-خ-ذ') {
      // Classical Form VIII hamza assimilation: اِأْتَخَذَ -> اِتَّخَذَ
      const replaced = current
        .replace('أْتَ', 'تَّ')
        .replace('أْتِ', 'تِّ')
        .replace('أْتُ', 'تُّ');
      record(
        'IBDAL_FORM8_HAMZA',
        'Form VIII Hamza→Tāʾ Assimilation (اتّخذ)',
        'إبدال الهمزة تاءً وإدغامها في اتّخذ',
        replaced,
        'Initial hamza of أ-خ-ذ assimilates into Form VIII infix تّ (اِتَّخَذَ).'
      );
    } else if (FORM8_EMPHATICS.has(c1)) {
      const replaced = current.replace(`${c1}ْت`, `${c1}ْط`).replace(`${c1}ت`, `${c1}ط`);
      record(
        'IBDAL_FORM8_EMPHATIC',
        'Form VIII Emphatic Assimilation (ت → ط)',
        'إبدال تاء الافتعال طاءً',
        replaced,
        `After emphatic C1 (${c1}), Form VIII infix ت shifts to emphatic ط.`
      );
    } else if (FORM8_VOICED_DENTALS.has(c1)) {
      const replaced = current.replace(`${c1}ْت`, `${c1}ْد`).replace(`${c1}ت`, `${c1}د`);
      record(
        'IBDAL_FORM8_VOICED',
        'Form VIII Voiced Assimilation (ت → د)',
        'إبدال تاء الافتعال دالاً',
        replaced,
        `After voiced C1 (${c1}), Form VIII infix ت shifts to د.`
      );
    }
  }

  // =========================================================================
  // STAGE 2. HOLLOW ROOTS (أجوف: C2 = و or ي, excluding Maqrūn defective)
  //          Cleanly composes with hamza-final (`ج-ي-أ` -> جَاءَ / يَجِيءُ / جِئْتُ)!
  // =========================================================================
  if (traits.isHollow && !traits.isDefective) {
    const isWaw = c2 === 'و';
    const longPresVowel = isWaw ? '\u064Fو' : '\u0650ي'; // ـُو vs ـِي
    const shortJussiveVowel = isWaw ? '\u064F' : '\u0650'; // ـُ vs ـِ

    if (context.form === 'I') {
      if (context.slot === 'past_active_3ms') {
        record(
          'ILAL_HOLLOW_PAST_ALIF',
          'Hollow Medial Glide Contraction (و/ي → ا)',
          'إعلال بالقلب (تحرك حرف العلة وانفتاح ما قبله)',
          `${c1}\u064Eا${c3}\u064E`,
          `Medial weak radical (${c2}) preceded by fatḥa contracts to long alif (ا): ${current} → ${c1}َا${c3}َ.`
        );
      } else if (context.slot === 'past_active_3fs') {
        record(
          'ILAL_HOLLOW_PAST_ALIF_3FS',
          'Hollow Feminine Past Contraction',
          'إعلال بالقلب في الفعل الأجوف المؤنث',
          `${c1}\u064Eا${c3}\u064Eتْ`,
          `Medial weak radical (${c2}) contracts to alif before feminine suffix تْ.`
        );
      } else if (context.slot === 'past_active_3md') {
        record(
          'ILAL_HOLLOW_PAST_ALIF_3MD',
          'Hollow Dual Past Contraction',
          'إعلال بالقلب في المثنى',
          `${c1}\u064Eا${c3}\u064Eا`,
          `Medial weak radical (${c2}) contracts to alif in 3rd dual past.`
        );
      } else if (context.slot === 'past_active_3mp') {
        record(
          'ILAL_HOLLOW_PAST_ALIF_3MP',
          'Hollow Plural Past Contraction',
          'إعلال بالقلب في الجمع',
          `${c1}\u064Eا${c3}\u064Fوا`,
          `Medial weak radical (${c2}) contracts to alif in 3rd masc. plural past.`
        );
      } else if (isConsonantPastSuffixSlot(context.slot)) {
        // Hollow past with consonant subject suffix: medial glide drops -> قُلْتُ / بِعْتُ / جِئْتُ
        const sfx = pastPersonSuffix(context.slot);
        record(
          'ILAL_HOLLOW_PAST_SHORTEN',
          'Hollow Past Glide Deletion Before Consonant Suffix',
          'حذف عين الأجوف لالتقاء الساكنين (قَوَلْتُ → قُلْتُ / جَيَأْتُ → جِئْتُ)',
          `${c1}${shortJussiveVowel}${c3}\u0652${sfx}`,
          `Consonant suffix triggers sukūn on C3, deleting medial ${c2} and leaving homorganic ${shortJussiveVowel}.`
        );
      } else if (context.slot === 'past_passive_3ms') {
        record(
          'ILAL_HOLLOW_PAST_PASSIVE',
          'Hollow Past Passive Kasra Shift (→ ي)',
          'إعلال بالنقل والقلب (قُوِلَ → قِيلَ)',
          `${c1}\u0650ي${c3}\u064E`,
          `In Form I passive, kasra transfers to C1 and medial ${c2} lengthens to ي.`
        );
      } else if (context.slot === 'past_passive_3fs') {
        record(
          'ILAL_HOLLOW_PAST_PASSIVE_3FS',
          'Hollow Past Passive Feminine',
          'إعلال بالنقل والقلب للمؤنث',
          `${c1}\u0650ي${c3}\u064Eتْ`,
          `Kasra shifts to C1 with long ي before feminine تْ.`
        );
      } else if (context.slot === 'present_active_3ms') {
        record(
          'ILAL_HOLLOW_PRES_TRANSFER',
          'Hollow Imperfect Vowel Transfer',
          'إعلال بالنقل (يَقْوُلُ → يَقُولُ / يَبْيِعُ → يَبِيعُ)',
          `ي\u064E${c1}${longPresVowel}${c3}\u064F`,
          `Vowel of medial ${c2} shifts backward onto quiescent C1 (${c1}), producing long vowel ${longPresVowel}.`
        );
      } else if (context.slot === 'present_active_3fs') {
        record(
          'ILAL_HOLLOW_PRES_TRANSFER_3FS',
          'Hollow Feminine Imperfect Vowel Transfer',
          'إعلال بالنقل في المضارع المؤنث',
          `ت\u064E${c1}${longPresVowel}${c3}\u064F`,
          `Vowel transfers onto C1 (${c1}) yielding long vowel in imperfect.`
        );
      } else if (context.slot === 'present_active_3md') {
        record(
          'ILAL_HOLLOW_PRES_TRANSFER_3MD',
          'Hollow Dual Imperfect Vowel Transfer',
          'إعلال بالنقل في المضارع المثنى',
          `ي\u064E${c1}${longPresVowel}${c3}\u064Eان\u0650`,
          `Vowel transfers onto C1 (${c1}) in 3rd dual imperfect.`
        );
      } else if (context.slot === 'present_active_3mp') {
        record(
          'ILAL_HOLLOW_PRES_TRANSFER_3MP',
          'Hollow Plural Imperfect Vowel Transfer',
          'إعلال بالنقل في المضارع الجمع',
          `ي\u064E${c1}${longPresVowel}${c3}\u064Fون\u064E`,
          `Vowel transfers onto C1 (${c1}) in 3rd masc. plural imperfect.`
        );
      } else if (context.slot === 'present_active_jussive_3ms') {
        record(
          'ILAL_HOLLOW_JUSSIVE_DROP',
          'Hollow Jussive Vowel Deletion',
          'حذف حرف العلة لالتقاء الساكنين (يَقُولْ → يَقُلْ)',
          `ي\u064E${c1}${shortJussiveVowel}${c3}\u0652`,
          `Jussive sukūn on C3 creates a consonant cluster with long ${c2}, dropping the weak radical.`
        );
      } else if (context.slot === 'present_active_jussive_3fs') {
        record(
          'ILAL_HOLLOW_JUSSIVE_DROP_3FS',
          'Hollow Feminine Jussive Vowel Deletion',
          'حذف حرف العلة لالتقاء الساكنين للمؤنث',
          `ت\u064E${c1}${shortJussiveVowel}${c3}\u0652`,
          `Jussive sukūn on C3 drops the weak medial glide.`
        );
      } else if (context.slot === 'present_active_subjunctive_3ms') {
        record(
          'ILAL_HOLLOW_SUBJ_TRANSFER',
          'Hollow Imperfect Subjunctive Vowel Transfer',
          'إعلال بالنقل في المضارع المنصوب (يَقُولَ / يَبِيعَ)',
          `ي\u064E${c1}${longPresVowel}${c3}\u064E`,
          `Vowel transfers onto C1 (${c1}) with subjunctive fatḥa on C3.`
        );
      } else if (context.slot === 'present_active_subjunctive_3fs') {
        record(
          'ILAL_HOLLOW_SUBJ_TRANSFER_3FS',
          'Hollow Feminine Imperfect Subjunctive Vowel Transfer',
          'إعلال بالنقل في المضارع المنصوب للمؤنث',
          `ت\u064E${c1}${longPresVowel}${c3}\u064E`,
          `Vowel transfers onto C1 (${c1}) with subjunctive fatḥa on C3.`
        );
      } else if (context.slot === 'noun_template') {
        // Classical Arabic hollow nominal iʿlāl (إعلال مَفْعَل / مَفْعِل الأجوف):
        // Uncontracted `مَC1ْو/يَC3` / `مَC1ْو/يِC3` (e.g. *مَفْيَد / *مَقْوَل) is phonologically ill-formed
        // and contracts via vowel transfer to `مَC1َاC3` (مَفَاد / مَقَال / مَقَام).
        if (
          current === `م\u064E${c1}\u0652${c2}\u064E${c3}` ||
          current === `م\u064E${c1}\u0652${c2}\u0650${c3}`
        ) {
          record(
            'ILAL_HOLLOW_MAFAL',
            'Hollow Noun of Place/Time Contraction (مَفْعَل/مَفْعِل → مَفَال)',
            'إعلال بالنقل والقلب في مَفْعَل ومَفْعِل الأجوف (مَفْيَد → مَفَاد)',
            `م\u064E${c1}\u064Eا${c3}`,
            `Medial weak radical (${c2}) in hollow مَفْعَل/مَفْعِل undergoes vowel transfer and alif conversion, rejecting ill-formed *مَ${c1}ْ${c2}َ${c3}.`
          );
        }
        // Classical Arabic long-vowel orthography: quiescent و after ḍamma -> long ُو (نُوْر -> نُور، سُوْق -> سُوق),
        // quiescent ي after kasra -> long ِي (دِيْن -> دِين، رِيْح -> رِيح).
        const normalizedLong = current
          .replace(/\u064Fو\u0652/g, '\u064Fو')
          .replace(/\u0650ي\u0652/g, '\u0650ي');
        if (normalizedLong !== current) {
          record(
            'HOLLOW_LONG_VOWEL_ORTHOGRAPHY',
            'Hollow Nominal Long Vowel Normalization (ُوْ → ُو / ِيْ → ِي)',
            'تخفيف حرف المد الساكن في الاسم الأجوف (نُور / سُوق / دِين)',
            normalizedLong,
            `Quiescent weak radical (${c2}) after homorganic short vowel forms an unmarked long vowel.`
          );
        }
      } else if (context.slot === 'imperative_2ms') {
        record(
          'ILAL_HOLLOW_IMPERATIVE_2MS',
          'Hollow Imperative Glide Deletion (قُلْ / بِعْ / جِئْ)',
          'بناء أمر الأجوف وحذف عينه لالتقاء الساكنين',
          `${c1}${shortJussiveVowel}${c3}\u0652`,
          `Imperative sukūn drops medial ${c2}, yielding ${c1}${shortJussiveVowel}${c3}ْ.`
        );
      } else if (context.slot === 'imperative_2fs') {
        record(
          'ILAL_HOLLOW_IMPERATIVE_2FS',
          'Hollow Feminine Imperative (قُولِي / بِيعِي / جِيئِي)',
          'بناء أمر الأجوف للمخاطبة وعودة حرف العلة',
          `${c1}${longPresVowel}${c3}\u0650ي`,
          `Before feminine yāʾ suffix, C3 carries kasra so medial ${c2} is restored.`
        );
      } else if (context.slot === 'present_passive_3ms') {
        record(
          'ILAL_HOLLOW_PRES_PASSIVE',
          'Hollow Imperfect Passive Contraction',
          'إعلال بالنقل والقلب في المضارع المبني للمجهول',
          `ي\u064F${c1}\u064Eا${c3}\u064F`,
          `Fatḥa shifts to C1 and medial ${c2} converts to alif (e.g. يُقَالُ).`
        );
      } else if (context.slot === 'present_passive_3fs') {
        record(
          'ILAL_HOLLOW_PRES_PASSIVE_3FS',
          'Hollow Feminine Imperfect Passive',
          'إعلال بالنقل والقلب للمؤنث',
          `ت\u064F${c1}\u064Eا${c3}\u064F`,
          `Fatḥa shifts to C1 and medial ${c2} converts to alif.`
        );
      } else if (context.slot === 'active_participle') {
        record(
          'IBDAL_HOLLOW_AP_HAMZA',
          'Hollow Active Participle Hamza Conversion',
          'إبدال حرف العلة همزة في اسم الفاعل (قَاوِل → قَائِل)',
          `${c1}\u064Eائ\u0650${c3}`,
          `Medial weak radical (${c2}) following the alif of فَاعِل converts to hamza on yāʾ (ئ).`
        );
      } else if (context.slot === 'passive_participle') {
        const ppSurface = isWaw ? `م\u064E${c1}\u064Fو${c3}` : `م\u064E${c1}\u0650ي${c3}`;
        record(
          'ILAL_HOLLOW_PP_SIMPLIFY',
          'Hollow Passive Participle Reduction',
          'إعلال بالنقل والحذف في اسم المفعول (مَقْوُول → مَقُول)',
          ppSurface,
          `Double weak glide cluster in مَفْعُول simplifies after vowel transfer to C1.`
        );
      }
    } else if (context.form === 'IV') {
      if (context.slot === 'past_active_3ms') {
        record(
          'ILAL_HOLLOW_FORM4_PAST',
          'Form IV Hollow Contraction (أَفْعَلَ → أَفَالَ)',
          'إعلال بالنقل والقلب في وزن أَفْعَلَ',
          `أ\u064E${c1}\u064Eا${c3}\u064E`,
          `Medial ${c2} transfers fatḥa to C1 and converts to alif.`
        );
      } else if (context.slot === 'past_active_3fs') {
        record(
          'ILAL_HOLLOW_FORM4_PAST_3FS',
          'Form IV Hollow Feminine Contraction',
          'إعلال بالنقل والقلب في وزن أَفْعَلَتْ',
          `أ\u064E${c1}\u064Eا${c3}\u064Eتْ`,
          `Medial ${c2} contracts to alif before تْ.`
        );
      } else if (context.slot === 'present_active_3ms') {
        record(
          'ILAL_HOLLOW_FORM4_PRES',
          'Form IV Hollow Imperfect (يُفْعِلُ → يُفِيلُ)',
          'إعلال بالنقل في مضارع أَفْعَلَ',
          `ي\u064F${c1}\u0650ي${c3}\u064F`,
          `Kasra of C2 transfers onto C1 yielding long ي.`
        );
      } else if (context.slot === 'active_participle') {
        record(
          'ILAL_HOLLOW_FORM4_AP',
          'Form IV Hollow Active Participle',
          'إعلال بالنقل في اسم فاعل أَفْعَلَ',
          `م\u064F${c1}\u0650ي${c3}`,
          `Kasra transfers onto C1 producing مُـ...ـيـ.`
        );
      } else if (context.slot === 'passive_participle') {
        record(
          'ILAL_HOLLOW_FORM4_PP',
          'Form IV Hollow Passive Participle',
          'إعلال بالنقل والقلب في اسم مفعول أَفْعَلَ',
          `م\u064F${c1}\u064Eا${c3}`,
          `Fatḥa transfers onto C1 and weak C2 becomes alif.`
        );
      } else if (context.slot === 'masdar') {
        record(
          'ILAL_HOLLOW_FORM4_MASDAR',
          'Form IV Hollow Maṣdar Compensation (إِفَالَة)',
          'إعلال وحذف ألف المصدر والتعويض بالتاء',
          `إ\u0650${c1}\u064Eا${c3}\u064Eة`,
          `Colliding alifs simplify with compensating tāʾ marbūṭa (ة).`
        );
      }
    } else if (context.form === 'X') {
      if (context.slot === 'past_active_3ms') {
        record(
          'ILAL_HOLLOW_FORM10_PAST',
          'Form X Hollow Contraction (اِسْتَفْعَلَ → اِسْتَفَالَ)',
          'إعلال بالنقل والقلب في وزن اِسْتَفْعَلَ',
          `ا\u0650س\u0652ت\u064E${c1}\u064Eا${c3}\u064E`,
          `Medial ${c2} transfers fatḥa to C1 and contracts to alif.`
        );
      } else if (context.slot === 'present_active_3ms') {
        record(
          'ILAL_HOLLOW_FORM10_PRES',
          'Form X Hollow Imperfect',
          'إعلال بالنقل في مضارع اِسْتَفْعَلَ',
          `ي\u064Eس\u0652ت\u064E${c1}\u0650ي${c3}\u064F`,
          `Kasra transfers onto C1 yielding long ي.`
        );
      } else if (context.slot === 'active_participle') {
        record(
          'ILAL_HOLLOW_FORM10_AP',
          'Form X Hollow Active Participle',
          'إعلال بالنقل في اسم فاعل اِسْتَفْعَلَ',
          `م\u064Fس\u0652ت\u064E${c1}\u0650ي${c3}`,
          `Kasra transfers onto C1 yielding مُسْتَـ...ـيـ.`
        );
      } else if (context.slot === 'masdar') {
        record(
          'ILAL_HOLLOW_FORM10_MASDAR',
          'Form X Hollow Maṣdar Compensation',
          'إعلال وتعويض بالتاء في مصدر اِسْتَفْعَلَ',
          `ا\u0650س\u0652ت\u0650${c1}\u064Eا${c3}\u064Eة`,
          `Colliding alifs resolve with compensating ة.`
        );
      }
    } else if (context.form === 'VII' || context.form === 'VIII') {
      // Hollow VII/VIII: weak medial after fatḥa contracts to alif in
      // past/present (اِحْتَاجَ/يَحْتَاجُ، اِنْقَادَ/يَنْقَادُ); masdar
      // اِفْتِعَال/اِنْفِعَال surfaces اِحْتِيَاج/اِنْقِيَاد; participles
      // مُحْتَاج (AP=PP surface). VIII infix ibdāl preserved.
      const infix = context.form === 'VII' ? 'ن' : FORM8_EMPHATICS.has(c1) ? 'ط' : FORM8_VOICED_DENTALS.has(c1) ? 'د' : 'ت';
      const pre = context.form === 'VII' ? `ا\u0650ن\u0652${c1}` : `ا\u0650${c1}\u0652${infix}`;
      const presPre = context.form === 'VII' ? `ن\u0652${c1}` : `${c1}\u0652${infix}`;
      const slot = context.slot;
      const surf =
        slot === 'past_active_3ms' ? `${pre}\u064Eا${c3}\u064E`
        : slot === 'past_active_3fs' ? `${pre}\u064Eا${c3}\u064Eت\u0652`
        : slot === 'past_active_3md' ? `${pre}\u064Eا${c3}\u064Eا`
        : slot === 'past_active_3mp' ? `${pre}\u064Eا${c3}\u064Fوا`
        : slot === 'past_passive_3ms' ? `${pre.replace('\u0650', '\u064F')}\u0650ي${c3}\u064E`
        : slot === 'past_passive_3fs' ? `${pre.replace('\u0650', '\u064F')}\u0650ي${c3}\u064Eت\u0652`
        : slot === 'present_active_3ms' ? `ي\u064E${presPre}\u064Eا${c3}\u064F`
        : slot === 'present_active_3fs' ? `ت\u064E${presPre}\u064Eا${c3}\u064F`
        : slot === 'present_active_subjunctive_3ms' ? `ي\u064E${presPre}\u064Eا${c3}\u064E`
        : slot === 'present_active_subjunctive_3fs' ? `ت\u064E${presPre}\u064Eا${c3}\u064E`
        : slot === 'present_active_jussive_3ms' ? `ي\u064E${presPre}\u064E${c3}\u0652`
        : slot === 'present_active_jussive_3fs' ? `ت\u064E${presPre}\u064E${c3}\u0652`
        : slot === 'present_active_3md' ? `ي\u064E${presPre}\u064Eا${c3}\u064Eان\u0650`
        : slot === 'present_active_3mp' ? `ي\u064E${presPre}\u064Eا${c3}\u064Fون\u064E`
        : slot === 'present_passive_3ms' ? `ي\u064F${presPre}\u064Eا${c3}\u064F`
        : slot === 'present_passive_3fs' ? `ت\u064F${presPre}\u064Eا${c3}\u064F`
        : slot === 'active_participle' || slot === 'passive_participle'
          ? (context.form === 'VII' ? `م\u064Fن\u0652${c1}\u064Eا${c3}` : `م\u064F${c1}\u0652${infix}\u064Eا${c3}`)
        : slot === 'masdar' ? `${pre}\u0650ي\u064Eا${c3}`
        : null;
      if (surf) {
        record(
          `ILAL_HOLLOW_FORM${context.form === 'VII' ? '7' : '8'}`,
          `Hollow Form ${context.form} Contraction (اِحْتَاجَ/يَحْتَاجُ)`,
          'إعلال بالنقل والقلب في اِفْتَعَلَ/اِنْفَعَلَ الأجوف',
          surf,
          `Medial weak radical (${c2}) contracts to alif (masdar: ي) in Form ${context.form}.`
        );
      }
    }
    // IV/X hollow present/past person variants beyond 3ms
    // (تُشِيرُ، يُشِيرَ، أَشَارَتْ/أَشَارُوا، تَسْتَشِيرُ): same transfer.
    if ((context.form === 'IV' || context.form === 'X') && current === underlying) {
      const stem = context.form === 'IV' ? `${c1}\u0650ي${c3}` : `س\u0652ت\u064E${c1}\u0650ي${c3}`;
      const pastStem = context.form === 'IV' ? `أ\u064E${c1}\u064Eا${c3}` : `ا\u0650س\u0652ت\u064E${c1}\u064Eا${c3}`;
      const slot = context.slot;
      const pv = context.form === 'IV' ? '\u064F' : '\u064E';
      const surf =
        slot === 'present_active_3fs' ? `ت${pv}${stem}\u064F`
        : slot === 'present_active_subjunctive_3ms' ? `ي${pv}${stem}\u064E`
        : slot === 'present_active_subjunctive_3fs' ? `ت${pv}${stem}\u064E`
        : slot === 'present_active_jussive_3ms' ? `ي${pv}${stem}\u0652`
        : slot === 'present_active_jussive_3fs' ? `ت${pv}${stem}\u0652`
        : slot === 'present_active_3md' ? `ي${pv}${stem}\u064Eان\u0650`
        : slot === 'present_active_3mp' ? `ي${pv}${stem}\u064Fون\u064E`
        : slot === 'past_active_3fs' ? `${pastStem}\u064Eت\u0652`
        : slot === 'past_active_3md' ? `${pastStem}\u064Eا`
        : slot === 'past_active_3mp' ? `${pastStem}\u064Fوا`
        : null;
      if (surf) {
        record(
          'ILAL_HOLLOW_DERIVED_VARIANT',
          `Hollow Form ${context.form} Person Variant`,
          'إعلال بالنقل في مضارع/ماضي المزيد الأجوف',
          surf,
          `Medial weak radical (${c2}) transfer applies across person slots.`
        );
      }
    }
  }

  // =========================================================================
  // STAGE 3. DEFECTIVE ROOTS (ناقص) + COMBINED LAFĪF MAFRŪQ (`و-ف-ي`, `و-ق-ي`)
  //          + LAFĪF MAQRŪN (`ر-و-ي`) + COMBINED HAMZA+DEFECTIVE (`أ-ت-ي`, `ر-أ-ي`)
  // =========================================================================
  if (traits.isDefective) {
    const isWawFinal = c3 === 'و';
    const finalAlif = isWawFinal ? 'ا' : 'ى';
    const isRaa = rootStr === 'ر-أ-ي';

    if (context.form === 'I') {
      if (context.slot === 'past_active_3ms') {
        record(
          'ILAL_DEFECTIVE_PAST_FINAL',
          `Defective Final Glide Conversion (${c3} → ${finalAlif})`,
          'إعلال بالقلب في لام الفعل الناقص',
          `${c1}\u064E${c2}\u064E${finalAlif}`,
          `Final weak radical ${c3} after fatḥa converts to ${isWawFinal ? 'tall alif (ا)' : 'alif maqṣūra (ى)'}.`
        );
      } else if (context.slot === 'past_active_3fs') {
        record(
          'ILAL_DEFECTIVE_PAST_3FS',
          'Defective Feminine Past Glide Deletion',
          'حذف لام الناقص لالتقاء الساكنين (دَعَاتْ → دَعَتْ)',
          `${c1}\u064E${c2}\u064Eت\u0652`,
          `Long final alif drops before quiescent feminine suffix تْ.`
        );
      } else if (isConsonantPastSuffixSlot(context.slot)) {
        // Defective/Lafīf past with consonant suffix restores original final glide: رَمَيْتُ / دَعَوْتُ / وَفَيْتُ / أَتَيْتُ / رَأَيْتُ
        const glide = isWawFinal ? 'و' : 'ي';
        const sfx = pastPersonSuffix(context.slot);
        record(
          'ILAL_DEFECTIVE_PAST_GLIDE_RESTORE',
          'Defective Past Original Glide Restoration',
          'ردّ لام الناقص إلى أصلها مع ضمير الرفع المتحرك (رَمَيْتُ / دَعَوْتُ)',
          `${c1}\u064E${c2}\u064E${glide}\u0652${sfx}`,
          `Before consonant subject suffix, final weak radical surfaces as original ${glide}ْ.`
        );
      } else if (context.slot === 'past_passive_3ms') {
        record(
          'ILAL_DEFECTIVE_PAST_PASSIVE',
          'Defective Past Passive Conversion (→ يَ)',
          'قلب الواو ياءً لانكسار ما قبلها',
          `${c1}\u064F${c2}\u0650ي\u064E`,
          `After kasra on C2, final weak radical surfaces as يَ.`
        );
      } else if (context.slot === 'present_active_3ms' || context.slot === 'present_active_3fs') {
        const pfx = context.slot === 'present_active_3fs' ? 'ت' : 'ي';
        if (isRaa) {
          // Classical `ر-أ-ي` imperfect hamza elision: يَرْأَيُ -> يَرَى / تَرَى
          record(
            'ILAL_RAA_IMPERFECT_HAMZA_ELISION',
            'Classical ر-أ-ي Imperfect Hamza Elision (يَرْأَيُ → يَرَى)',
            'حذف همزة رأى في المضارع تخفيفاً ونقل حركتها',
            `${pfx}\u064Eر\u064Eى`,
            'Medial hamza of ر-أ-ي elides in Form I imperfect, transferring fatḥa onto ر (يَرَى).'
          );
        } else if (traits.isLafifMafruq) {
          // ORTHOGONAL COMPOSITION: BOTH initial-و drop (Assimilated) AND final quiescence (Defective)!
          const step1 = `${pfx}\u064E${c2}\u0650ي\u064F`;
          record(
            'ILAL_ASSIMILATED_WAW_DROP',
            'Lafīf Mafrūq Initial Wāw Deletion (يَوْفِي → يَفِي)',
            'حذف فاء اللفيف المفروق في المضارع',
            step1,
            `Initial weak radical و of Lafīf Mafrūq (${rootStr}) drops between ${pfx}َ and kasra on C2 (${c2}ِ).`
          );
          record(
            'ILAL_DEFECTIVE_PRES_ISKAN',
            'Lafīf Mafrūq Final Quiescence',
            'إعلال بالتسكين في لام اللفيف المفروق',
            `${pfx}\u064E${c2}\u0650ي`,
            `Final ḍamma is dropped on weak radical ${c3} due to phonological weight.`
          );
        } else {
          const finalPres = isWawFinal ? '\u064Fو' : '\u0650ي';
          record(
            context.slot === 'present_active_3fs' ? 'ILAL_DEFECTIVE_PRES_ISKAN_3FS' : 'ILAL_DEFECTIVE_PRES_ISKAN',
            'Defective Imperfect Final Quiescence',
            'إعلال بالتسكين للاستثقال (يَدْعُوُ → يَدْعُو / يَرْمِيُ → يَرْمِي)',
            `${pfx}\u064E${c1}\u0652${c2}${finalPres}`,
            `Nominative ḍamma is dropped on final ${c3} due to phonological weight (استثقال).`
          );
        }
      } else if (
        context.slot === 'present_active_jussive_3ms' ||
        context.slot === 'present_active_jussive_3fs'
      ) {
        const pfx = context.slot === 'present_active_jussive_3fs' ? 'ت' : 'ي';
        if (isRaa) {
          record(
            'ILAL_RAA_JUSSIVE_ELISION',
            'Classical ر-أ-ي Jussive Hamza + Glide Deletion (يَرَ)',
            'حذف همزة رأى ولامها في الجزم',
            `${pfx}\u064Eر\u064E`,
            'In jussive mood, ر-أ-ي deletes both medial hamza and final alif maqṣūra (يَرَ).'
          );
        } else if (traits.isLafifMafruq) {
          // ORTHOGONAL COMPOSITION: initial-و drop + final weak radical jussive deletion -> يَفِ / يَقِ!
          const step1 = `${pfx}\u064E${c2}\u0650ي`;
          record(
            'ILAL_ASSIMILATED_WAW_DROP_JUSS',
            'Lafīf Mafrūq Jussive Initial Wāw Deletion',
            'حذف فاء اللفيف المفروق في المجزوم',
            step1,
            `Initial radical و drops in Lafīf Mafrūq imperfect jussive.`
          );
          record(
            'ILAL_DEFECTIVE_JUSSIVE_DROP',
            'Lafīf Mafrūq Jussive Final Radical Deletion (يَفِ / يَقِ)',
            'جزم اللفيف المفروق بحذف حرف العلة الأخير',
            `${pfx}\u064E${c2}\u0650`,
            `Jussive deletes final weak radical ${c3}, yielding ${pfx}َ${c2}ِ.`
          );
        } else {
          const shortV = isWawFinal ? '\u064F' : '\u0650';
          record(
            context.slot === 'present_active_jussive_3fs'
              ? 'ILAL_DEFECTIVE_JUSSIVE_DROP_3FS'
              : 'ILAL_DEFECTIVE_JUSSIVE_DROP',
            'Defective Jussive Final Radical Deletion',
            'جزم الفعل الناقص بحذف حرف العلة',
            `${pfx}\u064E${c1}\u0652${c2}${shortV}`,
            `Jussive mood deletes the final weak radical ${c3}, leaving its short homorganic vowel.`
          );
        }
      } else if (
        context.slot === 'present_active_subjunctive_3ms' ||
        context.slot === 'present_active_subjunctive_3fs'
      ) {
        const pfx = context.slot === 'present_active_subjunctive_3fs' ? 'ت' : 'ي';
        if (isRaa) {
          record(
            'ILAL_RAA_SUBJUNCTIVE',
            'Classical ر-أ-ي Subjunctive (يَرَى)',
            'مضارع رأى المنصوب بفتحة مقدرة',
            `${pfx}\u064Eر\u064Eى`,
            'Subjunctive of ر-أ-ي retains implicit fatḥa on final ى (يَرَى).'
          );
        } else if (traits.isLafifMafruq) {
          record(
            'ILAL_LAFIF_SUBJUNCTIVE',
            'Lafīf Mafrūq Subjunctive (يَفِيَ)',
            'نصب اللفيف المفروق بالفتحة الظاهرة',
            `${pfx}\u064E${c2}\u0650ي\u064E`,
            `Initial و drops and final ي takes visible subjunctive fatḥa.`
          );
        } else {
          const finalSubj = isWawFinal ? '\u064Fو\u064E' : '\u0650ي\u064E';
          record(
            'ILAL_DEFECTIVE_SUBJUNCTIVE',
            'Defective Imperfect Subjunctive Visible Fatḥa (يَدْعُوَ / يَرْمِيَ)',
            'نصب الفعل الناقص بالفتحة الظاهرة',
            `${pfx}\u064E${c1}\u0652${c2}${finalSubj}`,
            `Subjunctive fatḥa appears overtly on final ${c3}.`
          );
        }
      } else if (context.slot === 'imperative_2ms' || context.slot === 'imperative_2fs') {
        const isFem = context.slot === 'imperative_2fs';
        if (isRaa) {
          record(
            'ILAL_RAA_IMPERATIVE',
            'Classical ر-أ-ي Imperative (رَ / رَيْ)',
            'أمر الفعل رأى',
            isFem ? 'ر\u064Eي\u0652' : 'ر\u064E',
            'Imperative of ر-أ-ي drops medial hamza and final weak radical.'
          );
        } else if (traits.isLafifMafruq) {
          // Classical 1-letter Lafīf Mafrūq imperative: و-ف-ي -> فِ / فِي ; و-ق-ي -> قِ / قِي!
          record(
            'ILAL_LAFIF_MAFRUQ_IMPERATIVE',
            `Lafīf Mafrūq Imperative (${c2}ِ / ${c2}ِي)`,
            'أمر اللفيف المفروق بحذف الفاء واللام (فِ / قِ)',
            isFem ? `${c2}\u0650ي` : `${c2}\u0650`,
            `Both initial و and final ${c3} drop in 2ms imperative of Lafīf Mafrūq (${rootStr}).`
          );
        } else {
          const hamzaWasl = isWawFinal ? 'ا\u064F' : 'ا\u0650';
          const shortV = isWawFinal ? '\u064F' : '\u0650';
          record(
            'ILAL_DEFECTIVE_IMPERATIVE',
            'Defective Imperative Final Deletion (اِرْمِ / اُدْعُ)',
            'بناء أمر الناقص على حذف حرف العلة',
            isFem ? `${hamzaWasl}${c1}\u0652${c2}\u0650ي` : `${hamzaWasl}${c1}\u0652${c2}${shortV}`,
            `Imperative of defective root takes hamzat waṣl and deletes final weak ${c3}.`
          );
        }
      } else if (context.slot === 'active_participle') {
        record(
          'ILAL_DEFECTIVE_AP',
          'Defective Active Participle (Manqūṣ)',
          'إعلال الاسم المنقوص',
          `${c1}\u064Eا${c2}\u0650ي`,
          `Final ${c3} after kasra surfaces as ي (manqūṣ stem).`
        );
      } else if (context.slot === 'passive_participle') {
        const ppSurf = isWawFinal
          ? `م\u064E${c1}\u0652${c2}\u064Fو\u0651`
          : `م\u064E${c1}\u0652${c2}\u0650ي\u0651`;
        record(
          'ILAL_DEFECTIVE_PP',
          'Defective Passive Participle Idghām',
          'إدغام واو مفعول مع لام الناقص',
          ppSurf,
          `Passive participle glide assimilates with final ${c3} into geminate ${isWawFinal ? 'وّ' : 'يّ'}.`
        );
      }
    } else if (context.slot === 'past_active_3ms') {
      // Derived forms II–X with defective C3 always end in ى (alif maqṣūra) in 3ms past
      if (context.form === 'IV' && isRaa) {
        record(
          'ILAL_RAA_FORM4_PAST',
          'Form IV ر-أ-ي Hamza Elision (أَرْأَى → أَرَى)',
          'حذف همزة أرى في وزن أَفْعَلَ',
          'أ\u064Eر\u064Eى',
          'Form IV of ر-أ-ي elides medial hamza, producing أَرَى.'
        );
      } else {
        const replaced = current.replace(new RegExp(`${c3}\\u064E$`), 'ى');
        record(
          'ILAL_DEFECTIVE_DERIVED_PAST',
          `Form ${context.form} Defective Final Alif Maqṣūra`,
          'قلب لام المزيد ألفاً مقصورة',
          replaced,
          `In derived Form ${context.form} (4+ letters), final weak radical converts to ى.`
        );
      }
    } else if (context.slot === 'past_active_3fs') {
      if (context.form === 'IV' && isRaa) {
        record(
          'ILAL_RAA_FORM4_PAST_3FS',
          'Form IV ر-أ-ي Feminine Past (أَرَتْ)',
          'حذف همزة ولام أرى للمؤنث',
          'أ\u064Eر\u064Eت\u0652',
          'Form IV feminine past of ر-أ-ي elides medial hamza and final glide (أَرَتْ).'
        );
      } else {
        const replaced = current.replace(new RegExp(`${c3}\\u064E(?:ت\\u0652)?$`), 'ت\u0652');
        record(
          'ILAL_DEFECTIVE_DERIVED_PAST_3FS',
          `Form ${context.form} Defective Feminine Deletion`,
          'حذف لام المزيد المؤنث لالتقاء الساكنين',
          replaced,
          `Final weak radical drops before quiescent تْ.`
        );
      }
    } else if (
      context.slot === 'present_active_3ms' ||
      context.slot === 'present_active_3fs'
    ) {
      if (context.form === 'IV' && isRaa) {
        const pfx = context.slot === 'present_active_3fs' ? 'ت' : 'ي';
        record(
          'ILAL_RAA_FORM4_PRES',
          'Form IV ر-أ-ي Imperfect Hamza Elision (يُرْئِي → يُرِي)',
          'حذف همزة يُري في مضارع أَفْعَلَ',
          `${pfx}\u064Fر\u0650ي`,
          'Form IV imperfect of ر-أ-ي elides medial hamza, producing يُرِي / تُرِي.'
        );
      } else {
        const replaced = current.replace(new RegExp(`${c3}\\u064F$`), 'ي');
        record(
          'ILAL_DEFECTIVE_DERIVED_PRES',
          `Form ${context.form} Defective Imperfect Quiescence`,
          'إعلال بالتسكين في مضارع المزيد الناقص',
          replaced,
          `Final ḍamma suppressed on derived imperfect weak ending.`
        );
      }
    } else if (
      context.slot === 'present_active_jussive_3ms' ||
      context.slot === 'present_active_jussive_3fs'
    ) {
      const replaced = current.replace(new RegExp(`${c3}\\u0652$`), '');
      record(
        'ILAL_DEFECTIVE_DERIVED_JUSSIVE',
        `Form ${context.form} Defective Jussive Deletion`,
        'جزم المضارع المزيد الناقص بحذف حرف العلة',
        replaced,
        `Jussive deletes final weak radical in derived Form ${context.form}.`
      );
    } else if (
      context.slot === 'present_active_subjunctive_3ms' ||
      context.slot === 'present_active_subjunctive_3fs'
    ) {
      const replaced = current.replace(new RegExp(`${c3}\\u064E$`), 'ي\u064E');
      record(
        'ILAL_DEFECTIVE_DERIVED_SUBJ',
        `Form ${context.form} Defective Subjunctive`,
        'نصب المضارع المزيد الناقص بالفتحة الظاهرة',
        replaced,
        `Derived defective imperfect takes visible subjunctive fatḥa on يَ.`
      );
    }
  }

  // Defective derived masdar: final weak after alif -> hamza
  // (إِجْرَاي -> إِجْرَاء، إِعْطَاو -> إِعْطَاء، اِسْتِدْعَاء).
  if (traits.isDefective && context.slot === 'masdar' && /ا[يو]$/.test(current)) {
    record(
      'IBDAL_DEFECTIVE_MASDAR_HAMZA',
      'Defective Maṣdar Final Weak → Hamza',
      'قلب حرف العلة همزة بعد ألف المصدر',
      current.replace(/ا[يو]$/, 'اء'),
      `Final weak radical (${c3}) after masdar alif converts to hamza.`
    );
  }

  // =========================================================================
  // STAGE 4. ASSIMILATED ROOTS (مثال: C1 = و, non-defective — Mafrūq handled above!)
  // =========================================================================
  if (traits.isAssimilatedWaw && !traits.isDefective) {
    if (context.form === 'I') {
      if (context.slot === 'present_active_3ms') {
        record(
          'ILAL_ASSIMILATED_WAW_DROP',
          'Assimilated Imperfect Initial Wāw Deletion (يَوْصِلُ → يَصِلُ)',
          'حذف فاء المثال الواوي في المضارع',
          `ي\u064E${c2}\u0650${c3}\u064F`,
          `Initial radical و drops between fatḥa prefix (يَ) and kasra on C2 (${c2}ِ).`
        );
      } else if (context.slot === 'present_active_3fs') {
        record(
          'ILAL_ASSIMILATED_WAW_DROP_3FS',
          'Assimilated Feminine Imperfect Wāw Deletion',
          'حذف فاء المثال الواوي في المضارع المؤنث',
          `ت\u064E${c2}\u0650${c3}\u064F`,
          `Initial radical و drops between تَ and kasra on C2.`
        );
      } else if (context.slot === 'present_active_jussive_3ms') {
        record(
          'ILAL_ASSIMILATED_WAW_DROP_JUSS',
          'Assimilated Jussive Wāw Deletion',
          'حذف فاء المثال في المضارع المجزوم',
          `ي\u064E${c2}\u0650${c3}\u0652`,
          `Initial و drops in imperfect jussive (e.g. يَصِلْ).`
        );
      } else if (context.slot === 'present_active_jussive_3fs') {
        record(
          'ILAL_ASSIMILATED_WAW_DROP_JUSS_3FS',
          'Assimilated Feminine Jussive Wāw Deletion',
          'حذف فاء المثال في المجزوم المؤنث',
          `ت\u064E${c2}\u0650${c3}\u0652`,
          `Initial و drops in feminine jussive.`
        );
      } else if (context.slot === 'present_active_subjunctive_3ms') {
        record(
          'ILAL_ASSIMILATED_WAW_DROP_SUBJ',
          'Assimilated Subjunctive Wāw Deletion',
          'حذف فاء المثال في المضارع المنصوب',
          `ي\u064E${c2}\u0650${c3}\u064E`,
          `Initial و drops in imperfect subjunctive (e.g. يَصِلَ).`
        );
      } else if (context.slot === 'present_active_subjunctive_3fs') {
        record(
          'ILAL_ASSIMILATED_WAW_DROP_SUBJ_3FS',
          'Assimilated Feminine Subjunctive Wāw Deletion',
          'حذف فاء المثال في المنصوب المؤنث',
          `ت\u064E${c2}\u0650${c3}\u064E`,
          `Initial و drops in feminine subjunctive.`
        );
      } else if (context.slot === 'imperative_2ms') {
        record(
          'ILAL_ASSIMILATED_IMPERATIVE',
          'Assimilated Imperative Initial Wāw Deletion (صِلْ / قِفْ)',
          'حذف فاء المثال الواوي في الأمر',
          `${c2}\u0650${c3}\u0652`,
          `Initial و drops in Form I imperative (${c2}ِ${c3}ْ).`
        );
      } else if (context.slot === 'imperative_2fs') {
        record(
          'ILAL_ASSIMILATED_IMPERATIVE_2FS',
          'Assimilated Feminine Imperative (صِلِي / قِفِي)',
          'حذف فاء المثال الواوي في أمر المخاطبة',
          `${c2}\u0650${c3}\u0650ي`,
          `Initial و drops in feminine imperative.`
        );
      } else if (context.slot === 'present_active_3md') {
        record(
          'ILAL_ASSIMILATED_WAW_DROP_3MD',
          'Assimilated Dual Imperfect Wāw Deletion',
          'حذف فاء المثال في المضارع المثنى',
          `ي\u064E${c2}\u0650${c3}\u064Eان\u0650`,
          `Initial و drops in dual imperfect.`
        );
      } else if (context.slot === 'present_active_3mp') {
        record(
          'ILAL_ASSIMILATED_WAW_DROP_3MP',
          'Assimilated Plural Imperfect Wāw Deletion',
          'حذف فاء المثال في المضارع الجمع',
          `ي\u064E${c2}\u0650${c3}\u064Fون\u064E`,
          `Initial و drops in masculine plural imperfect.`
        );
      }
    } else if (context.form === 'IV' && context.slot === 'masdar') {
      record(
        'IBDAL_ASSIMILATED_FORM4_MASDAR',
        'Form IV Assimilated Maṣdar (إِوْ → إِي)',
        'قلب الواو الساكنة ياءً لانكسار ما قبلها',
        `إ\u0650ي${c2}\u064Eا${c3}`,
        `Quiescent و after kasra converts to long ي (e.g., إِيصَال، إِيجَاد).`
      );
    }
  }

  // =========================================================================
  // STAGE 5. DOUBLED / GEMINATE ROOTS (مضعّف: C2 === C3) — IDGHĀM & FAKK AL-IDGHĀM
  // =========================================================================
  if (traits.isDoubled) {
    if (context.form === 'I') {
      if (context.slot === 'past_active_3ms') {
        record(
          'IDGHAM_DOUBLED_PAST',
          'Doubled Root Gemination (C2+C3 → C2ّ)',
          'إدغام المثلين في الماضي (مَدَدَ → مَدَّ)',
          `${c1}\u064E${c2}\u0651\u064E`,
          `Identical radicals ${c2}+${c3} merge via idghām into geminated ${c2}َّ.`
        );
      } else if (context.slot === 'past_active_3fs') {
        record(
          'IDGHAM_DOUBLED_PAST_3FS',
          'Doubled Feminine Past Gemination',
          'إدغام المثلين في الماضي المؤنث (مَدَدَتْ → مَدَّتْ)',
          `${c1}\u064E${c2}\u0651\u064Eت\u0652`,
          `Identical radicals ${c2}+${c3} merge before feminine suffix تْ.`
        );
      } else if (context.slot === 'past_active_3md') {
        record(
          'IDGHAM_DOUBLED_PAST_3MD',
          'Doubled Dual Past Gemination',
          'إدغام المثلين في المثنى',
          `${c1}\u064E${c2}\u0651\u064Eا`,
          `Identical radicals merge into ${c2}َّا.`
        );
      } else if (context.slot === 'past_active_3mp') {
        record(
          'IDGHAM_DOUBLED_PAST_3MP',
          'Doubled Plural Past Gemination',
          'إدغام المثلين في الجمع',
          `${c1}\u064E${c2}\u0651\u064Fوا`,
          `Identical radicals merge into ${c2}ُّوا.`
        );
      } else if (isConsonantPastSuffixSlot(context.slot)) {
        // OBLIGATORY FAKK AL-IDGHĀM (فكّ الإدغام وجوباً) before consonant subject pronouns: مَدَدْتُ / مَدَدْتَ / مَدَدْنَا / مَدَدْنَ
        const sfx = pastPersonSuffix(context.slot);
        record(
          `FAKK_IDGHAM_${context.slot.toUpperCase()}`,
          'Obligatory Fakk al-Idghām Before Consonant Suffix',
          'فكّ الإدغام وجوباً لاتصال الفعل بضمير رفع متحرك (مَدَّ → مَدَدْتُ)',
          `${c1}\u064E${c2}\u064E${c3}\u0652${sfx}`,
          `Consonant subject suffix forces sukūn on C3, unmerging geminate ${c2}ّ into ${c2}َ${c3}ْ.`
        );
      } else if (context.slot === 'past_passive_3ms') {
        record(
          'IDGHAM_DOUBLED_PAST_PASSIVE',
          'Doubled Past Passive Gemination',
          'إدغام المثلين في المبني للمجهول (مُدِدَ → مُدَّ)',
          `${c1}\u064F${c2}\u0651\u064E`,
          `Identical radicals merge in Form I passive.`
        );
      } else if (context.slot === 'present_active_3ms') {
        const stemVowel = current.match(new RegExp(`${c2}([\\u064E\\u064F\\u0650])${c3}`))?.[1] ?? '\u064F';
        record(
          'IDGHAM_DOUBLED_PRES',
          'Doubled Imperfect Vowel Transfer & Gemination',
          'نقل الحركة وإدغام المثلين (يَمْدُدُ → يَمُدُّ)',
          `ي\u064E${c1}${stemVowel}${c2}\u0651\u064F`,
          `Vowel of C2 transfers to C1 and identical ${c2}+${c3} merge into ${c2}ُّ.`
        );
      } else if (context.slot === 'present_active_3fs') {
        const stemVowel = current.match(new RegExp(`${c2}([\\u064E\\u064F\\u0650])${c3}`))?.[1] ?? '\u064F';
        record(
          'IDGHAM_DOUBLED_PRES_3FS',
          'Doubled Feminine Imperfect Gemination',
          'نقل الحركة وإدغام المثلين للمؤنث',
          `ت\u064E${c1}${stemVowel}${c2}\u0651\u064F`,
          `Vowel transfers to C1 and identical radicals geminate.`
        );
      } else if (
        context.slot === 'present_active_jussive_3ms' ||
        context.slot === 'present_active_jussive_3fs'
      ) {
        const pfx = context.slot === 'present_active_jussive_3fs' ? 'ت' : 'ي';
        record(
          'FAKK_IDGHAM_JUSSIVE',
          'Doubled Jussive Fakk al-Idghām (يَمْدُدْ)',
          'فكّ الإدغام في المضارع المجزوم (يَمُدُّ → لَمْ يَمْدُدْ)',
          `${pfx}\u064E${c1}\u0652${c2}\u064F${c3}\u0652`,
          `Jussive sukūn on C3 permits/triggers fakk al-idghām, restoring ${c2}ُ${c3}ْ.`
        );
      } else if (
        context.slot === 'present_active_subjunctive_3ms' ||
        context.slot === 'present_active_subjunctive_3fs'
      ) {
        const pfx = context.slot === 'present_active_subjunctive_3fs' ? 'ت' : 'ي';
        record(
          'IDGHAM_DOUBLED_SUBJUNCTIVE',
          'Doubled Subjunctive Gemination (يَمُدَّ)',
          'إدغام المثلين في المضارع المنصوب',
          `${pfx}\u064E${c1}\u064F${c2}\u0651\u064E`,
          `Subjunctive fatḥa sits on geminated C2+C3.`
        );
      } else if (context.slot === 'imperative_2ms' || context.slot === 'imperative_2fs') {
        const isFem = context.slot === 'imperative_2fs';
        record(
          'FAKK_IDGHAM_IMPERATIVE',
          'Doubled Imperative Fakk al-Idghām (اُمْدُدْ)',
          'فكّ الإدغام في أمر المضعّف (اُمْدُدْ)',
          isFem ? `ا\u064F${c1}\u0652${c2}\u064F${c3}\u0650ي` : `ا\u064F${c1}\u0652${c2}\u064F${c3}\u0652`,
          `Unmerged imperative of doubled root takes hamzat waṣl and exposes both C2 and C3.`
        );
      } else if (context.slot === 'present_passive_3ms') {
        record(
          'IDGHAM_DOUBLED_PRES_PASSIVE',
          'Doubled Imperfect Passive Gemination',
          'إدغام المثلين في المضارع المجهول (يُمْدَدُ → يُمَدُّ)',
          `ي\u064F${c1}\u064E${c2}\u0651\u064F`,
          `Fatḥa transfers to C1 and identical radicals merge.`
        );
      } else if (context.slot === 'active_participle') {
        record(
          'IDGHAM_DOUBLED_AP',
          'Doubled Active Participle Gemination',
          'إدغام اسم الفاعل المضعّف (مَادِد → مَادّ)',
          `${c1}\u064Eا${c2}\u0651`,
          `Identical C2+C3 merge into geminated ${c2}ّ.`
        );
      }
    } else if (context.form === 'IV') {
      if (context.slot === 'past_active_3ms') {
        record(
          'IDGHAM_DOUBLED_FORM4_PAST',
          'Form IV Doubled Gemination (أَفْعَلَ → أَمَدَّ)',
          'إدغام المثلين في وزن أَفْعَلَ',
          `أ\u064E${c1}\u064E${c2}\u0651\u064E`,
          `Fatḥa shifts to C1 and C2+C3 geminate.`
        );
      } else if (isConsonantPastSuffixSlot(context.slot)) {
        const sfx = pastPersonSuffix(context.slot);
        record(
          'FAKK_IDGHAM_FORM4_PAST',
          'Form IV Doubled Fakk al-Idghām (أَمْدَدْتُ)',
          'فكّ الإدغام في وزن أَفْعَلَ مع ضمير الرفع المتحرك',
          `أ\u064E${c1}\u0652${c2}\u064E${c3}\u0652${sfx}`,
          `Consonant suffix unmerges Form IV doubled stem (أَمْدَدْتُ).`
        );
      } else if (context.slot === 'present_active_3ms') {
        record(
          'IDGHAM_DOUBLED_FORM4_PRES',
          'Form IV Doubled Imperfect',
          'إدغام المثلين في مضارع أَفْعَلَ',
          `ي\u064F${c1}\u0650${c2}\u0651\u064F`,
          `Kasra shifts to C1 and C2+C3 geminate.`
        );
      } else if (context.slot === 'active_participle') {
        record(
          'IDGHAM_DOUBLED_FORM4_AP',
          'Form IV Doubled Active Participle',
          'إدغام اسم فاعل أَفْعَلَ المضعّف',
          `م\u064F${c1}\u0650${c2}\u0651`,
          `Kasra shifts to C1 and identical radicals geminate.`
        );
      }
    } else if (context.form === 'VIII') {
      if (context.slot === 'past_active_3ms') {
        record(
          'IDGHAM_DOUBLED_FORM8_PAST',
          'Form VIII Doubled Gemination (اِمْتَدَدَ → اِمْتَدَّ)',
          'إدغام المثلين في وزن اِفْتَعَلَ',
          `ا\u0650${c1}\u0652ت\u064E${c2}\u0651\u064E`,
          `Identical C2+C3 merge into geminated ${c2}َّ.`
        );
      } else if (isConsonantPastSuffixSlot(context.slot)) {
        const sfx = pastPersonSuffix(context.slot);
        record(
          'FAKK_IDGHAM_FORM8_PAST',
          'Form VIII Doubled Fakk al-Idghām (اِمْتَدَدْتُ)',
          'فكّ الإدغام في وزن اِفْتَعَلَ',
          `ا\u0650${c1}\u0652ت\u064E${c2}\u064E${c3}\u0652${sfx}`,
          `Consonant suffix unmerges Form VIII doubled stem (اِمْتَدَدْتُ).`
        );
      } else if (context.slot === 'present_active_3ms') {
        record(
          'IDGHAM_DOUBLED_FORM8_PRES',
          'Form VIII Doubled Imperfect',
          'إدغام المثلين في مضارع اِفْتَعَلَ',
          `ي\u064E${c1}\u0652ت\u064E${c2}\u0651\u064F`,
          `Identical C2+C3 merge into ${c2}ُّ.`
        );
      } else if (context.slot === 'active_participle') {
        record(
          'IDGHAM_DOUBLED_FORM8_AP',
          'Form VIII Doubled Active Participle',
          'إدغام اسم فاعل اِفْتَعَلَ المضعّف',
          `م\u064F${c1}\u0652ت\u064E${c2}\u0651`,
          `Identical C2+C3 merge in Form VIII participle.`
        );
      }
    } else if (context.form === 'X') {
      if (context.slot === 'past_active_3ms') {
        record(
          'IDGHAM_DOUBLED_FORM10_PAST',
          'Form X Doubled Gemination (اِسْتَمْدَدَ → اِسْتَمَدَّ)',
          'إدغام المثلين في وزن اِسْتَفْعَلَ',
          `ا\u0650س\u0652ت\u064E${c1}\u064E${c2}\u0651\u064E`,
          `Fatḥa shifts to C1 and C2+C3 geminate.`
        );
      } else if (isConsonantPastSuffixSlot(context.slot)) {
        const sfx = pastPersonSuffix(context.slot);
        record(
          'FAKK_IDGHAM_FORM10_PAST',
          'Form X Doubled Fakk al-Idghām (اِسْتَمْدَدْتُ)',
          'فكّ الإدغام في وزن اِسْتَفْعَلَ',
          `ا\u0650س\u0652ت\u064E${c1}\u0652${c2}\u064E${c3}\u0652${sfx}`,
          `Consonant suffix unmerges Form X doubled stem (اِسْتَمْدَدْتُ).`
        );
      } else if (context.slot === 'present_active_3ms') {
        record(
          'IDGHAM_DOUBLED_FORM10_PRES',
          'Form X Doubled Imperfect',
          'إدغام المثلين في مضارع اِسْتَفْعَلَ',
          `ي\u064Eس\u0652ت\u064E${c1}\u0650${c2}\u0651\u064F`,
          `Kasra shifts to C1 and C2+C3 geminate.`
        );
      } else if (context.slot === 'active_participle') {
        record(
          'IDGHAM_DOUBLED_FORM10_AP',
          'Form X Doubled Active Participle',
          'إدغام اسم فاعل اِسْتَفْعَلَ المضعّف',
          `م\u064Fس\u0652ت\u064E${c1}\u0650${c2}\u0651`,
          `Kasra shifts to C1 and identical radicals geminate.`
        );
      }
    }
  }

  // =========================================================================
  // STAGE 6. SOUND / HAMZATED 1ST/2ND-PERSON PAST & IMPERATIVE DERIVATION
  //          (Including Classical Hamza-Initial Elisions: كُلْ / خُذْ / مُرْ!)
  // =========================================================================
  if (
    isConsonantPastSuffixSlot(context.slot) &&
    !rulesApplied.some(
      (r) =>
        r.ruleId.startsWith('FAKK_IDGHAM_') ||
        r.ruleId === 'ILAL_HOLLOW_PAST_SHORTEN' ||
        r.ruleId === 'ILAL_DEFECTIVE_PAST_GLIDE_RESTORE'
    )
  ) {
    const stemBase = current.replace(/[\u064E-\u0650]$/, '');
    const sfx = pastPersonSuffix(context.slot);
    record(
      'PAST_CONSONANT_SUFFIX',
      'Past Active Consonant-Initial Subject Suffix',
      'اتصال الماضي بضمير الرفع المتحرك',
      `${stemBase}\u0652${sfx}`,
      `Final radical takes sukūn before consonant subject pronoun ${sfx}.`
    );
  }

  if (
    (context.slot === 'imperative_2ms' || context.slot === 'imperative_2fs') &&
    !rulesApplied.some((r) => r.ruleId.includes('IMPERATIVE'))
  ) {
    const isFem = context.slot === 'imperative_2fs';
    if (context.form === 'I' && HAMZA_IMPERATIVE_ELISION_ROOTS.has(rootStr)) {
      // Classical obligatory hamza elision: أ-ك-ل -> كُلْ / كُلِي ; أ-خ-ذ -> خُذْ / خُذِي ; أ-م-ر -> مُرْ / مُرِي
      record(
        'ELISION_HAMZA_IMPERATIVE',
        `Classical Hamza-Initial Imperative Elision (${c2}ُ${c3}ْ)`,
        'حذف همزة الأمر تخفيفاً (أُأْكُلْ → كُلْ / أُأْخُذْ → خُذْ / أُأْمُرْ → مُرْ)',
        isFem ? `${c2}\u064F${c3}\u0650ي` : `${c2}\u064F${c3}\u0652`,
        `Initial hamza of ${rootStr} obligatorily elides in Form I imperative.`
      );
    } else if (context.form === 'I') {
      // Derive Form I imperative from imperfect stem `يَفْعُلُ / يَفْعِلُ / يَفْعَلُ`
      const stripped = current.replace(/^ي[\u064E-\u0650]/, '').replace(/[\u064E-\u0650]$/, '');
      const hasDammaOnC2 = new RegExp(`${c2}\u064F`).test(stripped);
      const wasl = hasDammaOnC2 ? 'ا\u064F' : 'ا\u0650';
      const imp = isFem ? `${wasl}${stripped}\u0650ي` : `${wasl}${stripped}\u0652`;
      record(
        'IMPERATIVE_FORM1_DERIVATION',
        'Form I Imperative with Hamzat Waṣl',
        'اشتقاق فعل الأمر الثلاثي بهمزة الوصل',
        imp,
        `Imperfect prefix stripped and hamzat waṣl (${wasl}) prepended before quiescent C1.`
      );
    } else if (context.form === 'IV') {
      const stripped = current.replace(/^ي[\u064E-\u0650]/, '').replace(/[\u064E-\u0650]$/, '');
      const imp = isFem ? `أ\u064E${stripped}\u0650ي` : `أ\u064E${stripped}\u0652`;
      record(
        'IMPERATIVE_FORM4_DERIVATION',
        'Form IV Imperative (أَفْعِلْ)',
        'اشتقاق أمر وزن أَفْعَلَ بهمزة القطع',
        imp,
        'Form IV imperative restores open hamzat qaṭʿ (أَ).'
      );
    } else {
      const stripped = current.replace(/^ي[\u064E-\u0650]/, '').replace(/[\u064E-\u0650]$/, '');
      const needsWasl = context.form === 'VII' || context.form === 'VIII' || context.form === 'IX' || context.form === 'X';
      const base = needsWasl ? `ا\u0650${stripped}` : stripped;
      const imp = isFem ? `${base}\u0650ي` : `${base}\u0652`;
      record(
        `IMPERATIVE_FORM_${context.form}_DERIVATION`,
        `Form ${context.form} Imperative Derivation`,
        `اشتقاق أمر الوزن ${context.form}`,
        imp,
        `Derived Form ${context.form} imperative from jussive imperfect stem.`
      );
    }
  }

  // =========================================================================
  // STAGE 7. UNIVERSAL HAMZA SEAT-SHIFT & MADDAH PASS (`قواعد الهمزة`)
  //          Runs strictly LAST so combined hamzated+weak (`أ-ت-ي`, `ج-ي-أ`, `ر-أ-ي`)
  //          never suffer rewrite-order collisions!
  // =========================================================================
  if (traits.isHamzated) {
    current = applyHamzaOrthographyRules(current, record);
  }

  return {
    underlying: underlying.normalize('NFC'),
    surface: current.normalize('NFC'),
    rootClass,
    traits,
    rulesApplied,
  };
}
