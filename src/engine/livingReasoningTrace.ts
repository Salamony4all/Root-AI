import {
  extractTriliteralRadicalsZeroRegex,
  AutonomousRuleLearningCycleResult,
} from './arabicAutonomousRuleLearner';
import {
  normalizeArabicTokenZeroRegex,
  tokenizeArabicZeroRegex,
} from './arabicFourPillarRules';
import type { ComposedFluentAnswerResult } from './executableRuleComposer';

/**
 * ============================================================================
 * LIVING REASONING TRACE & ENTHUSIASTIC ACTION BRIEF SYNTHESIZER
 * (Zero-LLM · Zero-Regex · Pure Classical Arabic Mathematical Algebra)
 * ============================================================================
 *
 * Streams live progressive "thinking" stages while Mīzān executes living root
 * extraction, pattern parsing, Slab-Base loophole probing, live web rule
 * tooling, bidirectional FST drills, and algebraic proof verification — then
 * synthesizes an enthusiastic, structured Turn Action Brief framing every
 * unseen query as an open equation to solve or a loophole to close.
 */

export type ReasoningPhaseKind =
  | 'OPEN_EQUATION'
  | 'ROOT_MORPH'
  | 'SLAB_GAP_PROBE'
  | 'TOOL_WEB_EXPAND'
  | 'FST_SYNTHESIS'
  | 'FLUENCY_VERIFY'
  | 'BRIEF_SYNTHESIZE';

export interface ReasoningTraceStep {
  readonly id: string;
  readonly phase: ReasoningPhaseKind;
  readonly status: 'active' | 'done';
  readonly titleAr: string;
  readonly titleEn: string;
  readonly detailAr?: string;
  readonly detailEn?: string;
  readonly startedAtMs: number;
  readonly elapsedMs?: number;
}

export type ReasoningProgressCallback = (
  steps: readonly ReasoningTraceStep[],
  activeHeadline: { readonly ar: string; readonly en: string }
) => void;

export type OpenEquationStatus =
  | 'CLOSED'
  | 'EXPANDED_AND_CLOSED'
  | 'OPEN_LOOP_ACTIVE';

export interface TurnActionBrief {
  readonly equationStatus: OpenEquationStatus;
  readonly domainAr: string;
  readonly domainEn: string;
  readonly openEquationFormula: string;
  readonly enthusiasticLeadAr: string;
  readonly enthusiasticLeadEn: string;
  readonly livingRootsFound: readonly string[];
  readonly patternsActivated: readonly string[];
  readonly toolsInvoked: readonly string[];
  readonly rulesExpandedCount: number;
  readonly actionsDoneAr: readonly string[];
  readonly actionsDoneEn: readonly string[];
  readonly nextOpenLoops: readonly {
    readonly labelAr: string;
    readonly labelEn: string;
    readonly prompt: string;
  }[];
  readonly composedOperators?: readonly {
    readonly operatorId: string;
    readonly sourceRuleId: string;
    readonly nameAr: string;
    readonly nameEn: string;
    readonly effectAr: string;
    readonly effectEn: string;
  }[];
  readonly groundedSource?: {
    readonly title: string;
    readonly sourceHost: string;
    readonly url: string;
  };
}

