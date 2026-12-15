import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createMizanEngineState,
  runMizan,
  type MizanEngineState,
} from '../src/engine/mizanCore';
import { isValidProofCertificate } from '../src/engine/proofCertificate';
import { solveSymbolicEquation } from '../src/engine/symbolicAlgebra';

async function runTurns(prompts: string[]) {
  let state: MizanEngineState = await createMizanEngineState(['general']);
  const outputs = [];
  for (const prompt of prompts) {
    const res = await runMizan(prompt, state);
    state = res.newState;
    outputs.push(res);
  }
  return { state, outputs };
}

// ----------------------------------------------------------------------------
// GAP 1: CLASS-LEVEL GENERIC SKOLEMIZATION + CLEAN PROOF LABELS + PURE ARABIC NLG
// ----------------------------------------------------------------------------

test('GF-01: Pure Arabic class-level defeasible reasoning without named individuals + zero p_XX leakage', async () => {
  const { outputs } = await runTurns([
    'الطيور تطير عادة',
    'البطريق طائر لا يطير',
    'هل يطير البطريق؟',
  ]);

  // 1. Arabic RULE commit must emit pure Arabic (zero English wrapper leakage)
  assert.equal(outputs[0].status, 'VERIFIED');
  assert.ok(isValidProofCertificate(outputs[0].proofCertificate));
  assert.ok(
    !outputs[0].answer.includes('Verified and compiled rule'),
    `Expected pure Arabic rule reply, got: ${outputs[0].answer}`
  );
  assert.ok(outputs[0].answer.includes('القاعدة'));

  // 2. Arabic compound rule commit
  assert.equal(outputs[1].status, 'VERIFIED');
  assert.ok(isValidProofCertificate(outputs[1].proofCertificate));

  // 3. Generic class query ("هل يطير البطريق؟") must deduce NO via CLASS_SKOLEMIZATION + EXCEPTION
  const q = outputs[2];
  assert.equal(q.status, 'DEDUCED', `Expected DEDUCED, got ${q.status}: ${q.answer}`);
  assert.ok(isValidProofCertificate(q.proofCertificate));
  assert.ok(q.answer.includes('لا'), `Expected negative Arabic answer, got: ${q.answer}`);

  // 4. Proof steps & answer must NEVER leak internal E-Graph IDs like p_70(...)
  const certStepOutputs = q.proofCertificate?.derivationSteps.map((s) => s.output) ?? [];
  const allProofText = [q.answer, ...certStepOutputs].join('\n');
  assert.ok(
    !/\bp_\d+\b/.test(allProofText),
    `Internal E-Graph predicate ID leaked into proof output: ${allProofText}`
  );
});

// ----------------------------------------------------------------------------
// GAP 2: MULTI-HOP CLASS PROPERTY INHERITANCE (IS_A + has_count OVER EGGLOG)
// ----------------------------------------------------------------------------

test('GF-02: Multi-hop class property inheritance ("Every square is a rectangle" + "Every rectangle has 4 sides")', async () => {
  const { outputs } = await runTurns([
    'Every square is a rectangle.',
    'Every rectangle has 4 sides.',
    'How many sides does a square have?',
  ]);

  assert.equal(outputs[0].status, 'VERIFIED');
  assert.equal(outputs[1].status, 'VERIFIED');

  const q = outputs[2];
  assert.equal(q.status, 'DEDUCED', `Expected DEDUCED, got ${q.status}: ${q.answer}`);
  assert.ok(isValidProofCertificate(q.proofCertificate));
  assert.ok(q.answer.includes('4'), `Expected deduced count 4, got: ${q.answer}`);
});

