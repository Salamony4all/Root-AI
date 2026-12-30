import test from 'node:test';
import assert from 'node:assert/strict';
import { compileSoilClaims, parseSoilGoal, resolveSoilAtoms, solveSoilGoal } from './soilIr';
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
    onCommitVerifiedRun: (run: never) => { const c = store.commit(run); return { committedFact: c.fact, updatedFacts: store.getAll(), contradiction: c.contradiction, contradictionReason: c.reason }; } };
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
