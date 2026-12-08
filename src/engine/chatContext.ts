/**
 * Mīzān Deterministic Chat Context & Active KB Resolver (Zero-LLM)
 *
 * Resolves multi-turn conversational references, anaphora, memory/recall questions,
 * Kāna / past-copula state questions ("what the student was ?", "what was he?",
 * "how was the student?", "مَاذَا كَانَ الطَّالِبُ؟"), and entity-grounded follow-ups
 * directly against verified session turns + VerifiedFactStore + Horn closure
 * BEFORE any open-world Web SOT lookup runs.
 */

import { VerifiedFact } from './factStore';
import { computeInferenceClosure, DerivedFact, HornRule, normalizeEntityKey } from './generalReasoner';
import { Gender, LexiconCorpus, stripDiacritics } from './lexicon';
import { canonicalStringify, sha256Hex } from './proof';
import { QuantTemporalStore } from './quantTemporal';
import { BILINGUAL_ENTITIES, translateArabicEntityToEnglish, translateArabicTripleToEnglish } from './uxBridge';
import { EXPANDED_BILINGUAL_ENTITIES } from './dictionary';

export interface DiscourseTurnRecord {
  turn: number;
  role: 'user' | 'assistant';
  text: string;
  arabicIR?: string;
  arabicText?: string;
  status?: string;
  factIds?: string[];
  entities?: string[];
  timestamp?: number;
}

export interface ChatContextStateView {
  lastMale: { english: string; arabic: string; gender: Gender } | null;
  lastFemale: { english: string; arabic: string; gender: Gender } | null;
  lastLocation: { english: string; arabic: string; gender: Gender } | null;
  lastEntity: { english: string; arabic: string; gender: Gender } | null;
  recentTurns?: DiscourseTurnRecord[];
}

export interface ChatContextMessageInput {
  role: 'user' | 'assistant';
  text: string;
  arabicIR?: string;
  arabicText?: string;
  status?: string;
  proofHash?: string;
  parentFactHashes?: string[];
  details?: string[];
  timestamp?: number;
}

export interface ChatContextResolution {
  handled: boolean;
  kind: 'META_RECALL' | 'ENTITY_KB_QA' | 'CONTEXT_WHY' | 'ENTITY_NOT_FOUND_IN_KB';
  language: 'EN' | 'AR';
  status: 'DEDUCED' | 'VERIFIED' | 'HALTED';
  answerText: string;
  arabicText?: string;
  arabicIR: string;
  matchedFactIds: string[];
  parentFactHashes: string[];
  proofHash: string;
  guardSummary: string;
  datalogSteps: string[];
  details: string[];
  focusedEntity?: {
    arabic: string;
    english: string;
    gender: Gender;
  };
}

function normalizeBareAr(input: string): string {
  return stripDiacritics(input).replace(/[إأآٱ]/g, 'ا').replace(/\s+/g, ' ').trim();
}

function stripLeadingAl(bareAr: string): string {
  return bareAr.replace(/^ال/, '').trim();
}

export function extractFactIdsFromRecord(text?: string, details?: string[]): string[] {
  const combined = [text ?? '', ...(details ?? [])].join(' ');
  const matches = combined.match(/\bF\d+\b/g) ?? [];
  return Array.from(new Set(matches));
}

