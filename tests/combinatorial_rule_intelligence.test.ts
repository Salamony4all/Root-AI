import test from 'node:test';
import assert from 'node:assert/strict';
import { createMizanEngineState, runMizan } from '../src/engine/mizanCore';
import { isValidProofCertificate } from '../src/engine/proofCertificate';
import { runInductiveRuleSynthesis } from '../src/engine/ruleInduction';
import {
  clearPersistedSkillMemory,
  loadPersistedSkillMemory,
  savePersistedSkillMemory,
} from '../src/engine/skillPersistence';

test('1. Theory-equipped Datalog: Every prime > 2 is odd proves Is 17 odd? without manual priming, and refutes Is 2 odd?', async () => {
  const s0 = await createMizanEngineState(['general']);

  const rRule = await runMizan('Every prime > 2 is odd', s0);
  assert.equal(rRule.status, 'VERIFIED');
  assert.ok(isValidProofCertificate(rRule.proofCertificate));

  // Without manually asserting "17 is prime", the theory attachment decides isPrime(17) & 17 > 2!
  const r17 = await runMizan('Is 17 odd?', rRule.newState);
  assert.equal(r17.status, 'DEDUCED', `Expected DEDUCED for "Is 17 odd?", got ${r17.status}: ${r17.answer}`);
  assert.ok(isValidProofCertificate(r17.proofCertificate));
  assert.match(r17.answer, /Yes/i);

  // Boundary check: 2 is NOT > 2, and exact math parity knows 2 is even (not odd)
  const r2 = await runMizan('Is 2 odd?', r17.newState);
  assert.equal(r2.status, 'DEDUCED', `Expected DEDUCED for "Is 2 odd?", got ${r2.status}: ${r2.answer}`);
  assert.ok(isValidProofCertificate(r2.proofCertificate));
  assert.match(r2.answer, /No|false/i);
});

test('2. Standalone Defeasible Quantifier + Plural Taxonomy + Exception Override (Most birds fly)', async () => {
  let state = await createMizanEngineState(['general']);

  const r1 = await runMizan('Most birds fly', state);
  assert.equal(r1.status, 'VERIFIED', `Most birds fly failed: ${r1.answer}`);
  state = r1.newState;

  const r2 = await runMizan('Penguins are birds', state);
  assert.equal(r2.status, 'VERIFIED', `Penguins are birds failed: ${r2.answer}`);
  state = r2.newState;

  const r3 = await runMizan('Penguins do not fly', state);
  assert.equal(r3.status, 'VERIFIED', `Penguins do not fly failed: ${r3.answer}`);
  state = r3.newState;

  const r4 = await runMizan('Tweety is a bird', state);
  assert.equal(r4.status, 'VERIFIED', `Tweety is a bird failed: ${r4.answer}`);
  state = r4.newState;

  const r5 = await runMizan('Pingu is a penguin', state);
  assert.equal(r5.status, 'VERIFIED', `Pingu is a penguin failed: ${r5.answer}`);
  state = r5.newState;

  const qTweety = await runMizan('Does Tweety fly?', state);
  assert.equal(qTweety.status, 'DEDUCED', `Does Tweety fly? failed: ${qTweety.answer}`);
  assert.ok(isValidProofCertificate(qTweety.proofCertificate));
  assert.match(qTweety.answer, /Yes/i);

  const qPingu = await runMizan('Does Pingu fly?', qTweety.newState);
  assert.equal(qPingu.status, 'DEDUCED', `Does Pingu fly? failed: ${qPingu.answer}`);
  assert.ok(isValidProofCertificate(qPingu.proofCertificate));
  assert.match(qPingu.answer, /No/i);
});

