/**
 * Valency/case/agreement reversal repair — authored smoke tests
 * (not sealed validation). Sealed audit logged in results file.
 * Wazn valency: VII resultant intransitive, VI mutual governing PP,
 * enclitic object saturates slot, dual naming subject = dual NP.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDocumentClaims, arFormOf, arVerbRoot } from './clauseParser';

const atoms = (s: string) => parseDocumentClaims(s, 'smoke', 'WEB_PROSE');
const has = (s: string, pred: string, args: string[]) =>
  atoms(s).some((a) => a.predicate === pred && JSON.stringify(a.args) === JSON.stringify(args));

test('wazn form + root algebra', () => {
  assert.equal(arFormOf('ينكسف'), 'VII');
  assert.equal(arFormOf('يتواجد'), 'VI');
  assert.equal(arFormOf('يتعرض'), 'V');
  assert.equal(arVerbRoot('ينكسف'), 'ك-س-ف');
  assert.equal(arVerbRoot('يتواجد'), 'و-ج-د');
});

test('enclitic topicalization is not reversed', () => {
  assert.ok(has('سطح الأرض يغطيه ظل القمر.', 'يغطي', ['ظل_القمر', 'سطح_الأرض']));
  assert.ok(has('الشمس يغطيها القمر.', 'يغطي', ['القمر', 'الشمس']));
  assert.ok(has('يغطي ظل القمر سطح الأرض.', 'يغطي', ['ظل_القمر', 'سطح_الأرض']));
});

test('Form VII resultant takes no bare object/adverb', () => {
  const a = atoms('ينكسف قرص الشمس كليا.');
  assert.ok(a.some((x) => x.predicate === 'ينكسف' && x.args.length === 1));
  assert.ok(!a.some((x) => x.args.includes('كليا')));
});

test('Form VI mutual governing PP, numeral modifier in subject', () => {
  assert.ok(has('لا تتواجد الأجرام الثلاثة على مستقيم واحد.', 'تتواجد', ['الأجرام_الثلاثة', 'مستقيم_واحد']));
  assert.ok(has('يتقاطع مدار القمر مع المستوى الكسوفي.', 'يتقاطع', ['مدار_القمر', 'المستوى_الكسوفي']));
});

test('dual naming subject is dual NP, main clause kept', () => {
  const s = 'يتقاطع مدار القمر مع المستوى الكسوفي في موضعين يسميان العقدة الصاعدة والعقدة النازلة.';
  assert.ok(has(s, 'يتقاطع', ['مدار_القمر', 'المستوى_الكسوفي']));
  assert.ok(has(s, 'is_a', ['موضعين', 'العقدة_الصاعدة']));
  assert.ok(has(s, 'is_a', ['موضعين', 'العقدة_النازلة']));
});

test('discourse head and passive agent valency, all unverified', () => {
  assert.ok(has('وبالرغم من أن القمر يتواجد بين الشمس والأرض فلا يحدث الكسوف.', 'يتواجد', ['القمر', 'الشمس']));
  assert.ok(has('يمتص ضوء الشمس بواسطة النباتات.', 'يمتص', ['النباتات', 'ضوء_الشمس']));
  for (const a of atoms('ينكسف قرص الشمس كليا. سطح الأرض يغطيه ظل القمر.')) {
    assert.equal(a.verified, false);
    assert.equal(a.provenance.tier, 'WEB_PROSE');
  }
});
