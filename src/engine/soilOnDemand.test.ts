import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchStemEvidence, attestedFormsFromExtract, correctReadingWithPack } from './soilOnDemand';

// Fixture extract modelled on live en.wiktionary أعلن entry (checked 2026-12-30):
// أَعْلَنَ IV (non-past يُعْلِنُ, verbal noun إِعْلَان)
const fixture = async (lemma: string) => lemma === 'أعلن'
  ? { ok: true, sourceUrl: 'https://en.wiktionary.org/wiki/أعلن', extract: 'أَعْلَنَ • (ʔaʕlana) IV (non-past يُعْلِنُ (yuʕlinu), verbal noun إِعْلَان) to announce' }
  : { ok: false, error: 'no extract' };

test('soil-on-demand: تعلن corrected from attested يعلن by prefix swap, evidence only', async () => {
  const ev = await fetchStemEvidence('تعلن', fixture);
  assert.equal(ev.unresolved, false);
  assert.ok(ev.attested.includes('تُعْلِنُ'), ev.attested.join(','));
  assert.match(ev.note, /unverified/);
  assert.match(ev.note, /wiktionary/);
});

test('soil-on-demand: يعلن attested directly', async () => {
  const ev = await fetchStemEvidence('يعلن', fixture);
  assert.ok(ev.attested.includes('يُعْلِنُ'));
});

test('soil-on-demand: unknown stem stays unresolved, nothing invented', async () => {
  const ev = await fetchStemEvidence('زبرجد', fixture);
  assert.equal(ev.unresolved, true);
  assert.equal(ev.attested.length, 0);
});

test('attested forms: unvocalized forms ignored', () => {
  assert.equal(attestedFormsFromExtract('يعلن تعلن', 'يعلن').length, 0);
});

import { correctReadingWithSoil } from './soilOnDemand';

test('correction: تَعْلُنُ -> تُعْلِنُ post-verification, status unchanged, unverified', async () => {
  const r = await correctReadingWithSoil(
    { status: 'DISAMBIGUATED', originalInput: 'الشركة تعلن أرباحا', restoredVocalization: 'الشَّرِكَةُ تَعْلُنُ أَرْبَاحًا' },
    fixture,
  );
  assert.equal(r.status, 'DISAMBIGUATED');
  assert.equal(r.unverified, true);
  assert.match(r.correctedVocalization!, /تُعْلِنُ/);
  assert.equal(r.corrections.length, 1);
  assert.match(r.corrections[0].sourceUrl!, /wiktionary/);
  assert.match(r.note, /never VERIFIED/);
});

test('correction: already-attested stem untouched; nominal token not verb-corrected', async () => {
  const r = await correctReadingWithSoil(
    { status: 'DISAMBIGUATED', originalInput: 'الشركة تعلن', restoredVocalization: 'الشَّرِكَةُ تُعْلِنُ' },
    fixture,
  );
  assert.equal(r.corrections.length, 0);
  const n = await correctReadingWithSoil(
    { status: 'DISAMBIGUATED', originalInput: 'هذا تعلن', restoredVocalization: 'هَذَا تَعْلُنُ' },
    fixture, { tokenPos: [null, 'N'] },
  );
  assert.equal(n.corrections.length, 0);
});

test('correction: primary attested stem wins over variant; user-vocalized untouched', async () => {
  const amb = async () => ({ ok: true, sourceUrl: 'https://en.wiktionary.org/wiki/x', extract: 'يُعْلِنُ يَعْلُنُ' });
  const r = await correctReadingWithSoil(
    { status: 'DISAMBIGUATED', originalInput: 'الشركة تعلن', restoredVocalization: 'الشَّرِكَةُ تَعْلُنُ' },
    amb,
  );
  assert.equal(r.corrections.length, 1);
  assert.match(r.correctedVocalization!, /تُعْلِنُ/);
  const u = await correctReadingWithSoil(
    { status: 'DISAMBIGUATED', originalInput: 'الشركة تَعْلُنُ', restoredVocalization: 'الشَّرِكَةُ تَعْلُنُ' },
    fixture,
  );
  assert.equal(u.corrections.length, 0);
});

test('correction: HALT growth only when applyToGrowth, verdict stays HALT', async () => {
  const reading = { status: 'HALT', originalInput: 'الشركة تعلن', restoredVocalization: null, growthVocalization: 'الشَّرِكَةُ تَعْلُنُ' };
  const off = await correctReadingWithSoil(reading, fixture);
  assert.equal(off.correctedVocalization, null);
  const on = await correctReadingWithSoil(reading, fixture, { applyToGrowth: true });
  assert.equal(on.status, 'HALT');
  assert.match(on.correctedVocalization!, /تُعْلِنُ/);
});

