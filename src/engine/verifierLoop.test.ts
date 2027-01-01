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

test('long multi-entity spec & pure Arabic coding spec stay clean (no document/clause/soil leakage)', async () => {
  const longBanking = [
    'Entity Account: balance:number[0..100000], status:enum[open,frozen]',
    'Entity Order: buyer:ref[Account], total:number[1..10000], status:enum[pending,paid,shipped]',
    'Action transfer(from: Account, to: Account, amount: number): when from.status == open and to.status == open and from.balance >= amount and amount > 0 then from.balance -= amount, to.balance += amount',
    'Action pay(order: Order, acc: Account): when order.status == pending and acc.status == open and acc.balance >= order.total then acc.balance -= order.total, order.status = paid',
    'Action ship(order: Order): when order.status == paid then order.status = shipped',
    'Forbidden noFrozenTransfer: never transfer when from.status == frozen',
  ].join('\n');
  const pEn = await buildVerifierPacket(longBanking, corpus, fixtureFetcher);
  assert.ok(pEn.systemCode && pEn.systemCode.ir);
  assert.equal(pEn.soilAtoms.length, 0);
  assert.equal(pEn.partialProof, null);
  assert.equal(pEn.schema, null);
  assert.equal(pEn.soil, null);
  assert.equal(pEn.choices.length, 0);
  assert.doesNotMatch(pEn.prose, /absorbed your document/i);

  const arSpec = [
    'محفظة لها رصيد رقم من 0 إلى 1000',
    'محفظة لها حالة واحدة من مفتوحة أو مجمدة',
    'طلب له مبلغ رقم من 1 إلى 500',
    'طلب يشير إلى محفظة باسم مالك',
    'نقل(من: محفظة, إلى: محفظة, مقدار: رقم) يتطلب من.حالة == مفتوحة و إلى.حالة == مفتوحة و من.رصيد >= مقدار و مقدار > 0 ثم من.رصيد -= مقدار، إلى.رصيد += مقدار',
    'ممنوع نقل عندما من.حالة == مجمدة',
  ].join('\n');
  const pAr = await buildVerifierPacket(arSpec, corpus, fixtureFetcher);
  assert.ok(pAr.systemCode && pAr.systemCode.ir);
  assert.equal(pAr.soilAtoms.length, 0);
  assert.equal(pAr.partialProof, null);
  assert.equal(pAr.schema, null);
  assert.equal(pAr.choices.length, 0);
  assert.doesNotMatch(pAr.prose, /Here's my reading/i);
});


test('builder regression: long pasted document containing a URL is a document, not a URL fetch', async () => {
  const doc = Array.from({ length: 3 }, () =>
    'Photosynthesis is a system of biological processes by which plants convert light energy into chemical energy. Most plants perform photosynthesis. Oxygen is released as a waste product. See https://en.wikipedia.org/wiki/Photosynthesis for details and references.').join('\n');
  const p = await buildVerifierPacket(doc, corpus);
  assert.ok(p.soilAtoms.length >= 3, `atoms ${p.soilAtoms.length}`);
  assert.equal(p.verified, false);
});

test('builder notes BiDi: sentence-final period stays outside LTR isolate', async () => {
  const { isolateLatinInRtl } = await import('./pragmatics');
  assert.equal(isolateLatinInRtl('يُسَبِّبُ sunlight evaporation.'), 'يُسَبِّبُ \u2066sunlight\u2069 \u2066evaporation\u2069.');
});
