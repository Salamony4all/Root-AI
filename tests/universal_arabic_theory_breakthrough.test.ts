import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_ARABIC_ONTOLOGY } from '../src/engine/arabicOntology';
import { buildDictionaryEnrichedCorpus } from '../src/engine/dictionary';
import { createInitialDiscourseState, processDialogueTurn } from '../src/engine/dialogue';
import { DEFAULT_HORN_RULES } from '../src/engine/generalReasoner';
import { DEFAULT_LEXICON } from '../src/engine/lexicon';
import { ProofCache } from '../src/engine/proof';
import {
  induceMorphoAlgebraicTheory,
  parseOpenArabicClause,
  parseOpenArabicEpisodes,
} from '../src/engine/universalArabicTheoryEngine';
import {
  computeStructuralAnalogy,
  evaluateCounterfactualIntervention,
  planToAchieveGoal,
} from '../src/engine/universalArabicTransferPlanner';

test('1. Open Arabic Nahw+Sarf parser decomposes VSO, derived forms, and negated clauses with zero hardcode', () => {
  const a1 = parseOpenArabicClause('علّم المعلم الطالب', 'A1');
  assert.ok(a1, 'Must parse Form II VSO clause');
  assert.equal(a1.root, 'ع-ل-م');
  assert.equal(a1.form, 'II');
  assert.deepEqual(a1.args, ['المعلم', 'الطالب']);
  assert.equal(a1.polarity, 'POSITIVE');

  const a2 = parseOpenArabicClause('درّب القائد الجندي', 'A2');
  assert.ok(a2, 'Must parse unseen Form II root د-ر-ب');
  assert.equal(a2.root, 'د-ر-ب');
  assert.equal(a2.form, 'II');
  assert.deepEqual(a2.args, ['القائد', 'الجندي']);

  const a3 = parseOpenArabicClause('لم يحترق الحجر', 'A3');
  assert.ok(a3, 'Must parse negated Form VIII jussive clause');
  assert.equal(a3.root, 'ح-ر-ق');
  assert.equal(a3.form, 'VIII');
  assert.equal(a3.polarity, 'NEGATIVE');
  assert.deepEqual(a3.args, ['الحجر']);

  const eps = parseOpenArabicEpisodes(
    'علّم المعلم الطالب. تعلّم الطالب. درّب القائد الجندي. تدرّب الجندي.',
    1
  );
  assert.equal(eps.length, 2, 'Algebraic component segmentation must separate the two episodes automatically');
});

test('2. Second-order root-polymorphic meta-law induction + zero-shot generalization to unseen root ن-ظ-ف', async () => {
  const report = induceMorphoAlgebraicTheory({
    rawInputText: 'علّم المعلم الطالب. تعلّم الطالب. درّب القائد الجندي. تدرّب الجندي.',
    stepStamp: 1,
  });

  assert.equal(report.state.rootMetaLaws.length, 1, 'Must induce 1 second-order root-polymorphic meta-law');
  const meta = report.state.rootMetaLaws[0];
  assert.equal(meta.premise.root, '?R');
  assert.equal(meta.premise.form, 'II');
  assert.equal(meta.conclusion.root, '?R');
  assert.equal(meta.conclusion.form, 'V');
  assert.deepEqual(meta.distinctRoots, ['ع-ل-م', 'د-ر-ب']);
  assert.ok(meta.mdlGainBits > 0, `Expected positive MDL gain, got ${meta.mdlGainBits}`);

  // Zero-shot counterfactual on completely UNSEEN root ن-ظ-ف!
  const cf = await evaluateCounterfactualIntervention({
    clause: 'نظّف العامل الغرفة',
    negated: false,
    theoryState: report.state,
    stepStamp: 2,
  });

  assert.equal(cf.status, 'DERIVED');
  assert.ok(cf.certificate?.digest, 'Must mint SHA-256 ProofCertificate');
  const zeroShotHit = cf.consequences.find(
    (c) => c.zeroShotUnseenRoot && c.formalAtom.includes('Φ_V(ن-ظ-ف)')
  );
  assert.ok(zeroShotHit, `Expected zero-shot Form V derivation on unseen root ن-ظ-ف, got: ${JSON.stringify(cf.consequences)}`);
});

