import test from 'node:test';
import assert from 'node:assert/strict';

import type { IRFactNode } from '../src/engine/canonicalIR';
import {
  computeRelational2HopClosure,
  extractExecutableTreeRulesFromIR,
  induceRelationalPrimeLawsByGcd,
  type RelationalTriple,
} from '../src/engine/relationalGcdInduction';
import { runTreePrimeMultiSuiteBenchmark } from '../src/engine/treePrimeBenchmark';
import {
  createInitialDiscourseState,
  processDialogueTurn,
} from '../src/engine/dialogue';
import { DEFAULT_LEXICON } from '../src/engine/lexicon';
import { ProofCache } from '../src/engine/proof';

function makeIRFact(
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
    rawText: `${polarity === 'NEGATIVE' ? '¬' : ''}${predKey}(${sub}, ${obj})`,
    language: 'en',
  };
}

function posTriple(relation: string, subject: string, object: string): RelationalTriple {
  return {
    relation,
    relationDisplay: relation,
    arabicRoot: null,
    subject,
    object,
    polarity: 'POSITIVE',
  };
}

// ============================================================================
// TP-1: Bidirectional Tree-Geodesic Prime Algebra + LCA-Preserving 3-Hop + r⁺
// ============================================================================
test('TP-1: Bidirectional Tree Geodesics (Inverse, Symmetry, LCA Fork, LCA-Preserving 3-Hop, Trunk r⁺, Counterexample Halt)', () => {
  // Note: `sibling` is intentionally OMITTED from this training graph so the engine MUST
  // invent the LCA latent predicate `latent_pi_1 ≡ parent ∘ inv:parent` from scratch to
  // explain `uncle_aunt` without leaking `uncle_aunt(child, own_parent)`!
  const irFacts: IRFactNode[] = [
    // Family trees
    makeIRFact('p1', 'parent', 'ismail', 'ibrahim'),
    makeIRFact('p2', 'parent', 'ishaq', 'ibrahim'),
    makeIRFact('p3', 'parent', 'zaid', 'ismail'),
    makeIRFact('p4', 'parent', 'amr', 'ismail'),
    makeIRFact('p5', 'parent', 'salim', 'zaid'),
    makeIRFact('p6', 'parent', 'ali', 'hasan'),
    makeIRFact('p7', 'parent', 'omar', 'hasan'),
    makeIRFact('p8', 'parent', 'tariq', 'ali'),
    makeIRFact('p9', 'parent', 'khalid', 'ali'),

    // 1-hop Inverse Mirror: child_of(p, c) = inv:parent(p, c)
    makeIRFact('c1', 'child_of', 'ibrahim', 'ismail'),
    makeIRFact('c2', 'child_of', 'ibrahim', 'ishaq'),
    makeIRFact('c3', 'child_of', 'ismail', 'zaid'),
    makeIRFact('c4', 'child_of', 'ismail', 'amr'),
    makeIRFact('c5', 'child_of', 'zaid', 'salim'),
    makeIRFact('c6', 'child_of', 'hasan', 'ali'),
    makeIRFact('c7', 'child_of', 'hasan', 'omar'),
    makeIRFact('c8', 'child_of', 'ali', 'tariq'),
    makeIRFact('c9', 'child_of', 'ali', 'khalid'),

    // Symmetry: borders(x, y) ⇔ borders(y, x)
    makeIRFact('b1', 'borders', 'egypt', 'sudan'),
    makeIRFact('b2', 'borders', 'sudan', 'egypt'),
    makeIRFact('b3', 'borders', 'egypt', 'libya'),
    makeIRFact('b4', 'borders', 'libya', 'egypt'),
    makeIRFact('b5', 'borders', 'jordan', 'syria'),
    makeIRFact('b6', 'borders', 'syria', 'jordan'),

    // 3-hop Asymmetric Bidirectional Geodesic (NO sibling relation provided!):
    // uncle_aunt(x, z) = parent(x, y) ∧ parent(y, w) ∧ parent(z, w) ∧ y ≠ z
    makeIRFact('u1', 'uncle_aunt', 'zaid', 'ishaq'),
    makeIRFact('u2', 'uncle_aunt', 'amr', 'ishaq'),
    makeIRFact('u3', 'uncle_aunt', 'salim', 'amr'),
    makeIRFact('u4', 'uncle_aunt', 'tariq', 'omar'),
    makeIRFact('u5', 'uncle_aunt', 'khalid', 'omar'),

    // Variable-depth hierarchy (depths 1, 2, AND 3) -> located_in⁺ ∘ in_continent ⇒ geo_continent
    makeIRFact('l1', 'located_in', 'paris', 'france'),
    makeIRFact('l2', 'located_in', 'lyon', 'auvergne'),
    makeIRFact('l3', 'located_in', 'auvergne', 'france'),
    makeIRFact('l4', 'located_in', 'heidelberg', 'karlsruhe'),
    makeIRFact('l5', 'located_in', 'karlsruhe', 'baden'),
    makeIRFact('l6', 'located_in', 'baden', 'germany'),
    makeIRFact('l7', 'in_continent', 'france', 'europe'),
    makeIRFact('l8', 'in_continent', 'germany', 'europe'),
    makeIRFact('g1', 'geo_continent', 'paris', 'europe'),
    makeIRFact('g2', 'geo_continent', 'auvergne', 'europe'),
    makeIRFact('g3', 'geo_continent', 'baden', 'europe'),
    makeIRFact('g4', 'geo_continent', 'lyon', 'europe'),
    makeIRFact('g5', 'geo_continent', 'karlsruhe', 'europe'),
    makeIRFact('g6', 'geo_continent', 'heidelberg', 'europe'),

    // Counterexample trap for inverse: fake_mirror has 2 pairs matching inv:parent, 1 negative!
    makeIRFact('f1', 'fake_mirror', 'ibrahim', 'ismail'),
    makeIRFact('f2', 'fake_mirror', 'hasan', 'ali'),
    makeIRFact('f3', 'fake_mirror', 'ismail', 'zaid', 'NEGATIVE'),
  ];

  const induced = induceRelationalPrimeLawsByGcd({
    facts: [],
    existingHornRules: [],
    irFacts,
    existingIRRules: [],
    minSupport: 2,
    maxNewLaws: 24,
  });

  const accepted = induced.candidates.filter((c) => c.accepted);
  const rejected = induced.candidates.filter((c) => !c.accepted);

  // 1. Verify all 4 Tree motifs were induced cleanly
  assert.ok(
    accepted.some((c) => c.treeMotif === 'INVERSE_MIRROR' && c.consequentRelation === 'child_of'),
    'Expected 1-hop INVERSE_MIRROR for child_of'
  );
  assert.ok(
    accepted.some((c) => c.treeMotif === 'SYMMETRY' && c.consequentRelation === 'borders'),
    'Expected 1-hop SYMMETRY for borders'
  );
  assert.ok(
    accepted.some(
      (c) => c.treeMotif === 'TREE_TRUNK_ASCENT' && c.consequentRelation === 'geo_continent'
    ),
    'Expected variable-depth TREE_TRUNK_ASCENT (located_in⁺ ∘ in_continent) for geo_continent'
  );
  assert.ok(
    accepted.some(
      (c) => c.treeMotif === 'LATENT_3HOP_GEODESIC' && c.consequentRelation === 'uncle_aunt'
    ),
    'Expected 3-hop bidirectional LATENT_3HOP_GEODESIC for uncle_aunt'
  );

  // 2. Verify counterexample trap was halted
  assert.ok(
    rejected.some(
      (c) =>
        c.consequentRelation === 'fake_mirror' &&
        (c.rejectionReason ?? '').includes('COUNTEREXAMPLE_HALT')
    ),
    'Expected fake_mirror to be halted by COUNTEREXAMPLE_HALT'
  );

  // 3. Execute induced First-Order IR rules on an unseen test graph!
  const execRules = extractExecutableTreeRulesFromIR(induced.inducedIRChains);
  const closure = computeRelational2HopClosure({
    baseTriples: [
      posTriple('parent', 'nasir', 'malik'),
      posTriple('parent', 'karim', 'malik'),
      posTriple('parent', 'bilal', 'nasir'),
      posTriple('borders', 'morocco', 'algeria'),
      // Depth-3 unseen geo chain: cambridge -> cambs -> england -> uk -> europe_t
      posTriple('located_in', 'cambridge', 'cambs'),
      posTriple('located_in', 'cambs', 'england'),
      posTriple('located_in', 'england', 'uk'),
      posTriple('in_continent', 'uk', 'europe_t'),
      // Negative check: own parent must NEVER be derived as uncle_aunt!
      {
        relation: 'uncle_aunt',
        relationDisplay: 'uncle_aunt',
        arabicRoot: null,
        subject: 'bilal',
        object: 'nasir',
        polarity: 'NEGATIVE',
      },
    ],
    chainRules: execRules,
    maxIterations: 7,
  });

  assert.equal(
    closure.contradictionCount,
    0,
    'LCA-Preserving Right-Factorization must NEVER leak uncle_aunt(bilal, nasir)!'
  );
  assert.ok(
    closure.allPositiveKeys.has('child_of\u001fmalik\u001fnasir'),
    'Expected 1-hop inverse deduction child_of(malik, nasir)'
  );
  assert.ok(
    closure.allPositiveKeys.has('borders\u001falgeria\u001fmorocco'),
    'Expected symmetry deduction borders(algeria, morocco)'
  );
  assert.ok(
    closure.allPositiveKeys.has('uncle_aunt\u001fbilal\u001fkarim'),
    'Expected LCA-preserving 3-hop deduction uncle_aunt(bilal, karim)'
  );
  assert.ok(
    !closure.allPositiveKeys.has('uncle_aunt\u001fbilal\u001fnasir'),
    'Must NOT derive own parent nasir as uncle_aunt of bilal'
  );
  assert.ok(
    closure.allPositiveKeys.has('geo_continent\u001fcambridge\u001feurope_t'),
    'Expected depth-3 variable-depth trunk deduction geo_continent(cambridge, europe_t)'
  );
});