test('3. Attribute-Threshold Rule + Forward Deduction + Contrapositive Modus Tollens (density < 1 => floats)', async () => {
  let state = await createMizanEngineState(['general']);

  const r1 = await runMizan('If a substance has density less than 1, it floats on water', state);
  assert.equal(r1.status, 'VERIFIED', `Rule compile failed: ${r1.answer}`);
  assert.ok(r1.answer.includes('density(?x) < 1'), `Expected attr constraint in answer, got: ${r1.answer}`);
  state = r1.newState;

  const r2 = await runMizan('Oak has density 0.7', state);
  assert.equal(r2.status, 'VERIFIED', `Oak density failed: ${r2.answer}`);
  state = r2.newState;

  const qOak = await runMizan('Does oak float on water?', state);
  assert.equal(qOak.status, 'DEDUCED', `Oak float failed: ${qOak.answer}`);
  assert.ok(isValidProofCertificate(qOak.proofCertificate));
  assert.match(qOak.answer, /Yes/i);
  state = qOak.newState;

  // Modus Tollens: Iron does not float on water |- Iron does NOT have density < 1
  const r3 = await runMizan('Iron does not float on water', state);
  assert.equal(r3.status, 'VERIFIED', `Iron negation failed: ${r3.answer}`);
  state = r3.newState;

  const qIron = await runMizan('Does iron have density less than 1?', state);
  assert.equal(qIron.status, 'DEDUCED', `Modus Tollens failed: ${qIron.answer}`);
  assert.ok(isValidProofCertificate(qIron.proofCertificate));
  assert.match(qIron.answer, /No/i);
});

test('4. Multi-Variable Relational Datalog (EN & AR): parent(x,y) ∧ parent(y,z) ⇒ grandparent(x,z)', async () => {
  // English 3-variable relational join
  let stateEn = await createMizanEngineState(['general']);
  const r1 = await runMizan(
    'If x is a parent of y and y is a parent of z, then x is a grandparent of z',
    stateEn
  );
  assert.equal(r1.status, 'VERIFIED', `EN relational rule failed: ${r1.answer}`);
  stateEn = r1.newState;

  stateEn = (await runMizan('Ali is a parent of Omar', stateEn)).newState;
  stateEn = (await runMizan('Omar is a parent of Zaid', stateEn)).newState;

  const qEn = await runMizan('Is Ali a grandparent of Zaid?', stateEn);
  assert.equal(qEn.status, 'DEDUCED', `EN relational join failed: ${qEn.answer}`);
  assert.ok(isValidProofCertificate(qEn.proofCertificate));
  assert.match(qEn.answer, /Yes/i);

  // Non-existent relation must honestly HALT (zero hallucination)
  const qFalseEn = await runMizan('Is Zaid a grandparent of Ali?', qEn.newState);
  assert.equal(qFalseEn.status, 'HALT', `Expected honest HALT for reversed kinship, got: ${qFalseEn.answer}`);

  // Arabic 3-variable relational join
  let stateAr = await createMizanEngineState(['general']);
  const rAr = await runMizan('إذا كان س والد ص و ص والد ع فإن س جد ع', stateAr);
  assert.equal(rAr.status, 'VERIFIED', `AR relational rule failed: ${rAr.answer}`);
  stateAr = rAr.newState;

  const fAr1 = await runMizan('علي والد عمر', stateAr);
  assert.equal(fAr1.status, 'VERIFIED', `AR relational fact 1 failed: ${fAr1.answer}`);
  stateAr = fAr1.newState;

  const fAr2 = await runMizan('عمر والد زيد', stateAr);
  assert.equal(fAr2.status, 'VERIFIED', `AR relational fact 2 failed: ${fAr2.answer}`);
  stateAr = fAr2.newState;

  const qAr = await runMizan('هل علي جد زيد؟', stateAr);
  assert.equal(qAr.status, 'DEDUCED', `AR relational join failed: ${qAr.answer}`);
  assert.ok(isValidProofCertificate(qAr.proofCertificate));
  assert.match(qAr.answer, /Yes|نَعَمْ|نعم/i);
  assert.ok(!qAr.answer.includes('زيد؟'), `Expected clean Arabic entity without trailing question mark, got: ${qAr.answer}`);
});

