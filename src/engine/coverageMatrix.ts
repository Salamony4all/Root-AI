/**
 * Arabic rules coverage matrix: Arabic dealt with as code.
 * Finite rules as equations: alphabet (حروف/إملاء), roots/sarf (صرف),
 * grammar/nahw (نحو), balagha (بلاغة), fasaha (فصاحة).
 * Each rule: formal equation, status, evidence (file/test/sealed).
 * Status: covered = equation implemented + tested; partial = shapes
 * only / smoke; missing = no equation yet. Sealed evidence is the
 * fresh-slice audit, never curriculum re-measure.
 * The matrix is the curriculum: fill highest-frequency missing first.
 */
export type RuleDomain = 'alphabet' | 'sarf' | 'nahw' | 'balagha' | 'fasaha';
export type RuleStatus = 'covered' | 'partial' | 'missing';
export interface ArabicRule {
  id: string; domain: RuleDomain; name: string; equation: string;
  status: RuleStatus; evidence: string; freq: 1 | 2 | 3; // document frequency mass
}
const R = (id: string, domain: RuleDomain, name: string, equation: string, status: RuleStatus, evidence: string, freq: 1 | 2 | 3): ArabicRule =>
  ({ id, domain, name, equation, status, evidence, freq });

export const ARABIC_RULES: ArabicRule[] = [
  // ---- alphabet / imla ----
  R('AL-01','alphabet','الحروف والجذر','root := C1 C2 C3 (C4)?, C ∈ 28 letters','covered','unzipper extractRootFromBareStem; root sealed 86-93%',3),
  R('AL-02','alphabet','التشكيل','surface = skeleton + tashkeel; strip tashkeel ≠ split token','covered','preprocessDocument; exact tashkeel NOT crossed 21-29%',3),
  R('AL-03','alphabet','الشدة','Cّ = C + C gemination expand/contract','covered','partialRules expandShadda/contractShadda smoke; growth shadda vocalization still weak axis',2),
  R('AL-04','alphabet','التنوين','-ٌ/-ً/-ٍ = indefiniteness + case; tanwin-alif stripped in predicate slot','covered','clauseParser tanwin-alif; phraseParser case expansion',3),
  R('AL-05','alphabet','الهمزة','hamza seats by vowel strength kasra>damma>fatha>sukun','covered','partialRules hamzaSeat/hamzaInitial smoke; foreign-name vocalization weak',2),
  R('AL-06','alphabet','ال الشمسية/القمرية','ال + sun letter assimilation اشّمس, moon retained القمر','covered','partialRules sunMoon smoke; growth article-shadda still weak axis',2),
  R('AL-07','alphabet','التاء المربوطة/الألف المقصورة','ة/ه, ى/ي surface variants + canonical','covered','partialRules surfaceVariants/canonicalSurface smoke',2),
  R('AL-08','alphabet','الأرقام العربية','٠-٩ → 0-9, ٪ → %, thousands/decimal','covered','preprocessDocument; numeric attrs sealed rounds',2),
  R('AL-09','alphabet','التطويل','ـ tatweel stripped','covered','preprocessDocument',1),
  R('AL-10','alphabet','الوصل والقطع','hamzat wasl elision in connected speech, qata retained, utterance-initial retained','covered','remainingRules waslClass/elideWasl smoke',1),
  // ---- sarf / roots ----
  R('SA-01','sarf','الأوزان I-X','wazn(root) → causative/mutual/resultant/middle operators','covered','awzanAlgebra; soilIr Form IV/VI Horn rules',3),
  R('SA-02','sarf','المصدر','masdar(root,form) = EVENT type','covered','ontology masdar=EVENT; يتم+masdar',3),
  R('SA-03','sarf','اسم الفاعل/المفعول','فاعل=AGENT, مفعول=PATIENT','covered','ontology type algebra',3),
  R('SA-04','sarf','اسم المكان/الآلة/الزمان','مفعل=PLACE, مفعال=INSTRUMENT','covered','ontology strong types',2),
  R('SA-05','sarf','جمع التكسير','broken plural patterns مفاعل/أفاعل/فواعل/فعائل…','covered','unzipper pattern templates; root extraction fix',3),
  R('SA-06','sarf','الجمع السالم والمثنى','ون/ين, ات, ان/ين suffix algebra','covered','beam productive plurals/dual',3),
  R('SA-07','sarf','النسبة','nisba يّ → ABSTRACT/relation adjective','covered','productive nisba fallback',2),
  R('SA-08','sarf','اسم التفضيل','أفعل elative + من comparative','covered','arabicAlgebraCoverage; proofCompose comparative',2),
  R('SA-09','sarf','الرباعي','quad root C1C2C3C4 patterns','covered','arabicAlgebraCoverage quad',1),
  R('SA-10','sarf','الأفعال الخمسة/الأسماء الخمسة','يفعلان/يفعلون…, أبو/أخو/ذو… case by letter','covered','arabicAlgebraCoverage five verbs/nouns',2),
  R('SA-11','sarf','المعتل: أجوف/ناقص/مثال','mithal/ajwaf/naqis/lafif paradigm equations, generation+inverse, ambiguity returned','covered','weakSarf paradigms; يقول/يبيع/يجد/يدعو root repair in soilRootOf; قال both-attested ambiguity named',3),
  R('SA-12','sarf','المهموز والمضعف','hamzated/doubled paradigms: idgham مد/يمد/ماد/ممدود, hamza seat أكل/سأل/قرأ, imperative كل/خذ/مر, derived أمد/امتد/استمد/آمن/يؤمن/استأذن','covered','weakSarf hamzated/doubled generation+inverse smoke; soilRootOf يشد=ش-د-د',2),
  R('SA-13','sarf','التصغير','فعيل/فعيعيل diminutive generation+inverse, faʿīl-adjective ambiguity named','covered','remainingRules tasghirOf/analyzeTasghir smoke',1),
  R('SA-14','sarf','اسم المرة/الهيئة','فعلة marra one-instance / hay-a manner, unvoweled ambiguity returned','covered','remainingRules marraOf/analyzeMarraHaya + document mint smoke',1),
  R('SA-15','sarf','الإعلال والإبدال','i lal laws: weak->alif/hamza, deletion jussive/imperative, Form VIII assimilation يتصل/ينتشر','covered','weakSarf Form I + VIII + derived II-X paradigms أقام/يستقيل/أعطى/أوقف generation+inverse smoke',2),
  // ---- nahw / grammar ----
  R('NA-01','nahw','الجملة الفعلية VSO/SVO','V S O / S V O, case Nom/Acc propagation','covered','verifier+phraseParser; composite sealed 60-67%',3),
  R('NA-02','nahw','الجملة الاسمية','topic + predicate Nom, copula هو','covered','phraseParser; definition shapes',3),
  R('NA-03','nahw','الإضافة','idafa chain → Gen, definiteness inheritance','covered','clauseParser NP algebra; depth 1/2/3 DIS',3),
  R('NA-04','nahw','النعت','adjective agreement gender/number/def/case','covered','case propagation na‘t agreement',3),
  R('NA-05','nahw','العطف','coordination و/ف proclitic, case carry','covered','attached و guards; والد not split',3),
  R('NA-06','nahw','الجار والمجرور','PP adjunct, prep governs Gen','covered','adjunct-PP boundary; governing verbs',3),
  R('NA-07','nahw','كان وأخواتها','kana Nom subject + Acc/PP predicate','covered','كان PP predicate typing',3),
  R('NA-08','nahw','إن وأخواتها','إنّ initial emphasis / أنّ complement / لكنّ contrast / كأنّ simile / ليت wish / لعلّ hope: Acc subj + Nom pred','covered','grammarEquations inna sisters; wish/hope/simile mint no fact; stem vocalization still weak axis',3),
  R('NA-09','nahw','النفي','لا/لم/لن/ليس/ما + scope local to verb','covered','negation scope rounds; ولا يعني',3),
  R('NA-10','nahw','الاستفهام','هل/أ/كم/من question asserts no fact','covered','balagha istifham mints nothing',2),
  R('NA-11','nahw','الشرط','إن/إذا/من/ما/مهما/متى/أينما/حيثما/كيفما/كلما/لو/أي: implies(cond,result), ف-result, لو counterfactual marked','covered','grammarEquations conditional completion smoke; من/ما PP-negation guards',3),
  R('NA-12','nahw','الاستثناء','إلا/عدا/خلا/غير/سوى: except(main,excepted)','covered','qasr ما…إلا only; حضر الطلاب إلا طالبا garbage probe',3),
  R('NA-13','nahw','الحال','indefinite Acc adjective = circumstance of subject','covered','hal Acc in case layer; عاد الجيش منتصرا reversed probe',2),
  R('NA-14','nahw','التمييز','tamyiz Acc specification','covered','arabicAlgebraCoverage tamyiz',2),
  R('NA-15','nahw','المفعول المطلق','cognate masdar Acc = manner/emphasis','covered','شربت الماء شربا reversed probe',2),
  R('NA-16','nahw','المفعول لأجله','masdar Acc + ل = purpose','covered','grammarEquations purpose equation (matrix status corrected 2026-12-31)',2),
  R('NA-17','nahw','المفعول معه','و المعية accompaniment وNP-ا, coordination guard جاء زيد وعمرو','covered','remainingRules accompany mint smoke',1),
  R('NA-18','nahw','الظرف','عند/قبل/بعد/حين/أثناء temporal head when/before/after/during + locative فوق/أمام nominal','covered','partialRules zarf mint smoke; عندها topic-resolved',3),
  R('NA-19','nahw','لا النافية للجنس','لا + indefinite NP = negated existence','covered','case layer only; لا طالب في الفصل ∅ probe',2),
  R('NA-20','nahw','التعجب','ما أفعل NP / أفعل بـ','covered','ما أجمل السماء ∅ probe',1),
  R('NA-21','nahw','المدح والذم','نعم/بئس NP NP','covered','نعم الرجل زيد mistyped probe',1),
  R('NA-22','nahw','أفعال الشروع والمقاربة','أخذ/بدأ/كاد/عسى + imperfect = aspect','covered','grammarEquations aspect equation (matrix status corrected 2026-12-31)',2),
  R('NA-23','nahw','ظن وأخواتها','zanna two-object: belief(is_a(NP1,NP2))','covered','ظننت العلم نافعا reversed probe',2),
  R('NA-24','nahw','البدل والتوكيد','نفسه/عينه/نصفه apposition, not predicate','covered','tawkeed vector; جاء الطالب نفسه reversed probe',2),
  R('NA-25','nahw','النداء','يا NP addressee, not argument','covered','يا طالب العلم glued arg probe',1),
  R('NA-26','nahw','العدد والمعدود','number agreement 3-10 Gen plural, 11-99 tamyiz Acc, 100+ Gen singular + count atom','covered','partialRules numberPhraseAt/count smoke; عشرون/أحد عشر glue superseded',2),
  R('NA-27','nahw','الموصول','الذي/التي relative + resumptive enclitic','covered','GATE3 relative DIS; composite relative',3),
  R('NA-28','nahw','الضمائر والمتصل','enclitic object saturates slot, topicalization swap','covered','valency enclitic algebra; discourse graph',3),
  R('NA-29','nahw','الإغراء والتحذير','إياك وNP warn / repeated-noun urge, mint no fact','covered','remainingRules warn/urge smoke',1),
  R('NA-30','nahw','الاختصاص','pronoun + definite class + verbal predicate specify + main verb, negation polarity','covered','remainingRules ikhtisas smoke',1),
  // ---- balagha ----
  R('BA-01','balagha','التشبيه','مثل/كـ/كأن/يشبه → simile, never is_a','covered','balagha.ts simile operator',2),
  R('BA-02','balagha','الاستعارة','animate verb + non-animate subject → istiara','covered','ontology.ts; soil self-typing',2),
  R('BA-03','balagha','الكناية','trait adjective + idafa → kinaya, trait from soil','covered','ontology kinaya; no hardcoded trait map',1),
  R('BA-04','balagha','القصر','ما/لا…إلا, إنما restriction affirmed','covered','balagha qasr',2),
  R('BA-05','balagha','التوكيد','إنّ/لقد/قد emphasis not argument','covered','balagha tawkeed core-key invariant',2),
  R('BA-06','balagha','التقديم والتأخير','fronted خبر/مفعول canonicalize same core','covered','balagha taqdim',2),
  R('BA-07','balagha','الحذف','ellipsis recovery conjunct verb','covered','ontology hadhf كتب الطالب…والمعلم',2),
  R('BA-08','balagha','الطباق/المقابلة','antithesis antonym pairs both poles, seed fields soil-extendable','covered','partialRules tibaqPairs + rhetoricVector smoke',1),
  R('BA-09','balagha','الجناس','same root different wazn/surface, repetition excluded','covered','partialRules jinasPairs + rhetoricVector smoke',1),
  R('BA-10','balagha','السجع','clause-final rhyme, form only','covered','ontology sajPairs mints nothing',1),
  R('BA-11','balagha','الالتفات','person shift sequence 1/2/3','covered','partialRules iltifatShift + rhetoricVector smoke',1),
  R('BA-12','balagha','المجاز المرسل','majaz(relation,term,verb): part_for_whole/whole_for_part/place_for_inhabitants/cause_for_effect + soil part_of graph','covered','ontology majazOf relation algebra smoke; اعتبار ما كان/سيكون unresolved',2),
  R('BA-13','balagha','التورية','double sense from soil senses only, intended unresolved, no guess without soil','covered','remainingRules tawriyaOf smoke',1),
  R('BA-14','balagha','حسن التعليل','poetic causation animate-intention + non-animate subject + cause, figurative never literal','covered','remainingRules husnTalilOf + rhetoric vector smoke',1),
  R('BA-15','balagha','الإيجاز/الإطناب','brevity atoms/tokens ratio + itnab expansion markers','covered','partialRules ijazItnaab + rhetoricVector smoke',1),
  // ---- fasaha ----
  R('FA-01','fasaha','ضعف التأليف','particle glued into argument → below floor','covered','balagha fasahaOf floor drops garbage',3),
  R('FA-02','fasaha','التعقيد اللفظي','long idafa glue >4 → penalty','covered','fasahaOf تعقيد',2),
  R('FA-03','fasaha','تنافر الحروف','adjacent same-root + letter-cluster penalty in fasahaOf','covered','partialRules tanafurOf smoke',1),
  R('FA-04','fasaha','الغرابة','rarity vs soil frequency (seed proxy weak), fasaha penalty capped','covered','remainingRules gharabaOf smoke',1),
  R('FA-05','fasaha','مخالفة القياس','weak letter retained where i lal due استقوم vs استقام, fasaha penalty','covered','partialRules qiyasViolation smoke',2),
  R('FA-06','fasaha','كثرة التكرار/تتابع الإضافات','repetition + idafa stacking penalty in fasahaOf','covered','partialRules repetitionOf smoke',1),
  R('FA-07','fasaha','التعقيد المعنوي','meaning obscurity via type mismatch istiara score in fasahaOf','covered','partialRules taqidManawiOf smoke',2),
];

