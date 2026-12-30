import { decomposeArabicParticiple, decomposeArabicVerb } from './morphologicalAlgebra';
import { V7_STATE_ANTONYM_PAIRS } from './situationEngine';

/**
 * ============================================================================
 * MĪZĀN FOUR-PILLAR CLASSICAL ARABIC ALGEBRAIC RULES ENGINE
 * (الصرف · النحو · البلاغة · الفصاحة — Zero-LLM, Zero-Regex, Pure Arabic Algebra)
 * ============================================================================
 *
 * Core insight: World knowledge is unbounded, whereas the formal rules of
 * Classical Arabic are FINITE and algebraically closed across 4 classical sciences:
 *   1. الصرف (Ṣarf)      — Root × Pattern FST algebra, Idghām, Iʿlāl, Tanwīn invariants
 *   2. النحو (Naḥw)      — ʿAwāmil governance, Mood/Case operators, Gender agreement, Sharṭ
 *   3. البلاغة (Balāghah) — ʿIlm al-Maʿānī (Khabar/Inshāʾ, Qaṣr, Taqdīm, Ījāz/Musāwāh),
 *                          ʿIlm al-Bayān (Tashbīh, Istiʿārah), ʿIlm al-Badīʿ (Ṭibāq, Jinās, Sajʿ)
 *   4. الفصاحة (Faṣāḥah) — Al-Khalīl's Makhārij al-Ḥurūf vocal-tract manifold (Tanāfur
 *                          al-Ḥurūf & al-Kalimāt), Qiyās compliance, Ḍaʿf al-Taʾlīf, Tikrār
 *
 * Emergent Fluency arises naturally when generation/repair satisfies all 4 finite rule pillars.
 */

export type ArabicRulePillar = 'SARF' | 'NAHW' | 'BALAGHAH' | 'FASAHAH';

export interface ArabicLinguisticRuleDef {
  readonly id: string;
  readonly pillar: ArabicRulePillar;
  readonly subBranchAr: string;
  readonly subBranchEn: string;
  readonly nameAr: string;
  readonly nameEn: string;
  readonly formalFormula: string;
  readonly descriptionAr: string;
  readonly classicalSource: string;
}

export interface WebAcquiredArabicRule {
  readonly id: string;
  readonly pillar: ArabicRulePillar;
  readonly titleAr: string;
  readonly ruleSummaryAr: string;
  readonly formalPattern: string;
  readonly sourceHost: string;
  readonly sourceUrl: string;
  readonly fetchedAt: string;
  readonly algebraicScore: number;
  readonly verifiedByFourPillars: boolean;
  readonly proofDigest: string;
}

export interface FourPillarRuleFinding {
  readonly ruleId: string;
  readonly pillar: ArabicRulePillar;
  readonly status: 'PASS' | 'DEVICE' | 'DEFECT';
  readonly titleAr: string;
  readonly titleEn: string;
  readonly formalNotation: string;
  readonly evidence: string;
  readonly explanationAr: string;
  readonly suggestionAr?: string;
}

export interface MakharijProfile {
  readonly analyzedLetters: number;
  readonly adjacentPairs: number;
  readonly avgArticulatoryDistance: number;
  readonly tanafurLetterCount: number;
  readonly tanafurWords: readonly string[];
  readonly tanafurWordClusterCount: number;
  readonly harmonyScore: number; // 0..100
}

export interface BalaghahDeviceHit {
  readonly ruleId: string;
  readonly branchAr: 'علم المعاني' | 'علم البيان' | 'علم البديع';
  readonly deviceAr: string;
  readonly deviceEn: string;
  readonly formalNotation: string;
  readonly witness: string;
}

export interface PillarEvaluation {
  readonly pillar: ArabicRulePillar;
  readonly labelAr: string;
  readonly labelEn: string;
  readonly score: number; // 0..100
  readonly builtInRuleCount: number;
  readonly webRuleCount: number;
  readonly triggeredRuleIds: readonly string[];
  readonly defectCount: number;
  readonly deviceCount: number;
  readonly findings: readonly FourPillarRuleFinding[];
}

export interface FourPillarAnalysisReport {
  readonly input: string;
  readonly tokenCount: number;
  readonly uniqueRootCount: number;
  readonly overallFluencyScore: number; // 0..100
  readonly fluencyGradeAr: string;
  readonly fluencyGradeEn: string;
  readonly pillars: readonly PillarEvaluation[];
  readonly makharij: MakharijProfile;
  readonly balaghahDevices: readonly BalaghahDeviceHit[];
  readonly defects: readonly FourPillarRuleFinding[];
  readonly icmBalanceMode: 'IJAZ' | 'MUSAWAH' | 'ITNAB';
  readonly icmBalanceLabelAr: string;
  readonly suggestedRewriteAr?: string;
}

export interface FluentRealizationResult {
  readonly original: string;
  readonly optimized: string;
  readonly changed: boolean;
  readonly appliedRepairs: readonly {
    readonly ruleId: string;
    readonly pillar: ArabicRulePillar;
    readonly before: string;
    readonly after: string;
    readonly reasonAr: string;
  }[];
  readonly beforeReport: FourPillarAnalysisReport;
  readonly afterReport: FourPillarAnalysisReport;
  readonly fluencyDelta: number;
}

export interface PillarCoverageStat {
  readonly pillar: ArabicRulePillar;
  readonly labelAr: string;
  readonly labelEn: string;
  readonly builtInRules: number;
  readonly webAcquiredRules: number;
  readonly totalActiveRules: number;
  readonly finiteCanonicalTarget: number;
  readonly coveragePercent: number;
  readonly sampleRuleNamesAr: readonly string[];
}

export interface FourPillarCoverageLedger {
  readonly totalBuiltInRules: number;
  readonly totalWebRules: number;
  readonly totalActiveRules: number;
  readonly finiteCanonicalTarget: number;
  readonly overallCoveragePercent: number;
  readonly pillars: readonly PillarCoverageStat[];
}

// ============================================================================
// 1. FINITE 4-PILLAR CLASSICAL ARABIC RULE CANON (28 FORMAL ALGEBRAIC RULES)
// ============================================================================

