import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  PRESET_CSP_PROBLEMS,
  runDeepMultiHopStressTest,
  runExactMathSolver,
  solveCspProblem,
} from './frontierSolver';
import {
  runFrontierBenchmarkSuite, runUnifiedCapabilitiesBenchmark,
} from './frontierBenchmark';
import { DEFAULT_LEXICON } from './lexicon';
import { ProofCache } from './proof';
import { DEFAULT_HORN_RULES } from './generalReasoner';
import { createInitialDiscourseState, processDialogueTurn } from './dialogue';

describe('Frontier Solver: Arbitrary-Precision BigInt & Rational Math', () => {
  it('computes 50!, 2^256 - 1, 80-digit products, and exact rational identities without drift', async () => {
    const f50 = await runExactMathSolver('50!');
    assert.equal(f50.ok, true);
    assert.equal(
      f50.exactString,
      '30414093201713378043612608166064768844377641568960512000000000000'
    );
    assert.equal(f50.digitCount, 65);
    assert.equal(f50.proofHash.length, 64);

    const p256 = await runExactMathSolver('2^256 - 1');
    assert.equal(p256.ok, true);
    assert.equal(p256.exactString, (2n ** 256n - 1n).toString());

    const rat = await runExactMathSolver('(1/7 + 3/14 + 9/14) - 1');
    assert.equal(rat.ok, true);
    assert.equal(rat.exactString, '0');

    const divZero = await runExactMathSolver('10 / (5 - 5)');
    assert.equal(divZero.ok, false);
    assert.match(divZero.error ?? '', /Division by zero/i);

    const badSym = await runExactMathSolver('process.exit(1)');
    assert.equal(badSym.ok, false);
  });
});

describe('Frontier Solver: Deep Multi-Hop Proof & Contradiction Engine', () => {
  it('proves 150-hop transitive chain amidst 300 adversarial distractors', async () => {
    const res = await runDeepMultiHopStressTest({
      chainDepth: 150,
      distractorCount: 300,
      injectContradiction: false,
      relation: 'IN',
    });
    assert.equal(res.status, 'PROVEN');
    assert.equal(res.hopCount, 150);
    assert.equal(res.proofPath.length, 151);
    assert.equal(res.totalFactsScanned, 450);
    assert.equal(res.merkleRootSha256.length, 64);
  });

  it('halts immediately on a hidden contradiction buried inside a 120-hop KB', async () => {
    const res = await runDeepMultiHopStressTest({
      chainDepth: 120,
      distractorCount: 250,
      injectContradiction: true,
      relation: 'IS_A',
    });
    assert.equal(res.status, 'CONTRADICTION_HALT');
    assert.ok(res.contradictionWitness);
    assert.equal(res.contradictionWitness.negativeEdge.polarity, 'NEGATIVE');
    assert.equal(res.contradictionWitness.positiveEdge.polarity, 'POSITIVE');
  });
});

describe('Frontier Solver: Complete Finite-Domain CSP & UNSAT Refutation', () => {
  it('finds unique proven solutions and formally refutes impossible UNSAT traps', async () => {
    const scholars = await solveCspProblem(PRESET_CSP_PROBLEMS[0]);
    assert.equal(scholars.status, 'UNIQUE_SOLUTION');
    assert.equal(scholars.solutionCount, 1);
    assert.deepEqual(scholars.solutions[0], {
      Musa: 4,
      Isa: 1,
      Salma: 5,
      Khwarizmi: 3,
      Sibawayh: 2,
    });

    const unsat = await solveCspProblem(PRESET_CSP_PROBLEMS[1]);
    assert.equal(unsat.status, 'UNSAT');
    assert.equal(unsat.solutionCount, 0);
    assert.ok(unsat.conflictWitness);

    const route = await solveCspProblem(PRESET_CSP_PROBLEMS[2]);
    assert.equal(route.status, 'UNIQUE_SOLUTION');
    assert.deepEqual(route.solutions[0], {
      Cairo: 1,
      Muscat: 2,
      Baghdad: 3,
      Damascus: 4,
    });
  });
});

