import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_LEXICON } from './lexicon';
import { buildDictionaryEnrichedCorpus } from './dictionary';
import { buildVerifierPacket, applyVerifierChoice } from './verifierLoop';

// Authored SMOKE tests (labelled): verifier-loop transfer, not sealed.
const corpus = buildDictionaryEnrichedCorpus(DEFAULT_LEXICON);
const fixtureFetcher = async () => ({
  ok: true as const, lang: 'en' as const, sourceHost: 'en.wikipedia.org',
  sourceUrl: 'https://en.wikipedia.org/wiki/Ice', apiUrl: '', title: 'Ice',
  description: '', httpStatus: 200, fetchedAt: '2026-12-30T00:00:00Z', sourceSha256: '',
  extract: 'Ice floats on water because it is less dense than liquid water. The density of ice is about 0.92 g/cm3.',
});

test('root seed packet: family growth, choices, never verified', async () => {
  const p = await buildVerifierPacket('Generate words from root ك-ت-ب', corpus);
  assert.ok(p.family.length >= 10);
  assert.equal(p.verified, false);
  assert.ok(p.choices.length >= 1);
  assert.match(p.growth, /unverified/);
});

test('sentence packet: partial proof + named unresolved', async () => {
  const p = await buildVerifierPacket('كتب الطالب الدرس في المدرسة الكبيرة', corpus);
  assert.ok(p.partialProof);
  assert.equal(p.partialProof!.wholeSentenceVerified, false);
  assert.ok(p.growth.length > 0);
});

test('web soil packet: source named, never verified, choice seeds next', async () => {
  const p = await buildVerifierPacket('Why does ice float on water?', corpus, fixtureFetcher);
  assert.equal(p.verified, false);
  assert.ok(p.sources.some((s) => s.includes('wikipedia')));
  assert.match(p.growth, /less dense/);
  const next = applyVerifierChoice(p, p.choices[0].id);
  assert.ok(next && next.length > 0);
  assert.equal(applyVerifierChoice(p, 'nope'), null);
});

test('never nothing: unknown seed returns growth + unresolved + choice', async () => {
  const p = await buildVerifierPacket('zzzqqq', corpus);
  assert.ok(p.growth.length > 0);
  assert.ok(p.unresolved.length >= 1);
  assert.ok(p.choices.length >= 1);
});
import { compileSoilClaims } from './soilIr';
test('PROVED_FALSE prose says No — contradicts, never Yes', async () => {
  const prior = [
    ...compileSoilClaims(['Zorblax is a mineral', 'A mineral is a solid'], 'web', 'WEB_PROSE'),
    ...compileSoilClaims(['Zorblax is not a solid'], 'user', 'USER'),
  ];
  const p = await buildVerifierPacket('Is zorblax a solid?', corpus, undefined, prior);
  assert.equal(p.reasoning?.status, 'PROVED_FALSE');
  assert.match(p.prose, /No — that contradicts/);
  assert.doesNotMatch(p.prose, /Yes — that follows/);
});
test('malformed spec seed: clean audit error packet, never throws', async () => {
  const p = await buildVerifierPacket(
    'Entity Broken: status:enum[open,closed]\nAction go: when status ~~ open then status = closed',
    corpus);
  assert.ok(p.specCode);
  assert.equal(p.specCode!.ir, null);
  assert.ok(p.specCode!.error);
  assert.match(p.prose, /couldn't parse/);
  assert.equal(p.verified, false);
});
