import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_LEXICON, LexiconCorpus } from './lexicon';
import { ProofCache, runVerificationPipeline, sha256Hex } from './proof';
import { VerifiedFactStore } from './factStore';
import { runSymbolicQA } from './synthesizer';

test('VerifiedFactStore commits verified proofs, deduplicates by SHA-256, and strictly blocks HALTed sentences', async () => {
  const store = new VerifiedFactStore();
  const cache = new ProofCache();

  // Verified VOS sentence commits cleanly
  const vosRun = await runVerificationPipeline('ضَرَبَتْ مُوسَى سَلْمَى', DEFAULT_LEXICON, cache);
  const c1 = store.commit(vosRun);
  assert.equal(c1.committed, true);
  assert.ok(c1.fact);
  assert.equal(c1.fact.verbRoot, 'ض-ر-ب');
  assert.equal(c1.fact.subject, 'سَلْمَى');
  assert.equal(c1.fact.object, 'مُوسَى');
  assert.equal(c1.fact.order, 'VOS');
  assert.equal(store.size, 1);

  // Duplicate proof hash is not double-committed
  const cDup = store.commit(vosRun);
  assert.equal(cDup.committed, false);
  assert.equal(cDup.duplicate, true);
  assert.equal(store.size, 1);

  // HALTed sentence can NEVER enter the Fact Store
  const haltRun = await runVerificationPipeline('كَتَبَتْ الطَّالِبُ الدَّرْسَ', DEFAULT_LEXICON, cache);
  assert.equal(haltRun.verification.status, 'HALT');
  const cHalt = store.commit(haltRun);
  assert.equal(cHalt.committed, false);
  assert.ok(cHalt.reason?.includes('HALTED_OR_UNVERIFIED'));
  assert.equal(store.size, 1);
});

test('Symbolic Q&A deduces subject from VOS fact, derives ضَارِب/مَضْرُوب, synthesizes verified VSO answer, and seals proof chain', async () => {
  const store = new VerifiedFactStore();
  const cache = new ProofCache();

  const vosRun = await runVerificationPipeline('ضَرَبَتْ مُوسَى سَلْمَى', DEFAULT_LEXICON, cache);
  store.commit(vosRun);

  const qa = await runSymbolicQA('مَنْ ضَرَبَ مُوسَى؟', store.getAll(), DEFAULT_LEXICON);
  assert.equal(qa.reasoning.status, 'DEDUCED');
  assert.equal(qa.answers.length, 1);

  const ans = qa.answers[0];
  assert.equal(ans.deduction.deducedEntity, 'سَلْمَى');
  assert.equal(ans.deduction.deducedRole, 'subject');
  assert.equal(ans.deduction.agentRole?.derivedWord, 'ضَارِب');
  assert.equal(ans.deduction.patientRole?.derivedWord, 'مَضْرُوب');

  // Synthesized sentence dynamically conjugates female verb ضَرَبَتْ in canonical VSO order
  assert.equal(ans.generatedSentence, 'ضَرَبَتْ سَلْمَى مُوسَى');
  assert.equal(ans.selfVerification.status, 'VERIFIED');
  assert.equal(ans.selfVerification.winner?.order, 'VSO');
  assert.equal(ans.selfVerification.winner?.cost, 1);

  // Cryptographic proof chain cites parent fact hash and seals canonical deduction JSON
  assert.deepEqual(ans.deductionCertificate.parentFactHashes, [vosRun.certificate!.sha256]);
  assert.equal(ans.deductionCertificate.deductionHash.length, 64);
  assert.equal(
    ans.deductionCertificate.deductionHash,
    await sha256Hex(ans.deductionCertificate.canonicalJson)
  );
  assert.equal(qa.trace.length, 6);
  assert.ok(qa.trace.every((s) => s.passed));
});

