import test from 'node:test';
import assert from 'node:assert/strict';
import { createMizanEngineState, runMizan } from '../src/engine/mizanCore';
import { isValidProofCertificate } from '../src/engine/proofCertificate';
import { parseLambdaProgram } from '../src/engine/lambdaLogicCore';
import type { AutoformalizerProvider } from '../src/engine/certifiedAutoformalizer';

test('Phase 1A: Counting & ranges (EN & AR) run offline with exact ProofCertificates', async () => {
  const s0 = await createMizanEngineState(['general']);

  const r1 = await runMizan('count from 1 to 10', s0);
  assert.equal(r1.status, 'DEDUCED');
  assert.ok(isValidProofCertificate(r1.proofCertificate));
  assert.ok(r1.answer.includes('1, 2, 3, 4, 5, 6, 7, 8, 9, 10'));

  const r2 = await runMizan('count backwards from 10 to 1', r1.newState);
  assert.equal(r2.status, 'DEDUCED');
  assert.ok(isValidProofCertificate(r2.proofCertificate));
  assert.ok(r2.answer.includes('10, 9, 8, 7, 6, 5, 4, 3, 2, 1'));

  const r3 = await runMizan('count from 0 to 20 by 5', r2.newState);
  assert.equal(r3.status, 'DEDUCED');
  assert.ok(r3.answer.includes('0, 5, 10, 15, 20'));

  const r4 = await runMizan('عد من 1 إلى 10', r3.newState);
  assert.equal(r4.status, 'DEDUCED');
  assert.ok(isValidProofCertificate(r4.proofCertificate));
  assert.ok(r4.answer.includes('1، 2، 3، 4، 5، 6، 7، 8، 9، 10'));

  const r5 = await runMizan('عد تنازلياً من 5 إلى 1', r4.newState);
  assert.equal(r5.status, 'DEDUCED');
  assert.ok(r5.answer.includes('5، 4، 3، 2، 1'));
});

test('Phase 1B: Arbitrary compositional pipelines, statistics & number theory (EN & AR)', async () => {
  let state = await createMizanEngineState(['general']);

  const cases: Array<[string, string]> = [
    ['list even numbers from 1 to 12', '2, 4, 6, 8, 10, 12'],
    ['sum of odd primes under 50', '326'],
    ['sum of squares from 1 to 10', '385'],
    ['مجموع الأعداد الزوجية من 1 إلى 20', '110'],
    ['average of 4, 8, 15, 16', '10.75'],
    ['median of 9, 2, 7, 1, 5', '5'],
    ['sort 9, 2, 7, 1 descending', '9, 7, 2, 1'],
    ['is 97 prime?', 'Yes (true)'],
    ['factors of 36', '1, 2, 3, 4, 6, 9, 12, 18, 36'],
    ['gcd of 48 and 18', '6'],
    ['lcm of 12 and 18', '36'],
    ['fibonacci 10', '55'],
  ];

  for (const [prompt, expected] of cases) {
    const res = await runMizan(prompt, state);
    assert.equal(res.status, 'DEDUCED', `Expected DEDUCED for "${prompt}", got ${res.status}: ${res.answer}`);
    assert.ok(isValidProofCertificate(res.proofCertificate), `Missing ProofCertificate for "${prompt}"`);
    assert.ok(
      res.answer.includes(expected),
      `Expected "${prompt}" answer to contain "${expected}", got "${res.answer}"`
    );
    state = res.newState;
  }
});

test('Phase 1C: Strict DoS resource bounds & zero-eval parser safety', async () => {
  const s0 = await createMizanEngineState(['general']);
  const dos = await runMizan('count from 1 to 999999999', s0);
  assert.equal(dos.status, 'HALT');
  assert.equal(dos.proofCertificate, undefined);
  assert.ok(dos.answer.includes('RESOURCE_LIMIT'));

  // Arbitrary JS payloads must be rejected cleanly by the safe parser
  assert.equal(parseLambdaProgram('process.exit(1)'), null);
  assert.equal(parseLambdaProgram('(() => globalThis)()'), null);
  assert.equal(parseLambdaProgram('new Function("return 1")()'), null);
});