export const ARABIC_FOUR_PILLAR_RULES: readonly ArabicLinguisticRuleDef[] = [
  // --- الصرف (Ṣarf) ---
  {
    id: 'SARF-01',
    pillar: 'SARF',
    subBranchAr: 'الميزان الصرفي',
    subBranchEn: 'Morphological Measure',
    nameAr: 'التحليل الجذري الوزني الثلاثي',
    nameEn: 'Triliteral Root-Pattern FST Decomposition',
    formalFormula: '∀w ∈ Lex_AR : ∃(R, W) ⇒ Φ_W(R) = w',
    descriptionAr: 'كل كلمة عربية متصرفة تردّ خوارزمياً إلى جذر (ف-ع-ل) ووزن صرفي قياسي.',
    classicalSource: 'شذا العرف · الميزان الصرفي',
  },
  {
    id: 'SARF-02',
    pillar: 'SARF',
    subBranchAr: 'الإدغام',
    subBranchEn: 'Gemination (Idghām)',
    nameAr: 'وجوب إدغام المثلين المتحركين في المضعّف',
    nameEn: 'Mandatory Doubled-Radical Gemination',
    formalFormula: 'C₂ = C₃ ∧ V(C₂) ∧ V(C₃) ⇒ C₂C₃ → C₂ّ (الأجلل → الأجلّ)',
    descriptionAr: 'اجتماع مثلين متحركين في غير فكّ قياسي يوجب الإدغام منعاً لمخالفة القياس.',
    classicalSource: 'ابن مالك · الألفية · باب الإدغام',
  },
  {
    id: 'SARF-03',
    pillar: 'SARF',
    subBranchAr: 'علامات الاسمية',
    subBranchEn: 'Nominality Invariant',
    nameAr: 'تمانع أل التعريف والتنوين',
    nameEn: 'Mutual Exclusion of Definite Article & Tanwīn',
    formalFormula: '¬(Def(w) ∧ Tanwin(w)) ∧ (Tanwin(w) ⇒ Noun(w))',
    descriptionAr: 'لا يجتمع «أل» التعريف مع التنوين في كلمة واحدة، ولا يقبل الفعل التنوين.',
    classicalSource: 'ألفية ابن مالك · الكلام وما يتألف منه',
  },
  {
    id: 'SARF-04',
    pillar: 'SARF',
    subBranchAr: 'أوزان المزيد',
    subBranchEn: 'Derived Form Algebra',
    nameAr: 'التقابل السببي–المطاوع في الأوزان',
    nameEn: 'Causative-Reflexive Wazn Correspondence',
    formalFormula: 'Φ_II(R)(س, ص) ⊢ Φ_V(R)(ص)  ∧  Φ_I(R)(س, ص) ⊢ Φ_VII(R)(ص)',
    descriptionAr: 'التحويل الجبري المنتظم بين أوزان التعدية (فعّل/أفعل) وأوزان المطاوعة (تفعّل/انفعل).',
    classicalSource: 'سيبويه · الكتاب · أبنية الأفعال',
  },
  {
    id: 'SARF-05',
    pillar: 'SARF',
    subBranchAr: 'المشتقات',
    subBranchEn: 'Participles & Derivatives',
    nameAr: 'اشتقاق اسم الفاعل واسم المفعول والصفة المشبهة',
    nameEn: 'Active/Passive Participle & State-Adjective Derivation',
    formalFormula: 'Part_Act(R) = فَاعِل | مُفَعِّل  ∧  Part_Pass(R) = مَفْعُول | مُفَعَّل',
    descriptionAr: 'اشتقاق الأوصاف الثابتة والطارئة من الجذر بوساطة أوزان المشتقات القياسية.',
    classicalSource: 'الصرف العربي · باب المشتقات',
  },
  {
    id: 'SARF-06',
    pillar: 'SARF',
    subBranchAr: 'التفضيل والآلة',
    subBranchEn: 'Elative & Instrument',
    nameAr: 'أوزان التفضيل والآلة والمكان',
    nameEn: 'Elative (Afʿal), Instrument & Locative Templates',
    formalFormula: 'Elat(R) = أَفْعَل  ∧  Inst(R) = مِفْعَال | مِفْعَل  ∧  Loc(R) = مَفْعَل',
    descriptionAr: 'قياس أسماء التفضيل والآلة والزمان والمكان على قوالب صرفية منتهية.',
    classicalSource: 'شذا العرف · المشتقات غير العاملة',
  },
  {
    id: 'SARF-07',
    pillar: 'SARF',
    subBranchAr: 'الإعلال والإبدال',
    subBranchEn: 'Weak-Radical Iʿlāl',
    nameAr: 'قلب الواو والياء ألفاً عند التحرك وانفتاح ما قبلهما',
    nameEn: 'Hollow Glide-to-Alif Contraction',
    formalFormula: 'C₂ ∈ {و, ي} ∧ Fatha(C₁) ∧ Vowel(C₂) ⇒ C₂ → ا (قَوَلَ → قَالَ)',
    descriptionAr: 'تحرك حرف العلة وانفتاح ما قبله في الأجوف يوجب قلبه ألفاً طلباً للخفة والقياس.',
    classicalSource: 'الشافية لابن الحاجب · باب الإعلال',
  },
  {
    id: 'SARF-08',
    pillar: 'SARF',
    subBranchAr: 'الإبدال الصرفي',
    subBranchEn: 'Form VIII Ibdāl Assimilation',
    nameAr: 'إبدال تاء الافتعال طاءً أو دالاً بعد حروف الإطباق والجهر',
    nameEn: 'Form VIII (Iftaʿala) Consonant Assimilation (Ibdāl)',
    formalFormula: 'C₁ ∈ {ص, ض, ط, ظ} ⇒ ت_VIII → ط (اصطبر) ∧ C₁ ∈ {د, ذ, ز} ⇒ ت_VIII → د (ازدهر)',
    descriptionAr: 'تُبدل تاء «افْتَعَلَ» طاءً بعد الصاد والضاد والطاء والظاء، ودالاً بعد الدال والذال والزاي.',
    classicalSource: 'الشافية لابن الحاجب · باب الإبدال',
  },
  {
    id: 'SARF-09',
    pillar: 'SARF',
    subBranchAr: 'أقسام الفعل السبعة',
    subBranchEn: 'Seven Root Classes',
    nameAr: 'تصنيف الجذر الصحيح والمعتل (سالم · مهموز · مضاعف · مثال · أجوف · ناقص · لفيف)',
    nameEn: 'Sevenfold Root Taxonomy (Sound, Hamzated, Doubled, Weak, Lafīf)',
    formalFormula: 'Class(C₁, C₂, C₃) ∈ {Sālim, Mahmūz, Muḍāʿaf, Mithāl, Ajwaf, Nāqiṣ, Lafīf}',
    descriptionAr: 'تتحدد تصريفات الجذر وإعلالاته جبرياً بموقع حروف العلة أو الهمزة أو التضعيف في أصوله.',
    classicalSource: 'شذا العرف · تقسيم الفعل إلى صحيح ومعتل',
  },
  {
    id: 'SARF-10',
    pillar: 'SARF',
    subBranchAr: 'المصادر القياسية',
    subBranchEn: 'Standard Verbal Nouns (Maṣādir)',
    nameAr: 'أوزان المصادر القياسية للثلاثي والمزيد والرباعي',
    nameEn: 'Canonical Maṣdar Derivation Across Forms I–X',
    formalFormula: 'Maṣdar(II)=تَفْعِيل · Maṣdar(III)=مُفَاعَلَة · Maṣdar(IV)=إِفْعَال · Maṣdar(X)=اسْتِفْعَال',
    descriptionAr: 'لكل وزن من أوزان الأفعال المزيدة مصدر قياسي مطّرد يضبط الاشتقاق والتركيب.',
    classicalSource: 'ألفية ابن مالك · أبنية المصادر',
  },
  {
    id: 'SARF-11',
    pillar: 'SARF',
    subBranchAr: 'الجموع والتصغير والنسب',
    subBranchEn: 'Plurals, Diminutive & Nisbah',
    nameAr: 'جموع التكسير (القلة والكثرة) والتصغير والنسب',
    nameEn: 'Broken Plurals, Diminutive (Fuʿayl) & Relational Nisbah (-iyy)',
    formalFormula: 'Dim(R) = فُعَيْل | فُعَيْعِل  ∧  Nisbah(w) = Strip(ة) + يّ',
    descriptionAr: 'تُشتق جموع التكسير وأوزان التصغير وياء النسب بقواعد صوتية وصرفية مضبوطة.',
    classicalSource: 'ألفية ابن مالك · التكسير والتصغير والنسب',
  },
  {
    id: 'SARF-12',
    pillar: 'SARF',
    subBranchAr: 'الهمزة والتثنية والجمع السالم',
    subBranchEn: 'Hamzah Orthography & Sound Inflection',
    nameAr: 'قواعد رسم الهمزة وسلامة التثنية والجمع السالم',
    nameEn: 'Hamzah Strength Hierarchy & Dual/Sound Plural Inflection',
    formalFormula: 'Strength(كسرة > ضمة > فتحة > سكون) ⇒ Seat(ء) ∈ {ئ, ؤ, أ, ء}',
    descriptionAr: 'يخضع رسم الهمزة المتوسطة والمتطرفة لميزان أقوى الحركتين مع قياس التثنية والجمع السالم.',
    classicalSource: 'المطالع النصرية · قواعد الإملاء والهمزة',
  },

  // --- النحو (Naḥw) ---
  {
    id: 'NAHW-01',
    pillar: 'NAHW',
    subBranchAr: 'الإسناد',
    subBranchEn: 'Predication Spine',
    nameAr: 'تمام ركني الإسناد (الفعلية والاسمية)',
    nameEn: 'Verbal (VSO) & Nominal (SVO) Predication Completeness',
    formalFormula: 'Clause = (Fiʿl ∘ Fāʿil) ∨ (Mubtadaʾ ∘ Khabar)',
    descriptionAr: 'لا يستقيم الكلام المفيد إلا بمسند ومسند إليه مكتملي الرتبة والعامل.',
    classicalSource: 'سيبويه · الكتاب · باب المسند والمسند إليه',
  },
  {
    id: 'NAHW-02',
    pillar: 'NAHW',
    subBranchAr: 'النواسخ',
    subBranchEn: 'Nawāsikh Governors',
    nameAr: 'تقابل عمل كان وأخواتها وإنّ وأخواتها',
    nameEn: 'Kāna vs Inna Case-Polarity Governance',
    formalFormula: 'Kāna(Nom(س), Acc(ص))  ∧  Inna(Acc(س), Nom(ص))',
    descriptionAr: 'النواسخ الفعلية ترفع الاسم وتنصب الخبر، والحرفية تنصب الاسم وترفع الخبر.',
    classicalSource: 'ابن هشام · قطر الندى · باب النواسخ',
  },
  {
    id: 'NAHW-03',
    pillar: 'NAHW',
    subBranchAr: 'الجر والإضافة',
    subBranchEn: 'Prepositional Governance',
    nameAr: 'اختصاص حروف الجر بالأسماء',
    nameEn: 'Prepositional Genitive Attachment to Nominals',
    formalFormula: '∀p ∈ Ḥurūf_Jarr : p ∘ w ⇒ Nominal(w) ∧ Case(w) = Gen',
    descriptionAr: 'حروف الجر عوامل خاصة بالأسماء لا تدخل مباشرة على الأفعال المصرحة.',
    classicalSource: 'الآجرومية · باب علامات الإعراب',
  },
  {
    id: 'NAHW-04',
    pillar: 'NAHW',
    subBranchAr: 'النواصب والجوازم',
    subBranchEn: 'Verb-Mood Operators',
    nameAr: 'اختصاص النواصب والجوازم بالفعل المضارع',
    nameEn: 'Subjunctive & Jussive Operators Require Imperfect Verbs',
    formalFormula: 'op ∈ {لم, لن, كي} ⇒ Follows(op, Muḍāriʿ)',
    descriptionAr: 'أدوات الجزم (لم/لما) والنصب (لن/كي) عوامل مختصة بالفعل المضارع لا الماضي.',
    classicalSource: 'قطر الندى · نواصب المضارع وجوازمه',
  },
  {
    id: 'NAHW-05',
    pillar: 'NAHW',
    subBranchAr: 'المطابقة',
    subBranchEn: 'Agreement Algebra',
    nameAr: 'المطابقة الجنسية والتعريفية بين المسند والمسند إليه',
    nameEn: 'Gender & Definiteness Agreement (Subject–Predicate / Noun–Adjective)',
    formalFormula: 'Gender(س) = Gender(ص)  ∧  (Naʿt(ن, م) ⇒ Def(ن) = Def(م))',
    descriptionAr: 'يطابق الخبر والنعت والفعل المسند إليه في التذكير والتأنيث منعاً لضعف التأليف.',
    classicalSource: 'ألفية ابن مالك · باب النعت والفاعل',
  },
  {
    id: 'NAHW-06',
    pillar: 'NAHW',
    subBranchAr: 'الشرط',
    subBranchEn: 'Conditional Syntax',
    nameAr: 'تلازم فعل الشرط وجوابه',
    nameEn: 'Conditional Protasis–Apodosis Completeness',
    formalFormula: 'Sharṭ(أداة, P, Q) ⇒ NonEmpty(P) ∧ NonEmpty(Q)',
    descriptionAr: 'أسلوب الشرط جبر دلالي يربط بين جملة الشرط وجوابها بعلاقة استلزامية مكتملة.',
    classicalSource: 'النحو الوافي · أسلوب الشرط',
  },
  {
    id: 'NAHW-07',
    pillar: 'NAHW',
    subBranchAr: 'الإضافة والترتيب',
    subBranchEn: 'Construct & Order Integrity',
    nameAr: 'سلامة التركيب الإضافي ونفي التعقيد اللفظي',
    nameEn: 'Iḍāfah Integrity & Non-Entangled Word Order',
    formalFormula: 'Iḍāfah(مضاف, مضاف_إليه) ⇒ ¬Tanwin(مضاف) ∧ OrderValid',
    descriptionAr: 'تجرد المضاف من التنوين وسلامة الرتبة بين العوامل ومعمولاتها تمنع التعقيد اللفظي.',
    classicalSource: 'ابن عقيل · شرح الألفية · باب الإضافة',
  },
  {
    id: 'NAHW-08',
    pillar: 'NAHW',
    subBranchAr: 'المفعول المطلق',
    subBranchEn: 'Cognate Accusative (Mafʿūl Muṭlaq)',
    nameAr: 'توكيد الفعل أو بيان نوعه أو عدده بمصدر من جذره',
    nameEn: 'Root-Cognate Verbal Noun Accusative Emphasis',
    formalFormula: 'V(R) ∘ … ∘ Maṣdar_Acc(R) ⇒ Mafʿūl_Muṭlaq(R)',
    descriptionAr: 'مصدر منصوب يوافق فعله في الجذر الصرفي لتوكيد المعنى أو بيان نوعه أو عدده.',
    classicalSource: 'ألفية ابن مالك · باب المفعول المطلق',
  },
  {
    id: 'NAHW-09',
    pillar: 'NAHW',
    subBranchAr: 'الحال',
    subBranchEn: 'Circumstantial State (Ḥāl)',
    nameAr: 'بيان هيئة صاحب الحال بوصف نكرة منصوب',
    nameEn: 'Indefinite Accusative Participle Depicting Participant State',
    formalFormula: 'V ∘ Def(Ṣāḥib) ∘ Indef_Acc_Participle(w) ⇒ Ḥāl(w, Ṣāḥib)',
    descriptionAr: 'وصف فضلة نكرة منصوب يبيّن هيئة الفاعل أو المفعول وقت وقوع الحدث.',
    classicalSource: 'قطر الندى · باب الحال',
  },
  {
    id: 'NAHW-10',
    pillar: 'NAHW',
    subBranchAr: 'التمييز',
    subBranchEn: 'Specification (Tamyīz)',
    nameAr: 'رفع الإبهام عن ذات أو نسبة باسم نكرة منصوب',
    nameEn: 'Accusative Specification Disambiguating Measure or Elative',
    formalFormula: '(Afʿal | Quant) ∘ Indef_Acc_Noun(w) ⇒ Tamyīz(w)',
    descriptionAr: 'اسم نكرة جامد أو مصدر منصوب يزيل الإبهام عن مفرد أو عن نسبة في الجملة.',
    classicalSource: 'ألفية ابن مالك · باب التمييز',
  },
  {
    id: 'NAHW-11',
    pillar: 'NAHW',
    subBranchAr: 'المفعول لأجله والظرف',
    subBranchEn: 'Causal Purpose & Spatiotemporal Adjunct',
    nameAr: 'التعليل بالمفعول لأجله وتقييد الزمان والمكان بالمفعول فيه',
    nameEn: 'Accusative Teleological Purpose (Mafʿūl li-Ajlihi) & Ẓarf',
    formalFormula: 'V ∘ HeartMaṣdar_Acc(w) ⇒ Reason(w)  ∧  V ∘ TimePlace_Acc(z) ⇒ Ẓarf(z)',
    descriptionAr: 'المصدر القلبي المنصوب يبيّن علة الفعل، والظرف المنصوب يحدد زمانه أو مكانه.',
    classicalSource: 'شرح ابن عقيل · المفعول له والمفعول فيه',
  },
  {
    id: 'NAHW-12',
    pillar: 'NAHW',
    subBranchAr: 'الاستثناء',
    subBranchEn: 'Exception Algebra (Istithnāʾ)',
    nameAr: 'تقييد النطاق وإخراج المستثنى بأدوات الاستثناء',
    nameEn: 'Set-Exclusion Governance via إلا / غير / سوى',
    formalFormula: '∀x ∈ S : (x ≠ e ⇒ P(x))  via {إلا, غير, سوى}',
    descriptionAr: 'إخراج الاسم الواقع بعد «إلا» أو أخواتها من حكم ما قبلها بحسب التمام والإيجاب أو النفي.',
    classicalSource: 'ألفية ابن مالك · باب الاستثناء',
  },
  {
    id: 'NAHW-13',
    pillar: 'NAHW',
    subBranchAr: 'النداء والتوابع',
    subBranchEn: 'Vocative & Four Appositives (Tawābiʿ)',
    nameAr: 'أحكام النداء والتوابع الأربعة (النعت · العطف · التوكيد · البدل)',
    nameEn: 'Vocative Particle Governance & Case-Inheriting Modifiers',
    formalFormula: 'Nidāʾ(يا, m)  ∧  ∀t ∈ {Naʿt, ʿAṭf, Tawkīd, Badal} : Case(t) = Case(Head)',
    descriptionAr: 'يتبع النعت والعطف والتوكيد والبدل متبوعه في الإعراب، ويُبنى المنادى المفرد العلم على ما يرفع به.',
    classicalSource: 'ألفية ابن مالك · النداء والتوابع',
  },
  {
    id: 'NAHW-14',
    pillar: 'NAHW',
    subBranchAr: 'المبني للمجهول والممنوع من الصرف',
    subBranchEn: 'Passive Voice & Diptotes',
    nameAr: 'إسناد المبني للمجهول لنائب الفاعل وإعراب الممنوع من الصرف',
    nameEn: 'Passive Promotion (Nāʾib Fāʿil) & Diptote (Mamnūʿ min al-Ṣarf) Case Rules',
    formalFormula: 'Passive(فُعِلَ, Obj) ⇒ Nom(Obj)  ∧  Diptote(w) ⇒ ¬Tanwin(w) ∧ Gen(w)=Fatḥah',
    descriptionAr: 'يحذف الفاعل مع المبني للمجهول وينوب المفعول مرفوعاً، ويجرّ الممنوع من الصرف بالفتحة بلا تنوين.',
    classicalSource: 'قطر الندى · نائب الفاعل وما لا ينصرف',
  },

  // --- البلاغة (Balāghah: Maʿānī · Bayān · Badīʿ) ---
  {
    id: 'BAL-M01',
    pillar: 'BALAGHAH',
    subBranchAr: 'علم المعاني',
    subBranchEn: 'ʿIlm al-Maʿānī',
    nameAr: 'تمييز الخبر والإنشاء الطلبي',
    nameEn: 'Assertion (Khabar) vs Directive/Interrogative (Inshāʾ)',
    formalFormula: 'Illoc(U) ∈ {Khabar, Istifhām, Amr, Nahy, Tamannī, Nidāʾ}',
    descriptionAr: 'تحديد القوة الإنجازية للجملة العربية بين الإخبار والإنشاء (استفهام/أمر/نهي/نداء/تمنّ).',
    classicalSource: 'القزويني · تلخيص المفتاح · علم المعاني',
  },
  {
    id: 'BAL-M02',
    pillar: 'BALAGHAH',
    subBranchAr: 'علم المعاني',
    subBranchEn: 'ʿIlm al-Maʿānī',
    nameAr: 'أسلوب القصر والتخصيص المنطقي',
    nameEn: 'Restriction Algebra (Qaṣr via إنما / النفي والاستثناء)',
    formalFormula: 'Qaṣr(س, ص) ⇔ (∀ع : ص(ع) ↔ ع = س)',
    descriptionAr: 'القصر بـ«إنما» أو النفي و«إلا» يحوّل الحمل العادي إلى تكافؤ منطقي حصري.',
    classicalSource: 'عبد القاهر الجرجاني · دلائل الإعجاز · باب القصر',
  },
  {
    id: 'BAL-M03',
    pillar: 'BALAGHAH',
    subBranchAr: 'علم المعاني',
    subBranchEn: 'ʿIlm al-Maʿānī',
    nameAr: 'التقديم والتأخير لإفادة الاختصاص',
    nameEn: 'Fronting Focus (Taqdīm wa-Taʾkhīr)',
    formalFormula: 'Front(PP | Obj, Clause) ⇒ Focus(Fronted)',
    descriptionAr: 'تقديم الجار والمجرور أو المفعول على ما حقه التقديم يفيد الاهتمام والحصر.',
    classicalSource: 'دلائل الإعجاز · باب التقديم والتأخير',
  },
  {
    id: 'BAL-M04',
    pillar: 'BALAGHAH',
    subBranchAr: 'علم المعاني',
    subBranchEn: 'ʿIlm al-Maʿānī',
    nameAr: 'توازن الإيجاز والمساواة والإطناب',
    nameEn: 'MDL Semantic-to-Token Balance (Ījāz / Musāwāh / Iṭnāb)',
    formalFormula: 'ρ = |Roots_Unique| / |Tokens| ∈ [0.55, 0.90] ⇒ Musāwāh/Ījāz',
    descriptionAr: 'مقياس الكثافة الدلالية بين عدد الجذور المعنوية وحجم الألفاظ (الإيجاز والمساواة والإطناب).',
    classicalSource: 'السكاكي · مفتاح العلوم · الإيجاز والإطناب',
  },
  {
    id: 'BAL-M05',
    pillar: 'BALAGHAH',
    subBranchAr: 'علم المعاني',
    subBranchEn: 'ʿIlm al-Maʿānī',
    nameAr: 'الفصل والوصل بين الجمل المتعاطفة',
    nameEn: 'Asyndeton & Syndeton Cohesion (Al-Faṣl wal-Waṣl)',
    formalFormula: 'Kamāl_Ittiṣāl(C₁,C₂) ∨ Kamāl_Inqiṭāʿ(C₁,C₂) ⇒ Faṣl  else  Waṣl(و)',
    descriptionAr: 'ضبط مواضع عطف الجمل بالواو (الوصل) وتركه (الفصل) وفق التناسب الخبري والإنشائي.',
    classicalSource: 'عبد القاهر الجرجاني · دلائل الإعجاز · الفصل والوصل',
  },
  {
    id: 'BAL-M06',
    pillar: 'BALAGHAH',
    subBranchAr: 'علم المعاني',
    subBranchEn: 'ʿIlm al-Maʿānī',
    nameAr: 'أحوال المسند والمسند إليه (الذكر والحذف والتعريف والتنكير)',
    nameEn: 'Predicate/Subject Presence, Ellipsis & Definiteness Pragmatics',
    formalFormula: 'KnownContext(x) ⇒ Ellipsis_Eligible(x)  ∧  Def(x) ≠ Indef(x) Pragmatically',
    descriptionAr: 'مراعاة مقتضى الحال في ذكر المسند إليه أو حذفه، وتعريفه للعهد أو تنكيره للتعظيم أو العموم.',
    classicalSource: 'القزويني · تلخيص المفتاح · أحوال المسند إليه',
  },
  {
    id: 'BAL-B01',
    pillar: 'BALAGHAH',
    subBranchAr: 'علم البيان',
    subBranchEn: 'ʿIlm al-Bayān',
    nameAr: 'التشبيه البلاغي (المشبه والمشبه به)',
    nameEn: 'Simile Functor (Tashbīh)',
    formalFormula: 'Tashbīh(س, ص, أداة, وجه) ⇒ Sim(س, ص) via {كـ, مثل, كأن}',
    descriptionAr: 'إلحاق أمر بآخر في صفة مشتركة عبر أداة تشبيه (كـ/مثل/كأن) أو تشبيه بليغ.',
    classicalSource: 'عبد القاهر الجرجاني · أسرار البلاغة · باب التشبيه',
  },
  {
    id: 'BAL-B02',
    pillar: 'BALAGHAH',
    subBranchAr: 'علم البيان',
    subBranchEn: 'ʿIlm al-Bayān',
    nameAr: 'الاستعارة (إسناد فعل حيّ إلى معنى مجرد)',
    nameEn: 'Metaphorical Cross-Domain Predicate Transfer (Istiʿārah)',
    formalFormula: 'Verb_Animate(س_Abstract) ⇒ Istiʿārah_Makniyyah(س)',
    descriptionAr: 'نقل مسندٍ جذريّ من مجاله الحسي/العاقل إلى مسند إليه معنويّ توليداً للتصوير.',
    classicalSource: 'أسرار البلاغة · باب الاستعارة',
  },
  {
    id: 'BAL-B03',
    pillar: 'BALAGHAH',
    subBranchAr: 'علم البيان',
    subBranchEn: 'ʿIlm al-Bayān',
    nameAr: 'المجاز المرسل والكناية (العلاقات غير المشابهة واللزوم)',
    nameEn: 'Metonymy (Majāz Mursal) & Allusion (Kināyah)',
    formalFormula: 'Rel(Part, Whole | Cause, Effect) ⇒ Majāz_Mursal  ∧  Entails(Literal, Intended) ⇒ Kināyah',
    descriptionAr: 'المجاز المرسل لعلاقة غير المشابهة مع قرينة مانعة، والكناية لفظ أريد به لازم معناه مع جواز الأصلي.',
    classicalSource: 'تلخيص المفتاح · المجاز المرسل والكناية',
  },
  {
    id: 'BAL-D01',
    pillar: 'BALAGHAH',
    subBranchAr: 'علم البديع',
    subBranchEn: 'ʿIlm al-Badīʿ',
    nameAr: 'الطباق والمقابلة (طباق الإيجاب والسلب)',
    nameEn: 'Antithesis & Polarity Opposition (Ṭibāq / Muqābalah)',
    formalFormula: '(P ∧ ¬P) ∨ (Root₁ ⊥ Root₂) ⇒ Ṭibāq',
    descriptionAr: 'الجمع بين معنيين متقابلين بالإيجاب والتضاد أو بالإثبات والنفي في سياق واحد.',
    classicalSource: 'تلخيص المفتاح · المحسنات المعنوية',
  },
  {
    id: 'BAL-D02',
    pillar: 'BALAGHAH',
    subBranchAr: 'علم البديع',
    subBranchEn: 'ʿIlm al-Badīʿ',
    nameAr: 'الجناس والسجع الصوتي',
    nameEn: 'Root Paronomasia (Jinās) & Clause Cadence (Sajʿ)',
    formalFormula: '(w₁ ≠ w₂ ∧ Root(w₁) ≈ Root(w₂)) ⇒ Jinās  ∧  End(C₁) = End(C₂) ⇒ Sajʿ',
    descriptionAr: 'تقارب البنية الصامتية بين لفظين مختلفين (الجناس) وتوافق فواصل الجمل (السجع).',
    classicalSource: 'تلخيص المفتاح · المحسنات اللفظية',
  },
  {
    id: 'BAL-D03',
    pillar: 'BALAGHAH',
    subBranchAr: 'علم البديع',
    subBranchEn: 'ʿIlm al-Badīʿ',
    nameAr: 'التورية وحسن التعليل ومراعاة النظير',
    nameEn: 'Double Entendre (Tawriyah), Poetic Etiology & Semantic Affinity',
    formalFormula: 'DualSense(w) ⇒ Tawriyah  ∧  SharedSemanticField(w₁, w₂) ⇒ Murāʿāt_al_Naẓīr',
    descriptionAr: 'الجمع بين المعاني المتناسبة في مجال واحد، وإيراد لفظ ذي معنيين قريب وبعيد، أو تعليل أدبي لطيف.',
    classicalSource: 'تلخيص المفتاح · علم البديع',
  },

  // --- الفصاحة (Faṣāḥah: ALL 9 Classical Conditions — 3 Word + 6 Sentence) ---
  {
    id: 'FAS-W01',
    pillar: 'FASAHAH',
    subBranchAr: 'فصاحة الكلمة',
    subBranchEn: 'Word Eloquence (1/3)',
    nameAr: 'تباعد مخارج الحروف ونفي التنافر (مقياس الخليل)',
    nameEn: 'Al-Khalīl Makhārij Articulatory Distance (Anti-Tanāfur al-Ḥurūf)',
    formalFormula: '∀(c_i, c_{i+1}) ∈ w : Zone(c_i) = Throat ⇒ |p(c_i) - p(c_{i+1})| > 1',
    descriptionAr: 'خلو الكلمة من تتابع الحروف المتقاربة المخرج الحلقية الثقيلة كـ«الهعخع».',
    classicalSource: 'الخليل بن أحمد · كتاب العين · مخارج الحروف',
  },
  {
    id: 'FAS-W02',
    pillar: 'FASAHAH',
    subBranchAr: 'فصاحة الكلمة',
    subBranchEn: 'Word Eloquence (2/3)',
    nameAr: 'موافقة القياس الصرفي',
    nameEn: 'Conformity to Morphological Qiyās',
    formalFormula: 'Qiyās_Valid(w) ⇔ ¬Idghām_Violation(w) ∧ ¬Iʿlāl_Violation(w)',
    descriptionAr: 'سلامة بنية الكلمة من الشذوذ القياسي كفكّ الإدغام الواجب (الأجلل بدل الأجلّ).',
    classicalSource: 'ابن الأثير · المثل السائر · فصاحة المفرد',
  },
  {
    id: 'FAS-W03',
    pillar: 'FASAHAH',
    subBranchAr: 'فصاحة الكلمة',
    subBranchEn: 'Word Eloquence (3/3)',
    nameAr: 'سلامة البنية الصوتية ونفي الغرابة',
    nameEn: 'Phonotactic Clarity & Anti-Gharābah',
    formalFormula: 'Len(Consonants(w)) ∈ [1, 8] ∧ ¬IncompatibleCluster(w)',
    descriptionAr: 'خلو اللفظ من تجمعات صامتية متنافرة أو أطوال شاذة غير مأنوسة في القياس العربي.',
    classicalSource: 'تلخيص المفتاح · شروط فصاحة الكلمة',
  },
  {
    id: 'FAS-S01',
    pillar: 'FASAHAH',
    subBranchAr: 'فصاحة الكلام',
    subBranchEn: 'Sentence Eloquence (1/6)',
    nameAr: 'تآلف الكلمات ونفي تنافرها الموضعي',
    nameEn: 'Cross-Word Articulatory Harmony (Anti-Tanāfur al-Kalimāt)',
    formalFormula: 'Window_3(Tokens) : SharedConsonants(w_i, w_j) < HighClashThreshold',
    descriptionAr: 'نفي تتابع الكلمات ذات المخارج المتزاحمة والمتكررة كـ«قرب قبر حرب قبر».',
    classicalSource: 'الجاحظ · البيان والتبيين · تنافر الكلمات',
  },
  {
    id: 'FAS-S02',
    pillar: 'FASAHAH',
    subBranchAr: 'فصاحة الكلام',
    subBranchEn: 'Sentence Eloquence (2/6)',
    nameAr: 'خلو الكلام من ضعف التأليف',
    nameEn: 'Syntactic Integrity (Anti-Ḍaʿf al-Taʾlīf)',
    formalFormula: 'Defects(NAHW, U) = 0 ⇒ Salāmat_al_Taʾlīf(U)',
    descriptionAr: 'استقامة التركيب على قوانين النحو العربي المشهورة بلا اضطراب مطابقة أو عامل.',
    classicalSource: 'القزويني · الإيضاح في علوم البلاغة',
  },
  {
    id: 'FAS-S03',
    pillar: 'FASAHAH',
    subBranchAr: 'فصاحة الكلام',
    subBranchEn: 'Sentence Eloquence (3/6)',
    nameAr: 'نفي التعقيد اللفظي وسلامة الرتبة',
    nameEn: 'Anti-Verbal Entanglement (Taʿqīd Lafẓī)',
    formalFormula: 'Order(Governor, Governed) ∈ ValidProjectiveOrder',
    descriptionAr: 'خلو الكلام من التقديم والتأخير والفصل المخلّ الذي يخفي دلالة اللفظ على المعنى.',
    classicalSource: 'الإيضاح في علوم البلاغة · التعقيد اللفظي',
  },
  {
    id: 'FAS-S04',
    pillar: 'FASAHAH',
    subBranchAr: 'فصاحة الكلام',
    subBranchEn: 'Sentence Eloquence (4/6)',
    nameAr: 'نفي التعقيد المعنوي ووضوح الانتقال الدلالي',
    nameEn: 'Anti-Semantic Obscurity (Taʿqīd Maʿnawī)',
    formalFormula: 'Coherence(MeaningPath(Literal → Intended)) ≥ ClearThreshold',
    descriptionAr: 'وضوح الانتقال الذهني من المعنى الظاهر إلى المعنى المراد بلا لوازم بعيدة متكلّفة.',
    classicalSource: 'الإيضاح في علوم البلاغة · التعقيد المعنوي',
  },
  {
    id: 'FAS-S05',
    pillar: 'FASAHAH',
    subBranchAr: 'فصاحة الكلام',
    subBranchEn: 'Sentence Eloquence (5/6)',
    nameAr: 'نفي كثرة التكرار المخلّ',
    nameEn: 'Anti-Excessive Token Repetition (Kathrat al-Tikrār)',
    formalFormula: 'AdjacentRepeat(U) = 0 ∧ NonRhetoricalRepeatRatio(U) ≤ 0.35',
    descriptionAr: 'تجنب تكرار الألفاظ غير البلاغي بما يخل بسلاسة الأداء وجمال الإيقاع.',
    classicalSource: 'الإيضاح في علوم البلاغة · فصاحة الكلام',
  },
  {
    id: 'FAS-S06',
    pillar: 'FASAHAH',
    subBranchAr: 'فصاحة الكلام',
    subBranchEn: 'Sentence Eloquence (6/6)',
    nameAr: 'نفي تتابع الإضافات الثقيل',
    nameEn: 'Anti-Chained Genitive Stacking (Tatābuʿ al-Iḍāfāt)',
    formalFormula: 'MaxConsecutiveIdafahChain(U) ≤ 2',
    descriptionAr: 'تجنب توالي ثلاث إضافات فأكثر على نسق واحد ثقيل في اللفظ كـ«باب دار رجل قرية».',
    classicalSource: 'تلخيص المفتاح · تتابع الإضافات',
  },
];

