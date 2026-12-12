import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_LEXICON } from './lexicon';
import { buildDictionaryEnrichedCorpus } from './dictionary';
import { ProofCache } from './proof';
import { VerifiedFactStore } from './factStore';
import { DEFAULT_HORN_RULES, HornRule } from './generalReasoner';
import {
  createInitialDiscourseState,
  DialogueMessage,
  processDialogueTurn,
} from './dialogue';
import { getActiveUnifiedLaws } from './worldClosure';

function createPhase9Harness() {
  let corpus = buildDictionaryEnrichedCorpus(DEFAULT_LEXICON);
  const store = new VerifiedFactStore();
  let rules: HornRule[] = [...DEFAULT_HORN_RULES];
  const proofCache = new ProofCache();
  let state = createInitialDiscourseState();
  const messages: DialogueMessage[] = [];

  const send = async (userInput: string) => {
    const out = await processDialogueTurn({
      userInput,
      state,
      facts: store.getAll(),
      rules,
      corpus,
      proofCache,
      recentMessages: messages,
      onCommitVerifiedRun: (run, provenance) => {
        const res = store.commit(run, provenance);
        return {
          committedFact: res.fact,
          updatedFacts: store.getAll(),
          contradiction: res.contradiction,
          contradictionReason: res.reason,
        };
      },
      onCorpusUpdated: (nextCorpus) => {
        corpus = nextCorpus;
      },
      onRuleCompiled: (rule) => {
        if (!rules.some((r) => r.id === rule.id)) {
          rules = [...rules, rule];
        }
      },
      onRulesUpdated: (nextRules) => {
        rules = nextRules;
      },
    });
    state = out.nextState;
    messages.push(out.userMessage, out.assistantMessage);
    return out;
  };

  return {
    send,
    getState: () => state,
    getRules: () => rules,
    getFacts: () => store.getAll(),
    getCorpus: () => corpus,
    getMessages: () => messages,
  };
}

test('Phase 9 Test 1: Unified Semantic–Episodic Deduction (Ω_t) generalizes across Arabic & English with SourceSpan provenance', async () => {
  // 1A: Multi-line Arabic input combining KB property + live event
  const h1 = createPhase9Harness();
  const t1 = await h1.send('الزجاج قابل للكسر\nأسقط زيد الزجاج');
  assert.notEqual(t1.assistantMessage.status, 'HALTED');
  assert.ok(t1.assistantMessage.proofHash && /^[0-9a-f]{64}$/.test(t1.assistantMessage.proofHash));

  const sit1 = h1.getState().situationState;
  assert.ok(sit1);
  const allStates1 = Object.values(sit1.states).flatMap((rec) => Object.values(rec));
  const glassBrokenState = allStates1.find(
    (s) =>
      s.derivedFromRuleId === 'KB_LAW_CAPABLE_DROP' &&
      s.dimension === 'intact' &&
      s.value === false &&
      /زجاج|glass/i.test(s.entityDisplay || s.entityKey)
  );
  assert.ok(glassBrokenState, 'Ω_t should derive intact=false (broken) for الزجاج');
  assert.equal(glassBrokenState?.derivedFromRuleId, 'KB_LAW_CAPABLE_DROP');
  assert.ok(glassBrokenState?.sourceSpan, 'Derived state must preserve SourceSpan provenance');
  assert.ok((sit1.ruleDependencyGraph?.['KB_LAW_CAPABLE_DROP']?.length ?? 0) > 0);

  const q1 = await h1.send('هل الزجاج مكسور؟');
  assert.equal(q1.assistantMessage.status, 'DEDUCED');

  // 1B: Multi-turn Arabic separation (Turn 1: property, Turn 2: event, Turn 3: query)
  const hSplit = createPhase9Harness();
  await hSplit.send('الزجاج قابل للكسر');
  await hSplit.send('أسقط زيد الزجاج');
  const qSplit = await hSplit.send('هل الزجاج مكسور؟');
  assert.equal(qSplit.assistantMessage.status, 'DEDUCED');

  // 1C: Generalization proof — distinct Arabic custom law & entity (no hardcoding)
  const h2 = createPhase9Harness();
  const t2 = await h2.send(
    'كل مادة قابلة للاحتراق تحترق إذا سخنت\nالورق قابل للاحتراق\nسخن خالد الورق'
  );
  assert.notEqual(t2.assistantMessage.status, 'HALTED');
  const q2 = await h2.send('هل الورق محروق؟');
  assert.equal(q2.assistantMessage.status, 'DEDUCED');

  // 1D: Generalization proof — distinct English custom law & entity
  const h3 = createPhase9Harness();
  const t3 = await h3.send(
    'All flammable objects ignite when heated\nDry wood is flammable\nOmar heated dry wood'
  );
  assert.notEqual(t3.assistantMessage.status, 'HALTED');
  const q3 = await h3.send('Is dry wood ignited?');
  assert.equal(q3.assistantMessage.status, 'DEDUCED');
});

