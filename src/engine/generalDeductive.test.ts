import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_ARABIC_ONTOLOGY } from './arabicOntology';
import { applyDomainPacks, DOMAIN_PACK_CATALOG } from './domainPacks';
import { DEFAULT_LEXICON } from './lexicon';
import {
  applyPacksToMizanState,
  createMizanEngineState,
  exportMizanStateBundle,
  runMizan,
  runMizanParagraph,
  splitArabicParagraph,
} from './mizanCore';
import {
  compileNaturalArabicConditional,
  createEmptyMultiClauseMemory,
  parseRelativeClause,
  parseSubordinateOrCausalClause,
  queryMultiClauseMemory,
} from './multiClause';
import {
  createEmptyQuantTemporalStore,
  parseAndCommitQuantitativeClause,
  parseAndCommitTemporalClause,
  queryQuantTemporalStore,
} from './quantTemporal';
import { runBottleneckStressSuite } from './stressSuite';
import { disambiguateUnvoweledSentence } from './unvoweledBeam';
import { verifySentence } from './verifier';

// =========================================================================
// EXPANSION 1: Maqṣūr AMBIGUOUS_TIE Fix + Multi-Clause Grammar
// =========================================================================

test('EXP-1.1 Maqṣūr AMBIGUOUS_TIE fix: both voweled and unvoweled `ضرب موسى عيسى` strictly emit AMBIGUOUS_TIE', () => {
  const voweled = verifySentence('ضَرَبَ مُوسَى عِيسَى', DEFAULT_LEXICON);
  assert.equal(voweled.status, 'HALT');
  assert.equal(voweled.ambiguityTie, true);
  assert.ok(voweled.tiedReadings && voweled.tiedReadings.length === 2);
  assert.ok(voweled.tiedReadings.some((r) => r.order === 'VSO'));
  assert.ok(voweled.tiedReadings.some((r) => r.order === 'VOS'));

  const unvoweled = disambiguateUnvoweledSentence('ضرب موسى عيسى', DEFAULT_LEXICON, DEFAULT_ARABIC_ONTOLOGY);
  assert.equal(unvoweled.status, 'AMBIGUOUS_TIE');
  assert.ok(unvoweled.tiedReadings.length >= 2);
});

test('EXP-1.2 Self-teaching conditional rule (`إذا قرأ الطالب الدرس فهمه` & unseen `إذا سمع الطالب الدرس حفظه`) compiles & fires on unseen facts via headless runMizan', async () => {
  let state = await createMizanEngineState(['general']);

  const teach1 = await runMizan('إذا قرأ الطالب الدرس فهمه', state);
  assert.equal(teach1.status, 'VERIFIED');
  assert.match(teach1.answer, /ق-ر-أ/);
  assert.match(teach1.answer, /ف-ه-م/);
  state = teach1.newState;

  // Brand-new rule not present in seed ontology (`س-م-ع ⇒ ح-ف-ظ`)
  const teach2 = await runMizan('إذا سمع الطالب الدرس حفظه', state);
  assert.equal(teach2.status, 'VERIFIED');
  state = teach2.newState;
  assert.ok(
    state.rules.some(
      (r) => r.source === 'self_taught' && r.premiseRoot === 'س-م-ع' && r.consequentRoot === 'ح-ف-ظ'
    )
  );

  // Commit unseen fact using different entities (`سَمِعَ الْعَالِمُ الْكِتَابَ`)
  const factTurn = await runMizan('سَمِعَ الْعَالِمُ الْكِتَابَ', state);
  assert.equal(factTurn.status, 'VERIFIED');
  state = factTurn.newState;

  // Query derived `ح-ف-ظ` consequence
  const q = await runMizan('هَلْ حَفِظَ الْعَالِمُ الْكِتَابَ؟', state);
  assert.equal(q.status, 'DEDUCED');
  assert.ok(q.restoredArabic?.includes('حَفِظَ') || q.answer.toLowerCase().includes('yes'));
});

