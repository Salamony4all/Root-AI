import {
  analyzeArabicFourPillars,
  ArabicRulePillar,
  computeArabicRuleCoverageLedger,
  FluentRealizationResult,
  FourPillarAnalysisReport,
  FourPillarCoverageLedger,
  normalizeArabicTokenZeroRegex,
  stripArabicDiacriticsZeroRegex,
  tokenizeArabicZeroRegex,
  WebAcquiredArabicRule,
} from './arabicFourPillarRules';
import {
  BroadWebSearchProvider,
  fetchServerBroadWebSearch,
} from './selfResearch';
import {
  mintProofCertificate,
  ProofCertificate,
  ProofDerivationStep,
} from './proofCertificate';
import { canonicalStringify, sha256Hex } from './proof';
import type { BroadWebSearchItem } from '../server/broadKnowledgeService';
import type { AutonomousRuleLearningCycleResult } from './arabicAutonomousRuleLearner';

/**
 * ============================================================================
 * LIVE WEB-BACKED ARABIC RULES COVERAGE HARVESTER & ZERO-REGEX ROUTER
 * ============================================================================
 *
 * Uses Mīzān's SSRF-guarded multi-source web search endpoint (`/api/web-sot/search`)
 * to dynamically harvest finite Classical Arabic grammar, morphology, rhetoric,
 * and eloquence rules across:
 *   - الصرف (Ṣarf)
 *   - النحو (Naḥw)
 *   - البلاغة (Balāghah: Maʿānī, Bayān, Badīʿ)
 *   - الفصاحة (Faṣāḥah: Makhārij al-Ḥurūf, Qiyās, Salāmat al-Taʾlīf)
 *
 * Every web-harvested rule is extracted via pure character scanning (ZERO regex,
 * ZERO LLM), algebraically verified through `analyzeArabicFourPillars`, and
 * cryptographically sealed into Mīzān's live rule-coverage ledger.
 */

export type ArabicRulesIntent =
  | {
      readonly kind: 'ANALYZE_FOUR_PILLARS';
      readonly targetText: string;
      readonly isArabicPrompt: boolean;
    }
  | {
      readonly kind: 'OPTIMIZE_FLUENCY';
      readonly targetText: string;
      readonly isArabicPrompt: boolean;
    }
  | {
      readonly kind: 'HARVEST_WEB_RULES';
      readonly targetPillar: ArabicRulePillar | 'ALL';
      readonly customTopicAr?: string;
      readonly isArabicPrompt: boolean;
    }
  | {
      readonly kind: 'COVERAGE_STATUS';
      readonly isArabicPrompt: boolean;
    };

export interface WebRuleHarvestResult {
  readonly ok: boolean;
  readonly targetPillar: ArabicRulePillar | 'ALL';
  readonly queriesExecuted: readonly string[];
  readonly queriedSources: readonly {
    readonly title: string;
    readonly sourceHost: string;
    readonly url: string;
  }[];
  readonly newlyAcquiredRules: readonly WebAcquiredArabicRule[];
  readonly mergedWebRules: readonly WebAcquiredArabicRule[];
  readonly coverageBefore: FourPillarCoverageLedger;
  readonly coverageAfter: FourPillarCoverageLedger;
  readonly certificate?: ProofCertificate;
  readonly error?: string;
  readonly summaryAr: string;
  readonly summaryEn: string;
}

