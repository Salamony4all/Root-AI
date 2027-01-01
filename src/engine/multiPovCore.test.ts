import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDocumentClaims } from './clauseParser';
import { composeReasoning } from './proofCompose';
import { compileSoilClaims } from './soilIr';

// Authored SMOKE (labelled smoke, not sealed): multi-POV core shapes.
const atoms = (s: string) => parseDocumentClaims(s, 'test', 'WEB_PROSE');

test('precision: أي أنها coreference, أنواع enumeration, قانون formula', () => {
  const a = atoms('السرعة هي كمية فيزيائية متجهة. أي أنها تقاس بالمقدار والاتجاه.');
  assert.ok(a.some((x) => x.predicate === 'تقاس' && x.args[0] === 'السرعة' && x.args[1] === 'المقدار'));
  assert.ok(!a.some((x) => x.args.includes('أي')));
  const b = atoms('ومن أنواع السرعة سرعة ثابتة');
  assert.ok(b.some((x) => x.predicate === 'contains' && x.args[0] === 'السرعة'));
  assert.ok(!b.some((x) => x.predicate === 'ومن'));
  const c = atoms('قانون حساب السرعة هو: السرعة = المسافة / الزمن');
  assert.ok(!c.some((x) => x.predicate === 'قانون'));
});

test('precision: relative فيها object, تساوي equality', () => {
  const a = atoms('السرعة الثابتة هي السرعة التي يقطع فيها الجسم إزاحات متساوية في أزمنة متساوية.');
  assert.ok(a.some((x) => x.predicate === 'يقطع' && x.args[0] === 'الجسم' && x.args[1].includes('إزاحات')));
  const b = atoms('الكثافة هي صفة فيزيائية وتساوي الكتلة على الحجم.');
  assert.ok(b.some((x) => x.predicate === 'equals' && x.args[0] === 'الكثافة'));
  assert.ok([...a, ...b].every((x) => x.verified === false));
});

test('proof: equality symmetry, transport, property inheritance', () => {
  const pool = compileSoilClaims(
    ['Zorblax equals mineral', 'A mineral is part of a planet', 'A mineral is crystalline'],
    'https://example.org/eq');
  // compileSoilClaims may not type equals; build atom directly if absent
  const eq = pool.find((x) => x.predicate === 'equals');
  const base = eq ? pool : [...pool, {
    id: 'EQ1', root: 'س-و-ي', wazn: 'IS_A' as const, predicate: 'equals',
    args: ['zorblax', 'mineral'], polarity: 'POSITIVE' as const, verified: false as const,
    provenance: { tier: 'WEB_PROSE' as const, source: 'test', claim: 'zorblax equals mineral' },
  }];
  const d = composeReasoning(base);
  assert.ok(d.some((x) => x.predicate === 'equals' && x.args[0] === 'mineral' && x.args[1] === 'zorblax'));
  assert.ok(d.some((x) => x.predicate === 'part_of' && x.args[0] === 'zorblax'));
  assert.ok(d.some((x) => x.predicate === 'crystalline' && x.args[0] === 'zorblax'));
  assert.ok(d.every((x) => x.verified === false));
});

test('negatives: tie mints no role pair via document parser', () => {
  const a = atoms('ضرب موسى عيسى');
  assert.ok(!a.some((x) => x.args.includes('موسى') && x.args.includes('عيسى')));
});
