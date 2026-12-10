import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DEFAULT_LEXICON } from './lexicon';
import { buildDictionaryEnrichedCorpus } from './dictionary';
import { validateAndImportBulkRootPack } from './lexiconIndex';
import { disambiguateUnvoweledSentence } from './unvoweledBeam';

const rootPackPath = fileURLToPath(new URL('../../public/data/v6-roots.pack.json', import.meta.url));
const fullNounPackPath = fileURLToPath(new URL('../../public/data/v6-nouns.pack.json', import.meta.url));
const tenKPackPath = fileURLToPath(new URL('../../public/data/v6-nouns-10k.pack.json', import.meta.url));

const expectedOutcomes: Array<[string, 'DISAMBIGUATED' | 'HALT' | 'AMBIGUOUS_TIE', string | null]> = [
  ['كتب خالد الدرس', 'DISAMBIGUATED', 'كَتَبَ خَالِدٌ الدَّرْسَ'],
  ['شرب الطالب الماء', 'DISAMBIGUATED', 'شَرِبَ الطَّالِبُ الْمَاءَ'],
  ['كتبت الطالب الدرس', 'HALT', null],
  ['كتب الطبيب درس', 'DISAMBIGUATED', 'كَتَبَ الطَّبِيبُ دَرْسًا'],
  ['كتب الطبيب الدرس', 'DISAMBIGUATED', 'كَتَبَ الطَّبِيبُ الدَّرْسَ'],
  ['ضرب موسى عيسى', 'AMBIGUOUS_TIE', null],
  ['كتب الطالب الدرس', 'DISAMBIGUATED', 'كَتَبَ الطَّالِبُ الدَّرْسَ'],
  ['قرأ الطالب الكتاب', 'DISAMBIGUATED', 'قَرَأَ الطَّالِبُ الْكِتَابَ'],
];

function assertBenchmark8of8(corpus: Parameters<typeof disambiguateUnvoweledSentence>[1], label: string) {
  for (const [sentence, expectedStatus, expectedVocalized] of expectedOutcomes) {
    const res = disambiguateUnvoweledSentence(sentence, corpus);
    assert.equal(
      res.status,
      expectedStatus,
      `[${label}] "${sentence}": expected ${expectedStatus}, got ${res.status} (${res.restoredVocalization ?? res.haltReason ?? ''})`
    );
    if (expectedVocalized) {
      assert.equal(res.restoredVocalization, expectedVocalized, `[${label}] "${sentence}" vocalization mismatch`);
      assert.equal(res.winnerVerification?.status, 'VERIFIED');
    }
  }
}

function baseCorpus() {
  const seed = buildDictionaryEnrichedCorpus(DEFAULT_LEXICON);
  return validateAndImportBulkRootPack(readFileSync(rootPackPath, 'utf8'), seed).corpus!;
}

test('noun guardrail: 10k filtered tier scores 8/8 cleanly (6 disambiguated, 1 HALT, 1 genuine tie)', () => {
  const corpus = validateAndImportBulkRootPack(readFileSync(tenKPackPath, 'utf8'), baseCorpus()).corpus!;
  assertBenchmark8of8(corpus, '10k');
});

test('noun guardrail: 20k nouns survive without collapsing into an ambiguity cliff (8/8 preserved)', () => {
  const all = JSON.parse(readFileSync(fullNounPackPath, 'utf8')).proper_nouns as unknown[];
  const pack = JSON.stringify({ schema: 'v1', roots: [], patterns: [], proper_nouns: all.slice(0, 20000) });
  const corpus = validateAndImportBulkRootPack(pack, baseCorpus()).corpus!;
  assertBenchmark8of8(corpus, '20k');
});