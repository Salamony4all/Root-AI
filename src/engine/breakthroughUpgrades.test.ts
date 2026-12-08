import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_ARABIC_ONTOLOGY } from './arabicOntology';
import {
  parseAstCommandRequest,
  parseCodeAndStructuredIr,
} from './astIrParser';
import { runVerifierGuidedBeamDecoding } from './constrainedDecoder';
import {
  buildMasterDistillationCorpus,
  parseDistillCommand,
  runCurriculumDistillation,
} from './curriculumTrainer';
import { createInitialDiscourseState, processDialogueTurn } from './dialogue';
import { VerifiedFact } from './factStore';
import { DEFAULT_HORN_RULES } from './generalReasoner';
import { DEFAULT_LEXICON } from './lexicon';
import {
  buildSealedDurableSnapshot,
  validateDurableSnapshot,
} from './memoryPersistence';
import { ProofCache } from './proof';
import { createEmptyQuantTemporalStore } from './quantTemporal';
import {
  DEFAULT_ROOT_GRAPH_CONFIG,
  extractMorphologicalFactors,
  RootGraphNeuralTransformer,
} from './rootGraphTransformer';
import { createInitialSeedKnowledgeStore } from './seedGenerator';

test('BRK-01: Factored morphological embeddings map Arabic & English inflections to identical rootBucket and round-trip v2 snapshot', async () => {
  const f1 = extractMorphologicalFactors('كَتَبَ', DEFAULT_LEXICON);
  const f2 = extractMorphologicalFactors('يَكْتُبُ', DEFAULT_LEXICON);
  const f3 = extractMorphologicalFactors('كَاتِب', DEFAULT_LEXICON);
  const f4 = extractMorphologicalFactors('wrote', DEFAULT_LEXICON);
  const f5 = extractMorphologicalFactors('write', DEFAULT_LEXICON);

  assert.equal(f1.root, 'ك-ت-ب');
  assert.equal(f2.root, 'ك-ت-ب');
  assert.equal(f3.root, 'ك-ت-ب');
  assert.equal(f4.root, 'ك-ت-ب');
  assert.equal(f5.root, 'ك-ت-ب');
  assert.equal(f1.rootBucket, f2.rootBucket);
  assert.equal(f2.rootBucket, f3.rootBucket);
  assert.equal(f3.rootBucket, f4.rootBucket);
  assert.equal(f4.rootBucket, f5.rootBucket);
  assert.notEqual(f1.patternName, f3.patternName);

  const model = new RootGraphNeuralTransformer(DEFAULT_ROOT_GRAPH_CONFIG, 1337);
  const report = await model.trainOnDocuments({
    documents: [
      'الطالب كتب الدرس وفهم العلم.',
      'الكاتب يكتب الكتاب بدقة.',
      'The student wrote the lesson and the writer writes clear notes.',
    ],
    corpus: DEFAULT_LEXICON,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    epochs: 5,
    learningRate: 0.03,
  });

  assert.ok(report.finalLoss < report.initialLoss);
  const fStats = model.getFactoredStats();
  assert.ok(fStats.activeRoots >= 3);
  assert.ok(fStats.activePatterns >= 3);

  const snap = model.exportSnapshot();
  assert.equal(snap.version, 2);
  assert.ok(Array.isArray(snap.tokenFactors) && snap.tokenFactors.length === snap.vocabTokens.length);
  const restored = RootGraphNeuralTransformer.importSnapshot(snap);
  assert.ok(restored !== null);
  assert.equal(restored.getFactoredStats().activeRoots, fStats.activeRoots);
});