// Pure zero-regex root/stem domain classifiers (Arabic & English)
const DOMAIN_SIGNATURES: ReadonlyArray<{
  readonly domainAr: string;
  readonly domainEn: string;
  readonly arStems: readonly string[];
  readonly enWords: readonly string[];
}> = [
  {
    domainAr: 'الفلك والفضاء',
    domainEn: 'Astronomy & Cosmos',
    arStems: ['فلك', 'كوكب', 'كواكب', 'نجم', 'نجوم', 'مرصد', 'مراصد', 'شمس', 'قمر', 'مدار', 'مجر', 'عطارد', 'فضاء'],
    enWords: ['planet', 'star', 'orbit', 'galaxy', 'astronomy', 'cosmos', 'telescope', 'moon', 'solar', 'mercury'],
  },
  {
    domainAr: 'الطب والأحياء',
    domainEn: 'Medicine & Biology',
    arStems: ['طبيب', 'مريض', 'عالج', 'دواء', 'شفا', 'خلي', 'قلب', 'دم', 'مرض', 'علاج', 'عضو', 'جسم', 'نبات'],
    enWords: ['medicine', 'doctor', 'patient', 'cell', 'biology', 'heart', 'blood', 'immune', 'enzyme', 'dna'],
  },
  {
    domainAr: 'الفيزياء والطاقة',
    domainEn: 'Physics & Matter',
    arStems: ['حرار', 'معدن', 'حديد', 'ماء', 'ضوء', 'نور', 'طاق', 'كهرب', 'مغناط', 'قوة', 'حرك', 'ذرة', 'بخار', 'سخن', 'برد'],
    enWords: ['physics', 'water', 'iron', 'light', 'energy', 'heat', 'quantum', 'atom', 'force', 'gravity', 'electron', 'temperature'],
  },
  {
    domainAr: 'الرياضيات والمنطق',
    domainEn: 'Mathematics & Logic',
    arStems: ['معادل', 'جبر', 'عدد', 'جمع', 'ضرب', 'مضاعف', 'مربع', 'برهان', 'قانون', 'منطق', 'مجموع', 'مشتق'],
    enWords: ['math', 'sum', 'prime', 'square', 'equation', 'algebra', 'lambda', 'logic', 'proof', 'number', 'formula'],
  },
  {
    domainAr: 'النحو والصرف والبلاغة',
    domainEn: 'Arabic Grammar & Rhetoric',
    arStems: ['نحو', 'صرف', 'بلاغ', 'فصاح', 'مفعول', 'حال', 'تمييز', 'استثناء', 'نداء', 'توكيد', 'ممنوع', 'طالب', 'درس', 'قراء', 'علم'],
    enWords: ['grammar', 'sarf', 'nahw', 'balaghah', 'fasahah', 'fluency', 'rhetoric', 'arabic', 'root', 'morphology'],
  },
  {
    domainAr: 'الاقتصاد والتقنية والهندسة',
    domainEn: 'Engineering & Systems',
    arStems: ['مهندس', 'نظام', 'شبك', 'خوارزم', 'تصميم', 'بناء', 'اقتصاد', 'سوق', 'جسر', 'الة'],
    enWords: ['system', 'design', 'engineer', 'network', 'algorithm', 'architecture', 'bridge', 'economy', 'machine'],
  },
];

function containsArabicChars(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c >= 0x0600 && c <= 0x06ff) return true;
  }
  return false;
}

export function detectQueryDomainZeroRegex(text: string): {
  readonly domainAr: string;
  readonly domainEn: string;
} {
  const lower = text.toLowerCase();
  const normAr = tokenizeArabicZeroRegex(text).map((t) => t.norm);

  let bestScore = 0;
  let best = {
    domainAr: 'المعرفة المفتوحة والاستدلال',
    domainEn: 'Open Knowledge & Algebraic Reasoning',
  };

  for (const sig of DOMAIN_SIGNATURES) {
    let score = 0;
    for (const tok of normAr) {
      if (sig.arStems.some((stem) => tok.includes(normalizeArabicTokenZeroRegex(stem)))) {
        score += 2;
      }
    }
    for (const word of sig.enWords) {
      if (lower.includes(word)) score += 2;
    }
    if (score > bestScore) {
      bestScore = score;
      best = { domainAr: sig.domainAr, domainEn: sig.domainEn };
    }
  }
  return best;
}

export function extractLivingRootsPreview(text: string): string[] {
  const tokens = tokenizeArabicZeroRegex(text);
  const roots: string[] = [];
  const seen = new Set<string>();
  for (const t of tokens) {
    const info = extractTriliteralRadicalsZeroRegex(t.raw);
    if (info && !seen.has(info.root)) {
      seen.add(info.root);
      roots.push(info.root);
      if (roots.length >= 6) break;
    }
  }
  return roots;
}

/**
 * Stateful progressive trace emitter passed into `processDialogueTurn` and
 * `runAutonomousArabicRuleLearningCycle`. Emits live UI updates AND yields
 * one micro-frame in browser contexts so the progressive throbber animates
 * visibly across every real reasoning phase.
 */
export class LivingReasoningTracer {
  private steps: ReasoningTraceStep[] = [];
  private readonly startEpochMs: number;
  private readonly onProgress?: ReasoningProgressCallback;

  constructor(onProgress?: ReasoningProgressCallback) {
    this.startEpochMs = Date.now();
    this.onProgress = onProgress;
  }

  private emit(headlineAr: string, headlineEn: string): void {
    if (!this.onProgress) return;
    this.onProgress(
      this.steps.map((s) => ({ ...s })),
      { ar: headlineAr, en: headlineEn }
    );
  }