test('5. Multi-Condition Conjunctive Rules (EN & AR): even ∧ > 10 ⇒ special', async () => {
  let state = await createMizanEngineState(['general']);
  const rRule = await runMizan('If a number is even and greater than 10, it is special', state);
  assert.equal(rRule.status, 'VERIFIED', `Conjunctive rule failed: ${rRule.answer}`);
  state = rRule.newState;

  const q14 = await runMizan('Is 14 special?', state);
  assert.equal(q14.status, 'DEDUCED', `Expected 14 special = DEDUCED, got ${q14.status}: ${q14.answer}`);
  assert.ok(isValidProofCertificate(q14.proofCertificate));
  assert.match(q14.answer, /Yes/i);

  const q8 = await runMizan('Is 8 special?', q14.newState);
  assert.equal(q8.status, 'HALT', `Expected honest HALT for 8 (not > 10), got ${q8.status}: ${q8.answer}`);

  const q15 = await runMizan('Is 15 special?', q8.newState);
  assert.equal(q15.status, 'HALT', `Expected honest HALT for 15 (not even), got ${q15.status}: ${q15.answer}`);

  // Arabic conjunctive rule compiles cleanly
  const sAr = await createMizanEngineState(['general']);
  const rAr = await runMizan('إذا كان العدد زوجيا وأكبر من 10 فإنه مميز', sAr);
  assert.equal(rAr.status, 'VERIFIED', `AR conjunctive rule failed: ${rAr.answer}`);
  assert.ok(isValidProofCertificate(rAr.proofCertificate));
});

test('6. Pure-Algebraic Inductive Rule Synthesis (ILP) inside /sleep discovers class laws & generalizes to unseen members', async () => {
  let state = await createMizanEngineState(['general']);

  state = (await runMizan('Sparrow is a bird', state)).newState;
  state = (await runMizan('Eagle is a bird', state)).newState;
  state = (await runMizan('Sparrow sings', state)).newState;
  state = (await runMizan('Eagle sings', state)).newState;

  const sleepRes = await runMizan('/sleep', state);
  assert.equal(sleepRes.status, 'VERIFIED', `/sleep failed: ${sleepRes.answer}`);
  assert.ok(isValidProofCertificate(sleepRes.proofCertificate));
  assert.match(sleepRes.answer, /induced 1 zero-counterexample rule/i);
  assert.match(sleepRes.answer, /IRR-IND-1/);
  state = sleepRes.newState;

  // Now introduce an UNSEEN bird and test generalization via the newly induced defeasible law!
  state = (await runMizan('Robin is a bird', state)).newState;
  const qRobin = await runMizan('Does Robin sing?', state);
  assert.equal(qRobin.status, 'DEDUCED', `Expected induced law to prove Does Robin sing?, got ${qRobin.status}: ${qRobin.answer}`);
  assert.ok(isValidProofCertificate(qRobin.proofCertificate));
  assert.match(qRobin.answer, /Yes/i);
});

