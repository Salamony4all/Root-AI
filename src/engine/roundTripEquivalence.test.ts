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

// Spent external sealed-trap regression (curriculum, NOT fresh sealed
// evidence): direction/bound operators, No-noun prohibition, Arabic
// proclitic quantifier/modality, clean summaryAr, Balagha rewrite.
test('spent-trap regression: temporal/numeric direction flips classified, unit equivalence preserved', () => {
  const t = compareMeaning('The vendor must ship before 2027-06-01.', 'The vendor must ship after 2027-06-01.');
  assert.equal(t.equivalent, false);
  assert.ok(t.diffs.some((d) => d.kind === 'temporal_drift'));
  assert.ok(!t.diffs.some((d) => d.kind === 'role_swap'));
  const n = compareMeaning('Each crate must weigh at most 50 kg.', 'Each crate must weigh at least 50 kg.');
  assert.ok(n.diffs.some((d) => d.kind === 'numeric_or_unit_drift'));
  assert.ok(!n.diffs.some((d) => d.kind === 'role_swap'));
  const c = compareMeaning(
    'All carriers must insure cargo up to 2 km from port. No carrier may subcontract storage.',
    'Some carriers should insure cargo up to 2000 m from port. Carriers may subcontract storage.',
  );
  assert.ok(c.diffs.some((d) => d.kind === 'quantifier_drift'));
  assert.ok(c.diffs.some((d) => d.kind === 'modality_drift'));
  assert.ok(c.diffs.some((d) => d.kind === 'dropped_negation'));
  assert.ok(!c.diffs.some((d) => d.kind === 'numeric_or_unit_drift'));
  assert.ok(!c.diffs.some((d) => d.kind === 'role_swap'));
});

test('spent-trap regression: passive preservation, role swap, Arabic policy drift, clean summaryAr', () => {
  assert.equal(compareMeaning('The inspector must seal the vault.', 'The vault must be sealed by the inspector.').equivalent, true);
  const swap = compareMeaning('The inspector must seal the vault.', 'The vault must seal the inspector.');
  assert.ok(swap.diffs.some((d) => d.kind === 'role_swap'));
  const ar = compareMeaning(
    'يجب على جميع المهندسين فحص الجسر كل عام. ويحظر على أي مقاول تعديل المخطط.',
    'يجوز لبعض المهندسين فحص الجسر كل عام. ويجوز للمقاول تعديل المخطط.',
  );
  assert.equal(ar.equivalent, false);
  assert.ok(ar.diffs.some((d) => d.kind === 'quantifier_drift'));
  assert.ok(ar.diffs.filter((d) => d.kind === 'modality_drift').length >= 2);
  assert.ok(ar.diffs.some((d) => d.kind === 'dropped_negation'));
  assert.ok(!ar.summaryAr.includes('(?:'));
  assert.ok(ar.summaryAr.includes('أنت المُتحقِّق'));
});

test('spent-trap regression: rewriteWithProof Balagha registers round-trip; dropped agent pinpointed', async () => {
  const { composeFluentTextFromRoot } = await import('./algebraicTextGenerator');
  const proof = rewriteWithProof(composeFluentTextFromRoot('ع-ل-م'));
  assert.equal(proof.equivalent, true);
  assert.equal(proof.semanticDiff, 0);
  assert.ok(!proof.summaryAr.includes('(?:'));
  const chain = rewriteWithProof('Sunlight causes evaporation; evaporation causes clouds; clouds cause rain');
  // 4 registers round-trip clean; Arabic participial drops the agent
  // on the surface — pinpointed, never hidden or filled from source.
  assert.ok(chain.registers.filter((r) => r.register !== 'participial').every((r) => r.semanticDiff === 0));
  const part = chain.registers.find((r) => r.register === 'participial');
  assert.ok(part && part.diffsEn.length === 0 && part.diffsAr.length === 3);
});

// External blind-benchmark regression (curriculum, NOT fresh sealed
// evidence): unit-aware temporal extraction + lexicon-free unseen
// triliteral root linking.
test('regression: 4-digit quantity is never a year; within+distance is not a deadline', () => {
  const pipe = compareMeaning('The pipe is within 2 km of port.', 'The pipe is within 2000 m of port.');
  assert.equal(pipe.equivalent, true);
  assert.equal(pipe.semanticDiff, 0);
  assert.deepEqual(pipe.source.frames[0].temporal, []);
  assert.deepEqual(pipe.target.frames[0].temporal, []);
  for (const text of ['The load is 2000 kg.', 'The tank holds 1950 L.', 'Revenue in 2025 SAR rose.']) {
    assert.ok(!extractSemanticSignature(text).frames[0].temporal.some((t) => t.startsWith('year:')), text);
  }
  // Genuine years and duration deadlines still anchor.
  assert.ok(extractSemanticSignature('It happened in 2020.').frames[0].temporal.includes('year:2020'));
  assert.ok(extractSemanticSignature('Ship within 5 days.').frames[0].temporal.includes('deadline'));
  assert.ok(extractSemanticSignature('يجب التسليم خلال ٥ أيام.').frames[0].temporal.includes('deadline'));
  assert.ok(!extractSemanticSignature('يجب التسليم خلال ٢٠٠٠ متر.').frames[0].temporal.includes('deadline'));
  const flip = compareMeaning('It happened before 2020.', 'It happened after 2020.');
  assert.ok(flip.diffs.some((d) => d.kind === 'temporal_drift'));
});

test('regression: unseen triliteral roots round-trip diff 0 with no dictionary entry', async () => {
  const { composeFluentTextFromRoot } = await import('./algebraicTextGenerator');
  // Sound (incl. prefix-like first radical), hollow, doubled,
  // final-weak, and initial-weak unseen roots: structural
  // enact [C1-C2-C3] surface links EN <-> AR by root algebra alone.
  for (const root of ['ز-خ-ر', 'ت-د-ص', 'ن-د-ر', 'م-ه-خ', 'ه-و-ث', 'ذ-ع-ع', 'ض-ظ-ي', 'و-ج-ب']) {
    const proof = rewriteWithProof(composeFluentTextFromRoot(root));
    assert.equal(proof.semanticDiff, 0, root);
    assert.equal(proof.equivalent, true, root);
    assert.equal(proof.verified, false);
  }
  // A different structural root tag is real drift, never equivalent.
  const drift = compareMeaning(
    'The enacter enacted [ز-خ-ر] the enacted [ز-خ-ر] work.',
    'The enacter enacted [ش-م-خ] the enacted [ش-م-خ] work.',
  );
  assert.equal(drift.equivalent, false);
  assert.ok(drift.diffs.some((d) => d.kind === 'predicate_drift'));
});