export type ArabicRulesCoverageCardPayload =
  | {
      readonly kind: 'ANALYSIS';
      readonly titleAr: string;
      readonly titleEn: string;
      readonly report: FourPillarAnalysisReport;
      readonly ledger: FourPillarCoverageLedger;
      readonly autonomousCycle?: AutonomousRuleLearningCycleResult;
    }
  | {
      readonly kind: 'FLUENCY_OPTIMIZATION';
      readonly titleAr: string;
      readonly titleEn: string;
      readonly realization: FluentRealizationResult;
      readonly ledger: FourPillarCoverageLedger;
      readonly autonomousCycle?: AutonomousRuleLearningCycleResult;
    }
  | {
      readonly kind: 'COVERAGE_LEDGER';
      readonly titleAr: string;
      readonly titleEn: string;
      readonly ledger: FourPillarCoverageLedger;
      readonly webRules: readonly WebAcquiredArabicRule[];
    }
  | {
      readonly kind: 'WEB_HARVEST';
      readonly titleAr: string;
      readonly titleEn: string;
      readonly harvest: WebRuleHarvestResult;
    }
  | {
      readonly kind: 'AUTONOMOUS_EXPANSION';
      readonly titleAr: string;
      readonly titleEn: string;
      readonly cycle: AutonomousRuleLearningCycleResult;
    };

// ============================================================================
// 1. ZERO-REGEX ARABIC / ENGLISH INTENT PARSER
// ============================================================================

function hasArabicScript(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0x0621 && c <= 0x064a) return true;
  }
  return false;
}

function normalizePromptSearch(s: string): string {
  const noDia = stripArabicDiacriticsZeroRegex(s).toLowerCase();
  let out = '';
  for (let i = 0; i < noDia.length; i++) {
    const ch = noDia[i];
    if (ch === 'أ' || ch === 'إ' || ch === 'آ' || ch === 'ٱ') out += 'ا';
    else if (ch === 'ى') out += 'ي';
    else if (ch === 'ة') out += 'ه';
    else out += ch;
  }
  return out.trim();
}

function extractTextAfterColonOrPrefix(raw: string, prefixes: readonly string[]): string {
  const colonIdx = raw.indexOf(':');
  const arColonIdx = raw.indexOf('：');
  const splitIdx = colonIdx >= 0 ? colonIdx : arColonIdx;
  if (splitIdx >= 0 && splitIdx < raw.length - 1) {
    return raw.slice(splitIdx + 1).trim();
  }
  const normRaw = normalizePromptSearch(raw);
  for (const p of prefixes) {
    const np = normalizePromptSearch(p);
    if (normRaw.startsWith(np)) {
      return raw.slice(p.length).trim();
    }
  }
  return '';
}

function detectRequestedPillar(norm: string): ArabicRulePillar | 'ALL' {
  const wantsSarf = norm.includes('صرف') || norm.includes('sarf') || norm.includes('morpholog');
  const wantsNahw = norm.includes('نحو') || norm.includes('اعراب') || norm.includes('nahw') || norm.includes('syntax');
  const wantsBal =
    norm.includes('بلاغ') ||
    norm.includes('معاني') ||
    norm.includes('بيان') ||
    norm.includes('بديع') ||
    norm.includes('استعار') ||
    norm.includes('تشبيه') ||
    norm.includes('قصر') ||
    norm.includes('balagh') ||
    norm.includes('balaga') ||
    norm.includes('rhetoric');
  const wantsFas =
    norm.includes('فصاح') ||
    norm.includes('مخارج') ||
    norm.includes('تنافر') ||
    norm.includes('fasah') ||
    norm.includes('eloquen');

  const hits = [wantsSarf, wantsNahw, wantsBal, wantsFas].filter(Boolean).length;
  if (hits === 1) {
    if (wantsSarf) return 'SARF';
    if (wantsNahw) return 'NAHW';
    if (wantsBal) return 'BALAGHAH';
    if (wantsFas) return 'FASAHAH';
  }
  return 'ALL';
}

