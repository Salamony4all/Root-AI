import test from 'node:test';
import assert from 'node:assert/strict';
import { compileSoilClaims, parseSoilGoal, resolveSoilAtoms, solveSoilGoal, transitiveClosure, weakestTier } from './soilIr';
import { buildVerifierPacket } from './verifierLoop';
import { DEFAULT_LEXICON } from './lexicon';
import { buildDictionaryEnrichedCorpus } from './dictionary';

// Authored OOD-style SMOKE probe (labelled, pre-registered >=8/10):
// invented entities, soil claim -> typed atom -> turn-2 reasoning.
const SRC = 'https://example.org/soil';
const atoms = compileSoilClaims([
  'Ice floats on water because it is less dense than liquid water',
  'The density of ice is about 0.92 g/cm3',
  'Zorblax is a mineral', 'A mineral is a solid',
  'Heat causes expansion', 'Expansion causes pressure',
  'Alpha interacts with Beta',
], SRC);
const ask = (q: string, pool = atoms) => solveSoilGoal(parseSoilGoal(q)!, pool);

test('soil compiles to typed unverified atoms with provenance', () => {
  assert.ok(atoms.length >= 7);
  assert.ok(atoms.every((a) => a.verified === false && a.root && a.wazn && a.provenance.source === SRC));
  assert.ok(atoms.some((a) => a.attr?.value === 0.92));
  assert.ok(atoms.some((a) => a.wazn === 'FORM_IV_CAUSATIVE'));
});

test('OOD probe: turn-2 Horn/E-graph reasoning over soil atoms', () => {
  const cases: Array<[string, string]> = [
    ['Is zorblax a solid?', 'PROVED_TRUE'],       // IS_A transitivity
    ['Does heat cause pressure?', 'PROVED_TRUE'],  // causative chain
    ['Does beta interact with alpha?', 'PROVED_TRUE'], // mutual symmetry
    ['Does ice float on water?', 'PROVED_TRUE'],
    ['Is ice less dense than liquid water?', 'PROVED_TRUE'],
    ['Is zorblax a gas?', 'UNPROVED'],             // abduction, no guess
  ];
  let ok = 0;
  for (const [q, want] of cases) { if (ask(q).status === want) ok++; }
  assert.equal(ok, cases.length);
  const gap = ask('Is zorblax a gas?');
  assert.ok(gap.abduction?.question && gap.abduction.lookupQuery);
  assert.equal(gap.verified, false);
});

test('defeasible precedence: user premise defeats web prose', () => {
  const user = compileSoilClaims(['Zorblax is not a solid'], 'user', 'USER');
  const { defeated } = resolveSoilAtoms([
    ...compileSoilClaims(['Zorblax is a solid'], SRC), ...user,
  ]);
  assert.equal(defeated.length, 1);
  assert.equal(defeated[0].provenance.tier, 'WEB_PROSE');
  assert.equal(ask('Is zorblax a solid?', [...atoms, ...user]).status, 'PROVED_FALSE');
});

test('packet carries soil atoms; turn-2 packet reasons, never verified', async () => {
  const corpus = buildDictionaryEnrichedCorpus(DEFAULT_LEXICON);
  const fetcher = async () => ({
    ok: true as const, lang: 'en' as const, sourceHost: 'en.wikipedia.org',
    sourceUrl: 'https://en.wikipedia.org/wiki/Ice', apiUrl: '', title: 'Ice',
    description: '', httpStatus: 200, fetchedAt: '2026-12-30T00:00:00Z', sourceSha256: '',
    extract: 'Ice floats on water because it is less dense than liquid water. The density of ice is about 0.92 g/cm3.',
  });
  const p1 = await buildVerifierPacket('Why does ice float on water?', corpus, fetcher);
  assert.ok(p1.soilAtoms.length >= 2 && p1.verified === false);
  const p2 = await buildVerifierPacket('Does ice float on water?', corpus, undefined, p1.soilAtoms);
  assert.equal(p2.reasoning?.status, 'PROVED_TRUE');
  assert.equal(p2.verified, false);
  assert.match(p2.prose, /verify/);
});

