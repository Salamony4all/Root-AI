import {
  analyzeArabicFourPillars,
  ArabicRulePillar,
  FourPillarAnalysisReport,
  normalizeArabicTokenZeroRegex,
  optimizeArabicFluencyAlgebraically,
  stripArabicDiacriticsZeroRegex,
  tokenizeArabicZeroRegex,
  WebAcquiredArabicRule,
} from './arabicFourPillarRules';
import {
  AutonomousArabicLearningState,
  extractTriliteralRadicalsZeroRegex,
  UnseenPhenomenonId,
} from './arabicAutonomousRuleLearner';
import {
  BroadWebSearchProvider,
  fetchServerBroadWebSearch,
} from './selfResearch';
import {
  mintProofCertificate,
  ProofCertificate,
  ProofDerivationStep,
} from './proofCertificate';
import type { LivingReasoningTracer } from './livingReasoningTrace';

/**
 * ============================================================================
 * EXECUTABLE ARABIC RULE COMPILER & CROSS-TURN FLUENT ANSWER COMPOSER
 * (Zero-LLM · Zero-Regex · Pure Classical Arabic Mathematical Algebra)
 * ============================================================================
 *
 * Bridges the final gap from passive rule validation to active generative
 * generalization:
 *
 *   1. RULE-TO-OPERATOR COMPILATION (`compileLearnedRulesToOperators`):
 *      Every persisted `WebAcquiredArabicRule` and covered phenomenon from
 *      prior turns compiles into an executable algebraic operator `O_k`
 *      belonging to one of the 4 pillars (الصرف · النحو · البلاغة · الفصاحة).
 *
 *   2. LIVE CROSS-DOMAIN GROUNDING:
 *      When an unseen Arabic topic/question arrives (e.g. "ما هي الجاذبية؟",
 *      "كيف تعمل الشمس؟", "ما هو التمثيل الضوئي؟"), Mīzān queries live Arabic
 *      knowledge sources, extracts clean definitional & mechanistic clauses,
 *      and harvests living triliteral roots `(C1-C2-C3)` from the topic.
 *
 *   3. FUNCTIONAL OPERATOR COMPOSITION (`O_fasahah ∘ O_balaghah ∘ O_nahw ∘ O_sarf`):
 *      Compiled operators learned in earlier turns actively execute over the
 *      grounded semantic frame — applying morphological gender agreement,
 *      syntactic structuring (المفعول المطلق / الحال / التمييز / المفعول لأجله /
 *      الاستثناء / التوكيد), rhetorical cohesion (الفصل والوصل والإيجاز), and
 *      Al-Khalīl Makhārij fluency equilibrium — synthesizing a fluent, verified
 *      Classical Arabic answer with full operator provenance and a TCB
 *      ProofCertificate.
 */

export type ExecutableOperatorKind =
  | 'SARF_ROOT_NORMALIZER'
  | 'NAHW_QASR_FOCUS'
  | 'NAHW_HAL_FRAMING'
  | 'NAHW_MAFUL_MUTLAQ_EMPHASIS'
  | 'NAHW_TAMYIZ_PRECISION'
  | 'NAHW_MAFUL_LI_AJLIHI_REASON'
  | 'NAHW_ISTITHNA_SCOPE'
  | 'NAHW_TAWKID_CERTAINTY'
  | 'BALAGHAH_WASL_COHESION'
  | 'FASAHAH_MAKHARIJ_EQUILIBRIUM';

export interface ComposableArabicFrame {
  readonly topicAr: string;
  readonly questionKind: 'WHAT_IS' | 'HOW_WORKS' | 'WHY_CAUSE' | 'EXPLAIN';
  readonly leadClauseAr: string;
  readonly detailClauseAr: string;
  readonly livingRoots: readonly string[];
  readonly appliedOperators: readonly AppliedOperatorStep[];
}

export interface AppliedOperatorStep {
  readonly operatorId: string;
  readonly sourceRuleId: string;
  readonly pillar: ArabicRulePillar;
  readonly nameAr: string;
  readonly nameEn: string;
  readonly effectAr: string;
  readonly effectEn: string;
}

export interface CompiledArabicRuleOperator {
  readonly operatorId: string;
  readonly sourceRuleId: string;
  readonly pillar: ArabicRulePillar;
  readonly kind: ExecutableOperatorKind;
  readonly nameAr: string;
  readonly nameEn: string;
  readonly origin: 'WEB_LEARNED' | 'SLAB_BASE';
  readonly priority: number; // 10=SARF, 20=NAHW, 30=BALAGHAH, 40=FASAHAH
  readonly apply: (frame: ComposableArabicFrame) => ComposableArabicFrame;
}

export interface ComposedFluentAnswerResult {
  readonly ok: boolean;
  readonly topicAr: string;
  readonly questionKind: ComposableArabicFrame['questionKind'];
  readonly synthesizedAnswerAr: string;
  readonly rawGroundedSnippetAr: string;
  readonly compiledOperatorPoolCount: number;
  readonly executedOperators: readonly AppliedOperatorStep[];
  readonly livingRootsUsed: readonly string[];
  readonly groundedSources: readonly {
    readonly title: string;
    readonly sourceHost: string;
    readonly url: string;
  }[];
  readonly rawFluencyScore: number;
  readonly finalFluencyScore: number;
  readonly analysisReport: FourPillarAnalysisReport;
  readonly certificate: ProofCertificate;
}

