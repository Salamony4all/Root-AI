import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDocumentClaims } from './clauseParser';
import { deglueNP, completeGenericObject } from './compositionGlue';

// Smoke (authored shapes, labelled smoke — not sealed validation).
const atoms = (s: string) => parseDocumentClaims(s, 'smoke');

test('glue predicate heads no production', () => {
  const a = atoms('المجال المغناطيسي المتغير يخلق مجالا كهربائيا، وبسبب هذه التبادلية يصبح المجال الكهرطيسي واحدا');
  assert.ok(!a.some((x) => x.predicate === 'وبسبب'));
  assert.ok(a.every((x) => !x.verified));
});

test('glue token inside NP arg is boundary', () => {
  assert.equal(deglueNP('مجالا_وبالمثل', false), 'مجالا');
  assert.equal(deglueNP('قوة_الجاذبية_ولذلك', false), 'قوة_الجاذبية');
  assert.equal(deglueNP('نتيجة_حركة_الشحنات', false), 'حركة_الشحنات');
  const a = atoms('المجال المغناطيسي المتغير يخلق مجالا كهربائيا، وبالمثل يخلق المجال الكهربائي مجالا مغناطيسيا');
  assert.ok(a.some((x) => x.predicate === 'يخلق' && !x.args.join('_').includes('بالمثل')));
});

test('glued V+NP subject repairs to NP', () => {
  assert.equal(deglueNP('يؤثر_مجال_مغناطيسي', true), 'مجال_مغناطيسي');
  assert.equal(deglueNP('المجال_المغناطيسي', true), 'المجال_المغناطيسي');
});

test('is_a PP object is not a nominal class', () => {
  const a = atoms('الرسوب هو ترسب الجسيمات بالجاذبية في قاع الحوض');
  assert.ok(!a.some((x) => x.predicate === 'is_a' && x.args[1]?.startsWith('بال')));
});

test('generic masdar object completes compositionally', () => {
  assert.equal(
    completeGenericObject('وجود', 'يسبب المجال المغناطيسي في وجود تلك القوى المغناطيسية المصاحبة'),
    'وجود_القوى_المغناطيسية');
  const a = atoms('ينشأ المجال المغناطيسي نتيجة حركة الشحنات الكهربائية');
  assert.ok(a.every((x) => !x.args.some((arg) => arg.split('_').includes('نتيجة'))));
  assert.ok(a.every((x) => !x.verified));
});

test('negatives hold: tie mints no role pair, question mints nothing', () => {
  const a = atoms('ضرب موسى عيسى');
  assert.ok(!a.some((x) => x.predicate === 'ضرب' && x.args.length === 2));
  const q = atoms('هل العلم نور؟');
  assert.ok(!q.some((x) => x.predicate === 'is_a'));
});