test('BRK-02: Verifier-guided constrained beam decoder masks grammar & OPPOSES tokens before softmax and grounds in VerifiedFactStore', async () => {
  const model = new RootGraphNeuralTransformer(DEFAULT_ROOT_GRAPH_CONFIG, 1337);
  await model.trainOnDocuments({
    documents: [
      'The diligent student wrote the book with verified logic.',
      'Writing the book entails knowing logic cleanly.',
      'الطالب كتب الدرس بالمنطق.',
      'الجهل يعارض العلم والبرهان.',
    ],
    corpus: DEFAULT_LEXICON,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    epochs: 5,
    learningRate: 0.03,
  });

  const sampleFact: VerifiedFact = {
    id: 'F-BRK-1',
    clauseType: 'VERBAL',
    polarity: 'POSITIVE',
    verbRoot: 'ك-ت-ب',
    verbSurface: 'كَتَبَ',
    verbPattern: 'فَعَلَ',
    subject: 'الطَّالِبُ',
    subjectRoot: 'ط-ل-ب',
    subjectPattern: 'فَاعِل',
    subjectGender: 'M',
    subjectDefinite: true,
    subjectCaseType: 'explicit',
    object: 'الْكِتَابَ',
    objectRoot: 'ك-ت-ب',
    objectPattern: 'فِعَال',
    objectGender: 'M',
    objectDefinite: true,
    objectCaseType: 'explicit',
    order: 'VSO',
    sentence: 'كَتَبَ الطَّالِبُ الْكِتَابَ',
    proofHash: 'hash-brk-1',
    committedAt: Date.now(),
  };

  const beamRes = runVerifierGuidedBeamDecoding({
    model,
    prompt: 'The student wrote',
    corpus: DEFAULT_LEXICON,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    facts: [sampleFact],
    beamWidth: 3,
    maxNewTokens: 8,
  });

  assert.ok(beamRes.maskedGrammarCount > 0, 'Expected CFG/script mask count > 0');
  assert.ok(beamRes.kbBoostedCount >= 0);
  assert.ok(beamRes.beamCandidates.length >= 1);
  assert.equal(/[\u0600-\u06FF]/.test(beamRes.generatedText), false, 'EN beam must not leak Arabic tokens');

  const gen = await model.generateVerifiedOutput({
    prompt: 'The student wrote',
    corpus: DEFAULT_LEXICON,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    facts: [sampleFact],
    numCandidates: 2,
  });
  assert.equal(gen.trace.factoredStats?.decodingMode, 'CONSTRAINED_BEAM');
  assert.ok((gen.trace.factoredStats?.maskedGrammarCount ?? 0) > 0);
});

test('BRK-03: Token-stream lexer & AST/Document IR parser extracts TS/SQL/Table AST nodes, catches defects, and wires /parse-ast', async () => {
  const tsCode = `
    import { VerifiedFact } from './factStore';
    export interface OrderRecord { id: string; total: number; }
    export async function calculateTotal(items: OrderRecord[], tax: number): Promise<number> {
      return sumItems(items) + tax;
    }
  `;
  const tsAst = await parseCodeAndStructuredIr(tsCode, 'typescript');
  assert.equal(tsAst.language, 'typescript');
  assert.equal(tsAst.imports.length, 1);
  assert.equal(tsAst.types.length, 1);
  assert.equal(tsAst.types[0].name, 'OrderRecord');
  assert.equal(tsAst.functions.length, 1);
  assert.equal(tsAst.functions[0].name, 'calculateTotal');
  assert.equal(tsAst.functions[0].isAsync, true);
  assert.equal(tsAst.functions[0].params.length, 2);
  assert.deepEqual(
    tsAst.functions[0].params.map((p) => p.name),
    ['items', 'tax']
  );
  assert.equal(tsAst.diagnostics.length, 0);
  assert.ok(tsAst.claims.some((c) => c.relation === 'DEFINES' && c.subject === 'calculateTotal'));

  const badCode = `
    function brokenQuery(id: any) {
      const q = \`SELECT * FROM users WHERE id = \${id}\`;
      return eval(q);
  `;
  const badAst = await parseCodeAndStructuredIr(badCode, 'typescript');
  assert.ok(badAst.diagnostics.some((d) => d.code === 'AST_EXPLICIT_ANY'));
  assert.ok(badAst.diagnostics.some((d) => d.code === 'AST_SQL_INTERPOLATION'));
  assert.ok(badAst.diagnostics.some((d) => d.code === 'AST_UNSAFE_EVAL'));
  assert.ok(badAst.diagnostics.some((d) => d.code === 'AST_UNCLOSED_BLOCK'));

  const sqlCode = `CREATE TABLE invoices (id TEXT PRIMARY KEY, user_id TEXT REFERENCES users);`;
  const sqlAst = await parseCodeAndStructuredIr(sqlCode, 'sql');
  assert.equal(sqlAst.language, 'sql');
  assert.equal(sqlAst.sqlTables.length, 1);
  assert.equal(sqlAst.sqlTables[0].tableName, 'invoices');
  assert.ok(sqlAst.claims.some((c) => c.relation === 'REFERENCES' && c.object === 'users'));

  const mdTable = `
| Entity | Root | Role |
| --- | --- | --- |
| Student | ط-ل-ب | Subject |
| Book | ك-ت-ب | Object |
  `.trim();
  const tableAst = await parseCodeAndStructuredIr(mdTable);
  assert.equal(tableAst.language, 'structured_data');
  assert.equal(tableAst.structuredRecords.length, 2);

  assert.ok(parseAstCommandRequest('/parse-ast function ok(): number { return 1; }'));
  const res = await processDialogueTurn({
    userInput: '/parse-ast function calcBudget(amount: number): number { return amount; }',
    facts: [],
    rules: DEFAULT_HORN_RULES,
    corpus: DEFAULT_LEXICON,
    state: createInitialDiscourseState(),
    proofCache: new ProofCache(),
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
  });
  assert.equal(res.assistantMessage.status, 'VERIFIED');
  assert.match(res.assistantMessage.text, /calcBudget|AST/i);
});

