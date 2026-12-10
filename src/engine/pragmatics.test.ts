import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_LEXICON } from './lexicon';
import { buildDictionaryEnrichedCorpus } from './dictionary';
import { ProofCache } from './proof';
import { VerifiedFactStore } from './factStore';
import { DEFAULT_HORN_RULES, HornRule } from './generalReasoner';
import {
  createInitialDiscourseState,
  processDialogueTurn,
} from './dialogue';
import {
  buildSealedDurableSnapshot,
  validateDurableSnapshot,
} from './memoryPersistence';
import { createEmptyQuantTemporalStore } from './quantTemporal';
import {
  classifyCommunicativeIntent,
  createEmptySalienceRegister,
  isEnglishDiagnosticText,
  resolveNarrativeClauseCoreference,
  resolveTextDirection,
  splitNarrativeParagraph,
  updateSalienceFromClause,
} from './pragmatics';
import {
  applySituationStatement,
  createEmptySituationState,
  normalizeEntityKey,
  querySituationState,
} from './situationEngine';

function createHarness() {
  let corpus = buildDictionaryEnrichedCorpus(DEFAULT_LEXICON);
  const store = new VerifiedFactStore();
  let rules: HornRule[] = [...DEFAULT_HORN_RULES];
  const proofCache = new ProofCache();
  let state = createInitialDiscourseState();

  const send = async (userInput: string) => {
    const out = await processDialogueTurn({
      userInput,
      state,
      facts: store.getAll(),
      rules,
      corpus,
      proofCache,
      onCommitVerifiedRun: (run, provenance) => {
        const res = store.commit(run, provenance);
        return {
          committedFact: res.fact,
          updatedFacts: store.getAll(),
          contradiction: res.contradiction,
        };
      },
      onCorpusUpdated: (nextCorpus) => {
        corpus = nextCorpus;
      },
      onRuleCompiled: (rule) => {
        rules = [...rules, rule];
      },
    });
    state = out.nextState;
    return out;
  };

  return {
    send,
    getState: () => state,
  };
}

// ============================================================================
// 1. ENTITY & SALIENCE REGISTER + STRICT AMBIGUOUS_TIE GUARD
// ============================================================================

test('Phase 5 Coreference: attached pronoun لكنه binds to target entity and pro-drop استعان بعلي binds to active agent', () => {
  let reg = createEmptySalienceRegister();
  reg = updateSalienceFromClause(reg, 'استفتح زيد الباب');

  const out1 = resolveNarrativeClauseCoreference('لكنه لم ينفتح', reg);
  assert.equal(out1.status, 'RESOLVED');
  assert.deepEqual(out1.resolvedClauses, ['لم ينفتح الباب']);

  reg = updateSalienceFromClause(reg, out1.resolvedClauses[0]);
  const out2 = resolveNarrativeClauseCoreference('استعان بعلي', reg);
  assert.equal(out2.status, 'RESOLVED');
  assert.deepEqual(out2.resolvedClauses, ['استعان زيد بعلي']);
});

test('Phase 5 Coreference: tied same-gender entities halt strictly with AMBIGUOUS_TIE + bounded disambiguation', async () => {
  const h = createHarness();
  const t1 = await h.send('دخل زيد وعلي الغرفة.');
  assert.equal(t1.assistantMessage.status, 'VERIFIED');
  assert.equal(
    h.getState().situationState?.locations[normalizeEntityKey('زيد')]?.placeKey,
    normalizeEntityKey('الغرفة')
  );
  assert.equal(
    h.getState().situationState?.locations[normalizeEntityKey('علي')]?.placeKey,
    normalizeEntityKey('الغرفة')
  );

  // Ambiguous pronoun `هو` when both زيد and علي entered together at identical salience step & role!
  const t2 = await h.send('هل هو في الغرفة؟');
  assert.equal(t2.assistantMessage.status, 'HALTED');
  assert.equal(t2.assistantMessage.communicativeIntent, 'DISAMBIGUATE');
  assert.ok(t2.assistantMessage.text.includes('AMBIGUOUS_TIE'));
  assert.ok((t2.assistantMessage.abductiveHypotheses?.length ?? 0) === 2);
});

// ============================================================================
// 2. NEGATED TRANSITIONS & TEMPORAL PERSISTENCE CONTRADICTION HALT
// ============================================================================

