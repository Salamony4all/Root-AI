import test from 'node:test';
import assert from 'node:assert/strict';
import {
  abduceFromBeamResult,
  abduceHornPreconditions,
  abduceSituationQuery,
  confirmSituationHypothesis,
  MAX_ABDUCTIVE_HYPOTHESES,
  parseAbductiveConfirmation,
  querySituationWithAbduction,
} from './abduction';
import { createInitialDiscourseState, processDialogueTurn } from './dialogue';
import { VerifiedFactStore } from './factStore';
import { DEFAULT_HORN_RULES } from './generalReasoner';
import { DEFAULT_LEXICON } from './lexicon';
import { canonicalStringify, ProofCache, runVerificationPipeline } from './proof';
import {
  applySituationStatement,
  createEmptySituationState,
  querySituationState,
} from './situationEngine';
import { disambiguateUnvoweledSentence } from './unvoweledBeam';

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
// (a) STRICT SANDBOX ISOLATION: LIVE STATE IS BIT-IDENTICAL BEFORE & AFTER
// ============================================================================

test('Phase 4 (a): Strict sandbox isolation — live SituationWorldState and goals are bit-identical before and after abduction', async () => {
  const liveState = await applyAll(['استعلم الطالب عن الدرس', 'انفتح الباب']);
  const snapshotBefore = canonicalStringify(liveState);

  const res = await querySituationWithAbduction('هل يعلم الطالب الدرس؟', liveState, {
    maxCandidates: 10, // Must still be hard-capped at <= 3!
  });

  const snapshotAfter = canonicalStringify(liveState);
  assert.equal(snapshotAfter, snapshotBefore, 'Live world state must be bit-identical after sandboxed abduction');
  assert.equal(res.abductionReport?.liveStateHashBefore, res.abductionReport?.liveStateHashAfter);
  assert.equal(liveState.epistemic['طالب'], undefined, 'Live epistemic state must remain untouched');
  assert.equal(Object.keys(liveState.goals['طالب'] ?? {}).length, 1, 'Live desiderative goal ledger must remain untouched');

  // Hard cap K <= 3
  assert.ok(res.abductiveHypotheses && res.abductiveHypotheses.length >= 1);
  assert.ok(res.abductiveHypotheses.length <= MAX_ABDUCTIVE_HYPOTHESES);
  assert.ok(res.abductiveHypotheses.length <= 3);
});

// ============================================================================
// (b) CONTRADICTION & SOUNDNESS PRUNING (SITUATION + PHASE 3 + HORN KB)
// ============================================================================

