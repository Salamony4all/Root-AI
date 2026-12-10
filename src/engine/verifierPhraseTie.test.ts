import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DEFAULT_LEXICON } from './lexicon';
import { validateAndImportBulkRootPack } from './lexiconIndex';
import { buildDictionaryEnrichedCorpus } from './dictionary';
import { disambiguateUnvoweledSentence } from './unvoweledBeam';
import { verifySentence } from './verifier';

const corpus = buildDictionaryEnrichedCorpus(
  validateAndImportBulkRootPack(
    readFileSync(fileURLToPath(new URL('../../public/data/v6-roots.pack.json', import.meta.url)), 'utf8'),
    DEFAULT_LEXICON,
  ).corpus!,
);

test('verbal parse wins cleanly over NP_NAT without promoting invalid parses', () => {
  // Unvoweled input routes through the Tropical Ambiguity Beam and verifies as VSO (never NAT)
  const beam = disambiguateUnvoweledSentence('كتب خالد الدرس', corpus);
  assert.equal(beam.status, 'DISAMBIGUATED');
  assert.equal(beam.restoredVocalization, 'كَتَبَ خَالِدٌ الدَّرْسَ');
  assert.equal(beam.winnerVerification?.status, 'VERIFIED');
  assert.equal(beam.winnerVerification?.clauseType, 'VERBAL');
  assert.equal(beam.winnerVerification?.winner?.verb?.root, 'ك-ت-ب');
  assert.notEqual(beam.winnerVerification?.winner?.verb?.root, 'NAT');

  // Strict verifySentence verifies vocalized VSO directly and never fakes VERIFIED on unmarked case=None
  const vocalized = verifySentence('كَتَبَ خَالِدٌ الدَّرْسَ', corpus);
  assert.equal(vocalized.status, 'VERIFIED');
  assert.equal(vocalized.clauseType, 'VERBAL');
  assert.equal(vocalized.winner?.verb?.root, 'ك-ت-ب');

  const unvoweledStrict = verifySentence('كتب خالد الدرس', corpus);
  assert.equal(unvoweledStrict.status, 'HALT');
});

test('genuine nominal IS-A clauses are unaffected', () => {
  const v = verifySentence('الحديدُ عُنْصُرٌ', corpus);
  assert.equal(v.status, 'VERIFIED');
  assert.equal(v.clauseType, 'IS_A');
});