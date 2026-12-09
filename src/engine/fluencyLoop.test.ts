import test from 'node:test';
import assert from 'node:assert/strict';
import {
  critiqueResponseDraft,
  parseCapabilityOrMetaQuery,
  parseFluencyCommand,
  runFluencyRefinementLoop,
  runSealedFluencyLoop,
} from './fluencyLoop';
import {
  createInitialDiscourseState,
  processDialogueTurn,
  runConversationalFluencyBenchmark,
} from './dialogue';
import {
  deriveTriliteralRootFromArabicSurface,
  parseOpenSeedQuery,
} from './seedGenerator';
import { runDictionaryLookup } from './dictionary';
import { DEFAULT_LEXICON } from './lexicon';
import { DEFAULT_ARABIC_ONTOLOGY } from './arabicOntology';
import { DEFAULT_HORN_RULES } from './generalReasoner';
import { ProofCache } from './proof';

test('FLU-01: Fluency loop critiques raw concept telemetry and converges to fluent natural prose', async () => {
  const rawTelemetry = [
    'Wind → الرِّيحُ (ر-ي-ح)',
    'Verified Arabic Core IR: الريحُ ظَاهِرَةٌ · [F1]',
    'Web Seed Grown: "Wind" → ريح (ر-ي-ح) from en.wikipedia.org',
  ].join('\n');

  const res = await runSealedFluencyLoop({
    language: 'EN',
    intent: 'CONCEPT_EXPLAIN',
    userPrompt: 'What is wind?',
    rawDraft: rawTelemetry,
    primaryConcept: {
      term: 'Wind',
      arabicSurface: 'رِيح',
      root: 'ر-ي-ح',
      categories: [{ en: 'phenomenon', ar: 'ظَاهِرَة', root: 'ظ-ه-ر' }],
      extract:
        'Wind is the natural movement of air or other gases relative to a planet\'s surface.',
      sourceHost: 'en.wikipedia.org',
      verifiedClause: 'الريحُ ظَاهِرَةٌ',
      factId: 'F1',
    },
    ontology: DEFAULT_ARABIC_ONTOLOGY,
  });

  // Initial draft must be flagged for telemetry leakage
  assert.ok(
    res.initialCritique.violations.some((v) => v.ruleId === 'R-FLU-01'),
    'Expected R-FLU-01 telemetry violation on raw draft'
  );
  assert.ok(res.trace.initialScore < 75, `Expected low initial score, got ${res.trace.initialScore}`);

  // Must strictly improve across passes and converge
  assert.ok(res.trace.totalPasses >= 1, 'Expected at least 1 refinement pass');
  assert.ok(
    res.trace.finalScore > res.trace.initialScore,
    `Expected score gain: ${res.trace.initialScore} -> ${res.trace.finalScore}`
  );
  assert.ok(res.trace.finalScore >= 92, `Expected >= 92/100 final score, got ${res.trace.finalScore}`);
  assert.equal(res.trace.converged, true);
  assert.ok(res.trace.loopHash && res.trace.loopHash.length === 64, 'Expected SHA-256 loop seal');

  // Output must be clean prose with zero telemetry leakage and authentic Arabic root woven in
  assert.doesNotMatch(res.finalText, /Web Seed Grown|Verified Arabic Core IR|\[F1\]/);
  assert.match(res.finalText, /Wind is the natural movement of air/i);
  assert.match(res.finalText, /ر-ي-ح/);
});

test('FLU-02: Relational bridge fluency loop converts raw bridge telemetry into cohesive answer-first prose', async () => {
  const rawBridge = [
    'Man ↔ Woman · الرَّجُلُ ↔ الْمَرْأَةُ',
    'Grown new seed "Man" (رجل · ر-ج-ل) from en.wikipedia.org',
    'Grown new seed "Love" (حب · ح-ب-ب) from en.wikipedia.org',
    'Grown new seed "Woman" (مَرْأَة · م-ر-أ) from en.wikipedia.org',
  ].join('\n');

  const res = await runSealedFluencyLoop({
    language: 'EN',
    intent: 'RELATIONAL_BRIDGE',
    userPrompt: 'How man loves woman',
    rawDraft: rawBridge,
    primaryConcept: {
      term: 'Man',
      arabicSurface: 'رَجُل',
      root: 'ر-ج-ل',
      categories: [{ en: 'human', ar: 'إِنْسَان', root: 'أ-ن-س' }],
    },
    secondaryConcept: {
      term: 'Woman',
      arabicSurface: 'مَرْأَة',
      root: 'م-ر-أ',
      categories: [{ en: 'human', ar: 'إِنْسَان', root: 'أ-ن-س' }],
    },
    bridgeConcept: {
      titleEn: 'Love',
      arabicSurface: 'حُبّ',
      root: 'ح-ب-ب',
      extract:
        'Love encompasses a range of strong and positive emotional and mental states, from the most sublime virtue to the deepest interpersonal affection.',
      sourceHost: 'en.wikipedia.org',
    },
    sharedTerms: ['adult', 'human', 'affection'],
    ontology: DEFAULT_ARABIC_ONTOLOGY,
  });

  assert.equal(res.trace.queryIntent, 'HOW_RELATES');
  assert.ok(res.trace.finalScore >= 92, `Expected >= 92/100, got ${res.trace.finalScore}`);
  assert.doesNotMatch(res.finalText, /Grown new seed|↔/);
  assert.match(res.finalText, /^Man and woman connect through love/i);
  assert.match(res.finalText, /human hierarchy/i);
  assert.match(res.finalText, /ر-ج-ل/);
  assert.match(res.finalText, /ح-ب-ب/);
  assert.match(res.finalText, /م-ر-أ/);
});