test('Phase 4 (b1): Contradiction pruning removes dead-agent, destroyed-object, and Form X non-resolving candidates', async () => {
  // 1. Dead teacher `مات المعلم` + Form X `استعلم الطالب عن الدرس`:
  //    `علّم المعلم الطالب الدرس` and `أخبر المعلم الطالب الدرس` MUST be pruned by CONTRADICTION_HALT!
  //    And Form X `استعلم الطالب الدرس` MUST be pruned by DID_NOT_RESOLVE (seeks != knows)!
  const sDeadTeacher = await applyAll(['مات المعلم', 'استعلم الطالب عن الدرس']);
  const baseQ = await querySituationState('هل يعلم الطالب الدرس؟', sDeadTeacher);
  assert.equal(baseQ.status, 'INSUFFICIENT_EVIDENCE');

  const report = await abduceSituationQuery('هل يعلم الطالب الدرس؟', baseQ, sDeadTeacher, {
    extraCandidates: [
      {
        premiseAr: 'استعلم الطالب الدرس',
        premiseEn: 'Student sought knowledge of lesson (Form X)',
        rationale: 'Adversarial soundness test: Form X seeks must NEVER prove knows.',
        source: 'SITUATION_PRECONDITION',
      },
    ],
  });

  assert.equal(report.originalStatus, 'INSUFFICIENT_EVIDENCE');
  assert.equal(report.liveStateHashBefore, report.liveStateHashAfter);

  // Dead teacher hypotheses were tested & pruned by CONTRADICTION_HALT
  const prunedByDeadTeacher = report.prunedCandidates.filter(
    (p) => p.prunedBy === 'CONTRADICTION_HALT' && p.proposedPremiseAr.includes('المعلم')
  );
  assert.ok(prunedByDeadTeacher.length >= 1, 'Dead teacher teaching/informing candidate must be pruned via CONTRADICTION_HALT');

  // Adversarial Form X candidate was pruned because seeks NEVER proves knows
  const prunedFormX = report.prunedCandidates.find(
    (p) => p.proposedPremiseAr === 'استعلم الطالب الدرس' && p.prunedBy === 'DID_NOT_RESOLVE'
  );
  assert.ok(prunedFormX, 'Form X seeks candidate must be pruned and never treated as knows');

  // Surviving minimal proposals contain only consistent learning/acquisition premises (<= 3)
  assert.ok(report.abductiveHypotheses.length >= 1 && report.abductiveHypotheses.length <= 3);
  for (const h of report.abductiveHypotheses) {
    assert.equal(h.kind, 'ABDUCTIVE_HYPOTHESIS');
    assert.equal(h.status, 'UNPROVEN_HYPOTHESIS');
    assert.equal(h.requiresUserConfirmation, true);
    assert.ok(!h.proposedPremiseAr.includes('المعلم'), 'Dead teacher must never survive pruning');
  }

  // 2. Dead agent location query: `مات موسى` -> `هل موسى في المطبخ؟` prunes ALL motion candidates!
  const sDeadMusa = await applyAll(['مات موسى']);
  const qDeadLoc = await querySituationWithAbduction('هل موسى في المطبخ؟', sDeadMusa);
  assert.equal(qDeadLoc.status, 'INSUFFICIENT_EVIDENCE');
  assert.equal(qDeadLoc.abductiveHypotheses?.length ?? 0, 0, 'All motion hypotheses for a dead agent must be pruned');
  assert.ok(
    qDeadLoc.abductionReport?.prunedCandidates.some((p) => p.prunedBy === 'CONTRADICTION_HALT'),
    'Dead-agent motion candidates must be recorded as CONTRADICTION_HALT'
  );

  // 3. Consumed/destroyed object: `أكل موسى التفاحة` -> `هل يملك علي التفاحة؟` prunes `أخذ علي التفاحة`!
  const sEaten = await applyAll(['أكل موسى التفاحة']);
  const qEaten = await querySituationWithAbduction('هل يملك علي التفاحة؟', sEaten);
  assert.equal(qEaten.status, 'INSUFFICIENT_EVIDENCE');
  assert.equal(qEaten.abductiveHypotheses?.length ?? 0, 0, 'Destroyed/consumed object acquisition must be pruned');
  assert.ok(
    qEaten.abductionReport?.prunedCandidates.some((p) => p.prunedBy === 'CONTRADICTION_HALT')
  );
});

