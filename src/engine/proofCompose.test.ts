import test from 'node:test';
import assert from 'node:assert/strict';
import { compileSoilClaims, parseSoilGoal, solveSoilGoal } from './soilIr';
import { composeReasoning } from './proofCompose';
import { parseDocumentClaims } from './clauseParser';

// Authored SMOKE (invented entities, labelled smoke, not sealed):
// mixed-relation proof composition over soil atoms.
const SRC = 'https://example.org/compose';
const pool = compileSoilClaims([
  'Zorblax is a mineral', 'A mineral is part of a planet',
  'A planet contains a core', 'A core is a sphere',
  'The density of zorblax is about 0.5 g/cm3',
  'The density of iron is about 7.8 g/cm3',
  'Ice is less dense than water', 'Water is less dense than brine',
  'A mineral is crystalline',
], SRC);
const ask = (q: string, p = pool) => solveSoilGoal(parseSoilGoal(q)!, p);

test('mixed composition: is_a∘part_of and contains∘is_a chains', () => {
  assert.equal(ask('Is zorblax a part of planet?').status, 'PROVED_TRUE');
  const derived = composeReasoning(pool);
  assert.ok(derived.some((a) => a.predicate === 'contains' && a.args[0] === 'planet' && a.args[1] === 'sphere'));
  assert.ok(derived.every((a) => a.verified === false));
});

test('comparative transitivity, inverse, attr derivation, irreflexive', () => {
  assert.equal(ask('Is ice less dense than brine?').status, 'PROVED_TRUE');
  assert.equal(ask('Is brine more dense than ice?').status, 'PROVED_TRUE');
  assert.equal(ask('Is zorblax less dense than iron?').status, 'PROVED_TRUE');
  assert.equal(ask('Is iron less dense than iron?').status, 'PROVED_FALSE');
});

test('property inheritance through is_a, direct negation defeats', () => {
  const derived = composeReasoning(pool);
  assert.ok(derived.some((a) => a.predicate === 'crystalline' && a.args[0] === 'zorblax'));
  const neg = compileSoilClaims(['Zorblax is not crystalline'], 'user', 'USER');
  const res = solveSoilGoal(
    { ...pool[0], predicate: 'crystalline', args: ['zorblax'], polarity: 'POSITIVE' },
    [...pool, ...neg]);
  assert.equal(res.status, 'PROVED_FALSE');
});

test('negative is_a propagation and undecidable stays UNPROVED', () => {
  const p = compileSoilClaims(['Zorblax is a mineral', 'A mineral is not a gas'], SRC);
  assert.equal(ask('Is zorblax a gas?', p).status, 'PROVED_FALSE');
  assert.equal(ask('Is zorblax a liquid?', p).status, 'UNPROVED');
  // part_of∘contains is NOT licensed: no invented contains
  const q = compileSoilClaims(['A core is part of a planet', 'A planet contains a core'], SRC);
  assert.ok(!composeReasoning(q).some((a) => a.predicate === 'contains' && a.args[0] === 'core'));
});

test('weakest tier inherited, never promoted, verified false', () => {
  const res = ask('Is zorblax a part of planet?');
  assert.equal(res.inheritedTier, 'WEB_PROSE');
  assert.equal(res.verified, false);
});

test('Arabic وحدة noun not و-conjunct garbage (spent-slice shape)', () => {
  const atoms = parseDocumentClaims(
    'الكثافة هي صفة فيزيائية تعبر عن علاقة وحدة الحجم بوحدة الكتلة من المادة.',
    'test', 'WEB_PROSE');
  assert.ok(!atoms.some((a) => a.args.some((x) => x.includes('حدة_') && !x.includes('وحدة'))));
  assert.ok(atoms.every((a) => a.verified === false));
});
