import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_LEXICON } from './lexicon';
import { buildDictionaryEnrichedCorpus } from './dictionary';
import { ProofCache } from './proof';
import { VerifiedFactStore } from './factStore';
import { DEFAULT_HORN_RULES, HornRule } from './generalReasoner';
import {
  createInitialDiscourseState,
  processDialogueTurn,
} from './dialogue';
import {
  analyzeLosslessInput,
  normalizeArabicOrthographyWord,
  normalizeOrthographySegment,
} from './losslessFrontend';
import { querySituationState } from './situationEngine';

function createHarness() {
  let corpus = buildDictionaryEnrichedCorpus(DEFAULT_LEXICON);
  const store = new VerifiedFactStore();
  let rules: HornRule[] = [...DEFAULT_HORN_RULES];
  const proofCache = new ProofCache();
  let state = createInitialDiscourseState();

  const send = async (userInput: string) => {
    const out = await processDialogueTurn({
      userInput,
      state,
      facts: store.getAll(),
      rules,
      corpus,
      proofCache,
      onCommitVerifiedRun: (run, provenance) => {
        const res = store.commit(run, provenance);
        return {
          committedFact: res.fact,
          updatedFacts: store.getAll(),
          contradiction: res.contradiction,
        };
      },
      onCorpusUpdated: (nextCorpus) => {
        corpus = nextCorpus;
      },
      onRuleCompiled: (rule) => {
        if (!rules.some((r) => r.id === rule.id)) {
          rules = [...rules, rule];
        }
      },
    });
    state = out.nextState;
    return out;
  };

  return {
    send,
    getState: () => state,
    getRules: () => rules,
    getFacts: () => store.getAll(),
    getCorpus: () => corpus,
  };
}

test('Phase 8 Orthography Normalizer: collapses elongations and fixes casual Alef/Hamza/Ta-Marbuta safely without corrupting Maqsura or pronoun suffixes', () => {
  const corpus = buildDictionaryEnrichedCorpus(DEFAULT_LEXICON);

  // Elongated Arabic words collapse cleanly while preserving valid gemination / root letters
  assert.equal(normalizeArabicOrthographyWord('مفتوووح', corpus).normalized, 'مفتوح');
  assert.equal(normalizeArabicOrthographyWord('البااااب', corpus).normalized, 'الباب');
  assert.equal(normalizeArabicOrthographyWord('البـاب', corpus).normalized, 'الباب');

  // Safe Alef / Ta-Marbuta repairs
  const cleanRoom = normalizeOrthographySegment('الغرفه نظيفه', corpus, { start: 0, end: 13, line: 1, rawText: 'الغرفه نظيفه' });
  assert.equal(cleanRoom.normalized, 'الغرفة نظيفة');
  assert.ok(cleanRoom.transforms.some((t) => t.kind === 'ta_marbuta'));

  const closeDoor = normalizeOrthographySegment('اغلق الباب الى الغرفه', corpus, { start: 0, end: 21, line: 1, rawText: 'اغلق الباب الى الغرفه' });
  assert.equal(closeDoor.normalized, 'أغلق الباب إلى الغرفة');

  // Protected Maqsura (`على`, `موسى`) and attached pronoun (`فتحه` = فتح + هـ) MUST stay intact
  assert.equal(normalizeArabicOrthographyWord('موسى', corpus).normalized, 'موسى');
  assert.equal(normalizeArabicOrthographyWord('على', corpus).normalized, 'على');
  assert.equal(normalizeArabicOrthographyWord('فتحه', corpus).normalized, 'فتحه');
});

