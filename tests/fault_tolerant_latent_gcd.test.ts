import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeRelational2HopClosure,
  induceRelationalPrimeLawsByGcd,
} from '../src/engine/relationalGcdInduction';
import { runMizanVsUngovernedBenchmark } from '../src/engine/mizanBenchmark';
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
    proofHash: `ft-${id}`,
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
    provenance: 'FT_UNIT_TEST',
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

test('FT-1 (Fault-Tolerant Pairwise-GCD Consensus under 25% Missing Links): recovers true law when strict global GCD collapses to 1, while still rejecting sporadic noise', () => {
  const facts: VerifiedFact[] = [
    // 3 complete instances of و-ل-د ∘ و-ل-د ⇒ ج-د-د
    makeFact('A1', 'و-ل-د', 'ا1', 'ب1'),
    makeFact('A2', 'و-ل-د', 'ب1', 'ج1'),
    makeFact('A3', 'ج-د-د', 'ا1', 'ج1'),
    // Noise on only 1 of 4 pairs (ratio = 0.25 -> rejected)
    makeFact('N1', 'ز-و-ر', 'ا1', 'ب1'),
    makeFact('N2', 'س-ك-ن', 'ب1', 'ج1'),

    makeFact('B1', 'و-ل-د', 'ا2', 'ب2'),
    makeFact('B2', 'و-ل-د', 'ب2', 'ج2'),
    makeFact('B3', 'ج-د-د', 'ا2', 'ج2'),

    makeFact('C1', 'و-ل-د', 'ا3', 'ب3'),
    makeFact('C2', 'و-ل-د', 'ب3', 'ج3'),
    makeFact('C3', 'ج-د-د', 'ا3', 'ج3'),

    // 4th instance has a MISSING intermediate bridge (25% missing links -> strict all-instance GCD = 1!)
    makeFact('D3', 'ج-د-د', 'ا4', 'ج4'),
  ];

  const res = induceRelationalPrimeLawsByGcd({
    facts,
    existingHornRules: [],
    minSupport: 2,
    minConsensusRatio: 0.6,
  });

  assert.equal(res.inducedHornChains.length, 1);
  assert.equal(res.inducedHornChains[0].premiseRoot, 'و-ل-د');
  assert.equal(res.inducedHornChains[0].secondPremiseRoot, 'و-ل-د');
  assert.equal(res.inducedHornChains[0].consequentRoot, 'ج-د-د');
  assert.equal(res.faultTolerantRecoveries, 1, 'Expected 1 fault-tolerant missing-link recovery');

  const accepted = res.candidates.find((c) => c.accepted);
  assert.ok(accepted);
  assert.equal(accepted.recoveredViaFaultTolerance, true);
  assert.equal(accepted.consensusRatio, 0.75); // 3/4
});