test('GF-03: 3-hop transitive class property inheritance + zero regression on personal inventory queries', async () => {
  const { outputs } = await runTurns([
    'Every square is a rhombus.',
    'Every rhombus is a parallelogram.',
    'Every parallelogram has 4 angles.',
    'How many angles does a square have?',
  ]);

  const q = outputs[3];
  assert.equal(q.status, 'DEDUCED', `Expected DEDUCED on 3-hop chain, got ${q.status}: ${q.answer}`);
  assert.ok(isValidProofCertificate(q.proofCertificate));
  assert.ok(q.answer.includes('4'), `Expected 4 angles, got: ${q.answer}`);

  // Personal inventory query must STILL flow cleanly to situationEngine
  const inv = await runTurns(['Sara has 12 apples.', 'How many apples does Sara have?']);
  assert.ok(
    inv.outputs[1].status === 'DEDUCED' || inv.outputs[1].status === 'VERIFIED',
    `Expected inventory answer, got ${inv.outputs[1].status}: ${inv.outputs[1].answer}`
  );
  assert.ok(inv.outputs[1].answer.includes('12'), `Expected 12 apples, got: ${inv.outputs[1].answer}`);
});

// ----------------------------------------------------------------------------
// GAP 3: EXACT SYMBOLIC EQUATION SOLVER (LINEAR, QUADRATIC, CONTRADICTION, AR)
// ----------------------------------------------------------------------------

test('GF-04: Exact symbolic equation solver unit & end-to-end dialogue (linear, fractional, quadratic, contradiction, Arabic)', async () => {
  // Direct exact BigInt rational unit verification
  const frac = solveSymbolicEquation('2x + 3 = 8');
  assert.equal(frac.status, 'SOLVED');
  assert.deepEqual(frac.formattedSolutions, ['5/2']);
  assert.ok(frac.summaryEn.includes('5/2'));

  const quad = solveSymbolicEquation('x^2 - 5x + 6 = 0');
  assert.equal(quad.status, 'SOLVED');
  assert.deepEqual(quad.formattedSolutions, ['2', '3']);

  // End-to-end through runMizan with TCB ProofCertificate verification
  const { outputs } = await runTurns([
    'If x + 5 = 12, what is x?',
    'Solve 3(x - 2) = x + 4',
    'x^2 - 5x + 6 = 0',
    'x + 1 = x + 2',
    'حل المعادلة 2x + 4 = 10',
  ]);

  // 1. Natural wrapper linear equation
  assert.equal(outputs[0].status, 'DEDUCED', `Expected DEDUCED, got ${outputs[0].status}: ${outputs[0].answer}`);
  assert.ok(isValidProofCertificate(outputs[0].proofCertificate));
  assert.ok(outputs[0].answer.includes('x = 7'), `Expected x = 7, got: ${outputs[0].answer}`);

  // 2. Parenthesized linear equation with implicit multiplication
  assert.equal(outputs[1].status, 'DEDUCED', `Expected DEDUCED, got ${outputs[1].status}: ${outputs[1].answer}`);
  assert.ok(isValidProofCertificate(outputs[1].proofCertificate));
  assert.ok(outputs[1].answer.includes('x = 5'), `Expected x = 5, got: ${outputs[1].answer}`);

  // 3. Exact rational quadratic
  assert.equal(outputs[2].status, 'DEDUCED', `Expected DEDUCED, got ${outputs[2].status}: ${outputs[2].answer}`);
  assert.ok(isValidProofCertificate(outputs[2].proofCertificate));
  assert.ok(
    outputs[2].answer.includes('2') && outputs[2].answer.includes('3'),
    `Expected roots 2 and 3, got: ${outputs[2].answer}`
  );

  // 4. Impossible equation -> CONTRADICTION_HALT
  assert.equal(outputs[3].status, 'HALT', `Expected HALT, got ${outputs[3].status}: ${outputs[3].answer}`);
  assert.ok(
    outputs[3].answer.includes('CONTRADICTION_HALT') || outputs[3].answer.includes('No solution'),
    `Expected contradiction halt, got: ${outputs[3].answer}`
  );

  // 5. Arabic equation wrapper
  assert.equal(outputs[4].status, 'DEDUCED', `Expected DEDUCED, got ${outputs[4].status}: ${outputs[4].answer}`);
  assert.ok(isValidProofCertificate(outputs[4].proofCertificate));
  assert.ok(outputs[4].answer.includes('x = 3'), `Expected Arabic x = 3, got: ${outputs[4].answer}`);
});

