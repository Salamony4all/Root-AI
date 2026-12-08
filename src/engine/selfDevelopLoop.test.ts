import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_ARABIC_ONTOLOGY } from './arabicOntology';
import { createInitialDiscourseState, processDialogueTurn } from './dialogue';
import { VerifiedFact } from './factStore';
import { DEFAULT_HORN_RULES } from './generalReasoner';
import { DEFAULT_LEXICON } from './lexicon';
import { ProofCache } from './proof';
import { DEFAULT_ROOT_GRAPH_CONFIG, RootGraphNeuralTransformer } from './rootGraphTransformer';
import { createInitialSeedKnowledgeStore } from './seedGenerator';
import { parseSelfDevelopRequest, runSelfDevelopmentLoop } from './selfDevelopLoop';

test('SDL-01: parseSelfDevelopRequest recognizes slash and natural-language loop develop commands', () => {
  assert.deepEqual(parseSelfDevelopRequest('/loop develop'), {
    cycles: 3,
    focusTopic: undefined,
  });
  assert.deepEqual(parseSelfDevelopRequest('/develop 4 Arabic morphology'), {
    cycles: 4,
    focusTopic: 'Arabic morphology',
  });
  assert.deepEqual(parseSelfDevelopRequest('loop develop'), {
    cycles: 3,
    focusTopic: undefined,
  });
  assert.equal(parseSelfDevelopRequest('The student wrote the lesson'), null);
});

test('SDL-02: runSelfDevelopmentLoop executes multi-cycle self-training, self-play reinforcement, and inductive rule mining', async () => {
  const model = new RootGraphNeuralTransformer(DEFAULT_ROOT_GRAPH_CONFIG, 1337);
  const seedStore = createInitialSeedKnowledgeStore();
  const makeFact = (
    id: string,
    sentence: string,
    verbRoot: string,
    verbSurface: string,
    subject: string,
    object: string,
    proofHash: string,
    committedAt: number
  ): VerifiedFact => ({
    id,
    polarity: 'POSITIVE',
    verbRoot,
    verbSurface,
    verbPattern: 'فَعَلَ',
    subject,
    subjectRoot: 'ز-ي-د',
    subjectPattern: 'فَعْل',
    subjectGender: 'M',
    subjectDefinite: true,
    subjectCaseType: 'explicit',
    object,
    objectRoot: 'ع-م-ر',
    objectPattern: 'فَعْل',
    objectGender: 'M',
    objectDefinite: true,
    objectCaseType: 'explicit',
    order: 'VSO',
    sentence,
    proofHash,
    committedAt,
  });

  const facts: VerifiedFact[] = [
    makeFact('F-1', 'ضَرَبَ زَيْدٌ عَمْرًا', 'ض-ر-ب', 'ضَرَبَ', 'زَيْدٌ', 'عَمْرًا', 'hash-f1', 1),
    makeFact('F-2', 'آذَى زَيْدٌ عَمْرًا', 'أ-ذ-ى', 'آذَى', 'زَيْدٌ', 'عَمْرًا', 'hash-f2', 2),
    makeFact('F-3', 'ضَرَبَ بَكْرٌ خَالِدًا', 'ض-ر-ب', 'ضَرَبَ', 'بَكْرٌ', 'خَالِدًا', 'hash-f3', 3),
    makeFact('F-4', 'آذَى بَكْرٌ خَالِدًا', 'أ-ذ-ى', 'آذَى', 'بَكْرٌ', 'خَالِدًا', 'hash-f4', 4),
  ];

  const result = await runSelfDevelopmentLoop({
    model,
    corpus: DEFAULT_LEXICON,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    facts,
    rules: [...DEFAULT_HORN_RULES],
    seedStore,
    cycles: 3,
    focusTopic: 'Arabic logic',
  });

  assert.equal(result.trace.cyclesCompleted, 3);
  assert.equal(result.trace.cycleHistory.length, 3);
  assert.ok(
    result.trace.finalLoss < result.trace.initialLoss,
    `Expected loss reduction (${result.trace.initialLoss} -> ${result.trace.finalLoss})`
  );
  assert.ok(result.trace.totalSelfPlayReinforced >= 1, 'Expected verified self-play reinforcement');
  assert.ok(result.trace.totalNewRulesMined >= 1, 'Expected inductive miner to discover rule');
  assert.equal(result.newRules.length, result.trace.totalNewRulesMined);
  assert.equal(result.proofHash.length, 64);
});

test('SDL-03: Dialogue E2E executes loop develop, persists neuralSnapshot, and attaches selfDevelopLoop trace', async () => {
  const cache = new ProofCache();
  const neuralModel = new RootGraphNeuralTransformer(DEFAULT_ROOT_GRAPH_CONFIG, 1337);
  const minedRules: string[] = [];

  const outcome = await processDialogueTurn({
    userInput: 'loop develop',
    state: createInitialDiscourseState(),
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    neuralModel,
    onRuleCompiled: (r) => minedRules.push(r.id),
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
  });

  assert.equal(outcome.assistantMessage.status, 'VERIFIED');
  assert.ok(outcome.nextState.neuralSnapshot, 'Expected neuralSnapshot saved after loop develop');
  assert.ok(outcome.assistantMessage.thinkingTrace?.selfDevelopLoop);
  assert.equal(outcome.assistantMessage.thinkingTrace!.selfDevelopLoop!.cyclesCompleted, 3);
  assert.ok(outcome.assistantMessage.thinkingTrace?.neuralTransformer);
  assert.equal(outcome.assistantMessage.proofHash?.length, 64);
});
