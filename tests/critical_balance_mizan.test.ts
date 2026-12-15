import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzePrimeShadow,
  classifyCriticalRegime,
  deriveCriticalExpansionPolicy,
  evaluateCriticalBalance,
  formatPrimeFactorization,
  parseStrictPositiveBigInt,
  scoreCandidateOnCriticalLine,
  stabilizeTowardsCriticalLine,
} from '../src/engine/criticalBalance';
import {
  analyzeKnowledgePrimeBasis,
  bigIntDivides,
  bigIntGcd,
  nthPrime,
  PrimeBasisSpace,
} from '../src/engine/primeBasisAlgebra';
import { abduceSituationQuery } from '../src/engine/abduction';
import { EgglogKernel } from '../src/engine/egraphDatalog';
import { runSelfDevelopmentLoop } from '../src/engine/selfDevelopLoop';
import { DEFAULT_ROOT_GRAPH_CONFIG, RootGraphNeuralTransformer } from '../src/engine/rootGraphTransformer';
import { createInitialSeedKnowledgeStore } from '../src/engine/seedGenerator';
import { DEFAULT_LEXICON } from '../src/engine/lexicon';
import { createInitialDiscourseState, processDialogueTurn } from '../src/engine/dialogue';
import { applySituationStatement, createEmptySituationState, querySituationState } from '../src/engine/situationEngine';
import { ProofCache } from '../src/engine/proof';
import { isValidProofCertificate } from '../src/engine/proofCertificate';
import type { HornRule } from '../src/engine/generalReasoner';
import type { IRAttrFactNode, IRRuleNode } from '../src/engine/canonicalIR';
import type { LexicalResearchProvider } from '../src/engine/selfResearch';

function makeHornRule(id: string): HornRule {
  return {
    id,
    name: `Rule ${id}`,
    kind: 'implication',
    enabled: true,
    premiseRoot: 'ك-ت-ب',
    consequentRoot: 'د-ر-س',
    description: 'Writing entails studying',
    formalNotation: 'ك-ت-ب(X) ⇒ د-ر-س(X)',
  };
}

