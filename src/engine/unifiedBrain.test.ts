import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_ARABIC_ONTOLOGY } from './arabicOntology';
import { DEFAULT_LEXICON } from './lexicon';
import { ProofCache } from './proof';
import { VerifiedFactStore } from './factStore';
import { DEFAULT_HORN_RULES } from './generalReasoner';
import { createEmptyMultiClauseMemory } from './multiClause';
import { createEmptyQuantTemporalStore } from './quantTemporal';
import {
  DiscourseState,
  createInitialDiscourseState,
  processDialogueTurn,
} from './dialogue';
import {
  WebSotDocument,
  WebSotFetchResponse,
  extractOpenWorldClaimsFromWebDoc,
} from './webSot';

interface SessionHarness {
  state: DiscourseState;
  factStore: VerifiedFactStore;
  proofCache: ProofCache;
  webCalls: Array<{ topic: string; lang: 'en' | 'ar' }>;
  send: (userInput: string) => ReturnType<typeof processDialogueTurn>;
}

function createUnifiedSession(
  mockFetcher?: (topic: string, lang: 'en' | 'ar') => Promise<WebSotFetchResponse>
): SessionHarness {
  let state = createInitialDiscourseState();
  let corpus = DEFAULT_LEXICON;
  const factStore = new VerifiedFactStore();
  const proofCache = new ProofCache();
  const webCalls: Array<{ topic: string; lang: 'en' | 'ar' }> = [];

  const defaultFetcher = async (
    topic: string,
    lang: 'en' | 'ar' = 'en'
  ): Promise<WebSotFetchResponse> => {
    webCalls.push({ topic, lang });
    if (mockFetcher) {
      return mockFetcher(topic, lang);
    }
    const low = topic.trim().toLowerCase();
    if (low === 'water' || topic.trim() === 'ماء' || topic.trim() === 'الماء') {
      const doc: WebSotDocument = {
        ok: true,
        lang: 'en',
        sourceHost: 'en.wikipedia.org',
        sourceUrl: 'https://en.wikipedia.org/wiki/Water',
        apiUrl: 'https://en.wikipedia.org/api/rest_v1/page/summary/Water',
        title: 'Water',
        crossLangTitle: 'ماء',
        description: 'Chemical compound with formula H2O',
        extract:
          'Water is an inorganic compound with the chemical formula H2O. It is a transparent, tasteless, odorless, and nearly colorless chemical substance.',
        httpStatus: 200,
        fetchedAt: '2026-12-11T00:00:00Z',
        sourceSha256: 'a'.repeat(64),
      };
      return doc;
    }
    return {
      ok: false,
      error: `Mock Web SOT has no article for "${topic}"`,
    };
  };

  return {
    get state() {
      return state;
    },
    factStore,
    proofCache,
    webCalls,
    async send(userInput: string) {
      const out = await processDialogueTurn({
        userInput,
        state,
        corpus,
        ontology: DEFAULT_ARABIC_ONTOLOGY,
        facts: factStore.getAll(),
        rules: DEFAULT_HORN_RULES,
        proofCache,
        quantStore: createEmptyQuantTemporalStore(),
        multiClauseMemory: createEmptyMultiClauseMemory(),
        codeArtifacts: [],
        webSotFetcher: defaultFetcher,
        onCorpusUpdated: (nextCorpus) => {
          corpus = nextCorpus;
        },
        onCommitVerifiedRun: (run) => {
          const committed = factStore.commit(run);
          return {
            committedFact: committed.fact,
            updatedFacts: factStore.getAll(),
          };
        },
      });
      state = out.nextState;
      return out;
    },
  };
}

