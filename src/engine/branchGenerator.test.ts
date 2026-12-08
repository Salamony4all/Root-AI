import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_LEXICON } from './lexicon';
import { DEFAULT_HORN_RULES } from './generalReasoner';
import { sealRuleList } from './ruleCompiler';
import { generateTreeOfWords } from './branchGenerator';
import { ProofCache } from './proof';
import { VerifiedFactStore } from './factStore';
import { createInitialDiscourseState, processDialogueTurn } from './dialogue';

test('branchGenerator.ts: expands ك-ت-ب into lawful pattern tree, prunes invalid branches (+∞), bridges HORN JUMP -> ع-ل-م, verifies & seals SHA-256', async () => {
  const rules = await sealRuleList(DEFAULT_HORN_RULES);

  const res = await generateTreeOfWords({
    goal: 'VERIFY_CLAUSE',
    root: 'ك-ت-ب',
    subjectArabic: 'الطَّالِبُ',
    subjectGender: 'M',
    objectArabic: 'الدَّرْسَ',
    corpus: DEFAULT_LEXICON,
    rules,
  });

  assert.equal(res.activeRoot, 'ك-ت-ب');
  assert.equal(res.verifiedByCore, true);
  assert.equal(res.selfVerification?.status, 'VERIFIED');
  assert.equal(res.winningArabicSentence, 'كَتَبَ الطَّالِبُ الدَّرْسَ');
  assert.match(res.treeSha256, /^[0-9a-f]{64}$/);

  // Must include Active, Opposite-Gender Pruned, Passive, Agent, Patient, Masdar, Place, Instrument
  const winner = res.tree.branches.find((b) => b.status === 'WINNER');
  assert.ok(winner, 'Expected a unique WINNER branch');
  assert.equal(winner.derivedWord, 'كَتَبَ');
  assert.equal(winner.cost, 1);

  const altGender = res.tree.branches.find((b) => b.role === 'ACTION_ALT_GENDER');
  assert.equal(altGender?.status, 'PRUNED');
  assert.equal(altGender?.cost, Infinity);
  assert.match(altGender?.pruneReason ?? '', /gender mismatch/i);

  const place = res.tree.branches.find((b) => b.role === 'PLACE_NOUN');
  assert.equal(place?.status, 'PRUNED');
  assert.equal(place?.cost, Infinity);

  const masdar = res.tree.branches.find((b) => b.role === 'VERBAL_NOUN');
  assert.equal(masdar?.status, 'PRUNED');

  // Cross-root horizontal HORN JUMP -> ع-ل-م via R1!
  assert.ok(res.tree.hornJumps.length >= 1, 'Expected R1 HORN JUMP from ك-ت-ب -> ع-ل-م');
  const r1Jump = res.tree.hornJumps.find((j) => j.ruleId === 'R1');
  assert.ok(r1Jump);
  assert.equal(r1Jump.fromRoot, 'ك-ت-ب');
  assert.equal(r1Jump.toRoot, 'ع-ل-م');
  assert.equal(r1Jump.targetTree.winningWord, 'عَلِمَ');
  assert.equal(r1Jump.targetTree.winningSentence, 'عَلِمَ الطَّالِبُ الدَّرْسَ');
});

test('branchGenerator.ts: hollow root ق-و-ل and ك-و-ن apply phonological iʿlāl algorithmically and prune HALT violations to +∞', async () => {
  const rules = await sealRuleList(DEFAULT_HORN_RULES);

  const qala = await generateTreeOfWords({
    goal: 'VERIFY_CLAUSE',
    root: 'ق-و-ل',
    subjectArabic: 'الطَّالِبُ',
    subjectGender: 'M',
    objectArabic: 'الدَّرْسَ',
    corpus: DEFAULT_LEXICON,
    rules,
  });
  assert.equal(qala.tree.rootClass, 'hollow');
  assert.equal(qala.tree.winningWord, 'قَالَ');
  assert.equal(qala.verifiedByCore, true);
  const qalaWinner = qala.tree.branches.find((b) => b.status === 'WINNER');
  assert.ok(
    qalaWinner?.phonologyRules.some((r) => r.ruleId === 'ILAL_HOLLOW_PAST_ALIF'),
    'Expected hollow iʿlāl trace on قَالَ'
  );

  // When haltedReason is passed, ALL branches must be pruned (+∞)
  const halted = await generateTreeOfWords({
    goal: 'VERIFY_CLAUSE',
    root: 'ك-و-ن',
    subjectArabic: 'الطَّالِبُ',
    subjectGender: 'M',
    objectArabic: 'مُجْتَهِدٌ',
    haltedReason: 'Kāna predicate must be Accusative',
    corpus: DEFAULT_LEXICON,
    rules,
  });
  assert.equal(halted.verifiedByCore, false);
  assert.equal(halted.tree.survivedCount, 0);
  assert.equal(halted.tree.winnerBranchId, null);
  assert.ok(
    halted.tree.branches.every(
      (b) => (b.status === 'PRUNED' || b.status === 'BITMASK_BLOCKED') && b.cost === Infinity
    )
  );
});

test('branchGenerator.ts: dialogue turns attach Tree of Words with HORN JUMP on EN -> AR -> Datalog flow', async () => {
  const store = new VerifiedFactStore();
  const cache = new ProofCache();
  const rules = await sealRuleList(DEFAULT_HORN_RULES);
  let state = createInitialDiscourseState();

  const onCommit = (run: Parameters<VerifiedFactStore['commit']>[0]) => {
    const c = store.commit(run);
    return {
      committedFact: c.fact,
      updatedFacts: store.getAll(),
      contradiction: c.contradiction,
      contradictionReason: c.reason,
    };
  };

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

  const tree1 = t1.assistantMessage.thinkingTrace?.treeOfWords;
  assert.ok(tree1, 'Expected treeOfWords on turn 1');
  assert.equal(tree1.activeRoot, 'ك-ت-ب');
  assert.equal(tree1.verifiedByCore, true);
  assert.ok(tree1.tree.hornJumps.some((j) => j.toRoot === 'ع-ل-م'));

  const t2 = await processDialogueTurn({
    userInput: 'Does the student know the lesson?',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: store.getAll(),
    rules,
    onCommitVerifiedRun: onCommit,
  });

  const tree2 = t2.assistantMessage.thinkingTrace?.treeOfWords;
  assert.ok(tree2, 'Expected treeOfWords on turn 2');
  assert.equal(tree2.goal, 'EXPLAIN_WHY');
  assert.equal(tree2.activeRoot, 'ك-ت-ب');
  assert.ok(tree2.tree.hornJumps.some((j) => j.ruleId === 'R1' && j.toRoot === 'ع-ل-م'));
  assert.match(tree2.treeSha256, /^[0-9a-f]{64}$/);
});