// ============================================================================
// TP-2: Multi-Suite Filtered MRR / Hits@1 / Hits@3 / F1 Benchmark
// ============================================================================
test('TP-2: Balanced Prime Tree Multi-Suite Benchmark dominates forward baseline on Filtered MRR, Hits@1 & F1 with 0 contradictions', async () => {
  const report = await runTreePrimeMultiSuiteBenchmark();

  assert.equal(report.suites.length, 3);
  assert.equal(report.formalCertificate.kind, 'CRITICAL_BALANCE_PROOF');
  assert.ok(report.formalCertificate.digest.length >= 32);

  for (const suite of report.suites) {
    assert.ok(
      suite.governed.ranking.mrr > suite.baseline.ranking.mrr,
      `[${suite.suiteId}] Expected Governed MRR (${suite.governed.ranking.mrr}) > Baseline MRR (${suite.baseline.ranking.mrr})`
    );
    assert.ok(
      suite.governed.ranking.hitsAt1 > suite.baseline.ranking.hitsAt1,
      `[${suite.suiteId}] Expected Governed Hits@1 (${suite.governed.ranking.hitsAt1}) > Baseline Hits@1 (${suite.baseline.ranking.hitsAt1})`
    );
    assert.ok(
      suite.governed.ranking.f1 > suite.baseline.ranking.f1,
      `[${suite.suiteId}] Expected Governed F1 (${suite.governed.ranking.f1}) > Baseline F1 (${suite.baseline.ranking.f1})`
    );
    assert.equal(
      suite.governed.ranking.closureContradictions,
      0,
      `[${suite.suiteId}] Expected 0 closure contradictions for Al-Mīzān Balanced Prime Tree`
    );
    assert.equal(
      suite.governed.ranking.falsePositives,
      0,
      `[${suite.suiteId}] Expected 0 false positives for Al-Mīzān Balanced Prime Tree`
    );
  }

  // Macro thresholds
  assert.ok(
    report.macroGoverned.mrr >= 0.95,
    `Expected Macro Filtered MRR >= 0.95, got ${report.macroGoverned.mrr}`
  );
  assert.ok(
    report.macroGoverned.hitsAt1 >= 0.95,
    `Expected Macro Hits@1 >= 0.95, got ${report.macroGoverned.hitsAt1}`
  );
  assert.ok(
    report.macroGoverned.f1 >= 0.95,
    `Expected Macro F1 >= 0.95, got ${report.macroGoverned.f1}`
  );
  assert.equal(report.macroGoverned.totalContradictions, 0);
  assert.ok(report.macroGoverned.totalCounterexamplesBlocked >= 3);

  // Verify diverse Tree motifs across the 3 suites
  assert.ok(report.totalMotifCounts.inverseMirror >= 2, 'Expected >= 2 inverse mirror motifs');
  assert.ok(report.totalMotifCounts.symmetry >= 1, 'Expected >= 1 symmetry motif');
  assert.ok(report.totalMotifCounts.lcaFork >= 3, 'Expected >= 3 LCA fork motifs');
  assert.ok(report.totalMotifCounts.treeTrunkAscent >= 2, 'Expected >= 2 variable-depth r⁺ trunk motifs');
  assert.ok(report.totalMotifCounts.latent3Hop >= 2, 'Expected >= 2 3-hop latent motifs');
});

