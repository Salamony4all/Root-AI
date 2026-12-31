import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyRoot, generateWeakParadigm, analyzeWeakSurface } from './weakSarf';
import { soilRootOf, parseDocumentClaims } from './clauseParser';

// Smoke (authored shapes, labelled smoke — not sealed validation).
const roots = (w: string) => analyzeWeakSurface(w).map((a) => a.root);

test('weak classification: mithal/ajwaf/naqis/lafif/sound', () => {
  assert.equal(classifyRoot('و-ج-د'), 'mithal-wawi');
  assert.equal(classifyRoot('ق-و-ل'), 'ajwaf-wawi');
  assert.equal(classifyRoot('ب-ي-ع'), 'ajwaf-yai');
  assert.equal(classifyRoot('ر-م-ي'), 'naqis-yai');
  assert.equal(classifyRoot('د-ع-و'), 'naqis-wawi');
  assert.equal(classifyRoot('و-ق-ي'), 'lafif-mafruq');
  assert.equal(classifyRoot('ك-ت-ب'), 'sound');
});

test('paradigm generation: i lal equations forward', () => {
  const q = generateWeakParadigm('ق-و-ل');
  assert.deepEqual([q.past, q.imperfect, q.imperative, q.activeParticiple, q.passiveParticiple, q.masdar],
    ['قال', 'يقول', 'قل', 'قائل', 'مقول', 'قول']);
  const b = generateWeakParadigm('ب-ي-ع');
  assert.deepEqual([b.past, b.imperfect, b.imperative, b.passiveParticiple], ['باع', 'يبيع', 'بع', 'مبيع']);
  const n = generateWeakParadigm('ن-و-م', 'a');
  assert.deepEqual([n.past, n.imperfect, n.imperative], ['نام', 'ينام', 'نم']);
  const r = generateWeakParadigm('ر-م-ي');
  assert.deepEqual([r.past, r.imperfect, r.imperative, r.activeParticiple, r.passiveParticiple],
    ['رمى', 'يرمي', 'ارم', 'رام', 'مرمي']);
  const d = generateWeakParadigm('د-ع-و');
  assert.deepEqual([d.past, d.imperfect, d.imperative, d.passiveParticiple], ['دعا', 'يدعو', 'ادع', 'مدعو']);
  const w = generateWeakParadigm('و-ج-د');
  assert.deepEqual([w.past, w.imperfect, w.imperative], ['وجد', 'يجد', 'جد']);
  const kh = generateWeakParadigm('خ-ش-ي', 'a');
  assert.deepEqual([kh.past, kh.imperfect], ['خشي', 'يخشى']);
});

test('inverse analysis: imperfect weak roots repaired, ambiguity named', () => {
  assert.ok(roots('يقول').includes('ق-و-ل'));
  assert.ok(roots('يبيع').includes('ب-ي-ع'));
  assert.ok(roots('يجد').includes('و-ج-د'));
  assert.ok(roots('يضع').includes('و-ض-ع'));
  assert.ok(roots('يدعو').includes('د-ع-و'));
  assert.ok(roots('يرمي').includes('ر-م-ي'));
  // قال is genuinely ambiguous و/ي — both returned, never guessed
  assert.ok(roots('قال').includes('ق-و-ل') && roots('قال').includes('ق-ي-ل'));
  // Form VIII assimilation
  assert.ok(roots('ينتشر').includes('ن-ش-ر'));
  assert.ok(roots('يتصل').includes('و-ص-ل'));
  assert.ok(roots('يتخذ').includes('أ-خ-ذ'));
});

test('soilRootOf uses weak equations; negatives hold', () => {
  assert.equal(soilRootOf('يقول'), 'ق-و-ل');
  assert.equal(soilRootOf('يبيع'), 'ب-ي-ع');
  assert.equal(soilRootOf('يجد'), 'و-ج-د');
  assert.equal(soilRootOf('يدعو'), 'د-ع-و');
  const atoms = parseDocumentClaims('ضرب موسى عيسى.', 'smoke');
  assert.ok(!atoms.some((a) => a.predicate === 'ضرب' && a.args.length >= 2));
  assert.ok(parseDocumentClaims('يقول الطالب الحق.', 'smoke').every((a) => a.verified === false));
});
