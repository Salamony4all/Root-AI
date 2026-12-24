import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createInitialDiscourseState,
  processDialogueTurn,
} from '../src/engine/dialogue';
import { DEFAULT_LEXICON } from '../src/engine/lexicon';
import { ProofCache } from '../src/engine/proof';
import { BroadWebSearchProvider } from '../src/engine/selfResearch';
import { parseOpenExplanatoryQuestion } from '../src/engine/openCausalSynthesis';

test('OCI-1: "Explain why democracy sometimes fails" strips noise adverb and grounds causal synthesis with Form VII operator', async () => {
  const parsed = parseOpenExplanatoryQuestion('Explain why democracy sometimes fails');
  assert.ok(parsed, 'Expected open causal parser to recognize "Explain why democracy sometimes fails"');
  assert.equal(parsed.primaryTerm.toLowerCase(), 'democracy');
  assert.ok(!parsed.contentTerms.includes('sometimes'), 'Noise adverb "sometimes" must be stripped');
  assert.ok(parsed.contentTerms.includes('fails'), 'Core mechanism token "fails" must be preserved');

  let receivedQuery = '';
  const mockBroadSearch: BroadWebSearchProvider = async ({ query, lang }) => {
    receivedQuery = query;
    return {
      ok: true,
      query,
      lang: lang ?? 'en',
      fetchedAt: new Date().toISOString(),
      sourceSha256: 'sha256-democracy-causal-test',
      sourcesQueried: ['wikipedia_en', 'openalex'],
      equivalences: [
        {
          en: 'democracy',
          ar: 'ديمقراطية',
          qid: 'Q7174',
          sourceHost: 'www.wikidata.org',
          sourceUrl: 'https://www.wikidata.org/wiki/Q7174',
        },
      ],
      taxonomy: [],
      relationalTriples: [],
      results: [
        {
          source: 'wikipedia_en',
          sourceHost: 'en.wikipedia.org',
          title: 'Democratic backsliding',
          snippet:
            'Democracy often fails because political polarization and executive aggrandizement gradually weaken judicial independence and institutional checks.',
          url: 'https://en.wikipedia.org/wiki/Democratic_backsliding',
        },
        {
          source: 'openalex',
          sourceHost: 'api.openalex.org',
          title: 'How Democracies Collapse',
          snippet:
            'Economic crises combined with eroding civic trust lead to democratic breakdown when citizens abandon constitutional norms.',
          url: 'https://openalex.org/W12345',
        },
      ],
    };
  };

  const out = await processDialogueTurn({
    userInput: 'Explain why democracy sometimes fails',
    facts: [],
    rules: [],
    corpus: DEFAULT_LEXICON,
    proofCache: new ProofCache(),
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
    state: createInitialDiscourseState(),
    broadWebSearchProvider: mockBroadSearch,
  });

  assert.equal(out.assistantMessage.status, 'VERIFIED');
  assert.ok(!out.assistantMessage.text.includes('HALT'), 'Must NOT return HALT when grounded evidence exists');
  assert.match(receivedQuery, /democracy/i);
  assert.ok(!/sometimes/i.test(receivedQuery), 'Search query must not contain noise adverb "sometimes"');
  assert.match(out.assistantMessage.text, /polarization|judicial independence|economic crises/i);
  assert.match(out.assistantMessage.text, /انْفَعَلَ/);
  assert.ok(
    out.nextState.rootAlgebraLattice?.concepts['democracy'],
    'Grounded causal topic should be seeded into active RootAlgebraLattice'
  );
});

test('OCI-2: Offline epistemic soundness preserved — ungrounded causal question still HALTs without external evidence', async () => {
  const out = await processDialogueTurn({
    userInput: 'Why does ice float on water?',
    facts: [],
    rules: [],
    corpus: DEFAULT_LEXICON,
    proofCache: new ProofCache(),
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
    state: createInitialDiscourseState(),
    autoResearchGaps: false,
  });

  assert.equal(out.assistantMessage.status, 'HALTED');
  assert.equal(out.assistantMessage.haltCategory, 'UNGROUNDED_PREDICATE');
});

