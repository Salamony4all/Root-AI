import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialDiscourseState, processDialogueTurn } from './dialogue';
import { DEFAULT_LEXICON } from './lexicon';
import { ProofCache } from './proof';
import {
  isAspectDocumentAnchoredToTopic,
  parseEllipticalTopicFollowUp,
} from './seedGenerator';
import { WebSotFetchResponse } from './webSot';

const MUSHROOM_DOC: WebSotFetchResponse = {
  ok: true,
  lang: 'en',
  sourceHost: 'en.wikipedia.org',
  sourceUrl: 'https://en.wikipedia.org/wiki/Mushroom',
  apiUrl: 'https://en.wikipedia.org/api/rest_v1/page/summary/Mushroom',
  title: 'Mushroom',
  crossLangTitle: 'عيش الغراب',
  description: 'Spore-bearing fruiting body of a fungus',
  extract:
    'A mushroom is the fleshy, spore-bearing fruiting body of a fungus, typically produced above ground on soil or another food source.',
  httpStatus: 200,
  fetchedAt: '2026-12-11T00:00:00.000Z',
  sourceSha256: 'a'.repeat(64),
};

const MUSHROOM_NUTRITION_DOC: WebSotFetchResponse = {
  ok: true,
  lang: 'en',
  sourceHost: 'en.wikipedia.org',
  sourceUrl: 'https://en.wikipedia.org/wiki/Mushroom#Nutrition',
  apiUrl: 'https://en.wikipedia.org/api/rest_v1/page/summary/Mushroom',
  title: 'Mushroom',
  crossLangTitle: 'عيش الغراب',
  description: 'Spore-bearing fruiting body of a fungus',
  extract:
    'Raw brown mushrooms are 92% water, 4% carbohydrates, 2% protein and less than 1% fat. In a 100-gram reference amount, raw brown mushrooms provide 22 calories and are a rich source of B vitamins such as riboflavin, niacin, and pantothenic acid.',
  sectionTitle: 'Nutrition',
  aspectMatched: 'benefit',
  httpStatus: 200,
  fetchedAt: '2026-12-11T00:00:01.000Z',
  sourceSha256: 'b'.repeat(64),
};

const MUSHROOM_TOXIC_DOC: WebSotFetchResponse = {
  ok: true,
  lang: 'en',
  sourceHost: 'en.wikipedia.org',
  sourceUrl: 'https://en.wikipedia.org/wiki/Mushroom#Toxic_mushrooms',
  apiUrl: 'https://en.wikipedia.org/api/rest_v1/page/summary/Mushroom',
  title: 'Mushroom',
  crossLangTitle: 'عيش الغراب',
  description: 'Spore-bearing fruiting body of a fungus',
  extract:
    'Many mushroom species produce secondary metabolites that can be toxic, mind-altering, or carcinogenic; poisonous species such as Amanita phalloides can cause severe liver failure.',
  sectionTitle: 'Toxic mushrooms',
  aspectMatched: 'risks',
  httpStatus: 200,
  fetchedAt: '2026-12-11T00:00:02.000Z',
  sourceSha256: 'c'.repeat(64),
};

const IRON_DOC: WebSotFetchResponse = {
  ok: true,
  lang: 'en',
  sourceHost: 'en.wikipedia.org',
  sourceUrl: 'https://en.wikipedia.org/wiki/Iron',
  apiUrl: 'https://en.wikipedia.org/api/rest_v1/page/summary/Iron',
  title: 'Iron',
  crossLangTitle: 'حديد',
  description: 'Chemical element with symbol Fe and atomic number 26',
  extract: 'Iron is a chemical element; it has symbol Fe and atomic number 26.',
  httpStatus: 200,
  fetchedAt: '2026-12-11T00:00:03.000Z',
  sourceSha256: 'd'.repeat(64),
};

const BENEFIT_CORP_HIJACK_DOC: WebSotFetchResponse = {
  ok: true,
  lang: 'en',
  sourceHost: 'en.wikipedia.org',
  sourceUrl: 'https://en.wikipedia.org/wiki/Benefit_corporation',
  apiUrl: 'https://en.wikipedia.org/api/rest_v1/page/summary/Benefit_corporation',
  title: 'Benefit corporation',
  crossLangTitle: 'شركة منفعة',
  description: 'Type of for-profit corporate entity',
  extract:
    'In business, particularly in United States corporate law, a benefit corporation is a type of for-profit corporate entity.',
  httpStatus: 200,
  fetchedAt: '2026-12-11T00:00:04.000Z',
  sourceSha256: 'e'.repeat(64),
};

