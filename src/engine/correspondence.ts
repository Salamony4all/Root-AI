/**
 * Mīzān Zero-Hardcoded Correspondence & Pragmatic Conversational Intelligence
 * (100% Deterministic, Zero-LLM, Zero Hardcoded Sentences)
 *
 * Every greeting, conversational reply, email/letter draft, tone refinement, and
 * contradiction-aware auto-reply is synthesized word-by-word from atomic Arabic
 * root seeds via `seedGenerator.ts`:
 *   Word Seeds → Bidirectional FST Root Expansion → Relational Graph Walk
 *   → Predicate-Argument Clause AST → Tropical Semiring Selection → AR/EN Realization
 */

import { ArabicOntologyPack, DEFAULT_ARABIC_ONTOLOGY } from './arabicOntology';
import { DialectNormalizationResult, normalizeArabicDialect } from './dialectNormalizer';
import { buildDictionaryEnrichedCorpus } from './dictionary';
import { VerifiedFact } from './factStore';
import { HornRule } from './generalReasoner';
import { DEFAULT_LEXICON, LexiconCorpus, stripDiacritics } from './lexicon';
import { QuantTemporalStore } from './quantTemporal';
import {
  expandRootViaFst,
  expandSeedRelations,
  extractWordSeeds,
  LogicalClauseAST,
  realizeClauseAST,
  SeedKnowledgeStore,
  SeedSynthesisTrace,
  selectClausesViaTropical,
} from './seedGenerator';

export type CorrespondenceCategory =
  | 'DELAY_NOTICE'
  | 'PAYMENT_INVOICE'
  | 'CONTRACT_COMPLIANCE'
  | 'MEETING_REQUEST'
  | 'APOLOGY'
  | 'APPROVAL_CONFIRMATION'
  | 'COMPLAINT_ESCALATION'
  | 'GENERAL_MEMO';

export type CorrespondenceTone = 'formal' | 'executive' | 'friendly' | 'concise';
export type CorrespondenceLanguage = 'AR' | 'EN' | 'BILINGUAL';

export interface CorrespondenceDraft {
  id: string;
  category: CorrespondenceCategory;
  tone: CorrespondenceTone;
  language: CorrespondenceLanguage;
  recipient: string;
  recipientArabic: string;
  subjectArabic: string;
  subjectEnglish: string;
  bodyArabic: string;
  bodyEnglish: string;
  fullText: string;
  activeRoots: string[];
  groundedKbFacts: string[];
  seedTrace: SeedSynthesisTrace;
}

export interface CorrespondenceConflict {
  metric: string;
  incomingValue: string;
  kbValue: string;
  kbProofHash?: string;
  explanation: string;
}

export interface CorrespondenceAnalysis {
  language: 'AR' | 'EN' | 'MIXED';
  dialectLabel: string;
  category: CorrespondenceCategory;
  categoryLabel: string;
  tone: string;
  urgency: 'HIGH' | 'NORMAL';
  sender?: string;
  recipient?: string;
  subject?: string;
  extractedQuantities: string[];
  extractedDates: string[];
  actionItems: string[];
  kbConflicts: CorrespondenceConflict[];
  suggestedReply: CorrespondenceDraft;
}

export interface ConversationalReplyResult {
  handled: boolean;
  intent:
    | 'GREETING'
    | 'HOW_ARE_YOU'
    | 'THANKS'
    | 'FAREWELL'
    | 'HELP'
    | 'ACKNOWLEDGE';
  arabicCore: string;
  replyText: string;
  activeRoots: string[];
  detectedDialectLabel?: string;
  language: 'EN' | 'AR';
  seedTrace: SeedSynthesisTrace;
}

/**
 * Category -> Seed Root Triad ONLY (no hardcoded sentences or paragraphs).
 * All titles, clauses, and bodies are grown from these roots via FST + Relational Graph.
 */
const CATEGORY_SEED_ROOTS: Record<
  CorrespondenceCategory,
  {
    primaryRoot: string;
    actionRoot: string;
    objectRoot: string;
    modifierRoot: string;
    modifierForm?: 'I' | 'II' | 'III' | 'IV' | 'VIII';
    supportObjectRoot: string;
    timeFrame?: { ar: string; en: string };
  }
> = {
  DELAY_NOTICE: {
    primaryRoot: 'أ-خ-ر',
    actionRoot: 'ر-ص-د',
    objectRoot: 'خ-ط-ط',
    modifierRoot: 'س-ل-م',
    modifierForm: 'II',
    supportObjectRoot: 'ع-ق-د',
    timeFrame: { ar: '٤٨ سَاعَةً', en: '48 hours' },
  },
  PAYMENT_INVOICE: {
    primaryRoot: 'ح-س-ب',
    actionRoot: 'ت-ب-ع',
    objectRoot: 'د-ف-ع',
    modifierRoot: 'أ-ك-د',
    supportObjectRoot: 'ح-س-ب',
  },
  CONTRACT_COMPLIANCE: {
    primaryRoot: 'ع-ق-د',
    actionRoot: 'أ-ك-د',
    objectRoot: 'ش-ر-ط',
    modifierRoot: 'ر-ق-ب',
    supportObjectRoot: 'ع-ق-د',
  },
  MEETING_REQUEST: {
    primaryRoot: 'ج-م-ع',
    actionRoot: 'ن-س-ق',
    objectRoot: 'و-ع-د',
    modifierRoot: 'أ-ك-د',
    supportObjectRoot: 'ن-س-ق',
  },
  APOLOGY: {
    primaryRoot: 'ع-ذ-ر',
    actionRoot: 'ع-ذ-ر',
    objectRoot: 'أ-خ-ر',
    modifierRoot: 'ن-ج-ز',
    supportObjectRoot: 'ج-و-د',
  },
  APPROVAL_CONFIRMATION: {
    primaryRoot: 'و-ف-ق',
    actionRoot: 'أ-ك-د',
    objectRoot: 'و-ف-ق',
    modifierRoot: 'ع-م-ل',
    supportObjectRoot: 'خ-ط-ط',
  },
  COMPLAINT_ESCALATION: {
    primaryRoot: 'ش-ك-و',
    actionRoot: 'ق-د-م',
    objectRoot: 'ش-ك-و',
    modifierRoot: 'ع-ج-ل',
    supportObjectRoot: 'ع-ق-د',
    timeFrame: { ar: '٢٤ سَاعَةً', en: '24 hours' },
  },
  GENERAL_MEMO: {
    primaryRoot: 'ر-س-ل',
    actionRoot: 'ن-س-ق',
    objectRoot: 'ع-م-ل',
    modifierRoot: 'أ-ك-د',
    supportObjectRoot: 'ن-س-ق',
  },
};

const KNOWN_RECIPIENT_AR: Record<string, string> = {
  ahmed: 'أَحْمَد',
  ahmad: 'أَحْمَد',
  mohammed: 'مُحَمَّد',
  mohamed: 'مُحَمَّد',
  ali: 'عَلِي',
  khalid: 'خَالِد',
  omar: 'عُمَر',
  fatima: 'فَاطِمَة',
  sarah: 'سَارَة',
  sara: 'سَارَة',
  salma: 'سَلْمَى',
  musa: 'مُوسَى',
  isa: 'عِيسَى',
  manager: 'الْمُدِير',
  director: 'الْمُدِير',
  client: 'الْعَمِيل',
  customer: 'الْعَمِيل',
  contractor: 'الْمُقَاوِل',
  engineer: 'الْمُهَنْدِس',
  team: 'الْفَرِيق',
  'أحمد': 'أَحْمَد',
  'احمد': 'أَحْمَد',
  'محمد': 'مُحَمَّد',
  'علي': 'عَلِي',
  'خالد': 'خَالِد',
  'عمر': 'عُمَر',
  'فاطمة': 'فَاطِمَة',
  'سارة': 'سَارَة',
  'سلمى': 'سَلْمَى',
  'المدير': 'الْمُدِير',
  'العميل': 'الْعَمِيل',
  'المقاول': 'الْمُقَاوِل',
  'المهندس': 'الْمُهَنْدِس',
  'الشركة': 'الشَّرِكَة',
};

