import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import type { IRFactNode, IRRuleNode } from '../src/engine/canonicalIR';
import { solveDefeasibleGoal } from '../src/engine/defeasibleSolver';
import { computeUnifiedMdlBalance } from '../src/engine/arabicAlgebraicCore';
import {
  compileArabicRootAlgebraToLambda,
  parseInductiveWitnessRequest,
  synthesizeProgramFromWitnesses,
} from '../src/engine/pureAlgebraicSynthesizer';
import { createMizanEngineState, runMizan } from '../src/engine/mizanCore';
import { isValidProofCertificate } from '../src/engine/proofCertificate';

// ============================================================================
// 1. TOTAL ZERO-LLM STRUCTURAL AUDIT
// ============================================================================

test('Zero-LLM Guarantee: no @google/genai dependency, no autoformalizerService, no /api/autoformalize route', () => {
  const root = process.cwd();
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.equal(pkg.dependencies?.['@google/genai'], undefined, '@google/genai must be completely removed');
  assert.equal(
    fs.existsSync(path.join(root, 'src/server/autoformalizerService.ts')),
    false,
    'src/server/autoformalizerService.ts must be deleted'
  );
  const serverSrc = fs.readFileSync(path.join(root, 'server.ts'), 'utf8');
  assert.equal(serverSrc.includes('/api/autoformalize'), false, '/api/autoformalize route must be removed');
  assert.equal(serverSrc.includes('autoformalizerService'), false, 'autoformalizerService import must be removed');
});

// ============================================================================
// 2. PILLAR 1: ARABIC MORPHO-ALGEBRAIC E-GRAPH SATURATION + DATALOG CHAINING
// ============================================================================

test('Pillar 1A: Form II Ditransitive Arabic Morpho-Algebra composes with Datalog rules inside EgglogKernel', () => {
  // Fact: علّم(المعلم, الطالب, الدرس) -> M2_DITRANSITIVE derives عَلِمَ(الطالب, الدرس) & عَالِم(الطالب)
  const fact: IRFactNode = {
    kind: 'FACT',
    id: 'F-M2',
    provenance: 'USER_AR',
    anaphora: [],
    atoms: [
      {
        kind: 'PRED',
        predKey: 'علّم',
        predDisplay: 'علّم',
        arabicRoot: 'ع-ل-م',
        grounded: true,
        polarity: 'POSITIVE',
        args: [
          { kind: 'CONST', key: 'المعلم', display: 'المعلم' },
          { kind: 'CONST', key: 'الطالب', display: 'الطالب' },
          { kind: 'CONST', key: 'الدرس', display: 'الدرس' },
        ],
      },
    ],
    rawText: 'علّم المعلم الطالب الدرس',
    language: 'ar',
  };

  // User Datalog rule: ∀x. عَالِم(x) ⇒ متفوق(x)
  const rule: IRRuleNode = {
    kind: 'RULE',
    id: 'R-M2-CHAIN',
    modality: 'STRICT',
    forallVars: ['x'],
    premises: [
      {
        kind: 'IS_A',
        subject: { kind: 'VAR', name: 'x' },
        typeKey: 'عالم',
        typeDisplay: 'عالم',
        polarity: 'POSITIVE',
      },
    ],
    conclusion: {
      kind: 'IS_A',
      subject: { kind: 'VAR', name: 'x' },
      typeKey: 'متفوق',
      typeDisplay: 'متفوق',
      polarity: 'POSITIVE',
    },
    rawText: 'كل عالم متفوق',
    language: 'ar',
  };

  const res = solveDefeasibleGoal({
    goal: {
      kind: 'IS_A',
      subject: { kind: 'CONST', key: 'الطالب', display: 'الطالب' },
      typeKey: 'متفوق',
      typeDisplay: 'متفوق',
      polarity: 'POSITIVE',
    },
    irFacts: [fact],
    irAttrFacts: [],
    irRules: [rule],
    language: 'ar',
  });

  assert.equal(res.status, 'PROVED_TRUE', `Expected PROVED_TRUE via M2 morpho-algebra + Datalog, got ${res.status}`);
  assert.ok(
    res.steps.some((s) => s.rule.includes('ARABIC_MORPH_LAW')),
    `Expected ARABIC_MORPH_LAW step in proof chain: ${JSON.stringify(res.steps)}`
  );
});