test('FLU-03: Direct text critique loop fixes a/an mismatch, repeated subjects via anaphora, connectives, and punctuation', () => {
  const messy = 'a apple is a fruit. a apple is sweet. a apple has seeds';
  const res = runFluencyRefinementLoop({
    language: 'EN',
    intent: 'GENERAL_RESPONSE',
    userPrompt: `/fluency ${messy}`,
    rawDraft: messy,
  });

  assert.ok(res.initialCritique.violations.some((v) => v.ruleId === 'R-FLU-02'));
  assert.ok(res.initialCritique.violations.some((v) => v.ruleId === 'R-FLU-03'));
  assert.ok(res.initialCritique.violations.some((v) => v.ruleId === 'R-FLU-04'));
  assert.ok(res.trace.finalScore > res.trace.initialScore);
  assert.ok(res.trace.finalScore >= 92, `Expected >= 92/100, got ${res.trace.finalScore}`);
  assert.match(res.finalText, /^An apple is a fruit\./);
  assert.match(res.finalText, /\b(?:Specifically|Moreover)\b/);
  assert.match(res.finalText, /\bIt\b/);
  assert.ok(res.finalText.endsWith('.'));
});

test('FLU-04: Arabic fluency loop synthesizes gender-concordant Classical Arabic prose with connectives', () => {
  const res = runFluencyRefinementLoop({
    language: 'AR',
    intent: 'CONCEPT_EXPLAIN',
    userPrompt: 'ما هي الريح؟',
    rawDraft: 'الريح → ظاهرة · [F1]\nWeb Seed Grown: ريح (ر-ي-ح)',
    primaryConcept: {
      term: 'الريح',
      arabicSurface: 'رِيح',
      root: 'ر-ي-ح',
      categories: [{ en: 'phenomenon', ar: 'ظَاهِرَة', root: 'ظ-ه-ر' }],
      verifiedClause: 'الريحُ ظَاهِرَةٌ',
    },
    ontology: DEFAULT_ARABIC_ONTOLOGY,
  });

  assert.ok(res.trace.finalScore >= 92, `Expected Arabic finalScore >= 92, got ${res.trace.finalScore}`);
  assert.match(res.finalText, /وتحديدًا/);
  assert.match(res.finalText, /تندرج/);
  assert.match(res.finalText, /ر-ي-ح/);
  assert.doesNotMatch(res.finalText, /Web Seed Grown/);
});

