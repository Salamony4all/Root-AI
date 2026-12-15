import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeRelational2HopClosure,
  induceRelationalPrimeLawsByGcd,
} from '../src/engine/relationalGcdInduction';
import { runMizanVsUngovernedBenchmark } from '../src/engine/mizanBenchmark';
import { DEFAULT_LEXICON } from '../src/engine/lexicon';
import { createInitialDiscourseState, processDialogueTurn } from '../src/engine/dialogue';
import { ProofCache } from '../src/engine/proof';
import { isValidProofCertificate } from '../src/engine/proofCertificate';
import type { IRFactNode } from '../src/engine/canonicalIR';
import type { VerifiedFact } from '../src/engine/factStore';

function makeFact(
  id: string,
  verbRoot: string,
  subject: string,
  object: string,
  polarity: 'POSITIVE' | 'NEGATIVE' = 'POSITIVE'
): VerifiedFact {
  return {
    id,
    clauseType: 'VERBAL',
    polarity,
    verbRoot,
    verbSurface: verbRoot,
    verbPattern: 'فعل',
    subject,
    subjectRoot: subject,
    subjectPattern: 'اسم',
    subjectGender: 'M',
    subjectDefinite: true,
    subjectCaseType: 'unmarked',
    object,
    objectRoot: object,
    objectPattern: 'اسم',
    objectGender: 'M',
    objectDefinite: true,
    objectCaseType: 'unmarked',
    order: 'VSO',
    sentence: `${verbRoot}(${subject}, ${object})`,
    proofHash: `rg-${id}`,
    committedAt: 1700000000000,
  };
}

function makeBinaryIR(
  id: string,
  predKey: string,
  sub: string,
  obj: string,
  polarity: 'POSITIVE' | 'NEGATIVE' = 'POSITIVE'
): IRFactNode {
  return {
    kind: 'FACT',
    id,
    provenance: 'UNIT_TEST',
    anaphora: [],
    rawText: `${predKey}(${sub}, ${obj})`,
    language: 'en',
    atoms: [
      {
        kind: 'PRED',
        predKey,
        predDisplay: predKey,
        arabicRoot: null,
        grounded: true,
        polarity,
        args: [
          { kind: 'CONST', key: sub, display: sub },
          { kind: 'CONST', key: obj, display: obj },
        ],
      },
    ],
  };
}

