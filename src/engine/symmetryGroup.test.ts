import test from 'node:test';
import assert from 'node:assert/strict';
import { applySymmetryOp, composeOps, orbitOf, entityGraph, parseDocumentClaimsSymmetry, rerankSymmetry } from './symmetryGroup';
import { parseDocumentClaims } from './clauseParser';
import { mkAtom } from './awzanAlgebra';

// Smoke tests (authored, labelled smoke — not sealed validation).

test('group structure: swaps are involutions, identity neutral', () => {
  assert.equal(composeOps('mutual-swap', 'mutual-swap'), 'identity');
  assert.equal(composeOps('inverse-relation', 'inverse-relation'), 'identity');
  assert.equal(composeOps('identity', 'valency-trim'), 'valency-trim');
  assert.equal(composeOps('negate', 'negate'), 'identity');
});

test('inverse relation is a symmetry: contains(x,y) <-> part_of(y,x), invariants kept', () => {
  const a = mkAtom('contains', ['الخلية', 'النواة'], 'FORM_I_ACTION', 'ح-و-ي', 'WEB_PROSE');
  const inv = applySymmetryOp(a, 'inverse-relation')!;
  assert.equal(inv.predicate, 'part_of');
  assert.deepEqual(inv.args, ['النواة', 'الخلية']);
  assert.equal(inv.root, a.root);
  assert.equal(inv.verified, false);
  const back = applySymmetryOp(inv, 'inverse-relation')!;
  assert.deepEqual(back.args, a.args);
});

test('unlicensed swap mints nothing: ضرب موسى عيسى tie stays unswapped', () => {
  const atoms = parseDocumentClaims('ضرب موسى عيسى.', 'smoke');
  for (const r of rerankSymmetry(atoms)) {
    assert.equal(r.atom.verified, false);
    assert.notEqual(r.op, 'topicalize-swap');
    assert.notEqual(r.op, 'mutual-swap');
  }
  const plain = mkAtom('ضرب', ['موسى', 'عيسى'], 'FORM_I_ACTION', 'ض-ر-ب', 'WEB_PROSE');
  assert.equal(applySymmetryOp(plain, 'mutual-swap'), null);
  assert.equal(applySymmetryOp(plain, 'topicalize-swap'), null);
  assert.equal(applySymmetryOp(plain, 'causative-lift'), null);
});

test('orbit members preserve invariants and carry dimension vectors', () => {
  const atoms = parseDocumentClaims('تنتج النباتات الأكسجين في عملية التركيب الضوئي. يغطي الماء معظم سطح الأرض.', 'smoke');
  const deg = entityGraph(atoms);
  assert.ok(atoms.length > 0);
  for (const a of atoms) for (const m of orbitOf(a, deg)) {
    assert.equal(m.invariant, true);
    assert.equal(m.atom.verified, false);
    assert.ok(Object.keys(m.dims).length >= 12);
  }
  const out = parseDocumentClaimsSymmetry('يغطي الماء معظم سطح الأرض.', 'smoke');
  assert.ok(out.length > 0 && out[0].args[0] === 'الماء');
});