const nominalFixture = async (lemma: string) => lemma === 'شركة'
  ? { ok: true, sourceUrl: 'https://en.wiktionary.org/wiki/شركة', extract: 'شَرِكَة • (šarika) f (plural شَرِكَات) company' }
  : lemma === 'علم'
    ? { ok: true, sourceUrl: 'https://en.wiktionary.org/wiki/علم', extract: 'عَلِمَ • (ʕalima) I (non-past يَعْلَمُ) to know; عِلْم • (ʕilm) m knowledge' }
    : { ok: false, error: 'no extract' };

test('correction nominal: definite الشَّرْكَةُ -> الشَّرِكَةُ, case preserved, unverified', async () => {
  const r = await correctReadingWithSoil(
    { status: 'DISAMBIGUATED', originalInput: 'الشركة كبيرة', restoredVocalization: 'الشَّرْكَةُ كَبِيرَةٌ' },
    nominalFixture,
  );
  assert.equal(r.corrections.length, 1);
  assert.match(r.correctedVocalization!, /الشَّرِكَةُ/);
  assert.equal(r.unverified, true);
});

test('correction nominal: already-correct definite untouched; bare nominal needs tokenPos', async () => {
  const ok = await correctReadingWithSoil(
    { status: 'DISAMBIGUATED', originalInput: 'الشركة كبيرة', restoredVocalization: 'الشَّرِكَةُ كَبِيرَةٌ' },
    nominalFixture,
  );
  assert.equal(ok.corrections.length, 0);
  const bare = await correctReadingWithSoil(
    { status: 'DISAMBIGUATED', originalInput: 'شركة كبيرة', restoredVocalization: 'شَرْكَةٌ كَبِيرَةٌ' },
    nominalFixture,
  );
  assert.equal(bare.corrections.length, 0); // homograph-ambiguous without POS
  const withPos = await correctReadingWithSoil(
    { status: 'DISAMBIGUATED', originalInput: 'شركة كبيرة', restoredVocalization: 'شَرْكَةٌ كَبِيرَةٌ' },
    nominalFixture, { tokenPos: ['N', 'ADJ'] },
  );
  assert.equal(withPos.corrections.length, 1);
  assert.match(withPos.correctedVocalization!, /شَرِكَةٌ/);
});

test('correction past: عَلَمَ -> عَلِمَ with tokenPos V; noun عِلْمٌ not verb-corrected', async () => {
  const r = await correctReadingWithSoil(
    { status: 'DISAMBIGUATED', originalInput: 'علم الطالب الدرس', restoredVocalization: 'عَلَمَ الطَّالِبُ الدَّرْسَ' },
    nominalFixture, { tokenPos: ['V', 'N', 'N'] },
  );
  assert.equal(r.corrections.length, 1);
  assert.match(r.correctedVocalization!, /عَلِمَ/);
  const noPos = await correctReadingWithSoil(
    { status: 'DISAMBIGUATED', originalInput: 'علم الطالب', restoredVocalization: 'عَلَمَ الطَّالِبُ' },
    nominalFixture,
  );
  assert.equal(noPos.corrections.length, 0);
});

// Authored SMOKE tests (pack fixture hand-built; not held-out validation).
test('smoke pack correction: unique attested stem corrects, verdict unchanged', () => {
  const pack = new Map([['حكومة', ['حُكُومَةٌ']], ['تعلن', ['تُعْلِنُ']]]);
  const r = correctReadingWithPack(
    { status: 'DISAMBIGUATED', originalInput: 'الحكومة تعلن', restoredVocalization: 'الْحَكُومَةُ تَعْلُنُ' },
    pack,
  );
  assert.equal(r.status, 'DISAMBIGUATED');
  assert.equal(r.unverified, true);
  assert.equal(r.corrections.length, 2);
  assert.match(r.correctedVocalization!, /الْحُكُومَةُ تُعْلِنُ/);
});

test('smoke pack correction guards: multi-stem, attested reading, bare homograph untouched', () => {
  const pack = new Map([
    ['حكومة', ['حُكُومَةٌ', 'حَكُومَةٌ']],
    ['شركة', ['شَرِكَةٌ']],
  ]);
  const multi = correctReadingWithPack(
    { status: 'DISAMBIGUATED', originalInput: 'الحكومة كبيرة', restoredVocalization: 'الْحَكُومَةُ كَبِيرَةٌ' },
    pack,
  );
  assert.equal(multi.corrections.length, 0); // two attested stems: no unique soil
  const attested = correctReadingWithPack(
    { status: 'DISAMBIGUATED', originalInput: 'الشركة كبيرة', restoredVocalization: 'الشَّرِكَةُ كَبِيرَةٌ' },
    pack,
  );
  assert.equal(attested.corrections.length, 0); // reading stem already attested
  const bare = correctReadingWithPack(
    { status: 'DISAMBIGUATED', originalInput: 'شركة كبيرة', restoredVocalization: 'شَرْكَةٌ كَبِيرَةٌ' },
    pack,
  );
  assert.equal(bare.corrections.length, 0); // bare homograph never touched
});
