import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addQuantity, addRational, cmpRational, convertQuantity, divRational,
  eqRational, looksLikeExactQuery, parseQuantity, parseRational, parseUnit,
  quantityToString, rational, rationalToExactDecimal, rationalToString,
  solveExactSystem, ExactHalt,
} from './exactAlgebraSolver';

// Authored smoke tests (labelled smoke, NOT blind/sealed validation).
// External verifier runs sealed traps on the pushed commit.

test('smoke: exact BigInt rationals, zero floating-point drift', () => {
  const third = parseRational('1/3');
  const sixth = parseRational('1/6');
  assert.ok(eqRational(addRational(third, sixth), rational(1n, 2n)));
  assert.equal(rationalToString(parseRational('2.5')), '5/2');
  assert.equal(rationalToString(parseRational('١/٣')), '1/3');
  assert.equal(rationalToExactDecimal(parseRational('1/8')), '0.125');
  assert.equal(rationalToExactDecimal(parseRational('1/3')), null);
  assert.equal(cmpRational(parseRational('2/3'), parseRational('3/4')), -1);
  assert.throws(() => divRational(rational(1n), rational(0n)), ExactHalt);
  const r = solveExactSystem('x = 1/3 + 1/6');
  assert.equal(r.status, 'SOLVED');
  assert.equal(r.values.x.rational, '1/2');
  assert.equal(r.verified, false);
});

test('smoke: dimensional algebra, compound + Arabic units, mismatch HALT', () => {
  assert.deepEqual(parseUnit('km/h')!.dim, [0, 1, -1, 0, 0]);
  assert.deepEqual(parseUnit('كم/ساعة')!.dim, [0, 1, -1, 0, 0]);
  assert.deepEqual(parseUnit('kg/m^3')!.dim, [1, -3, 0, 0, 0]); // volume unified into L^3
  assert.deepEqual(parseUnit('كجم/م3')!.dim, [1, -3, 0, 0, 0]);
  assert.deepEqual(parseUnit('L')!.dim, [0, 3, 0, 0, 0]);
  assert.equal(quantityToString(convertQuantity(parseQuantity('90 km/h'), 'm/s')), '25 m/s');
  const ar = solveExactSystem('حوّل ٩٠ كم/ساعة إلى م/ث');
  assert.equal(ar.status, 'SOLVED');
  assert.equal(ar.values.result.quantity, '25 م/ث');
  assert.throws(() => addQuantity(parseQuantity('3 km'), parseQuantity('5 s')), ExactHalt);
  assert.equal(solveExactSystem('x = 3 km + 5 s').status, 'HALT');
  assert.equal(solveExactSystem('convert 5 km to s').status, 'HALT');
  const flow = solveExactSystem('convert 60 L/min to L/s');
  assert.equal(flow.values.result.quantity, '1 L/s');
});

test('smoke: deep chain 25 steps exact + non-linear monomial step', () => {
  const lines = Array.from({ length: 25 }, (_, i) =>
    i === 0 ? 'x0 = 1/3' : `x${i} = x${i - 1} + 1/6`);
  const r = solveExactSystem(lines.join('\n'));
  assert.equal(r.status, 'SOLVED');
  assert.equal(r.values.x24.rational, '13/3');
  const v = solveExactSystem('d = 2 km\ne = d + 500 m\nt = 1 h\nv = e / t\nw = v * 2');
  assert.equal(v.status, 'SOLVED');
  assert.equal(v.values.v.rational, '25/36');
  assert.deepEqual(v.values.v.dim, [0, 1, -1, 0, 0]);
  assert.equal(v.values.w.rational, '25/18');
});

test('smoke: proportional allocation + farāʾiḍ shares sum check', () => {
  const alloc = solveExactSystem('allocate 1200 among a:b:c = 1:2:3');
  assert.equal(alloc.values.a.rational, '200');
  assert.equal(alloc.values.c.rational, '600');
  const allocAr = solveExactSystem('اقسم ٩٠ على أ:ب:ج بنسبة ١:٢:٣');
  assert.equal(allocAr.values['ب'].rational, '30');
  const shares = solveExactSystem('حصص: الزوجة = الثمن\nالبنت = النصف\nالأم = السدس');
  assert.equal(shares.status, 'SOLVED');
  assert.equal(shares.values['الزوجة'].rational, '1/8');
  const over = solveExactSystem({ shares: { a: '1/2', b: '2/3' } });
  assert.equal(over.status, 'CONTRADICTION');
  assert.ok(over.contradictions.some((c) => c.includes('7/6')));
});

