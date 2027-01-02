import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_LEXICON } from './lexicon';
import { DEFAULT_ARABIC_ONTOLOGY, getSubsumptionChain } from './arabicOntology';
import { normalizeArabicDialect } from './dialectNormalizer';
import { parseDictionaryQuery, runDictionaryLookup } from './dictionary';
import {
  createMizanEngineState,
  runMizan,
} from './mizanCore';
import { deriveTriliteralRootFromArabicSurface } from './seedGenerator';
import { extractOpenWorldClaimsFromWebDoc } from './webSot';

test('DICT-01: Bilingual dictionary resolves Arabic->English and English->Arabic via Bidirectional FST & roots', () => {
  assert.equal(parseDictionaryQuery('/dict contract').isQuery, true);
  assert.equal(parseDictionaryQuery('what does مجتهد mean?').term, 'مجتهد');
  assert.equal(parseDictionaryQuery('ما معنى استخرج؟').term, 'استخرج');

  const arLookup = runDictionaryLookup('مجتهد', DEFAULT_LEXICON, DEFAULT_ARABIC_ONTOLOGY);
  assert.equal(arLookup.found, true);
  assert.equal(arLookup.root, 'ج-ه-د');
  assert.ok(arLookup.englishMeanings.includes('diligent'));
  assert.ok(arLookup.paradigmPreview.length > 0);

  const enLookup = runDictionaryLookup('contract', DEFAULT_LEXICON, DEFAULT_ARABIC_ONTOLOGY);
  assert.equal(enLookup.found, true);
  assert.equal(enLookup.root, 'ع-ق-د');
  assert.equal(enLookup.arabicVocalized, 'عَقْدٌ');
  assert.ok(enLookup.summaryText.includes('عُقُودٌ'));
});

test('DIALECT-01: Multi-dialect normalizer handles Egyptian, Gulf, Levantine, Maghrebi, Franco-Arab & preserves MSA untouched', () => {
  // Strict MSA invariant: pure Classical/MSA must NEVER be altered
  const msa = normalizeArabicDialect('كَانَ الطَّالِبُ مُجْتَهِدًا');
  assert.equal(msa.wasNormalized, false);
  assert.equal(msa.detectedDialect, 'msa');
  assert.equal(msa.normalizedArabic, 'كَانَ الطَّالِبُ مُجْتَهِدًا');

  // Egyptian negation circumfix & greeting
  const egGreet = normalizeArabicDialect('إزيك عامل إيه؟');
  assert.equal(egGreet.wasNormalized, true);
  assert.equal(egGreet.detectedDialect, 'egyptian');
  assert.equal(egGreet.pragmaticHint, 'HOW_ARE_YOU');

  const egNeg = normalizeArabicDialect('الطالب ما كتبش الدرس');
  assert.equal(egNeg.wasNormalized, true);
  assert.equal(egNeg.detectedDialect, 'egyptian');
  assert.ok(egNeg.normalizedArabic.includes('لَمْ يَكْتُبْ'));

  // Gulf
  const gulf = normalizeArabicDialect('شلونك؟');
  assert.equal(gulf.detectedDialect, 'gulf');
  assert.equal(gulf.pragmaticHint, 'HOW_ARE_YOU');

  // Levantine
  const lev = normalizeArabicDialect('بدي أكتب رسالة اعتذار للعميل');
  assert.equal(lev.detectedDialect, 'levantine');
  assert.equal(lev.pragmaticHint, 'REQUEST_DRAFT');

  // Maghrebi
  const magh = normalizeArabicDialect('واش راك؟');
  assert.equal(magh.detectedDialect, 'maghrebi');
  assert.equal(magh.pragmaticHint, 'HOW_ARE_YOU');

  // Franco-Arab
  const franco = normalizeArabicDialect('salam');
  assert.equal(franco.detectedDialect, 'franco');
  assert.equal(franco.pragmaticHint, 'GREETING');
});

test('CONV-01: Screenshot fix — "Hi" and multi-dialect greetings reply cleanly via Arabic roots & SHA-256 (never HALT)', async () => {
  let state = await createMizanEngineState();

  for (const greeting of ['Hi', 'Hello', 'How are you?', 'السلام عليكم', 'إزيك؟', 'شلونك؟', 'كيفك؟', 'لاباس؟', 'salam', 'Thanks', 'Help']) {
    const res = await runMizan(greeting, state);
    state = res.newState;
    assert.equal(res.status, 'VERIFIED', `Expected VERIFIED for "${greeting}", got ${res.status}: ${res.answer}`);
    assert.match(res.proofHash, /^[0-9a-f]{64}$/);
    assert.ok(res.restoredArabic && res.restoredArabic.length > 0);
  }
});

test('DIALECT-02: Egyptian dialectal negation ("الطالب ما كتبش الدرس") normalizes and verifies through Arabic Core', async () => {
  let state = await createMizanEngineState();
  const res = await runMizan('الطالب ما كتبش الدرس', state);
  state = res.newState;
  assert.equal(res.status, 'VERIFIED', `Expected VERIFIED, got ${res.status}: ${res.answer}`);
  assert.equal(res.trace?.dialectNormalization?.detectedDialect, 'egyptian');
  assert.match(res.proofHash, /^[0-9a-f]{64}$/);
});