function makeHarness(opts?: {
  webSotFetcher?: (q: string) => Promise<WebSotFetchResponse>;
  webSotAspectFetcher?: (t: string, a: string, l: 'en' | 'ar') => Promise<WebSotFetchResponse>;
}) {
  let state = createInitialDiscourseState();
  let corpus = DEFAULT_LEXICON;
  const proofCache = new ProofCache();

  return {
    send: async (userInput: string) => {
      const out = await processDialogueTurn({
        userInput,
        state,
        facts: [],
        rules: [],
        corpus,
        proofCache,
        onCommitVerifiedRun: () => ({ committedFact: undefined, updatedFacts: [] }),
        onCorpusUpdated: (next) => {
          corpus = next;
        },
        webSotFetcher: opts?.webSotFetcher,
        webSotAspectFetcher: opts?.webSotAspectFetcher,
      });
      state = out.nextState;
      return out;
    },
  };
}

test('Elliptical follow-up parser binds EN/AR aspect follow-ups only when active topic exists', () => {
  assert.equal(parseEllipticalTopicFollowUp('What is the benefit', null), null);

  const active = {
    term: 'Mushroom',
    arabicSurface: 'عيش الغراب',
    root: 'ع-ي-ش',
    summaryTerms: ['fungus', 'spore', 'food'],
    categories: [{ en: 'fungus', ar: 'فطر' }],
  };

  const enDef = parseEllipticalTopicFollowUp('What is the benefit', active);
  assert.ok(enDef);
  assert.equal(enDef.topicTerm, 'Mushroom');
  assert.equal(enDef.aspectCanonical, 'benefit');
  assert.equal(enDef.aspectRoot, 'ف-ي-د');

  const enPoss = parseEllipticalTopicFollowUp('What are its risks?', active);
  assert.ok(enPoss);
  assert.equal(enPoss.aspectCanonical, 'risk');
  assert.equal(enPoss.aspectRoot, 'ض-ر-ر');

  const enClause = parseEllipticalTopicFollowUp('What is it used for?', active);
  assert.ok(enClause);
  assert.equal(enClause.aspectCanonical, 'use');
  assert.equal(enClause.aspectRoot, 'ع-م-ل');

  const arDef = parseEllipticalTopicFollowUp('ما الفائدة؟', active);
  assert.ok(arDef);
  assert.equal(arDef.language, 'AR');
  assert.equal(arDef.aspectRoot, 'ف-ي-د');

  const arPoss = parseEllipticalTopicFollowUp('ما أضراره؟', active);
  assert.ok(arPoss);
  assert.equal(arPoss.language, 'AR');
  assert.equal(arPoss.aspectRoot, 'ض-ر-ر');

  // Standalone new topic questions MUST NOT be intercepted as elliptical follow-ups
  assert.equal(parseEllipticalTopicFollowUp('What is iron?', active), null);
  assert.equal(parseEllipticalTopicFollowUp('What is the sun?', active), null);
  assert.equal(parseEllipticalTopicFollowUp('What is the source of life?', active), null);
});

