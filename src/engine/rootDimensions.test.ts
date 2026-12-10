import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateWaznCausalTransition,
  getRootDimension,
  registerRootDimension,
  unregisterRootDimension,
  WAZN_CAUSAL_OPERATORS,
} from './rootDimensions';
import {
  applySituationStatement,
  createEmptySituationState,
  parseSituationStatement,
  querySituationState,
} from './situationEngine';

async function applyAll(statements: string[]) {
  let state = createEmptySituationState();
  for (const s of statements) {
    const res = await applySituationStatement(s, state);
    assert.equal(res.status, 'VERIFIED', `Expected VERIFIED for "${s}", got ${res.status}`);
    state = res.nextState;
  }
  return state;
}

// ============================================================================
// 1. PURE ALGEBRAIC WAZN OPERATOR INVARIANTS
// ============================================================================

test('Phase 3 Algebra: all 7 Wazn operators are defined purely over RootDimensionSpec', () => {
  assert.deepEqual(Object.keys(WAZN_CAUSAL_OPERATORS).sort(), ['I', 'II', 'IV', 'V', 'VII', 'VIII', 'X']);
  assert.equal(WAZN_CAUSAL_OPERATORS.V.encodesExternalAgent, false);
  assert.equal(WAZN_CAUSAL_OPERATORS.VII.encodesExternalAgent, false);
  assert.equal(WAZN_CAUSAL_OPERATORS.X.goalLedgerOnly, true);

  // Negation strictly suppresses every Wazn operator
  for (const form of ['I', 'II', 'IV', 'V', 'VII', 'VIII', 'X'] as const) {
    const out = evaluateWaznCausalTransition({
      root: 'ف-ت-ح',
      form,
      agentKey: 'علي',
      agentDisplay: 'علي',
      patientKey: 'باب',
      patientDisplay: 'الباب',
      negated: true,
    });
    assert.deepEqual(out, [], `Negated Form ${form} must emit zero causal transitions`);
  }
});

// ============================================================================
// 2. STRICT ONE-WAY GUARDS: FORM V & FORM VII (UPDATE STATE, REFUSE UNSTATED AGENT)
// ============================================================================

test('Phase 3 Form VII (انفتح الباب): sets openness=true while strictly refusing to infer an unstated agent', async () => {
  const state = await applyAll(['انفتح الباب']);

  const qOpen = await querySituationState('هل الباب مفتوح؟', state);
  assert.equal(qOpen.status, 'PROVEN_YES');

  const qClosed = await querySituationState('هل الباب مغلق؟', state);
  assert.equal(qClosed.status, 'PROVEN_NO');

  // Strict one-way guard: MUST refuse to infer who opened the door!
  const qWhoVerb = await querySituationState('من فتح الباب؟', state);
  assert.equal(qWhoVerb.status, 'INSUFFICIENT_EVIDENCE');

  const qWhoPart = await querySituationState('من فاتح الباب؟', state);
  assert.equal(qWhoPart.status, 'INSUFFICIENT_EVIDENCE');
});

test('Phase 3 Form VII (انكسر الزجاج): sets intact=false (broken) while strictly refusing unstated agent', async () => {
  const state = await applyAll(['انكسر الزجاج']);

  const qBroken = await querySituationState('هل الزجاج مكسور؟', state);
  assert.equal(qBroken.status, 'PROVEN_YES');

  const qIntact = await querySituationState('هل الزجاج سليم؟', state);
  assert.equal(qIntact.status, 'PROVEN_NO');

  const qWhoVerb = await querySituationState('من كسر الزجاج؟', state);
  assert.equal(qWhoVerb.status, 'INSUFFICIENT_EVIDENCE');

  const qWhoPart = await querySituationState('من الكاسر؟', state);
  assert.equal(qWhoPart.status, 'INSUFFICIENT_EVIDENCE');
});

