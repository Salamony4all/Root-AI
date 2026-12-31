/**
 * Two-layer document atoms — authored smoke tests (not sealed
 * validation). Sealed ablation logged in results file.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_LEXICON } from './lexicon';
import { parseDocumentTwoLayer, attestationScore } from './twoLayer';

test('skeleton atoms survive layers, all unverified, tier kept', () => {
  const r = parseDocumentTwoLayer(
    'الماء سائل شفاف. النباتات تنتج الأكسجين في عملية التركيب الضوئي.',
    'smoke', 'WEB_PROSE', DEFAULT_LEXICON);
  assert.ok(r.skeleton.length >= 1);
  for (const a of [...r.skeleton, ...r.plusBeam, ...r.plusSoil]) {
    assert.equal(a.verified, false);
    assert.equal(a.provenance.tier, 'WEB_PROSE');
  }
  assert.ok(r.plusSoil.length <= r.plusBeam.length);
});

test('tie sentence mints no beam atom', () => {
  const r = parseDocumentTwoLayer(
    'ضرب موسى عيسى في السوق الكبير أمس صباحا.',
    'smoke', 'WEB_PROSE', DEFAULT_LEXICON);
  assert.ok(r.plusBeam.every((a) => a.verified === false));
  // No atom may assign موسى/عيسى a definite subject-object role pair
  // from a tie: any atom naming both must not exist.
  assert.ok(!r.plusBeam.some((a) =>
    a.args.includes('موسى') && a.args.includes('عيسى')));
});

test('soil filter drops only fully unattested atoms', () => {
  const roots = new Set(['ك-ت-ب']);
  const surfaces = new Set(['طالب']);
  const base = {
    id: 'X', wazn: 'FORM_I_ACTION' as const, predicate: 'كتب',
    polarity: 'POSITIVE' as const,
    provenance: { tier: 'WEB_PROSE' as const, source: 's', claim: 'c' },
    verified: false as const,
  };
  assert.ok(attestationScore({ ...base, root: 'ك-ت-ب', args: ['طالب', 'درس'] }, roots, surfaces) >= 2);
  assert.equal(attestationScore({ ...base, root: 'ز-ز-ز', args: ['قققق', 'وووو'] }, roots, surfaces), 0);
});

test('garbage never verified', () => {
  const r = parseDocumentTwoLayer(
    'الدرس الدرس الدرس الدرس الدرس الدرس.',
    'smoke', 'WEB_PROSE', DEFAULT_LEXICON);
  assert.ok(r.plusSoil.every((a) => a.verified === false));
});
