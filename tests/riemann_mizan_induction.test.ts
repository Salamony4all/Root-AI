import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeKnowledgeRiemannReflectionBalance,
  discoverCriticalLineZeros,
  evaluateEulerPrimeShadow,
  evaluateRiemannMizan,
  hardyZ,
  parseStrictRealNumber,
  vonMangoldt,
} from '../src/engine/riemannMizan';
import {
  evaluateCriticalBalance,
  inducePrimeLawsByGcd,
} from '../src/engine/criticalBalance';
import { DEFAULT_LEXICON } from '../src/engine/lexicon';
import { createInitialDiscourseState, processDialogueTurn } from '../src/engine/dialogue';
import { createEmptySituationState } from '../src/engine/situationEngine';
import { ProofCache } from '../src/engine/proof';
import { isValidProofCertificate } from '../src/engine/proofCertificate';
import type { IRFactNode } from '../src/engine/canonicalIR';
import type { VerifiedFact } from '../src/engine/factStore';

function makeEntityIRFact(
  id: string,
  entityKey: string,
  types: string[],
  preds: Array<{ key: string; arabicRoot?: string | null; polarity?: 'POSITIVE' | 'NEGATIVE' }>
): IRFactNode {
  return {
    kind: 'FACT',
    id,
    provenance: 'USER_TEST',
    anaphora: [],
    rawText: `${entityKey}: ${types.join(', ')} | ${preds.map((p) => p.key).join(', ')}`,
    language: 'en',
    atoms: [
      ...types.map((t) => ({
        kind: 'IS_A' as const,
        polarity: 'POSITIVE' as const,
        subject: { kind: 'CONST' as const, key: entityKey, display: entityKey },
        typeKey: t,
        typeDisplay: t,
      })),
      ...preds.map((p) => ({
        kind: 'PRED' as const,
        polarity: p.polarity ?? ('POSITIVE' as const),
        predKey: p.key,
        predDisplay: p.key,
        arabicRoot: p.arabicRoot ?? null,
        grounded: true,
        args: [{ kind: 'CONST' as const, key: entityKey, display: entityKey }],
      })),
    ],
  };
}

function makeVerifiedFact(
  id: string,
  verbRoot: string,
  verbSurface: string,
  subject: string,
  object: string
): VerifiedFact {
  return {
    id,
    clauseType: 'VERBAL',
    polarity: 'POSITIVE',
    verbRoot,
    verbSurface,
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
    sentence: `${verbSurface} ${subject} ${object}`,
    proofHash: `hash-${id}`,
    committedAt: 1700000000000,
  };
}

test('RM-1 (Exact Riemann Functional Equation & Critical-Line Reflection Balance): ζ(s) = χ(s)ζ(1-s) holds and B_χ peaks uniquely at 1.0 on σ* = 1/2', () => {
  // On critical line σ* = 0.5 at multiple spectral heights
  for (const t of [6, 14.134725, 21.02204]) {
    const audit = evaluateRiemannMizan(0.5, t);
    assert.ok(
      audit.functionalResidual < 1e-6,
      `Expected functional residual < 1e-6 at s=0.5+${t}i, got ${audit.functionalResidual}`
    );
    assert.ok(
      Math.abs(audit.chiAbs - 1) < 1e-5,
      `Expected |χ(0.5+${t}i)| = 1, got ${audit.chiAbs}`
    );
    assert.ok(
      Math.abs(audit.reflectionBalance - 1) < 1e-5,
      `Expected B_χ(0.5, ${t}) = 1.0, got ${audit.reflectionBalance}`
    );
    assert.equal(audit.onCriticalLine, true);
  }

  // Off critical line σ = 0.3 (collapse side) and σ = 0.7 (explosion side)
  const offCollapse = evaluateRiemannMizan(0.3, 14.134725);
  const offExplosion = evaluateRiemannMizan(0.7, 14.134725);
  assert.ok(
    offCollapse.functionalResidual < 1e-6,
    `Expected off-line functional residual < 1e-6 at σ=0.3, got ${offCollapse.functionalResidual}`
  );
  assert.ok(
    offExplosion.functionalResidual < 1e-6,
    `Expected off-line functional residual < 1e-6 at σ=0.7, got ${offExplosion.functionalResidual}`
  );
  assert.equal(offCollapse.onCriticalLine, false);
  assert.equal(offExplosion.onCriticalLine, false);
  assert.ok(
    offCollapse.reflectionBalance < 0.99,
    `Expected B_χ(0.3, t) < 0.99, got ${offCollapse.reflectionBalance}`
  );
  assert.ok(
    offExplosion.reflectionBalance < 0.99,
    `Expected B_χ(0.7, t) < 0.99, got ${offExplosion.reflectionBalance}`
  );
  // Exact duality symmetry: |χ(0.3 + it)| * |χ(0.7 + it)| ≈ 1
  assert.ok(
    Math.abs(offCollapse.chiAbs * offExplosion.chiAbs - 1) < 1e-4,
    `Expected conjugate duality |χ(0.3+it)|·|χ(0.7+it)| ≈ 1, got ${offCollapse.chiAbs * offExplosion.chiAbs}`
  );

  // Knowledge base live Riemann reflection balance helper
  const kbBalanced = computeKnowledgeRiemannReflectionBalance(0.5, 40, 60);
  const kbSkewed = computeKnowledgeRiemannReflectionBalance(0.8, 40, 60);
  assert.ok(Math.abs(kbBalanced.reflectionBalance - 1) < 1e-5);
  assert.ok(kbSkewed.reflectionBalance < kbBalanced.reflectionBalance);

  // Strict real parser (ASCII & Arabic-Indic digits, zero regex)
  assert.equal(parseStrictRealNumber('0.5'), 0.5);
  assert.equal(parseStrictRealNumber('١٤.١٣٤٧'), 14.1347);
  assert.equal(parseStrictRealNumber('14.1.2'), null);
  assert.equal(parseStrictRealNumber('abc'), null);
});

