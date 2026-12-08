export type RootClass = 'sound' | 'hollow' | 'defective' | 'assimilated' | 'doubled';

export type VerbFormId = 'I' | 'II' | 'III' | 'IV' | 'V' | 'VI' | 'VII' | 'VIII' | 'IX' | 'X';

export type MorphSlot =
  | 'past_active_3ms'
  | 'past_active_3fs'
  | 'past_active_3md'
  | 'past_active_3mp'
  | 'past_passive_3ms'
  | 'past_passive_3fs'
  | 'present_active_3ms'
  | 'present_active_3fs'
  | 'present_active_jussive_3ms'
  | 'present_active_jussive_3fs'
  | 'present_active_3md'
  | 'present_active_3mp'
  | 'present_passive_3ms'
  | 'present_passive_3fs'
  | 'active_participle'
  | 'passive_participle'
  | 'masdar'
  | 'noun_template'
  | 'broken_plural';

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
  rulesApplied: PhonologyRuleTrace[];
}

export interface PhonologyContext {
  form: VerbFormId;
  slot: MorphSlot;
}

const WEAK_LETTERS = new Set(['و', 'ي', 'ى']);
const FORM8_EMPHATICS = new Set(['ص', 'ض', 'ط', 'ظ']);
const FORM8_VOICED_DENTALS = new Set(['د', 'ذ', 'ز']);

/**
 * Classifies any triliteral Arabic root (C1, C2, C3) into its classical
 * morphological-phonological root class.
 */
