import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeArabicFourPillars,
  ARABIC_FOUR_PILLAR_RULES,
  computeArabicRuleCoverageLedger,
  optimizeArabicFluencyAlgebraically,
} from '../src/engine/arabicFourPillarRules';
import {
  harvestArabicRulesFromWeb,
  parseArabicRulesCoverageRequest,
} from '../src/engine/arabicWebRuleHarvester';
import {
  detectUnseenArabicRuleGaps,
  getArabicSlabBaseSnapshot,
  runAutonomousArabicRuleLearningCycle,
} from '../src/engine/arabicAutonomousRuleLearner';
import {
  createInitialDiscourseState,
  processDialogueTurn,
} from '../src/engine/dialogue';
import { DEFAULT_LEXICON } from '../src/engine/lexicon';
import { DEFAULT_ARABIC_ONTOLOGY } from '../src/engine/arabicOntology';
import { ProofCache } from '../src/engine/proof';
import type { BroadWebSearchProvider } from '../src/engine/selfResearch';

const MOCK_ARABIC_WEB_PROVIDER: BroadWebSearchProvider = async ({ query }) => {
  const results = [
    {
      source: 'wikipedia_ar' as const,
      sourceHost: 'ar.wikipedia.org',
      title: 'التمييز في النحو العربي',
      snippet:
        'التمييز اسم نكرة منصوب يوضح إبهام اسم أو جملة قبله في النحو العربي القياسي.',
      url: 'https://ar.wikipedia.org/wiki/تمييز_(نحو)',
    },
    {
      source: 'wikipedia_ar' as const,
      sourceHost: 'ar.wikipedia.org',
      title: 'علم البيان والاستعارة',
      snippet:
        'الاستعارة تشبيه حذف أحد طرفيه وتعد من أرفع أساليب علم البيان في البلاغة العربية.',
      url: 'https://ar.wikipedia.org/wiki/استعارة_(بلاغة)',
    },
    {
      source: 'wikipedia_ar' as const,
      sourceHost: 'ar.wikipedia.org',
      title: 'الإعلال والإبدال في الصرف',
      snippet:
        'الإعلال تغيير يطرأ على حروف العلة بالقلب أو الحذف أو التسكين طلباً للخفة في الميزان الصرفي.',
      url: 'https://ar.wikipedia.org/wiki/إعلال',
    },
    {
      source: 'wikipedia_ar' as const,
      sourceHost: 'ar.wikipedia.org',
      title: 'تنافر الحروف ومخارجها',
      snippet:
        'الفصاحة تشترط خلو الكلمة من تنافر الحروف وتقارب المخارج الحلقية وخلو الكلام من ضعف التأليف.',
      url: 'https://ar.wikipedia.org/wiki/فصاحة',
    },
  ];
  return {
    ok: true,
    query,
    lang: 'ar',
    fetchedAt: '2026-01-01T00:00:00.000Z',
    sourceSha256: 'abc123mocksha256',
    results,
    equivalences: [],
    taxonomy: [],
    relationalTriples: [],
    sourcesQueried: ['wikipedia_ar'],
  };
};

test('Al-Khalil Makharij algebra detects Tanafur al-Huruf (الهعخع) and Tanafur al-Kalimat while scoring eloquent prose high', () => {
  const eloquent = analyzeArabicFourPillars('إنما العلم كالنور يهدي العقول');
  const clashLetters = analyzeArabicFourPillars('تركتها ترعى الهعخع');
  const clashWords = analyzeArabicFourPillars('وليس قرب قبر حرب قبر');

  assert.equal(eloquent.defects.length, 0);
  assert.ok(eloquent.makharij.harmonyScore >= 90, `Expected high harmony, got ${eloquent.makharij.harmonyScore}`);
  assert.ok(eloquent.overallFluencyScore >= 90, `Expected high fluency, got ${eloquent.overallFluencyScore}`);

  assert.ok(clashLetters.makharij.tanafurLetterCount >= 1, 'Should detect throat-letter clash in الهعخع');
  assert.ok(clashLetters.defects.some((d) => d.ruleId === 'FAS-W01'));
  assert.ok(clashLetters.makharij.harmonyScore < eloquent.makharij.harmonyScore);

  assert.ok(clashWords.makharij.tanafurWordClusterCount >= 1, 'Should detect word-cluster clash in قرب قبر حرب قبر');
  assert.ok(clashWords.defects.some((d) => d.ruleId === 'FAS-S01'));
});

