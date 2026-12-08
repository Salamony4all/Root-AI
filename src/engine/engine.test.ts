import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_LEXICON,
  LexiconCorpus,
  parseAndValidateCorpus,
} from './lexicon';
import { synthesizeWord, unzipWord } from './unzipper';
import { verifySentence } from './verifier';
import {
  canonicalStringify,
  ProofCache,
  runVerificationPipeline,
  sha256Hex,
} from './proof';

test('Root Unzipper deterministically synthesizes (root, pattern) pairs', () => {
  const falaqRoot = DEFAULT_LEXICON.roots.find((r) => r.root === 'ف-ل-ق')!;
  const katabRoot = DEFAULT_LEXICON.roots.find((r) => r.root === 'ك-ت-ب')!;
  const salimRoot = DEFAULT_LEXICON.roots.find((r) => r.root === 'س-ل-م')!;

  const fa3l = DEFAULT_LEXICON.patterns.find((p) => p.pattern === 'فَعْل')!;
  const fa3al = DEFAULT_LEXICON.patterns.find((p) => p.pattern === 'فَعَل')!;
  const faa3il = DEFAULT_LEXICON.patterns.find((p) => p.pattern === 'فَاعِل')!;
  const maf3ool = DEFAULT_LEXICON.patterns.find((p) => p.pattern === 'مَفْعُول')!;
  const fa3laa = DEFAULT_LEXICON.patterns.find((p) => p.pattern === 'فَعْلَى')!;

  assert.equal(synthesizeWord(falaqRoot, fa3l).word, 'فَلْق');
  assert.equal(synthesizeWord(falaqRoot, fa3al).word, 'فَلَق');
  assert.equal(synthesizeWord(falaqRoot, faa3il).word, 'فَالِق');
  assert.equal(synthesizeWord(katabRoot, maf3ool).word, 'مَكْتُوب');
  assert.equal(synthesizeWord(salimRoot, fa3laa).word, 'سَلْمَى');
});

test('Morphological Unzipper handles الـ, sun-letter shadda, tashkeel cases, and Maqsur taqdīrī', () => {
  const student = unzipWord('الطَّالِبُ', DEFAULT_LEXICON);
  assert.equal(student.strippedDefinite, true);
  assert.equal(student.candidates.length, 1);
  assert.deepEqual(
    {
      root: student.candidates[0].root,
      pattern: student.candidates[0].pattern,
      pos: student.candidates[0].pos,
      gender: student.candidates[0].gender,
      case: student.candidates[0].case,
    },
    { root: 'ط-ل-ب', pattern: 'فَاعِل', pos: 'N', gender: 'M', case: 'Nom' }
  );

  const lesson = unzipWord('الدَّرْسَ', DEFAULT_LEXICON);
  assert.equal(lesson.strippedDefinite, true);
  assert.equal(lesson.candidates.length, 1);
  assert.deepEqual(
    {
      root: lesson.candidates[0].root,
      pattern: lesson.candidates[0].pattern,
      pos: lesson.candidates[0].pos,
      gender: lesson.candidates[0].gender,
      case: lesson.candidates[0].case,
    },
    { root: 'د-ر-س', pattern: 'فَعْل', pos: 'N', gender: 'M', case: 'Acc' }
  );

  const musa = unzipWord('مُوسَى', DEFAULT_LEXICON);
  assert.equal(musa.isMaqsurSurface, true);
  assert.equal(musa.candidates.length, 2);
  assert.deepEqual(
    musa.candidates.map((c) => c.case),
    ['Nom', 'Acc']
  );

  const salma = unzipWord('سَلْمَى', DEFAULT_LEXICON);
  assert.equal(salma.candidates.length, 2);
  assert.equal(salma.candidates[0].gender, 'F');
  assert.equal(salma.candidates[0].root, 'س-ل-م');
  assert.equal(salma.candidates[0].pattern, 'فَعْلَى');
});

test('Preset 1: ضَرَبَ مُوسَى عِيسَى emits AMBIGUOUS_TIE with identical Tropical cost for VSO and VOS', () => {
  const result = verifySentence('ضَرَبَ مُوسَى عِيسَى', DEFAULT_LEXICON);
  assert.equal(result.status, 'HALT');
  assert.equal(result.ambiguityTie, true);
  assert.equal(result.survivingCount, 2);
  assert.equal(result.minCost, 1);
  assert.equal(result.winner, null);
  assert.ok(result.tiedReadings && result.tiedReadings.length === 2);
  assert.ok(result.tiedReadings.some((r) => r.order === 'VSO' && r.subject === 'مُوسَى' && r.object === 'عِيسَى'));
  assert.ok(result.tiedReadings.some((r) => r.order === 'VOS' && r.subject === 'عِيسَى' && r.object === 'مُوسَى'));
});