export function classifyRoot(radicals: [string, string, string]): RootClass {
  const [c1, c2, c3] = radicals;
  if (c2 === c3) return 'doubled';
  if (c2 === 'و' || c2 === 'ي') return 'hollow';
  if (WEAK_LETTERS.has(c3)) return 'defective';
  if (c1 === 'و') return 'assimilated';
  return 'sound';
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

/**
 * Deterministic Classical Arabic phonological rewrite engine (إعلال / إبدال / إدغام).
 * Takes the underlying uncontracted root+pattern string and applies ordered,
 * traceable phonological rules to derive the authentic Classical/MSA surface form.
 */
export function applyPhonologicalRewrites(
  underlying: string,
  radicals: [string, string, string],
  context: PhonologyContext
): PhonologyRewriteResult {
  const [c1, c2, c3] = radicals;
  const rootClass = classifyRoot(radicals);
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
  // 1. FORM VIII IBDAL (إبدال تاء الافتعال) — applies across all root classes
  // =========================================================================
  if (context.form === 'VIII') {
    if (c1 === 'و') {
      // Assimilated C1=و in Form VIII: اِوْتَC2َC3َ -> اِتَّC2َC3َ (e.g., اِتَّصَلَ، يَتَّصِلُ، مُتَّصِل)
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
  // 2. HOLLOW ROOTS (أجوف: C2 = و or ي) — e.g., ق-و-ل -> قَالَ، ب-ي-ع -> بَاعَ، ك-و-ن -> كَانَ
  // =========================================================================
  if (rootClass === 'hollow') {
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
    }
  }

  // =========================================================================
  // 3. DEFECTIVE ROOTS (ناقص: C3 = و / ي / ى) — e.g., د-ع-و -> دَعَا، ر-م-ي -> رَمَى
  // =========================================================================
  if (rootClass === 'defective') {
    const isWawFinal = c3 === 'و';
    const finalAlif = isWawFinal ? 'ا' : 'ى';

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
      } else if (context.slot === 'past_passive_3ms') {
        record(
          'ILAL_DEFECTIVE_PAST_PASSIVE',
          'Defective Past Passive Conversion (→ يَ)',
          'قلب الواو ياءً لانكسار ما قبلها',
          `${c1}\u064F${c2}\u0650ي\u064E`,
          `After kasra on C2, final weak radical surfaces as يَ.`
        );
      } else if (context.slot === 'present_active_3ms') {
        const finalPres = isWawFinal ? '\u064Fو' : '\u0650ي';
        record(
          'ILAL_DEFECTIVE_PRES_ISKAN',
          'Defective Imperfect Final Quiescence',
          'إعلال بالتسكين للاستثقال (يَدْعُوُ → يَدْعُو / يَرْمِيُ → يَرْمِي)',
          `ي\u064E${c1}\u0652${c2}${finalPres}`,
          `Nominative ḍamma is dropped on final ${c3} due to phonological weight (استثقال).`
        );
      } else if (context.slot === 'present_active_3fs') {
        const finalPres = isWawFinal ? '\u064Fو' : '\u0650ي';
        record(
          'ILAL_DEFECTIVE_PRES_ISKAN_3FS',
          'Defective Feminine Imperfect Quiescence',
          'إعلال بالتسكين للمؤنث',
          `ت\u064E${c1}\u0652${c2}${finalPres}`,
          `Final ḍamma suppressed on weak radical ${c3}.`
        );
      } else if (context.slot === 'present_active_jussive_3ms') {
        const shortV = isWawFinal ? '\u064F' : '\u0650';
        record(
          'ILAL_DEFECTIVE_JUSSIVE_DROP',
          'Defective Jussive Final Radical Deletion',
          'جزم الفعل الناقص بحذف حرف العلة',
          `ي\u064E${c1}\u0652${c2}${shortV}`,
          `Jussive mood deletes the final weak radical ${c3}, leaving its short homorganic vowel.`
        );
      } else if (context.slot === 'present_active_jussive_3fs') {
        const shortV = isWawFinal ? '\u064F' : '\u0650';
        record(
          'ILAL_DEFECTIVE_JUSSIVE_DROP_3FS',
          'Defective Feminine Jussive Deletion',
          'جزم الناقص المؤنث بحذف حرف العلة',
          `ت\u064E${c1}\u0652${c2}${shortV}`,
          `Jussive mood deletes final weak radical ${c3}.`
        );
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
      const replaced = current.replace(new RegExp(`${c3}\\u064E$`), 'ى');
      record(
        'ILAL_DEFECTIVE_DERIVED_PAST',
        `Form ${context.form} Defective Final Alif Maqṣūra`,
        'قلب لام المزيد ألفاً مقصورة',
        replaced,
        `In derived Form ${context.form} (4+ letters), final weak radical converts to ى.`
      );
    } else if (context.slot === 'past_active_3fs') {
      const replaced = current.replace(new RegExp(`${c3}\\u064Eت\\u0652$`), 'ت\u0652');
      record(
        'ILAL_DEFECTIVE_DERIVED_PAST_3FS',
        `Form ${context.form} Defective Feminine Deletion`,
        'حذف لام المزيد المؤنث لالتقاء الساكنين',
        replaced,
        `Final weak radical drops before quiescent تْ.`
      );
    } else if (
      context.slot === 'present_active_3ms' ||
      context.slot === 'present_active_3fs'
    ) {
      const replaced = current.replace(new RegExp(`${c3}\\u064F$`), 'ي');
      record(
        'ILAL_DEFECTIVE_DERIVED_PRES',
        `Form ${context.form} Defective Imperfect Quiescence`,
        'إعلال بالتسكين في مضارع المزيد الناقص',
        replaced,
        `Final ḍamma suppressed on derived imperfect weak ending.`
      );
    }
  }

  // =========================================================================
  // 4. ASSIMILATED ROOTS (مثال: C1 = و) — e.g., و-ص-ل -> يَصِلُ، و-ج-د -> يَجِدُ
  // =========================================================================
  if (rootClass === 'assimilated') {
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
  // 5. DOUBLED ROOTS (مضعّف: C2 === C3) — e.g., م-د-د -> مَدَّ، ع-د-د -> عَدَّ
  // =========================================================================
  if (rootClass === 'doubled') {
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
      } else if (context.slot === 'past_passive_3ms') {
        record(
          'IDGHAM_DOUBLED_PAST_PASSIVE',
          'Doubled Past Passive Gemination',
          'إدغام المثلين في المبني للمجهول (مُدِدَ → مُدَّ)',
          `${c1}\u064F${c2}\u0651\u064E`,
          `Identical radicals merge in Form I passive.`
        );
      } else if (context.slot === 'present_active_3ms') {
        record(
          'IDGHAM_DOUBLED_PRES',
          'Doubled Imperfect Vowel Transfer & Gemination',
          'نقل الحركة وإدغام المثلين (يَمْدُدُ → يَمُدُّ)',
          `ي\u064E${c1}\u064F${c2}\u0651\u064F`,
          `Vowel of C2 transfers to C1 and identical ${c2}+${c3} merge into ${c2}ُّ.`
        );
      } else if (context.slot === 'present_active_3fs') {
        record(
          'IDGHAM_DOUBLED_PRES_3FS',
          'Doubled Feminine Imperfect Gemination',
          'نقل الحركة وإدغام المثلين للمؤنث',
          `ت\u064E${c1}\u064F${c2}\u0651\u064F`,
          `Vowel transfers to C1 and identical radicals geminate.`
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
          `Kasra shifts to C1 and C2+C3 geminate.`
        );
      }
    }
  }

  return {
    underlying: underlying.normalize('NFC'),
    surface: current.normalize('NFC'),
    rootClass,
    rulesApplied,
  };
}