test('3. Strict counterexample falsification rejects laws violated by a negated witness', () => {
  const report = induceMorphoAlgebraicTheory({
    rawInputText:
      'أشعل زيد الحطب. احترق الحطب. | أشعل عمر الورق. احترق الورق. | أشعل علي الحجر. لم يحترق الحجر.',
    stepStamp: 1,
  });

  assert.equal(
    report.state.concreteLaws.length,
    0,
    'Law أشعل => احترق MUST NOT be accepted when counterexample أشعل علي الحجر ∧ لم يحترق الحجر exists'
  );
  assert.ok(
    report.state.falsifiedLaws.length >= 1,
    'Must record the falsified candidate law with its counterexample witness'
  );
  assert.ok(report.state.falsifiedLaws[0].falsifiedBy?.includes('الحجر'));
});

test('4. Multi-step causal induction + shortest-path goal planner + counterfactual ablation do(¬P)', async () => {
  const report = induceMorphoAlgebraicTheory({
    rawInputText:
      'أشعل زيد الحطب. احترق الحطب. تصاعد الدخان. أشعل عمر الورق. احترق الورق. تصاعد الدخان.',
    stepStamp: 1,
  });

  assert.equal(report.state.concreteLaws.length, 2, 'Must induce both 1-hop causal links');
  assert.ok(report.compiledIRRules.length === 2, 'Must compile induced laws into canonical IRRuleNodes');

  // Backward/Forward Goal-Directed Planning: how to make smoke rise?
  const plan = await planToAchieveGoal({
    goalClause: 'يتصاعد الدخان',
    theoryState: report.state,
    stepStamp: 2,
  });
  assert.equal(plan.status, 'PLANNED');
  assert.equal(plan.steps.length, 2, 'Must synthesize 2-step causal plan (أشعل → احترق → تصاعد الدخان)');
  assert.ok(plan.certificate?.digest);

  // Honest Epistemic HALT on unreachable goal
  const unreachable = await planToAchieveGoal({
    goalClause: 'سافر المسافر',
    theoryState: report.state,
    stepStamp: 3,
  });
  assert.equal(unreachable.status, 'UNREACHABLE');
  assert.ok(unreachable.missingPreconditionEn);

  // Counterfactual Ablation: what if Zayd had NOT ignited the firewood?
  const ablate = await evaluateCounterfactualIntervention({
    clause: 'أشعل زيد الحطب',
    negated: true,
    theoryState: report.state,
    stepStamp: 4,
  });
  assert.equal(ablate.mode, 'NEGATIVE_ABLATION');
  assert.equal(ablate.status, 'DERIVED');
  assert.ok(
    ablate.consequences.some((c) => c.formalAtom.includes('ح-ر-ق')) &&
      ablate.consequences.some((c) => c.formalAtom.includes('ص-ع-د')),
    `Ablation must identify prevented downstream chain, got: ${JSON.stringify(ablate.consequences)}`
  );
});

test('5. Cross-domain structural isomorphism maps entities & root-wazn functors and transfers labeled analogical hypotheses', async () => {
  const res = await computeStructuralAnalogy({
    sourceText: 'أشعل زيد الحطب. احترق الحطب. تصاعد الدخان.',
    targetText: 'سخّن العامل الماء. غلى الماء.',
    stepStamp: 1,
  });

  assert.equal(res.status, 'MAPPED');
  assert.ok(res.alignmentScore >= 0.75, `Expected strong structural alignment, got ${res.alignmentScore}`);
  assert.ok(res.alignments.some((a) => a.source === 'زيد' && a.target === 'العامل'));
  assert.ok(res.alignments.some((a) => a.source === 'الحطب' && a.target === 'الماء'));
  assert.equal(res.predictions.length, 1, 'Must transfer the 3rd downstream causal step');
  assert.equal(res.predictions[0].epistemicStatus, 'ANALOGICAL_HYPOTHESIS');
  assert.ok(res.certificate?.digest);
});