// ----------------------------------------------------------------------------
// GAP 4: CONCESSIVE / CONTRASTIVE MULTI-CLAUSE CCG COMPILATION (EN & AR)
// ----------------------------------------------------------------------------

test('GF-05: Concessive multi-clause English CCG ("Although most reptiles are cold-blooded, leatherback turtles regulate their body temperature.")', async () => {
  const { outputs } = await runTurns([
    'Although most reptiles are cold-blooded, leatherback turtles regulate their body temperature.',
    'A lizard is a reptile.',
    'Is a lizard cold-blooded?',
    'Does a leatherback turtle regulate body temperature?',
  ]);

  assert.equal(outputs[0].status, 'VERIFIED', `Concessive compile failed: ${outputs[0].answer}`);
  assert.ok(isValidProofCertificate(outputs[0].proofCertificate));

  assert.equal(outputs[1].status, 'VERIFIED', `Expected VERIFIED for lizard fact, got ${outputs[1].status}: ${outputs[1].answer}`);

  // General defeasible clause fires for lizard
  assert.equal(outputs[2].status, 'DEDUCED', `Expected DEDUCED for lizard, got ${outputs[2].status}: ${outputs[2].answer}`);
  assert.ok(isValidProofCertificate(outputs[2].proofCertificate));
  assert.ok(outputs[2].answer.toLowerCase().includes('yes'), `Expected Yes, got: ${outputs[2].answer}`);

  // Contrastive clause fires for leatherback turtle via generic class Skolemization
  assert.equal(outputs[3].status, 'DEDUCED', `Expected DEDUCED for leatherback turtle, got ${outputs[3].status}: ${outputs[3].answer}`);
  assert.ok(isValidProofCertificate(outputs[3].proofCertificate));
  assert.ok(outputs[3].answer.toLowerCase().includes('yes'), `Expected Yes, got: ${outputs[3].answer}`);
});

test('GF-06: Arabic concessive multi-clause CCG ("رغم أن معظم الطيور تطير، البطريق لا يطير")', async () => {
  const { outputs } = await runTurns([
    'رغم أن معظم الطيور تطير، البطريق لا يطير',
    'هل يطير البطريق؟',
  ]);

  assert.equal(outputs[0].status, 'VERIFIED', `Arabic concessive compile failed: ${outputs[0].answer}`);
  assert.ok(isValidProofCertificate(outputs[0].proofCertificate));
  assert.ok(outputs[0].answer.includes('تمّ توثيق'), `Expected pure Arabic commit, got: ${outputs[0].answer}`);

  assert.equal(outputs[1].status, 'DEDUCED', `Expected DEDUCED, got ${outputs[1].status}: ${outputs[1].answer}`);
  assert.ok(isValidProofCertificate(outputs[1].proofCertificate));
  assert.ok(outputs[1].answer.includes('لا'), `Expected Arabic negative deduction, got: ${outputs[1].answer}`);
});

// ----------------------------------------------------------------------------
// GAP 5: ARABIC MULTI-HOP CLASS PROPERTY INHERITANCE (P7)
// ----------------------------------------------------------------------------

test('GF-07: Arabic multi-hop class property inheritance ("كل مربع مستطيل" + "كل مستطيل فيه 4 أضلاع" → "كم ضلعا للمربع؟")', async () => {
  const { outputs } = await runTurns([
    'كل مربع مستطيل',
    'كل مستطيل فيه 4 أضلاع',
    'كم ضلعا للمربع؟',
    'كم عدد أضلاع المربع؟',
  ]);

  assert.equal(outputs[0].status, 'VERIFIED', `Expected VERIFIED for كل مربع مستطيل, got ${outputs[0].status}: ${outputs[0].answer}`);
  assert.equal(outputs[1].status, 'VERIFIED', `Expected VERIFIED for كل مستطيل فيه 4 أضلاع, got ${outputs[1].status}: ${outputs[1].answer}`);
  assert.ok(isValidProofCertificate(outputs[1].proofCertificate));

  assert.equal(outputs[2].status, 'DEDUCED', `Expected DEDUCED for كم ضلعا للمربع؟, got ${outputs[2].status}: ${outputs[2].answer}`);
  assert.ok(isValidProofCertificate(outputs[2].proofCertificate));
  assert.ok(outputs[2].answer.includes('4'), `Expected 4 in Arabic answer, got: ${outputs[2].answer}`);

  assert.equal(outputs[3].status, 'DEDUCED', `Expected DEDUCED for كم عدد أضلاع المربع؟, got ${outputs[3].status}: ${outputs[3].answer}`);
  assert.ok(isValidProofCertificate(outputs[3].proofCertificate));
  assert.ok(outputs[3].answer.includes('4'), `Expected 4 in Arabic answer, got: ${outputs[3].answer}`);
});