test('FT-2 (3-Hop Latent Prime Predicate Invention & Shared Prefix Reuse): invents ONE shared π_k for two 3-hop Countries-S3 laws and solves unseen 3-hop queries', () => {
  const irFacts: IRFactNode[] = [
    // 3 training cities with BOTH city_in_continent AND city_language sharing prefix city_in ∘ state_in
    makeBinaryIR('C1', 'city_in', 'alexandria', 'delta'),
    makeBinaryIR('S1', 'state_in', 'delta', 'egypt'),
    makeBinaryIR('K1', 'country_in', 'egypt', 'africa'),
    makeBinaryIR('L1', 'speaks_lang', 'egypt', 'arabic'),
    makeBinaryIR('T1', 'city_in_continent', 'alexandria', 'africa'),
    makeBinaryIR('T2', 'city_language', 'alexandria', 'arabic'),

    makeBinaryIR('C2', 'city_in', 'lyon', 'auvergne'),
    makeBinaryIR('S2', 'state_in', 'auvergne', 'france'),
    makeBinaryIR('K2', 'country_in', 'france', 'europe'),
    makeBinaryIR('L2', 'speaks_lang', 'france', 'french'),
    makeBinaryIR('T3', 'city_in_continent', 'lyon', 'europe'),
    makeBinaryIR('T4', 'city_language', 'lyon', 'french'),

    makeBinaryIR('C3', 'city_in', 'osaka', 'kansai'),
    makeBinaryIR('S3', 'state_in', 'kansai', 'japan'),
    makeBinaryIR('K3', 'country_in', 'japan', 'asia'),
    makeBinaryIR('L3', 'speaks_lang', 'japan', 'japanese'),
    makeBinaryIR('T5', 'city_in_continent', 'osaka', 'asia'),
    makeBinaryIR('T6', 'city_language', 'osaka', 'japanese'),

    // Missing link on 4th city_in_continent instance (25% missing links!)
    makeBinaryIR('T7', 'city_in_continent', 'tunis', 'africa'),
  ];

  const res = induceRelationalPrimeLawsByGcd({
    facts: [],
    existingHornRules: [],
    irFacts,
    existingIRRules: [],
    minSupport: 2,
    maxNewLaws: 10,
  });

  // Must invent EXACTLY ONE shared latent prime π_k for (city_in ∘ state_in), reused by BOTH targets!
  assert.equal(res.inventedLatentPredicates.length, 1, 'Expected 1 shared invented latent predicate');
  const latent = res.inventedLatentPredicates[0];
  assert.equal(latent.firstRelation, 'city_in');
  assert.equal(latent.secondRelation, 'state_in');
  assert.ok(latent.reusedByConsequents.includes('city_in_continent'));
  assert.ok(latent.reusedByConsequents.includes('city_language'));

  // Emits 3 binary 2-hop rules total: (1) city_in∘state_in⇒π_1, (2) π_1∘country_in⇒city_in_continent, (3) π_1∘speaks_lang⇒city_language
  assert.equal(res.inducedIRChains.length, 3);

  // Execute fixed-point closure on an UNSEEN 3-hop test city (seville -> andalusia -> spain -> europe / spanish)
  const closure = computeRelational2HopClosure({
    baseTriples: [
      { relation: 'city_in', relationDisplay: 'city_in', arabicRoot: null, subject: 'seville', object: 'andalusia', polarity: 'POSITIVE' },
      { relation: 'state_in', relationDisplay: 'state_in', arabicRoot: null, subject: 'andalusia', object: 'spain', polarity: 'POSITIVE' },
      { relation: 'country_in', relationDisplay: 'country_in', arabicRoot: null, subject: 'spain', object: 'europe', polarity: 'POSITIVE' },
      { relation: 'speaks_lang', relationDisplay: 'speaks_lang', arabicRoot: null, subject: 'spain', object: 'spanish', polarity: 'POSITIVE' },
    ],
    chainRules: res.inducedIRChains.map((r, i) => ({
      id: r.id ?? `R${i}`,
      r1: (r.premises[0] as Extract<typeof r.premises[0], { kind: 'PRED' }>).predKey,
      r2: (r.premises[1] as Extract<typeof r.premises[1], { kind: 'PRED' }>).predKey,
      consequent: (r.conclusion as Extract<typeof r.conclusion, { kind: 'PRED' }>).predKey,
    })),
    maxIterations: 4,
  });

  assert.ok(
    closure.allPositiveKeys.has(`${latent.symbol}\u001fseville\u001fspain`),
    'Expected latent intermediate fact π_1(seville, spain) to be derived in iteration 1'
  );
  assert.ok(
    closure.allPositiveKeys.has('city_in_continent\u001fseville\u001feurope'),
    'Expected unseen 3-hop target city_in_continent(seville, europe) to be deduced in iteration 2'
  );
  assert.ok(
    closure.allPositiveKeys.has('city_language\u001fseville\u001fspanish'),
    'Expected unseen 3-hop target city_language(seville, spanish) to be deduced via shared π_1'
  );
  assert.equal(closure.contradictionCount, 0);
});

test('FT-3 (Incomplete Missing-Link + Countries-S3 3-Hop Live Benchmark): Al-Mīzān achieves 1.0000 F1 & 1.0000 Recall with shared latent primes & missing-link recovery vs Ungoverned failure on 3-hop queries', async () => {
  const report = await runMizanVsUngovernedBenchmark();
  assert.ok(await isValidProofCertificate(report.certificate));
  assert.equal(report.delta.governedWinsAllAxes, true);

  // Al-Mīzān solves BOTH 2-hop (with missing links) AND 3-hop Countries-S3 + Arabic lineage!
  assert.equal(report.governed.f1Score, 1);
  assert.equal(report.governed.recall, 1);
  assert.equal(report.governed.falsePositives, 0);
  assert.equal(report.governed.closureContradictions, 0);

  // Ungoverned 2-hop baseline fails on 3-hop queries (low recall) AND falls for traps (high FP)
  assert.ok(
    report.ungoverned.recall <= 0.65,
    `Expected ungoverned baseline to miss 3-hop queries (recall <= 0.65), got ${report.ungoverned.recall}`
  );
  assert.ok(report.delta.recallGain >= 0.35);
  assert.ok(report.delta.f1Gain >= 0.4);

  // Must invent at least 2 latent primes (1 Arabic 3-hop lineage + 1 shared Countries-S3 geopolitical prefix)
  assert.ok(
    report.governed.inventedLatentPredicates >= 2,
    `Expected >= 2 invented latent primes, got ${report.governed.inventedLatentPredicates}`
  );
  // Must recover missing-link laws via fault-tolerant consensus
  assert.ok(
    report.governed.faultTolerantRecoveries >= 3,
    `Expected >= 3 fault-tolerant missing-link recoveries, got ${report.governed.faultTolerantRecoveries}`
  );
});