describe('Unified Arabic-Core Brain (Single World-Model Spine)', () => {
  it('UB-01: syncs web-grounded "What is water" into unified state and verifies "Water is the source of life" without spurious Wikipedia fallback', async () => {
    const session = createUnifiedSession();

    // Turn 1: Web-grounded open-world concept lookup
    const t1 = await session.send('What is water');
    assert.equal(t1.assistantMessage.status, 'VERIFIED');
    assert.ok(
      session.state.situationState?.conceptualRelations &&
        Object.keys(session.state.situationState.conceptualRelations).length > 0,
      'Web-grounded "What is water" must sync IS_A facts into unified situationState.conceptualRelations'
    );
    assert.ok(
      (session.state.salienceRegister?.entities.length ?? 0) > 0,
      'Web-grounded "What is water" must register water into shared salienceRegister'
    );

    const webCallsAfterT1 = session.webCalls.length;

    // Turn 2a & 2b: Query the web-grounded concept directly AND via pronoun ("it") — ZERO web calls
    const t2a = await session.send('Is water a compound?');
    assert.equal(t2a.assistantMessage.status, 'DEDUCED');
    assert.match(t2a.assistantMessage.text, /Yes,\s*water is a compound/i);
    assert.equal(session.webCalls.length, webCallsAfterT1, 'Unified query must not re-fetch Wikipedia');

    const t2b = await session.send('Is it a compound?');
    assert.equal(t2b.assistantMessage.status, 'DEDUCED');
    assert.match(t2b.assistantMessage.text, /Yes,\s*water is a compound/i);
    assert.equal(session.webCalls.length, webCallsAfterT1, 'Pronoun follow-up must resolve from shared salience with zero web calls');

    // Turn 3: The exact failing screenshot prompt — "Water is the source of life"
    const t3 = await session.send('Water is the source of life');
    assert.equal(t3.assistantMessage.status, 'VERIFIED');
    assert.equal(
      session.webCalls.length,
      webCallsAfterT1,
      'Declarative proposition "Water is the source of life" must NEVER fall back to Wikipedia for "life"'
    );
    assert.match(t3.assistantMessage.arabicText ?? '', /الماء\s+مصدر\s+الحياة/);
    assert.doesNotMatch(
      t3.assistantMessage.arabicText ?? '',
      /مَادَّة|مادة/,
      'Must never hallucinate "Life is matter" (الحياة مادة)'
    );
    assert.ok(
      t3.assistantMessage.proofHash && t3.assistantMessage.proofHash.length === 64,
      'Unified proposition must be sealed with a 64-hex SHA-256 proof hash'
    );
  });

  it('UB-02: supports cross-lingual EN↔AR querying and shared pronoun coreference over the unified brain', async () => {
    const session = createUnifiedSession();

    await session.send('What is water');
    const callsAfterSeed = session.webCalls.length;

    const assertOut = await session.send('Water is the source of life');
    assert.equal(assertOut.assistantMessage.status, 'VERIFIED');

    // EN WH-query
    const qWhEn = await session.send('What is the source of life?');
    assert.equal(qWhEn.assistantMessage.status, 'DEDUCED');
    assert.match(qWhEn.assistantMessage.text, /Water is the source of life/i);

    // AR WH-query against EN-asserted fact
    const qWhAr = await session.send('ما مصدر الحياة؟');
    assert.equal(qWhAr.assistantMessage.status, 'DEDUCED');
    assert.match(qWhAr.assistantMessage.arabicText ?? qWhAr.assistantMessage.text, /الماء\s+هو\s+مصدر\s+الحياة/);

    // AR YES/NO query against EN-asserted fact
    const qYnAr = await session.send('هل الماء مصدر الحياة؟');
    assert.equal(qYnAr.assistantMessage.status, 'DEDUCED');
    assert.match(qYnAr.assistantMessage.arabicText ?? qYnAr.assistantMessage.text, /نعم،\s*الماء\s+مصدر\s+الحياة/);

    // EN Pronoun YES/NO query
    const qPronEn = await session.send('Is it the source of life?');
    assert.equal(qPronEn.assistantMessage.status, 'DEDUCED');
    assert.match(qPronEn.assistantMessage.text, /Yes,\s*water is the source of life/i);

    // EN Pronoun PREDICATE_FOR assertion -> AR YES/NO verification
    const predAssert = await session.send('It is essential for life');
    assert.equal(predAssert.assistantMessage.status, 'VERIFIED');
    assert.match(predAssert.assistantMessage.arabicText ?? '', /الماء\s+ضروري\s+للحياة/);

    const qPredAr = await session.send('هل الماء ضروري للحياة؟');
    assert.equal(qPredAr.assistantMessage.status, 'DEDUCED');
    assert.match(qPredAr.assistantMessage.arabicText ?? qPredAr.assistantMessage.text, /نعم،\s*الماء\s+ضروري\s+للحياة/);

    assert.equal(session.webCalls.length, callsAfterSeed, 'All cross-lingual queries and assertions must run purely locally');
  });

  it('UB-03: enforces strict CONTRADICTION_HALT with zero state mutation across EN, AR, and web-synced facts', async () => {
    const session = createUnifiedSession();

    await session.send('What is water');
    await session.send('Water is the source of life');
    const stepBeforeContradictions = session.state.situationState?.stepCounter ?? 0;
    const factCountBefore = Object.keys(session.state.situationState?.conceptualRelations ?? {}).length;

    // Contradiction 1: EN negation of user assertion
    const c1 = await session.send('Water is not the source of life');
    assert.equal(c1.assistantMessage.status, 'HALTED');
    assert.match(c1.assistantMessage.text, /CONTRADICTION_HALT/i);

    // Contradiction 2: AR negation of EN user assertion (cross-lingual contradiction!)
    const c2 = await session.send('الماء ليس مصدر الحياة');
    assert.equal(c2.assistantMessage.status, 'HALTED');
    assert.match(
      `${c2.assistantMessage.text} ${c2.assistantMessage.arabicText ?? ''}`,
      /CONTRADICTION_HALT|تناقض/i
    );

    // Contradiction 3: EN negation of web-synced IS_A fact ("What is water" -> compound)
    const c3 = await session.send('Water is not a compound');
    assert.equal(c3.assistantMessage.status, 'HALTED');
    assert.match(c3.assistantMessage.text, /CONTRADICTION_HALT/i);

    // Verify ZERO mutation of live world state
    assert.equal(
      session.state.situationState?.stepCounter,
      stepBeforeContradictions,
      'CONTRADICTION_HALT must never advance stepCounter'
    );
    assert.equal(
      Object.keys(session.state.situationState?.conceptualRelations ?? {}).length,
      factCountBefore,
      'CONTRADICTION_HALT must never mutate conceptualRelations'
    );

    // Original fact remains intact and provable
    const verifyIntact = await session.send('Is water the source of life?');
    assert.equal(verifyIntact.assistantMessage.status, 'DEDUCED');
    assert.match(verifyIntact.assistantMessage.text, /Yes,\s*water is the source of life/i);
  });

  it('UB-04: returns honest INSUFFICIENT_EVIDENCE on unproven conceptual queries without guessing or web polling', async () => {
    const session = createUnifiedSession();

    await session.send('What is water');
    const callsAfterSeed = session.webCalls.length;

    const qUnproven = await session.send('Is water a metal?');
    assert.equal(qUnproven.assistantMessage.status, 'HALTED');
    assert.match(qUnproven.assistantMessage.text, /INSUFFICIENT_EVIDENCE/i);
    assert.equal(session.webCalls.length, callsAfterSeed, 'Unproven conceptual check must not silently fetch Wikipedia');
  });

  it('UB-05: supports Arabic-first assertions queried in English AND classifies Wikipedia "Life" as process (عَمَلِيَّة) not matter (مَادَّة)', async () => {
    const session = createUnifiedSession();

    const arAssert = await session.send('الماء أساس الحياة');
    assert.equal(arAssert.assistantMessage.status, 'VERIFIED');

    const enQuery = await session.send('What is the foundation of life?');
    assert.equal(enQuery.assistantMessage.status, 'DEDUCED');
    assert.match(enQuery.assistantMessage.text, /Water is the foundation of life/i);
    assert.equal(session.webCalls.length, 0);

    // Verify webSot.ts classifies "Matter with biological processes" as process (عَمَلِيَّة), NOT matter (مَادَّة)
    const lifeDoc: WebSotDocument = {
      ok: true,
      lang: 'en',
      sourceHost: 'en.wikipedia.org',
      sourceUrl: 'https://en.wikipedia.org/wiki/Life',
      apiUrl: 'https://en.wikipedia.org/api/rest_v1/page/summary/Life',
      title: 'Life',
      crossLangTitle: 'حياة',
      description: 'Matter with biological processes',
      extract:
        'Life is a quality that distinguishes matter that has biological processes, such as signaling and self-sustaining processes, from matter that does not.',
      httpStatus: 200,
      fetchedAt: '2026-12-11T00:00:00Z',
      sourceSha256: 'b'.repeat(64),
    };
    const extracted = extractOpenWorldClaimsFromWebDoc(lifeDoc);
    assert.ok(extracted.isACategories.length > 0, 'Life doc must extract at least one category');
    assert.equal(
      extracted.isACategories[0].ar,
      'عَمَلِيَّة',
      `Expected primary category for "Life" to be عَمَلِيَّة (process), got ${extracted.isACategories[0].ar}`
    );
  });
});