// ============================================================================
// 2. AL-KHALĪL'S MAKHĀRIJ AL-ḤURŪF VOCAL-TRACT MANIFOLD (28 LETTERS)
// ============================================================================

interface LetterMakhraj {
  readonly zone: 0 | 1 | 2 | 3 | 4; // 0=Throat, 1=Uvular/Velar, 2=Palatal, 3=Alveolar/Dental, 4=Labial
  readonly point: number; // 1..15 ordered strictly from deep throat -> lips (Kitāb al-ʿAyn)
  readonly throat: boolean;
  readonly emphatic: boolean;
}

const MAKHARIJ_MAP: ReadonlyMap<string, LetterMakhraj> = new Map<string, LetterMakhraj>([
  // Zone 0: الحلق (Throat — deepest articulation)
  ['ء', { zone: 0, point: 1, throat: true, emphatic: false }],
  ['أ', { zone: 0, point: 1, throat: true, emphatic: false }],
  ['إ', { zone: 0, point: 1, throat: true, emphatic: false }],
  ['آ', { zone: 0, point: 1, throat: true, emphatic: false }],
  ['ؤ', { zone: 0, point: 1, throat: true, emphatic: false }],
  ['ئ', { zone: 0, point: 1, throat: true, emphatic: false }],
  ['ه', { zone: 0, point: 1, throat: true, emphatic: false }],
  ['ع', { zone: 0, point: 2, throat: true, emphatic: false }],
  ['ح', { zone: 0, point: 2, throat: true, emphatic: false }],
  ['غ', { zone: 0, point: 3, throat: true, emphatic: false }],
  ['خ', { zone: 0, point: 3, throat: true, emphatic: false }],

  // Zone 1: أقصى اللسان (Uvular / Velar)
  ['ق', { zone: 1, point: 4, throat: false, emphatic: true }],
  ['ك', { zone: 1, point: 5, throat: false, emphatic: false }],

  // Zone 2: وسط وحافة اللسان (Palatal / Lateral Emphatic)
  ['ج', { zone: 2, point: 6, throat: false, emphatic: false }],
  ['ش', { zone: 2, point: 6, throat: false, emphatic: false }],
  ['ي', { zone: 2, point: 6, throat: false, emphatic: false }],
  ['ى', { zone: 2, point: 6, throat: false, emphatic: false }],
  ['ض', { zone: 2, point: 7, throat: false, emphatic: true }],

  // Zone 3: طرف اللسان (Alveolar / Dental / Interdental)
  ['ل', { zone: 3, point: 8, throat: false, emphatic: false }],
  ['ن', { zone: 3, point: 9, throat: false, emphatic: false }],
  ['ر', { zone: 3, point: 10, throat: false, emphatic: false }],
  ['ط', { zone: 3, point: 11, throat: false, emphatic: true }],
  ['د', { zone: 3, point: 11, throat: false, emphatic: false }],
  ['ت', { zone: 3, point: 11, throat: false, emphatic: false }],
  ['ة', { zone: 3, point: 11, throat: false, emphatic: false }],
  ['ص', { zone: 3, point: 12, throat: false, emphatic: true }],
  ['ز', { zone: 3, point: 12, throat: false, emphatic: false }],
  ['س', { zone: 3, point: 12, throat: false, emphatic: false }],
  ['ظ', { zone: 3, point: 13, throat: false, emphatic: true }],
  ['ذ', { zone: 3, point: 13, throat: false, emphatic: false }],
  ['ث', { zone: 3, point: 13, throat: false, emphatic: false }],

  // Zone 4: الشفتان (Labial)
  ['ف', { zone: 4, point: 14, throat: false, emphatic: false }],
  ['ب', { zone: 4, point: 15, throat: false, emphatic: false }],
  ['م', { zone: 4, point: 15, throat: false, emphatic: false }],
  ['و', { zone: 4, point: 15, throat: false, emphatic: false }],
]);