test('Multi-turn active chat: mushroom -> What is the benefit -> What are the risks? -> What is iron?', async () => {
  const aspectCalls: Array<{ topic: string; aspect: string; lang: 'en' | 'ar' }> = [];
  const chat = makeHarness({
    webSotFetcher: async (q) => {
      const low = q.toLowerCase();
      if (low.includes('mushroom')) return MUSHROOM_DOC;
      if (low.includes('iron')) return IRON_DOC;
      return BENEFIT_CORP_HIJACK_DOC;
    },
    webSotAspectFetcher: async (topic, aspect, lang) => {
      aspectCalls.push({ topic, aspect, lang });
      if (/benefit|فائد/i.test(aspect)) return MUSHROOM_NUTRITION_DOC;
      if (/risk|أضرار|ضرر/i.test(aspect)) return MUSHROOM_TOXIC_DOC;
      return MUSHROOM_DOC;
    },
  });

  // Turn 1: Ground "mushroom" — also verify idafa Nahw fix (no "الْعيش الغراب")
  const t1 = await chat.send('mushroom');
  assert.equal(t1.assistantMessage.status, 'VERIFIED');
  assert.doesNotMatch(t1.assistantMessage.arabicText ?? '', /الْعيش الغراب/);
  assert.match(t1.assistantMessage.text, /mushroom/i);

  // Turn 2: Elliptical "What is the benefit" stays anchored to Mushroom (NEVER "Benefit corporation")
  const t2 = await chat.send('What is the benefit');
  assert.equal(t2.assistantMessage.status, 'VERIFIED');
  assert.equal(aspectCalls.length, 1);
  assert.equal(aspectCalls[0].topic, 'Mushroom');
  assert.match(t2.assistantMessage.text, /mushroom/i);
  assert.match(t2.assistantMessage.text, /B vitamins|Nutrition/i);
  assert.doesNotMatch(t2.assistantMessage.text, /benefit corporation/i);
  assert.doesNotMatch(t2.assistantMessage.arabicText ?? '', /الشركة/);

  // Turn 3: Chained follow-up "What are the risks?" STILL remembers Mushroom!
  const t3 = await chat.send('What are the risks?');
  assert.equal(t3.assistantMessage.status, 'VERIFIED');
  assert.equal(aspectCalls.length, 2);
  assert.equal(aspectCalls[1].topic, 'Mushroom');
  assert.match(t3.assistantMessage.text, /toxic|poisonous/i);

  // Turn 3b: Cross-lingual Arabic follow-up "ما الفائدة؟" STILL remembers Mushroom!
  const t3Ar = await chat.send('ما الفائدة؟');
  assert.equal(t3Ar.assistantMessage.status, 'VERIFIED');
  assert.match(t3Ar.assistantMessage.arabicText ?? '', /عيشُ الغرابِ|عيش الغراب/);

  // Turn 4: New standalone topic "What is iron?" switches topic cleanly
  const t4 = await chat.send('What is iron?');
  assert.equal(t4.assistantMessage.status, 'VERIFIED');
  assert.match(t4.assistantMessage.text, /iron/i);
  assert.match(t4.assistantMessage.text, /Fe|chemical element/i);
});

test('Epistemic anchor guard strictly rejects off-topic "Benefit corporation" hijack', async () => {
  const active = {
    term: 'Mushroom',
    arabicSurface: 'عيش الغراب',
    root: 'ع-ي-ش',
    summaryTerms: ['fungus', 'spore', 'food'],
    categories: [{ en: 'fungus', ar: 'فطر' }],
  };
  assert.equal(isAspectDocumentAnchoredToTopic(BENEFIT_CORP_HIJACK_DOC, active), false);
  assert.equal(isAspectDocumentAnchoredToTopic(MUSHROOM_NUTRITION_DOC, active), true);

  // Even if the fetcher returns "Benefit corporation", Mīzān MUST reject it and stay on Mushroom
  const chat = makeHarness({
    webSotFetcher: async (q) => {
      if (q.toLowerCase() === 'mushroom') return MUSHROOM_DOC;
      return BENEFIT_CORP_HIJACK_DOC;
    },
  });

  await chat.send('mushroom');
  const t2 = await chat.send('What is the benefit');
  assert.doesNotMatch(t2.assistantMessage.text, /benefit corporation/i);
  assert.match(t2.assistantMessage.text, /mushroom/i);
  assert.equal(t2.assistantMessage.status, 'HALTED');
});

test('Elliptical follow-up checks Unified Symbolic Memory FIRST before Web SOT', async () => {
  let webCalled = false;
  const chat = makeHarness({
    webSotFetcher: async () => {
      webCalled = true;
      return BENEFIT_CORP_HIJACK_DOC;
    },
  });

  const t1 = await chat.send('Water is the source of life');
  assert.equal(t1.assistantMessage.status, 'VERIFIED');

  const t2 = await chat.send('What is the source?');
  assert.equal(t2.assistantMessage.status, 'DEDUCED');
  assert.match(t2.assistantMessage.text, /water is the source of life/i);
  assert.equal(webCalled, false, 'Symbolic memory must answer without touching Web SOT');
});