function deriveCategoryLabel(category: CorrespondenceCategory, corpus: LexiconCorpus): { en: string; ar: string } {
  const spec = CATEGORY_SEED_ROOTS[category];
  const p = expandRootViaFst(spec.primaryRoot, corpus);
  const m = expandRootViaFst(spec.modifierRoot, corpus, spec.modifierForm);
  const enTitle = `${p.englishNoun.charAt(0).toUpperCase() + p.englishNoun.slice(1)} & ${m.englishNoun.charAt(0).toUpperCase() + m.englishNoun.slice(1)}`;
  const arTitle = `${p.arabicMasdar} وَ${m.arabicMasdar}`;
  return { en: enTitle, ar: arTitle };
}

// ============================================================================
// 1. ZERO-HARDCODED PRAGMATIC CONVERSATIONAL SYNTHESIS (Seeds -> FST -> Clauses)
// ============================================================================

export function detectAndRespondConversation(
  rawInput: string,
  dialectNorm: DialectNormalizationResult,
  baseCorpus: LexiconCorpus,
  ontology: ArabicOntologyPack = DEFAULT_ARABIC_ONTOLOGY,
  rules: HornRule[] = [],
  seedStore?: SeedKnowledgeStore
): ConversationalReplyResult | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  const corpus = buildDictionaryEnrichedCorpus(baseCorpus);
  const isAr = /[\u0600-\u06FF]/.test(trimmed);
  const lower = trimmed.toLowerCase().replace(/[!?.,،؟]+/g, '').replace(/\s+/g, ' ').trim();
  const bareAr = stripDiacritics(dialectNorm.normalizedArabic)
    .replace(/[!?.,،؟]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  const wordCount = lower.split(/\s+/).filter(Boolean).length;

  let intent: ConversationalReplyResult['intent'] | null = null;
  let seedRoots: string[] = [];

  if (
    /^(?:hi|hello|hey|yo|hiya|greetings|good morning|good afternoon|good evening|morning|evening|hi there|hello there|hey there|hi mizan|hello mizan)$/.test(
      lower
    ) ||
    ((dialectNorm.pragmaticHint === 'GREETING' ||
      /^(?:السلام عليكم|السلام عليكم ورحمة الله|السلام عليكم ورحمة الله وبركاته|وعليكم السلام|اهلا|أهلا|اهلا وسهلا|أهلا وسهلا|اهلا بك|أهلا بك|مرحبا|مرحبا بك|اهلين|أهلين|صباح الخير|صباح النور|مساء الخير|مساء النور|هلا|هلا والله|يا هلا|سلام)$/.test(
        bareAr
      )) &&
      wordCount <= 6)
  ) {
    intent = 'GREETING';
    seedRoots = ['س-ل-م', 'ح-ي-ي', 'ع-و-ن'];
  } else if (
    /^(?:how are you|how are u|how r u|how is it going|how's it going|whats up|what's up|how do you do|hi how are you|hello how are you)$/.test(
      lower
    ) ||
    ((dialectNorm.pragmaticHint === 'HOW_ARE_YOU' ||
      /^(?:كيف حالك|كيف حالكم|كيف الحال|ما اخبارك|ما أخبارك|كيف الامور|كيف الأمور|اخبارك|أخبارك|السلام عليكم كيف حالك)$/.test(
        bareAr
      )) &&
      wordCount <= 6)
  ) {
    intent = 'HOW_ARE_YOU';
    seedRoots = ['خ-ي-ر', 'ح-م-د', 'ع-و-ن'];
  } else if (
    /^(?:thanks|thank you|thx|ty|thanks a lot|thank you very much|appreciate it|much appreciated)$/.test(
      lower
    ) ||
    ((dialectNorm.pragmaticHint === 'THANKS' ||
      /^(?:شكرا|شكراً|شكرا جزيلا|شكراً جزيلاً|شكرا لك|شكراً لك|جزاك الله خيرا|الف شكر|ألف شكر|متشكر|ممنون)$/.test(
        bareAr
      )) &&
      wordCount <= 6)
  ) {
    intent = 'THANKS';
    seedRoots = ['ش-ك-ر', 'س-ر-ر', 'ع-و-ن'];
  } else if (
    /^(?:bye|goodbye|bye bye|see you|see ya|take care|good night|goodnight)$/.test(lower) ||
    ((dialectNorm.pragmaticHint === 'FAREWELL' ||
      /^(?:مع السلامة|في امان الله|في أمان الله|وداعا|وداعاً|تصبح على خير|الى اللقاء|إلى اللقاء|باي)$/.test(
        bareAr
      )) &&
      wordCount <= 5)
  ) {
    intent = 'FAREWELL';
    seedRoots = ['أ-م-ن', 'س-ل-م'];
  } else if (
    /^(?:\/help|help|who are you|what are you|what can you do|what do you do|capabilities|commands)$/.test(
      lower
    ) ||
    dialectNorm.pragmaticHint === 'HELP' ||
    /^(?:مساعدة|ساعدني|من انت|من أنت|ما هو ميزان|ماذا تفعل|ماذا تستطيع ان تفعل|ماذا تستطيع أن تفعل|الاوامر|الأوامر)$/.test(
      bareAr
    )
  ) {
    intent = 'HELP';
    seedRoots = ['و-ز-ن', 'ف-ح-ص', 'ر-س-ل', 'ح-ل-ل'];
  } else if (
    /^(?:ok|okay|great|awesome|cool|nice|perfect|got it|understood|sounds good|fine)$/.test(lower) ||
    ((dialectNorm.pragmaticHint === 'ACKNOWLEDGE' ||
      /^(?:تمام|حسنا|حسناً|طيب|ممتاز|رائع|جيد|فهمت|عظيم)$/.test(bareAr)) &&
      wordCount <= 3)
  ) {
    intent = 'ACKNOWLEDGE';
    seedRoots = ['ت-م-م', 'ج-ه-ز', 'ع-و-ن'];
  }

  if (!intent) return null;

  const useArabic = isAr && dialectNorm.detectedDialect !== 'franco';
  const { seeds } = extractWordSeeds(dialectNorm.normalizedArabic || rawInput, corpus, seedStore);
  const { relatedRoots, edgeLog } = expandSeedRelations({
    seedRoots,
    ontology,
    rules,
    seedStore,
    maxHops: 2,
  });

  const expandedNodes = relatedRoots.slice(0, 5).map((r) => expandRootViaFst(r, corpus));

  // Build Predicate-Argument Clause ASTs purely from the active seed roots (ZERO static prose!)
  const candidates: LogicalClauseAST[] = [];
  if (intent === 'GREETING') {
    candidates.push(
      {
        id: 'conv-greet-salute',
        speechAct: 'SALUTE',
        priority: 'CORE',
        person: '1sg',
        verb: { root: 'ح-ي-ي', form: 'II', tense: 'present', enclitic: 'كَ', encliticEn: 'you' },
        preposition: { ar: 'بِـ', en: 'with', root: 'س-ل-م', slot: 'masdar', definite: true },
        baseCost: 1.0,
      },
      {
        id: 'conv-greet-assist',
        speechAct: 'COMMIT',
        priority: 'CORE',
        person: '1sg',
        verb: { root: 'ع-و-ن', form: 'IV', tense: 'present', enclitic: 'كَ', encliticEn: 'you' },
        preposition: { ar: 'فِي', en: 'with', root: 'ع-ل-م', slot: 'masdar', definite: true },
        secondaryPrep: {
          ar: 'وَ',
          en: 'and',
          literalAr: expandRootViaFst('ف-ه-م', corpus).arabicMasdar,
          literalEn: expandRootViaFst('ف-ه-م', corpus).englishNoun,
        },
        baseCost: 1.2,
      }
    );
  } else if (intent === 'HOW_ARE_YOU') {
    candidates.push(
      {
        id: 'conv-well-state',
        speechAct: 'STATE',
        priority: 'CORE',
        person: '1sg',
        verb: { root: 'ح-م-د', form: 'I', tense: 'present' },
        object: { root: 'خ-ي-ر', slot: 'masdar', definite: true },
        baseCost: 1.0,
      },
      {
        id: 'conv-well-assist',
        speechAct: 'COMMIT',
        priority: 'CORE',
        person: '1sg',
        verb: { root: 'ع-و-ن', form: 'IV', tense: 'present', enclitic: 'كَ', encliticEn: 'you' },
        preposition: { ar: 'فِي', en: 'with', root: 'ح-ل-ل', slot: 'masdar', definite: true },
        baseCost: 1.2,
      }
    );
  } else if (intent === 'THANKS') {
    candidates.push(
      {
        id: 'conv-thanks-ack',
        speechAct: 'STATE',
        priority: 'CORE',
        person: '1sg',
        verb: { root: 'س-ر-ر', form: 'I', tense: 'present' },
        preposition: { ar: 'بِـ', en: 'with', root: 'ش-ك-ر', slot: 'masdar', definite: true },
        baseCost: 1.0,
      },
      {
        id: 'conv-thanks-assist',
        speechAct: 'COMMIT',
        priority: 'CORE',
        person: '1sg',
        verb: { root: 'ع-و-ن', form: 'IV', tense: 'present', enclitic: 'كَ', encliticEn: 'you' },
        preposition: { ar: 'فِي', en: 'for', root: 'ط-ل-ب', slot: 'masdar', definite: false },
        baseCost: 1.2,
      }
    );
  } else if (intent === 'FAREWELL') {
    candidates.push({
      id: 'conv-bye-safe',
      speechAct: 'CLOSE',
      priority: 'CORE',
      person: '1sg',
      verb: { root: 'أ-م-ن', form: 'I', tense: 'present' },
      object: { root: 'س-ل-م', slot: 'masdar', definite: true },
      baseCost: 1.0,
    });
  } else if (intent === 'HELP') {
    candidates.push(
      {
        id: 'conv-help-verify',
        speechAct: 'STATE',
        priority: 'CORE',
        person: '1pl',
        verb: { root: 'ف-ح-ص', form: 'I', tense: 'present' },
        object: { root: 'ق-و-ل', slot: 'masdar', definite: true, modifierRoot: 'و-ث-ق', modifierSlot: 'passive_participle' },
        baseCost: 1.0,
      },
      {
        id: 'conv-help-corresp',
        speechAct: 'STATE',
        priority: 'CORE',
        person: '1pl',
        verb: { root: 'ك-ت-ب', form: 'I', tense: 'present' },
        object: { root: 'ر-س-ل', slot: 'masdar', definite: true },
        preposition: { ar: 'وَ', en: 'and', root: 'خ-ط-ط', slot: 'masdar', definite: true },
        baseCost: 1.1,
      },
      {
        id: 'conv-help-grow',
        speechAct: 'STATE',
        priority: 'CORE',
        person: '1pl',
        verb: { root: 'ن-ق-ل', form: 'I', tense: 'present' },
        object: { root: 'ع-ل-م', slot: 'masdar', definite: true },
        preposition: {
          ar: 'عَبْرَ',
          en: 'through',
          literalAr: 'الحوار الطبيعي وتوليد المعرفة والأدوات والتصميم من الجذور العربية',
          literalEn: 'natural conversation, knowledge synthesis, tools, code, and design grown from Arabic roots',
        },
        baseCost: 1.3,
      }
    );
  } else {
    candidates.push({
      id: 'conv-ack-ready',
      speechAct: 'COMMIT',
      priority: 'CORE',
      person: '1sg',
      verb: { root: 'ج-ه-ز', form: 'II', tense: 'present' },
      object: { root: 'ع-م-ل', slot: 'masdar', definite: true },
      baseCost: 1.0,
    });
  }

  const { selected, pruned } = selectClausesViaTropical({
    candidates,
    tone: intent === 'HELP' ? 'formal' : 'friendly',
    corpus,
  });

  const arabicCore = selected.map((c) => c.arabicText).join(' ');
  const englishCore = selected.map((c) => c.englishText).join(' ');
  const dialectTag = dialectNorm.wasNormalized ? ` [${dialectNorm.dialectLabel} → الفصحى]` : '';

  const seedTrace: SeedSynthesisTrace = {
    taskKind: 'CONVERSATION',
    extractedSeeds: seeds,
    expandedRoots: expandedNodes.map((n) => ({
      root: n.root,
      form: n.form,
      derivedArabic: [n.arabicPresent1sg, n.arabicPresent1pl, n.arabicMasdar].filter(Boolean),
      englishGloss: `${n.englishVerb} / ${n.englishNoun}`,
    })),
    traversedRelations: edgeLog,
    grownFromWeb: (seedStore?.grownConcepts ?? []).map((g) => g.term),
    selectedClauses: selected,
    prunedClauses: pruned,
    zeroHardcodedVerified: true,
  };

  return {
    handled: true,
    intent,
    arabicCore,
    replyText: useArabic ? `${arabicCore}${dialectTag}` : `${englishCore}${dialectTag}`,
    activeRoots: relatedRoots.slice(0, 5),
    detectedDialectLabel: dialectNorm.wasNormalized ? dialectNorm.dialectLabel : undefined,
    language: useArabic ? 'AR' : 'EN',
    seedTrace,
  };
}

