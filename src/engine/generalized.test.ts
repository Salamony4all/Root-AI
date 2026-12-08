import test from 'node:test';
import assert from 'node:assert/strict';

import { DEFAULT_LEXICON } from './lexicon';
import { ProofCache, runVerificationPipeline } from './proof';
import { VerifiedFactStore } from './factStore';
import { computeInferenceClosure, DEFAULT_HORN_RULES } from './generalReasoner';
import { discoverInductiveRules } from './reasoner';
import { runSymbolicQA } from './synthesizer';
import { linearizeAllModes } from './nlg';
import { compileEnglishToArabicIR, runUxBridgePipeline } from './uxBridge';
import { verifySentence } from './verifier';

test('Upgrade 1a: Nominal IS-A verifier enforces Nom + Gender agreement and HALTs mismatches', async () => {
  const r1 = verifySentence('الطَّالِبُ إِنْسَانٌ', DEFAULT_LEXICON);
  assert.equal(r1.status, 'VERIFIED');
  assert.equal(r1.winner?.order, 'NOMINAL_IS_A');
  assert.equal(r1.winner?.clauseType, 'IS_A');
  assert.equal(r1.winner?.verb.root, 'IS_A');

  const r2 = verifySentence('مُوسَى طَالِبٌ', DEFAULT_LEXICON);
  assert.equal(r2.status, 'VERIFIED');
  assert.equal(r2.winner?.order, 'NOMINAL_IS_A');

  // Gender mismatch: Salma (F) + طَالِبٌ (M) -> HALT
  const badGender = verifySentence('سَلْمَى طَالِبٌ', DEFAULT_LEXICON);
  assert.equal(badGender.status, 'HALT');

  // Case mismatch: Accusative predicate الطَّالِبُ إِنْسَانًا -> HALT
  const badCase = verifySentence('الطَّالِبُ إِنْسَانًا', DEFAULT_LEXICON);
  assert.equal(badCase.status, 'HALT');
});

test('Upgrade 1b: Prepositional IN verifier enforces Genitive / diptote agreement after فِي', async () => {
  const r1 = verifySentence('مُوسَى فِي مَسْقَطَ', DEFAULT_LEXICON);
  assert.equal(r1.status, 'VERIFIED');
  assert.equal(r1.winner?.order, 'PREP_IN');
  assert.equal(r1.winner?.clauseType, 'IN');
  assert.equal(r1.winner?.verb.root, 'IN');

  const r2 = verifySentence('مَسْقَطُ فِي عُمَانَ', DEFAULT_LEXICON);
  assert.equal(r2.status, 'VERIFIED');
  assert.equal(r2.winner?.order, 'PREP_IN');

  // Nominative location after فِي (مَسْقَطُ) must HALT!
  const badGen = verifySentence('مُوسَى فِي مَسْقَطُ', DEFAULT_LEXICON);
  assert.equal(badGen.status, 'HALT');
});

test('Upgrade 1c: Negation Guard parses لَمْ clauses and triggers CONTRADICTION HALT on conflict', async () => {
  const cache = new ProofCache();
  const store = new VerifiedFactStore();

  // Verify negated clause alone
  const negRun = await runVerificationPipeline('لَمْ يَضْرِبْ الطَّالِبُ عِيسَى', DEFAULT_LEXICON, cache);
  assert.equal(negRun.verification.status, 'VERIFIED');
  assert.equal(negRun.verification.winner?.order, 'NEG_VSO');
  assert.equal(negRun.verification.winner?.polarity, 'NEGATIVE');
  assert.equal(negRun.verification.winner?.verb.root, 'ض-ر-ب');

  // Commit positive fact first
  const posRun = await runVerificationPipeline('ضَرَبَ الطَّالِبُ عِيسَى', DEFAULT_LEXICON, cache);
  assert.equal(posRun.verification.status, 'VERIFIED');
  const posCommit = store.commit(posRun);
  assert.equal(posCommit.committed, true);

  // Attempting to commit the contradicting negation triggers explicit CONTRADICTION HALT!
  const negCommit = store.commit(negRun);
  assert.equal(negCommit.committed, false);
  assert.equal(negCommit.contradiction, true);
  assert.match(negCommit.reason ?? '', /CONTRADICTION HALT/);
});

