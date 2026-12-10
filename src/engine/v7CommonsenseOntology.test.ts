import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DEFAULT_ARABIC_ONTOLOGY, resolveOntologyBridgesForClause, type NominalSubsumptionEdge } from './arabicOntology';
import { commonsenseToSubsumptions, type V7CommonsensePack } from './v7Commonsense';

const packPath = fileURLToPath(new URL('../../public/data/v7-commonsense.pack.json', import.meta.url));
const pack = JSON.parse(readFileSync(packPath, 'utf8')) as V7CommonsensePack;

test('v7 commonsense: partitions are in the default ontology and resolve as IS_A jumps', () => {
  assert.ok(DEFAULT_ARABIC_ONTOLOGY.subsumptions.some((e) => e.id === 'PART-1'));
  assert.ok(DEFAULT_ARABIC_ONTOLOGY.subsumptions.some((e) => e.id === 'PART-2'));

  const jumps = resolveOntologyBridgesForClause({
    activeRoot: '',
    tokenSurfaces: ['ولد'],
    ontology: DEFAULT_ARABIC_ONTOLOGY,
  });
  const sub = jumps.find((j) => j.kind === 'IS_A_SUBSUMPTION' && (j.chain ?? []).includes('طفل'));
  assert.ok(sub, 'ولد -> طفل jump surfaced');
  assert.equal(sub!.chain?.[0], 'ولد');
  assert.ok((sub!.chain ?? []).includes('طفل'), `chain: ${(sub!.chain ?? []).join(' -> ')}`);
});

test('v7 commonsense: pack-derived edges also resolve through the engine', () => {
  const edges: NominalSubsumptionEdge[] = commonsenseToSubsumptions(pack).map((e) => ({
    ...e,
    childGloss: e.childArabic,
    parentGloss: e.parentArabic,
  }));
  const extended = {
    ...DEFAULT_ARABIC_ONTOLOGY,
    subsumptions: [...DEFAULT_ARABIC_ONTOLOGY.subsumptions, ...edges],
  };
  const jumps = resolveOntologyBridgesForClause({
    activeRoot: '',
    tokenSurfaces: ['بنت'],
    ontology: extended,
  });
  const sub = jumps.find((j) => j.kind === 'IS_A_SUBSUMPTION' && (j.chain ?? []).includes('طفل'));
  assert.ok(sub, 'بنت -> طفل jump surfaced');
});