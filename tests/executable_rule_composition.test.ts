import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compileLearnedRulesToOperators,
  isFeminineArabicTopicZeroRegex,
  parseOpenUnseenArabicQuestion,
} from '../src/engine/executableRuleComposer';
import { parseSelfCompositionIntent } from '../src/engine/selfComposingAlgebra';
import {
  createInitialDiscourseState,
  processDialogueTurn,
} from '../src/engine/dialogue';
import { DEFAULT_LEXICON } from '../src/engine/lexicon';
import { DEFAULT_ARABIC_ONTOLOGY } from '../src/engine/arabicOntology';
import { ProofCache } from '../src/engine/proof';
import type { BroadWebSearchProvider } from '../src/engine/selfResearch';
import type { WebAcquiredArabicRule } from '../src/engine/arabicFourPillarRules';

const CROSS_TURN_MOCK_WEB: BroadWebSearchProvider = async ({ query }) => {
  const results = [];
  if (query.includes('مفعول') || query.includes('المطلق')) {
    results.push({
      source: 'wikipedia_ar' as const,
      sourceHost: 'ar.wikipedia.org',
      title: 'المفعول المطلق في النحو العربي',
      snippet:
        'المفعول المطلق مصدر منصوب يذكر بعد فعل من لفظه لتأكيد معناه أو بيان نوعه أو عدده في الجملة الفعلية.',
      url: 'https://ar.wikipedia.org/wiki/مفعول_مطلق',
    });
  }
  if (query.includes('الحال')) {
    results.push({
      source: 'wikipedia_ar' as const,
      sourceHost: 'ar.wikipedia.org',
      title: 'الحال في النحو العربي',
      snippet:
        'الحال وصف نكرة منصوب يذكر في الجملة الفعلية لبيان هيئة صاحبه وقت حدوث الفعل.',
      url: 'https://ar.wikipedia.org/wiki/حال_(نحو)',
    });
  }
  if (query.includes('التمييز')) {
    results.push({
      source: 'wikipedia_ar' as const,
      sourceHost: 'ar.wikipedia.org',
      title: 'التمييز في النحو العربي',
      snippet:
        'التمييز اسم نكرة منصوب يذكر لإزالة الإبهام عن ذات أو نسبة سابقة في الجملة العربية.',
      url: 'https://ar.wikipedia.org/wiki/تمييز_(نحو)',
    });
  }
  if (query.includes('الجاذبية') || query.includes('جاذبية')) {
    results.push({
      source: 'wikipedia_ar' as const,
      sourceHost: 'ar.wikipedia.org',
      title: 'الجاذبية',
      snippet:
        'الجاذبية ظاهرة طبيعية تنجذب بها الأجسام ذات الكتلة أو الطاقة نحو بعضها البعض في الكون. وتحكم الجاذبية حركة الكواكب حول النجوم واستقرار الأجسام على سطح الأرض.',
      url: 'https://ar.wikipedia.org/wiki/جاذبية',
    });
  }
  if (query.includes('الشمس') || query.includes('شمس')) {
    results.push({
      source: 'wikipedia_ar' as const,
      sourceHost: 'ar.wikipedia.org',
      title: 'الشمس',
      snippet:
        'الشمس نجم يقع في مركز المجموعة الشمسية ويولّد طاقته عبر الاندماج النووي في نواته. وتمدّ الشمس الأرض بالحرارة والضوء اللازمين لاستمرار الحياة.',
      url: 'https://ar.wikipedia.org/wiki/الشمس',
    });
  }
  if (query.toLowerCase().includes('water') && query.toLowerCase().includes('machine')) {
    results.push({
      source: 'wikipedia_en' as const,
      sourceHost: 'en.wikipedia.org',
      title: 'Hydraulic machinery',
      snippet:
        'Hydraulic machines use pressurized water or liquid fluid power to transmit mechanical force, drive turbines, and perform industrial work efficiently.',
      url: 'https://en.wikipedia.org/wiki/Hydraulic_machinery',
    });
  }
  if (results.length === 0) {
    return { ok: false as const, error: 'No mock results for query' };
  }
  return {
    ok: true as const,
    query,
    lang: query.toLowerCase().includes('water') ? ('en' as const) : ('ar' as const),
    fetchedAt: new Date().toISOString(),
    sourceSha256: 'sha256-cross-turn-compose-test',
    sourcesQueried: ['wikipedia_ar'],
    equivalences: [],
    taxonomy: [],
    relationalTriples: [],
    results,
  };
};

