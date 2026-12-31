import test from 'node:test';
import assert from 'node:assert/strict';
import { compileSoilClaims, parseSoilGoal, solveSoilGoal } from './soilIr';
import { parseDocumentClaims } from './clauseParser';

// Relation-typing precision (authored tuning docs, labelled smoke):
// contains/part_of typed by structure (EN) and root algebra (AR),
// turn-2 goals in both languages, negatives stay honest.
const DOCS = [
  'The cell is part of the tissue. The tissue is part of the organ. The organ contains water. Water contains hydrogen.',
  'The mitochondrion consists of membranes. The membrane belongs to the cell. The nucleus is composed of DNA and proteins. The ribosome is a member of the cell machinery. The cell is not part of the rock.',
  'المحيط يحتوي على الماء. الماء جزء من المحيط. تتكون الخلية من النواة. النواة جزء من الخلية. تنتمي النواة إلى الخلية.',
  'The ocean contains salt water. The Pacific is part of the world ocean. Plants produce oxygen. Most plants need sunlight.',
];
const atoms = compileSoilClaims(DOCS, 'probe');
const ask = (q: string) => solveSoilGoal(parseSoilGoal(q)!, atoms);

test('contains/part_of typed, singular subject -s verb not plural noun', () => {
  const a = parseDocumentClaims(DOCS[0], 'probe');
  assert.ok(a.some((x) => x.predicate === 'part_of' && x.args.join() === 'cell,tissue'));
  assert.ok(a.some((x) => x.predicate === 'contains' && x.args.join() === 'water,hydrogen'));
  assert.ok(a.every((x) => x.verified === false));
});

test('turn-2 contains/part_of chains, negation, unrelated UNPROVED', () => {
  assert.equal(ask('Is the cell part of the organ?').status, 'PROVED_TRUE');
  assert.equal(ask('Does the organ contain hydrogen?').status, 'PROVED_TRUE');
  assert.equal(ask('Does the ocean contain water?').status, 'PROVED_TRUE');
  assert.equal(ask('Does the nucleus contain proteins?').status, 'PROVED_TRUE');
  assert.equal(ask('Is the cell part of the rock?').status, 'PROVED_FALSE');
  assert.equal(ask('Does the cell contain hydrogen?').status, 'UNPROVED');
  assert.equal(ask('Does the moon contain cheese?').status, 'UNPROVED');
});

test('Arabic SVO/VSO/nominal relation typing by root algebra', () => {
  const a = parseDocumentClaims(DOCS[2], 'probe');
  assert.ok(a.some((x) => x.predicate === 'contains' && x.root === 'ح-و-ي'));
  assert.ok(a.some((x) => x.predicate === 'contains' && x.root === 'ك-و-ن'));
  assert.ok(a.some((x) => x.predicate === 'part_of' && x.root === 'ج-ز-ء'));
  assert.equal(ask('هل النواة جزء من الخلية؟').status, 'PROVED_TRUE');
  assert.equal(ask('هل يحتوي المحيط على الماء؟').status, 'PROVED_TRUE');
  assert.equal(ask('هل تتكون الخلية من النواة؟').status, 'PROVED_TRUE');
});
