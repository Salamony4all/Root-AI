import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_LEXICON } from './lexicon';
import { ProofCache, runVerificationPipeline } from './proof';
import { VerifiedFactStore } from './factStore';
import { DEFAULT_HORN_RULES } from './generalReasoner';
import { sealRuleList } from './ruleCompiler';
import { runKbStats, runMathEval, runProofAudit } from './tools';
import {
  executeSynthesizedTests,
  synthesizeCodeArtifact,
  toAuditableArtifact,
  verifyCodeSnippet,
} from './codeSynthesizer';
import {
  createInitialDiscourseState,
  processDialogueTurn,
} from './dialogue';

async function buildSeededStore() {
  const store = new VerifiedFactStore();
  const cache = new ProofCache();
  const sentences = [
    'ضَرَبَتْ سَلْمَى مُوسَى',
    'كَتَبَ الطَّالِبُ الدَّرْسَ',
    'مُوسَى طَالِبٌ',
    'الطَّالِبُ إِنْسَانٌ',
    'مُوسَى فِي مَسْقَطَ',
    'مَسْقَطُ فِي عُمَانَ',
  ];
  for (const s of sentences) {
    const run = await runVerificationPipeline(s, DEFAULT_LEXICON, cache);
    assert.equal(run.verification.status, 'VERIFIED', `Failed to verify seed "${s}"`);
    const committed = store.commit(run);
    assert.equal(committed.committed, true);
  }
  const rules = await sealRuleList(DEFAULT_HORN_RULES);
  return { store, cache, rules };
}

test('tools.ts: math_eval computes deterministic zero-eval arithmetic and seals SHA-256', async () => {
  const res1 = await runMathEval('(125 * 4) + 50');
  assert.equal(res1.ok, true);
  assert.equal(res1.result, 550);
  assert.match(res1.proofHash, /^[0-9a-f]{64}$/);

  const resPow = await runMathEval('2 ^ 3 ^ 2');
  assert.equal(resPow.ok, true);
  assert.equal(resPow.result, 512);

  const resUnary = await runMathEval('-10 + (3 * -4)');
  assert.equal(resUnary.ok, true);
  assert.equal(resUnary.result, -22);

  const divZero = await runMathEval('10 / (5 - 5)');
  assert.equal(divZero.ok, false);
  assert.match(divZero.error ?? '', /zero/i);

  const badSyntax = await runMathEval('process.exit(1)');
  assert.equal(badSyntax.ok, false);
});

test('tools.ts: kb_stats and proof_audit detect VALID and TAMPERED SHA-256 proofs', async () => {
  const { store, rules } = await buildSeededStore();
  const facts = store.getAll();

  const stats = await runKbStats(facts, rules, DEFAULT_LEXICON);
  assert.equal(stats.totalFacts, 6);
  assert.equal(stats.byClauseType.VERBAL, 2);
  assert.equal(stats.byClauseType.IS_A, 2);
  assert.equal(stats.byClauseType.IN, 2);
  assert.ok(stats.derivedFactCount >= 3, 'Expected R1, R5 IS_A, and R6 IN derivations');
  assert.match(stats.proofHash, /^[0-9a-f]{64}$/);

  const artifact = await synthesizeCodeArtifact('typescript', facts, rules, DEFAULT_LEXICON);
  const auditValid = await runProofAudit(facts, DEFAULT_LEXICON, [toAuditableArtifact(artifact)]);
  assert.equal(auditValid.overallStatus, 'VALID');
  assert.equal(auditValid.tamperedCount, 0);
  assert.equal(auditValid.validCount, facts.length + 1);

  // Tamper with a fact hash and artifact hash -> proof_audit must catch both!
  const tamperedFacts = facts.map((f, idx) =>
    idx === 0 ? { ...f, proofHash: '0'.repeat(64) } : f
  );
  const tamperedArtifact = { ...toAuditableArtifact(artifact), proofHash: 'f'.repeat(64) };
  const auditTampered = await runProofAudit(tamperedFacts, DEFAULT_LEXICON, [tamperedArtifact]);
  assert.equal(auditTampered.overallStatus, 'TAMPERED');
  assert.equal(auditTampered.tamperedCount, 2);
});