test('Phase 5 Temporal Continuity: ما زال مغلقًا triggers CONTRADICTION_HALT after فتح علي الباب with exact conflicting pair', async () => {
  let sit = createEmptySituationState();
  const r1 = await applySituationStatement('فتح علي الباب', sit);
  assert.equal(r1.status, 'VERIFIED');
  sit = r1.nextState;

  const r2 = await applySituationStatement('الباب ما زال مغلقًا', sit, {
    rawClause: 'قال زيد: «الباب ما زال مغلقًا»',
    speaker: 'زيد',
  });
  assert.equal(r2.status, 'CONTRADICTION_HALT');
  assert.ok(r2.contradictionWitness?.includes('فتح علي الباب'));
  assert.ok(r2.contradictionWitness?.includes('قال زيد: «الباب ما زال مغلقًا»'));
  assert.ok(r2.arabicSummary.includes('توقّف تناقض'));
  // Live state must remain intact (openness === true)!
  assert.equal(r2.nextState.states[normalizeEntityKey('الباب')]?.openness?.value, true);

  const q = await querySituationState('هل الباب مفتوح؟', r2.nextState);
  assert.equal(q.status, 'PROVEN_YES');
});

// ============================================================================
// 3. COMMUNICATIVE INTENT CLASSIFICATION (المقام والقصد)
// ============================================================================

test('Phase 5 Pragmatics: deterministically classifies all 6 communicative intents', () => {
  assert.equal(classifyCommunicativeIntent('هل الباب مفتوح؟').intent, 'FACT_CHECK');
  assert.equal(classifyCommunicativeIntent('ومن كسر الزجاج؟').intent, 'AGENT_QUERY');
  assert.equal(classifyCommunicativeIntent('ما حالة الغرفة؟').intent, 'STATE_SUMMARY');
  assert.equal(classifyCommunicativeIntent('هل يوجد تناقض؟').intent, 'CHALLENGE_CONTRADICTION');
  assert.equal(
    classifyCommunicativeIntent('سائل', { isAmbiguousTie: true }).intent,
    'DISAMBIGUATE'
  );
  assert.equal(
    classifyCommunicativeIntent('تأكيد 1', { isConfirmation: true }).intent,
    'CONFIRM_HYPOTHESIS'
  );
});

// ============================================================================
// 4. UI POLISH: CONFIRMATION DEDUPLICATION (`تأكيد 1`)
// ============================================================================

test('Phase 5 UI Polish: confirming hypothesis #1 emits non-duplicated headline & body on confirmation card', async () => {
  const h = createHarness();
  const t1 = await h.send('استعلم زيد الخبر. هل علم زيد الخبر؟');
  assert.equal(t1.assistantMessage.status, 'HALTED');
  assert.ok((t1.assistantMessage.abductiveHypotheses?.length ?? 0) >= 1);

  const t2 = await h.send('تأكيد 1');
  assert.equal(t2.assistantMessage.status, 'DEDUCED');
  assert.equal(t2.assistantMessage.communicativeIntent, 'CONFIRM_HYPOTHESIS');
  assert.ok(t2.assistantMessage.arabicText?.includes('تمّ اعتماد الفرضية #1'));
  assert.match(t2.assistantMessage.text, /نعم/);
  // Headline and body must NOT duplicate the same sentence!
  assert.notEqual(
    t2.assistantMessage.arabicText!.trim(),
    t2.assistantMessage.text.trim()
  );
  assert.ok(!t2.assistantMessage.text.includes('تمّ اعتماد الفرضية #1'));
});

// ============================================================================
// 5. FULL GOLD NARRATIVE END-TO-END INTEGRATION TEST
// ============================================================================

