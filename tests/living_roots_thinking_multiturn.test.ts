import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createInitialDiscourseState,
  processDialogueTurn,
} from '../src/engine/dialogue';
import { DEFAULT_LEXICON } from '../src/engine/lexicon';
import { DEFAULT_ARABIC_ONTOLOGY } from '../src/engine/arabicOntology';
import { ProofCache } from '../src/engine/proof';
import type { BroadWebSearchProvider } from '../src/engine/selfResearch';
import {
  detectQueryDomainZeroRegex,
  ReasoningPhaseKind,
  ReasoningTraceStep,
} from '../src/engine/livingReasoningTrace';

const CROSS_DOMAIN_MOCK_WEB: BroadWebSearchProvider = async ({ query }) => {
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
  if (query.includes('استثناء') || query.includes('الاستثناء')) {
    results.push({
      source: 'wikipedia_ar' as const,
      sourceHost: 'ar.wikipedia.org',
      title: 'الاستثناء في النحو العربي',
      snippet:
        'الاستثناء إخراج الاسم الواقع بعد إلا أو إحدى أخواتها من حكم ما قبلها وهو منصوب في التام المثبت.',
      url: 'https://ar.wikipedia.org/wiki/استثناء_(نحو)',
    });
  }
  if (query.includes('نداء') || query.includes('النداء')) {
    results.push({
      source: 'wikipedia_ar' as const,
      sourceHost: 'ar.wikipedia.org',
      title: 'النداء في النحو العربي',
      snippet:
        'النداء أسلوب طلبي يستعمل فيه المتكلم حرف النداء يا لإقبال المنادى وتنبيهه في الجملة العربية.',
      url: 'https://ar.wikipedia.org/wiki/نداء_(نحو)',
    });
  }
  if (query.includes('مجهول') || query.includes('نائب')) {
    results.push({
      source: 'wikipedia_ar' as const,
      sourceHost: 'ar.wikipedia.org',
      title: 'نائب الفاعل والمبني للمجهول',
      snippet:
        'نائب الفاعل اسم مرفوع يحل محل الفاعل بعد حذفه مع الفعل المبني للمجهول في النحو العربي.',
      url: 'https://ar.wikipedia.org/wiki/نائب_فاعل',
    });
  }
  if (query.includes('مفعول لأجله') || query.includes('لأجله')) {
    results.push({
      source: 'wikipedia_ar' as const,
      sourceHost: 'ar.wikipedia.org',
      title: 'المفعول لأجله في النحو العربي',
      snippet:
        'المفعول لأجله مصدر قلبي منصوب يذكر لبيان سبب وقوع الفعل وعلة حدوثه في الجملة الفعلية.',
      url: 'https://ar.wikipedia.org/wiki/مفعول_لأجله',
    });
  }
  if (results.length === 0) {
    results.push({
      source: 'wikipedia_ar' as const,
      sourceHost: 'ar.wikipedia.org',
      title: 'قواعد النحو العربي القياسية',
      snippet:
        'النحو العربي هو علم يبحث في أحوال أواخر الكلم إعراباً وبناءً وتراكيب الجمل الفصيحة.',
      url: 'https://ar.wikipedia.org/wiki/نحو_عربي',
    });
  }
  return {
    ok: true,
    query,
    lang: 'ar',
    fetchedAt: '2026-01-01T00:00:00.000Z',
    sourceSha256: 'cross-domain-mock-sha',
    results,
    equivalences: [],
    taxonomy: [],
    relationalTriples: [],
    sourcesQueried: ['wikipedia_ar'],
  };
};