test('Phase 9 Test 2: Closed-Loop Coding Rollback, Ω_t Error Trace Injection, & Sandboxed INVARIANT_PATCH Abduction', async () => {
  // 2A: Route spec violating KB_LAW_MUTATION_AUTH triggers rollback + surgical patch abduction
  const h1 = createPhase9Harness();
  const badTurn = await h1.send('POST /orders, mutates_state: true, has_auth: false');

  assert.equal(badTurn.assistantMessage.status, 'HALTED');
  assert.match(badTurn.assistantMessage.text, /KB_LAW_MUTATION_AUTH/);
  assert.match(badTurn.assistantMessage.text, /L1/);

  // Transactional rollback guarantee: live SituationState & FactStore untouched
  assert.equal(h1.getFacts().length, 0, 'FactStore must remain empty after rollback');
  assert.equal(
    h1.getState().situationState?.routeSpecs?.length ?? 0,
    0,
    'routeSpecs must be rolled back on invariant violation'
  );
  assert.equal(
    Object.keys(h1.getState().situationState?.states ?? {}).length,
    0,
    'situation states must be rolled back on invariant violation'
  );

  // Sandboxed abduction surfaces surgical INVARIANT_PATCH candidate(s)
  const hyps = badTurn.assistantMessage.abductiveHypotheses ?? [];
  assert.ok(hyps.length >= 1 && hyps.length <= 3, 'Abduction must propose 1..3 surgical patches');
  const authPatch = hyps.find((h) => h.source === 'INVARIANT_PATCH' && /has_auth:\s*true/i.test(h.patchedInput ?? ''));
  assert.ok(authPatch, 'Must surface surgical patch setting has_auth: true');
  assert.ok(authPatch?.unifiedDiff?.includes('+ '), 'Surgical patch must include unifiedDiff');

  // Explicit user confirmation promotes fix cleanly & commits Σ_{t+1} with SHA-256 proof
  const confirmTurn = await h1.send(`confirm ${authPatch!.rank}`);
  assert.equal(confirmTurn.assistantMessage.status, 'VERIFIED');
  assert.ok(
    confirmTurn.assistantMessage.proofHash &&
      /^[0-9a-f]{64}$/.test(confirmTurn.assistantMessage.proofHash),
    'Confirmed execution must emit a verified SHA-256 proof hash'
  );
  assert.equal(h1.getState().situationState?.routeSpecs?.length, 1);
  assert.equal(h1.getState().situationState?.routeSpecs?.[0]?.method, 'POST');
  assert.equal(h1.getState().situationState?.routeSpecs?.[0]?.path, '/orders');
  assert.equal(h1.getState().situationState?.routeSpecs?.[0]?.attributes?.has_auth, true);

  // 2B: Second distinct route verifies zero route-name hardcoding
  const h2 = createPhase9Harness();
  const badTurn2 = await h2.send('DELETE /invoices/99, mutates_state: true, has_auth: false');
  assert.equal(badTurn2.assistantMessage.status, 'HALTED');
  assert.equal(h2.getState().situationState?.routeSpecs?.length ?? 0, 0);
  const hyps2 = badTurn2.assistantMessage.abductiveHypotheses ?? [];
  assert.ok(hyps2.some((h) => h.source === 'INVARIANT_PATCH' && /\/invoices\/99/.test(h.patchedInput ?? '')));
  const confirm2 = await h2.send('تأكيد 1');
  assert.equal(confirm2.assistantMessage.status, 'VERIFIED');
  assert.equal(h2.getState().situationState?.routeSpecs?.[0]?.path, '/invoices/99');
});

test('Phase 9 Test 3: Interactive Residue Resolution Gate (Dismiss Unblocks Compile; Promote Re-runs Ω_t)', async () => {
  // 3A: Dismiss (Non-Blocking) clears Residue Gate & executes queued /compile ts
  const hDismiss = createPhase9Harness();
  const specTurn = await hDismiss.send('Order is open\nNote: enforce audit logging');
  assert.equal(specTurn.assistantMessage.status, 'VERIFIED');
  assert.equal(specTurn.assistantMessage.unmappedSpans?.length, 1);
  const spanId = specTurn.assistantMessage.unmappedSpans![0].id;

  const blockedCompile = await hDismiss.send('/compile ts');
  assert.equal(blockedCompile.assistantMessage.status, 'HALTED');
  assert.equal(blockedCompile.assistantMessage.arabicIR, 'RESIDUE_GATE_HOLD');
  assert.ok(hDismiss.getState().pendingBlockedExecution);

  const dismissTurn = await hDismiss.send(`/residue dismiss ${spanId}`);
  assert.equal(dismissTurn.assistantMessage.status, 'VERIFIED');
  assert.equal(hDismiss.getState().pendingBlockedExecution ?? null, null);
  assert.ok(dismissTurn.assistantMessage.codePreview, 'Clearing gate must resume queued /compile ts');
  assert.equal(
    hDismiss.getState().activeUnmappedSpans?.find((u) => u.id === spanId)?.resolutionStatus,
    'DISMISSED'
  );

  // 3B: Promote to K compiles unmapped constraint into KB law and immediately re-runs Ω_t
  const hPromote = createPhase9Harness();
  const noteTurn = await hPromote.send('Ice is meltable\n// Rule: All meltable objects melt when heated');
  assert.equal(noteTurn.assistantMessage.unmappedSpans?.length, 1);
  const ruleSpanId = noteTurn.assistantMessage.unmappedSpans![0].id;

  await hPromote.send('Ali heated ice');
  // Before promotion, the heating rule wasn't promoted yet
  const beforePromote = await hPromote.send('Is ice melted?');
  assert.equal(beforePromote.assistantMessage.status, 'HALTED');

  const promoteTurn = await hPromote.send(`/residue promote ${ruleSpanId}`);
  assert.ok(
    promoteTurn.assistantMessage.status === 'DEDUCED' ||
      promoteTurn.assistantMessage.status === 'VERIFIED',
    `Expected DEDUCED or VERIFIED after promoting rule, got ${promoteTurn.assistantMessage.status}`
  );
  assert.equal(
    hPromote.getState().activeUnmappedSpans?.find((u) => u.id === ruleSpanId)?.resolutionStatus,
    'PROMOTED'
  );

  const afterPromote = await hPromote.send('Is ice melted?');
  assert.equal(afterPromote.assistantMessage.status, 'DEDUCED');
});