test('Phase 5 Gold Narrative E2E: coreference, Form X/VII guards, contradiction pair, and focused Arabic output', async () => {
  const narrative =
    'استفتح زيد الباب، لكنه لم ينفتح. استعان بعلي، ففتح علي الباب ودخلا الغرفة. كانت الغرفة نظيفة، ثم انكسر الزجاج. قال زيد: «الباب ما زال مغلقًا». هل الباب مفتوح؟ ومن كسر الزجاج؟';

  const split = splitNarrativeParagraph(narrative);
  assert.equal(split.length, 10, `Expected 10 clauses, got: ${JSON.stringify(split)}`);

  const h = createHarness();
  const out = await h.send(narrative);
  const sit = h.getState().situationState!;

  // Overall paragraph halts cleanly because of (1) contradiction claim + (2) unknown glass-breaker agent
  assert.equal(out.assistantMessage.status, 'HALTED');
  assert.ok(out.paragraphResults && out.paragraphResults.length === 10);

  // 1. `استفتح زيد الباب` -> Form X seeks ledger only (does NOT open the door)
  assert.equal(out.paragraphResults[0].status, 'VERIFIED');
  assert.ok((Object.values(sit.goals[normalizeEntityKey('زيد')] ?? {}).length) >= 1);

  // 2. `لكنه لم ينفتح` -> resolved to `لم ينفتح الباب`
  assert.equal(out.paragraphResults[1].status, 'VERIFIED');

  // 3. `استعان بعلي` -> null subject resolved to `زيد`, target `علي`
  assert.equal(out.paragraphResults[2].status, 'VERIFIED');

  // 4. `ففتح علي الباب` -> openness = true by agent `علي`
  assert.equal(out.paragraphResults[3].status, 'VERIFIED');
  assert.equal(sit.states[normalizeEntityKey('الباب')]?.openness?.value, true);

  // 5. `ودخلا الغرفة` -> dual verb places BOTH `زيد` and `علي` in `الغرفة`
  assert.equal(out.paragraphResults[4].status, 'VERIFIED');
  assert.ok(!out.paragraphResults[4].answer.includes('كما أنّ وهو'));
  assert.ok(out.paragraphResults[4].answer.includes('«علي»') && out.paragraphResults[4].answer.includes('«زيد»'));
  assert.equal(
    sit.locations[normalizeEntityKey('زيد')]?.placeKey,
    normalizeEntityKey('الغرفة')
  );
  assert.equal(
    sit.locations[normalizeEntityKey('علي')]?.placeKey,
    normalizeEntityKey('الغرفة')
  );

  // 6. `كانت الغرفة نظيفة` -> copula assigns cleanliness = true on `الغرفة`
  assert.equal(out.paragraphResults[5].status, 'VERIFIED');
  assert.equal(sit.states[normalizeEntityKey('الغرفة')]?.cleanliness?.value, true);

  // 7. `ثم انكسر الزجاج` -> Form VII breaks glass WITHOUT inferring an unstated agent
  assert.equal(out.paragraphResults[6].status, 'VERIFIED');
  assert.equal(sit.states[normalizeEntityKey('الزجاج')]?.intact?.value, false);

  // 8. `قال زيد: «الباب ما زال مغلقًا»` -> CONTRADICTION_HALT citing conflicting clause pair
  const contradictionStep = out.paragraphResults[7];
  assert.equal(contradictionStep.status, 'HALTED');
  assert.ok(contradictionStep.answer.includes('توقّف تناقض'));
  assert.ok(contradictionStep.answer.includes('ففتح علي الباب') || contradictionStep.answer.includes('فتح علي الباب'));
  assert.ok(contradictionStep.answer.includes('الباب ما زال مغلقًا'));
  // Established openness=true is strictly preserved
  assert.equal(sit.states[normalizeEntityKey('الباب')]?.openness?.value, true);

  // 9. `هل الباب مفتوح؟` -> DEDUCED with concise Theme/Rheme Arabic output
  const qDoor = out.paragraphResults[8];
  assert.equal(qDoor.status, 'DEDUCED');
  assert.ok(qDoor.answer.startsWith('نعم، الباب مفتوح'));
  assert.ok(!qDoor.answer.includes('أن تح علي'));
  assert.ok(qDoor.answer.includes('فتح علي الباب'));

  // 10. `ومن كسر الزجاج؟` -> HALTED (INSUFFICIENT_EVIDENCE) + Phase 4 bounded abductiveHypotheses[]
  const qGlass = out.paragraphResults[9];
  assert.equal(qGlass.status, 'HALTED');
  assert.ok(qGlass.answer.includes('انكسر الزجاج'));

  const hyps = out.assistantMessage.abductiveHypotheses ?? [];
  assert.ok(hyps.length >= 1 && hyps.length <= 3);
  assert.ok(hyps.every((hyp) => hyp.kind === 'ABDUCTIVE_HYPOTHESIS' && hyp.status === 'UNPROVEN_HYPOTHESIS'));
  const hypPremises = hyps.map((hyp) => hyp.proposedPremiseAr);
  assert.ok(
    hypPremises.some((p) => p.includes('علي') && p.includes('الزجاج')) ||
      hypPremises.some((p) => p.includes('زيد') && p.includes('الزجاج')),
    `Expected animate agent hypotheses for broken glass, got: ${JSON.stringify(hypPremises)}`
  );

  // Pragmatic summary foregrounds the contradiction and both direct answers via al-Faṣl wal-Waṣl
  assert.ok(out.assistantMessage.pragmaticSummaryAr);
  assert.ok(out.assistantMessage.pragmaticSummaryAr!.includes('توقّف تناقض'));
  assert.ok(out.assistantMessage.pragmaticSummaryAr!.includes('نعم، الباب مفتوح'));
  assert.ok(out.assistantMessage.pragmaticSummaryAr!.includes('فتح علي الباب'));
  assert.ok(!out.assistantMessage.pragmaticSummaryAr!.includes('أن تح علي'));
  assert.ok(out.assistantMessage.pragmaticSummaryAr!.includes('أمّا عن «من كسر الزجاج؟»'));
});

