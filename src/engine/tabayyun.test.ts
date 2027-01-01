import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeTabayyun, analyzeTabayyunSources } from './tabayyun';
import type { SoilAtom } from './soilIr';

// Authored smoke tests (labelled smoke, NOT blind/sealed validation).
let n = 0;
const atom = (predicate: string, args: string[], source: string, extra: Partial<SoilAtom> = {}): SoilAtom => ({
  id: `T-${++n}`, root: 'س-ب-ب', wazn: 'FORM_IV_CAUSATIVE', predicate, args,
  polarity: 'POSITIVE', provenance: { tier: 'WEB_PROSE', source, claim: `${predicate} ${args.join(' ')}` },
  verified: false, ...extra,
});

test('smoke: consensus muhkam, polarity taarud with furqan, single-source mutashabih', () => {
  const r = analyzeTabayyun([
    atom('causes', ['rain', 'flood'], 'srcA'), atom('causes', ['rain', 'flood'], 'srcB'),
    atom('causes', ['dam', 'drought'], 'srcA'),
    atom('causes', ['dam', 'drought'], 'srcB', { polarity: 'NEGATIVE' }),
    atom('causes', ['wind', 'waves'], 'srcA'),
  ]);
  assert.equal(r.muhkam.length, 1);
  assert.equal(r.taarud.length, 1);
  assert.equal(r.taarud[0].kind, 'polarity');
  assert.ok(r.taarud[0].furqan.questionAr.length > 0);
  assert.deepEqual(r.taarud[0].furqan.sources.sort(), ['srcA', 'srcB']);
  assert.equal(r.mutashabih.length, 1);
  assert.equal(r.verified, false);
});

test('smoke: numeric unit-normalised contradiction 120 km vs 450000 m is agreement, vs 450 km clash', () => {
  const mk = (v: number, u: string, s: string) => atom('distance', ['river'], s, { wazn: 'ATTR_VALUE', attr: { name: 'distance', value: v, unit: u } });
  assert.equal(analyzeTabayyun([mk(120, 'km', 'A'), mk(120000, 'm', 'B')]).taarud.length, 0);
  const r = analyzeTabayyun([mk(120, 'km', 'A'), mk(450, 'km', 'B')]);
  assert.equal(r.taarud[0].kind, 'numeric');
  const noUnit = analyzeTabayyun([mk(120, '', 'A'), mk(120, '', 'B')]);
  assert.ok(noUnit.mutashabih.some((c) => c.reasons.some((x) => x.includes('unit'))));
});

test('smoke: multihop causes chain vs denial; antonym; taxonomy siblings', () => {
  const r = analyzeTabayyun([
    atom('causes', ['drought', 'low_flow'], 'A'), atom('causes', ['low_flow', 'low_level'], 'B'),
    atom('causes', ['drought', 'low_level'], 'C', { polarity: 'NEGATIVE' }),
    atom('increases', ['heat', 'evaporation'], 'A'), atom('decreases', ['heat', 'evaporation'], 'B'),
    atom('is_a', ['bat', 'mammal'], 'A'), atom('is_a', ['bat', 'reptile'], 'B'),
    atom('is_a', ['mammal', 'animal'], 'A'), atom('is_a', ['reptile', 'animal'], 'B'),
  ]);
  assert.ok(r.taarud.some((c) => c.kind === 'multihop' && (c.chain?.length ?? 0) === 2));
  assert.ok(r.taarud.some((c) => c.kind === 'antonym'));
  assert.ok(r.taarud.some((c) => c.kind === 'taxonomy'));
});

test('smoke: multi-source text entry keeps provenance, verified false', () => {
  const r = analyzeTabayyunSources([
    { source: 'docA', text: 'Rain causes flood.' },
    { source: 'docB', text: 'Rain causes flood.' },
  ]);
  assert.ok(r.counts.atoms >= 1);
  assert.equal(r.verified, false);
  assert.ok(r.reportAr.includes('التَّبَيُّنُ'));
});

test('spent-trap regression: temporal cycle, negated causal multihop, Arabic attr entity, dimension clash', () => {
  const t1 = analyzeTabayyunSources([
    { source: 'Archive-1', text: 'Treaty Alpha happened before Treaty Beta. Treaty Beta happened before Treaty Gamma.' },
    { source: 'Archive-2', text: 'Treaty Gamma happened before Treaty Alpha.' },
  ]);
  assert.ok(t1.taarud.some((c) => c.kind === 'temporal' && c.detail.includes('cycle')), t1.reportEn);
  const t3 = analyzeTabayyunSources([
    { source: 'Marine-1', text: 'Salinity causes coral bleaching.' },
    { source: 'Marine-2', text: 'Coral bleaching causes reef collapse.' },
    { source: 'Marine-3', text: 'Salinity does not cause reef collapse.' },
  ]);
  assert.ok(t3.taarud.some((c) => c.kind === 'multihop'), t3.reportEn);
  assert.ok(!JSON.stringify(t3).includes('does_not'));
  const t4 = analyzeTabayyunSources([
    { source: 'تقرير الأرصاد', text: 'الرياح الموسمية تسبب ارتفاع الأمواج. طول السد 200 متر. الميناء مفتوح.' },
    { source: 'هيئة الموانئ', text: 'الرياح الموسمية لا تسبب ارتفاع الأمواج. طول السد 500 متر. الميناء مفتوح.' },
  ]);
  assert.equal(t4.muhkam.length, 1, t4.reportEn);
  assert.equal(t4.taarud.length, 2, t4.reportEn);
  assert.ok(t4.taarud.some((c) => c.kind === 'numeric' && c.detail.includes('سد')), t4.reportEn);
  const t5 = analyzeTabayyunSources([
    { source: 'Field-1', text: 'The reservoir level is currently low. The pipe diameter is 500.' },
    { source: 'Field-2', text: 'The pipe diameter is 500 seconds.' },
  ]);
  assert.equal(t5.muhkam.length, 0, t5.reportEn);
  assert.ok(t5.taarud.some((c) => c.kind === 'numeric' && c.detail.includes('incompatible')), t5.reportEn);
  assert.ok(t5.mutashabih.some((c) => c.reasons.some((r) => r.includes('temporal anchor'))), t5.reportEn);
});

test('regression (spent sealed audit): volume/compound units exact, kind never temporal', () => {
  const eq = analyzeTabayyunSources([
    { source: 'A', text: 'The tank volume is 2000 L.' },
    { source: 'B', text: 'The tank volume is 2 m^3.' },
  ]);
  assert.equal(eq.taarud.length, 0, eq.reportEn);
  assert.equal(eq.muhkam.length, 1, eq.reportEn);
  const ne = analyzeTabayyunSources([
    { source: 'A', text: 'The tank volume is 2000 L.' },
    { source: 'B', text: 'The tank volume is 3 m^3.' },
  ]);
  assert.equal(ne.taarud.length, 1, ne.reportEn);
  assert.equal(ne.taarud[0].kind, 'numeric', ne.reportEn);
  const speed = analyzeTabayyunSources([
    { source: 'A', text: 'The wind speed is 36 km/h.' },
    { source: 'B', text: 'The wind speed is 10 m/s.' },
  ]);
  assert.equal(speed.taarud.length, 0, speed.reportEn);
});
