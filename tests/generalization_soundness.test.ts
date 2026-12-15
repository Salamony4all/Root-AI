import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';

import {
  createMizanEngineState,
  runMizan,
  type MizanEngineState,
} from '../src/engine/mizanCore';
import {
  isValidProofCertificate,
  mintProofCertificate,
  type ProofCertificate,
} from '../src/engine/proofCertificate';
import { runSealedFluencyLoop } from '../src/engine/fluencyLoop';
import { DEFAULT_LEXICON } from '../src/engine/lexicon';
import { buildDictionaryEnrichedCorpus } from '../src/engine/dictionary';
import {
  getOrBuildLexiconIndex,
  validateAndImportBulkRootPack,
} from '../src/engine/lexiconIndex';
import { disambiguateUnvoweledSentence } from '../src/engine/unvoweledBeam';

// ============================================================================
// PHASE 4 MANDATORY GATES: GENERALIZATION, SOUNDNESS, TCB & OOD MSA LATENCY
// ============================================================================

async function createSession() {
  let state: MizanEngineState = await createMizanEngineState(['general']);
  return {
    async run(input: string) {
      const res = await runMizan(input, state);
      state = res.newState;
      return res;
    },
  };
}

function loadFullOodCorpus() {
  let corpus = buildDictionaryEnrichedCorpus(DEFAULT_LEXICON);
  const rootsPath = fileURLToPath(
    new URL('../public/data/v6-roots.pack.json', import.meta.url)
  );
  const nounsPath = fileURLToPath(
    new URL('../public/data/v6-nouns-10k.pack.json', import.meta.url)
  );
  const rImp = validateAndImportBulkRootPack(readFileSync(rootsPath, 'utf8'), corpus);
  assert.equal(rImp.valid, true, `Failed to import v6-roots pack: ${rImp.errors.join('; ')}`);
  corpus = rImp.corpus!;
  const nImp = validateAndImportBulkRootPack(readFileSync(nounsPath, 'utf8'), corpus);
  assert.equal(nImp.valid, true, `Failed to import v6-nouns-10k pack: ${nImp.errors.join('; ')}`);
  corpus = nImp.corpus!;
  // Warm static lexicon index once (mirrors app startup)
  getOrBuildLexiconIndex(corpus);
  return corpus;
}

// ----------------------------------------------------------------------------
// 1. ZERO-HALLUCINATION / SOUNDNESS & STRICT TCB GATES
// ----------------------------------------------------------------------------

test('GATE 1A (Soundness): "Why does ice float on water?" HALTs with UNGROUNDED_PREDICATE and never defaults to ع-ل-م', async () => {
  const session = await createSession();
  const res = await session.run('Why does ice float on water?');

  assert.equal(res.status, 'HALT', `Expected HALT, got ${res.status}: ${res.answer}`);
  assert.equal(res.haltCategory, 'UNGROUNDED_PREDICATE');
  assert.ok(
    (res.ungroundedTokens ?? []).some((t) => t.toLowerCase().includes('float')),
    `Expected ungroundedTokens to include "float", got: ${JSON.stringify(res.ungroundedTokens)}`
  );
  assert.equal(res.proofCertificate, undefined, 'HALT must never carry a ProofCertificate');
  assert.ok(
    !res.answer.includes('ع-ل-م'),
    `Answer must never silently anchor to ع-ل-م: ${res.answer}`
  );
  assert.ok(
    !(res.restoredArabic ?? '').includes('ع-ل-م'),
    `Restored Arabic must never silently anchor to ع-ل-م: ${res.restoredArabic}`
  );
});

test('GATE 1B (Soundness): "All mammals breathe air." never fabricates ع-ل-م for "breathe"', async () => {
  const session = await createSession();
  const res = await session.run('All mammals breathe air.');

  assert.ok(
    !res.answer.includes('ع-ل-م'),
    `Answer must not fabricate ع-ل-م for "breathe": ${res.answer}`
  );
  const sit = res.newState.discourseState.situationState;
  const serializedRules = JSON.stringify({
    universalRules: sit?.universalRules ?? [],
    irRules: sit?.irRules ?? [],
  });
  assert.ok(
    !serializedRules.includes('ع-ل-م'),
    `Stored universal/IR rules must never fabricate ع-ل-م: ${serializedRules}`
  );
  if (res.status === 'VERIFIED' || res.status === 'DEDUCED') {
    assert.ok(
      isValidProofCertificate(res.proofCertificate),
      'Any VERIFIED/DEDUCED response must carry a valid TCB ProofCertificate'
    );
  }
});