test('Phase 8 Scenario A: messy elongated bulleted bilingual input compiles into live state & residue ledger with follow-up proof', async () => {
  const h = createHarness();
  const messyTurn = [
    '- البااااب مفتوووح',
    '• انكسر الزجاج',
    '3. Order is confirmed',
    '- Note to self: deploy Tuesday',
  ].join('\n');

  const out1 = await h.send(messyTurn);
  assert.equal(out1.assistantMessage.status, 'VERIFIED');
  assert.ok(
    out1.assistantMessage.unmappedSpans && out1.assistantMessage.unmappedSpans.length === 1,
    'Side note must be preserved explicitly in unmappedSpans[] rather than dropped'
  );
  assert.equal(out1.assistantMessage.unmappedSpans![0].span.line, 4);
  assert.match(out1.assistantMessage.unmappedSpans![0].text, /Note to self: deploy Tuesday/);
  assert.equal(out1.assistantMessage.losslessSummary?.accountabilityCoverage, 1);

  // Follow-up queries in both Arabic and English prove live state committed cleanly
  const qAr = await h.send('هل الباب مفتوح؟');
  assert.equal(qAr.assistantMessage.status, 'DEDUCED');
  assert.match(qAr.assistantMessage.arabicText ?? qAr.assistantMessage.text, /نعم/);

  const qEnGlass = await h.send('Is the glass broken?');
  assert.equal(qEnGlass.assistantMessage.status, 'DEDUCED');
  assert.match(qEnGlass.assistantMessage.text, /^Yes\b/i);

  const qOrder = await h.send('Is Order confirmed?');
  assert.equal(qOrder.assistantMessage.status, 'DEDUCED');
  assert.match(qOrder.assistantMessage.text, /^Yes\b/i);
});

test('Phase 8 Scenario B: fenced TS interface + HTTP route + Horn rule compiles into live KB and answers entailed query cleanly', async () => {
  const h = createHarness();
  const specTurn = [
    '```ts',
    'interface Order {',
    '  id: string;',
    '  status: "open" | "paid" | "confirmed";',
    '}',
    '```',
    'POST /orders -> creates Order, Order is paid',
    'If Order is paid then Order is confirmed',
    '// TODO: add webhook retries later',
  ].join('\n');

  const out1 = await h.send(specTurn);
  assert.equal(out1.assistantMessage.status, 'VERIFIED');
  assert.ok(
    (out1.compiledRules?.length ?? 0) >= 1,
    'Conditional spec rule must compile into a live sealed HornRule'
  );
  assert.ok(
    h.getRules().some((r) => r.id.startsWith('SPEC_R')),
    'Compiled spec Horn rule must be committed to live rulebook'
  );
  assert.equal(out1.assistantMessage.unmappedSpans?.length, 1);
  assert.equal(out1.assistantMessage.unmappedSpans?.[0].reason, 'CODE_COMMENT_OR_STMT');
  assert.match(out1.assistantMessage.unmappedSpans?.[0].text ?? '', /TODO: add webhook retries/);

  // Entailed state `Order.confirmation = confirmed` from 1-hop Horn closure is queryable!
  const qPaid = await h.send('Is Order paid?');
  assert.equal(qPaid.assistantMessage.status, 'DEDUCED');
  assert.match(qPaid.assistantMessage.text, /^Yes,\s+Order\s+is\s+paid\./i);

  const qConfirmed = await h.send('Is Order confirmed?');
  assert.equal(qConfirmed.assistantMessage.status, 'DEDUCED');
  assert.match(qConfirmed.assistantMessage.text, /^Yes,\s+Order\s+is\s+confirmed\./i);
  assert.match(qConfirmed.assistantMessage.arabicText ?? '', /Order\s+مؤكّد/);
});