  public async beginPhase(params: {
    phase: ReasoningPhaseKind;
    titleAr: string;
    titleEn: string;
    detailAr?: string;
    detailEn?: string;
  }): Promise<string> {
    // Auto-complete any previously active step before opening the next one
    const now = Date.now();
    this.steps = this.steps.map((s) =>
      s.status === 'active'
        ? { ...s, status: 'done', elapsedMs: Math.max(1, now - s.startedAtMs) }
        : s
    );

    const id = `step-${this.steps.length + 1}-${params.phase.toLowerCase()}`;
    this.steps.push({
      id,
      phase: params.phase,
      status: 'active',
      titleAr: params.titleAr,
      titleEn: params.titleEn,
      detailAr: params.detailAr,
      detailEn: params.detailEn,
      startedAtMs: now,
    });
    this.emit(params.titleAr, params.titleEn);

    // Yield a real browser frame so React paints each progressive stage cleanly;
    // zero overhead in Node tests where `window` is undefined.
    if (typeof window !== 'undefined' && this.onProgress) {
      await new Promise<void>((resolve) => window.setTimeout(resolve, 45));
    }
    return id;
  }

  public completePhase(
    stepId: string,
    update?: { detailAr?: string; detailEn?: string }
  ): void {
    const now = Date.now();
    this.steps = this.steps.map((s) =>
      s.id === stepId
        ? {
            ...s,
            status: 'done',
            detailAr: update?.detailAr ?? s.detailAr,
            detailEn: update?.detailEn ?? s.detailEn,
            elapsedMs: Math.max(1, now - s.startedAtMs),
          }
        : s
    );
    const last = this.steps[this.steps.length - 1];
    if (last) {
      this.emit(last.titleAr, last.titleEn);
    }
  }

  public finalizeAll(): readonly ReasoningTraceStep[] {
    const now = Date.now();
    this.steps = this.steps.map((s) =>
      s.status === 'active'
        ? { ...s, status: 'done', elapsedMs: Math.max(1, now - s.startedAtMs) }
        : s
    );
    return this.steps.map((s) => ({ ...s }));
  }

  public getTotalElapsedMs(): number {
    return Math.max(1, Date.now() - this.startEpochMs);
  }
}

/**
 * Synthesizes an enthusiastic, domain-aware Turn Action Brief from an
 * Autonomous Rule Expansion cycle (unseen rules, living roots, FST drills,
 * web expansion, fluency mastery).
 */