test('FLU-05: Dialogue E2E /fluency command and self-refinement ("refine") against own previous response', async () => {
  assert.deepEqual(parseFluencyCommand('/fluency a element is pure'), {
    kind: 'DIRECT_TEXT',
    text: 'a element is pure',
  });
  assert.deepEqual(parseFluencyCommand('refine'), { kind: 'REFINE_LAST' });
  assert.deepEqual(parseFluencyCommand('حسن الصياغة'), { kind: 'REFINE_LAST' });

  const cache = new ProofCache();
  let state = createInitialDiscourseState();

  // Turn 1: Direct /fluency command
  const t1 = await processDialogueTurn({
    userInput: '/fluency a iron is a metal. a iron conducts heat',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
  });
  state = t1.nextState;

  assert.equal(t1.assistantMessage.status, 'VERIFIED');
  assert.ok(t1.assistantMessage.thinkingTrace?.fluencyLoop);
  assert.ok(
    t1.assistantMessage.thinkingTrace!.fluencyLoop!.finalScore >
      t1.assistantMessage.thinkingTrace!.fluencyLoop!.initialScore
  );
  assert.match(t1.assistantMessage.text, /^An iron is a metal\./);
  assert.ok(state.lastFluencyContext, 'Expected lastFluencyContext stored for self-refinement');

  // Turn 2: Self-refinement ("refine") against Mīzān's own previous response
  const t2 = await processDialogueTurn({
    userInput: 'refine',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
  });

  assert.equal(t2.assistantMessage.status, 'VERIFIED');
  assert.ok(t2.assistantMessage.thinkingTrace?.fluencyLoop);
  assert.ok(t2.assistantMessage.thinkingTrace!.fluencyLoop!.finalScore >= 92);

  // Verify critiqueResponseDraft directly recognizes already-fluent text without regressions
  const cleanCheck = critiqueResponseDraft(
    'Iron is a metallic chemical element with atomic number 26. More broadly, it belongs to the metal and matter hierarchy, rooted in the Classical Arabic (ح-د-د).',
    {
      language: 'EN',
      intent: 'CONCEPT_EXPLAIN',
      userPrompt: 'What is iron?',
      rawDraft: '',
      primaryConcept: {
        term: 'Iron',
        arabicSurface: 'حَدِيد',
        root: 'ح-د-د',
        properties: ['atomic number: 26'],
      },
    }
  );
  assert.equal(cleanCheck.passed, true);
  assert.equal(cleanCheck.score, 100);
});

test('FLU-06: Weak-letter Arabic root morphology & bilingual dictionary accuracy (إجرائية → ج-ر-ي, process → ع-م-ل, information → ع-ل-م)', () => {
  assert.equal(deriveTriliteralRootFromArabicSurface('إجرائية', DEFAULT_LEXICON).root, 'ج-ر-ي');
  assert.equal(deriveTriliteralRootFromArabicSurface('إجراء', DEFAULT_LEXICON).root, 'ج-ر-ي');
  assert.equal(deriveTriliteralRootFromArabicSurface('معالجة', DEFAULT_LEXICON).root, 'ع-ل-ج');
  assert.equal(deriveTriliteralRootFromArabicSurface('معلومات', DEFAULT_LEXICON).root, 'ع-ل-م');
  assert.equal(deriveTriliteralRootFromArabicSurface('بيانات', DEFAULT_LEXICON).root, 'ب-ي-ن');

  const procHit = runDictionaryLookup('process', DEFAULT_LEXICON);
  assert.equal(procHit.found, true);
  assert.equal(procHit.root, 'ع-م-ل', 'Expected process -> ع-م-ل');
  const infoHit = runDictionaryLookup('information', DEFAULT_LEXICON);
  assert.equal(infoHit.found, true);
  assert.equal(infoHit.root, 'ع-ل-م', 'Expected information -> ع-ل-م');
});

