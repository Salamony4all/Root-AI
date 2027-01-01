import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  compareMeaning,
  extractSemanticSignature,
  parseCompareMeaningRequest,
  rewriteWithProof,
} from './roundTripEquivalence';

// Authored smoke tests (labelled smoke, NOT blind/sealed validation).
test('smoke: dropped negation + modality weakening are pinpointed, never equivalent', () => {
  const r = compareMeaning(
    'All employees must not share personal data.',
    'All employees must share personal data.',
  );
  assert.equal(r.equivalent, false);
  assert.ok(r.diffs.some((d) => d.kind === 'dropped_negation'));
  assert.ok(r.diffs.some((d) => d.kind === 'modality_drift'));
  assert.equal(r.verified, false);
  const weak = compareMeaning('All employees must share data.', 'Some employees may share data.');
  assert.ok(weak.diffs.some((d) => d.kind === 'quantifier_drift'));
  assert.ok(weak.diffs.some((d) => d.kind === 'modality_drift'));
});

test('smoke: unit-equivalent paraphrase diff 0; numeric drift exact', () => {
  assert.equal(compareMeaning('The tunnel length is 1.5 km.', 'The tunnel length is 1500 m.').equivalent, true);
  const drift = compareMeaning('The tunnel length is 1500 m.', 'The tunnel length is 1600 m.');
  assert.equal(drift.equivalent, false);
  assert.ok(drift.diffs.some((d) => d.kind === 'numeric_or_unit_drift'));
});

test('smoke: role swap, missing and invented clauses', () => {
  const swap = compareMeaning('The student wrote the lesson.', 'The lesson wrote the student.');
  assert.ok(swap.diffs.some((d) => d.kind === 'role_swap'));
  const missing = compareMeaning(
    'Employees must protect data. Managers must approve access.',
    'Employees must protect data.',
  );
  assert.ok(missing.diffs.some((d) => d.kind === 'missing_clause'));
  const invented = compareMeaning(
    'Employees must protect data.',
    'Employees must protect data. Employees must delete data.',
  );
  assert.ok(invented.diffs.some((d) => d.kind === 'invented_clause'));
});

test('smoke: register shift and bilingual equivalence; Arabic modality drift', () => {
  assert.equal(compareMeaning('Heat causes expansion.', 'Indeed, heat causes expansion.').equivalent, true);
  assert.equal(compareMeaning('Heat causes expansion.', 'Expansion is brought about by heat.').equivalent, true);
  assert.equal(compareMeaning('الطالب كتب الدرس.', 'The student wrote the lesson.').equivalent, true);
  const ar = compareMeaning('يجب على الموظفين حماية البيانات.', 'يجوز للموظفين حماية البيانات.');
  assert.equal(ar.equivalent, false);
  assert.ok(ar.diffs.some((d) => d.kind === 'modality_drift'));
  assert.ok(ar.summaryAr.length > 0);
});

test('smoke: signature carries root/wazn/quantifier/modality/numeric/temporal', () => {
  const sig = extractSemanticSignature('All employees must not share personal data within 30 days.');
  const f = sig.frames[0];
  assert.equal(f.quantifier, 'all');
  assert.equal(f.modality, 'must_not');
  assert.equal(f.polarity, 'NEGATIVE');
  assert.equal(f.numeric[0]?.value, '2592000');
  assert.ok(f.temporal.includes('deadline'));
  assert.equal(sig.verified, false);
});

test('smoke: rewriteWithProof checks all 5 registers, parseCompareMeaningRequest', () => {
  const proof = rewriteWithProof('heat causes expansion; ice is less dense than water');
  assert.equal(proof.registers.length, 5);
  assert.ok(proof.registers.every((r) => r.diffsEn.length === 0));
  assert.equal(proof.verified, false);
  assert.deepEqual(
    parseCompareMeaningRequest('Compare meaning: Heat causes expansion. || Expansion is brought about by heat.'),
    { source: 'Heat causes expansion.', target: 'Expansion is brought about by heat.' },
  );
  assert.ok(parseCompareMeaningRequest('قارن المعنى: الحرارة تسبب التمدد || التمدد يسبب الطفو'));
  assert.equal(parseCompareMeaningRequest('Heat causes expansion.'), null);
});
