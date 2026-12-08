import test from 'node:test';
import assert from 'node:assert/strict';
import { VerifiedFactStore } from './factStore';
import { computeInferenceClosure, DEFAULT_HORN_RULES } from './generalReasoner';
import { DEFAULT_LEXICON } from './lexicon';
import { ProofCache, runVerificationPipeline } from './proof';
import {
  compileArabicConditionalRule,
  compileVisualRule,
  exportRulePackJson,
  importRulePackJson,
} from './ruleCompiler';
import { compileEnglishToArabicIR, runUxBridgePipeline } from './uxBridge';

test('Arabic Conditional Parser compiles إِذَا ضَرَبَ X Y فَإِنَّهُ أَذَى X Y, seals SHA-256, and forward-chains', async () => {
  const res = await compileArabicConditionalRule(
    'إِذَا ضَرَبَ X Y فَإِنَّهُ أَذَى X Y',
    DEFAULT_HORN_RULES,
    DEFAULT_LEXICON
  );

  assert.equal(res.status, 'ACCEPTED');
  assert.ok(res.rule);
  assert.equal(res.rule.premiseRoot, 'ض-ر-ب');
  assert.equal(res.rule.consequentRoot, 'أ-ذ-ى');
  assert.equal(res.rule.kind, 'implication');
  assert.equal(res.rule.source, 'arabic_conditional');
  assert.match(res.rule.ruleHash ?? '', /^[a-f0-9]{64}$/);

  // Verify the compiled rule immediately derives self-verified أَذَتْ سَلْمَى مُوسَى
  const cache = new ProofCache();
  const store = new VerifiedFactStore();
  const run = await runVerificationPipeline('ضَرَبَتْ مُوسَى سَلْمَى', DEFAULT_LEXICON, cache);
  store.commit(run);

  const closure = await computeInferenceClosure(
    store.getAll(),
    [...DEFAULT_HORN_RULES, res.rule],
    DEFAULT_LEXICON
  );

  const harmed = closure.derivedFacts.find((d) => d.verbRoot === 'أ-ذ-ى');
  assert.ok(harmed, 'Expected forward chaining to derive أ-ذ-ى fact');
  assert.equal(harmed.sentence, 'أَذَتْ سَلْمَى مُوسَى');
  assert.equal(harmed.selfVerified, true);
  assert.match(harmed.derivationHash, /^[a-f0-9]{64}$/);
});

test('Consistency & Cycle Gatekeeper rejects cycles, multi-hop loops, contradictions, and duplicates', async () => {
  // 1. Direct 2-node cycle against R1 (ك-ت-ب ⇒ ع-ل-م)
  const cycleRes = await compileArabicConditionalRule(
    'إِذَا عَلِمَ X Y فَإِنَّهُ كَتَبَ X Y',
    DEFAULT_HORN_RULES,
    DEFAULT_LEXICON
  );
  assert.equal(cycleRes.status, 'REJECTED_CYCLE');
  assert.ok(cycleRes.cyclePath && cycleRes.cyclePath.length >= 3);

  // 2. Multi-hop 3-node cycle against R3 (ط-ل-ب ⇒ د-ر-س) + R2 (د-ر-س ⇒ ع-ل-م)
  const multiCycle = await compileVisualRule(
    { premiseRoot: 'ع-ل-م', consequentRoot: 'ط-ل-ب', binding: 'direct' },
    DEFAULT_HORN_RULES,
    DEFAULT_LEXICON
  );
  assert.equal(multiCycle.status, 'REJECTED_CYCLE');

  // 3. Semantic contradiction (س-ل-م peace ⊥ أ-ذ-ى harm)
  const contraRes = await compileArabicConditionalRule(
    'إِذَا سَلَمَ X Y فَإِنَّهُ أَذَى X Y',
    DEFAULT_HORN_RULES,
    DEFAULT_LEXICON
  );
  assert.equal(contraRes.status, 'REJECTED_CONTRADICTION');

  // 4. Duplicate rule of R1
  const dupRes = await compileArabicConditionalRule(
    'إِذَا كَتَبَ X Y فَإِنَّهُ عَلِمَ X Y',
    DEFAULT_HORN_RULES,
    DEFAULT_LEXICON
  );
  assert.equal(dupRes.status, 'REJECTED_DUPLICATE');
});

