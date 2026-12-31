import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ARABIC_RULES, coverageSummary } from './coverageMatrix';
import { parseDocumentClaims } from './clauseParser';

// Smoke (authored shapes, labelled smoke — not sealed validation).
const atoms = (s: string) => parseDocumentClaims(s, 'smoke');
const has = (s: string, pred: string, arg0?: string) =>
  atoms(s).some((a) => a.predicate === pred && (!arg0 || a.args[0] === arg0) && a.verified === false);

test('coverage matrix: five domains, equations, honest statuses', () => {
  const sum = coverageSummary();
  assert.equal(sum.total, ARABIC_RULES.length);
  assert.ok(sum.total >= 60);
  for (const d of ['alphabet', 'sarf', 'nahw', 'balagha', 'fasaha'] as const)
    assert.ok(sum.byDomain[d].total >= 7, d);
  assert.ok(ARABIC_RULES.every((r) => r.equation.length > 5 && r.evidence.length > 3));
  assert.equal(sum.missing, 0); assert.equal(sum.partial, 0); // all equations implemented+smoke-tested; sealed precision still not crossed, no breakthrough claim
  assert.equal(sum.highestMissing.length, 0);
});

test('nahw equations: conditional / istithna / la-nafia', () => {
  assert.ok(has('إن تدرس تنجح.', 'implies', 'تدرس'));
  assert.ok(has('من يجتهد ينجح.', 'implies', 'يجتهد'));
  assert.ok(has('لولا الماء لهلكت الكائنات.', 'implies', 'لا_الماء'));
  assert.ok(has('حضر الطلاب إلا طالبا واحدا.', 'except'));
  assert.ok(atoms('لا طالب في الفصل.').some((a) => a.predicate === 'في' && a.polarity === 'NEGATIVE'));
  // inna nominal is not conditional
  assert.ok(!atoms('إن العلم نافع.').some((a) => a.predicate === 'implies'));
});

test('nahw equations: hal / mutlaq / purpose / zanna / shuru', () => {
  assert.ok(has('عاد الجيش منتصرا.', 'hal', 'الجيش'));
  assert.ok(has('عاد الجيش منتصرا.', 'عاد', 'الجيش'));
  assert.ok(!atoms('عاد الجيش منتصرا.').some((a) => a.predicate === 'منتصر'));
  assert.ok(has('شربت الماء شربا سريعا.', 'manner'));
  assert.ok(has('سافرت طلبا للعلم.', 'purpose'));
  assert.ok(has('ظننت العلم نافعا.', 'belief', 'العلم'));
  assert.ok(has('أخذ الطالب يكتب الدرس.', 'aspect', 'الطالب'));
  assert.ok(has('أخذ الطالب يكتب الدرس.', 'يكتب', 'الطالب'));
  // kana predicate is not hal
  assert.ok(!atoms('أصبح الماء بخارا.').some((a) => a.predicate === 'hal'));
});

test('nahw equations: taajjub / madh / badal / nida / zarf', () => {
  assert.ok(has('ما أجمل السماء.', 'أجمل', 'السماء'));
  assert.ok(has('نعم الرجل زيد.', 'praise', 'زيد'));
  assert.ok(has('جاء الطالب نفسه.', 'جاء', 'الطالب'));
  assert.ok(has('يا طالب العلم اجتهد.', 'اجتهد', 'طالب_العلم'));
  assert.ok(has('عند وصول الماء إلى درجة الغليان يتبخر.', 'when'));
});

test('negatives: question mints nothing, tie mints no role pair, never verified', () => {
  assert.equal(atoms('هل العلم نور؟').filter((a) => a.predicate === 'is_a').length, 0);
  const tie = atoms('ضرب موسى عيسى.');
  assert.ok(!tie.some((a) => a.args.includes('موسى') && a.args.includes('عيسى')));
  assert.ok(atoms('إن تدرس تنجح. حضر الطلاب إلا طالبا.').every((a) => a.verified === false));
});