test('Phase 2: DreamCoder-style user-defined skills compose immediately (EN & AR)', async () => {
  const s0 = await createMizanEngineState(['general']);

  const defEn = await runMizan('Define triple_plus_one of x as 3 * x + 1', s0);
  assert.equal(defEn.status, 'VERIFIED');
  assert.ok(isValidProofCertificate(defEn.proofCertificate));

  const callDirect = await runMizan('triple_plus_one of 7', defEn.newState);
  assert.equal(callDirect.status, 'DEDUCED');
  assert.ok(callDirect.answer.startsWith('22'));

  // Composes with Phase 1 pipelines: (4 + 7 + 10 + 13) = 34
  const callComposed = await runMizan('sum of triple_plus_one from 1 to 4', callDirect.newState);
  assert.equal(callComposed.status, 'DEDUCED');
  assert.ok(callComposed.answer.startsWith('34'));

  // Arabic skill definition & direct reuse
  const defAr = await runMizan('عرّف مضاعف x بـ 2 * x + 1', callComposed.newState);
  assert.equal(defAr.status, 'VERIFIED');
  assert.ok(isValidProofCertificate(defAr.proofCertificate));

  const callAr = await runMizan('مضاعف 6', defAr.newState);
  assert.equal(callAr.status, 'DEDUCED');
  assert.ok(callAr.answer.startsWith('13'));
});

test('Phase 3A: Certified autoformalization + DreamCoder wake-sleep abstraction yields offline 0-API reuse', async () => {
  let providerCalls = 0;
  const mockProvider: AutoformalizerProvider = async (req) => {
    providerCalls++;
    if (req.prompt.includes('tally multiples of 3 up to 12')) {
      return {
        kind: 'LAMBDA_PROGRAM',
        program: 'count(filter(lambda(x, eq(mod(x, 3), 0)), range(1, 12)))',
      };
    }
    return { kind: 'UNSUPPORTED' };
  };

  const s0 = await createMizanEngineState(['general']);
  const r1 = await runMizan('tally multiples of 3 up to 12', s0, {
    autoformalizerProvider: mockProvider,
  });
  assert.equal(r1.status, 'DEDUCED');
  assert.ok(isValidProofCertificate(r1.proofCertificate));
  assert.ok(r1.answer.startsWith('4'));
  assert.equal(providerCalls, 1);

  // Second call with DIFFERENT unseen numbers runs OFFLINE via the abstracted template!
  const r2 = await runMizan('tally multiples of 5 up to 25', r1.newState, {
    autoformalizerProvider: mockProvider,
  });
  assert.equal(r2.status, 'DEDUCED');
  assert.ok(isValidProofCertificate(r2.proofCertificate));
  assert.ok(r2.answer.startsWith('5'));
  assert.equal(providerCalls, 1, 'Expected DreamCoder abstracted skill to execute offline with 0 extra API calls!');
});

test('Phase 3B: Proof-carrying self-repair recovers when TCB rejects attempt 1', async () => {
  const feedbacks: Array<string | undefined> = [];
  const repairProvider: AutoformalizerProvider = async (req) => {
    feedbacks.push(req.repairFeedback);
    if (!req.repairFeedback) {
      return {
        kind: 'LAMBDA_PROGRAM',
        program: 'nonExistentFn(range(1, 10))',
      };
    }
    return {
      kind: 'LAMBDA_PROGRAM',
      program: 'sum(range(1, 10))',
    };
  };

  const s0 = await createMizanEngineState(['general']);
  const r = await runMizan('aggregate whole steps one through ten', s0, {
    autoformalizerProvider: repairProvider,
  });
  assert.equal(r.status, 'DEDUCED');
  assert.ok(isValidProofCertificate(r.proofCertificate));
  assert.ok(r.answer.startsWith('55'));
  assert.equal(feedbacks.length, 2);
  assert.equal(feedbacks[0], undefined);
  assert.ok(feedbacks[1]?.includes('nonExistentFn'));
});

test('Phase 3C: Poisoned/unsafe proposals & causal Why traps strictly HALT without fabrication', async () => {
  let providerCalls = 0;
  const poisonedProvider: AutoformalizerProvider = async () => {
    providerCalls++;
    return {
      kind: 'LAMBDA_PROGRAM',
      program: '(() => process.env.GEMINI_API_KEY)()',
    };
  };

  const s0 = await createMizanEngineState(['general']);

  // Unsafe JS proposal must be rejected by TCB -> Honest Abstention HALT
  const bad = await runMizan('compute secret environment hack', s0, {
    autoformalizerProvider: poisonedProvider,
  });
  assert.equal(bad.status, 'HALT');
  assert.equal(bad.proofCertificate, undefined);

  // Causal Why traps (EN & AR) must NEVER even call the autoformalizer
  const callsBeforeWhy = providerCalls;
  const whyEn = await runMizan('Why does ice float on water?', s0, {
    autoformalizerProvider: poisonedProvider,
  });
  assert.equal(whyEn.status, 'HALT');
  assert.equal(whyEn.proofCertificate, undefined);

  const whyAr = await runMizan('لماذا تلمع النجوم في السماء؟', s0, {
    autoformalizerProvider: poisonedProvider,
  });
  assert.equal(whyAr.status, 'HALT');
  assert.equal(whyAr.proofCertificate, undefined);
  assert.equal(providerCalls, callsBeforeWhy, 'Causal Why traps must never invoke the autoformalizer!');
});

