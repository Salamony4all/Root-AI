import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_LEXICON } from './lexicon';
import { DEFAULT_HORN_RULES } from './generalReasoner';
import { sealRuleList } from './ruleCompiler';
import { VerifiedFactStore } from './factStore';
import { ProofCache, runVerificationPipeline } from './proof';
import { createInitialDiscourseState, DialogueMessage, processDialogueTurn } from './dialogue';
import { resolveChatContextAndKbQuery } from './chatContext';

test('Chat Context: "كَانَ الطَّالِبُ مُجْتَهِدًا" -> "what the student was ?" answers from KB without Wikipedia hijack', async () => {
  const store = new VerifiedFactStore();
  const cache = new ProofCache();
  const rules = await sealRuleList(DEFAULT_HORN_RULES);
  let state = createInitialDiscourseState();
  const history: DialogueMessage[] = [];
  let webCalled = false;

  const onCommit = (run: Awaited<ReturnType<typeof runVerificationPipeline>>) => {
    const out = store.commit(run);
    return {
      committedFact: out.fact,
      updatedFacts: store.getAll(),
      contradiction: out.contradiction,
      contradictionReason: out.reason,
    };
  };

  // Turn 1: Kāna sentence
  const t1 = await processDialogueTurn({
    userInput: 'كَانَ الطَّالِبُ مُجْتَهِدًا',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: store.getAll(),
    rules,
    recentMessages: history,
    webSotFetcher: async () => {
      webCalled = true;
      return { ok: false, error: 'Should not be called', sourceHost: 'en.wikipedia.org' };
    },
    onCommitVerifiedRun: onCommit,
  });
  state = t1.nextState;
  history.push(t1.userMessage, t1.assistantMessage);

  assert.equal(t1.assistantMessage.status, 'VERIFIED');
  assert.match(t1.assistantMessage.text, /The student was diligent/i);
  assert.equal(state.lastMale?.english, 'the student', 'Kāna predicate must not overwrite focused male subject');
  assert.equal(state.lastEntity?.english, 'the student');

  // Turn 2: Exact user follow-up query ("what the student was ?")
  const t2 = await processDialogueTurn({
    userInput: 'what the student was ?',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: store.getAll(),
    rules,
    recentMessages: history,
    webSotFetcher: async () => {
      webCalled = true;
      return {
        ok: true,
        lang: 'en',
        sourceHost: 'en.wikipedia.org',
        sourceUrl: 'https://en.wikipedia.org/wiki/Murder_She_Wrote',
        apiUrl: 'https://en.wikipedia.org/api/rest_v1/page/summary/Murder_She_Wrote',
        title: 'List of Murder, She Wrote episodes',
        description: 'Wikipedia episode list (should never be fetched for KB entity)',
        extract: 'Should never be called for active KB entities!',
        httpStatus: 200,
        fetchedAt: '2026-01-01T00:00:00Z',
        sourceSha256: 'a'.repeat(64),
      };
    },
    onCommitVerifiedRun: onCommit,
  });
  state = t2.nextState;
  history.push(t2.userMessage, t2.assistantMessage);

  assert.equal(webCalled, false, 'Expected zero Web SOT/Wikipedia calls when entity is in chat/KB');
  assert.equal(t2.assistantMessage.status, 'DEDUCED');
  assert.match(t2.assistantMessage.text, /The student was diligent/i);
  assert.match(t2.assistantMessage.text, /F1/);
  assert.equal(t2.assistantMessage.arabicText, 'كَانَ الطَّالِبُ مُجْتَهِدًا');
  assert.doesNotMatch(t2.assistantMessage.text, /Murder|episodes/i);
  assert.match(t2.assistantMessage.proofHash ?? '', /^[0-9a-f]{64}$/);

  // Turn 3: Pronoun follow-up ("What was he?")
  const t3 = await processDialogueTurn({
    userInput: 'What was he?',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: store.getAll(),
    rules,
    recentMessages: history,
    webSotFetcher: async () => {
      webCalled = true;
      return { ok: false, error: 'Should not be called', sourceHost: 'en.wikipedia.org' };
    },
    onCommitVerifiedRun: onCommit,
  });
  state = t3.nextState;
  history.push(t3.userMessage, t3.assistantMessage);

  assert.equal(webCalled, false);
  assert.equal(t3.assistantMessage.status, 'DEDUCED');
  assert.match(t3.assistantMessage.text, /The student was diligent/i);

  // Turn 4: Boolean confirmation & negative guard ("Was the student diligent?" vs "Was the student lazy?")
  const t4 = await processDialogueTurn({
    userInput: 'Was the student diligent?',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: store.getAll(),
    rules,
    recentMessages: history,
    onCommitVerifiedRun: onCommit,
  });
  assert.equal(t4.assistantMessage.status, 'DEDUCED');
  assert.match(t4.assistantMessage.text, /^Yes, the student was diligent/i);

  const t4Neg = await processDialogueTurn({
    userInput: 'Was the student lazy?',
    state: t4.nextState,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: store.getAll(),
    rules,
    recentMessages: history,
    webSotFetcher: async () => {
      webCalled = true;
      return { ok: false, error: 'Should not be called', sourceHost: 'en.wikipedia.org' };
    },
    onCommitVerifiedRun: onCommit,
  });
  assert.equal(webCalled, false);
  assert.equal(t4Neg.assistantMessage.status, 'HALTED');
  assert.match(t4Neg.assistantMessage.text, /The student was diligent/i);

  // Turn 5: Arabic equivalents ("مَاذَا كَانَ الطَّالِبُ؟", "كَيْفَ كَانَ الطَّالِبُ؟")
  const t5 = await processDialogueTurn({
    userInput: 'مَاذَا كَانَ الطَّالِبُ؟',
    state: t4Neg.nextState,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: store.getAll(),
    rules,
    recentMessages: history,
    onCommitVerifiedRun: onCommit,
  });
  assert.equal(t5.assistantMessage.status, 'DEDUCED');
  assert.match(t5.assistantMessage.text, /كَانَ الطَّالِبُ مُجْتَهِدًا/);
});

