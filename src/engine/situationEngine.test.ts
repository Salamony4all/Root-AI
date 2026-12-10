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

  it('works seamlessly in English as well as Arabic', async () => {
    let st = createEmptySituationState();
    st = (await applySituationStatement('Musa took the key', st)).nextState;
    st = (await applySituationStatement('Musa went to the garden', st)).nextState;
    st = (await applySituationStatement('Khalid is taller than Ali', st)).nextState;
    st = (await applySituationStatement('Salim is shorter than Ali', st)).nextState;

    const whereKey = await querySituationState('Where is the key?', st);
    assert.equal(whereKey.status, 'PROVEN_VALUE');
    assert.equal(whereKey.value, 'garden');

    const cmp = await querySituationState('Is Salim shorter than Khalid?', st);
    assert.equal(cmp.status, 'PROVEN_YES');
  });

  it('passes all 8 live Outperform-AI adversarial benchmarks deterministically with reproducible SHA-256 bundle hash', async () => {
    const r1 = await runSituationBenchmarkSuite();
    const r2 = await runSituationBenchmarkSuite();
    assert.equal(r1.totalCases, 8);
    assert.equal(r1.passedCases, 8);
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
    assert.match(benchOut.answer, /8\/8 VERIFIED/);
  });
});