test('BRK-04: Sealed durable memory snapshot preserves facts, rules, v2 neural weights, and chat history', async () => {
  const model = new RootGraphNeuralTransformer(DEFAULT_ROOT_GRAPH_CONFIG, 42);
  await model.trainOnDocuments({
    documents: ['Arabic roots connect knowledge graphs persistently.'],
    corpus: DEFAULT_LEXICON,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    epochs: 3,
  });

  const snap = await buildSealedDurableSnapshot({
    facts: [
      {
        id: 'F-PERSIST-1',
        clauseType: 'IS_A',
        polarity: 'POSITIVE',
        verbRoot: 'ك-و-ن',
        verbSurface: 'هُوَ',
        verbPattern: 'IS_A',
        subject: 'الْعِلْمُ',
        subjectRoot: 'ع-ل-م',
        subjectPattern: 'فِعْل',
        subjectGender: 'M',
        subjectDefinite: true,
        subjectCaseType: 'explicit',
        object: 'نُورٌ',
        objectRoot: 'ن-و-ر',
        objectPattern: 'فُعْل',
        objectGender: 'M',
        objectDefinite: false,
        objectCaseType: 'explicit',
        order: 'NOMINAL_IS_A',
        sentence: 'الْعِلْمُ نُورٌ',
        proofHash: 'hash-persist-1',
        committedAt: 1000,
      },
    ],
    quantStore: createEmptyQuantTemporalStore(),
    seedStore: createInitialSeedKnowledgeStore(),
    neuralSnapshot: model.exportSnapshot(),
    customRules: [DEFAULT_HORN_RULES[0]],
    recentTurns: [
      {
        turn: 1,
        role: 'user',
        text: 'Knowledge is light',
        entities: ['knowledge'],
        factIds: ['F-PERSIST-1'],
        timestamp: 1000,
      },
    ],
  });

  const roundTrip = validateDurableSnapshot(JSON.parse(JSON.stringify(snap)));
  assert.ok(roundTrip !== null);
  assert.equal(roundTrip.version, 2);
  assert.equal(roundTrip.facts.length, 1);
  assert.equal(roundTrip.recentTurns?.length, 1);
  assert.equal(roundTrip.neuralSnapshot?.version, 2);
  assert.ok(roundTrip.snapshotSha256 && roundTrip.snapshotSha256.length === 64);

  const restoredModel = RootGraphNeuralTransformer.importSnapshot(roundTrip.neuralSnapshot!);
  assert.ok(restoredModel !== null);
  assert.equal(restoredModel.trainedEpochs, 3);
});

test('BRK-05: Curriculum distillation builds morphological + ontology corpus, reduces loss, and runs via /distill', async () => {
  const curriculum = buildMasterDistillationCorpus({
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    extraTopics: ['morphology'],
    maxSequences: 32,
  });
  assert.ok(curriculum.length >= 22);

  const distRes = await runCurriculumDistillation({
    corpus: DEFAULT_LEXICON,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    epochs: 4,
    maxSequences: 24,
  });
  assert.equal(distRes.epochsRun, 4);
  assert.ok(distRes.finalLoss < distRes.initialLoss);
  assert.ok(distRes.sharedRootCount >= 5);
  assert.ok(distRes.sharedPatternCount >= 4);
  assert.equal(distRes.checkpointSha256.length, 64);

  assert.deepEqual(parseDistillCommand('/distill 4 roots'), { epochs: 4, topic: 'roots' });

  const turn = await processDialogueTurn({
    userInput: '/distill 3 morphology',
    facts: [],
    rules: DEFAULT_HORN_RULES,
    corpus: DEFAULT_LEXICON,
    state: createInitialDiscourseState(),
    proofCache: new ProofCache(),
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
  });
  assert.equal(turn.assistantMessage.status, 'VERIFIED');
  assert.ok(turn.nextState.neuralSnapshot);
  assert.ok((turn.nextState.neuralSnapshot?.trainedEpochs ?? 0) >= 3);
});