// ============================================================================
// 3. ZERO-REGEX ARABIC CHARACTER & FINITE CLOSED-CLASS PARTICLE ALGEBRA
// ============================================================================

const ARABIC_PREPOSITIONS = new Set(['في', 'من', 'الى', 'إلى', 'على', 'عن', 'حتى', 'منذ', 'مذ', 'رب']);
const KANA_SISTERS = new Set(['كان', 'كانت', 'يكون', 'تكون', 'اصبح', 'أصبح', 'امسى', 'أمسى', 'ظل', 'بات', 'صار', 'ليس', 'ليست']);
const INNA_SISTERS = new Set(['ان', 'إن', 'أن', 'كان', 'كأن', 'لكن', 'ليت', 'لعل']);
const INNA_STRICT = new Set(['إن', 'إنّ', 'أنّ', 'كأن', 'كأنّ', 'لكن', 'لكنّ', 'ليت', 'لعل', 'لعلّ']);
const JAZIM_PARTICLES = new Set(['لم', 'لما', 'لمّا']);
const NASIB_PARTICLES = new Set(['لن', 'كي', 'لكي']);
const SHART_PARTICLES = new Set(['ان', 'إن', 'اذا', 'إذا', 'لو', 'لولا', 'متى', 'مهما', 'اينما', 'أينما']);
const INSHA_INTERROGATIVES = new Set(['هل', 'كيف', 'اين', 'أين', 'متى', 'لماذا', 'ما', 'ماذا', 'كم', 'اي', 'أي']);
const INSHA_VOCATIVES = new Set(['يا', 'ايا', 'أيا', 'هيا']);
const INSHA_WISH = new Set(['ليت', 'لعل']);
const NEGATION_PARTICLES = new Set(['لا', 'ما', 'لم', 'لن', 'ليس', 'ليست', 'غير']);
const TASHBIH_WORDS = new Set(['مثل', 'كمثل', 'شبه', 'كأن', 'كأنّ', 'يشبه', 'تشبه', 'يماثل', 'تماثل']);
const FUNCTION_STOPWORDS = new Set([
  'في', 'من', 'الى', 'إلى', 'على', 'عن', 'مع', 'بين', 'عند', 'هو', 'هي', 'هم', 'هن', 'انا', 'أنا', 'نحن',
  'انت', 'أنت', 'هذا', 'هذه', 'ذلك', 'تلك', 'الذي', 'التي', 'الذين', 'و', 'ف', 'ثم', 'او', 'أو', 'بل', 'لكن',
  'ان', 'إن', 'أن', 'إنما', 'انما', 'إلا', 'الا', 'ما', 'لا', 'لم', 'لن', 'قد', 'لقد', 'كان', 'كانت', 'ليس',
  'ليست', 'هل', 'كيف', 'اين', 'أين', 'متى', 'إذا', 'اذا', 'لو', 'يا', 'مثل', 'كأن', 'كل', 'بعض',
]);

// Algorithmic cross-domain indicators for Istiʿārah (metaphor): vital/cognitive roots vs abstract/inanimate nouns
const VITAL_ANIMACY_ROOTS = new Set([
  'ه-د-ي', 'ن-ط-ق', 'ب-س-م', 'ض-ح-ك', 'ب-ك-ي', 'ن-ا-م', 'ن-و-م', 'ي-ق-ظ',
  'غ-ض-ب', 'ف-ر-ح', 'ح-ز-ن', 'ص-ر-خ', 'ه-م-س', 'غ-ن-ي', 'ش-ه-د', 'ح-ي-ي',
  'م-و-ت', 'أ-ك-ل', 'ش-ر-ب', 'ز-أ-ر', 'ع-ان-ق', 'ع-ن-ق', 'ن-ب-ض', 'ت-ن-ف-س',
]);
const ABSTRACT_OR_INANIMATE_STEMS = new Set([
  'علم', 'نور', 'حق', 'عدل', 'صباح', 'ليل', 'فجر', 'شمس', 'قمر', 'زمن', 'وقت',
  'دهر', 'بحر', 'ريح', 'سحاب', 'مطر', 'ارض', 'سماء', 'كتاب', 'قلم', 'حرف',
  'كلمة', 'فكر', 'عقل', 'عقول', 'امل', 'أمل', 'حياة', 'موت', 'ظلم', 'جهل', 'حكمة',
]);

function isDiacriticCode(code: number): boolean {
  return (code >= 0x064b && code <= 0x065f) || code === 0x0670 || code === 0x0640;
}

function isArabicLetterCode(code: number): boolean {
  return (code >= 0x0621 && code <= 0x063a) || (code >= 0x0641 && code <= 0x064a);
}

function isTanwinCode(code: number): boolean {
  return code === 0x064b || code === 0x064c || code === 0x064d;
}

export function stripArabicDiacriticsZeroRegex(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (!isDiacriticCode(code)) {
      out += text[i];
    }
  }
  return out;
}

export function normalizeArabicCharZeroRegex(ch: string): string {
  if (ch === 'أ' || ch === 'إ' || ch === 'آ' || ch === 'ٱ') return 'ا';
  if (ch === 'ى') return 'ي';
  return ch;
}

export function normalizeArabicTokenZeroRegex(token: string): string {
  const bare = stripArabicDiacriticsZeroRegex(token);
  let out = '';
  for (let i = 0; i < bare.length; i++) {
    const code = bare.charCodeAt(i);
    if (isArabicLetterCode(code)) {
      out += normalizeArabicCharZeroRegex(bare[i]);
    }
  }
  return out;
}

export interface ArabicSurfaceToken {
  readonly raw: string;
  readonly bare: string;
  readonly norm: string;
  readonly hasTanwin: boolean;
  readonly hasDefiniteAl: boolean;
  readonly hasShadda: boolean;
  readonly endsWithTaMarbuta: boolean;
  readonly index: number;
}

export function tokenizeArabicZeroRegex(text: string): ArabicSurfaceToken[] {
  const tokens: ArabicSurfaceToken[] = [];
  let current = '';
  const flush = () => {
    if (!current) return;
    let hasArabic = false;
    let hasTanwin = false;
    let hasShadda = false;
    for (let i = 0; i < current.length; i++) {
      const code = current.charCodeAt(i);
      if (isArabicLetterCode(code)) hasArabic = true;
      if (isTanwinCode(code)) hasTanwin = true;
      if (code === 0x0651) hasShadda = true;
    }
    if (hasArabic) {
      const bare = stripArabicDiacriticsZeroRegex(current);
      const norm = normalizeArabicTokenZeroRegex(current);
      const hasDefiniteAl =
        bare.startsWith('ال') && bare.length >= 4
          ? true
          : (bare.startsWith('وال') || bare.startsWith('فال') || bare.startsWith('بال') || bare.startsWith('كال') || bare.startsWith('لل')) &&
            bare.length >= 5;
      tokens.push({
        raw: current,
        bare,
        norm,
        hasTanwin,
        hasDefiniteAl,
        hasShadda,
        endsWithTaMarbuta: bare.endsWith('ة'),
        index: tokens.length,
      });
    }
    current = '';
  };

  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (isArabicLetterCode(code) || isDiacriticCode(code)) {
      current += text[i];
    } else {
      flush();
    }
  }
  flush();
  return tokens;
}

function splitArabicClausesZeroRegex(text: string): string[] {
  const clauses: string[] = [];
  let buf = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '،' || ch === ',' || ch === '.' || ch === '؛' || ch === ';' || ch === '!' || ch === '؟' || ch === '?' || ch === '\n') {
      const trimmed = buf.trim();
      if (trimmed.length > 0) clauses.push(trimmed);
      buf = '';
    } else {
      buf += ch;
    }
  }
  const tail = buf.trim();
  if (tail.length > 0) clauses.push(tail);
  return clauses;
}

function stripLeadingCliticsAndAl(bare: string): string {
  let s = bare;
  if (s.length >= 5 && (s.startsWith('وال') || s.startsWith('فال') || s.startsWith('بال') || s.startsWith('كال'))) {
    s = s.slice(3);
  } else if (s.length >= 4 && s.startsWith('ال')) {
    s = s.slice(2);
  } else if (s.length >= 4 && (s.startsWith('لل'))) {
    s = s.slice(2);
  } else if (s.length >= 4 && (s[0] === 'و' || s[0] === 'ف' || s[0] === 'ب' || s[0] === 'ك' || s[0] === 'ل')) {
    const rest = s.slice(1);
    if (rest.startsWith('ال') && rest.length >= 4) {
      s = rest.slice(2);
    } else if (s[0] === 'و' && s.length >= 4 && !FUNCTION_STOPWORDS.has(normalizeArabicTokenZeroRegex(s))) {
      // Keep waw only if it looks like a waw-initial root word (e.g. وقت، وعد، وصف)
      const normRest = normalizeArabicTokenZeroRegex(rest);
      if (normRest.length >= 3 && (FUNCTION_STOPWORDS.has(normRest) || rest.startsWith('لا') || rest.startsWith('قد'))) {
        s = rest;
      }
    }
  }
  return s;
}

/**
 * Pure algorithmic consonant skeleton / root approximation (when verb/participle FST
 * returns null for an open-world noun). Zero-regex, pure Arabic morphological stripping.
 */
function extractArabicRootOrSkeleton(token: ArabicSurfaceToken): {
  readonly root: string | null;
  readonly kind: 'VERB' | 'PARTICIPLE' | 'NOMINAL' | 'PARTICLE';
  readonly form?: string;
} {
  if (FUNCTION_STOPWORDS.has(token.norm) || ARABIC_PREPOSITIONS.has(token.norm)) {
    return { root: null, kind: 'PARTICLE' };
  }

  // Strip leading conjunction waw/fa when analyzing verbs
  let probe = token.bare;
  if (probe.length >= 4 && (probe[0] === 'و' || probe[0] === 'ف') && (probe[1] === 'ي' || probe[1] === 'ت' || probe[1] === 'ن' || probe[1] === 'أ' || probe[1] === 'ا')) {
    probe = probe.slice(1);
  }

  const verbDecomp = decomposeArabicVerb(probe);
  if (verbDecomp && !token.hasDefiniteAl && !token.hasTanwin && !token.endsWithTaMarbuta) {
    return { root: verbDecomp.root, kind: 'VERB', form: verbDecomp.form };
  }

  const partDecomp = decomposeArabicParticiple(token.bare);
  if (partDecomp) {
    return { root: partDecomp.root, kind: 'PARTICIPLE', form: partDecomp.form };
  }

  // Algorithmic nominal triliteral skeleton extraction (strip prefixes/suffixes/long vowels)
  let stem = stripLeadingCliticsAndAl(token.bare);
  if (stem.endsWith('ة')) stem = stem.slice(0, -1);
  if (stem.length >= 5 && (stem.endsWith('ون') || stem.endsWith('ين') || stem.endsWith('ان') || stem.endsWith('ات'))) {
    stem = stem.slice(0, -2);
  }
  if (stem.length >= 4 && (stem.endsWith('ها') || stem.endsWith('هم') || stem.endsWith('هن') || stem.endsWith('كم'))) {
    stem = stem.slice(0, -2);
  }
  if (stem.length === 4 && (stem.startsWith('م') || stem.startsWith('ت') || stem.startsWith('أ') || stem.startsWith('ا'))) {
    const inner = stem.slice(1);
    if (inner.length === 3) {
      return { root: `${inner[0]}-${inner[1]}-${inner[2]}`, kind: 'NOMINAL' };
    }
  }
  // Remove weak medial/long vowels if > 3 letters (e.g., عقول -> ع-ق-ل، كتاب -> ك-ت-ب، نظيف -> ن-ظ-ف)
  if (stem.length > 3) {
    let reduced = '';
    for (let i = 0; i < stem.length; i++) {
      const ch = stem[i];
      if ((ch === 'ا' || ch === 'و' || ch === 'ي') && i > 0 && reduced.length + (stem.length - i - 1) >= 3) {
        continue;
      }
      reduced += ch;
    }
    stem = reduced;
  }
  if (stem.length === 3) {
    return { root: `${stem[0]}-${stem[1]}-${stem[2]}`, kind: 'NOMINAL' };
  }
  if (stem.length === 2 && token.hasShadda) {
    return { root: `${stem[0]}-${stem[1]}-${stem[1]}`, kind: 'NOMINAL' };
  }
  return { root: stem.length >= 3 ? `${stem[0]}-${stem[1]}-${stem[2]}` : null, kind: 'NOMINAL' };
}

function getConsonantSet(bare: string): Set<string> {
  const stem = stripLeadingCliticsAndAl(bare);
  const set = new Set<string>();
  for (let i = 0; i < stem.length; i++) {
    const ch = stem[i];
    if (ch !== 'ا' && ch !== 'ة' && MAKHARIJ_MAP.has(ch)) {
      set.add(ch);
    }
  }
  return set;
}

// ============================================================================
// 4. AL-KHALĪL MAKHĀRIJ ARTICULATORY ANALYZER (FAS-W01 & FAS-S01)
// ============================================================================

