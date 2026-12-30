import test from 'node:test';
import assert from 'node:assert/strict';
import { growOpenWorldAnswer, extractSoilClaims } from './groundedGrowth';
import { createMizanEngineState, runMizan } from './mizanCore';

const fixtureFetcher = async () => ({
  ok: true as const, lang: 'en' as const, sourceHost: 'en.wikipedia.org',
  sourceUrl: 'https://en.wikipedia.org/wiki/Ice', apiUrl: '', title: 'Ice',
  description: '', httpStatus: 200, fetchedAt: '2026-12-28T00:00:00Z', sourceSha256: '',
  extract: 'Ice floats on water because it is less dense than liquid water. The density of ice is about 0.92 g/cm3.',
});

test('soil claims extracted deterministically', () => {
  const claims = extractSoilClaims('Ice floats because it is less dense than water. Unrelated sentence here for length.', ['ice', 'float', 'water']);
  assert.equal(claims.length, 1);
  assert.match(claims[0], /less dense/);
});

test('open-world growth is unverified with source named', async () => {
  const g = await growOpenWorldAnswer('Why does ice float on water?', fixtureFetcher);
  assert.ok(g);
  assert.match(g.text, /unverified/);
  assert.match(g.text, /en\.wikipedia\.org\/wiki\/Ice/);
  assert.match(g.text, /less dense/);
});

test('dialogue wiring: injected soil returns OK growth, never VERIFIED', async () => {
  const state = await createMizanEngineState(['general']);
  const r = await runMizan('Why does ice float on water?', state, { webSotFetcher: fixtureFetcher });
  assert.equal(r.status, 'OK');
  assert.match(r.answer, /less dense/);
});

import { rankSoilCandidates } from './groundedGrowth';
// Fixture SMOKE (authored candidates, labelled): ranking rules only.
test('soil ranking fixture: primary anchors title', () => {
  const cases: Array<[string, string[], Array<{title:string;snippet?:string}>, string]> = [
    ['moon', ['moon','change','shape'], [{title:'Shapeshifting',snippet:'change shape'},{title:'Moon',snippet:'moon phase shape'},{title:'Lunar phase',snippet:'moon shape changes'}], 'Moon'],
    ['ice', ['ice','float','water'], [{title:'Ice cream',snippet:'ice'},{title:'Ice',snippet:'ice floats water density'}], 'Ice'],
    ['sky', ['sky','blue'], [{title:'Sky blue (color)',snippet:'sky blue'},{title:'Sky',snippet:'sky blue scattering atmosphere'}], 'Sky'],
    ['tides', ['tides'], [{title:'Tide (disambiguation)',snippet:'may refer to'},{title:'Tide',snippet:'tides moon gravity'}], 'Tide'],
    ['volcanoes', ['volcanoes','erupt'], [{title:'List of volcanoes',snippet:'volcanoes'},{title:'Volcano',snippet:'volcanoes erupt eruption'}], 'Volcano'],
    ['rainbow', ['rainbow','form'], [{title:'Rainbow in fiction',snippet:'rainbow'},{title:'Rainbow',snippet:'rainbow formation light'}], 'Rainbow'],
    ['iron', ['iron','rust'], [{title:'Rust (album)',snippet:'rust'},{title:'Rust',snippet:'iron rust corrosion'}], 'Rust'],
    ['seasons', ['seasons','change'], [{title:'Seasons Change',snippet:'seasons change album'},{title:'Season',snippet:'seasons change cycle tilt'}], 'Season'],
  ];
  let ok = 0;
  for (const [primary, terms, cands, want] of cases) {
    const top = rankSoilCandidates(cands, primary, terms)[0].title;
    if (top === want) ok += 1; else console.log('rank miss', primary, top, want);
  }
  assert.ok(ok >= 7, `fixture ${ok}/8`);
});

// Fixture SMOKE (authored extracts, labelled): causal sentence must
// lead over topic/definition prose for why-questions.
test('causal extract selection fixture: mechanism leads', () => {
  const cases: Array<[string, string[], RegExp]> = [
    ['Ice is a solid form of water found in nature. Ice floats because it is less dense than liquid water due to its crystal structure. Ice is used in drinks worldwide today.',
      ['ice', 'float', 'water'], /less dense/],
    ['The sky is the region of the atmosphere visible from the ground. Sunlight is scattered by air molecules, and blue light scatters more because of its shorter wavelength. People have painted skies for centuries.',
      ['sky', 'blue'], /scatter/],
    ['A rainbow is a meteorological phenomenon seen after rain. A rainbow forms when sunlight refracts and reflects inside water droplets, splitting into colors. Rainbows appear in many myths and stories.',
      ['rainbow', 'form'], /refract/],
    ['Thunder is the sound produced by lightning in a storm. Thunder happens because lightning heats air rapidly, causing it to expand and create a shock wave. Thunder was feared in ancient cultures everywhere.',
      ['thunder', 'happen'], /expand/],
    ['The Moon is Earth\'s only natural satellite in space. The Moon changes shape in the sky because the angle of sunlight illuminating it changes as it orbits Earth. The Moon has been observed since antiquity.',
      ['moon', 'change', 'shape'], /angle|orbits/],
  ];
  let ok = 0;
  for (const [extract, terms, want] of cases) {
    const claims = extractSoilClaims(extract, terms);
    if (claims.length && want.test(claims[0])) ok += 1;
    else console.log('causal miss', terms, claims[0]);
  }
  assert.ok(ok >= 4, `causal fixture ${ok}/5`);
});

// Fixture SMOKE (authored candidates, labelled): org/history-page
// penalties must not beat the topic article; seeded org/history wins.
test('soil ranking fixture: org and history pages penalized', () => {
  const cases: Array<[string, string[], Array<{title:string;snippet?:string}>, string]> = [
    ['tides', ['tides','happen'], [{title:'Tides Foundation',snippet:'tides moon gravity charity'},{title:'Tide',snippet:'tides moon gravity'}], 'Tide'],
    ['photosynthesis', ['photosynthesis','work'], [{title:'Evolutionary history of plants',snippet:'photosynthesis process evolution'},{title:'Plant stress',snippet:'photosynthesis process'},{title:'Photosynthesis',snippet:'photosynthesis process light energy'}], 'Photosynthesis'],
    ['foundation', ['foundation','history'], [{title:'Tide',snippet:'tides'},{title:'Tides Foundation',snippet:'foundation history charity'}], 'Tides Foundation'],
    ['volcanoes', ['volcanoes','erupt'], [{title:'Volcano Museum',snippet:'volcanoes eruption'},{title:'Volcano',snippet:'volcanoes erupt eruption'}], 'Volcano'],
  ];
  for (const [primary, terms, cands, want] of cases) {
    assert.equal(rankSoilCandidates(cands, primary, terms)[0].title, want, primary);
  }
});