test('Visual Rule Builder supports transitive (X,Y)&(Y,Z)->(X,Z) and JSON Rule Pack Import catches intra-pack cycles', async () => {
  const transRes = await compileVisualRule(
    {
      premiseRoot: 'ض-ر-ب',
      secondPremiseRoot: 'ض-ر-ب',
      consequentRoot: 'أ-ذ-ى',
      binding: 'transitive',
      name: 'Transitive Strike Harm',
    },
    DEFAULT_HORN_RULES,
    DEFAULT_LEXICON
  );
  assert.equal(transRes.status, 'ACCEPTED');
  assert.ok(transRes.rule);
  assert.equal(transRes.rule.kind, 'transitive_chain');

  // Export valid rules to JSON and verify structure
  const exported = exportRulePackJson([...DEFAULT_HORN_RULES, transRes.rule]);
  assert.ok(exported.includes('Transitive Strike Harm'));

  // Import a JSON pack containing 1 valid rule + 1 intra-pack cycle + 1 contradiction
  const packJson = JSON.stringify([
    {
      name: 'Split entails Know',
      kind: 'implication',
      premiseRoot: 'ف-ل-ق',
      consequentRoot: 'ع-ل-م',
    },
    {
      name: 'Intra-pack Cycle (Know entails Split)',
      kind: 'implication',
      premiseRoot: 'ع-ل-م',
      consequentRoot: 'ف-ل-ق',
    },
    {
      name: 'Contradiction (Peace entails Strike)',
      kind: 'implication',
      premiseRoot: 'س-ل-م',
      consequentRoot: 'ض-ر-ب',
    },
  ]);

  const imported = await importRulePackJson(packJson, DEFAULT_HORN_RULES, DEFAULT_LEXICON);
  assert.equal(imported.accepted.length, 1);
  assert.equal(imported.accepted[0].premiseRoot, 'ف-ل-ق');
  assert.equal(imported.rejected.length, 2);
  assert.equal(imported.rejected[0].status, 'REJECTED_CYCLE');
  assert.equal(imported.rejected[1].status, 'REJECTED_CONTRADICTION');
});

test('UX Bridge Ingress compiles English SVO & Wh-questions into lossless vocalized Arabic IR', () => {
  const s1 = compileEnglishToArabicIR('Salma struck Musa', DEFAULT_LEXICON);
  assert.equal(s1.ok, true);
  assert.equal(s1.intent, 'STATEMENT');
  assert.equal(s1.arabicIR, 'ضَرَبَتْ سَلْمَى مُوسَى');

  const s2 = compileEnglishToArabicIR('The student wrote the lesson', DEFAULT_LEXICON);
  assert.equal(s2.ok, true);
  assert.equal(s2.arabicIR, 'كَتَبَ الطَّالِبُ الدَّرْسَ');

  const q1 = compileEnglishToArabicIR('Who struck Musa?', DEFAULT_LEXICON);
  assert.equal(q1.ok, true);
  assert.equal(q1.intent, 'QUESTION');
  assert.equal(q1.arabicIR, 'مَنْ ضَرَبَ مُوسَى؟');

  const q2 = compileEnglishToArabicIR('What did the student write?', DEFAULT_LEXICON);
  assert.equal(q2.ok, true);
  assert.equal(q2.arabicIR, 'مَاذَا كَتَبَ الطَّالِبُ؟');

  const q3 = compileEnglishToArabicIR('Who knows the lesson?', DEFAULT_LEXICON);
  assert.equal(q3.ok, true);
  assert.equal(q3.arabicIR, 'مَنْ عَلِمَ الدَّرْسَ؟');

  const q4 = compileEnglishToArabicIR('Does the student know the lesson?', DEFAULT_LEXICON);
  assert.equal(q4.ok, true);
  assert.equal(q4.arabicIR, 'هَلْ عَلِمَ الطَّالِبُ الدَّرْسَ؟');
});