// ============================================================================
// 6. PHASE 6: CROSS-TURN SESSION MEMORY, TEMPORAL UPDATES & BIDI DIAGNOSTICS
// ============================================================================

test('Phase 6 4-Turn Session Memory: Gold Narrative -> null-subject ما زال -> الغرفة -> أغلق زيد الباب timeline update', async () => {
  const h = createHarness();

  // Turn 1: Gold Narrative establishes الباب(open=true), الغرفة(clean=true), الزجاج(intact=false)
  const turn1 = await h.send(
    'استفتح زيد الباب، لكنه لم ينفتح. استعان بعلي، ففتح علي الباب ودخلا الغرفة. كانت الغرفة نظيفة، ثم انكسر الزجاج. قال زيد: «الباب ما زال مغلقًا». هل الباب مفتوح؟ ومن كسر الزجاج؟'
  );
  assert.equal(turn1.paragraphResults?.length, 10);
  assert.equal(h.getState().situationState?.states?.[normalizeEntityKey('الباب')]?.openness?.value, true);

  // Turn 2: Single-clause null-subject follow-up `هل ما زال مفتوحًا؟` (MUST NOT halt on OOV or fall to open-world)
  const turn2 = await h.send('هل ما زال مفتوحًا؟');
  assert.equal(turn2.assistantMessage.status, 'DEDUCED');
  assert.ok(
    turn2.assistantMessage.arabicText?.startsWith('نعم، الباب ما زال مفتوحًا'),
    `Expected Turn 2 to resolve to الباب and answer نعم، الباب ما زال مفتوحًا, got: ${turn2.assistantMessage.arabicText}`
  );
  assert.ok(turn2.assistantMessage.arabicText?.includes('فتح علي الباب'));

  // Turn 3: Post-subject feminine persistence query `هل الغرفة ما زالت نظيفة؟`
  const turn3 = await h.send('هل الغرفة ما زالت نظيفة؟');
  assert.equal(turn3.assistantMessage.status, 'DEDUCED');
  assert.ok(
    turn3.assistantMessage.arabicText?.startsWith('نعم، الغرفة ما زالت نظيفة'),
    `Expected Turn 3 to answer نعم، الغرفة ما زالت نظيفة, got: ${turn3.assistantMessage.arabicText}`
  );

  // Turn 4: Legitimate state transition (`أغلق زيد الباب`) + pronoun physical predicate (`هل هو مفتوح الآن؟`)
  const turn4 = await h.send('أغلق زيد الباب. هل هو مفتوح الآن؟');
  assert.equal(turn4.assistantMessage.status, 'VERIFIED');
  assert.ok(turn4.paragraphResults && turn4.paragraphResults.length === 2);
  assert.equal(turn4.paragraphResults[0].status, 'VERIFIED');
  assert.equal(turn4.paragraphResults[1].status, 'DEDUCED');
  assert.equal(
    h.getState().situationState?.states?.[normalizeEntityKey('الباب')]?.openness?.value,
    false
  );
  const t4Ans = turn4.assistantMessage.pragmaticSummaryAr ?? turn4.paragraphResults[1].answer;
  assert.ok(
    t4Ans.startsWith('لا، الباب مغلق الآن (بعد أن أغلقه زيد)'),
    `Expected Turn 4 to update open=false cleanly and cite أغلقه زيد, got: ${t4Ans}`
  );
  assert.ok(!t4Ans.includes('فتح علي الباب'), 'Must never cite stale Turn 1 action after Turn 4 state change');

  // Turn 5: Cross-check `هل ما زال مفتوحًا؟` AFTER closing now reflects PROVEN_NO cleanly
  const turn5 = await h.send('هل ما زال مفتوحًا؟');
  assert.equal(turn5.assistantMessage.status, 'DEDUCED');
  assert.ok(turn5.assistantMessage.arabicText?.startsWith('لا، الباب لم يعد مفتوحًا'));
});