test('Sarf algebra enforces Idgham (الأجلل), Al+Tanwin exclusion (العلمٌ), and hollow Ilal (قَوَلَ)', () => {
  const rep = analyzeArabicFourPillars('العلمٌ الأجلل قَوَلَ');
  const defectIds = new Set(rep.defects.map((d) => d.ruleId));
  assert.ok(defectIds.has('SARF-02'), 'Expected Idgham violation SARF-02');
  assert.ok(defectIds.has('SARF-03'), 'Expected Al+Tanwin collision SARF-03');
  assert.ok(defectIds.has('SARF-07'), 'Expected hollow Ilal violation SARF-07');
  assert.ok(defectIds.has('FAS-W02'), 'Expected Qiyas Fasahah defect FAS-W02');
});

test('Nahw algebra catches subject-predicate gender disagreement and mood-governor past-verb clash', () => {
  const genderClash = analyzeArabicFourPillars('الغرفة نظيف والباب مفتوحة');
  assert.ok(genderClash.defects.some((d) => d.ruleId === 'NAHW-05'));
  assert.ok(genderClash.defects.some((d) => d.ruleId === 'FAS-S02'));

  const moodClash = analyzeArabicFourPillars('لم كتب الطالب الدرس');
  assert.ok(moodClash.defects.some((d) => d.ruleId === 'NAHW-04'));
});

test('Balaghah tripartite algebra detects Qasr, Tashbih, Istiarah, Tibaq, Jinas, and Saj', () => {
  const r1 = analyzeArabicFourPillars('إنما العلم كالنور يهدي العقول');
  const ids1 = new Set(r1.balaghahDevices.map((d) => d.ruleId));
  assert.ok(ids1.has('BAL-M02'), 'Expected Qasr (إنما)');
  assert.ok(ids1.has('BAL-B01'), 'Expected Tashbih (كالنور)');
  assert.ok(ids1.has('BAL-B02'), 'Expected Istiarah (يهدي العقول)');

  const r2 = analyzeArabicFourPillars('في العلم نور، وفي الجهل غرور');
  const ids2 = new Set(r2.balaghahDevices.map((d) => d.ruleId));
  assert.ok(ids2.has('BAL-M03'), 'Expected Taqdim (في العلم)');
  assert.ok(ids2.has('BAL-D01'), 'Expected Tibaq (العلم / الجهل)');
  assert.ok(ids2.has('BAL-D02'), 'Expected Saj (نور / غرور)');

  const r3 = analyzeArabicFourPillars('يعلم العالم ما لا يعلم');
  assert.ok(r3.balaghahDevices.some((d) => d.ruleId === 'BAL-D01'), 'Expected Tibaq al-Salb');
  assert.ok(r3.balaghahDevices.some((d) => d.ruleId === 'BAL-D02'), 'Expected Jinas (يعلم / العالم)');
});

test('Emergent Fluency Optimizer repairs Sarf, Nahw, and Fasahah defects and strictly raises score', () => {
  const res = optimizeArabicFluencyAlgebraically('الغرفة نظيف و الأجلل العلم العلم');
  assert.equal(res.changed, true);
  assert.ok(res.optimized.includes('الغرفة نظيفة'), `Expected gender repair, got: ${res.optimized}`);
  assert.ok(res.optimized.includes('والأجلّ'), `Expected Idgham + waw attachment, got: ${res.optimized}`);
  assert.ok(!res.optimized.includes('العلم العلم'), `Expected duplicate collapse, got: ${res.optimized}`);
  assert.ok(res.fluencyDelta > 0, `Expected positive fluency delta, got ${res.fluencyDelta}`);
  assert.ok(res.afterReport.defects.length < res.beforeReport.defects.length);
});