export function analyzeMakharijProfile(tokens: readonly ArabicSurfaceToken[]): MakharijProfile {
  let analyzedLetters = 0;
  let adjacentPairs = 0;
  let totalDistance = 0;
  let tanafurLetterCount = 0;
  const tanafurWords: string[] = [];

  for (const tok of tokens) {
    const stem = stripLeadingCliticsAndAl(tok.bare);
    const coords: Array<{ ch: string; m: LetterMakhraj }> = [];
    for (let i = 0; i < stem.length; i++) {
      const ch = stem[i];
      const m = MAKHARIJ_MAP.get(ch);
      if (m) {
        coords.push({ ch, m });
        analyzedLetters++;
      }
    }

    let wordThroatClashes = 0;
    let consecutiveThroat = 0;
    let maxConsecutiveThroat = 0;

    for (let i = 0; i < coords.length; i++) {
      if (coords[i].m.throat) {
        consecutiveThroat++;
        if (consecutiveThroat > maxConsecutiveThroat) maxConsecutiveThroat = consecutiveThroat;
      } else {
        consecutiveThroat = 0;
      }

      if (i + 1 < coords.length) {
        const a = coords[i];
        const b = coords[i + 1];
        if (a.ch !== b.ch) {
          const dist = Math.abs(a.m.point - b.m.point);
          totalDistance += dist;
          adjacentPairs++;
          // Al-Khalīl's Law: adjacent DISTINCT throat letters within distance <= 1 (e.g. ه-ع, ع-ح, ع-خ, خ-غ, ح-ه)
          // or adjacent distinct uvular/velar clash (ق-ك, ك-ق)
          if (a.m.throat && b.m.throat && dist <= 1) {
            wordThroatClashes++;
          } else if (a.m.zone === 1 && b.m.zone === 1 && dist === 1) {
            wordThroatClashes++;
          } else if (a.m.emphatic && b.m.emphatic && a.m.zone === b.m.zone && dist <= 1) {
            wordThroatClashes++;
          }
        }
      }
    }

    // Classic Kitāb al-ʿAyn / Faṣāḥah threshold: >=2 throat/uvular clashes OR >=3 consecutive throat letters (e.g. الهعخع)
    if (wordThroatClashes >= 2 || maxConsecutiveThroat >= 3) {
      tanafurLetterCount += Math.max(1, wordThroatClashes);
      tanafurWords.push(tok.raw);
    }
  }

  // Sentence-level Tanāfur al-Kalimāt (e.g. "وليس قرب قبر حرب قبر"):
  // Measure high consonant-set overlap + repeated heavy articulations across a 4-word sliding window
  let tanafurWordClusterCount = 0;
  const contentTokens = tokens.filter((t) => !FUNCTION_STOPWORDS.has(t.norm) && stripLeadingCliticsAndAl(t.bare).length >= 3);
  for (let i = 0; i < contentTokens.length; i++) {
    const setA = getConsonantSet(contentTokens[i].bare);
    if (setA.size < 2) continue;
    let nearMatches = 0;
    for (let j = i + 1; j < Math.min(contentTokens.length, i + 4); j++) {
      const setB = getConsonantSet(contentTokens[j].bare);
      let shared = 0;
      for (const ch of setA) {
        if (setB.has(ch)) shared++;
      }
      if (shared >= 2 && shared / Math.max(setA.size, setB.size) >= 0.65) {
        nearMatches++;
      }
    }
    if (nearMatches >= 2) {
      tanafurWordClusterCount++;
    }
  }

  const avgDist = adjacentPairs > 0 ? Number((totalDistance / adjacentPairs).toFixed(2)) : 5.0;
  // Optimal Classical Arabic avg articulatory distance is around 4.0..8.5 across throat/tongue/lips
  let harmony = 100;
  if (avgDist < 3.0) {
    harmony -= Math.round((3.0 - avgDist) * 14);
  }
  harmony -= tanafurLetterCount * 24;
  harmony -= tanafurWordClusterCount * 22;
  harmony = Math.max(5, Math.min(100, harmony));

  return {
    analyzedLetters,
    adjacentPairs,
    avgArticulatoryDistance: avgDist,
    tanafurLetterCount,
    tanafurWords,
    tanafurWordClusterCount,
    harmonyScore: harmony,
  };
}

// ============================================================================
// 5. SARF / NAHW / BALAGHAH / FASAHAH ALGEBRAIC CHECKS
// ============================================================================

/**
 * Detects unlawful unfused doubled elative/prefix forms (مخالفة القياس في الإدغام),
 * e.g. "الأجلل" -> "الأجلّ", "الأشدد" -> "الأشدّ", "الأعزز" -> "الأعزّ", "الأحبب" -> "الأحبّ".
 */
function detectIdghamViolation(tok: ArabicSurfaceToken): { violated: boolean; repaired?: string } {
  const bare = tok.bare;
  const hasAl = bare.startsWith('ال');
  const hasWaAl = bare.startsWith('وال');
  const prefix = hasWaAl ? 'وال' : hasAl ? 'ال' : '';
  const body = prefix ? bare.slice(prefix.length) : bare;

  // Pattern أ + C1 + C2 + C2 (4 letters, starts with أ/ا, last two identical consonants, not preceded by jussive)
  if (
    body.length === 4 &&
    (body[0] === 'أ' || body[0] === 'ا') &&
    body[2] === body[3] &&
    isArabicLetterCode(body.charCodeAt(2)) &&
    body[2] !== 'ا' &&
    body[2] !== 'ي' &&
    body[2] !== 'و'
  ) {
    const repaired = `${prefix}${body.slice(0, 3)}\u0651`;
    return { violated: true, repaired };
  }
  return { violated: false };
}

/**
 * Detects raw uncontracted hollow Form I past (e.g. قَوَلَ -> قَالَ, بَيَعَ -> بَاعَ).
 */
function detectHollowIlalViolation(tok: ArabicSurfaceToken): { violated: boolean; repaired?: string } {
  const raw = tok.raw;
  // Explicit diacritized C1 + fatḥa + و/ي + fatḥa + C3 + fatḥa
  if (raw.length === 6) {
    const c1 = raw[0];
    const v1 = raw[1];
    const c2 = raw[2];
    const v2 = raw[3];
    const c3 = raw[4];
    const v3 = raw[5];
    if (
      isArabicLetterCode(c1.charCodeAt(0)) &&
      v1 === '\u064e' &&
      (c2 === 'و' || c2 === 'ي') &&
      v2 === '\u064e' &&
      isArabicLetterCode(c3.charCodeAt(0)) &&
      v3 === '\u064e'
    ) {
      return { violated: true, repaired: `${c1}\u064eا${c3}\u064e` };
    }
  }
  return { violated: false };
}

function isLikelyImperfectVerb(tok: ArabicSurfaceToken): boolean {
  if (tok.hasDefiniteAl || tok.hasTanwin || tok.endsWithTaMarbuta) return false;
  if (tok.bare.length < 3) return false;
  const first = tok.bare[0];
  if (first !== 'ي' && first !== 'ت' && first !== 'أ' && first !== 'ن') return false;
  const dec = decomposeArabicVerb(tok.bare);
  if (dec && dec.tense === 'present') {
    return true;
  }
  // Heuristic for open-world imperfect verb: 4-letter starts with ي/ت/ن not in stopwords
  return (first === 'ي' || first === 'ت') && tok.bare.length >= 4 && !FUNCTION_STOPWORDS.has(tok.norm);
}

function isLikelyPastVerb(tok: ArabicSurfaceToken): boolean {
  if (tok.hasDefiniteAl || tok.hasTanwin || tok.endsWithTaMarbuta) return false;
  const dec = decomposeArabicVerb(tok.bare);
  if (dec && dec.tense === 'past') return true;
  return false;
}

function isLikelyFeminineNominal(tok: ArabicSurfaceToken): boolean {
  if (tok.endsWithTaMarbuta) return true;
  const stem = stripLeadingCliticsAndAl(tok.bare);
  return stem === 'شمس' || stem === 'أرض' || stem === 'ارض' || stem === 'نار' || stem === 'عين' || stem === 'يد' || stem === 'دار';
}

function isLikelyAdjectivalPredicate(tok: ArabicSurfaceToken): boolean {
  if (tok.hasDefiniteAl) return false;
  if (FUNCTION_STOPWORDS.has(tok.norm) || ARABIC_PREPOSITIONS.has(tok.norm)) return false;
  if (decomposeArabicParticiple(tok.bare)) return true;
  // Classic faʿīl / mafʿūl / fāʿil / mu- participle pattern checks (zero-regex)
  const stem = tok.endsWithTaMarbuta ? tok.bare.slice(0, -1) : tok.bare;
  if (stem.length === 4 && stem[2] === 'ي') return true; // فَعِيل (نظيف، جميل، كبير، قريب)
  if (stem.length === 4 && stem[1] === 'ا') return true; // فَاعِل (عالم، صادق، بارد، واسع)
  if (stem.length === 5 && stem[0] === 'م' && stem[3] === 'و') return true; // مَفْعُول (مفتوح، مغلق، مكتوب)
  if (stem.length >= 4 && stem[0] === 'م') return true; // مُفْتَعِل / مُفَعَّل (مجتهد، مرتب، منظم)
  return false;
}

function toggleAdjectiveGender(tok: ArabicSurfaceToken, targetFem: boolean): string {
  if (targetFem) {
    return tok.endsWithTaMarbuta ? tok.raw : `${tok.raw}ة`;
  }
  return tok.endsWithTaMarbuta ? tok.raw.slice(0, -1) : tok.raw;
}

function isRootPairAntonyms(wordA: string, wordB: string): boolean {
  const normA = normalizeArabicTokenZeroRegex(stripLeadingCliticsAndAl(wordA));
  const normB = normalizeArabicTokenZeroRegex(stripLeadingCliticsAndAl(wordB));
  if (!normA || !normB || normA === normB) return false;

  for (const pair of V7_STATE_ANTONYM_PAIRS) {
    const posSet = new Set(pair.positiveAliases.map((a) => normalizeArabicTokenZeroRegex(a)));
    const negSet = new Set(pair.negativeAliases.map((a) => normalizeArabicTokenZeroRegex(a)));
    if ((posSet.has(normA) && negSet.has(normB)) || (posSet.has(normB) && negSet.has(normA))) {
      return true;
    }
  }

  // Classical Arabic universal conceptual oppositions (finite semantic polarity pairs)
  const classicPairs: ReadonlyArray<readonly [string, string]> = [
    ['علم', 'جهل'],
    ['نور', 'ظلام'],
    ['نور', 'ظلمة'],
    ['حق', 'باطل'],
    ['عدل', 'ظلم'],
    ['صدق', 'كذب'],
    ['خير', 'شر'],
    ['ليل', 'نهار'],
    ['حياة', 'موت'],
    ['قريب', 'بعيد'],
    ['كبير', 'صغير'],
    ['قوي', 'ضعيف'],
    ['سريع', 'بطيء'],
    ['سهل', 'صعب'],
    ['عالم', 'جاهل'],
  ];
  for (const [p, q] of classicPairs) {
    const np = normalizeArabicTokenZeroRegex(p);
    const nq = normalizeArabicTokenZeroRegex(q);
    if ((normA === np && normB === nq) || (normA === nq && normB === np)) {
      return true;
    }
  }
  return false;
}

// ============================================================================
// 6. MAIN 4-PILLAR ANALYSIS ENGINE
// ============================================================================