test('RM-2 (Algorithmic Nontrivial Zero Discovery): Hardy Z(t) sign-change bisection discovers γ_1, γ_2, γ_3 with zero hardcoded constants', () => {
  const zeros = discoverCriticalLineZeros(10, 32, 0.25, 6);
  assert.ok(zeros.length >= 3, `Expected at least 3 zeros in [10, 32], found ${zeros.length}: ${zeros}`);

  const expected = [14.134725, 21.02204, 25.010858];
  for (let i = 0; i < expected.length; i++) {
    assert.ok(
      Math.abs(zeros[i] - expected[i]) < 1e-3,
      `Expected zero #${i + 1} near ${expected[i]}, got ${zeros[i]}`
    );
    const audit = evaluateRiemannMizan(0.5, zeros[i]);
    assert.ok(
      audit.zetaAbs < 1e-3,
      `Expected |ζ(0.5 + ${zeros[i]}i)| < 1e-3, got ${audit.zetaAbs}`
    );
    assert.ok(
      Math.abs(hardyZ(zeros[i])) < 1e-3,
      `Expected |Z(${zeros[i]})| < 1e-3, got ${hardyZ(zeros[i])}`
    );
  }
});

test('RM-3 (Euler Prime-Product = Composite-Shadow Duality & Von Mangoldt Λ(n)): exact prime-power weights and Basel ζ(2) convergence', () => {
  const report = evaluateEulerPrimeShadow(2, 25, 100);
  const basel = (Math.PI * Math.PI) / 6; // ≈ 1.644934
  assert.ok(Math.abs(report.exactZeta - basel) < 1e-4, `Expected exact ζ(2) ≈ ${basel}, got ${report.exactZeta}`);
  assert.ok(
    Math.abs(report.eulerPrimeProduct - basel) < 0.01,
    `Expected Euler prime product near ζ(2), got ${report.eulerPrimeProduct}`
  );
  assert.ok(
    Math.abs(report.dirichletShadowSum - basel) < 0.02,
    `Expected composite shadow sum near ζ(2), got ${report.dirichletShadowSum}`
  );
  assert.ok(report.chebyshevPsi > 80 && report.chebyshevPsi < 115);

  // Exact von Mangoldt Λ(n) checks
  assert.ok(Math.abs(vonMangoldt(2) - Math.log(2)) < 1e-12);
  assert.ok(Math.abs(vonMangoldt(8) - Math.log(2)) < 1e-12); // 8 = 2^3
  assert.ok(Math.abs(vonMangoldt(9) - Math.log(3)) < 1e-12); // 9 = 3^2
  assert.equal(vonMangoldt(1), 0);
  assert.equal(vonMangoldt(6), 0); // 2 * 3 (composite with 2 distinct primes)
  assert.equal(vonMangoldt(12), 0);
});