test('UX Bridge end-to-end executes purely through Arabic Core & reflects dynamic Arabic Horn rules in English', async () => {
  const cache = new ProofCache();
  const store = new VerifiedFactStore();

  const commitFn = (run: Awaited<ReturnType<typeof runVerificationPipeline>>) => {
    const out = store.commit(run);
    return {
      committedFact: out.fact,
      updatedFacts: store.getAll(),
    };
  };

  // 1. Ingest "Salma struck Musa" -> Arabic core verifies & commits
  const r1 = await runUxBridgePipeline({
    englishInput: 'Salma struck Musa',
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: store.getAll(),
    rules: DEFAULT_HORN_RULES,
    onCommitVerifiedRun: commitFn,
  });
  assert.equal(r1.egress.status, 'VERIFIED');
  assert.equal(r1.egress.arabicCoreOutput, 'ضَرَبَتْ سَلْمَى مُوسَى');
  assert.match(r1.egress.proofHash ?? '', /^[a-f0-9]{64}$/);

  // 2. Ingest "The student wrote the lesson" -> entails "The student knows the lesson" via R1
  const r2 = await runUxBridgePipeline({
    englishInput: 'The student wrote the lesson',
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: store.getAll(),
    rules: DEFAULT_HORN_RULES,
    onCommitVerifiedRun: commitFn,
  });
  assert.equal(r2.egress.status, 'VERIFIED');
  assert.equal(r2.egress.arabicCoreOutput, 'كَتَبَ الطَّالِبُ الدَّرْسَ');
  assert.ok(
    r2.egress.entailedSummaries.some((e) => e.arabicSentence === 'عَلِمَ الطَّالِبُ الدَّرْسَ')
  );

  // 3. Query "Who knows the lesson?" -> Multi-hop deduction via R1 in Arabic core -> English Egress
  const qKnows = await runUxBridgePipeline({
    englishInput: 'Who knows the lesson?',
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: store.getAll(),
    rules: DEFAULT_HORN_RULES,
  });
  assert.equal(qKnows.egress.status, 'DEDUCED');
  assert.equal(qKnows.egress.arabicCoreOutput, 'عَلِمَ الطَّالِبُ الدَّرْسَ');
  assert.ok(qKnows.egress.englishAnswer.toLowerCase().includes('the student'));
  assert.deepEqual(qKnows.egress.appliedRuleIds, ['R1']);
  assert.match(qKnows.egress.proofHash ?? '', /^[a-f0-9]{64}$/);

  // 4. Add dynamic Arabic rule "إِذَا ضَرَبَ X Y فَإِنَّهُ أَذَى X Y" -> now "Who harmed Musa?" works in English!
  const harmRule = await compileArabicConditionalRule(
    'إِذَا ضَرَبَ X Y فَإِنَّهُ أَذَى X Y',
    DEFAULT_HORN_RULES,
    DEFAULT_LEXICON
  );
  assert.equal(harmRule.status, 'ACCEPTED');
  const activeRules = [...DEFAULT_HORN_RULES, harmRule.rule!];

  const qHarmed = await runUxBridgePipeline({
    englishInput: 'Who harmed Musa?',
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: store.getAll(),
    rules: activeRules,
  });
  assert.equal(qHarmed.egress.status, 'DEDUCED');
  assert.equal(qHarmed.egress.arabicCoreOutput, 'أَذَتْ سَلْمَى مُوسَى');
  assert.ok(qHarmed.egress.englishAnswer.includes('Salma'));
  assert.match(qHarmed.egress.proofHash ?? '', /^[a-f0-9]{64}$/);
});