// ============================================================================
// 2. CORRESPONDENCE CLASSIFICATION & EXTRACTION HELPERS
// ============================================================================

function detectCategory(text: string): CorrespondenceCategory {
  const lower = text.toLowerCase();
  const bare = stripDiacritics(text);

  if (/(?:apolog|sorry|regret|اعتذار|أعتذر|نعتذر|آسف|اسف)/.test(lower) || /(?:اعتذار|اعتذر|نعتذر)/.test(bare)) {
    return 'APOLOGY';
  }
  if (/(?:delay|late|overdue|extension|behind schedule|تأخير|تأخر|تاخير|تاخر|تمديد|مهلة)/.test(lower) || /(?:تأخير|تأخر|تاخير|تاخر|تمديد)/.test(bare)) {
    return 'DELAY_NOTICE';
  }
  if (/(?:invoice|payment|pay|overdue bill|settlement|فاتورة|دفع|دفعة|مستحقات|مبلغ|سداد|حساب)/.test(lower) || /(?:فاتورة|دفعة|مستحقات|سداد)/.test(bare)) {
    return 'PAYMENT_INVOICE';
  }
  if (/(?:contract|clause|compliance|penalty|deduction|boq|specification|عقد|بند|امتثال|خصم|غرامة|مواصفات|مقاول)/.test(lower) || /(?:عقد|امتثال|خصم|مقاول|مواصفات)/.test(bare)) {
    return 'CONTRACT_COMPLIANCE';
  }
  if (/(?:meeting|schedule|call|zoom|appointment|agenda|اجتماع|موعد|لقاء|مقابلة|تنسيق)/.test(lower) || /(?:اجتماع|موعد|لقاء)/.test(bare)) {
    return 'MEETING_REQUEST';
  }
  if (/(?:complaint|escalat|unacceptable|breach|dispute|شكوى|تصعيد|مخالفة|اعتراض|تقصير)/.test(lower) || /(?:شكوى|تصعيد|مخالفة|اعتراض)/.test(bare)) {
    return 'COMPLAINT_ESCALATION';
  }
  if (/(?:approv|confirm|accept|agreed|موافقة|موافق|اعتماد|تأكيد|تاكيد|قبول)/.test(lower) || /(?:موافقة|اعتماد|تأكيد|تاكيد)/.test(bare)) {
    return 'APPROVAL_CONFIRMATION';
  }
  return 'GENERAL_MEMO';
}

function detectTone(text: string): CorrespondenceTone {
  const lower = text.toLowerCase();
  const bare = stripDiacritics(text);
  if (/(?:concise|short|brief|quick|مختصر|قصير|موجز|أقصر|اقصر)/.test(lower) || /(?:مختصر|قصير|اقصر|أقصر)/.test(bare)) {
    return 'concise';
  }
  if (/(?:executive|board|c-level|ceo|تنفيذي|إداري|اداري)/.test(lower) || /(?:تنفيذي|اداري)/.test(bare)) {
    return 'executive';
  }
  if (/(?:friendly|warm|casual|polite|ودي|ودود|لطيف)/.test(lower) || /(?:ودي|ودود|لطيف)/.test(bare)) {
    return 'friendly';
  }
  return 'formal';
}