test('RM-4 (GCD Prime Law Induction Governed by Riemann Balance): factors shared prime laws, filters entity noise, rejects counterexamples, idempotent & TCB-certified', async () => {
  const baseSit = createEmptySituationState();
  // Three metallic entities sharing (metal, solid) -> conducts, each with distinct noise attributes
  const sitWithPatterns = {
    ...baseSit,
    irFacts: [
      makeEntityIRFact('F-CU', 'copper', ['metal', 'solid', 'reddish'], [
        { key: 'conducts' },
        { key: 'malleable' },
      ]),
      makeEntityIRFact('F-FE', 'iron', ['metal', 'solid', 'magnetic'], [
        { key: 'conducts' },
        { key: 'oxidizes' },
      ]),
      makeEntityIRFact('F-AU', 'gold', ['metal', 'solid', 'precious'], [
        { key: 'conducts' },
        { key: 'inert' },
      ]),
    ],
  };

  // Track A: IR Fact GCD induction
  const outcome = await inducePrimeLawsByGcd({
    corpus: DEFAULT_LEXICON,
    facts: [],
    rules: [],
    situationState: sitWithPatterns,
    minSupport: 3,
    maxNewLaws: 4,
  });

  assert.ok(await isValidProofCertificate(outcome.certificate));
  assert.equal(outcome.certificate.kind, 'CRITICAL_BALANCE_PROOF');
  assert.ok(
    outcome.inducedIRRules.length >= 1,
    `Expected at least 1 induced IR prime law, got ${outcome.inducedIRRules.length}`
  );

  // Verify conducts rule was factored from the exact shared GCD (metal ∧ solid) with zero noise predicates
  const conductsCandidate = outcome.candidates.find(
    (c) => c.accepted && c.consequentSymbol === 'pred:conducts'
  );
  assert.ok(conductsCandidate, 'Expected accepted GCD prime law for pred:conducts');
  assert.ok(conductsCandidate.sharedPremiseSymbols.includes('is_a:metal'));
  assert.ok(conductsCandidate.sharedPremiseSymbols.includes('is_a:solid'));
  assert.ok(!conductsCandidate.sharedPremiseSymbols.includes('is_a:reddish'));
  assert.ok(!conductsCandidate.sharedPremiseSymbols.includes('is_a:magnetic'));
  assert.ok(!conductsCandidate.sharedPremiseSymbols.includes('is_a:precious'));

  // Idempotency: re-running on nextSituationState should not re-add the same law
  const rerun = await inducePrimeLawsByGcd({
    corpus: DEFAULT_LEXICON,
    facts: [],
    rules: [...outcome.nextRules],
    situationState: outcome.nextSituationState,
    minSupport: 3,
    maxNewLaws: 4,
  });
  assert.equal(rerun.inducedIRRules.length, 0, 'Expected idempotent 0 new IR rules on second pass');

  // Counterexample rejection: add a metal+solid entity with NEGATIVE conducts
  const sitWithCounterexample = {
    ...sitWithPatterns,
    irFacts: [
      ...sitWithPatterns.irFacts,
      makeEntityIRFact('F-INS', 'ceramic_alloy', ['metal', 'solid'], [
        { key: 'conducts', polarity: 'NEGATIVE' },
      ]),
    ],
  };
  const rejectedOutcome = await inducePrimeLawsByGcd({
    corpus: DEFAULT_LEXICON,
    facts: [],
    rules: [],
    situationState: sitWithCounterexample,
    minSupport: 3,
    maxNewLaws: 4,
  });
  const conductsAfterCounter = rejectedOutcome.candidates.find(
    (c) => c.consequentSymbol === 'pred:conducts'
  );
  assert.ok(
    !conductsAfterCounter || !conductsAfterCounter.accepted,
    'Counterexample must prevent induction of pred:conducts'
  );

  // Track B: Horn VerifiedFact Arabic-root GCD induction (same subject-object pairs share verb roots)
  const hornFacts: VerifiedFact[] = [
    makeVerifiedFact('VF-1', 'ك-ت-ب', 'كتب', 'زيد', 'الكتاب'),
    makeVerifiedFact('VF-2', 'ق-ر-أ', 'قرأ', 'زيد', 'الكتاب'),
    makeVerifiedFact('VF-3', 'ك-ت-ب', 'كتب', 'هند', 'الدرس'),
    makeVerifiedFact('VF-4', 'ق-ر-أ', 'قرأ', 'هند', 'الدرس'),
    makeVerifiedFact('VF-5', 'ك-ت-ب', 'كتب', 'عمر', 'المقال'),
    makeVerifiedFact('VF-6', 'ق-ر-أ', 'قرأ', 'عمر', 'المقال'),
    makeVerifiedFact('VF-7', 'ل-ع-ب', 'لعب', 'عمر', 'المقال'), // noise on one pair only
  ];
  const hornOutcome = await inducePrimeLawsByGcd({
    corpus: DEFAULT_LEXICON,
    facts: hornFacts,
    rules: [],
    situationState: createEmptySituationState(),
    minSupport: 3,
    maxNewLaws: 2,
  });
  assert.ok(
    hornOutcome.inducedHornRules.length >= 1,
    `Expected at least 1 induced Arabic-root Horn rule, got ${hornOutcome.inducedHornRules.length}`
  );
  const inducedRoots = hornOutcome.inducedHornRules.map((r) => `${r.premiseRoot}=>${r.consequentRoot}`);
  assert.ok(
    inducedRoots.includes('ك-ت-ب=>ق-ر-أ') || inducedRoots.includes('ق-ر-أ=>ك-ت-ب'),
    `Expected induced Arabic-root law between ك-ت-ب and ق-ر-أ, got ${inducedRoots.join(', ')}`
  );
  // Ensure live critical balance report includes riemannReflection
  const bal = evaluateCriticalBalance({
    corpus: DEFAULT_LEXICON,
    facts: hornFacts,
    rules: [...hornOutcome.nextRules],
    situationState: createEmptySituationState(),
  });
  assert.ok(bal.riemannReflection.reflectionBalance > 0 && bal.riemannReflection.reflectionBalance <= 1);
});

