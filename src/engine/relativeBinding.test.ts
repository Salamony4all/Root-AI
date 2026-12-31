import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDocumentClaims } from './clauseParser';

// Smoke tests (authored, labelled smoke — not sealed validation).
// Relative binding wired into the LIVE skeleton parseDocumentClaims.
const has = (text: string, pred: string, args: string[]) =>
  parseDocumentClaims(text, 'smoke').some((a) => a.predicate === pred && a.args.join() === args.join() && a.verified === false);

test('definite relative: antecedent maximal NP is subject', () => {
  assert.ok(has('الطالب الذي يقرأ الكتاب مجتهد.', 'يقرأ', ['الطالب', 'الكتاب']));
  assert.ok(has('العلم الذي ينتشر بين الناس نور.', 'ينتشر', ['العلم']));
});
test('indefinite antecedent binds verb, definite topic does not', () => {
  const atoms = parseDocumentClaims('الزخم الزاوي لجسم يتحرك حول محور ثابت.', 'smoke');
  assert.ok(atoms.some((a) => a.predicate === 'يتحرك' && a.args[0] === 'جسم'));
  assert.ok(!atoms.some((a) => a.predicate === 'يتحرك' && a.args[0] === 'الزخم_الزاوي'));
  assert.ok(!atoms.some((a) => a.predicate === 'is_a' && a.args[1] === 'لجسم'));
  assert.ok(has('جسم صغير يتحرك بسرعة كبيرة.', 'يتحرك', ['جسم_صغير']));
});
test('coordinated relative verb inherits bound subject', () => {
  assert.ok(has('القوة التي تؤثر في الجسم وتؤدي إلى تسارعه كبيرة.', 'تؤثر', ['القوة', 'الجسم']));
  assert.ok(has('القوة التي تؤثر في الجسم وتؤدي إلى تسارعه كبيرة.', 'تؤدي', ['القوة', 'تسارعه']));
});
test('resumptive enclitic: subject after verb, antecedent object, no الذي garbage', () => {
  const atoms = parseDocumentClaims('الكتاب الذي قرأه الطالب مفيد.', 'smoke');
  assert.ok(atoms.some((a) => a.predicate === 'قرأ' && a.args.join() === 'الطالب,الكتاب'));
  assert.ok(!atoms.some((a) => a.predicate === 'الذي'));
});
test('naming after relative mints is_a, naming verb not predicate', () => {
  const atoms = parseDocumentClaims('الطاقة التي تتحول إلى حرارة تسمى طاقة حرارية.', 'smoke');
  assert.ok(atoms.some((a) => a.predicate === 'is_a' && a.args.join() === 'الطاقة,طاقة_حرارية'));
  assert.ok(!atoms.some((a) => a.predicate === 'تسمى'));
});
test('negatives: question mints nothing, indeclinable no role pair', () => {
  assert.equal(parseDocumentClaims('هل الطالب الذي يقرأ الكتاب مجتهد؟', 'smoke').length, 0);
  const atoms = parseDocumentClaims('ضرب موسى عيسى.', 'smoke');
  assert.ok(!atoms.some((a) => a.args.length === 2 && a.args.includes('موسى') && a.args.includes('عيسى')));
  assert.ok(atoms.every((a) => a.verified === false));
});