test('Zero-regex cross-domain classifier identifies Astronomy, Medicine, Physics, and Grammar domains', () => {
  assert.equal(
    detectQueryDomainZeroRegex('يا عالم الفلك دُرِسَت الكواكب في مراصدَ كبرى').domainEn,
    'Astronomy & Cosmos'
  );
  assert.equal(
    detectQueryDomainZeroRegex('عالج الطبيب المريض بدواء نافع للقلب').domainEn,
    'Medicine & Biology'
  );
  assert.equal(
    detectQueryDomainZeroRegex('سخّن المختبر الماء وارتفعت الحرارة في المعدن').domainEn,
    'Physics & Matter'
  );
  assert.equal(
    detectQueryDomainZeroRegex('جاء الطالب مبتسماً وقرأ الدرس قراءةً عميقةً').domainEn,
    'Arabic Grammar & Rhetoric'
  );
});

test('Multi-turn cross-domain unseen session streams live progressive thinking phases, grows living roots & rules, and synthesizes enthusiastic action briefs', async () => {
  const proofCache = new ProofCache();
  let state = createInitialDiscourseState();
  const noopCommit = () => ({ updatedFacts: [] });

  // === TURN 1: Classical Grammar & Education (Unseen: الحال + المفعول المطلق + التمييز) ===
  const t1ProgressSnapshots: Array<readonly ReasoningTraceStep[]> = [];
  const t1 = await processDialogueTurn({
    userInput: 'جاء الطالب مبتسماً وقرأ الدرس قراءةً عميقةً وهو أكثر الناس علماً.',
    state,
    corpus: DEFAULT_LEXICON,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    facts: [],
    rules: [],
    proofCache,
    onCommitVerifiedRun: noopCommit,
    broadWebSearchProvider: CROSS_DOMAIN_MOCK_WEB,
    onProgress: (steps) => {
      t1ProgressSnapshots.push(steps);
    },
  });
  state = t1.nextState;

  assert.equal(t1.assistantMessage.arabicRulesCoverageCard?.kind, 'AUTONOMOUS_EXPANSION');
  assert.ok(t1ProgressSnapshots.length >= 4, `Expected >=4 progressive updates, got ${t1ProgressSnapshots.length}`);
  const t1Phases = new Set<ReasoningPhaseKind>(
    (t1.assistantMessage.reasoningTrace ?? []).map((s) => s.phase)
  );
  assert.ok(t1Phases.has('OPEN_EQUATION'), 'Expected OPEN_EQUATION thinking phase');
  assert.ok(t1Phases.has('SLAB_GAP_PROBE'), 'Expected SLAB_GAP_PROBE thinking phase');
  assert.ok(t1Phases.has('ROOT_MORPH'), 'Expected ROOT_MORPH thinking phase');
  assert.ok(t1Phases.has('TOOL_WEB_EXPAND'), 'Expected TOOL_WEB_EXPAND thinking phase');
  assert.ok(t1Phases.has('FLUENCY_VERIFY'), 'Expected FLUENCY_VERIFY thinking phase');
  assert.ok(t1Phases.has('BRIEF_SYNTHESIZE'), 'Expected BRIEF_SYNTHESIZE thinking phase');

  assert.ok(t1.assistantMessage.turnActionBrief, 'Expected TurnActionBrief on Turn 1');
  assert.equal(t1.assistantMessage.turnActionBrief?.equationStatus, 'EXPANDED_AND_CLOSED');
  assert.ok(t1.assistantMessage.turnActionBrief!.nextOpenLoops.length >= 1);

  const webCountAfterT1 = state.situationState?.webArabicRules?.length ?? 0;
  const seededCountAfterT1 = state.situationState?.autonomousLanguageLearning?.seededRoots.length ?? 0;
  assert.ok(webCountAfterT1 >= 2, `Expected >=2 expanded rules after T1, got ${webCountAfterT1}`);
  assert.ok(seededCountAfterT1 >= 2, `Expected >=2 living roots seeded after T1, got ${seededCountAfterT1}`);

  // === TURN 2: Astronomy & Cosmos (Brand-new unseen domain + unseen النداء / الاستثناء / المبني للمجهول / المفعول لأجله / الممنوع من الصرف) ===
  const t2ProgressSnapshots: Array<readonly ReasoningTraceStep[]> = [];
  const t2 = await processDialogueTurn({
    userInput: 'يا عالم الفلك دُرِسَت الكواكب كلها إلا عطاردَ شغفاً بالمعرفة في مراصدَ كبرى.',
    state,
    corpus: DEFAULT_LEXICON,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    facts: [],
    rules: [],
    proofCache,
    onCommitVerifiedRun: noopCommit,
    broadWebSearchProvider: CROSS_DOMAIN_MOCK_WEB,
    onProgress: (steps) => {
      t2ProgressSnapshots.push(steps);
    },
  });
  state = t2.nextState;

  assert.equal(t2.assistantMessage.arabicRulesCoverageCard?.kind, 'AUTONOMOUS_EXPANSION');
  assert.equal(t2.assistantMessage.turnActionBrief?.domainEn, 'Astronomy & Cosmos');
  assert.equal(t2.assistantMessage.turnActionBrief?.equationStatus, 'EXPANDED_AND_CLOSED');
  assert.ok(t2ProgressSnapshots.length >= 4);

  const webCountAfterT2 = state.situationState?.webArabicRules?.length ?? 0;
  const seededCountAfterT2 = state.situationState?.autonomousLanguageLearning?.seededRoots.length ?? 0;
  const episodesAfterT2 = state.situationState?.autonomousLanguageLearning?.trainingEpisodes.length ?? 0;
  assert.ok(
    webCountAfterT2 > webCountAfterT1,
    `Expected Turn 2 astronomy unseen rules to strictly expand rule base (${webCountAfterT1} -> ${webCountAfterT2})`
  );
  assert.ok(
    seededCountAfterT2 > seededCountAfterT1,
    `Expected Turn 2 to seed new astronomy living roots (${seededCountAfterT1} -> ${seededCountAfterT2})`
  );
  assert.equal(episodesAfterT2, 2, 'Expected 2 cumulative training episodes across Turn 1 and Turn 2');

  // === TURN 3: Medicine & Biology (Morpho-Algebraic Universal Theory Induction) ===
  const t3 = await processDialogueTurn({
    userInput: 'استنتج القوانين: عالج الطبيب المريض. تعالج المريض. درّب المدرب الفريق. تدرّب الفريق.',
    state,
    corpus: DEFAULT_LEXICON,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    facts: [],
    rules: [],
    proofCache,
    onCommitVerifiedRun: noopCommit,
  });
  state = t3.nextState;

  assert.ok(t3.assistantMessage.universalTheoryCard, 'Expected UniversalTheoryCard on Turn 3');
  assert.ok(t3.assistantMessage.turnActionBrief, 'Expected TurnActionBrief on Turn 3');
  assert.equal(t3.assistantMessage.turnActionBrief?.domainEn, 'Medicine & Biology');
  assert.ok((t3.assistantMessage.reasoningTrace?.length ?? 0) >= 2);
  assert.ok(
    t3.assistantMessage.turnActionBrief!.toolsInvoked.includes('Morpho-Algebra Theory Inducer')
  );

  // === TURN 4: Fluency Loophole Repair (Ṣarf + Naḥw + Faṣāḥah Closure) ===
  const t4 = await processDialogueTurn({
    userInput: 'حسّن فصاحة: الغرفة نظيف و الأجلل العلم العلم',
    state,
    corpus: DEFAULT_LEXICON,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    facts: [],
    rules: [],
    proofCache,
    onCommitVerifiedRun: noopCommit,
    broadWebSearchProvider: CROSS_DOMAIN_MOCK_WEB,
  });

  assert.equal(t4.assistantMessage.arabicRulesCoverageCard?.kind, 'FLUENCY_OPTIMIZATION');
  assert.ok(t4.assistantMessage.turnActionBrief, 'Expected TurnActionBrief on Turn 4');
  assert.ok((t4.assistantMessage.reasoningTrace?.length ?? 0) >= 2);
  if (t4.assistantMessage.arabicRulesCoverageCard?.kind === 'FLUENCY_OPTIMIZATION') {
    assert.ok(t4.assistantMessage.arabicRulesCoverageCard.realization.fluencyDelta > 0);
  }
});
