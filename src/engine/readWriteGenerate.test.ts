import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_ARABIC_ONTOLOGY } from './arabicOntology';
import { createInitialDiscourseState, processDialogueTurn } from './dialogue';
import { VerifiedFactStore } from './factStore';
import { DEFAULT_HORN_RULES } from './generalReasoner';
import { DEFAULT_LEXICON } from './lexicon';
import { ProofCache } from './proof';
import { createEmptyQuantTemporalStore } from './quantTemporal';
import { DEFAULT_ROOT_GRAPH_CONFIG, RootGraphNeuralTransformer } from './rootGraphTransformer';

function makeHarness() {
  const cache = new ProofCache();
  const factStore = new VerifiedFactStore();
  const neuralModel = new RootGraphNeuralTransformer(DEFAULT_ROOT_GRAPH_CONFIG, 1337);
  let state = createInitialDiscourseState();
  let rules = [...DEFAULT_HORN_RULES];
  let quantStore = createEmptyQuantTemporalStore();

  const send = async (userInput: string) => {
    const out = await processDialogueTurn({
      userInput,
      state,
      corpus: DEFAULT_LEXICON,
      proofCache: cache,
      facts: factStore.getAll(),
      rules,
      ontology: DEFAULT_ARABIC_ONTOLOGY,
      quantStore,
      neuralModel,
      onNeuralModelUpdated: () => {},
      onRuleCompiled: (r) => {
        if (!rules.some((x) => x.id === r.id)) rules = [...rules, r];
      },
      onQuantStoreUpdated: (q) => {
        quantStore = q;
      },
      onCommitVerifiedRun: (run, prov) => {
        const res = factStore.commit(run, prov);
        return {
          committedFact: res.fact,
          duplicate: res.duplicate,
          updatedFacts: factStore.getAll(),
          contradiction: res.contradiction,
          contradictionReason: res.reason,
        };
      },
    });
    state = out.nextState;
    if (out.nextQuantStore) quantStore = out.nextQuantStore;
    return out;
  };

  return { send, factStore, neuralModel, getState: () => state };
}

test('RWG-01 (READ EN): reads multi-sentence passage, extracts quant + facts, deduces entailments, answers queries, and halts contradiction', async () => {
  const { send } = makeHarness();

  const readPassage = await send(
    'Read this: Musa is a student. Musa is in Muscat. The budget is 5000 USD. Musa wrote the lesson. Does Musa know the lesson?'
  );
  assert.equal(readPassage.assistantMessage.status, 'VERIFIED');
  assert.ok(readPassage.paragraphResults?.length === 5, `Expected 5 sentences, got ${readPassage.paragraphResults?.length}`);
  const lastAns = readPassage.paragraphResults![4];
  assert.equal(lastAns.status, 'DEDUCED');
  assert.match(lastAns.answer, /\byes\b|knows/i);

  const whereQ = await send('Where is Musa?');
  assert.equal(whereQ.assistantMessage.status, 'DEDUCED');
  assert.match(whereQ.assistantMessage.text, /Muscat/i);

  const budgetQ = await send('What is the budget?');
  assert.ok(
    budgetQ.assistantMessage.status === 'DEDUCED' || budgetQ.assistantMessage.status === 'VERIFIED'
  );
  assert.match(budgetQ.assistantMessage.text, /5000/);

  // Contradicting previously read facts must HALT
  const contradict = await send('Musa did not write the lesson.');
  assert.equal(contradict.assistantMessage.status, 'HALTED');
});

test('RWG-02 (READ AR + EMAIL): reads Arabic passage with deduction and audits incoming email discrepancy against KB', async () => {
  const { send } = makeHarness();

  const arPassage = await send(
    'الطَّالِبُ مُوسَى فِي مَسْقَطَ. كَتَبَ مُوسَى الدَّرْسَ. هَلْ عَلِمَ مُوسَى الدَّرْسَ؟'
  );
  assert.equal(arPassage.assistantMessage.status, 'VERIFIED');
  const arLast = arPassage.paragraphResults![2];
  assert.equal(arLast.status, 'DEDUCED');
  assert.match(arLast.restoredArabic ?? '', /نَعَمْ/);
  assert.match(arLast.answer, /Yes, Musa knows the lesson/i);

  // Commit quantitative cap and test reading incoming correspondence with conflict
  await send('The budget is 5000 USD');
  const emailRead = await send(
    'Analyze this email:\nFrom: Vendor\nSubject: Revised Invoice\nTotal budget required is 9500 USD. Please approve payment immediately.'
  );
  assert.equal(emailRead.assistantMessage.status, 'VERIFIED');
  assert.ok(emailRead.assistantMessage.correspondenceDraft, 'Expected suggested reply draft');
  assert.match(emailRead.assistantMessage.text, /conflict|9500|5000/i);
});

