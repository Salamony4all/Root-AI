import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DEFAULT_LEXICON, stripDiacritics } from './lexicon';
import { validateAndImportBulkRootPack } from './lexiconIndex';

const packPath = fileURLToPath(new URL('../../public/data/v6-roots.pack.json', import.meta.url));
const pack = readFileSync(packPath, 'utf8');

// Import once: building the 5.4k-root index is the expensive part.
const imported = validateAndImportBulkRootPack(pack, DEFAULT_LEXICON);

test('v6 ROM: pack is valid and merges into the seed lexicon', () => {
  assert.equal(imported.valid, true, imported.errors.join('; '));
  assert.equal(typeof imported.addedRoots, 'number');
  assert.ok((imported.addedRoots ?? 0) > 5000, `added ${imported.addedRoots}`);
  assert.equal(imported.skippedRoots, 5421 - (imported.addedRoots ?? 0));
  assert.equal(imported.corpus!.roots.length, DEFAULT_LEXICON.roots.length + imported.addedRoots!);
  assert.ok((imported.indexStats?.indexedRootCount ?? 0) > 5000, 'index reports the merged roots');
  assert.ok((imported.indexStats?.totalIndexedSkeletons ?? 0) > 100000, 'index built skeletons');
});

test('v6 nouns: common-noun pack imports through the gatekeeper', () => {
  const nounPackPath = fileURLToPath(new URL('../../public/data/v6-nouns.pack.json', import.meta.url));
  const res = validateAndImportBulkRootPack(readFileSync(nounPackPath, 'utf8'), DEFAULT_LEXICON);
  assert.equal(res.valid, true, res.errors.join('; '));
  assert.ok((res.corpus!.proper_nouns.length ?? 0) > 30000, `imported ${res.corpus?.proper_nouns.length}`);
  const taalib = res.corpus!.proper_nouns.find(
    (p) => stripDiacritics(p.surface) === 'طالب' && p.category === 'common',
  );
  assert.ok(taalib, 'طالب present as a common noun');
  assert.equal(taalib?.gender, 'M');
});

test('v6 ROM: every imported root is triliteral, glossed and has a 10-bit form mask', () => {
  assert.equal(imported.valid, true);
  const importedRoots = imported.corpus!.roots.slice(DEFAULT_LEXICON.roots.length);
  assert.ok(importedRoots.length > 5000, `imported ${importedRoots.length}`);
  for (const r of importedRoots) {
    assert.equal(r.root.split('-').length, 3, `not triliteral: ${r.root}`);
    assert.ok(typeof r.bitmask10 === 'number' && r.bitmask10 >= 1 && r.bitmask10 <= 1023, `bad mask: ${r.root}`);
    assert.ok(typeof r.core_meaning === 'string' && r.core_meaning.length > 0, `missing gloss: ${r.root}`);
  }
});

test('v6 ROM: bitmask reflects attested forms', () => {
  assert.equal(imported.valid, true);
  const root = imported.corpus!.roots.find((r) => r.root === 'ا-ب-ق');
  assert.ok(root, 'ا-ب-ق present');
  assert.equal(root.bitmask10, 1, 'Form I only');
  const withForms = imported.corpus!.roots.find((r) => (r.bitmask10 ?? 0) & 0x1ff && r.bitmask10 !== 1);
  assert.ok(withForms, 'a multi-form root exists');
});