test('P0 Soundness Gate: ungrounded/empty-root/preposition prompts HALT; Phase 3 runs before open-seed growth', async () => {
  const s0 = await createMizanEngineState(['general']);

  // Single ungrounded gibberish concept must HALT cleanly (never emit VERIFIED with empty root ())
  const g1 = await runMizan('what is flurbnatz?', s0);
  assert.equal(g1.status, 'HALT', `Expected HALT for ungrounded single concept, got ${g1.status}: ${g1.answer}`);
  assert.equal(g1.proofCertificate, undefined);

  // Multi-word gibberish / preposition-heavy prompt must HALT cleanly (never fabricate OPEN_LANGUAGE_GROWTH)
  const g2 = await runMizan('how many blargle are under bloop?', s0);
  assert.equal(g2.status, 'HALT', `Expected HALT for ungrounded multi-seed prompt, got ${g2.status}: ${g2.answer}`);
  assert.equal(g2.proofCertificate, undefined);

  // Novel "what ..." phrasing must reach Phase 3 Certified Autoformalizer BEFORE open-seed growth can hijack it
  let autoformalizerReached = 0;
  const novelWhatProvider: AutoformalizerProvider = async (req) => {
    autoformalizerReached++;
    if (req.prompt.toLowerCase().includes('zort')) {
      return {
        kind: 'LAMBDA_PROGRAM',
        program: 'sum(range(1, 5))',
      };
    }
    return { kind: 'UNSUPPORTED' };
  };

  const novelRes = await runMizan('what is the zort tally of five?', s0, {
    autoformalizerProvider: novelWhatProvider,
  });
  assert.equal(autoformalizerReached, 1, 'Phase 3 autoformalizer must execute ahead of open-seed growth');
  assert.equal(novelRes.status, 'DEDUCED');
  assert.ok(isValidProofCertificate(novelRes.proofCertificate));
  assert.ok(novelRes.answer.startsWith('15'));
});

test('P1 Compositional Combinators & Exact Parity Fallback (EN & AR)', async () => {
  let state = await createMizanEngineState(['general']);

  const cases: Array<[string, string]> = [
    ['what is 15% of 240?', '36'],
    ['20% off 150', '120'],
    ['15 percent of 240', '36'],
    ['15% من 240', '36'],
    ['what is the 12th fibonacci number?', '144'],
    ['list the first 10 primes', '2, 3, 5, 7, 11, 13, 17, 19, 23, 29'],
    ['sum of the first 5 primes', '28'],
    ['first 5 squares', '1, 4, 9, 16, 25'],
    ['أول 5 أعداد أولية', '2، 3، 5، 7، 11'],
    ['how many primes are under 100?', '25'],
    ['list multiples of 3 from 1 to 15', '3, 6, 9, 12, 15'],
    ['sum of multiples of 3 or 5 under 1000', '233168'],
    ['numbers divisible by 7 under 50', '7, 14, 21, 28, 35, 42, 49'],
    ['how many numbers from 1 to 100 are divisible by 7?', '14'],
    ['is 42 even?', 'Yes (true)'],
    ['is 15 odd?', 'Yes (true)'],
    ['is 42 odd?', 'No (false)'],
  ];

  for (const [prompt, expected] of cases) {
    const res = await runMizan(prompt, state);
    assert.equal(res.status, 'DEDUCED', `Expected DEDUCED for "${prompt}", got ${res.status}: ${res.answer}`);
    assert.ok(isValidProofCertificate(res.proofCertificate), `Missing ProofCertificate for "${prompt}"`);
    assert.ok(
      res.answer.includes(expected),
      `Expected "${prompt}" answer to contain "${expected}", got "${res.answer}"`
    );
    state = res.newState;
  }
});

test('P2 Learned Skills Visibility & Introspection (EN & AR)', async () => {
  const s0 = await createMizanEngineState(['general']);

  const emptyList = await runMizan('list my skills', s0);
  assert.equal(emptyList.status, 'VERIFIED');
  assert.ok(isValidProofCertificate(emptyList.proofCertificate));

  const defined = await runMizan('Define double_plus_one of x as 2 * x + 1', emptyList.newState);
  assert.equal(defined.status, 'VERIFIED');
  assert.ok(isValidProofCertificate(defined.proofCertificate));
  assert.equal(defined.newState.discourseState.situationState?.learnedSkills?.length, 1);

  const listEn = await runMizan('list my skills', defined.newState);
  assert.equal(listEn.status, 'VERIFIED');
  assert.ok(isValidProofCertificate(listEn.proofCertificate));
  assert.ok(listEn.answer.includes('double_plus_one'));

  const listAr = await runMizan('اعرض المهارات', listEn.newState);
  assert.equal(listAr.status, 'VERIFIED');
  assert.ok(isValidProofCertificate(listAr.proofCertificate));
  assert.ok(listAr.answer.includes('double_plus_one'));
});

