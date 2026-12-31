import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDocumentClaims } from './clauseParser';
import { DiscourseGraph, entityDims } from './discourseGraph';
// Smoke tests (authored, labelled smoke — not sealed validation).
test('discourse: possessive expands to topic, enclitic VSO subject/object', () => {
  const a = parseDocumentClaims('الذرة الشامية هي نوع من النباتات، وموطنها الأصلي هو جنوب المكسيك، واستعملها الهنود الحمر مصدرًا للدقيق.', 'smoke');
  assert.ok(a.some(x => x.args[0] === 'موطن_الذرة_الشامية_الأصلي'));
  assert.ok(a.some(x => x.predicate === 'استعمل' && x.args[0] === 'الهنود' && x.args[1] === 'الذرة_الشامية'));
  assert.ok(a.every(x => x.verified === false));
});
test('discourse: colon enumeration is not containment', () => {
  const a = parseDocumentClaims('الذرة هي محصول مهم، ومن أهم الدول المنتجة له: الصين، والبرازيل، والهند.', 'smoke');
  assert.ok(!a.some(x => x.predicate === 'contains'));
});
test('discourse: gender/number dims + pronoun resolution by salience', () => {
  assert.deepEqual(entityDims('النباتات'), { gender: 'f', number: 'pl' });
  assert.deepEqual(entityDims('المستعمرون'), { gender: 'm', number: 'pl' });
  const g = new DiscourseGraph();
  g.mention('الذرة_الشامية', 'topic'); g.mention('المكسيك', 'object');
  assert.equal(g.resolve('هي'), 'الذرة_الشامية');
});
test('discourse: topic does not drift to garbage subject', () => {
  const a = parseDocumentClaims('الذرة هي نوع من النباتات. وهي نبات حولي.', 'smoke');
  assert.ok(a.every(x => !/^(وهي|هي)$/.test(x.args[0])));
});