export function parseArabicRulesCoverageRequest(rawInput: string): ArabicRulesIntent | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;
  const norm = normalizePromptSearch(trimmed);
  const isArabicPrompt = hasArabicScript(trimmed);

  // 1. Fluency Optimization intent
  const optimizePrefixes = [
    'حسّن فصاحة',
    'حسن فصاحة',
    'حسّن عبارة',
    'حسن عبارة',
    'قوّم فصاحة',
    'قوم فصاحة',
    'قوّم العبارة',
    'قوم العبارة',
    'صُغ بفصاحة',
    'صغ بفصاحة',
    'optimize arabic fluency',
    'optimize fluency',
    'polish arabic',
    'improve arabic fluency',
  ];
  const matchesOptimize = optimizePrefixes.some((p) => norm.includes(normalizePromptSearch(p)));
  if (matchesOptimize) {
    const targetText = extractTextAfterColonOrPrefix(trimmed, optimizePrefixes);
    if (targetText.length >= 2) {
      return { kind: 'OPTIMIZE_FLUENCY', targetText, isArabicPrompt };
    }
  }

  // 2. Live Web Rule Harvesting intent
  const mentionsWeb =
    norm.includes('ويب') ||
    norm.includes('النت') ||
    norm.includes('الانترنت') ||
    norm.includes('انترنت') ||
    norm.includes('web') ||
    norm.includes('online') ||
    norm.includes('harvest') ||
    norm.includes('fetch');
  const mentionsExpand =
    norm.includes('وسع') ||
    norm.includes('توسيع') ||
    norm.includes('اجمع') ||
    norm.includes('استخرج') ||
    norm.includes('ابحث') ||
    norm.includes('تغطيه') ||
    norm.includes('expand') ||
    norm.includes('harvest') ||
    norm.includes('fetch') ||
    norm.includes('learn');
  const mentionsArabicRules =
    norm.includes('قواعد') ||
    norm.includes('صرف') ||
    norm.includes('نحو') ||
    norm.includes('بلاغ') ||
    norm.includes('فصاح') ||
    norm.includes('sarf') ||
    norm.includes('nahw') ||
    norm.includes('balagh') ||
    norm.includes('balaga') ||
    norm.includes('fasah') ||
    norm.includes('arabic rules');

  if (mentionsArabicRules && (mentionsWeb || (mentionsExpand && (norm.includes('وسع') || norm.includes('توسيع') || norm.includes('expand') || norm.includes('harvest'))))) {
    const targetPillar = detectRequestedPillar(norm);
    let customTopicAr: string | undefined;
    const colonIdx = trimmed.indexOf(':');
    if (colonIdx >= 0 && colonIdx < trimmed.length - 1) {
      const candidate = trimmed.slice(colonIdx + 1).trim();
      if (candidate.length >= 2) customTopicAr = candidate;
    }
    return {
      kind: 'HARVEST_WEB_RULES',
      targetPillar,
      customTopicAr,
      isArabicPrompt,
    };
  }

  // 3. 4-Pillar Analysis intent (explicitly asks to analyze Arabic text across Sarf/Nahw/Balaghah/Fasahah)
  const analyzePrefixes = [
    'حلّل فصاحة وبلاغة',
    'حلل فصاحة وبلاغة',
    'حلّل فصاحة',
    'حلل فصاحة',
    'حلّل بلاغة',
    'حلل بلاغة',
    'حلّل صرف ونحو',
    'حلل صرف ونحو',
    'حلّل الصرف والنحو والبلاغة والفصاحة',
    'حلل الصرف والنحو والبلاغة والفصاحة',
    'افحص فصاحة',
    'افحص بلاغة',
    'افحص قواعد',
    'افحص الصرف والنحو',
    'analyze arabic rules',
    'analyze four pillars',
    'check fasaha',
    'check balagha',
    'check arabic fluency',
  ];
  const matchesAnalyze = analyzePrefixes.some((p) => norm.includes(normalizePromptSearch(p)));
  if (matchesAnalyze) {
    const targetText = extractTextAfterColonOrPrefix(trimmed, analyzePrefixes);
    if (targetText.length >= 2) {
      return { kind: 'ANALYZE_FOUR_PILLARS', targetText, isArabicPrompt };
    }
  }

  // 4. Coverage Ledger status intent
  const coverageSignals = [
    'تغطية القواعد العربية',
    'تغطيه القواعد العربيه',
    'تغطية الصرف والنحو',
    'تغطيه الصرف والنحو',
    'تغطية القواعد',
    'تغطيه القواعد',
    'القواعد العربية الأربعة',
    'القواعد العربيه الاربعه',
    'arabic rules coverage',
    'four pillar coverage',
    '4 pillar coverage',
    'sarf nahw balagha fasaha',
  ];
  if (coverageSignals.some((sig) => norm.includes(normalizePromptSearch(sig)))) {
    return { kind: 'COVERAGE_STATUS', isArabicPrompt };
  }

  return null;
}

