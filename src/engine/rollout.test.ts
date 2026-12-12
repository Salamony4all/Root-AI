import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_LEXICON, LexiconCorpus } from './lexicon';
import { BULK_ROM_MIN_ROOTS, selectTurnCorpus } from './rollout';

const romWithDoor = (): LexiconCorpus => ({
  ...DEFAULT_LEXICON,
  roots: [...DEFAULT_LEXICON.roots, { root: 'ب-ب', core_meaning: 'door', bitmask10: 1 }],
});

test('keeps the seed when the seed verifies', async () => {
  const r = await selectTurnCorpus('كتب الطلاب الدروس', DEFAULT_LEXICON, async () => {
    throw new Error('ROM should not load');
  });
  assert.equal(r.escalated, false);
  assert.equal(r.corpus, DEFAULT_LEXICON);
  assert.equal(r.reason, 'seed-verified');
});

test('expands to the ROM when the seed halts on a real gap', async () => {
  const rom = romWithDoor();
  const r = await selectTurnCorpus('فتح الباب', DEFAULT_LEXICON, async () => rom);
  assert.equal(r.escalated, true);
  assert.equal(r.corpus, rom);
  assert.equal(r.reason, 'seed-halt');
});

test('keeps the seed when the ROM cannot be loaded', async () => {
  const r = await selectTurnCorpus('فتح الباب', DEFAULT_LEXICON, async () => null);
  assert.equal(r.escalated, false);
  assert.equal(r.corpus, DEFAULT_LEXICON);
  assert.equal(r.reason, 'rom-unavailable');
});

test('never expands to break a tie', async () => {
  const r = await selectTurnCorpus('ضرب موسى عيسى', DEFAULT_LEXICON, async () => {
    throw new Error('ROM should not load');
  });
  assert.equal(r.escalated, false);
  assert.equal(r.corpus, DEFAULT_LEXICON);
  assert.equal(r.reason, 'seed-tie');
});

test('an already-extended corpus is used as-is', async () => {
  const padded = Array.from({ length: BULK_ROM_MIN_ROOTS }, (_, idx) => ({
    root: `ب-ب-${idx}`,
    core_meaning: `door_${idx}`,
    bitmask10: 1,
  }));
  const extended: LexiconCorpus = {
    ...DEFAULT_LEXICON,
    roots: [...DEFAULT_LEXICON.roots, ...padded],
  };
  const r = await selectTurnCorpus('فتح الباب', extended, async () => {
    throw new Error('ROM should not load');
  });
  assert.equal(r.escalated, false);
  assert.equal(r.corpus, extended);
  assert.equal(r.reason, 'already-extended');
});