test('CB-0 (Pure Critical-Line Math & Symmetry Invariants): σ* = 0.5 uniquely maximizes 4σ(1-σ), collapse/explosion regimes classify & damp monotonically', () => {
  const sit = createEmptySituationState();
  const balancedSit = {
    ...sit,
    learnedEquivalences: [
      {
        en: 'gold',
        ar: 'ذهب',
        qid: 'Q897',
        sourceHost: 'www.wikidata.org',
        sourceUrl: 'https://www.wikidata.org/wiki/Q897',
        sourceSha256: 'abc',
        learnedAt: '2026-01-01T00:00:00Z',
      },
    ],
    irAttrFacts: [
      {
        kind: 'ATTR_FACT',
        id: 'F-GOLD-DENS',
        entity: { kind: 'CONST', key: 'gold', display: 'gold' },
        attr: 'density',
        value: 19.32,
        unit: 'g/cm³',
        rawText: 'density(gold) = 19.32 g/cm³',
        language: 'en',
      } as IRAttrFactNode,
      {
        kind: 'ATTR_FACT',
        id: 'F-TUNG-DENS',
        entity: { kind: 'CONST', key: 'tungsten', display: 'tungsten' },
        attr: 'density',
        value: 19.3,
        unit: 'g/cm³',
        rawText: 'density(tungsten) = 19.3 g/cm³',
        language: 'en',
      } as IRAttrFactNode,
    ],
  };

  const balanced = evaluateCriticalBalance({
    corpus: DEFAULT_LEXICON,
    facts: [],
    rules: [makeHornRule('R-BASE')],
    situationState: balancedSit,
  });
  assert.equal(balanced.sigma, 0.5);
  assert.equal(balanced.defect, 0);
  assert.equal(balanced.symmetryFactor, 1);
  assert.equal(balanced.regime, 'CRITICAL_BALANCE');
  assert.ok(balanced.balanceScore > 0.3, `Expected strong balanceScore > 0.3, got ${balanced.balanceScore}`);
  assert.equal(balanced.policy.action, 'MAINTAIN_CRITICAL_LINE');

  // Collapse regime: many unresolved gaps & failed lookups with zero shadow
  const collapsed = evaluateCriticalBalance({
    corpus: DEFAULT_LEXICON,
    facts: [],
    rules: [],
    openGapCount: 5,
    failedGapCount: 3,
  });
  assert.equal(collapsed.regime, 'COLLAPSE');
  assert.ok(collapsed.sigma < 0.38, `Expected σ < 0.38, got ${collapsed.sigma}`);
  assert.equal(collapsed.policy.action, 'EXPAND_GROUNDING');
  assert.equal(collapsed.policy.maxAutoResearchHops, 2);
  assert.equal(collapsed.policy.maxAutoResearchTargetsPerHop, 3);

  // Explosion regime: redundant duplicate rules push expansion pressure above critical line
  const duplicateRules: HornRule[] = ['R-1', 'R-2', 'R-3', 'R-4', 'R-5'].map(makeHornRule);
  const exploding = evaluateCriticalBalance({
    corpus: DEFAULT_LEXICON,
    facts: [],
    rules: duplicateRules,
    situationState: balancedSit,
  });
  assert.equal(exploding.regime, 'EXPLOSION');
  assert.ok(exploding.sigma > 0.62, `Expected σ > 0.62, got ${exploding.sigma}`);
  assert.equal(exploding.diagnostics.duplicateRuleCount, 4);
  assert.equal(exploding.policy.action, 'COMPRESS_AND_PRUNE');
  assert.equal(exploding.policy.maxAutoResearchHops, 1);
  assert.equal(exploding.policy.maxAutoResearchTargetsPerHop, 1);

  assert.equal(classifyCriticalRegime(0.25), 'COLLAPSE');
  assert.equal(classifyCriticalRegime(0.5), 'CRITICAL_BALANCE');
  assert.equal(classifyCriticalRegime(0.8), 'EXPLOSION');
  assert.equal(deriveCriticalExpansionPolicy(0.78, 1, 2).allowSpeculativeExpansion, false);
});

test('CB-1 (Exact BigInt Prime-Shadow Algebra): factorizes primes, radical, divisor shadow lattice, and supports Arabic-Indic numerals', () => {
  assert.equal(parseStrictPositiveBigInt('360'), 360n);
  assert.equal(parseStrictPositiveBigInt('٣٦٠'), 360n);
  assert.equal(parseStrictPositiveBigInt('1'), null);
  assert.equal(parseStrictPositiveBigInt('abc'), null);

  const p360 = analyzePrimeShadow(360n);
  assert.ok(p360);
  assert.equal(formatPrimeFactorization(p360.factors), '2^3 × 3^2 × 5');
  assert.equal(p360.radical, '30');
  assert.equal(p360.distinctPrimeCount, 3);
  assert.equal(p360.totalPrimeMultiplicity, 6);
  assert.equal(p360.divisorShadowCount, '24');
  assert.equal(p360.divisorShadowSum, '1170');
  assert.equal(p360.shadowPerPrime, 8);
  assert.ok(p360.arabicAlgebraExpr.includes('أ-و-ل'));
  assert.ok(p360.arabicAlgebraExpr.includes('ظ-ل-ل'));
  assert.ok(p360.arabicAlgebraExpr.includes('و-ز-ن'));

  assert.equal(p360.regime, 'CRITICAL_BALANCE');

  const p97 = analyzePrimeShadow(97n);
  assert.ok(p97);
  assert.equal(formatPrimeFactorization(p97.factors), '97');
  assert.equal(p97.divisorShadowCount, '2');
  assert.equal(p97.radical, '97');
  assert.equal(p97.regime, 'COLLAPSE');

  const p256 = analyzePrimeShadow(256n);
  assert.ok(p256);
  assert.equal(formatPrimeFactorization(p256.factors), '2^8');
  assert.equal(p256.regime, 'EXPLOSION');
  assert.ok(p97.arithmeticSigma < p360.arithmeticSigma && p360.arithmeticSigma < p256.arithmeticSigma);
});