export function analyzeArabicFourPillars(
  text: string,
  customWebRules: readonly WebAcquiredArabicRule[] = []
): FourPillarAnalysisReport {
  const trimmed = text.trim();
  const tokens = tokenizeArabicZeroRegex(trimmed);
  const clauses = splitArabicClausesZeroRegex(trimmed);
  const tokenAnalyses = tokens.map((t) => ({ tok: t, morph: extractArabicRootOrSkeleton(t) }));

  const findingsByPillar: Record<ArabicRulePillar, FourPillarRuleFinding[]> = {
    SARF: [],
    NAHW: [],
    BALAGHAH: [],
    FASAHAH: [],
  };
  const balaghahDevices: BalaghahDeviceHit[] = [];

  const uniqueRoots = new Set<string>();
  let verbCount = 0;
  let participleCount = 0;
  let derivedFormCount = 0;
  let idghamDefects = 0;
  let ilalDefects = 0;
  let tanwinDefects = 0;

  // -------------------------------------------------------------------------
  // PILLAR 1: الصرف (ṢARF)
  // -------------------------------------------------------------------------
  for (const item of tokenAnalyses) {
    const { tok, morph } = item;
    if (morph.root) uniqueRoots.add(morph.root);
    if (morph.kind === 'VERB') {
      verbCount++;
      if (morph.form && morph.form !== 'I') derivedFormCount++;
    }
    if (morph.kind === 'PARTICIPLE') participleCount++;

    // SARF-02: Idghām violation
    const idg = detectIdghamViolation(tok);
    if (idg.violated) {
      idghamDefects++;
      findingsByPillar.SARF.push({
        ruleId: 'SARF-02',
        pillar: 'SARF',
        status: 'DEFECT',
        titleAr: 'مخالفة القياس في الإدغام',
        titleEn: 'Idghām Gemination Violation',
        formalNotation: `Idghām(${tok.raw}) → ${idg.repaired}`,
        evidence: tok.raw,
        explanationAr: `فُكّ الإدغام الواجب في «${tok.raw}»؛ والقياس الصرفي يوجب الإدغام لتصير «${idg.repaired}».`,
        suggestionAr: idg.repaired,
      });
    }

    // SARF-03: Definite Al + Tanwīn clash OR Verb + Tanwīn
    if (tok.hasDefiniteAl && tok.hasTanwin) {
      tanwinDefects++;
      const fixed = stripArabicDiacriticsZeroRegex(tok.raw);
      findingsByPillar.SARF.push({
        ruleId: 'SARF-03',
        pillar: 'SARF',
        status: 'DEFECT',
        titleAr: 'اجتماع أل التعريف والتنوين',
        titleEn: 'Definite Al + Tanwīn Collision',
        formalNotation: `¬(Def(${tok.bare}) ∧ Tanwin(${tok.raw}))`,
        evidence: tok.raw,
        explanationAr: `اجتمع «أل» والتنوين في «${tok.raw}»، وهما متمانعان في العربية القياسية.`,
        suggestionAr: fixed,
      });
    }

    // SARF-07: Raw uncontracted hollow verb
    const ilal = detectHollowIlalViolation(tok);
    if (ilal.violated) {
      ilalDefects++;
      findingsByPillar.SARF.push({
        ruleId: 'SARF-07',
        pillar: 'SARF',
        status: 'DEFECT',
        titleAr: 'ترك الإعلال بالقلب الواجب',
        titleEn: 'Uncontracted Hollow Radical (Iʿlāl Violation)',
        formalNotation: `Iʿlāl(${tok.raw}) → ${ilal.repaired}`,
        evidence: tok.raw,
        explanationAr: `تحرّك حرف العلة وانفتح ما قبله في «${tok.raw}» فوجب قلبه ألفاً: «${ilal.repaired}».`,
        suggestionAr: ilal.repaired,
      });
    }
  }

  if (uniqueRoots.size > 0) {
    findingsByPillar.SARF.push({
      ruleId: 'SARF-01',
      pillar: 'SARF',
      status: 'PASS',
      titleAr: 'انتظام الميزان الصرفي الثلاثي',
      titleEn: 'Triliteral Root-Pattern FST Grounding',
      formalNotation: `|Roots| = ${uniqueRoots.size} {${Array.from(uniqueRoots).slice(0, 6).join(', ')}}`,
      evidence: Array.from(uniqueRoots).slice(0, 6).join(' · '),
      explanationAr: `تم ردّ الألفاظ المتصرفة إلى ${uniqueRoots.size} جذراً عربياً عبر الميزان الصرفي القياسي.`,
    });
  }
  if (derivedFormCount > 0) {
    findingsByPillar.SARF.push({
      ruleId: 'SARF-04',
      pillar: 'SARF',
      status: 'PASS',
      titleAr: 'توظيف الأوزان المزيدة',
      titleEn: 'Derived Verb Forms Active',
      formalNotation: `DerivedForms = ${derivedFormCount}`,
      evidence: `${derivedFormCount} فعل مزيد`,
      explanationAr: 'استُعملت أوزان مزيدة ذات دلالات تعدية أو مطاوعة منتظمة.',
    });
  }
  if (participleCount > 0) {
    findingsByPillar.SARF.push({
      ruleId: 'SARF-05',
      pillar: 'SARF',
      status: 'PASS',
      titleAr: 'اشتقاق المشتقات القياسية',
      titleEn: 'Standard Participles Derived',
      formalNotation: `Participles = ${participleCount}`,
      evidence: `${participleCount} مشتق قياسي`,
      explanationAr: 'وردت مشتقات قياسية (اسم فاعل/مفعول/صفة) موافقة للميزان الصرفي.',
    });
  }

  // -------------------------------------------------------------------------
  // PILLAR 2: النحو (NAḤW)
  // -------------------------------------------------------------------------
  let nahwDefects = 0;

  // NAHW-01: Predication completeness (at least 2 tokens forming V+S or S+P)
  if (tokens.length >= 2) {
    findingsByPillar.NAHW.push({
      ruleId: 'NAHW-01',
      pillar: 'NAHW',
      status: 'PASS',
      titleAr: 'اكتمال الإسناد الأساسي',
      titleEn: 'Core Predication Structure',
      formalNotation: verbCount > 0 ? 'Jumla_Fiʿliyyah(Fiʿl, Fāʿil)' : 'Jumla_Ismiyyah(Mubtadaʾ, Khabar)',
      evidence: verbCount > 0 ? 'بنية فعلية مكتملة الإسناد' : 'بنية اسمية مكتملة الإسناد',
      explanationAr: verbCount > 0 ? 'تشتمل العبارة على إسناد فعلي مكتمل الركنين.' : 'تشتمل العبارة على إسناد اسمي من مبتدأ وخبر.',
    });
  }

  for (let i = 0; i < tokens.length; i++) {
    const cur = tokens[i];
    const next = i + 1 < tokens.length ? tokens[i + 1] : null;

    // NAHW-02: Nawāsikh detection
    if (KANA_SISTERS.has(cur.norm) || INNA_STRICT.has(cur.raw) || cur.bare === 'إن' || cur.bare === 'كأن' || cur.bare === 'لعل' || cur.bare === 'ليت') {
      findingsByPillar.NAHW.push({
        ruleId: 'NAHW-02',
        pillar: 'NAHW',
        status: 'PASS',
        titleAr: 'إعمال النواسخ النحوية',
        titleEn: 'Nawāsikh Governor Active',
        formalNotation: KANA_SISTERS.has(cur.norm) ? `Kāna(${cur.raw}) : Nom → Acc` : `Inna(${cur.raw}) : Acc → Nom`,
        evidence: next ? `${cur.raw} ${next.raw}` : cur.raw,
        explanationAr: `يعمل الناسخ «${cur.raw}» في ركني الجملة الاسمية وفق نظام العوامل.`,
      });
    }

    // NAHW-03: Preposition followed by verb check
    if (ARABIC_PREPOSITIONS.has(cur.norm) && next) {
      if (isLikelyPastVerb(next) && !next.hasDefiniteAl) {
        nahwDefects++;
        findingsByPillar.NAHW.push({
          ruleId: 'NAHW-03',
          pillar: 'NAHW',
          status: 'DEFECT',
          titleAr: 'دخول حرف الجر على فعل صريح',
          titleEn: 'Preposition Governing Finite Verb',
          formalNotation: `¬(Ḥarf_Jarr(${cur.raw}) ∘ Fiʿl(${next.raw}))`,
          evidence: `${cur.raw} ${next.raw}`,
          explanationAr: `حرف الجر «${cur.raw}» يختص بالأسماء ولا يباشر الفعل الماضي «${next.raw}» بلا مصدر مؤول.`,
        });
      } else {
        findingsByPillar.NAHW.push({
          ruleId: 'NAHW-03',
          pillar: 'NAHW',
          status: 'PASS',
          titleAr: 'تعلق الجار والمجرور',
          titleEn: 'Prepositional Genitive Attachment',
          formalNotation: `Jarr(${cur.raw}, ${next.raw})`,
          evidence: `${cur.raw} ${next.raw}`,
          explanationAr: `جرّ الحرف «${cur.raw}» الاسم «${next.raw}» وفق قواعد العمل النحوي.`,
        });
      }
    }

    // NAHW-04: Jāzim / Nāṣib followed by past verb defect vs imperfect pass
    if ((JAZIM_PARTICLES.has(cur.norm) || NASIB_PARTICLES.has(cur.norm)) && next) {
      if (isLikelyPastVerb(next) && !isLikelyImperfectVerb(next)) {
        nahwDefects++;
        findingsByPillar.NAHW.push({
          ruleId: 'NAHW-04',
          pillar: 'NAHW',
          status: 'DEFECT',
          titleAr: 'دخول الجازم أو الناصب على الفعل الماضي',
          titleEn: 'Mood Governor Applied to Past Verb',
          formalNotation: `Gov(${cur.raw}) ⇒ Require(Muḍāriʿ, ¬Māḍī(${next.raw}))`,
          evidence: `${cur.raw} ${next.raw}`,
          explanationAr: `الأداة «${cur.raw}» تختص بالفعل المضارع ولا تدخل على الماضي «${next.raw}».`,
        });
      } else {
        findingsByPillar.NAHW.push({
          ruleId: 'NAHW-04',
          pillar: 'NAHW',
          status: 'PASS',
          titleAr: 'إعمال الجازم أو الناصب في المضارع',
          titleEn: 'Valid Imperfect Mood Governance',
          formalNotation: `MoodGov(${cur.raw}, ${next.raw})`,
          evidence: `${cur.raw} ${next.raw}`,
          explanationAr: `تسلطت الأداة «${cur.raw}» على المضارع «${next.raw}» تسلطاً قياسياً.`,
        });
      }
    }

    // NAHW-05: Nominal subject + adjectival predicate gender agreement (e.g. الغرفة نظيف / الباب مفتوحة)
    if (next && cur.hasDefiniteAl && !cur.bare.startsWith('كال') && isLikelyAdjectivalPredicate(next)) {
      const subjFem = isLikelyFeminineNominal(cur);
      const predFem = next.endsWithTaMarbuta;
      if (subjFem !== predFem) {
        const fixedPred = toggleAdjectiveGender(next, subjFem);
        nahwDefects++;
        findingsByPillar.NAHW.push({
          ruleId: 'NAHW-05',
          pillar: 'NAHW',
          status: 'DEFECT',
          titleAr: 'اختلال المطابقة الجنسية بين المبتدأ والخبر',
          titleEn: 'Subject–Predicate Gender Disagreement',
          formalNotation: `Gender(${cur.raw})=${subjFem ? 'F' : 'M'} ≠ Gender(${next.raw})=${predFem ? 'F' : 'M'}`,
          evidence: `${cur.raw} ${next.raw}`,
          explanationAr: `المسند إليه «${cur.raw}» ${subjFem ? 'مؤنث' : 'مذكر'} والخبر «${next.raw}» ${predFem ? 'مؤنث' : 'مذكر'}؛ والصواب «${cur.raw} ${fixedPred}».`,
          suggestionAr: `${cur.raw} ${fixedPred}`,
        });
      }
    }

    // NAHW-06: Conditional structure check
    if (SHART_PARTICLES.has(cur.norm) && i === 0) {
      if (tokens.length < 4) {
        nahwDefects++;
        findingsByPillar.NAHW.push({
          ruleId: 'NAHW-06',
          pillar: 'NAHW',
          status: 'DEFECT',
          titleAr: 'نقص جواب الشرط',
          titleEn: 'Incomplete Conditional Apodosis',
          formalNotation: `Sharṭ(${cur.raw}, P, ∅)`,
          evidence: trimmed,
          explanationAr: `وردت أداة الشرط «${cur.raw}» دون استيفاء جملة الجواب.`,
        });
      } else {
        findingsByPillar.NAHW.push({
          ruleId: 'NAHW-06',
          pillar: 'NAHW',
          status: 'PASS',
          titleAr: 'تمام أسلوب الشرط',
          titleEn: 'Complete Conditional Structure',
          formalNotation: `Sharṭ(${cur.raw}, P → Q)`,
          evidence: trimmed,
          explanationAr: `اكتمل أسلوب الشرط بأداته «${cur.raw}» وفعله وجوابه.`,
        });
      }
    }
  }

  // -------------------------------------------------------------------------
  // PILLAR 3: البلاغة (BALĀGHAH — Maʿānī, Bayān, Badīʿ)
  // -------------------------------------------------------------------------

  // BAL-M01: Khabar vs Inshāʾ
  const firstTok = tokens[0];
  let illocAr = 'خبر (إثبات أو نفي)';
  let illocEn = 'Khabar (Assertion)';
  if (firstTok) {
    if (INSHA_INTERROGATIVES.has(firstTok.norm) || trimmed.endsWith('؟') || trimmed.endsWith('?')) {
      illocAr = 'إنشاء طلبي (استفهام)';
      illocEn = 'Inshāʾ (Interrogation)';
    } else if (INSHA_VOCATIVES.has(firstTok.norm)) {
      illocAr = 'إنشاء طلبي (نداء)';
      illocEn = 'Inshāʾ (Vocative)';
    } else if (INSHA_WISH.has(firstTok.norm)) {
      illocAr = 'إنشاء طلبي (تمنٍّ/ترجٍّ)';
      illocEn = 'Inshāʾ (Optative/Wish)';
    } else if (firstTok.norm === 'لا' && tokens[1] && tokens[1].bare.startsWith('ت')) {
      illocAr = 'إنشاء طلبي (نهي)';
      illocEn = 'Inshāʾ (Prohibition)';
    }
    findingsByPillar.BALAGHAH.push({
      ruleId: 'BAL-M01',
      pillar: 'BALAGHAH',
      status: 'PASS',
      titleAr: `تحديد الغرض المعنوي: ${illocAr}`,
      titleEn: `Illocutionary Mode: ${illocEn}`,
      formalNotation: `Illoc(U) = ${illocEn}`,
      evidence: firstTok.raw,
      explanationAr: `صُنّف الكلام في علم المعاني ضمن باب «${illocAr}».`,
    });
  }

  // BAL-M02: Qaṣr (إنما ... OR Negation ... إلا ...)
  const hasInnama = tokens.some((t) => t.norm === 'انما');
  const negIdx = tokens.findIndex((t) => NEGATION_PARTICLES.has(t.norm));
  const illaIdx = tokens.findIndex((t) => t.norm === 'الا');
  if (hasInnama || (negIdx >= 0 && illaIdx > negIdx)) {
    const qasrWay = hasInnama ? 'إنما' : `${tokens[negIdx].raw} ... ${tokens[illaIdx].raw}`;
    const hit: BalaghahDeviceHit = {
      ruleId: 'BAL-M02',
      branchAr: 'علم المعاني',
      deviceAr: 'أسلوب القصر',
      deviceEn: 'Qaṣr (Logical Restriction)',
      formalNotation: `Qaṣr[${qasrWay}] : ∀ع.(P(ع) ↔ ع = س)`,
      witness: qasrWay,
    };
    balaghahDevices.push(hit);
    findingsByPillar.BALAGHAH.push({
      ruleId: 'BAL-M02',
      pillar: 'BALAGHAH',
      status: 'DEVICE',
      titleAr: 'أسلوب القصر والتخصيص',
      titleEn: 'Qaṣr (Logical Exclusivity)',
      formalNotation: hit.formalNotation,
      evidence: qasrWay,
      explanationAr: `تحقق القصر البلاغي عبر «${qasrWay}» لإفادة الحصر والتكافؤ المنطقي.`,
    });
  }

  // BAL-M03: Taqdīm wa-Taʾkhīr (clause opens with prepositional phrase)
  if (tokens.length >= 3 && ARABIC_PREPOSITIONS.has(tokens[0].norm)) {
    const witness = `${tokens[0].raw} ${tokens[1].raw}`;
    const hit: BalaghahDeviceHit = {
      ruleId: 'BAL-M03',
      branchAr: 'علم المعاني',
      deviceAr: 'التقديم والتأخير',
      deviceEn: 'Taqdīm (Fronted Focus)',
      formalNotation: `Front(${witness}) ⇒ Focus(${tokens[1].raw})`,
      witness,
    };
    balaghahDevices.push(hit);
    findingsByPillar.BALAGHAH.push({
      ruleId: 'BAL-M03',
      pillar: 'BALAGHAH',
      status: 'DEVICE',
      titleAr: 'التقديم والتأخير للاختصاص',
      titleEn: 'Fronting Focus (Taqdīm)',
      formalNotation: hit.formalNotation,
      evidence: witness,
      explanationAr: `تقدّم شبه الجملة «${witness}» على ما حقه التقديم لإفادة العناية والاختصاص.`,
    });
  }

  // BAL-M04: Ījāz / Musāwāh / Iṭnāb (MDL semantic density ratio)
  const contentTokCount = tokens.filter((t) => !FUNCTION_STOPWORDS.has(t.norm)).length;
  const densityRatio = tokens.length > 0 ? uniqueRoots.size / tokens.length : 0;
  let icmBalanceMode: 'IJAZ' | 'MUSAWAH' | 'ITNAB' = 'MUSAWAH';
  let icmBalanceLabelAr = 'المساواة (توازن اللفظ والمعنى)';
  if (tokens.length >= 2 && densityRatio >= 0.72) {
    icmBalanceMode = 'IJAZ';
    icmBalanceLabelAr = 'الإيجاز البليغ (كثافة جذرية عالية)';
  } else if (tokens.length >= 5 && (densityRatio < 0.42 || contentTokCount > uniqueRoots.size + 2)) {
    icmBalanceMode = 'ITNAB';
    icmBalanceLabelAr = 'الإطناب (بسط وتكرار لفظي)';
  }
  findingsByPillar.BALAGHAH.push({
    ruleId: 'BAL-M04',
    pillar: 'BALAGHAH',
    status: icmBalanceMode === 'ITNAB' ? 'PASS' : 'DEVICE',
    titleAr: `ميزان الكثافة: ${icmBalanceLabelAr}`,
    titleEn: `MDL Density: ${icmBalanceMode}`,
    formalNotation: `ρ = ${uniqueRoots.size}/${Math.max(1, tokens.length)} = ${densityRatio.toFixed(2)}`,
    evidence: `${uniqueRoots.size} جذور / ${tokens.length} كلمات`,
    explanationAr: `بلغت نسبة الجذور الفريدة إلى الألفاظ ${Math.round(densityRatio * 100)}% مما يضع العبارة في مرتبة ${icmBalanceLabelAr}.`,
  });

  // BAL-B01: Tashbīh (كالـ... OR مثل / كأن / يشبه)
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    const isKafAl = t.bare.startsWith('كال') && t.bare.length >= 5;
    const isTashbihWord = TASHBIH_WORDS.has(t.norm) || t.bare === 'كأن' || t.bare === 'كأنّ';
    if (isKafAl || isTashbihWord) {
      const mushabbah = i > 0 ? tokens[i - 1].raw : 'المسند إليه';
      const mushabbahBihi = isKafAl ? t.raw.slice(1) : (tokens[i + 1]?.raw ?? 'المشبه به');
      const witness = isKafAl ? `${mushabbah} ${t.raw}` : `${t.raw} ${mushabbahBihi}`;
      const hit: BalaghahDeviceHit = {
        ruleId: 'BAL-B01',
        branchAr: 'علم البيان',
        deviceAr: 'التشبيه',
        deviceEn: 'Tashbīh (Simile)',
        formalNotation: `Tashbīh(${mushabbah} ≈ ${mushabbahBihi})`,
        witness,
      };
      balaghahDevices.push(hit);
      findingsByPillar.BALAGHAH.push({
        ruleId: 'BAL-B01',
        pillar: 'BALAGHAH',
        status: 'DEVICE',
        titleAr: 'التشبيه البياني',
        titleEn: 'Tashbīh (Simile)',
        formalNotation: hit.formalNotation,
        evidence: witness,
        explanationAr: `شُبّه «${mushabbah}» بـ«${mushabbahBihi}» عبر أداة التشبيه لتقريب المعنى بالتصوير.`,
      });
      break;
    }
  }

  // BAL-B02: Istiʿārah (Vital/Animate root applied alongside abstract/inanimate stem)
  for (let i = 0; i < tokenAnalyses.length; i++) {
    const cur = tokenAnalyses[i];
    if (cur.morph.root && VITAL_ANIMACY_ROOTS.has(cur.morph.root)) {
      // Prioritize direct governed argument (next token, e.g. "يهدي العقول") before preceding tokens
      const neighbors = [tokens[i + 1], tokens[i - 1], tokens[i - 2]].filter(Boolean);
      const abstractNeighbor = neighbors.find((n) =>
        ABSTRACT_OR_INANIMATE_STEMS.has(normalizeArabicTokenZeroRegex(stripLeadingCliticsAndAl(n.bare)))
      );
      if (abstractNeighbor) {
        const witness =
          abstractNeighbor.index === i + 1
            ? `${cur.tok.raw} ${abstractNeighbor.raw}`
            : `${cur.tok.raw} … ${abstractNeighbor.raw}`;
        const hit: BalaghahDeviceHit = {
          ruleId: 'BAL-B02',
          branchAr: 'علم البيان',
          deviceAr: 'الاستعارة المكنية',
          deviceEn: 'Istiʿārah (Metaphor)',
          formalNotation: `Istiʿārah(${cur.morph.root} ↦ ${abstractNeighbor.raw})`,
          witness,
        };
        balaghahDevices.push(hit);
        findingsByPillar.BALAGHAH.push({
          ruleId: 'BAL-B02',
          pillar: 'BALAGHAH',
          status: 'DEVICE',
          titleAr: 'الاستعارة (إسناد مجازي)',
          titleEn: 'Istiʿārah (Cross-Domain Metaphor)',
          formalNotation: hit.formalNotation,
          evidence: witness,
          explanationAr: `أُسند الفعل الحيوي «${cur.tok.raw}» (${cur.morph.root}) إلى معنى مجرد «${abstractNeighbor.raw}» على سبيل الاستعارة.`,
        });
        break;
      }
    }
  }

  // BAL-D01: Ṭibāq (positive vs negated same root OR antonym pair)
  let foundTibaq = false;
  for (let i = 0; i < tokenAnalyses.length && !foundTibaq; i++) {
    for (let j = i + 1; j < tokenAnalyses.length && !foundTibaq; j++) {
      const a = tokenAnalyses[i];
      const b = tokenAnalyses[j];
      // Ṭibāq al-Salb: same root where one is preceded by negation particle
      const aNeg = i > 0 && NEGATION_PARTICLES.has(tokens[i - 1].norm);
      const bNeg = j > 0 && NEGATION_PARTICLES.has(tokens[j - 1].norm);
      if (a.morph.root && b.morph.root && a.morph.root === b.morph.root && aNeg !== bNeg) {
        foundTibaq = true;
        const witness = `${aNeg ? `${tokens[i - 1].raw} ` : ''}${a.tok.raw} ↔ ${bNeg ? `${tokens[j - 1].raw} ` : ''}${b.tok.raw}`;
        const hit: BalaghahDeviceHit = {
          ruleId: 'BAL-D01',
          branchAr: 'علم البديع',
          deviceAr: 'طباق السلب',
          deviceEn: 'Ṭibāq al-Salb (Polarity Antithesis)',
          formalNotation: `Ṭibāq_Salb(${a.morph.root} ∧ ¬${b.morph.root})`,
          witness,
        };
        balaghahDevices.push(hit);
        findingsByPillar.BALAGHAH.push({
          ruleId: 'BAL-D01',
          pillar: 'BALAGHAH',
          status: 'DEVICE',
          titleAr: 'طباق السلب البديعي',
          titleEn: 'Ṭibāq al-Salb (Polarity Contrast)',
          formalNotation: hit.formalNotation,
          evidence: witness,
          explanationAr: `جمع السياق بين إثبات الجذر (${a.morph.root}) ونفيه لتأكيد المقابلة المعنوية.`,
        });
      } else if (isRootPairAntonyms(a.tok.bare, b.tok.bare)) {
        foundTibaq = true;
        const witness = `${a.tok.raw} ↔ ${b.tok.raw}`;
        const hit: BalaghahDeviceHit = {
          ruleId: 'BAL-D01',
          branchAr: 'علم البديع',
          deviceAr: 'طباق الإيجاب',
          deviceEn: 'Ṭibāq al-Ījāb (Antithesis)',
          formalNotation: `Ṭibāq(${a.tok.raw} ⊥ ${b.tok.raw})`,
          witness,
        };
        balaghahDevices.push(hit);
        findingsByPillar.BALAGHAH.push({
          ruleId: 'BAL-D01',
          pillar: 'BALAGHAH',
          status: 'DEVICE',
          titleAr: 'طباق الإيجاب البديعي',
          titleEn: 'Ṭibāq (Antithesis)',
          formalNotation: hit.formalNotation,
          evidence: witness,
          explanationAr: `جمع السياق بين الضدين «${a.tok.raw}» و«${b.tok.raw}» لإبراز المعنى بالتقابل.`,
        });
      }
    }
  }

  // BAL-D02: Jinās (distinct surfaces sharing consonant root or high consonant overlap) & Sajʿ (clause-final cadence)
  let foundJinas = false;
  for (let i = 0; i < tokenAnalyses.length && !foundJinas; i++) {
    for (let j = i + 1; j < tokenAnalyses.length && !foundJinas; j++) {
      const a = tokenAnalyses[i];
      const b = tokenAnalyses[j];
      if (a.tok.norm === b.tok.norm) continue;
      if (FUNCTION_STOPWORDS.has(a.tok.norm) || FUNCTION_STOPWORDS.has(b.tok.norm)) continue;
      const aNeg = i > 0 && NEGATION_PARTICLES.has(tokens[i - 1].norm);
      const bNeg = j > 0 && NEGATION_PARTICLES.has(tokens[j - 1].norm);
      if (a.morph.root && b.morph.root && a.morph.root === b.morph.root && aNeg === bNeg) {
        foundJinas = true;
        const witness = `${a.tok.raw} / ${b.tok.raw}`;
        const hit: BalaghahDeviceHit = {
          ruleId: 'BAL-D02',
          branchAr: 'علم البديع',
          deviceAr: 'الجناس الاشتقاقي',
          deviceEn: 'Jinās (Root Paronomasia)',
          formalNotation: `Jinās(${a.tok.raw}, ${b.tok.raw}) ∈ Root(${a.morph.root})`,
          witness,
        };
        balaghahDevices.push(hit);
        findingsByPillar.BALAGHAH.push({
          ruleId: 'BAL-D02',
          pillar: 'BALAGHAH',
          status: 'DEVICE',
          titleAr: 'الجناس الصوتي والاشتقاقي',
          titleEn: 'Jinās (Paronomasia)',
          formalNotation: hit.formalNotation,
          evidence: witness,
          explanationAr: `تجانس اللفظان «${a.tok.raw}» و«${b.tok.raw}» في الأصل الجذري (${a.morph.root}) مع اختلاف الوزن.`,
        });
      }
    }
  }

  if (clauses.length >= 2) {
    const finals = clauses
      .map((cl) => {
        const toks = tokenizeArabicZeroRegex(cl);
        const last = toks[toks.length - 1];
        return last ? last.bare : '';
      })
      .filter((s) => s.length >= 2);
    if (finals.length >= 2) {
      let matchingFinals = 0;
      let sharedEnding = '';
      for (let i = 0; i + 1 < finals.length; i++) {
        const endA = finals[i].slice(-1);
        const endB = finals[i + 1].slice(-1);
        if (endA === endB && endA !== 'ا' && endA !== 'ي') {
          matchingFinals++;
          sharedEnding = endA;
        }
      }
      if (matchingFinals >= 1) {
        const hit: BalaghahDeviceHit = {
          ruleId: 'BAL-D02',
          branchAr: 'علم البديع',
          deviceAr: 'السجع النثري',
          deviceEn: 'Sajʿ (Clause-Final Cadence)',
          formalNotation: `Sajʿ(فواصل ← «${sharedEnding}»)`,
          witness: finals.slice(0, 3).join(' ، '),
        };
        balaghahDevices.push(hit);
        findingsByPillar.BALAGHAH.push({
          ruleId: 'BAL-D02',
          pillar: 'BALAGHAH',
          status: 'DEVICE',
          titleAr: 'السجع وتوافق الفواصل',
          titleEn: 'Sajʿ (Rhymed Prose Cadence)',
          formalNotation: hit.formalNotation,
          evidence: hit.witness,
          explanationAr: `توافقت الفواصل النثرية في الرويّ بحرف «${sharedEnding}» مما أحدث إيقاعاً بديعياً.`,
        });
      }
    }
  }

  // -------------------------------------------------------------------------
  // PILLAR 4: الفصاحة (FAṢĀḤAH — Al-Khalīl Makhārij + Sentence Eloquence)
  // -------------------------------------------------------------------------
  const makharij = analyzeMakharijProfile(tokens);

  // FAS-W01: Tanāfur al-Ḥurūf
  if (makharij.tanafurLetterCount > 0) {
    findingsByPillar.FASAHAH.push({
      ruleId: 'FAS-W01',
      pillar: 'FASAHAH',
      status: 'DEFECT',
      titleAr: 'تنافر الحروف (تقارب المخارج الحلقية)',
      titleEn: 'Tanāfur al-Ḥurūf (Articulatory Letter Clash)',
      formalNotation: `Makhārij_Clash(${makharij.tanafurWords.join(', ')})`,
      evidence: makharij.tanafurWords.join(' ، '),
      explanationAr: `رُصد تقارب شديد في مخارج الحروف (مقياس الخليل) داخل «${makharij.tanafurWords.join('، ')}» يسبب ثقلاً نطقياً.`,
    });
  } else if (tokens.length > 0) {
    findingsByPillar.FASAHAH.push({
      ruleId: 'FAS-W01',
      pillar: 'FASAHAH',
      status: 'PASS',
      titleAr: 'تآلف مخارج الحروف (مقياس الخليل)',
      titleEn: 'Al-Khalīl Articulatory Harmony Verified',
      formalNotation: `d̄_Makhārij = ${makharij.avgArticulatoryDistance} · Harmony = ${makharij.harmonyScore}%`,
      evidence: `متوسط التباعد المخرجي ${makharij.avgArticulatoryDistance}`,
      explanationAr: 'توزعت مخارج الحروف بسلاسة بين الحلق واللسان والشفتين بلا تنافر حروف.',
    });
  }

  // FAS-W02: Mukhālafat al-Qiyās (bridges SARF-02 / SARF-07)
  if (idghamDefects > 0 || ilalDefects > 0 || tanwinDefects > 0) {
    findingsByPillar.FASAHAH.push({
      ruleId: 'FAS-W02',
      pillar: 'FASAHAH',
      status: 'DEFECT',
      titleAr: 'مخالفة القياس الصرفي',
      titleEn: 'Morphological Qiyās Violation',
      formalNotation: `Qiyās_Violations = ${idghamDefects + ilalDefects + tanwinDefects}`,
      evidence: `${idghamDefects + ilalDefects + tanwinDefects} مخالفة قياسية`,
      explanationAr: 'أخلّت مخالفة الإدغام أو الإعلال أو التنوين بشرط فصاحة الكلمة المفردة.',
    });
  }

  // FAS-S01: Tanāfur al-Kalimāt
  if (makharij.tanafurWordClusterCount > 0) {
    findingsByPillar.FASAHAH.push({
      ruleId: 'FAS-S01',
      pillar: 'FASAHAH',
      status: 'DEFECT',
      titleAr: 'تنافر الكلمات الموضعي',
      titleEn: 'Tanāfur al-Kalimāt (Word-Cluster Articulatory Clash)',
      formalNotation: `ClusterClash = ${makharij.tanafurWordClusterCount}`,
      evidence: trimmed,
      explanationAr: 'تزاحمت كلمات متقاربة الصوامت والمخارج في نافذة متجاورة مما أحدث ثقلاً في النطق المتصل.',
    });
  }

  // FAS-S02: Ḍaʿf al-Taʾlīf (bridges Naḥw defects)
  if (nahwDefects > 0) {
    findingsByPillar.FASAHAH.push({
      ruleId: 'FAS-S02',
      pillar: 'FASAHAH',
      status: 'DEFECT',
      titleAr: 'ضعف التأليف النحوي',
      titleEn: 'Ḍaʿf al-Taʾlīf (Syntactic Construction Defect)',
      formalNotation: `Naḥw_Defects = ${nahwDefects}`,
      evidence: `${nahwDefects} خلل نحوي`,
      explanationAr: 'انخفضت فصاحة الكلام نتيجة الإخلال بالمطابقة أو عمل العوامل النحوية.',
    });
  }

  // FAS-S05: Excessive Repetition (Kathrat al-Tikrār)
  let adjacentRepeats = 0;
  for (let i = 1; i < tokens.length; i++) {
    if (tokens[i].norm === tokens[i - 1].norm && !FUNCTION_STOPWORDS.has(tokens[i].norm)) {
      adjacentRepeats++;
    }
  }
  const contentCounts = new Map<string, number>();
  for (const t of tokens) {
    if (!FUNCTION_STOPWORDS.has(t.norm)) {
      contentCounts.set(t.norm, (contentCounts.get(t.norm) ?? 0) + 1);
    }
  }
  const repeatedExcess = Array.from(contentCounts.values()).filter((c) => c >= 3).length;
  if (adjacentRepeats > 0 || repeatedExcess > 0) {
    findingsByPillar.FASAHAH.push({
      ruleId: 'FAS-S05',
      pillar: 'FASAHAH',
      status: 'DEFECT',
      titleAr: 'كثرة التكرار اللفظي المخلّ',
      titleEn: 'Excessive Non-Rhetorical Repetition',
      formalNotation: `AdjRepeats=${adjacentRepeats} · Freq≥3=${repeatedExcess}`,
      evidence: `${adjacentRepeats + repeatedExcess} موضع تكرار`,
      explanationAr: 'تكررت ألفاظ متماثلة دون غرض بلاغي توكيدي مما يضعف سلاسة العبارة.',
    });
  }

  // FAS-S06: Chained Genitive Stacking (Tatābuʿ al-Iḍāfāt: 3+ bare indefinite construct nouns followed by definite genitive within the same clause)
  let maxIdafahChain = 0;
  const clausesForIdafah: string[] = [];
  let curClause = '';
  for (let idx = 0; idx < trimmed.length; idx++) {
    const ch = trimmed[idx];
    if (ch === '،' || ch === ',' || ch === '.' || ch === '؛' || ch === ';' || ch === ':' || ch === '!' || ch === '؟' || ch === '\n') {
      if (curClause.trim()) clausesForIdafah.push(curClause.trim());
      curClause = '';
    } else {
      curClause += ch;
    }
  }
  if (curClause.trim()) clausesForIdafah.push(curClause.trim());

  for (const clauseText of clausesForIdafah) {
    const clauseTokens = tokenizeArabicZeroRegex(clauseText);
    let bareConstructRun = 0;
    for (let i = 0; i < clauseTokens.length; i++) {
      const t = clauseTokens[i];
      const isBareNominalCandidate =
        !t.hasDefiniteAl &&
        !t.hasTanwin &&
        !FUNCTION_STOPWORDS.has(t.norm) &&
        t.bare.length >= 2 &&
        t.bare.length <= 6 &&
        !t.bare.startsWith('ي') &&
        !t.bare.startsWith('ت') &&
        !t.bare.startsWith('ن');
      if (isBareNominalCandidate) {
        bareConstructRun++;
      } else {
        if (bareConstructRun >= 3 && t.hasDefiniteAl) {
          maxIdafahChain = Math.max(maxIdafahChain, bareConstructRun + 1);
        }
        bareConstructRun = 0;
      }
    }
  }
  if (maxIdafahChain >= 4) {
    findingsByPillar.FASAHAH.push({
      ruleId: 'FAS-S06',
      pillar: 'FASAHAH',
      status: 'DEFECT',
      titleAr: 'تتابع الإضافات الثقيل',
      titleEn: 'Tatābuʿ al-Iḍāfāt (Chained Genitive Stacking)',
      formalNotation: `MaxIdafahChain = ${maxIdafahChain} (> 3)`,
      evidence: `${maxIdafahChain} أسماء متوالية بالإضافة`,
      explanationAr: 'توالى ثلاث إضافات فأكثر على نسق واحد مما أحدث ثقلاً في التأليف (يُستحسن فكّها بـ«لـ» أو «من»).',
    });
  }

  // -------------------------------------------------------------------------
  // SCORE AGGREGATION ACROSS ALL 4 PILLARS
  // -------------------------------------------------------------------------
  const webByPillar: Record<ArabicRulePillar, number> = { SARF: 0, NAHW: 0, BALAGHAH: 0, FASAHAH: 0 };
  for (const wr of customWebRules) {
    webByPillar[wr.pillar]++;
  }

  const computePillarScore = (pillar: ArabicRulePillar): number => {
    const list = findingsByPillar[pillar];
    const defects = list.filter((f) => f.status === 'DEFECT').length;
    const devices = list.filter((f) => f.status === 'DEVICE').length;
    if (pillar === 'FASAHAH') {
      let s = makharij.harmonyScore;
      s -= defects * 12;
      return Math.max(10, Math.min(100, s));
    }
    if (pillar === 'BALAGHAH') {
      // Base 76 for well-formed Arabic + reward each authentic Balāghah device (up to 100)
      let s = tokens.length === 0 ? 50 : 76 + devices * 8;
      if (icmBalanceMode === 'ITNAB') s -= 10;
      if (nahwDefects > 0) s -= 6;
      return Math.max(20, Math.min(100, s));
    }
    // SARF and NAHW start at 100 and deduct strictly for verified algebraic defects
    return Math.max(15, Math.min(100, 100 - defects * 24));
  };

  const pillarMeta: ReadonlyArray<{ pillar: ArabicRulePillar; labelAr: string; labelEn: string }> = [
    { pillar: 'SARF', labelAr: 'الصرف', labelEn: 'Ṣarf (Morphology)' },
    { pillar: 'NAHW', labelAr: 'النحو', labelEn: 'Naḥw (Syntax)' },
    { pillar: 'BALAGHAH', labelAr: 'البلاغة', labelEn: 'Balāghah (Rhetoric)' },
    { pillar: 'FASAHAH', labelAr: 'الفصاحة', labelEn: 'Faṣāḥah (Eloquence)' },
  ];

  const pillars: PillarEvaluation[] = pillarMeta.map((pm) => {
    const list = findingsByPillar[pm.pillar];
    const builtInCount = ARABIC_FOUR_PILLAR_RULES.filter((r) => r.pillar === pm.pillar).length;
    return {
      pillar: pm.pillar,
      labelAr: pm.labelAr,
      labelEn: pm.labelEn,
      score: computePillarScore(pm.pillar),
      builtInRuleCount: builtInCount,
      webRuleCount: webByPillar[pm.pillar],
      triggeredRuleIds: Array.from(new Set(list.map((f) => f.ruleId))),
      defectCount: list.filter((f) => f.status === 'DEFECT').length,
      deviceCount: list.filter((f) => f.status === 'DEVICE').length,
      findings: list,
    };
  });

  const allDefects = pillars.flatMap((p) => p.findings.filter((f) => f.status === 'DEFECT'));
  const overallFluencyScore = Math.round(
    pillars.reduce((acc, p) => acc + p.score, 0) / pillars.length
  );

  let fluencyGradeAr = 'فصيح بليغ';
  let fluencyGradeEn = 'Eloquent Classical Fluency';
  if (overallFluencyScore < 60) {
    fluencyGradeAr = 'يحتاج تقويماً صرفياً ونحوياً';
    fluencyGradeEn = 'Needs Algebraic Repair';
  } else if (overallFluencyScore < 82) {
    fluencyGradeAr = 'سليم قابل للتحسين البلاغي';
    fluencyGradeEn = 'Sound — Improvable';
  } else if (overallFluencyScore >= 92 && balaghahDevices.length >= 1) {
    fluencyGradeAr = 'بليغ عالي الفصاحة';
    fluencyGradeEn = 'High Classical Eloquence';
  }

  return {
    input: trimmed,
    tokenCount: tokens.length,
    uniqueRootCount: uniqueRoots.size,
    overallFluencyScore,
    fluencyGradeAr,
    fluencyGradeEn,
    pillars,
    makharij,
    balaghahDevices,
    defects: allDefects,
    icmBalanceMode,
    icmBalanceLabelAr,
  };
}

