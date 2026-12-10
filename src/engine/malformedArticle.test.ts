import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DEFAULT_LEXICON } from './lexicon';
import { validateAndImportBulkRootPack } from './lexiconIndex';
import { disambiguateUnvoweledSentence } from './unvoweledBeam';

const pack = readFileSync(
  fileURLToPath(new URL('../../public/data/v6-roots.pack.json', import.meta.url)),
  'utf8',
);
const imported = validateAndImportBulkRootPack(pack, DEFAULT_LEXICON);
const corpus = imported.corpus!;

test('malformed definite-article restoration is refused (HALT, no commit)', () => {
  const beam = disambiguateUnvoweledSentence('شرب الطالب الماء', corpus, undefined as any);
  assert.equal(beam.status, 'HALT');
  assert.match(beam.haltReason ?? '', /malformed definite-article/);
  assert.equal(beam.restoredVocalization, null);
});

test('a valid sentence still disambiguates normally', () => {
  const beam = disambiguateUnvoweledSentence('كتب الطلاب الدروس', corpus, undefined as any);
  assert.equal(beam.status, 'DISAMBIGUATED');
  assert.ok(beam.restoredVocalization, 'restoration present');
});

test('a genuine ambiguity is still a tie, not a halt', () => {
  const beam = disambiguateUnvoweledSentence('فتح الباب', corpus, undefined as any);
  assert.equal(beam.status, 'AMBIGUOUS_TIE');
});