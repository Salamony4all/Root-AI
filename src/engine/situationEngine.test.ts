import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createMizanEngineState, runMizan } from './mizanCore';
import {
  applySituationStatement,
  createEmptySituationState,
  querySituationState,
  runSituationBenchmarkSuite,
} from './situationEngine';

describe('Deterministic Situation Calculus, Comparative DAG & Partition Engine', () => {
  it('tracks multi-hop object carrying, ownership transfer, and release on drop/put', async () => {
    let st = createEmptySituationState();
    const steps = [
      'أخذ موسى المفتاح',
      'دخل موسى المطبخ',
      'ذهب موسى إلى الحديقة',
      'أعطى موسى المفتاح لعلي',
      'دخل علي الصالة',
    ];
    for (const s of steps) {
      const r = await applySituationStatement(s, st);
      assert.equal(r.status, 'VERIFIED', `Failed step: ${s}`);
      st = r.nextState;
    }

    const whereKey = await querySituationState('أين المفتاح؟', st);
    assert.equal(whereKey.status, 'PROVEN_VALUE');
    assert.equal(whereKey.value, 'الصالة');

    const whoKey = await querySituationState('من يملك المفتاح؟', st);
    assert.equal(whoKey.status, 'PROVEN_VALUE');
    assert.equal(whoKey.value, 'علي');

    const formerMusa = await querySituationState('هل ما زال موسى يملك المفتاح؟', st);
    assert.equal(formerMusa.status, 'PROVEN_NO');

    // Ali puts the key in the kitchen, then moves to the roof -> key MUST stay in the kitchen!
    st = (await applySituationStatement('وضع علي المفتاح في المطبخ', st)).nextState;
    st = (await applySituationStatement('ذهب علي إلى السطح', st)).nextState;

    const keyAfterDrop = await querySituationState('أين المفتاح؟', st);
    assert.equal(keyAfterDrop.status, 'PROVEN_VALUE');
    assert.equal(keyAfterDrop.value, 'المطبخ');

    const aliAfterMove = await querySituationState('أين علي؟', st);
    assert.equal(aliAfterMove.status, 'PROVEN_VALUE');
    assert.equal(aliAfterMove.value, 'السطح');
  });

  it('enforces v7 disjoint house-part exclusivity while refusing false negatives on non-disjoint containment places', async () => {
    let st = createEmptySituationState();
    st = (await applySituationStatement('دخل علي المطبخ', st)).nextState;
    st = (await applySituationStatement('لم يغادر علي المطبخ', st)).nextState;

    const stillKitchen = await querySituationState('أين علي؟', st);
    assert.equal(stillKitchen.status, 'PROVEN_VALUE');
    assert.equal(stillKitchen.value, 'المطبخ');

    // Kitchen and garden are disjoint house_parts -> proven NO
    const inGarden = await querySituationState('هل علي في الحديقة؟', st);
    assert.equal(inGarden.status, 'PROVEN_NO');

    // Negated leaving on a disjoint room MUST trigger CONTRADICTION_HALT
    const badNegLeave = await applySituationStatement('لم يغادر علي الحديقة', st);
    assert.equal(badNegLeave.status, 'CONTRADICTION_HALT');

    // Soundness guard: library (مكتبة) can be inside school (مدرسة) -> NOT disjoint, MUST refuse to guess!
    st = (await applySituationStatement('دخل زيد المكتبة', st)).nextState;
    const inSchool = await querySituationState('هل زيد في المدرسة؟', st);
    assert.equal(inSchool.status, 'INSUFFICIENT_EVIDENCE');
  });

  it('tracks mutually exclusive state flips and halts dead-agent & consumed-object contradictions', async () => {
    let st = createEmptySituationState();
    st = (await applySituationStatement('أغلق موسى الباب', st)).nextState;
    assert.equal((await querySituationState('هل الباب مغلق؟', st)).status, 'PROVEN_YES');

    st = (await applySituationStatement('فتح علي الباب', st)).nextState;
    assert.equal((await querySituationState('هل الباب مغلق؟', st)).status, 'PROVEN_NO');
    assert.equal((await querySituationState('هل الباب مفتوح؟', st)).status, 'PROVEN_YES');

    // Dead agent cannot move or act
    st = (await applySituationStatement('مات زيد', st)).nextState;
    assert.equal((await querySituationState('هل زيد حي؟', st)).status, 'PROVEN_NO');
    const deadMove = await applySituationStatement('دخل زيد المطبخ', st);
    assert.equal(deadMove.status, 'CONTRADICTION_HALT');
    assert.ok(deadMove.contradictionWitness);

    // Consumed object cannot be transferred
    st = (await applySituationStatement('أكل موسى التفاحة', st)).nextState;
    const eatTransfer = await applySituationStatement('أعطى موسى التفاحة لعلي', st);
    assert.equal(eatTransfer.status, 'CONTRADICTION_HALT');
  });

  it('solves multi-hop direct & inverse elative comparative DAGs, halts cycles, and refuses partial-order guessing', async () => {
    let st = createEmptySituationState();
    st = (await applySituationStatement('خالد أطول من علي', st)).nextState;
    st = (await applySituationStatement('سالم أقصر من علي', st)).nextState; // inverted edge: علي > سالم
    st = (await applySituationStatement('طارق أقصر من سالم', st)).nextState; // inverted edge: سالم > طارق

    const qInv = await querySituationState('هل طارق أقصر من خالد؟', st);
    assert.equal(qInv.status, 'PROVEN_YES');

    const qFalse = await querySituationState('هل طارق أطول من خالد؟', st);
    assert.equal(qFalse.status, 'PROVEN_NO');

    const qMax = await querySituationState('من الأطول؟', st);
    assert.equal(qMax.status, 'PROVEN_VALUE');
    assert.equal(qMax.value, 'خالد');

    const qMin = await querySituationState('من الأقصر؟', st);
    assert.equal(qMin.status, 'PROVEN_VALUE');
    assert.equal(qMin.value, 'طارق');

    // Cycle contradiction HALT: طارق أطول من خالد violates خالد > علي > سالم > طارق
    const cycleHalt = await applySituationStatement('طارق أطول من خالد', st);
    assert.equal(cycleHalt.status, 'CONTRADICTION_HALT');
    assert.ok(cycleHalt.contradictionWitness);

    // Partial-order refusal: add disconnected branch زيد أطول من عمر -> two incomparable maximal elements!
    st = (await applySituationStatement('زيد أطول من عمر', st)).nextState;
    const qTie = await querySituationState('من الأطول؟', st);
    assert.equal(qTie.status, 'AMBIGUOUS_TIE');
    assert.deepEqual(new Set(qTie.competingCandidates), new Set(['خالد', 'زيد']));
  });

  it('enforces exact BigInt partition conservation (طفل = ولد + بنت) and inventory ledgers with contradiction HALTs', async () => {
    let st = createEmptySituationState();
    st = (await applySituationStatement('في الحديقة 3 أولاد', st)).nextState;
    st = (await applySituationStatement('في الحديقة 4 بنات', st)).nextState;

    const sumChildren = await querySituationState('كم طفلاً في الحديقة؟', st);
    assert.equal(sumChildren.status, 'PROVEN_VALUE');
    assert.equal(sumChildren.value, '7');

    // Inverse subtraction + conservation violation
    st = (await applySituationStatement('في الصالة 15 أطفال', st)).nextState;
    st = (await applySituationStatement('في الصالة 6 أولاد', st)).nextState;
    const subGirls = await querySituationState('كم بنتاً في الصالة؟', st);
    assert.equal(subGirls.status, 'PROVEN_VALUE');
    assert.equal(subGirls.value, '9');

    const badPartition = await applySituationStatement('في الصالة 10 بنات', st);
    assert.equal(badPartition.status, 'CONTRADICTION_HALT');

    // 25-digit BigInt inventory arithmetic + underflow guard
    st = (await applySituationStatement('مع خالد 9999999999999999999999995 كتب', st)).nextState;
    st = (await applySituationStatement('أعطى خالد علياً كتابين', st)).nextState;
    st = (await applySituationStatement('اشترى خالد 7 كتب', st)).nextState;
    const kBooks = await querySituationState('كم كتاباً مع خالد؟', st);
    assert.equal(kBooks.status, 'PROVEN_VALUE');
    assert.equal(kBooks.value, '10000000000000000000000000');

    const underflow = await applySituationStatement('أعطى علي 3 كتب لخالد', st);
    assert.equal(underflow.status, 'CONTRADICTION_HALT');
  });

  it('derives v7 one-way causal (AGENT<-PATIENT) and presupposition (AGENT<-AGENT) entailments while refusing converses and negated premises', async () => {
    let st = createEmptySituationState();
    const premises = [
      'سرّ علي موسى',
      'غمّ الخبر زيداً',
      'أغضب خالد زيداً',
      'أتعب العمل خالداً',
      'برع سالم',
      'فاز خالد',
      'حلم طارق',
      'أكل موسى التفاحة',
      'عطس علي',
      'لم يفز عمر',
    ];
    for (const p of premises) {
      const r = await applySituationStatement(p, st);
      assert.equal(r.status, 'VERIFIED', `Failed premise: ${p}`);
      st = r.nextState;
    }

    // AGENT<-PATIENT causal entailments
    assert.equal((await querySituationState('هل فرح موسى؟', st)).status, 'PROVEN_YES');
    assert.equal((await querySituationState('هل حزن زيد؟', st)).status, 'PROVEN_YES');
    assert.equal((await querySituationState('هل غضب زيد؟', st)).status, 'PROVEN_YES');
    assert.equal((await querySituationState('هل كلّ خالد؟', st)).status, 'PROVEN_YES');

    // AGENT<-AGENT presupposition entailments
    assert.equal((await querySituationState('هل تمرّن سالم؟', st)).status, 'PROVEN_YES');
    assert.equal((await querySituationState('هل حاول خالد؟', st)).status, 'PROVEN_YES');
    assert.equal((await querySituationState('هل تنافس خالد؟', st)).status, 'PROVEN_YES');
    assert.equal((await querySituationState('هل مضغ موسى؟', st)).status, 'PROVEN_YES');
    assert.equal((await querySituationState('هل زفر علي؟', st)).status, 'PROVEN_YES');

    // Cross-module state side effect: حلم -> نوم|I sets awake=false (نائم)
    assert.equal((await querySituationState('هل نام طارق؟', st)).status, 'PROVEN_YES');
    assert.equal((await querySituationState('هل طارق نائم؟', st)).status, 'PROVEN_YES');
    assert.equal((await querySituationState('هل طارق مستيقظ؟', st)).status, 'PROVEN_NO');

    // Negated premise MUST suppress positive entailments (لم يفز عمر !⇒ تنافس/حاول)
    assert.equal((await querySituationState('هل تنافس عمر؟', st)).status, 'INSUFFICIENT_EVIDENCE');
    assert.equal((await querySituationState('هل حاول عمر؟', st)).status, 'INSUFFICIENT_EVIDENCE');

    // Strict soundness guard: entailments are ONE-WAY ONLY (B !⇒ A)
    let stConverse = createEmptySituationState();
    stConverse = (await applySituationStatement('تمرّن سالم', stConverse)).nextState;
    stConverse = (await applySituationStatement('نام طارق', stConverse)).nextState;
    stConverse = (await applySituationStatement('فرح موسى', stConverse)).nextState;
    assert.equal((await querySituationState('هل برع سالم؟', stConverse)).status, 'INSUFFICIENT_EVIDENCE');
    assert.equal((await querySituationState('هل حلم طارق؟', stConverse)).status, 'INSUFFICIENT_EVIDENCE');
    assert.equal((await querySituationState('هل سرّ علي موسى؟', stConverse)).status, 'INSUFFICIENT_EVIDENCE');
  });

  it('activates create, send, perceive verb frames, v7 verb synonyms, and v7 hyponym location inheritance with precondition HALTs', async () => {
    let st = createEmptySituationState();
    st = (await applySituationStatement('صنع علي الصندوق', st)).nextState;
    st = (await applySituationStatement('أرسل علي الرسالة إلى موسى', st)).nextState;
    st = (await applySituationStatement('شاهد علي الصندوق', st)).nextState;
    st = (await applySituationStatement('ذهب موسى إلى المسجد', st)).nextState;
    st = (await applySituationStatement('رجع خالد إلى البيت', st)).nextState;

    // Create + send possession
    const whoBox = await querySituationState('من يملك الصندوق؟', st);
    assert.equal(whoBox.status, 'PROVEN_VALUE');
    assert.equal(whoBox.value, 'علي');

    const whoLetter = await querySituationState('من يملك الرسالة؟', st);
    assert.equal(whoLetter.status, 'PROVEN_VALUE');
    assert.equal(whoLetter.value, 'موسى');

    // Perceive -> v7 entailment (شاهد -> نظر)
    assert.equal((await querySituationState('هل نظر علي؟', st)).status, 'PROVEN_YES');

    // v7 verb synonyms (ذهب <-> سافر, رجع <-> عاد)
    assert.equal((await querySituationState('هل سافر موسى؟', st)).status, 'PROVEN_YES');
    assert.equal((await querySituationState('هل عاد خالد؟', st)).status, 'PROVEN_YES');

    // v7 hyponym chain inheritance on location (المسجد ⊆ مكان عبادة ⊆ بناء) & direct hyponym (حمامة ⊆ حيوان)
    assert.equal((await querySituationState('هل موسى في مكان عبادة؟', st)).status, 'PROVEN_YES');
    assert.equal((await querySituationState('هل موسى في بناء؟', st)).status, 'PROVEN_YES');
    assert.equal((await querySituationState('هل الحمامة حيوان؟', st)).status, 'PROVEN_YES');
    assert.equal((await querySituationState('هل البطريق طائر؟', st)).status, 'PROVEN_YES');

    // Dead-agent HALT on create
    st = (await applySituationStatement('مات زيد', st)).nextState;
    const deadCreate = await applySituationStatement('صنع زيد الكرسي', st);
    assert.equal(deadCreate.status, 'CONTRADICTION_HALT');

    // Destroyed-object HALT on send
    st = (await applySituationStatement('حطم علي الصندوق', st)).nextState;
    const sendDestroyed = await applySituationStatement('أرسل علي الصندوق إلى موسى', st);
    assert.equal(sendDestroyed.status, 'CONTRADICTION_HALT');
  });

  it('works seamlessly in English as well as Arabic (including causal entailments and send frames)', async () => {
    let st = createEmptySituationState();
    st = (await applySituationStatement('Musa took the key', st)).nextState;
    st = (await applySituationStatement('Musa went to the garden', st)).nextState;
    st = (await applySituationStatement('Khalid is taller than Ali', st)).nextState;
    st = (await applySituationStatement('Salim is shorter than Ali', st)).nextState;
    st = (await applySituationStatement('Ali pleased Musa', st)).nextState;
    st = (await applySituationStatement('Musa sent the letter to Ali', st)).nextState;

    const whereKey = await querySituationState('Where is the key?', st);
    assert.equal(whereKey.status, 'PROVEN_VALUE');
    assert.equal(whereKey.value, 'garden');

    const cmp = await querySituationState('Is Salim shorter than Khalid?', st);
    assert.equal(cmp.status, 'PROVEN_YES');

    const pleased = await querySituationState('Did Musa rejoice?', st);
    assert.equal(pleased.status, 'PROVEN_YES');

    const whoLetter = await querySituationState('Who has the letter?', st);
    assert.equal(whoLetter.status, 'PROVEN_VALUE');
    assert.equal(whoLetter.value, 'Ali');
  });

  it('passes all 14 live Outperform-AI adversarial benchmarks deterministically with reproducible SHA-256 bundle hash', async () => {
    const r1 = await runSituationBenchmarkSuite();
    const r2 = await runSituationBenchmarkSuite();
    assert.equal(r1.totalCases, 14);
    assert.equal(r1.passedCases, 14);
    assert.equal(r1.hallucinations, 0);
    assert.equal(r1.bundleSha256, r2.bundleSha256);
    assert.equal(r1.bundleSha256.length, 64);
  });

  it('runs end-to-end through MizanCore paragraph mode, multi-turn chat, and /benchmark-ai', async () => {
    let engine = await createMizanEngineState(['general']);

    // Single-turn multi-sentence Arabic story + query in paragraph mode
    const paraOut = await runMizan(
      'أخذ موسى المفتاح. دخل موسى المطبخ. ذهب موسى إلى الحديقة. أين المفتاح؟',
      engine
    );
    assert.equal(paraOut.status, 'VERIFIED');
    assert.match(paraOut.answer, /الحديقة/);
    engine = paraOut.newState;

    // Follow-up multi-turn query persists world state across turns
    const followUp = await runMizan('هل موسى في المطبخ؟', engine);
    assert.equal(followUp.status, 'DEDUCED');
    assert.match(followUp.answer, /^لا/);
    engine = followUp.newState;

    // /benchmark-ai slash command
    const benchOut = await runMizan('/benchmark-ai', engine);
    assert.equal(benchOut.status, 'VERIFIED');
    assert.match(benchOut.answer, /14\/14 VERIFIED/);
  });
});