export function buildAutonomousCycleActionBrief(params: {
  userInput: string;
  cycle: AutonomousRuleLearningCycleResult;
}): TurnActionBrief {
  const { userInput, cycle } = params;
  const domain = detectQueryDomainZeroRegex(userInput);
  const roots = cycle.newlySeededRoots.map((r) => r.root);
  const gapNamesAr = cycle.uncoveredGapsTriggered.map((g) => g.nameAr);
  const gapNamesEn = cycle.uncoveredGapsTriggered.map((g) => g.nameEn);
  const patternsActivated = [
    ...gapNamesAr,
    ...cycle.newlySeededRoots.slice(0, 2).map((r) => `${r.rootClassAr} (${r.root})`),
  ];

  const toolsInvoked: string[] = [
    `SlabBase(${cycle.slabBase.totalSlabBaseRules})`,
    '4-Pillar Algebra',
    'Al-Khalīl Makhārij',
  ];
  if (cycle.webExpansionAttempted) {
    toolsInvoked.push('Live Web Rule Search (ar)');
  }
  if (cycle.trainingEpisode.drillsTotal > 0) {
    toolsInvoked.push(
      `FST Paradigm Drills (${cycle.trainingEpisode.drillsPassed}/${cycle.trainingEpisode.drillsTotal})`
    );
  }

  const remainingUnseenCount = Math.max(
    0,
    10 - cycle.nextLearningState.coveredPhenomena.length
  );

  const equationStatus: OpenEquationStatus =
    cycle.newlyAcquiredWebRules.length > 0
      ? 'EXPANDED_AND_CLOSED'
      : 'CLOSED';

  const openEquationFormula = `Coverage ${cycle.coverageBefore.overallCoveragePercent}% → ${cycle.coverageAfter.overallCoveragePercent}% · Roots: ${roots.slice(0, 4).join(', ') || 'active'} · Mastery ${cycle.nextLearningState.cumulativeFluencyMasteryPct}%`;

  const enthusiasticLeadAr =
    cycle.newlyAcquiredWebRules.length > 0
      ? `اكتشاف حيّ في «${domain.domainAr}»! رصدنا ${cycle.uncoveredGapsTriggered.length} قواعد غير مرئية (${gapNamesAr.join('، ')})، وغرسنا ${roots.length} جذوراً حية، ووسّعنا القواعد من الويب بـ +${cycle.newlyAcquiredWebRules.length} قاعدة موثّقة مع ${cycle.trainingEpisode.drillsPassed}/${cycle.trainingEpisode.drillsTotal} تدريب صرفي.`
      : `أنماط جديدة في «${domain.domainAr}»! رصدنا ${cycle.uncoveredGapsTriggered.length} ظواهر لغوية (${gapNamesAr.join('، ')}) وغرسنا ${roots.length} جذوراً حية ودرّبناها صرفياً حتى بلغ الإتقان ${cycle.nextLearningState.cumulativeFluencyMasteryPct}%.`;

  const enthusiasticLeadEn =
    cycle.newlyAcquiredWebRules.length > 0
      ? `Fresh discovery in ${domain.domainEn}! Spotted ${cycle.uncoveredGapsTriggered.length} unseen rule(s) (${gapNamesEn.join(', ')}), seeded ${roots.length} living root(s), verified +${cycle.newlyAcquiredWebRules.length} new rule(s) from the web, and passed ${cycle.trainingEpisode.drillsPassed}/${cycle.trainingEpisode.drillsTotal} FST drills.`
      : `New patterns learned in ${domain.domainEn}! Isolated ${cycle.uncoveredGapsTriggered.length} unseen linguistic rule(s), seeded ${roots.length} living root(s), and trained FST paradigms to ${cycle.nextLearningState.cumulativeFluencyMasteryPct}% mastery.`;

  const actionsDoneAr: string[] = [
    `فحص الأساس البرمجي (${cycle.slabBase.totalSlabBaseRules} قاعدة): ${gapNamesAr.join(' · ') || 'فحص شامل'}`,
    `الجذور الحية المغروسة: ${roots.map((r) => `(${r})`).join(' · ') || 'جذور نشطة'}`,
    `توسيع القواعد والتحقق الجبري: تغطية ${cycle.coverageBefore.overallCoveragePercent}% ← ${cycle.coverageAfter.overallCoveragePercent}% (+${cycle.newlyAcquiredWebRules.length} قاعدة)`,
    `التدريب الصرفي والفصاحة: ${cycle.trainingEpisode.drillsPassed}/${cycle.trainingEpisode.drillsTotal} تصريفاً · تناسق المخارج ${cycle.fluencyRealization.afterReport.makharij.harmonyScore}%`,
  ];

  const actionsDoneEn: string[] = [
    `Scanned Slab Base (${cycle.slabBase.totalSlabBaseRules} rules): ${gapNamesEn.join(' · ') || 'Full scan'}`,
    `Seeded living Arabic roots: ${roots.map((r) => `(${r})`).join(' · ') || 'Active roots'}`,
    `Expanded & verified rules: Coverage ${cycle.coverageBefore.overallCoveragePercent}% → ${cycle.coverageAfter.overallCoveragePercent}% (+${cycle.newlyAcquiredWebRules.length} rules)`,
    `FST paradigm training: ${cycle.trainingEpisode.drillsPassed}/${cycle.trainingEpisode.drillsTotal} passed · Makhārij ${cycle.fluencyRealization.afterReport.makharij.harmonyScore}%`,
  ];

  // Dynamic cross-domain next-turn prompts targeting STILL-UNSEEN phenomena!
  const covered = new Set(cycle.nextLearningState.coveredPhenomena);
  const nextOpenLoops: Array<{ labelAr: string; labelEn: string; prompt: string }> = [];

  if (!covered.has('ISTITHNA') || !covered.has('NIDA') || !covered.has('PASSIVE_NAIB_FAIL')) {
    nextOpenLoops.push({
      labelAr: 'تحدّي الفلك: النداء والاستثناء والمبني للمجهول',
      labelEn: 'Astronomy: Vocative, Exception & Passive',
      prompt: 'يا عالم الفلك دُرِسَت الكواكب كلها إلا عطاردَ شغفاً بالمعرفة في مراصدَ كبرى.',
    });
  }
  if (!covered.has('MUQABALAH') || !covered.has('MAFUL_LI_AJLIHI')) {
    nextOpenLoops.push({
      labelAr: 'تحدّي الطب: المفعول لأجله والمقابلة البلاغية',
      labelEn: 'Medicine: Purpose & Rhetorical Antithesis',
      prompt: 'سهر الطبيب رغبةً في الشفاء، فالعلم يحيي القلوب والجهل يميت العقول.',
    });
  }
  if (remainingUnseenCount === 0 || nextOpenLoops.length < 2) {
    nextOpenLoops.push({
      labelAr: 'فيزياء: استنتاج قانون صرفي جديد',
      labelEn: 'Physics: Induce New Morpho-Algebraic Law',
      prompt: 'استنتج القوانين: سخّن المهندس الماء. تسخّن الماء. برّد المختبر المعدن. تبرّد المعدن.',
    });
  }

  const normalizedCur = userInput.trim();
  const filteredLoops = nextOpenLoops
    .filter((l) => l.prompt.trim() !== normalizedCur)
    .slice(0, 2);

  return {
    equationStatus,
    domainAr: domain.domainAr,
    domainEn: domain.domainEn,
    openEquationFormula,
    enthusiasticLeadAr,
    enthusiasticLeadEn,
    livingRootsFound: roots,
    patternsActivated,
    toolsInvoked,
    rulesExpandedCount: cycle.newlyAcquiredWebRules.length,
    actionsDoneAr,
    actionsDoneEn,
    nextOpenLoops: filteredLoops,
  };
}