test('Pillar 1B: Form IV Causative & Form VI Reciprocal laws saturate inside EgglogKernel and refuse negation leakage', () => {
  // Form IV: أخرج(زيد, الكتاب) => خرج(الكتاب) & خارج(الكتاب)
  const form4Fact: IRFactNode = {
    kind: 'FACT',
    id: 'F-M1',
    provenance: 'USER_AR',
    anaphora: [],
    atoms: [
      {
        kind: 'PRED',
        predKey: 'أخرج',
        predDisplay: 'أخرج',
        arabicRoot: 'خ-ر-ج',
        grounded: true,
        polarity: 'POSITIVE',
        args: [
          { kind: 'CONST', key: 'زيد', display: 'زيد' },
          { kind: 'CONST', key: 'الكتاب', display: 'الكتاب' },
        ],
      },
    ],
    rawText: 'أخرج زيد الكتاب',
    language: 'ar',
  };

  const r1 = solveDefeasibleGoal({
    goal: {
      kind: 'PRED',
      predKey: 'خرج',
      predDisplay: 'خرج',
      arabicRoot: 'خ-ر-ج',
      grounded: true,
      polarity: 'POSITIVE',
      args: [{ kind: 'CONST', key: 'الكتاب', display: 'الكتاب' }],
    },
    irFacts: [form4Fact],
    irAttrFacts: [],
    irRules: [],
    language: 'ar',
  });
  assert.equal(r1.status, 'PROVED_TRUE', 'Form IV causative أخرج(زيد, الكتاب) must entail خرج(الكتاب)');

  // Form VI Reciprocal: تعاون(علي, عمر) => متعاون(عمر)
  const form6Fact: IRFactNode = {
    kind: 'FACT',
    id: 'F-M5',
    provenance: 'USER_AR',
    anaphora: [],
    atoms: [
      {
        kind: 'PRED',
        predKey: 'تعاون',
        predDisplay: 'تعاون',
        arabicRoot: 'ع-و-ن',
        grounded: true,
        polarity: 'POSITIVE',
        args: [
          { kind: 'CONST', key: 'علي', display: 'علي' },
          { kind: 'CONST', key: 'عمر', display: 'عمر' },
        ],
      },
    ],
    rawText: 'تعاون علي مع عمر',
    language: 'ar',
  };

  const r2 = solveDefeasibleGoal({
    goal: {
      kind: 'IS_A',
      subject: { kind: 'CONST', key: 'عمر', display: 'عمر' },
      typeKey: 'متعاون',
      typeDisplay: 'متعاون',
      polarity: 'POSITIVE',
    },
    irFacts: [form6Fact],
    irAttrFacts: [],
    irRules: [],
    language: 'ar',
  });
  assert.equal(r2.status, 'PROVED_TRUE', 'Form VI reciprocal تعاون(علي, عمر) must entail متعاون(عمر)');

  // Negated Form IV fact MUST NOT leak positive entailment!
  const negFact: IRFactNode = {
    ...form4Fact,
    id: 'F-M1-NEG',
    atoms: [{ ...form4Fact.atoms[0], polarity: 'NEGATIVE' }],
  };
  const rNeg = solveDefeasibleGoal({
    goal: {
      kind: 'PRED',
      predKey: 'خرج',
      predDisplay: 'خرج',
      arabicRoot: 'خ-ر-ج',
      grounded: true,
      polarity: 'POSITIVE',
      args: [{ kind: 'CONST', key: 'الكتاب', display: 'الكتاب' }],
    },
    irFacts: [negFact],
    irAttrFacts: [],
    irRules: [],
    language: 'ar',
  });
  assert.equal(rNeg.status, 'UNPROVED', 'Negated Form IV fact must NEVER leak positive entailments');
});

// ============================================================================
// 3. PILLAR 2: ZERO-LLM PURE ALGORITHMIC ARABIC-ROOT & INDUCTIVE SYNTHESIS
// ============================================================================