test('Live Web Arabic Rules Harvester extracts, algebraically verifies, seals, and raises coverage', async () => {
  const baseline = computeArabicRuleCoverageLedger([]);
  assert.equal(baseline.totalBuiltInRules, ARABIC_FOUR_PILLAR_RULES.length);
  assert.equal(baseline.totalWebRules, 0);

  const harvest = await harvestArabicRulesFromWeb({
    targetPillar: 'ALL',
    existingWebRules: [],
    searchProvider: MOCK_ARABIC_WEB_PROVIDER,
  });

  assert.equal(harvest.ok, true);
  assert.equal(harvest.newlyAcquiredRules.length, 4);
  assert.ok(harvest.certificate, 'Expected TCB ProofCertificate');
  assert.ok(harvest.coverageAfter.totalWebRules === 4);
  assert.ok(harvest.coverageAfter.overallCoveragePercent > baseline.overallCoveragePercent);

  // Deduplication check on repeated run
  const harvestAgain = await harvestArabicRulesFromWeb({
    targetPillar: 'ALL',
    existingWebRules: harvest.mergedWebRules,
    searchProvider: MOCK_ARABIC_WEB_PROVIDER,
  });
  assert.equal(harvestAgain.newlyAcquiredRules.length, 0);
  assert.equal(harvestAgain.mergedWebRules.length, 4);
});

test('Zero-regex intent parser and processDialogueTurn wire all 4 modes end-to-end with cross-turn persistence', async () => {
  assert.equal(parseArabicRulesCoverageRequest('حلّل فصاحة وبلاغة: إنما العلم نور')?.kind, 'ANALYZE_FOUR_PILLARS');
  assert.equal(parseArabicRulesCoverageRequest('حسّن فصاحة: الغرفة نظيف')?.kind, 'OPTIMIZE_FLUENCY');
  assert.equal(parseArabicRulesCoverageRequest('تغطية القواعد العربية')?.kind, 'COVERAGE_STATUS');
  assert.equal(parseArabicRulesCoverageRequest('وسّع قواعد البلاغة من الويب')?.kind, 'HARVEST_WEB_RULES');

  const proofCache = new ProofCache();
  let state = createInitialDiscourseState();

  const noopCommit = () => ({ updatedFacts: [] });

  // Turn 1: Analyze eloquent Arabic sentence
  const t1 = await processDialogueTurn({
    userInput: 'حلّل فصاحة وبلاغة: إنما العلم كالنور يهدي العقول',
    state,
    corpus: DEFAULT_LEXICON,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    facts: [],
    rules: [],
    proofCache,
    onCommitVerifiedRun: noopCommit,
  });
  state = t1.nextState;
  assert.equal(t1.assistantMessage.arabicRulesCoverageCard?.kind, 'ANALYSIS');
  assert.equal(t1.assistantMessage.arabicText, undefined, 'Arabic prompt must not duplicate arabicText header');
  assert.ok(t1.assistantMessage.proofCertificate);

  // Turn 2: Harvest Arabic rules from web & persist into situationState.webArabicRules
  const t2 = await processDialogueTurn({
    userInput: 'وسّع قواعد العربية من الويب',
    state,
    corpus: DEFAULT_LEXICON,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    facts: [],
    rules: [],
    proofCache,
    onCommitVerifiedRun: noopCommit,
    broadWebSearchProvider: MOCK_ARABIC_WEB_PROVIDER,
  });
  state = t2.nextState;
  assert.equal(t2.assistantMessage.arabicRulesCoverageCard?.kind, 'WEB_HARVEST');
  assert.equal(state.situationState?.webArabicRules?.length, 4);

  // Turn 3: Check Coverage Ledger reflects persisted web rules
  const t3 = await processDialogueTurn({
    userInput: 'تغطية القواعد العربية',
    state,
    corpus: DEFAULT_LEXICON,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    facts: [],
    rules: [],
    proofCache,
    onCommitVerifiedRun: noopCommit,
  });
  assert.equal(t3.assistantMessage.arabicRulesCoverageCard?.kind, 'COVERAGE_LEDGER');
  if (t3.assistantMessage.arabicRulesCoverageCard?.kind === 'COVERAGE_LEDGER') {
    assert.equal(t3.assistantMessage.arabicRulesCoverageCard.ledger.totalWebRules, 4);
  }
});