test('Upgrade 2a: Ontology IS_A and Spatial IN transitive inheritance closure & queries', async () => {
  const cache = new ProofCache();
  const store = new VerifiedFactStore();

  for (const s of [
    'مُوسَى طَالِبٌ',
    'الطَّالِبُ إِنْسَانٌ',
    'مُوسَى فِي مَسْقَطَ',
    'مَسْقَطُ فِي عُمَانَ',
  ]) {
    const run = await runVerificationPipeline(s, DEFAULT_LEXICON, cache);
    assert.equal(run.verification.status, 'VERIFIED', `Failed to verify ${s}`);
    assert.equal(store.commit(run).committed, true);
  }

  const closure = await computeInferenceClosure(store.getAll(), DEFAULT_HORN_RULES, DEFAULT_LEXICON);
  assert.ok(
    closure.derivedFacts.some((d) => d.verbRoot === 'IS_A' && d.sentence === 'مُوسَى إِنْسَانٌ'),
    'Expected IS_A inheritance: مُوسَى إِنْسَانٌ'
  );
  assert.ok(
    closure.derivedFacts.some((d) => d.verbRoot === 'IN' && d.sentence === 'مُوسَى فِي عُمَانَ'),
    'Expected IN transitivity: مُوسَى فِي عُمَانَ'
  );

  // Query: هَلْ مُوسَى إِنْسَانٌ؟
  const isHumanQA = await runSymbolicQA(
    'هَلْ مُوسَى إِنْسَانٌ؟',
    store.getAll(),
    DEFAULT_LEXICON,
    DEFAULT_HORN_RULES
  );
  assert.equal(isHumanQA.reasoning.status, 'DEDUCED');
  assert.equal(isHumanQA.answers[0].displayAnswer, 'نَعَمْ، مُوسَى إِنْسَانٌ');
  assert.equal(isHumanQA.answers[0].parentFacts.length, 2);

  // Query: أَيْنَ مُوسَى؟
  const whereQA = await runSymbolicQA(
    'أَيْنَ مُوسَى؟',
    store.getAll(),
    DEFAULT_LEXICON,
    DEFAULT_HORN_RULES
  );
  assert.equal(whereQA.reasoning.status, 'DEDUCED');
  assert.ok(whereQA.answers.some((a) => a.generatedSentence === 'مُوسَى فِي مَسْقَطَ'));
  assert.ok(whereQA.answers.some((a) => a.generatedSentence === 'مُوسَى فِي عُمَانَ'));
});

test('Upgrade 2b: Zero-LLM Inductive Pattern Miner discovers & Gatekeeper-seals Horn rules', async () => {
  const cache = new ProofCache();
  const store = new VerifiedFactStore();

  // Seed 2 co-occurring ground pairs for (ض-ر-ب) ∧ (أ-ذ-ى):
  // Pair 1: (سَلْمَى, مُوسَى), Pair 2: (الطَّالِبُ, عِيسَى)
  for (const s of [
    'ضَرَبَتْ سَلْمَى مُوسَى',
    'أَذَتْ سَلْمَى مُوسَى',
    'ضَرَبَ الطَّالِبُ عِيسَى',
    'أَذَى الطَّالِبُ عِيسَى',
  ]) {
    const run = await runVerificationPipeline(s, DEFAULT_LEXICON, cache);
    assert.equal(run.verification.status, 'VERIFIED', `Expected VERIFIED for ${s}`);
    assert.equal(store.commit(run).committed, true);
  }

  const mined = await discoverInductiveRules(
    store.getAll(),
    DEFAULT_HORN_RULES,
    DEFAULT_LEXICON,
    2
  );

  const strikeToHarm = mined.find(
    (c) => c.premiseRoot === 'ض-ر-ب' && c.consequentRoot === 'أ-ذ-ى'
  );
  assert.ok(strikeToHarm, 'Expected miner to discover ض-ر-ب ⇒ أ-ذ-ى with support=2');
  assert.equal(strikeToHarm.support, 2);
  assert.equal(strikeToHarm.confidence, 1);
  assert.equal(strikeToHarm.gatekeeper.status, 'ACCEPTED');
  assert.ok(strikeToHarm.gatekeeper.rule?.ruleHash?.length === 64);
});