test('DICT-02: Expanded bilingual English statements verify through Arabic Core ("The engineer approved the contract")', async () => {
  let state = await createMizanEngineState();
  const r1 = await runMizan('The manager sent the report', state);
  state = r1.newState;
  assert.equal(r1.status, 'VERIFIED', `Expected VERIFIED for "The manager sent the report", got: ${r1.answer}`);

  const r2 = await runMizan('The doctor visited the hospital', state);
  state = r2.newState;
  assert.equal(r2.status, 'VERIFIED', `Expected VERIFIED for "The doctor visited the hospital", got: ${r2.answer}`);

  // Dictionary slash command in dialogue
  const r3 = await runMizan('/dict contract', state);
  assert.equal(r3.status, 'VERIFIED');
  assert.match(r3.answer, /عَقْدٌ/);
  assert.match(r3.answer, /ع-ق-د/);
});

test('CORRESP-01: Correspondence composer drafts formal emails & supports multi-turn tone/language refinement', async () => {
  let state = await createMizanEngineState();

  const draftRes = await runMizan('Draft a formal email to Ahmed about the project delay', state);
  state = draftRes.newState;
  assert.equal(draftRes.status, 'VERIFIED');
  const draft1 = draftRes.correspondenceDraft;
  assert.ok(draft1, 'Expected CorrespondenceDraft on MizanRunResult');
  assert.equal(draft1.category, 'DELAY_NOTICE');
  assert.equal(draft1.tone, 'formal');
  assert.equal(draft1.language, 'EN');
  assert.match(draft1.fullText, /Dear Ahmed/);

  // Follow-up refinement: make it shorter
  const shortRes = await runMizan('make it shorter', state);
  state = shortRes.newState;
  assert.equal(shortRes.status, 'VERIFIED');
  const draft2 = shortRes.correspondenceDraft;
  assert.ok(draft2);
  assert.equal(draft2.tone, 'concise');

  // Follow-up refinement: translate to Arabic
  const arRes = await runMizan('translate to Arabic', state);
  state = arRes.newState;
  assert.equal(arRes.status, 'VERIFIED');
  const draft3 = arRes.correspondenceDraft;
  assert.ok(draft3);
  assert.equal(draft3.language, 'AR');
  assert.match(draft3.fullText, /تَحِيَّةً/);
  assert.equal(draft3.seedTrace.zeroHardcodedVerified, true);
  assert.ok(draft2.seedTrace.prunedClauses.length > draft1.seedTrace.prunedClauses.length, 'Concise tone must prune clauses via Tropical Al-Ījāz');

  // Dialectal draft request (Levantine)
  const levDraft = await runMizan('بدي أكتب رسالة اعتذار للعميل عن التأخير', state);
  assert.equal(levDraft.status, 'VERIFIED');
  assert.ok(levDraft.correspondenceDraft);
  assert.equal(levDraft.correspondenceDraft?.category, 'APOLOGY');
  assert.equal(levDraft.trace?.dialectNormalization?.detectedDialect, 'levantine');
});

test('CORRESP-02: Incoming email analyzer detects KB quantitative contract conflict & drafts SHA-256-grounded reply', async () => {
  let state = await createMizanEngineState();

  // First commit contract duration into Quantitative Store
  const qCommit = await runMizan('المدة 30 يوما', state);
  state = qCommit.newState;
  assert.equal(qCommit.status, 'VERIFIED');

  // Paste incoming email claiming 45 days
  const incomingEmail = [
    'From: Contractor',
    'Subject: Delivery Schedule Extension',
    'Dear Manager,',
    'Please note the delivery duration is 45 days and the cost is 150000 USD.',
    'Please confirm approval by 2026-06-15.',
  ].join('\n');

  const analyzed = await runMizan(incomingEmail, state);
  assert.equal(analyzed.status, 'VERIFIED');
  assert.match(analyzed.answer, /KB Contract Contradiction/i);
  assert.match(analyzed.answer, /45 days/);
  assert.match(analyzed.answer, /30/);
  const replyDraft = analyzed.correspondenceDraft;
  assert.ok(replyDraft, 'Expected auto-generated reply draft');
  assert.match(replyDraft.fullText, /Verified KB \/ Contract Discrepancy/);
  assert.match(replyDraft.fullText, /SHA-256/);
  assert.equal(replyDraft.seedTrace.zeroHardcodedVerified, true);
});