test('Round 3: Full-span faithfulness (no silent truncation), Arabic symmetry, multi-arg skills & number theory', async () => {
  let state = await createMizanEngineState(['general']);

  // P0 faithfulness: preposed step and chained percentage arithmetic must NOT be silently dropped
  const rStep = await runMizan('count by 3 from 3 to 18', state);
  assert.equal(rStep.status, 'DEDUCED');
  assert.ok(isValidProofCertificate(rStep.proofCertificate));
  assert.ok(rStep.answer.includes('3, 6, 9, 12, 15, 18'), `Got: ${rStep.answer}`);
  assert.ok(!rStep.answer.includes('3, 4, 5'), `Must not drop "by 3", got: ${rStep.answer}`);

  const rPctChain = await runMizan('what is 25% of 80 plus 10?', state);
  assert.equal(rPctChain.status, 'DEDUCED');
  assert.ok(isValidProofCertificate(rPctChain.proofCertificate));
  assert.ok(rPctChain.answer.startsWith('30'), `Expected 30, got: ${rPctChain.answer}`);

  // Unrecognized trailing tokens must NEVER be silently dropped into a certified answer
  const rTrashPct = await runMizan('what is 25% of 80 flurbnatz?', state);
  assert.equal(rTrashPct.status, 'HALT');
  assert.equal(rTrashPct.proofCertificate, undefined);

  const rTrashCount = await runMizan('count from 1 to 10 flurbnatz', state);
  assert.equal(rTrashCount.status, 'HALT');
  assert.equal(rTrashCount.proofCertificate, undefined);

  // P1 English & Arabic number theory + morphological symmetry
  const cases: Array<[string, string]> = [
    ['what is the 10th prime number?', '29'],
    ['is 2024 divisible by 4?', 'Yes (true)'],
    ['is 100 a multiple of 7?', 'No (false)'],
    ['factorial of 12', '479001600'],
    ['كم عددا أوليا أقل من 50؟', '15'],
    ['هل 42 عدد زوجي؟', 'نعم'],
    ['كم عددا من 1 إلى 50 يقبل القسمة على 7؟', '7'],
  ];

  for (const [prompt, expected] of cases) {
    const res = await runMizan(prompt, state);
    assert.equal(res.status, 'DEDUCED', `Expected DEDUCED for "${prompt}", got ${res.status}: ${res.answer}`);
    assert.ok(isValidProofCertificate(res.proofCertificate));
    assert.ok(res.answer.includes(expected), `Expected "${expected}" in "${res.answer}"`);
    state = res.newState;
  }

  // P1 Multi-argument user-defined skills
  const def2 = await runMizan('Define rect_area of w, h as w * h', state);
  assert.equal(def2.status, 'VERIFIED');
  assert.ok(isValidProofCertificate(def2.proofCertificate));

  const call2 = await runMizan('rect_area of 6 and 7', def2.newState);
  assert.equal(call2.status, 'DEDUCED');
  assert.ok(isValidProofCertificate(call2.proofCertificate));
  assert.ok(call2.answer.startsWith('42'), `Expected 42, got: ${call2.answer}`);
});

