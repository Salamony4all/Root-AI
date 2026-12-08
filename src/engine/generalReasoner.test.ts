import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_LEXICON } from './lexicon';
import { ProofCache, runVerificationPipeline, sha256Hex } from './proof';
import { VerifiedFactStore } from './factStore';
import {
  computeInferenceClosure,
  DEFAULT_HORN_RULES,
  HornRule,
} from './generalReasoner';
import { runSymbolicQA } from './synthesizer';

test('Forward chaining derives multi-hop entailments (ط-ل-ب -> د-ر-س -> ع-ل-م) with self-verification and SHA-256 proofs', async () => {
  const store = new VerifiedFactStore();
  const cache = new ProofCache();

  // Commit "طَلَبَ الطَّالِبُ الدَّرْسَ" (Student sought the lesson)
  const seekRun = await runVerificationPipeline('طَلَبَ الطَّالِبُ الدَّرْسَ', DEFAULT_LEXICON, cache);
  assert.equal(seekRun.verification.status, 'VERIFIED');
  store.commit(seekRun);

  const closure = await computeInferenceClosure(store.getAll(), DEFAULT_HORN_RULES, DEFAULT_LEXICON);
  // Hop 1 via R3: دَرَسَ الطَّالِبُ الدَّرْسَ
  const studied = closure.derivedFacts.find((d) => d.verbRoot === 'د-ر-س');
  assert.ok(studied);
  assert.equal(studied.depth, 1);
  assert.equal(studied.ruleId, 'R3');
  assert.equal(studied.sentence, 'دَرَسَ الطَّالِبُ الدَّرْسَ');
  assert.equal(studied.selfVerified, true);

  // Hop 2 via R2: عَلِمَ الطَّالِبُ الدَّرْسَ
  const knew = closure.derivedFacts.find((d) => d.verbRoot === 'ع-ل-م');
  assert.ok(knew);
  assert.equal(knew.depth, 2);
  assert.equal(knew.ruleId, 'R2');
  assert.equal(knew.sentence, 'عَلِمَ الطَّالِبُ الدَّرْسَ');
  assert.deepEqual(knew.parentFactHashes, [seekRun.certificate!.sha256]);
  assert.equal(knew.derivationHash.length, 64);
});

test('Boolean entailment query (هَلْ عَلِمَ الطَّالِبُ الدَّرْسَ؟) deduces نَعَمْ via Rule R1 and refuses unentailed queries', async () => {
  const store = new VerifiedFactStore();
  const cache = new ProofCache();

  const writeRun = await runVerificationPipeline('كَتَبَ الطَّالِبُ الدَّرْسَ', DEFAULT_LEXICON, cache);
  store.commit(writeRun);

  // Entailed via R1 (writing -> knowing)
  const yesQA = await runSymbolicQA('هَلْ عَلِمَ الطَّالِبُ الدَّرْسَ؟', store.getAll(), DEFAULT_LEXICON);
  assert.equal(yesQA.reasoning.status, 'DEDUCED');
  assert.equal(yesQA.answers.length, 1);
  assert.equal(yesQA.answers[0].deduction.deducedEntity, 'نَعَمْ');
  assert.equal(yesQA.answers[0].displayAnswer, 'نَعَمْ، عَلِمَ الطَّالِبُ الدَّرْسَ');
  assert.equal(yesQA.answers[0].deductionCertificate.inferenceDepth, 1);
  assert.deepEqual(yesQA.answers[0].deductionCertificate.appliedRuleIds, ['R1']);
  assert.deepEqual(yesQA.answers[0].deductionCertificate.parentFactHashes, [writeRun.certificate!.sha256]);
  assert.equal(
    yesQA.answers[0].deductionCertificate.deductionHash,
    await sha256Hex(yesQA.answers[0].deductionCertificate.canonicalJson)
  );

  // Multi-hop Wh-query over inferred knowledge
  const whoKnows = await runSymbolicQA('مَنْ عَلِمَ الدَّرْسَ؟', store.getAll(), DEFAULT_LEXICON);
  assert.equal(whoKnows.reasoning.status, 'DEDUCED');
  assert.equal(whoKnows.answers[0].deduction.deducedEntity, 'الطَّالِبُ');
  assert.equal(whoKnows.answers[0].deduction.agentRole?.derivedWord, 'عَالِم');
  assert.equal(whoKnows.answers[0].deduction.patientRole?.derivedWord, 'مَعْلُوم');

  // Unentailed boolean question MUST return UNKNOWN (never guesses)
  const unknownBool = await runSymbolicQA('هَلْ ضَرَبَ الطَّالِبُ عِيسَى؟', store.getAll(), DEFAULT_LEXICON);
  assert.equal(unknownBool.reasoning.status, 'UNKNOWN');
  assert.equal(unknownBool.reasoning.message, 'UNKNOWN (No verified fact in memory)');
});