test('CB-2 (Homeostatic Rebalancing): prunes exact prime-equivalent duplicates with invariant shadow and mints TCB ProofCertificate', async () => {
  const dupIRRule1: IRRuleNode = {
    kind: 'RULE',
    id: 'IRR-1',
    modality: 'STRICT',
    forallVars: ['X'],
    rawText: 'Every metal conducts electricity',
    language: 'en',
    premises: [
      {
        kind: 'IS_A',
        polarity: 'POSITIVE',
        subject: { kind: 'VAR', name: 'X' },
        typeKey: 'metal',
        typeDisplay: 'metal',
      },
    ],
    conclusion: {
      kind: 'PRED',
      polarity: 'POSITIVE',
      predKey: 'conducts',
      predDisplay: 'conducts',
      args: [{ kind: 'VAR', name: 'X' }],
      arabicRoot: 'و-ص-ل',
      grounded: true,
    },
  };
  const dupIRRule2: IRRuleNode = { ...dupIRRule1, id: 'IRR-2' };
  const dupIRRule3: IRRuleNode = { ...dupIRRule1, id: 'IRR-3' };
  const dupIRRule4: IRRuleNode = { ...dupIRRule1, id: 'IRR-4' };

  const sit = {
    ...createEmptySituationState(),
    irAttrFacts: [
      {
        kind: 'ATTR_FACT',
        id: 'F-IRON-MP',
        entity: { kind: 'CONST', key: 'iron', display: 'iron' },
        attr: 'melting_point',
        value: 1538,
        unit: '°C',
        rawText: 'melting_point(iron) = 1538 °C',
        language: 'en',
      } as IRAttrFactNode,
      {
        kind: 'ATTR_FACT',
        id: 'F-IRON-BP',
        entity: { kind: 'CONST', key: 'iron', display: 'iron' },
        attr: 'boiling_point',
        value: 2861,
        unit: '°C',
        rawText: 'boiling_point(iron) = 2861 °C',
        language: 'en',
      } as IRAttrFactNode,
    ],
    irRules: [dupIRRule1, dupIRRule2, dupIRRule3, dupIRRule4],
  };

  const outcome = await stabilizeTowardsCriticalLine({
    corpus: DEFAULT_LEXICON,
    facts: [],
    rules: [],
    situationState: sit,
  });

  assert.equal(outcome.prunedIRRuleIds.length, 3);
  assert.equal(outcome.nextSituationState?.irRules?.length, 1);
  assert.equal(outcome.before.shadow.totalShadowMass, outcome.after.shadow.totalShadowMass);
  assert.ok(outcome.after.defect < outcome.before.defect, 'Rebalancing strictly reduces critical-line defect Δ');
  assert.equal(outcome.after.regime, 'CRITICAL_BALANCE');
  assert.ok(isValidProofCertificate(outcome.certificate));
  assert.equal(outcome.certificate.kind, 'CRITICAL_BALANCE_PROOF');
});