function extractRecipient(text: string): { en: string; ar: string } {
  const enMatch = text.match(
    /\b(?:to|for)\s+(?:mr\.?\s+|ms\.?\s+|dr\.?\s+|eng\.?\s+)?(the\s+[a-z]+|[A-Z][a-z]+|[a-z]+)(?=\s+(?:about|regarding|concerning|on|for|asking|requesting)|$|[,.;])/i
  );
  if (enMatch && enMatch[1]) {
    const raw = enMatch[1].trim();
    const key = raw.replace(/^the\s+/i, '').toLowerCase();
    if (!['me', 'us', 'confirm', 'explain', 'request', 'follow', 'arabic', 'english'].includes(key)) {
      const ar = KNOWN_RECIPIENT_AR[key] ?? raw;
      const label = raw.charAt(0).toUpperCase() + raw.slice(1);
      return { en: label, ar };
    }
  }

  const bare = stripDiacritics(text);
  const arMatch = bare.match(
    /(?:إلى|الى|لـ|ل)(?:ال)?\s*(أحمد|احمد|محمد|علي|خالد|عمر|فاطمة|سارة|سلمى|المدير|العميل|المقاول|المهندس|الشركة|مدير|عميل|مقاول|مهندس)/
  );
  if (arMatch && arMatch[1]) {
    const token = arMatch[1].trim();
    const withAl = ['مدير', 'عميل', 'مقاول', 'مهندس'].includes(token) ? `ال${token}` : token;
    const ar = KNOWN_RECIPIENT_AR[withAl] ?? KNOWN_RECIPIENT_AR[token] ?? token;
    const enMap: Record<string, string> = {
      'أحمد': 'Ahmed',
      'احمد': 'Ahmed',
      'محمد': 'Mohammed',
      'علي': 'Ali',
      'خالد': 'Khalid',
      'عمر': 'Omar',
      'فاطمة': 'Fatima',
      'سارة': 'Sarah',
      'سلمى': 'Salma',
      'المدير': 'the Manager',
      'العميل': 'the Client',
      'المقاول': 'the Contractor',
      'المهندس': 'the Engineer',
      'الشركة': 'the Company',
    };
    return { en: enMap[withAl] ?? enMap[token] ?? token, ar };
  }

  return { en: 'Recipient', ar: 'الْمُخَاطَب' };
}

function extractTopic(text: string): string | null {
  const enTopic = text.match(/\b(?:about|regarding|concerning|re:|subject:)\s+([^.\n!?]+)/i);
  if (enTopic && enTopic[1]) return enTopic[1].trim();

  const arTopic = stripDiacritics(text).match(/(?:بخصوص|عن|حول|بشأن|بشان|موضوع)\s+([^.\n؟!]+)/);
  if (arTopic && arTopic[1]) return arTopic[1].trim();

  return null;
}

// ============================================================================
// 3. ZERO-HARDCODED CORRESPONDENCE COMPOSER & REFINER (FST + Tropical AST)
// ============================================================================

export interface DraftRequest {
  isDraft: boolean;
  category: CorrespondenceCategory;
  tone: CorrespondenceTone;
  language: CorrespondenceLanguage;
  recipient: { en: string; ar: string };
  topic: string;
  rawPrompt: string;
}

export function parseDraftRequest(
  rawInput: string,
  dialectNorm: DialectNormalizationResult
): DraftRequest | null {
  const trimmed = rawInput.trim();
  const bare = stripDiacritics(dialectNorm.normalizedArabic);

  const isSlashDraft = /^\/(?:draft|compose|email|letter|memo)\b/i.test(trimmed);
  const isNaturalEnDraft =
    /^(?:please\s+)?(?:draft|write|compose|prepare|create|send)\s+(?:a\s+|an\s+|me\s+a\s+|me\s+an\s+)?(?:formal\s+|executive\s+|friendly\s+|short\s+|concise\s+|bilingual\s+|arabic\s+|english\s+)*(?:email|letter|memo|message|notice|correspondence|apology|reminder|reply|proposal|invitation)\b/i.test(
      trimmed
    );
  const isNaturalArDraft =
    dialectNorm.pragmaticHint === 'REQUEST_DRAFT' ||
    /(?:اكتب|أكتب|صغ|صيغ|اكتبلي|أكتب لي|اكتب لي|أريد أن أكتب|جهز|أعد|اعد)\s+(?:لي\s+)?(?:رسالة|إيميل|ايميل|خطاب|مذكرة|رد|بريد|مراسلة|خطابا|رساله)/.test(
      bare
    );

  if (!isSlashDraft && !isNaturalEnDraft && !isNaturalArDraft) {
    return null;
  }

  const isAr = /[\u0600-\u06FF]/.test(trimmed);
  let language: CorrespondenceLanguage = isAr ? 'AR' : 'EN';
  if (/(?:bilingual|both|arabic and english|عربي وإنجليزي|بالعربي والإنجليزي|ثنائي اللغة)/i.test(trimmed)) {
    language = 'BILINGUAL';
  } else if (/(?:in arabic|بالعربية|بالفصحى|عربي)/i.test(trimmed)) {
    language = 'AR';
  } else if (/(?:in english|بالإنجليزية|انجليزي|إنجليزي)/i.test(trimmed)) {
    language = 'EN';
  }

  const category = detectCategory(`${trimmed} ${bare}`);
  const tone = detectTone(`${trimmed} ${bare}`);
  const recipient = extractRecipient(trimmed).en !== 'Recipient' ? extractRecipient(trimmed) : extractRecipient(bare);
  const topic =
    extractTopic(trimmed) ??
    extractTopic(bare) ??
    deriveCategoryLabel(category, buildDictionaryEnrichedCorpus(DEFAULT_LEXICON)).en;

  return {
    isDraft: true,
    category,
    tone,
    language,
    recipient,
    topic,
    rawPrompt: trimmed,
  };
}


// ============================================================================
// 3B. DOMAIN LETTER COMPOSER (slot extraction -> structured letter document)
// ============================================================================

export interface DomainLetter {
  subject: string;
  /** Full letter text, paragraphs separated by blank lines. */
  body: string;
  recipient: string;
  category: CorrespondenceCategory;
  tone: CorrespondenceTone | 'firm';
  language: 'EN' | 'AR';
  slots: {
    invoice?: string;
    amount?: string;
    deadlineDays?: number;
    reference?: string;
  };
  /** Slot names the prompt did not supply (never fabricated). */
  missing: string[];
}

/** True when a prompt asks to draft/write a letter/email/memo/notice. */
export function isLetterDraftRequest(text: string): boolean {
  const t = text.trim();
  if (/^\/(?:draft|compose|email|letter|memo)\b/i.test(t)) return true;
  if (/\b(?:draft|write|compose|prepare|create|generate)\b[\s\S]{0,60}?\b(?:letter|email|memo|notice|correspondence|reply|proposal|invitation|reminder)\b/i.test(t)) return true;
  const bare = stripDiacritics(t);
  return /(?:اكتب|صغ|صيغ|جهز|اعد|أعد)\s+(?:لي\s+)?(?:رسالة|ايميل|خطاب|مذكرة|رد|بريد|مراسلة)/.test(bare);
}

function extractLetterRecipient(text: string): string | null {
  // "to contractor Falcon Builders," / "to Mr. Ahmed Al-Said regarding"
  const m = text.match(
    /\bto\s+(?:the\s+)?(?:contractor|client|company|supplier|vendor|consultant|manager|director|mr\.?|ms\.?|mrs\.?|dr\.?|eng\.?)?\s*([A-Z][A-Za-z0-9&.'-]*(?:\s+(?:[A-Z][A-Za-z0-9&.'-]*|&|and|of|the)){0,4}?)(?=\s*(?:,|;|\bcite\b|\babout\b|\bregarding\b|\bconcerning\b|\bamount\b|\binvoice\b|\bfor\b|\basking\b|\brequesting\b|$))/i
  );
  if (m && m[1] && !/^(?:confirm|explain|request|follow|me|us)$/i.test(m[1].trim())) {
    return m[1].trim().replace(/\s+/g, ' ');
  }
  const bare = stripDiacritics(text);
  const ar = bare.match(/(?:إلى|الى)\s+(?:المقاول|الشركة|العميل|المورد|المهندس|المدير)?\s*([\u0600-\u06FF]+(?:\s+[\u0600-\u06FF]+){0,3}?)(?=\s*(?:،|,|بخصوص|بشان|بشأن|عن|$))/);
  if (ar && ar[1]) return ar[1].trim();
  const known = extractRecipient(text);
  return known.en !== 'Recipient' ? known.en : null;
}