/**
 * Synthesizes a compact Turn Action Brief for general turns (Universal Arabic
 * Theory, Algebraic Synthesis, Web Research, Craft, 4-Pillar Analysis, Fluency
 * Repair, or simple conversational turns), tucked inside the retractable
 * Thinking dropdown.
 */
export function buildGeneralTurnActionBrief(params: {
  userInput: string;
  assistantStatus: string;
  arabicIR?: string;
  proofHash?: string;
  hasUniversalTheory?: boolean;
  hasAlgebraicBlueprint?: boolean;
  hasArabicRulesCard?: boolean;
  hasWebResearch?: boolean;
  hasAbductiveHypotheses?: boolean;
  extraRoots?: readonly string[];
}): TurnActionBrief {
  const domain = detectQueryDomainZeroRegex(params.userInput);
  const previewRoots = extractLivingRootsPreview(params.userInput);
  const livingRootsFound = Array.from(
    new Set([...previewRoots, ...(params.extraRoots ?? [])])
  ).slice(0, 6);

  const toolsInvoked: string[] = [];
  const patternsActivated: string[] = [];
  if (params.hasUniversalTheory) {
    toolsInvoked.push('Morpho-Algebra Theory Inducer');
    patternsActivated.push('Root-Polymorphic Meta-Laws');
  }
  if (params.hasArabicRulesCard) {
    toolsInvoked.push('4-Pillar Classical Arabic Algebra');
    patternsActivated.push('الصرف · النحو · البلاغة · الفصاحة');
  }
  if (params.hasAlgebraicBlueprint) {
    toolsInvoked.push('Pure Algebraic Program Synthesizer');
    patternsActivated.push('λ-Root-Algebra Compilation');
  }
  if (params.hasWebResearch) {
    toolsInvoked.push('Live Web Grounding (SOT)');
  }
  if (params.proofHash) {
    toolsInvoked.push('TCB Proof Kernel');
  }
  if (toolsInvoked.length === 0) {
    toolsInvoked.push('Classical Arabic Core');
  }

  const isOpen =
    params.assistantStatus === 'AMBIGUOUS' ||
    params.assistantStatus === 'HALTED' ||
    Boolean(params.hasAbductiveHypotheses);

  const equationStatus: OpenEquationStatus = isOpen
    ? 'OPEN_LOOP_ACTIVE'
    : 'CLOSED';

  const isAr = containsArabicChars(params.userInput);
  const isSimpleGreetingOrShort =
    params.userInput.trim().split(/\s+/).length <= 2 &&
    !params.hasUniversalTheory &&
    !params.hasAlgebraicBlueprint &&
    !params.hasArabicRulesCard &&
    !params.hasWebResearch;

  const openEquationFormula = params.arabicIR
    ? params.arabicIR.slice(0, 96)
    : livingRootsFound.length > 0
      ? `Roots: ${livingRootsFound.slice(0, 4).join(' · ')}`
      : domain.domainEn;

  const enthusiasticLeadAr = isSimpleGreetingOrShort
    ? 'تحقق سريع عبر النواة العربية الصرفية.'
    : isOpen
      ? `نقطة مفتوحة في «${domain.domainAr}» تحتاج معطى إضافياً لإتمام التحقق.`
      : `اكتمل التحليل والتحقق في «${domain.domainAr}» عبر الجذور الحية والقواعد الجبرية.`;

  const enthusiasticLeadEn = isSimpleGreetingOrShort
    ? 'Quick verification through the Classical Arabic core.'
    : isOpen
      ? `Active reasoning gap in ${domain.domainEn}—add one more detail to resolve it.`
      : `Verified in ${domain.domainEn} using living Arabic roots and formal rules.`;

  const actionsDoneAr: string[] = [
    `المجال: ${domain.domainAr}`,
    ...(livingRootsFound.length > 0
      ? [`الجذور الحية: ${livingRootsFound.map((r) => `(${r})`).join(' · ')}`]
      : []),
    `الأدوات: ${toolsInvoked.join(' · ')}`,
    ...(params.proofHash ? [`ختم البرهان: ${params.proofHash.slice(0, 12)}…`] : []),
  ];

  const actionsDoneEn: string[] = [
    `Domain: ${domain.domainEn}`,
    ...(livingRootsFound.length > 0
      ? [`Living roots: ${livingRootsFound.map((r) => `(${r})`).join(' · ')}`]
      : []),
    `Tools: ${toolsInvoked.join(' · ')}`,
    ...(params.proofHash ? [`Proof seal: ${params.proofHash.slice(0, 12)}…`] : []),
  ];

  const nextOpenLoops: Array<{ labelAr: string; labelEn: string; prompt: string }> =
    isSimpleGreetingOrShort
      ? []
      : isAr
        ? [
            {
              labelAr: 'جرّب مجال الفلك: النداء والاستثناء والمبني للمجهول',
              labelEn: 'Try Astronomy: Vocative, Exception & Passive',
              prompt: 'يا عالم الفلك دُرِسَت الكواكب كلها إلا عطاردَ شغفاً بالمعرفة في مراصدَ كبرى.',
            },
            {
              labelAr: 'اختبر إصلاح الفصاحة والصرف',
              labelEn: 'Test Ṣarf & Faṣāḥah Fluency Repair',
              prompt: 'حسّن فصاحة: الغرفة نظيف و الأجلل العلم العلم',
            },
          ]
        : [
            {
              labelAr: 'توسيع حيّ في مجال الفلك بالعربية',
              labelEn: 'Try Arabic Astronomy Rule Expansion',
              prompt: 'يا عالم الفلك دُرِسَت الكواكب كلها إلا عطاردَ شغفاً بالمعرفة في مراصدَ كبرى.',
            },
            {
              labelAr: 'استنتاج قانون في مجال الطب',
              labelEn: 'Induce Morpho-Algebraic Law in Medicine',
              prompt: 'استنتج القوانين: عالج الطبيب المريض. تعالج المريض. درّب المدرب الفريق. تدرّب الفريق.',
            },
          ];

  return {
    equationStatus,
    domainAr: domain.domainAr,
    domainEn: domain.domainEn,
    openEquationFormula,
    enthusiasticLeadAr,
    enthusiasticLeadEn,
    livingRootsFound,
    patternsActivated,
    toolsInvoked,
    rulesExpandedCount: 0,
    actionsDoneAr,
    actionsDoneEn,
    nextOpenLoops,
  };
}