test('CB-3 (Dialogue Integration & Adaptive Explosion Damping): /balance, /balance 360, /ميزان, /balance stabilize, and auto-research damping under explosion', async () => {
  const state = createInitialDiscourseState();
  const proofCache = new ProofCache();
  const onCommitVerifiedRun = () => ({ updatedFacts: [] });

  const enRes = await processDialogueTurn({
    userInput: '/balance',
    corpus: DEFAULT_LEXICON,
    facts: [],
    rules: [],
    state,
    proofCache,
    onCommitVerifiedRun,
  });
  assert.equal(enRes.assistantMessage.status, 'VERIFIED');
  assert.ok(enRes.assistantMessage.proofCertificate);
  assert.equal(enRes.assistantMessage.proofCertificate.kind, 'CRITICAL_BALANCE_PROOF');
  assert.ok(enRes.assistantMessage.text.includes('Al-Mīzān Critical-Line Equilibrium'));

  const primeRes = await processDialogueTurn({
    userInput: '/balance 360',
    corpus: DEFAULT_LEXICON,
    facts: [],
    rules: [],
    state,
    proofCache,
    onCommitVerifiedRun,
  });
  assert.equal(primeRes.assistantMessage.status, 'VERIFIED');
  assert.ok(primeRes.assistantMessage.text.includes('2^3 × 3^2 × 5'));
  assert.ok(primeRes.assistantMessage.text.includes('24 divisors'));

  const arRes = await processDialogueTurn({
    userInput: '/ميزان',
    corpus: DEFAULT_LEXICON,
    facts: [],
    rules: [],
    state,
    proofCache,
    onCommitVerifiedRun,
  });
  assert.equal(arRes.assistantMessage.status, 'VERIFIED');
  assert.ok(arRes.assistantMessage.text.includes('ميزان الاتزان الحرج'));

  // Test adaptive auto-research damping when session is pushed into EXPLOSION regime by duplicate rules
  const explodingRules: HornRule[] = ['DUP-0', 'DUP-1', 'DUP-2', 'DUP-3', 'DUP-4', 'DUP-5'].map(
    makeHornRule
  );

  let providerCalls = 0;
  const mockProvider: LexicalResearchProvider = async ({ term }) => {
    providerCalls++;
    return {
      ok: true,
      term,
      lang: 'en',
      fetchedAt: new Date().toISOString(),
      sourceSha256: 'abc123',
      sources: [{ host: 'www.wikidata.org', url: 'https://www.wikidata.org/wiki/Q897' }],
      lexicalCandidates: [],
      equivalences: [],
      taxonomy: [],
      numericAttrs: [
        {
          entity: term.toLowerCase(),
          attr: 'density',
          value: term.toLowerCase() === 'gold' ? 19.32 : 19.3,
          unit: 'g/cm³',
          qid: term.toLowerCase() === 'gold' ? 'Q897' : 'Q743',
          propertyId: 'P2054',
          sourceUrl: 'https://www.wikidata.org/wiki/Q897',
        },
      ],
    };
  };

  // Query needs 2 entities (gold & tungsten), but EXPLOSION damping restricts to maxHops=1, maxTargetsPerHop=1!
  const dampedOut = await processDialogueTurn({
    userInput: 'Which is denser, gold or tungsten?',
    corpus: DEFAULT_LEXICON,
    facts: [],
    rules: explodingRules,
    state,
    proofCache,
    onCommitVerifiedRun,
    autoResearchGaps: true,
    lexicalResearchProvider: mockProvider,
  });
  assert.equal(providerCalls, 1, 'Explosion damping must cap auto-research to 1 hop / 1 target');
  assert.ok(
    (dampedOut.assistantMessage.details ?? []).some((d) => d.includes('AL_MIZAN_DAMPING')),
    'Damping action must be audited in message details'
  );

  // Now run /balance stabilize and verify rules are pruned via onRulesUpdated
  let updatedRules: HornRule[] = explodingRules;
  const stabOut = await processDialogueTurn({
    userInput: '/balance stabilize',
    corpus: DEFAULT_LEXICON,
    facts: [],
    rules: explodingRules,
    state: dampedOut.nextState,
    proofCache,
    onCommitVerifiedRun,
    onRulesUpdated: (r) => {
      updatedRules = r;
    },
  });
  assert.equal(stabOut.assistantMessage.status, 'VERIFIED');
  assert.equal(updatedRules.length, 1, 'Stabilize must prune the 5 exact duplicate Horn rules down to 1 prime rule');
});