test('OCI-3: Concept composition weaves real-world causal interaction into BigInt lattice, prose, and blueprint + fixes "a unified architecture"', async () => {
  const mockBroadSearch: BroadWebSearchProvider = async ({ query, lang }) => ({
    ok: true,
    query,
    lang: lang ?? 'en',
    fetchedAt: new Date().toISOString(),
    sourceSha256: 'sha256-water-iron-interaction-test',
    sourcesQueried: ['wikipedia_en'],
    equivalences: [],
    taxonomy: [],
    relationalTriples: [],
    results: [
      {
        source: 'wikipedia_en',
        sourceHost: 'en.wikipedia.org',
        title: 'Rust',
        snippet:
          'When iron reacts with water and oxygen, electrochemical oxidation converts the metal into hydrated iron oxide known as rust.',
        url: 'https://en.wikipedia.org/wiki/Rust',
      },
    ],
  });

  const out = await processDialogueTurn({
    userInput: 'Combine water and iron',
    facts: [],
    rules: [],
    corpus: DEFAULT_LEXICON,
    proofCache: new ProofCache(),
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
    state: createInitialDiscourseState(),
    broadWebSearchProvider: mockBroadSearch,
  });

  assert.equal(out.assistantMessage.status, 'VERIFIED');
  assert.match(out.assistantMessage.text, /oxidation|rust|iron oxide/i);
  assert.ok(out.assistantMessage.algebraicBlueprint, 'Expected visual blueprint on concept composition');
  assert.ok(
    out.assistantMessage.algebraicBlueprint!.emergentCapabilities.some((cap) =>
      /oxidation|rust|iron oxide/i.test(cap)
    ),
    'Blueprint emergentCapabilities should weave the grounded causal interaction'
  );
  const laws = out.nextState.rootAlgebraLattice?.laws ?? [];
  assert.ok(laws.length >= 1, 'Expected induced composition law');
  assert.ok(
    laws[0].interactionSummary && /oxidation|rust/i.test(laws[0].interactionSummary),
    'Induced law should retain the grounded interactionSummary'
  );

  // Also verify "a unified architecture" grammar polish (no "an unified")
  const designOut = await processDialogueTurn({
    userInput: 'Design a system from knowledge and writing',
    facts: [],
    rules: [],
    corpus: DEFAULT_LEXICON,
    proofCache: new ProofCache(),
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
    state: createInitialDiscourseState(),
  });
  assert.equal(designOut.assistantMessage.status, 'VERIFIED');
  assert.doesNotMatch(designOut.assistantMessage.text, /\ban unified\b/i);
  assert.match(designOut.assistantMessage.text, /\ba unified architecture\b/i);
});

test('OCI-4: Arabic open causal query synthesizes grounded Arabic Form VII explanation', async () => {
  const mockBroadSearch: BroadWebSearchProvider = async ({ query, lang }) => ({
    ok: true,
    query,
    lang: lang ?? 'ar',
    fetchedAt: new Date().toISOString(),
    sourceSha256: 'sha256-ar-democracy-test',
    sourcesQueried: ['wikipedia_ar'],
    equivalences: [
      {
        en: 'democracy',
        ar: 'الديمقراطية',
        qid: 'Q7174',
        sourceHost: 'www.wikidata.org',
        sourceUrl: 'https://www.wikidata.org/wiki/Q7174',
      },
    ],
    taxonomy: [],
    relationalTriples: [],
    results: [
      {
        source: 'wikipedia_ar',
        sourceHost: 'ar.wikipedia.org',
        title: 'تراجع الديمقراطية',
        snippet:
          'تنهار الديمقراطية أحيانًا بسبب الاستقطاب السياسي الحاد وضعف استقلال القضاء وتآكل الثقة في المؤسسات الدستورية.',
        url: 'https://ar.wikipedia.org/wiki/تراجع_الديمقراطية',
      },
    ],
  });

  const out = await processDialogueTurn({
    userInput: 'لماذا تنهار الديمقراطية أحيانًا؟',
    facts: [],
    rules: [],
    corpus: DEFAULT_LEXICON,
    proofCache: new ProofCache(),
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
    state: createInitialDiscourseState(),
    broadWebSearchProvider: mockBroadSearch,
  });

  assert.equal(out.assistantMessage.status, 'VERIFIED');
  assert.match(out.assistantMessage.text, /الاستقطاب السياسي|استقلال القضاء/);
  assert.match(out.assistantMessage.text, /انْفَعَلَ/);
});