test('parseOpenUnseenArabicQuestion recognizes unseen cross-domain questions and rejects reserved commands', () => {
  const q1 = parseOpenUnseenArabicQuestion('ما هي الجاذبية؟');
  assert.ok(q1);
  assert.equal(q1.topicAr, 'الجاذبية');
  assert.equal(q1.questionKind, 'WHAT_IS');
  assert.equal(isFeminineArabicTopicZeroRegex('الجاذبية'), true);
  assert.equal(isFeminineArabicTopicZeroRegex('الشمس'), true);
  assert.equal(isFeminineArabicTopicZeroRegex('التمثيل الضوئي'), false);

  const q2 = parseOpenUnseenArabicQuestion('كيف تعمل الشمس؟');
  assert.ok(q2);
  assert.equal(q2.topicAr, 'الشمس');
  assert.equal(q2.questionKind, 'HOW_WORKS');

  assert.equal(parseOpenUnseenArabicQuestion('تغطية القواعد العربية'), null);
  assert.equal(parseOpenUnseenArabicQuestion('ما جذر كاتب؟'), null);
  assert.equal(parseOpenUnseenArabicQuestion('ماذا يحدث لو لم يحترق الخشب؟'), null);
  assert.equal(parseOpenUnseenArabicQuestion('ما هذا؟'), null);
  assert.equal(parseOpenUnseenArabicQuestion('ما هو 2 + 2؟'), null);
});

test('parseSelfCompositionIntent & dialogue handle natural bare concept pairs like "water and machine" and "الماء والآلة"', async () => {
  const bareEn = parseSelfCompositionIntent('water and machine');
  assert.ok(bareEn);
  assert.equal(bareEn.mode, 'COMPOSE');
  assert.deepEqual(bareEn.terms, ['water', 'machine']);

  const bareAr = parseSelfCompositionIntent('الماء والآلة');
  assert.ok(bareAr);
  assert.equal(bareAr.mode, 'COMPOSE');
  assert.equal(bareAr.language, 'AR');

  // Guard: must NOT hijack finite sentences or math expressions
  assert.equal(parseSelfCompositionIntent('John read the book and Mary slept'), null);
  assert.equal(parseSelfCompositionIntent('2 and 3'), null);

  const out = await processDialogueTurn({
    userInput: 'water and machine',
    state: createInitialDiscourseState(),
    corpus: DEFAULT_LEXICON,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    facts: [],
    rules: [],
    proofCache: new ProofCache(),
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
    autoResearchGaps: true,
    broadWebSearchProvider: CROSS_TURN_MOCK_WEB,
  });

  assert.equal(out.assistantMessage.status, 'VERIFIED');
  assert.ok(out.assistantMessage.algebraicBlueprint);
  assert.ok(!out.assistantMessage.text.includes('Honest Abstention'));
});