test('smoke: temporal intervals propagate; cycle contradiction exact', () => {
  const ok = solveExactSystem('A = 0 h\nA before B by >= 2 hours\nB before C by >= 3 hours\nC <= 6 h');
  assert.equal(ok.status, 'UNDERDETERMINED');
  assert.equal(ok.intervals.B.lo, '7200');
  assert.equal(ok.intervals.C.lo, '18000');
  assert.equal(ok.intervals.C.hi, '21600');
  const bad = solveExactSystem('A = 0 h\nA before B by >= 2 hours\nB before C by >= 3 hours\nC <= 4 h');
  assert.equal(bad.status, 'CONTRADICTION');
  assert.ok(bad.contradictions.length >= 1);
  const lit = solveExactSystem('A: [0 h, 5 h]\nB = A_end - A_start');
  assert.equal(lit.values.B.quantity, '5 h');
  const cyc = solveExactSystem('a = b + 1\nb = a + 1');
  assert.equal(cyc.status, 'CONTRADICTION');
});

test('smoke: query detection conservative; trace bilingual root-tagged', () => {
  assert.ok(looksLikeExactQuery('x = 1/3 + 1/6'));
  assert.ok(looksLikeExactQuery('convert 5 km to m'));
  assert.ok(!looksLikeExactQuery('Why does ice float on water?'));
  assert.ok(!looksLikeExactQuery('كتب الطالب الدرس'));
  const r = solveExactSystem('x = 1/3 + 1/6');
  assert.ok(r.trace.length > 0);
  assert.ok(r.trace.every((t) => t.root.includes('-') && t.ar.length > 0 && t.en.length > 0));
  assert.equal(r.verified, false);
});

test('spent-trap regression: volume L^3, currency identity, unanchored cycle, awl', () => {
  // External sealed traps on 48ad27b, now spent/curriculum regression only.
  const vol = solveExactSystem('w = 2 m; l = 3 m; h = 50 cm; vol = w * l * h; tank = 3000 L; diff = tank - vol');
  assert.equal(vol.status, 'SOLVED');
  assert.equal(vol.values.vol.rational, '3'); // 3 m^3 base == 3000 L
  assert.equal(vol.values.diff.rational, '0');
  assert.throws(() => addQuantity(parseQuantity('100 USD'), parseQuantity('50 EUR')), ExactHalt);
  assert.throws(() => convertQuantity(parseQuantity('100 USD'), 'EUR'), ExactHalt);
  assert.equal(quantityToString(addQuantity(parseQuantity('100 USD'), parseQuantity('50 USD'))), '150 USD');
  const cyc = solveExactSystem(
    'phaseA before phaseB by >= 12 min; phaseB before phaseC by >= 18 min; '
    + 'phaseC before phaseD by >= 7 min; phaseD before phaseA by >= 5 min');
  assert.equal(cyc.status, 'CONTRADICTION');
  assert.ok(cyc.contradictions.some((c) => c.includes('-2520')));
  const estate = solveExactSystem(
    'التركة = 24000 ريال; نصيب_الزوج = ربع; نصيب_الأم = سدس; نصيب_البنت = نصف; '
    + 'الباقي = 1 - نصيب_الزوج - نصيب_الأم - نصيب_البنت; مبلغ_الباقي = التركة * الباقي');
  assert.equal(estate.status, 'SOLVED');
  assert.equal(estate.values['الباقي'].rational, '1/12');
  assert.equal(estate.values['مبلغ_الباقي'].quantity, '2000 ريال');
  const awl = solveExactSystem('حصة_أ = نصف; حصة_ب = ثلثان; حصة_ج = سدس');
  assert.equal(awl.status, 'CONTRADICTION');
  assert.ok(awl.contradictions.some((c) => c.includes('4/3 > 1')));
});