// ============================================================================
// 7. EMERGENT FLUENCY OPTIMIZER (PURE 4-PILLAR ALGEBRAIC REWRITE)
// ============================================================================

export function optimizeArabicFluencyAlgebraically(
  text: string,
  customWebRules: readonly WebAcquiredArabicRule[] = []
): FluentRealizationResult {
  const beforeReport = analyzeArabicFourPillars(text, customWebRules);
  const appliedRepairs: Array<{
    readonly ruleId: string;
    readonly pillar: ArabicRulePillar;
    readonly before: string;
    readonly after: string;
    readonly reasonAr: string;
  }> = [];

  // Step 1: Faṣl wa-Waṣl orthography — attach detached Arabic conjunction "و " to next word
  let working = text.trim();
  const words = working.split(' ').filter((w) => w.length > 0);
  const gluedWords: string[] = [];
  for (let i = 0; i < words.length; i++) {
    if (words[i] === 'و' && i + 1 < words.length) {
      const merged = `و${words[i + 1]}`;
      appliedRepairs.push({
        ruleId: 'FAS-S02',
        pillar: 'FASAHAH',
        before: `و ${words[i + 1]}`,
        after: merged,
        reasonAr: 'وصل واو العطف بما بعدها على الرسم العربي الفصيح.',
      });
      gluedWords.push(merged);
      i++;
    } else {
      gluedWords.push(words[i]);
    }
  }

  // Step 2: Collapse immediate non-rhetorical duplicate words (FAS-S03)
  const dedupedWords: string[] = [];
  for (let i = 0; i < gluedWords.length; i++) {
    const curNorm = normalizeArabicTokenZeroRegex(gluedWords[i]);
    const prevNorm = dedupedWords.length > 0 ? normalizeArabicTokenZeroRegex(dedupedWords[dedupedWords.length - 1]) : '';
    if (curNorm && curNorm === prevNorm && !FUNCTION_STOPWORDS.has(curNorm)) {
      appliedRepairs.push({
        ruleId: 'FAS-S03',
        pillar: 'FASAHAH',
        before: `${dedupedWords[dedupedWords.length - 1]} ${gluedWords[i]}`,
        after: dedupedWords[dedupedWords.length - 1],
        reasonAr: 'حذف التكرار اللفظي المتجاور غير البلاغي تحقيقاً للإيجاز والفصاحة.',
      });
      continue;
    }
    dedupedWords.push(gluedWords[i]);
  }

  // Step 3: Per-token Ṣarf repairs (Idghām SARF-02, Al+Tanwīn SARF-03, Hollow Iʿlāl SARF-07)
  const sarfRepaired: string[] = [];
  for (const w of dedupedWords) {
    const parsed = tokenizeArabicZeroRegex(w)[0];
    if (!parsed) {
      sarfRepaired.push(w);
      continue;
    }
    const idg = detectIdghamViolation(parsed);
    if (idg.violated && idg.repaired) {
      const nextWord = w.replace(parsed.raw, idg.repaired);
      appliedRepairs.push({
        ruleId: 'SARF-02',
        pillar: 'SARF',
        before: parsed.raw,
        after: idg.repaired,
        reasonAr: 'تطبيق الإدغام الصرفي الواجب لموافقة القياس.',
      });
      sarfRepaired.push(nextWord);
      continue;
    }
    if (parsed.hasDefiniteAl && parsed.hasTanwin) {
      const fixed = stripArabicDiacriticsZeroRegex(parsed.raw);
      const nextWord = w.replace(parsed.raw, fixed);
      appliedRepairs.push({
        ruleId: 'SARF-03',
        pillar: 'SARF',
        before: parsed.raw,
        after: fixed,
        reasonAr: 'إزالة التنوين المتمانع مع أل التعريف.',
      });
      sarfRepaired.push(nextWord);
      continue;
    }
    const ilal = detectHollowIlalViolation(parsed);
    if (ilal.violated && ilal.repaired) {
      const nextWord = w.replace(parsed.raw, ilal.repaired);
      appliedRepairs.push({
        ruleId: 'SARF-07',
        pillar: 'SARF',
        before: parsed.raw,
        after: ilal.repaired,
        reasonAr: 'تطبيق الإعلال بالقلب في الفعل الأجوف.',
      });
      sarfRepaired.push(nextWord);
      continue;
    }
    sarfRepaired.push(w);
  }

  // Step 4: Pairwise Naḥw gender agreement repair (NAHW-05)
  const nahwRepaired = [...sarfRepaired];
  for (let i = 0; i + 1 < nahwRepaired.length; i++) {
    const cur = tokenizeArabicZeroRegex(nahwRepaired[i])[0];
    const nxt = tokenizeArabicZeroRegex(nahwRepaired[i + 1])[0];
    if (cur && nxt && cur.hasDefiniteAl && !cur.bare.startsWith('كال') && isLikelyAdjectivalPredicate(nxt)) {
      const subjFem = isLikelyFeminineNominal(cur);
      const predFem = nxt.endsWithTaMarbuta;
      if (subjFem !== predFem) {
        const fixedPred = toggleAdjectiveGender(nxt, subjFem);
        appliedRepairs.push({
          ruleId: 'NAHW-05',
          pillar: 'NAHW',
          before: `${cur.raw} ${nxt.raw}`,
          after: `${cur.raw} ${fixedPred}`,
          reasonAr: `تحقيق المطابقة الجنسية بين المسند إليه «${cur.raw}» والخبر «${fixedPred}».`,
        });
        nahwRepaired[i + 1] = nahwRepaired[i + 1].replace(nxt.raw, fixedPred);
      }
    }
  }

  working = nahwRepaired.join(' ');
  const afterReport = analyzeArabicFourPillars(working, customWebRules);

  return {
    original: text.trim(),
    optimized: working,
    changed: working !== text.trim(),
    appliedRepairs,
    beforeReport,
    afterReport,
    fluencyDelta: afterReport.overallFluencyScore - beforeReport.overallFluencyScore,
  };
}

