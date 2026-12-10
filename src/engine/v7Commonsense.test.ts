import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  areDisjoint,
  commonsenseToSubsumptions,
  isSubsumed,
  type V7CommonsensePack,
} from './v7Commonsense';

const packPath = fileURLToPath(new URL('../../public/data/v7-commonsense.pack.json', import.meta.url));
const pack = JSON.parse(readFileSync(packPath, 'utf8')) as V7CommonsensePack;

test('v7 commonsense: partitions become subsumptions', () => {
  const edges = commonsenseToSubsumptions(pack);
  assert.ok(edges.some((e) => e.childArabic === 'ولد' && e.parentArabic === 'طفل'));
  assert.ok(edges.some((e) => e.childArabic === 'بنت' && e.parentArabic === 'طفل'));
  assert.equal(edges.length, 2);
});

test('v7 commonsense: transitive IS-A works', () => {
  const edges = commonsenseToSubsumptions(pack);
  assert.equal(isSubsumed(edges, 'ولد', 'طفل'), true);
  assert.equal(isSubsumed(edges, 'طفل', 'ولد'), false);
  // and through the seed ontology chain when combined
  const seed = [
    { id: 'S1', childArabic: 'ولد', parentArabic: 'طفل' },
    { id: 'S2', childArabic: 'طفل', parentArabic: 'إِنْسَان' },
  ];
  assert.equal(isSubsumed(seed, 'ولد', 'إِنْسَان'), true);
});

test('v7 commonsense: disjoint places are flagged, unrelated places are not', () => {
  assert.equal(areDisjoint(pack.disjointGroups, 'مطبخ', 'حمام'), true);
  assert.equal(areDisjoint(pack.disjointGroups, 'مطبخ', 'بيت'), false);
});