test('Morphological role queries (مَنْ الضَّارِبُ؟ / مَنْ المَضْرُوبُ؟) dynamically unzip فَاعِل and مَفْعُول', async () => {
  const store = new VerifiedFactStore();
  const cache = new ProofCache();

  const strikeRun = await runVerificationPipeline('ضَرَبَتْ مُوسَى سَلْمَى', DEFAULT_LEXICON, cache);
  store.commit(strikeRun);

  const strikerQA = await runSymbolicQA('مَنْ الضَّارِبُ؟', store.getAll(), DEFAULT_LEXICON);
  assert.equal(strikerQA.reasoning.status, 'DEDUCED');
  assert.equal(strikerQA.answers[0].deduction.deducedEntity, 'سَلْمَى');
  assert.equal(strikerQA.answers[0].generatedSentence, 'ضَرَبَتْ سَلْمَى مُوسَى');

  const struckQA = await runSymbolicQA('مَنْ المَضْرُوبُ؟', store.getAll(), DEFAULT_LEXICON);
  assert.equal(struckQA.reasoning.status, 'DEDUCED');
  assert.equal(struckQA.answers[0].deduction.deducedEntity, 'مُوسَى');
});

test('2-hop Transitive Action Chain and Consistency Detector identify multi-hop paths and reciprocal cycles', async () => {
  const store = new VerifiedFactStore();
  const cache = new ProofCache();

  const r1 = await runVerificationPipeline('ضَرَبَتْ سَلْمَى الطَّالِبَ', DEFAULT_LEXICON, cache);
  const r2 = await runVerificationPipeline('ضَرَبَ الطَّالِبُ عِيسَى', DEFAULT_LEXICON, cache);
  store.commit(r1);
  store.commit(r2);

  const closure = await computeInferenceClosure(store.getAll(), DEFAULT_HORN_RULES, DEFAULT_LEXICON);
  assert.equal(closure.transitiveChains.length, 1);
  const chain = closure.transitiveChains[0];
  assert.equal(chain.subject, 'سَلْمَى');
  assert.equal(chain.bridgeEntity, 'الطَّالِبَ');
  assert.equal(chain.object, 'عِيسَى');
  assert.equal(chain.sentence, 'ضَرَبَتْ سَلْمَى عِيسَى');
  assert.equal(chain.selfVerified, true);
  assert.equal(chain.parentFactHashes.length, 2);

  // Add reciprocal action ضَرَبَ عِيسَى الطَّالِبَ -> consistency detector flags reciprocal cycle
  const r3 = await runVerificationPipeline('ضَرَبَ عِيسَى الطَّالِبَ', DEFAULT_LEXICON, cache);
  store.commit(r3);
  const closureWithCycle = await computeInferenceClosure(
    store.getAll(),
    DEFAULT_HORN_RULES,
    DEFAULT_LEXICON
  );
  assert.ok(closureWithCycle.consistencyFindings.some((c) => c.kind === 'reciprocal_cycle'));
});

test('Cyclic custom Horn rules terminate cleanly at fixed point without infinite loops', async () => {
  const store = new VerifiedFactStore();
  const cache = new ProofCache();
  const run = await runVerificationPipeline('كَتَبَ الطَّالِبُ الدَّرْسَ', DEFAULT_LEXICON, cache);
  store.commit(run);

  const cyclicRules: HornRule[] = [
    {
      id: 'CYC1',
      name: 'Write -> Know',
      kind: 'implication',
      enabled: true,
      premiseRoot: 'ك-ت-ب',
      consequentRoot: 'ع-ل-م',
      description: 'Cyclic A -> B',
      formalNotation: 'ك-ت-ب ⇒ ع-ل-م',
    },
    {
      id: 'CYC2',
      name: 'Know -> Write',
      kind: 'implication',
      enabled: true,
      premiseRoot: 'ع-ل-م',
      consequentRoot: 'ك-ت-ب',
      description: 'Cyclic B -> A',
      formalNotation: 'ع-ل-م ⇒ ك-ت-ب',
    },
  ];

  const closure = await computeInferenceClosure(store.getAll(), cyclicRules, DEFAULT_LEXICON);
  assert.equal(closure.derivedFacts.length, 1);
  assert.ok(closure.iterations <= 3);
});