test('Slab Base snapshot and zero-regex unseen rule gap detector uncover advanced Classical Arabic phenomena', () => {
  const slab = getArabicSlabBaseSnapshot();
  assert.equal(slab.sarfRules + slab.nahwRules + slab.balaghahRules + slab.fasahahRules, ARABIC_FOUR_PILLAR_RULES.length);
  assert.equal(slab.totalSlabBaseRules, ARABIC_FOUR_PILLAR_RULES.length + slab.phonologyLaws + slab.morphoAlgebraLaws);
  assert.ok(slab.totalSlabBaseRules >= 45, `Expected >=45 slab base rules, got ${slab.totalSlabBaseRules}`);

  const gaps1 = detectUnseenArabicRuleGaps(
    'جاء الطالب مبتسماً وقرأ الدرس قراءةً عميقةً وهو أكثر الناس علماً.',
    []
  );
  const ids1 = new Set(gaps1.map((g) => g.phenomenonId));
  assert.ok(ids1.has('HAL'), 'Expected الحال (HAL) gap detection');
  assert.ok(ids1.has('MAFUL_MUTLAQ'), 'Expected المفعول المطلق (MAFUL_MUTLAQ) gap detection');
  assert.ok(ids1.has('TAMYIZ'), 'Expected التمييز (TAMYIZ) gap detection');

  const gaps2 = detectUnseenArabicRuleGaps(
    'يا طالب حضر الطلاب كلهم إلا طالباً طلباً للعلم في مساجد كُتِبَ فيها الدرس.',
    []
  );
  const ids2 = new Set(gaps2.map((g) => g.phenomenonId));
  assert.ok(ids2.has('NIDA'), 'Expected النداء (NIDA) gap');
  assert.ok(ids2.has('TAWKID_MANAWI'), 'Expected التوكيد المعنوي (TAWKID_MANAWI) gap');
  assert.ok(ids2.has('ISTITHNA'), 'Expected الاستثناء (ISTITHNA) gap');
  assert.ok(ids2.has('MAFUL_LI_AJLIHI'), 'Expected المفعول لأجله (MAFUL_LI_AJLIHI) gap');
  assert.ok(ids2.has('MAMNU_MIN_AL_SARF'), 'Expected الممنوع من الصرف (MAMNU_MIN_AL_SARF) gap');
  assert.ok(ids2.has('PASSIVE_NAIB_FAIL'), 'Expected المبني للمجهول (PASSIVE_NAIB_FAIL) gap');
});

test('Autonomous learning cycle seeds unseen roots, runs FST drills, expands rules from web, and builds Fluency Mastery', async () => {
  const webProvider: BroadWebSearchProvider = async ({ query }) => ({
    ok: true,
    query,
    lang: 'ar',
    fetchedAt: '2026-01-01T00:00:00.000Z',
    sourceSha256: 'auto-cycle-sha',
    results: [
      {
        source: 'wikipedia_ar',
        sourceHost: 'ar.wikipedia.org',
        title: 'المفعول المطلق في النحو العربي',
        snippet:
          'المفعول المطلق مصدر منصوب يذكر بعد فعل من لفظه لتوكيد معناه أو بيان نوعه أو عدده في النحو العربي.',
        url: 'https://ar.wikipedia.org/wiki/مفعول_مطلق',
      },
      {
        source: 'wikipedia_ar',
        sourceHost: 'ar.wikipedia.org',
        title: 'الحال في النحو العربي',
        snippet:
          'الحال وصف فضلة منصوب يبين هيئة صاحبه عند وقوع الفعل ويطابق صاحبه في النوع والعدد.',
        url: 'https://ar.wikipedia.org/wiki/حال_(نحو)',
      },
    ],
    equivalences: [],
    taxonomy: [],
    relationalTriples: [],
    sourcesQueried: ['wikipedia_ar'],
  });

  const cycle = await runAutonomousArabicRuleLearningCycle({
    arabicText: 'جاء الطالب مبتسماً وقرأ الدرس قراءةً عميقةً وهو أكثر الناس علماً.',
    corpus: DEFAULT_LEXICON,
    existingWebRules: [],
    autoResearchEnabled: true,
    searchProvider: webProvider,
  });

  assert.equal(cycle.triggered, true);
  assert.ok(cycle.uncoveredGapsTriggered.length >= 2);
  assert.ok(cycle.newlySeededRoots.length >= 1, 'Expected at least 1 newly seeded Arabic root');
  assert.ok(cycle.newlySeededRoots.some((r) => r.generatedDrills.length >= 2), 'Expected bidirectional FST drills on seeded roots');
  assert.ok(cycle.newlyAcquiredWebRules.length >= 2, `Expected web-expanded rules, got ${cycle.newlyAcquiredWebRules.length}`);
  assert.ok(cycle.coverageAfter.overallCoveragePercent > cycle.coverageBefore.overallCoveragePercent);
  assert.ok(cycle.nextLearningState.cumulativeFluencyMasteryPct >= 70);
  assert.ok(cycle.certificate.digest.length >= 16);
});

