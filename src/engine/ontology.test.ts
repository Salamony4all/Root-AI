import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDocumentClaims } from './clauseParser';
import { semTypeOf, sajPairs, kinayaPhrase } from './ontology';
import { rhetoricVector } from './balagha';

// Authored SMOKE (labelled smoke, not sealed): semantic-type ontology
// dimension — isti'ara / kinaya / saj' / hadhf over balagha operators.
const atoms = (s: string) => parseDocumentClaims(s, 'test', 'WEB_PROSE');

test('ontology: semType from wazn algebra + seed fields', () => {
  assert.equal(semTypeOf('الطالب'), 'ANIMATE');
  assert.equal(semTypeOf('العلم'), 'ABSTRACT');
  assert.equal(semTypeOf('الصباح'), 'TIME');
  assert.equal(semTypeOf('الحجر'), 'CONCRETE');
  assert.equal(semTypeOf('استخراج'), 'EVENT');
  assert.equal(semTypeOf('مفتاح'), 'INSTRUMENT');
  assert.equal(semTypeOf('مكتوب'), 'PATIENT');
});

test('ontology: istiara selectional mismatch, never literal', () => {
  for (const s of ['ابتسم الصباح للناس.', 'ضحك البرق في السماء.', 'بكى السحاب على الأرض.', 'نطق الحجر بالحق.']) {
    const a = atoms(s);
    assert.ok(a.some((x) => x.predicate === 'istiara'), s);
    assert.ok(a.every((x) => x.verified === false), s);
  }
  const lit = atoms('ابتسم الطفل لأمه.');
  assert.ok(lit.some((x) => x.predicate === 'ابتسم' && x.args[0] === 'الطفل'));
  assert.ok(!lit.some((x) => x.predicate === 'istiara'));
  assert.equal(rhetoricVector('ضحك البرق').istiaara, true);
});

test('ontology: is_a across disjoint types is istiara, same type stays is_a', () => {
  const fig = atoms('العلم نور يهدي الإنسان.');
  assert.ok(fig.some((x) => x.predicate === 'istiara' && x.args[0] === 'العلم'));
  assert.ok(!fig.some((x) => x.predicate === 'is_a'));
  const lit = atoms('العلم قوة.');
  assert.ok(lit.some((x) => x.predicate === 'is_a'));
});

test('ontology: kinaya trait phrase, trait unresolved unverified', () => {
  const a = atoms('الرجل كثير الرماد في بيته.');
  assert.ok(a.some((x) => x.predicate === 'kinaya' && x.args[1] === 'كثير_الرماد' && x.verified === false));
  const b = atoms('هو طويل النجاد.');
  assert.ok(b.some((x) => x.predicate === 'kinaya'));
  assert.equal(kinayaPhrase('كثير_الماء'), false);
  assert.equal(rhetoricVector('هو كثير الرماد').kinaya, true);
});

test('ontology: hadhf conjunct ellipsis recovers elided verb', () => {
  const a = atoms('كتب الطالب الدرس والمعلم الكتاب.');
  assert.ok(a.some((x) => x.predicate === 'كتب' && x.args[0] === 'الطالب' && x.args[1] === 'الدرس'));
  assert.ok(a.some((x) => x.predicate === 'كتب' && x.args[0] === 'المعلم' && x.args[1] === 'الكتاب'));
});

test('ontology: saj rhyme is form only; negatives hold', () => {
  assert.ok(sajPairs('العلم في الصدور، والعمل في الأمور، والصدق في القلوب') >= 1);
  assert.equal(sajPairs('كتب الطالب الدرس في المدرسة اليوم'), 0);
  const a = atoms('ضرب موسى عيسى.');
  assert.ok(!a.some((x) => x.args.includes('موسى') && x.args.includes('عيسى')));
  const plain = atoms('كتب الطالب الدرس.');
  assert.ok(plain.some((x) => x.predicate === 'كتب' && x.args[0] === 'الطالب'));
});
