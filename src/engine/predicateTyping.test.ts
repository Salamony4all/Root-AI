import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDocumentClaims } from './clauseParser';

// Smoke tests (authored, labelled smoke — not sealed validation).
// Predicate typing: PP/glue heads, ظرف is_a objects, bare passive
// description and truncated nominal duplicates mint no growth.
const atoms = (t: string) => parseDocumentClaims(t, 'smoke');

test('PP-headed is_a subject and truncated duplicate dropped, definition kept', () => {
  const a = atoms('عزم القصور الذاتي هو مقياس لمقاومة الجسم للتغير في سرعته الزاوية. ويعرف لجسم يدور حول محور ثابت بأنه حاصل ضرب الكتلة في مربع البعد.');
  assert.ok(!a.some((x) => x.args.some((g) => g.startsWith('لجسم'))));
  assert.ok(!a.some((x) => x.predicate === 'حاصل'));
  assert.ok(a.some((x) => x.predicate === 'is_a' && x.args[0] === 'عزم_القصور_الذاتي'));
  assert.ok(a.every((x) => x.verified === false && x.provenance.tier === 'WEB_PROSE'));
});
test('glue adjunct arg dropped, verbal core kept; PP predicate mints nothing', () => {
  const a = atoms('تزداد القوة وفي المقابل تقل السرعة عندما يتحرك الجسم.');
  assert.ok(a.some((x) => x.predicate === 'تزداد' && x.args.join() === 'القوة'));
  assert.ok(!a.some((x) => x.args.some((g) => g.includes('وفي'))));
  assert.ok(!atoms('تكون الطاقة في لحظة معينة ثابتة.').some((x) => x.predicate === 'في'));
});
test('bare passive description reversed atom dropped; بأنه definition kept as is_a', () => {
  assert.ok(!atoms('يوصف تدفق الشحنات التيار الكهربائي في الموصل.').some((x) => x.predicate === 'يوصف'));
  const a = atoms('يوصف التيار الكهربائي بأنه تدفق الشحنات في الموصل.');
  assert.ok(a.some((x) => x.predicate === 'is_a' && x.args[0] === 'التيار_الكهربائي'));
});
test('is_a into ظرف class dropped; ظرف subject class kept', () => {
  const a = atoms('السرعة هي لحظة تغير الموضع بالنسبة للزمن.');
  assert.ok(!a.some((x) => x.predicate === 'is_a'));
  assert.ok(!a.some((x) => x.args[0] === 'حظة'));
  assert.ok(atoms('الفجر هو وقت طلوع الشمس.').some((x) => x.predicate === 'is_a'));
});
test('negatives and earlier breakers hold', () => {
  const a = atoms('ضرب موسى عيسى.');
  assert.ok(!a.some((x) => x.args.length === 2 && x.args.includes('موسى') && x.args.includes('عيسى')));
  assert.equal(atoms('هل كتب الطالب الدرس؟').length, 0);
  assert.ok(atoms('العلم كالنور.').some((x) => x.predicate === 'simile'));
  assert.ok(!atoms('العلم كالنور.').some((x) => x.predicate === 'is_a'));
  assert.ok(atoms('الكتلة هي كمية المادة في الجسم.').some((x) => x.predicate === 'is_a' && x.args[1] === 'كمية_المادة'));
});
test('English glue predicate dropped, clean is_a kept', () => {
  const a = atoms('The force is a vector quantity.');
  assert.ok(a.some((x) => x.predicate === 'is_a' && x.args.join() === 'force,vector_quantity'));
});
test('verb-as-subject, quantifier PP subject, idafa truncation, loanword residue dropped', () => {
  const a = atoms('يمكن أن يقاس التيار بأحد أجهزة القياس ذات المحرك. والسبب يرجع لقانون أمبير الذي وضعه العالم الفرنسي. فإن شدة التيار الكهربائي تقاس بالأمبير.');
  assert.ok(!a.some((x) => x.args[0] === 'بأحد'));
  assert.ok(!a.some((x) => x.predicate === 'أمبير'));
  assert.ok(!a.some((x) => x.predicate === 'is_a' && x.args[0] === 'شدة'));
  assert.ok(!atoms('اكتشف العلماء أن الغاز ينتشر في الفراغ.').some((x) => x.args[0] === 'اكتشف'));
  assert.ok(atoms('التحويل هو تغير الطاقة من شكل إلى آخر.').some((x) => x.predicate === 'is_a'));
  assert.ok(a.every((x) => x.verified === false));
});
