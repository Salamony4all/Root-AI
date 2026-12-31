import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDocumentClaims } from './clauseParser';
import { documentTypes, effectiveTypeOf, resolveKinayaTrait } from './ontology';
import type { SoilAtom } from './soilIr';

// Authored SMOKE (labelled smoke, not sealed): soil self-typing —
// document is_a graph types unknown entities, kinaya trait from soil.
const atoms = (s: string) => parseDocumentClaims(s, 'test', 'WEB_PROSE');
const mk = (predicate: string, args: string[], polarity: 'POSITIVE' | 'NEGATIVE' = 'POSITIVE'): SoilAtom => ({
  id: `t-${predicate}-${args.join('-')}`, root: 'x', wazn: 'IS_A', predicate, args, polarity,
  provenance: { tier: 'WEB_PROSE', source: 'test', claim: `${predicate} ${args.join(' ')}` }, verified: false,
});

test('soil ontology: unknown entity typed by document is_a, istiara fires', () => {
  const a = atoms('الياقوت حجر كريم. ابتسم الياقوت في الظلام.');
  assert.ok(a.some((x) => x.predicate === 'istiara' && x.args[0] === 'الياقوت' && x.verified === false));
  assert.equal(documentTypes(a).get('ياقوت')?.type, 'CONCRETE');
});

test('soil ontology: animate class keeps literal, transitive chain types', () => {
  const lit = atoms('البومة طائر ليلي. ابتسمت البومة في الليل.');
  assert.ok(!lit.some((x) => x.predicate === 'istiara'));
  assert.equal(documentTypes(lit).get('بومة')?.type, 'ANIMATE');
  const tr = atoms('الزمرد جوهرة. الجوهرة حجر. ابتسم الزمرد في الظلام.');
  assert.ok(tr.some((x) => x.predicate === 'istiara' && x.args[0] === 'الزمرد'));
  assert.deepEqual(documentTypes(tr).get('زمرد')?.via, ['جوهرة', 'حجر']);
});

test('soil ontology: conflict and negative inherit nothing; known type never retyped', () => {
  const conf = atoms('البرزخ حجر. البرزخ فكرة. ابتسم البرزخ في الظلام.');
  assert.equal(documentTypes(conf).has('برزخ'), false);
  assert.ok(!conf.some((x) => x.predicate === 'istiara'));
  const neg = documentTypes([mk('is_a', ['الياقوت', 'حجر'], 'NEGATIVE')]);
  assert.equal(neg.size, 0);
  const fig = atoms('العلم نور يهدي الإنسان.');
  assert.ok(fig.some((x) => x.predicate === 'istiara' && x.args[0] === 'العلم'));
  assert.equal(effectiveTypeOf('العلم', documentTypes(fig)), 'ABSTRACT');
});

test('soil ontology: weak wazn lean never types another entity', () => {
  // معدن is مفعل PLACE-leaning only; النحاس must not inherit PLACE
  const types = documentTypes([mk('is_a', ['النحاس', 'معدن'])]);
  assert.equal(types.has('نحاس'), false);
});

test('soil ontology: kinaya trait resolved only from soil statement', () => {
  const resolved = atoms('كثير الرماد يعني الكرم. الرجل كثير الرماد في بيته.');
  const k = resolved.find((x) => x.predicate === 'kinaya');
  assert.equal(k?.args[2], 'كرم');
  assert.ok(k?.provenance.claim.includes('trait soil'));
  assert.equal(k?.verified, false);
  const unresolved = atoms('الرجل كثير الرماد في بيته.');
  assert.equal(unresolved.find((x) => x.predicate === 'kinaya')?.args.length, 2);
  const conflict = atoms('الرجل كثير الرماد. كثير الرماد كرم. كثير الرماد يعني البخل.');
  assert.equal(conflict.find((x) => x.predicate === 'kinaya')?.args.length, 2);
  assert.equal(resolveKinayaTrait('كثير_الرماد', []), null);
});

test('soil ontology: negatives hold, growth never verified', () => {
  const a = atoms('ضرب موسى عيسى.');
  assert.ok(!a.some((x) => x.args.includes('موسى') && x.args.includes('عيسى')));
  const doc = atoms('الياقوت حجر كريم. ابتسم الياقوت في الظلام. الرجل كثير الرماد.');
  assert.ok(doc.every((x) => x.verified === false && x.provenance.tier === 'WEB_PROSE'));
});
