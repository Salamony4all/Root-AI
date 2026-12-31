import test from 'node:test';
import assert from 'node:assert/strict';
import { compileSoilClaims, parseSoilGoal, soilGoalRelevant, solveSoilGoal, transitiveClosure } from './soilIr';
import { parseDocumentClaims } from './clauseParser';
import { buildVerifierPacket } from './verifierLoop';
import { DEFAULT_LEXICON } from './lexicon';
import { buildDictionaryEnrichedCorpus } from './dictionary';

// Messy-document benchmark, criterion pre-registered before first run:
// >=8/10 checks on messy encyclopedia-style paragraphs (passive,
// negation, conditional, coreference, multi-clause, numeric, Arabic).
// Authored paragraphs in encyclopedia register = SMOKE, not sealed;
// verified:false throughout.
const DOC = `Ice is a solid form of water. It floats on liquid water because it is less dense than water, and the density of ice is about 0.92 g/cm3. When water freezes, it expands. Heat is absorbed by ice during melting, but ice does not sink in water. If heat increases, then melting accelerates.`;
const AR = `الماء أساس الحياة. إذا سخن الماء فإن البخار يتصاعد. لا يغلي الماء في البرد.`;

test('messy document absorption >=8/10 pre-registered', () => {
  const atoms = parseDocumentClaims(DOC, 'messy-doc');
  const has = (pred: string, arg?: string) => atoms.some((a) => a.predicate.includes(pred) && (!arg || a.args.join(' ').includes(arg)));
  const checks = [
    atoms.every((a) => a.verified === false),
    has('is_a', 'ice'),
    atoms.some((a) => a.attr?.value === 0.92),                    // numeric
    atoms.some((a) => a.wazn === 'FORM_VII_RESULTANT' && a.args[0] === 'ice'), // passive by-agent
    atoms.some((a) => a.polarity === 'NEGATIVE'),                 // negation
    atoms.some((a) => a.wazn === 'CONDITIONAL'),                  // conditional
    atoms.length >= 6,                                            // multi-clause
    atoms.some((a) => a.args[0] === 'ice' && a.predicate !== 'is_a'), // coreference it->ice or subject
    parseDocumentClaims(AR, 'ar').some((a) => a.wazn === 'CONDITIONAL'),
    parseDocumentClaims(AR, 'ar').some((a) => a.polarity === 'NEGATIVE'),
  ];
  assert.ok(checks.filter(Boolean).length >= 8, JSON.stringify({ checks, atoms }, null, 1));
});

test('bug1: turn-2 relevance gate blocks unrelated hijack', () => {
  const atoms = compileSoilClaims(['Ice floats on water'], 's');
  assert.equal(soilGoalRelevant(parseSoilGoal('Does ice float on water?')!, atoms), true);
  assert.equal(soilGoalRelevant(parseSoilGoal('Is zorblax a mineral?')!, atoms), false);
});

test('bug2: closure inherits weakest tier, never promotes WEB_PROSE', () => {
  const atoms = compileSoilClaims(['Aaa is a bbb', 'Bbb is a ccc'], 'web', 'WEB_PROSE');
  const closure = transitiveClosure(atoms);
  assert.ok(closure.length >= 1);
  assert.ok(closure.every((a) => a.provenance.tier === 'WEB_PROSE' && a.verified === false));
});

test('bug3+4: numeric attrs reach solver; packet reasoning/schema live', async () => {
  const atoms = compileSoilClaims(['The density of ice is about 0.92 g/cm3', 'Ice is a solid', 'A solid is a phase'], 's');
  const r = solveSoilGoal(parseSoilGoal('Is ice a phase?')!, atoms);
  assert.equal(r.status, 'PROVED_TRUE');
  assert.ok(r.provenance.some((p) => p.includes('density')));
  const corpus = buildDictionaryEnrichedCorpus(DEFAULT_LEXICON);
  const p = await buildVerifierPacket('Is ice a phase?', corpus, undefined, atoms);
  assert.equal(p.reasoning?.status, 'PROVED_TRUE');
  assert.ok(p.schema && p.plan && p.verified === false);
  assert.ok(!/soil atoms|verified: false|chunk/i.test(p.prose), p.prose);
});
