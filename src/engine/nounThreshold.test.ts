import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DEFAULT_LEXICON } from './lexicon';
import { buildDictionaryEnrichedCorpus } from './dictionary';
import { validateAndImportBulkRootPack } from './lexiconIndex';
import { verifySentence } from './verifier';

const rootPackPath = fileURLToPath(new URL('../../public/data/v6-roots.pack.json', import.meta.url));
const fullNounPackPath = fileURLToPath(new URL('../../public/data/v6-nouns.pack.json', import.meta.url));
const tenKPackPath = fileURLToPath(new URL('../../public/data/v6-nouns-10k.pack.json', import.meta.url));

const sentences = [
  'كتب خالد الدرس',
  'شرب الطالب الماء',
  'كتبت الطالب الدرس',
  'كتب الطبيب درس',
  'كتب الطبيب الدرس',
  'ضرب موسى عيسى',
  'كتب الطالب الدرس',
  'قرأ الطالب الكتاب',
];

function verifiedCount(corpus: Parameters<typeof verifySentence>[1]): number {
  return sentences.filter((s) => verifySentence(s, corpus).status === 'VERIFIED').length;
}

function baseCorpus() {
  const seed = buildDictionaryEnrichedCorpus(DEFAULT_LEXICON);
  return validateAndImportBulkRootPack(readFileSync(rootPackPath, 'utf8'), seed).corpus!;
}

test('noun guardrail: 10k filtered tier verifies 4/8', () => {
  const corpus = validateAndImportBulkRootPack(readFileSync(tenKPackPath, 'utf8'), baseCorpus()).corpus!;
  assert.equal(verifiedCount(corpus), 4);
});

test('noun guardrail: 20k nouns hit the ambiguity cliff (0/8)', () => {
  const all = JSON.parse(readFileSync(fullNounPackPath, 'utf8')).proper_nouns as unknown[];
  const pack = JSON.stringify({ schema: 'v1', roots: [], patterns: [], proper_nouns: all.slice(0, 20000) });
  const corpus = validateAndImportBulkRootPack(pack, baseCorpus()).corpus!;
  assert.equal(verifiedCount(corpus), 0);
});