test('7. ILP TCB Zero-Counterexample Gate rejects induction when counterexample exists + induces 2-hop relational composition', () => {
  // 7A. Counterexample must BLOCK class-property induction
  const blocked = runInductiveRuleSynthesis({
    existingIRRules: [],
    irFacts: [
      {
        kind: 'FACT',
        id: 'F1',
        atoms: [{ kind: 'IS_A', subject: { kind: 'CONST', key: 'sparrow', display: 'Sparrow' }, typeKey: 'bird', typeDisplay: 'bird', polarity: 'POSITIVE' }],
        provenance: 'test',
        rawText: 'Sparrow is a bird',
        language: 'en',
        anaphora: [],
      },
      {
        kind: 'FACT',
        id: 'F2',
        atoms: [{ kind: 'IS_A', subject: { kind: 'CONST', key: 'eagle', display: 'Eagle' }, typeKey: 'bird', typeDisplay: 'bird', polarity: 'POSITIVE' }],
        provenance: 'test',
        rawText: 'Eagle is a bird',
        language: 'en',
        anaphora: [],
      },
      {
        kind: 'FACT',
        id: 'F3',
        atoms: [{ kind: 'IS_A', subject: { kind: 'CONST', key: 'pingu', display: 'Pingu' }, typeKey: 'bird', typeDisplay: 'bird', polarity: 'POSITIVE' }],
        provenance: 'test',
        rawText: 'Pingu is a bird',
        language: 'en',
        anaphora: [],
      },
      {
        kind: 'FACT',
        id: 'F4',
        atoms: [{ kind: 'PRED', predKey: 'fly', predDisplay: 'fly', args: [{ kind: 'CONST', key: 'sparrow', display: 'Sparrow' }], polarity: 'POSITIVE', arabicRoot: null, grounded: true }],
        provenance: 'test',
        rawText: 'Sparrow flies',
        language: 'en',
        anaphora: [],
      },
      {
        kind: 'FACT',
        id: 'F5',
        atoms: [{ kind: 'PRED', predKey: 'fly', predDisplay: 'fly', args: [{ kind: 'CONST', key: 'eagle', display: 'Eagle' }], polarity: 'POSITIVE', arabicRoot: null, grounded: true }],
        provenance: 'test',
        rawText: 'Eagle flies',
        language: 'en',
        anaphora: [],
      },
      {
        kind: 'FACT',
        id: 'F6',
        atoms: [{ kind: 'PRED', predKey: 'fly', predDisplay: 'fly', args: [{ kind: 'CONST', key: 'pingu', display: 'Pingu' }], polarity: 'NEGATIVE', arabicRoot: null, grounded: true }],
        provenance: 'test',
        rawText: 'Pingu does not fly',
        language: 'en',
        anaphora: [],
      },
    ],
    conceptualRelations: [],
    stepCounter: 1,
  });
  assert.equal(blocked.discovered.length, 0, 'Counterexample MUST block induction under TCB 0-counterexample invariant');

  // 7B. 2-Hop relational composition induction from 2 verified chains
  const makeRelFact = (id: string, pred: string, a: string, b: string) => ({
    kind: 'FACT' as const,
    id,
    atoms: [
      {
        kind: 'PRED' as const,
        predKey: pred,
        predDisplay: pred,
        args: [
          { kind: 'CONST' as const, key: a.toLowerCase(), display: a },
          { kind: 'CONST' as const, key: b.toLowerCase(), display: b },
        ],
        polarity: 'POSITIVE' as const,
        arabicRoot: null,
        grounded: true,
      },
    ],
    provenance: 'test',
    rawText: `${a} ${pred} ${b}`,
    language: 'en' as const,
    anaphora: [],
  });

  const induced2Hop = runInductiveRuleSynthesis({
    existingIRRules: [],
    irFacts: [
      makeRelFact('R1', 'parent', 'Ali', 'Omar'),
      makeRelFact('R2', 'parent', 'Omar', 'Zaid'),
      makeRelFact('R3', 'grandparent', 'Ali', 'Zaid'),
      makeRelFact('R4', 'parent', 'Sara', 'Lina'),
      makeRelFact('R5', 'parent', 'Lina', 'Noor'),
      makeRelFact('R6', 'grandparent', 'Sara', 'Noor'),
    ],
    conceptualRelations: [],
    stepCounter: 2,
  });
  const gpRule = induced2Hop.discovered.find((d) => d.patternKind === 'RELATIONAL_COMPOSITION_2HOP');
  assert.ok(gpRule, 'Expected 2-hop grandparent composition rule to be induced');
  assert.equal(gpRule.counterexampleCount, 0);
  assert.equal(gpRule.supportCount, 2);
  assert.equal(gpRule.rule.conclusion.kind, 'PRED');
  if (gpRule.rule.conclusion.kind === 'PRED') {
    assert.equal(gpRule.rule.conclusion.predKey, 'grandparent');
  }
});

test('8. Honest Abstention on Affirming the Consequent + TCB Persistence of Induced Rules', async () => {
  // 8A. Affirming the Consequent MUST HALT honestly
  let state = await createMizanEngineState(['general']);
  state = (await runMizan('If it rains, the street gets wet', state)).newState;
  state = (await runMizan('The street is wet', state)).newState;
  const qFallacy = await runMizan('Did it rain?', state);
  assert.equal(qFallacy.status, 'HALT', `Affirming the Consequent must HALT, got ${qFallacy.status}: ${qFallacy.answer}`);

  // 8B. Browser-local persistence round-trip with TCB validation
  const memStore = new Map<string, string>();
  (globalThis as unknown as { window?: unknown }).window = {
    localStorage: {
      getItem: (k: string) => memStore.get(k) ?? null,
      setItem: (k: string, v: string) => {
        memStore.set(k, v);
      },
      removeItem: (k: string) => {
        memStore.delete(k);
      },
    },
  };
  try {
    clearPersistedSkillMemory();
    const sRule = await runMizan('If a substance has density less than 1, it floats on water', await createMizanEngineState(['general']));
    const rulesToSave = sRule.newState.discourseState.situationState?.irRules ?? [];
    assert.ok(rulesToSave.length >= 1);
    savePersistedSkillMemory({
      learnedSkills: [],
      verifiedLambdaHistory: [],
      synthesizedIRRules: rulesToSave,
    });
    const loaded = loadPersistedSkillMemory();
    assert.equal(loaded.synthesizedIRRules?.length, rulesToSave.length);
    assert.equal(loaded.synthesizedIRRules?.[0]?.attrConstraints?.[0]?.attr, 'density');
  } finally {
    delete (globalThis as unknown as { window?: unknown }).window;
  }
});

