import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDocumentClaimsMultiDim, rerankMultiDim, dimVector } from './multiDim';
import { parseDocumentClaims } from './clauseParser';

// Smoke tests (authored, labelled smoke — not sealed validation).

  test('dimension vector has >=12 dimensions incl material/time/place', () => {
    const a = parseDocumentClaimsMultiDim('تنتج النباتات الأكسجين في عملية التركيب الضوئي.', 'smoke');
    assert.ok(a.length>0);
    const d = dimVector(a[0]);
    assert.ok(Object.keys(d).length>=12);
    assert.ok(d.material&&d.time&&d.place.includes('في'));
    assert.equal(a[0].verified,false);
  });
  test('keeps correct VSO reading unchanged', () => {
    const a = parseDocumentClaimsMultiDim('يغطي الماء معظم سطح الأرض.', 'smoke');
    assert.equal(a[0].args[0],'الماء');
  });
  test('repairs topic-carried subject from surface NP (ينكسف قرص الشمس)', () => {
    const doc = 'سطح الأرض يغطيه ظل القمر أثناء الكسوف. ينكسف قرص الشمس كليا.';
    const skel = parseDocumentClaims(doc, 'smoke');
    const md = parseDocumentClaimsMultiDim(doc, 'smoke');
    const ecl = md.find((x) => x.predicate.includes('ينكسف'));
    assert.ok(ecl);
    assert.ok(ecl!.args[0].includes('قرص'));
    assert.ok(skel.length>0);
  });
  test('negatives: tie mints no swapped role pair; garbage dropped', () => {
    const r = rerankMultiDim(parseDocumentClaims('ضرب موسى عيسى.', 'smoke'));
    for (const x of r) assert.equal(x.atom.verified,false);
    const g = parseDocumentClaimsMultiDim('الماء لا يعني الحياة.', 'smoke');
    assert.ok(g.every((x) => x.predicate !== 'لا'));
  });

