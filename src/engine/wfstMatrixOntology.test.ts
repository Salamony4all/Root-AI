import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_LEXICON } from './lexicon';
import { DEFAULT_HORN_RULES } from './generalReasoner';
import { sealRuleList } from './ruleCompiler';
import { ProofCache } from './proof';
import { VerifiedFactStore } from './factStore';
import { fstAnalyze, fstGenerate, verifyFstRoundTrip } from './fstMorphology';
import {
  formatBitmaskBinary,
  getAllowedFormsForRoot,
  getBlockedFormsForRoot,
  isFormAllowedForRoot,
} from './rootMatrix';
import {
  checkOntologyOpposition,
  compileOntologyToHornRules,
  DEFAULT_ARABIC_ONTOLOGY,
  exportOntologyJson,
  getSubsumptionChain,
  importOntologyJson,
} from './arabicOntology';
import { generateTreeOfWords } from './branchGenerator';
import { createInitialDiscourseState, processDialogueTurn } from './dialogue';

test('fstMorphology.ts: Bidirectional FST round-trip invariant analyze(generate(r, m)) === (r, m) passes 100%', async () => {
  const report = await verifyFstRoundTrip(DEFAULT_LEXICON);
  const failed = report.cases.filter((c) => !c.recovered);
  assert.equal(
    failed.length,
    0,
    `Expected 0 FST round-trip failures, got: ${JSON.stringify(failed)}`
  );
  assert.equal(report.allPassed, true);
  assert.equal(report.passedCases, report.totalCases);
  assert.match(report.reportSha256, /^[0-9a-f]{64}$/);

  // Explicit hollow & cliticized round-trip verification
  const qala = fstGenerate({
    root: 'ق-و-ل',
    form: 'I',
    slot: 'past_active_3ms',
    corpus: DEFAULT_LEXICON,
  });
  assert.equal(qala.surface, 'قَالَ');
  assert.ok(qala.phonologyRules.some((r) => r.ruleId === 'ILAL_HOLLOW_PAST_ALIF'));
  const qalaUp = fstAnalyze(qala.surface, DEFAULT_LEXICON);
  assert.ok(qalaUp.some((a) => a.root === 'ق-و-ل' && a.form === 'I'));

  const wakatabahu = fstGenerate({
    root: 'ك-ت-ب',
    form: 'I',
    slot: 'past_active_3ms',
    clitics: { proclitics: ['وَ'], enclitic: 'هُ' },
    corpus: DEFAULT_LEXICON,
  });
  assert.equal(wakatabahu.surface, 'وَكَتَبَهُ');
  const cliticUp = fstAnalyze(wakatabahu.surface, DEFAULT_LEXICON);
  assert.ok(
    cliticUp.some(
      (a) =>
        a.root === 'ك-ت-ب' &&
        a.clitics.proclitics.some((p) => p.surface === 'وَ') &&
        a.clitics.enclitic?.surface === 'هُ'
    )
  );
});

test('rootMatrix.ts & branchGenerator.ts: 10-bit Root Compatibility Bitmask blocks non-existent forms before Tropical scoring', async () => {
  const allowedKtb = getAllowedFormsForRoot('ك-ت-ب');
  const blockedKtb = getBlockedFormsForRoot('ك-ت-ب');
  assert.deepEqual(allowedKtb, ['I', 'II', 'III', 'IV', 'VI', 'VIII', 'X']);
  assert.deepEqual(blockedKtb, ['V', 'VII', 'IX']);
  assert.equal(isFormAllowedForRoot('ك-ت-ب', 'VII'), false);
  assert.equal(isFormAllowedForRoot('ك-ت-ب', 'VIII'), true);
  assert.equal(isFormAllowedForRoot('ح-م-ر', 'IX'), true);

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

  assert.equal(res.tree.formBitmaskBinary, formatBitmaskBinary(res.tree.formBitmask));
  assert.equal(res.tree.bitmaskBlockedCount, 3);
  const blockedBranches = res.tree.branches.filter((b) => b.status === 'BITMASK_BLOCKED');
  assert.equal(blockedBranches.length, 3);
  assert.ok(blockedBranches.every((b) => b.cost === Infinity && /BITMASK_BLOCKED/.test(b.pruneReason ?? '')));

  // Explicitly requesting a disallowed form (Form VII on ك-ت-ب) must block it BEFORE Tropical scoring
  const illegalFormRes = await generateTreeOfWords({
    goal: 'VERIFY_CLAUSE',
    root: 'ك-ت-ب',
    verbForm: 'VII',
    subjectArabic: 'الطَّالِبُ',
    subjectGender: 'M',
    objectArabic: 'الدَّرْسَ',
    corpus: DEFAULT_LEXICON,
    rules,
  });
  assert.equal(illegalFormRes.tree.survivedCount, 0);
  assert.equal(illegalFormRes.tree.winnerBranchId, null);
  const activeBranch = illegalFormRes.tree.branches.find((b) => b.role === 'ACTION_ACTIVE');
  assert.equal(activeBranch?.status, 'BITMASK_BLOCKED');
});