// ----------------------------------------------------------------------------
// GAP 6: EXACT MULTI-VARIABLE LINEAR SYSTEMS (BIGINT GAUSS-JORDAN RREF, P8)
// ----------------------------------------------------------------------------

test('GF-08: Exact multi-variable linear systems (2x2, 3x3, contradiction, Arabic) via BigInt Gauss-Jordan RREF', async () => {
  const { outputs } = await runTurns([
    'If x + y = 10 and x - y = 2, what is x?',
    'Solve 2x + y = 7 and x - y = 2',
    'x + y + z = 6, x - y = 1, y + z = 3',
    'x + y = 5 and x + y = 9',
    'إذا كان x + y = 10 و x - y = 2 فما قيمة x؟',
  ]);

  // 1. 2x2 system with target variable x
  assert.equal(outputs[0].status, 'DEDUCED', `Expected DEDUCED, got ${outputs[0].status}: ${outputs[0].answer}`);
  assert.ok(isValidProofCertificate(outputs[0].proofCertificate));
  assert.ok(outputs[0].answer.includes('x = 6'), `Expected x = 6, got: ${outputs[0].answer}`);
  assert.ok(outputs[0].answer.includes('y = 4'), `Expected y = 4 in full solution, got: ${outputs[0].answer}`);

  // 2. 2x2 system with coefficients (x = 3, y = 1)
  assert.equal(outputs[1].status, 'DEDUCED', `Expected DEDUCED, got ${outputs[1].status}: ${outputs[1].answer}`);
  assert.ok(isValidProofCertificate(outputs[1].proofCertificate));
  assert.ok(outputs[1].answer.includes('x = 3') && outputs[1].answer.includes('y = 1'), `Expected x=3, y=1, got: ${outputs[1].answer}`);

  // 3. 3x3 linear system (x = 3, y = 2, z = 1)
  assert.equal(outputs[2].status, 'DEDUCED', `Expected DEDUCED on 3x3, got ${outputs[2].status}: ${outputs[2].answer}`);
  assert.ok(isValidProofCertificate(outputs[2].proofCertificate));
  assert.ok(
    outputs[2].answer.includes('x = 3') && outputs[2].answer.includes('y = 2') && outputs[2].answer.includes('z = 1'),
    `Expected x=3, y=2, z=1, got: ${outputs[2].answer}`
  );

  // 4. Inconsistent system -> CONTRADICTION_HALT
  assert.equal(outputs[3].status, 'HALT', `Expected HALT on inconsistent system, got ${outputs[3].status}: ${outputs[3].answer}`);
  assert.ok(outputs[3].answer.includes('CONTRADICTION_HALT'), `Expected CONTRADICTION_HALT, got: ${outputs[3].answer}`);

  // 5. Arabic 2x2 system
  assert.equal(outputs[4].status, 'DEDUCED', `Expected Arabic DEDUCED, got ${outputs[4].status}: ${outputs[4].answer}`);
  assert.ok(isValidProofCertificate(outputs[4].proofCertificate));
  assert.ok(outputs[4].answer.includes('x = 6'), `Expected Arabic x = 6, got: ${outputs[4].answer}`);
});

// ----------------------------------------------------------------------------
// GAP 7: COPULAR ADJECTIVE NLG & ARABIC-PREFERRED PROOF TRACE LABELS
// ----------------------------------------------------------------------------