test('Phase 3 Form V (تنظّفت الغرفة & unvoweled تنظفت الغرفة): updates cleanliness=true and refuses unstated agent', async () => {
  for (const clause of ['تنظّفت الغرفة', 'تنظفت الغرفة']) {
    const state = await applyAll([clause]);

    const qClean = await querySituationState('هل الغرفة نظيفة؟', state);
    assert.equal(qClean.status, 'PROVEN_YES', `Expected clean=YES for "${clause}"`);

    const qDirty = await querySituationState('هل الغرفة متسخة؟', state);
    assert.equal(qDirty.status, 'PROVEN_NO', `Expected dirty=NO for "${clause}"`);

    const qWhoVerb = await querySituationState('من نظّف الغرفة؟', state);
    assert.equal(qWhoVerb.status, 'INSUFFICIENT_EVIDENCE', `Form V "${clause}" must refuse unstated agent`);

    const qWhoPart = await querySituationState('من منظّف الغرفة؟', state);
    assert.equal(qWhoPart.status, 'INSUFFICIENT_EVIDENCE');
  }

  // Contrast: explicit causative Form II DOES record the stated agent!
  const causalState = await applyAll(['نظّف سالم الغرفة']);
  const qClean2 = await querySituationState('هل الغرفة نظيفة؟', causalState);
  assert.equal(qClean2.status, 'PROVEN_YES');
  const qWho2 = await querySituationState('من نظّف الغرفة؟', causalState);
  assert.equal(qWho2.status, 'PROVEN_VALUE');
  assert.equal(qWho2.value, 'سالم');
});

// ============================================================================
// 3. FORM VIII MEDIAL / REFLEXIVE: APPLIES TRANSITION TO SUBJECT/AGENT ITSELF
// ============================================================================

test('Phase 3 Form VIII Medial/Reflexive (اقترب, اغتسل, امتلأ, احترق): updates subject/agent itself', async () => {
  // اقترب زيد من المدرسة -> proximity=true strictly on زيد (NOT المدرسة!)
  const sNear = await applyAll(['اقترب زيد من المدرسة']);
  assert.equal((await querySituationState('هل زيد قريب؟', sNear)).status, 'PROVEN_YES');
  assert.equal((await querySituationState('هل زيد بعيد؟', sNear)).status, 'PROVEN_NO');
  assert.equal(sNear.states['مدرسه']?.proximity, undefined, 'Reference object must NOT receive subject reflexive state');

  // اغتسل خالد -> cleanliness=true on خالد
  const sWash = await applyAll(['اغتسل خالد']);
  assert.equal((await querySituationState('هل خالد مغتسل؟', sWash)).status, 'PROVEN_YES');
  assert.equal((await querySituationState('هل خالد نظيف؟', sWash)).status, 'PROVEN_YES');

  // امتلأ الكوب -> fullness=true on الكوب
  const sFull = await applyAll(['امتلأ الكوب']);
  assert.equal((await querySituationState('هل الكوب ممتلئ؟', sFull)).status, 'PROVEN_YES');
  assert.equal((await querySituationState('هل الكوب فارغ؟', sFull)).status, 'PROVEN_NO');

  // احترق الورق -> burned=true on الورق
  const sBurn = await applyAll(['احترق الورق']);
  assert.equal((await querySituationState('هل الورق محترق؟', sBurn)).status, 'PROVEN_YES');
});

// ============================================================================
// 4. FORM X DESIDERATIVE GOAL LEDGER: SEEKS ONLY, NEVER ASSERTS ACHIEVED STATE
// ============================================================================