test('FLU-07: Pragmatic capability & honest boundary speech acts (EN & AR) pass R-FLU-09 and R-FLU-10', async () => {
  const capPlan = parseCapabilityOrMetaQuery('Can you process information?');
  assert.ok(capPlan && capPlan.category === 'PROCESS_INFO' && capPlan.isSupported === true);

  const boundaryPlan = parseCapabilityOrMetaQuery('Can you send an email to my boss?');
  assert.ok(boundaryPlan && boundaryPlan.category === 'BOUNDARY_EXTERNAL_ACTION' && boundaryPlan.isSupported === false);

  const cache = new ProofCache();
  let state = createInitialDiscourseState();

  const t1 = await processDialogueTurn({
    userInput: 'Can you process information?',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
  });
  state = t1.nextState;
  assert.match(t1.assistantMessage.text, /^Yes, I can process information/i);
  assert.doesNotMatch(t1.assistantMessage.text, /ج-ر-ئ|across your active knowledge graph/i);
  assert.ok((t1.assistantMessage.thinkingTrace?.fluencyLoop?.finalScore ?? 0) >= 95);

  const t2 = await processDialogueTurn({
    userInput: 'Can you send an email to my boss?',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
  });
  state = t2.nextState;
  assert.match(t2.assistantMessage.text, /^I can't execute external actions/i);
  assert.match(t2.assistantMessage.text, /draft/i);
  assert.ok((t2.assistantMessage.thinkingTrace?.fluencyLoop?.finalScore ?? 0) >= 95);

  const t3 = await processDialogueTurn({
    userInput: 'هل تستطيع معالجة المعلومات؟',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
  });
  assert.match(t3.assistantMessage.text, /^نعم، أستطيع معالجة المعلومات/);
  assert.ok((t3.assistantMessage.thinkingTrace?.fluencyLoop?.finalScore ?? 0) >= 95);
});

test('FLU-08: Deterministic 10-Prompt Conversational Fluency Benchmark Suite passes 10/10 with SHA-256 seal', async () => {
  const report = await runConversationalFluencyBenchmark();
  assert.equal(report.totalCases, 10);
  assert.equal(
    report.passedCases,
    10,
    `Expected 10/10 benchmark pass, failed: ${report.items
      .filter((i) => !i.passed)
      .map((i) => `${i.id}: ${i.failureReason} (${i.responsePreview})`)
      .join('; ')}`
  );
  assert.ok(
    report.conversationalFluencyIndex >= 95,
    `Expected Conversational Fluency Index >= 95, got ${report.conversationalFluencyIndex}`
  );
  assert.equal(report.zeroHallucinations, true);
  assert.equal(report.bundleSha256.length, 64);
});

test('FLU-09: Universal Agentic Adapter synthesizes Tools, Skills, Connectors, Workflows, and Topic Code deterministically', async () => {
  const cache = new ProofCache();
  let state = createInitialDiscourseState();

  // 1. Tool / Function Schema synthesis ("Build a tool for invoice payment verification")
  const toolTurn = await processDialogueTurn({
    userInput: 'Build a tool for invoice payment verification',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
  });
  state = toolTurn.nextState;
  assert.equal(toolTurn.assistantMessage.status, 'VERIFIED');
  assert.ok(toolTurn.assistantMessage.codePreview?.includes('TOOL_SCHEMA_'));
  assert.ok(toolTurn.assistantMessage.structuredArtifact?.contentText.includes('"type": "function"'));
  assert.ok((toolTurn.assistantMessage.thinkingTrace?.fluencyLoop?.finalScore ?? 0) >= 92);

  // 2. Reusable Agent Skill specification ("/skill contract contradiction audit")
  const skillTurn = await processDialogueTurn({
    userInput: '/skill contract contradiction audit',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
  });
  state = skillTurn.nextState;
  assert.equal(skillTurn.assistantMessage.status, 'VERIFIED');
  assert.ok(skillTurn.assistantMessage.structuredArtifact?.contentText.includes('zero_llm: true'));

  // 3. External Connector adapter ("/connector postgres invoice ledger")
  const connTurn = await processDialogueTurn({
    userInput: '/connector postgres invoice ledger',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
  });
  state = connTurn.nextState;
  assert.equal(connTurn.assistantMessage.status, 'VERIFIED');
  assert.ok(connTurn.assistantMessage.codePreview?.includes("protocol: 'SQL_DB'"));

  // 4. Multi-step Agentic Workflow ("/agent audit contract budget")
  const agentTurn = await processDialogueTurn({
    userInput: '/agent audit contract budget',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
  });
  state = agentTurn.nextState;
  assert.equal(agentTurn.assistantMessage.status, 'VERIFIED');
  assert.ok(agentTurn.assistantMessage.structuredArtifact?.contentText.includes('Stage 1 [VERIFIED]'));
  assert.ok(agentTurn.assistantMessage.structuredArtifact?.contentText.includes('Stage 4 [VERIFIED]'));
  assert.equal(agentTurn.assistantMessage.proofHash?.length, 64);

  // 5. Topic-parameterized Python code synthesis ("/compile python invoice budget validator")
  const codeTurn = await processDialogueTurn({
    userInput: '/compile python invoice budget validator',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
  });
  assert.equal(codeTurn.assistantMessage.status, 'VERIFIED');
  assert.equal(codeTurn.assistantMessage.codeTarget, 'python');
  assert.ok(codeTurn.assistantMessage.codePreview?.includes('def verify_and_execute_'));
});

test('FLU-10: Live Tool Sandbox Execution (/run) enforces parameter and KB quantitative guards + /memory audits persistent graph scale', async () => {
  const cache = new ProofCache();
  let state = createInitialDiscourseState();

  // 1. Synthesize the invoice payment verifier tool
  const synthTurn = await processDialogueTurn({
    userInput: '/tool invoice payment verifier',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
  });
  state = synthTurn.nextState;
  assert.equal(synthTurn.assistantMessage.status, 'VERIFIED');
  assert.ok(state.lastToolContract, 'Expected lastToolContract to be stored in DiscourseState');
  assert.equal(state.lastToolContract?.toolName, 'mizan_invoice_payment_verifier');

  // 2. Execute live tool with valid payload -> VERIFIED
  const validRun = await processDialogueTurn({
    userInput: '/run entity_id=INV-101 amount=4500 currency=USD',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
  });
  state = validRun.nextState;
  assert.equal(validRun.assistantMessage.status, 'VERIFIED');
  assert.match(validRun.assistantMessage.text, /mizan_invoice_payment_verifier/);
  assert.equal(validRun.assistantMessage.proofHash?.length, 64);

  // 3. Execute live tool with missing required parameter (entity_id omitted) -> HALTED
  const missingParamRun = await processDialogueTurn({
    userInput: '/run amount=4500 currency=USD',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
  });
  state = missingParamRun.nextState;
  assert.equal(missingParamRun.assistantMessage.status, 'HALTED');
  assert.match(missingParamRun.assistantMessage.text, /HALT_MISSING_PARAM.*entity_id/);

  // 4. Commit a quantitative budget constraint (budget = 5000) and run with amount=12000 -> HALT_QUANT_CONTRADICTION
  const budgetCommit = await processDialogueTurn({
    userInput: 'The budget is 5000 USD',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
  });
  state = budgetCommit.nextState;
  const activeQuantStore = budgetCommit.nextQuantStore;
  assert.ok(activeQuantStore && activeQuantStore.quantFacts.length > 0);

  const quantConflictRun = await processDialogueTurn({
    userInput: '/run entity_id=INV-102 amount=12000 currency=USD',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    quantStore: activeQuantStore,
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
  });
  state = quantConflictRun.nextState;
  assert.equal(quantConflictRun.assistantMessage.status, 'HALTED');
  assert.match(quantConflictRun.assistantMessage.text, /HALT_QUANT_CONTRADICTION/);

  // 5. Inspect persistent knowledge graph scale via /memory
  const memTurn = await processDialogueTurn({
    userInput: '/memory',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    quantStore: activeQuantStore,
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
  });
  assert.equal(memTurn.assistantMessage.status, 'VERIFIED');
  assert.match(memTurn.assistantMessage.text, /Classical Arabic roots/i);
  assert.match(memTurn.assistantMessage.text, /1 registered agentic tool contract/i);
});

test('FLU-11: Self-grounding & capability queries ("what is your abilities?", "is it self grounded?") introspect live runtime state without leaking to Wikipedia', async () => {
  // 1. parseOpenSeedQuery must reject second-person and self-grounding queries
  assert.equal(parseOpenSeedQuery('what is your abilities?'), null);
  assert.equal(parseOpenSeedQuery('what are your capabilities?'), null);
  assert.equal(parseOpenSeedQuery('is it self grounded?'), null);
  assert.equal(parseOpenSeedQuery('ما هي قدراتك؟'), null);

  // 2. parseCapabilityOrMetaQuery must classify them accurately
  const abPlan = parseCapabilityOrMetaQuery('what is your abilities?');
  assert.ok(abPlan && abPlan.category === 'OVERVIEW' && abPlan.isSupported === true);
  const sgPlan = parseCapabilityOrMetaQuery('is it self grounded?');
  assert.ok(sgPlan && sgPlan.category === 'SELF_GROUNDING' && sgPlan.isSupported === true);

  const cache = new ProofCache();
  let state = createInitialDiscourseState();

  // 3. Turn 1: "what is your abilities?" -> live self-grounded runtime introspection
  const t1 = await processDialogueTurn({
    userInput: 'what is your abilities?',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
  });
  state = t1.nextState;
  assert.equal(t1.assistantMessage.status, 'VERIFIED');
  assert.match(t1.assistantMessage.text, /self-grounded Classical Arabic algebraic reasoning engine/i);
  assert.match(t1.assistantMessage.text, /25 Craft tools/i);
  assert.doesNotMatch(t1.assistantMessage.text, /Multiplicity/i);
  assert.doesNotMatch(t1.assistantMessage.arabicText ?? '', /[a-zA-Z]/);
  assert.ok((t1.assistantMessage.thinkingTrace?.fluencyLoop?.finalScore ?? 0) >= 95);

  // 4. Turn 2: "is it self grounded?" -> explicit self-grounding verification with live workspace counts
  const t2 = await processDialogueTurn({
    userInput: 'is it self grounded?',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
  });
  assert.equal(t2.assistantMessage.status, 'VERIFIED');
  assert.match(t2.assistantMessage.text, /^Yes, I am self-grounded directly in my live Classical Arabic/i);
  assert.match(t2.assistantMessage.text, /25 deterministic Craft Eyes, Hands, and Legs tools/i);
  assert.doesNotMatch(t2.assistantMessage.arabicText ?? '', /[a-zA-Z]/);
  assert.ok((t2.assistantMessage.thinkingTrace?.fluencyLoop?.finalScore ?? 0) >= 95);
});