test('SEED-01: Zero-hardcoded conversational & prompt/instruction synthesis grows text purely from word seeds, FST roots & Tropical clauses', async () => {
  let state = await createMizanEngineState();

  // 1. Greeting synthesized from roots (ح-ي-ي, س-ل-م, ع-و-ن) with zero hardcoded prose
  const hi = await runMizan('Hi', state);
  state = hi.newState;
  assert.equal(hi.status, 'VERIFIED');
  assert.equal(hi.trace?.seedSynthesis?.zeroHardcodedVerified, true);
  assert.ok((hi.trace?.seedSynthesis?.expandedRoots.length ?? 0) >= 2);
  assert.ok((hi.trace?.seedSynthesis?.selectedClauses.length ?? 0) >= 2);

  // 2. Structured Prompt Synthesis from seed words
  const promptRes = await runMizan('Write a prompt for contract compliance audit', state);
  state = promptRes.newState;
  assert.equal(promptRes.status, 'VERIFIED');
  assert.ok(promptRes.structuredArtifact, 'Expected structuredArtifact for prompt synthesis');
  assert.equal(promptRes.structuredArtifact.kind, 'PROMPT');
  assert.equal(promptRes.structuredArtifact.seedTrace.zeroHardcodedVerified, true);
  assert.ok(promptRes.structuredArtifact.activeRoots.includes('ع-ق-د'));
  assert.match(promptRes.structuredArtifact.contentText, /Role:/);
  assert.match(promptRes.structuredArtifact.contentText, /Objective:/);

  // 3. Step-by-Step Instructions grown via causal root graph
  const instRes = await runMizan('How to review a contract invoice', state);
  state = instRes.newState;
  assert.equal(instRes.status, 'VERIFIED');
  assert.ok(instRes.structuredArtifact, 'Expected structuredArtifact for instructions');
  assert.equal(instRes.structuredArtifact.kind, 'INSTRUCTIONS');
  assert.ok(instRes.structuredArtifact.seedTrace.selectedClauses.length >= 3);
  assert.match(instRes.structuredArtifact.contentText, /1\./);
  assert.match(instRes.structuredArtifact.contentText, /2\./);
});

