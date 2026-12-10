import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fstGenerate } from './fstMorphology';
import { createMizanEngineState, runMizan } from './mizanCore';
import {
  decomposeArabicParticiple,
  decomposeArabicParticipleCandidates,
  decomposeArabicVerb,
  decomposeArabicVerbCandidates,
  deriveMorphologicalEntailments,
  hasVerbSubjectGenderConflict,
  synthesizeMorphWord,
} from './morphologicalAlgebra';
import { analyzeRootTraits } from './phonology';
import {
  applySituationStatement,
  createEmptySituationState,
  parseSituationStatement,
  querySituationState,
} from './situationEngine';

describe('Universal Arabic Morphological Processing & FST Generation Algebra (Read → Process → Generate)', () => {
  it('decomposes unseen Arabic verbs and participles across Forms I–X purely from Root × Wazn', () => {
    assert.deepEqual(decomposeArabicVerb('أضحك')?.root, 'ض-ح-ك');
    assert.equal(decomposeArabicVerb('أضحك')?.form, 'IV');
    assert.deepEqual(decomposeArabicVerb('أجلس')?.root, 'ج-ل-س');
    assert.equal(decomposeArabicVerb('أجلس')?.form, 'IV');
    assert.deepEqual(decomposeArabicVerb('أنام')?.root, 'ن-و-م');
    assert.equal(decomposeArabicVerb('أنام')?.form, 'IV');
    assert.deepEqual(decomposeArabicVerb('علّم')?.root, 'ع-ل-م');
    assert.equal(decomposeArabicVerb('علّم')?.form, 'II');
    assert.deepEqual(decomposeArabicVerb('نظّف')?.root, 'ن-ظ-ف');
    assert.equal(decomposeArabicVerb('نظّف')?.form, 'II');
    assert.deepEqual(decomposeArabicVerb('تعلّم')?.root, 'ع-ل-م');
    assert.equal(decomposeArabicVerb('تعلّم')?.form, 'V');
    assert.deepEqual(decomposeArabicVerb('تقاتل')?.root, 'ق-ت-ل');
    assert.equal(decomposeArabicVerb('تقاتل')?.form, 'VI');
    assert.deepEqual(decomposeArabicVerb('انكسر')?.root, 'ك-س-ر');
    assert.equal(decomposeArabicVerb('انكسر')?.form, 'VII');
    assert.deepEqual(decomposeArabicVerb('اجتهد')?.root, 'ج-ه-د');
    assert.equal(decomposeArabicVerb('اجتهد')?.form, 'VIII');
    assert.deepEqual(decomposeArabicVerb('استخرج')?.root, 'خ-ر-ج');
    assert.equal(decomposeArabicVerb('استخرج')?.form, 'X');

    // Participles (active & passive, masculine & feminine)
    const p1 = decomposeArabicParticiple('مكسور');
    assert.equal(p1?.root, 'ك-س-ر');
    assert.equal(p1?.role, 'passive_participle');

    const p2 = decomposeArabicParticiple('مكتوبة');
    assert.equal(p2?.root, 'ك-ت-ب');
    assert.equal(p2?.role, 'passive_participle');
    assert.equal(p2?.gender, 'F');

    const p3 = decomposeArabicParticiple('الكاسر');
    assert.equal(p3?.root, 'ك-س-ر');
    assert.equal(p3?.role, 'active_participle');

    const p4 = decomposeArabicParticiple('متعلّم');
    assert.equal(p4?.root, 'ع-ل-م');
    assert.equal(p4?.form, 'V');

    const p5 = decomposeArabicParticiple('منكسر');
    assert.equal(p5?.root, 'ك-س-ر');
    assert.equal(p5?.form, 'VII');
  });

  it('applies Laws M1–M5 and synthesizes gender-agreed Classical Arabic live via Bidirectional FST', () => {
    // Law M1: Form IV causative on unseen root ض-ح-ك -> generates ضَحَكَ and ضَاحِكٌ
    const m1 = deriveMorphologicalEntailments({
      root: 'ض-ح-ك',
      form: 'IV',
      agentKey: 'علي',
      agentDisplay: 'علي',
      patientKey: 'زيد',
      patientDisplay: 'زيد',
    });
    assert.ok(m1.some((d) => d.entityKey === 'زيد' && d.form === 'I' && d.slot === 'verb_active'));
    assert.ok(m1.some((d) => d.entityKey === 'زيد' && d.form === 'I' && d.slot === 'active_participle' && d.generatedArabic === 'ضَاحِكٌ'));

    // Law M2: Form II causative-reflexive -> respects rootMatrix (ع-ل-م allows V -> تَعَلَّمَ + مُتَعَلِّمٌ)
    const m2 = deriveMorphologicalEntailments({
      root: 'ع-ل-م',
      form: 'II',
      agentKey: 'معلم',
      agentDisplay: 'المعلم',
      patientKey: 'طالب',
      patientDisplay: 'الطالب',
    });
    assert.ok(m2.some((d) => d.entityKey === 'طالب' && d.form === 'V' && d.generatedArabic === 'تَعَلَّمَ'));
    assert.ok(m2.some((d) => d.entityKey === 'طالب' && d.form === 'V' && d.generatedArabic === 'مُتَعَلِّمٌ'));

    // Law M3 + Feminine Agreement: ك-ت-ب on feminine الرسالة -> synthesizes مَكْتُوبَةٌ & كُتِبَتْ
    const m3Fem = deriveMorphologicalEntailments({
      root: 'ك-ت-ب',
      form: 'I',
      agentKey: 'علي',
      agentDisplay: 'علي',
      patientKey: 'رساله',
      patientDisplay: 'الرسالة',
    });
    assert.ok(m3Fem.some((d) => d.entityKey === 'رساله' && d.slot === 'passive_participle' && d.generatedArabic === 'مَكْتُوبَةٌ'));
    assert.ok(m3Fem.some((d) => d.entityKey === 'علي' && d.slot === 'active_participle' && d.generatedArabic === 'كَاتِبٌ'));
    // Root matrix guard: ك-ت-ب blocks Form VII, so NO Form VII may be over-generated!
    assert.equal(m3Fem.some((d) => d.form === 'VII'), false);

    // Law M3 Mediative VII: ك-س-ر allows Form VII -> synthesizes مَكْسُورٌ + اِنْكَسَرَ + مُنْكَسِرٌ
    const m3Break = deriveMorphologicalEntailments({
      root: 'ك-س-ر',
      form: 'I',
      agentKey: 'خالد',
      agentDisplay: 'خالد',
      patientKey: 'زجاج',
      patientDisplay: 'الزجاج',
    });
    assert.ok(m3Break.some((d) => d.entityKey === 'زجاج' && d.generatedArabic === 'مَكْسُورٌ'));
    assert.ok(m3Break.some((d) => d.entityKey === 'زجاج' && d.form === 'VII' && d.generatedArabic === 'اِنْكَسَرَ'));
    assert.ok(m3Break.some((d) => d.entityKey === 'زجاج' && d.form === 'VII' && d.generatedArabic === 'مُنْكَسِرٌ'));

    // Direct FST check for feminine unseen root ن-ظ-ف II passive participle
    assert.equal(synthesizeMorphWord('ن-ظ-ف', 'II', 'passive_participle', 'F'), 'مُنَظَّفَةٌ');
  });

  it('reasons over completely unseen Arabic verbs end-to-end while enforcing one-way, negation, gender, and Maqṣūr guards', async () => {
    let st = createEmptySituationState();
    const premises = [
      'أضحك علي زيداً',
      'أجلس خالد موسى',
      'رسم طارق اللوحة',
      'زرع الفلاح القمح',
      'نظّف سالم الغرفة',
      'تقاتل خالد مع زيد',
      'لم يقطع النجار الخشب',
      'ضحك عمر',
    ];
    for (const p of premises) {
      const r = await applySituationStatement(p, st);
      assert.equal(r.status, 'VERIFIED', `Failed unseen premise: ${p}`);
      st = r.nextState;
    }

    // M1 Form IV causative deductions on unseen roots
    assert.equal((await querySituationState('هل ضحك زيد؟', st)).status, 'PROVEN_YES');
    assert.equal((await querySituationState('هل زيد ضاحك؟', st)).status, 'PROVEN_YES');
    assert.equal((await querySituationState('هل جلس موسى؟', st)).status, 'PROVEN_YES');
    assert.equal((await querySituationState('هل موسى جالس؟', st)).status, 'PROVEN_YES');

    // M3 Transitive participles + FST feminine synthesis
    const qPaint = await querySituationState('هل اللوحة مرسومة؟', st);
    assert.equal(qPaint.status, 'PROVEN_YES');
    assert.match(qPaint.arabicAnswer, /مَرْسُومَةٌ/);

    const qWheat = await querySituationState('هل القمح مزروع؟', st);
    assert.equal(qWheat.status, 'PROVEN_YES');
    assert.match(qWheat.arabicAnswer, /مَزْرُوعٌ/);

    const qPainter = await querySituationState('من راسم اللوحة؟', st);
    assert.equal(qPainter.status, 'PROVEN_VALUE');
    assert.equal(qPainter.value, 'طارق');

    const qRoomState = await querySituationState('ما حالة الغرفة؟', st);
    assert.equal(qRoomState.status, 'PROVEN_VALUE');
    assert.match(qRoomState.arabicAnswer, /مُنَظَّفَةٌ/);

    // M5 Form VI reciprocal symmetry
    assert.equal((await querySituationState('هل تقاتل زيد؟', st)).status, 'PROVEN_YES');

    // STRICT SOUNDNESS GUARDS:
    // 1. Negation suppresses all positive derivations (`لم يقطع النجار الخشب` !⇒ `الخشب مقطوع`)
    assert.equal((await querySituationState('هل الخشب مقطوع؟', st)).status, 'INSUFFICIENT_EVIDENCE');
    // 2. Strictly one-way converse refusal (`ضحك عمر` !⇒ `أضحك علي عمراً`)
    assert.equal((await querySituationState('هل أضحك علي عمراً؟', st)).status, 'INSUFFICIENT_EVIDENCE');
    // 3. Gender conflict guard: `كتبت الطالب الدرس` MUST NEVER parse as a valid morph_action
    assert.equal(hasVerbSubjectGenderConflict('F', 'الطالب'), true);
    assert.equal(parseSituationStatement('كتبت الطالب الدرس'), null);
    // 4. Maqṣūr ambiguity guard: `ضرب موسى عيسى` MUST yield to AMBIGUOUS_TIE beam (never parse as morph_action)
    assert.equal(parseSituationStatement('ضرب موسى عيسى'), null);
    // 5. Verb/Iḍāfah homograph guard: `علم الطالب` MUST yield to AMBIGUOUS_TIE beam
    assert.equal(parseSituationStatement('علم الطالب'), null);
  });

  it('bridges vocalized verified clauses (كَتَبَ الطَّالِبُ الدَّرْسَ) into live FST morphological queries in MizanCore chat', async () => {
    let engine = await createMizanEngineState(['general']);

    // Turn 1: Strictly vocalized Classical Arabic sentence verified by verifier.ts
    const t1 = await runMizan('كَتَبَ الطَّالِبُ الدَّرْسَ', engine);
    assert.equal(t1.status, 'VERIFIED');
    engine = t1.newState;

    // Turn 2: Follow-up passive participle query resolved from mirrored morphological algebra + FST
    const t2 = await runMizan('هل الدرس مكتوب؟', engine);
    assert.equal(t2.status, 'DEDUCED');
    assert.match(t2.answer, /مَكْتُوبٌ/);
    engine = t2.newState;

    // Turn 3: Follow-up active participle agent query
    const t3 = await runMizan('من كاتب الدرس؟', engine);
    assert.equal(t3.status, 'DEDUCED');
    assert.match(t3.answer, /الطَّالِبُ/);
  });

  it('proves weak, hollow, defective, assimilated, doubled, and ibdāl decompositions via Bidirectional FST round-trip', async () => {
    // 1. Hollow verbs (past, present, jussive) — FST round-trip verified!
    const vSold = decomposeArabicVerb('باع');
    assert.equal(vSold?.root, 'ب-ي-ع');
    assert.equal(vSold?.form, 'I');
    assert.equal(vSold?.rootClass, 'hollow');
    assert.equal(vSold?.fstVerified, true);

    const vLead = decomposeArabicVerb('قاد');
    assert.equal(vLead?.root, 'ق-و-د');
    assert.equal(vLead?.rootClass, 'hollow');
    assert.equal(vLead?.fstVerified, true);

    const vJussSay = decomposeArabicVerb('يقل', { jussiveContext: true });
    assert.equal(vJussSay?.root, 'ق-و-ل');
    assert.equal(vJussSay?.jussive, true);
    assert.equal(vJussSay?.fstVerified, true);

    // 2. Defective verbs (past, present, jussive) — FST round-trip verified!
    const vBuilt = decomposeArabicVerb('بنى');
    assert.equal(vBuilt?.root, 'ب-ن-ي');
    assert.equal(vBuilt?.rootClass, 'defective');
    assert.equal(vBuilt?.fstVerified, true);

    const vRoast = decomposeArabicVerb('شوى');
    assert.equal(vRoast?.root, 'ش-و-ي');
    assert.equal(vRoast?.rootClass, 'defective');
    assert.equal(vRoast?.fstVerified, true);

    const vJussThrow = decomposeArabicVerb('يرم', { jussiveContext: true });
    assert.equal(vJussThrow?.root, 'ر-م-ي');
    assert.equal(vJussThrow?.jussive, true);
    assert.equal(vJussThrow?.fstVerified, true);

    // 3. Doubled verbs (Form I, IV, VIII, X) — FST round-trip verified!
    const vStretch = decomposeArabicVerb('مدّ');
    assert.equal(vStretch?.root, 'م-د-د');
    assert.equal(vStretch?.rootClass, 'doubled');
    assert.equal(vStretch?.fstVerified, true);

    const vStretchPres = decomposeArabicVerb('يمدّ');
    assert.equal(vStretchPres?.root, 'م-د-د');
    assert.equal(vStretchPres?.fstVerified, true);

    const vFormXDoubled = decomposeArabicVerb('استمدّ');
    assert.equal(vFormXDoubled?.root, 'م-د-د');
    assert.equal(vFormXDoubled?.form, 'X');
    assert.equal(vFormXDoubled?.fstVerified, true);

    // 4. Assimilated (`مثال`) imperfect & Form VIII ibdāl (`اتّصل`, `اضطرب`, `ازدهر`, `استقام`)
    const vArrive = decomposeArabicVerb('يصل');
    assert.equal(vArrive?.root, 'و-ص-ل');
    assert.equal(vArrive?.rootClass, 'assimilated');
    assert.equal(vArrive?.fstVerified, true);

    const vConnect = decomposeArabicVerb('اتصل');
    assert.equal(vConnect?.root, 'و-ص-ل');
    assert.equal(vConnect?.form, 'VIII');
    assert.equal(vConnect?.fstVerified, true);

    const vEmphIbdal = decomposeArabicVerb('اضطرب');
    assert.equal(vEmphIbdal?.root, 'ض-ر-ب');
    assert.equal(vEmphIbdal?.form, 'VIII');
    assert.equal(vEmphIbdal?.fstVerified, true);

    const vVoicedIbdal = decomposeArabicVerb('ازدهر');
    assert.equal(vVoicedIbdal?.root, 'ز-ه-ر');
    assert.equal(vVoicedIbdal?.form, 'VIII');
    assert.equal(vVoicedIbdal?.fstVerified, true);

    const vFormXHollow = decomposeArabicVerb('استقام');
    assert.equal(vFormXHollow?.root, 'ق-و-م');
    assert.equal(vFormXHollow?.form, 'X');
    assert.equal(vFormXHollow?.fstVerified, true);

    // 5. Weak & Doubled Participles — FST round-trip verified!
    const pSold = decomposeArabicParticiple('مبيعة');
    assert.equal(pSold?.root, 'ب-ي-ع');
    assert.equal(pSold?.form, 'I');
    assert.equal(pSold?.role, 'passive_participle');
    assert.equal(pSold?.gender, 'F');
    assert.equal(pSold?.fstVerified, true);

    const pBuilt = decomposeArabicParticiple('مبني');
    assert.equal(pBuilt?.root, 'ب-ن-ي');
    assert.equal(pBuilt?.form, 'I');
    assert.equal(pBuilt?.role, 'passive_participle');
    assert.equal(pBuilt?.fstVerified, true);

    const pSeller = decomposeArabicParticiple('بائع');
    assert.equal(pSeller?.root, 'ب-ي-ع');
    assert.equal(pSeller?.role, 'active_participle');
    assert.equal(pSeller?.fstVerified, true);

    const pStretched = decomposeArabicParticiple('ممدود');
    assert.equal(pStretched?.root, 'م-د-د');
    assert.equal(pStretched?.role, 'passive_participle');
    assert.equal(pStretched?.fstVerified, true);

    // 6. E2E Weak-Root Reasoning + Gender-Agreed FST Synthesis + Jussive Negation Suppression
    let st = createEmptySituationState();
    for (const p of ['باع خالد السيارة', 'قاد طارق السفينة', 'بنى المهندس المدرسة', 'مدّ العامل الحبل', 'لم يرم زيد الكرة']) {
      const r = await applySituationStatement(p, st);
      assert.equal(r.status, 'VERIFIED', `Failed weak premise: ${p}`);
      st = r.nextState;
    }

    const qCarSold = await querySituationState('هل السيارة مبيعة؟', st);
    assert.equal(qCarSold.status, 'PROVEN_YES');
    assert.match(qCarSold.arabicAnswer, /مَبِيعَةٌ/);

    const qSeller = await querySituationState('من بائع السيارة؟', st);
    assert.equal(qSeller.status, 'PROVEN_VALUE');
    assert.equal(qSeller.value, 'خالد');

    const qShipLed = await querySituationState('هل السفينة مقودة؟', st);
    assert.equal(qShipLed.status, 'PROVEN_YES');
    assert.match(qShipLed.arabicAnswer, /مَقُودَةٌ/);

    const qSchoolBuilt = await querySituationState('هل المدرسة مبنية؟', st);
    assert.equal(qSchoolBuilt.status, 'PROVEN_YES');
    assert.match(qSchoolBuilt.arabicAnswer, /مَبْنِيَّةٌ/);

    const qRopeStretched = await querySituationState('هل الحبل ممدود؟', st);
    assert.equal(qRopeStretched.status, 'PROVEN_YES');
    assert.match(qRopeStretched.arabicAnswer, /مَمْدُودٌ/);

    // Negated jussive defective (`لم يرم زيد الكرة`) MUST suppress passive state `مرمية`
    assert.equal((await querySituationState('هل الكرة مرمية؟', st)).status, 'INSUFFICIENT_EVIDENCE');
  });

  it('disambiguates unvoweled Form I vs. Form II deterministically via argument valence & semantic types without relaxing soundness guards', async () => {
    let st = createEmptySituationState();
    for (const p of [
      'علم المعلم الطالب الدرس',   // 3 args (+human recipient) -> proves Form II `عَلَّمَ` WITHOUT shadda!
      'علم زيد الخبر',             // 2 args (+info object) -> stays Form I `عَلِمَ`!
      'نظف العامل الغرفة',         // stative Form I root + direct object -> proves Form II `نَظَّفَ` WITHOUT shadda!
      'سخن الطباخ الطعام',         // stative Form I root + direct object -> proves Form II `سَخَّنَ` WITHOUT shadda!
      'لم يعلم الاستاذ سالم المسألة', // negated ditransitive -> suppresses all positive entailments!
    ]) {
      const r = await applySituationStatement(p, st);
      assert.equal(r.status, 'VERIFIED', `Failed valence premise: ${p}`);
      st = r.nextState;
    }

    // Ditransitive unvoweled `علم المعلم الطالب الدرس` -> Form II M2 + M2-Ditransitive + Epistemic transfer!
    assert.equal((await querySituationState('هل تعلّم الطالب؟', st)).status, 'PROVEN_YES');
    assert.equal((await querySituationState('هل الطالب متعلّم؟', st)).status, 'PROVEN_YES');
    assert.equal((await querySituationState('هل يعرف الطالب الدرس؟', st)).status, 'PROVEN_YES');
    assert.equal((await querySituationState('هل المعلم معلّم؟', st)).status, 'PROVEN_YES');

    // Monotransitive unvoweled `علم زيد الخبر` -> stays Form I `عَلِمَ`, NEVER promotes `الخبر` to learner!
    assert.equal((await querySituationState('هل يعرف زيد الخبر؟', st)).status, 'PROVEN_YES');
    assert.equal((await querySituationState('هل تعلّم الخبر؟', st)).status, 'INSUFFICIENT_EVIDENCE');

    // Intransitive-to-transitive Form II promotion without shadda (`نظف`, `سخن`)
    const qRoom = await querySituationState('هل الغرفة منظّفة؟', st);
    assert.equal(qRoom.status, 'PROVEN_YES');
    assert.match(qRoom.arabicAnswer, /مُنَظَّفَةٌ/);

    const qFood = await querySituationState('هل الطعام مسخّن؟', st);
    assert.equal(qFood.status, 'PROVEN_YES');
    assert.match(qFood.arabicAnswer, /مُسَخَّنٌ/);

    // Negated ditransitive suppresses ALL positive entailments
    assert.equal((await querySituationState('هل تعلّم سالم؟', st)).status, 'INSUFFICIENT_EVIDENCE');
    assert.equal((await querySituationState('هل يعرف سالم المسألة؟', st)).status, 'INSUFFICIENT_EVIDENCE');

    // Soundness invariants remain strictly intact
    assert.equal(parseSituationStatement('علم الطالب'), null);
    assert.equal(parseSituationStatement('ضرب موسى عيسى'), null);
    assert.equal(parseSituationStatement('كتبت الطالب الدرس'), null);
  });

  it('handles Phase 1 orthogonal phonology traits: fakk al-idghām, Lafīf Mafrūq/Maqrūn, hamzated seats, and combined hamzated+weak roots without collisions', () => {
    // 1. Geminate / Doubled (`م-د-د`): Idghām + Fakk al-Idghām across Forms I, IV, VIII, X
    assert.equal(fstGenerate({ root: 'م-د-د', form: 'I', slot: 'past_active_3ms' }).surface, 'مَدَّ');
    assert.equal(fstGenerate({ root: 'م-د-د', form: 'I', slot: 'past_active_3fs' }).surface, 'مَدَّتْ');
    const fakk1sg = fstGenerate({ root: 'م-د-د', form: 'I', slot: 'past_active_1sg' });
    assert.equal(fakk1sg.surface, 'مَدَدْتُ');
    assert.ok(fakk1sg.phonologyRules.some((r) => r.ruleId === 'FAKK_IDGHAM_PAST_ACTIVE_1SG'));
    assert.equal(fstGenerate({ root: 'م-د-د', form: 'I', slot: 'past_active_1pl' }).surface, 'مَدَدْنَا');
    assert.equal(fstGenerate({ root: 'م-د-د', form: 'I', slot: 'past_active_3fp' }).surface, 'مَدَدْنَ');
    assert.equal(fstGenerate({ root: 'م-د-د', form: 'I', slot: 'present_active_jussive_3ms' }).surface, 'يَمْدُدْ');
    assert.equal(fstGenerate({ root: 'م-د-د', form: 'I', slot: 'imperative_2ms' }).surface, 'اُمْدُدْ');
    assert.equal(fstGenerate({ root: 'م-د-د', form: 'IV', slot: 'past_active_1sg' }).surface, 'أَمْدَدْتُ');
    assert.equal(fstGenerate({ root: 'م-د-د', form: 'VIII', slot: 'past_active_1sg' }).surface, 'اِمْتَدَدْتُ');
    assert.equal(fstGenerate({ root: 'م-د-د', form: 'X', slot: 'past_active_1sg' }).surface, 'اِسْتَمْدَدْتُ');

    // 2. Double-Weak Lafīf Mafrūq (`و-ف-ي`, `و-ق-ي`) & Lafīf Maqrūn (`ر-و-ي`)
    const wfyTraits = analyzeRootTraits(['و', 'ف', 'ي']);
    assert.equal(wfyTraits.isLafifMafruq, true);
    assert.equal(wfyTraits.isAssimilatedWaw, true);
    assert.equal(wfyTraits.isDefective, true);

    assert.equal(fstGenerate({ root: 'و-ف-ي', form: 'I', slot: 'past_active_3ms' }).surface, 'وَفَى');
    assert.equal(fstGenerate({ root: 'و-ف-ي', form: 'I', slot: 'past_active_1sg' }).surface, 'وَفَيْتُ');
    const yafi = fstGenerate({ root: 'و-ف-ي', form: 'I', slot: 'present_active_3ms' });
    assert.equal(yafi.surface, 'يَفِي');
    assert.ok(yafi.phonologyRules.some((r) => r.ruleId === 'ILAL_ASSIMILATED_WAW_DROP'));
    assert.ok(yafi.phonologyRules.some((r) => r.ruleId === 'ILAL_DEFECTIVE_PRES_ISKAN'));
    // Defective/Lafīf jussive MUST keep short kasra with ZERO trailing sukūn
    assert.equal(fstGenerate({ root: 'و-ف-ي', form: 'I', slot: 'present_active_jussive_3ms' }).surface, 'يَفِ');
    assert.equal(fstGenerate({ root: 'و-ف-ي', form: 'I', slot: 'imperative_2ms' }).surface, 'فِ');
    assert.equal(fstGenerate({ root: 'و-ق-ي', form: 'I', slot: 'present_active_3ms' }).surface, 'يَقِي');
    assert.equal(fstGenerate({ root: 'و-ق-ي', form: 'I', slot: 'present_active_jussive_3ms' }).surface, 'يَقِ');
    assert.equal(fstGenerate({ root: 'و-ق-ي', form: 'I', slot: 'imperative_2ms' }).surface, 'قِ');
    // Form VIII Lafīf Mafrūq composes Stage 1 (IBDAL_FORM8_WAW) + Stage 3 (ILAL_DEFECTIVE_DERIVED_PAST)
    const ittaqa = fstGenerate({ root: 'و-ق-ي', form: 'VIII', slot: 'past_active_3ms' });
    assert.equal(ittaqa.surface, 'اِتَّقَى');
    assert.ok(ittaqa.phonologyRules.some((r) => r.ruleId === 'IBDAL_FORM8_WAW'));
    assert.ok(ittaqa.phonologyRules.some((r) => r.ruleId === 'ILAL_DEFECTIVE_DERIVED_PAST'));
    assert.equal(fstGenerate({ root: 'و-ق-ي', form: 'VIII', slot: 'past_active_3fs' }).surface, 'اِتَّقَتْ');
    assert.equal(fstGenerate({ root: 'و-ق-ي', form: 'VIII', slot: 'present_active_3ms' }).surface, 'يَتَّقِي');

    // Lafīf Maqrūn (`ر-و-ي`): C2 `و` stays consonant, only C3 `ي` undergoes defective iʿlāl
    assert.equal(analyzeRootTraits(['ر', 'و', 'ي']).isLafifMaqrun, true);
    assert.equal(fstGenerate({ root: 'ر-و-ي', form: 'I', slot: 'past_active_3ms' }).surface, 'رَوَى');
    assert.equal(fstGenerate({ root: 'ر-و-ي', form: 'I', slot: 'present_active_3ms' }).surface, 'يَرْوِي');
    assert.equal(fstGenerate({ root: 'ر-و-ي', form: 'I', slot: 'present_active_jussive_3ms' }).surface, 'يَرْوِ');
    assert.equal(fstGenerate({ root: 'ر-و-ي', form: 'I', slot: 'passive_participle' }).surface, 'مَرْوِيٌّ'.normalize('NFC'));

    // 3. Hamzated roots (`أ-ك-ل`, `أ-خ-ذ`, `س-أ-ل`, `ق-ر-أ`): seat shifts, maddah, imperative elision
    assert.equal(fstGenerate({ root: 'أ-ك-ل', form: 'I', slot: 'active_participle' }).surface, 'آكِلٌ');
    assert.equal(fstGenerate({ root: 'أ-ك-ل', form: 'IV', slot: 'past_active_3ms' }).surface, 'آكَلَ');
    assert.equal(fstGenerate({ root: 'أ-ك-ل', form: 'I', slot: 'imperative_2ms' }).surface, 'كُلْ');
    assert.equal(fstGenerate({ root: 'أ-خ-ذ', form: 'I', slot: 'imperative_2ms' }).surface, 'خُذْ');
    assert.equal(fstGenerate({ root: 'أ-خ-ذ', form: 'VIII', slot: 'past_active_3ms' }).surface, 'اِتَّخَذَ');
    assert.equal(fstGenerate({ root: 'س-أ-ل', form: 'I', slot: 'past_passive_3ms' }).surface, 'سُئِلَ');
    assert.equal(fstGenerate({ root: 'س-أ-ل', form: 'I', slot: 'active_participle' }).surface, 'سَائِلٌ');
    assert.equal(fstGenerate({ root: 'س-أ-ل', form: 'I', slot: 'passive_participle' }).surface, 'مَسْؤُولٌ');
    assert.equal(fstGenerate({ root: 'س-أ-ل', form: 'VI', slot: 'past_active_3ms' }).surface, 'تَسَاءَلَ');
    assert.equal(fstGenerate({ root: 'ق-ر-أ', form: 'I', slot: 'past_passive_3ms' }).surface, 'قُرِئَ');
    assert.equal(fstGenerate({ root: 'ق-ر-أ', form: 'I', slot: 'active_participle' }).surface, 'قَارِئٌ');
    assert.equal(fstGenerate({ root: 'ق-ر-أ', form: 'I', slot: 'passive_participle' }).surface, 'مَقْرُوءٌ');
    assert.equal(synthesizeMorphWord('ق-ر-أ', 'I', 'passive_participle', 'F'), 'مَقْرُوءَةٌ');

    // 4. Combined Hamzated + Weak (`أ-ت-ي`, `ج-ي-أ`, `ر-أ-ي`) — ZERO rewrite-order collisions!
    assert.equal(analyzeRootTraits(['أ', 'ت', 'ي']).isCombinedHamzaWeak, true);
    assert.equal(fstGenerate({ root: 'أ-ت-ي', form: 'I', slot: 'past_active_3ms' }).surface, 'أَتَى');
    assert.equal(fstGenerate({ root: 'أ-ت-ي', form: 'I', slot: 'past_active_1sg' }).surface, 'أَتَيْتُ');
    assert.equal(fstGenerate({ root: 'أ-ت-ي', form: 'I', slot: 'present_active_3ms' }).surface, 'يَأْتِي');
    assert.equal(fstGenerate({ root: 'أ-ت-ي', form: 'I', slot: 'present_active_jussive_3ms' }).surface, 'يَأْتِ');
    assert.equal(fstGenerate({ root: 'أ-ت-ي', form: 'I', slot: 'active_participle' }).surface, 'آتِيٌ');
    assert.equal(fstGenerate({ root: 'أ-ت-ي', form: 'IV', slot: 'past_active_3ms' }).surface, 'آتَى');
    assert.equal(fstGenerate({ root: 'أ-ت-ي', form: 'IV', slot: 'present_active_3ms' }).surface, 'يُؤْتِي');

    assert.equal(analyzeRootTraits(['ج', 'ي', 'أ']).isCombinedHamzaWeak, true);
    assert.equal(fstGenerate({ root: 'ج-ي-أ', form: 'I', slot: 'past_active_3ms' }).surface, 'جَاءَ');
    assert.equal(fstGenerate({ root: 'ج-ي-أ', form: 'I', slot: 'past_active_3fs' }).surface, 'جَاءَتْ');
    assert.equal(fstGenerate({ root: 'ج-ي-أ', form: 'I', slot: 'past_active_1sg' }).surface, 'جِئْتُ');
    assert.equal(fstGenerate({ root: 'ج-ي-أ', form: 'I', slot: 'present_active_3ms' }).surface, 'يَجِيءُ');
    assert.equal(fstGenerate({ root: 'ج-ي-أ', form: 'I', slot: 'present_active_jussive_3ms' }).surface, 'يَجِئْ');
    assert.equal(fstGenerate({ root: 'ج-ي-أ', form: 'I', slot: 'imperative_2ms' }).surface, 'جِئْ');

    assert.equal(analyzeRootTraits(['ر', 'أ', 'ي']).isCombinedHamzaWeak, true);
    assert.equal(fstGenerate({ root: 'ر-أ-ي', form: 'I', slot: 'past_active_3ms' }).surface, 'رَأَى');
    assert.equal(fstGenerate({ root: 'ر-أ-ي', form: 'I', slot: 'past_active_1sg' }).surface, 'رَأَيْتُ');
    assert.equal(fstGenerate({ root: 'ر-أ-ي', form: 'I', slot: 'present_active_3ms' }).surface, 'يَرَى');
    assert.equal(fstGenerate({ root: 'ر-أ-ي', form: 'I', slot: 'present_active_jussive_3ms' }).surface, 'يَرَ');
    assert.equal(fstGenerate({ root: 'ر-أ-ي', form: 'I', slot: 'imperative_2ms' }).surface, 'رَ');
    assert.equal(fstGenerate({ root: 'ر-أ-ي', form: 'I', slot: 'active_participle' }).surface, 'رَائِيٌ');
    assert.equal(fstGenerate({ root: 'ر-أ-ي', form: 'I', slot: 'passive_participle' }).surface, 'مَرْئِيٌّ'.normalize('NFC'));
    assert.equal(fstGenerate({ root: 'ر-أ-ي', form: 'IV', slot: 'past_active_3ms' }).surface, 'أَرَى');
    assert.equal(fstGenerate({ root: 'ر-أ-ي', form: 'IV', slot: 'present_active_3ms' }).surface, 'يُرِي');
  });

  it('handles Phase 2 reverse FST round-trip decomposition and preserves genuine lexical ambiguities as ranked candidates', () => {
    // 1. Fakk al-Idghām reverse round-trip (`مددت` MUST be 1sg/fakk, NEVER 3fs `gender: 'F'`)
    const vMadadtu = decomposeArabicVerb('مددت');
    assert.equal(vMadadtu?.root, 'م-د-د');
    assert.equal(vMadadtu?.person, '1sg');
    assert.equal(vMadadtu?.gender, 'M');
    assert.equal(vMadadtu?.fakkIdgham, true);
    assert.equal(vMadadtu?.fstVerified, true);

    const vMadadna = decomposeArabicVerb('مددنا');
    assert.equal(vMadadna?.root, 'م-د-د');
    assert.equal(vMadadna?.person, '1pl');
    assert.equal(vMadadna?.fakkIdgham, true);
    assert.equal(vMadadna?.fstVerified, true);

    const vYamdud = decomposeArabicVerb('يمدد', { jussiveContext: true });
    assert.equal(vYamdud?.root, 'م-د-د');
    assert.equal(vYamdud?.jussive, true);
    assert.equal(vYamdud?.fakkIdgham, true);
    assert.equal(vYamdud?.fstVerified, true);

    const vUmdud = decomposeArabicVerb('امدد');
    assert.equal(vUmdud?.root, 'م-د-د');
    assert.equal(vUmdud?.mood, 'imperative');
    assert.equal(vUmdud?.fakkIdgham, true);
    assert.equal(vUmdud?.fstVerified, true);

    assert.equal(decomposeArabicVerb('أمددت')?.form, 'IV');
    assert.equal(decomposeArabicVerb('امتددت')?.form, 'VIII');
    assert.equal(decomposeArabicVerb('استمددت')?.form, 'X');

    // 2. Lafīf Mafrūq & Maqrūn reverse round-trip (`يفي`/`يقي` MUST NEVER misparse as `ف-ي-ي`/`ق-ي-ي`)
    const vYafi = decomposeArabicVerb('يفي');
    assert.equal(vYafi?.root, 'و-ف-ي');
    assert.equal(vYafi?.traits?.isLafifMafruq, true);
    assert.equal(vYafi?.fstVerified, true);

    const vYaqi = decomposeArabicVerb('يقي');
    assert.equal(vYaqi?.root, 'و-ق-ي');
    assert.equal(vYaqi?.traits?.isLafifMafruq, true);
    assert.equal(vYaqi?.fstVerified, true);

    const vYafiJuss = decomposeArabicVerb('يف', { jussiveContext: true });
    assert.equal(vYafiJuss?.root, 'و-ف-ي');
    assert.equal(vYafiJuss?.jussive, true);
    assert.equal(vYafiJuss?.fstVerified, true);

    const vFiImp = decomposeArabicVerb('فِ');
    assert.equal(vFiImp?.root, 'و-ف-ي');
    assert.equal(vFiImp?.mood, 'imperative');
    assert.equal(vFiImp?.fstVerified, true);

    const vIttaqa = decomposeArabicVerb('اتقى');
    assert.equal(vIttaqa?.root, 'و-ق-ي');
    assert.equal(vIttaqa?.form, 'VIII');
    assert.equal(vIttaqa?.fstVerified, true);

    const vYattaqi = decomposeArabicVerb('يتقي');
    assert.equal(vYattaqi?.root, 'و-ق-ي');
    assert.equal(vYattaqi?.form, 'VIII');
    assert.equal(vYattaqi?.fstVerified, true);

    const vWafaytu = decomposeArabicVerb('وفيت');
    assert.equal(vWafaytu?.root, 'و-ف-ي');
    assert.equal(vWafaytu?.person, '1sg');
    assert.equal(vWafaytu?.fstVerified, true);

    assert.equal(decomposeArabicVerb('روى')?.root, 'ر-و-ي');
    assert.equal(decomposeArabicVerb('يروي')?.root, 'ر-و-ي');
    assert.equal(decomposeArabicParticiple('مروي')?.root, 'ر-و-ي');
    assert.equal(decomposeArabicParticiple('موفي')?.root, 'و-ف-ي');

    // 3. Hamzated & Elided Imperatives (`خذ` NEVER `خ-ذ-ذ`; bare `كل` stays quantifier unless vocalized/imperative)
    const vKhudh = decomposeArabicVerb('خذ');
    assert.equal(vKhudh?.root, 'أ-خ-ذ');
    assert.equal(vKhudh?.mood, 'imperative');
    assert.equal(vKhudh?.fstVerified, true);

    assert.equal(decomposeArabicVerb('كل'), null); // quantifier guard preserved!
    const vKulVoc = decomposeArabicVerb('كُلْ');
    assert.equal(vKulVoc?.root, 'أ-ك-ل');
    assert.equal(vKulVoc?.mood, 'imperative');
    assert.equal(vKulVoc?.fstVerified, true);
    assert.equal(decomposeArabicVerb('كل', { allowImperative: true })?.root, 'أ-ك-ل');

    const vIttakhadha = decomposeArabicVerb('اتخذ');
    assert.equal(vIttakhadha?.root, 'أ-خ-ذ');
    assert.equal(vIttakhadha?.form, 'VIII');
    assert.equal(vIttakhadha?.fstVerified, true);

    // Maddah unpacking & hamza-seat canonicalization (`أ` canonical radical, all FST-verified)
    const pAakil = decomposeArabicParticiple('آكل');
    assert.equal(pAakil?.root, 'أ-ك-ل');
    assert.equal(pAakil?.role, 'active_participle');
    assert.equal(pAakil?.fstVerified, true);

    const pMasool = decomposeArabicParticiple('مسؤول');
    assert.equal(pMasool?.root, 'س-أ-ل');
    assert.equal(pMasool?.role, 'passive_participle');
    assert.equal(pMasool?.fstVerified, true);

    const pQari = decomposeArabicParticiple('قارئ');
    assert.equal(pQari?.root, 'ق-ر-أ');
    assert.equal(pQari?.role, 'active_participle');
    assert.equal(pQari?.fstVerified, true);

    const pMaqru = decomposeArabicParticiple('مقروء');
    assert.equal(pMaqru?.root, 'ق-ر-أ');
    assert.equal(pMaqru?.role, 'passive_participle');
    assert.equal(pMaqru?.fstVerified, true);

    // 4. Combined Hamzated + Weak reverse round-trip (`أ-ت-ي`, `ج-ي-أ`, `ر-أ-ي`)
    assert.equal(decomposeArabicVerb('أتى')?.root, 'أ-ت-ي');
    assert.equal(decomposeArabicVerb('يأتي')?.root, 'أ-ت-ي');
    assert.equal(decomposeArabicVerb('يأت', { jussiveContext: true })?.root, 'أ-ت-ي');
    assert.equal(decomposeArabicVerb('آتى')?.root, 'أ-ت-ي');
    assert.equal(decomposeArabicVerb('آتى')?.form, 'IV');
    assert.equal(decomposeArabicVerb('يؤتي')?.root, 'أ-ت-ي');
    assert.equal(decomposeArabicParticiple('آتي')?.root, 'أ-ت-ي');

    assert.equal(decomposeArabicVerb('جاء')?.root, 'ج-ي-أ');
    assert.equal(decomposeArabicVerb('جاءت')?.root, 'ج-ي-أ');
    assert.equal(decomposeArabicVerb('جاءت')?.gender, 'F');
    assert.equal(decomposeArabicVerb('جئت')?.root, 'ج-ي-أ');
    assert.equal(decomposeArabicVerb('جئت')?.person, '1sg');
    assert.equal(decomposeArabicVerb('يجيء')?.root, 'ج-ي-أ');
    assert.equal(decomposeArabicVerb('يجئ', { jussiveContext: true })?.root, 'ج-ي-أ');

    assert.equal(decomposeArabicVerb('رأى')?.root, 'ر-أ-ي');
    const vYara = decomposeArabicVerb('يرى');
    assert.equal(vYara?.root, 'ر-أ-ي');
    assert.equal(vYara?.jussive, false);
    assert.equal(vYara?.fstVerified, true);
    const vYaraJuss = decomposeArabicVerb('ير', { jussiveContext: true });
    assert.equal(vYaraJuss?.root, 'ر-أ-ي');
    assert.equal(vYaraJuss?.jussive, true);
    assert.equal(vYaraJuss?.fstVerified, true);
    assert.equal(decomposeArabicParticiple('رائي')?.root, 'ر-أ-ي');
    assert.equal(decomposeArabicParticiple('مرئي')?.root, 'ر-أ-ي');
    assert.equal(decomposeArabicParticiple('مرئي')?.fstVerified, true);

    // 5. Genuine Lexical Ambiguity Preservation (Constraint #2): `سائل → س-أ-ل | س-ي-ل` & `مر → م-ر-ر | أ-م-ر`
    const sailCandidates = decomposeArabicParticipleCandidates('سائل');
    const sailRoots = sailCandidates.map((c) => c.root);
    assert.ok(sailRoots.includes('س-أ-ل'), 'سائل must include hamza-medial root س-أ-ل');
    assert.ok(sailRoots.includes('س-ي-ل'), 'سائل must preserve hollow root س-ي-ل as ranked candidate');
    assert.ok(sailCandidates.every((c) => c.fstVerified === true));
    const sailTop = decomposeArabicParticiple('سائل');
    assert.ok((sailTop?.ambiguousCandidates?.length ?? 0) >= 2);
    assert.ok(sailTop?.alternateRoots?.includes('س-ي-ل'));

    const marCandidates = decomposeArabicVerbCandidates('مر');
    const marRoots = marCandidates.map((c) => c.root);
    assert.ok(marRoots.includes('م-ر-ر'), 'مر must include doubled past root م-ر-ر');
    assert.ok(marRoots.includes('أ-م-ر'), 'مر must preserve elided imperative root أ-م-ر');
    assert.ok(marCandidates.every((c) => c.fstVerified === true));
  });
});