// ============================================================================
// 2. LIVE WEB RULE HARVESTING & ZERO-REGEX ALGEBRAIC EXTRACTION
// ============================================================================

const PILLAR_WEB_QUERIES: Readonly<Record<ArabicRulePillar, string>> = {
  SARF: 'علم الصرف العربي الميزان الصرفي الإعلال الإدغام',
  NAHW: 'النحو العربي الإعراب النواسخ التمييز الحال',
  BALAGHAH: 'علم البلاغة العربية علم المعاني علم البيان علم البديع',
  FASAHAH: 'الفصاحة في اللغة العربية تنافر الحروف مخارج الحروف',
};

function classifySnippetPillar(
  text: string,
  fallback: ArabicRulePillar
): ArabicRulePillar {
  const norm = normalizePromptSearch(text);
  const scores: Record<ArabicRulePillar, number> = {
    SARF: 0,
    NAHW: 0,
    BALAGHAH: 0,
    FASAHAH: 0,
  };

  const sarfKeys = ['صرف', 'وزن', 'ميزان', 'جذر', 'اشتقاق', 'اعلال', 'ابدال', 'ادغام', 'مصدر', 'مشتق', 'مزيد', 'مجرد'];
  const nahwKeys = ['نحو', 'اعراب', 'مبتدا', 'خبر', 'فاعل', 'مفعول', 'نواسخ', 'جازم', 'ناصب', 'تمييز', 'حال', 'اضافه', 'نعت', 'شرط'];
  const balKeys = ['بلاغ', 'معاني', 'بيان', 'بديع', 'تشبيه', 'استعار', 'كناي', 'قصر', 'طباق', 'جناس', 'سجع', 'ايجاز', 'اطناب', 'تقديم'];
  const fasKeys = ['فصاح', 'تنافر', 'مخارج', 'حلق', 'غراب', 'ضعف التاليف', 'تعقيد', 'قياس', 'سلاس'];

  for (const k of sarfKeys) if (norm.includes(k)) scores.SARF += 2;
  for (const k of nahwKeys) if (norm.includes(k)) scores.NAHW += 2;
  for (const k of balKeys) if (norm.includes(k)) scores.BALAGHAH += 2;
  for (const k of fasKeys) if (norm.includes(k)) scores.FASAHAH += 2;

  let best: ArabicRulePillar = fallback;
  let bestScore = scores[fallback];
  const order: ArabicRulePillar[] = ['SARF', 'NAHW', 'BALAGHAH', 'FASAHAH'];
  for (const p of order) {
    if (scores[p] > bestScore) {
      bestScore = scores[p];
      best = p;
    }
  }
  return best;
}

function extractFirstCleanArabicSentence(snippet: string): string {
  const clean = snippet.trim();
  if (!clean) return '';
  let buf = '';
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (ch === '.' || ch === '؟' || ch === '!' || ch === '\n') {
      const candidate = buf.trim();
      if (candidate.length >= 24 && hasArabicScript(candidate)) {
        return candidate.slice(0, 220);
      }
      buf = '';
    } else {
      buf += ch;
    }
  }
  const tail = buf.trim();
  if (tail.length >= 18 && hasArabicScript(tail)) {
    return tail.slice(0, 220);
  }
  return clean.slice(0, 220);
}

