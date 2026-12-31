import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDocumentClaims } from './clauseParser';
import { isWellFormedNP, isVerbPredicate, completeNP } from './skeletonGrammar';

// Authored SMOKE (labelled smoke, not sealed): compositional skeleton
// grammar productions — NP completion, verb-slot category, garbage gate.
const atoms = (s: string) => parseDocumentClaims(s, 'test', 'WEB_PROSE');

test('grammar: NP production rejects closed-class arguments', () => {
  assert.equal(isWellFormedNP('السرعة_المتجهة'), true);
  assert.equal(isWellFormedNP('و_السرعة'), false); // conj token: pipeline strips it before check
  assert.equal(isWellFormedNP('حيث'), false);
  assert.equal(isWellFormedNP('هو'), false);
  assert.equal(isWellFormedNP('من_حيث'), false);
});

test('grammar: verb slot is morphology, masdar/noun predicates rejected', () => {
  const mk = (predicate: string, wazn: string, claim = '') => ({ predicate, wazn, provenance: { claim } } as never);
  assert.equal(isVerbPredicate(mk('يتغير', 'FORM_I_ACTION')), true);
  assert.equal(isVerbPredicate(mk('تحديد', 'FORM_I_ACTION')), false); // تفعيل masdar
  assert.equal(isVerbPredicate(mk('كمية', 'FORM_I_ACTION', 'كمية تسارع كائن ما هي عبارة')), false);
  assert.equal(isVerbPredicate(mk('عملية', 'FORM_I_ACTION', 'تقوم النباتات بعملية التركيب')), true);
  assert.equal(isVerbPredicate(mk('is_a', 'IS_A')), true);
});

test('grammar: truncated idafa/unit NP completed from claim', () => {
  assert.equal(completeNP('معدل', 'هو معدل تغير السرعة المتجهة بالنسبة للزمن'),
    'معدل_تغير_السرعة_المتجهة');
  assert.equal(completeNP('متر', 'هي متر في الثانية المربعة'),
    'متر_في_الثانية_المربعة');
  assert.equal(completeNP('السرعة', 'السرعة هي كمية'), 'السرعة'); // definite head untouched
});

test('grammar: document atoms garbage-gated, growth unverified', () => {
  const a = atoms('التسارع هو معدل تغير السرعة المتجهة بالنسبة للزمن. التسارع كمية متجهة، من حيث الاتجاه و السرعة.');
  assert.ok(a.some((x) => x.predicate === 'is_a' && x.args[1] === 'معدل_تغير_السرعة_المتجهة'));
  assert.ok(!a.some((x) => x.args.some((g) => g.startsWith('و_'))));
  assert.ok(!a.some((x) => x.args.includes('الاتجاه') && x.predicate === 'is_a'));
  assert.ok(a.every((x) => x.verified === false && x.provenance.tier === 'WEB_PROSE'));
});

test('grammar: negative tie shape mints no role pair via document path', () => {
  const a = atoms('ضرب موسى عيسى');
  assert.ok(!a.some((x) => x.args[0] === 'موسى' && x.args[1] === 'عيسى' && x.predicate === 'ضرب'));
});