test('6. End-to-end dialogue pipeline persists induced theory and executes zero-shot counterfactual & goal plan', async () => {
  const corpus = buildDictionaryEnrichedCorpus(DEFAULT_LEXICON);
  const proofCache = new ProofCache();
  let state = createInitialDiscourseState();
  const noopCommit = () => ({ updatedFacts: [] });

  const t1 = await processDialogueTurn({
    userInput: 'استنتج القوانين: علّم المعلم الطالب. تعلّم الطالب. درّب القائد الجندي. تدرّب الجندي.',
    state,
    corpus,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    proofCache,
    onCommitVerifiedRun: noopCommit,
  });
  assert.equal(t1.assistantMessage.status, 'VERIFIED');
  assert.equal(t1.assistantMessage.universalTheoryCard?.kind, 'THEORY_INDUCTION');
  assert.ok(t1.assistantMessage.proofCertificate?.digest);
  state = t1.nextState;

  // Next turn: zero-shot counterfactual on unseen root ن-ظ-ف
  const t2 = await processDialogueTurn({
    userInput: 'ماذا لو نظّف العامل الغرفة؟',
    state,
    corpus,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    proofCache,
    onCommitVerifiedRun: noopCommit,
  });
  assert.equal(t2.assistantMessage.status, 'DEDUCED');
  assert.equal(t2.assistantMessage.universalTheoryCard?.kind, 'COUNTERFACTUAL');
  assert.ok(t2.assistantMessage.text.includes('ن-ظ-ف') || t2.assistantMessage.text.includes('الغرفة'));

  // Next turn: goal-directed backward plan on unseen root ن-ظ-ف using induced meta-law!
  const t3 = await processDialogueTurn({
    userInput: 'كيف تتنظّف الغرفة؟',
    state,
    corpus,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    proofCache,
    onCommitVerifiedRun: noopCommit,
  });
  assert.equal(t3.assistantMessage.status, 'DEDUCED');
  assert.equal(t3.assistantMessage.universalTheoryCard?.kind, 'GOAL_PLAN');
  assert.ok(
    t3.assistantMessage.universalTheoryCard.result.steps[0]?.isZeroShotMetaLaw,
    'Goal planner must instantiate the induced root-polymorphic meta-law zero-shot on unseen root ن-ظ-ف'
  );
});

test('7. Pure Arabic sarf nominal state parser derives roots for positive and negated state properties', () => {
  const s1 = parseOpenArabicClause('الحطب جاف', 'S1');
  assert.ok(s1, 'Must parse الحطب جاف');
  assert.equal(s1.slot, 'state_property');
  assert.equal(s1.root, 'ج-ف-ف');
  assert.equal(s1.polarity, 'POSITIVE');
  assert.deepEqual(s1.args, ['الحطب']);

  const s2 = parseOpenArabicClause('الحجر رطب', 'S2');
  assert.ok(s2, 'Must parse الحجر رطب as nominal state_property rather than Form I verb');
  assert.equal(s2.slot, 'state_property');
  assert.equal(s2.root, 'ر-ط-ب');
  assert.equal(s2.polarity, 'POSITIVE');
  assert.deepEqual(s2.args, ['الحجر']);

  const s3 = parseOpenArabicClause('الحجر ليس جافاً', 'S3');
  assert.ok(s3, 'Must parse negated nominal state with accusative tanwin');
  assert.equal(s3.slot, 'state_property');
  assert.equal(s3.root, 'ج-ف-ف');
  assert.equal(s3.polarity, 'NEGATIVE');
  assert.deepEqual(s3.args, ['الحجر']);
});