test('GATE 1C (Strict TCB): ProofCertificate brand prevents forgery outside TCB', async () => {
  const forged = {
    kind: 'SYNTAX_VERIFICATION',
    derivationSteps: [
      { stepId: 'fake-1', rule: 'FORGED', inputs: ['x'], output: 'y' },
    ],
    groundedReferences: ['F1'],
    digest: 'a'.repeat(64),
    mintedAtIso: new Date().toISOString(),
  } as unknown as ProofCertificate;

  assert.equal(
    isValidProofCertificate(forged),
    false,
    'Plain objects masquerading as ProofCertificate must be rejected by runtime TCB guard'
  );

  const genuine = await mintProofCertificate({
    kind: 'HORN_DEDUCTION',
    derivationSteps: [
      { stepId: 'step-1', rule: 'R1', inputs: ['F1'], output: 'D1' },
    ],
    groundedReferences: ['F1', 'R1'],
  });

  assert.equal(isValidProofCertificate(genuine), true);
  assert.match(genuine.digest, /^[0-9a-f]{64}$/);
  assert.ok(genuine.derivationSteps.length >= 1);
});

test('GATE 1D (Fluency Proof-Gating & Zero Language Bleed): fluencyLoop cannot invent links or inject English into Arabic', async () => {
  const bridgeCheck = await runSealedFluencyLoop({
    language: 'EN',
    intent: 'RELATIONAL_BRIDGE',
    userPrompt: 'Why does ice float on water?',
    rawDraft: '',
    primaryConcept: {
      term: 'ice',
      arabicSurface: 'الجليد',
      root: 'ج-ل-د',
    },
    secondaryConcept: {
      term: 'water',
      arabicSurface: 'الماء',
      root: 'م-و-ه',
    },
  });

  assert.equal(
    bridgeCheck.finalText.trim(),
    '',
    `Unverified relational bridge with no grounded facts must not invent tautological prose, got: ${bridgeCheck.finalText}`
  );

  const cohesiveAr = await runSealedFluencyLoop({
    language: 'AR',
    intent: 'FACT_COMMIT',
    userPrompt: 'كتب الطالب الدرس',
    rawDraft: 'كَتَبَ الطَّالِبُ الدَّرْسَ. عَلِمَ الطَّالِبُ الدَّرْسَ.',
  });
  assert.ok(
    !/\b(Moreover|Specifically|Furthermore|Therefore|However)\b/i.test(cohesiveAr.finalText),
    `Arabic cohesion output must never inject English connectors: ${cohesiveAr.finalText}`
  );
});

test('GATE 1E (Quarantine): /neural is quarantined outside the TCB with no ProofCertificate', async () => {
  const session = await createSession();
  const res = await session.run('/neural الطالب');

  assert.equal(res.quarantined, true, 'Neural transformer output must be explicitly quarantined');
  assert.equal(res.proofCertificate, undefined, 'Quarantined neural output must never carry a ProofCertificate');
  assert.equal(res.newState.facts.length, 0, 'Quarantined neural path must not commit facts into the KB');
});

// ----------------------------------------------------------------------------
// 2. PARAPHRASE & CROSS-SPINE GENERALIZATION GATES
// ----------------------------------------------------------------------------

test('GATE 2A (Quantifier + Comparative Generalization): Every prime > 2 is odd → Is 17 odd? ⇒ DEDUCED', async () => {
  const session = await createSession();
  const r1 = await session.run('Every prime greater than 2 is odd.');
  assert.equal(r1.status, 'VERIFIED', `Expected rule VERIFIED, got ${r1.status}: ${r1.answer}`);
  assert.ok(isValidProofCertificate(r1.proofCertificate));

  const r2 = await session.run('17 is a prime greater than 2.');
  assert.equal(r2.status, 'VERIFIED', `Expected fact VERIFIED, got ${r2.status}: ${r2.answer}`);
  assert.ok(isValidProofCertificate(r2.proofCertificate));

  const r3 = await session.run('Is 17 odd?');
  assert.equal(r3.status, 'DEDUCED', `Expected DEDUCED, got ${r3.status}: ${r3.answer}`);
  assert.match(r3.answer, /\byes\b/i);
  assert.match(r3.answer, /\b17\b/);
  assert.match(r3.answer, /\bodd\b/i);
  assert.ok(isValidProofCertificate(r3.proofCertificate), 'DEDUCED must carry a valid ProofCertificate');
  assert.ok(r3.proofCertificate!.derivationSteps.length >= 1, 'Expected non-empty derivation steps');
});

