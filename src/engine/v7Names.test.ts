import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DEFAULT_LEXICON, stripDiacritics } from './lexicon';
import { validateAndImportBulkRootPack } from './lexiconIndex';

const packPath = fileURLToPath(new URL('../../public/data/v7-names.pack.json', import.meta.url));
const pack = readFileSync(packPath, 'utf8');

test('v7 names: pack imports through the gatekeeper as proper nouns', () => {
  const res = validateAndImportBulkRootPack(pack, DEFAULT_LEXICON);
  assert.equal(res.valid, true, res.errors.join('; '));
  assert.ok((res.corpus!.proper_nouns.length ?? 0) >= 2476, `imported ${res.corpus?.proper_nouns?.length}`);
  const about = res.corpus!.proper_nouns.find((p) => stripDiacritics(p.surface) === 'ابوت');
  assert.ok(about, 'ابوت present');
  assert.equal(about?.gender, 'M');
  assert.equal(about?.category, 'proper');
});