test('8. Counterexample-driven Popper-Lakatos refinement upgrades contradicted naive law into REFINED conjunctive law', () => {
  const report = induceMorphoAlgebraicTheory({
    rawInputText:
      'الحطب جاف. أشعل زيد الحطب. احترق الحطب. | الورق جاف. أشعل عمر الورق. احترق الورق. | الحجر رطب. أشعل علي الحجر. لم يحترق الحجر.',
    stepStamp: 1,
  });

  assert.equal(report.state.falsifiedLaws.length, 0, 'Counterexample must be fully resolved by the discovered guard');
  assert.equal(report.state.concreteLaws.length, 1, 'Must emit exactly 1 refined conjunctive law');
  const refined = report.state.concreteLaws[0];
  assert.equal(refined.status, 'REFINED');
  assert.equal(refined.counterexampleCount, 0);
  assert.ok(refined.guards && refined.guards.length === 1, 'Must attach discovered guard');
  assert.equal(refined.guards[0].polarity, 'POSITIVE');
  assert.equal(refined.guards[0].pattern.root, 'ج-ف-ف');
  assert.ok(refined.formalNotation.includes('Φ_STATE(ج-ف-ف)(?y)'));
  assert.ok(refined.resolvedCounterexample?.includes('الحجر'));
  assert.equal(
    report.compiledIRRules[0]?.premises.length,
    2,
    'Compiled IRRuleNode must carry both the action premise and the conjunctive guard premise'
  );
});

test('9. Multi-turn latent condition abduction (π1) upgrades cleanly when user supplies properties in Turn 2', async () => {
  const corpus = buildDictionaryEnrichedCorpus(DEFAULT_LEXICON);
  const proofCache = new ProofCache();
  let state = createInitialDiscourseState();
  const noopCommit = () => ({ updatedFacts: [] });

  // Turn 1: No properties given yet -> naive law falsified + latent π1(?y) abduced!
  const t1 = await processDialogueTurn({
    userInput:
      'استقرئ القوانين: أشعل زيد الحطب. احترق الحطب. | أشعل عمر الورق. احترق الورق. | أشعل علي الحجر. لم يحترق الحجر.',
    state,
    corpus,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    proofCache,
    onCommitVerifiedRun: noopCommit,
  });
  assert.equal(t1.assistantMessage.status, 'HALTED');
  assert.equal(t1.assistantMessage.universalTheoryCard?.kind, 'THEORY_INDUCTION');
  const latentList = t1.assistantMessage.universalTheoryCard.latentHypotheses ?? [];
  assert.equal(latentList.length, 1, 'Must abduce latent condition π1 separating {الحطب, الورق} from {الحجر}');
  assert.deepEqual(latentList[0].positiveEntities, ['الحطب', 'الورق']);
  assert.deepEqual(latentList[0].counterexampleEntities, ['الحجر']);
  state = t1.nextState;

  // Turn 2: Natural Arabic property reply (NO command prefix needed!) upgrades π1 -> REFINED law!
  const t2 = await processDialogueTurn({
    userInput: 'الحطب جاف. الورق جاف. الحجر رطب.',
    state,
    corpus,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    proofCache,
    onCommitVerifiedRun: noopCommit,
  });
  assert.equal(t2.assistantMessage.status, 'VERIFIED');
  assert.equal(t2.assistantMessage.universalTheoryCard?.kind, 'THEORY_INDUCTION');
  const laws = t2.assistantMessage.universalTheoryCard.concreteLaws;
  assert.equal(laws.length, 1, 'Turn 2 properties must resolve π1 into a verified REFINED law');
  assert.equal(laws[0].status, 'REFINED');
  assert.equal(laws[0].guards?.[0]?.pattern.root, 'ج-ف-ف');
  assert.equal(t2.assistantMessage.universalTheoryCard.latentHypotheses?.length ?? 0, 0);
});