test('Breakthrough 1: Domain-vs-codomain scope guard, recursive verbal math grammar, roots & Arabic Root-Algebra', async () => {
  let state = await createMizanEngineState(['general']);

  // Domain-vs-codomain scope guard: cubes under 1000 are {1, 8, 27, 64, 125, 216, 343, 512, 729} -> 4 even cubes (8, 64, 216, 512)
  const evenCubes = await runMizan('how many even cubes are under 1000?', state);
  assert.equal(evenCubes.status, 'DEDUCED', `Got ${evenCubes.status}: ${evenCubes.answer}`);
  assert.ok(isValidProofCertificate(evenCubes.proofCertificate));
  assert.ok(evenCubes.answer.startsWith('4'), `Expected 4 even cubes under 1000, got: ${evenCubes.answer}`);
  state = evenCubes.newState;

  // Squares under 100 -> 1, 4, 9, 16, 25, 36, 49, 64, 81
  const sqUnder100 = await runMizan('squares under 100', state);
  assert.equal(sqUnder100.status, 'DEDUCED', `Got ${sqUnder100.status}: ${sqUnder100.answer}`);
  assert.ok(isValidProofCertificate(sqUnder100.proofCertificate));
  assert.ok(sqUnder100.answer.includes('1, 4, 9, 16, 25, 36, 49, 64, 81'), `Got: ${sqUnder100.answer}`);
  state = sqUnder100.newState;

  // Recursive compositional verbal math expressions (no regexes!)
  const verbalCases: Array<[string, string]> = [
    ['what is 3 squared plus 4 squared?', '25'],
    ['what is 15% of 200 minus 10% of 50?', '25'],
    ['what is the square root of 144?', '12'],
    ['triple every prime below 10', '6, 9, 15, 21'],
  ];

  for (const [prompt, expected] of verbalCases) {
    const res = await runMizan(prompt, state);
    assert.equal(res.status, 'DEDUCED', `Expected DEDUCED for "${prompt}", got ${res.status}: ${res.answer}`);
    assert.ok(isValidProofCertificate(res.proofCertificate));
    assert.ok(res.answer.includes(expected), `Expected "${expected}" in "${res.answer}"`);
    state = res.newState;
  }

  // Exact integer square root soundness: non-perfect square must HALT (refuse irrational rounding)
  const irrationalSqrt = await runMizan('what is the square root of 2?', state);
  assert.equal(irrationalSqrt.status, 'HALT', `Expected HALT for irrational sqrt(2), got ${irrationalSqrt.status}: ${irrationalSqrt.answer}`);
  assert.equal(irrationalSqrt.proofCertificate, undefined);

  // Arabic Root-Algebra projection + Bidi isolation in Arabic proofs
  const arSqrt = await runMizan('الجذر التربيعي للعدد 144', state);
  assert.equal(arSqrt.status, 'DEDUCED', `Got ${arSqrt.status}: ${arSqrt.answer}`);
  assert.ok(isValidProofCertificate(arSqrt.proofCertificate));
  assert.ok(arSqrt.answer.includes('12'), `Expected 12 in "${arSqrt.answer}"`);
  assert.ok(arSqrt.answer.includes('ج-ذ-ر'), `Expected Arabic Root-Algebra ج-ذ-ر in "${arSqrt.answer}"`);

  const arPrimes = await runMizan('مجموع الأعداد الأولية بين 10 و 30', state);
  assert.equal(arPrimes.status, 'DEDUCED', `Got ${arPrimes.status}: ${arPrimes.answer}`);
  assert.ok(isValidProofCertificate(arPrimes.proofCertificate));
  assert.ok(arPrimes.answer.includes('112'), `Expected 112 in "${arPrimes.answer}"`);
  assert.ok(arPrimes.answer.includes('ج-م-ع'), `Expected Arabic Root-Algebra ج-م-ع in "${arPrimes.answer}"`);
  assert.ok(arPrimes.answer.includes('أ-و-ل'), `Expected Arabic Root-Algebra أ-و-ل in "${arPrimes.answer}"`);
});

test('Breakthrough 2: DSR Multi-Step Helper Synthesis + CEGIS Counterexample-Guided Repair + Permanent Offline Banking', async () => {
  const feedbacks: Array<string | undefined> = [];
  let providerCalls = 0;

  const cegisProvider: AutoformalizerProvider = async (req) => {
    providerCalls++;
    feedbacks.push(req.repairFeedback);
    if (providerCalls === 1) {
      // Attempt 1: deliberately buggy leap-year predicate (forgets 100/400 rule!)
      return {
        kind: 'MULTI_STEP_PROGRAM',
        helpers: [
          {
            name: 'isLeap',
            params: ['y'],
            bodyProgram: 'eq(mod(y, 4), 0)',
            witnesses: [
              { args: [2000], expected: 'true' },
              { args: [1900], expected: 'false' },
            ],
          },
        ],
        program: 'count(filter(isLeap, range(2000, 2050)))',
      };
    }
    // Attempt 2: repaired Gregorian leap-year helper using CEGIS counterexample feedback
    return {
      kind: 'MULTI_STEP_PROGRAM',
      helpers: [
        {
          name: 'isLeap',
          params: ['y'],
          bodyProgram: 'or(eq(mod(y, 400), 0), and(eq(mod(y, 4), 0), neq(mod(y, 100), 0)))',
          witnesses: [
            { args: [2000], expected: 'true' },
            { args: [1900], expected: 'false' },
            { args: [2024], expected: 'true' },
          ],
        },
      ],
      program: 'count(filter(isLeap, range(2000, 2050)))',
    };
  };

  const s0 = await createMizanEngineState(['general']);
  const r1 = await runMizan('how many leap years occur between 2000 and 2050?', s0, {
    autoformalizerProvider: cegisProvider,
  });

  assert.equal(r1.status, 'DEDUCED', `Expected DEDUCED after CEGIS repair, got ${r1.status}: ${r1.answer}`);
  assert.ok(isValidProofCertificate(r1.proofCertificate));
  assert.ok(r1.answer.startsWith('13'), `Expected 13 leap years in 2000..2050, got: ${r1.answer}`);
  assert.equal(providerCalls, 2, 'Expected exactly 2 calls (buggy attempt + CEGIS repaired attempt)');
  assert.equal(feedbacks[0], undefined);
  assert.ok(
    feedbacks[1]?.includes('CEGIS counterexample') && feedbacks[1]?.includes('1900'),
    `Expected CEGIS counterexample referencing 1900, got: ${feedbacks[1]}`
  );

  // Verify the helper was permanently banked as a FUNCTION skill with origin AUTOFORMALIZER
  const banked = r1.newState.discourseState.situationState?.learnedSkills?.find(
    (sk) => sk.kind === 'FUNCTION' && sk.name === 'isLeap'
  );
  assert.ok(banked, 'Expected isLeap helper to be permanently banked in learnedSkills');
  assert.equal(banked.origin, 'AUTOFORMALIZER');

  // Turn 2: call isLeap OFFLINE with 0 additional API calls!
  const r2 = await runMizan('isLeap of 2024', r1.newState, {
    autoformalizerProvider: cegisProvider,
  });
  assert.equal(r2.status, 'DEDUCED', `Expected offline isLeap(2024) = true, got ${r2.status}: ${r2.answer}`);
  assert.ok(isValidProofCertificate(r2.proofCertificate));
  assert.ok(r2.answer.includes('Yes (true)'), `Got: ${r2.answer}`);
  assert.equal(providerCalls, 2, 'Banked helper must execute OFFLINE with 0 extra API calls!');
});