test('EXP-1.3 Subordinate `أَنَّ` case-flipping & `[±human]` agreement (`علم الطالب أن الكتب جديدة`)', async () => {
  const ok = await parseSubordinateOrCausalClause({
    input: 'علم الطالب أن الكتب جديدة',
    corpus: DEFAULT_LEXICON,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    nextLinkIndex: 1,
  });
  assert.equal(ok.status, 'VERIFIED');
  assert.equal(ok.kind, 'ANNA_EPISTEMIC');
  assert.ok(ok.epistemicLink);
  assert.match(ok.restoredArabic ?? '', /أَنَّ الْكُتُبَ جَدِيدَةٌ/);

  // Explicit case violation after أَنَّ (Nominative subject `الْكُتُبُ` instead of Accusative `الْكُتُبَ`) must HALT
  const badCase = await parseSubordinateOrCausalClause({
    input: 'عَلِمَ الطَّالِبُ أَنَّ الْكُتُبُ جَدِيدَةٌ',
    corpus: DEFAULT_LEXICON,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    nextLinkIndex: 2,
  });
  assert.equal(badCase.status, 'HALT');

  // Non-human agreement violation after أَنَّ (`الْكُتُبَ جَدِيدُونَ`) must HALT
  const badAgreement = await parseSubordinateOrCausalClause({
    input: 'عَلِمَ الطَّالِبُ أَنَّ الْكُتُبَ جَدِيدُونَ',
    corpus: DEFAULT_LEXICON,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    nextLinkIndex: 3,
  });
  assert.equal(badAgreement.status, 'HALT');

  // Epistemic Q&A via headless runMizan
  let state = await createMizanEngineState(['general']);
  const r1 = await runMizan('علم الطالب أن الكتب جديدة', state);
  assert.equal(r1.status, 'VERIFIED');
  state = r1.newState;
  const r2 = await runMizan('ماذا علم الطالب؟', state);
  assert.equal(r2.status, 'DEDUCED');
  assert.match(r2.restoredArabic ?? '', /أَنَّ الْكُتُبَ جَدِيدَةٌ/);
});

test('EXP-1.4 Causal `لِأَنَّ` clause records CAUSES link and answers `لماذا`', async () => {
  let state = await createMizanEngineState(['general']);
  const r1 = await runMizan('فرح الطالب لأن الكتب جديدة', state);
  assert.equal(r1.status, 'VERIFIED');
  state = r1.newState;
  assert.equal(state.multiClauseMemory.causalLinks.length, 1);

  const r2 = await runMizan('لماذا فرح الطالب؟', state);
  assert.equal(r2.status, 'DEDUCED');
  assert.match(r2.restoredArabic ?? '', /لِأَنَّ/);
});

test('EXP-1.5 Relative clauses (`الَّذِي / الَّتِي / الَّذِينَ`) enforce agreement, bind, and answer queries', async () => {
  const ok = await parseRelativeClause({
    input: 'الطالب الذي كتب الدرس مجتهد',
    corpus: DEFAULT_LEXICON,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    nextBindingIndex: 1,
  });
  assert.equal(ok.status, 'VERIFIED');
  assert.equal(ok.restoredArabic, 'الطَّالِبُ الَّذِي كَتَبَ الدَّرْسَ مُجْتَهِدٌ');
  assert.ok(ok.binding);

  // Gender mismatch (`الطالب التي ...`) must HALT
  const bad = await parseRelativeClause({
    input: 'الطالب التي كتب الدرس مجتهد',
    corpus: DEFAULT_LEXICON,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    nextBindingIndex: 2,
  });
  assert.equal(bad.status, 'HALT');

  // Relative query via headless runMizan
  let state = await createMizanEngineState(['general']);
  const r1 = await runMizan('الطالب الذي كتب الدرس مجتهد', state);
  assert.equal(r1.status, 'VERIFIED');
  state = r1.newState;

  const q1 = await runMizan('هل الطالب الذي كتب الدرس مجتهد؟', state);
  assert.equal(q1.status, 'DEDUCED');
  assert.match(q1.restoredArabic ?? '', /نَعَمْ/);

  const q2 = await runMizan('من الذي كتب الدرس؟', state);
  assert.equal(q2.status, 'DEDUCED');
  assert.match(q2.restoredArabic ?? '', /الطَّالِبُ/);
});

// =========================================================================
// EXPANSION 2: Quantitative/Temporal Guards & Swappable Domain Packs
// =========================================================================

test('EXP-2.1 Quantitative comparisons, exact BigInt conflict HALT, and domain threshold rules', async () => {
  let state = await createMizanEngineState(['general', 'engineering']);
  assert.ok(state.quantStore.quantRules.some((r) => r.id === 'ENG-Q1'));

  const r1 = await runMizan('السعر أكثر من 500', state);
  assert.equal(r1.status, 'VERIFIED');
  // Engineering pack threshold rule (> 500) must fire!
  assert.match(r1.answer, /ENG-Q1/);
  state = r1.newState;

  // Query entailed lower bound
  const q = await runMizan('هل السعر أكثر من 400؟', state);
  assert.equal(q.status, 'DEDUCED');
  assert.match(q.restoredArabic ?? '', /نَعَمْ/);

  // Contradicting upper bound (`السعر أقل من 300`) must HALT!
  const conflict = await runMizan('السعر أقل من 300', state);
  assert.equal(conflict.status, 'HALT');
  assert.match(conflict.answer, /CONTRADICTION HALT/);
});