test('9. Arabic Core Parity & NLG: universal comparative rule, possessive attr facts, native Arabic attr labels & EN 2-place copula object', async () => {
  // 9A. Arabic universal comparative rule with "هو" copula (no anaphora hijacking)
  let sNum = await createMizanEngineState(['general']);
  const rArPrime = await runMizan('كل عدد أولي أكبر من 2 هو فردي', sNum);
  assert.equal(rArPrime.status, 'VERIFIED', `Arabic universal prime rule failed: ${rArPrime.answer}`);
  assert.ok(isValidProofCertificate(rArPrime.proofCertificate));
  sNum = rArPrime.newState;

  const q19 = await runMizan('هل 19 فردي؟', sNum);
  assert.equal(q19.status, 'DEDUCED', `Expected DEDUCED for هل 19 فردي؟, got ${q19.status}: ${q19.answer}`);
  assert.ok(isValidProofCertificate(q19.proofCertificate));
  assert.match(q19.answer, /نعم/);

  // 9B. Arabic attribute threshold rule + possessive attribute fact + native Arabic attr display
  let sPhys = await createMizanEngineState(['general']);
  const rFloat = await runMizan('إذا كانت كثافة جسم أصغر من 1 فإنه يطفو على الماء', sPhys);
  assert.equal(rFloat.status, 'VERIFIED', `AR float rule failed: ${rFloat.answer}`);
  assert.ok(rFloat.answer.includes('كثافة'), `Expected native Arabic 'كثافة' in rule reply, got: ${rFloat.answer}`);
  assert.ok(!rFloat.answer.includes('density('), `Should not leak English 'density(' in Arabic reply: ${rFloat.answer}`);
  sPhys = rFloat.newState;

  const fWood = await runMizan('الخشب كثافته 0.7', sPhys);
  assert.equal(fWood.status, 'VERIFIED', `AR possessive attr fact failed: ${fWood.answer}`);
  assert.ok(fWood.answer.includes('كثافة'), `Expected 'كثافة' in Arabic attr commit, got: ${fWood.answer}`);
  sPhys = fWood.newState;

  const qWood = await runMizan('هل يطفو الخشب على الماء؟', sPhys);
  assert.equal(qWood.status, 'DEDUCED', `Expected DEDUCED for هل يطفو الخشب على الماء؟, got ${qWood.status}: ${qWood.answer}`);
  assert.ok(isValidProofCertificate(qWood.proofCertificate));
  assert.match(qWood.answer, /نعم|نَعَمْ/);

  // Unknown entity in Arabic must HALT with native Arabic attribute name `كثافة` (never `density`)
  const qIronGap = await runMizan('هل يطفو الحديد على الماء؟', qWood.newState);
  assert.equal(qIronGap.status, 'HALT', `Expected HALT for unknown Iron density in AR, got: ${qIronGap.answer}`);
  assert.ok(qIronGap.answer.includes('كثافة'), `Expected native Arabic 'كثافة' in gap prompt, got: ${qIronGap.answer}`);
  assert.ok(!qIronGap.answer.includes('density('), `Should not leak English 'density(' in Arabic gap: ${qIronGap.answer}`);

  // 9C. English 2-place copula NLG includes the object ("grandparent of Zaid")
  let sRel = await createMizanEngineState(['general']);
  sRel = (await runMizan('If x is a parent of y and y is a parent of z, then x is a grandparent of z', sRel)).newState;
  sRel = (await runMizan('Ali is a parent of Omar', sRel)).newState;
  sRel = (await runMizan('Omar is a parent of Zaid', sRel)).newState;
  const qRel = await runMizan('Is Ali a grandparent of Zaid?', sRel);
  assert.equal(qRel.status, 'DEDUCED');
  assert.ok(
    qRel.answer.includes('of Zaid'),
    `Expected 2-place English copula reply to include 'of Zaid', got: ${qRel.answer}`
  );
});