test('Phase 3 Form X Desiderative Ledger (استعلم, استفتح, استعان): writes seeks(...) only and NEVER asserts achieved state', async () => {
  // 1. استعلم زيد عن الخبر
  const s1 = await applyAll(['استعلم زيد عن الخبر']);
  const zaydGoals = Object.values(s1.goals['زيد'] ?? {});
  assert.equal(zaydGoals.length, 1);
  assert.equal(zaydGoals[0].root, 'ع-ل-م');
  assert.equal(zaydGoals[0].dimension, 'knowledge');
  assert.equal(zaydGoals[0].targetPolarity, true);
  assert.equal(zaydGoals[0].targetEntityDisplay, 'الخبر');

  assert.equal((await querySituationState('هل يستعلم زيد عن الخبر؟', s1)).status, 'PROVEN_YES');
  const qWhat1 = await querySituationState('ماذا يطلب زيد؟', s1);
  assert.equal(qWhat1.status, 'PROVEN_VALUE');
  assert.equal(qWhat1.value, 'الخبر');

  // STRICT SOUNDNESS: Form X NEVER asserts knows(زيد, الخبر)!
  assert.equal(s1.epistemic['زيد'], undefined);
  assert.equal(s1.states['زيد'], undefined);
  assert.equal((await querySituationState('هل يعلم زيد الخبر؟', s1)).status, 'INSUFFICIENT_EVIDENCE');

  // 2. استفتح علي الباب
  const s2 = await applyAll(['استفتح علي الباب']);
  const aliGoals = Object.values(s2.goals['علي'] ?? {});
  assert.equal(aliGoals.length, 1);
  assert.equal(aliGoals[0].root, 'ف-ت-ح');
  assert.equal(aliGoals[0].dimension, 'openness');
  assert.equal(aliGoals[0].targetEntityDisplay, 'الباب');

  assert.equal((await querySituationState('هل يستفتح علي الباب؟', s2)).status, 'PROVEN_YES');
  // STRICT SOUNDNESS: Form X NEVER asserts open(الباب)!
  assert.equal(s2.states['باب'], undefined);
  assert.equal((await querySituationState('هل الباب مفتوح؟', s2)).status, 'INSUFFICIENT_EVIDENCE');

  // 3. استعان الطالب بالمعلم
  const s3 = await applyAll(['استعان الطالب بالمعلم']);
  const studentGoals = Object.values(s3.goals['طالب'] ?? {});
  assert.equal(studentGoals.length, 1);
  assert.equal(studentGoals[0].root, 'ع-و-ن');
  assert.equal(studentGoals[0].dimension, 'assistance');
  assert.equal(studentGoals[0].targetEntityDisplay, 'المعلم');

  assert.equal((await querySituationState('هل يستعين الطالب بالمعلم؟', s3)).status, 'PROVEN_YES');
  // STRICT SOUNDNESS: Form X NEVER asserts assisted(الطالب)!
  assert.equal(s3.states['طالب'], undefined);
  assert.equal((await querySituationState('هل الطالب معان؟', s3)).status, 'INSUFFICIENT_EVIDENCE');
});

// ============================================================================
// 5. NEGATION SUPPRESSION ACROSS DERIVED FORMS
// ============================================================================

test('Phase 3 Negation Guard: negated Form VII, VIII, and X emit zero state or goal transitions', async () => {
  const s7 = await applyAll(['لم ينفتح الباب']);
  assert.equal(s7.states['باب'], undefined);
  assert.equal((await querySituationState('هل الباب مفتوح؟', s7)).status, 'INSUFFICIENT_EVIDENCE');

  const s8 = await applyAll(['لم يغتسل خالد']);
  assert.equal(s8.states['خالد'], undefined);
  assert.equal((await querySituationState('هل خالد مغتسل؟', s8)).status, 'INSUFFICIENT_EVIDENCE');

  const s10 = await applyAll(['لم يستعلم زيد عن الخبر']);
  assert.equal(s10.goals['زيد'], undefined);
  assert.equal((await querySituationState('هل يستعلم زيد عن الخبر؟', s10)).status, 'INSUFFICIENT_EVIDENCE');
});

// ============================================================================
// 6. RUNTIME UNSEEN-ROOT COMPOSITIONALITY PROOF (ZERO HARDCODED VERB MAPS!)
// ============================================================================