test('GF-09: Grammatical copular adjective NLG ("is cold-blooded", "is not solid") & pure Arabic trace labels', async () => {
  // 1. Copular positive & negative NLG
  const cop = await runTurns([
    'Although most metals are solid, mercury is not solid.',
    'Iron is a metal.',
    'Mercury is a metal.',
    'Is iron solid?',
    'Is mercury solid?',
  ]);
  assert.equal(cop.outputs[3].status, 'DEDUCED');
  assert.ok(
    cop.outputs[3].answer.toLowerCase().includes('iron is solid'),
    `Expected "iron is solid", got: ${cop.outputs[3].answer}`
  );
  assert.equal(cop.outputs[4].status, 'DEDUCED');
  assert.ok(
    cop.outputs[4].answer.toLowerCase().includes('mercury is not solid'),
    `Expected "mercury is not solid", got: ${cop.outputs[4].answer}`
  );

  // 2. Pure Arabic proof trace must render Arabic labels (بطريق), not English (penguin)
  const ar = await runTurns([
    'الطيور تطير عادة',
    'البطريق طائر لا يطير',
    'هل يطير البطريق؟',
  ]);
  assert.equal(ar.outputs[2].status, 'DEDUCED');
  assert.ok(
    !ar.outputs[2].answer.includes('penguin'),
    `Expected pure Arabic labels without "penguin", got: ${ar.outputs[2].answer}`
  );
  assert.ok(
    ar.outputs[2].answer.includes('بطريق'),
    `Expected Arabic label "بطريق" in proof trace, got: ${ar.outputs[2].answer}`
  );
});

// ----------------------------------------------------------------------------
// BUG #1 (A6): MULTI-SENTENCE PARAGRAPH EXECUTION (ZERO SENTENCE SWALLOWING)
// ----------------------------------------------------------------------------

test('GF-10: Multi-sentence defeasible paragraph executes all 4 sentences sequentially with Merkle ProofCertificate', async () => {
  const { outputs } = await runTurns([
    'Birds normally fly. Penguins are birds that do not fly. Pingu is a penguin. Does Pingu fly?',
  ]);

  const res = outputs[0];
  assert.equal(res.status, 'VERIFIED', `Expected VERIFIED paragraph, got ${res.status}: ${res.answer}`);
  assert.ok(isValidProofCertificate(res.proofCertificate), 'Expected valid Merkle ProofCertificate on paragraph');
  assert.ok(
    res.answer.includes('4/4 verified'),
    `Expected 4/4 verified sentences, got: ${res.answer}`
  );
  assert.ok(
    res.answer.toLowerCase().includes('no, pingu does not fly'),
    `Expected sentence 4 to deduce "No, Pingu does not fly", got: ${res.answer}`
  );
  assert.ok(
    !res.answer.includes('fly(x, Penguins'),
    `Multi-sentence swallowing regression detected: ${res.answer}`
  );
});

// ----------------------------------------------------------------------------
// BUG #2 (A12): ARABIC CAUSAL `لماذا` SOUNDNESS (ZERO ASSOCIATIVE HALLUCINATION)
// ----------------------------------------------------------------------------

test('GF-11: Ungrounded Arabic causal query ("لماذا تلمع النجوم في السماء؟") HALTs honestly without associative bridge fabrication', async () => {
  const { outputs } = await runTurns(['لماذا تلمع النجوم في السماء؟']);
  const res = outputs[0];

  assert.equal(res.status, 'HALT', `Expected HALT on ungrounded Arabic causal query, got ${res.status}: ${res.answer}`);
  assert.equal(res.proofCertificate, undefined, 'Halted ungrounded query must NEVER carry a ProofCertificate');
  assert.equal(res.haltCategory, 'UNGROUNDED_PREDICATE', `Expected UNGROUNDED_PREDICATE haltCategory, got ${res.haltCategory}`);
  assert.ok(
    !res.answer.includes('يرتبط') && !res.answer.includes('عبر جسر'),
    `Associative root-bridge hallucination leaked: ${res.answer}`
  );
});

// ----------------------------------------------------------------------------
// FEATURE #3 (A5): CROSS-TURN STATEFUL ALGEBRAIC CONSTRAINTS + CONTRADICTION HALT
// ----------------------------------------------------------------------------