test('Breakthrough 3: Stitch + Babble Cross-Task AST Anti-Unification Sleep Compression (/sleep)', async () => {
  let state = await createMizanEngineState(['general']);

  // Solve 3 related verified tasks so verifiedLambdaHistory accumulates repeating structure
  const q1 = await runMizan('sum of primes from 1 to 20', state);
  assert.equal(q1.status, 'DEDUCED');
  state = q1.newState;

  const q2 = await runMizan('sum of primes from 1 to 50', state);
  assert.equal(q2.status, 'DEDUCED');
  state = q2.newState;

  const q3 = await runMizan('sum of primes from 10 to 30', state);
  assert.equal(q3.status, 'DEDUCED');
  state = q3.newState;

  // Trigger /sleep compression
  const sleepRes = await runMizan('/sleep', state);
  assert.equal(sleepRes.status, 'VERIFIED', `Expected VERIFIED from /sleep, got ${sleepRes.status}: ${sleepRes.answer}`);
  assert.ok(isValidProofCertificate(sleepRes.proofCertificate));
  assert.ok(sleepRes.answer.includes('abs_1'), `Expected discovered abstraction abs_1 in: ${sleepRes.answer}`);

  const sleepSkills = (sleepRes.newState.discourseState.situationState?.learnedSkills ?? []).filter(
    (s) => s.origin === 'STITCH_SLEEP'
  );
  assert.ok(sleepSkills.length >= 1, 'Expected at least 1 STITCH_SLEEP skill promoted after /sleep');

  // Verify the discovered abstraction abs_1 is immediately callable offline!
  const abs1 = sleepSkills[0];
  if (abs1.params.length === 2) {
    const callAbs = await runMizan(`${abs1.name} of 1 and 10`, sleepRes.newState);
    assert.equal(callAbs.status, 'DEDUCED', `Expected DEDUCED calling ${abs1.name}, got ${callAbs.status}: ${callAbs.answer}`);
    assert.ok(isValidProofCertificate(callAbs.proofCertificate));
    assert.ok(callAbs.answer.startsWith('17'), `Expected sum of primes 1..10 = 17, got: ${callAbs.answer}`);
  } else if (abs1.params.length === 1) {
    const callAbs = await runMizan(`${abs1.name} of 10`, sleepRes.newState);
    assert.equal(callAbs.status, 'DEDUCED', `Expected DEDUCED calling ${abs1.name}, got ${callAbs.status}: ${callAbs.answer}`);
    assert.ok(isValidProofCertificate(callAbs.proofCertificate));
  }
});