describe('Frontier Benchmark Suite & Dialogue Integration', () => {
  it('passes all 10 live benchmarks deterministically with reproducible SHA-256 bundle hash', async () => {
    const run1 = await runFrontierBenchmarkSuite();
    const run2 = await runFrontierBenchmarkSuite();
    assert.equal(run1.totalCases, 10);
    assert.equal(run1.passedCases, 10);
    assert.equal(run1.hallucinations, 0);
    assert.equal(run1.bundleSha256, run2.bundleSha256);
    assert.equal(run1.bundleSha256.length, 64);
  });

  it('supports /calc 50! and /bench inside Two-Way Dialogue', async () => {
    const state = createInitialDiscourseState();
    const calcOut = await processDialogueTurn({
      userInput: '/calc 50!',
      state,
      corpus: DEFAULT_LEXICON,
      proofCache: new ProofCache(),
      facts: [],
      rules: DEFAULT_HORN_RULES,
      codeArtifacts: [],
      onCommitVerifiedRun: () => ({ updatedFacts: [] }),
    });
    assert.equal(calcOut.assistantMessage.status, 'VERIFIED');
    assert.match(
      calcOut.assistantMessage.text,
      /30414093201713378043612608166064768844377641568960512000000000000/
    );

    const benchOut = await processDialogueTurn({
      userInput: '/bench',
      state: calcOut.nextState,
      corpus: DEFAULT_LEXICON,
      proofCache: new ProofCache(),
      facts: [],
      rules: DEFAULT_HORN_RULES,
      codeArtifacts: [],
      onCommitVerifiedRun: () => ({ updatedFacts: [] }),
    });
    assert.equal(benchOut.assistantMessage.status, 'VERIFIED');
    assert.equal(benchOut.assistantMessage.toolUsed, 'frontier_bench');
    assert.match(benchOut.assistantMessage.text, /10\/10 VERIFIED/);
  });
});

describe('Unified Capabilities Benchmark (Drop 5)', () => {
  it('passes 13 live deterministic cases, hallucinations 0, reproducible bundle', async () => {
    const run1 = await runUnifiedCapabilitiesBenchmark();
    const run2 = await runUnifiedCapabilitiesBenchmark();
    assert.equal(run1.totalCases, 13);
    assert.equal(run1.passedCases, 13,
      run1.cases.filter((c) => !c.passed)
        .map((c) => `${c.id}: ${c.output}`).join('\n'));
    assert.equal(run1.passRate, 1);
    assert.equal(run1.hallucinations, 0);
    assert.equal(run1.verified, false);
    assert.equal(run1.bundleSha256.length, 64);
    assert.match(run1.bundleSha256, /^[0-9a-f]{64}$/);
    // Bundle seals ids/pass/proof/outputs only (no latencies), so two
    // live runs of the deterministic engines reproduce it exactly.
    assert.equal(run1.bundleSha256, run2.bundleSha256);
    assert.equal(run2.passedCases, 13);

    assert.deepEqual(run1.cases.map((c) => c.id), [
      'unified-en-lp-mixed-duality',
      'unified-ar-lp-multiword-bare-singular',
      'unified-cpm-overdue-taarud-furqan-svg',
      'unified-nest2d-bigint-proof-svg',
      'unified-truss2d-residual-closed-form',
      'unified-stability-sf-open-mesh-halt',
      'unified-cross-modal-uncertainty-exact-count',
      'unified-mizanir-soilatom-bridge-conflict-halt',
      'unified-missing-quantity-mutashabih',
      'unified-cyclic-dag-rollback-cyclic-cpm-halt',
      'unified-finance-one-cent-taarud-npv',
      'unified-beam-exact-residual-svg',
      'unified-assign-certificate-minimal-unsat-messy-prose',
    ]);
    assert.equal(run1.latenciesMs.length, 13);
    for (const c of run1.cases) {
      assert.equal(c.passed, true, `${c.id}: ${c.output}`);
      assert.equal(c.verified, false, c.id);
      assert.ok(c.latencyMs > 0 && c.durationMs === c.latencyMs, c.id);
      assert.match(c.proofHash, /^[0-9a-f]{64}$/, c.id);
      assert.ok(c.traceSteps.length >= 1, c.id);
    }
    assert.ok(run1.totalDurationMs > 0);
    assert.ok(run1.averageLatencyMs > 0);

    // verified:false separation: exact certificates are tagged, never
    // promoted — solver cases carry exactMathVerified, abstention /
    // conflict / rollback cases honestly do not.
    const byId = new Map(run1.cases.map((c) => [c.id, c]));
    for (const id of [
      'unified-en-lp-mixed-duality',
      'unified-ar-lp-multiword-bare-singular',
      'unified-cpm-overdue-taarud-furqan-svg',
      'unified-nest2d-bigint-proof-svg',
      'unified-truss2d-residual-closed-form',
      'unified-stability-sf-open-mesh-halt',
    ]) assert.equal(byId.get(id)?.exactMathVerified, true, id);
    for (const id of [
      'unified-cross-modal-uncertainty-exact-count',
      'unified-mizanir-soilatom-bridge-conflict-halt',
      'unified-missing-quantity-mutashabih',
      'unified-cyclic-dag-rollback-cyclic-cpm-halt',
    ]) assert.equal(byId.get(id)?.exactMathVerified, false, id);

    assert.match(byId.get('unified-ar-lp-multiword-bare-singular')!.output, /680/);
    assert.match(byId.get('unified-cpm-overdue-taarud-furqan-svg')!.output, /TAARUD/);
    assert.match(byId.get('unified-cpm-overdue-taarud-furqan-svg')!.output, /Furqan:/);
    assert.match(byId.get('unified-missing-quantity-mutashabih')!.output, /MUTASHABIH/);
    assert.match(
      byId.get('unified-cyclic-dag-rollback-cyclic-cpm-halt')!.output, /rolled back/);
  });
});