test('PB-1 (Unified Arabic-Root Prime-Basis Algebra): algorithmic primes, exact BigInt GCD overlap, and divisibility subsumption', () => {
  // Algorithmic prime generation (zero hardcoded tables)
  assert.equal(nthPrime(0), 2n);
  assert.equal(nthPrime(1), 3n);
  assert.equal(nthPrime(2), 5n);
  assert.equal(nthPrime(9), 29n);

  const space = new PrimeBasisSpace(['ك-ت-ب', 'ع-ل-م', 'د-ر-س', 'ط-ل-ب']);
  const sigA = space.encodeSymbols(['ك-ت-ب', 'ع-ل-م']);
  const sigB = space.encodeSymbols(['ك-ت-ب', 'ع-ل-م', 'د-ر-س']);
  const sigC = space.encodeSymbols(['د-ر-س', 'ط-ل-ب']);

  // Divisibility: A's prime basis strictly divides B's prime basis
  assert.equal(space.subsumes(sigA, sigB), true);
  assert.equal(space.subsumes(sigB, sigA), false);
  assert.equal(bigIntDivides(sigA.radical, sigB.radical), true);

  // Exact BigInt GCD yields shared irreducible Arabic roots
  const overlapBC = space.sharedKernel(sigB, sigC);
  assert.deepEqual(overlapBC.sharedSymbols, ['د-ر-س']);
  assert.equal(bigIntGcd(sigB.radical, sigC.radical), space.getPrime('د-ر-س'));
});

test('PB-2 (Algebraic IR Rule Subsumption & Shadow-Invariant Pruning): leaner premise radical divides heavier rule with identical consequent', async () => {
  const leanerRule: IRRuleNode = {
    kind: 'RULE',
    id: 'R-LEAN',
    forallVars: ['x'],
    premises: [
      {
        kind: 'IS_A',
        subject: { kind: 'VAR', name: 'x' },
        typeKey: 'metal',
        typeDisplay: 'metal',
        polarity: 'POSITIVE',
      },
    ],
    conclusion: {
      kind: 'PRED',
      predKey: 'conducts',
      predDisplay: 'conducts',
      args: [{ kind: 'VAR', name: 'x' }],
      polarity: 'POSITIVE',
      arabicRoot: 'و-ص-ل',
      grounded: true,
    },
    modality: 'STRICT',
    rawText: 'Every metal conducts.',
    language: 'en',
  };

  // Strictly subsumed rule: requires BOTH metal AND heavy to derive the exact same conclusion
  const heavierSubsumedRule: IRRuleNode = {
    kind: 'RULE',
    id: 'R-HEAVY',
    forallVars: ['x'],
    premises: [
      {
        kind: 'IS_A',
        subject: { kind: 'VAR', name: 'x' },
        typeKey: 'metal',
        typeDisplay: 'metal',
        polarity: 'POSITIVE',
      },
      {
        kind: 'IS_A',
        subject: { kind: 'VAR', name: 'x' },
        typeKey: 'heavy',
        typeDisplay: 'heavy',
        polarity: 'POSITIVE',
      },
    ],
    conclusion: {
      kind: 'PRED',
      predKey: 'conducts',
      predDisplay: 'conducts',
      args: [{ kind: 'VAR', name: 'x' }],
      polarity: 'POSITIVE',
      arabicRoot: 'و-ص-ل',
      grounded: true,
    },
    modality: 'STRICT',
    rawText: 'Every heavy metal conducts.',
    language: 'en',
  };

  const basis = analyzeKnowledgePrimeBasis({
    facts: [],
    rules: [],
    irRules: [leanerRule, heavierSubsumedRule],
  });
  assert.equal(basis.summary.subsumedRuleCount, 1);
  assert.equal(basis.summary.subsumptions[0].strongerRuleId, 'R-LEAN');
  assert.equal(basis.summary.subsumptions[0].subsumedRuleId, 'R-HEAVY');

  const sit = {
    ...createEmptySituationState(),
    irRules: [leanerRule, heavierSubsumedRule],
  };

  const report = evaluateCriticalBalance({
    corpus: DEFAULT_LEXICON,
    facts: [],
    rules: [],
    situationState: sit,
  });
  assert.equal(report.diagnostics.subsumedRuleCount, 1);
  assert.ok(report.primeBasis.radicalBitLength > 0);

  const outcome = await stabilizeTowardsCriticalLine({
    corpus: DEFAULT_LEXICON,
    facts: [],
    rules: [],
    situationState: sit,
  });
  assert.deepEqual(outcome.prunedIRRuleIds, ['R-HEAVY']);
  assert.equal(outcome.nextSituationState?.irRules?.length, 1);
  assert.equal(outcome.nextSituationState?.irRules?.[0].id, 'R-LEAN');
});

