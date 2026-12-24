import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_LEXICON } from '../src/engine/lexicon';
import { mergeWebSotLexiconEntries } from '../src/engine/webSot';
import { DEFAULT_HORN_RULES } from '../src/engine/generalReasoner';
import { sealRuleList } from '../src/engine/ruleCompiler';
import { VerifiedFactStore } from '../src/engine/factStore';
import { ProofCache, runVerificationPipeline } from '../src/engine/proof';
import { createInitialDiscourseState, processDialogueTurn } from '../src/engine/dialogue';

test('RKS-1: "What is water?" and "What is iron?" synthesize rich multi-sentence knowledge even when F1/F7 nominal facts exist', async () => {
  const store = new VerifiedFactStore();
  const cache = new ProofCache();
  const rules = await sealRuleList(DEFAULT_HORN_RULES);
  let state = createInitialDiscourseState();

  // Pre-seed 2-word nominal facts just like persisted session memory (F1: المَاءُ مُرَكَّبٌ, F2: الحَدِيدُ عُنْصُرٌ)
  const corpusWithCompound = mergeWebSotLexiconEntries(DEFAULT_LEXICON, [
    {
      surface: 'مَاء',
      gender: 'M',
      implicit_cases: ['Nom', 'Acc', 'Gen'],
      gloss: 'water',
      root: 'م-و-ه',
      category: 'common',
    },
    {
      surface: 'مُرَكَّب',
      gender: 'M',
      implicit_cases: ['Nom', 'Acc', 'Gen'],
      gloss: 'compound',
      root: 'ر-ك-ب',
      category: 'common',
    },
    {
      surface: 'حَدِيد',
      gender: 'M',
      implicit_cases: ['Nom', 'Acc', 'Gen'],
      gloss: 'iron',
      root: 'ح-د-د',
      category: 'common',
    },
    {
      surface: 'عُنْصُر',
      gender: 'M',
      implicit_cases: ['Nom', 'Acc', 'Gen'],
      gloss: 'element',
      root: 'ع-ن-ص',
      category: 'common',
    },
  ]).mergedCorpus;

  const preWater = await runVerificationPipeline('المَاءُ مُرَكَّبٌ', corpusWithCompound, cache);
  if (preWater.verification.status === 'VERIFIED') store.commit(preWater);
  const preIron = await runVerificationPipeline('الحَدِيدُ عُنْصُرٌ', corpusWithCompound, cache);
  if (preIron.verification.status === 'VERIFIED') store.commit(preIron);

  const onCommit = (run: Awaited<ReturnType<typeof runVerificationPipeline>>) => {
    const out = store.commit(run);
    return {
      committedFact: out.fact,
      updatedFacts: store.getAll(),
      contradiction: out.contradiction,
      contradictionReason: out.reason,
    };
  };

  const tWater = await processDialogueTurn({
    userInput: 'What is water',
    state,
    corpus: corpusWithCompound,
    proofCache: cache,
    facts: store.getAll(),
    rules,
    webSotFetcher: async () => ({
      ok: true,
      lang: 'en',
      sourceHost: 'en.wikipedia.org',
      sourceUrl: 'https://en.wikipedia.org/wiki/Water',
      apiUrl: 'https://en.wikipedia.org/api/rest_v1/page/summary/Water',
      title: 'Water',
      titleAr: 'ماء',
      description: 'chemical compound with formula H2O',
      extract:
        'Water is an inorganic compound with the chemical formula H2O. It is a transparent, tasteless, odorless, and nearly colorless chemical substance that is the main constituent of Earth\'s hydrosphere. Water is vital for all known forms of life, even though it provides neither food energy nor organic micronutrients. Its polar molecular structure allows hydrogen bonding, giving water a high heat capacity and surface tension.',
      httpStatus: 200,
      fetchedAt: '2026-12-21T00:00:00Z',
      sourceSha256: '1'.repeat(64),
    }),
    broadWebSearchProvider: async () => ({
      ok: true,
      query: 'water',
      lang: 'en',
      fetchedAt: '2026-12-21T00:00:00Z',
      sourceSha256: '2'.repeat(64),
      sourcesQueried: ['wikidata.org'],
      results: [],
      equivalences: [],
      taxonomy: [],
      relationalTriples: [
        {
          subject: 'Water',
          subjectQid: 'Q283',
          predicate: 'part_of',
          arabicRoot: 'ج-ز-أ',
          propertyId: 'P361',
          object: 'hydrosphere',
          objectQid: 'Q83169',
          hop: 1,
          sourceUrl: 'https://www.wikidata.org/wiki/Q283',
        },
      ],
    }),
    onCommitVerifiedRun: onCommit,
  });

  state = tWater.nextState;
  assert.equal(tWater.assistantMessage.status, 'VERIFIED');
  assert.doesNotMatch(
    tWater.assistantMessage.text,
    /from verified fact|verified through Classical Arabic|can now serve as a verified premise/i,
    'Should not emit verification boilerplate'
  );
  assert.match(tWater.assistantMessage.text, /inorganic compound/i);
  assert.match(tWater.assistantMessage.text, /hydrosphere|vital for all known forms of life/i);
  assert.ok(
    tWater.assistantMessage.text.split(/\s+/).length >= 30,
    `Expected rich multi-sentence answer, got: ${tWater.assistantMessage.text}`
  );

  // Follow-up for Iron must also bypass 1-word F2 stub and synthesize rich knowledge
  const tIron = await processDialogueTurn({
    userInput: 'What is iron',
    state,
    corpus: corpusWithCompound,
    proofCache: cache,
    facts: store.getAll(),
    rules,
    webSotFetcher: async () => ({
      ok: true,
      lang: 'en',
      sourceHost: 'en.wikipedia.org',
      sourceUrl: 'https://en.wikipedia.org/wiki/Iron',
      apiUrl: 'https://en.wikipedia.org/api/rest_v1/page/summary/Iron',
      title: 'Iron',
      titleAr: 'حديد',
      description: 'chemical element with symbol Fe and atomic number 26',
      extract:
        'Iron is a chemical element with symbol Fe and atomic number 26. It is a metal that belongs to the first transition series and group 8 of the periodic table. It is, by mass, the most common element on Earth, forming much of Earth\'s outer and inner core.',
      httpStatus: 200,
      fetchedAt: '2026-12-21T00:00:00Z',
      sourceSha256: '3'.repeat(64),
    }),
    onCommitVerifiedRun: onCommit,
  });

  assert.equal(tIron.assistantMessage.status, 'VERIFIED');
  assert.doesNotMatch(tIron.assistantMessage.text, /from verified fact|عُنْصُرٌ \(from/i);
  assert.match(tIron.assistantMessage.text, /atomic number 26/i);
  assert.match(tIron.assistantMessage.text, /periodic table|outer and inner core/i);
});

test('RKS-2: Natural-language greeting and Root Intelligence Tree seeding work without slash commands', async () => {
  const cache = new ProofCache();
  let state = createInitialDiscourseState();

  const greet = await processDialogueTurn({
    userInput: 'Hi',
    state,
    corpus: DEFAULT_LEXICON,
    facts: [],
    rules: [],
    proofCache: cache,
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
  });
  assert.doesNotMatch(
    greet.assistantMessage.text,
    /verification and correspondence/i,
    'Greeting should prioritize knowledge & understanding, not verification boilerplate'
  );
  assert.match(greet.assistantMessage.text, /knowledge|understanding|peace/i);
  state = greet.nextState;

  const plant = await processDialogueTurn({
    userInput: 'Grow knowledge into tools and design',
    state,
    corpus: DEFAULT_LEXICON,
    facts: [],
    rules: [],
    proofCache: cache,
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
  });
  assert.equal(plant.assistantMessage.status, 'VERIFIED');
  assert.ok(plant.nextState.activeRootIntelligenceTree);
  assert.doesNotMatch(plant.assistantMessage.text, /\/grow/, 'No slash-command tip in natural tree output');
  state = plant.nextState;

  const growMore = await processDialogueTurn({
    userInput: 'grow more',
    state,
    corpus: DEFAULT_LEXICON,
    facts: [],
    rules: [],
    proofCache: cache,
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
  });
  assert.equal(growMore.assistantMessage.status, 'VERIFIED');
  assert.ok(
    (growMore.nextState.activeRootIntelligenceTree?.maxDepth ?? 0) >
      (plant.nextState.activeRootIntelligenceTree?.maxDepth ?? 0)
  );
});