test('10. Disjunctive Multi-Variable Relational Rules (A ∨ B ⇒ C) in EN and AR', async () => {
  // 10A. English disjunction: parent(x,y) ∨ sibling(x,y) ⇒ relative(x,y)
  let sEn = await createMizanEngineState(['general']);
  const rDisj = await runMizan(
    'If x is a parent of y or x is a sibling of y, then x is a relative of y',
    sEn
  );
  assert.equal(rDisj.status, 'VERIFIED', `EN disjunctive rule failed: ${rDisj.answer}`);
  assert.ok(isValidProofCertificate(rDisj.proofCertificate));
  sEn = rDisj.newState;

  sEn = (await runMizan('Ali is a parent of Omar', sEn)).newState;
  sEn = (await runMizan('Omar is a sibling of Tariq', sEn)).newState;

  const q1 = await runMizan('Is Ali a relative of Omar?', sEn);
  assert.equal(q1.status, 'DEDUCED', `Branch 1 (parent) failed: ${q1.answer}`);
  assert.match(q1.answer, /Yes.*relative of Omar/i);

  const q2 = await runMizan('Is Omar a relative of Tariq?', q1.newState);
  assert.equal(q2.status, 'DEDUCED', `Branch 2 (sibling) failed: ${q2.answer}`);
  assert.match(q2.answer, /Yes.*relative of Tariq/i);

  // Unrelated pair must HALT honestly
  const q3 = await runMizan('Is Tariq a relative of Ali?', q2.newState);
  assert.equal(q3.status, 'HALT', `Unrelated pair should HALT, got: ${q3.answer}`);

  // 10B. Arabic disjunction: س والد ص أو س أخ ص ⇒ س قريب ص
  let sAr = await createMizanEngineState(['general']);
  const rAr = await runMizan('إذا كان س والد ص أو س أخ ص فإن س قريب ص', sAr);
  assert.equal(rAr.status, 'VERIFIED', `AR disjunctive rule failed: ${rAr.answer}`);
  sAr = rAr.newState;
  sAr = (await runMizan('عمر أخ طارق', sAr)).newState;
  const qAr = await runMizan('هل عمر قريب طارق؟', sAr);
  assert.equal(qAr.status, 'DEDUCED', `AR disjunctive branch failed: ${qAr.answer}`);
  assert.match(qAr.answer, /نعم|نَعَمْ/);
});