test('10. Guard-aware counterfactuals block false derivations, allow multi-clause state overrides, and conjunctive planner emits guards', async () => {
  const report = induceMorphoAlgebraicTheory({
    rawInputText:
      'الحطب جاف. أشعل زيد الحطب. احترق الحطب. | الورق جاف. أشعل عمر الورق. احترق الورق. | الحجر رطب. أشعل علي الحجر. لم يحترق الحجر.',
    stepStamp: 1,
  });

  // A) Counterfactual on wet stone: MUST block false احترق الحجر and report missing guard جاف(الحجر)!
  const cfBlocked = await evaluateCounterfactualIntervention({
    clause: 'أشعل زيد الحجر',
    negated: false,
    theoryState: report.state,
    stepStamp: 2,
  });
  assert.ok(
    !cfBlocked.consequences.some((c) => c.formalAtom.includes('ح-ر-ق')),
    'Must NOT falsely derive احترق الحجر when الحجر is رطب (not جاف)'
  );
  assert.ok(
    cfBlocked.blockedByGuards && cfBlocked.blockedByGuards.length === 1,
    'Must explicitly report the unsatisfied contextual guard'
  );
  assert.ok(cfBlocked.blockedByGuards[0].guardFormal.includes('ج-ف-ف'));

  // B) Multi-clause counterfactual overriding stone state: `الحجر جاف وأشعل زيد الحجر` -> derives احترق الحجر!
  const cfOverride = await evaluateCounterfactualIntervention({
    clause: 'الحجر جاف وأشعل زيد الحجر',
    negated: false,
    theoryState: report.state,
    stepStamp: 3,
  });
  assert.equal(cfOverride.status, 'DERIVED');
  assert.ok(
    cfOverride.consequences.some((c) => c.formalAtom.includes('Φ_VIII(ح-ر-ق)(الحجر)')),
    `Multi-clause override must satisfy guard and derive احترق الحجر, got: ${JSON.stringify(cfOverride.consequences)}`
  );

  // C) Conjunctive Goal Planner: `يحترق الخشب` must output BOTH guard `الخشب جاف` AND action `أشعل(?فاعل, الخشب)`!
  const plan = await planToAchieveGoal({
    goalClause: 'يحترق الخشب',
    theoryState: report.state,
    stepStamp: 4,
  });
  assert.equal(plan.status, 'PLANNED');
  assert.equal(plan.steps.length, 1);
  assert.ok(
    plan.steps[0].requiredGuardsAr?.some((g) => g.includes('الخشب') && g.includes('جاف')),
    `Plan step must include conjunctive guard الخشب جاف, got: ${JSON.stringify(plan.steps[0])}`
  );
  assert.ok(plan.steps[0].actionArabic.includes('الخشب'));
});

test('11. Non-sequential backtracking subgraph isomorphism aligns scrambled target clauses and transfers unmapped causal edges', async () => {
  const res = await computeStructuralAnalogy({
    sourceText: 'أشعل زيد الحطب. احترق الحطب. تصاعد الدخان.',
    // Target clauses intentionally reversed (Form VII result BEFORE Form I cause)!
    targetText: 'انكسر الزجاج. كسر عمرو الزجاج.',
    stepStamp: 1,
  });

  assert.equal(res.status, 'MAPPED');
  assert.ok(res.alignmentScore >= 0.8, `Expected strong subgraph alignment, got ${res.alignmentScore}`);
  assert.ok(
    res.alignments.some((a) => a.source === 'الحطب' && a.target === 'الزجاج'),
    `Must preserve shared-entity join الحطب ↔ الزجاج across scrambled clauses, got: ${JSON.stringify(res.alignments)}`
  );
  assert.ok(
    res.alignments.some((a) => a.source === 'زيد' && a.target === 'عمرو'),
    'Must map agent زيد ↔ عمرو'
  );
  assert.equal(res.predictions.length, 1, 'Must lift unmapped 3rd clause تصاعد الدخان');
  assert.equal(res.predictions[0].epistemicStatus, 'ANALOGICAL_HYPOTHESIS');
});