test('Phase 9 Test 4: Non-Monotonic Belief Revision (Rule Versioning & Invalidation of Dependent Proofs)', async () => {
  const h = createPhase9Harness();
  await h.send('الزجاج قابل للكسر\nأسقط زيد الزجاج');

  const beforeRetract = await h.send('هل الزجاج مكسور؟');
  assert.equal(beforeRetract.assistantMessage.status, 'DEDUCED');
  assert.ok((h.getState().situationState?.ruleDependencyGraph?.['KB_LAW_CAPABLE_DROP']?.length ?? 0) > 0);

  // Retract KB_LAW_CAPABLE_DROP -> version increments, dependent derived state invalidated cleanly
  const retractTurn = await h.send('/rule retract KB_LAW_CAPABLE_DROP');
  assert.equal(retractTurn.assistantMessage.status, 'VERIFIED');

  const retractedLaw = getActiveUnifiedLaws(h.getState().situationState, h.getRules()).find(
    (l) => l.id === 'KB_LAW_CAPABLE_DROP'
  );
  assert.equal(retractedLaw?.retracted, true);
  assert.equal(retractedLaw?.version, 2);
  assert.equal(
    h.getState().situationState?.ruleDependencyGraph?.['KB_LAW_CAPABLE_DROP']?.length ?? 0,
    0,
    'Retracting law must invalidate all dependent derived states in ruleDependencyGraph'
  );

  // Query must now return INSUFFICIENT_EVIDENCE (HALTED), never stale broken(glass)
  const afterRetract = await h.send('هل الزجاج مكسور؟');
  assert.equal(afterRetract.assistantMessage.status, 'HALTED');

  // Restore law -> increments version to v3 and recomputes Ω_t deduction cleanly
  const restoreTurn = await h.send('/rule restore KB_LAW_CAPABLE_DROP');
  assert.equal(restoreTurn.assistantMessage.status, 'VERIFIED');
  const restoredLaw = getActiveUnifiedLaws(h.getState().situationState, h.getRules()).find(
    (l) => l.id === 'KB_LAW_CAPABLE_DROP'
  );
  assert.equal(restoredLaw?.retracted, false);
  assert.equal(restoredLaw?.version, 3);

  const afterRestore = await h.send('هل الزجاج مكسور؟');
  assert.equal(afterRestore.assistantMessage.status, 'DEDUCED');
});

test('Phase 9 Test 5: No-Hardcoding Guard & Zero node:fs in Runtime Engine Files', () => {
  const engineDir = path.resolve(process.cwd(), 'src/engine');
  const runtimeFiles = fs
    .readdirSync(engineDir)
    .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'));

  for (const file of runtimeFiles) {
    const content = fs.readFileSync(path.join(engineDir, file), 'utf8');
    assert.equal(
      /from\s+['"]node:fs['"]/.test(content),
      false,
      `Runtime engine file ${file} must remain browser-safe (no node:fs)`
    );
  }

  const worldClosureRaw = fs.readFileSync(path.join(engineDir, 'worldClosure.ts'), 'utf8');
  // Strip comments so illustrative examples in docs/comments aren't flagged as runtime hardcoding
  const worldClosureSrc = worldClosureRaw.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
  const forbiddenHardcodes = ['/orders', '/invoices', 'الزجاج', 'الورق'];
  for (const token of forbiddenHardcodes) {
    assert.equal(
      worldClosureSrc.toLowerCase().includes(token.toLowerCase()),
      false,
      `worldClosure.ts must use pure variable unification — found hardcoded token: ${token}`
    );
  }
  for (const word of ['glass', 'dry wood', 'ice']) {
    assert.equal(
      new RegExp(`\\b${word}\\b`, 'i').test(worldClosureSrc),
      false,
      `worldClosure.ts must not hardcode noun "${word}"`
    );
  }
});