test('Pillar 2A: Direct Classical Arabic Root-Algebra programs compile and execute in TCB with ProofCertificate', async () => {
  const compiled = compileArabicRootAlgebraToLambda('ج-م-ع(ص-ف-ي(أ-و-ل, م-د-ى(1, 20)))');
  assert.ok(compiled, 'Expected direct Arabic root-algebra compilation');
  assert.equal(compiled.lambdaProgram, 'sum(filter(isPrime, range(1, 20)))');

  const s0 = await createMizanEngineState(['general']);
  const res = await runMizan('ج-م-ع(ص-ف-ي(أ-و-ل, م-د-ى(1, 20)))', s0);
  assert.equal(res.status, 'DEDUCED');
  assert.ok(isValidProofCertificate(res.proofCertificate));
  assert.ok(res.answer.includes('77'), `Expected 77 in answer, got: ${res.answer}`);
});

test('Pillar 2B: Zero-LLM Bottom-Up Observational-Equivalence Inductive Synthesis + Immediate Reuse (EN & AR)', async () => {
  let state = await createMizanEngineState(['general']);

  // 1. Unary polynomial f(x) = x^2 + 1
  const r1 = await runMizan('Synthesize f: f(1)=2, f(2)=5, f(3)=10, f(4)=17', state);
  assert.equal(r1.status, 'VERIFIED', `Expected VERIFIED, got ${r1.status}: ${r1.answer}`);
  assert.ok(isValidProofCertificate(r1.proofCertificate));
  assert.ok(r1.answer.includes('add(square(x), 1)') || r1.answer.includes('add(1, square(x))'));
  assert.ok(r1.answer.includes('ر-ب-ع'));
  state = r1.newState;

  // Immediate offline reuse on unseen input: f(10) = 101
  const reuse1 = await runMizan('f of 10', state);
  assert.equal(reuse1.status, 'DEDUCED', `Expected DEDUCED for f of 10, got ${reuse1.status}: ${reuse1.answer}`);
  assert.ok(reuse1.answer.startsWith('101'), `Expected 101, got ${reuse1.answer}`);
  state = reuse1.newState;

  // 2. Binary function g(x, y) = x^2 + y^2
  const r2 = await runMizan('Synthesize g: g(1,2)=5, g(2,3)=13, g(3,4)=25', state);
  assert.equal(r2.status, 'VERIFIED', `Expected VERIFIED for binary g, got ${r2.status}: ${r2.answer}`);
  assert.ok(isValidProofCertificate(r2.proofCertificate));
  assert.ok(r2.answer.includes('square(x)') && r2.answer.includes('square(y)'));
  state = r2.newState;

  // 3. Predicate induction p(x) = isPrime(x)
  const r3 = await runMizan('Induce p: p(2)=true, p(3)=true, p(4)=false, p(5)=true, p(6)=false, p(7)=true', state);
  assert.equal(r3.status, 'VERIFIED', `Expected VERIFIED for prime predicate, got ${r3.status}: ${r3.answer}`);
  assert.ok(isValidProofCertificate(r3.proofCertificate));
  assert.ok(r3.answer.includes('isPrime(x)'));
  state = r3.newState;

  // 4. Arabic witness induction
  const r4 = await runMizan('استنتج دالة: h(1)=3، h(2)=6، h(3)=9، h(4)=12', state);
  assert.equal(r4.status, 'VERIFIED', `Expected VERIFIED for Arabic induction, got ${r4.status}: ${r4.answer}`);
  assert.ok(isValidProofCertificate(r4.proofCertificate));
  assert.ok(r4.answer.includes('triple(x)') || r4.answer.includes('mul(3, x)') || r4.answer.includes('mul(x, 3)'));

  // 5. Soundness Gate: Contradictory witnesses MUST strictly HALT without certificate
  const bad = await runMizan('Synthesize bad: bad(1)=2, bad(1)=5', state);
  assert.equal(bad.status, 'HALT');
  assert.equal(bad.proofCertificate, undefined);
});