test('MG-1 (Al-Mīzān Abduction Governance): scores hypotheses by minimal-prime Occam objective M and preserves bit-identical live state', async () => {
  const leanScore = scoreCandidateOnCriticalLine({
    premiseText: 'قرأ الطالب الدرس',
    resolvedShadowGain: 2,
    contradictionCount: 0,
  });
  const bloatedScore = scoreCandidateOnCriticalLine({
    premiseText: 'قرأ الطالب الدرس وكتب الطالب الدرس وشرح المعلم الدرس وسمع الطالب الدرس',
    resolvedShadowGain: 2,
    contradictionCount: 0,
  });
  assert.ok(
    leanScore.balanceScore > bloatedScore.balanceScore,
    `Lean prime hypothesis (M=${leanScore.balanceScore}) must outscore bloated premise (M=${bloatedScore.balanceScore})`
  );
  assert.ok(leanScore.primeComplexity < bloatedScore.primeComplexity);

  // End-to-end sandboxed situation abduction governed by Al-Mīzān
  let sit = createEmptySituationState();
  const s1 = await applySituationStatement('المعلم حي', sit);
  sit = s1.nextState;
  const baseQ = await querySituationState('هل يعلم الطالب الدرس؟', sit);
  assert.equal(baseQ.status, 'INSUFFICIENT_EVIDENCE');

  const report = await abduceSituationQuery('هل يعلم الطالب الدرس؟', baseQ, sit);
  assert.equal(report.liveStateHashBefore, report.liveStateHashAfter, 'Live state must remain bit-identical');
  assert.equal(report.mizanGovernance?.governedBy, 'AL_MIZAN_CRITICAL_LINE');
  assert.ok(report.abductiveHypotheses.length >= 1);
  for (const h of report.abductiveHypotheses) {
    assert.equal(typeof h.mizanScore, 'number');
    assert.equal(typeof h.mizanSigma, 'number');
    assert.ok((h.primeComplexity ?? 0) >= 1);
    assert.ok(h.arabicAlgebraExpr?.includes('أ-و-ل'));
  }
  if (report.abductiveHypotheses.length >= 2) {
    assert.ok(
      (report.abductiveHypotheses[0].mizanScore ?? 0) >= (report.abductiveHypotheses[1].mizanScore ?? 0),
      'Abductive hypotheses must be sorted monotonically by Al-Mīzān score M'
    );
  }
});