test('Phase 3 Unseen-Root Runtime Registration: fresh root-dimension automatically unlocks Forms II, IV, V/VII, VIII, and X', async () => {
  const unseenRoot = 'ش-ح-ن';
  assert.equal(getRootDimension(unseenRoot), undefined, 'Unseen root must NOT be pre-registered');

  registerRootDimension({
    root: unseenRoot,
    dimension: 'charged',
    polarity: true,
    domain: 'physical',
    stateLabelAr: 'مشحون',
    stateLabelEn: 'charged',
    oppositeLabelAr: 'فارغ',
    oppositeLabelEn: 'discharged',
    aliases: ['مشحون', 'مشحونة', 'منشحن', 'مشتحن', 'charged'],
    oppositeAliases: ['غير مشحون', 'discharged'],
  });

  try {
    // Form II (Causative): شحّن علي البطارية -> البطارية.charged = true + stated agent = علي
    const sII = await applyAll(['شحّن علي البطارية']);
    assert.equal((await querySituationState('هل البطارية مشحونة؟', sII)).status, 'PROVEN_YES');
    const qWhoII = await querySituationState('من شحّن البطارية؟', sII);
    assert.equal(qWhoII.status, 'PROVEN_VALUE');
    assert.equal(qWhoII.value, 'علي');

    // Form IV (Causative): أشحن علي الجهاز -> الجهاز.charged = true
    const sIV = await applyAll(['أشحن علي الجهاز']);
    assert.equal((await querySituationState('هل الجهاز مشحون؟', sIV)).status, 'PROVEN_YES');

    // Form V (Medio-Passive One-Way): تشحّن الجهاز -> الجهاز.charged = true, REFUSES unstated agent!
    const sV = await applyAll(['تشحّن الجهاز']);
    assert.equal((await querySituationState('هل الجهاز مشحون؟', sV)).status, 'PROVEN_YES');
    assert.equal((await querySituationState('من شحّن الجهاز؟', sV)).status, 'INSUFFICIENT_EVIDENCE');

    // Form VII (Medio-Passive One-Way): انشحن الجهاز -> الجهاز.charged = true, REFUSES unstated agent!
    const sVII = await applyAll(['انشحن الجهاز']);
    assert.equal((await querySituationState('هل الجهاز مشحون؟', sVII)).status, 'PROVEN_YES');
    assert.equal((await querySituationState('من شحن الجهاز؟', sVII)).status, 'INSUFFICIENT_EVIDENCE');

    // Form VIII (Medial / Reflexive): اشتحن الجهاز -> الجهاز.charged = true on subject itself!
    const sVIII = await applyAll(['اشتحن الجهاز']);
    assert.equal((await querySituationState('هل الجهاز مشحون؟', sVIII)).status, 'PROVEN_YES');
    assert.equal(sVIII.states['جهاز']?.charged?.value, true);

    // Form X (Desiderative Goal Ledger): استشحن علي الجهاز -> seeks(علي, charged=true, target=الجهاز), NEVER asserts الجهاز.charged!
    const sX = await applyAll(['استشحن علي الجهاز']);
    const goalsX = Object.values(sX.goals['علي'] ?? {});
    assert.equal(goalsX.length, 1);
    assert.equal(goalsX[0].root, unseenRoot);
    assert.equal(goalsX[0].dimension, 'charged');
    assert.equal(goalsX[0].targetEntityDisplay, 'الجهاز');
    assert.equal((await querySituationState('هل يستشحن علي الجهاز؟', sX)).status, 'PROVEN_YES');
    assert.equal(sX.states['جهاز'], undefined, 'Form X on unseen root must NEVER assert achieved state');
    assert.equal((await querySituationState('هل الجهاز مشحون؟', sX)).status, 'INSUFFICIENT_EVIDENCE');
  } finally {
    unregisterRootDimension(unseenRoot);
  }

  assert.equal(getRootDimension(unseenRoot), undefined, 'Cleanup must remove runtime unseen root');
});

// ============================================================================
// 7. STANDING SOUNDNESS GUARDS REMAIN INTACT
// ============================================================================

test('Phase 3 Soundness Preservation: gender mismatch and classical ambiguities still yield cleanly', () => {
  assert.equal(parseSituationStatement('كتبت الطالب الدرس'), null);
  assert.equal(parseSituationStatement('ضرب موسى عيسى'), null);
  assert.equal(parseSituationStatement('علم الطالب'), null);
});
