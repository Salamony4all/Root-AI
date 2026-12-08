import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_ARABIC_ONTOLOGY } from './arabicOntology';
import { createInitialDiscourseState, processDialogueTurn } from './dialogue';
import { DEFAULT_HORN_RULES } from './generalReasoner';
import { DEFAULT_LEXICON } from './lexicon';
import { ProofCache } from './proof';
import {
  DEFAULT_ROOT_GRAPH_CONFIG,
  parseNeuralTransformerRequest,
  RootGraphNeuralTransformer,
} from './rootGraphTransformer';

test('RGNT-01: RootGraphNeuralTransformer initializes real Float32Array weights deterministically on CPU', () => {
  const m1 = new RootGraphNeuralTransformer(DEFAULT_ROOT_GRAPH_CONFIG, 1337);
  const m2 = new RootGraphNeuralTransformer(DEFAULT_ROOT_GRAPH_CONFIG, 1337);

  assert.ok(m1.totalParams > 35000, `Expected >35K weights, got ${m1.totalParams}`);
  assert.equal(m1.weights.length, m1.totalParams);
  for (let i = 0; i < 64; i++) {
    assert.equal(m1.weights[i], m2.weights[i]);
  }
});

test('RGNT-02: Analytical backpropagation + Adam strictly reduces cross-entropy loss across epochs', async () => {
  const model = new RootGraphNeuralTransformer(DEFAULT_ROOT_GRAPH_CONFIG, 1337);
  const report = await model.trainOnDocuments({
    documents: [
      'Arabic roots verify logic and seal deterministic proofs.',
      'Classical roots guide attention and halt contradictions.',
      'الطالب كتب الدرس وفهم العلم.',
    ],
    corpus: DEFAULT_LEXICON,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    epochs: 8,
    learningRate: 0.03,
  });

  assert.equal(report.epochsRun, 8);
  assert.equal(report.sequencesTrained, 3);
  assert.ok(
    report.finalLoss < report.initialLoss,
    `Expected finalLoss (${report.finalLoss}) < initialLoss (${report.initialLoss})`
  );
  assert.ok(report.activeVocabSize > 12);
  assert.ok(report.extractedRoots.length > 0);
  assert.equal(report.modelSha256.length, 64);
});

test('RGNT-03: Rule-Based Root-Graph Structural Bias boosts related roots and suppresses OPPOSES roots in attention', () => {
  const model = new RootGraphNeuralTransformer(DEFAULT_ROOT_GRAPH_CONFIG, 1337);
  const idWriteAr = model.ensureToken('كَتَبَ', DEFAULT_LEXICON);
  const idWriteEn = model.ensureToken('write', DEFAULT_LEXICON);
  const idKnow = model.ensureToken('عَلِمَ', DEFAULT_LEXICON);

  // Same triliteral root (ك-ت-ب) across languages gets positive SAME_ROOT bias
  const sameRootBias = model.computeRootEdgeBias(idWriteEn, idWriteAr, DEFAULT_ARABIC_ONTOLOGY);
  assert.equal(sameRootBias.relation, 'SAME_ROOT');
  assert.ok(sameRootBias.bias > 1.0);

  // Ontology rule ك-ت-ب ENTAILS ع-ل-م gets positive ENTAILS bias
  const entailsBias = model.computeRootEdgeBias(idKnow, idWriteAr, DEFAULT_ARABIC_ONTOLOGY);
  assert.equal(entailsBias.relation, 'ENTAILS');
  assert.ok(entailsBias.bias > 1.0);

  // Ontology OPPOSES bridge (د-خ-ل ⊥ خ-ر-ج) produces strong negative suppression
  const idEnter = model.ensureToken('دَخَلَ', DEFAULT_LEXICON);
  const idExit = model.ensureToken('خَرَجَ', DEFAULT_LEXICON);
  const oppBias = model.computeRootEdgeBias(idExit, idEnter, DEFAULT_ARABIC_ONTOLOGY);
  assert.equal(oppBias.relation, 'OPPOSES');
  assert.ok(oppBias.bias < -1.0, `Expected strong negative bias for OPPOSES, got ${oppBias.bias}`);

  // Ontology IS_A nominal subsumption (طَالِب ⊑ إِنْسَان) gets positive IS_A bias
  const idStudent = model.ensureToken('طَالِب', DEFAULT_LEXICON);
  const idHuman = model.ensureToken('إِنْسَان', DEFAULT_LEXICON);
  const isaBias = model.computeRootEdgeBias(idStudent, idHuman, DEFAULT_ARABIC_ONTOLOGY);
  assert.equal(isaBias.relation, 'IS_A');
  assert.ok(isaBias.bias > 1.0);
});