test('Phase 6 Soundness Guard: null-subject هل ما زال...؟ halts strictly with AMBIGUOUS_TIE when 2 entities tie', async () => {
  const h = createHarness();
  await h.send('دخل زيد وعلي المطبخ.');

  const qTie = await h.send('هل ما زال في المطبخ؟');
  assert.equal(qTie.assistantMessage.status, 'HALTED');
  assert.ok(qTie.assistantMessage.arabicText?.includes('AMBIGUOUS_TIE'));
  assert.ok((qTie.assistantMessage.abductiveHypotheses?.length ?? 0) >= 2);
});

test('Phase 6 Persistence & Bidi: snapshot preserves situationState + salienceRegister, and English diagnostics stay LTR', async () => {
  const h = createHarness();
  await h.send('فتح علي الباب.');
  const snap = await buildSealedDurableSnapshot({
    facts: [],
    quantStore: createEmptyQuantTemporalStore(),
    situationState: h.getState().situationState,
    salienceRegister: h.getState().salienceRegister,
  });
  const roundTrip = validateDurableSnapshot(JSON.parse(JSON.stringify(snap)));
  assert.ok(roundTrip?.situationState?.states?.[normalizeEntityKey('الباب')]?.openness?.value === true);
  assert.ok((roundTrip?.salienceRegister?.entities.length ?? 0) >= 2);

  // English error/diagnostic strings MUST always render LTR even when quoting Arabic phrases
  assert.equal(isEnglishDiagnosticText('UNKNOWN (No verified fact in memory)'), true);
  assert.equal(
    resolveTextDirection('UNKNOWN — No verified Arabic fact matches "هل ما زال مفتوحًا ومغلقًا".'),
    'ltr'
  );
  assert.equal(
    resolveTextDirection('Lexical OOV halt: token "ما", "زال" produced 0 morphological candidates.'),
    'ltr'
  );
  assert.equal(
    resolveTextDirection('Arabic Core HALT: token "القطة" failed.'),
    'ltr'
  );
  assert.equal(resolveTextDirection('نعم، الباب ما زال مفتوحًا (بعد أن فتح علي الباب).'), 'rtl');
});

// ============================================================================
// 7. PHASE 7: CROSS-LINGUAL ENTITY UNIFICATION & FEMININE STATE AGREEMENT
// ============================================================================

test('Phase 7 Canonical Unification: Arabic narrative -> English multi-question with coreference ("Yes, the door is open. Ali opened it.")', async () => {
  const h = createHarness();
  const t1 = await h.send('استفتح زيد الباب، ففتح علي الباب.');
  assert.equal(t1.assistantMessage.status, 'VERIFIED');
  assert.equal(normalizeEntityKey('الباب'), normalizeEntityKey('the door'));
  assert.equal(normalizeEntityKey('الباب'), normalizeEntityKey('door'));

  const t2 = await h.send('Is the door open? Who opened it?');
  assert.equal(t2.assistantMessage.status, 'DEDUCED');
  assert.equal(t2.assistantMessage.text, 'Yes, the door is open. Ali opened it.');
  assert.ok(!/[A-Za-z]/.test(t2.assistantMessage.arabicText ?? ''), `Arabic header must not leak Latin words: ${t2.assistantMessage.arabicText}`);
  assert.ok(t2.assistantMessage.arabicText?.includes('علي هو من فتح الباب'));
});

test('Phase 7 Bilingual State Query & Feminine Agreement: انكسر الزجاج + تنظّفت السيارة', async () => {
  const h = createHarness();
  await h.send('انكسر الزجاج.');
  const qGlass = await h.send('Is the glass broken?');
  assert.equal(qGlass.assistantMessage.status, 'DEDUCED');
  assert.equal(qGlass.assistantMessage.text, 'Yes, the glass is broken.');

  const tCar = await h.send('تنظّفت السيارة.');
  assert.equal(tCar.assistantMessage.status, 'VERIFIED');
  assert.ok(
    tCar.assistantMessage.arabicText?.includes('السيارة نظيفة'),
    `Expected feminine agreement "السيارة نظيفة", got: ${tCar.assistantMessage.arabicText}`
  );
  assert.ok(!tCar.assistantMessage.arabicText?.includes('السيارة نظيف.'));

  const qCar = await h.send('هل السيارة نظيفة؟');
  assert.equal(qCar.assistantMessage.status, 'DEDUCED');
  assert.ok(qCar.assistantMessage.arabicText?.startsWith('نعم، السيارة نظيفة'));
});