test('MG-2 (Al-Mīzān E-Graph Saturation Governance): tracks live critical balance and halts contradictory/exploding saturation', () => {
  // Normal balanced saturation
  const kBalanced = new EgglogKernel();
  const ice = kBalanced.internConst('ice', 'ice');
  const solid = kBalanced.internConst('solid', 'solid');
  kBalanced.assertFact({
    pred: 'is_a',
    args: [ice, solid],
    rule: 'BASE',
    inputs: ['ice'],
    refs: ['F1'],
  });
  const resBalanced = kBalanced.saturate(
    [
      {
        id: 'R-SOLID-RIGID',
        vars: ['x'],
        premises: [{ kind: 'REL', pred: 'is_a', args: [{ kind: 'VAR', name: 'x' }, { kind: 'CONST', key: 'solid' }] }],
        conclusion: { pred: 'rigid', args: [{ kind: 'VAR', name: 'x' }] },
      },
    ],
    [],
    6
  );
  assert.equal(resBalanced.derivedFacts, 1);
  assert.equal(resBalanced.criticalBalance.haltedByAlMizan, false);
  assert.ok(resBalanced.criticalBalance.sigma > 0 && resBalanced.criticalBalance.sigma < 1);

  // Contradictory exploding saturation: rule derives both POSITIVE and NEGATIVE on the same class
  const kExplode = new EgglogKernel();
  const a = kExplode.internConst('alpha', 'alpha');
  const b = kExplode.internConst('beta', 'beta');
  kExplode.assertFact({
    pred: 'seed',
    args: [a],
    rule: 'BASE',
    inputs: ['alpha'],
    refs: ['F0'],
  });
  const resExplode = kExplode.saturate(
    [
      {
        id: 'R-POS',
        vars: ['x'],
        premises: [{ kind: 'REL', pred: 'seed', args: [{ kind: 'VAR', name: 'x' }] }],
        conclusion: { pred: 'p', args: [{ kind: 'VAR', name: 'x' }], polarity: 'POSITIVE' },
      },
      {
        id: 'R-NEG',
        vars: ['x'],
        premises: [{ kind: 'REL', pred: 'p', args: [{ kind: 'VAR', name: 'x' }], polarity: 'POSITIVE' }],
        conclusion: { pred: 'p', args: [{ kind: 'VAR', name: 'x' }], polarity: 'NEGATIVE' },
      },
      {
        id: 'R-CHAIN',
        vars: ['x'],
        premises: [{ kind: 'REL', pred: 'p', args: [{ kind: 'VAR', name: 'x' }], polarity: 'NEGATIVE' }],
        conclusion: { pred: 'q', args: [{ kind: 'CONST', key: 'beta' }], polarity: 'POSITIVE' },
      },
    ],
    [],
    8
  );
  void b;
  assert.equal(resExplode.criticalBalance.contradictions, 1);
  assert.equal(resExplode.criticalBalance.regime, 'EXPLOSION');
  assert.equal(resExplode.criticalBalance.haltedByAlMizan, true);
});

test('MG-3 (Al-Mīzān Self-Development Governance): switches to COMPRESS_AND_PRUNE under EXPLOSION and reduces σ defect', async () => {
  const model = new RootGraphNeuralTransformer(DEFAULT_ROOT_GRAPH_CONFIG, 1337);
  const seedStore = createInitialSeedKnowledgeStore();
  const explodingRules: HornRule[] = ['SD-0', 'SD-1', 'SD-2', 'SD-3', 'SD-4', 'SD-5'].map(
    makeHornRule
  );

  const res = await runSelfDevelopmentLoop({
    model,
    corpus: DEFAULT_LEXICON,
    facts: [],
    rules: explodingRules,
    seedStore,
    cycles: 2,
  });

  assert.equal(res.trace.cycleHistory[0].mizanAction, 'COMPRESS_AND_PRUNE');
  assert.ok((res.trace.totalRulesPruned ?? 0) >= 5, 'Self-development loop must prune duplicate rules when in EXPLOSION');
  assert.ok(
    (res.trace.mizanDefectDelta ?? 0) < 0,
    `Al-Mīzān defect Δ must strictly decrease (delta=${res.trace.mizanDefectDelta})`
  );
  assert.equal(res.trace.cycleHistory[res.trace.cycleHistory.length - 1].mizanRegime, 'CRITICAL_BALANCE');
});