function makeFormalWebPattern(pillar: ArabicRulePillar, titleAr: string, snippetAr: string): string {
  const toks = tokenizeArabicZeroRegex(`${titleAr} ${snippetAr}`);
  const rootSample = toks
    .filter((t) => t.bare.length >= 3)
    .slice(0, 3)
    .map((t) => t.bare)
    .join(' ∘ ');
  return `WebRule[${pillar}](${rootSample || titleAr}) ⊢ Verified_AR`;
}

export async function harvestArabicRulesFromWeb(params: {
  targetPillar: ArabicRulePillar | 'ALL';
  customTopicAr?: string;
  existingWebRules?: readonly WebAcquiredArabicRule[];
  searchProvider?: BroadWebSearchProvider;
}): Promise<WebRuleHarvestResult> {
  const provider = params.searchProvider ?? fetchServerBroadWebSearch;
  const existing = params.existingWebRules ?? [];
  const coverageBefore = computeArabicRuleCoverageLedger(existing);

  const pillarsToQuery: ArabicRulePillar[] =
    params.targetPillar === 'ALL'
      ? ['SARF', 'NAHW', 'BALAGHAH', 'FASAHAH']
      : [params.targetPillar];

  const queriesExecuted: string[] = [];
  const queriedSources: Array<{ title: string; sourceHost: string; url: string }> = [];
  const rawItemsWithFallback: Array<{ item: BroadWebSearchItem; fallbackPillar: ArabicRulePillar }> = [];

  try {
    for (const pillar of pillarsToQuery) {
      const q =
        params.customTopicAr && pillarsToQuery.length === 1
          ? `${params.customTopicAr} قواعد اللغة العربية`
          : PILLAR_WEB_QUERIES[pillar];
      queriesExecuted.push(q);
      const res = await provider({ query: q, lang: 'ar' });
      if (res.ok && res.results.length > 0) {
        for (const item of res.results.slice(0, 4)) {
          rawItemsWithFallback.push({ item, fallbackPillar: pillar });
          queriedSources.push({
            title: item.title,
            sourceHost: item.sourceHost,
            url: item.url,
          });
        }
      }
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Web rule search failed.';
    return {
      ok: false,
      targetPillar: params.targetPillar,
      queriesExecuted,
      queriedSources,
      newlyAcquiredRules: [],
      mergedWebRules: existing,
      coverageBefore,
      coverageAfter: coverageBefore,
      error: message,
      summaryAr: `تعذر الوصول إلى البحث الشبكي لاستخلاص قواعد العربية: ${message}`,
      summaryEn: `Failed to fetch Arabic linguistic rules from web: ${message}`,
    };
  }

  // Deduplicate against existing web rules by normalized title + pillar
  const seenKeys = new Set<string>(
    existing.map((r) => `${r.pillar}::${normalizeArabicTokenZeroRegex(r.titleAr)}`)
  );
  const newlyAcquiredRules: WebAcquiredArabicRule[] = [];
  const fetchedAt = new Date().toISOString();

  const LINGUISTIC_TITLE_MARKERS = [
    'صرف', 'نحو', 'بلاغ', 'فصاح', 'معاني', 'بيان', 'بديع', 'اعراب', 'وزن', 'ميزان',
    'اعلال', 'ابدال', 'ادغام', 'مشتق', 'مصدر', 'تمييز', 'حال', 'نواسخ', 'استعار',
    'تشبيه', 'كناي', 'قصر', 'طباق', 'جناس', 'سجع', 'مخارج', 'تنافر', 'قواعد', 'جمل', 'فعل', 'اسم',
    'مفعول', 'مطلق', 'استثناء', 'نداء', 'منادي', 'توكيد', 'ممنوع', 'نائب', 'مجهول', 'مقابل', 'لاجل', 'فاعل',
  ];
  const NON_ARABIC_LANG_EXCLUSIONS = [
    'انجليز', 'فرنس', 'المان', 'اسبان', 'ترك', 'فارس', 'عبر', 'صين', 'يابان', 'روس', 'ايطال', 'لاتين', 'هند', 'كوري',
  ];
  const BIBLIO_OR_NAV_NOISE = [
    'الطبعة', 'دار الفكر', 'دار الرائد', 'بيروت', 'قاموس كتاب', 'نشر دار', 'تحقيق:', 'ISBN',
  ];
  const FRAGMENT_STARTS = ['التي ', 'الذي ', 'الذين ', 'اللاتي ', 'مما ', 'حيث '];
  const DEFINITIONAL_MARKERS = [
    'هو ', 'هي ', 'يذكر', 'اسم ', 'فعل ', 'وصف ', 'مصدر ', 'تغيير', 'تشبيه',
    'تشترط', 'حرف ', 'جمل', 'منصوب', 'مرفوع', 'مجرور', 'مجزوم', 'يبين', 'يوضح', 'يفيد', 'يراد', 'قاعد',
  ];

  for (const { item, fallbackPillar } of rawItemsWithFallback) {
    const combinedText = `${item.title} ${item.snippet}`.trim();
    if (!hasArabicScript(combinedText)) continue;

    const titleAr = item.title.trim().slice(0, 80);
    const normTitle = normalizePromptSearch(titleAr);
    if (NON_ARABIC_LANG_EXCLUSIONS.some((bad) => normTitle.includes(bad))) continue;
    const hasLinguisticTitle = LINGUISTIC_TITLE_MARKERS.some((m) => normTitle.includes(m));
    if (!hasLinguisticTitle) continue;

    const pillar = classifySnippetPillar(combinedText, fallbackPillar);
    const key = `${pillar}::${normalizeArabicTokenZeroRegex(titleAr)}`;
    if (!titleAr || seenKeys.has(key)) continue;

    const ruleSummaryAr = extractFirstCleanArabicSentence(item.snippet || item.title);
    if (!ruleSummaryAr) continue;
    if (FRAGMENT_STARTS.some((prefix) => ruleSummaryAr.startsWith(prefix))) continue;
    if (BIBLIO_OR_NAV_NOISE.some((noise) => ruleSummaryAr.includes(noise))) continue;

    // Reject snippets containing Latin/English words or lacking Arabic grammatical/definitional substance
    let hasLatinWord = false;
    for (let i = 0; i < ruleSummaryAr.length; i++) {
      const c = ruleSummaryAr.charCodeAt(i);
      if ((c >= 0x0041 && c <= 0x005a) || (c >= 0x0061 && c <= 0x007a)) {
        hasLatinWord = true;
        break;
      }
    }
    if (hasLatinWord) continue;
    const normSummary = normalizePromptSearch(ruleSummaryAr);
    if (!DEFINITIONAL_MARKERS.some((m) => normSummary.includes(m))) continue;

    // Algebraically verify the harvested Arabic rule text through our 4-pillar engine!
    const verificationReport = analyzeArabicFourPillars(ruleSummaryAr, existing);
    const verifiedByFourPillars =
      verificationReport.tokenCount >= 4 && verificationReport.overallFluencyScore >= 55;

    if (!verifiedByFourPillars) continue;

    seenKeys.add(key);
    const ruleId = `WEB-${pillar.slice(0, 3)}-${existing.length + newlyAcquiredRules.length + 1}`;
    const formalPattern = makeFormalWebPattern(pillar, titleAr, ruleSummaryAr);
    const proofDigest = await sha256Hex(
      canonicalStringify({
        ruleId,
        pillar,
        titleAr,
        ruleSummaryAr,
        sourceUrl: item.url,
        algebraicScore: verificationReport.overallFluencyScore,
      })
    );

    newlyAcquiredRules.push({
      id: ruleId,
      pillar,
      titleAr,
      ruleSummaryAr,
      formalPattern,
      sourceHost: item.sourceHost,
      sourceUrl: item.url,
      fetchedAt,
      algebraicScore: verificationReport.overallFluencyScore,
      verifiedByFourPillars,
      proofDigest,
    });
  }

  const mergedWebRules = [...existing, ...newlyAcquiredRules];
  const coverageAfter = computeArabicRuleCoverageLedger(mergedWebRules);

  const steps: ProofDerivationStep[] = newlyAcquiredRules.map((r, idx) => ({
    stepId: `web-ar-rule-${idx + 1}`,
    rule: `WEB_ARABIC_RULE_GROUNDING_${r.pillar}`,
    inputs: [r.titleAr, r.sourceHost, r.sourceUrl],
    output: `${r.id}: ${r.formalPattern} [Fluency=${r.algebraicScore}%]`,
  }));

  const certificate = await mintProofCertificate({
    kind: 'UNIVERSAL_RULE_COMPILE',
    derivationSteps:
      steps.length > 0
        ? steps
        : [
            {
              stepId: 'web-ar-coverage-audit',
              rule: 'ARABIC_FOUR_PILLAR_WEB_COVERAGE_AUDIT',
              inputs: queriesExecuted.length > 0 ? queriesExecuted : ['FOUR_PILLAR_AUDIT'],
              output: `ActiveRules=${coverageAfter.totalActiveRules}/${coverageAfter.finiteCanonicalTarget} (${coverageAfter.overallCoveragePercent}%)`,
            },
          ],
    groundedReferences: [
      'ARABIC_FOUR_PILLAR_ALGEBRA',
      `COVERAGE_PCT:${coverageAfter.overallCoveragePercent}`,
      `WEB_RULES:${coverageAfter.totalWebRules}`,
      ...newlyAcquiredRules.map((r) => r.proofDigest),
    ],
  });

  const summaryAr =
    newlyAcquiredRules.length > 0
      ? `تم استخلاص وتوثيق ${newlyAcquiredRules.length} قاعدة عربية جديدة من الويب وفحصها جبرياً عبر الأركان الأربعة، لترتفع التغطية من ${coverageBefore.overallCoveragePercent}% إلى ${coverageAfter.overallCoveragePercent}% (${coverageAfter.totalActiveRules}/${coverageAfter.finiteCanonicalTarget} قاعدة).`
      : queriedSources.length > 0
        ? `تم فحص ${queriedSources.length} مصدراً من الويب؛ القواعد المستخلصة مدمجة مسبقاً في السجل (${coverageAfter.totalActiveRules}/${coverageAfter.finiteCanonicalTarget} قاعدة، ${coverageAfter.overallCoveragePercent}%).`
        : `لم يُعثر على نتائج عربية جديدة من الويب لهذا الاستعلام؛ تبقى التغطية النشطة ${coverageAfter.totalActiveRules}/${coverageAfter.finiteCanonicalTarget} قاعدة (${coverageAfter.overallCoveragePercent}%).`;

  const summaryEn =
    newlyAcquiredRules.length > 0
      ? `Harvested and algebraically verified +${newlyAcquiredRules.length} Classical Arabic rule(s) from the web, raising 4-pillar coverage from ${coverageBefore.overallCoveragePercent}% to ${coverageAfter.overallCoveragePercent}% (${coverageAfter.totalActiveRules}/${coverageAfter.finiteCanonicalTarget} rules).`
      : `Audited ${queriedSources.length} web source(s); active 4-pillar Arabic rule coverage stands at ${coverageAfter.overallCoveragePercent}% (${coverageAfter.totalActiveRules}/${coverageAfter.finiteCanonicalTarget} rules).`;

  return {
    ok: true,
    targetPillar: params.targetPillar,
    queriesExecuted,
    queriedSources,
    newlyAcquiredRules,
    mergedWebRules,
    coverageBefore,
    coverageAfter,
    certificate,
    summaryAr,
    summaryEn,
  };
}