test('11. Algebraic Entity-Attribute Formula Laws: Forward Evaluation, Inverse Solving, Arabic & Persistence', async () => {
  let sEn = await createMizanEngineState(['general']);

  const rLaw = await runMizan('If a rectangle has width w and height h, its area is w * h', sEn);
  assert.equal(rLaw.status, 'VERIFIED', `Formula law compile failed: ${rLaw.answer}`);
  assert.ok(isValidProofCertificate(rLaw.proofCertificate));
  sEn = rLaw.newState;

  // Forward evaluation: Box1 has width 6 and height 4 => area = 24
  const fBox1 = await runMizan('Box1 has width 6 and height 4', sEn);
  assert.equal(fBox1.status, 'VERIFIED', `Multi-attr commit failed: ${fBox1.answer}`);
  sEn = fBox1.newState;

  const qArea = await runMizan('What is the area of Box1?', sEn);
  assert.equal(qArea.status, 'DEDUCED', `Forward formula eval failed: ${qArea.answer}`);
  assert.ok(isValidProofCertificate(qArea.proofCertificate));
  assert.match(qArea.answer, /\b24\b/);
  sEn = qArea.newState;

  // Inverse algebraic solving: Box2 has area 24 and width 6 => solve 24 = 6 * x => height = 4
  sEn = (await runMizan('Box2 is a rectangle', sEn)).newState;
  sEn = (await runMizan('Box2 has area 24', sEn)).newState;
  sEn = (await runMizan('Box2 has width 6', sEn)).newState;

  const qHeight = await runMizan('What is the height of Box2?', sEn);
  assert.equal(qHeight.status, 'DEDUCED', `Inverse formula solve failed: ${qHeight.answer}`);
  assert.ok(isValidProofCertificate(qHeight.proofCertificate));
  assert.match(qHeight.answer, /\b4\b/);

  // Arabic algebraic formula law + multi-attribute possessive assertion + query
  let sAr = await createMizanEngineState(['general']);
  const rArLaw = await runMizan('إذا كان لمستطيل عرض س وارتفاع ص فإن مساحته س * ص', sAr);
  assert.equal(rArLaw.status, 'VERIFIED', `AR formula law failed: ${rArLaw.answer}`);
  sAr = rArLaw.newState;
  const fArBox = await runMizan('الصندوق1 عرضه 5 وارتفاعه 3', sAr);
  assert.equal(fArBox.status, 'VERIFIED', `AR multi-attr fact failed: ${fArBox.answer}`);
  sAr = fArBox.newState;
  const qArArea = await runMizan('ما مساحة الصندوق1؟', sAr);
  assert.equal(qArArea.status, 'DEDUCED', `AR formula eval failed: ${qArArea.answer}`);
  assert.match(qArArea.answer, /\b15\b/);

  // TCB Persistence round-trip for synthesizedFormulaLaws
  const memStore = new Map<string, string>();
  (globalThis as unknown as { window?: unknown }).window = {
    localStorage: {
      getItem: (k: string) => memStore.get(k) ?? null,
      setItem: (k: string, v: string) => {
        memStore.set(k, v);
      },
      removeItem: (k: string) => {
        memStore.delete(k);
      },
    },
  };
  try {
    clearPersistedSkillMemory();
    const lawsToSave = sEn.discourseState.situationState?.irFormulaLaws ?? [];
    assert.ok(lawsToSave.length >= 1);
    savePersistedSkillMemory({
      learnedSkills: [],
      verifiedLambdaHistory: [],
      synthesizedIRRules: [],
      synthesizedFormulaLaws: lawsToSave,
    });
    const loaded = loadPersistedSkillMemory();
    assert.equal(loaded.synthesizedFormulaLaws?.length, lawsToSave.length);
    assert.equal(loaded.synthesizedFormulaLaws?.[0]?.targetAttr, 'area');
  } finally {
    delete (globalThis as unknown as { window?: unknown }).window;
  }
});