test('arabicOntology.ts: subsumption chains, Datalog Horn auto-compilation, JSON round-trip, and OPPOSES contradiction guard', async () => {
  assert.deepEqual(getSubsumptionChain('الطَّالِبُ'), ['طَالِب', 'إِنْسَان', 'كَائِن']);
  assert.deepEqual(getSubsumptionChain('الدَّرْسَ'), ['دَرْس', 'عِلْم', 'مَعْرِفَة']);
  assert.deepEqual(getSubsumptionChain('مَسْقَطَ'), ['مَسْقَط', 'مَدِينَة', 'مَكَان']);

  const sealedDefaults = await sealRuleList(DEFAULT_HORN_RULES);
  const compiled = await compileOntologyToHornRules(DEFAULT_ARABIC_ONTOLOGY, sealedDefaults);
  assert.ok(compiled.length > sealedDefaults.length);
  assert.ok(compiled.some((r) => r.source === 'ontology' && r.premiseRoot === 'ض-ر-ب' && r.consequentRoot === 'أ-ذ-ى'));
  assert.ok(compiled.some((r) => r.source === 'ontology' && r.premiseRoot === 'ب-ي-ع' && r.consequentRoot === 'م-ل-ك'));
  assert.ok(compiled.some((r) => r.source === 'ontology' && r.premiseRoot === 'ق-ر-أ' && r.consequentRoot === 'ف-ه-م'));

  // JSON Export / Import round-trip
  const exported = exportOntologyJson(DEFAULT_ARABIC_ONTOLOGY);
  const reimported = importOntologyJson(exported);
  assert.equal(reimported.valid, true);
  assert.equal(reimported.ontology?.subsumptions.length, DEFAULT_ARABIC_ONTOLOGY.subsumptions.length);
  assert.equal(reimported.ontology?.verbBridges.length, DEFAULT_ARABIC_ONTOLOGY.verbBridges.length);

  const badImport = importOntologyJson('{"bad": true}');
  assert.equal(badImport.valid, false);
});

test('dialogue.ts E2E: ontology jumps attach to 5-stage trace and OPPOSES triggers HALT on conflicting root assertion', async () => {
  const store = new VerifiedFactStore();
  const cache = new ProofCache();
  const sealedDefaults = await sealRuleList(DEFAULT_HORN_RULES);
  const rules = await compileOntologyToHornRules(DEFAULT_ARABIC_ONTOLOGY, sealedDefaults);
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

  // Turn 1: "The student wrote the lesson" -> surfaces IS_A ⊑ and ENTAILS → jumps
  const t1 = await processDialogueTurn({
    userInput: 'The student wrote the lesson',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: store.getAll(),
    rules,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    onCommitVerifiedRun: onCommit,
  });
  state = t1.nextState;

  const jumps1 = t1.assistantMessage.thinkingTrace?.ontologyJumps ?? [];
  assert.ok(
    jumps1.some((j) => j.kind === 'IS_A_SUBSUMPTION' && j.label.includes('طَالِب ⊑ إِنْسَان ⊑ كَائِن')),
    'Expected طَالِب ⊑ إِنْسَان ⊑ كَائِن in Stage 3 ontology jumps'
  );
  assert.ok(
    jumps1.some((j) => j.kind === 'ENTAILS' && j.from === 'ك-ت-ب' && j.to === 'ع-ل-م'),
    'Expected ك-ت-ب → ع-ل-م ENTAILS jump'
  );

  // Turn 2: Assert ضَرَبَ الطَّالِبُ عِيسَى (which entails أ-ذ-ى)
  const t2 = await processDialogueTurn({
    userInput: 'ضَرَبَ الطَّالِبُ عِيسَى',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: store.getAll(),
    rules,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    onCommitVerifiedRun: onCommit,
  });
  state = t2.nextState;
  assert.equal(t2.assistantMessage.status, 'VERIFIED');
  const countBeforeOpp = store.getAll().length;

  // Verify checkOntologyOpposition directly
  const opp = checkOntologyOpposition({
    newVerbRoot: 'س-ل-م',
    subjectArabic: 'الطَّالِبُ',
    objectArabic: 'عِيسَى',
    existingFacts: store.getAll(),
    ontology: DEFAULT_ARABIC_ONTOLOGY,
  });
  assert.ok(opp, 'Expected س-ل-م to oppose ض-ر-ب via transitive أ-ذ-ى');
  assert.equal(opp.bridge.id, 'ONT-O1');

  // Turn 3: Assert سَلِمَ الطَّالِبُ عِيسَى -> MUST HALT via ONTOLOGY OPPOSES GUARD
  const t3 = await processDialogueTurn({
    userInput: 'سَلِمَ الطَّالِبُ عِيسَى',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: store.getAll(),
    rules,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    onCommitVerifiedRun: onCommit,
  });
  assert.equal(t3.assistantMessage.status, 'HALTED');
  assert.match(t3.assistantMessage.text, /ONTOLOGY OPPOSES HALT/i);
  assert.equal(store.getAll().length, countBeforeOpp, 'Conflicting fact must NOT be committed');
  assert.ok(
    t3.assistantMessage.thinkingTrace?.ontologyJumps?.some(
      (j) => j.kind === 'OPPOSES' && j.halted === true
    ),
    'Expected halted OPPOSES jump in trace'
  );
});