export function extractEntitiesFromTurnText(
  text: string,
  arabicIR?: string,
  facts: VerifiedFact[] = []
): string[] {
  const out = new Set<string>();
  const cleanEn = text.toLowerCase().replace(/[^a-z\s-]/g, ' ');
  for (const e of [...BILINGUAL_ENTITIES, ...EXPANDED_BILINGUAL_ENTITIES]) {
    for (const alias of e.englishAliases) {
      const bare = alias.replace(/^(?:the|a|an)\s+/i, '').trim().toLowerCase();
      if (bare.length >= 2 && new RegExp(`\\b${bare.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(cleanEn)) {
        out.add(bare);
        if (e.properSurface) out.add(normalizeEntityKey(e.properSurface));
      }
    }
  }
  const arSource = [text, arabicIR ?? ''].filter(Boolean).join(' ');
  for (const tok of arSource.split(/\s+/)) {
    const k = normalizeEntityKey(tok.replace(/[؟?!.,،؛:"'()]+/g, ''));
    if (k.length >= 2) out.add(k);
  }
  for (const f of facts) {
    const sk = normalizeEntityKey(f.subject);
    const ok = normalizeEntityKey(f.object);
    if (arSource.includes(f.sentence) || text.includes(f.id)) {
      out.add(sk);
      out.add(ok);
    }
  }
  return Array.from(out).slice(0, 10);
}

function mergeTurnHistory(
  state: ChatContextStateView,
  recentMessages?: ChatContextMessageInput[]
): DiscourseTurnRecord[] {
  const fromState = state.recentTurns ?? [];
  if (!recentMessages || recentMessages.length === 0) {
    return fromState;
  }
  const fromUi: DiscourseTurnRecord[] = recentMessages.map((m, idx) => ({
    turn: Math.floor(idx / 2) + 1,
    role: m.role,
    text: m.text,
    arabicIR: m.arabicIR,
    arabicText: m.arabicText,
    status: m.status,
    factIds: extractFactIdsFromRecord(m.text, m.details),
    timestamp: m.timestamp,
  }));
  return fromUi.length >= fromState.length ? fromUi : fromState;
}

interface ResolvedEntityKeys {
  queryRaw: string;
  englishLabel: string;
  arabicKeys: Set<string>;
  preferredArabic?: string;
  preferredGender?: Gender;
  viaPronoun: boolean;
}

function resolveQueryEntity(
  rawPhrase: string,
  facts: VerifiedFact[],
  derivedFacts: DerivedFact[],
  history: DiscourseTurnRecord[],
  state: ChatContextStateView
): ResolvedEntityKeys | null {
  const cleaned = rawPhrase
    .trim()
    .replace(/[؟?!.,;:"'()]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return null;

  const lower = cleaned.toLowerCase();
  const bareEn = lower.replace(/^(?:the|a|an)\s+/i, '').trim();
  const bareAr = normalizeBareAr(cleaned);
  const arNoAl = stripLeadingAl(bareAr);

  // 1. Pronoun resolution using DiscourseState + fallback to latest fact/turn
  if (/^(?:he|him|his)$/i.test(lower) || bareAr === 'هو') {
    const focus = state.lastMale ?? state.lastEntity;
    if (focus) {
      const keys = new Set<string>([
        normalizeEntityKey(focus.arabic),
        stripLeadingAl(normalizeBareAr(focus.arabic)),
      ]);
      return {
        queryRaw: cleaned,
        englishLabel: focus.english,
        arabicKeys: keys,
        preferredArabic: focus.arabic,
        preferredGender: focus.gender,
        viaPronoun: true,
      };
    }
  }
  if (/^(?:she|her|hers)$/i.test(lower) || bareAr === 'هي') {
    const focus = state.lastFemale ?? state.lastEntity;
    if (focus) {
      const keys = new Set<string>([
        normalizeEntityKey(focus.arabic),
        stripLeadingAl(normalizeBareAr(focus.arabic)),
      ]);
      return {
        queryRaw: cleaned,
        englishLabel: focus.english,
        arabicKeys: keys,
        preferredArabic: focus.arabic,
        preferredGender: focus.gender,
        viaPronoun: true,
      };
    }
  }
  if (/^(?:it|that|this|they|them)$/i.test(lower) || /^(?:هذا|هذه|ذلك|تلك)$/.test(bareAr)) {
    const focus = state.lastEntity ?? state.lastMale ?? state.lastFemale;
    if (focus) {
      const keys = new Set<string>([
        normalizeEntityKey(focus.arabic),
        stripLeadingAl(normalizeBareAr(focus.arabic)),
      ]);
      return {
        queryRaw: cleaned,
        englishLabel: focus.english,
        arabicKeys: keys,
        preferredArabic: focus.arabic,
        preferredGender: focus.gender,
        viaPronoun: true,
      };
    }
    if (facts.length > 0) {
      const lastFact = facts[facts.length - 1];
      return {
        queryRaw: cleaned,
        englishLabel: translateArabicEntityToEnglish(lastFact.subject, false),
        arabicKeys: new Set([normalizeEntityKey(lastFact.subject)]),
        preferredArabic: lastFact.subject,
        preferredGender: lastFact.subjectGender,
        viaPronoun: true,
      };
    }
  }

  // 2. Bilingual dictionary + proper/common entity lookup
  const keys = new Set<string>();
  let preferredArabic: string | undefined;
  let preferredGender: Gender | undefined;
  let englishLabel = cleaned;

  for (const e of [...BILINGUAL_ENTITIES, ...EXPANDED_BILINGUAL_ENTITIES]) {
    const aliasMatch = e.englishAliases.some((a) => {
      const al = a.toLowerCase();
      return al === lower || al.replace(/^(?:the|a|an)\s+/i, '') === bareEn;
    });
    if (aliasMatch) {
      englishLabel = e.egressLabel;
      preferredGender = e.gender;
      if (e.properSurface) {
        preferredArabic = e.properSurface;
        keys.add(normalizeEntityKey(e.properSurface));
        keys.add(stripLeadingAl(normalizeBareAr(e.properSurface)));
      }
      if (e.root === 'ط-ل-ب' && e.pattern === 'فَاعِل') {
        keys.add('طالب');
        preferredArabic = preferredArabic ?? 'الطَّالِبُ';
      } else if (e.root === 'د-ر-س' && e.pattern === 'فَعْل') {
        keys.add('درس');
        preferredArabic = preferredArabic ?? 'الدَّرْسُ';
      } else if (e.root === 'ك-ت-ب' && e.pattern === 'فَاعِل') {
        keys.add('كاتب');
        preferredArabic = preferredArabic ?? 'الْكَاتِبُ';
      } else if (e.root === 'ع-ل-م' && e.pattern === 'فَاعِل') {
        keys.add('عالم');
        preferredArabic = preferredArabic ?? 'الْعَالِمُ';
      }
    }
  }

  if (/[\u0600-\u06FF]/.test(cleaned)) {
    keys.add(normalizeEntityKey(cleaned));
    keys.add(arNoAl);
    preferredArabic = preferredArabic ?? cleaned;
    englishLabel = translateArabicEntityToEnglish(cleaned, false);
  }

  // 3. Reverse match against active KB facts + derived facts (translates Arabic surfaces to EN!)
  for (const f of facts) {
    const subjEn = translateArabicEntityToEnglish(f.subject, false).toLowerCase();
    const subjBareEn = subjEn.replace(/^(?:the|a|an)\s+/i, '').trim();
    const objEn = translateArabicEntityToEnglish(f.object, false).toLowerCase();
    const objBareEn = objEn.replace(/^(?:the|a|an)\s+/i, '').trim();
    const subjArKey = normalizeEntityKey(f.subject);
    const objArKey = normalizeEntityKey(f.object);

    if (
      subjEn === lower ||
      subjBareEn === bareEn ||
      subjArKey === arNoAl ||
      keys.has(subjArKey)
    ) {
      keys.add(subjArKey);
      preferredArabic = preferredArabic ?? f.subject;
      preferredGender = preferredGender ?? f.subjectGender;
      englishLabel = translateArabicEntityToEnglish(f.subject, false);
    }
    if (
      objEn === lower ||
      objBareEn === bareEn ||
      objArKey === arNoAl ||
      keys.has(objArKey)
    ) {
      keys.add(objArKey);
    }
  }

  for (const d of derivedFacts) {
    const subjEn = translateArabicEntityToEnglish(d.subject, false).toLowerCase();
    const subjBareEn = subjEn.replace(/^(?:the|a|an)\s+/i, '').trim();
    const subjArKey = normalizeEntityKey(d.subject);
    if (
      subjEn === lower ||
      subjBareEn === bareEn ||
      subjArKey === arNoAl ||
      keys.has(subjArKey)
    ) {
      keys.add(subjArKey);
      preferredArabic = preferredArabic ?? d.subject;
      preferredGender = preferredGender ?? d.subjectGender;
      englishLabel = translateArabicEntityToEnglish(d.subject, false);
    }
  }

  if (keys.size === 0 && !/[\u0600-\u06FF]/.test(cleaned)) {
    // Check if the English word itself was literally mentioned in recent chat turns
    const mentionedInChat = history.some((h) =>
      new RegExp(`\\b${bareEn.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(h.text)
    );
    if (!mentionedInChat) return null;
    keys.add(bareEn);
  }

  return {
    queryRaw: cleaned,
    englishLabel,
    arabicKeys: keys,
    preferredArabic,
    preferredGender,
    viaPronoun: false,
  };
}

function factMatchesEntity(fact: VerifiedFact, target: ResolvedEntityKeys): boolean {
  const sk = normalizeEntityKey(fact.subject);
  const ok = normalizeEntityKey(fact.object);
  if (target.arabicKeys.has(sk) || target.arabicKeys.has(ok)) return true;
  const sEn = translateArabicEntityToEnglish(fact.subject, false)
    .toLowerCase()
    .replace(/^(?:the|a|an)\s+/i, '');
  const oEn = translateArabicEntityToEnglish(fact.object, false)
    .toLowerCase()
    .replace(/^(?:the|a|an)\s+/i, '');
  const qBare = target.queryRaw.toLowerCase().replace(/^(?:the|a|an)\s+/i, '');
  return sEn === qBare || oEn === qBare;
}

function derivedMatchesEntity(df: DerivedFact, target: ResolvedEntityKeys): boolean {
  const sk = normalizeEntityKey(df.subject);
  const ok = normalizeEntityKey(df.object);
  return target.arabicKeys.has(sk) || target.arabicKeys.has(ok);
}

function entityKnownInKbOrChat(
  target: ResolvedEntityKeys,
  facts: VerifiedFact[],
  derivedFacts: DerivedFact[],
  history: DiscourseTurnRecord[],
  state: ChatContextStateView
): boolean {
  if (target.viaPronoun) return true;
  if (facts.some((f) => factMatchesEntity(f, target))) return true;
  if (derivedFacts.some((d) => derivedMatchesEntity(d, target))) return true;
  if (state.lastEntity && target.arabicKeys.has(normalizeEntityKey(state.lastEntity.arabic))) {
    return true;
  }
  const qBare = target.queryRaw.toLowerCase().replace(/^(?:the|a|an)\s+/i, '');
  return history.some((h) => {
    const arHit = h.arabicIR && Array.from(target.arabicKeys).some((k) => normalizeBareAr(h.arabicIR!).includes(k));
    const enHit =
      qBare.length >= 2 &&
      new RegExp(`\\b${qBare.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(h.text);
    const entHit = h.entities?.some((ent) => target.arabicKeys.has(ent) || ent === qBare);
    return Boolean(arHit || enHit || entHit);
  });
}

function parsePredicateMatch(
  rawPredicate: string,
  fact: VerifiedFact
): boolean {
  const p = rawPredicate.trim().toLowerCase().replace(/^(?:a|an|the)\s+/i, '');
  const pAr = stripLeadingAl(normalizeBareAr(rawPredicate));
  const objAr = stripLeadingAl(normalizeBareAr(fact.object));
  const objEn = translateArabicEntityToEnglish(fact.object, true)
    .toLowerCase()
    .replace(/^(?:a|an|the)\s+/i, '');
  if (pAr && objAr && (pAr === objAr || objAr.includes(pAr))) return true;
  if (p && objEn && (p === objEn || objEn.includes(p))) return true;
  return false;
}

type ExtractedContextIntent =
  | { kind: 'META_RECALL'; language: 'EN' | 'AR' }
  | { kind: 'CONTEXT_WHY'; language: 'EN' | 'AR' }
  | {
      kind: 'ENTITY_STATE_OR_SUMMARY';
      language: 'EN' | 'AR';
      entityPhrase: string;
      preferKanaPast?: boolean;
      preferAction?: boolean;
      booleanPredicate?: string;
      strictClosedWorldRoleGuard?: boolean;
    };

function parseContextIntent(rawInput: string): ExtractedContextIntent | null {
  const trimmed = rawInput.trim();
  if (!trimmed || trimmed.startsWith('/')) return null;

  const isAr = /[\u0600-\u06FF]/.test(trimmed);
  const enClean = trimmed
    .replace(/[?!.,،؟]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const enLow = enClean.toLowerCase();
  const arClean = normalizeBareAr(trimmed).replace(/[؟?!.,،؛]+$/g, '').trim();

  // 1. Meta-dialogue / memory / chat-context queries
  if (
    /^(?:what did i (?:just )?(?:say|ask|write|tell you|send)|what was my (?:last|previous) (?:message|question|statement|prompt|input)|what were my (?:messages|questions)|repeat what i said|what did we (?:just )?(?:discuss|talk about|verify|commit)|what have we (?:verified|discussed|committed)|what do (?:you|we) (?:know|remember|have in memory|have in kb)|summarize (?:our )?(?:chat|conversation|context|session|facts)|show (?:me )?(?:our )?(?:chat )?context|(?:is there )?no chat context|do you have (?:chat )?context|are you remembering(?: our chat)?|what are (?:the |our )?(?:verified )?facts|list (?:all )?(?:the )?facts|what was that|what did you (?:just )?(?:say|verify|mean))$/.test(
      enLow
    ) ||
    /^(?:ماذا قلت|ماذا سالت|ماذا كتبنا|ماذا نعرف|ماذا تذكر|ماذا تحققنا|ما اخر ما قلته|ما الذي قلته|ملخص المحادثة|سياق المحادثة|اذكر الحقائق)$/.test(
      arClean
    )
  ) {
    return { kind: 'META_RECALL', language: isAr ? 'AR' : 'EN' };
  }

  // 2. Contextual "Why?" / "How do you know?"
  if (
    /^(?:why|how come|how do you know|how did you know|why is that|explain why|explain that)$/.test(
      enLow
    ) ||
    /^(?:لماذا|كيف عرفت|لماذا ذلك|اشرح ذلك)$/.test(arClean)
  ) {
    return { kind: 'CONTEXT_WHY', language: isAr ? 'AR' : 'EN' };
  }

  // 3. Arabic Kāna / State / Action / About queries
  if (isAr) {
    let m: RegExpMatchArray | null;
    if ((m = arClean.match(/^(?:ماذا|ما|كيف)\s+(?:كان|كانت)\s+(.+)$/))) {
      return {
        kind: 'ENTITY_STATE_OR_SUMMARY',
        language: 'AR',
        entityPhrase: m[1].trim(),
        preferKanaPast: true,
      };
    }
    if ((m = arClean.match(/^هل\s+(?:كان|كانت)\s+(\S+)\s+(.+)$/))) {
      return {
        kind: 'ENTITY_STATE_OR_SUMMARY',
        language: 'AR',
        entityPhrase: m[1].trim(),
        booleanPredicate: m[2].trim(),
        preferKanaPast: true,
      };
    }
    if ((m = arClean.match(/^ماذا\s+فعل(?:ت)?\s+(.+)$/))) {
      return {
        kind: 'ENTITY_STATE_OR_SUMMARY',
        language: 'AR',
        entityPhrase: m[1].trim(),
        preferAction: true,
      };
    }
    if ((m = arClean.match(/^(?:ماذا نعرف عن|اخبرني عن|ما حالة|كيف حال)\s+(.+)$/))) {
      return {
        kind: 'ENTITY_STATE_OR_SUMMARY',
        language: 'AR',
        entityPhrase: m[1].trim(),
      };
    }
    return null;
  }

  // 4. English inverted or natural copula queries:
  //    - "what the student was ?" / "what he was" / "what the student is"
  let m: RegExpMatchArray | null;
  if ((m = enClean.match(/^what\s+(.+?)\s+(was|were|is|are)$/i))) {
    const subj = m[1].trim();
    const isPast = /^(?:was|were)$/i.test(m[2]);
    return {
      kind: 'ENTITY_STATE_OR_SUMMARY',
      language: 'EN',
      entityPhrase: subj,
      preferKanaPast: isPast,
    };
  }

  //    - "what was the student?" / "what was he?" / "what is the student?" (matched only when in KB/chat!)
  if ((m = enClean.match(/^what\s+(was|were|is|are)\s+(.+)$/i))) {
    const isPast = /^(?:was|were)$/i.test(m[1]);
    return {
      kind: 'ENTITY_STATE_OR_SUMMARY',
      language: 'EN',
      entityPhrase: m[2].trim(),
      preferKanaPast: isPast,
    };
  }

  //    - "how was the student?" / "how was he?" / "how is the student?"
  if ((m = enClean.match(/^how\s+(was|were|is|are)\s+(.+)$/i))) {
    const isPast = /^(?:was|were)$/i.test(m[1]);
    return {
      kind: 'ENTITY_STATE_OR_SUMMARY',
      language: 'EN',
      entityPhrase: m[2].trim(),
      preferKanaPast: isPast,
    };
  }

  //    - "was the student diligent?" / "was he diligent?"
  if ((m = enClean.match(/^(?:was|were)\s+((?:the\s+|a\s+|an\s+)?\S+)\s+(.+)$/i))) {
    return {
      kind: 'ENTITY_STATE_OR_SUMMARY',
      language: 'EN',
      entityPhrase: m[1].trim(),
      booleanPredicate: m[2].trim(),
      preferKanaPast: true,
    };
  }

  //    - "what did the student do?" / "what did he do?" / "what happened to the student?"
  if ((m = enClean.match(/^what\s+(?:did|does)\s+(.+?)\s+do$/i))) {
    return {
      kind: 'ENTITY_STATE_OR_SUMMARY',
      language: 'EN',
      entityPhrase: m[1].trim(),
      preferAction: true,
    };
  }
  if ((m = enClean.match(/^what\s+happened\s+(?:to|with)\s+(.+)$/i))) {
    return {
      kind: 'ENTITY_STATE_OR_SUMMARY',
      language: 'EN',
      entityPhrase: m[1].trim(),
    };
  }

  //    - "what do we know about X?" / "tell me about X" / "what about X?"
  if (
    (m = enClean.match(
      /^(?:what\s+do\s+(?:you|we)\s+know\s+about|tell\s+me\s+about|what\s+about|what\s+of|facts\s+about)\s+(.+)$/i
    ))
  ) {
    return {
      kind: 'ENTITY_STATE_OR_SUMMARY',
      language: 'EN',
      entityPhrase: m[1].trim(),
    };
  }

  //    - "who was the student?" / "who is Musa?" (ONLY when entity already exists in KB/chat and not a morph role noun)
  if ((m = enClean.match(/^who\s+(was|is)\s+(.+)$/i))) {
    const target = m[2].trim();
    if (!/^(?:the\s+)?(?:striker|struck|writer|written|knower|known|harmer|harmed|student|teacher|scholar|writer)$/i.test(target) || /^(?:the\s+)?student$/i.test(target)) {
      return {
        kind: 'ENTITY_STATE_OR_SUMMARY',
        language: 'EN',
        entityPhrase: target,
        preferKanaPast: m[1].toLowerCase() === 'was',
      };
    }
  }

  return null;
}

/**
 * Resolves conversational recall, contextual follow-ups, and KB-grounded entity/Kāna queries
 * strictly from local session turns + VerifiedFactStore + Horn closure.
 */
export async function resolveChatContextAndKbQuery(params: {
  rawInput: string;
  state: ChatContextStateView;
  facts: VerifiedFact[];
  rules: HornRule[];
  corpus: LexiconCorpus;
  quantStore?: QuantTemporalStore;
  recentMessages?: ChatContextMessageInput[];
}): Promise<ChatContextResolution | null> {
  const intent = parseContextIntent(params.rawInput);
  if (!intent) return null;

  const history = mergeTurnHistory(params.state, params.recentMessages);
  const closure =
    params.facts.length > 0
      ? await computeInferenceClosure(params.facts, params.rules, params.corpus)
      : { baseFacts: [], derivedFacts: [], transitiveChains: [], consistencyFindings: [], iterations: 0, executionMs: 0 };

  // --------------------------------------------------------------------------
  // A. EXPLICIT CHAT HISTORY / MEMORY RECALL
  // --------------------------------------------------------------------------
  if (intent.kind === 'META_RECALL') {
    const userTurns = history.filter((h) => h.role === 'user');
    const recentFacts = params.facts.slice(-5);
    const parentHashes = recentFacts.map((f) => f.proofHash);
    const proofHash = await sha256Hex(
      canonicalStringify({
        mode: 'CHAT_CONTEXT_META_RECALL',
        userTurns: userTurns.slice(-4).map((t) => t.text),
        factIds: recentFacts.map((f) => f.id),
        parentHashes,
      })
    );

    if (params.facts.length === 0 && userTurns.length === 0) {
      const answerText =
        intent.language === 'AR'
          ? 'المحادثة وقاعدة المعرفة الموثّقة فارغتان حاليًا. أرسل جملة عربية أو إنجليزية أوّلًا وسأحتفظ بسياقها وأستدلّ عليها.'
          : 'There are no prior messages or verified facts in this session yet. Send a statement first (such as "كَانَ الطَّالِبُ مُجْتَهِدًا" or "Musa is a student"), and I will track and reason over it.';
      return {
        handled: true,
        kind: 'META_RECALL',
        language: intent.language,
        status: 'VERIFIED',
        answerText,
        arabicText: 'الذَّاكِرَةُ جَاهِزَةٌ لِلتَّوْثِيقِ',
        arabicIR: 'CHAT_CONTEXT_EMPTY',
        matchedFactIds: [],
        parentFactHashes: [],
        proofHash,
        guardSummary: 'Active chat history & KB inspected (0 prior facts/turns).',
        datalogSteps: ['Session turns: 0', 'Verified KB facts: 0'],
        details: ['Session history and KB are currently empty.'],
      };
    }

    const factSummariesEn = recentFacts.map(
      (f) =>
        `${f.id}: ${translateArabicTripleToEnglish(
          f.verbRoot,
          f.subject,
          f.object,
          params.corpus,
          f.polarity ?? 'POSITIVE'
        )}`
    );
    const factSummariesAr = recentFacts.map((f) => `${f.id}: ${f.sentence}`);
    const lastUser = userTurns[userTurns.length - 1];

    const answerText =
      intent.language === 'AR'
        ? recentFacts.length > 0
          ? `أَخِرُ مَا فِي سِيَاقِ الْمُحَادَثَةِ وَقَاعِدَةِ الْمَعْرِفَةِ (${params.facts.length} حَقَائِقَ): ${factSummariesAr.join('؛ ')}.`
          : `آخر رسالة أرسلتها في هذه المحادثة كانت: "${lastUser?.text ?? ''}".`
        : recentFacts.length > 0
          ? `${
              lastUser ? `Your previous message was "${lastUser.text}". ` : ''
            }In this conversation, our verified knowledge base currently holds ${params.facts.length} fact(s): ${factSummariesEn.join('; ')}.${
              closure.derivedFacts.length > 0
                ? ` Additionally, Horn closure derives ${closure.derivedFacts.length} entailed statement(s).`
                : ''
            }`
          : `Your previous message was "${lastUser?.text ?? ''}". Specifically, no verified facts have been committed to the knowledge base yet.`;

    return {
      handled: true,
      kind: 'META_RECALL',
      language: intent.language,
      status: 'DEDUCED',
      answerText,
      arabicText: recentFacts[recentFacts.length - 1]?.sentence ?? lastUser?.arabicIR,
      arabicIR: recentFacts[recentFacts.length - 1]?.sentence ?? 'CHAT_CONTEXT_RECALL',
      matchedFactIds: recentFacts.map((f) => f.id),
      parentFactHashes: parentHashes,
      proofHash,
      guardSummary: `Recalled active chat context (${userTurns.length} prior user turn(s), ${params.facts.length} verified fact(s), ${closure.derivedFacts.length} derived).`,
      datalogSteps: [
        ...(lastUser ? [`Previous User Turn: "${lastUser.text}"`] : []),
        ...recentFacts.map((f) => `Verified ${f.id}: ${f.sentence}`),
      ],
      details: [
        ...userTurns.slice(-3).map((t) => `User turn #${t.turn}: ${t.text}`),
        ...factSummariesEn,
      ],
    };
  }

  // --------------------------------------------------------------------------
  // B. CONTEXTUAL "WHY?" / PROOF EXPLANATION
  // --------------------------------------------------------------------------
  if (intent.kind === 'CONTEXT_WHY') {
    if (history.length === 0 && params.facts.length === 0) return null;
    const latestDerived = closure.derivedFacts[closure.derivedFacts.length - 1];
    const latestFact = params.facts[params.facts.length - 1];
    const lastAssistant = [...history].reverse().find((h) => h.role === 'assistant');
    const parentHashes = latestFact ? [latestFact.proofHash] : [];
    const proofHash = await sha256Hex(
      canonicalStringify({
        mode: 'CHAT_CONTEXT_WHY',
        latestFactId: latestFact?.id ?? null,
        latestDerivedRule: latestDerived?.ruleId ?? null,
        lastAssistant: lastAssistant?.text ?? null,
      })
    );

    if (latestDerived) {
      const enSentence = translateArabicTripleToEnglish(
        latestDerived.verbRoot,
        latestDerived.subject,
        latestDerived.object,
        params.corpus
      );
      const answerText =
        intent.language === 'AR'
          ? `الِاسْتِدْلَالُ مُثْبَتٌ بِقَاعِدَةِ (${latestDerived.ruleId}): ${latestDerived.sentence} (${latestDerived.explanation}).`
          : `That follows deterministically via Horn rule ${latestDerived.ruleId} (${latestDerived.ruleName}): ${enSentence}. Specifically, ${latestDerived.explanation}.`;
      return {
        handled: true,
        kind: 'CONTEXT_WHY',
        language: intent.language,
        status: 'DEDUCED',
        answerText,
        arabicText: latestDerived.sentence,
        arabicIR: latestDerived.sentence,
        matchedFactIds: latestDerived.parentFactIds,
        parentFactHashes: latestDerived.parentFactHashes,
        proofHash,
        guardSummary: `Explained active deduction via ${latestDerived.ruleId} grounded in ${latestDerived.parentFactIds.join(', ')}.`,
        datalogSteps: [`Rule ${latestDerived.ruleId}: ${latestDerived.explanation}`],
        details: [latestDerived.explanation],
      };
    }

    if (latestFact) {
      const enSentence = translateArabicTripleToEnglish(
        latestFact.verbRoot,
        latestFact.subject,
        latestFact.object,
        params.corpus,
        latestFact.polarity ?? 'POSITIVE'
      );
      const answerText =
        intent.language === 'AR'
          ? `لِأَنَّنَا وَثَّقْنَا الْحَقِيقَةَ (${latestFact.id}): ${latestFact.sentence}.`
          : `Because you established and verified fact ${latestFact.id} (${enSentence}), sealed with SHA-256 ${latestFact.proofHash.slice(0, 12)}… in our conversation.`;
      return {
        handled: true,
        kind: 'CONTEXT_WHY',
        language: intent.language,
        status: 'DEDUCED',
        answerText,
        arabicText: latestFact.sentence,
        arabicIR: latestFact.sentence,
        matchedFactIds: [latestFact.id],
        parentFactHashes: parentHashes,
        proofHash,
        guardSummary: `Cited committed fact ${latestFact.id} as causal ground.`,
        datalogSteps: [`Verified Premise ${latestFact.id}: ${latestFact.sentence}`],
        details: [`${latestFact.id}: ${latestFact.sentence}`],
      };
    }
    return null;
  }

  // --------------------------------------------------------------------------
  // C. ENTITY-GROUNDED STATE / KĀNA / ACTION / SUMMARY QUERY
  // --------------------------------------------------------------------------
  const target = resolveQueryEntity(
    intent.entityPhrase,
    params.facts,
    closure.derivedFacts,
    history,
    params.state
  );

  // Only intercept when the entity actually exists in our verified KB or prior chat context
  // (never hijack fresh open-world questions like "What is water?" or "What is gravity?").
  if (!target || !entityKnownInKbOrChat(target, params.facts, closure.derivedFacts, history, params.state)) {
    return null;
  }

  const matchingBaseFacts = params.facts.filter((f) => factMatchesEntity(f, target));
  const matchingDerived = closure.derivedFacts.filter((d) => derivedMatchesEntity(d, target));

  // If entity is known in KB/chat, score matches so past/Kāna questions prioritize ك-و-ن / KANA facts
  const prioritizedBase = [...matchingBaseFacts].sort((a, b) => {
    const score = (f: VerifiedFact) => {
      let s = 0;
      if (intent.preferKanaPast && (f.verbRoot === 'ك-و-ن' || f.clauseType === 'KANA')) s += 10;
      if (intent.preferAction && f.clauseType === 'VERBAL' && f.verbRoot !== 'ك-و-ن') s += 10;
      if (
        normalizeEntityKey(f.subject) &&
        target.arabicKeys.has(normalizeEntityKey(f.subject))
      ) {
        s += 5; // Subject matches outrank object matches
      }
      return s;
    };
    return score(b) - score(a);
  });

  // Boolean predicate check ("Was the student diligent?" / "هَلْ كَانَ الطَّالِبُ مُجْتَهِدًا؟")
  if (intent.booleanPredicate) {
    const predHit = prioritizedBase.find((f) => parsePredicateMatch(intent.booleanPredicate!, f));
    const parentHashes = prioritizedBase.map((f) => f.proofHash);
    const proofHash = await sha256Hex(
      canonicalStringify({
        mode: 'CHAT_CONTEXT_BOOL_QA',
        entity: target.englishLabel,
        predicate: intent.booleanPredicate,
        matchedId: predHit?.id ?? null,
        parentHashes,
      })
    );

    if (predHit) {
      const enStmt = translateArabicTripleToEnglish(
        predHit.verbRoot,
        predHit.subject,
        predHit.object,
        params.corpus,
        predHit.polarity ?? 'POSITIVE'
      );
      const isPos = (predHit.polarity ?? 'POSITIVE') === 'POSITIVE';
      const answerText =
        intent.language === 'AR'
          ? isPos
            ? `نَعَمْ، ${predHit.sentence} (الْحَقِيقَةُ ${predHit.id}).`
            : `لَا، ${predHit.sentence} (الْحَقِيقَةُ ${predHit.id}).`
          : isPos
            ? `Yes, ${enStmt.charAt(0).toLowerCase() + enStmt.slice(1)} (verified fact ${predHit.id} in our conversation).`
            : `No — verified fact ${predHit.id} records that ${enStmt.charAt(0).toLowerCase() + enStmt.slice(1)}.`;

      return {
        handled: true,
        kind: 'ENTITY_KB_QA',
        language: intent.language,
        status: 'DEDUCED',
        answerText,
        arabicText: `${isPos ? 'نَعَمْ، ' : 'لَا، '}${predHit.sentence}`,
        arabicIR: predHit.sentence,
        matchedFactIds: [predHit.id],
        parentFactHashes: [predHit.proofHash],
        proofHash,
        guardSummary: `Boolean context query matched ${predHit.id} (${predHit.sentence}).`,
        datalogSteps: [`Unified ${predHit.id}: ${predHit.sentence}`],
        details: [`${predHit.id}: ${enStmt}`],
        focusedEntity: {
          arabic: predHit.subject,
          english: translateArabicEntityToEnglish(predHit.subject, false),
          gender: predHit.subjectGender,
        },
      };
    }

    // Known entity in KB, but queried predicate does not match -> report honestly instead of Wikipedia!
    const knownLines = prioritizedBase.map((f) =>
      `${f.id}: ${translateArabicTripleToEnglish(f.verbRoot, f.subject, f.object, params.corpus, f.polarity ?? 'POSITIVE')}`
    );
    const answerText =
      intent.language === 'AR'
        ? `لَا يُوجَدُ إِثْبَاتٌ لِذَلِكَ؛ الثَّابِتُ عَنْ ${target.preferredArabic ?? target.englishLabel}: ${prioritizedBase.map((f) => `${f.id}: ${f.sentence}`).join('؛ ')}.`
        : `No verified fact matches "${intent.booleanPredicate}" for ${target.englishLabel}. Specifically, our conversation records: ${knownLines.join('; ')}.`;

    return {
      handled: true,
      kind: 'ENTITY_KB_QA',
      language: intent.language,
      status: 'HALTED',
      answerText,
      arabicText: prioritizedBase[0]?.sentence,
      arabicIR: prioritizedBase[0]?.sentence ?? 'CHAT_CONTEXT_UNKNOWN_PREDICATE',
      matchedFactIds: prioritizedBase.map((f) => f.id),
      parentFactHashes: parentHashes,
      proofHash,
      guardSummary: `Closed-world check for "${target.englishLabel}" did not verify "${intent.booleanPredicate}".`,
      datalogSteps: prioritizedBase.map((f) => `Known ${f.id}: ${f.sentence}`),
      details: knownLines,
      focusedEntity: {
        arabic: prioritizedBase[0]?.subject ?? target.preferredArabic ?? target.queryRaw,
        english: target.englishLabel,
        gender: prioritizedBase[0]?.subjectGender ?? target.preferredGender ?? 'M',
      },
    };
  }

  // Wh- / attribute / state / Kāna / summary query ("what the student was ?", "what was he?", etc.)
  if (prioritizedBase.length > 0 || matchingDerived.length > 0) {
    const primaryFact = prioritizedBase[0];
    const primaryDerived = !primaryFact ? matchingDerived[0] : undefined;
    const allEnStatements: string[] = [];

    for (const f of prioritizedBase.slice(0, 4)) {
      allEnStatements.push(
        `${translateArabicTripleToEnglish(
          f.verbRoot,
          f.subject,
          f.object,
          params.corpus,
          f.polarity ?? 'POSITIVE'
        )} (${f.id})`
      );
    }
    for (const d of matchingDerived.slice(0, 2)) {
      allEnStatements.push(
        `${translateArabicTripleToEnglish(d.verbRoot, d.subject, d.object, params.corpus)} (via ${d.ruleId})`
      );
    }

    const primaryAr = primaryFact?.sentence ?? primaryDerived!.sentence;
    const primaryEn = primaryFact
      ? translateArabicTripleToEnglish(
          primaryFact.verbRoot,
          primaryFact.subject,
          primaryFact.object,
          params.corpus,
          primaryFact.polarity ?? 'POSITIVE'
        )
      : translateArabicTripleToEnglish(
          primaryDerived!.verbRoot,
          primaryDerived!.subject,
          primaryDerived!.object,
          params.corpus
        );

    const parentHashes = Array.from(
      new Set([
        ...prioritizedBase.map((f) => f.proofHash),
        ...matchingDerived.flatMap((d) => d.parentFactHashes),
      ])
    );
    const matchedIds = [
      ...prioritizedBase.map((f) => f.id),
      ...matchingDerived.map((d) => d.id),
    ];

    const proofHash = await sha256Hex(
      canonicalStringify({
        mode: 'CHAT_CONTEXT_ENTITY_QA',
        entity: target.englishLabel,
        viaPronoun: target.viaPronoun,
        matchedIds,
        parentHashes,
      })
    );

    const extraFacts = allEnStatements.slice(1);
    const answerText =
      intent.language === 'AR'
        ? extraFacts.length > 0
          ? `${primaryAr} (الْحَقِيقَةُ ${primaryFact?.id ?? primaryDerived?.ruleId}). وَكَذَلِكَ: ${prioritizedBase
              .slice(1, 3)
              .map((f) => `${f.sentence} (${f.id})`)
              .join('؛ ')}.`
          : `${primaryAr} (الْحَقِيقَةُ ${primaryFact?.id ?? primaryDerived?.ruleId}).`
        : extraFacts.length > 0
          ? `${primaryEn} (from verified fact ${primaryFact?.id ?? primaryDerived?.ruleId} in our conversation). Furthermore, our active knowledge base also records: ${extraFacts.join('; ')}.`
          : `${primaryEn} (from verified fact ${primaryFact?.id ?? primaryDerived?.ruleId} in our conversation).`;

    const subjAr = primaryFact?.subject ?? primaryDerived?.subject ?? target.preferredArabic ?? target.queryRaw;
    const subjGender = primaryFact?.subjectGender ?? primaryDerived?.subjectGender ?? target.preferredGender ?? 'M';

    return {
      handled: true,
      kind: 'ENTITY_KB_QA',
      language: intent.language,
      status: 'DEDUCED',
      answerText,
      arabicText: primaryAr,
      arabicIR: primaryAr,
      matchedFactIds: matchedIds,
      parentFactHashes: parentHashes,
      proofHash,
      guardSummary: `Chat Context & KB Query unified "${target.englishLabel}" → ${matchedIds.join(', ')}${target.viaPronoun ? ' (via discourse pronoun)' : ''}.`,
      datalogSteps: [
        ...(target.viaPronoun ? [`Resolved discourse pronoun "${target.queryRaw}" → ${target.englishLabel} (${subjAr})`] : []),
        ...prioritizedBase.map((f) => `Verified Fact ${f.id}: ${f.sentence}`),
        ...matchingDerived.map((d) => `Derived [${d.ruleId}]: ${d.sentence}`),
      ],
      details: [
        `Active Context Entity: ${target.englishLabel} (${subjAr})`,
        ...allEnStatements,
      ],
      focusedEntity: {
        arabic: subjAr,
        english: translateArabicEntityToEnglish(subjAr, false),
        gender: subjGender,
      },
    };
  }

  // If no verified KB facts or Horn derivations match this entity, yield to downstream
  // deterministic resolvers (SeedKnowledgeStore recall, QuantTemporalStore, Web SOT).
  return null;
}