test('Phase 7 Bidirectional Cross-Lingual Coreference, Attached Arabic Object Pronoun, Unseen Transliteration & EN AMBIGUOUS_TIE', async () => {
  // 1. EN statement -> AR pronoun follow-up (`Ali entered the room.` -> `هل هو في الغرفة؟`)
  const h1 = createHarness();
  const enterOut = await h1.send('Ali entered the room.');
  assert.equal(enterOut.assistantMessage.status, 'VERIFIED');
  assert.equal(normalizeEntityKey('room'), normalizeEntityKey('الغرفة'));

  const qEnToAr = await h1.send('هل هو في الغرفة؟');
  assert.equal(qEnToAr.assistantMessage.status, 'DEDUCED');
  assert.ok(
    qEnToAr.assistantMessage.arabicText?.includes('نعم') && qEnToAr.assistantMessage.arabicText?.includes('علي'),
    `Expected EN->AR resolution to Ali/علي, got: ${qEnToAr.assistantMessage.arabicText}`
  );

  // 2. Arabic attached object pronoun in WHO query (`من فتحه؟`)
  const h2 = createHarness();
  await h2.send('استفتح زيد الباب، ففتح علي الباب.');
  const qAttached = await h2.send('من فتحه؟');
  assert.equal(qAttached.assistantMessage.status, 'DEDUCED');
  assert.ok(qAttached.assistantMessage.arabicText?.includes('علي'));

  // 3. Unseen transliterated proper name (`فريد entered the kitchen` -> `Where is Farid?`)
  const h3 = createHarness();
  const codeSwitched = await h3.send('فريد entered the kitchen.');
  assert.equal(codeSwitched.assistantMessage.status, 'VERIFIED');
  const qFarid = await h3.send('Where is Farid?');
  assert.equal(qFarid.assistantMessage.status, 'DEDUCED');
  assert.match(qFarid.assistantMessage.text, /in the kitchen/i);

  // 4. EN AMBIGUOUS_TIE (`Zayd and Ali entered the room` -> `Is he in the room?`)
  const h4 = createHarness();
  const coordEn = await h4.send('Zayd and Ali entered the room.');
  assert.equal(coordEn.assistantMessage.status, 'VERIFIED');
  const qTieEn = await h4.send('Is he in the room?');
  assert.equal(qTieEn.assistantMessage.status, 'HALTED');
  assert.equal(qTieEn.assistantMessage.communicativeIntent, 'DISAMBIGUATE');
  assert.ok(qTieEn.assistantMessage.text.includes('AMBIGUOUS_TIE'));
  assert.ok((qTieEn.assistantMessage.abductiveHypotheses?.length ?? 0) === 2);
});

test('Phase 7 Abduction Language Hygiene: empty-state English query never leaks mixed strings like "door مفتوح"', async () => {
  const h = createHarness();
  const q = await h.send('Is the door open?');
  assert.equal(q.assistantMessage.status, 'HALTED');
  const hyps = q.assistantMessage.abductiveHypotheses ?? [];
  assert.ok(hyps.length >= 1 && hyps.length <= 3, `Expected 1..3 abductive hypotheses, got ${hyps.length}`);
  for (const hyp of hyps) {
    assert.ok(
      !/[A-Za-z].*[\u0600-\u06FF]|[\u0600-\u06FF].*[A-Za-z]/.test(hyp.proposedPremiseAr),
      `Mixed AR/EN leak in proposedPremiseAr: "${hyp.proposedPremiseAr}"`
    );
    assert.ok(hyp.proposedPremiseAr.includes('الباب'), `Expected canonical Arabic "الباب", got: "${hyp.proposedPremiseAr}"`);
    assert.ok(!hyp.proposedPremiseAr.includes('door'));
    assert.ok(hyp.proposedPremiseEn.toLowerCase().includes('door'));
  }
});