test('RG-1 (Arabic Multi-Hop Relational BigInt GCD Induction): discovers 2-hop chains & transitivity, cancels distractor noise, and halts counterexamples', () => {
  const facts: VerifiedFact[] = [
    // True 2-hop law: و-ل-د ∘ و-ل-د ⇒ ج-د-د (3 lineages + uneven noise path ز-و-ر ∘ س-ك-ن on only 2/3)
    makeFact('F1', 'و-ل-د', 'ابراهيم', 'اسحاق'),
    makeFact('F2', 'و-ل-د', 'اسحاق', 'يعقوب'),
    makeFact('F3', 'ج-د-د', 'ابراهيم', 'يعقوب'),
    makeFact('N1', 'ز-و-ر', 'ابراهيم', 'اسحاق'),
    makeFact('N2', 'س-ك-ن', 'اسحاق', 'يعقوب'),

    makeFact('F4', 'و-ل-د', 'هاشم', 'عبدالمطلب'),
    makeFact('F5', 'و-ل-د', 'عبدالمطلب', 'عبدالله'),
    makeFact('F6', 'ج-د-د', 'هاشم', 'عبدالله'),
    makeFact('N3', 'ز-و-ر', 'هاشم', 'عبدالمطلب'),
    makeFact('N4', 'س-ك-ن', 'عبدالمطلب', 'عبدالله'),

    makeFact('F7', 'و-ل-د', 'سالم', 'خالد'),
    makeFact('F8', 'و-ل-د', 'خالد', 'طارق'),
    makeFact('F9', 'ج-د-د', 'سالم', 'طارق'),

    // Adversarial counterexample trap: ع-ر-ف ∘ س-ك-ن appears on 2 positive ح-ل-ف pairs + 1 NEGATIVE ¬ح-ل-ف
    makeFact('T1', 'ع-ر-ف', 'ا1', 'ب1'),
    makeFact('T2', 'س-ك-ن', 'ب1', 'ج1'),
    makeFact('T3', 'ح-ل-ف', 'ا1', 'ج1', 'POSITIVE'),

    makeFact('T4', 'ع-ر-ف', 'ا2', 'ب2'),
    makeFact('T5', 'س-ك-ن', 'ب2', 'ج2'),
    makeFact('T6', 'ح-ل-ف', 'ا2', 'ج2', 'POSITIVE'),

    makeFact('T7', 'ع-ر-ف', 'ا3', 'ب3'),
    makeFact('T8', 'س-ك-ن', 'ب3', 'ج3'),
    makeFact('T9', 'ح-ل-ف', 'ا3', 'ج3', 'NEGATIVE'),
  ];

  const res = induceRelationalPrimeLawsByGcd({
    facts,
    existingHornRules: [],
    minSupport: 2,
    maxNewLaws: 6,
  });

  // Must discover و-ل-د ∘ و-ل-د ⇒ ج-د-د
  const grandparentRule = res.inducedHornChains.find(
    (r) =>
      r.kind === 'transitive_chain' &&
      r.premiseRoot === 'و-ل-د' &&
      r.secondPremiseRoot === 'و-ل-د' &&
      r.consequentRoot === 'ج-د-د'
  );
  assert.ok(grandparentRule, 'Expected GCD induction of و-ل-د ∘ و-ل-د ⇒ ج-د-د');

  // Noise path ز-و-ر ∘ س-ك-ن MUST be canceled by exact BigInt GCD (not induced!)
  const noiseRule = res.inducedHornChains.find((r) => r.premiseRoot === 'ز-و-ر');
  assert.equal(noiseRule, undefined, 'Distractor noise path must be canceled by BigInt GCD');

  // Counterexample trap ع-ر-ف ∘ س-ك-ن ⇒ ح-ل-ف MUST be halted!
  const trapRule = res.inducedHornChains.find((r) => r.consequentRoot === 'ح-ل-ف');
  assert.equal(trapRule, undefined, 'Counterexample trap must not be accepted');
  const rejectedTrap = res.candidates.find(
    (c) => !c.accepted && c.consequentRelation === 'ح-ل-ف' && c.counterexampleHits > 0
  );
  assert.ok(rejectedTrap, 'Expected explicit rejected candidate recording COUNTEREXAMPLE_HALT');

  // Idempotency on re-run with already-induced rules
  const rerun = induceRelationalPrimeLawsByGcd({
    facts,
    existingHornRules: res.inducedHornChains,
    minSupport: 2,
    maxNewLaws: 6,
  });
  assert.equal(rerun.inducedHornChains.length, 0, 'Expected idempotent 0 duplicate Horn chains on re-run');
});

test('RG-2 (Binary IR Multi-Hop GCD Induction & Unseen Deduction): discovers ∀x,y,z. r1(x,y) ∧ r2(y,z) ⇒ C(x,z) and deduces unseen targets', () => {
  const irFacts: IRFactNode[] = [
    makeBinaryIR('I1', 'located_in', 'cairo', 'egypt'),
    makeBinaryIR('I2', 'located_in', 'egypt', 'africa'),
    makeBinaryIR('I3', 'located_in', 'cairo', 'africa'),

    makeBinaryIR('I4', 'located_in', 'paris', 'france'),
    makeBinaryIR('I5', 'located_in', 'france', 'europe'),
    makeBinaryIR('I6', 'located_in', 'paris', 'europe'),

    // Uneven noise on only one pair
    makeBinaryIR('N1', 'near', 'cairo', 'egypt'),
    makeBinaryIR('N2', 'borders', 'egypt', 'africa'),
  ];

  const res = induceRelationalPrimeLawsByGcd({
    facts: [],
    existingHornRules: [],
    irFacts,
    existingIRRules: [],
    minSupport: 2,
    maxNewLaws: 4,
  });

  assert.equal(res.inducedIRChains.length, 1);
  const rule = res.inducedIRChains[0];
  assert.deepEqual(rule.forallVars, ['x', 'y', 'z']);
  assert.equal(rule.premises.length, 2);

  // Deduce unseen held-out pair (muscat -> oman -> asia => located_in(muscat, asia))
  const closure = computeRelational2HopClosure({
    baseTriples: [
      {
        relation: 'located_in',
        relationDisplay: 'located_in',
        arabicRoot: null,
        subject: 'muscat',
        object: 'oman',
        polarity: 'POSITIVE',
      },
      {
        relation: 'located_in',
        relationDisplay: 'located_in',
        arabicRoot: null,
        subject: 'oman',
        object: 'asia',
        polarity: 'POSITIVE',
      },
    ],
    chainRules: [
      {
        id: rule.id ?? 'R1',
        r1: 'located_in',
        r2: 'located_in',
        consequent: 'located_in',
      },
    ],
  });

  assert.ok(
    closure.allPositiveKeys.has('located_in\u001fmuscat\u001fasia'),
    'Expected induced transitive IR law to deduce unseen located_in(muscat, asia)'
  );
  assert.equal(closure.contradictionCount, 0);
});

