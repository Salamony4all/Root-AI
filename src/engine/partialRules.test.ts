import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDocumentClaims } from './clauseParser';
import { expandShadda, contractShadda, hamzaSeat, hamzaInitial, sunMoon, surfaceVariants,
  tibaqPairs, jinasPairs, iltifatShift, ijazItnaab, tanafurOf, qiyasViolation,
  repetitionOf, taqidManawiOf, numberPhraseAt } from './partialRules';
import { rhetoricVector, fasahaOf } from './balagha';
import { coverageSummary } from './coverageMatrix';

// Smoke (authored shapes, labelled smoke — not sealed validation).
const atoms = (s: string) => parseDocumentClaims(s, 'smoke');

test('NA-18 zarf temporal/locative equations', () => {
  const a = atoms('بعد انتهاء المطر ظهرت الشمس');
  assert.ok(a.some((x) => x.predicate === 'after' && x.args[0] === 'انتهاء_المطر'));
  assert.ok(a.some((x) => x.predicate === 'ظهرت' && x.args[0] === 'الشمس'));
  const b = atoms('قبل وصول الماء كان الجو باردا');
  assert.ok(b.some((x) => x.predicate === 'before' && x.args[0] === 'وصول_الماء'));
  assert.ok(b.some((x) => x.predicate === 'بارد' && x.args[0] === 'الجو'));
  const c = atoms('الكتاب فوق الطاولة');
  assert.ok(c.some((x) => x.predicate === 'فوق' && x.args[0] === 'الكتاب' && x.args[1] === 'الطاولة'));
  const d = atoms('جلس الطالب أمام المعلم');
  assert.ok(d.some((x) => x.predicate === 'أمام' && x.args[0] === 'الطالب' && x.args[1] === 'المعلم'));
  assert.ok(!d.some((x) => x.args[0] === 'جلس_الطالب')); // glue subject superseded
  const e = atoms('الماء أساس الحياة. عندها يبدأ الترسيب');
  assert.ok(e.some((x) => x.predicate === 'when' && x.args[0] !== 'عندها')); // topic resolved
  assert.ok(e.every((x) => !x.verified));
});

test('NA-26 number agreement + count atom', () => {
  assert.deepEqual(numberPhraseAt(['ثلاثة', 'كتب'], 0)?.agreement, 'gen-plural');
  assert.deepEqual(numberPhraseAt(['أحد', 'عشر', 'كتابا'], 0)?.value, 11);
  assert.deepEqual(numberPhraseAt(['أحد', 'عشر', 'كتابا'], 0)?.agreement, 'tamyiz-acc');
  assert.deepEqual(numberPhraseAt(['عشرون', 'كتابا'], 0)?.value, 20);
  assert.deepEqual(numberPhraseAt(['مئة', 'كتاب'], 0)?.agreement, 'gen-singular');
  const a = atoms('عشرون كتابا على الطاولة');
  assert.ok(a.some((x) => x.predicate === 'count' && x.args[0] === 'كتاب' && x.attr?.value === 20));
  assert.ok(!a.some((x) => x.predicate === 'عشرون')); // number-as-predicate glue dropped
  const b = atoms('اشتريت أحد عشر كتابا');
  assert.ok(b.some((x) => x.predicate === 'count' && x.attr?.value === 11));
  assert.ok(!b.some((x) => x.args.some((y) => y.includes('أحد_عشر'))));
  const c = atoms('في الفصل خمسة طلاب');
  assert.ok(c.some((x) => x.predicate === 'count' && x.attr?.value === 5));
  assert.equal(c.filter((x) => x.predicate === 'في').length, 1); // reversed duplicate dropped
});

test('AL-03/05/06/07 alphabet equations', () => {
  assert.equal(expandShadda('مدّ'), 'مدد');
  assert.equal(contractShadda('مدد'), 'مدّ');
  assert.equal(hamzaSeat('kasra', 'fatha'), 'ئ');
  assert.equal(hamzaSeat('fatha', 'damma'), 'ؤ');
  assert.equal(hamzaSeat('sukun', 'fatha'), 'أ');
  assert.equal(hamzaSeat('sukun', 'sukun'), 'ء');
  assert.equal(hamzaInitial('kasra'), 'إ');
  assert.equal(sunMoon('الشمس').kind, 'sun');
  assert.equal(sunMoon('الشمس').pronounced, 'اشّمس');
  assert.equal(sunMoon('القمر').kind, 'moon');
  assert.equal(sunMoon('القمر').pronounced, 'القمر');
  assert.ok(surfaceVariants('مدرسة').includes('مدرسه'));
  assert.ok(surfaceVariants('موسى').includes('موسي'));
});

test('BA-08/09/11/15 balagha operators', () => {
  assert.ok(tibaqPairs('العلم نور والجهل ظلام').length >= 1);
  assert.equal(tibaqPairs('العلم نور').length, 0);
  assert.ok(jinasPairs('كتب الطالب وكاتب الرسالة حضر').some((p) => p.root === 'ك-ت-ب'));
  assert.equal(jinasPairs('كتب كتب الطالب').length, 0); // repetition not jinas
  assert.deepEqual(iltifatShift('أنت تعلم وهو يعلم'), { from: '2', to: '3' });
  assert.equal(iltifatShift('هو يعلم وهي تعلم'), null);
  assert.ok(ijazItnaab('العلم نور').ijaz > ijazItnaab('العلم الذي يدرسه الطالب في المدرسة كل يوم نور يهدي صاحبه').ijaz);
  assert.ok(ijazItnaab('العلم نور أعني ضياء العقل').itnaab);
  const v = rhetoricVector('العلم نور والجهل ظلام');
  assert.ok(v.tibaq);
});

test('FA-03/05/06/07 fasaha equations', () => {
  assert.ok(tanafurOf('كتب كاتب الدرس') > 0);
  assert.ok(qiyasViolation('استقوم'));
  assert.ok(!qiyasViolation('استقام'));
  assert.ok(repetitionOf('العلم العلم العلم نور') > 0);
  assert.ok(taqidManawiOf('ابتسم الصباح') > 0);
  assert.ok(fasahaOf('العلم نور') > fasahaOf('العلم العلم العلم نور'));
});

test('negatives + matrix zero partial', () => {
  const a = atoms('ضرب موسى عيسى');
  assert.ok(!a.some((x) => x.args.includes('موسى') && x.args.includes('عيسى')));
  assert.equal(atoms('هل الكتاب فوق الطاولة؟').filter((x) => x.predicate === 'فوق').length, 0);
  const s = coverageSummary();
  assert.equal(s.partial, 0);
  assert.equal(s.missing, 0);
  assert.equal(s.covered, s.total);
});
