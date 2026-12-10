import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DEFAULT_LEXICON } from './lexicon';
import { validateAndImportBulkRootPack } from './lexiconIndex';
import { buildDictionaryEnrichedCorpus } from './dictionary';
import { verifySentence } from './verifier';

const corpus = buildDictionaryEnrichedCorpus(
  validateAndImportBulkRootPack(
    readFileSync(fileURLToPath(new URL('../../public/data/v6-roots.pack.json', import.meta.url)), 'utf8'),
    DEFAULT_LEXICON,
  ).corpus!,
);

test('verbal parse wins over the NP_NAT placeholder for ambiguous input', () => {
  const v: any = verifySentence('كتب خالد الدرس', corpus);
  assert.equal(v.status, 'VERIFIED');
  assert.equal(v.clauseType, 'VERBAL');
  assert.equal(v.winner?.verb?.root, 'ك-ت-ب');
  assert.notEqual(v.winner?.verb?.root, 'NAT');
});

test('genuine nominal IS-A clauses are unaffected', () => {
  const v: any = verifySentence('الحديدُ عُنْصُرٌ', corpus);
  assert.equal(v.status, 'VERIFIED');
  assert.equal(v.clauseType, 'IS_A');
});