test('RM-5 (Dialogue Integration): /balance zeta, /ميزان ريمان, and /balance induce seal verified CRITICAL_BALANCE_PROOF certificates', async () => {
  const state = createInitialDiscourseState();
  const proofCache = new ProofCache();
  const onCommitVerifiedRun = () => ({ updatedFacts: [] });

  const enZeta = await processDialogueTurn({
    userInput: '/balance zeta 14.1347',
    corpus: DEFAULT_LEXICON,
    facts: [],
    rules: [],
    state,
    proofCache,
    onCommitVerifiedRun,
  });
  assert.equal(enZeta.assistantMessage.status, 'VERIFIED');
  assert.ok(enZeta.assistantMessage.proofCertificate);
  assert.equal(enZeta.assistantMessage.proofCertificate.kind, 'CRITICAL_BALANCE_PROOF');
  assert.ok(await isValidProofCertificate(enZeta.assistantMessage.proofCertificate));
  assert.ok(enZeta.assistantMessage.text.includes('B_χ'));
  assert.ok(enZeta.assistantMessage.text.includes('14.1347'));

  const arZeta = await processDialogueTurn({
    userInput: '/ميزان ريمان 14.1347',
    corpus: DEFAULT_LEXICON,
    facts: [],
    rules: [],
    state,
    proofCache,
    onCommitVerifiedRun,
  });
  assert.equal(arZeta.assistantMessage.status, 'VERIFIED');
  assert.ok(arZeta.assistantMessage.proofCertificate);
  assert.equal(arZeta.assistantMessage.proofCertificate.kind, 'CRITICAL_BALANCE_PROOF');
  assert.ok(arZeta.assistantMessage.text.includes('ريمان'));
  assert.ok(arZeta.assistantMessage.text.includes('14.1347'));

  let updatedRulesCount = 0;
  const induceRes = await processDialogueTurn({
    userInput: '/balance induce',
    corpus: DEFAULT_LEXICON,
    facts: [
      makeVerifiedFact('VF-D1', 'ع-ل-م', 'علم', 'أحمد', 'الدرس'),
      makeVerifiedFact('VF-D2', 'ف-ه-م', 'فهم', 'أحمد', 'الدرس'),
      makeVerifiedFact('VF-D3', 'ع-ل-م', 'علم', 'سارة', 'الكتاب'),
      makeVerifiedFact('VF-D4', 'ف-ه-م', 'فهم', 'سارة', 'الكتاب'),
    ],
    rules: [],
    state,
    proofCache,
    onCommitVerifiedRun,
    onRulesUpdated: (next) => {
      updatedRulesCount = next.length;
    },
  });
  assert.equal(induceRes.assistantMessage.status, 'VERIFIED');
  assert.ok(induceRes.assistantMessage.proofCertificate);
  assert.equal(induceRes.assistantMessage.proofCertificate.kind, 'CRITICAL_BALANCE_PROOF');
  assert.ok(await isValidProofCertificate(induceRes.assistantMessage.proofCertificate));
  assert.ok(
    updatedRulesCount >= 1,
    `Expected /balance induce to commit newly induced Horn rules via onRulesUpdated, got ${updatedRulesCount}`
  );
  assert.ok(induceRes.assistantMessage.text.includes('Accepted Prime Laws:'));
});