test('Phase 8 Scenario B2: detects intra-spec & Horn-entailed CONTRADICTION_HALT without mutating live world state', async () => {
  const h = createHarness();

  // First commit a valid baseline fact
  await h.send('الغرفة نظيفة');
  const stepBefore = h.getState().situationState?.stepCounter ?? 0;

  const contradictorySpec = [
    '```ts',
    'interface Order {',
    '  id: string;',
    '  status: "open" | "closed" | "paid" | "confirmed";',
    '}',
    '```',
    'POST /orders -> creates Order, Order is paid',
    'If Order is paid then Order is confirmed',
    'Order is not confirmed',
    'Note to self: notify QA',
  ].join('\n');

  const haltOut = await h.send(contradictorySpec);
  assert.equal(haltOut.assistantMessage.status, 'HALTED');
  assert.match(haltOut.assistantMessage.text, /CONTRADICTION_HALT/);
  assert.match(haltOut.assistantMessage.text, /L8 vs L9|L9 vs L8|Order is not confirmed/);

  // Residue note is still 100% preserved even on a CONTRADICTION_HALT
  assert.equal(haltOut.assistantMessage.unmappedSpans?.length, 1);
  assert.match(haltOut.assistantMessage.unmappedSpans?.[0].text ?? '', /Note to self: notify QA/);

  // Strict Sandbox / No-Mutation Guard: rejected spec MUST NOT pollute situationState or rules
  assert.equal(h.getState().situationState?.stepCounter ?? 0, stepBefore);
  assert.equal(h.getRules().some((r) => r.id.startsWith('SPEC_R')), false);
  const sitOrder = await querySituationState('Is Order paid?', h.getState().situationState!);
  assert.equal(sitOrder.status, 'INSUFFICIENT_EVIDENCE');

  // Cross-turn contradiction check (`Order is open` then `Order is closed` -> CONTRADICTION_HALT)
  const openOk = await h.send('- Order is open');
  assert.equal(openOk.assistantMessage.status, 'VERIFIED');
  const crossHalt = await h.send('- Order is closed');
  assert.equal(crossHalt.assistantMessage.status, 'HALTED');
  assert.match(crossHalt.assistantMessage.text, /CONTRADICTION_HALT/);
  const stillOpen = await h.send('Is Order open?');
  assert.equal(stillOpen.assistantMessage.status, 'DEDUCED');
  assert.match(stillOpen.assistantMessage.text, /^Yes\b/i);
});

test('Phase 8 Scenario C: zero-drop residue ledger surfaces unmapped filler in mixed & halted turns and never intercepts clean conversational turns', async () => {
  const corpus = buildDictionaryEnrichedCorpus(DEFAULT_LEXICON);

  // Clean classic English/Arabic turns are NOT hijacked as spec assertions
  const cleanEn = await analyzeLosslessInput('Musa is a student', corpus);
  assert.equal(cleanEn.hasSpecs, false);
  assert.equal(cleanEn.assertions.length, 0);

  // Messy single-line bulleted Arabic prose + filler note
  const h = createHarness();
  const proseWithNote = [
    '* الغرفه نظيفه',
    '- btw remind Sarah at 4pm',
  ].join('\n');
  const out = await h.send(proseWithNote);
  assert.equal(out.assistantMessage.status, 'VERIFIED');
  assert.equal(out.assistantMessage.unmappedSpans?.length, 1);
  assert.equal(out.assistantMessage.unmappedSpans?.[0].span.line, 2);
  assert.match(out.assistantMessage.unmappedSpans?.[0].text ?? '', /btw remind Sarah at 4pm/);

  const qRoom = await h.send('هل الغرفة نظيفة؟');
  assert.equal(qRoom.assistantMessage.status, 'DEDUCED');
  assert.match(qRoom.assistantMessage.arabicText ?? qRoom.assistantMessage.text, /نعم/);

  // Unrecognized filler alone still surfaces in unmappedSpans[] cleanly
  const fillerOnly = await h.send('Note to self: deploy after lunch lol');
  assert.equal(fillerOnly.assistantMessage.status, 'HALTED');
  assert.equal(fillerOnly.assistantMessage.unmappedSpans?.length, 1);
  assert.match(fillerOnly.assistantMessage.unmappedSpans?.[0].text ?? '', /Note to self: deploy after lunch lol/);
});