test('Chat Context: Dialogue recall, multi-fact entity actions, and contextual "Why?" use persistent state & history', async () => {
  const store = new VerifiedFactStore();
  const cache = new ProofCache();
  const rules = await sealRuleList(DEFAULT_HORN_RULES);
  let state = createInitialDiscourseState();

  const onCommit = (run: Awaited<ReturnType<typeof runVerificationPipeline>>) => {
    const out = store.commit(run);
    return {
      committedFact: out.fact,
      updatedFacts: store.getAll(),
      contradiction: out.contradiction,
      contradictionReason: out.reason,
    };
  };

  // Turn 1: English verbal assertion -> Horn R1 derives ك-ت-ب -> ع-ل-م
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
  assert.ok((state.recentTurns?.length ?? 0) >= 2);

  // Turn 2: "What did the student do?"
  const t2 = await processDialogueTurn({
    userInput: 'What did the student do?',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: store.getAll(),
    rules,
    onCommitVerifiedRun: onCommit,
  });
  state = t2.nextState;
  assert.equal(t2.assistantMessage.status, 'DEDUCED');
  assert.match(t2.assistantMessage.text, /wrote the lesson/i);

  // Turn 3: "Why?" -> cites Horn rule R1 or committed fact
  const t3 = await processDialogueTurn({
    userInput: 'Why?',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: store.getAll(),
    rules,
    onCommitVerifiedRun: onCommit,
  });
  state = t3.nextState;
  assert.equal(t3.assistantMessage.status, 'DEDUCED');
  assert.match(t3.assistantMessage.text, /R1|Writing Entails Knowledge|The student wrote the lesson/i);

  // Turn 4: "What do you remember?" / "Summarize our chat" (without explicit recentMessages arg -> relies on state.recentTurns!)
  const t4 = await processDialogueTurn({
    userInput: 'Summarize our chat',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: store.getAll(),
    rules,
    onCommitVerifiedRun: onCommit,
  });
  assert.equal(t4.assistantMessage.status, 'DEDUCED');
  assert.match(t4.assistantMessage.text, /F1/);
  assert.match(t4.assistantMessage.text, /student wrote the lesson/i);

  // Open-world queries NOT in KB/chat must NOT be hijacked by chatContext
  const openRes = await resolveChatContextAndKbQuery({
    rawInput: 'What is water?',
    state: createInitialDiscourseState(),
    facts: [],
    rules,
    corpus: DEFAULT_LEXICON,
  });
  assert.equal(openRes, null);
});