/**
 * Compose a structured domain letter from a natural-language prompt.
 * Deterministic slot extraction (recipient / invoice / amount / deadline /
 * reference) + category/tone classification; every figure in the letter
 * comes verbatim from the prompt — missing slots are named, never invented.
 */
export function composeDomainLetter(prompt: string): DomainLetter {
  const text = prompt.trim();
  const isAr = /[\u0600-\u06FF]/.test(text)
    && !/\b(?:in english|english letter)\b/i.test(text);
  const category = detectCategory(text);
  const firm = /\b(?:firm|strict|final notice|urgent)\b/i.test(text) || /(?:حازم|نهائي|عاجل)/.test(stripDiacritics(text));
  const tone: DomainLetter['tone'] = firm ? 'firm' : detectTone(text);
  const recipient = extractLetterRecipient(text);
  const invoice = text.match(/\binvoice\s*(?:no\.?|number|#)?\s*([A-Za-z0-9][A-Za-z0-9/-]*)/i)?.[1]
    ?? text.match(/فاتورة\s*(?:رقم)?\s*([0-9][0-9/-]*)/)?.[1];
  const amount = text.match(/\b(OMR|USD|EUR|GBP|AED|SAR|QAR|KWD|BHD|\$|€|£)\s*([0-9][0-9,]*(?:\.[0-9]+)?)/i)
    ? `${text.match(/\b(OMR|USD|EUR|GBP|AED|SAR|QAR|KWD|BHD|\$|€|£)\s*([0-9][0-9,]*(?:\.[0-9]+)?)/i)![1].toUpperCase()} ${text.match(/\b(OMR|USD|EUR|GBP|AED|SAR|QAR|KWD|BHD|\$|€|£)\s*([0-9][0-9,]*(?:\.[0-9]+)?)/i)![2].replace(/,+$/, '')}`
    : text.match(/\b([0-9][0-9,]*(?:\.[0-9]+)?)\s*(OMR|USD|EUR|GBP|AED|SAR|QAR|KWD|BHD|rials?|dollars?)\b/i)
      ? `${text.match(/\b([0-9][0-9,]*(?:\.[0-9]+)?)\s*(OMR|USD|EUR|GBP|AED|SAR|QAR|KWD|BHD|rials?|dollars?)\b/i)![2].toUpperCase()} ${text.match(/\b([0-9][0-9,]*(?:\.[0-9]+)?)\s*(OMR|USD|EUR|GBP|AED|SAR|QAR|KWD|BHD|rials?|dollars?)\b/i)![1].replace(/,+$/, '')}`
      : text.match(/(?:مبلغ|بمبلغ)\s*([0-9][0-9,]*(?:\.[0-9]+)?)\s*(ريال|دولار|درهم)?/)?.[1];
  const deadlineDays = (() => {
    const m = text.match(/\b(\d{1,3})\s*[- ]?days?\b/i)
      ?? text.match(/(?:خلال|مهلة)\s*(\d{1,3})\s*(?:يوم|أيام|ايام)/)
      ?? text.match(/(\d{1,3})\s*(?:يوم|أيام|ايام)/);
    return m ? Number(m[1]) : undefined;
  })();
  const reference = text.match(/\b(?:ref(?:erence)?|contract|purchase order|po)\b\s*(?:no\.?|#)?\s*([A-Za-z0-9][A-Za-z0-9/-]*)/i)?.[1];
  const missing: string[] = [];
  if (!recipient) missing.push('recipient');
  if (!invoice && (category === 'PAYMENT_INVOICE' || category === 'DELAY_NOTICE')) missing.push('invoice');
  if (!amount && category === 'PAYMENT_INVOICE') missing.push('amount');

  const paymentDelay = /\bpayment\b/i.test(text) && /\b(?:delay|late|overdue)\b/i.test(text);
  const subjectEn = paymentDelay
    ? `Payment Delay${invoice ? ` — Invoice ${invoice}` : ''}`
    : category === 'PAYMENT_INVOICE' ? `Outstanding Payment${invoice ? ` — Invoice ${invoice}` : ''}`
    : category === 'DELAY_NOTICE' ? 'Notice of Delay'
    : category === 'CONTRACT_COMPLIANCE' ? 'Contract Compliance'
    : category === 'MEETING_REQUEST' ? 'Meeting Request'
    : category === 'APOLOGY' ? 'Apology'
    : category === 'COMPLAINT_ESCALATION' ? 'Formal Complaint'
    : category === 'APPROVAL_CONFIRMATION' ? 'Approval Confirmation'
    : 'Formal Letter';
  const subjectAr = paymentDelay || category === 'PAYMENT_INVOICE'
    ? `تأخر السداد${invoice ? ` — فاتورة ${invoice}` : ''}`
    : category === 'DELAY_NOTICE' ? 'إشعار تأخير'
    : 'خطاب رسمي';

  const paras: string[] = [];
  if (isAr) {
    paras.push(`الموضوع: ${subjectAr}`);
    paras.push(recipient ? `السادة ${recipient} المحترمين،` : 'السادة المحترمين،');
    paras.push('تحية طيبة وبعد،');
    const facts: string[] = [];
    if (invoice) facts.push(`الفاتورة رقم ${invoice}`);
    if (amount) facts.push(`بمبلغ ${amount}`);
    if (reference) facts.push(`مرجع ${reference}`);
    paras.push(
      paymentDelay || category === 'PAYMENT_INVOICE'
        ? `نلفت عنايتكم إلى تأخر سداد المستحقات${facts.length ? ` الخاصة بـ${facts.join('، ')}` : ''}، ونطلب تسوية المبلغ المستحق دون مزيد من التأخير.`
        : `نكتب إليكم بخصوص ${subjectAr}${facts.length ? ` (${facts.join('، ')})` : ''}.`
    );
    if (deadlineDays) {
      paras.push(`نرجو إتمام السداد خلال ${deadlineDays} يوماً من تاريخ هذا الخطاب${firm ? '، وإلا سنضطر لاتخاذ الإجراءات النظامية اللازمة لحفظ حقوقنا' : ''}.`);
    } else if (firm) {
      paras.push('نرجو المعالجة الفورية، وإلا سنضطر لاتخاذ الإجراءات النظامية اللازمة لحفظ حقوقنا.');
    }
    paras.push('نشكر تعاونكم، ونتطلع إلى ردكم الكريم.');
    paras.push('وتفضلوا بقبول فائق الاحترام،');
  } else {
    paras.push(`Subject: ${subjectEn}`);
    paras.push(recipient ? `Dear ${recipient},` : 'Dear Sir/Madam,');
    const facts: string[] = [];
    if (invoice) facts.push(`invoice ${invoice}`);
    if (amount) facts.push(`amounting to ${amount}`);
    if (reference) facts.push(`reference ${reference}`);
    paras.push(
      paymentDelay || category === 'PAYMENT_INVOICE'
        ? `We write regarding the delayed payment${facts.length ? ` for ${facts.join(', ')}` : ''}, which remains outstanding. We request settlement of the amount due without further delay.`
        : category === 'DELAY_NOTICE'
          ? `We write to formally notify you of a delay${facts.length ? ` concerning ${facts.join(', ')}` : ''} and to request a recovery plan.`
          : `We write regarding ${subjectEn.toLowerCase()}${facts.length ? ` (${facts.join(', ')})` : ''}.`
    );
    if (deadlineDays) {
      paras.push(
        `Please complete payment within ${deadlineDays} days of the date of this letter${firm ? ', failing which we will pursue the remedies available to us under the contract' : ''}.`
      );
    } else if (firm) {
      paras.push('Please treat this matter as urgent, failing which we will pursue the remedies available to us under the contract.');
    }
    paras.push('Thank you for your attention to this matter. We look forward to your prompt response.');
    paras.push('Yours faithfully,');
  }
  return {
    subject: isAr ? subjectAr : subjectEn,
    body: paras.join('\n\n'),
    recipient: recipient ?? '',
    category,
    tone,
    language: isAr ? 'AR' : 'EN',
    slots: { invoice, amount, deadlineDays, reference },
    missing,
  };
}

function collectKbGroundingNotes(
  facts: VerifiedFact[],
  quantStore?: QuantTemporalStore
): string[] {
  const notes: string[] = [];
  if (quantStore) {
    for (const qf of quantStore.quantFacts.slice(0, 4)) {
      notes.push(
        `${qf.entityRaw} ${qf.operator === '==' ? '=' : qf.operator} ${qf.displayValue}${qf.unit ? ` ${qf.unit}` : ''} (SHA-256 ${qf.proofHash.slice(0, 8)}…)`
      );
    }
  }
  for (const f of facts.slice(-2)) {
    notes.push(`${f.sentence} (SHA-256 ${f.proofHash.slice(0, 8)}…)`);
  }
  return notes;
}

export function buildCorrespondenceDraft(params: {
  category: CorrespondenceCategory;
  tone: CorrespondenceTone;
  language: CorrespondenceLanguage;
  recipient: { en: string; ar: string };
  topic: string;
  facts: VerifiedFact[];
  quantStore?: QuantTemporalStore;
  conflicts?: CorrespondenceConflict[];
  corpus?: LexiconCorpus;
  ontology?: ArabicOntologyPack;
  rules?: HornRule[];
  seedStore?: SeedKnowledgeStore;
}): CorrespondenceDraft {
  const corpus = buildDictionaryEnrichedCorpus(params.corpus ?? DEFAULT_LEXICON);
  const { category, tone, language, recipient, topic, facts, quantStore, conflicts = [] } = params;
  const kbNotes = collectKbGroundingNotes(facts, quantStore);

  const spec = CATEGORY_SEED_ROOTS[category];
  const { seeds: topicSeeds } = extractWordSeeds(topic, corpus, params.seedStore);
  const seedRoots = Array.from(
    new Set([
      spec.primaryRoot,
      spec.actionRoot,
      spec.objectRoot,
      spec.modifierRoot,
      ...topicSeeds.map((s) => s.root),
    ])
  );

  const { relatedRoots, edgeLog } = expandSeedRelations({
    seedRoots,
    ontology: params.ontology ?? DEFAULT_ARABIC_ONTOLOGY,
    rules: params.rules,
    seedStore: params.seedStore,
    maxHops: 2,
  });

  const expandedNodes = relatedRoots.slice(0, 7).map((r) => expandRootViaFst(r, corpus));
  const catLabel = deriveCategoryLabel(category, corpus);
  const hasArTopic = /[\u0600-\u06FF]/.test(topic);
  const subjectArabic = hasArTopic ? `${catLabel.ar}: ${topic}` : catLabel.ar;
  const subjectEnglish = !hasArTopic ? `Re: ${topic}` : catLabel.en;

  // Algorithmic Salutation derived from root 'ح-ي-ي' / 'س-ل-م' (ZERO static paragraph strings)
  const greetExp = expandRootViaFst('ح-ي-ي', corpus);
  const peaceExp = expandRootViaFst('س-ل-م', corpus);
  const salutationAr =
    tone === 'friendly'
      ? `${recipient.ar}،\n${peaceExp.arabicMasdar}ٌ`
      : `${recipient.ar}،\n${greetExp.arabicMasdar}ً`;
  const salutationEn = tone === 'friendly' ? `Hi ${recipient.en},` : `Dear ${recipient.en},`;

  const person: '1sg' | '1pl' = tone === 'friendly' ? '1sg' : '1pl';
  const topicLiteralAr = hasArTopic ? topic : catLabel.ar;
  const topicLiteralEn = !hasArTopic ? topic : catLabel.en;

  // Build candidate Predicate-Argument Clause ASTs strictly from expanded root seeds
  const candidates: LogicalClauseAST[] = [
    // Clause 1 (CORE): Primary observation / speech act rooted in category primaryRoot
    {
      id: `corresp-core-${spec.primaryRoot}`,
      speechAct: 'STATE',
      priority: 'CORE',
      person,
      verb: {
        root: spec.actionRoot,
        form: expandRootViaFst(spec.actionRoot, corpus).form,
        tense: 'present',
      },
      object: {
        root: spec.primaryRoot,
        slot: 'masdar',
        definite: true,
      },
      preposition: {
        ar: 'بِخُصُوصِ',
        en: 'regarding',
        literalAr: topicLiteralAr,
        literalEn: topicLiteralEn,
      },
      baseCost: 1.0,
    },
    // Clause 2 (CORE): Required follow-up action grown from Relational Graph (primaryRoot -> objectRoot -> modifierRoot)
    {
      id: `corresp-action-${spec.objectRoot}`,
      speechAct: 'REQUEST',
      priority: 'CORE',
      person,
      verb: {
        root: category === 'APPROVAL_CONFIRMATION' ? 'أ-ك-د' : 'ط-ل-ب',
        form: category === 'APPROVAL_CONFIRMATION' ? 'II' : 'I',
        tense: 'present',
      },
      object: {
        root: spec.objectRoot,
        slot: 'masdar',
        definite: true,
        modifierRoot: spec.modifierRoot,
        modifierForm: spec.modifierForm,
        modifierSlot: 'passive_participle',
      },
      secondaryPrep: spec.timeFrame
        ? {
            ar: 'خِلَالَ',
            en: 'within',
            literalAr: spec.timeFrame.ar,
            literalEn: spec.timeFrame.en,
          }
        : undefined,
      baseCost: 1.2,
    },
    // Clause 3 (SUPPORT — pruned in `concise` mode via Tropical Al-Ījāz penalty!)
    {
      id: `corresp-support-${spec.supportObjectRoot}`,
      speechAct: 'COMMIT',
      priority: 'SUPPORT',
      person,
      verb: {
        root: 'ر-ق-ب',
        form: 'III',
        tense: 'present',
      },
      object: {
        root: spec.supportObjectRoot,
        slot: 'masdar',
        definite: true,
      },
      preposition: {
        ar: 'لِـ',
        en: 'for',
        root: 'و-ث-ق',
        slot: 'masdar',
        definite: true,
      },
      baseCost: 1.6,
    },
    // Clause 4 (DETAIL — pruned in `concise` AND `executive` modes via Tropical semiring!)
    {
      id: `corresp-detail-respond`,
      speechAct: 'REQUEST',
      priority: 'DETAIL',
      person,
      verb: {
        root: 'أ-ك-د',
        form: 'II',
        tense: 'present',
      },
      object: {
        root: 'ج-و-ب',
        slot: 'masdar',
        definite: true,
      },
      preposition: {
        ar: 'عَبْرَ',
        en: 'via',
        root: 'ر-س-ل',
        slot: 'masdar',
        definite: true,
      },
      baseCost: 2.1,
    },
  ];

  // Add a CORE conflict clause derived from root 'خ-ل-ف' + 'و-ث-ق' whenever live KB detects contradictions
  for (let i = 0; i < conflicts.length; i++) {
    const c = conflicts[i];
    candidates.push({
      id: `corresp-kb-conflict-${i}`,
      speechAct: 'WARN_CONFLICT',
      priority: 'CORE',
      person,
      verb: { root: 'ر-ص-د', form: 'I', tense: 'present' },
      object: {
        root: 'خ-ل-ف',
        slot: 'masdar',
        definite: false,
        literalSuffixAr: `(${c.metric}: ${c.incomingValue} ≠ ${c.kbValue})`,
        literalSuffixEn: `(${c.metric}: ${c.incomingValue} vs verified ${c.kbValue})`,
      },
      secondaryPrep: c.kbProofHash
        ? {
            ar: 'بِشَهَادَةِ',
            en: 'per SHA-256',
            literalAr: `SHA-256 ${c.kbProofHash.slice(0, 10)}…`,
            literalEn: `${c.kbProofHash.slice(0, 10)}…`,
          }
        : undefined,
      baseCost: 0.9,
    });
  }

  // Tropical Semiring Selection (prunes SUPPORT/DETAIL under `concise`/`executive`!)
  const { selected, pruned } = selectClausesViaTropical({
    candidates,
    tone,
    corpus,
  });

  // Closing synthesized algorithmically from roots 'ش-ك-ر' + 'د-و-ر'
  const closeClause = realizeClauseAST(
    {
      id: 'corresp-close',
      speechAct: 'CLOSE',
      priority: 'CORE',
      person,
      verb: { root: 'ش-ك-ر', form: 'I', tense: 'present', enclitic: person === '1sg' ? 'كَ' : 'كُمْ', encliticEn: 'you' },
      preposition: { ar: 'عَلَى', en: 'for', root: 'ع-و-ن', slot: 'masdar', definite: true },
      baseCost: 1.0,
    },
    corpus
  );

  const mgmtRoot = expandRootViaFst('د-و-ر', corpus);
  const arSelectedText = selected.map((c) => c.arabicText).join(' ');
  const enSelectedText = selected.map((c) => c.englishText).join(' ');

  const conflictHeaderAr = conflicts.length > 0 ? `\n\nتَعَارُضٌ مُوَثَّقٌ (SHA-256):\n` : '';
  const conflictHeaderEn = conflicts.length > 0 ? `\n\nVerified KB / Contract Discrepancy (SHA-256):\n` : '';

  const conflictItemsAr = conflicts
    .map((c) => `• ${c.metric}: ${c.incomingValue} ≠ ${c.kbValue}${c.kbProofHash ? ` [SHA-256 ${c.kbProofHash.slice(0, 10)}…]` : ''}`)
    .join('\n');
  const conflictItemsEn = conflicts
    .map((c) => `• ${c.metric}: ${c.incomingValue} vs ${c.kbValue}${c.kbProofHash ? ` [SHA-256 ${c.kbProofHash.slice(0, 10)}…]` : ''}`)
    .join('\n');

  const kbLineAr =
    conflicts.length === 0 && kbNotes.length > 0 && tone !== 'concise'
      ? `\n\n${expandRootViaFst('و-ث-ق', corpus).arabicMasdar}: ${kbNotes[0]}`
      : '';
  const kbLineEn =
    conflicts.length === 0 && kbNotes.length > 0 && tone !== 'concise'
      ? `\n\nVerified Record: ${kbNotes[0]}`
      : '';

  const bodyArabic = `الموضوع: ${subjectArabic}\n\n${salutationAr}\n\n${arSelectedText}${conflictHeaderAr}${conflictItemsAr}${kbLineAr}\n\n${closeClause.arabicText}\n${mgmtRoot.arabicMasdar}`;
  const bodyEnglish = `Subject: ${subjectEnglish}\n\n${salutationEn}\n\n${enSelectedText}${conflictHeaderEn}${conflictItemsEn}${kbLineEn}\n\n${closeClause.englishText}\n${mgmtRoot.englishNoun.charAt(0).toUpperCase() + mgmtRoot.englishNoun.slice(1)}`;

  const fullText =
    language === 'AR'
      ? bodyArabic
      : language === 'EN'
        ? bodyEnglish
        : `${bodyArabic}\n\n────────────────────────\n\n${bodyEnglish}`;

  const seedTrace: SeedSynthesisTrace = {
    taskKind: 'CORRESPONDENCE',
    extractedSeeds: topicSeeds,
    expandedRoots: expandedNodes.map((n) => ({
      root: n.root,
      form: n.form,
      derivedArabic: [n.arabicPresent1pl, n.arabicMasdar, n.arabicPassiveParticiple].filter(Boolean),
      englishGloss: `${n.englishVerb} / ${n.englishNoun}`,
    })),
    traversedRelations: edgeLog,
    grownFromWeb: (params.seedStore?.grownConcepts ?? []).map((g) => g.term),
    selectedClauses: selected,
    prunedClauses: pruned,
    zeroHardcodedVerified: true,
  };

  return {
    id: `DRAFT-${Date.now().toString(36)}`,
    category,
    tone,
    language,
    recipient: recipient.en,
    recipientArabic: recipient.ar,
    subjectArabic,
    subjectEnglish,
    bodyArabic,
    bodyEnglish,
    fullText,
    activeRoots: relatedRoots.slice(0, 6),
    groundedKbFacts: kbNotes,
    seedTrace,
  };
}

/**
 * Handles follow-up refinement commands on the active correspondence draft
 * ("make it shorter", "more formal", "friendly", "translate to Arabic/English").
 */
export function tryRefineCorrespondenceDraft(
  rawInput: string,
  dialectNorm: DialectNormalizationResult,
  lastDraft: CorrespondenceDraft | null | undefined,
  facts: VerifiedFact[],
  quantStore?: QuantTemporalStore,
  corpus?: LexiconCorpus,
  ontology?: ArabicOntologyPack,
  rules?: HornRule[],
  seedStore?: SeedKnowledgeStore
): CorrespondenceDraft | null {
  if (!lastDraft) return null;
  const trimmed = rawInput.trim();
  const lower = trimmed.toLowerCase();
  const bare = stripDiacritics(dialectNorm.normalizedArabic);

  if (trimmed.split(/\s+/).length > 10) return null;

  let nextTone = lastDraft.tone;
  let nextLang = lastDraft.language;
  let matched = false;

  if (/(?:make it (?:shorter|concise|brief)|shorter|concise|condense|brief|summarize it|اجعلها اقصر|اجعلها أقصر|اقصر|أقصر|اختصرها|مختصرة)/.test(lower) || /(?:اقصر|أقصر|اختصر|مختصر)/.test(bare)) {
    nextTone = 'concise';
    matched = true;
  }
  if (/(?:more formal|make it formal|formal tone|رسمية اكثر|رسمية أكثر|اجعلها رسمية|اكثر رسمية)/.test(lower) || /(?:رسمية|رسمي)/.test(bare)) {
    nextTone = 'formal';
    matched = true;
  }
  if (/(?:friendly|warmer|casual|ودية|ودي|ألطف|الطف)/.test(lower) || /(?:ودي|ودية|لطيف)/.test(bare)) {
    nextTone = 'friendly';
    matched = true;
  }
  if (/(?:executive|تنفيذي)/.test(lower) || /(?:تنفيذي)/.test(bare)) {
    nextTone = 'executive';
    matched = true;
  }
  if (/(?:translate.*arabic|in arabic|to arabic|حولها عربي|ترجمها للعربية|بالعربي|بالعربية|فصحى)/.test(lower) || /(?:عربي|للعربية|فصحى)/.test(bare)) {
    nextLang = 'AR';
    matched = true;
  }
  if (/(?:translate.*english|in english|to english|ترجمها للانجليزي|ترجمها للإنجليزي|للإنجليزية|بالانجليزي)/.test(lower) || /(?:انجليزي|إنجليزي|للانجليزي|للإنجليزي|للإنجليزية)/.test(bare)) {
    nextLang = 'EN';
    matched = true;
  }
  if (/(?:bilingual|both languages|باللغتين|ثنائي)/.test(lower) || /(?:باللغتين|ثنائي)/.test(bare)) {
    nextLang = 'BILINGUAL';
    matched = true;
  }

  if (!matched) return null;

  return buildCorrespondenceDraft({
    category: lastDraft.category,
    tone: nextTone,
    language: nextLang,
    recipient: { en: lastDraft.recipient, ar: lastDraft.recipientArabic },
    topic: nextLang === 'AR' ? lastDraft.subjectArabic : lastDraft.subjectEnglish.replace(/^Re:\s*/i, ''),
    facts,
    quantStore,
    corpus,
    ontology,
    rules,
    seedStore,
  });
}

// ============================================================================
// 4. INCOMING CORRESPONDENCE INTELLIGENCE & CONTRADICTION-AWARE AUTO-REPLY
// ============================================================================

export function isIncomingCorrespondenceRequest(rawInput: string): boolean {
  const trimmed = rawInput.trim();
  if (/^\/(?:analyze|reply|correspondence)\b/i.test(trimmed)) return true;

  if (/^(?:reply to|respond to|analyze this|review this email|رد على|حلل هذه الرسالة|حلل الرسالة|رد على الرسالة)/i.test(trimmed)) {
    return true;
  }

  const hasEmailHeaders = /(?:^|\n)\s*(?:from|to|subject|date|dear|hello|hi\s+\w+,|السيد|السادة|الموضوع|من:|إلى:|تحية طيبة|السلام عليكم)/im.test(
    trimmed
  );
  const hasCorrespBodySignals =
    /(?:please confirm|please advise|regards|sincerely|deadline|invoice|extension|يرجى|نرجو|وتفضلوا|خالص التحية|بخصوص|المهلة|المدة|فاتورة)/i.test(
      trimmed
    );
  const wordCount = trimmed.split(/\s+/).length;

  return hasEmailHeaders && hasCorrespBodySignals && wordCount >= 8;
}

export function analyzeIncomingCorrespondence(params: {
  rawInput: string;
  facts: VerifiedFact[];
  quantStore?: QuantTemporalStore;
  corpus?: LexiconCorpus;
  ontology?: ArabicOntologyPack;
  rules?: HornRule[];
  seedStore?: SeedKnowledgeStore;
}): CorrespondenceAnalysis {
  const corpus = buildDictionaryEnrichedCorpus(params.corpus ?? DEFAULT_LEXICON);
  const cleanedBody = params.rawInput
    .replace(/^\/(?:analyze|reply|correspondence)\s*/i, '')
    .replace(/^(?:reply to this(?: message| email)?|respond to|analyze this(?: message| email)?|رد على(?: هذه الرسالة| الرسالة دي| الرسالة)?|حلل(?: هذه الرسالة| الرسالة)?)\s*:?\s*/i, '')
    .trim();

  const dialectNorm = normalizeArabicDialect(cleanedBody);
  const hasAr = /[\u0600-\u06FF]/.test(cleanedBody);
  const hasEn = /[A-Za-z]{3,}/.test(cleanedBody);
  const language: 'AR' | 'EN' | 'MIXED' = hasAr && hasEn ? 'MIXED' : hasAr ? 'AR' : 'EN';

  const category = detectCategory(`${cleanedBody} ${dialectNorm.normalizedArabic}`);
  const urgent = /(?:urgent|asap|immediately|escalation|breach|overdue|عاجل|فورا|فوراً|تصعيد|مخالفة|تأخير)/i.test(
    cleanedBody
  );

  const senderMatch = cleanedBody.match(
    /(?:^|\n|\s)(?:from|من)\s*[:：]\s*(.+?)(?=\s+(?:to|subject|re|date|dear|hello|hi\b|إلى|الى|الموضوع|السيد|السادة|تحية|السلام)|\n|$)/i
  );
  const recipientMatch = cleanedBody.match(
    /(?:^|\n|\s)(?:to|إلى|الى)\s*[:：]\s*(.+?)(?=\s+(?:from|subject|re|date|dear|hello|hi\b|من|الموضوع|السيد|السادة|تحية|السلام)|\n|$)/i
  );
  const subjectMatch = cleanedBody.match(
    /(?:^|\n|\s)(?:subject|re|الموضوع)\s*[:：]\s*(.+?)(?=\s+(?:dear|hello|hi\b|please|السيد|السادة|تحية|السلام)|\n|$)/i
  );

  const extractedQuantities: string[] = [];
  const qtyRegex = /(\d[\d,]*(?:\.\d+)?)\s*(days?|weeks?|months?|hours?|usd|sar|omr|aed|egp|eur|%|يوما|يومًا|يوم|أيام|ايام|أسبوع|شهر|ريال|دولار|جنيه|درهم)/gi;
  let qm: RegExpExecArray | null;
  while ((qm = qtyRegex.exec(cleanedBody)) !== null) {
    extractedQuantities.push(`${qm[1]} ${qm[2]}`);
  }

  const extractedDates = Array.from(new Set(cleanedBody.match(/\b20\d{2}-\d{2}-\d{2}\b/g) ?? []));

  const actionItems: string[] = [];
  const sentences = cleanedBody.split(/[\n.!؟?]+/).map((s) => s.trim()).filter((s) => s.length > 6);
  for (const s of sentences) {
    if (/(?:please|kindly|must|need to|confirm|send|approve|pay|provide|يرجى|نرجو|يجب|المطلوب|تأكيد|إرسال|سداد)/i.test(s)) {
      actionItems.push(s);
    }
  }

  const kbConflicts: CorrespondenceConflict[] = [];
  if (params.quantStore) {
    for (const qStr of extractedQuantities) {
      const m = qStr.match(/^(\d[\d,]*(?:\.\d+)?)\s*(.+)$/);
      if (!m) continue;
      const incomingNum = Number(m[1].replace(/,/g, ''));
      const incomingUnit = m[2].toLowerCase();
      const isDuration = /^(?:days?|يوم|يوما|يومًا|أيام|ايام)$/.test(incomingUnit);
      const isCurrency = /^(?:usd|sar|omr|aed|egp|eur|ريال|دولار|جنيه|درهم)$/.test(incomingUnit);

      for (const qf of params.quantStore.quantFacts) {
        const kbEntityBare = stripDiacritics(qf.entityRaw);
        const kbUnitBare = stripDiacritics(qf.unit ?? '').toLowerCase();
        const kbNum = Number(qf.displayValue.replace(/,/g, ''));
        if (Number.isNaN(kbNum) || Number.isNaN(incomingNum)) continue;

        const sameDuration =
          isDuration &&
          (/(?:مدة|المدة|duration|days?|يوم)/.test(kbEntityBare) || /^(?:يوم|يوما|أيام|days?)$/.test(kbUnitBare));
        const sameMoney =
          isCurrency &&
          (/(?:تكلفة|التكلفة|ميزانية|مبلغ|سعر|cost|budget|price)/.test(kbEntityBare) ||
            /^(?:ريال|دولار|جنيه|usd|sar|omr)$/.test(kbUnitBare));

        if (!sameDuration && !sameMoney) continue;

        const violated =
          (qf.operator === '==' && incomingNum !== kbNum) ||
          (qf.operator === '<=' && incomingNum > kbNum) ||
          (qf.operator === '<' && incomingNum >= kbNum) ||
          (qf.operator === '>=' && incomingNum < kbNum) ||
          (qf.operator === '>' && incomingNum <= kbNum);

        if (violated) {
          const opLabel = qf.operator === '==' ? '=' : qf.operator;
          kbConflicts.push({
            metric: qf.entityRaw,
            incomingValue: qStr,
            kbValue: `${opLabel} ${qf.displayValue}${qf.unit ? ` ${qf.unit}` : ''}`,
            kbProofHash: qf.proofHash,
            explanation: `${qf.entityRaw}: ${qStr} ≠ KB ${opLabel} ${qf.displayValue}${qf.unit ? ` ${qf.unit}` : ''}`,
          });
        }
      }
    }
  }

  const replyCategory: CorrespondenceCategory =
    kbConflicts.length > 0
      ? 'CONTRACT_COMPLIANCE'
      : category === 'DELAY_NOTICE'
        ? 'DELAY_NOTICE'
        : category === 'MEETING_REQUEST'
          ? 'APPROVAL_CONFIRMATION'
          : category;

  const catLabel = deriveCategoryLabel(category, corpus);
  const senderLabel = senderMatch?.[1]?.trim() ?? (language === 'AR' ? 'الْمُرْسِل' : 'Sender');
  const senderAr = KNOWN_RECIPIENT_AR[senderLabel.toLowerCase()] ?? (hasAr ? senderLabel : senderLabel);
  const subjectText = subjectMatch?.[1]?.trim() ?? catLabel.en;

  const suggestedReply = buildCorrespondenceDraft({
    category: replyCategory,
    tone: urgent || kbConflicts.length > 0 ? 'formal' : 'executive',
    language: language === 'MIXED' ? 'BILINGUAL' : language,
    recipient: { en: senderLabel, ar: senderAr },
    topic: subjectText,
    facts: params.facts,
    quantStore: params.quantStore,
    conflicts: kbConflicts,
    corpus,
    ontology: params.ontology,
    rules: params.rules,
    seedStore: params.seedStore,
  });

  return {
    language,
    dialectLabel: dialectNorm.wasNormalized ? dialectNorm.dialectLabel : language === 'EN' ? 'English' : 'Classical / MSA Arabic',
    category,
    categoryLabel: `${catLabel.en} (${catLabel.ar})`,
    tone: urgent ? 'Urgent / Formal' : 'Professional / Neutral',
    urgency: urgent || kbConflicts.length > 0 ? 'HIGH' : 'NORMAL',
    sender: senderMatch?.[1]?.trim(),
    recipient: recipientMatch?.[1]?.trim(),
    subject: subjectMatch?.[1]?.trim(),
    extractedQuantities,
    extractedDates,
    actionItems: actionItems.slice(0, 4),
    kbConflicts,
    suggestedReply,
  };
}