test('dialogue turn2 reasons over soil atoms stored turn1', async () => {
  const { createInitialDiscourseState, processDialogueTurn } = await import('./dialogue');
  const { DEFAULT_HORN_RULES } = await import('./generalReasoner');
  const { ProofCache } = await import('./proof');
  const { VerifiedFactStore } = await import('./factStore');
  const store = new VerifiedFactStore();
  const base = { facts: store.getAll(), rules: DEFAULT_HORN_RULES, corpus: DEFAULT_LEXICON,
    proofCache: new ProofCache(),
    onCommitVerifiedRun: (run: Parameters<typeof store.commit>[0]) => { const c = store.commit(run); return { committedFact: c.fact, updatedFacts: store.getAll(), contradiction: c.contradiction, contradictionReason: c.reason }; } };
  const fixture = (async () => ({ ok: true as const, lang: 'en' as const, sourceHost: 'en.wikipedia.org',
    sourceUrl: 'https://en.wikipedia.org/wiki/Ice', apiUrl: '', title: 'Ice', description: '', httpStatus: 200,
    fetchedAt: '2026-12-30T00:00:00Z', sourceSha256: '',
    extract: 'Ice floats on water because it is less dense than liquid water.' })) as never;
  const t1 = await processDialogueTurn({ ...base, userInput: 'Why does ice float on water?',
    state: createInitialDiscourseState(), webSotFetcher: fixture });
  assert.ok((t1.nextState.soilAtoms?.length ?? 0) >= 2);
  const t2 = await processDialogueTurn({ ...base, userInput: 'Does ice float on water?', state: t1.nextState });
  assert.equal(t2.assistantMessage.verifierPacket?.reasoning?.status, 'PROVED_TRUE');
  assert.notEqual(t2.assistantMessage.status, 'VERIFIED');
});

// Authored SMOKE probe: weakest-tier inheritance across turn-2 soil
// reasoning — conclusion never promoted above its weakest premise,
// and never verified at any tier (Mohamed is the verifier).
test('mixed-tier chain inherits weakest premise tier, stays unverified', () => {
  const pool = [
    ...compileSoilClaims(['Zorblax is a mineral'], 'user', 'USER'),
    ...compileSoilClaims(['A mineral is a solid'], SRC), // WEB_PROSE
  ];
  const r = ask('Is zorblax a solid?', pool);
  assert.equal(r.status, 'PROVED_TRUE');
  assert.equal(r.inheritedTier, 'WEB_PROSE');
  assert.equal(r.verified, false);
  assert.match(r.provenance.join('\n'), /zorblax -> mineral -> solid/);
  assert.equal(weakestTier(pool), 'WEB_PROSE');
  assert.equal(weakestTier([]), null);
});

test('closure conclusion faces defeasible precedence at inherited tier', () => {
  // USER chain (inherited USER) defeats WEB_PROSE direct negation.
  const userChain = [
    ...compileSoilClaims(['Zorblax is not a solid'], SRC),
    ...compileSoilClaims(['Zorblax is a mineral', 'A mineral is a solid'], 'user', 'USER'),
  ];
  const r1 = ask('Is zorblax a solid?', userChain);
  assert.equal(r1.status, 'PROVED_TRUE');
  assert.equal(r1.inheritedTier, 'USER');
  assert.equal(r1.verified, false); // USER tier is not verification
  assert.ok(r1.defeated.some((a) => a.polarity === 'NEGATIVE' && a.provenance.tier === 'WEB_PROSE'));
  // WEB_PROSE chain loses to USER direct negation.
  const webChain = [
    ...compileSoilClaims(['Zorblax is a mineral', 'A mineral is a solid'], SRC),
    ...compileSoilClaims(['Zorblax is not a solid'], 'user', 'USER'),
  ];
  const r2 = ask('Is zorblax a solid?', webChain);
  assert.equal(r2.status, 'PROVED_FALSE');
  assert.equal(r2.inheritedTier, 'USER');
  assert.equal(r2.verified, false);
});

test('solver-path and unproved results carry honest inherited tier', () => {
  const sym = ask('Does beta interact with alpha?'); // Form VI symmetry via solver
  assert.equal(sym.status, 'PROVED_TRUE');
  assert.equal(sym.inheritedTier, 'WEB_PROSE');
  assert.equal(sym.verified, false);
  const gap = ask('Is zorblax a gas?');
  assert.equal(gap.status, 'UNPROVED');
  assert.equal(gap.inheritedTier, null);
  assert.equal(gap.verified, false);
});

test('closure dedupes alternative derivations to strongest weakest-link', () => {
  const pool = [
    ...compileSoilClaims(['Zorblax is a mineral', 'A mineral is a solid'], SRC),
    ...compileSoilClaims(['Zorblax is a crystal', 'A crystal is a solid'], 'user', 'USER'),
  ];
  const derived = transitiveClosure(pool).filter((a) => a.predicate === 'is_a' && a.args[0] === 'zorblax' && a.args[1] === 'solid');
  assert.equal(derived.length, 1);
  assert.equal(derived[0].provenance.tier, 'USER');
  assert.equal(derived[0].verified, false);
});
