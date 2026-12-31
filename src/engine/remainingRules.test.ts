import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDocumentClaims } from './clauseParser';
import { waslClass, elideWasl, tasghirOf, analyzeTasghir, marraOf, hayaOf, analyzeMarraHaya, tawriyaOf, husnTalilOf, gharabaOf } from './remainingRules';
import { rhetoricVector } from './balagha';
import { coverageSummary } from './coverageMatrix';

// Smoke (authored shapes, labelled smoke — not sealed validation).
const atoms = (s: string) => parseDocumentClaims(s, 'smoke');

test('AL-10 wasl/qata equations', () => {
  assert.equal(waslClass('الكتاب'), 'wasl');
  assert.equal(waslClass('ابن'), 'wasl');
  assert.equal(waslClass('استقال'), 'wasl');
  assert.equal(waslClass('انطلق'), 'wasl');
  assert.equal(waslClass('اكتب'), 'wasl');
  assert.equal(waslClass('أكرم'), 'qata');
  assert.equal(waslClass('أنا'), 'qata');
  assert.equal(elideWasl('قال', 'الكتاب'), 'لكتاب');
  assert.equal(elideWasl('', 'الكتاب'), 'الكتاب'); // utterance-initial retained
  assert.equal(elideWasl('قال', 'أكرم'), 'أكرم'); // qata never elides
});

test('SA-13 tasghir generation + inverse, ambiguity named', () => {
  assert.equal(tasghirOf('ك-ت-ب'), 'كتيب');
  assert.equal(tasghirOf('ش-ج-ر', true), 'شجيرة');
  assert.equal(tasghirOf('د-ر-ه-م'), 'دريهم');
  assert.equal(analyzeTasghir('كتيب')[0].root, 'ك-ت-ب');
  assert.match(analyzeTasghir('كتيب')[0].ambiguousWith, /adjective/);
  assert.equal(analyzeTasghir('دريهم')[0].root, 'د-ر-ه-م');
});

test('SA-14 marra/haya generation + inverse + document mint', () => {
  assert.equal(marraOf('ض-ر-ب'), 'ضربة');
  assert.equal(hayaOf('ج-ل-س'), 'جلسة');
  assert.deepEqual(analyzeMarraHaya('ضربة')[0].kinds, ['marra', "hay'a"]); // unvoweled ambiguity
  assert.equal(analyzeMarraHaya('انطلاقة')[0].root, 'ط-ل-ق');
  assert.ok(atoms('ضربت الكرة ضربة واحدة.').some((a) => a.predicate === 'marra' && a.args[1] === 'ضربة'));
  assert.ok(atoms('جلسة الأمير حسنة.').some((a) => a.predicate === "hay'a"));
});

test('NA-17 maful maahu accompaniment, coordination guard', () => {
  const a = atoms('سرت والنيلا.');
  assert.ok(a.some((x) => x.predicate === 'accompany' && x.args[1] === 'النيل'));
  assert.ok(!a.some((x) => x.args.includes('النيلا'))); // not object mistype
  assert.ok(!atoms('جاء زيد وعمرو.').some((x) => x.predicate === 'accompany'));
});

test('NA-29 ighra/tahdhir mint no fact; NA-30 ikhtisas', () => {
  assert.ok(atoms('إياك والكذب.').some((a) => a.predicate === 'warn' && a.args[1] === 'الكذب'));
  assert.ok(atoms('إياك أن تكذب.').some((a) => a.predicate === 'warn'));
  assert.ok(atoms('الصدق الصدق.').some((a) => a.predicate === 'urge' && a.args[0] === 'صدق'));
  assert.ok(!atoms('إياك والكذب.').some((a) => a.predicate === 'is_a'));
  const ik = atoms('نحن العرب نكرم الضيف.');
  assert.ok(ik.some((a) => a.predicate === 'specify' && a.args[1] === 'العرب'));
  assert.ok(ik.some((a) => a.predicate === 'نكرم' && a.args[0] === 'نحن' && a.args[1] === 'الضيف'));
  const neg = atoms('نحن معشر الأنبياء لا نورث.');
  assert.ok(neg.some((a) => a.predicate === 'specify'));
  assert.ok(neg.some((a) => a.predicate === 'نورث' && a.polarity === 'NEGATIVE'));
});

test('BA-13 tawriya soil senses unresolved; BA-14 husn talil figurative', () => {
  const taw = tawriyaOf('رأيت عين الماء تتدفق', { عين: { near: 'عضو البصر', far: 'ينبوع', farCollocates: ['الماء', 'تتدفق'] } });
  assert.equal(taw?.far, 'ينبوع');
  assert.equal(taw?.intended, 'unresolved');
  assert.equal(tawriyaOf('رأيت عين الماء تتدفق'), null); // no soil senses, no guess
  assert.ok(atoms('ابتسم الصباح فرحا بقدوم النهار.').some((a) => a.predicate === 'husn_talil'));
  assert.ok(!atoms('ابتسم الصباح فرحا بقدوم النهار.').some((a) => a.predicate === 'istiara'));
  assert.ok(atoms('ابتسم الصباح.').some((a) => a.predicate === 'istiara')); // no cause, plain istiara
  assert.equal(husnTalilOf('ابتسم الطفل فرحا'), null); // animate subject literal
  assert.equal(rhetoricVector('ابتسم الصباح فرحا بقدوم النهار').husnTalil, true);
});

test('FA-04 gharaba soil frequency; negatives hold', () => {
  assert.equal(gharabaOf('العلم نور', new Map([['العلم', 100], ['نور', 100]])), 0);
  assert.ok(gharabaOf('زخرف بلقيس', new Map()) > 0.5);
  assert.equal(gharabaOf('العلم نور'), 0);
  assert.ok(!atoms('ضرب موسى عيسى.').some((a) => a.args.includes('موسى') && a.args.includes('عيسى')));
  assert.equal(atoms('هل الصدق الصدق؟').length, 0); // question mints nothing
  assert.ok(atoms('إياك والكذب.').every((a) => a.verified === false));
});

test('coverage matrix: no missing rules remain', () => {
  const s = coverageSummary();
  assert.equal(s.total, 77);
  assert.equal(s.covered + s.partial + s.missing, 77);
  assert.equal(s.missing, 0, `missing=${s.missing}`);
});