test('Preset 2: ضَرَبَتْ مُوسَى سَلْمَى disambiguates to VOS via Verb-Subject gender agreement (cost 5)', () => {
  const result = verifySentence('ضَرَبَتْ مُوسَى سَلْمَى', DEFAULT_LEXICON);
  assert.equal(result.status, 'VERIFIED');
  assert.equal(result.survivingCount, 1);
  assert.equal(result.minCost, 5);
  assert.ok(result.winner);
  assert.equal(result.winner.order, 'VOS');
  assert.equal(result.winner.verb.surface, 'ضَرَبَتْ');
  assert.equal(result.winner.verb.gender, 'F');
  assert.equal(result.winner.subject.surface, 'سَلْمَى');
  assert.equal(result.winner.subject.gender, 'F');
  assert.equal(result.winner.subject.case, 'Nom');
  assert.equal(result.winner.object.surface, 'مُوسَى');
  assert.equal(result.winner.object.case, 'Acc');

  // Ensure all VSO parses were rejected with gender mismatch
  const vsoParses = result.parses.filter((p) => p.order === 'VSO');
  assert.ok(vsoParses.every((p) => !p.valid && p.cost === Infinity));
  assert.ok(
    vsoParses.every((p) =>
      p.violations.some((v) => v.includes('Verb-Subject gender mismatch'))
    )
  );
});

test('Preset 3: كَتَبَتْ الطَّالِبُ الدَّرْسَ halts cleanly with 0 surviving parses and exact diagnostics', () => {
  const result = verifySentence('كَتَبَتْ الطَّالِبُ الدَّرْسَ', DEFAULT_LEXICON);
  assert.equal(result.status, 'HALT');
  assert.equal(result.survivingCount, 0);
  assert.equal(result.winner, null);
  assert.equal(result.minCost, Infinity);
  assert.ok(result.evaluatedCount >= 2);
  assert.ok(
    result.parses.some((p) =>
      p.violations.some((v) => v.includes('Verb-Subject gender mismatch'))
    )
  );
});

test('Explicit case reversal: كَتَبَ الدَّرْسَ الطَّالِبُ resolves uniquely to VOS (cost 5)', () => {
  const result = verifySentence('كَتَبَ الدَّرْسَ الطَّالِبُ', DEFAULT_LEXICON);
  assert.equal(result.status, 'VERIFIED');
  assert.ok(result.winner);
  assert.equal(result.winner.order, 'VOS');
  assert.equal(result.winner.cost, 5);
  assert.equal(result.winner.subject.surface, 'الطَّالِبُ');
  assert.equal(result.winner.object.surface, 'الدَّرْسَ');
});

test('Canonical JSON serializer preserves UTF-8 Arabic, sorts keys, and strips whitespace', () => {
  const raw = canonicalStringify({
    z: 'مُوسَى',
    a: { d: 1, b: 'ضَرَبَ' },
  });
  assert.equal(raw, '{"a":{"b":"ضَرَبَ","d":1},"z":"مُوسَى"}');
  assert.ok(!raw.includes('\\u'));
  assert.ok(!raw.includes(' '));
});

test('SHA-256 Sealer and in-memory ProofCache work deterministically with 0ms cache hit', async () => {
  const cache = new ProofCache();

  const run1 = await runVerificationPipeline('ضَرَبَ الطَّالِبُ عِيسَى', DEFAULT_LEXICON, cache);
  assert.equal(run1.cacheHit, false);
  assert.ok(run1.certificate);
  assert.equal(run1.certificate.sha256.length, 64);
  assert.equal(run1.certificate.sha256, await sha256Hex(run1.certificate.canonicalJson));

  // Second run hits memory cache in 0ms with identical hash
  const run2 = await runVerificationPipeline('ضَرَبَ الطَّالِبُ عِيسَى', DEFAULT_LEXICON, cache);
  assert.equal(run2.cacheHit, true);
  assert.equal(run2.executionMs, 0);
  assert.equal(run2.certificate?.sha256, run1.certificate.sha256);

  // HALT sentences do not produce a proof certificate
  const haltRun = await runVerificationPipeline(
    'كَتَبَتْ الطَّالِبُ الدَّرْسَ',
    DEFAULT_LEXICON,
    cache
  );
  assert.equal(haltRun.verification.status, 'HALT');
  assert.equal(haltRun.certificate, null);

  // Corpus mutation invalidates cache signature cleanly
  const extendedCorpus: LexiconCorpus = {
    ...DEFAULT_LEXICON,
    roots: [...DEFAULT_LEXICON.roots, { root: 'ن-ص-ر', core_meaning: 'help / victory' }],
  };
  const run3 = await runVerificationPipeline('ضَرَبَ الطَّالِبُ عِيسَى', extendedCorpus, cache);
  assert.equal(run3.cacheHit, false);
  assert.equal(run3.certificate?.sha256, run1.certificate.sha256);
});

test('Custom JSON corpus validator accepts valid custom corpus and rejects invalid schemas', () => {
  const customJson = JSON.stringify({
    roots: [{ root: 'ن-ص-ر', core_meaning: 'assist / triumph' }],
    patterns: DEFAULT_LEXICON.patterns,
    proper_nouns: DEFAULT_LEXICON.proper_nouns,
  });
  const ok = parseAndValidateCorpus(customJson);
  assert.equal(ok.valid, true);
  assert.ok(ok.corpus);

  // Dynamically verify a sentence using the newly uploaded custom root ن-ص-ر!
  const customVerify = verifySentence('نَصَرَتْ سَلْمَى مُوسَى', ok.corpus);
  assert.equal(customVerify.status, 'VERIFIED');
  assert.equal(customVerify.winner?.verb.root, 'ن-ص-ر');

  const bad = parseAndValidateCorpus('{"roots": [{"root": "invalid"}]}');
  assert.equal(bad.valid, false);
  assert.ok(bad.errors.length > 0);
});