test('compileLearnedRulesToOperators compiles web-learned Arabic rules into ordered executable operators', () => {
  const learnedRules: WebAcquiredArabicRule[] = [
    {
      id: 'WEB-NAH-1',
      pillar: 'NAHW',
      titleAr: 'المفعول المطلق في النحو العربي',
      ruleSummaryAr: 'المفعول المطلق مصدر منصوب يذكر بعد فعل من لفظه لتأكيد معناه.',
      formalPattern: 'V(R) + Masdar_Acc(R)',
      sourceHost: 'ar.wikipedia.org',
      sourceUrl: 'https://ar.wikipedia.org/wiki/مفعول_مطلق',
      fetchedAt: new Date().toISOString(),
      algebraicScore: 96,
      verifiedByFourPillars: true,
      proofDigest: 'sha256-web-nah-1',
    },
    {
      id: 'WEB-NAH-2',
      pillar: 'NAHW',
      titleAr: 'الحال في النحو العربي',
      ruleSummaryAr: 'الحال وصف نكرة منصوب يذكر لبيان هيئة صاحبه.',
      formalPattern: 'V + Subj_Def + Hal_Acc_Indef',
      sourceHost: 'ar.wikipedia.org',
      sourceUrl: 'https://ar.wikipedia.org/wiki/حال_(نحو)',
      fetchedAt: new Date().toISOString(),
      algebraicScore: 95,
      verifiedByFourPillars: true,
      proofDigest: 'sha256-web-nah-2',
    },
  ];

  const ops = compileLearnedRulesToOperators(learnedRules);
  assert.ok(ops.length >= 5);
  assert.equal(ops[0].pillar, 'SARF');
  assert.equal(ops[ops.length - 1].pillar, 'FASAHAH');

  const webOps = ops.filter((o) => o.origin === 'WEB_LEARNED');
  assert.equal(webOps.length, 2);
  assert.deepEqual(
    webOps.map((o) => o.sourceRuleId),
    ['WEB-NAH-1', 'WEB-NAH-2']
  );
});

test('Cross-Turn Generalization: Turn 1 learns unseen Arabic rules -> Turn 2 & Turn 3 compile & compose them with morphological gender agreement', async () => {
  let state = createInitialDiscourseState();
  const proofCache = new ProofCache();

  const turn1 = await processDialogueTurn({
    userInput: 'جاء الطالب مبتسماً وقرأ الدرس قراءةً عميقةً وهو أكثر الناس علماً.',
    state,
    corpus: DEFAULT_LEXICON,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    facts: [],
    rules: [],
    proofCache,
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
    autoResearchGaps: true,
    broadWebSearchProvider: CROSS_TURN_MOCK_WEB,
  });
  state = turn1.nextState;

  const learnedWebRules = state.situationState?.webArabicRules ?? [];
  assert.ok(learnedWebRules.length >= 2);
  const learnedRuleIds = new Set(learnedWebRules.map((r) => r.id));

  const turn2 = await processDialogueTurn({
    userInput: 'ما هي الجاذبية؟',
    state,
    corpus: DEFAULT_LEXICON,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    facts: [],
    rules: [],
    proofCache,
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
    autoResearchGaps: true,
    broadWebSearchProvider: CROSS_TURN_MOCK_WEB,
  });
  state = turn2.nextState;

  assert.equal(turn2.assistantMessage.status, 'VERIFIED');
  assert.ok(turn2.assistantMessage.text.includes('الجاذبية'));
  assert.ok(turn2.assistantMessage.text.includes('قائمةً') || turn2.assistantMessage.text.includes('أثرها'));
  assert.ok(turn2.assistantMessage.proofCertificate);

  const composedOpsT2 = turn2.assistantMessage.turnActionBrief?.composedOperators ?? [];
  assert.ok(composedOpsT2.length >= 4);
  const reusedFromTurn1 = composedOpsT2.filter((op) => learnedRuleIds.has(op.sourceRuleId));
  assert.ok(reusedFromTurn1.length >= 1);
  assert.equal(state.situationState?.autonomousLanguageLearning?.compositionsExecuted, 1);

  const turn3 = await processDialogueTurn({
    userInput: 'كيف تعمل الشمس؟',
    state,
    corpus: DEFAULT_LEXICON,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    facts: [],
    rules: [],
    proofCache,
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
    autoResearchGaps: true,
    broadWebSearchProvider: CROSS_TURN_MOCK_WEB,
  });
  state = turn3.nextState;

  assert.equal(turn3.assistantMessage.status, 'VERIFIED');
  assert.ok(turn3.assistantMessage.text.includes('الشمس'));
  assert.equal(state.situationState?.autonomousLanguageLearning?.compositionsExecuted, 2);
});