test('EXP-2.2 Temporal transitivity (`A قبل B` ∧ `B قبل C` ⇒ `A قبل C`) & cycle CONTRADICTION HALT', async () => {
  let store = createEmptyQuantTemporalStore();
  const t1 = await parseAndCommitTemporalClause('A قبل B', store);
  assert.equal(t1.status, 'VERIFIED');
  store = t1.nextStore;

  const t2 = await parseAndCommitTemporalClause('B قبل C', store);
  assert.equal(t2.status, 'VERIFIED');
  assert.ok(t2.transitiveCount >= 1);
  store = t2.nextStore;

  const q = await queryQuantTemporalStore('هل A قبل C؟', store);
  assert.ok(q && q.matched && q.answerArabic.includes('نَعَمْ'));

  const cycle = await parseAndCommitTemporalClause('C قبل A', store);
  assert.equal(cycle.status, 'HALT');
  assert.match(cycle.explanation, /CONTRADICTION HALT: Temporal Cycle/);

  // ISO dates inversion must also HALT
  const isoBad = await parseAndCommitTemporalClause('2026-12-01 قبل 2026-01-01', store);
  assert.equal(isoBad.status, 'HALT');
});

test('EXP-2.3 Swappable Domain Packs (General, Contracts, Engineering/BOQ) pass Gatekeeper & fire domain rules', async () => {
  const contracts = await applyDomainPacks(['general', 'contracts']);
  assert.equal(contracts.valid, true);
  assert.ok(contracts.corpus.roots.some((r) => r.root === 'ع-ق-د'));
  assert.ok(contracts.corpus.roots.some((r) => r.root === 'أ-خ-ر'));
  assert.ok(contracts.rules.some((r) => r.id === 'CTR-R1'));

  // Test Contracts self-taught conditional `إذا تأخر المقاول وجب الخصم`
  const selfRule = await compileNaturalArabicConditional({
    input: 'إذا تأخر المقاول وجب الخصم',
    corpus: contracts.corpus,
    existingRules: contracts.rules,
    ontology: contracts.ontology,
  });
  assert.equal(selfRule.status, 'COMPILED');
  assert.equal(selfRule.rule?.premiseRoot, 'أ-خ-ر');
  assert.equal(selfRule.rule?.consequentRoot, 'و-ج-ب');

  // Test stacking Contracts + Engineering via applyPacksToMizanState
  const baseState = await createMizanEngineState(['general']);
  const stacked = await applyPacksToMizanState(baseState, ['general', 'contracts', 'engineering']);
  assert.equal(stacked.valid, true);
  assert.equal(stacked.state.activePacks.length, 3);
  assert.ok(stacked.state.corpus.roots.some((r) => r.root === 'و-ص-ف'));
  assert.ok(stacked.state.quantStore.quantRules.some((r) => r.id === 'CTR-Q1'));
  assert.ok(stacked.state.quantStore.quantRules.some((r) => r.id === 'ENG-Q1'));
  assert.ok(DOMAIN_PACK_CATALOG.contracts.roots.length >= 6);
  assert.ok(DOMAIN_PACK_CATALOG.engineering.roots.length >= 6);
});

// =========================================================================
// EXPANSION 3: Headless Engine API, Paragraph Runner & 8/8 Stress Suite
// =========================================================================

test('EXP-3.1 Paragraph splitter preserves decimals/URLs and runMizanParagraph seals single Merkle Root SHA-256', async () => {
  const parts = splitArabicParagraph('السعر 500.25.\nالمدة 30 يوما.\nA قبل B.');
  assert.equal(parts.length, 3);
  assert.equal(parts[0], 'السعر 500.25');

  const para = await runMizanParagraph(
    'إذا قرأ الطالب الدرس فهمه.\nقرأ الطالب الدرس.\nالطالب الذي كتب الدرس مجتهد.'
  );
  assert.equal(para.sentenceCount, 3);
  assert.equal(para.verifiedCount, 3);
  assert.equal(para.haltedCount, 0);
  assert.equal(para.status, 'VERIFIED');
  assert.equal(para.merkleRoot.length, 64);

  // Export bundle contains all state + SHA-256
  const bundle = await exportMizanStateBundle(para.newState);
  assert.equal(bundle.schemaVersion, 'mizan-bundle-v1');
  assert.equal(bundle.bundleSha256.length, 64);
  assert.ok(bundle.facts.length >= 2);
  assert.ok(bundle.multiClauseMemory.relativeBindings.length === 1);
});

test('EXP-3.2 Automated 8-Part General Deductive & Bottleneck Stress Suite passes 8/8', async () => {
  const report = await runBottleneckStressSuite(DEFAULT_LEXICON, DEFAULT_ARABIC_ONTOLOGY);
  assert.equal(report.total, 8);
  for (const item of report.tests) {
    assert.equal(item.passed, true, `Stress test ${item.id} (${item.name}) failed: ${item.summary}`);
  }
  assert.equal(report.passed, 8);
  assert.equal(report.allPassed, true);
});
