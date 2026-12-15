/**
 * Mīzān Deterministic Rule-Based Fluency Critique & Refinement Loop (ZERO-LLM)
 *
 * Implements a genuine generate → critique → rewrite → re-critique → converge loop
 * over Mīzān's own candidate responses (and arbitrary user text via `/fluency` or `refine`).
 *
 * Design principles:
 *   1. 100% deterministic CPU TypeScript. Zero LLM calls, zero hardcoded topic answers.
 *   2. Explicit 8-rule linguistic & discourse critic (`R-FLU-01` .. `R-FLU-08`) scoring 0–100
 *      across both English and Arabic:
 *        - R-FLU-01: Telemetry / System-Dump Leakage Guard
 *        - R-FLU-02: Surface Grammar, Article Agreement & Punctuation
 *        - R-FLU-03: Lexical Repetition, Tautology & Subject Redundancy
 *        - R-FLU-04: Discourse Cohesion & Rhetorical Connectives
 *        - R-FLU-05: Query-Intent Alignment (Answer-First Principle)
 *        - R-FLU-06: Ontological Grounding & Arabic Root Integration
 *        - R-FLU-07: Bilingual Script Cleanliness & Readability
 *        - R-FLU-08: Conciseness & Sentence Rhythm (Al-Ījāz)
 *   3. Monotonic Tropical acceptance guard: every refinement pass is re-evaluated by the
 *      exact same critic and accepted only if it strictly improves fluency score or reduces
 *      rule violations without regressing quality.
 *   4. Cryptographic SHA-256 sealing of the full pass-by-pass refinement trajectory.
 */

import { ArabicOntologyPack, DEFAULT_ARABIC_ONTOLOGY, getSubsumptionChain } from './arabicOntology';
import { canonicalStringify, sha256Hex } from './proof';
import type { ProofCertificate } from './proofCertificate';
import { stripDiacritics } from './unzipper';

export type FluencyLanguage = 'EN' | 'AR';

export type FluencyIntent =
  | 'CONCEPT_EXPLAIN'
  | 'RELATIONAL_BRIDGE'
  | 'DEDUCTION_ANSWER'
  | 'FACT_COMMIT'
  | 'CORRESPONDENCE'
  | 'CAPABILITY_QUERY'
  | 'GENERAL_RESPONSE';

export type FluencyRuleId =
  | 'R-FLU-01'
  | 'R-FLU-02'
  | 'R-FLU-03'
  | 'R-FLU-04'
  | 'R-FLU-05'
  | 'R-FLU-06'
  | 'R-FLU-07'
  | 'R-FLU-08'
  | 'R-FLU-09'
  | 'R-FLU-10';

export type QueryIntentKind =
  | 'WHAT_IS'
  | 'HOW_RELATES'
  | 'WHY'
  | 'EXPAND'
  | 'CAPABILITY'
  | 'FACT_QUERY'
  | 'ASSERTION'
  | 'GENERAL';

export type CapabilityCategory =
  | 'PROCESS_INFO'
  | 'VERIFY_REASON'
  | 'WRITE_DRAFT'
  | 'EXPLAIN_CONNECT'
  | 'COMPUTE_CODE'
  | 'TRANSLATE_ARABIC'
  | 'CRAFT_WORKBENCH'
  | 'SELF_GROUNDING'
  | 'OVERVIEW'
  | 'BOUNDARY_EXTERNAL_ACTION'
  | 'BOUNDARY_MEDIA_GEN'
  | 'BOUNDARY_PRIVATE_ACCESS'
  | 'GENERAL_OPEN';

export interface SelfGroundingSnapshot {
  factCount: number;
  ruleCount: number;
  skillCount: number;
  craftToolCount: number;
  symbolicToolCount: number;
  artifactCount: number;
  grownSeedCount: number;
  sampleFactSummaries?: string[];
  verifiedSelfClauseAr?: string;
}

export interface CapabilityQueryPlan {
  language: FluencyLanguage;
  category: CapabilityCategory;
  isSupported: boolean;
  actionVerb: string;
  targetObject: string;
  arabicTitle: string;
  arabicRoots: string[];
  rawPrompt: string;
  selfGrounding?: SelfGroundingSnapshot;
}

export interface FluencyViolation {
  ruleId: FluencyRuleId;
  ruleName: string;
  severity: 'HIGH' | 'MEDIUM' | 'LOW';
  penalty: number;
  detail: string;
  span?: string;
}

export interface FluencyCritiqueReport {
  score: number;
  maxScore: 100;
  violations: FluencyViolation[];
  wordCount: number;
  sentenceCount: number;
  avgSentenceWords: number;
  connectiveCount: number;
  anaphoraCount: number;
  passed: boolean;
}

export interface FluencyPassRecord {
  pass: number;
  draft: string;
  score: number;
  delta: number;
  violationsBefore: FluencyRuleId[];
  appliedTransform: string;
  rationale: string;
}

export interface FluencyConceptInput {
  term: string;
  arabicSurface: string;
  root: string;
  categories?: Array<{ en: string; ar: string; root: string }>;
  ontologyParents?: string[];
  properties?: string[];
  extract?: string;
  sourceHost?: string;
  verifiedClause?: string;
  factId?: string;
}

export interface FluencySourceContext {
  language: FluencyLanguage;
  intent: FluencyIntent;
  userPrompt: string;
  rawDraft: string;
  primaryConcept?: FluencyConceptInput;
  secondaryConcept?: FluencyConceptInput;
  bridgeConcept?: {
    titleEn: string;
    arabicSurface: string;
    root: string;
    extract?: string;
    properties?: string[];
    sourceHost?: string;
  };
  sharedTerms?: string[];
  verifiedClauses?: Array<{ clause: string; factId?: string }>;
  capabilityPlan?: CapabilityQueryPlan;
  deductionChain?: {
    conclusionEn: string;
    conclusionAr: string;
    premisesEn?: string[];
    appliedRuleIds?: string[];
    causalExplanationEn?: string;
    causalExplanationAr?: string;
  };
  nextSuggestions?: string[];
  ontology?: ArabicOntologyPack;
  /** Read-only TCB certificate when realizing an already-proven graph; fluencyLoop can NEVER mint one */
  proofCertificate?: ProofCertificate;
  targetScore?: number;
  maxIterations?: number;
  elevatedStyle?: boolean;
}

export interface FluencyLoopTrace {
  language: FluencyLanguage;
  intent: FluencyIntent;
  queryIntent: QueryIntentKind;
  initialScore: number;
  finalScore: number;
  converged: boolean;
  totalPasses: number;
  passes: FluencyPassRecord[];
  remainingViolations: FluencyViolation[];
  appliedTransforms: string[];
  loopHash?: string;
}

export interface FluencyLoopResult {
  initialDraft: string;
  finalText: string;
  initialCritique: FluencyCritiqueReport;
  finalCritique: FluencyCritiqueReport;
  trace: FluencyLoopTrace;
}

// ============================================================================
// 1. LINGUISTIC RULE TABLES (DISCOURSE CONNECTIVES, TELEMETRY GUARDS, ANAPHORA)
// ============================================================================

const TELEMETRY_PATTERNS: ReadonlyArray<{ re: RegExp; label: string }> = [
  { re: /\bWeb Seed Grown:/i, label: 'Web Seed Grown telemetry' },
  { re: /\bGrown new seed\b/i, label: 'Grown new seed telemetry' },
  { re: /\bRecalled active seed\b/i, label: 'Recalled active seed telemetry' },
  { re: /\bVerified Arabic Core IR:/i, label: 'Verified Arabic Core IR dump' },
  { re: /\bArabic Core IR:/i, label: 'Arabic Core IR dump' },
  { re: /\bSeed Bridge:/i, label: 'Seed Bridge key-value dump' },
  { re: /\bLive Growing Graph:/i, label: 'Live Growing Graph dump' },
  { re: /\bSource SHA-256:/i, label: 'Source SHA-256 dump' },
  { re: /\bCross-session graph matched\b/i, label: 'Cross-session telemetry' },
  { re: /\bGrounded Bridge Discovered:/i, label: 'Grounded Bridge telemetry' },
  { re: /\bArabic Root \([^)]+\):/, label: 'Arabic Root key-value dump' },
  { re: /\bTaxonomic Graph \(IS_A\):/i, label: 'Taxonomic Graph key-value dump' },
  { re: /·\s*\[F\d+\]/, label: 'Inline internal fact badge' },
  { re: /←\[[^\]]+\]→/, label: 'ASCII graph arrow dump' },
  { re: /\banchored on Arabic Core root\b|\bvia SKELETON\b|\bDictionary Seed Grown:/i, label: 'Seed skeleton telemetry' },
];

const EN_CONNECTIVES_RE =
  /\b(?:because|therefore|specifically|in particular|furthermore|moreover|however|through|while|whereas|consequently|as a result|building on|in addition|together|similarly|by contrast|notably|in turn|within|more broadly|in practice|in essence|instead|rather)\b/gi;

const AR_CONNECTIVES_RE =
  /(?:لِأَنَّ|لأنّ|لأن|وبذلك|وَبِذَلِكَ|وتحديدًا|وَتَحْدِيدًا|كما أنّ|كَمَا أَنَّ|ومن خلال|وَمِنْ خِلَالِ|وعليه|وَعَلَيْهِ|علاوة على ذلك|إضافة إلى|في المقابل|بينما|إذ|مما|وضمن|وَيَرْتَبِطُ|ويرتبط|وهكذا|وبالتالي|وبصورة أوسع|وعمليًّا|ولكن|لكنني)/g;