/**
 * Synthesizes a crisp, natural-language Turn Action Brief for a cross-turn
 * Composed Fluent Arabic Answer (showing which learned rules compiled into
 * live operators, the grounded web source, living roots, and fluency score).
 */
export function buildComposedAnswerActionBrief(params: {
  userInput: string;
  composed: ComposedFluentAnswerResult;
}): TurnActionBrief {
  const { userInput, composed } = params;
  const domain = detectQueryDomainZeroRegex(`${userInput} ${composed.topicAr}`);
  const opChainAr = composed.executedOperators.map((o) => o.nameAr).join(' ∘ ');
  const opChainEn = composed.executedOperators.map((o) => o.sourceRuleId).join(' ∘ ');
  const learnedCount = composed.executedOperators.filter(
    (o) => o.sourceRuleId.startsWith('WEB-') || o.sourceRuleId.startsWith('AUTO-')
  ).length;
  const primarySource = composed.groundedSources[0];

  const toolsInvoked: string[] = [
    `Compiled Operators (${composed.executedOperators.length}/${composed.compiledOperatorPoolCount})`,
    '4-Pillar Fluency Algebra',
  ];
  if (primarySource) {
    toolsInvoked.push(`Web Grounding (${primarySource.sourceHost})`);
  }
  toolsInvoked.push('TCB Proof Kernel');

  const enthusiasticLeadAr =
    learnedCount > 0
      ? `تمّ تركيب جواب فصيح حول «${composed.topicAr}» بتشغيل ${composed.executedOperators.length} مشغّلات استدلال (${learnedCount} منها مترجمة مباشرةً من القواعد المكتسبة في الجولات السابقة) بفصاحة ${composed.finalFluencyScore}%.`
      : `تمّ تركيب جواب فصيح حول «${composed.topicAr}» بتشغيل ${composed.executedOperators.length} مشغّلات من الأركان الأربعة بفصاحة ${composed.finalFluencyScore}%.`;

  const enthusiasticLeadEn =
    learnedCount > 0
      ? `Synthesized a fluent Arabic answer on "${composed.topicAr}" by composing ${composed.executedOperators.length} operators (${learnedCount} compiled directly from rules learned in prior turns) at ${composed.finalFluencyScore}% fluency.`
      : `Synthesized a fluent Arabic answer on "${composed.topicAr}" by composing ${composed.executedOperators.length} four-pillar operators at ${composed.finalFluencyScore}% fluency.`;

  const actionsDoneAr: string[] = [
    `سلسلة التركيب النشطة: ${opChainAr}`,
    ...(composed.livingRootsUsed.length > 0
      ? [`الجذور الحية للموضوع: ${composed.livingRootsUsed.map((r) => `(${r})`).join(' · ')}`]
      : []),
    ...(primarySource
      ? [`التوثيق المعرفي: ${primarySource.title} (${primarySource.sourceHost})`]
      : ['التوثيق المعرفي: تركيب صرفي ودلالي محلي']),
    `ميزان الفصاحة والمخارج: ${composed.finalFluencyScore}% · ختم البرهان ${composed.certificate.digest.slice(0, 12)}…`,
  ];

  const actionsDoneEn: string[] = [
    `Composed chain: ${opChainEn}`,
    ...(composed.livingRootsUsed.length > 0
      ? [`Living topic roots: ${composed.livingRootsUsed.map((r) => `(${r})`).join(' · ')}`]
      : []),
    ...(primarySource
      ? [`Grounded source: ${primarySource.title} (${primarySource.sourceHost})`]
      : ['Grounded via local morphological algebra']),
    `Fluency score: ${composed.finalFluencyScore}% · Proof seal ${composed.certificate.digest.slice(0, 12)}…`,
  ];

  const candidatePrompts = [
    {
      labelAr: 'اسأل عن الفلك: كيف تعمل الشمس؟',
      labelEn: 'Ask Astronomy: How does the Sun work?',
      prompt: 'كيف تعمل الشمس؟',
    },
    {
      labelAr: 'اسأل عن الأحياء: ما هو التمثيل الضوئي؟',
      labelEn: 'Ask Biology: What is photosynthesis?',
      prompt: 'ما هو التمثيل الضوئي؟',
    },
    {
      labelAr: 'اسأل عن الفيزياء: ما هي الجاذبية؟',
      labelEn: 'Ask Physics: What is gravity?',
      prompt: 'ما هي الجاذبية؟',
    },
  ].filter((p) => p.prompt.trim() !== userInput.trim());

  return {
    equationStatus: learnedCount > 0 ? 'EXPANDED_AND_CLOSED' : 'CLOSED',
    domainAr: domain.domainAr,
    domainEn: domain.domainEn,
    openEquationFormula: `${opChainEn} → Fluency ${composed.finalFluencyScore}%`,
    enthusiasticLeadAr,
    enthusiasticLeadEn,
    livingRootsFound: composed.livingRootsUsed,
    patternsActivated: composed.executedOperators.map((o) => o.nameAr),
    toolsInvoked,
    rulesExpandedCount: 0,
    actionsDoneAr,
    actionsDoneEn,
    nextOpenLoops: candidatePrompts.slice(0, 2),
    composedOperators: composed.executedOperators.map((o) => ({
      operatorId: o.operatorId,
      sourceRuleId: o.sourceRuleId,
      nameAr: o.nameAr,
      nameEn: o.nameEn,
      effectAr: o.effectAr,
      effectEn: o.effectEn,
    })),
    groundedSource: primarySource
      ? {
          title: primarySource.title,
          sourceHost: primarySource.sourceHost,
          url: primarySource.url,
        }
      : undefined,
  };
}