test('codeSynthesizer.ts: compiles live Arabic KB into TS, Python, SQL ASTs and passes live sandbox tests', async () => {
  const { store, rules } = await buildSeededStore();
  const facts = store.getAll();

  const tsArt = await synthesizeCodeArtifact('typescript', facts, rules, DEFAULT_LEXICON);
  assert.equal(tsArt.filename, 'mizan_kb.generated.ts');
  assert.match(tsArt.code, /export interface Student extends Human/);
  assert.match(tsArt.code, /export class ContradictionHaltError/);
  assert.match(tsArt.code, /public reason\(/);
  assert.match(tsArt.proofHash, /^[0-9a-f]{64}$/);
  assert.equal(tsArt.parentFactHashes.length, facts.length);

  const pyArt = await synthesizeCodeArtifact('python', facts, rules, DEFAULT_LEXICON);
  assert.equal(pyArt.filename, 'mizan_kb_generated.py');
  assert.match(pyArt.code, /@dataclass/);
  assert.match(pyArt.code, /class Student\(Human\):/);
  assert.match(pyArt.code, /def reason\(/);
  assert.match(pyArt.code, /assert \(/);

  const sqlArt = await synthesizeCodeArtifact('sql', facts, rules, DEFAULT_LEXICON);
  assert.equal(sqlArt.filename, 'mizan_kb_schema.sql');
  assert.match(sqlArt.code, /CREATE TABLE IF NOT EXISTS verified_facts/);
  assert.match(sqlArt.code, /WITH RECURSIVE isa_chain/);
  assert.match(sqlArt.code, /WITH RECURSIVE in_chain/);
  assert.match(sqlArt.code, /CREATE TRIGGER IF NOT EXISTS trg_block_negative_contradiction/);

  // Execute the deterministically synthesized unit test suite in the isolated sandbox!
  const testRun = await executeSynthesizedTests(tsArt);
  assert.equal(testRun.ok, true, `Synthesized tests failed: ${testRun.logs.join(' | ')}`);
  assert.equal(testRun.failed, 0);
  assert.ok(testRun.passed >= 6, `Expected at least 6 synthesized passing tests, got ${testRun.passed}`);
  assert.ok(
    testRun.cases.some((c) => c.category === 'inheritance' && c.passed),
    'Expected passing transitive IS-A/IN inheritance test'
  );
  assert.ok(
    testRun.cases.some((c) => c.category === 'entailment' && c.passed),
    'Expected passing Horn entailment test'
  );
  assert.ok(
    testRun.cases.some((c) => c.category === 'contradiction_guard' && c.passed),
    'Expected passing contradiction guard throw test'
  );
  assert.match(testRun.proofHash, /^[0-9a-f]{64}$/);
});

test('codeSynthesizer.ts: Reverse Static Code Verifier checks classes, negation conflicts, and cyclic rules', async () => {
  const { store, rules } = await buildSeededStore();
  const facts = store.getAll();

  // 1. Valid TS class hierarchy
  const okClass = await verifyCodeSnippet(
    'class Student extends Human {}',
    facts,
    rules,
    DEFAULT_LEXICON
  );
  assert.equal(okClass.overallStatus, 'VERIFIED');
  assert.equal(okClass.checks[0].arabicIR, 'الطَّالِبُ إِنْسَانٌ');

  // 2. Contradictory negated assertion against committed F1 (ضَرَبَتْ سَلْمَى مُوسَى)
  const negConflict = await verifyCodeSnippet(
    'assert(!struck(Salma, Musa));',
    facts,
    rules,
    DEFAULT_LEXICON
  );
  assert.equal(negConflict.overallStatus, 'CONFLICT_HALT');
  assert.equal(negConflict.checks[0].conflictingFactId, 'F1');
  assert.equal(negConflict.checks[0].conflictingProofHash, facts[0].proofHash);

  // 3. Cyclic Horn rule against R1 (ك-ت-ب -> ع-ل-م)
  const cycleRes = await verifyCodeSnippet(
    'if (knows(x, y)) wrote(x, y);',
    facts,
    rules,
    DEFAULT_LEXICON
  );
  assert.equal(cycleRes.overallStatus, 'CONFLICT_HALT');
  assert.ok(cycleRes.checks[0].cyclePath && cycleRes.checks[0].cyclePath.length >= 3);

  // 4. Consistent Python Horn rule
  const pyRuleRes = await verifyCodeSnippet(
    'if struck(x, y): harmed(x, y)',
    facts,
    rules,
    DEFAULT_LEXICON
  );
  assert.equal(pyRuleRes.overallStatus, 'VERIFIED');
});

test('dialogue.ts: Multi-turn pronoun resolution, Proactive Clarification Loop, Arabic pronouns & tools', async () => {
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

  // Turn 1: "Musa is a student" -> verifies مُوسَى طَالِبٌ and sets lastMale = Musa
  const t1 = await processDialogueTurn({
    userInput: 'Musa is a student',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: store.getAll(),
    rules,
    onCommitVerifiedRun: onCommit,
  });
  state = t1.nextState;
  assert.equal(t1.assistantMessage.status, 'VERIFIED');
  assert.equal(state.lastMale?.english, 'Musa');
  assert.equal(t1.assistantMessage.arabicIR, 'مُوسَى طَالِبٌ');

  // Turn 2: "Where is he?" -> resolves "he" to Musa, fails unification -> AWAITING_FACT!
  const t2 = await processDialogueTurn({
    userInput: 'Where is he?',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: store.getAll(),
    rules,
    onCommitVerifiedRun: onCommit,
  });
  state = t2.nextState;
  assert.equal(t2.assistantMessage.status, 'AWAITING_FACT');
  assert.equal(state.mode, 'AWAITING_FACT');
  assert.match(t2.assistantMessage.text, /Musa is a student/i);
  assert.match(t2.assistantMessage.text, /Where is Musa\?/i);

  // Turn 3: "In Muscat" -> CLARIFY_REPLY compiles مُوسَى فِي مَسْقَطَ, commits, and auto-answers!
  const t3 = await processDialogueTurn({
    userInput: 'In Muscat',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: store.getAll(),
    rules,
    onCommitVerifiedRun: onCommit,
  });
  state = t3.nextState;
  assert.equal(t3.userMessage.speechAct, 'CLARIFY_REPLY');
  assert.equal(t3.assistantMessage.status, 'DEDUCED');
  assert.equal(state.mode, 'READY');
  assert.equal(store.size, 2);
  assert.match(t3.assistantMessage.text, /Muscat/i);
  assert.equal(t3.assistantMessage.arabicIR, 'مُوسَى فِي مَسْقَطَ');

  // Turn 4: Arabic pronoun resolution "أَيْنَ هُوَ؟" -> resolves هُوَ to مُوسَى and answers!
  const t4 = await processDialogueTurn({
    userInput: 'أَيْنَ هُوَ؟',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: store.getAll(),
    rules,
    onCommitVerifiedRun: onCommit,
  });
  state = t4.nextState;
  assert.equal(t4.assistantMessage.status, 'DEDUCED');
  assert.equal(t4.assistantMessage.arabicIR, 'أَيْنَ مُوسَى؟');
  assert.match(t4.assistantMessage.text, /Muscat/i);

  // Turn 5: /calc, /compile ts, /audit
  const t5 = await processDialogueTurn({
    userInput: '/calc (125 * 4) + 50',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: store.getAll(),
    rules,
    onCommitVerifiedRun: onCommit,
  });
  assert.equal(t5.assistantMessage.toolUsed, 'math_eval');
  assert.match(t5.assistantMessage.text, /550/);

  const t6 = await processDialogueTurn({
    userInput: '/compile ts',
    state: t5.nextState,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: store.getAll(),
    rules,
    onCommitVerifiedRun: onCommit,
  });
  assert.equal(t6.assistantMessage.toolUsed, 'code_synthesizer');
  assert.ok(t6.synthesizedArtifact);

  const t7 = await processDialogueTurn({
    userInput: '/audit',
    state: t6.nextState,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: store.getAll(),
    rules,
    codeArtifacts: [toAuditableArtifact(t6.synthesizedArtifact!)],
    onCommitVerifiedRun: onCommit,
  });
  assert.equal(t7.assistantMessage.toolUsed, 'proof_audit');
  assert.match(t7.assistantMessage.text, /VALID/);
});