test('Symbolic Q&A answers مَاذَا كَتَبَ الطَّالِبُ؟ with object deduction, كَاتِب/مَكْتُوب roles, and verified answer', async () => {
  const store = new VerifiedFactStore();
  const cache = new ProofCache();

  const writeRun = await runVerificationPipeline('كَتَبَ الطَّالِبُ الدَّرْسَ', DEFAULT_LEXICON, cache);
  store.commit(writeRun);

  const qa = await runSymbolicQA('مَاذَا كَتَبَ الطَّالِبُ؟', store.getAll(), DEFAULT_LEXICON);
  assert.equal(qa.reasoning.status, 'DEDUCED');
  assert.equal(qa.answers.length, 1);

  const ans = qa.answers[0];
  assert.equal(ans.deduction.deducedEntity, 'الدَّرْسَ');
  assert.equal(ans.deduction.deducedRole, 'object');
  assert.equal(ans.deduction.agentRole?.derivedWord, 'كَاتِب');
  assert.equal(ans.deduction.patientRole?.derivedWord, 'مَكْتُوب');
  assert.equal(ans.generatedSentence, 'كَتَبَ الطَّالِبُ الدَّرْسَ');
  assert.equal(ans.selfVerification.status, 'VERIFIED');
});

test('Symbolic Q&A answers 2-token verb query مَنْ كَتَبَ؟ and returns UNKNOWN when no verified fact matches', async () => {
  const store = new VerifiedFactStore();
  const cache = new ProofCache();

  // Empty Fact Store -> explicit UNKNOWN, never guesses
  const unknownEmpty = await runSymbolicQA('مَنْ ضَرَبَ مُوسَى؟', store.getAll(), DEFAULT_LEXICON);
  assert.equal(unknownEmpty.reasoning.status, 'UNKNOWN');
  assert.equal(unknownEmpty.reasoning.message, 'UNKNOWN (No verified fact in memory)');
  assert.equal(unknownEmpty.answers.length, 0);

  // Commit ضَرَبَ الطَّالِبُ عِيسَى (Student is explicit Nom subject, Isa is Acc object)
  const strikeRun = await runVerificationPipeline('ضَرَبَ الطَّالِبُ عِيسَى', DEFAULT_LEXICON, cache);
  store.commit(strikeRun);

  // Asking "Who struck Musa?" MUST still be UNKNOWN because Musa is not the target!
  const wrongRole = await runSymbolicQA('مَنْ ضَرَبَ مُوسَى؟', store.getAll(), DEFAULT_LEXICON);
  assert.equal(wrongRole.reasoning.status, 'UNKNOWN');
  assert.equal(wrongRole.reasoning.message, 'UNKNOWN (No verified fact in memory)');

  // Asking "Who struck Isa?" succeeds!
  const rightRole = await runSymbolicQA('مَنْ ضَرَبَ عِيسَى؟', store.getAll(), DEFAULT_LEXICON);
  assert.equal(rightRole.reasoning.status, 'DEDUCED');
  assert.equal(rightRole.answers[0].deduction.deducedEntity, 'الطَّالِبُ');

  // 2-token query مَنْ ضَرَبَ؟ matches verified fact
  const verbQuery = await runSymbolicQA('مَنْ ضَرَبَ؟', store.getAll(), DEFAULT_LEXICON);
  assert.equal(verbQuery.reasoning.status, 'DEDUCED');
  assert.equal(verbQuery.answers[0].deduction.fact.object, 'عِيسَى');
});

test('Reasoning & Synthesis works dynamically on a custom uploaded corpus root (ن-ص-ر -> نَاصِر / مَنْصُور)', async () => {
  const customCorpus: LexiconCorpus = {
    ...DEFAULT_LEXICON,
    roots: [...DEFAULT_LEXICON.roots, { root: 'ن-ص-ر', core_meaning: 'assist / aid' }],
  };
  const store = new VerifiedFactStore();
  const cache = new ProofCache();

  const run = await runVerificationPipeline('نَصَرَتْ مُوسَى سَلْمَى', customCorpus, cache);
  assert.equal(run.verification.status, 'VERIFIED');
  store.commit(run);

  const qa = await runSymbolicQA('مَنْ نَصَرَ مُوسَى؟', store.getAll(), customCorpus);
  assert.equal(qa.reasoning.status, 'DEDUCED');
  assert.equal(qa.answers[0].deduction.deducedEntity, 'سَلْمَى');
  assert.equal(qa.answers[0].deduction.agentRole?.derivedWord, 'نَاصِر');
  assert.equal(qa.answers[0].deduction.patientRole?.derivedWord, 'مَنْصُور');
  assert.equal(qa.answers[0].generatedSentence, 'نَصَرَتْ سَلْمَى مُوسَى');
  assert.equal(qa.answers[0].selfVerification.status, 'VERIFIED');
});
