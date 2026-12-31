import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateEquationCandidates, solveEquationGeneration } from './equationCandidates';

// Smoke tests (authored, labelled smoke — not sealed validation).
test('generates VSO and SVO rival equations from surface', () => {
  const c = generateEquationCandidates('يكتب الطالب الدرس في المكتبة.', 'smoke');
  assert.ok(c.some((a) => a.predicate === 'يكتب' && a.args[0] === 'الطالب' && a.args[1] === 'الدرس'));
  assert.ok(c.every((a) => a.verified === false));
});
test('modal يمكن لNP أن V: modal never predicate, NP subject', () => {
  const c = generateEquationCandidates('يمكن للمواد أن تمتص الضوء.', 'smoke');
  assert.ok(c.some((a) => a.predicate === 'تمتص' && a.args[0] === 'المواد'));
  assert.ok(!c.some((a) => a.predicate === 'يمكن'));
});
test('أنها complement: topic subject, أنها never predicate/subject', () => {
  const c = generateEquationCandidates('الماء أساس الحياة. يعتقد العلماء أنها تدعم الحياة.', 'smoke');
  assert.ok(!c.some((a) => a.predicate === 'أنها' || a.args.includes('أنها')));
});
test('مثلا adjunct stripped from args', () => {
  const c = generateEquationCandidates('تسمح العدسات مثلا بمرور الضوء.', 'smoke');
  assert.ok(!c.some((a) => a.args.some((x) => x.includes('مثلا'))));
});
test('nominal equations is_a / part_of / simile', () => {
  const c = generateEquationCandidates('العلم هو النور. القلب جزء من الجسم. العلم مثل النور.', 'smoke');
  assert.ok(c.some((a) => a.predicate === 'is_a'));
  assert.ok(c.some((a) => a.predicate === 'part_of'));
  assert.ok(c.some((a) => a.predicate === 'simile'));
});
test('negatives: question mints nothing, ضرب موسى عيسى no role pair', () => {
  assert.equal(generateEquationCandidates('هل العلم نور؟', 'smoke').length, 0);
  const c = generateEquationCandidates('ضرب موسى عيسى.', 'smoke');
  assert.ok(!c.some((a) => a.args.length === 2));
});
test('joint adoption margin gate keeps verified false', () => {
  const r = solveEquationGeneration('يكتب الطالب الدرس. يقرأ المعلم الكتاب.', 'smoke');
  assert.ok(r.atoms.every((a) => a.verified === false));
  assert.ok(r.generated > 0);
});
