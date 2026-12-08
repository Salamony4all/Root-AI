import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_LEXICON } from './lexicon';
import { ProofCache, runVerificationPipeline } from './proof';
import { VerifiedFactStore } from './factStore';
import { DEFAULT_HORN_RULES } from './generalReasoner';
import { sealRuleList } from './ruleCompiler';
import { createInitialDiscourseState, processDialogueTurn } from './dialogue';

test('E2E Chat Pipeline: Arabic Kāna verification emits 5-step trace with hollow iʿlāl & phrase tree', async () => {
  const store = new VerifiedFactStore();
  const cache = new ProofCache();
  const rules = await sealRuleList(DEFAULT_HORN_RULES);
  const state = createInitialDiscourseState();

  const out = await processDialogueTurn({
    userInput: 'كَانَ الطَّالِبُ مُجْتَهِدًا',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: store.getAll(),
    rules,
    onCommitVerifiedRun: (run) => {
      const c = store.commit(run);
      return {
        committedFact: c.fact,
        updatedFacts: store.getAll(),
        contradiction: c.contradiction,
        contradictionReason: c.reason,
      };
    },
  });

  assert.equal(out.assistantMessage.status, 'VERIFIED');
  assert.match(out.assistantMessage.text, /The student was diligent/i);
  const trace = out.assistantMessage.thinkingTrace;
  assert.ok(trace, 'Expected 5-step thinkingTrace on assistant reply');
  assert.equal(trace.halted, false);
  assert.equal(trace.step1IngressIR.arabicIR, 'كَانَ الطَّالِبُ مُجْتَهِدًا');
  assert.ok(trace.step2CliticsAndUnzip.length === 3);
  assert.ok(
    trace.step2CliticsAndUnzip.some((t) =>
      t.phonologyRules.some((r) => r.includes('ILAL_HOLLOW_PAST_ALIF'))
    ),
    'Expected hollow iʿlāl rule in Step 2'
  );
  assert.equal(trace.step3SyntacticGuard.status, 'VERIFIED');
  assert.equal(trace.step3SyntacticGuard.order, 'KANA');
  assert.ok(trace.step3SyntacticGuard.phraseTree, 'Expected recursive phraseTree in Step 3');
  assert.ok(trace.step4RootExpansionAndDeduction.morphologicalRoles.length > 0);
  assert.equal(trace.step5ActionAndSeal.action, 'EMIT_TEXT');
  assert.match(trace.step5ActionAndSeal.outputHash, /^[0-9a-f]{64}$/);
});

test('E2E Chat Pipeline: EN -> Arabic Core -> Horn Rule R1 -> Fluent Deduction + /calc + /compile + /kb + /rules + /test', async () => {
  const store = new VerifiedFactStore();
  const cache = new ProofCache();
  const rules = await sealRuleList(DEFAULT_HORN_RULES);
  let state = createInitialDiscourseState();

  const onCommit = (run: Awaited<ReturnType<typeof runVerificationPipeline>>) => {
    const c = store.commit(run);
    return {
      committedFact: c.fact,
      updatedFacts: store.getAll(),
      contradiction: c.contradiction,
      contradictionReason: c.reason,
    };
  };

  // Turn 1: English assertion -> Arabic Core -> Horn Rule R1 entailment
  const t1 = await processDialogueTurn({
    userInput: 'The student wrote the lesson',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: store.getAll(),
    rules,
    onCommitVerifiedRun: onCommit,
  });
  state = t1.nextState;
  assert.equal(t1.assistantMessage.status, 'VERIFIED');
  assert.equal(t1.assistantMessage.arabicIR, 'كَتَبَ الطَّالِبُ الدَّرْسَ');
  assert.ok(t1.assistantMessage.thinkingTrace);
  assert.equal(t1.assistantMessage.thinkingTrace!.halted, false);

  // Turn 2: English query deduced via Horn rule R1 (ك-ت-ب -> ع-ل-م)
  const t2 = await processDialogueTurn({
    userInput: 'Does the student know the lesson?',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: store.getAll(),
    rules,
    onCommitVerifiedRun: onCommit,
  });
  state = t2.nextState;
  assert.equal(t2.assistantMessage.status, 'DEDUCED');
  assert.match(t2.assistantMessage.text, /yes/i);
  assert.ok(t2.assistantMessage.thinkingTrace);
  assert.ok(
    t2.assistantMessage.thinkingTrace!.step4RootExpansionAndDeduction.datalogSteps.some((s) =>
      s.includes('R1')
    ),
    'Expected Horn rule R1 in Step 4 deduction trace'
  );

  // Turn 3: Tool Call /calc 25 * 48
  const t3 = await processDialogueTurn({
    userInput: '/calc 25 * 48',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: store.getAll(),
    rules,
    onCommitVerifiedRun: onCommit,
  });
  state = t3.nextState;
  assert.equal(t3.assistantMessage.status, 'VERIFIED');
  assert.match(t3.assistantMessage.text, /1,?200/);
  assert.equal(t3.assistantMessage.thinkingTrace?.step5ActionAndSeal.action, 'CALL_TOOL(math_eval)');

  // Turn 4: Code Call /compile ts
  const t4 = await processDialogueTurn({
    userInput: '/compile ts',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: store.getAll(),
    rules,
    onCommitVerifiedRun: onCommit,
  });
  state = t4.nextState;
  assert.equal(t4.assistantMessage.status, 'VERIFIED');
  assert.equal(
    t4.assistantMessage.thinkingTrace?.step5ActionAndSeal.action,
    'CALL_TOOL(code_synthesizer)'
  );
  assert.ok(t4.assistantMessage.codePreview);

  // Turn 5: /kb, /rules, /test
  const t5 = await processDialogueTurn({
    userInput: '/kb',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: store.getAll(),
    rules,
    onCommitVerifiedRun: onCommit,
  });
  assert.equal(t5.assistantMessage.status, 'VERIFIED');
  assert.match(t5.assistantMessage.text, /1 base fact/i);

  const t6 = await processDialogueTurn({
    userInput: '/rules',
    state: t5.nextState,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: store.getAll(),
    rules,
    onCommitVerifiedRun: onCommit,
  });
  assert.equal(t6.assistantMessage.status, 'VERIFIED');
  assert.match(t6.assistantMessage.text, /R1/);

  const t7 = await processDialogueTurn({
    userInput: '/test',
    state: t6.nextState,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: store.getAll(),
    rules,
    onCommitVerifiedRun: onCommit,
  });
  assert.equal(t7.assistantMessage.status, 'VERIFIED');
  assert.match(t7.assistantMessage.text, /26\/26 Golden/i);

  // Turn 8: Ungrammatical Kāna HALT trace
  const t8 = await processDialogueTurn({
    userInput: 'كَانَ الطَّالِبُ مُجْتَهِدٌ',
    state: t7.nextState,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: store.getAll(),
    rules,
    onCommitVerifiedRun: onCommit,
  });
  assert.equal(t8.assistantMessage.status, 'HALTED');
  assert.equal(t8.assistantMessage.thinkingTrace?.halted, true);
  assert.equal(t8.assistantMessage.thinkingTrace?.step3SyntacticGuard.status, 'HALT');
});