test('Pillar 2C: Zero-LLM Compositional Autoformalizer handles novel EN & AR pipelines completely offline', async () => {
  let state = await createMizanEngineState(['general']);

  const cases: Array<[string, string]> = [
    ['squares of multiples of 3 up to 15', '9, 36, 81, 144, 225'],
    ['how many numbers from 1 to 100 are divisible by 7?', '14'],
    ['sum the cubes of the first 5 odd numbers', '1225'],
    ['كم عدد الأعداد من 1 إلى 100 تقبل القسمة على 7؟', '14'],
    ['مجموع مكعبات أول 5 أعداد فردية', '1225'],
  ];

  for (const [prompt, expected] of cases) {
    const res = await runMizan(prompt, state);
    assert.equal(res.status, 'DEDUCED', `Expected zero-LLM DEDUCED for "${prompt}", got ${res.status}: ${res.answer}`);
    assert.ok(isValidProofCertificate(res.proofCertificate), `Expected ProofCertificate for "${prompt}"`);
    assert.ok(
      res.answer.includes(expected),
      `Expected "${prompt}" to contain "${expected}", got "${res.answer}"`
    );
    state = res.newState;
  }

  // Verify witness parser ignores malformed single equations
  assert.equal(parseInductiveWitnessRequest('x = 5'), null);
  const directReq = parseInductiveWitnessRequest('f(2)=4, f(3)=9, f(4)=16');
  assert.ok(directReq);
  const directSynth = await synthesizeProgramFromWitnesses({ request: directReq });
  assert.equal(directSynth.status, 'SYNTHESIZED');
  assert.equal(directSynth.programText, 'square(x)');
});

// ============================================================================
// 4. PILLAR 3: EXACT INFORMATION-THEORETIC MDL COMPRESSION BALANCE
// ============================================================================

test('Pillar 3: Exact MDL balance measures positive bit compression when rules explain entailed facts', () => {
  const makeFact = (i: number): IRFactNode => ({
    kind: 'FACT',
    id: `F-${i}`,
    provenance: 'TEST',
    anaphora: [],
    atoms: [
      {
        kind: 'PRED',
        predKey: 'عَلِمَ',
        predDisplay: 'عَلِمَ',
        arabicRoot: 'ع-ل-م',
        grounded: true,
        polarity: 'POSITIVE',
        args: [{ kind: 'CONST', key: `e_${i}`, display: `e_${i}` }],
      },
    ],
    rawText: `fact ${i}`,
    language: 'ar',
  });

  const facts = Array.from({ length: 12 }, (_, i) => makeFact(i + 1));

  // Uncompressed memorization (0 rules, all 12 facts isolated)
  const memMdl = computeUnifiedMdlBalance({
    facts: [],
    rules: [],
    irFacts: facts,
    irRules: [],
    entailedShadowCount: 0,
    isolatedFactCount: 12,
  });
  assert.equal(memMdl.regime, 'MEMORIZING');

  // Compressed algebraic theory (1 rule covering 12 facts + 24 entailed shadow derivations)
  const compMdl = computeUnifiedMdlBalance({
    facts: [],
    rules: [],
    irFacts: facts,
    irRules: [
      {
        kind: 'RULE',
        id: 'R-1',
        modality: 'STRICT',
        forallVars: ['x'],
        premises: [
          {
            kind: 'PRED',
            predKey: 'عَلِمَ',
            predDisplay: 'عَلِمَ',
            arabicRoot: 'ع-ل-م',
            grounded: true,
            polarity: 'POSITIVE',
            args: [{ kind: 'VAR', name: 'x' }],
          },
        ],
        conclusion: {
          kind: 'IS_A',
          subject: { kind: 'VAR', name: 'x' },
          typeKey: 'عالم',
          typeDisplay: 'عالم',
          polarity: 'POSITIVE',
        },
        rawText: 'كل من علم عالم',
        language: 'ar',
      },
    ],
    entailedShadowCount: 24,
    isolatedFactCount: 0,
  });

  assert.equal(compMdl.regime, 'COMPRESSING');
  assert.ok(compMdl.compressionGainBits > 0, `Expected positive MDL bit gain, got ${compMdl.compressionGainBits}`);
  assert.ok(compMdl.compressionRatio < memMdl.compressionRatio, 'Compressed theory must have lower MDL ratio than memorization');
});