test('GF-12: Cross-turn stateful algebraic equations ("x + y = 10" → "x - y = 2" → "What is x?") & contradiction HALT', async () => {
  // 1. Cross-turn 2×2 stateful solve (EN + AR query)
  const { outputs } = await runTurns([
    'x + y = 10',
    'x - y = 2',
    'What is x?',
    'ما قيمة y؟',
  ]);

  assert.equal(outputs[0].status, 'VERIFIED', `Turn 1 failed: ${outputs[0].answer}`);
  assert.ok(isValidProofCertificate(outputs[0].proofCertificate));

  assert.equal(outputs[1].status, 'DEDUCED', `Turn 2 failed: ${outputs[1].answer}`);
  assert.ok(isValidProofCertificate(outputs[1].proofCertificate));
  assert.ok(
    outputs[1].answer.includes('x = 6') && outputs[1].answer.includes('y = 4'),
    `Expected Turn 2 to deduce x = 6, y = 4, got: ${outputs[1].answer}`
  );

  assert.equal(outputs[2].status, 'DEDUCED', `Turn 3 failed: ${outputs[2].answer}`);
  assert.ok(isValidProofCertificate(outputs[2].proofCertificate));
  assert.ok(outputs[2].answer.includes('x = 6'), `Expected x = 6, got: ${outputs[2].answer}`);

  assert.equal(outputs[3].status, 'DEDUCED', `Turn 4 (AR) failed: ${outputs[3].answer}`);
  assert.ok(isValidProofCertificate(outputs[3].proofCertificate));
  assert.ok(outputs[3].answer.includes('y = 4'), `Expected y = 4, got: ${outputs[3].answer}`);

  // 2. Cross-turn contradiction HALT without mutating algebraicConstraints
  const contra = await runTurns([
    'x + y = 5',
    'x + y = 9',
    'x - y = 1',
    'What is x?',
  ]);
  assert.equal(contra.outputs[0].status, 'VERIFIED');
  assert.equal(contra.outputs[1].status, 'HALT', `Expected HALT on contradiction, got: ${contra.outputs[1].answer}`);
  assert.equal(contra.outputs[1].proofCertificate, undefined);
  // After rejecting x + y = 9 without mutating state, x + y = 5 & x - y = 1 solves cleanly to x = 3, y = 2!
  assert.equal(contra.outputs[2].status, 'DEDUCED', `Expected recovery after non-mutating HALT, got: ${contra.outputs[2].answer}`);
  assert.ok(contra.outputs[3].answer.includes('x = 3'), `Expected x = 3, got: ${contra.outputs[3].answer}`);
});

// ----------------------------------------------------------------------------
// FEATURE #4 (A7): COMPOSITIONAL VERBAL ALGEBRA WORD PROBLEMS (EN & AR)
// ----------------------------------------------------------------------------