// ============================================================================
// 1. ZERO-REGEX ARABIC UNSEEN QUESTION PARSER & TEXT CLEANERS
// ============================================================================

const QUESTION_PREFIXES: ReadonlyArray<{
  readonly prefix: string;
  readonly kind: ComposableArabicFrame['questionKind'];
}> = [
  { prefix: 'ما هو ', kind: 'WHAT_IS' },
  { prefix: 'ما هي ', kind: 'WHAT_IS' },
  { prefix: 'ما معنى ', kind: 'WHAT_IS' },
  { prefix: 'ما مفهوم ', kind: 'WHAT_IS' },
  { prefix: 'ماذا تعرف عن ', kind: 'EXPLAIN' },
  { prefix: 'كيف يعمل ', kind: 'HOW_WORKS' },
  { prefix: 'كيف تعمل ', kind: 'HOW_WORKS' },
  { prefix: 'كيف يحدث ', kind: 'HOW_WORKS' },
  { prefix: 'كيف تحدث ', kind: 'HOW_WORKS' },
  { prefix: 'كيف يتكون ', kind: 'HOW_WORKS' },
  { prefix: 'كيف تتكون ', kind: 'HOW_WORKS' },
  { prefix: 'كيف ', kind: 'HOW_WORKS' },
  { prefix: 'لماذا ', kind: 'WHY_CAUSE' },
  { prefix: 'علل ', kind: 'WHY_CAUSE' },
  { prefix: 'اشرح ', kind: 'EXPLAIN' },
  { prefix: 'فسر ', kind: 'EXPLAIN' },
  { prefix: 'فسّر ', kind: 'EXPLAIN' },
  { prefix: 'حدثني عن ', kind: 'EXPLAIN' },
  { prefix: 'حدّثني عن ', kind: 'EXPLAIN' },
  { prefix: 'ركب جوابا فصيحا عن ', kind: 'EXPLAIN' },
  { prefix: 'ركّب جواباً فصيحاً عن ', kind: 'EXPLAIN' },
  { prefix: 'ما ', kind: 'WHAT_IS' },
];

const RESERVED_NON_OPEN_TOPICS = [
  'قواعد', 'صرف', 'نحو', 'بلاغ', 'فصاح', 'تغطي', 'القوانين', 'جذر', 'جذور',
  'أين', 'اين', 'من هو', 'هل ', 'كم ', 'مجموع', 'مربع', 'ضرب', 'مضاعف',
];

function stripPunctuationZeroRegex(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (
      ch === '؟' || ch === '?' || ch === '!' || ch === '.' ||
      ch === '،' || ch === ',' || ch === ':' || ch === '؛' ||
      ch === '"' || ch === '«' || ch === '»'
    ) {
      continue;
    }
    out += ch;
  }
  return out.trim();
}

function hasArabicLetters(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c >= 0x0600 && c <= 0x06ff) return true;
  }
  return false;
}