test('12. Scientific 1D Numeric Threshold Induction inside /sleep synthesizes density(?x) < 1 ⇒ float(?x, water) and generalizes to unseen Pine', async () => {
  let state = await createMizanEngineState(['general']);

  // Ground observations ONLY — zero pre-written physics rules!
  for (const obs of [
    'Oak has density 0.7',
    'Oak floats on water',
    'Cork has density 0.24',
    'Cork floats on water',
    'Iron has density 7.8',
    'Iron does not float on water',
  ]) {
    const res = await runMizan(obs, state);
    assert.equal(res.status, 'VERIFIED', `Observation "${obs}" failed: ${res.answer}`);
    state = res.newState;
  }

  // Trigger /sleep consolidation -> should induce exact threshold law density(?x) < 1 => float(?x, water)
  const sleepRes = await runMizan('/sleep', state);
  assert.equal(sleepRes.status, 'VERIFIED', `/sleep threshold induction failed: ${sleepRes.answer}`);
  assert.ok(isValidProofCertificate(sleepRes.proofCertificate));
  assert.match(sleepRes.answer, /density\(\?x\)\s*<\s*1/i, `Expected density(?x) < 1 in /sleep output, got: ${sleepRes.answer}`);
  state = sleepRes.newState;

  // Generalize to an UNSEEN substance!
  const fPine = await runMizan('Pine has density 0.5', state);
  assert.equal(fPine.status, 'VERIFIED');
  const qPine = await runMizan('Does pine float on water?', fPine.newState);
  assert.equal(qPine.status, 'DEDUCED', `Expected induced threshold law to prove Pine floats, got ${qPine.status}: ${qPine.answer}`);
  assert.ok(isValidProofCertificate(qPine.proofCertificate));
  assert.match(qPine.answer, /Yes/i);

  // Overlapping (non-separable) data must NEVER induce a false threshold rule
  const nonSep = runInductiveRuleSynthesis({
    existingIRRules: [],
    irFacts: [
      {
        kind: 'FACT',
        id: 'NS1',
        atoms: [{ kind: 'PRED', predKey: 'float', predDisplay: 'float', args: [{ kind: 'CONST', key: 'a', display: 'A' }], polarity: 'POSITIVE', arabicRoot: null, grounded: true }],
        provenance: 'test',
        rawText: 'A floats',
        language: 'en',
        anaphora: [],
      },
      {
        kind: 'FACT',
        id: 'NS2',
        atoms: [{ kind: 'PRED', predKey: 'float', predDisplay: 'float', args: [{ kind: 'CONST', key: 'b', display: 'B' }], polarity: 'NEGATIVE', arabicRoot: null, grounded: true }],
        provenance: 'test',
        rawText: 'B does not float',
        language: 'en',
        anaphora: [],
      },
      {
        kind: 'FACT',
        id: 'NS3',
        atoms: [{ kind: 'PRED', predKey: 'float', predDisplay: 'float', args: [{ kind: 'CONST', key: 'c', display: 'C' }], polarity: 'POSITIVE', arabicRoot: null, grounded: true }],
        provenance: 'test',
        rawText: 'C floats',
        language: 'en',
        anaphora: [],
      },
    ],
    irAttrFacts: [
      { kind: 'ATTR_FACT', id: 'A1', entity: { kind: 'CONST', key: 'a', display: 'A' }, attr: 'density', value: 0.5, unit: '', rawText: 'A 0.5', language: 'en' },
      { kind: 'ATTR_FACT', id: 'A2', entity: { kind: 'CONST', key: 'b', display: 'B' }, attr: 'density', value: 1.0, unit: '', rawText: 'B 1.0', language: 'en' },
      { kind: 'ATTR_FACT', id: 'A3', entity: { kind: 'CONST', key: 'c', display: 'C' }, attr: 'density', value: 2.0, unit: '', rawText: 'C 2.0', language: 'en' },
    ],
    conceptualRelations: [],
    stepCounter: 1,
  });
  assert.equal(nonSep.discovered.length, 0, 'Non-separable 1D data must NOT induce a threshold law');
});

test('13. One-Click Verified Web-Gap Resolution Action attached on Halted Abductive Gap Turn', async () => {
  const { processDialogueTurn } = await import('../src/engine/dialogue');
  const { DEFAULT_LEXICON } = await import('../src/engine/lexicon');
  const { DEFAULT_ARABIC_ONTOLOGY } = await import('../src/engine/arabicOntology');
  const { DEFAULT_HORN_RULES } = await import('../src/engine/generalReasoner');
  const { ProofCache } = await import('../src/engine/proof');
  const { createInitialDiscourseState } = await import('../src/engine/dialogue');

  const proofCache = new ProofCache();
  let dState = createInitialDiscourseState();
  const noopCommit = () => ({ updatedFacts: [] });

  const t1 = await processDialogueTurn({
    userInput: 'If a substance has density less than 1, it floats on water',
    corpus: DEFAULT_LEXICON,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    proofCache,
    state: dState,
    onCommitVerifiedRun: noopCommit,
  });
  assert.equal(t1.assistantMessage.status, 'VERIFIED');
  dState = t1.nextState;

  const t2 = await processDialogueTurn({
    userInput: 'Does cork float on water?',
    corpus: DEFAULT_LEXICON,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    proofCache,
    state: dState,
    onCommitVerifiedRun: noopCommit,
  });
  assert.equal(t2.assistantMessage.status, 'HALTED');
  assert.ok(t2.assistantMessage.abductiveGapAction, 'Expected abductiveGapAction button metadata on halted gap message');
  assert.equal(t2.assistantMessage.abductiveGapAction?.command, '/research gap');
  assert.equal(t2.nextState.pendingResearchGap?.originalQuery, 'Does cork float on water?');
  assert.ok((t2.nextState.pendingResearchGap?.gaps.length ?? 0) >= 1);
});