// ============================================================================
// TP-3: Dialogue Integration for `/balance tree` and `/ميزان شجرة`
// ============================================================================
test('TP-3: Dialogue /balance tree and /ميزان شجرة return verified Filtered MRR reports with SHA-256 certificates', async () => {
  const proofCache = new ProofCache();
  const state = createInitialDiscourseState();

  const enTurn = await processDialogueTurn({
    userInput: '/balance tree',
    state,
    corpus: DEFAULT_LEXICON,
    facts: [],
    rules: [],
    proofCache,
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
  });

  assert.equal(enTurn.assistantMessage.status, 'VERIFIED');
  assert.ok(enTurn.assistantMessage.text.includes('Filtered MRR'));
  assert.ok(enTurn.assistantMessage.text.includes('Hits@1'));
  assert.ok(enTurn.assistantMessage.text.includes('Countries S1–S3'));
  assert.ok(enTurn.assistantMessage.text.includes('Kinship Tree'));
  assert.ok(enTurn.assistantMessage.proofCertificate?.kind === 'CRITICAL_BALANCE_PROOF');
  assert.ok((enTurn.assistantMessage.proofHash ?? '').length >= 32);

  const arTurn = await processDialogueTurn({
    userInput: '/ميزان شجرة',
    state: enTurn.nextState,
    corpus: DEFAULT_LEXICON,
    facts: [],
    rules: [],
    proofCache,
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
  });

  assert.equal(arTurn.assistantMessage.status, 'VERIFIED');
  assert.ok(arTurn.assistantMessage.text.includes('معيار الشجرة الموزونة'));
  assert.ok(arTurn.assistantMessage.text.includes('شجرة النسب'));
  assert.ok(arTurn.assistantMessage.proofCertificate?.kind === 'CRITICAL_BALANCE_PROOF');
});