test('RWG-03 (WRITE): drafts formal bilingual correspondence, refines tone, and polishes flawed text via /fluency', async () => {
  const { send } = makeHarness();

  const enEmail = await send('Draft a formal email to Director about delay notice');
  assert.equal(enEmail.assistantMessage.status, 'VERIFIED');
  assert.ok(enEmail.assistantMessage.correspondenceDraft);
  assert.equal(enEmail.assistantMessage.correspondenceDraft!.tone, 'formal');
  assert.ok(enEmail.assistantMessage.correspondenceDraft!.bodyEnglish.length > 40);

  const refined = await send('make it concise');
  assert.equal(refined.assistantMessage.status, 'VERIFIED');
  assert.ok(refined.assistantMessage.correspondenceDraft);
  assert.equal(refined.assistantMessage.correspondenceDraft!.tone, 'concise');

  const arEmail = await send('اكتب رسالة رسمية إلى العميل بخصوص الموافقة');
  assert.equal(arEmail.assistantMessage.status, 'VERIFIED');
  assert.ok(arEmail.assistantMessage.correspondenceDraft);
  assert.match(arEmail.assistantMessage.correspondenceDraft!.bodyArabic, /[\u0600-\u06FF]/);

  const polished = await send('/fluency the system verify data and the system check data fast.');
  assert.equal(polished.assistantMessage.status, 'VERIFIED');
  assert.ok((polished.assistantMessage.thinkingTrace?.fluencyLoop?.finalScore ?? 0) >= 85);
});

test('RWG-04 (WRITE STRUCTURED): synthesizes structured prompts and step-by-step instructions from Arabic roots', async () => {
  const { send } = makeHarness();

  const promptGen = await send('Write a prompt for verifying software contracts');
  assert.equal(promptGen.assistantMessage.status, 'VERIFIED');
  assert.ok(promptGen.assistantMessage.structuredArtifact);
  assert.equal(promptGen.assistantMessage.structuredArtifact!.kind, 'PROMPT');
  assert.ok(promptGen.assistantMessage.structuredArtifact!.contentText.length > 60);

  const stepsGen = await send('Write step-by-step instructions to audit invoice payments');
  assert.equal(stepsGen.assistantMessage.status, 'VERIFIED');
  assert.ok(stepsGen.assistantMessage.structuredArtifact);
  assert.equal(stepsGen.assistantMessage.structuredArtifact!.kind, 'INSTRUCTIONS');
  assert.ok(stepsGen.assistantMessage.structuredArtifact!.contentText.length > 60);
});

test('RWG-05 (GENERATE): produces script-pure English and Arabic neural continuations after /loop develop with Gatekeeper verification', async () => {
  const { send } = makeHarness();

  // Run autonomous self-development loop
  const loopTurn = await send('/loop develop');
  assert.equal(loopTurn.assistantMessage.status, 'VERIFIED');
  const trace = loopTurn.assistantMessage.thinkingTrace?.selfDevelopLoop;
  assert.ok(trace && trace.finalLoss < trace.initialLoss);

  // English neural generation must emit ZERO leaked Arabic tokens inside generatedContinuation
  const enGen = await send('/neural Arabic roots');
  assert.equal(enGen.assistantMessage.status, 'VERIFIED');
  const enCands = enGen.assistantMessage.thinkingTrace?.neuralTransformer?.candidateAudits ?? [];
  assert.ok(enCands.length >= 2);
  for (const c of enCands) {
    assert.equal(
      /[\u0600-\u06FF]/.test(c.generatedText),
      false,
      `English neural candidate leaked Arabic script: "${c.generatedText}"`
    );
  }

  // Arabic neural generation must emit ZERO leaked Latin tokens inside generatedContinuation
  const arGen = await send('/neural الطالب كتب');
  assert.equal(arGen.assistantMessage.status, 'VERIFIED');
  const arCands = arGen.assistantMessage.thinkingTrace?.neuralTransformer?.candidateAudits ?? [];
  assert.ok(arCands.length >= 2);
  for (const c of arCands) {
    assert.equal(
      /[A-Za-z]/.test(c.generatedText),
      false,
      `Arabic neural candidate leaked Latin script: "${c.generatedText}"`
    );
  }

  // Open-world Seed-to-Speech bilingual compositional explanation (must never leak internal telemetry)
  const seedExplain = await send('Explain how logic relates to language');
  assert.equal(seedExplain.assistantMessage.status, 'VERIFIED');
  assert.match(seedExplain.assistantMessage.text, /\blogic\b/i);
  assert.match(seedExplain.assistantMessage.text, /\blanguage\b/i);
  assert.doesNotMatch(seedExplain.assistantMessage.text, /SKELETON|anchored on Arabic Core|^Seed "|←\[/);
  assert.ok((seedExplain.assistantMessage.thinkingTrace?.fluencyLoop?.finalScore ?? 0) >= 85);

  // Unknown single-word concept offline fallback must also emit clean prose (no SKELETON leakage)
  const singleExplain = await send('Explain gravity');
  assert.equal(singleExplain.assistantMessage.status, 'VERIFIED');
  assert.doesNotMatch(singleExplain.assistantMessage.text, /SKELETON|anchored on Arabic Core|^Seed "/);
});
