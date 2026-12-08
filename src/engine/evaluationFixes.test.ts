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
  createInitialDiscourseState,
  processDialogueTurn,
} from './dialogue';
import { detectOutOfScopeCreativePrompt } from './epistemicGuard';
import {
  formatHelpDirectoryText,
  isHelpCommand,
  suggestClosestSlashCommands,
} from './commandRouter';
import { RootGraphNeuralTransformer } from './rootGraphTransformer';
import { getOrCreateWarmDistilledTransformer } from './curriculumTrainer';

function makeTurnParams(userInput: string, state = createInitialDiscourseState()) {
  const factStore = new VerifiedFactStore();
  return {
    userInput,
    state,
    corpus: DEFAULT_LEXICON,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    facts: factStore.getAll(),
    rules: DEFAULT_HORN_RULES,
    closure: null,
    proofCache: new ProofCache(),
    quantStore: createEmptyQuantTemporalStore(),
    multiClauseMemory: createEmptyMultiClauseMemory(),
    codeArtifacts: [],
    onCommitVerifiedRun: (run: Parameters<VerifiedFactStore['commit']>[0]) => {
      const committed = factStore.commit(run);
      return {
        committedFact: committed.fact,
        updatedFacts: factStore.getAll(),
      };
    },
    onAppendProofHash: () => {},
  };
}

describe('Evaluation Fixes: Epistemic Guard, Command Router, Scaled Warm Neural Checkpoint', () => {
  it('EF-01: abstains honestly (HALTED) on creative poetry and analogy prompts instead of emitting VERIFIED filler', async () => {
    const poemCheck = detectOutOfScopeCreativePrompt('Write a poem about rain in Muscat');
    assert.ok(poemCheck && poemCheck.shouldAbstain);
    assert.equal(poemCheck.category, 'CREATIVE_GENERATION');

    const poemOut = await processDialogueTurn(makeTurnParams('Write a poem about rain in Muscat'));
    assert.equal(poemOut.assistantMessage.status, 'HALTED');
    assert.match(poemOut.assistantMessage.text, /Honest Abstention/i);
    assert.doesNotMatch(poemOut.assistantMessage.text, /rain,\s*rain/i);
    assert.ok(poemOut.assistantMessage.proofHash && poemOut.assistantMessage.proofHash.length === 64);

    const analogyOut = await processDialogueTurn(
      makeTurnParams('Explain quantum entanglement in simple terms with an analogy')
    );
    assert.equal(analogyOut.assistantMessage.status, 'HALTED');
    assert.match(analogyOut.assistantMessage.text, /Honest Abstention/i);
    assert.doesNotMatch(analogyOut.assistantMessage.text, /simple,\s*simple/i);

    const arPoemOut = await processDialogueTurn(makeTurnParams('اكتب قصيدة عن المطر في مسقط'));
    assert.equal(arPoemOut.assistantMessage.status, 'HALTED');
    assert.match(arPoemOut.assistantMessage.text, /توقّف معرفي صادق/);
  });

  it('EF-02: abstains honestly (HALTED) on completely ungrounded open-language queries without polluting seed memory', async () => {
    const out = await processDialogueTurn({
      ...makeTurnParams('flibbertigibbet zorblax'),
      webSotFetcher: async () => ({
        ok: false,
        error: 'Not found',
        sourceUrl: '',
        sourceHost: '',
        title: '',
        description: '',
        extract: '',
        language: 'en',
        fetchedAt: '',
        sourceSha256: '',
      }),
    });
    assert.equal(out.assistantMessage.status, 'HALTED');
    assert.match(out.assistantMessage.text, /Honest Abstention|Insufficient Grounding/i);
    const grownTerms = (out.nextState.seedStore?.grownConcepts ?? []).map((c) => c.term.toLowerCase());
    assert.ok(!grownTerms.includes('flibbertigibbet'));
    assert.ok(!grownTerms.includes('zorblax'));
  });

  it('EF-03: /help lists all command categories, /benchmark runs Frontier + Fluency, and typos suggest closest commands', async () => {
    assert.equal(isHelpCommand('/help'), true);
    assert.equal(isHelpCommand('/commands'), true);
    assert.equal(isHelpCommand('/?'), true);
    const helpText = formatHelpDirectoryText();
    assert.match(helpText, /\/distill/);
    assert.match(helpText, /\/parse-ast/);
    assert.match(helpText, /\/benchmark/);

    const helpOut = await processDialogueTurn(makeTurnParams('/help'));
    assert.equal(helpOut.assistantMessage.status, 'VERIFIED');
    assert.match(helpOut.assistantMessage.text, /Mīzān Deterministic Command Reference/);
    assert.match(helpOut.assistantMessage.text, /\/neural/);

    const suggestions = suggestClosestSlashCommands('/distil');
    assert.equal(suggestions[0], '/distill');

    const typoOut = await processDialogueTurn(makeTurnParams('/distil'));
    assert.equal(typoOut.assistantMessage.status, 'HALTED');
    assert.match(typoOut.assistantMessage.text, /Unknown command "\/distil"/);
    assert.match(typoOut.assistantMessage.text, /\/distill/);

    const benchOut = await processDialogueTurn(makeTurnParams('/benchmark'));
    assert.equal(benchOut.assistantMessage.status, 'VERIFIED');
    assert.match(benchOut.assistantMessage.text, /Frontier Reasoning Benchmark:\s*10\/10 VERIFIED/);
    assert.match(benchOut.assistantMessage.text, /Conversational Fluency/i);
  });

  it('EF-04: scaled factored transformer exceeds 100K weights and cold /neural auto-warms from pre-distilled checkpoint', async () => {
    const fresh = new RootGraphNeuralTransformer();
    assert.ok(
      fresh.totalParams > 100_000,
      `Expected >100K scaled Float32 params, got ${fresh.totalParams}`
    );

    const warm = await getOrCreateWarmDistilledTransformer(DEFAULT_LEXICON, DEFAULT_ARABIC_ONTOLOGY);
    assert.ok(warm.trainedEpochs >= 6);
    assert.ok(warm.activeVocabSize > 40);

    let updatedModel: RootGraphNeuralTransformer | undefined;
    const neuralOut = await processDialogueTurn({
      ...makeTurnParams('/neural Arabic roots'),
      neuralModel: fresh,
      onNeuralModelUpdated: (m) => {
        updatedModel = m;
      },
    });
    assert.equal(neuralOut.assistantMessage.status, 'VERIFIED');
    assert.ok(updatedModel && updatedModel.trainedEpochs >= 6);
    assert.equal(
      neuralOut.assistantMessage.thinkingTrace?.neuralTransformer?.factoredStats?.decodingMode,
      'CONSTRAINED_BEAM'
    );
    assert.ok(
      (neuralOut.assistantMessage.thinkingTrace?.neuralTransformer?.parameterCount ?? 0) > 100_000
    );
  });
});