test('GF-13: Compositional verbal algebra word problems without "=" signs (EN & AR) with exact BigInt RREF proofs', async () => {
  const { outputs } = await runTurns([
    'The sum of two numbers is 14 and their difference is 4. What are the numbers?',
    'Twice a number plus 3 is 11, what is the number?',
    'A number increased by 7 is 15. What is the number?',
    '5 more than twice a number is 17.',
    'مجموع عددين يساوي 14 والفرق بينهما 4، ما هما العددان؟',
    'ضعف عدد زائد 3 يساوي 11، ما هو العدد؟',
  ]);

  // 1. EN two-number sum & difference -> x = 9, y = 5
  assert.equal(outputs[0].status, 'DEDUCED', `EN sum/diff failed: ${outputs[0].answer}`);
  assert.ok(isValidProofCertificate(outputs[0].proofCertificate));
  assert.ok(
    outputs[0].answer.includes('x = 9') && outputs[0].answer.includes('y = 5'),
    `Expected x = 9, y = 5, got: ${outputs[0].answer}`
  );

  // 2. EN "Twice a number plus 3 is 11" -> x = 4
  assert.equal(outputs[1].status, 'DEDUCED', `EN twice+3 failed: ${outputs[1].answer}`);
  assert.ok(isValidProofCertificate(outputs[1].proofCertificate));
  assert.ok(outputs[1].answer.includes('x = 4'), `Expected x = 4, got: ${outputs[1].answer}`);

  // 3. EN "A number increased by 7 is 15" -> x = 8
  assert.equal(outputs[2].status, 'DEDUCED', `EN increased-by failed: ${outputs[2].answer}`);
  assert.ok(isValidProofCertificate(outputs[2].proofCertificate));
  assert.ok(outputs[2].answer.includes('x = 8'), `Expected x = 8, got: ${outputs[2].answer}`);

  // 4. EN "5 more than twice a number is 17" -> x = 6
  assert.equal(outputs[3].status, 'DEDUCED', `EN 5-more-than failed: ${outputs[3].answer}`);
  assert.ok(isValidProofCertificate(outputs[3].proofCertificate));
  assert.ok(outputs[3].answer.includes('x = 6'), `Expected x = 6, got: ${outputs[3].answer}`);

  // 5. AR two-number sum & difference -> x = 9, y = 5
  assert.equal(outputs[4].status, 'DEDUCED', `AR sum/diff failed: ${outputs[4].answer}`);
  assert.ok(isValidProofCertificate(outputs[4].proofCertificate));
  assert.ok(
    outputs[4].answer.includes('x = 9') && outputs[4].answer.includes('y = 5'),
    `Expected AR x = 9, y = 5, got: ${outputs[4].answer}`
  );

  // 6. AR "ضعف عدد زائد 3 يساوي 11" -> x = 4
  assert.equal(outputs[5].status, 'DEDUCED', `AR twice+3 failed: ${outputs[5].answer}`);
  assert.ok(isValidProofCertificate(outputs[5].proofCertificate));
  assert.ok(outputs[5].answer.includes('x = 4'), `Expected AR x = 4, got: ${outputs[5].answer}`);
});

// ----------------------------------------------------------------------------
// GAP 8 (E7): CROSS-LINGUAL EN↔AR E-GRAPH TRANSFER
// ----------------------------------------------------------------------------

test('GF-14: Bidirectional cross-lingual E-Graph transfer (teach in EN + AR, query in AR or EN)', async () => {
  // Direction 1: EN property rule + AR taxonomy rule -> AR query
  const enToAr = await runTurns([
    'Every rectangle has 4 sides.',
    'كل مربع مستطيل.',
    'كم ضلعا للمربع؟',
  ]);
  assert.equal(enToAr.outputs[2].status, 'DEDUCED', `EN+AR->AR failed: ${enToAr.outputs[2].answer}`);
  assert.ok(isValidProofCertificate(enToAr.outputs[2].proofCertificate));
  assert.ok(enToAr.outputs[2].answer.includes('4'), `Expected 4 sides, got: ${enToAr.outputs[2].answer}`);

  // Direction 2: AR property rule + EN taxonomy rule -> EN query
  const arToEn = await runTurns([
    'كل مستطيل فيه 4 أضلاع.',
    'Every square is a rectangle.',
    'How many sides does a square have?',
  ]);
  assert.equal(arToEn.outputs[2].status, 'DEDUCED', `AR+EN->EN failed: ${arToEn.outputs[2].answer}`);
  assert.ok(isValidProofCertificate(arToEn.outputs[2].proofCertificate));
  assert.ok(arToEn.outputs[2].answer.includes('4'), `Expected 4 sides, got: ${arToEn.outputs[2].answer}`);
});

// ----------------------------------------------------------------------------
// GAP 9 (E9): TWO-NUMBER RATIO & COMPARATIVE OFFSET VERBAL ALGEBRA (EN & AR)
// ----------------------------------------------------------------------------