// ============================================================================
// 8. FINITE 4-PILLAR COVERAGE LEDGER (BUILT-IN + LIVE WEB RULES)
// ============================================================================

const FINITE_CANONICAL_TARGETS: Readonly<Record<ArabicRulePillar, number>> = {
  SARF: 15,     // 12 built-in core chapters + 3 web sub-rule slots
  NAHW: 18,     // 14 built-in core chapters + 4 web sub-rule slots
  BALAGHAH: 15, // 12 built-in core chapters (Maʿānī + Bayān + Badīʿ) + 3 web sub-rule slots
  FASAHAH: 10,  // All 9 classical conditions (3 word + 6 sentence) + 1 web eloquence slot
};

export function computeArabicRuleCoverageLedger(
  webRules: readonly WebAcquiredArabicRule[] = []
): FourPillarCoverageLedger {
  const meta: ReadonlyArray<{ pillar: ArabicRulePillar; labelAr: string; labelEn: string }> = [
    { pillar: 'SARF', labelAr: 'الصرف', labelEn: 'Ṣarf (Morphology)' },
    { pillar: 'NAHW', labelAr: 'النحو', labelEn: 'Naḥw (Syntax)' },
    { pillar: 'BALAGHAH', labelAr: 'البلاغة', labelEn: 'Balāghah (Rhetoric)' },
    { pillar: 'FASAHAH', labelAr: 'الفصاحة', labelEn: 'Faṣāḥah (Eloquence)' },
  ];

  const pillars: PillarCoverageStat[] = meta.map((m) => {
    const builtIn = ARABIC_FOUR_PILLAR_RULES.filter((r) => r.pillar === m.pillar);
    const webForPillar = webRules.filter((r) => r.pillar === m.pillar);
    const target = FINITE_CANONICAL_TARGETS[m.pillar];
    const total = builtIn.length + webForPillar.length;
    const pct = Math.min(100, Math.round((total / target) * 100));
    return {
      pillar: m.pillar,
      labelAr: m.labelAr,
      labelEn: m.labelEn,
      builtInRules: builtIn.length,
      webAcquiredRules: webForPillar.length,
      totalActiveRules: total,
      finiteCanonicalTarget: target,
      coveragePercent: pct,
      sampleRuleNamesAr: [
        ...builtIn.slice(0, 3).map((r) => r.nameAr),
        ...webForPillar.slice(0, 2).map((r) => r.titleAr),
      ],
    };
  });

  const totalBuiltInRules = pillars.reduce((a, p) => a + p.builtInRules, 0);
  const totalWebRules = pillars.reduce((a, p) => a + p.webAcquiredRules, 0);
  const totalActiveRules = totalBuiltInRules + totalWebRules;
  const finiteCanonicalTarget = pillars.reduce((a, p) => a + p.finiteCanonicalTarget, 0);
  const overallCoveragePercent = Math.min(
    100,
    Math.round((totalActiveRules / finiteCanonicalTarget) * 100)
  );

  return {
    totalBuiltInRules,
    totalWebRules,
    totalActiveRules,
    finiteCanonicalTarget,
    overallCoveragePercent,
    pillars,
  };
}