test('Phase 4 (b2): Horn KB sandbox abduction proposes missing R1 antecedent and prunes polarity contradictions without mutating KB', async () => {
  const store = new VerifiedFactStore();
  const emptyFacts = store.getAll();
  const hashEmptyBefore = canonicalStringify(emptyFacts);

  // Case 1: Empty KB — Horn Rule R1 (ك-ت-ب ⇒ ع-ل-م) proposes `كَتَبَ الطَّالِبُ الدَّرْسَ` in sandbox!
  const repOpen = await abduceHornPreconditions({
    targetVerbRoot: 'ع-ل-م',
    targetSubject: 'الطَّالِبُ',
    targetObject: 'الدَّرْسَ',
    liveFacts: emptyFacts,
    rules: DEFAULT_HORN_RULES,
    corpus: DEFAULT_LEXICON,
  });

  assert.equal(canonicalStringify(emptyFacts), hashEmptyBefore, 'Live Horn facts array must be bit-identical');
  assert.equal(repOpen.originalStatus, 'INSUFFICIENT_EVIDENCE');
  assert.equal(repOpen.liveStateHashBefore, repOpen.liveStateHashAfter);
  assert.ok(repOpen.abductiveHypotheses.length >= 1 && repOpen.abductiveHypotheses.length <= 3);
  assert.equal(repOpen.abductiveHypotheses[0].kind, 'ABDUCTIVE_HYPOTHESIS');
  assert.equal(repOpen.abductiveHypotheses[0].source, 'HORN_RULE_PRECONDITION');
  assert.match(repOpen.abductiveHypotheses[0].proposedPremiseAr, /كَتَبَ/);

  // Case 2: Commit explicit negation `لَمْ يَكْتُبْ الطَّالِبُ الدَّرْسَ` — sandbox MUST prune `كَتَبَ الطَّالِبُ الدَّرْسَ`!
  const negRun = await runVerificationPipeline('لَمْ يَكْتُبْ الطَّالِبُ الدَّرْسَ', DEFAULT_LEXICON);
  assert.equal(negRun.verification.status, 'VERIFIED');
  const commitNeg = store.commit(negRun);
  assert.equal(commitNeg.committed, true);
  const liveFactsWithNeg = store.getAll();

  const repPruned = await abduceHornPreconditions({
    targetVerbRoot: 'ع-ل-م',
    targetSubject: 'الطَّالِبُ',
    targetObject: 'الدَّرْسَ',
    liveFacts: liveFactsWithNeg,
    rules: DEFAULT_HORN_RULES,
    corpus: DEFAULT_LEXICON,
  });

  assert.equal(repPruned.liveStateHashBefore, repPruned.liveStateHashAfter);
  assert.ok(
    repPruned.prunedCandidates.some(
      (p) => p.prunedBy === 'CONTRADICTION_HALT' && /كَتَبَ/.test(p.proposedPremiseAr)
    ),
    'Negated R1 antecedent (كَتَبَ) must be pruned via CONTRADICTION_HALT'
  );
  assert.ok(
    repPruned.abductiveHypotheses.every((h) => !/كَتَبَ/.test(h.proposedPremiseAr)),
    'Contradicted R1 antecedent must never survive into abductiveHypotheses'
  );
  assert.ok(
    repPruned.abductiveHypotheses.some((h) => /دَرَسَ/.test(h.proposedPremiseAr)),
    'Consistent alternative Horn rule R2 (دَرَسَ) should cleanly survive sandbox verification'
  );
  assert.equal(store.getAll().length, 1, 'Live VerifiedFactStore must remain untouched');
});

// ============================================================================
// (c) NO STATUS LAUNDERING: INSUFFICIENT_EVIDENCE & AMBIGUOUS_TIE NEVER BECOME VERIFIED
// ============================================================================

test('Phase 4 (c): No status laundering on unvoweledBeam AMBIGUOUS_TIE and partial-order AMBIGUOUS_TIE', async () => {
  // 1. Unvoweled lexical ambiguity (`علم الطالب` -> AMBIGUOUS_TIE)
  const beam = disambiguateUnvoweledSentence('علم الطالب', DEFAULT_LEXICON);
  assert.equal(beam.status, 'AMBIGUOUS_TIE');

  const liveFacts = new VerifiedFactStore().getAll();
  const beamReport = await abduceFromBeamResult(beam, liveFacts, DEFAULT_LEXICON);
  assert.equal(beamReport.originalStatus, 'AMBIGUOUS_TIE');
  assert.equal(beamReport.liveStateHashBefore, beamReport.liveStateHashAfter);
  assert.ok(beamReport.abductiveHypotheses.length >= 1 && beamReport.abductiveHypotheses.length <= 3);
  for (const h of beamReport.abductiveHypotheses) {
    assert.equal(h.kind, 'ABDUCTIVE_HYPOTHESIS');
    assert.equal(h.status, 'UNPROVEN_HYPOTHESIS');
    assert.equal(h.source, 'UNVOWELED_BEAM_TIE');
    assert.equal(h.requiresUserConfirmation, true);
    assert.match(h.proposalHash, /^[0-9a-f]{64}$/);
  }

  // 2. Partial-order superlative `AMBIGUOUS_TIE` (`من الأطول؟`)
  const partialState = await applyAll(['ألف أطول من باء', 'جيم أطول من دال']);
  const qTie = await querySituationWithAbduction('من الأطول؟', partialState);
  assert.equal(qTie.status, 'AMBIGUOUS_TIE', 'Primary status MUST remain AMBIGUOUS_TIE — never laundered!');
  assert.ok(qTie.abductiveHypotheses && qTie.abductiveHypotheses.length === 2);
  for (const h of qTie.abductiveHypotheses) {
    assert.equal(h.kind, 'ABDUCTIVE_HYPOTHESIS');
    assert.equal(h.status, 'UNPROVEN_HYPOTHESIS');
    assert.equal(h.source, 'PARTIAL_ORDER_TIE');
  }
});

// ============================================================================
// (d) EXPLICIT USER CONFIRMATION PROMOTION (UNIT + MULTI-TURN DIALOGUE)
// ============================================================================