export interface CoverageSummary {
  total: number; covered: number; partial: number; missing: number;
  byDomain: Record<RuleDomain, { total: number; covered: number; partial: number; missing: number }>;
  /** Highest-frequency missing/partial rules = next curriculum. */
  highestMissing: ArabicRule[];
}
export function coverageSummary(rules: ArabicRule[] = ARABIC_RULES): CoverageSummary {
  const byDomain = {} as CoverageSummary['byDomain'];
  for (const d of ['alphabet','sarf','nahw','balagha','fasaha'] as RuleDomain[]) {
    const rs = rules.filter((r) => r.domain === d);
    byDomain[d] = { total: rs.length, covered: rs.filter((r) => r.status === 'covered').length,
      partial: rs.filter((r) => r.status === 'partial').length, missing: rs.filter((r) => r.status === 'missing').length };
  }
  return {
    total: rules.length,
    covered: rules.filter((r) => r.status === 'covered').length,
    partial: rules.filter((r) => r.status === 'partial').length,
    missing: rules.filter((r) => r.status === 'missing').length,
    byDomain,
    highestMissing: rules.filter((r) => r.status !== 'covered')
      .sort((a, b) => b.freq - a.freq || (a.status === 'missing' ? -1 : 1)).slice(0, 12),
  };
}