const BOILERPLATE_PATTERNS: ReadonlyArray<{ re: RegExp; label: string }> = [
  { re: /\bacross your active knowledge graph\b/i, label: 'robotic graph boilerplate' },
  { re: /\bwithin Mīzān's ontology\b/i, label: 'repetitive self-referential ontology framing' },
  { re: /\bwithin a verified semantic graph\b/i, label: 'generic semantic-graph boilerplate' },
  { re: /\bopens natural follow-up paths toward\b/i, label: 'templated follow-up closing' },
];

const VAGUE_SUGGESTION_STOP = new Set([
  'encompasses', 'range', 'strong', 'positive', 'various', 'different', 'general', 'simple',
  'simplest', 'uses', 'used', 'using', 'makes', 'make', 'making', 'refers', 'refer', 'describes',
  'consists', 'contains', 'includes', 'including', 'occurs', 'occur', 'produce', 'produces',
  'series', 'mostly', 'large', 'small', 'high', 'long', 'short', 'good', 'great', 'deepest',
  'most', 'more', 'other', 'such', 'only', 'some', 'many', 'between', 'through', 'into', 'from',
  'that', 'this', 'with', 'which', 'their', 'about', 'there', 'where', 'when', 'while', 'also',
]);

const EN_ANAPHORA_RE = /\b(?:it|its|they|their|them|both|this|these|he|his|she|her)\b/gi;
const AR_ANAPHORA_RE = /(?:^|\s)(?:هو|هُوَ|هي|هِيَ|هما|هُمَا|وهو|وَهُوَ|وهي|وَهِيَ|وكلاهما|وَكِلَاهُمَا|ذلك|ذَلِكَ|تلك|تِلْكَ|هذا|هَذَا|هذه|هَذِهِ)(?=\s|$|[،.؟])/g;

const EN_A_BEFORE_VOWEL_RE = /\b(a)\s+([aeiou][a-z]{2,})\b/gi;
const EN_A_VOWEL_EXCEPTIONS = new Set([
  'unit', 'units', 'union', 'unique', 'universal', 'universe', 'university', 'use', 'useful',
  'user', 'users', 'usual', 'one', 'once', 'european', 'euphoria', 'utensil', 'utility',
]);

const EN_AN_BEFORE_CONSONANT_RE = /\b(an)\s+([bcdfghjklmnpqrstvwxyz][a-z]{2,})\b/gi;
const EN_AN_CONSONANT_EXCEPTIONS = new Set([
  'hour', 'hours', 'hourly', 'honest', 'honestly', 'honesty', 'honor', 'honour', 'heir', 'herb',
]);

const AR_ONTOLOGY_EN_GLOSS: Readonly<Record<string, string>> = {
  كائن: 'living organism',
  انسان: 'human',
  رجل: 'man',
  مراة: 'woman',
  مرأة: 'woman',
  امرأة: 'woman',
  طالب: 'student',
  عالم: 'scholar',
  كاتب: 'writer',
  مادة: 'matter',
  عنصر: 'chemical element',
  معدن: 'metal',
  حديد: 'iron',
  مركب: 'chemical compound',
  ماء: 'water',
  طبيعة: 'nature',
  ظاهرة: 'natural phenomenon',
  ريح: 'wind',
  طاقة: 'energy',
  قوة: 'physical force',
  جاذبية: 'gravity',
  نظام: 'structured system',
  منظومة: 'structured system',
  لغة: 'language',
  الة: 'machine',
  آلة: 'machine',
  حاسوب: 'computer',
  شعور: 'emotion',
  حب: 'love',
  عقل: 'mind',
  فكر: 'thought',
  علم: 'science',
  منطق: 'logic',
  منهج: 'method',
  تحليل: 'analysis',
  عضو: 'biological organ',
  قلب: 'heart',
  دماغ: 'brain',
  حياة: 'life',
  حقيقة: 'truth',
  مفهوم: 'concept',
};

// ============================================================================
// 2. QUERY-INTENT CLASSIFIER & TEXT UTILITIES
// ============================================================================

export function classifyQueryIntent(userPrompt: string): QueryIntentKind {
  const trimmed = userPrompt.trim();
  const low = trimmed.toLowerCase();
  const arNorm = stripDiacritics(trimmed);

  if (
    /^(?:expand|iterate|grow(?:\s+more)?|more|continue|elaborate|go\s+deeper)\b/i.test(low) ||
    /^(?:توسع|وسع|استمر|المزيد|اشرح اكثر)(?=\s|$|[؟?!.])/.test(arNorm)
  ) {
    return 'EXPAND';
  }
  if (
    /\b(?:why|reason|cause|causes)\b/i.test(low) ||
    /(?:^|\s)(?:لماذا|ليش|ما سبب)(?=\s|$|[؟?!.])/.test(arNorm)
  ) {
    return 'WHY';
  }
  if (
    /\b(?:how|relate|relates|relation|connect|connects|compare|between|link|affect|love|loves)\b/i.test(low) ||
    /(?:^|\s)(?:كيف|العلاقة|يرتبط|ترتبط|الفرق بين)(?=\s|$|[؟?!.])/.test(arNorm)
  ) {
    return 'HOW_RELATES';
  }
  if (
    /^(?:can\s+you|could\s+you|are\s+you(?:\s+able\s+to|\s+self[- ]?grounded|\s+grounded)?|is\s+(?:it|mizan|mīzān|this)\s+(?:self[- ]?grounded|grounded)|do\s+you|what\s+can\s+you|what\s+(?:is|are)\s+your|how\s+(?:do|are)\s+you|who\s+are\s+you|what\s+are\s+you|tell\s+me\s+about\s+yourself|help\s+me)\b/i.test(
      low
    ) ||
    /^(?:هل تستطيع|هل يمكنك|هل تقدر|تقدر|هل انت|هل هو|ماذا تستطيع|ما هي قدراتك|ما قدراتك|ما هي امكانياتك|ما هي ادواتك|ما هي مهاراتك|كيف تعمل|كيف تعالج|من انت|ساعدني)(?=\s|$|[؟?!.])/.test(arNorm)
  ) {
    return 'CAPABILITY';
  }
  if (
    /^(?:what\s+is|what\s+are|define|explain|describe|tell\s+me\s+about)\b/i.test(low) ||
    /^(?:ما هو|ما هي|ما معنى|عرف|اشرح)(?=\s|$|[؟?!.])/.test(arNorm) ||
    /^[a-zA-Z\u0600-\u06FF-]{2,28}\??$/.test(trimmed)
  ) {
    return 'WHAT_IS';
  }
  if (
    /^(?:does|do|is|are|was|were|who|where|when|can)\b/i.test(low) ||
    /^(?:هل|من|أين|اين|متى|ماذا)(?=\s|$|[؟?!.])/.test(arNorm) ||
    /[?؟]$/.test(trimmed)
  ) {
    return 'FACT_QUERY';
  }
  return trimmed.split(/\s+/).length >= 3 ? 'ASSERTION' : 'GENERAL';
}

/**
 * Deterministic Pragmatic Capability & Boundary Parser (EN & AR).
 * Recognizes first-person assistant capability queries ("Can you process information?",
 * "Can you send an email?", "What can you do?", "What is your abilities?",
 * "Is it self grounded?", "هل تستطيع معالجة المعلومات؟") so Mīzān
 * answers directly in first person with live self-grounded runtime introspection instead
 * of sending second-person phrases to Wikipedia.
 */
export function parseCapabilityOrMetaQuery(rawInput: string): CapabilityQueryPlan | null {
  const trimmed = rawInput.trim();
  if (!trimmed || trimmed.startsWith('/')) return null;

  const isAr = /[\u0600-\u06FF]/.test(trimmed);
  const low = trimmed.toLowerCase().replace(/[؟?!.,]+$/g, '').trim();
  const arNorm = stripDiacritics(trimmed)
    .replace(/[إأآٱ]/g, 'ا')
    .replace(/[؟?!.,،]+$/g, '')
    .trim();

  // Do NOT intercept explicit correspondence draft imperatives ("help me write a formal apology email...")
  if (/\b(?:formal|polite|firm|apology|reminder|invoice|meeting|delay)\b.*\b(?:email|letter|reply|message)\b/i.test(low)) {
    return null;
  }

  // Do NOT intercept explicit tool/skill/connector/agent-workflow/code synthesis imperatives
  if (
    /^(?:please\s+)?(?:build|create|generate|design|make|write|synthesize|compile|run|execute|orchestrate)\s+(?:a\s+|an\s+|me\s+a\s+|me\s+an\s+|deterministic\s+|verified\s+|reusable\s+|multi[- ]step\s+)?(?:(?:json|mcp|openai|function[- ]calling|api|webhook|database|agent|agentic|autonomous|typescript|ts|python|py|sql)\s+)*(?:tool|function\s+schema|tool\s+schema|mcp\s+tool|skill|connector|adapter|integration|agent\s+workflow|agentic\s+workflow|workflow|agent\s+pipeline|code|function|class|module|script|schema)\s+(?:in\s+(?:typescript|ts|python|py|sql)\s+)?(?:for|to|about|on|with|that)\s+/i.test(
      low
    )
  ) {
    return null;
  }

  // English capability / self-grounding / meta patterns
  if (!isAr) {
    // 0A. Self-grounding & epistemic architecture questions ("is it self grounded?", "are you self grounded?", "how are you grounded?")
    if (
      /^(?:is\s+(?:it|mizan|mīzān|this(?:\s+engine|\s+system|\s+app)?)|are\s+you|how\s+(?:are\s+you|is\s+it|is\s+mizan))\s+(?:truly\s+|fully\s+|really\s+)?(?:self[- ]?grounded|grounded|verified|self[- ]?verified|deterministic)(?:\s+.*)?$/.test(
        low
      ) ||
      /\bself[- ]?grounded\b/.test(low)
    ) {
      return {
        language: 'EN',
        category: 'SELF_GROUNDING',
        isSupported: true,
        actionVerb: 'ground',
        targetObject: 'all reasoning in live algebraic Arabic verification and workspace state',
        arabicTitle: 'التَّوْثِيقُ الذَّاتِيُّ الْمُحَقَّقُ · (و-ز-ن) (ع-ل-م) (و-ث-ق)',
        arabicRoots: ['و-ز-ن', 'ع-ل-م', 'و-ث-ق'],
        rawPrompt: trimmed,
      };
    }

    // 0B. General capability, ability, tool, skill, and identity questions
    // ("what is your abilities?", "what are your abilities?", "what can you do?", "what are your tools/skills?")
    if (
      /^(?:what\s+can\s+you\s+do|what\s+(?:is|are)\s+your\s+(?:abilities|ability|capabilities|capability|skills|skill|tools|tool|features|feature|powers|power|functions|function|strengths|architecture|knowledge)|what\s+(?:abilities|capabilities|tools|skills|features)\s+do\s+you\s+have|how\s+do\s+you\s+work|who\s+are\s+you|what\s+are\s+you|tell\s+me\s+about\s+(?:yourself|your\s+abilities|your\s+capabilities|mizan)|describe\s+(?:yourself|your\s+abilities|your\s+capabilities)|explain\s+your\s+(?:abilities|capabilities|architecture|tools|skills)|what\s+do\s+you\s+know|what\s+(?:is|are)\s+in\s+your\s+knowledge\s+base)$/.test(
        low
      )
    ) {
      return {
        language: 'EN',
        category: 'OVERVIEW',
        isSupported: true,
        actionVerb: 'reason',
        targetObject: 'language, facts, documents, and visual artifacts',
        arabicTitle: 'قُدْرَاتُ مِيزَانَ الْمَنْطِقِيَّةُ · (و-ز-ن) (ع-ل-م) (ن-ط-ق)',
        arabicRoots: ['و-ز-ن', 'ع-ل-م', 'ن-ط-ق'],
        rawPrompt: trimmed,
      };
    }

    const capMatch = low.match(
      /^(?:can\s+you|could\s+you|are\s+you\s+able\s+to|do\s+you\s+(?:know\s+how\s+to\s+)?|how\s+do\s+you|help\s+me(?:\s+to)?)\s+([a-z]+)(?:\s+(.*))?$/
    );
    if (!capMatch) return null;

    const verb = capMatch[1].trim();
    const rest = (capMatch[2] ?? '').trim();
    const fullAction = `${verb} ${rest}`.trim();

    // 1. Honest external-action boundaries
    if (
      /\b(?:send\s+(?:an?\s+)?(?:email|mail|message|sms|text)|call\s+(?:my|the)|phone|order|buy|purchase|book\s+(?:a\s+)?(?:flight|hotel|ticket)|transfer\s+money|pay\s+(?:my|the)\s+bill|post\s+on|tweet|deploy\s+to)\b/i.test(
        fullAction
      )
    ) {
      return {
        language: 'EN',
        category: 'BOUNDARY_EXTERNAL_ACTION',
        isSupported: false,
        actionVerb: verb,
        targetObject: rest || 'external actions',
        arabicTitle: 'حُدُودُ التَّنْفِيذِ الْخَارِجِيِّ',
        arabicRoots: ['ح-د-د', 'ر-س-ل', 'ك-ت-ب'],
        rawPrompt: trimmed,
      };
    }

    // 2. Supported Craft Eyes/Hands/Legs visual & document operations (SVG, OCR, PDF, DOCX, CSV, image crop/resize/parse)
    if (
      /\b(?:svg|pdf|docx|csv|ocr|chart|diagram|vectorize|cross[- ]?verify|reconcile)\b/i.test(fullAction) ||
      (/\b(?:inspect|parse|edit|recolor|crop|resize|invert|ground|verify|reconcile)\b/i.test(verb) &&
        /\b(?:image|picture|photo|file|document|invoice|contract|ledger|table)\b/i.test(fullAction))
    ) {
      return {
        language: 'EN',
        category: 'CRAFT_WORKBENCH',
        isSupported: true,
        actionVerb: verb,
        targetObject: rest || 'visual and document files',
        arabicTitle: 'مَشْغَلُ الْإِبْصَارِ وَالْإِنْشَاءِ وَالتَّحَقُّقِ · (ب-ص-ر) (ص-ن-ع) (و-ث-ق)',
        arabicRoots: ['ب-ص-ر', 'ص-ن-ع', 'و-ث-ق'],
        rawPrompt: trimmed,
      };
    }

    // 3. Honest media-generation boundaries (neural video, voice, song, 3D rendering)
    if (
      /\b(?:image|picture|photo|video|audio|music|song|draw|paint|sketch|render\s+3d|voice)\b/i.test(
        fullAction
      )
    ) {
      return {
        language: 'EN',
        category: 'BOUNDARY_MEDIA_GEN',
        isSupported: false,
        actionVerb: verb,
        targetObject: rest || 'media',
        arabicTitle: 'حُدُودُ التَّوْلِيدِ النَّصِّيِّ',
        arabicRoots: ['ح-د-د', 'ص-و-غ', 'ن-ط-ق'],
        rawPrompt: trimmed,
      };
    }

    // 4. Honest private-account boundaries
    if (
      /\b(?:bank|password|inbox|gmail|my\s+files|my\s+account|my\s+calendar|hack|login)\b/i.test(
        fullAction
      )
    ) {
      return {
        language: 'EN',
        category: 'BOUNDARY_PRIVATE_ACCESS',
        isSupported: false,
        actionVerb: verb,
        targetObject: rest || 'private accounts',
        arabicTitle: 'عَزْلُ الْخُصُوصِيَّةِ الْمَحَلِّيُّ',
        arabicRoots: ['أ-م-ن', 'ح-ف-ظ', 'و-ث-ق'],
        rawPrompt: trimmed,
      };
    }

    // 5. Supported deterministic capability domains
    if (/\b(?:process|analyze|analyse|parse|extract|summarize|organise|organize|understand|read|handle|interpret)\b/i.test(verb)) {
      return {
        language: 'EN',
        category: 'PROCESS_INFO',
        isSupported: true,
        actionVerb: verb,
        targetObject: rest || 'information',
        arabicTitle: 'مُعَالَجَةُ الْمَعْلُومَاتِ الْمُوَثَّقَةُ',
        arabicRoots: ['ع-ل-ج', 'ع-ل-م', 'ح-ل-ل'],
        rawPrompt: trimmed,
      };
    }
    if (/\b(?:verify|check|prove|deduce|infer|reason|validate|audit|detect|test|find)\b/i.test(verb)) {
      return {
        language: 'EN',
        category: 'VERIFY_REASON',
        isSupported: true,
        actionVerb: verb,
        targetObject: rest || 'statements and rules',
        arabicTitle: 'التَّحَقُّقُ وَالِاسْتِدْلَالُ الْمَنْطِقِيُّ',
        arabicRoots: ['ف-ح-ص', 'د-ل-ل', 'و-ث-ق'],
        rawPrompt: trimmed,
      };
    }
    if (/\b(?:write|draft|compose|reply|polish|refine|rewrite|edit|improve|generate)\b/i.test(verb)) {
      return {
        language: 'EN',
        category: 'WRITE_DRAFT',
        isSupported: true,
        actionVerb: verb,
        targetObject: rest || 'text and correspondence',
        arabicTitle: 'تَوْلِيدُ النُّصُوصِ وَصَقْلُهَا',
        arabicRoots: ['ك-ت-ب', 'ص-و-غ', 'ر-س-ل'],
        rawPrompt: trimmed,
      };
    }
    if (/\b(?:calculate|compute|solve|compile|code|program|evaluate)\b/i.test(verb)) {
      return {
        language: 'EN',
        category: 'COMPUTE_CODE',
        isSupported: true,
        actionVerb: verb,
        targetObject: rest || 'math and code',
        arabicTitle: 'الْحِسَابُ الدَّقِيقُ وَبِنَاءُ الشِّفْرَةِ',
        arabicRoots: ['ح-س-ب', 'ن-ظ-م', 'ع-م-ل'],
        rawPrompt: trimmed,
      };
    }
    if (/\b(?:translate|convert|normalize|conjugate|explain|define|compare|relate|connect|teach|learn|grow|answer|help)\b/i.test(verb)) {
      const isTrans = /\b(?:translate|arabic|dialect|conjugate|root|morphology)\b/i.test(fullAction);
      return {
        language: 'EN',
        category: isTrans ? 'TRANSLATE_ARABIC' : 'EXPLAIN_CONNECT',
        isSupported: true,
        actionVerb: verb,
        targetObject: rest || 'concepts',
        arabicTitle: isTrans ? 'الْجِسْرُ اللُّغَوِيُّ وَالتَّصْرِيفُ' : 'الشَّرْحُ وَالرَّبْطُ الْمَفَاهِيمِيُّ',
        arabicRoots: isTrans ? ['ل-غ-و', 'ص-ر-ف', 'ع-ل-م'] : ['ف-ه-م', 'ر-ب-ط', 'ع-ل-م'],
        rawPrompt: trimmed,
      };
    }

    return {
      language: 'EN',
      category: 'GENERAL_OPEN',
      isSupported: true,
      actionVerb: verb,
      targetObject: rest || 'your request',
      arabicTitle: 'الِاسْتِدْلَالُ الْعَامُّ الْمُوَثَّقُ',
      arabicRoots: ['ع-م-ل', 'ع-ل-م', 'و-ث-ق'],
      rawPrompt: trimmed,
    };
  }

  // Arabic capability / self-grounding / meta patterns
  if (/(?:موثق ذاتيا|ذاتي التوثيق)/.test(arNorm)) {
    return {
      language: 'AR',
      category: 'SELF_GROUNDING',
      isSupported: true,
      actionVerb: 'التوثيق الذاتي',
      targetObject: 'المعرفة والقواعد والأدوات النشطة',
      arabicTitle: 'التَّوْثِيقُ الذَّاتِيُّ الْمُحَقَّقُ · (و-ز-ن) (ع-ل-م) (و-ث-ق)',
      arabicRoots: ['و-ز-ن', 'ع-ل-م', 'و-ث-ق'],
      rawPrompt: trimmed,
    };
  }

  if (
    /^(?:ماذا تستطيع|وش تقدر|ايش تقدر|كيف تعمل|من انت|ما هي قدراتك|ما قدراتك|ما هي امكانياتك|ما امكانياتك|ما هي ادواتك|ما ادواتك|ما هي مهاراتك|ما مهاراتك|حدثني عن نفسك|عرفني بنفسك|ماذا تعرف)/.test(
      arNorm
    )
  ) {
    return {
      language: 'AR',
      category: 'OVERVIEW',
      isSupported: true,
      actionVerb: 'الاستدلال',
      targetObject: 'النصوص والمفاهيم والقواعد والملفات',
      arabicTitle: 'قُدْرَاتُ مِيزَانَ الْمَنْطِقِيَّةُ · (و-ز-ن) (ع-ل-م) (ن-ط-ق)',
      arabicRoots: ['و-ز-ن', 'ع-ل-م', 'ن-ط-ق'],
      rawPrompt: trimmed,
    };
  }

  const arCap = arNorm.match(
    /^(?:هل تستطيع|هل يمكنك|هل تقدر|تقدر|كيف تستطيع|كيف يمكنك|ساعدني في|ساعدني على)\s+(?:ان\s+)?(.+)$/
  );
  if (!arCap) return null;

  const arBody = arCap[1].trim();
  if (/ارسال بريد|ارسل ايميل|اتصال|حجز|شراء|دفع فاتورة|تحويل/.test(arBody)) {
    return {
      language: 'AR',
      category: 'BOUNDARY_EXTERNAL_ACTION',
      isSupported: false,
      actionVerb: 'تنفيذ',
      targetObject: arBody,
      arabicTitle: 'حُدُودُ التَّنْفِيذِ الْخَارِجِيِّ',
      arabicRoots: ['ح-د-د', 'ر-س-ل', 'ك-ت-ب'],
      rawPrompt: trimmed,
    };
  }
  if (/رسم|صورة|فيديو|صوت|موسيقى/.test(arBody)) {
    return {
      language: 'AR',
      category: 'BOUNDARY_MEDIA_GEN',
      isSupported: false,
      actionVerb: 'توليد',
      targetObject: arBody,
      arabicTitle: 'حُدُودُ التَّوْلِيدِ النَّصِّيِّ',
      arabicRoots: ['ح-د-د', 'ص-و-غ', 'ن-ط-ق'],
      rawPrompt: trimmed,
    };
  }
  if (/معالجة|تحليل|فهم|قراءة|استخراج|تلخيص|معلومات|بيانات/.test(arBody)) {
    return {
      language: 'AR',
      category: 'PROCESS_INFO',
      isSupported: true,
      actionVerb: 'معالجة',
      targetObject: arBody,
      arabicTitle: 'مُعَالَجَةُ الْمَعْلُومَاتِ الْمُوَثَّقَةُ',
      arabicRoots: ['ع-ل-ج', 'ع-ل-م', 'ح-ل-ل'],
      rawPrompt: trimmed,
    };
  }
  if (/تحقق|فحص|اثبات|استدلال|تدقيق/.test(arBody)) {
    return {
      language: 'AR',
      category: 'VERIFY_REASON',
      isSupported: true,
      actionVerb: 'التحقق من',
      targetObject: arBody,
      arabicTitle: 'التَّحَقُّقُ وَالِاسْتِدْلَالُ الْمَنْطِقِيُّ',
      arabicRoots: ['ف-ح-ص', 'د-ل-ل', 'و-ث-ق'],
      rawPrompt: trimmed,
    };
  }
  return {
    language: 'AR',
    category: 'GENERAL_OPEN',
    isSupported: true,
    actionVerb: 'التعامل مع',
    targetObject: arBody,
    arabicTitle: 'الِاسْتِدْلَالُ الْعَامُّ الْمُوَثَّقُ',
    arabicRoots: ['ع-م-ل', 'ع-ل-م', 'و-ث-ق'],
    rawPrompt: trimmed,
  };
}

function capitalizeFirst(s: string): string {
  if (!s) return s;
  return s[0].toUpperCase() + s.slice(1);
}

function splitIntoSentences(text: string): string[] {
  return text
    .replace(/\r\n/g, '\n')
    .split(/(?<=[.!?؟])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function countWords(text: string): number {
  const cleaned = text.replace(/[^\p{L}\p{N}-]+/gu, ' ').trim();
  return cleaned ? cleaned.split(/\s+/).length : 0;
}

/**
 * Strips parenthetical pronunciation/IPA noise from Wikipedia extracts
 * (e.g. "Iron (/ˈaɪərn/) is a chemical element" -> "Iron is a chemical element")
 * and returns up to `maxSentences` clean sentences.
 */
export function cleanGroundedExtract(extract: string | undefined, maxSentences = 2): string {
  if (!extract || !extract.trim()) return '';
  let text = extract
    // Remove pronunciation / IPA / listen parentheticals
    .replace(/\s*\([^)]*(?:\/[^/]+\/|listen|pronunciation|IPA|Greek|Latin|Old English|Arabic:)[^)]*\)/gi, '')
    .replace(/\s*\(\s*[;,]?\s*\)/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  const sentences = text
    .split(/(?<=[.!?؟])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 12);

  if (sentences.length === 0) return text;

  const chosen: string[] = [];
  let charBudget = 0;
  for (const s of sentences) {
    if (chosen.length >= maxSentences) break;
    if (chosen.length > 0 && charBudget + s.length > 290) break;
    chosen.push(s);
    charBudget += s.length;
  }
  return chosen.join(' ').trim();
}

function getOntologyEnglishChain(
  arabicSurface: string | undefined,
  ontology: ArabicOntologyPack
): string[] {
  if (!arabicSurface) return [];
  const rawChain = getSubsumptionChain(arabicSurface, ontology);
  const out: string[] = [];
  const seen = new Set<string>();
  const baseKey = stripDiacritics(arabicSurface).replace(/^ال/, '').replace(/[إأآٱ]/g, 'ا');
  for (const node of rawChain) {
    const k = stripDiacritics(node).replace(/^ال/, '').replace(/[إأآٱ]/g, 'ا');
    if (k === baseKey) continue;
    const en = AR_ONTOLOGY_EN_GLOSS[k] ?? AR_ONTOLOGY_EN_GLOSS[stripDiacritics(node).replace(/^ال/, '')];
    if (en && !seen.has(en)) {
      seen.add(en);
      out.push(en);
    }
  }
  return out;
}

function getOntologyArabicChain(
  arabicSurface: string | undefined,
  ontology: ArabicOntologyPack
): string[] {
  if (!arabicSurface) return [];
  const rawChain = getSubsumptionChain(arabicSurface, ontology);
  const baseKey = stripDiacritics(arabicSurface).replace(/^ال/, '').replace(/[إأآٱ]/g, 'ا');
  return rawChain.filter((node) => {
    const k = stripDiacritics(node).replace(/^ال/, '').replace(/[إأآٱ]/g, 'ا');
    return k !== baseKey;
  });
}

function formatIndefiniteArticleEn(nounPhrase: string): string {
  const trimmed = nounPhrase.trim();
  if (!trimmed) return trimmed;
  if (/^(?:a|an|the)\s+/i.test(trimmed)) return trimmed;
  const firstWord = trimmed.split(/\s+/)[0].toLowerCase().replace(/[^a-z]/g, '');
  if (!firstWord) return trimmed;
  if (/^[aeiou]/.test(firstWord) && !EN_A_VOWEL_EXCEPTIONS.has(firstWord)) {
    return `an ${trimmed}`;
  }
  if (EN_AN_CONSONANT_EXCEPTIONS.has(firstWord)) {
    return `an ${trimmed}`;
  }
  return `a ${trimmed}`;
}

function humanizePropertyEn(prop: string): string {
  const p = prop.trim();
  const sym = p.match(/^symbol:\s*(.+)$/i);
  if (sym) return `chemical symbol ${sym[1].trim()}`;
  const atom = p.match(/^atomic number:\s*(.+)$/i);
  if (atom) return `atomic number ${atom[1].trim()}`;
  return p.replace(/:\s*/g, ' ');
}

function isAnimateEnglishTerm(term: string, categories?: Array<{ en: string }>): boolean {
  const low = term.toLowerCase();
  if (/^(?:human|man|woman|person|student|scholar|writer|philosopher|musa|isa|salma|child|teacher|doctor)$/.test(low)) {
    return true;
  }
  return (categories ?? []).some((c) => /human|person|philosopher|scholar/i.test(c.en));
}

function inferEnglishPronounForConcept(c: FluencyConceptInput): { subj: string; poss: string } {
  const low = c.term.toLowerCase();
  if (/^(?:man|musa|isa|boy|father|brother)$/.test(low)) return { subj: 'he', poss: 'his' };
  if (/^(?:woman|salma|girl|mother|sister)$/.test(low)) return { subj: 'she', poss: 'her' };
  if (/^(?:humans|people|men|women|children|animals|birds|plants)$/.test(low)) {
    return { subj: 'they', poss: 'their' };
  }
  return { subj: 'it', poss: 'its' };
}

function isArabicFeminineSurface(surface: string): boolean {
  const bare = stripDiacritics(surface).replace(/^ال/, '').trim();
  return bare.endsWith('ة') || bare === 'ريح' || bare === 'نار' || bare === 'شمس' || bare === 'ارض' || bare === 'أرض';
}

// ============================================================================
// 3. DETERMINISTIC 8-RULE FLUENCY CRITIC (`critiqueResponseDraft`)
// ============================================================================

export function critiqueResponseDraft(
  draft: string,
  ctx: FluencySourceContext
): FluencyCritiqueReport {
  const text = draft.trim();
  const violations: FluencyViolation[] = [];
  const sentences = splitIntoSentences(text);
  const wordCount = countWords(text);
  const sentenceCount = Math.max(1, sentences.length);
  const avgSentenceWords = Number((wordCount / sentenceCount).toFixed(1));
  const queryIntent = classifyQueryIntent(ctx.userPrompt);
  const isAr = ctx.language === 'AR';

  const enConnectives = text.match(EN_CONNECTIVES_RE) ?? [];
  const arConnectives = text.match(AR_CONNECTIVES_RE) ?? [];
  const connectiveCount = isAr ? arConnectives.length : enConnectives.length;

  const enAnaphora = text.match(EN_ANAPHORA_RE) ?? [];
  const arAnaphora = text.match(AR_ANAPHORA_RE) ?? [];
  const anaphoraCount = isAr ? arAnaphora.length : enAnaphora.length;

  // R-FLU-01: Telemetry / System-Dump Leakage Guard
  const telemetryHits = TELEMETRY_PATTERNS.filter((p) => p.re.test(text));
  if (telemetryHits.length > 0) {
    violations.push({
      ruleId: 'R-FLU-01',
      ruleName: 'Telemetry Leakage Guard',
      severity: 'HIGH',
      penalty: Math.min(28, 16 + telemetryHits.length * 4),
      detail: `Contains raw engine telemetry (${telemetryHits.slice(0, 2).map((h) => h.label).join(', ')}) instead of natural prose.`,
      span: telemetryHits[0].label,
    });
  }

  // R-FLU-02: Surface Grammar, Article Agreement & Punctuation
  const grammarIssues: string[] = [];
  if (!text) {
    grammarIssues.push('empty response');
  } else {
    if (!/[.!?؟»"]$/.test(text)) {
      grammarIssues.push('missing terminal punctuation');
    }
    if (/\s{2,}/.test(text) || /\s+[.,!?؟]/.test(text)) {
      grammarIssues.push('irregular punctuation spacing');
    }
    if (/\.\.(?!\.)|,,/.test(text)) {
      grammarIssues.push('duplicated punctuation');
    }
    if (!isAr) {
      for (const s of sentences) {
        if (/^[a-z]/.test(s)) {
          grammarIssues.push(`uncapitalized sentence start ("${s.slice(0, 18)}")`);
          break;
        }
      }
      EN_A_BEFORE_VOWEL_RE.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = EN_A_BEFORE_VOWEL_RE.exec(text)) !== null) {
        if (!EN_A_VOWEL_EXCEPTIONS.has(m[2].toLowerCase())) {
          grammarIssues.push(`article mismatch ("${m[1]} ${m[2]}")`);
          break;
        }
      }
      EN_AN_BEFORE_CONSONANT_RE.lastIndex = 0;
      while ((m = EN_AN_BEFORE_CONSONANT_RE.exec(text)) !== null) {
        if (!EN_AN_CONSONANT_EXCEPTIONS.has(m[2].toLowerCase())) {
          grammarIssues.push(`article mismatch ("${m[1]} ${m[2]}")`);
          break;
        }
      }
    }
  }
  if (grammarIssues.length > 0) {
    violations.push({
      ruleId: 'R-FLU-02',
      ruleName: 'Surface Grammar & Punctuation',
      severity: grammarIssues.length >= 2 ? 'HIGH' : 'MEDIUM',
      penalty: Math.min(18, 6 + grammarIssues.length * 4),
      detail: `Surface polish needed: ${grammarIssues.join('; ')}.`,
      span: grammarIssues[0],
    });
  }

  // R-FLU-03: Lexical Repetition, Tautology & Subject Redundancy
  const immediateDup = text.match(/\b([a-zA-Z]{2,}|[\u0600-\u06FF]{2,})\s+\1\b/i);
  const repeatedSubjectLead = (() => {
    if (sentences.length < 2) return null;
    for (let i = 1; i < sentences.length; i++) {
      const prevLead = sentences[i - 1]
        .replace(/^(?:the|a|an)\s+/i, '')
        .split(/\s+/)[0]
        ?.toLowerCase()
        .replace(/[^a-z\u0600-\u06FF]/g, '');
      const currLead = sentences[i]
        .replace(/^(?:the|a|an)\s+/i, '')
        .split(/\s+/)[0]
        ?.toLowerCase()
        .replace(/[^a-z\u0600-\u06FF]/g, '');
      if (
        prevLead &&
        currLead &&
        prevLead.length >= 3 &&
        prevLead === currLead &&
        !/^(?:this|that|it|they|both|however|furthermore|moreover|therefore|specifically|because|within|together)$/i.test(
          prevLead
        )
      ) {
        return currLead;
      }
    }
    return null;
  })();
  const tautologyHit = text.match(/\b([a-z]{3,})\s+is\s+(?:a|an|the)?\s*\1\b/i);
  if (immediateDup || repeatedSubjectLead || tautologyHit) {
    const why = immediateDup
      ? `duplicated word "${immediateDup[0]}"`
      : tautologyHit
        ? `tautological clause "${tautologyHit[0]}"`
        : `adjacent sentences restart with the same noun "${repeatedSubjectLead}" without anaphora`;
    violations.push({
      ruleId: 'R-FLU-03',
      ruleName: 'Repetition & Anaphora Guard',
      severity: 'MEDIUM',
      penalty: 12,
      detail: `Lexical redundancy detected: ${why}.`,
      span: immediateDup?.[0] ?? repeatedSubjectLead ?? tautologyHit?.[0],
    });
  }

  // R-FLU-04: Discourse Cohesion & Rhetorical Connectives
  const expectsMultiSentenceCohesion =
    ctx.intent === 'CONCEPT_EXPLAIN' ||
    ctx.intent === 'RELATIONAL_BRIDGE' ||
    ctx.intent === 'DEDUCTION_ANSWER' ||
    sentences.length >= 2 ||
    ctx.elevatedStyle === true;
  if (expectsMultiSentenceCohesion && sentences.length >= 2 && connectiveCount === 0) {
    violations.push({
      ruleId: 'R-FLU-04',
      ruleName: 'Discourse Cohesion & Connectives',
      severity: 'MEDIUM',
      penalty: 12,
      detail: isAr
        ? 'الجمل متجاورة دون أداة ربط بلاغية أو استدلالية (مثل: وتحديدًا، ومن خلال، وبذلك).'
        : 'Multi-sentence response lacks an explicit discourse connective (e.g., Specifically, Through, Within, Furthermore, Therefore).',
    });
  }

  // R-FLU-05: Query-Intent Alignment (Answer-First Principle)
  if (ctx.primaryConcept) {
    const firstSentence = sentences[0] ?? '';
    const leadHasRawArrow = /[→↔]/.test(firstSentence);
    const hasRelationalPair = Boolean(ctx.secondaryConcept);
    const lowFirst = firstSentence.toLowerCase();
    const termALow = ctx.primaryConcept.term.toLowerCase();
    const termBLow = ctx.secondaryConcept?.term.toLowerCase() ?? '';

    if (leadHasRawArrow) {
      violations.push({
        ruleId: 'R-FLU-05',
        ruleName: 'Query-Intent Alignment',
        severity: 'HIGH',
        penalty: 14,
        detail: 'Opening line uses symbolic arrow notation instead of directly answering the prompt in a complete sentence.',
      });
    } else if (
      queryIntent === 'HOW_RELATES' &&
      hasRelationalPair &&
      !isAr &&
      !(lowFirst.includes(termALow) && lowFirst.includes(termBLow))
    ) {
      violations.push({
        ruleId: 'R-FLU-05',
        ruleName: 'Query-Intent Alignment',
        severity: 'MEDIUM',
        penalty: 12,
        detail: `Relational question should directly introduce how "${ctx.primaryConcept.term}" and "${ctx.secondaryConcept?.term}" connect in the opening sentence.`,
      });
    }
  }

  // R-FLU-06: Ontological Grounding & Arabic Root Integration
  if (
    (ctx.intent === 'CONCEPT_EXPLAIN' || ctx.intent === 'RELATIONAL_BRIDGE') &&
    ctx.primaryConcept?.root
  ) {
    const hasRootMention = text.includes(ctx.primaryConcept.root);
    const hasGroundedDetail =
      (ctx.primaryConcept.properties && ctx.primaryConcept.properties.length > 0
        ? ctx.primaryConcept.properties.some((p) => {
            const val = p.split(':')[1]?.trim() ?? p;
            return val.length >= 2 && text.toLowerCase().includes(val.toLowerCase());
          })
        : true);

    if (!hasRootMention || !hasGroundedDetail) {
      violations.push({
        ruleId: 'R-FLU-06',
        ruleName: 'Ontological & Root Grounding',
        severity: 'MEDIUM',
        penalty: 10,
        detail: !hasRootMention
          ? `Verified Arabic root (${ctx.primaryConcept.root}) is not woven into the explanation.`
          : 'Extracted grounded properties are missing from the synthesized explanation.',
      });
    }
  }

  // R-FLU-07: Bilingual Script Cleanliness & Readability
  if (!isAr) {
    // Allow graceful parenthetical Arabic roots like "(ر-ي-ح)" or "(ح-د-د)",
    // but penalize raw bilingual arrow dumps or long unframed Arabic clauses mixed into English prose
    const strippedAllowedRoots = text.replace(/\([أ-ي]-[أ-ي]-[أ-ي](?:-[أ-ي])?\)/g, '');
    const arabicWordsOutsideRoots = strippedAllowedRoots.match(/[\u0600-\u06FF]{2,}/g) ?? [];
    if (arabicWordsOutsideRoots.length >= 3 && ctx.intent !== 'FACT_COMMIT') {
      violations.push({
        ruleId: 'R-FLU-07',
        ruleName: 'Bilingual Script Cleanliness',
        severity: 'MEDIUM',
        penalty: 10,
        detail: `English prose contains ${arabicWordsOutsideRoots.length} raw inline Arabic tokens better placed in the dedicated Arabic header or trace.`,
      });
    }
  }

  // R-FLU-08: Conciseness & Rhythm (Al-Ījāz)
  const hasRichContext = Boolean(
    ctx.primaryConcept?.extract ||
      ctx.bridgeConcept?.extract ||
      ctx.capabilityPlan ||
      (ctx.primaryConcept?.categories && ctx.primaryConcept.categories.length > 0)
  );
  if (hasRichContext && wordCount < 14) {
    violations.push({
      ruleId: 'R-FLU-08',
      ruleName: 'Conciseness & Depth Balance (Al-Ījāz)',
      severity: 'LOW',
      penalty: 8,
      detail: `Response is overly terse (${wordCount} words) given rich verified context.`,
    });
  } else if (wordCount > 145) {
    violations.push({
      ruleId: 'R-FLU-08',
      ruleName: 'Conciseness & Depth Balance (Al-Ījāz)',
      severity: 'LOW',
      penalty: 8,
      detail: `Response exceeds concise prose budget (${wordCount} words > 145).`,
    });
  }

  // R-FLU-09: Anti-Boilerplate & Natural Register Guard
  const boilerplateHits = BOILERPLATE_PATTERNS.filter((p) => p.re.test(text));
  if (boilerplateHits.length > 0) {
    violations.push({
      ruleId: 'R-FLU-09',
      ruleName: 'Anti-Boilerplate & Natural Register',
      severity: 'MEDIUM',
      penalty: Math.min(14, 7 * boilerplateHits.length),
      detail: `Uses repetitive template phrasing (${boilerplateHits.map((b) => b.label).join(', ')}).`,
      span: boilerplateHits[0].label,
    });
  }

  // R-FLU-10: Pragmatic Speech-Act & First-Person Alignment
  if ((queryIntent === 'CAPABILITY' || ctx.intent === 'CAPABILITY_QUERY') && ctx.capabilityPlan) {
    const startsFirstPerson = isAr
      ? /^(?:نعم|لا أستطيع|أستطيع|يمكنني|أعمل)/.test(text)
      : /^(?:Yes\b|I can\b|I can't\b|I cannot\b|I process\b|I operate\b)/i.test(text);
    if (!startsFirstPerson) {
      violations.push({
        ruleId: 'R-FLU-10',
        ruleName: 'Pragmatic Speech-Act Alignment',
        severity: 'HIGH',
        penalty: 18,
        detail:
          'Capability question ("Can you...?") should open with a direct first-person answer ("Yes, I can..." or an honest boundary) instead of an abstract noun definition.',
      });
    }
  }

  const totalPenalty = violations.reduce((sum, v) => sum + v.penalty, 0);
  const score = Math.max(0, Math.min(100, 100 - totalPenalty));
  const target = ctx.targetScore ?? 92;

  return {
    score,
    maxScore: 100,
    violations,
    wordCount,
    sentenceCount,
    avgSentenceWords,
    connectiveCount,
    anaphoraCount,
    passed: score >= target && violations.every((v) => v.severity !== 'HIGH'),
  };
}

// ============================================================================
// 4. COMPOSITIONAL RULE-BASED PROSE REALIZERS (ZERO HARDCODED ANSWERS)
// ============================================================================

function composeConceptProseEn(ctx: FluencySourceContext, includeDepth: boolean, includeCohesion: boolean): string {
  const c = ctx.primaryConcept!;
  const ontology = ctx.ontology ?? DEFAULT_ARABIC_ONTOLOGY;
  const queryIntent = classifyQueryIntent(ctx.userPrompt);
  const cleanExtract = cleanGroundedExtract(c.extract, 1);
  const primaryCat = c.categories?.[0]?.en;
  const ontParents =
    c.ontologyParents && c.ontologyParents.length > 0
      ? c.ontologyParents
      : getOntologyEnglishChain(c.arabicSurface, ontology);
  const props = (c.properties ?? []).slice(0, 2).map(humanizePropertyEn);
  const pron = inferEnglishPronounForConcept(c);
  const subjectTitle = capitalizeFirst(c.term);

  // Sentence 1: Answer-First Lead
  let s1: string;
  if (cleanExtract && cleanExtract.length >= 20) {
    s1 = cleanExtract;
    if (queryIntent === 'EXPAND') {
      s1 = `Building on ${c.term.toLowerCase()}, ${s1[0].toLowerCase()}${s1.slice(1)}`;
    }
  } else if (primaryCat) {
    s1 = `${subjectTitle} is ${formatIndefiniteArticleEn(primaryCat)}.`;
  } else if (ontParents.length > 0) {
    s1 = `${subjectTitle} belongs to the ${ontParents[0]} category.`;
  } else {
    s1 = `${subjectTitle} is an active concept grounded in the Classical Arabic root (${c.root}).`;
  }
  if (!/[.!?]$/.test(s1)) s1 += '.';

  const parts: string[] = [s1];

  // Sentence 2: Ontological Grounding, Properties & Arabic Root
  if (includeDepth) {
    const clauses: string[] = [];
    if (ontParents.length > 0) {
      clauses.push(
        `belongs to the ${ontParents.slice(0, 3).join(' and ')} hierarchy`
      );
    } else if (primaryCat && !s1.toLowerCase().includes(primaryCat.toLowerCase())) {
      clauses.push(`is classified as ${formatIndefiniteArticleEn(primaryCat)}`);
    }

    if (props.length > 0) {
      const missingProps = props.filter((p) => {
        const keyVal = p.split(/\s+/).pop() ?? p;
        return !s1.toLowerCase().includes(keyVal.toLowerCase());
      });
      if (missingProps.length > 0) {
        clauses.push(`is characterized by ${missingProps.join(' and ')}`);
      }
    }

    const connective = includeCohesion
      ? ontParents.length > 0
        ? 'More broadly,'
        : 'In particular,'
      : 'In essence,';
    const rootPhrase = `rooted in the Classical Arabic (${c.root})`;

    if (clauses.length > 0) {
      const verbChain = clauses.join(' and ');
      parts.push(
        `${connective} ${pron.subj} ${verbChain}, ${rootPhrase}.`
      );
    } else if (!s1.includes(c.root)) {
      parts.push(
        `${connective} ${pron.subj} is ${rootPhrase} and verified through Classical Arabic syntax.`
      );
    }
  }

  // Optional Sentence 3 for elevated polish or second grounded sentence
  if (ctx.elevatedStyle) {
    const secondExtract = cleanGroundedExtract(c.extract, 2);
    const cleanSuggestions = (ctx.nextSuggestions ?? []).filter(
      (s) => s.length >= 4 && !VAGUE_SUGGESTION_STOP.has(s.toLowerCase())
    );
    if (secondExtract.length > cleanExtract.length + 20) {
      const extra = secondExtract.slice(cleanExtract.length).trim();
      if (extra) {
        parts.push(`In addition, ${extra[0].toLowerCase()}${extra.slice(1)}`);
      }
    } else if (cleanSuggestions.length > 0) {
      parts.push(
        `In practice, you can explore how ${pron.subj} connects to ${cleanSuggestions.slice(0, 2).join(' or ')}.`
      );
    } else {
      parts.push(
        `As a result, ${pron.subj} can now serve as a verified premise for follow-up questions and comparisons.`
      );
    }
  }

  return parts.join(' ');
}

function composeConceptProseAr(ctx: FluencySourceContext, includeDepth: boolean, includeCohesion: boolean): string {
  const c = ctx.primaryConcept!;
  const ontology = ctx.ontology ?? DEFAULT_ARABIC_ONTOLOGY;
  const fem = isArabicFeminineSurface(c.arabicSurface);
  const pron = fem ? 'هي' : 'هو';
  const verbBelong = fem ? 'تندرج' : 'يندرج';
  const verbRely = fem ? 'وتستند' : 'ويستند';
  const primaryCatAr = c.categories?.[0]?.ar;
  const ontAr = getOntologyArabicChain(c.arabicSurface, ontology);
  const cleanExtract = cleanGroundedExtract(c.extract, 1);
  const isExtractArabic = /[\u0600-\u06FF]/.test(cleanExtract);

  let s1: string;
  if (cleanExtract && isExtractArabic && cleanExtract.length >= 16) {
    s1 = cleanExtract;
  } else if (c.verifiedClause) {
    s1 = `${c.verifiedClause}، وهو مفهوم موثّق نحويًّا في صميم العربية.`;
  } else if (primaryCatAr) {
    s1 = `${c.arabicSurface} ${pron} ${primaryCatAr} موثّقة في المعجم العربي.`;
  } else {
    s1 = `${c.arabicSurface} مفهوم مشتق من الجذر العربي (${c.root}).`;
  }
  if (!/[.!?؟]$/.test(s1)) s1 += '.';

  const parts: string[] = [s1];

  if (includeDepth) {
    const lead = includeCohesion ? 'وتحديدًا، وضمن الأنطولوجيا العربية،' : 'وضمن الأنطولوجيا العربية،';
    if (ontAr.length > 0) {
      parts.push(
        `${lead} ${verbBelong} ضمن تسلسل ${ontAr.slice(0, 3).join(' ← ')}، ${verbRely} إلى الجذر الثلاثي (${c.root}).`
      );
    } else if (!s1.includes(c.root)) {
      parts.push(
        `${lead} ${verbRely} هذا المفهوم إلى الجذر الثلاثي (${c.root}) بدلالة منطقية متسقة.`
      );
    }
  }

  return parts.join(' ');
}

function composeBridgeProseEn(ctx: FluencySourceContext, includeDepth: boolean, includeCohesion: boolean): string {
  const a = ctx.primaryConcept!;
  const b = ctx.secondaryConcept!;
  const bridge = ctx.bridgeConcept;
  const ontology = ctx.ontology ?? DEFAULT_ARABIC_ONTOLOGY;

  const nameA = capitalizeFirst(a.term);
  const nameBLow = b.term.toLowerCase();
  const bridgeTitle = bridge?.titleEn;
  const bridgeExtract = cleanGroundedExtract(bridge?.extract, 1);
  const extractA = cleanGroundedExtract(a.extract, 1);
  const extractB = cleanGroundedExtract(b.extract, 1);

  const ontA = getOntologyEnglishChain(a.arabicSurface, ontology);
  const ontB = getOntologyEnglishChain(b.arabicSurface, ontology);
  const sharedOnt = ontA.filter((x) => ontB.includes(x));
  const sharedTerms = (ctx.sharedTerms ?? []).filter(
    (t) => t.length >= 4 && !/^(?:before|after|other|their|which|about|where|there)$/i.test(t)
  );
  const bridgeProps = (bridge?.properties ?? []).slice(0, 2).map(humanizePropertyEn);
  const propsA = (a.properties ?? []).slice(0, 2).map(humanizePropertyEn);

  const parts: string[] = [];

  // Sentence 1: Direct Relational Answer
  if (bridgeTitle && bridgeExtract) {
    const escapedBridge = bridgeTitle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const strippedIs = bridgeExtract
      .replace(new RegExp(`^${escapedBridge}\\s+(?:is|are)\\s+`, 'i'), '')
      .replace(/\.$/, '');
    const strippedBare = bridgeExtract
      .replace(new RegExp(`^${escapedBridge}\\s+`, 'i'), '')
      .replace(/\.$/, '');
    const cleanBDef = (
      strippedIs !== bridgeExtract.replace(/\.$/, '') ? strippedIs : strippedBare
    ).trim();
    const isRedundantEcho =
      !cleanBDef ||
      cleanBDef.toLowerCase() === bridgeTitle.toLowerCase() ||
      cleanBDef.split(/\s+/).length < 2;
    const startsWithVerb =
      /^(?:encompasses|refers|describes|represents|connects|links|involves|is|are|occurs|produces|enables|allows|combines|measures|governs)\b/i.test(
        cleanBDef
      );
    if (isRedundantEcho) {
      // Non-negotiable Kernel Invariant #1: Never fabricate tautological "verified" relational prose
      // when no grounded extract or ProofCertificate substantiates the bridge.
      return '';
    } else if (startsWithVerb) {
      parts.push(
        `${nameA} and ${nameBLow} connect through ${bridgeTitle.toLowerCase()}, which ${cleanBDef[0].toLowerCase()}${cleanBDef.slice(1)}.`
      );
    } else {
      parts.push(
        `${nameA} and ${nameBLow} connect through ${bridgeTitle.toLowerCase()}, ${cleanBDef[0].toLowerCase()}${cleanBDef.slice(1)}.`
      );
    }
  } else if (extractA && extractB) {
    const shortA = extractA.replace(/\.$/, '');
    const shortB = extractB.replace(/\.$/, '');
    if (shortA.toLowerCase() === shortB.toLowerCase()) {
      parts.push(
        `${nameA} and ${nameBLow} share a verified conceptual link: ${shortA[0].toLowerCase()}${shortA.slice(1)}.`
      );
    } else {
      parts.push(
        `${nameA} and ${nameBLow} are closely connected: ${shortA[0].toLowerCase()}${shortA.slice(1)}, whereas ${shortB[0].toLowerCase()}${shortB.slice(1)}.`
      );
    }
  } else if (extractB) {
    parts.push(
      `${nameA} connects directly to ${nameBLow}, where ${extractB[0].toLowerCase()}${extractB.slice(1)}`
    );
  } else {
    // Non-negotiable Kernel Invariant #1: Never fabricate tautological relational links
    // when no grounded bridge or verified extracts substantiate the connection.
    return '';
  }

  // Sentence 2: Ontological Unification + Root Expansion + Properties
  if (includeDepth) {
    const connective = includeCohesion
      ? sharedOnt.length > 0
        ? 'More broadly,'
        : 'Together,'
      : 'In essence,';
    const roots = Array.from(
      new Set([a.root, bridge?.root, b.root].filter((r): r is string => Boolean(r)))
    )
      .map((r) => `(${r})`)
      .join(', ');

    const detailClauses: string[] = [];
    if (sharedOnt.length > 0) {
      detailClauses.push(`both belong to the ${sharedOnt[0]} hierarchy`);
    } else if (ontA.length > 0 && ontB.length > 0) {
      detailClauses.push(
        `${a.term.toLowerCase()} falls under ${ontA[0]} while ${nameBLow} falls under ${ontB[0]}`
      );
    }

    const allProps = [...bridgeProps, ...propsA].slice(0, 2);
    if (allProps.length > 0) {
      const missingProps = allProps.filter((p) => {
        const lastTok = p.split(/\s+/).pop() ?? p;
        return !parts[0].toLowerCase().includes(lastTok.toLowerCase());
      });
      if (missingProps.length > 0) {
        detailClauses.push(`grounded with ${missingProps.join(' and ')}`);
      }
    }

    const mentionedText = `${parts[0]} ${detailClauses.join(' ')}`.toLowerCase();
    const cleanSharedTerms: string[] = [];
    for (const term of sharedTerms) {
      const low = term.toLowerCase();
      if (VAGUE_SUGGESTION_STOP.has(low) || mentionedText.includes(low)) continue;
      if (cleanSharedTerms.some((prev) => low.startsWith(prev) || prev.startsWith(low))) continue;
      cleanSharedTerms.push(term);
      if (cleanSharedTerms.length >= 3) break;
    }

    if (cleanSharedTerms.length > 0) {
      detailClauses.push(`sharing context around ${cleanSharedTerms.join(' and ')}`);
    }

    if (detailClauses.length > 0 && roots) {
      parts.push(
        `${connective} ${detailClauses.join(', ')}, uniting the Arabic roots ${roots}.`
      );
    } else if (detailClauses.length > 0) {
      parts.push(`${connective} ${detailClauses.join(', ')}.`);
    }
  }

  // Optional Sentence 3 on elevated polish
  if (ctx.elevatedStyle) {
    const cleanSuggestions = (ctx.nextSuggestions ?? []).filter(
      (s) => s.length >= 4 && !VAGUE_SUGGESTION_STOP.has(s.toLowerCase())
    );
    if (cleanSuggestions.length > 0) {
      parts.push(
        `In practice, this connection naturally extends toward ${cleanSuggestions.slice(0, 2).join(' and ')}.`
      );
    } else {
      parts.push(
        `As a result, you can now query, compare, or build deductive rules directly across ${a.term.toLowerCase()} and ${nameBLow}.`
      );
    }
  }

  return parts.join(' ');
}

function composeCapabilityProse(plan: CapabilityQueryPlan, elevated: boolean): string {
  const rootsStr = plan.arabicRoots.map((r) => `(${r})`).join(', ');
  const target = plan.targetObject.trim();
  const sg = plan.selfGrounding;

  if (plan.language === 'AR') {
    if (!plan.isSupported) {
      if (plan.category === 'BOUNDARY_EXTERNAL_ACTION') {
        return `لا أستطيع تنفيذ إجراءات خارجية مباشرة مثل ${target}، لكنني أستطيع صياغة نص رسمي موثّق والتحقق من بنوده وشروطه بدقة عبر الجذور ${rootsStr}. وبذلك يمكنك تزويدي بالتفاصيل لأعدّ لك الصياغة فورًا.`;
      }
      return `لا أستطيع توليد وسائط مرئية أو صوتية مباشرة مثل ${target}، إذ أعمل على المعالجة النصية والمنطقية الصارمة. لكنني أستطيع بناء مواصفة دقيقة أو أمر نصي منظّم لذلك استنادًا إلى الجذور ${rootsStr}.`;
    }
    if (plan.category === 'SELF_GROUNDING' || plan.category === 'OVERVIEW') {
      if (sg) {
        return `نعم، أعمل محركًا منطقيًّا موثّقًا ذاتيًّا ومشغلًا لأدوات الإبصار والإنشاء والتنفيذ استنادًا إلى الجذور العربية ${rootsStr}. وتحديدًا، تضم ذاكرتي النشطة حاليًّا ${sg.factCount} حقائق موثّقة و${sg.ruleCount} قواعد استدلالية و${sg.skillCount} مهارات و${sg.craftToolCount} أدوات لفحص الملفات والصور وتحريرها ومطابقتها ببصمة SHA-256.`;
      }
      return `نعم، أعمل محركًا منطقيًّا موثّقًا ذاتيًّا لتحليل الجمل والاستدلال وفحص الملفات والصور وتحريرها عبر الجذور العربية ${rootsStr}. وتحديدًا، يمكنك إدخال حقائق أو أسئلة أو رفع ملفات وسأتحقق من اتساقها فورًا.`;
    }
    if (plan.category === 'PROCESS_INFO') {
      return `نعم، أستطيع معالجة المعلومات وتحليلها حتميًّا عبر تفكيك الجذور العربية ${rootsStr} والتحقق النحوي وبناء علاقات استدلالية موثّقة. وبصورة عملية، يمكنك إدخال حقائق أو فقرات أو أسئلة وسأستخلص البنية المنطقية وأتحقق من اتساقها فورًا.`;
    }
    if (plan.category === 'VERIFY_REASON') {
      return `نعم، أستطيع التحقق من الجمل والقواعد والاستدلال المنطقي عليها، كما أرصد التناقضات النحوية والزمنية والعددية قبل اعتماد أي حقيقة. ولذلك يمكنك إدخال قواعد شرطية أو حقائق وسأبرهن نتائجها مع بصمة SHA-256.`;
    }
    return `نعم، أستطيع مساعدتك في ${target} عبر التحليل الصرفي العربي والاستدلال المنطقي وتوليد النصوص الموثّقة بالجذور ${rootsStr}. اكتب سؤالك أو النص الذي تريد معالجته وسأبدأ مباشرة.`;
  }

  // English frontier-grade first-person responses
  if (!plan.isSupported) {
    if (plan.category === 'BOUNDARY_EXTERNAL_ACTION') {
      return `I can't execute external actions like ${plan.actionVerb} ${target} directly, because I run locally without access to external accounts or messaging services. However, I can draft a polished, verified message or check the terms and figures for you to send.`;
    }
    if (plan.category === 'BOUNDARY_MEDIA_GEN') {
      return `I can't generate images, audio, or video directly, because I operate as a deterministic symbolic and linguistic reasoning engine on CPU. Instead, I can write a structured specification or prompt blueprint to describe ${target} clearly.`;
    }
    return `I can't access private external accounts or local credentials such as ${target}. However, if you paste non-sensitive facts or rules here, I can verify, structure, and reason over them deterministically.`;
  }

  const baseReply = (() => {
    switch (plan.category) {
      case 'PROCESS_INFO':
        return `Yes, I can ${plan.actionVerb} ${target} deterministically by extracting core concepts, verifying grammatical and logical consistency through Arabic roots ${rootsStr}, and connecting facts into a live knowledge graph. In practice, paste a fact, question, paragraph, or topic and I will break it down, check for contradictions, and synthesize a clear answer.`;
      case 'VERIFY_REASON':
        return `Yes, I can ${plan.actionVerb} ${target} using Classical Arabic syntactic guards, Horn-clause deduction, quantitative/temporal checks, and SHA-256 proof sealing, rooted in ${rootsStr}. In practice, give me statements, conditional rules, or a multi-sentence paragraph and I will verify each claim or halt on any contradiction.`;
      case 'WRITE_DRAFT':
        return `Yes, I can ${plan.actionVerb} ${target} in English or Arabic using rule-based compositional synthesis and an iterative fluency critique loop, grounded in ${rootsStr}. In addition, you can ask me to draft formal correspondence, structure prompts or instructions, or type "refine" to polish any reply.`;
      case 'COMPUTE_CODE':
        return `Yes, I can ${plan.actionVerb} ${target} with exact CPU arithmetic (via /calc) and AST code synthesis into TypeScript, Python, or SQL (via /compile), anchored in ${rootsStr}. Consequently, every numerical result and generated module is deterministic and auditable.`;
      case 'TRANSLATE_ARABIC':
        return `Yes, I can ${plan.actionVerb} ${target} across English, Classical Arabic, and major Arabic dialects by normalizing colloquial phrasing into vocalized Arabic roots ${rootsStr}. Moreover, I preserve morphological agreement and explain the underlying root relationships clearly.`;
      case 'EXPLAIN_CONNECT':
        return `Yes, I can ${plan.actionVerb} ${target} by grounding concepts through verified sources and Arabic root ontology ${rootsStr}, then synthesizing clear prose. In practice, ask about any concept, compare two ideas, or type "expand" to explore deeper connections.`;
      case 'CRAFT_WORKBENCH':
        return `Yes, I can ${plan.actionVerb} ${target} through the Craft Eyes, Hands, and Legs workbench anchored in Arabic roots ${rootsStr}. Specifically, I inspect binary files, run OCR and SVG scene-graph vectorization, edit diagrams and images, ground document claims into the Arabic Datalog knowledge base, and auto-reconcile cross-file conflicts.`;
      case 'SELF_GROUNDING':
        if (sg) {
          return `Yes, I am self-grounded directly in my live Classical Arabic algebraic verification runtime and workspace state, anchored in roots ${rootsStr}. Specifically, I currently hold ${sg.factCount} verified facts, ${sg.ruleCount} deductive Horn rules, ${sg.skillCount} active skills, and ${sg.craftToolCount} deterministic Craft Eyes, Hands, and Legs tools without relying on external guesswork.`;
        }
        return `Yes, I am self-grounded in my live Classical Arabic algebraic verification runtime, deductive Horn-clause knowledge base, and deterministic Craft Eyes, Hands, and Legs tool registry through roots ${rootsStr}. Consequently, every capability and claim is verified against active workspace state with a SHA-256 proof seal.`;
      case 'OVERVIEW':
        if (sg) {
          return `Yes—I operate as a self-grounded Classical Arabic algebraic reasoning engine and Craft Eyes, Hands, and Legs workbench anchored in roots ${rootsStr}. Specifically, my live workspace holds ${sg.factCount} verified facts, ${sg.ruleCount} deductive Horn rules, ${sg.skillCount} active skills, and ${sg.craftToolCount} Craft tools for inspecting, OCR-parsing, editing, grounding, and reconciling images, SVGs, PDFs, and tables alongside exact math (/calc) and code synthesis (/compile).`;
        }
        return `Yes—I analyze and verify statements, deduce conclusions from rules, inspect and edit images, SVGs, PDFs, and tables via Craft Eyes, Hands, and Legs, draft formal correspondence, run exact math (/calc), and compile verified logic into code (/compile), all deterministically on CPU through Arabic roots ${rootsStr}. Tell me what you want to work on and I will start directly.`;
      default:
        return `Yes, I can help ${plan.actionVerb} ${target} deterministically through structured reasoning, verified concept grounding, and fluent synthesis anchored in Arabic roots ${rootsStr}. Share the details or question you have in mind, and I will process it step by step.`;
    }
  })();

  if (elevated) {
    return `${baseReply} Moreover, every reasoning step and fluency pass remains inspectable inside the root trace with a SHA-256 seal.`;
  }
  return baseReply;
}

function composeBridgeProseAr(ctx: FluencySourceContext, includeDepth: boolean, includeCohesion: boolean): string {
  const a = ctx.primaryConcept!;
  const b = ctx.secondaryConcept!;
  const bridge = ctx.bridgeConcept;
  const ontology = ctx.ontology ?? DEFAULT_ARABIC_ONTOLOGY;
  const ontA = getOntologyArabicChain(a.arabicSurface, ontology);
  const ontB = getOntologyArabicChain(b.arabicSurface, ontology);
  const sharedOnt = ontA.filter((x) => ontB.includes(x));

  const parts: string[] = [];
  if (bridge && bridge.arabicSurface) {
    parts.push(
      `يرتبط ${a.arabicSurface} بـ${b.arabicSurface} عبر جسر ${bridge.arabicSurface} ضمن الشبكة الدلالية الموثّقة.`
    );
  } else {
    parts.push(
      `يرتبط ${a.arabicSurface} بـ${b.arabicSurface} مباشرة عبر شبكة الجذور العربية النشطة.`
    );
  }

  if (includeDepth) {
    const lead = includeCohesion ? 'وتحديدًا،' : 'وضمن الأنطولوجيا،';
    const roots = Array.from(
      new Set([a.root, bridge?.root, b.root].filter((r): r is string => Boolean(r)))
    )
      .map((r) => `(${r})`)
      .join(' و');

    if (sharedOnt.length > 0) {
      parts.push(
        `${lead} يندرج كلاهما ضمن فئة ${sharedOnt[0]}، مما يجمع الجذور ${roots} في استدلال متسق.`
      );
    } else {
      parts.push(
        `${lead} تتكامل دلالتهما عبر الجذور العربية ${roots} بصياغة نحوية موثّقة.`
      );
    }
  }

  return parts.join(' ');
}

function composeDeductionProse(ctx: FluencySourceContext): string {
  const d = ctx.deductionChain;
  if (!d) return ctx.rawDraft;
  if (ctx.language === 'AR') {
    if (d.causalExplanationAr) {
      return d.causalExplanationAr.endsWith('.') || d.causalExplanationAr.endsWith('؟')
        ? d.causalExplanationAr
        : `${d.causalExplanationAr}.`;
    }
    return d.conclusionAr;
  }
  if (d.causalExplanationEn) {
    const clean = d.causalExplanationEn.trim();
    if (d.appliedRuleIds && d.appliedRuleIds.length > 0 && !clean.toLowerCase().includes('because')) {
      return `Therefore, ${clean[0].toLowerCase()}${clean.slice(1)}`;
    }
    return clean;
  }
  return d.conclusionEn;
}

// ============================================================================
// 5. DETERMINISTIC RULE-BASED TRANSFORMATION OPERATORS
// ============================================================================

function applySurfaceGrammarPolish(text: string, language: FluencyLanguage): string {
  let out = text
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\s+([.,!?؟،;:])/g, '$1')
    .replace(/\.\.(?!\.)/g, '.')
    .replace(/,,+/g, ',')
    .replace(/،،+/g, '،')
    .replace(/\b([a-zA-Z]{2,}|[\u0600-\u06FF]{2,})\s+\1\b/gi, '$1')
    .trim();

  if (language === 'EN') {
    // Fix a/an article agreement deterministically
    out = out.replace(EN_A_BEFORE_VOWEL_RE, (full, art: string, word: string) => {
      if (EN_A_VOWEL_EXCEPTIONS.has(word.toLowerCase())) return full;
      return `${art === 'A' ? 'An' : 'an'} ${word}`;
    });
    out = out.replace(EN_AN_BEFORE_CONSONANT_RE, (full, art: string, word: string) => {
      if (EN_AN_CONSONANT_EXCEPTIONS.has(word.toLowerCase())) return full;
      return `${art === 'An' ? 'A' : 'a'} ${word}`;
    });

    // Capitalize sentence starts
    out = out.replace(/(^|[.!?]\s+)([a-z])/g, (_m, prefix: string, ch: string) => {
      return `${prefix}${ch.toUpperCase()}`;
    });
  } else {
    // Ensure clean Arabic comma spacing
    out = out.replace(/،([^\s])/g, '، $1');
  }

  if (out && !/[.!?؟»"]$/.test(out)) {
    out += '.';
  }
  return out;
}

function applyCohesionAndAnaphoraTransform(
  text: string,
  ctx: FluencySourceContext
): string {
  const sentences = splitIntoSentences(text);
  if (sentences.length < 2) {
    return applySurfaceGrammarPolish(text, ctx.language);
  }

  const textHasArabicLead = /^[\s«"'(]*[\u0600-\u06FF]/.test(text);
  const isAr = ctx.language === 'AR' || textHasArabicLead;
  const result: string[] = [sentences[0]];
  const alreadyHasConnective = isAr
    ? AR_CONNECTIVES_RE.test(text)
    : EN_CONNECTIVES_RE.test(text);
  AR_CONNECTIVES_RE.lastIndex = 0;
  EN_CONNECTIVES_RE.lastIndex = 0;

  let insertedConnective = alreadyHasConnective;

  for (let i = 1; i < sentences.length; i++) {
    let curr = sentences[i];
    const currHasArabic = /[\u0600-\u06FF]/.test(curr);
    const prevLeadMatch = sentences[i - 1].match(/^(?:the\s+|a\s+|an\s+)?([a-zA-Z]{3,}|[\u0600-\u06FF]{3,})/i);
    const currLeadMatch = curr.match(/^(?:the\s+|a\s+|an\s+)?([a-zA-Z]{3,}|[\u0600-\u06FF]{3,})/i);

    if (
      prevLeadMatch &&
      currLeadMatch &&
      prevLeadMatch[1].toLowerCase() === currLeadMatch[1].toLowerCase() &&
      !/^(?:it|they|this|that|both|he|she|هو|هي|هذا|هذه|ذلك)$/i.test(currLeadMatch[1])
    ) {
      if (isAr) {
        const pron = isArabicFeminineSurface(currLeadMatch[1]) ? 'وهي' : 'وهو';
        curr = `${pron}${curr.slice(currLeadMatch[0].length)}`;
      } else if (!currHasArabic) {
        const isPlural = currLeadMatch[1].toLowerCase().endsWith('s') && !currLeadMatch[1].toLowerCase().endsWith('ss');
        const pron = ctx.primaryConcept
          ? capitalizeFirst(inferEnglishPronounForConcept(ctx.primaryConcept).subj)
          : isPlural
            ? 'They'
            : 'It';
        curr = `${pron}${curr.slice(currLeadMatch[0].length)}`;
      }
    }

    if (!insertedConnective) {
      if (isAr || currHasArabic) {
        if (!/^[\s(«"']/.test(curr)) {
          curr = `كما أنّ ${curr}`;
        }
      } else {
        const conn = i === sentences.length - 1 ? 'Moreover,' : 'Specifically,';
        const lowered = /^[A-Z][a-z]/.test(curr) && !/^(?:I|Musa|Isa|Salma|Ali|Zayd|Zaid|Khalid|Tariq|Salim|Amr|Saeed|Yusuf|Hasan|Hind|Zaynab|Noura|Aisha|Layla|Fatima|Maryam|Umar|Omar|Farid|Arabic|Mīzān)\b/.test(curr)
          ? `${curr[0].toLowerCase()}${curr.slice(1)}`
          : curr;
        curr = `${conn} ${lowered}`;
      }
      insertedConnective = true;
    }

    result.push(curr);
  }

  return applySurfaceGrammarPolish(result.join(' '), ctx.language);
}

function applyConcisenessTrim(text: string, language: FluencyLanguage): string {
  const sentences = splitIntoSentences(text);
  const kept: string[] = [];
  let words = 0;
  for (const s of sentences) {
    const w = countWords(s);
    if (kept.length > 0 && words + w > 125) break;
    kept.push(s);
    words += w;
  }
  return applySurfaceGrammarPolish(kept.join(' '), language);
}

// ============================================================================
// 6. CORE ITERATIVE SELF-CRITIQUE & REFINEMENT LOOP
// ============================================================================

/**
 * Synchronous deterministic Fluency Refinement Loop (`Pass 0 → Pass N → Convergence`).
 * Iteratively evaluates its own candidate response against the 8 fluency rules,
 * applies the highest-leverage deterministic transformation, re-critiques the output,
 * and stops on convergence or fixed-point.
 */
export function runFluencyRefinementLoop(ctx: FluencySourceContext): FluencyLoopResult {
  const targetScore = ctx.targetScore ?? 92;
  const maxIterations = Math.max(1, Math.min(6, ctx.maxIterations ?? 5));
  const queryIntent = classifyQueryIntent(ctx.userPrompt);

  const initialDraft = ctx.rawDraft.trim();
  const initialCritique = critiqueResponseDraft(initialDraft, ctx);

  let currentText = initialDraft;
  let currentCritique = initialCritique;

  const passes: FluencyPassRecord[] = [
    {
      pass: 0,
      draft: initialDraft,
      score: initialCritique.score,
      delta: 0,
      violationsBefore: initialCritique.violations.map((v) => v.ruleId),
      appliedTransform: 'INITIAL_DRAFT_AUDIT',
      rationale:
        initialCritique.violations.length === 0
          ? 'Initial draft passed all 8 fluency rules on first inspection.'
          : `Detected ${initialCritique.violations.length} fluency defect(s): ${initialCritique.violations.map((v) => v.ruleId).join(', ')}.`,
    },
  ];

  const appliedTransforms: string[] = [];
  let proseRealized = false;
  let depthInjected = false;
  let elevatedApplied = false;

  for (let step = 1; step <= maxIterations; step++) {
    const needsElevation = Boolean(ctx.elevatedStyle && !elevatedApplied && ctx.primaryConcept);
    if (
      !needsElevation &&
      currentCritique.score >= targetScore &&
      currentCritique.violations.length === 0
    ) {
      break;
    }
    if (!needsElevation && currentCritique.violations.length === 0) {
      break;
    }

    const activeIds = new Set(currentCritique.violations.map((v) => v.ruleId));
    let candidate = currentText;
    let transformName = '';
    let rationale = '';

    // Priority 0: Explicit self-refinement style elevation when draft already passed base checks
    if (needsElevation && currentCritique.violations.length === 0) {
      if (ctx.intent === 'CAPABILITY_QUERY' && ctx.capabilityPlan) {
        candidate = composeCapabilityProse(ctx.capabilityPlan, true);
      } else if (ctx.intent === 'RELATIONAL_BRIDGE' && ctx.secondaryConcept) {
        candidate =
          ctx.language === 'AR'
            ? composeBridgeProseAr(ctx, true, true)
            : composeBridgeProseEn(ctx, true, true);
      } else {
        candidate =
          ctx.language === 'AR'
            ? composeConceptProseAr(ctx, true, true)
            : composeConceptProseEn(ctx, true, true);
      }
      candidate = applySurfaceGrammarPolish(candidate, ctx.language);
      elevatedApplied = true;
      proseRealized = true;
      depthInjected = true;
      if (candidate !== currentText) {
        const nextCritique = critiqueResponseDraft(candidate, ctx);
        if (nextCritique.score >= currentCritique.score) {
          passes.push({
            pass: step,
            draft: candidate,
            score: nextCritique.score,
            delta: nextCritique.score - currentCritique.score,
            violationsBefore: [],
            appliedTransform: 'STYLE_ELEVATE_ELABORATION',
            rationale:
              'Expanded fluent prose with deeper grounded context and follow-up relational synthesis while preserving 100% rule compliance.',
          });
          appliedTransforms.push('STYLE_ELEVATE_ELABORATION');
          currentText = candidate;
          currentCritique = nextCritique;
        }
      }
      break;
    }

    // Priority 1: Structural Prose Realization when telemetry/arrow leakage, boilerplate, or speech-act misalignment exists
    if (
      !proseRealized &&
      (activeIds.has('R-FLU-01') ||
        activeIds.has('R-FLU-05') ||
        activeIds.has('R-FLU-07') ||
        activeIds.has('R-FLU-09') ||
        activeIds.has('R-FLU-10') ||
        (ctx.elevatedStyle && (ctx.primaryConcept || ctx.deductionChain || ctx.capabilityPlan)))
    ) {
      if (ctx.intent === 'CAPABILITY_QUERY' && ctx.capabilityPlan) {
        candidate = composeCapabilityProse(ctx.capabilityPlan, Boolean(ctx.elevatedStyle));
        transformName = 'PRAGMATIC_CAPABILITY_REALIZATION';
        rationale = ctx.capabilityPlan.isSupported
          ? 'Aligned reply to first-person capability speech act with grounded Arabic roots and concrete next steps.'
          : 'Articulated an honest capability boundary in first person and offered a deterministic alternative.';
        proseRealized = true;
        depthInjected = true;
      } else if (ctx.intent === 'RELATIONAL_BRIDGE' && ctx.primaryConcept && ctx.secondaryConcept) {
        candidate =
          ctx.language === 'AR'
            ? composeBridgeProseAr(ctx, false, false)
            : composeBridgeProseEn(ctx, false, false);
        transformName = 'PROSE_REALIZE_RELATIONAL_BRIDGE';
        rationale = 'Replaced raw graph/telemetry dump with direct answer-first relational prose.';
        proseRealized = true;
      } else if (ctx.intent === 'CONCEPT_EXPLAIN' && ctx.primaryConcept) {
        candidate =
          ctx.language === 'AR'
            ? composeConceptProseAr(ctx, false, false)
            : composeConceptProseEn(ctx, false, false);
        transformName = 'PROSE_REALIZE_CONCEPT';
        rationale = 'Replaced key-value seed telemetry with natural definitional prose aligned to the query.';
        proseRealized = true;
      } else if (ctx.intent === 'DEDUCTION_ANSWER' && ctx.deductionChain) {
        candidate = composeDeductionProse(ctx);
        transformName = 'PROSE_REALIZE_DEDUCTION';
        rationale = 'Linearized verified deduction proof into causal natural-language prose.';
        proseRealized = true;
      }
    }

    // Priority 2: Ontological & Arabic Root Integration (R-FLU-06 / R-FLU-08 under-specified)
    if (
      !transformName &&
      !depthInjected &&
      (activeIds.has('R-FLU-06') || activeIds.has('R-FLU-08')) &&
      ctx.primaryConcept
    ) {
      if (ctx.intent === 'RELATIONAL_BRIDGE' && ctx.secondaryConcept) {
        candidate =
          ctx.language === 'AR'
            ? composeBridgeProseAr(ctx, true, true)
            : composeBridgeProseEn(ctx, true, true);
      } else {
        candidate =
          ctx.language === 'AR'
            ? composeConceptProseAr(ctx, true, true)
            : composeConceptProseEn(ctx, true, true);
      }
      transformName = 'INJECT_ONTOLOGY_AND_ARABIC_ROOT';
      rationale = 'Wove Arabic ontology hierarchy, extracted properties, and authentic triliteral root(s) with discourse connectives.';
      depthInjected = true;
      proseRealized = true;
    }

    // Priority 3: Discourse Cohesion & Anaphora (R-FLU-03 / R-FLU-04)
    if (!transformName && (activeIds.has('R-FLU-03') || activeIds.has('R-FLU-04'))) {
      candidate = applyCohesionAndAnaphoraTransform(currentText, ctx);
      transformName = 'COHESION_AND_ANAPHORA_REWRITE';
      rationale = 'Replaced repetitive subject restarts with anaphoric pronouns and inserted rhetorical connectives.';
    }

    // Priority 4: Conciseness trim if bloated (R-FLU-08 over budget)
    if (!transformName && activeIds.has('R-FLU-08') && currentCritique.wordCount > 145) {
      candidate = applyConcisenessTrim(currentText, ctx.language);
      transformName = 'AL_IJAZ_CONCISENESS_PRUNE';
      rationale = 'Trimmed excess clauses to maintain Al-Ījāz conciseness budget.';
    }

    // Priority 5: Surface Grammar, Article Agreement & Punctuation Polish (R-FLU-02)
    if (!transformName && activeIds.has('R-FLU-02')) {
      candidate = applySurfaceGrammarPolish(currentText, ctx.language);
      transformName = 'SURFACE_GRAMMAR_AND_PUNCTUATION_POLISH';
      rationale = 'Corrected capitalization, a/an article agreement, spacing, and terminal punctuation.';
    }

    // Fallback: if no specific transform matched or candidate didn't change, try full surface polish once
    if (!transformName || candidate === currentText) {
      const polished = applySurfaceGrammarPolish(currentText, ctx.language);
      if (polished === currentText) break;
      candidate = polished;
      transformName = 'FINAL_SURFACE_NORMALIZATION';
      rationale = 'Normalized punctuation and whitespace.';
    }

    const nextCritique = critiqueResponseDraft(candidate, ctx);
    const improved =
      nextCritique.score > currentCritique.score ||
      (nextCritique.score === currentCritique.score &&
        nextCritique.violations.length < currentCritique.violations.length);

    if (!improved) {
      // Tropical monotonic guard: reject non-improving rewrite and halt loop cleanly
      break;
    }

    const delta = nextCritique.score - currentCritique.score;
    passes.push({
      pass: step,
      draft: candidate,
      score: nextCritique.score,
      delta,
      violationsBefore: currentCritique.violations.map((v) => v.ruleId),
      appliedTransform: transformName,
      rationale,
    });
    appliedTransforms.push(transformName);
    currentText = candidate;
    currentCritique = nextCritique;

    if (currentCritique.score >= targetScore && currentCritique.violations.length === 0) {
      break;
    }
  }

  return {
    initialDraft,
    finalText: currentText,
    initialCritique,
    finalCritique: currentCritique,
    trace: {
      language: ctx.language,
      intent: ctx.intent,
      queryIntent,
      initialScore: initialCritique.score,
      finalScore: currentCritique.score,
      converged:
        currentCritique.score >= targetScore || currentCritique.violations.length === 0,
      totalPasses: passes.length - 1,
      passes,
      remainingViolations: currentCritique.violations,
      appliedTransforms,
    },
  };
}

/**
 * Async SHA-256 sealed wrapper for `runFluencyRefinementLoop`.
 */
export async function runSealedFluencyLoop(
  ctx: FluencySourceContext
): Promise<FluencyLoopResult> {
  const res = runFluencyRefinementLoop(ctx);
  const loopHash = await sha256Hex(
    canonicalStringify({
      initialScore: res.trace.initialScore,
      finalScore: res.trace.finalScore,
      passes: res.trace.passes.map((p) => ({
        pass: p.pass,
        score: p.score,
        appliedTransform: p.appliedTransform,
      })),
      finalText: res.finalText,
    })
  );
  res.trace.loopHash = loopHash;
  return res;
}

/**
 * Parses explicit user fluency-refinement commands:
 *   - `/fluency <text>` -> run the iterative critique/refinement loop directly on `<text>`
 *   - `refine` / `polish` / `improve fluency` / `حسن الصياغة` / `صقل النص` -> re-refine Mīzān's last response
 */
export function parseFluencyCommand(
  rawInput: string
): { kind: 'DIRECT_TEXT'; text: string } | { kind: 'REFINE_LAST' } | null {
  const trimmed = rawInput.trim();
  const direct = trimmed.match(/^\/(?:fluency|polish|refine)\s+([\s\S]+)$/i);
  if (direct && direct[1].trim().length > 0) {
    return { kind: 'DIRECT_TEXT', text: direct[1].trim() };
  }

  const low = trimmed.toLowerCase().replace(/[.!?؟]+$/g, '').trim();
  const arNorm = stripDiacritics(trimmed).replace(/[.!?؟]+$/g, '').trim();

  if (
    /^(?:refine|polish|improve fluency|make it more fluent|rewrite fluently|fluency loop|self[- ]?critique)$/.test(
      low
    ) ||
    /^(?:حسن الصياغة|حسن النص|صقل النص|اعد الصياغة|أعد الصياغة|طور الصياغة)$/.test(arNorm)
  ) {
    return { kind: 'REFINE_LAST' };
  }

  return null;
}

export function isAnimateConceptHint(c: FluencyConceptInput): boolean {
  return isAnimateEnglishTerm(c.term, c.categories);
}