test('GATE 2B (Unseen Structural Paraphrase): Each integer > 10 is large → Is 25 large? ⇒ DEDUCED', async () => {
  const session = await createSession();
  const r1 = await session.run('Each integer greater than 10 is large.');
  assert.equal(r1.status, 'VERIFIED', `Expected rule VERIFIED, got ${r1.status}: ${r1.answer}`);
  assert.ok(isValidProofCertificate(r1.proofCertificate));

  const r2 = await session.run('25 is an integer greater than 10.');
  assert.equal(r2.status, 'VERIFIED', `Expected fact VERIFIED, got ${r2.status}: ${r2.answer}`);
  assert.ok(isValidProofCertificate(r2.proofCertificate));

  const r3 = await session.run('Is 25 large?');
  assert.equal(r3.status, 'DEDUCED', `Expected DEDUCED, got ${r3.status}: ${r3.answer}`);
  assert.match(r3.answer, /\byes\b/i);
  assert.match(r3.answer, /\b25\b/);
  assert.match(r3.answer, /\blarge\b/i);
  assert.ok(isValidProofCertificate(r3.proofCertificate));
});

test('GATE 2C (Unified Store Horn Closure & Pure Arabic NLG): كتب الطالب الدرس → هل يعلم الطالب الدرس؟ ⇒ DEDUCED (R1)', async () => {
  const session = await createSession();
  const r1 = await session.run('كتب الطالب الدرس');
  assert.equal(r1.status, 'VERIFIED', `Expected VERIFIED, got ${r1.status}: ${r1.answer}`);
  assert.ok(isValidProofCertificate(r1.proofCertificate));
  assert.ok(
    !/\b(Moreover|Specifically|Furthermore|However|Therefore)\b/i.test(r1.answer),
    `Arabic verification answer must not contain English connectors: ${r1.answer}`
  );

  const r2 = await session.run('هل يعلم الطالب الدرس؟');
  assert.equal(r2.status, 'DEDUCED', `Expected DEDUCED via R1, got ${r2.status}: ${r2.answer}`);
  assert.ok(isValidProofCertificate(r2.proofCertificate));
  assert.match(r2.answer, /نَعَمْ/);
  assert.match(r2.answer, /R1/);
  assert.ok(
    !/\b(Moreover|Specifically|Furthermore|Yes|No|Because|However)\b/i.test(r2.answer),
    `Arabic deduction answer must be strictly Arabic-only (zero English connectors): ${r2.answer}`
  );
  assert.ok(
    r2.proofCertificate!.groundedReferences.includes('R1'),
    `Expected ProofCertificate to reference Horn rule R1, got: ${JSON.stringify(r2.proofCertificate!.groundedReferences)}`
  );
});

test('GATE 2D (Exact BigInt Arithmetic via Canonical IR): "Calculate 2^64 + 15!" + paraphrases', async () => {
  // Exact BigInt ground truth: 2^64 = 18446744073709551616, 15! = 1307674368000
  const expectedExact = String(2n ** 64n + 1307674368000n);
  assert.equal(expectedExact, '18446745381383919616');

  for (const prompt of ['Calculate 2^64 + 15!', 'What is 2^64 + 15!?', 'احسب 2^64 + 15!']) {
    const session = await createSession();
    const res = await session.run(prompt);
    assert.equal(res.status, 'DEDUCED', `Prompt "${prompt}" failed: ${res.status} (${res.answer})`);
    assert.ok(
      res.answer.includes(expectedExact),
      `Prompt "${prompt}" expected exact BigInt ${expectedExact}, got: ${res.answer}`
    );
    assert.ok(isValidProofCertificate(res.proofCertificate), `Missing ProofCertificate for "${prompt}"`);
    assert.ok(res.proofCertificate!.derivationSteps.length >= 1);
  }
});

test('GATE 2E (Multi-Clause Word Problem with Intra-Sentential "it" Anaphora): exact dimensional solution', async () => {
  const session = await createSession();
  const res = await session.run(
    'If a train travels 60 km per hour for 2.5 hours, how far does it travel?'
  );
  assert.equal(res.status, 'DEDUCED', `Expected DEDUCED, got ${res.status}: ${res.answer}`);
  assert.match(res.answer, /\btrain\b/i);
  assert.match(res.answer, /\b150\b/);
  assert.match(res.answer, /\bkm\b/i);
  assert.ok(isValidProofCertificate(res.proofCertificate));
  assert.ok(
    res.proofCertificate!.derivationSteps.some((s) => s.rule === 'ANAPHORA_RESOLUTION'),
    'Expected ANAPHORA_RESOLUTION step in ProofCertificate'
  );
});