test('Zero-manual-trigger processDialogueTurn auto-expands from plain natural Arabic prose and avoids redundant re-expansion', async () => {
  let webCallCount = 0;
  const countingWebProvider: BroadWebSearchProvider = async ({ query }) => {
    webCallCount += 1;
    return {
      ok: true,
      query,
      lang: 'ar',
      fetchedAt: '2026-01-01T00:00:00.000Z',
      sourceSha256: `auto-${webCallCount}`,
      results: [
        {
          source: 'wikipedia_ar',
          sourceHost: 'ar.wikipedia.org',
          title: 'المفعول المطلق والحال في النحو',
          snippet:
            'المفعول المطلق مصدر منصوب يذكر بعد فعل من لفظه لتوكيد معناه أو بيان نوعه في النحو العربي.',
          url: 'https://ar.wikipedia.org/wiki/مفعول_مطلق',
        },
      ],
      equivalences: [],
      taxonomy: [],
      relationalTriples: [],
      sourcesQueried: ['wikipedia_ar'],
    };
  };

  const proofCache = new ProofCache();
  let state = createInitialDiscourseState();
  const noopCommit = () => ({ updatedFacts: [] });

  // Plain natural Arabic utterance — NO manual expansion command prefix!
  const t1 = await processDialogueTurn({
    userInput: 'جاء الطالب مبتسماً وقرأ الدرس قراءةً عميقةً وهو أكثر الناس علماً.',
    state,
    corpus: DEFAULT_LEXICON,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    facts: [],
    rules: [],
    proofCache,
    onCommitVerifiedRun: noopCommit,
    broadWebSearchProvider: countingWebProvider,
  });

  state = t1.nextState;
  assert.equal(
    t1.assistantMessage.arabicRulesCoverageCard?.kind,
    'AUTONOMOUS_EXPANSION',
    'Expected automatic zero-command AUTONOMOUS_EXPANSION card'
  );
  assert.ok(webCallCount >= 1, 'Expected automatic web rule search triggered by unseen gaps');
  assert.ok((state.situationState?.webArabicRules?.length ?? 0) >= 1, 'Expected newly expanded rules persisted');
  assert.ok(
    (state.situationState?.autonomousLanguageLearning?.coveredPhenomena.length ?? 0) >= 2,
    'Expected covered phenomena persisted in autonomousLanguageLearning'
  );
  assert.ok(
    (state.situationState?.autonomousLanguageLearning?.seededRoots.length ?? 0) >= 1,
    'Expected seeded roots persisted in autonomousLanguageLearning'
  );

  // Repeating the same already-covered utterance should NOT re-fire web search for already-covered phenomena
  const callsBeforeT2 = webCallCount;
  await processDialogueTurn({
    userInput: 'جاء الطالب مبتسماً وقرأ الدرس قراءةً عميقةً وهو أكثر الناس علماً.',
    state,
    corpus: DEFAULT_LEXICON,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    facts: [],
    rules: [],
    proofCache,
    onCommitVerifiedRun: noopCommit,
    broadWebSearchProvider: countingWebProvider,
  });
  assert.equal(
    webCallCount,
    callsBeforeT2,
    'Already-covered phenomena must not trigger redundant web expansion'
  );
});