test('GF-15: Two-number multiplicative ratio and comparative offset verbal algebra (EN & AR)', async () => {
  const { outputs } = await runTurns([
    'The sum of two numbers is 24 and one number is twice the other. What are the numbers?',
    'The sum of two numbers is 26 and one number is 2 more than twice the other.',
    'The difference of two numbers is 10 and one number is 3 times the other.',
    'مجموع عددين 24 وأحدهما ضعف الآخر، ما هما العددان؟',
    'مجموع عددين يساوي 20 وأحدهما أكبر من الآخر بمقدار 4',
  ]);

  assert.equal(outputs[0].status, 'DEDUCED', `EN sum+twice failed: ${outputs[0].answer}`);
  assert.ok(isValidProofCertificate(outputs[0].proofCertificate));
  assert.ok(outputs[0].answer.includes('x = 16') && outputs[0].answer.includes('y = 8'), `Expected 16 & 8, got: ${outputs[0].answer}`);

  assert.equal(outputs[1].status, 'DEDUCED', `EN sum+2-more-than-twice failed: ${outputs[1].answer}`);
  assert.ok(isValidProofCertificate(outputs[1].proofCertificate));
  assert.ok(outputs[1].answer.includes('x = 18') && outputs[1].answer.includes('y = 8'), `Expected 18 & 8, got: ${outputs[1].answer}`);

  assert.equal(outputs[2].status, 'DEDUCED', `EN diff+3-times failed: ${outputs[2].answer}`);
  assert.ok(isValidProofCertificate(outputs[2].proofCertificate));
  assert.ok(outputs[2].answer.includes('x = 15') && outputs[2].answer.includes('y = 5'), `Expected 15 & 5, got: ${outputs[2].answer}`);

  assert.equal(outputs[3].status, 'DEDUCED', `AR sum+twice failed: ${outputs[3].answer}`);
  assert.ok(isValidProofCertificate(outputs[3].proofCertificate));
  assert.ok(outputs[3].answer.includes('x = 16') && outputs[3].answer.includes('y = 8'), `Expected AR 16 & 8, got: ${outputs[3].answer}`);

  assert.equal(outputs[4].status, 'DEDUCED', `AR sum+offset failed: ${outputs[4].answer}`);
  assert.ok(isValidProofCertificate(outputs[4].proofCertificate));
  assert.ok(outputs[4].answer.includes('x = 12') && outputs[4].answer.includes('y = 8'), `Expected AR 12 & 8, got: ${outputs[4].answer}`);
});

// ----------------------------------------------------------------------------
// NLG POLISH (E5 & E6): NON-COPULA ACTION PHRASING & PURE ARABIC PARAGRAPH HEADER
// ----------------------------------------------------------------------------

test('GF-16: Grammatical non-copula action NLG ("Zip does fly") and pure Arabic paragraph header', async () => {
  // 1. 3-level specificity override action NLG
  const act = await runTurns([
    'Birds normally fly.',
    'Penguins are birds that do not fly.',
    'Superpenguins are penguins that fly.',
    'Zip is a superpenguin.',
    'Does Zip fly?',
  ]);
  assert.equal(act.outputs[4].status, 'DEDUCED');
  assert.ok(isValidProofCertificate(act.outputs[4].proofCertificate));
  assert.ok(
    act.outputs[4].answer.toLowerCase().includes('zip does fly'),
    `Expected grammatical "Zip does fly", got: ${act.outputs[4].answer}`
  );
  assert.ok(
    !act.outputs[4].answer.toLowerCase().includes('zip is fly'),
    `Ungrammatical "Zip is fly" leaked: ${act.outputs[4].answer}`
  );

  // 2. Pure Arabic multi-sentence paragraph header (no English "Paragraph Execution")
  const arPara = await runTurns([
    'الطيور تطير عادة. البطريق طائر لا يطير. هل يطير البطريق؟',
  ]);
  assert.equal(arPara.outputs[0].status, 'VERIFIED');
  assert.ok(isValidProofCertificate(arPara.outputs[0].proofCertificate));
  assert.ok(
    arPara.outputs[0].answer.includes('تنفيذ الفقرة (3/3 موثّقة)'),
    `Expected pure Arabic paragraph header, got: ${arPara.outputs[0].answer}`
  );
  assert.ok(
    !arPara.outputs[0].answer.includes('Paragraph Execution'),
    `English header leaked into Arabic paragraph: ${arPara.outputs[0].answer}`
  );
});


