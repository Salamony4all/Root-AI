import { test } from 'node:test';
import assert from 'node:assert/strict';
import { solveComposition, parseDocumentClaimsSolver, equationScore } from './compositionSolver';
import { parseDocumentClaims } from './clauseParser';
import type { SoilAtom } from './soilIr';

// Smoke tests (authored, labelled smoke — not sealed validation).
const mk = (predicate: string, args: string[], claim: string, root = 'ك-ت-ب'): SoilAtom => ({
  id: predicate + args.join(), root, wazn: 'FORM_I_ACTION', predicate, args,
  polarity: 'POSITIVE', provenance: { tier: 'WEB_PROSE', source: 'smoke', claim }, verified: false,
});

// compositionSolver smoke
test('duplicate equation in one claim is dropped jointly', () => {
    const a = mk('يكتب', ['الطالب', 'الدرس'], 'يكتب الطالب الدرس');
    const r = solveComposition([a, { ...a, id: 'dup' }]);
    assert.equal(r.atoms.length, 1);
    assert.equal(r.atoms[0].verified, false);
  });
test('garbage particle predicate dropped, clean atom kept', () => {
    const g = mk('أنها', ['الماء', 'الحياة'], 'أنها الماء الحياة', 'أ-ن-ن');
    const c = mk('يكتب', ['الطالب', 'الدرس'], 'يكتب الطالب الدرس');
    const r = solveComposition([g, c]);
    assert.equal(r.atoms.some((x) => x.predicate === 'أنها'), false);
    assert.equal(r.atoms.some((x) => x.predicate === 'يكتب'), true);
  });
test('clean skeleton stands unchanged (margin gate)', () => {
    const atoms = parseDocumentClaims('كتب الطالب الدرس. العلم نور.', 'smoke');
    const r = solveComposition(atoms);
    assert.equal(r.atoms.length, atoms.length);
  });
test('equation score prefers VSO order over reversal', () => {
    const a = mk('يكتب', ['الطالب', 'الدرس'], 'يكتب الطالب الدرس');
    assert.ok(equationScore(a, ['الطالب', 'الدرس']) > equationScore(a, ['الدرس', 'الطالب']));
  });
test('question mints nothing; tie mints no role pair', () => {
    assert.equal(parseDocumentClaimsSolver('هل العلم نور؟', 'smoke').length, 0);
    const tie = parseDocumentClaimsSolver('ضرب موسى عيسى.', 'smoke');
    assert.equal(tie.some((x) => x.args.includes('موسى') && x.args.includes('عيسى')), false);
  });
test('solver atoms stay unverified with tier preserved', () => {
    const atoms = parseDocumentClaimsSolver('الماء أساس الحياة. يحتوي الماء على الأكسجين.', 'smoke');
    for (const a of atoms) { assert.equal(a.verified, false); assert.equal(a.provenance.tier, 'WEB_PROSE'); }
  });

import { hardReject } from './compositionSolver';
test('hard rejections: intransitive VII direct object, adjunct PP object, gender clash SVO', () => {
  assert.equal(hardReject(mk('ينكسر', ['الزجاج', 'الحجر'], 'ينكسر الزجاج الحجر'), ['الزجاج', 'الحجر']), true);
  assert.equal(hardReject(mk('يكتب', ['الطالب', 'المكتبة'], 'يكتب الطالب في المكتبة'), ['الطالب', 'المكتبة']), true);
  assert.equal(hardReject(mk('يكتب', ['الطالبة', 'الدرس'], 'الطالبة يكتب الدرس'), ['الطالبة', 'الدرس']), true);
  assert.equal(hardReject(mk('يكتب', ['الطالب', 'الدرس'], 'يكتب الطالب الدرس'), ['الطالب', 'الدرس']), false);
});