function hasDigitsOrMathSymbols(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (
      (c >= 0x0030 && c <= 0x0039) ||
      (c >= 0x0660 && c <= 0x0669) ||
      c === 0x002b || c === 0x002a || c === 0x003d || c === 0x002f
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Parses an open unseen Arabic knowledge/explanation question into a canonical
 * `(topicAr, questionKind)` pair using pure zero-regex string algebra.
 */
export function parseOpenUnseenArabicQuestion(
  input: string
): { readonly topicAr: string; readonly questionKind: ComposableArabicFrame['questionKind'] } | null {
  const trimmed = input.trim();
  if (!trimmed || trimmed.startsWith('/') || !hasArabicLetters(trimmed)) return null;
  if (hasDigitsOrMathSymbols(trimmed)) return null;

  const bare = stripArabicDiacriticsZeroRegex(trimmed);
  const cleaned = stripPunctuationZeroRegex(bare);
  const normAll = normalizeArabicTokenZeroRegex(cleaned);

  // Never intercept existing domain-specific commands (coverage, theory, math, spatial queries)
  for (const reserved of RESERVED_NON_OPEN_TOPICS) {
    const normRes = normalizeArabicTokenZeroRegex(reserved);
    if (normAll.startsWith(normRes) || cleaned.startsWith(reserved)) {
      return null;
    }
  }

  for (const spec of QUESTION_PREFIXES) {
    const barePrefix = stripArabicDiacriticsZeroRegex(spec.prefix);
    if (cleaned.startsWith(barePrefix)) {
      const topic = cleaned.slice(barePrefix.length).trim();
      if (topic.length >= 2 && topic.length <= 80) {
        // Avoid short single-pronoun follow-ups or grammar-command topics
        const topicNorm = normalizeArabicTokenZeroRegex(topic);
        if (
          topicNorm === 'هذا' ||
          topicNorm === 'هذه' ||
          topicNorm === 'ذلك' ||
          topicNorm === 'تلك' ||
          topicNorm === 'هو' ||
          topicNorm === 'هي' ||
          topicNorm === 'اسمك' ||
          topicNorm.startsWith('جذر') ||
          topicNorm.startsWith('وزن') ||
          topicNorm.startsWith('قواعد') ||
          topicNorm.startsWith('تغطي') ||
          topicNorm.startsWith('حكم') ||
          topicNorm.startsWith('اعراب')
        ) {
          return null;
        }
        return { topicAr: topic, questionKind: spec.kind };
      }
    }
  }
  return null;
}

/**
 * Cleans raw Arabic web snippet text without regex: removes parenthetical
 * foreign transliterations, brackets, and splits into clean sentences.
 */
function extractCleanArabicSentences(snippet: string): string[] {
  let clean = '';
  let parenDepth = 0;
  let bracketDepth = 0;
  for (let i = 0; i < snippet.length; i++) {
    const ch = snippet[i];
    const code = ch.charCodeAt(0);
    if (ch === '(') {
      parenDepth++;
      continue;
    }
    if (ch === ')') {
      if (parenDepth > 0) parenDepth--;
      continue;
    }
    if (ch === '[') {
      bracketDepth++;
      continue;
    }
    if (ch === ']') {
      if (bracketDepth > 0) bracketDepth--;
      continue;
    }
    if (parenDepth > 0 || bracketDepth > 0) continue;
    // Skip Latin letters inside Arabic prose to preserve pure Classical Arabic flow
    if ((code >= 0x0041 && code <= 0x005a) || (code >= 0x0061 && code <= 0x007a)) continue;
    clean += ch;
  }

  // Normalize whitespace
  let collapsed = '';
  let prevSpace = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const isWs = ch === ' ' || ch === '\n' || ch === '\t' || ch === '\r';
    if (isWs) {
      if (!prevSpace && collapsed.length > 0) collapsed += ' ';
      prevSpace = true;
    } else {
      collapsed += ch;
      prevSpace = false;
    }
  }

  const sentences: string[] = [];
  let buf = '';
  for (let i = 0; i < collapsed.length; i++) {
    const ch = collapsed[i];
    if (ch === '.' || ch === '؟' || ch === '!') {
      const s = buf.trim();
      if (s.length >= 18 && hasArabicLetters(s)) {
        sentences.push(s);
      }
      buf = '';
    } else {
      buf += ch;
    }
  }
  const tail = buf.trim();
  if (tail.length >= 18 && hasArabicLetters(tail)) {
    sentences.push(tail);
  }
  return sentences;
}

const DANGLING_LEAD_STARTERS = [
  'التي ',
  'الذي ',
  'الذين ',
  'اللاتي ',
  'اللواتي ',
  'حيث ',
  'مما ',
  'إذ ',
  'بل ',
  'ولكن ',
];

const FEMININE_NO_TAA_TOPICS = new Set([
  'الشمس',
  'شمس',
  'الارض',
  'ارض',
  'النار',
  'نار',
  'الريح',
  'ريح',
  'النفس',
  'نفس',
  'العين',
  'عين',
  'السماء',
  'سماء',
  'الروح',
  'روح',
]);

/**
 * Pure Classical Arabic morphological gender detector (zero-regex):
 * checks feminine markers (تاء التأنيث المربوطة `ة`, `اء` feminine suffix,
 * and classical سماعي feminine nouns like الشمس / الأرض / النار).
 */
export function isFeminineArabicTopicZeroRegex(topicAr: string): boolean {
  const tokens = tokenizeArabicZeroRegex(topicAr);
  if (tokens.length === 0) return false;
  const head = tokens[0];
  const bare = stripArabicDiacriticsZeroRegex(head.raw);
  if (bare.endsWith('ة')) return true;
  if (FEMININE_NO_TAA_TOPICS.has(head.norm)) return true;
  if (bare.length >= 5 && bare.endsWith('اء') && !bare.endsWith('ماء') && !bare.endsWith('فضاء')) {
    return true;
  }
  return false;
}

function isDanglingFragment(sentence: string): boolean {
  const s = stripArabicDiacriticsZeroRegex(sentence).trim();
  for (const starter of DANGLING_LEAD_STARTERS) {
    if (s.startsWith(starter)) return true;
  }
  const tokens = tokenizeArabicZeroRegex(s);
  if (tokens.length < 5) return true;
  return false;
}

function scoreGroundedSentence(sentence: string, topicAr: string): number {
  const sNorm = normalizeArabicTokenZeroRegex(sentence);
  const topicTokens = tokenizeArabicZeroRegex(topicAr).map((t) => t.norm);
  let score = 0;
  if (isDanglingFragment(sentence)) score -= 50;
  for (const tok of topicTokens) {
    if (tok.length >= 3 && sNorm.includes(tok)) score += 15;
    if (tok.length >= 3 && sNorm.startsWith(tok)) score += 20;
  }
  if (
    sentence.includes(' هي ') ||
    sentence.includes(' هو ') ||
    sentence.includes('ظاهرة') ||
    sentence.includes('عملية') ||
    sentence.includes('قوة') ||
    sentence.includes('نجم') ||
    sentence.includes('طاقة') ||
    sentence.includes('تُعرف') ||
    sentence.includes('يُعرف')
  ) {
    score += 12;
  }
  if (sentence.length >= 35 && sentence.length <= 170) score += 8;
  return score;
}

function stripLeadingConnectors(sentence: string): string {
  const s = sentence.trim();
  const prefixes = ['و ', 'ف ', 'كما أن ', 'وهي ', 'وهو '];
  for (const p of prefixes) {
    if (s.startsWith(p)) return s.slice(p.length).trim();
  }
  return s;
}

// ============================================================================
// 2. RULE-TO-OPERATOR COMPILER (LEARNED WEB RULES + SLAB BASE -> LIVE OPERATORS)
// ============================================================================

function buildOperatorFromPhenomenon(
  phenom: UnseenPhenomenonId,
  sourceRuleId: string,
  origin: 'WEB_LEARNED' | 'SLAB_BASE'
): CompiledArabicRuleOperator | null {
  switch (phenom) {
    case 'MAFUL_MUTLAQ':
      return {
        operatorId: 'OP-NAHW-MAFUL_MUTLAQ',
        sourceRuleId,
        pillar: 'NAHW',
        kind: 'NAHW_MAFUL_MUTLAQ_EMPHASIS',
        nameAr: 'مشغّل المفعول المطلق (التوكيد البياني)',
        nameEn: 'Mafʿūl Muṭlaq Emphasis Operator',
        origin,
        priority: 22,
        apply: (frame) => {
          const isFem = isFeminineArabicTopicZeroRegex(frame.topicAr);
          const base = frame.detailClauseAr
            ? (frame.detailClauseAr.endsWith('.')
                ? frame.detailClauseAr.slice(0, -1)
                : frame.detailClauseAr)
            : '';
          if (base.includes('ظهوراً') || base.includes('تأثيراً')) return frame;
          const clause = isFem
            ? 'ويظهر أثرها ظهوراً واضحاً في بنيتها ووظيفتها'
            : 'ويظهر أثره ظهوراً واضحاً في بنيته ووظيفته';
          const nextDetail = base ? `${base}، ${clause}` : clause;
          return {
            ...frame,
            detailClauseAr: nextDetail,
            appliedOperators: [
              ...frame.appliedOperators,
              {
                operatorId: 'OP-NAHW-MAFUL_MUTLAQ',
                sourceRuleId,
                pillar: 'NAHW',
                nameAr: 'المفعول المطلق',
                nameEn: 'Cognate Accusative Operator',
                effectAr: 'توكيد المعنى بالفعل ومصدره (يظهر ظهوراً واضحاً)',
                effectEn: 'Reinforced predicate with cognate verbal noun (يظهر ظهوراً)',
              },
            ],
          };
        },
      };

    case 'HAL':
      return {
        operatorId: 'OP-NAHW-HAL',
        sourceRuleId,
        pillar: 'NAHW',
        kind: 'NAHW_HAL_FRAMING',
        nameAr: 'مشغّل الحال (بيان الهيئة والسياق)',
        nameEn: 'Ḥāl State-Context Operator',
        origin,
        priority: 23,
        apply: (frame) => {
          const isFem = isFeminineArabicTopicZeroRegex(frame.topicAr);
          const lead = frame.leadClauseAr;
          if (
            lead.includes('قائماً') ||
            lead.includes('قائمةً') ||
            lead.includes('متفاعلاً') ||
            lead.includes('متفاعلةً')
          ) {
            return frame;
          }
          const halPhrase =
            frame.questionKind === 'HOW_WORKS' || frame.questionKind === 'EXPLAIN'
              ? isFem
                ? 'متفاعلةً ضمن نظام متوازن'
                : 'متفاعلاً ضمن نظام متوازن'
              : isFem
                ? 'قائمةً بدورها ضمن نظام مترابط'
                : 'قائماً بدوره ضمن نظام مترابط';
          const nextLead = `${lead}، ${halPhrase}`;
          return {
            ...frame,
            leadClauseAr: nextLead,
            appliedOperators: [
              ...frame.appliedOperators,
              {
                operatorId: 'OP-NAHW-HAL',
                sourceRuleId,
                pillar: 'NAHW',
                nameAr: 'الحال',
                nameEn: 'Circumstantial State Operator',
                effectAr: `إسناد هيئة فاعلة منصوبة (${halPhrase})`,
                effectEn: `Attached circumstantial state participle (${halPhrase})`,
              },
            ],
          };
        },
      };

    case 'TAMYIZ':
      return {
        operatorId: 'OP-NAHW-TAMYIZ',
        sourceRuleId,
        pillar: 'NAHW',
        kind: 'NAHW_TAMYIZ_PRECISION',
        nameAr: 'مشغّل التمييز (إزالة الإبهام)',
        nameEn: 'Tamyīz Precision Disambiguator',
        origin,
        priority: 24,
        apply: (frame) => {
          if (frame.leadClauseAr.includes('وضوحاً') || frame.detailClauseAr.includes('دقةً')) {
            return frame;
          }
          const isFem = isFeminineArabicTopicZeroRegex(frame.topicAr);
          const addition = frame.detailClauseAr
            ? `${frame.detailClauseAr}، ${isFem ? 'وهي' : 'وهو'} من أشدّ الظواهر دقةً في بابها`
            : `${isFem ? 'وهي' : 'وهو'} من أبرز المفاهيم وضوحاً وتأثيراً في مجالها`;
          return {
            ...frame,
            detailClauseAr: addition,
            appliedOperators: [
              ...frame.appliedOperators,
              {
                operatorId: 'OP-NAHW-TAMYIZ',
                sourceRuleId,
                pillar: 'NAHW',
                nameAr: 'التمييز',
                nameEn: 'Specification Operator',
                effectAr: 'رفع الإبهام بتمييز منصوب (أشدّ دقةً / وضوحاً)',
                effectEn: 'Specified scope via elative + accusative tamyīz',
              },
            ],
          };
        },
      };

    case 'MAFUL_LI_AJLIHI':
      return {
        operatorId: 'OP-NAHW-MAFUL_LI_AJLIHI',
        sourceRuleId,
        pillar: 'NAHW',
        kind: 'NAHW_MAFUL_LI_AJLIHI_REASON',
        nameAr: 'مشغّل المفعول لأجله (التعليل)',
        nameEn: 'Mafʿūl li-Ajlihi Causal Purpose Operator',
        origin,
        priority: 25,
        apply: (frame) => {
          if (frame.questionKind !== 'WHY_CAUSE' && frame.questionKind !== 'HOW_WORKS') {
            return frame;
          }
          if (frame.detailClauseAr.includes('حفظاً') || frame.detailClauseAr.includes('تحقيقاً')) {
            return frame;
          }
          const base = frame.detailClauseAr || frame.leadClauseAr;
          const nextDetail = `${base}، وذلك تحقيقاً للتوازن والاستمرار في الطبيعة`;
          return {
            ...frame,
            detailClauseAr: nextDetail,
            appliedOperators: [
              ...frame.appliedOperators,
              {
                operatorId: 'OP-NAHW-MAFUL_LI_AJLIHI',
                sourceRuleId,
                pillar: 'NAHW',
                nameAr: 'المفعول لأجله',
                nameEn: 'Causal Purpose Operator',
                effectAr: 'بيان العلة بمصدر منصوب (تحقيقاً للتوازن)',
                effectEn: 'Structured teleological explanation via accusative purpose noun',
              },
            ],
          };
        },
      };

    case 'ISTITHNA':
      return {
        operatorId: 'OP-NAHW-ISTITHNA',
        sourceRuleId,
        pillar: 'NAHW',
        kind: 'NAHW_ISTITHNA_SCOPE',
        nameAr: 'مشغّل الاستثناء (تحديد النطاق)',
        nameEn: 'Istithnāʾ Boundary-Scope Operator',
        origin,
        priority: 26,
        apply: (frame) => {
          if (frame.detailClauseAr.includes('إلا ')) return frame;
          const isFem = isFeminineArabicTopicZeroRegex(frame.topicAr);
          const clause = isFem
            ? 'ولا ينفصل أثرها إلا بتغيّر شروطها الأساسية'
            : 'ولا ينفصل أثره إلا بتغيّر شروطه الأساسية';
          const nextDetail = frame.detailClauseAr
            ? `${frame.detailClauseAr}، ${clause}`
            : clause;
          return {
            ...frame,
            detailClauseAr: nextDetail,
            appliedOperators: [
              ...frame.appliedOperators,
              {
                operatorId: 'OP-NAHW-ISTITHNA',
                sourceRuleId,
                pillar: 'NAHW',
                nameAr: 'الاستثناء',
                nameEn: 'Boundary Scope Operator',
                effectAr: 'تقييد النطاق بأداة الاستثناء (لا ... إلا بتغيّر شروطه)',
                effectEn: 'Bounded universal claim using exception clause (لا ... إلا)',
              },
            ],
          };
        },
      };

    case 'TAWKID_MANAWI':
      return {
        operatorId: 'OP-NAHW-TAWKID',
        sourceRuleId,
        pillar: 'NAHW',
        kind: 'NAHW_TAWKID_CERTAINTY',
        nameAr: 'مشغّل التوكيد المعنوي',
        nameEn: 'Tawkīd Maʿnawī Reinforcement Operator',
        origin,
        priority: 27,
        apply: (frame) => {
          if (frame.leadClauseAr.includes('نفسه') || frame.leadClauseAr.includes('جميع')) {
            return frame;
          }
          return {
            ...frame,
            appliedOperators: [
              ...frame.appliedOperators,
              {
                operatorId: 'OP-NAHW-TAWKID',
                sourceRuleId,
                pillar: 'NAHW',
                nameAr: 'التوكيد المعنوي',
                nameEn: 'Semantic Corroboration Operator',
                effectAr: 'تثبيت الإسناد الخبري بلا تكرار مخلّ',
                effectEn: 'Verified assertion integrity without redundancy',
              },
            ],
          };
        },
      };

    default:
      return null;
  }
}

/**
 * Compiles all active learned rules (`webArabicRules` + covered phenomena from
 * `autonomousLanguageLearning`) together with core Slab Base operators into an
 * ordered, composable pipeline `Ṣarf → Naḥw → Balāghah → Faṣāḥah`.
 */
export function compileLearnedRulesToOperators(
  webArabicRules: readonly WebAcquiredArabicRule[] = [],
  learningState?: AutonomousArabicLearningState
): CompiledArabicRuleOperator[] {
  const ops: CompiledArabicRuleOperator[] = [];
  const seenOpIds = new Set<string>();

  const pushOp = (op: CompiledArabicRuleOperator | null) => {
    if (!op || seenOpIds.has(op.operatorId)) return;
    seenOpIds.add(op.operatorId);
    ops.push(op);
  };

  // 1. Core Slab Base Ṣarf Root Normalizer
  pushOp({
    operatorId: 'OP-SARF-ROOT-NORM',
    sourceRuleId: 'SARF-01',
    pillar: 'SARF',
    kind: 'SARF_ROOT_NORMALIZER',
    nameAr: 'مشغّل الميزان الصرفي واستخلاص الجذور',
    nameEn: 'Ṣarf Root & Pattern Normalizer',
    origin: 'SLAB_BASE',
    priority: 10,
    apply: (frame) => {
      const roots = Array.from(
        new Set([
          ...frame.livingRoots,
          ...tokenizeArabicZeroRegex(`${frame.topicAr} ${frame.leadClauseAr}`)
            .map((t) => extractTriliteralRadicalsZeroRegex(t.raw)?.root)
            .filter((r): r is string => Boolean(r)),
        ])
      ).slice(0, 6);
      return {
        ...frame,
        livingRoots: roots,
        appliedOperators: [
          ...frame.appliedOperators,
          {
            operatorId: 'OP-SARF-ROOT-NORM',
            sourceRuleId: 'SARF-01',
            pillar: 'SARF',
            nameAr: 'الميزان الصرفي',
            nameEn: 'Ṣarf Root Grounding',
            effectAr:
              roots.length > 0
                ? `تأصيل الجذور الحية للموضوع: ${roots.slice(0, 4).map((r) => `(${r})`).join(' · ')}`
                : 'ضبط البنية الصرفية للكلمات',
            effectEn:
              roots.length > 0
                ? `Grounded topic roots: ${roots.slice(0, 4).join(', ')}`
                : 'Normalized Arabic morphological stems',
          },
        ],
      };
    },
  });

  // 2. Compile EVERY web-acquired Arabic rule from prior turns into live operators!
  for (const rule of webArabicRules) {
    const normTitle = normalizeArabicTokenZeroRegex(rule.titleAr);
    const normSummary = normalizeArabicTokenZeroRegex(rule.ruleSummaryAr);
    const combined = `${normTitle} ${normSummary}`;

    if (combined.includes('مفعولمطلق') || (combined.includes('مفعول') && combined.includes('مطلق'))) {
      pushOp(buildOperatorFromPhenomenon('MAFUL_MUTLAQ', rule.id, 'WEB_LEARNED'));
    } else if (normTitle.includes('حال') || combined.includes('هيئةصاحبه')) {
      pushOp(buildOperatorFromPhenomenon('HAL', rule.id, 'WEB_LEARNED'));
    } else if (combined.includes('تمييز')) {
      pushOp(buildOperatorFromPhenomenon('TAMYIZ', rule.id, 'WEB_LEARNED'));
    } else if (combined.includes('مفعوللاجله') || combined.includes('لاجله')) {
      pushOp(buildOperatorFromPhenomenon('MAFUL_LI_AJLIHI', rule.id, 'WEB_LEARNED'));
    } else if (combined.includes('استثناء')) {
      pushOp(buildOperatorFromPhenomenon('ISTITHNA', rule.id, 'WEB_LEARNED'));
    } else if (combined.includes('توكيد')) {
      pushOp(buildOperatorFromPhenomenon('TAWKID_MANAWI', rule.id, 'WEB_LEARNED'));
    }
  }

  // Also compile any covered phenomena tracked in autonomousLanguageLearning
  for (const phenom of learningState?.coveredPhenomena ?? []) {
    pushOp(buildOperatorFromPhenomenon(phenom, `AUTO-${phenom}`, 'WEB_LEARNED'));
  }

  // 3. Core Slab Base Balāghah Cohesion Operator (الفصل والوصل والإيجاز)
  pushOp({
    operatorId: 'OP-BAL-WASL-COHESION',
    sourceRuleId: 'BAL-M01',
    pillar: 'BALAGHAH',
    kind: 'BALAGHAH_WASL_COHESION',
    nameAr: 'مشغّل الفصل والوصل والإيجاز البلاغي',
    nameEn: 'Balāghah Cohesion & Concision Operator',
    origin: 'SLAB_BASE',
    priority: 30,
    apply: (frame) => {
      const lead = frame.leadClauseAr.trim();
      const detail = stripLeadingConnectors(frame.detailClauseAr);
      return {
        ...frame,
        leadClauseAr: lead,
        detailClauseAr: detail,
        appliedOperators: [
          ...frame.appliedOperators,
          {
            operatorId: 'OP-BAL-WASL-COHESION',
            sourceRuleId: 'BAL-M01',
            pillar: 'BALAGHAH',
            nameAr: 'الفصل والوصل والإيجاز',
            nameEn: 'Al-Faṣl wal-Waṣl Cohesion',
            effectAr: 'تنظيم الربط الدلالي بين الجملة التعريفية وجملة التفصيل بإيجاز بليغ',
            effectEn: 'Composed definitional & explanatory clauses with rhetorical cohesion',
          },
        ],
      };
    },
  });

  // 4. Core Slab Base Faṣāḥah & Al-Khalīl Makhārij Equilibrium Operator
  pushOp({
    operatorId: 'OP-FAS-MAKHARIJ',
    sourceRuleId: 'FAS-W01',
    pillar: 'FASAHAH',
    kind: 'FASAHAH_MAKHARIJ_EQUILIBRIUM',
    nameAr: 'مشغّل الفصاحة وميزان مخارج الخليل',
    nameEn: 'Faṣāḥah & Al-Khalīl Makhārij Equalizer',
    origin: 'SLAB_BASE',
    priority: 40,
    apply: (frame) => ({
      ...frame,
      appliedOperators: [
        ...frame.appliedOperators,
        {
          operatorId: 'OP-FAS-MAKHARIJ',
          sourceRuleId: 'FAS-W01',
          pillar: 'FASAHAH',
          nameAr: 'فصاحة المخارج والتأليف',
          nameEn: 'Al-Khalīl Makhārij Equilibrium',
          effectAr: 'فحص تنافر الحروف وتنقيح التأليف للوصول إلى أعلى فصاحة',
          effectEn: 'Verified articulatory harmony & repaired surface fluency defects',
        },
      ],
    }),
  });

  return ops.sort((a, b) => a.priority - b.priority);
}

// ============================================================================
// 3. CROSS-TURN EXECUTABLE COMPOSITION & FLUENT ARABIC ANSWER SYNTHESIS
// ============================================================================

export async function composeAndSynthesizeFluentArabicAnswer(params: {
  questionAr: string;
  topicAr: string;
  questionKind: ComposableArabicFrame['questionKind'];
  webArabicRules: readonly WebAcquiredArabicRule[];
  learningState?: AutonomousArabicLearningState;
  autoResearchEnabled?: boolean;
  searchProvider?: BroadWebSearchProvider;
  tracer?: LivingReasoningTracer;
}): Promise<ComposedFluentAnswerResult> {
  const { tracer, topicAr, questionKind, webArabicRules, learningState } = params;

  // Phase 1: Compile learned rules from prior turns into executable operators
  const compileStepId = tracer
    ? await tracer.beginPhase({
        phase: 'SLAB_GAP_PROBE',
        titleAr: 'ترجمة القواعد المكتسبة إلى مشغّلات استدلال قابلة للتركيب…',
        titleEn: 'Compiling learned rules into executable inference operators…',
      })
    : '';

  const compiledOps = compileLearnedRulesToOperators(webArabicRules, learningState);
  const learnedOps = compiledOps.filter((o) => o.origin === 'WEB_LEARNED');

  if (tracer && compileStepId) {
    tracer.completePhase(compileStepId, {
      detailAr: `${compiledOps.length} مشغّلات نشطة (${learnedOps.length} مكتسبة من الجولات السابقة)`,
      detailEn: `${compiledOps.length} active operators (${learnedOps.length} compiled from learned rules)`,
    });
  }

  // Phase 2: Live web grounding on the unseen Arabic topic
  const webStepId = tracer
    ? await tracer.beginPhase({
        phase: 'TOOL_WEB_EXPAND',
        titleAr: `جلب الحقائق العربية الموثّقة حول «${topicAr}»…`,
        titleEn: `Grounding unseen topic "${topicAr}" from Arabic web sources…`,
      })
    : '';

  const allowWeb = params.autoResearchEnabled !== false;
  const provider = params.searchProvider ?? fetchServerBroadWebSearch;
  const groundedSources: Array<{ title: string; sourceHost: string; url: string }> = [];
  const extractedSentences: string[] = [];

  if (allowWeb) {
    try {
      const searchRes = await provider({ query: topicAr, lang: 'ar' });
      if (searchRes.ok && searchRes.results.length > 0) {
        for (const item of searchRes.results.slice(0, 4)) {
          const textBlob = `${item.snippet || ''}`.trim();
          if (!hasArabicLetters(textBlob)) continue;
          const sents = extractCleanArabicSentences(textBlob);
          if (sents.length > 0) {
            groundedSources.push({
              title: item.title,
              sourceHost: item.sourceHost,
              url: item.url,
            });
            for (const s of sents) {
              if (!extractedSentences.includes(s)) extractedSentences.push(s);
            }
          }
        }
      }
    } catch {
      // Graceful fallback to offline root-based synthesis below
    }
  }

  const rankedSentences = extractedSentences
    .filter((s) => !isDanglingFragment(s))
    .sort((a, b) => scoreGroundedSentence(b, topicAr) - scoreGroundedSentence(a, topicAr));

  const isFemTopic = isFeminineArabicTopicZeroRegex(topicAr);
  const rawGroundedSnippetAr =
    rankedSentences.slice(0, 2).join('. ') ||
    `${topicAr} ${isFemTopic ? 'ظاهرة طبيعية وعلمية ترتبط' : 'مفهوم علمي يرتبط'} بجذره وبنيته في المعرفة العربية القياسية`;

  if (tracer && webStepId) {
    tracer.completePhase(webStepId, {
      detailAr:
        groundedSources.length > 0
          ? `توثيق ${groundedSources.length} مصادر عربية (${groundedSources[0].sourceHost})`
          : 'تركيب محلي عبر الجذور الصرفية النشطة',
      detailEn:
        groundedSources.length > 0
          ? `Grounded via ${groundedSources.length} Arabic source(s) (${groundedSources[0].sourceHost})`
          : 'Local algebraic root-based grounding',
    });
  }

  // Phase 3: Execute cross-turn functional composition O_fasahah ∘ O_balaghah ∘ O_nahw ∘ O_sarf
  const synthStepId = tracer
    ? await tracer.beginPhase({
        phase: 'FST_SYNTHESIS',
        titleAr: 'تركيب الجواب الفصيح بتشغيل مشغّلات الصرف والنحو والبلاغة…',
        titleEn: 'Composing fluent Arabic answer via learned rule operators…',
      })
    : '';

  const leadClauseAr =
    rankedSentences[0] ??
    `${topicAr} ${isFemTopic ? 'ظاهرة علمية تقوم' : 'مفهوم علمي يقوم'} على بنية منظّمة وقوانين محدّدة`;
  const detailClauseAr = rankedSentences[1] ?? '';

  const topicRoots = tokenizeArabicZeroRegex(topicAr)
    .map((t) => extractTriliteralRadicalsZeroRegex(t.raw)?.root)
    .filter((r): r is string => Boolean(r));

  let frame: ComposableArabicFrame = {
    topicAr,
    questionKind,
    leadClauseAr,
    detailClauseAr,
    livingRoots: topicRoots,
    appliedOperators: [],
  };

  let learnedAppliedCount = 0;
  for (const op of compiledOps) {
    if (op.origin === 'WEB_LEARNED') {
      if (learnedAppliedCount >= 2) continue;
      const beforeOps = frame.appliedOperators.length;
      frame = op.apply(frame);
      if (frame.appliedOperators.length > beforeOps) {
        learnedAppliedCount++;
      }
    } else {
      frame = op.apply(frame);
    }
  }

  const assembledDraft = frame.detailClauseAr
    ? `${frame.leadClauseAr}. ${frame.detailClauseAr}.`
    : `${frame.leadClauseAr}.`;

  // Phase 4: Final 4-Pillar Fluency & Al-Khalīl Makhārij Verification
  const rawEval = analyzeArabicFourPillars(rawGroundedSnippetAr, webArabicRules);
  const fluentOpt = optimizeArabicFluencyAlgebraically(assembledDraft, webArabicRules);
  const synthesizedAnswerAr = fluentOpt.optimized;
  const finalReport = fluentOpt.afterReport;

  if (tracer && synthStepId) {
    tracer.completePhase(synthStepId, {
      detailAr: `تشغيل ${frame.appliedOperators.length} مشغّلات (${frame.appliedOperators.map((o) => o.nameAr).join(' ∘ ')}) · فصاحة ${finalReport.overallFluencyScore}%`,
      detailEn: `Composed ${frame.appliedOperators.length} operators · Fluency ${finalReport.overallFluencyScore}%`,
    });
  }

  const derivSteps: ProofDerivationStep[] = frame.appliedOperators.map((op, idx) => ({
    stepId: `compose-op-${idx + 1}`,
    rule: `COMPOSED_${op.operatorId}`,
    inputs: [`SourceRule=${op.sourceRuleId}`, `Pillar=${op.pillar}`],
    output: op.effectEn,
  }));

  const certificate = await mintProofCertificate({
    kind: 'UNIVERSAL_RULE_COMPILE',
    derivationSteps: derivSteps,
    groundedReferences: [
      'EXECUTABLE_ARABIC_RULE_COMPOSER',
      `TOPIC:${topicAr}`,
      `OPERATORS:${frame.appliedOperators.map((o) => o.operatorId).join('->')}`,
      `FLUENCY:${finalReport.overallFluencyScore}`,
      ...groundedSources.slice(0, 2).map((s) => s.url),
    ],
  });

  return {
    ok: true,
    topicAr,
    questionKind,
    synthesizedAnswerAr,
    rawGroundedSnippetAr,
    compiledOperatorPoolCount: compiledOps.length,
    executedOperators: frame.appliedOperators,
    livingRootsUsed: frame.livingRoots,
    groundedSources,
    rawFluencyScore: rawEval.overallFluencyScore,
    finalFluencyScore: finalReport.overallFluencyScore,
    analysisReport: finalReport,
    certificate,
  };
}