test('Upgrade 3: Deterministic Fluency Linearizer synthesizes Causal Anaphora & Participial modes', async () => {
  const cache = new ProofCache();
  const store = new VerifiedFactStore();

  // 1. Verbal Horn entailment (R1: كَتَبَ -> عَلِمَ)
  const writeRun = await runVerificationPipeline('كَتَبَ الطَّالِبُ الدَّرْسَ', DEFAULT_LEXICON, cache);
  store.commit(writeRun);

  const knowQA = await runSymbolicQA(
    'مَنْ عَلِمَ الدَّرْسَ؟',
    store.getAll(),
    DEFAULT_LEXICON,
    DEFAULT_HORN_RULES
  );
  assert.equal(knowQA.reasoning.status, 'DEDUCED');
  const modes = linearizeAllModes(knowQA.answers[0], DEFAULT_LEXICON);

  assert.equal(modes.neutral.arabicText, 'عَلِمَ الطَّالِبُ الدَّرْسَ');
  assert.equal(modes.causal.arabicText, 'عَلِمَ الطَّالِبُ الدَّرْسَ لِأَنَّهُ كَتَبَهُ');
  assert.equal(modes.causal.englishText, 'Because the student wrote the lesson, he knows it.');
  assert.ok(modes.causal.anaphora.length >= 2);
  assert.equal(modes.participial.arabicText, 'الدَّرْسُ مَعْلُومٌ');
  assert.equal(modes.participial.englishText, 'The lesson is known.');

  // 2. Direct strike fact -> Participial state: مُوسَى مَضْرُوبٌ / "Musa is struck."
  const strikeRun = await runVerificationPipeline('ضَرَبَتْ سَلْمَى مُوسَى', DEFAULT_LEXICON, cache);
  store.commit(strikeRun);
  const strikeQA = await runSymbolicQA(
    'مَنْ ضَرَبَ مُوسَى؟',
    store.getAll(),
    DEFAULT_LEXICON,
    DEFAULT_HORN_RULES
  );
  const strikeModes = linearizeAllModes(strikeQA.answers[0], DEFAULT_LEXICON);
  assert.equal(strikeModes.participial.arabicText, 'مُوسَى مَضْرُوبٌ');
  assert.equal(strikeModes.participial.englishText, 'Musa is struck.');
});

test('Upgrade 4: Extended EN-AR UX Bridge handles IS-A, IN, Negation, multi-hop queries, and NLG', async () => {
  const cache = new ProofCache();
  const store = new VerifiedFactStore();

  const onCommitVerifiedRun = (run: Awaited<ReturnType<typeof runVerificationPipeline>>) => {
    const res = store.commit(run);
    return {
      committedFact: res.fact,
      updatedFacts: store.getAll(),
      contradiction: res.contradiction,
      contradictionReason: res.reason,
    };
  };

  // Verify English Ingress compilations
  assert.equal(compileEnglishToArabicIR('Musa is a student', DEFAULT_LEXICON).arabicIR, 'مُوسَى طَالِبٌ');
  assert.equal(
    compileEnglishToArabicIR('The student is a human', DEFAULT_LEXICON).arabicIR,
    'الطَّالِبُ إِنْسَانٌ'
  );
  assert.equal(
    compileEnglishToArabicIR('Musa is in Muscat', DEFAULT_LEXICON).arabicIR,
    'مُوسَى فِي مَسْقَطَ'
  );
  assert.equal(
    compileEnglishToArabicIR('Muscat is in Oman', DEFAULT_LEXICON).arabicIR,
    'مَسْقَطُ فِي عُمَانَ'
  );
  assert.equal(
    compileEnglishToArabicIR('Musa did not strike Isa', DEFAULT_LEXICON).arabicIR,
    'لَمْ يَضْرِبْ مُوسَى عِيسَى'
  );

  // Run statements through the full EN -> AR Core -> EN pipeline
  for (const stmt of [
    'Musa is a student',
    'The student is a human',
    'Musa is in Muscat',
    'Muscat is in Oman',
    'The student struck Isa',
  ]) {
    const res = await runUxBridgePipeline({
      englishInput: stmt,
      corpus: DEFAULT_LEXICON,
      proofCache: cache,
      facts: store.getAll(),
      rules: DEFAULT_HORN_RULES,
      onCommitVerifiedRun,
    });
    assert.equal(res.egress.status, 'VERIFIED', `Expected VERIFIED for "${stmt}"`);
  }

  // Multi-hop IS-A query with Causal Anaphora NLG
  const humanQ = await runUxBridgePipeline({
    englishInput: 'Is Musa a human?',
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: store.getAll(),
    rules: DEFAULT_HORN_RULES,
  });
  assert.equal(humanQ.egress.status, 'DEDUCED');
  assert.equal(humanQ.egress.arabicCoreOutput, 'نَعَمْ، مُوسَى إِنْسَانٌ');
  assert.equal(
    humanQ.egress.nlgByMode?.causal.englishText,
    'Because Musa is a student and the student is a human, he is a human.'
  );

  // Multi-hop Spatial query: Where is Musa?
  const whereQ = await runUxBridgePipeline({
    englishInput: 'Where is Musa?',
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: store.getAll(),
    rules: DEFAULT_HORN_RULES,
  });
  assert.equal(whereQ.egress.status, 'DEDUCED');
  assert.equal(
    whereQ.egress.nlgByMode?.causal.englishText,
    'Because Musa is in Muscat and Muscat is in Oman, he is in Oman.'
  );

  // Contradiction HALT via English Negation
  const negConflict = await runUxBridgePipeline({
    englishInput: 'The student did not strike Isa',
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: store.getAll(),
    rules: DEFAULT_HORN_RULES,
    onCommitVerifiedRun,
  });
  assert.equal(negConflict.egress.status, 'HALTED');
  assert.equal(negConflict.egress.contradictionHalt, true);
});