test('RG-3 (Head-to-Head Live Benchmark): Al-Mīzān Governed strictly outperforms Ungoverned Baseline on F1, FP, contradictions, compactness, Δ, B_χ, and M with valid SHA-256 certificate', async () => {
  const report = await runMizanVsUngovernedBenchmark();

  assert.ok(await isValidProofCertificate(report.certificate));
  assert.equal(report.certificate.kind, 'CRITICAL_BALANCE_PROOF');

  // Strict accuracy & soundness superiority on held-out queries & adversarial traps
  assert.equal(report.governed.falsePositives, 0, 'Al-Mīzān must incur 0 false positives on noise & counterexample traps');
  assert.ok(
    report.ungoverned.falsePositives > 0,
    `Expected ungoverned baseline to suffer false positives on traps, got ${report.ungoverned.falsePositives}`
  );
  assert.equal(report.governed.closureContradictions, 0, 'Al-Mīzān must produce 0 closure contradictions');
  assert.ok(
    report.ungoverned.closureContradictions > 0,
    'Expected ungoverned baseline to derive negative-fact contradictions'
  );
  assert.ok(
    report.governed.f1Score > report.ungoverned.f1Score,
    `Expected governed F1 (${report.governed.f1Score}) > ungoverned F1 (${report.ungoverned.f1Score})`
  );
  assert.equal(report.governed.f1Score, 1, 'Al-Mīzān should achieve exact 1.0000 F1 on held-out multi-hop test suite');

  // Strict prime theory compactness (BigInt divisibility compression)
  assert.ok(
    report.governed.totalRules < report.ungoverned.totalRules,
    `Expected smaller prime theory (${report.governed.totalRules} < ${report.ungoverned.totalRules})`
  );
  assert.ok(report.governed.prunedRedundantRules >= 9);
  assert.ok(report.governed.inducedMultiHopLaws >= 4);
  assert.ok(report.governed.rejectedCounterexampleLaws >= 1);

  // Strict Critical-Line & Riemann Reflection Balance superiority
  assert.ok(
    report.governed.sigmaDefect < report.ungoverned.sigmaDefect,
    `Expected smaller critical defect Δ (${report.governed.sigmaDefect} < ${report.ungoverned.sigmaDefect})`
  );
  assert.ok(
    report.governed.riemannReflectionBalance > report.ungoverned.riemannReflectionBalance,
    `Expected higher Riemann B_χ (${report.governed.riemannReflectionBalance} > ${report.ungoverned.riemannReflectionBalance})`
  );
  assert.ok(
    report.governed.balanceScore > report.ungoverned.balanceScore,
    `Expected higher Al-Mīzān score M (${report.governed.balanceScore} > ${report.ungoverned.balanceScore})`
  );
  assert.equal(report.delta.governedWinsAllAxes, true);
});

test('RG-4 (Dialogue Integration): /balance benchmark and /ميزان قياس execute live head-to-head benchmark and seal CRITICAL_BALANCE_PROOF', async () => {
  const state = createInitialDiscourseState();
  const proofCache = new ProofCache();
  const onCommitVerifiedRun = () => ({ updatedFacts: [] });

  const enBench = await processDialogueTurn({
    userInput: '/balance benchmark',
    corpus: DEFAULT_LEXICON,
    facts: [],
    rules: [],
    state,
    proofCache,
    onCommitVerifiedRun,
  });
  assert.equal(enBench.assistantMessage.status, 'VERIFIED');
  assert.ok(enBench.assistantMessage.proofCertificate);
  assert.equal(enBench.assistantMessage.proofCertificate.kind, 'CRITICAL_BALANCE_PROOF');
  assert.ok(await isValidProofCertificate(enBench.assistantMessage.proofCertificate));
  assert.ok(enBench.assistantMessage.text.includes('Head-to-Head Live Benchmark'));
  assert.ok(enBench.assistantMessage.text.includes('1.0000'));

  const arBench = await processDialogueTurn({
    userInput: '/ميزان قياس',
    corpus: DEFAULT_LEXICON,
    facts: [],
    rules: [],
    state,
    proofCache,
    onCommitVerifiedRun,
  });
  assert.equal(arBench.assistantMessage.status, 'VERIFIED');
  assert.ok(arBench.assistantMessage.proofCertificate);
  assert.equal(arBench.assistantMessage.proofCertificate.kind, 'CRITICAL_BALANCE_PROOF');
  assert.ok(arBench.assistantMessage.text.includes('اختبار الميزان المقارن الحي'));
});
