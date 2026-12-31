import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_LEXICON } from './lexicon';
import { DEFAULT_HORN_RULES } from './generalReasoner';
import { ProofCache } from './proof';
import { VerifiedFactStore } from './factStore';
import { createInitialDiscourseState, processDialogueTurn } from './dialogue';

// Authored SMOKE tests (labelled): UI verifier-packet wiring, not sealed.
async function turn(text: string, webSotFetcher?: never) {
  const store = new VerifiedFactStore();
  return processDialogueTurn({
    userInput: text,
    state: createInitialDiscourseState(),
    facts: store.getAll(),
    rules: DEFAULT_HORN_RULES,
    corpus: DEFAULT_LEXICON,
    proofCache: new ProofCache(),
    webSotFetcher,
    onCommitVerifiedRun: (run) => {
      const c = store.commit(run);
      return {
        committedFact: c.fact,
        updatedFacts: store.getAll(),
        contradiction: c.contradiction,
        contradictionReason: c.reason,
      };
    },
  });
}

test('root seed turn carries verifier packet, never VERIFIED', async () => {
  const res = await turn('Generate words from root ك-ت-ب');
  const packet = res.assistantMessage.verifierPacket;
  assert.ok(packet);
  assert.equal(packet!.verified, false);
  assert.ok(packet!.family.length >= 10);
  assert.ok(packet!.choices.length >= 1);
  assert.notEqual(res.assistantMessage.status, 'VERIFIED');
  // Standard-AI prose first; mechanism hidden in collapsed card.
  assert.equal(res.assistantMessage.text, packet!.prose);
  assert.match(packet!.prose, /pattern family grows/);
  assert.doesNotMatch(packet!.prose, /verified: false|wholeSentenceVerified|PROVEN CHUNK/);
});

test('why turn with soil fetcher carries packet with named source', async () => {
  const fixture = (async () => ({
    ok: true as const, lang: 'en' as const, sourceHost: 'en.wikipedia.org',
    sourceUrl: 'https://en.wikipedia.org/wiki/Ice', apiUrl: '', title: 'Ice',
    description: '', httpStatus: 200, fetchedAt: '2026-12-30T00:00:00Z', sourceSha256: '',
    extract: 'Ice floats on water because it is less dense than liquid water.',
  })) as never;
  const res = await turn('Why does ice float on water?', fixture);
  const packet = res.assistantMessage.verifierPacket;
  assert.ok(packet);
  assert.equal(packet!.verified, false);
  assert.ok(packet!.sources.some((s) => s.includes('wikipedia')));
  assert.notEqual(res.assistantMessage.status, 'VERIFIED');
  assert.equal(res.assistantMessage.text, packet!.prose);
  assert.match(packet!.prose, /less dense/);
  assert.doesNotMatch(packet!.prose, /Growth from soil|verified: false|Source:/);
});

test('long Arabic turn carries partial-proof packet, whole never verified', async () => {
  const res = await turn(
    'أعلنت الشركة اليوم عن أرباح قياسية في السوق المحلية وقال المدير إن النمو سيستمر خلال العام المقبل رغم التحديات الاقتصادية الكبيرة',
  );
  const packet = res.assistantMessage.verifierPacket;
  assert.ok(packet);
  assert.equal(packet!.verified, false);
  assert.ok(packet!.partialProof);
  assert.equal(packet!.partialProof!.wholeSentenceVerified, false);
  assert.ok(packet!.partialProof!.clauses.length >= 2);
  assert.notEqual(res.assistantMessage.status, 'VERIFIED');
  assert.notEqual(res.assistantMessage.status, 'DEDUCED');
  assert.equal(res.assistantMessage.text, packet!.prose);
  assert.match(packet!.prose, /Here's my reading:/);
  assert.doesNotMatch(packet!.prose, /Partial proof \(|verified: false|wholeSentenceVerified/);
});

test('command turn carries approval card packet, never VERIFIED', async () => {
  const res = await turn('Open YouTube on my phone');
  const packet = res.assistantMessage.verifierPacket;
  assert.ok(packet?.commandCard);
  assert.equal(packet!.commandCard!.spec.status, 'SPECIFIED');
  assert.equal(packet!.commandCard!.spec.target, 'YouTube');
  assert.equal(packet!.commandCard!.spec.device, 'phone');
  assert.equal(packet!.commandCard!.approvable, true);
  assert.equal(packet!.verified, false);
  assert.notEqual(res.assistantMessage.status, 'VERIFIED');
  assert.match(res.assistantMessage.text, /approve to run it/);
});

test('question and ambiguous command mint no approvable card in chat', async () => {
  for (const text of ['what on my phone?', "don't open YouTube on my phone"]) {
    const res = await turn(text);
    assert.notEqual(res.assistantMessage.verifierPacket?.commandCard?.approvable, true, text);
    assert.notEqual(res.assistantMessage.status, 'VERIFIED');
  }
  const partial = await turn('delete it');
  assert.equal(partial.assistantMessage.verifierPacket?.commandCard?.spec.status, 'PARTIAL');
  assert.equal(partial.assistantMessage.verifierPacket?.commandCard?.approvable, false);
});