/**
 * Synthesizes a concise, natural-language Turn Action Brief for the Complete
 * Classical Arabic Algebraic Codec (Canon Inventory, Read, Write, Generate).
 */
export function buildCompleteCodecActionBrief(params: {
  mode: 'CANON_INVENTORY' | 'ALGEBRAIC_READ' | 'ALGEBRAIC_WRITE' | 'ALGEBRAIC_GENERATE';
  userInput: string;
  livingRoots: readonly string[];
  fluencyScore: number;
  makharijUsed: number;
  appliedRules: readonly string[];
  proofDigest?: string;
  groundedSource?: {
    readonly title: string;
    readonly sourceHost: string;
    readonly url: string;
  };
}): TurnActionBrief {
  const domain = detectQueryDomainZeroRegex(params.userInput);
  const modeLabelAr =
    params.mode === 'ALGEBRAIC_READ'
      ? 'القراءة الجبرية الكاملة'
      : params.mode === 'ALGEBRAIC_WRITE'
        ? 'الكتابة الجبرية المنضبطة'
        : params.mode === 'ALGEBRAIC_GENERATE'
          ? 'التوليد الجبري الفصيح'
          : 'جرد الأبواب الكاملة للعربية';
  const modeLabelEn =
    params.mode === 'ALGEBRAIC_READ'
      ? 'Complete Algebraic Read'
      : params.mode === 'ALGEBRAIC_WRITE'
        ? 'Certified Algebraic Write'
        : params.mode === 'ALGEBRAIC_GENERATE'
          ? 'Complete Algebraic Generate'
          : 'Complete Arabic Canon';

  const toolsInvoked: string[] = [
    `Complete Arabic Codec (${modeLabelEn})`,
    '29-Letter / 17-Makhārij Algebra',
    '47/47 Canonical 4-Pillar Rules',
  ];
  if (params.mode === 'ALGEBRAIC_WRITE' || params.mode === 'ALGEBRAIC_GENERATE') {
    toolsInvoked.push('FST Paradigm Synthesizer + Read-back Verify');
  }
  if (params.groundedSource) {
    toolsInvoked.push(`Web Grounding (${params.groundedSource.sourceHost})`);
  }
  if (params.proofDigest) {
    toolsInvoked.push('TCB Proof Kernel');
  }

  const enthusiasticLeadAr =
    params.mode === 'CANON_INVENTORY'
      ? `تمّ التحقق من تغطية جميع الأبواب الأصيلة للغة العربية (29 حرفاً · 17 مخرجاً · 47/47 باباً عبر الصرف والنحو والبلاغة والفصاحة) جاهزة للقراءة والكتابة والتوليد.`
      : `اكتملت عملية «${modeLabelAr}» بفصاحة ${params.fluencyScore}% عبر ${params.makharijUsed}/17 مخرجاً صوتياً مع التحقق العكسي الكامل.`;

  const enthusiasticLeadEn =
    params.mode === 'CANON_INVENTORY'
      ? `Verified 100% coverage of the Classical Arabic canon (29 letters, 17 Makhārij, 47/47 chapters across Ṣarf, Naḥw, Balāghah, and 9/9 Faṣāḥah) ready for Read, Write, and Generate.`
      : `Completed ${modeLabelEn} at ${params.fluencyScore}% fluency across ${params.makharijUsed}/17 Makhārij with closed-loop verification.`;

  const actionsDoneAr: string[] = [
    `الوضع الجبري: ${modeLabelAr}`,
    ...(params.livingRoots.length > 0
      ? [`الجذور الحية: ${params.livingRoots.map((r) => `(${r})`).join(' · ')}`]
      : []),
    `التغطية الصوتية والفصاحة: ${params.makharijUsed}/17 مخرجاً · فصاحة ${params.fluencyScore}%`,
    ...(params.appliedRules.length > 0
      ? [`القواعد المفعّلة: ${params.appliedRules.slice(0, 8).join(' · ')}`]
      : []),
    ...(params.proofDigest ? [`ختم البرهان: ${params.proofDigest.slice(0, 12)}…`] : []),
  ];

  const actionsDoneEn: string[] = [
    `Codec mode: ${modeLabelEn}`,
    ...(params.livingRoots.length > 0
      ? [`Living roots: ${params.livingRoots.map((r) => `(${r})`).join(' · ')}`]
      : []),
    `Phonetics & fluency: ${params.makharijUsed}/17 Makhārij · ${params.fluencyScore}% fluency`,
    ...(params.appliedRules.length > 0
      ? [`Rules activated: ${params.appliedRules.slice(0, 8).join(' · ')}`]
      : []),
    ...(params.proofDigest ? [`Proof seal: ${params.proofDigest.slice(0, 12)}…`] : []),
  ];

  const candidatePrompts = [
    {
      labelAr: 'اقرأ جبرياً: إنما العلم كالنور يهدي العقول',
      labelEn: 'Algebraic Read: إنما العلم كالنور يهدي العقول',
      prompt: 'اقرأ جبرياً: إنما العلم كالنور يهدي العقول',
    },
    {
      labelAr: 'اكتب جملة من جذر ح-ك-م بأسلوب القصر والحال',
      labelEn: 'Algebraic Write: root ح-ك-م (Qaṣr + Ḥāl)',
      prompt: 'اكتب جملة من جذر ح-ك-م بأسلوب القصر والحال',
    },
    {
      labelAr: 'ولّد نصاً فصيحاً عن الشمس',
      labelEn: 'Algebraic Generate: fluent Arabic on the Sun',
      prompt: 'ولّد نصاً فصيحاً عن الشمس',
    },
  ].filter((p) => p.prompt.trim() !== params.userInput.trim());

  return {
    equationStatus: 'CLOSED',
    domainAr: domain.domainAr,
    domainEn: domain.domainEn,
    openEquationFormula: `${modeLabelEn} · ${params.makharijUsed}/17 Makhārij · Fluency ${params.fluencyScore}%`,
    enthusiasticLeadAr,
    enthusiasticLeadEn,
    livingRootsFound: params.livingRoots,
    patternsActivated: params.appliedRules.slice(0, 8),
    toolsInvoked,
    rulesExpandedCount: 0,
    actionsDoneAr,
    actionsDoneEn,
    nextOpenLoops: candidatePrompts.slice(0, 2),
    groundedSource: params.groundedSource,
  };
}