test('SEED-02: Live Web SOT + Dictionary Seed Growth (/grow Cairo) expands live SeedKnowledgeStore and grounds subsequent prompts', async () => {
  let state = await createMizanEngineState();

  const mockCairoWebFetcher = async () => ({
    ok: true as const,
    lang: 'en' as const,
    sourceHost: 'en.wikipedia.org',
    sourceUrl: 'https://en.wikipedia.org/wiki/Cairo',
    apiUrl: 'https://en.wikipedia.org/api/rest_v1/page/summary/Cairo',
    title: 'Cairo',
    description: 'Capital city of Egypt',
    extract: 'Cairo is the capital of Egypt and the largest city in the Arab world.',
    httpStatus: 200,
    fetchedAt: '2026-12-07T00:00:00.000Z',
    sourceSha256: 'a'.repeat(64),
  });

  const growRes = await runMizan('/grow Cairo', state, { webSotFetcher: mockCairoWebFetcher });
  state = growRes.newState;
  assert.equal(growRes.status, 'VERIFIED');
  assert.equal(growRes.structuredArtifact?.kind, 'KNOWLEDGE_GROWTH');
  assert.ok(
    (state.discourseState.seedStore?.grownConcepts.length ?? 0) >= 1,
    'Expected Cairo concept to be persisted into live SeedKnowledgeStore'
  );
  assert.match(growRes.answer, /Web Seed Grown/i);

  // Subsequent prompt automatically uses the newly grown Cairo web seed!
  const promptAfterGrow = await runMizan('Write a prompt for Cairo audit', state);
  assert.equal(promptAfterGrow.status, 'VERIFIED');
  assert.ok(promptAfterGrow.structuredArtifact);
  assert.match(promptAfterGrow.structuredArtifact.contentText, /Web-Grown Seed \(Cairo/);
});

test('GROW-01: Universal any-word seed ("What is iron?") grows through Arabic Core (حديد -> ح-د-د), verifies Arabic nominal clause, and recalls instantly', async () => {
  let state = await createMizanEngineState();

  const mockIronWebFetcher = async () => ({
    ok: true as const,
    lang: 'en' as const,
    sourceHost: 'en.wikipedia.org',
    sourceUrl: 'https://en.wikipedia.org/wiki/Iron',
    apiUrl: 'https://en.wikipedia.org/api/rest_v1/page/summary/Iron',
    title: 'Iron',
    crossLangTitle: 'حديد',
    description: 'Chemical element with symbol Fe and atomic number 26',
    extract:
      'Iron is a chemical element; it has symbol Fe and atomic number 26. It is a metal that belongs to the first transition series.',
    httpStatus: 200,
    fetchedAt: '2026-12-07T00:00:00.000Z',
    sourceSha256: 'b'.repeat(64),
  });

  const growRes = await runMizan('What is iron?', state, { webSotFetcher: mockIronWebFetcher });
  state = growRes.newState;

  assert.equal(growRes.status, 'VERIFIED', 'Open question "What is iron?" must NEVER HALT');
  assert.ok(growRes.structuredArtifact, 'Expected structuredArtifact for grown concept');
  assert.equal(growRes.structuredArtifact.kind, 'KNOWLEDGE_GROWTH');
  assert.equal(growRes.structuredArtifact.seedTrace.zeroHardcodedVerified, true);
  assert.ok(
    growRes.structuredArtifact.activeRoots.includes('ح-د-د'),
    `Expected Arabic Core to derive triliteral root ح-د-د from حديد, got: ${growRes.structuredArtifact.activeRoots.join(', ')}`
  );
  assert.match(growRes.structuredArtifact.contentText, /chemical element/i);
  assert.match(growRes.structuredArtifact.contentText, /symbol: Fe/);
  assert.match(growRes.structuredArtifact.contentText, /atomic number: 26/);
  assert.match(growRes.structuredArtifact.contentText, /الحديدُ/);
  assert.ok(
    (state.discourseState.seedStore?.grownConcepts.length ?? 0) >= 1,
    'Expected Iron seed to persist into session SeedKnowledgeStore'
  );

  // Instant in-session recall WITHOUT any network fetcher!
  const recallRes = await runMizan('What is iron?', state);
  assert.equal(recallRes.status, 'VERIFIED');
  assert.match(recallRes.answer, /iron/i);
  assert.doesNotMatch(recallRes.answer, /[\u0600-\u06FF]/);
  assert.ok(
    (recallRes.trace?.step4RootExpansionAndDeduction.datalogSteps ?? []).some((s: string) =>
      /Recalled grown Arabic Core seed/i.test(s)
    ),
    'Expected session recall recorded in trace datalogSteps'
  );
  assert.ok(recallRes.structuredArtifact?.activeRoots.includes('ح-د-د'));
});

test('GROW-02: Bare single-word seed ("iron" or "الحديد") triggers Arabic Core growth with zero hardcoded sentences', async () => {
  const state = await createMizanEngineState();

  const mockIronWebFetcher = async () => ({
    ok: true as const,
    lang: 'en' as const,
    sourceHost: 'en.wikipedia.org',
    sourceUrl: 'https://en.wikipedia.org/wiki/Iron',
    apiUrl: 'https://en.wikipedia.org/api/rest_v1/page/summary/Iron',
    title: 'Iron',
    crossLangTitle: 'حديد',
    description: 'Chemical element and transition metal',
    extract: 'Iron is a chemical element and a metal with symbol Fe and atomic number 26.',
    httpStatus: 200,
    fetchedAt: '2026-12-07T00:00:00.000Z',
    sourceSha256: 'c'.repeat(64),
  });

  const bareEn = await runMizan('iron', state, { webSotFetcher: mockIronWebFetcher });
  assert.equal(bareEn.status, 'VERIFIED');
  assert.equal(bareEn.structuredArtifact?.seedTrace.zeroHardcodedVerified, true);
  assert.ok(bareEn.structuredArtifact?.activeRoots.includes('ح-د-د'));

  // Arabic bare word offline skeleton root extraction works even without Web SOT!
  const bareArOffline = await runMizan('الجاذبية', state);
  assert.equal(bareArOffline.status, 'VERIFIED');
  assert.equal(bareArOffline.structuredArtifact?.seedTrace.zeroHardcodedVerified, true);
  assert.ok(
    bareArOffline.structuredArtifact?.activeRoots.includes('ج-ذ-ب'),
    `Expected Arabic Core skeleton extractor to derive ج-ذ-ب from الجاذبية, got: ${bareArOffline.structuredArtifact?.activeRoots.join(', ')}`
  );
});

test('ITER-01: Multi-turn iterative growth ("water" -> "How water relate to human" -> "expand") grows live Arabic Core seed graph with zero HALT', async () => {
  let state = await createMizanEngineState();

  const mockIterativeWebFetcher = async (topic: string) => {
    const low = topic.toLowerCase();
    if (low === 'water') {
      return {
        ok: true as const,
        lang: 'en' as const,
        sourceHost: 'en.wikipedia.org',
        sourceUrl: 'https://en.wikipedia.org/wiki/Water',
        apiUrl: 'https://en.wikipedia.org/api/rest_v1/page/summary/Water',
        title: 'Water',
        crossLangTitle: 'ماء',
        description: 'Inorganic chemical compound with formula H2O',
        extract:
          'Water is an inorganic compound with the chemical formula H2O. It is vital for all known forms of life and hydrogen oxygen bonding.',
        httpStatus: 200,
        fetchedAt: '2026-12-07T00:00:00.000Z',
        sourceSha256: '1'.repeat(64),
      };
    }
    if (low === 'human') {
      return {
        ok: true as const,
        lang: 'en' as const,
        sourceHost: 'en.wikipedia.org',
        sourceUrl: 'https://en.wikipedia.org/wiki/Human',
        apiUrl: 'https://en.wikipedia.org/api/rest_v1/page/summary/Human',
        title: 'Human',
        crossLangTitle: 'إنسان',
        description: 'Species of primate organism',
        extract:
          'Humans are the most abundant and widespread organism species of primate, requiring oxygen and water for life.',
        httpStatus: 200,
        fetchedAt: '2026-12-07T00:00:00.000Z',
        sourceSha256: '2'.repeat(64),
      };
    }
    if (low.includes('water') && low.includes('human')) {
      return {
        ok: true as const,
        lang: 'en' as const,
        sourceHost: 'en.wikipedia.org',
        sourceUrl: 'https://en.wikipedia.org/wiki/Body_water',
        apiUrl: 'https://en.wikipedia.org/api/rest_v1/page/summary/Body_water',
        title: 'Body water',
        crossLangTitle: 'ماء الجسم',
        description: 'Water content of an animal body',
        extract:
          'In physiology, body water makes up about 60% of adult body weight in humans and sustains cellular metabolism.',
        httpStatus: 200,
        fetchedAt: '2026-12-07T00:00:00.000Z',
        sourceSha256: '3'.repeat(64),
      };
    }
    return {
      ok: true as const,
      lang: 'en' as const,
      sourceHost: 'en.wikipedia.org',
      sourceUrl: `https://en.wikipedia.org/wiki/${encodeURIComponent(topic)}`,
      apiUrl: `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(topic)}`,
      title: topic,
      crossLangTitle: 'حياة',
      description: `Concept related to ${topic}`,
      extract: `${topic} is a vital biological process for organisms and energy.`,
      httpStatus: 200,
      fetchedAt: '2026-12-07T00:00:00.000Z',
      sourceSha256: '4'.repeat(64),
    };
  };

  // Turn 1: Grow initial seed "water"
  const turn1 = await runMizan('water', state, { webSotFetcher: mockIterativeWebFetcher });
  state = turn1.newState;
  assert.equal(turn1.status, 'VERIFIED');
  assert.ok(
    turn1.structuredArtifact?.activeRoots.includes('م-و-ه'),
    `Expected authentic Classical Arabic root م-و-ه for ماء, got: ${turn1.structuredArtifact?.activeRoots.join(', ')}`
  );
  const countAfter1 = state.discourseState.seedStore?.grownConcepts.length ?? 0;
  assert.equal(countAfter1, 1);

  // Turn 2: Exact user screenshot prompt — "How water relate to human"
  const turn2 = await runMizan('How water relate to human', state, {
    webSotFetcher: mockIterativeWebFetcher,
  });
  state = turn2.newState;
  assert.equal(turn2.status, 'VERIFIED', '"How water relate to human" must NEVER HALT!');
  assert.ok(turn2.structuredArtifact, 'Expected relational bridge artifact');
  assert.equal(turn2.structuredArtifact.seedTrace.zeroHardcodedVerified, true);
  assert.ok(turn2.structuredArtifact.activeRoots.includes('م-و-ه'));
  assert.ok(turn2.structuredArtifact.activeRoots.includes('أ-ن-س'));
  assert.ok(turn2.structuredArtifact.activeRoots.includes('ج-س-م'));
  assert.match(turn2.structuredArtifact.contentText, /Body water/i);
  assert.match(turn2.structuredArtifact.contentText, /60% of adult body weight/i);
  const countAfter2 = state.discourseState.seedStore?.grownConcepts.length ?? 0;
  const edgesAfter2 = state.discourseState.seedStore?.dynamicEdges.length ?? 0;
  assert.ok(countAfter2 >= 3, `Expected Water + Human + Body water grown (>=3), got ${countAfter2}`);
  assert.ok(edgesAfter2 >= 2, `Expected RELATES_TO dynamic edges grown (>=2), got ${edgesAfter2}`);

  // Turn 3: Iterative expansion via bare "expand" grows the graph even further!
  const turn3 = await runMizan('expand', state, { webSotFetcher: mockIterativeWebFetcher });
  state = turn3.newState;
  assert.equal(turn3.status, 'VERIFIED', '"expand" must iteratively grow a new neighbor node');
  const countAfter3 = state.discourseState.seedStore?.grownConcepts.length ?? 0;
  assert.ok(
    countAfter3 > countAfter2,
    `Expected "expand" to grow seedStore beyond ${countAfter2}, got ${countAfter3}`
  );
});

test('ITER-02: Arabic relational query ("كيف يرتبط الماء بالإنسان؟") & pronoun follow-up ("Relate it to oxygen") bridge seeds deterministically', async () => {
  let state = await createMizanEngineState();

  const arRel = await runMizan('كيف يرتبط الماء بالإنسان؟', state);
  state = arRel.newState;
  assert.equal(arRel.status, 'VERIFIED');
  assert.equal(arRel.structuredArtifact?.seedTrace.zeroHardcodedVerified, true);
  assert.ok(arRel.structuredArtifact?.activeRoots.includes('م-و-ه'));
  assert.ok(arRel.structuredArtifact?.activeRoots.includes('أ-ن-س'));

  const pronounRel = await runMizan('Relate it to oxygen', state);
  assert.equal(pronounRel.status, 'VERIFIED');
  assert.equal(pronounRel.structuredArtifact?.seedTrace.zeroHardcodedVerified, true);
});

test('UNLOCK-01: Generalized open-language unlock handles "love" -> "How man loves woman", "Why do birds fly south?", and "Sun warms the earth" without ever HALTing', async () => {
  let state = await createMizanEngineState();

  const mockOpenWebFetcher = async (topic: string) => {
    const low = topic.toLowerCase();
    if (low === 'love') {
      return {
        ok: true as const,
        lang: 'en' as const,
        sourceHost: 'en.wikipedia.org',
        sourceUrl: 'https://en.wikipedia.org/wiki/Love',
        apiUrl: 'https://en.wikipedia.org/api/rest_v1/page/summary/Love',
        title: 'Love',
        crossLangTitle: 'حب',
        description: 'Feeling of strong affection',
        extract: 'Love encompasses a range of strong and positive emotional and mental states.',
        httpStatus: 200,
        fetchedAt: '2026-12-07T00:00:00.000Z',
        sourceSha256: 'a1'.repeat(32),
      };
    }
    if (low === 'man') {
      return {
        ok: true as const,
        lang: 'en' as const,
        sourceHost: 'en.wikipedia.org',
        sourceUrl: 'https://en.wikipedia.org/wiki/Man',
        apiUrl: 'https://en.wikipedia.org/api/rest_v1/page/summary/Man',
        title: 'Man',
        crossLangTitle: 'رجل',
        description: 'Adult male human organism',
        extract: 'A man is an adult male human organism.',
        httpStatus: 200,
        fetchedAt: '2026-12-07T00:00:00.000Z',
        sourceSha256: 'a2'.repeat(32),
      };
    }
    if (low === 'woman') {
      return {
        ok: true as const,
        lang: 'en' as const,
        sourceHost: 'en.wikipedia.org',
        sourceUrl: 'https://en.wikipedia.org/wiki/Woman',
        apiUrl: 'https://en.wikipedia.org/api/rest_v1/page/summary/Woman',
        title: 'Woman',
        crossLangTitle: 'امرأة',
        description: 'Adult female human organism',
        extract: 'A woman is an adult female human organism.',
        httpStatus: 200,
        fetchedAt: '2026-12-07T00:00:00.000Z',
        sourceSha256: 'a3'.repeat(32),
      };
    }
    if (low.includes('man') && low.includes('love') && low.includes('woman')) {
      return {
        ok: true as const,
        lang: 'en' as const,
        sourceHost: 'en.wikipedia.org',
        sourceUrl: 'https://en.wikipedia.org/wiki/Romance_(love)',
        apiUrl: 'https://en.wikipedia.org/api/rest_v1/page/summary/Romance_(love)',
        title: 'Romance (love)',
        crossLangTitle: 'رومانسية',
        description: 'Emotional feeling of love for another person',
        extract: 'Romantic love is an emotional attraction and deep interpersonal bond between partners.',
        httpStatus: 200,
        fetchedAt: '2026-12-07T00:00:00.000Z',
        sourceSha256: 'a4'.repeat(32),
      };
    }
    return {
      ok: true as const,
      lang: 'en' as const,
      sourceHost: 'en.wikipedia.org',
      sourceUrl: `https://en.wikipedia.org/wiki/${encodeURIComponent(topic)}`,
      apiUrl: `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(topic)}`,
      title: topic,
      crossLangTitle: 'طبيعة',
      description: `Natural concept ${topic}`,
      extract: `${topic} is a natural phenomenon and process in earth science.`,
      httpStatus: 200,
      fetchedAt: '2026-12-07T00:00:00.000Z',
      sourceSha256: 'a5'.repeat(32),
    };
  };

  // Turn 1: Grow "love"
  const t1 = await runMizan('love', state, { webSotFetcher: mockOpenWebFetcher });
  state = t1.newState;
  assert.equal(t1.status, 'VERIFIED');
  assert.ok(t1.structuredArtifact?.activeRoots.includes('ح-ب-ب'));

  // Turn 2: Exact user screenshot prompt — "How man loves woman"
  const t2 = await runMizan('How man loves woman', state, { webSotFetcher: mockOpenWebFetcher });
  state = t2.newState;
  assert.equal(t2.status, 'VERIFIED', '"How man loves woman" must NEVER HALT!');
  assert.equal(t2.structuredArtifact?.seedTrace.zeroHardcodedVerified, true);
  assert.ok(t2.structuredArtifact?.activeRoots.includes('ر-ج-ل'), 'Expected man root ر-ج-ل');
  assert.ok(t2.structuredArtifact?.activeRoots.includes('م-ر-أ'), 'Expected woman root م-ر-أ');
  assert.ok(t2.structuredArtifact?.activeRoots.includes('ح-ب-ب'), 'Expected love root ح-ب-ب');
  assert.match(t2.structuredArtifact?.contentText ?? '', /Romantic love/i);

  // Arbitrary open sentences also unlock cleanly!
  const t3 = await runMizan('Why do birds fly south?', state, { webSotFetcher: mockOpenWebFetcher });
  state = t3.newState;
  assert.equal(t3.status, 'VERIFIED');

  const t4 = await runMizan('Sun warms the earth', state, { webSotFetcher: mockOpenWebFetcher });
  state = t4.newState;
  assert.equal(t4.status, 'VERIFIED');
});

test('UNLOCK-02: Arabic open exploratory question ("كيف يحب الرجل المرأة؟") unlocks while strict negation contradictions still HALT', async () => {
  let state = await createMizanEngineState();

  const arOpen = await runMizan('كيف يحب الرجل المرأة؟', state);
  state = arOpen.newState;
  assert.equal(arOpen.status, 'VERIFIED');
  assert.ok(arOpen.structuredArtifact?.activeRoots.includes('ر-ج-ل'));
  assert.ok(arOpen.structuredArtifact?.activeRoots.includes('م-ر-أ'));

  // Strict negation contradiction guard MUST STILL HALT!
  const f1 = await runMizan('Salma struck Musa', state);
  state = f1.newState;
  assert.equal(f1.status, 'VERIFIED');

  const conflict = await runMizan('Salma did not strike Musa', state);
  assert.equal(conflict.status, 'HALT', 'True logical negation contradictions must still HALT!');
});

test('LEX-01: Definitional IS_A extractor classifies Wind, Human, Language, and Man accurately without tail-clause noise or tautologies', () => {
  const wind = extractOpenWorldClaimsFromWebDoc({
    ok: true,
    lang: 'en',
    sourceHost: 'en.wikipedia.org',
    sourceUrl: 'https://en.wikipedia.org/wiki/Wind',
    apiUrl: 'https://en.wikipedia.org/api/rest_v1/page/summary/Wind',
    title: 'Wind',
    crossLangTitle: 'ريح',
    description: 'Natural movement of air',
    extract: "Wind is the natural movement of air or other gases relative to a planet's surface.",
    httpStatus: 200,
    fetchedAt: '2026-12-07T00:00:00.000Z',
    sourceSha256: '11'.repeat(32),
  });
  assert.equal(wind.isACategories[0]?.ar, 'ظَاهِرَة', 'Wind must be ظَاهِرَة (phenomenon), NEVER كَوْكَب (planet)');
  assert.ok(!wind.isACategories.some((c) => c.ar === 'كَوْكَب'), 'Wind must never match tail noun planet');

  const human = extractOpenWorldClaimsFromWebDoc({
    ok: true,
    lang: 'en',
    sourceHost: 'en.wikipedia.org',
    sourceUrl: 'https://en.wikipedia.org/wiki/Human',
    apiUrl: 'https://en.wikipedia.org/api/rest_v1/page/summary/Human',
    title: 'Human',
    crossLangTitle: 'إنسان',
    description: 'Species of primate',
    extract: 'Humans are the most abundant and widespread species of primates, characterized by bipedalism and large brains enabling advanced technology, culture, and language.',
    httpStatus: 200,
    fetchedAt: '2026-12-07T00:00:00.000Z',
    sourceSha256: '22'.repeat(32),
  });
  assert.equal(human.isACategories[0]?.ar, 'كَائِن', 'Human must be كَائِن (organism), NEVER عِلْم (science)');
  assert.ok(!human.isACategories.some((c) => c.ar === 'عِلْم'), 'Human must never be classified as science');

  const language = extractOpenWorldClaimsFromWebDoc({
    ok: true,
    lang: 'en',
    sourceHost: 'en.wikipedia.org',
    sourceUrl: 'https://en.wikipedia.org/wiki/Language',
    apiUrl: 'https://en.wikipedia.org/api/rest_v1/page/summary/Language',
    title: 'Language',
    crossLangTitle: 'لغة',
    description: 'Structured system of communication',
    extract: 'Language is a structured system of communication that consists of grammar and vocabulary.',
    httpStatus: 200,
    fetchedAt: '2026-12-07T00:00:00.000Z',
    sourceSha256: '33'.repeat(32),
  });
  assert.equal(language.isACategories[0]?.ar, 'نِظَام', 'Language must be نِظَام (system)');
  assert.ok(!language.isACategories.some((c) => c.ar === 'لُغَة'), 'Tautology Language IS_A Language must be rejected');

  const man = extractOpenWorldClaimsFromWebDoc({
    ok: true,
    lang: 'en',
    sourceHost: 'en.wikipedia.org',
    sourceUrl: 'https://en.wikipedia.org/wiki/Man',
    apiUrl: 'https://en.wikipedia.org/api/rest_v1/page/summary/Man',
    title: 'Man',
    crossLangTitle: 'رجل',
    description: 'Adult male human',
    extract: 'A man is an adult male human.',
    httpStatus: 200,
    fetchedAt: '2026-12-07T00:00:00.000Z',
    sourceSha256: '44'.repeat(32),
  });
  assert.equal(man.isACategories[0]?.ar, 'إِنْسَان', 'Man must be إِنْسَان (human), NEVER vague مَفْهُوم');
});

test('LEX-02: Authentic Classical Arabic roots (لغة, آلة, وامرأة, ريح, تحليل) & general-reasoning ontology chains', () => {
  assert.equal(deriveTriliteralRootFromArabicSurface('لغة', DEFAULT_LEXICON).root, 'ل-غ-و');
  assert.equal(deriveTriliteralRootFromArabicSurface('اللغة', DEFAULT_LEXICON).root, 'ل-غ-و');
  assert.equal(deriveTriliteralRootFromArabicSurface('آلة', DEFAULT_LEXICON).root, 'أ-و-ل');
  assert.equal(deriveTriliteralRootFromArabicSurface('الآلة', DEFAULT_LEXICON).root, 'أ-و-ل');
  assert.equal(deriveTriliteralRootFromArabicSurface('وامرأة', DEFAULT_LEXICON).root, 'م-ر-أ');
  assert.equal(deriveTriliteralRootFromArabicSurface('ريح', DEFAULT_LEXICON).root, 'ر-ي-ح');
  assert.equal(deriveTriliteralRootFromArabicSurface('تحليل', DEFAULT_LEXICON).root, 'ح-ل-ل');

  const manChain = getSubsumptionChain('رَجُل', DEFAULT_ARABIC_ONTOLOGY);
  assert.deepEqual(manChain, ['رَجُل', 'إِنْسَان', 'كَائِن']);

  const ironChain = getSubsumptionChain('حَدِيد', DEFAULT_ARABIC_ONTOLOGY);
  assert.deepEqual(ironChain, ['حَدِيد', 'مَعْدِن', 'عُنْصُر', 'مَادَّة']);

  const windChain = getSubsumptionChain('رِيح', DEFAULT_ARABIC_ONTOLOGY);
  assert.deepEqual(windChain, ['رِيح', 'ظَاهِرَة', 'طَبِيعَة']);
});

test('LEX-03: Cross-session "How iron relates" bridges Iron to grown session peer (Machine) without creating a "Relate" seed, and renders الْمَرْأَةُ cleanly', async () => {
  let state = await createMizanEngineState();

  const mockGeneralFetcher = async (topic: string) => {
    const low = topic.toLowerCase();
    if (low === 'iron') {
      return {
        ok: true as const,
        lang: 'en' as const,
        sourceHost: 'en.wikipedia.org',
        sourceUrl: 'https://en.wikipedia.org/wiki/Iron',
        apiUrl: 'https://en.wikipedia.org/api/rest_v1/page/summary/Iron',
        title: 'Iron',
        crossLangTitle: 'حديد',
        description: 'Chemical element with symbol Fe and atomic number 26',
        extract: 'Iron is a chemical element; it has symbol Fe and atomic number 26. It is a metal widely used in machines.',
        httpStatus: 200,
        fetchedAt: '2026-12-07T00:00:00.000Z',
        sourceSha256: 'aa'.repeat(32),
      };
    }
    if (low === 'machine') {
      return {
        ok: true as const,
        lang: 'en' as const,
        sourceHost: 'en.wikipedia.org',
        sourceUrl: 'https://en.wikipedia.org/wiki/Machine',
        apiUrl: 'https://en.wikipedia.org/api/rest_v1/page/summary/Machine',
        title: 'Machine',
        crossLangTitle: 'آلة',
        description: 'Physical system using power to apply forces',
        extract: 'A machine is a physical system using power to apply forces and control movement to perform an action.',
        httpStatus: 200,
        fetchedAt: '2026-12-07T00:00:00.000Z',
        sourceSha256: 'bb'.repeat(32),
      };
    }
    if (low.includes('iron') && low.includes('machine')) {
      return {
        ok: true as const,
        lang: 'en' as const,
        sourceHost: 'en.wikipedia.org',
        sourceUrl: 'https://en.wikipedia.org/wiki/Metallurgy',
        apiUrl: 'https://en.wikipedia.org/api/rest_v1/page/summary/Metallurgy',
        title: 'Metallurgy',
        crossLangTitle: 'تعدين',
        description: 'Science of metals and mechanical engineering',
        extract: 'Metallurgy studies the physical behavior of metallic elements like iron used to manufacture machines.',
        httpStatus: 200,
        fetchedAt: '2026-12-07T00:00:00.000Z',
        sourceSha256: 'cc'.repeat(32),
      };
    }
    if (low === 'woman') {
      return {
        ok: true as const,
        lang: 'en' as const,
        sourceHost: 'en.wikipedia.org',
        sourceUrl: 'https://en.wikipedia.org/wiki/Woman',
        apiUrl: 'https://en.wikipedia.org/api/rest_v1/page/summary/Woman',
        title: 'Woman',
        crossLangTitle: 'امرأة',
        description: 'Adult female human',
        extract: 'A woman is an adult female human.',
        httpStatus: 200,
        fetchedAt: '2026-12-07T00:00:00.000Z',
        sourceSha256: 'dd'.repeat(32),
      };
    }
    return {
      ok: false as const,
      error: 'No conceptual article found',
      httpStatus: 404,
    };
  };

  // 1. Grow Iron and Machine
  const rIron = await runMizan('Iron', state, { webSotFetcher: mockGeneralFetcher });
  state = rIron.newState;
  assert.equal(rIron.status, 'VERIFIED');

  const rMachine = await runMizan('Machine', state, { webSotFetcher: mockGeneralFetcher });
  state = rMachine.newState;
  assert.equal(rMachine.status, 'VERIFIED');
  assert.ok(rMachine.structuredArtifact?.activeRoots.includes('أ-و-ل'), 'Machine must carry authentic root أ-و-ل');

  // 2. Ask "How iron relates" -> MUST bridge Iron ↔ Machine (NOT create a "Relate" seed!)
  const rRelate = await runMizan('How iron relates', state, { webSotFetcher: mockGeneralFetcher });
  state = rRelate.newState;
  assert.equal(rRelate.status, 'VERIFIED');
  assert.match(rRelate.structuredArtifact?.titleEn ?? '', /Iron.*Machine/i);
  assert.ok(
    !(rRelate.structuredArtifact?.titleEn ?? '').toLowerCase().includes('relate'),
    '"Relate" must NEVER become a concept node'
  );
  assert.ok(rRelate.structuredArtifact?.activeRoots.includes('ح-د-د'));
  assert.ok(rRelate.structuredArtifact?.activeRoots.includes('أ-و-ل'));

  // 3. Grow Woman -> must render الْمَرْأَةُ (NEVER الْأمرأةُ)
  const rWoman = await runMizan('Woman', state, { webSotFetcher: mockGeneralFetcher });
  assert.equal(rWoman.status, 'VERIFIED');
  assert.ok(
    !(rWoman.structuredArtifact?.titleAr ?? '').includes('الأمرأة') &&
      !(rWoman.structuredArtifact?.titleAr ?? '').includes('الْأمرأة'),
    'Definite form of امرأة must be الْمَرْأَةُ, never الْأمرأةُ'
  );
  assert.match(rWoman.structuredArtifact?.titleAr ?? '', /الْمَرْأَةُ/);
});




