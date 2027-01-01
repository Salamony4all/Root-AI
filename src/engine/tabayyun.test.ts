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