test('Breakthrough 1: Domain-vs-codomain scope guard, recursive verbal math grammar, roots & Arabic Root-Algebra', async () => {
  let state = await createMizanEngineState(['general']);

  // Domain-vs-codomain scope guard: cubes under 1000 are {1, 8, 27, 64, 125, 216, 343, 512, 729} -> 4 even cubes (8, 64, 216, 512)
  const evenCubes = await runMizan('how many even cubes are under 1000?', state);
  assert.equal(evenCubes.status, 'DEDUCED', `Got ${evenCubes.status}: ${evenCubes.answer}`);
  assert.ok(isValidProofCertificate(evenCubes.proofCertificate));
  assert.ok(evenCubes.answer.startsWith('4'), `Expected 4 even cubes under 1000, got: ${evenCubes.answer}`);
  state = evenCubes.newState;

  // Squares under 100 -> 1, 4, 9, 16, 25, 36, 49, 64, 81
  const sqUnder100 = await runMizan('squares under 100', state);
  assert.equal(sqUnder100.status, 'DEDUCED', `Got ${sqUnder100.status}: ${sqUnder100.answer}`);
  assert.ok(isValidProofCertificate(sqUnder100.proofCertificate));
  assert.ok(sqUnder100.answer.includes('1, 4, 9, 16, 25, 36, 49, 64, 81'), `Got: ${sqUnder100.answer}`);
  state = sqUnder100.newState;

  // Recursive compositional verbal math expressions (no regexes!)
  const verbalCases: Array<[string, string]> = [
    ['what is 3 squared plus 4 squared?', '25'],
    ['what is 15% of 200 minus 10% of 50?', '25'],
    ['what is the square root of 144?', '12'],
    ['triple every prime below 10', '6, 9, 15, 21'],
  ];

  for (const [prompt, expected] of verbalCases) {
    const res = await runMizan(prompt, state);
    assert.equal(res.status, 'DEDUCED', `Expected DEDUCED for "${prompt}", got ${res.status}: ${res.answer}`);
    assert.ok(isValidProofCertificate(res.proofCertificate));
    assert.ok(res.answer.includes(expected), `Expected "${expected}" in "${res.answer}"`);
    state = res.newState;
  }

  // Exact integer square root soundness: non-perfect square must HALT (refuse irrational rounding)
  const irrationalSqrt = await runMizan('what is the square root of 2?', state);
  assert.equal(irrationalSqrt.status, 'HALT', `Expected HALT for irrational sqrt(2), got ${irrationalSqrt.status}: ${irrationalSqrt.answer}`);
  assert.equal(irrationalSqrt.proofCertificate, undefined);

  // Arabic Root-Algebra projection + Bidi isolation in Arabic proofs
  const arSqrt = await runMizan('الجذر التربيعي للعدد 144', state);
  assert.equal(arSqrt.status, 'DEDUCED', `Got ${arSqrt.status}: ${arSqrt.answer}`);
  assert.ok(isValidProofCertificate(arSqrt.proofCertificate));
  assert.ok(arSqrt.answer.includes('12'), `Expected 12 in "${arSqrt.answer}"`);
  assert.ok(arSqrt.answer.includes('ج-ذ-ر'), `Expected Arabic Root-Algebra ج-ذ-ر in "${arSqrt.answer}"`);

  const arPrimes = await runMizan('مجموع الأعداد الأولية بين 10 و 30', state);
  assert.equal(arPrimes.status, 'DEDUCED', `Got ${arPrimes.status}: ${arPrimes.answer}`);
  assert.ok(isValidProofCertificate(arPrimes.proofCertificate));
  assert.ok(arPrimes.answer.includes('112'), `Expected 112 in "${arPrimes.answer}"`);
  assert.ok(arPrimes.answer.includes('ج-م-ع'), `Expected Arabic Root-Algebra ج-م-ع in "${arPrimes.answer}"`);
  assert.ok(arPrimes.answer.includes('أ-و-ل'), `Expected Arabic Root-Algebra أ-و-ل in "${arPrimes.answer}"`);
});