test('Phase 4 (d1): Explicit user confirmation promotes a single hypothesis into live state via confirmSituationHypothesis', async () => {
  const s0 = await applyAll(['استعلم الطالب عن الدرس']);
  const q0 = await querySituationWithAbduction('هل يعلم الطالب الدرس؟', s0);
  assert.equal(q0.status, 'INSUFFICIENT_EVIDENCE');
  assert.ok(q0.abductiveHypotheses && q0.abductiveHypotheses.length >= 1);

  // Confirm parser accepts Arabic and English confirmations
  const picked = parseAbductiveConfirmation('تأكيد 1', q0.abductiveHypotheses);
  assert.ok(picked);
  assert.equal(picked.rank, 1);

  const promo = await confirmSituationHypothesis(picked, s0, 'هل يعلم الطالب الدرس؟');
  assert.equal(promo.promoted, true);
  assert.equal(promo.requeryResult?.status, 'PROVEN_YES');

  // Original s0 STILL untouched; new state has proven knowledge!
  assert.equal(s0.epistemic['طالب'], undefined);
  assert.equal(promo.nextState.epistemic['طالب']?.['درس']?.knows, true);
});

test('Phase 4 (d2): End-to-end multi-turn dialogue keeps HALTED/INSUFFICIENT_EVIDENCE until explicit user confirmation on next turn', async () => {
  const store = new VerifiedFactStore();
  const cache = new ProofCache();
  let state = createInitialDiscourseState();

  const runTurn = async (text: string) => {
    const res = await processDialogueTurn({
      userInput: text,
      state,
      facts: store.getAll(),
      rules: DEFAULT_HORN_RULES,
      corpus: DEFAULT_LEXICON,
      proofCache: cache,
      onCommitVerifiedRun: (run) => {
        const c = store.commit(run);
        return {
          committedFact: c.fact,
          duplicate: c.duplicate,
          updatedFacts: store.getAll(),
          contradiction: c.contradiction,
          contradictionReason: c.reason,
        };
      },
    });
    state = res.nextState;
    return res;
  };

  // Turn 1: Form X desiderative statement (`استعلم الطالب عن الدرس`) -> seeks ONLY!
  const t1 = await runTurn('استعلم الطالب عن الدرس');
  assert.equal(t1.assistantMessage.status, 'VERIFIED');
  assert.equal(state.situationState?.epistemic['طالب'], undefined);

  // Turn 2: Ask whether student knows the lesson -> MUST stay HALTED (INSUFFICIENT_EVIDENCE), with ABDUCTIVE_HYPOTHESIS[]!
  const snapshotBeforeT2 = canonicalStringify(state.situationState);
  const t2 = await runTurn('هل يعلم الطالب الدرس؟');
  assert.equal(t2.assistantMessage.status, 'HALTED', 'Must NOT launder INSUFFICIENT_EVIDENCE into DEDUCED/VERIFIED');
  assert.equal(canonicalStringify(state.situationState), snapshotBeforeT2, 'Live situationState must be untouched during abduction turn');
  assert.ok(t2.assistantMessage.abductiveHypotheses && t2.assistantMessage.abductiveHypotheses.length >= 1);
  assert.ok(t2.assistantMessage.abductiveHypotheses.length <= 3);
  assert.equal(t2.assistantMessage.abductiveHypotheses[0].kind, 'ABDUCTIVE_HYPOTHESIS');
  assert.ok(state.pendingAbductiveHypotheses, 'Pending hypotheses must await user confirmation');

  // Turn 3: User explicitly confirms hypothesis #1 ("confirm 1") -> cleanly promoted & re-answered!
  const t3 = await runTurn('confirm 1');
  assert.equal(t3.assistantMessage.status, 'DEDUCED');
  assert.equal(t3.nextState.pendingAbductiveHypotheses, null, 'Pending hypotheses must clear after confirmation');
  assert.equal(t3.nextState.situationState?.epistemic?.['طالب']?.['درس']?.knows, true);

  // Turn 4: Follow-up query is now strictly PROVEN_YES / DEDUCED!
  const t4 = await runTurn('هل يعلم الطالب الدرس؟');
  assert.equal(t4.assistantMessage.status, 'DEDUCED');
  assert.equal(t4.assistantMessage.abductiveHypotheses, undefined);
});
