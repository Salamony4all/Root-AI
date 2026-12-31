import test from 'node:test';
import assert from 'node:assert/strict';
import { compileSoilClaims, parseSoilGoal, solveSoilGoal } from './soilIr';
import { planToGoal, reviseBeliefs, compressSchema, instantiateSchema, mkAtom, runOodBenchmark, type OodCase } from './awzanAlgebra';

// Multi-hop OOD scale (authored, labelled): deterministic invented
// entities, chains depth 3-5. Pre-registered criterion: >=54/60 pass,
// undecidable never guessed. Growth unverified throughout.
const SRC = 'https://example.org/ood-scale';
const names = ['zorblax','quindle','mavorn','trellix','vondar','kelmira','ostrav','pellune','draxil','sunmere'];
const cases: OodCase[] = [];

// 20 multihop: is_a / causes / part_of / depends chains depth 3-5
for (let i = 0; i < 20; i++) {
  const depth = 3 + (i % 3);
  const chain = Array.from({ length: depth + 1 }, (_, k) => `${names[(i + k) % names.length]}${i}`);
  const kind = (['is_a', 'causes', 'part_of', 'depends_on'] as const)[i % 4];
  cases.push({ id: `mh${i}`, kind: 'multihop', run: () => {
    const claims = chain.slice(0, -1).map((a, k) => {
      const b = chain[k + 1];
      return kind === 'is_a' ? `${a} is a ${b}` : kind === 'causes' ? `${a} causes ${b}`
        : kind === 'part_of' ? `${a} is part of ${b}` : `${a} depends on ${b}`;
    });
    const atoms = compileSoilClaims(claims, SRC);
    const q = kind === 'is_a' ? `Is ${chain[0]} a ${chain[depth]}?`
      : kind === 'causes' ? `Does ${chain[0]} cause ${chain[depth]}?`
      : kind === 'part_of' ? `Is ${chain[0]} part of ${chain[depth]}?`
      : `Does ${chain[0]} depend on ${chain[depth]}?`;
    const goal = parseSoilGoal(q);
    return !!goal && solveSoilGoal(goal, atoms).status === 'PROVED_TRUE';
  }});
}
// 10 revision: higher tier defeats / retract
for (let i = 0; i < 10; i++) {
  cases.push({ id: `rev${i}`, kind: 'revision', run: () => {
    const web = compileSoilClaims([`${names[i]}${i} is a metal`], SRC);
    if (i % 2 === 0) {
      const user = compileSoilClaims([`${names[i]}${i} is not a metal`], 'user', 'USER');
      const r = reviseBeliefs(web, user);
      return r.defeated.length === 1 && r.kept.some((a) => a.polarity === 'NEGATIVE');
    }
    const r = reviseBeliefs(web, [], web.map((a) => a.id));
    return r.retracted.length >= 1;
  }});
}
// 10 transfer: schema rebind invented nouns
for (let i = 0; i < 10; i++) {
  cases.push({ id: `tr${i}`, kind: 'transfer', run: () => {
    const cause = (x: string, y: string) => mkAtom('causes', [x, y], 'FORM_IV_CAUSATIVE', 'س-ب-ب');
    const s = compressSchema([cause(`a${i}`, `b${i}`), cause(`b${i}`, `c${i}`)]);
    const inst = instantiateSchema(s, { '?x1': `x${i}`, '?x2': `y${i}`, '?x3': `z${i}` });
    return inst.length === 2 && inst[0].args[1] === inst[1].args[0]
      && inst.every((a) => a.verified === false);
  }});
}
// 10 undecidable: no premise -> UNPROVED + abduction
for (let i = 0; i < 10; i++) {
  cases.push({ id: `und${i}`, kind: 'undecidable', run: () => {
    const atoms = compileSoilClaims([`${names[i]}${i} causes ${names[(i + 1) % 10]}${i}`], SRC);
    const goal = parseSoilGoal(`Does ${names[i]}${i} cause nonexist${i}?`);
    if (!goal) return false;
    const r = solveSoilGoal(goal, atoms);
    return r.status === 'UNPROVED' && !!r.abduction?.question && r.verified === false;
  }});
}
// 10 counterfactual/planning: reachable resultant vs unreachable
for (let i = 0; i < 10; i++) {
  cases.push({ id: `cf${i}`, kind: 'counterfactual', run: () => {
    const cause = (x: string, y: string) => mkAtom('causes', [x, y], 'FORM_IV_CAUSATIVE', 'س-ب-ب');
    const atoms = [cause(`p${i}`, `q${i}`), cause(`q${i}`, `r${i}`)];
    return i % 2 === 0
      ? planToGoal(atoms, `resultant(r${i})`).reached
      : !planToGoal(atoms, `resultant(absent${i})`).reached;
  }});
}

test('multi-hop OOD scale >=54/60, undecidable unguessed', () => {
  const r = runOodBenchmark(cases);
  const byKind = (k: string) => r.results.filter((x) => x.kind === k && x.pass).length;
  assert.equal(byKind('undecidable'), 10, JSON.stringify(r.results.filter((x) => !x.pass)));
  assert.ok(r.passed >= 54, `${r.passed}/${r.total} ${JSON.stringify(r.results.filter((x) => !x.pass))}`);
});

test('soil dialogue breadth: generic SVO, contains, prevents compile + reason', () => {
  const atoms = compileSoilClaims([
    'Zorblax absorbs quindle', 'Mavorn contains trellix', 'Trellix is part of vondar',
    'Kelmira prevents ostrav',
  ], SRC);
  assert.ok(atoms.some((a) => a.predicate === 'absorb'));
  assert.ok(atoms.some((a) => a.predicate === 'contains'));
  assert.ok(atoms.some((a) => a.predicate === 'prevents' && a.wazn === 'FORM_IV_CAUSATIVE'));
  const ask = (q: string) => solveSoilGoal(parseSoilGoal(q)!, atoms).status;
  assert.equal(ask('Is trellix part of mavorn?'), 'PROVED_TRUE'); // contains inverse
  assert.equal(ask('Is trellix part of vondar?'), 'PROVED_TRUE');
  assert.equal(ask('Does kelmira prevent ostrav?'), 'PROVED_TRUE');
});