test('Breakthrough 2: DSR Multi-Step Helper Synthesis + CEGIS Counterexample-Guided Repair + Permanent Offline Banking', async () => {
  const feedbacks: Array<string | undefined> = [];
  let providerCalls = 0;

  const cegisProvider: AutoformalizerProvider = async (req) => {
    providerCalls++;
    feedbacks.push(req.repairFeedback);
    if (providerCalls === 1) {
      // Attempt 1: deliberately buggy leap-year predicate (forgets 100/400 rule!)
      return {
        kind: 'MULTI_STEP_PROGRAM',
        helpers: [
          {
            name: 'isLeap',
            params: ['y'],
            bodyProgram: 'eq(mod(y, 4), 0)',
            witnesses: [
              { args: [2000], expected: 'true' },
              { args: [1900], expected: 'false' },
            ],
          },
        ],
        program: 'count(filter(isLeap, range(2000, 2050)))',
      };
    }
    // Attempt 2: repaired Gregorian leap-year helper using CEGIS counterexample feedback
    return {
      kind: 'MULTI_STEP_PROGRAM',
      helpers: [
        {
          name: 'isLeap',
          params: ['y'],
          bodyProgram: 'or(eq(mod(y, 400), 0), and(eq(mod(y, 4), 0), neq(mod(y, 100), 0)))',
          witnesses: [
            { args: [2000], expected: 'true' },
            { args: [1900], expected: 'false' },
            { args: [2024], expected: 'true' },
          ],
        },
      ],
      program: 'count(filter(isLeap, range(2000, 2050)))',
    };
  };

  const s0 = await createMizanEngineState(['general']);
  const r1 = await runMizan('how many leap years occur between 2000 and 2050?', s0, {
    autoformalizerProvider: cegisProvider,
  });

  assert.equal(r1.status, 'DEDUCED', `Expected DEDUCED after CEGIS repair, got ${r1.status}: ${r1.answer}`);
  assert.ok(isValidProofCertificate(r1.proofCertificate));
  assert.ok(r1.answer.startsWith('13'), `Expected 13 leap years in 2000..2050, got: ${r1.answer}`);
  assert.equal(providerCalls, 2, 'Expected exactly 2 calls (buggy attempt + CEGIS repaired attempt)');
  assert.equal(feedbacks[0], undefined);
  assert.ok(
    feedbacks[1]?.includes('CEGIS counterexample') && feedbacks[1]?.includes('1900'),
    `Expected CEGIS counterexample referencing 1900, got: ${feedbacks[1]}`
  );

  // Verify the helper was permanently banked as a FUNCTION skill with origin AUTOFORMALIZER
  const banked = r1.newState.discourseState.situationState?.learnedSkills?.find(
    (sk) => sk.kind === 'FUNCTION' && sk.name === 'isLeap'
  );
  assert.ok(banked, 'Expected isLeap helper to be permanently banked in learnedSkills');
  assert.equal(banked.origin, 'AUTOFORMALIZER');

  // Turn 2: call isLeap OFFLINE with 0 additional API calls!
  const r2 = await runMizan('isLeap of 2024', r1.newState, {
    autoformalizerProvider: cegisProvider,
  });
  assert.equal(r2.status, 'DEDUCED', `Expected offline isLeap(2024) = true, got ${r2.status}: ${r2.answer}`);
  assert.ok(isValidProofCertificate(r2.proofCertificate));
  assert.ok(r2.answer.includes('Yes (true)'), `Got: ${r2.answer}`);
  assert.equal(providerCalls, 2, 'Banked helper must execute OFFLINE with 0 extra API calls!');
});

test('Breakthrough 3: Stitch + Babble Cross-Task AST Anti-Unification Sleep Compression (/sleep)', async () => {
  let state = await createMizanEngineState(['general']);

  // Solve 3 related verified tasks so verifiedLambdaHistory accumulates repeating structure
  const q1 = await runMizan('sum of primes from 1 to 20', state);
  assert.equal(q1.status, 'DEDUCED');
  state = q1.newState;

  const q2 = await runMizan('sum of primes from 1 to 50', state);
  assert.equal(q2.status, 'DEDUCED');
  state = q2.newState;

  const q3 = await runMizan('sum of primes from 10 to 30', state);
  assert.equal(q3.status, 'DEDUCED');
  state = q3.newState;

  // Trigger /sleep compression
  const sleepRes = await runMizan('/sleep', state);
  assert.equal(sleepRes.status, 'VERIFIED', `Expected VERIFIED from /sleep, got ${sleepRes.status}: ${sleepRes.answer}`);
  assert.ok(isValidProofCertificate(sleepRes.proofCertificate));
  assert.ok(sleepRes.answer.includes('abs_1'), `Expected discovered abstraction abs_1 in: ${sleepRes.answer}`);

  const sleepSkills = (sleepRes.newState.discourseState.situationState?.learnedSkills ?? []).filter(
    (s) => s.origin === 'STITCH_SLEEP'
  );
  assert.ok(sleepSkills.length >= 1, 'Expected at least 1 STITCH_SLEEP skill promoted after /sleep');

  // Verify the discovered abstraction abs_1 is immediately callable offline!
  const abs1 = sleepSkills[0];
  if (abs1.params.length === 2) {
    const callAbs = await runMizan(`${abs1.name} of 1 and 10`, sleepRes.newState);
    assert.equal(callAbs.status, 'DEDUCED', `Expected DEDUCED calling ${abs1.name}, got ${callAbs.status}: ${callAbs.answer}`);
    assert.ok(isValidProofCertificate(callAbs.proofCertificate));
    assert.ok(callAbs.answer.startsWith('17'), `Expected sum of primes 1..10 = 17, got: ${callAbs.answer}`);
  } else if (abs1.params.length === 1) {
    const callAbs = await runMizan(`${abs1.name} of 10`, sleepRes.newState);
    assert.equal(callAbs.status, 'DEDUCED', `Expected DEDUCED calling ${abs1.name}, got ${callAbs.status}: ${callAbs.answer}`);
    assert.ok(isValidProofCertificate(callAbs.proofCertificate));
  }
});