// ----------------------------------------------------------------------------
// 3. OOD ARABIC GENERALIZATION & LATENCY GATES (< 50 ms)
// ----------------------------------------------------------------------------

test('GATE 3 (Algebraic Arabic FST Generalization & < 50 ms OOD Latency)', () => {
  const corpus = loadFullOodCorpus();

  // 3A. Productive feminine derivation (ـة): المهندسة & المعلمة
  const fem1 = disambiguateUnvoweledSentence('تعمل المهندسة في الشركة', corpus);
  assert.equal(fem1.status, 'DISAMBIGUATED', `Expected DISAMBIGUATED for المهندسة, got ${fem1.status}`);
  assert.equal(fem1.restoredVocalization, 'تَعْمَلُ الْمُهَنْدِسَةُ فِي الشَّرِكَةِ');

  const fem2 = disambiguateUnvoweledSentence('تعمل المعلمة في المدرسة', corpus);
  assert.equal(fem2.status, 'DISAMBIGUATED', `Expected DISAMBIGUATED for المعلمة, got ${fem2.status}`);
  assert.equal(fem2.restoredVocalization, 'تَعْمَلُ الْمُعَلِّمَةُ فِي الْمَدْرَسَةِ');

  // 3B. Hamzated jussive (مجزوم) under لم: لم يقرأ
  const juss = disambiguateUnvoweledSentence('لم يقرأ الطلاب الكتب', corpus);
  assert.equal(juss.status, 'DISAMBIGUATED', `Expected DISAMBIGUATED for لم يقرأ, got ${juss.status}`);
  assert.equal(juss.restoredVocalization, 'لَمْ يَقْرَأْ الطُّلَّابُ الْكُتُبَ');

  // 3C. Hollow Form IV active participle (مُفِيدٌ, rejecting *مَفِيدٌ / *مَفْيَدٌ) + relative clause
  const tRel0 = performance.now();
  const rel = disambiguateUnvoweledSentence('الكتاب الذي قرأه الطالب مفيد', corpus);
  const relMs = performance.now() - tRel0;

  assert.equal(rel.status, 'DISAMBIGUATED', `Expected DISAMBIGUATED for relative clause, got ${rel.status}`);
  assert.equal(rel.restoredVocalization, 'الْكِتَابُ الَّذِي قَرَأَهُ الطَّالِبُ مُفِيدٌ');
  assert.ok(
    !rel.restoredVocalization!.includes('مَفِيد') && !rel.restoredVocalization!.includes('مَفْيَد'),
    `Must reject ill-formed hollow participle: ${rel.restoredVocalization}`
  );
  assert.ok(
    relMs < 50,
    `5-word OOD relative clause disambiguation took ${relMs.toFixed(2)} ms (must be < 50 ms)`
  );

  // 3D. OOD HALT fast fail (< 50 ms): سافر أخي إلى بغداد أمس
  const tHalt0 = performance.now();
  const oodHalt = disambiguateUnvoweledSentence('سافر أخي إلى بغداد أمس', corpus);
  const haltMs = performance.now() - tHalt0;

  assert.equal(oodHalt.status, 'HALT', `Expected HALT on OOD sentence, got ${oodHalt.status}`);
  assert.ok(
    haltMs < 50,
    `5-word OOD HALT took ${haltMs.toFixed(2)} ms (must be < 50 ms)`
  );

  // 3E. Median latency across multi-word unvoweled OOD MSA sentences (< 50 ms)
  const oodProbes = [
    'تعمل المهندسة في الشركة',
    'تعمل المعلمة في المدرسة',
    'لم يقرأ الطلاب الكتب',
    'الكتاب الذي قرأه الطالب مفيد',
    'قرأ الطالب كتابا قديما في المكتبة',
    'سافر أخي إلى بغداد أمس',
  ];
  const timings: number[] = [];
  for (const s of oodProbes) {
    const t0 = performance.now();
    disambiguateUnvoweledSentence(s, corpus);
    timings.push(performance.now() - t0);
  }
  const sorted = [...timings].sort((a, b) => a - b);
  const medianMs = sorted[Math.floor(sorted.length / 2)];
  assert.ok(
    medianMs < 50,
    `Median OOD latency ${medianMs.toFixed(2)} ms exceeded 50 ms budget (timings: ${timings.map((x) => x.toFixed(1)).join(', ')} ms)`
  );
});