test('RGNT-04: Snapshot serialization round-trip preserves trained weights, vocab, and forward logits identically', async () => {
  const model = new RootGraphNeuralTransformer(DEFAULT_ROOT_GRAPH_CONFIG, 42);
  await model.trainOnDocuments({
    documents: ['Root graphs verify logic on CPU.'],
    corpus: DEFAULT_LEXICON,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    epochs: 4,
  });

  const snap = model.exportSnapshot();
  const restored = RootGraphNeuralTransformer.importSnapshot(snap);
  assert.ok(restored, 'Expected snapshot to import cleanly');
  assert.equal(restored!.trainedEpochs, model.trainedEpochs);
  assert.equal(restored!.activeVocabSize, model.activeVocabSize);

  const ids = model.encodeText('Root graphs verify', DEFAULT_LEXICON, true, false);
  const f1 = model.forward(ids, DEFAULT_ARABIC_ONTOLOGY);
  const f2 = restored!.forward(ids, DEFAULT_ARABIC_ONTOLOGY);
  assert.equal(f1.logits.length, f2.logits.length);
  for (let i = 0; i < Math.min(20, f1.logits.length); i++) {
    assert.equal(f1.logits[i], f2.logits[i]);
  }
});

test('RGNT-05: Dialogue E2E supports /train, /neural generation with Gatekeeper audit, /neural-stats, and /memory integration', async () => {
  assert.equal(parseNeuralTransformerRequest('/train Arabic roots guide logic.')?.kind, 'TRAIN');
  assert.equal(parseNeuralTransformerRequest('/neural Arabic roots')?.kind, 'GENERATE');
  assert.equal(parseNeuralTransformerRequest('/neural-stats')?.kind, 'NEURAL_STATS');

  const cache = new ProofCache();
  const neuralModel = new RootGraphNeuralTransformer(DEFAULT_ROOT_GRAPH_CONFIG, 1337);
  let state = createInitialDiscourseState();

  const t1 = await processDialogueTurn({
    userInput: '/train Arabic roots guide verification. Root graphs link syntax and logic.',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    neuralModel,
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
  });
  state = t1.nextState;
  assert.equal(t1.assistantMessage.status, 'VERIFIED');
  assert.ok(state.neuralSnapshot, 'Expected trained neuralSnapshot saved in DiscourseState');
  assert.ok(t1.assistantMessage.thinkingTrace?.neuralTransformer);
  assert.ok(t1.assistantMessage.thinkingTrace!.neuralTransformer!.trainedEpochs >= 10);

  const t2 = await processDialogueTurn({
    userInput: '/neural Arabic roots',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    neuralModel,
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
  });
  state = t2.nextState;
  assert.equal(t2.assistantMessage.status, 'VERIFIED');
  assert.ok(t2.assistantMessage.thinkingTrace?.neuralTransformer);
  assert.ok(t2.assistantMessage.thinkingTrace!.neuralTransformer!.candidateAudits.length >= 2);
  assert.ok(t2.assistantMessage.thinkingTrace!.neuralTransformer!.topAttentionEdges.length >= 1);

  const t3 = await processDialogueTurn({
    userInput: '/memory',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    neuralModel,
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
  });
  assert.equal(t3.assistantMessage.status, 'VERIFIED');
  assert.match(t3.assistantMessage.text, /Root-Graph Neural Transformer epoch\(s\)/i);
});
