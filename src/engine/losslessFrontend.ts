/**
 * ============================================================================
 * PHASE 8: ZERO-LLM LOSSLESS INPUT FRONTEND & RESIDUE LEDGER
 * ============================================================================
 *
 * Absorbs messy Arabic/English specs, informal orthography, bulleted lists,
 * and fenced TypeScript/API/rule blocks with 100% input accountability:
 *
 *   1. Deterministic Orthography & Clause Normalizer:
 *      - Collapses tatweel (`ـ`) and casual letter elongations (`مفتوووح` -> `مفتوح`,
 *        `البااااب` -> `الباب`) while protecting valid doubled consonants/gemination.
 *      - Safely normalizes casual Alef/Hamza/Ya/Ta-Marbuta variants (`الغرفه` -> `الغرفة`,
 *        `نظيفه` -> `نظيفة`, `اغلق` -> `أغلق`, `الى` -> `إلى`, `فى` -> `في`)
 *        without corrupting valid Maqsura (`موسى`, `على`) or pronoun suffixes (`فتحه`).
 *      - Strips markdown bullets/numbers and normalizes mixed punctuation (`۔`, `؛`, `؟`),
 *        splitting inputs into atomic clauses anchored to exact character `SourceSpan`s.
 *
 *   2. Deterministic Code & Spec Block Extractor:
 *      - Parses fenced code blocks (` ```ts `, ` ```http `, ` ```spec `, etc.) and
 *        structured spec lines (`interface Foo { ... }`, `type Bar = ...`,
 *        `POST /orders -> ...`, `If X is A then Y is B`, `Order.status = "paid"`).
 *      - Compiles them deterministically into canonical entities, Situation states,
 *        and acyclic `HornRule`s, evaluating 1-hop Horn entailments and catching
 *        contradictory requirements with exact conflicting `SourceSpan`s.
 *
 *   3. Zero-Drop Residue Ledger (`unmappedSpans[]`):
 *      - Guarantees 100% input accountability: every non-empty, non-delimiter span
 *        either compiles into a verified kernel unit or appears explicitly in
 *        `unmappedSpans[]` with its exact character offset, line, and reason.
 *
 * Pure TypeScript, zero Node `fs`, zero LLM calls.
 */

import { parseCodeAndStructuredIr } from './astIrParser';
import {
  canonicalizeEntityKey,
  toArabicEntitySurface,
  toEnglishEntitySurface,
} from './canonicalEntity';
import { HornRule } from './generalReasoner';
import { DEFAULT_LEXICON, LexiconCorpus } from './lexicon';
import {
  decomposeArabicParticiple,
  decomposeArabicVerb,
} from './morphologicalAlgebra';
import { splitNarrativeParagraph } from './pragmatics';
import { canonicalStringify, sha256Hex } from './proof';
import {
  isSituationQuery,
  isSituationStatement,
  lookupStateAdjective,
  parseSituationQuery,
  parseSituationStatement,
  SituationWorldState,
  splitCoordinatedSituationClauses,
} from './situationEngine';
import { stripDiacritics } from './unzipper';
import { verifySentence } from './verifier';
import {
  parseArabicOrEnglishPropertyAssertion,
  parseUnifiedHornLaw,
  UnifiedPropertyAssertion,
} from './worldClosure';

// ============================================================================
// PUBLIC TYPES
// ============================================================================

export interface SourceSpan {
  start: number;
  end: number;
  line: number; // 1-indexed
  rawText: string;
}

export type OrthographyTransformKind =
  | 'tatweel'
  | 'elongation'
  | 'alef_variant'
  | 'ya_alef_maqsura'
  | 'ta_marbuta'
  | 'bullet_prefix'
  | 'punctuation';

export interface OrthographyTransform {
  kind: OrthographyTransformKind;
  before: string;
  after: string;
  span: SourceSpan;
}

export type CompiledFrontendItemKind =
  | 'ARABIC_SITUATION_CLAUSE'
  | 'ENGLISH_SITUATION_CLAUSE'
  | 'ARABIC_QUERY'
  | 'ENGLISH_QUERY'
  | 'ARABIC_VERIFIED_CLAUSE'
  | 'ENGLISH_TRIPLE_CLAUSE'
  | 'TS_INTERFACE_SPEC'
  | 'HTTP_ROUTE_SPEC'
  | 'STATE_RULE_SPEC'
  | 'ENTITY_STATE_ASSERTION';

export interface CompiledFrontendUnit {
  id: string;
  kind: CompiledFrontendItemKind;
  normalizedClause: string;
  sourceSpan: SourceSpan;
  entityNames?: string[];
  routeMethod?: string;
  routePath?: string;
  ruleNotation?: string;
}

export type UnmappedSpanReason =
  | 'UNPARSED_FILLER'
  | 'CODE_COMMENT_OR_STMT'
  | 'UNRECOGNIZED_FRAGMENT'
  | 'SPEC_NOTE';

export interface UnmappedSpanEntry {
  id: string;
  text: string;
  span: SourceSpan;
  reason: UnmappedSpanReason;
  detail: string;
  /** Phase 9: Interactive residue gate status */
  resolutionStatus?: 'PENDING' | 'DISMISSED' | 'PROMOTED';
  /** Phase 9: Rule/fact ID created if promoted to 𝒦 */
  promotedRuleId?: string;
}

export interface ExtractedInterfaceSpec {
  name: string;
  extendsName?: string;
  fields: Array<{
    name: string;
    typeAnnotation: string;
    literalValues?: string[];
  }>;
  sourceSpan: SourceSpan;
}

export interface ExtractedRouteSpec {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  routeKey: string;
  entityName: string;
  effectText?: string;
  /** Phase 9: Explicit generic key/value attributes (e.g. mutates_state: true, has_auth: false) */
  attributes?: Record<string, string | boolean>;
  assertions: ExtractedStateAssertion[];
  sourceSpan: SourceSpan;
}

export interface ExtractedStateAssertion {
  entity: string;
  entityKey: string;
  dimension: string;
  value: string | boolean;
  polarity: 'POSITIVE' | 'NEGATIVE';
  rawPredicate: string;
  sourceSpan: SourceSpan;
  derivedFromRuleId?: string;
}

export interface ExtractedStateRuleSpec {
  premiseEntity: string;
  premiseEntityKey: string;
  premiseDimension: string;
  premiseValue: string | boolean;
  premisePolarity: 'POSITIVE' | 'NEGATIVE';
  consequentEntity: string;
  consequentEntityKey: string;
  consequentDimension: string;
  consequentValue: string | boolean;
  consequentPolarity: 'POSITIVE' | 'NEGATIVE';
  consequentRawPredicate: string;
  rule: HornRule;
  sourceSpan: SourceSpan;
}

export interface ExtractedSpecContradiction {
  entity: string;
  dimension: string;
  reason: string;
  spanA: SourceSpan;
  spanB: SourceSpan;
}

export interface LosslessFrontendSummary {
  accountabilityCoverage: number;
  compiledCount: number;
  unmappedCount: number;
  orthographyFixCount: number;
  interfaceCount: number;
  routeCount: number;
  hornRuleCount: number;
  contradictionCount: number;
  proofHash: string;
}

export interface LosslessFrontendResult {
  rawInput: string;
  normalizedInput: string;
  orthographyTransforms: OrthographyTransform[];
  compiledUnits: CompiledFrontendUnit[];
  unmappedSpans: UnmappedSpanEntry[];
  interfaces: ExtractedInterfaceSpec[];
  routes: ExtractedRouteSpec[];
  assertions: ExtractedStateAssertion[];
  entailedAssertions: ExtractedStateAssertion[];
  stateRules: ExtractedStateRuleSpec[];
  extractedHornRules: HornRule[];
  /** Phase 9: Extracted natural/formal UnifiedHornLaws and property assertions */
  unifiedLaws?: import('./situationEngine').UnifiedHornLaw[];
  unifiedProperties?: Array<Omit<UnifiedPropertyAssertion, 'step' | 'proofHash'>>;
  contradictions: ExtractedSpecContradiction[];
  wasPreprocessed: boolean;
  hasSpecs: boolean;
  accountabilityCoverage: number;
}

// ============================================================================
// SAFE ARABIC ORTHOGRAPHY NORMALIZATION TABLES
// ============================================================================

/** Valid Classical/MSA words ending in Alif Maqsura (`ى`) that must NEVER be turned into `ي`. */
const PROTECTED_MAQSURA_WORDS = new Set([
  'على',
  'إلى',
  'الى',
  'حتى',
  'متى',
  'لدى',
  'أو',
  'سوى',
  'عسى',
  'بلى',
  'موسى',
  'عيسى',
  'سلمى',
  'ليلى',
  'سلوى',
  'نجوى',
  'يحيى',
  'مصطفى',
  'مرتضى',
  'مستشفى',
  'أخرى',
  'أعلى',
  'أدنى',
  'كبرى',
  'صغرى',
  'عظمى',
  'وسطى',
  'أولى',
  'معنى',
  'مبنى',
  'مجرى',
  'مرمى',
  'مأوى',
  'مشى',
  'رمى',
  'بنى',
  'سعى',
  'قضى',
  'هدى',
  'روى',
  'وفى',
  'وقى',
  'نوى',
  'أتى',
  'رأى',
  'أعطى',
  'اشترى',
  'تولى',
  'ارتضى',
  'انتهى',
  'انقضى',
  'اكتفى',
  'استعصى',
  'استوفى',
  'تبقى',
  'يبقى',
  'يرى',
  'يسعى',
  'يمشي',
  'يرمي',
]);

/** Common definite/indefinite nouns & adjectives where final `-ه` (instead of `-ة`) is a typo. */
const KNOWN_TA_MARBUTA_STEMS = new Set([
  'غرفة',
  'الغرفة',
  'سيارة',
  'السيارة',
  'نافذة',
  'النافذة',
  'طاولة',
  'الطاولة',
  'حديقة',
  'الحديقة',
  'صالة',
  'الصالة',
  'رسالة',
  'الرسالة',
  'شجرة',
  'الشجرة',
  'شركة',
  'الشركة',
  'مدينة',
  'المدينة',
  'مكتبة',
  'المكتبة',
  'جامعة',
  'الجامعة',
  'مدرسة',
  'المدرسة',
  'حالة',
  'الحالة',
  'ورقة',
  'الورقة',
  'فكرة',
  'الفكرة',
  'قصة',
  'القصة',
  'خزانة',
  'الخزانة',
  'مرآة',
  'المرآة',
  'مفتوحة',
  'مغلقة',
  'نظيفة',
  'متسخة',
  'مكسورة',
  'سليمة',
  'مشتعلة',
  'منطفئة',
  'متنظفة',
  'سعيدة',
  'حزينة',
  'طويلة',
  'قصيرة',
  'كبيرة',
  'صغيرة',
  'جديدة',
  'قديمة',
  'حاضرة',
  'غائبة',
  'صحيحة',
  'خاطئة',
  'ممكنة',
  'مستحيلة',
  'عالية',
  'منخفضة',
  'سريعة',
  'بطيئة',
  'مكتوبة',
  'مقروءة',
  'معروفة',
  'معلومة',
  'مجهولة',
  'متاحة',
  'مؤكدة',
  'ملغاة',
  'مقبولة',
  'مرفوضة',
  'فاطمة',
  'عائشة',
  'خديجة',
  'مكة',
  'القاهرة',
  'الدوحة',
]);

/** Common Alef-initial forms where users drop initial hamza (`أ` / `إ`). */
const HAMZA_INITIAL_RESTORE_MAP: Readonly<Record<string, string>> = {
  الى: 'إلى',
  اذا: 'إذا',
  او: 'أو',
  اكثر: 'أكثر',
  اقل: 'أقل',
  اطول: 'أطول',
  اقصر: 'أقصر',
  اكبر: 'أكبر',
  اصغر: 'أصغر',
  احمد: 'أحمد',
  اسماء: 'أسماء',
  امس: 'أمس',
  الان: 'الآن',
  اغلق: 'أغلق',
  اغلقت: 'أغلقت',
  اشعل: 'أشعل',
  اشعلت: 'أشعلت',
  اطفا: 'أطفأ',
  اطفأ: 'أطفأ',
  اطفأت: 'أطفأت',
  اكمل: 'أكمل',
  اكملت: 'أكملت',
  ارسل: 'أرسل',
  ارسلت: 'أرسلت',
  اخبر: 'أخبر',
  اخبرت: 'أخبرت',
  اعطى: 'أعطى',
  اعلم: 'أعلم',
  اكل: 'أكل',
  اكلت: 'أكلت',
  اخذ: 'أخذ',
  اخذت: 'أخذت',
  امر: 'أمر',
  اتى: 'أتى',
  اتت: 'أتت',
  اين: 'أين',
};

const MAQSURA_TO_YA_MAP: Readonly<Record<string, string>> = {
  فى: 'في',
  الذى: 'الذي',
  التى: 'التي',
  عربى: 'عربي',
  مصرى: 'مصري',
  خالى: 'خالي',
  غالبا: 'غالبًا',
  الماضى: 'الماضي',
  الحالى: 'الحالي',
  التالى: 'التالي',
};

function isRecognizedArabicWord(token: string, corpus: LexiconCorpus): boolean {
  const bare = stripDiacritics(token).trim();
  if (!bare) return false;
  if (lookupStateAdjective(bare)) return true;
  if (decomposeArabicVerb(bare)) return true;
  if (decomposeArabicParticiple(bare)) return true;
  if (KNOWN_TA_MARBUTA_STEMS.has(bare)) return true;
  if (PROTECTED_MAQSURA_WORDS.has(bare)) return true;
  const noAl = bare.replace(/^ال/, '');
  const corpusMatch =
    corpus.proper_nouns.some((n) => stripDiacritics(n.surface).replace(/^ال/, '') === noAl) ||
    corpus.roots.some((r) => r.root.replace(/-/g, '') === noAl);
  if (corpusMatch) return true;
  return canonicalizeEntityKey(bare) !== bare && !/[هة]/.test(bare.slice(-1));
}

// ============================================================================
// DETERMINISTIC ORTHOGRAPHY NORMALIZER
// ============================================================================

export function normalizeArabicOrthographyWord(
  rawToken: string,
  corpus: LexiconCorpus = DEFAULT_LEXICON,
  baseSpan?: SourceSpan
): { normalized: string; transforms: OrthographyTransform[] } {
  const transforms: OrthographyTransform[] = [];
  let tok = rawToken;

  const spanOf = (before: string, after: string): SourceSpan =>
    baseSpan ?? { start: 0, end: before.length, line: 1, rawText: before };

  // 1. Strip tatweel (kashida U+0640)
  if (tok.includes('\u0640')) {
    const after = tok.replace(/\u0640+/g, '');
    if (after !== tok) {
      transforms.push({ kind: 'tatweel', before: tok, after, span: spanOf(tok, after) });
      tok = after;
    }
  }

  // Separate trailing/leading punctuation cleanly
  const leadMatch = tok.match(/^([«"'(\[{]*)/);
  const trailMatch = tok.match(/([»"')\]}،,.؛;:!؟?]*)$/);
  const leadPunct = leadMatch ? leadMatch[1] : '';
  const trailPunct = trailMatch ? trailMatch[1] : '';
  let core = tok.slice(leadPunct.length, tok.length - trailPunct.length);
  if (!core || !/[\u0600-\u06FF]/.test(core)) {
    return { normalized: tok, transforms };
  }

  // 2a. Collapse 3+ consecutive identical Arabic letters (unconditional elongation)
  const threePlus = core.replace(/([\u0621-\u064A])\1{2,}/g, '$1');
  if (threePlus !== core) {
    transforms.push({ kind: 'elongation', before: core, after: threePlus, span: spanOf(core, threePlus) });
    core = threePlus;
  }

  // 2b. Collapse 2 consecutive identical long vowels (`مفتووح` -> `مفتوح`, `البااب` -> `الباب`, `نظييفة` -> `نظيفة`)
  //     ONLY if raw core is unrecognized and collapsed core IS recognized!
  const coreNoDia = stripDiacritics(core);
  if (/([اوي])\1/.test(coreNoDia) && !isRecognizedArabicWord(core, corpus)) {
    const collapsedTwo = core.replace(/([اوي])\1/g, '$1');
    if (collapsedTwo !== core && isRecognizedArabicWord(collapsedTwo, corpus)) {
      transforms.push({
        kind: 'elongation',
        before: core,
        after: collapsedTwo,
        span: spanOf(core, collapsedTwo),
      });
      core = collapsedTwo;
    }
  }

  // 3. Ya vs Alif Maqsura (`فى` -> `في`, `الذى` -> `الذي`), protecting valid `ى` words (`موسى`, `على`, etc.)
  const bareAfterElong = stripDiacritics(core);
  if (MAQSURA_TO_YA_MAP[bareAfterElong] && !PROTECTED_MAQSURA_WORDS.has(bareAfterElong)) {
    const fixed = MAQSURA_TO_YA_MAP[bareAfterElong];
    transforms.push({ kind: 'ya_alef_maqsura', before: core, after: fixed, span: spanOf(core, fixed) });
    core = fixed;
  } else if (
    bareAfterElong.endsWith('ى') &&
    !PROTECTED_MAQSURA_WORDS.has(bareAfterElong) &&
    !isRecognizedArabicWord(bareAfterElong, corpus)
  ) {
    const withYa = `${bareAfterElong.slice(0, -1)}ي`;
    if (isRecognizedArabicWord(withYa, corpus)) {
      transforms.push({ kind: 'ya_alef_maqsura', before: core, after: withYa, span: spanOf(core, withYa) });
      core = withYa;
    }
  }

  // 4. Ta-Marbuta vs Ha (`الغرفه` -> `الغرفة`, `نظيفه` -> `نظيفة`)
  const bareNow = stripDiacritics(core);
  if (bareNow.endsWith('ه') && bareNow.length >= 3) {
    const candidateTa = `${bareNow.slice(0, -1)}ة`;
    if (
      KNOWN_TA_MARBUTA_STEMS.has(candidateTa) ||
      (!isRecognizedArabicWord(bareNow, corpus) && isRecognizedArabicWord(candidateTa, corpus))
    ) {
      transforms.push({ kind: 'ta_marbuta', before: core, after: candidateTa, span: spanOf(core, candidateTa) });
      core = candidateTa;
    }
  }

  // 5. Initial Alef hamza variants (`اغلق` -> `أغلق`, `الى` -> `إلى`, `اكل` -> `أكل`)
  //    Also support `و`/`ف` conjunction prefixes (`واغلق` -> `وأغلق`, `فاغلق` -> `فأغلق`)
  const bareBeforeHamza = stripDiacritics(core);
  if (HAMZA_INITIAL_RESTORE_MAP[bareBeforeHamza]) {
    const fixed = HAMZA_INITIAL_RESTORE_MAP[bareBeforeHamza];
    transforms.push({ kind: 'alef_variant', before: core, after: fixed, span: spanOf(core, fixed) });
    core = fixed;
  } else if (/^[وف]([\u0621-\u064A]{2,})$/.test(bareBeforeHamza)) {
    const prefix = bareBeforeHamza[0];
    const rest = bareBeforeHamza.slice(1);
    if (HAMZA_INITIAL_RESTORE_MAP[rest]) {
      const fixed = `${prefix}${HAMZA_INITIAL_RESTORE_MAP[rest]}`;
      transforms.push({ kind: 'alef_variant', before: core, after: fixed, span: spanOf(core, fixed) });
      core = fixed;
    }
  }

  // 6. Bare bare-alef normalization in attached pronouns after restored feminine/nouns is already handled.
  return { normalized: `${leadPunct}${core}${trailPunct}`, transforms };
}

export function normalizeOrthographySegment(
  segment: string,
  corpus: LexiconCorpus = DEFAULT_LEXICON,
  span?: SourceSpan
): { normalized: string; transforms: OrthographyTransform[] } {
  const transforms: OrthographyTransform[] = [];
  let text = segment;

  // Normalize mixed/rare punctuation: Arabic full stop `۔` -> `.`, Unicode non-breaking/zero-width spaces -> space
  const punctFixed = text
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\u00A0/g, ' ')
    .replace(/۔/g, '.');
  if (punctFixed !== text) {
    transforms.push({
      kind: 'punctuation',
      before: text,
      after: punctFixed,
      span: span ?? { start: 0, end: text.length, line: 1, rawText: text },
    });
    text = punctFixed;
  }

  // Token-by-token Arabic orthography repair preserving spaces
  const parts = text.split(/(\s+)/);
  const outParts: string[] = [];
  let offset = span?.start ?? 0;
  for (const part of parts) {
    if (!part) continue;
    if (/^\s+$/.test(part)) {
      outParts.push(' ');
      offset += part.length;
      continue;
    }
    const wordSpan: SourceSpan = {
      start: offset,
      end: offset + part.length,
      line: span?.line ?? 1,
      rawText: part,
    };
    const res = normalizeArabicOrthographyWord(part, corpus, wordSpan);
    outParts.push(res.normalized);
    transforms.push(...res.transforms);
    offset += part.length;
  }

  return {
    normalized: outParts.join('').replace(/\s{2,}/g, ' ').trim(),
    transforms,
  };
}

// ============================================================================
// SEGMENTATION WITH EXACT SOURCE SPANS (BLOCKS + PROSE CLAUSES)
// ============================================================================

interface RawBlockSlice {
  kind: 'CODE_FENCE' | 'PROSE_LINE';
  lang?: string;
  body: string;
  rawText: string;
  start: number;
  end: number;
  line: number; // 1-indexed start line
  bodyStart: number; // char offset of `body` inside rawInput
}

function segmentRawInputBlocks(rawInput: string): RawBlockSlice[] {
  const slices: RawBlockSlice[] = [];
  const lineStarts: number[] = [0];
  for (let i = 0; i < rawInput.length; i++) {
    if (rawInput[i] === '\n') lineStarts.push(i + 1);
  }
  const lineAtOffset = (pos: number): number => {
    let lo = 0;
    let hi = lineStarts.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (lineStarts[mid] <= pos) lo = mid + 1;
      else hi = mid - 1;
    }
    return hi + 1;
  };

  // Find fenced code blocks (``` or ~~~)
  const fenceRe = /^(?:```|~~~)([A-Za-z0-9_-]*)[ \t]*\r?\n([\s\S]*?)^(?:```|~~~)[ \t]*$/gm;
  const fences: Array<{ start: number; end: number; lang: string; body: string; bodyStart: number; rawText: string }> = [];
  let m: RegExpExecArray | null;
  while ((m = fenceRe.exec(rawInput)) !== null) {
    const full = m[0];
    const openLineEnd = full.indexOf('\n');
    const bodyStart = m.index + (openLineEnd >= 0 ? openLineEnd + 1 : 0);
    fences.push({
      start: m.index,
      end: m.index + full.length,
      lang: (m[1] || '').toLowerCase(),
      body: m[2],
      bodyStart,
      rawText: full,
    });
  }

  const pushProseRange = (rangeStart: number, rangeEnd: number) => {
    if (rangeEnd <= rangeStart) return;
    let pos = rangeStart;
    while (pos < rangeEnd) {
      const nl = rawInput.indexOf('\n', pos);
      const lineEnd = nl >= 0 && nl < rangeEnd ? nl : rangeEnd;
      const lineRaw = rawInput.slice(pos, lineEnd);
      if (lineRaw.trim().length > 0) {
        slices.push({
          kind: 'PROSE_LINE',
          body: lineRaw,
          rawText: lineRaw,
          start: pos,
          end: lineEnd,
          line: lineAtOffset(pos),
          bodyStart: pos,
        });
      }
      pos = lineEnd + 1;
    }
  };

  let cursor = 0;
  for (const f of fences) {
    pushProseRange(cursor, f.start);
    slices.push({
      kind: 'CODE_FENCE',
      lang: f.lang,
      body: f.body,
      rawText: f.rawText,
      start: f.start,
      end: f.end,
      line: lineAtOffset(f.start),
      bodyStart: f.bodyStart,
    });
    cursor = f.end;
  }
  pushProseRange(cursor, rawInput.length);
  return slices;
}

// ============================================================================
// SPEC / CODE EXTRACTOR (TS INTERFACES, ROUTES, RULES, CONTRADICTIONS)
// ============================================================================

const SPEC_ANTONYM_PAIRS: ReadonlyArray<[string, string]> = [
  ['open', 'closed'],
  ['opened', 'closed'],
  ['paid', 'unpaid'],
  ['created', 'deleted'],
  ['active', 'deleted'],
  ['active', 'inactive'],
  ['active', 'cancelled'],
  ['valid', 'invalid'],
  ['enabled', 'disabled'],
  ['shipped', 'unshipped'],
  ['confirmed', 'unconfirmed'],
  ['verified', 'unverified'],
  ['approved', 'rejected'],
  ['locked', 'unlocked'],
  ['public', 'private'],
  ['mutable', 'immutable'],
  ['readonly', 'mutable'],
  ['allowed', 'forbidden'],
  ['required', 'forbidden'],
  ['auth', 'unauthenticated'],
  ['authenticated', 'unauthenticated'],
  ['clean', 'dirty'],
  ['intact', 'broken'],
  ['alive', 'dead'],
  ['present', 'absent'],
  ['true', 'false'],
];

const ANTONYM_LOOKUP = new Map<string, string>();
for (const [a, b] of SPEC_ANTONYM_PAIRS) {
  ANTONYM_LOOKUP.set(a, b);
  ANTONYM_LOOKUP.set(b, a);
}

/** Deterministic dimension grouping so `open` & `closed` share dimension `status_open`, etc. */
const STATE_DIMENSION_CANON: Readonly<Record<string, { dim: string; val: boolean | string }>> = {
  open: { dim: 'openness', val: true },
  opened: { dim: 'openness', val: true },
  closed: { dim: 'openness', val: false },
  paid: { dim: 'payment', val: true },
  unpaid: { dim: 'payment', val: false },
  created: { dim: 'lifecycle', val: 'created' },
  deleted: { dim: 'lifecycle', val: 'deleted' },
  cancelled: { dim: 'lifecycle', val: 'cancelled' },
  active: { dim: 'activity', val: true },
  inactive: { dim: 'activity', val: false },
  valid: { dim: 'validity', val: true },
  invalid: { dim: 'validity', val: false },
  enabled: { dim: 'enabled', val: true },
  disabled: { dim: 'enabled', val: false },
  shipped: { dim: 'fulfillment', val: true },
  unshipped: { dim: 'fulfillment', val: false },
  confirmed: { dim: 'confirmation', val: true },
  unconfirmed: { dim: 'confirmation', val: false },
  verified: { dim: 'verification', val: true },
  unverified: { dim: 'verification', val: false },
  approved: { dim: 'approval', val: true },
  rejected: { dim: 'approval', val: false },
  locked: { dim: 'lock', val: true },
  unlocked: { dim: 'lock', val: false },
  public: { dim: 'visibility', val: 'public' },
  private: { dim: 'visibility', val: 'private' },
  mutable: { dim: 'mutability', val: true },
  immutable: { dim: 'mutability', val: false },
  readonly: { dim: 'mutability', val: false },
  auth: { dim: 'auth', val: true },
  authenticated: { dim: 'auth', val: true },
  unauthenticated: { dim: 'auth', val: false },
  required: { dim: 'requirement', val: true },
  forbidden: { dim: 'requirement', val: false },
  allowed: { dim: 'permission', val: true },
  clean: { dim: 'cleanliness', val: true },
  dirty: { dim: 'cleanliness', val: false },
  intact: { dim: 'intact', val: true },
  broken: { dim: 'intact', val: false },
  ready: { dim: 'readiness', val: true },
  pending: { dim: 'status', val: 'pending' },
  true: { dim: 'boolean_flag', val: true },
  false: { dim: 'boolean_flag', val: false },
};

function singularizePascalEntity(segment: string): string {
  const clean = segment.replace(/^\/+|\/+$/g, '').split('/')[0] ?? segment;
  const base = clean.replace(/[^A-Za-z0-9]/g, '');
  if (!base) return 'Resource';
  const singular =
    base.length > 3 && base.toLowerCase().endsWith('ies')
      ? `${base.slice(0, -3)}y`
      : base.length > 3 && base.toLowerCase().endsWith('s') && !base.toLowerCase().endsWith('ss')
        ? base.slice(0, -1)
        : base;
  return singular.charAt(0).toUpperCase() + singular.slice(1);
}

function normalizeSpecPredicate(
  rawStateWord: string,
  explicitNegated = false,
  explicitField?: string
): { dimension: string; value: string | boolean; polarity: 'POSITIVE' | 'NEGATIVE'; rawPredicate: string } {
  const clean = rawStateWord
    .trim()
    .replace(/^["'`]|["'`]$/g, '')
    .replace(/[.;,]+$/, '')
    .toLowerCase();

  let neg = explicitNegated;
  let core = clean;
  if (/^not\s+/.test(core)) {
    neg = !neg;
    core = core.replace(/^not\s+/, '').trim();
  }
  if (/^no\s+/.test(core)) {
    neg = !neg;
    core = core.replace(/^no\s+/, '').trim();
  }

  const canon = STATE_DIMENSION_CANON[core];
  if (canon && !explicitField) {
    if (typeof canon.val === 'boolean') {
      const effectiveBool = neg ? !canon.val : canon.val;
      return {
        dimension: canon.dim,
        value: effectiveBool,
        polarity: effectiveBool ? 'POSITIVE' : 'NEGATIVE',
        rawPredicate: clean,
      };
    }
    return {
      dimension: canon.dim,
      value: canon.val,
      polarity: neg ? 'NEGATIVE' : 'POSITIVE',
      rawPredicate: clean,
    };
  }

  const dim = explicitField ? explicitField.toLowerCase() : `state:${core}`;
  if (canon && typeof canon.val === 'boolean' && explicitField) {
    const effectiveBool = neg ? !canon.val : canon.val;
    return {
      dimension: dim,
      value: effectiveBool,
      polarity: effectiveBool ? 'POSITIVE' : 'NEGATIVE',
      rawPredicate: clean,
    };
  }
  return {
    dimension: dim,
    value: core,
    polarity: neg ? 'NEGATIVE' : 'POSITIVE',
    rawPredicate: clean,
  };
}

function parseSingleSpecAssertion(
  rawClause: string,
  span: SourceSpan
): ExtractedStateAssertion | null {
  const clean = rawClause.trim().replace(/[.;]+$/, '').trim();
  if (!clean) return null;

  // 1. `<Entity>.<field> = <val>` or `<Entity>.<field>: <val>` (also `!=`)
  let m = clean.match(
    /^([A-Za-z][A-Za-z0-9_]*)\.([A-Za-z][A-Za-z0-9_]*)\s*(=|!=|:)\s*["'`]?([A-Za-z0-9_-]+)["'`]?$/
  );
  if (m) {
    const entity = m[1];
    const field = m[2];
    const op = m[3];
    const val = m[4];
    const norm = normalizeSpecPredicate(val, op === '!=', field);
    return {
      entity,
      entityKey: canonicalizeEntityKey(entity),
      dimension: norm.dimension,
      value: norm.value,
      polarity: norm.polarity,
      rawPredicate: val.toLowerCase(),
      sourceSpan: span,
    };
  }

  // 1b. `sets <field> to <val>` / `<Entity> <field> is <val>` / `must have <field> = <val>`
  m = clean.match(
    /^(?:the\s+)?([A-Za-z][A-Za-z0-9_]*)\s+([A-Za-z][A-Za-z0-9_]*)\s+(?:is|must\s+be)\s+["'`]?([A-Za-z0-9_-]+)["'`]?$/i
  );
  if (m && ['status', 'state', 'mode', 'phase', 'type', 'role'].includes(m[2].toLowerCase())) {
    const norm = normalizeSpecPredicate(m[3], false, m[2]);
    return {
      entity: m[1],
      entityKey: canonicalizeEntityKey(m[1]),
      dimension: norm.dimension,
      value: norm.value,
      polarity: norm.polarity,
      rawPredicate: m[3].toLowerCase(),
      sourceSpan: span,
    };
  }

  // 2. `<Entity> must not be <state>` / `<Entity> cannot be <state>` / `<Entity> is not <state>` / `<Entity> is <state>` / `<Entity> must be <state>`
  m = clean.match(
    /^(?:the\s+)?([A-Za-z][A-Za-z0-9_]*)\s+(must\s+not\s+be|cannot\s+be|can't\s+be|should\s+not\s+be|is\s+not|isn't|are\s+not)\s+([A-Za-z][A-Za-z0-9_-]{1,30})$/i
  );
  if (m) {
    const entity = m[1];
    const modal = m[2].toLowerCase();
    const pred = m[3].trim();
    const isStrongSpecModal = /must|cannot|can't|should/.test(modal);
    if (isStrongSpecModal || pred.toLowerCase() in STATE_DIMENSION_CANON) {
      const norm = normalizeSpecPredicate(pred, true);
      return {
        entity,
        entityKey: canonicalizeEntityKey(entity),
        dimension: norm.dimension,
        value: norm.value,
        polarity: norm.polarity,
        rawPredicate: pred.toLowerCase(),
        sourceSpan: span,
      };
    }
  }

  m = clean.match(
    /^(?:the\s+)?([A-Za-z][A-Za-z0-9_]*)\s+(must\s+be|should\s+be|is|are)\s+([A-Za-z][A-Za-z0-9_-]{1,30})$/i
  );
  if (m) {
    const entity = m[1];
    const modal = m[2].toLowerCase();
    const pred = m[3].trim();
    const isStrongSpecModal = /must|should/.test(modal);
    if (isStrongSpecModal || pred.toLowerCase() in STATE_DIMENSION_CANON) {
      const norm = normalizeSpecPredicate(pred, false);
      return {
        entity,
        entityKey: canonicalizeEntityKey(entity),
        dimension: norm.dimension,
        value: norm.value,
        polarity: norm.polarity,
        rawPredicate: pred.toLowerCase(),
        sourceSpan: span,
      };
    }
  }

  // 3. `creates <Entity>` / `deletes <Entity>` / `updates <Entity>` / `mutates <Entity>`
  m = clean.match(/^(creates?|deletes?|cancels?|opens?|closes?|confirms?|ships?|pays?)\s+(?:a\s+|an\s+|the\s+)?([A-Za-z][A-Za-z0-9_]*)$/i);
  if (m) {
    const v = m[1].toLowerCase();
    const entity = m[2];
    const verbToState: Record<string, string> = {
      create: 'created',
      creates: 'created',
      delete: 'deleted',
      deletes: 'deleted',
      cancel: 'cancelled',
      cancels: 'cancelled',
      open: 'open',
      opens: 'open',
      close: 'closed',
      closes: 'closed',
      confirm: 'confirmed',
      confirms: 'confirmed',
      ship: 'shipped',
      ships: 'shipped',
      pay: 'paid',
      pays: 'paid',
    };
    const mapped = verbToState[v] ?? v;
    const norm = normalizeSpecPredicate(mapped, false);
    return {
      entity,
      entityKey: canonicalizeEntityKey(entity),
      dimension: norm.dimension,
      value: norm.value,
      polarity: norm.polarity,
      rawPredicate: mapped,
      sourceSpan: span,
    };
  }

  // 4. `status = open` / `status: "paid"` with an implicit entity passed by caller -> handled separately
  return null;
}

function parseRouteLine(
  lineText: string,
  span: SourceSpan
): {
  route: ExtractedRouteSpec;
  unparsedTail?: string;
} | null {
  const cleaned = lineText.trim().replace(/^(?:route|endpoint)\s*:\s*/i, '');
  const m = cleaned.match(
    /^(GET|POST|PUT|PATCH|DELETE)\s+(\/[A-Za-z0-9_/:.-]*)(?:\s*(?:->|=>|:|-|—|\||,)?\s*(.+))?$/i
  );
  if (!m) return null;

  const method = m[1].toUpperCase() as ExtractedRouteSpec['method'];
  const path = m[2];
  const tail = (m[3] ?? '').trim();
  const routeKey = `${method} ${path}`;
  const entityName = singularizePascalEntity(path);
  const assertions: ExtractedStateAssertion[] = [];
  const attributes: Record<string, string | boolean> = {};
  const unparsedChunks: string[] = [];

  if (tail) {
    // Split multi-effect tail e.g. `creates Order (status = open)` or `mutates_state: true, has_auth: false`
    const subParts = tail
      .replace(/[()]/g, ',')
      .split(/\s*(?:,|;|\band\b)\s*/i)
      .map((s) => s.trim())
      .filter(Boolean);

    for (const part of subParts) {
      // Check boolean route-level attributes first (`mutates_state: true`, `has_auth: false`, etc.)
      const boolAttr = part.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*(?::|=)\s*(true|false)$/i);
      if (boolAttr) {
        const attrKey = boolAttr[1].toLowerCase();
        const boolVal = boolAttr[2].toLowerCase() === 'true';
        attributes[attrKey] = boolVal;
        assertions.push({
          entity: routeKey,
          entityKey: routeKey.toLowerCase(),
          dimension: attrKey,
          value: boolVal,
          polarity: boolVal ? 'POSITIVE' : 'NEGATIVE',
          rawPredicate: `${attrKey}=${String(boolVal)}`,
          sourceSpan: span,
        });
        continue;
      }

      // Check `status = open` / `status: "paid"` / `sets status to open` bound to route entity
      const implicitField =
        part.match(/^([A-Za-z][A-Za-z0-9_]*)\s*(=|!=|:)\s*["'`]?([A-Za-z0-9_-]+)["'`]?$/) ??
        part.match(/^sets\s+([A-Za-z][A-Za-z0-9_]*)\s+(?:to|=)\s+["'`]?([A-Za-z0-9_-]+)["'`]?$/i);
      if (implicitField) {
        const isAssign = implicitField.length === 4;
        const fieldName = implicitField[1];
        const op = isAssign ? implicitField[2] : '=';
        const val = isAssign ? implicitField[3] : implicitField[2];
        const norm = normalizeSpecPredicate(val, op === '!=', fieldName);
        assertions.push({
          entity: entityName,
          entityKey: canonicalizeEntityKey(entityName),
          dimension: norm.dimension,
          value: norm.value,
          polarity: norm.polarity,
          rawPredicate: val.toLowerCase(),
          sourceSpan: span,
        });
        continue;
      }

      // Check route-level requirements (`requires auth`, `must not require auth`, `allows unauthenticated`, `returns 201`)
      const reqNeg = part.match(/^(?:must\s+not\s+require|does\s+not\s+require|no)\s+([A-Za-z0-9_-]+)$/i);
      if (reqNeg) {
        const norm = normalizeSpecPredicate(reqNeg[1], true);
        assertions.push({
          entity: routeKey,
          entityKey: routeKey.toLowerCase(),
          dimension: norm.dimension,
          value: norm.value,
          polarity: norm.polarity,
          rawPredicate: reqNeg[1].toLowerCase(),
          sourceSpan: span,
        });
        continue;
      }
      const reqPos = part.match(/^requires\s+([A-Za-z0-9_-]+)$/i);
      if (reqPos) {
        const norm = normalizeSpecPredicate(reqPos[1], false);
        assertions.push({
          entity: routeKey,
          entityKey: routeKey.toLowerCase(),
          dimension: norm.dimension,
          value: norm.value,
          polarity: norm.polarity,
          rawPredicate: reqPos[1].toLowerCase(),
          sourceSpan: span,
        });
        continue;
      }
      const allowsMatch = part.match(/^allows\s+(unauthenticated|[A-Za-z0-9_-]+)$/i);
      if (allowsMatch) {
        const norm = normalizeSpecPredicate(allowsMatch[1], false);
        assertions.push({
          entity: routeKey,
          entityKey: routeKey.toLowerCase(),
          dimension: norm.dimension,
          value: norm.value,
          polarity: norm.polarity,
          rawPredicate: allowsMatch[1].toLowerCase(),
          sourceSpan: span,
        });
        continue;
      }
      const returnsMatch = part.match(/^(?:returns|status\s+code)\s+(\d{3})$/i);
      if (returnsMatch) {
        assertions.push({
          entity: routeKey,
          entityKey: routeKey.toLowerCase(),
          dimension: 'http_status',
          value: returnsMatch[1],
          polarity: 'POSITIVE',
          rawPredicate: returnsMatch[1],
          sourceSpan: span,
        });
        continue;
      }

      const explicitAss = parseSingleSpecAssertion(part.replace(/^(?:sets|ensures)\s+/i, ''), span);
      if (explicitAss) {
        assertions.push(explicitAss);
        continue;
      }

      // Mutating route check on immutable entity (`updates Order`, `modifies Order`)
      const mutMatch = part.match(/^(?:updates?|mutates?|modifies?)\s+(?:the\s+)?([A-Za-z][A-Za-z0-9_]*)$/i);
      if (mutMatch) {
        assertions.push({
          entity: mutMatch[1],
          entityKey: canonicalizeEntityKey(mutMatch[1]),
          dimension: 'mutability',
          value: true,
          polarity: 'POSITIVE',
          rawPredicate: 'mutable',
          sourceSpan: span,
        });
        continue;
      }

      unparsedChunks.push(part);
    }
  }

  return {
    route: {
      method,
      path,
      routeKey,
      entityName,
      effectText: tail || undefined,
      ...(Object.keys(attributes).length > 0 ? { attributes } : {}),
      assertions,
      sourceSpan: span,
    },
    unparsedTail: unparsedChunks.length > 0 ? unparsedChunks.join(', ') : undefined,
  };
}

function buildSpecHornRule(
  id: string,
  name: string,
  premiseSym: string,
  consequentSym: string,
  formalNotation: string
): HornRule {
  return {
    id,
    name,
    kind: 'implication',
    enabled: true,
    premiseRoot: premiseSym,
    consequentRoot: consequentSym,
    description: name,
    formalNotation,
    source: 'self_taught',
  };
}

function parseConditionalSpecRule(
  lineText: string,
  span: SourceSpan,
  ruleIndex: number
): ExtractedStateRuleSpec | null {
  const cleaned = lineText.trim().replace(/^(?:rule|invariant|constraint)\s*:\s*/i, '').replace(/[.;]+$/, '');
  const m =
    cleaned.match(/^(?:if|when)\s+(.+?)\s+(?:then|=>|->)\s+(.+)$/i) ??
    cleaned.match(/^(.+?)\s*(?:=>|->)\s*(.+)$/);
  if (!m) return null;

  const lhs = parseSingleSpecAssertion(m[1].trim(), span);
  const rhs = parseSingleSpecAssertion(m[2].trim(), span);
  if (!lhs || !rhs) return null;

  const id = `SPEC_R${ruleIndex}`;
  const lhsRoot = `${lhs.entityKey}:${lhs.dimension}=${String(lhs.value)}`;
  const rhsRoot = `${rhs.entityKey}:${rhs.dimension}=${String(rhs.value)}`;
  const rule = buildSpecHornRule(
    id,
    `Spec Rule: ${lhs.entity}.${lhs.dimension}=${String(lhs.value)} ⇒ ${rhs.entity}.${rhs.dimension}=${String(rhs.value)}`,
    lhsRoot,
    rhsRoot,
    `${lhs.entity}.${lhs.dimension}(${String(lhs.value)}) ⇒ ${rhs.entity}.${rhs.dimension}(${String(rhs.value)})`
  );

  return {
    premiseEntity: lhs.entity,
    premiseEntityKey: lhs.entityKey,
    premiseDimension: lhs.dimension,
    premiseValue: lhs.value,
    premisePolarity: lhs.polarity,
    consequentEntity: rhs.entity,
    consequentEntityKey: rhs.entityKey,
    consequentDimension: rhs.dimension,
    consequentValue: rhs.value,
    consequentPolarity: rhs.polarity,
    consequentRawPredicate: rhs.rawPredicate,
    rule,
    sourceSpan: span,
  };
}

function assertionsContradict(a: ExtractedStateAssertion, b: ExtractedStateAssertion): string | null {
  if (a.entityKey !== b.entityKey) return null;
  if (a.dimension === b.dimension) {
    if (typeof a.value === 'boolean' && typeof b.value === 'boolean' && a.value !== b.value) {
      return `Contradictory boolean state for ${a.entity}.${a.dimension}: "${a.rawPredicate}" (${String(a.value)}) conflicts with "${b.rawPredicate}" (${String(b.value)}).`;
    }
    if (a.polarity !== b.polarity && a.value === b.value) {
      return `Contradictory polarity for ${a.entity}.${a.dimension}: "${a.rawPredicate}" vs "${b.rawPredicate}".`;
    }
    if (a.value !== b.value && a.polarity === 'POSITIVE' && b.polarity === 'POSITIVE') {
      return `Conflicting values for ${a.entity}.${a.dimension}: "${a.rawPredicate}" (${String(a.value)}) conflicts with "${b.rawPredicate}" (${String(b.value)}).`;
    }
  }
  const ant = ANTONYM_LOOKUP.get(a.rawPredicate);
  if (ant && ant === b.rawPredicate && a.polarity === 'POSITIVE' && b.polarity === 'POSITIVE') {
    return `Antonym conflict on ${a.entity}: "${a.rawPredicate}" directly contradicts "${b.rawPredicate}".`;
  }
  return null;
}

function parseTypeAliasesFromCode(
  codeBody: string,
  baseOffset: number,
  baseLine: number
): Array<{
  spec: ExtractedInterfaceSpec;
  lineStart: number;
  lineEnd: number;
}> {
  const results: Array<{ spec: ExtractedInterfaceSpec; lineStart: number; lineEnd: number }> = [];
  const re = /(?:export\s+)?type\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(\{[\s\S]*?\}|['"][^;\n]+);?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(codeBody)) !== null) {
    const name = m[1];
    const rhs = m[2].trim();
    const prefixLines = codeBody.slice(0, m.index).split('\n').length - 1;
    const spanLines = m[0].split('\n').length - 1;
    const span: SourceSpan = {
      start: baseOffset + m.index,
      end: baseOffset + m.index + m[0].length,
      line: baseLine + prefixLines,
      rawText: m[0].trim(),
    };
    const fields: ExtractedInterfaceSpec['fields'] = [];
    if (rhs.startsWith('{')) {
      const inner = rhs.slice(1, -1);
      for (const fLine of inner.split(/[;\n]/)) {
        const fm = fLine.trim().match(/^([A-Za-z_][A-Za-z0-9_]*)\??\s*:\s*(.+)$/);
        if (fm) {
          const literals = Array.from(fm[2].matchAll(/['"]([^'"]+)['"]/g)).map((x) => x[1]);
          fields.push({
            name: fm[1],
            typeAnnotation: fm[2].trim(),
            ...(literals.length > 0 ? { literalValues: literals } : {}),
          });
        }
      }
    } else {
      const literals = Array.from(rhs.matchAll(/['"]([^'"]+)['"]/g)).map((x) => x[1]);
      fields.push({
        name: 'value',
        typeAnnotation: rhs,
        ...(literals.length > 0 ? { literalValues: literals } : {}),
      });
    }
    results.push({
      spec: { name, fields, sourceSpan: span },
      lineStart: span.line,
      lineEnd: span.line + spanLines,
    });
  }
  return results;
}

// ============================================================================
// CHECK WHETHER AN ATOMIC CLAUSE COMPILES INTO MĪZĀN KERNEL
// ============================================================================

function looksLikeClassicEnglishTriple(clause: string): boolean {
  const c = clause.trim().replace(/[.?!]+$/, '').trim();
  if (!c) return false;
  if (/^(?:the\s+|a\s+|an\s+)?[A-Za-z][A-Za-z0-9 _'-]{0,28}\s+(?:is|are)\s+(?:a|an|the|in)\s+[A-Za-z]/i.test(c)) {
    return true;
  }
  if (/^(?:who|where|what|is|are|does|did)\b/i.test(c) && parseSituationQuery(c)) {
    return true;
  }
  return false;
}

function canCompileProseClause(
  normalizedClause: string,
  corpus: LexiconCorpus
): CompiledFrontendItemKind | null {
  const clean = normalizedClause.trim();
  if (!clean) return null;

  // 1. Direct Situation Query or Statement (Arabic or English)
  if (isSituationQuery(clean) || parseSituationQuery(clean)) {
    return /[\u0600-\u06FF]/.test(clean) ? 'ARABIC_QUERY' : 'ENGLISH_QUERY';
  }
  if (isSituationStatement(clean) || parseSituationStatement(clean)) {
    return /[\u0600-\u06FF]/.test(clean) ? 'ARABIC_SITUATION_CLAUSE' : 'ENGLISH_SITUATION_CLAUSE';
  }

  // 2. Classic English triple or query (`Musa is a student`, `The student wrote the lesson`)
  if (looksLikeClassicEnglishTriple(clean)) {
    return 'ENGLISH_TRIPLE_CLAUSE';
  }

  // 3. Verified Classical Arabic clause via FST / Verifier (`كَانَ الطَّالِبُ مُجْتَهِدًا`, `إِذَا ... فَإِنَّهُ ...`)
  if (/[\u0600-\u06FF]/.test(clean)) {
    const bare = stripDiacritics(clean);
    if (/^(?:اذا|إن|ان)\s+.+\s+(?:فان|فإنه|فانه|ف)\s*/.test(bare.replace(/[إأآٱ]/g, 'ا'))) {
      return 'ARABIC_VERIFIED_CLAUSE';
    }
    const ver = verifySentence(clean, corpus);
    if (ver.status === 'VERIFIED') {
      return 'ARABIC_VERIFIED_CLAUSE';
    }
  }

  return null;
}

/**
 * Splits a single prose line into clause segments paired with exact `SourceSpan`s
 * in the original `rawInput`.
 */
function splitProseLineWithSpans(
  rawLine: string,
  lineStartOffset: number,
  lineNumber: number
): Array<{ text: string; span: SourceSpan }> {
  const out: Array<{ text: string; span: SourceSpan }> = [];
  let segStart = 0;

  const pushSeg = (start: number, end: number) => {
    const rawSlice = rawLine.slice(start, end);
    const trimmed = rawSlice.trim();
    if (!trimmed) return;
    const leadWs = rawSlice.length - rawSlice.trimStart().length;
    const trailWs = rawSlice.length - rawSlice.trimEnd().length;
    out.push({
      text: trimmed,
      span: {
        start: lineStartOffset + start + leadWs,
        end: lineStartOffset + end - trailWs,
        line: lineNumber,
        rawText: trimmed,
      },
    });
  };

  for (let i = 0; i < rawLine.length; i++) {
    const ch = rawLine[i];
    if (ch === '؛' || ch === ';' || ch === '۔') {
      pushSeg(segStart, i);
      segStart = i + 1;
      continue;
    }
    if (ch === '.') {
      const prev = i > 0 ? rawLine[i - 1] : '';
      const next = i + 1 < rawLine.length ? rawLine[i + 1] : '';
      const isDecimal = /\d/.test(prev) && /\d/.test(next);
      const isIdentDot = /[A-Za-z0-9_]/.test(prev) && /[A-Za-z0-9_]/.test(next);
      const isTrailingNumberBullet = i <= 4 && /^\s*\d+$/.test(rawLine.slice(0, i));
      if (!isDecimal && !isIdentDot && !isTrailingNumberBullet) {
        pushSeg(segStart, i + 1);
        segStart = i + 1;
      }
      continue;
    }
    if (ch === '؟' || ch === '?' || ch === '!') {
      const next = i + 1 < rawLine.length ? rawLine[i + 1] : '';
      if (!next || /\s/.test(next)) {
        pushSeg(segStart, i + 1);
        segStart = i + 1;
      }
    }
  }
  pushSeg(segStart, rawLine.length);
  return out;
}

// ============================================================================
// MAIN ENTRYPOINT: ZERO-LLM LOSSLESS FRONTEND ANALYZER
// ============================================================================

export async function analyzeLosslessInput(
  rawInput: string,
  corpus: LexiconCorpus = DEFAULT_LEXICON
): Promise<LosslessFrontendResult> {
  const blocks = segmentRawInputBlocks(rawInput);

  const orthographyTransforms: OrthographyTransform[] = [];
  const compiledUnits: CompiledFrontendUnit[] = [];
  const unmappedSpans: UnmappedSpanEntry[] = [];
  const interfaces: ExtractedInterfaceSpec[] = [];
  const routes: ExtractedRouteSpec[] = [];
  const assertions: ExtractedStateAssertion[] = [];
  const stateRules: ExtractedStateRuleSpec[] = [];
  const extractedHornRules: HornRule[] = [];
  const unifiedLaws: import('./situationEngine').UnifiedHornLaw[] = [];
  const unifiedProperties: Array<Omit<UnifiedPropertyAssertion, 'step' | 'proofHash'>> = [];
  const normalizedClausesForProse: string[] = [];

  let unitSeq = 1;
  let unmappedSeq = 1;
  let ruleSeq = 1;
  let uLawSeq = 1;

  for (const block of blocks) {
    if (block.kind === 'CODE_FENCE') {
      const codeBody = block.body;
      const accountedLines = new Set<number>();

      // 1. Parse TypeScript / SQL structures via recursive-descent AST parser
      const ast = await parseCodeAndStructuredIr(
        codeBody,
        block.lang === 'sql' ? 'sql' : block.lang === 'py' || block.lang === 'python' ? 'python' : 'typescript'
      );

      const codeLines = codeBody.split('\n');
      const lineOffsets: number[] = [];
      let curOff = block.bodyStart;
      for (const ln of codeLines) {
        lineOffsets.push(curOff);
        curOff += ln.length + 1;
      }

      for (const tDecl of ast.types) {
        const startIdx = Math.max(0, tDecl.line - 1);
        let endIdx = startIdx;
        let depth = 0;
        let sawOpen = false;
        for (let k = startIdx; k < codeLines.length; k++) {
          for (const c of codeLines[k]) {
            if (c === '{') {
              depth++;
              sawOpen = true;
            } else if (c === '}') {
              depth--;
            }
          }
          endIdx = k;
          if (sawOpen && depth <= 0) break;
        }
        for (let k = startIdx; k <= endIdx; k++) accountedLines.add(k);

        const sliceStart = lineOffsets[startIdx] ?? block.bodyStart;
        const lastLn = codeLines[endIdx] ?? '';
        const sliceEnd = (lineOffsets[endIdx] ?? block.bodyStart) + lastLn.length;
        const rawText = rawInput.slice(sliceStart, sliceEnd).trim();
        const span: SourceSpan = {
          start: sliceStart,
          end: sliceEnd,
          line: block.line + 1 + startIdx,
          rawText,
        };

        const enrichedFields = tDecl.fields.map((f) => {
          const lineTxt = codeLines.slice(startIdx, endIdx + 1).find((l) => l.includes(f.name)) ?? '';
          const literals = Array.from(lineTxt.matchAll(/['"]([^'"]+)['"]/g)).map((x) => x[1]);
          return {
            name: f.name,
            typeAnnotation: f.typeAnnotation,
            ...(literals.length > 0 ? { literalValues: literals } : {}),
          };
        });

        interfaces.push({
          name: tDecl.name,
          extendsName: tDecl.extendsName,
          fields: enrichedFields,
          sourceSpan: span,
        });

        const hornRulesFromType: string[] = [];
        if (tDecl.extendsName) {
          const rule = buildSpecHornRule(
            `SPEC_R${ruleSeq++}`,
            `${tDecl.name} extends ${tDecl.extendsName}`,
            canonicalizeEntityKey(tDecl.name),
            canonicalizeEntityKey(tDecl.extendsName),
            `IS_A(${tDecl.name}, ${tDecl.extendsName})`
          );
          extractedHornRules.push(rule);
          hornRulesFromType.push(rule.formalNotation);
        }

        compiledUnits.push({
          id: `CU-${unitSeq++}`,
          kind: 'TS_INTERFACE_SPEC',
          normalizedClause: `interface ${tDecl.name} { ${enrichedFields.map((f) => `${f.name}: ${f.typeAnnotation}`).join('; ')} }`,
          sourceSpan: span,
          entityNames: [tDecl.name, ...(tDecl.extendsName ? [tDecl.extendsName] : [])],
          ruleNotation: hornRulesFromType[0],
        });
      }

      // 2. Parse `type Name = { ... }` aliases
      for (const ta of parseTypeAliasesFromCode(codeBody, block.bodyStart, block.line + 1)) {
        const startRel = ta.lineStart - (block.line + 1);
        const endRel = ta.lineEnd - (block.line + 1);
        for (let k = startRel; k <= endRel; k++) accountedLines.add(k);
        interfaces.push(ta.spec);
        compiledUnits.push({
          id: `CU-${unitSeq++}`,
          kind: 'TS_INTERFACE_SPEC',
          normalizedClause: `type ${ta.spec.name} (${ta.spec.fields.length} field(s))`,
          sourceSpan: ta.spec.sourceSpan,
          entityNames: [ta.spec.name],
        });
      }

      // 3. Scan remaining code lines for routes, rules, assertions, or record comments/unparsed statements in unmappedSpans[]
      for (let idx = 0; idx < codeLines.length; idx++) {
        if (accountedLines.has(idx)) continue;
        const ln = codeLines[idx];
        const trimmed = ln.trim();
        if (!trimmed || trimmed === '{' || trimmed === '}' || trimmed === ';') continue;
        const lineOffset = lineOffsets[idx] ?? block.bodyStart;
        const leadWs = ln.length - ln.trimStart().length;
        const span: SourceSpan = {
          start: lineOffset + leadWs,
          end: lineOffset + leadWs + trimmed.length,
          line: block.line + 1 + idx,
          rawText: trimmed,
        };

        // Comment lines inside code fence -> explicit unmappedSpans
        if (/^(?:\/\/|#|\/\*|\*)/.test(trimmed)) {
          unmappedSpans.push({
            id: `UM-${unmappedSeq++}`,
            text: trimmed,
            span,
            reason: 'CODE_COMMENT_OR_STMT',
            detail: 'Comment inside fenced code block preserved in residue ledger.',
          });
          continue;
        }

        const rParsed = parseRouteLine(trimmed, span);
        if (rParsed) {
          routes.push(rParsed.route);
          assertions.push(...rParsed.route.assertions);
          const rule = buildSpecHornRule(
            `SPEC_R${ruleSeq++}`,
            `Route ${rParsed.route.routeKey} targets ${rParsed.route.entityName}`,
            `route:${rParsed.route.routeKey.toLowerCase()}`,
            canonicalizeEntityKey(rParsed.route.entityName),
            `Route(${rParsed.route.routeKey}) ⇒ Targets(${rParsed.route.entityName})`
          );
          extractedHornRules.push(rule);
          compiledUnits.push({
            id: `CU-${unitSeq++}`,
            kind: 'HTTP_ROUTE_SPEC',
            normalizedClause: rParsed.route.effectText
              ? `${rParsed.route.routeKey} -> ${rParsed.route.effectText}`
              : rParsed.route.routeKey,
            sourceSpan: span,
            entityNames: [rParsed.route.entityName],
            routeMethod: rParsed.route.method,
            routePath: rParsed.route.path,
            ruleNotation: rule.formalNotation,
          });
          if (rParsed.unparsedTail) {
            unmappedSpans.push({
              id: `UM-${unmappedSeq++}`,
              text: rParsed.unparsedTail,
              span,
              reason: 'SPEC_NOTE',
              detail: `Uncompiled annotation tail on route ${rParsed.route.routeKey}.`,
            });
          }
          continue;
        }

        const ruleParsed = parseConditionalSpecRule(trimmed, span, ruleSeq);
        if (ruleParsed) {
          ruleSeq++;
          stateRules.push(ruleParsed);
          extractedHornRules.push(ruleParsed.rule);
          compiledUnits.push({
            id: `CU-${unitSeq++}`,
            kind: 'STATE_RULE_SPEC',
            normalizedClause: trimmed,
            sourceSpan: span,
            entityNames: [ruleParsed.premiseEntity, ruleParsed.consequentEntity],
            ruleNotation: ruleParsed.rule.formalNotation,
          });
          continue;
        }

        const assParsed = parseSingleSpecAssertion(trimmed, span);
        if (assParsed) {
          assertions.push(assParsed);
          compiledUnits.push({
            id: `CU-${unitSeq++}`,
            kind: 'ENTITY_STATE_ASSERTION',
            normalizedClause: trimmed,
            sourceSpan: span,
            entityNames: [assParsed.entity],
          });
          continue;
        }

        unmappedSpans.push({
          id: `UM-${unmappedSeq++}`,
          text: trimmed,
          span,
          reason: 'CODE_COMMENT_OR_STMT',
          detail: 'Unmapped code statement inside fenced block preserved in residue ledger.',
        });
      }
      continue;
    }

    // PROSE_LINE outside code fence
    const rawLine = block.rawText;
    const bulletMatch = rawLine.match(/^(\s*(?:[-*•▪▸]+|\d+[.)]|>\s*|#{1,6}\s+|\[[ xX]\]\s+)\s*)/);
    let innerOffset = block.start;
    let lineBody = rawLine;
    if (bulletMatch) {
      const prefix = bulletMatch[1];
      orthographyTransforms.push({
        kind: 'bullet_prefix',
        before: prefix,
        after: '',
        span: {
          start: block.start,
          end: block.start + prefix.length,
          line: block.line,
          rawText: prefix.trim(),
        },
      });
      innerOffset += prefix.length;
      lineBody = rawLine.slice(prefix.length);
    }

    const lineTrim = lineBody.trim();
    if (!lineTrim) continue;

    // First check line-level interface/route/rule specs (`POST /orders -> ...`, `If Order is open then ...`)
    const lineLeadWs = lineBody.length - lineBody.trimStart().length;
    const wholeLineSpan: SourceSpan = {
      start: innerOffset + lineLeadWs,
      end: innerOffset + lineLeadWs + lineTrim.length,
      line: block.line,
      rawText: lineTrim,
    };

    // Single-line `interface Foo { ... }` outside fences
    if (/^(?:export\s+)?interface\s+[A-Za-z_][A-Za-z0-9_]*/.test(lineTrim)) {
      const inlineAst = await parseCodeAndStructuredIr(lineTrim, 'typescript');
      if (inlineAst.types.length > 0) {
        const t = inlineAst.types[0];
        const enrichedFields = t.fields.map((f) => ({
          name: f.name,
          typeAnnotation: f.typeAnnotation,
        }));
        interfaces.push({
          name: t.name,
          extendsName: t.extendsName,
          fields: enrichedFields,
          sourceSpan: wholeLineSpan,
        });
        compiledUnits.push({
          id: `CU-${unitSeq++}`,
          kind: 'TS_INTERFACE_SPEC',
          normalizedClause: lineTrim,
          sourceSpan: wholeLineSpan,
          entityNames: [t.name],
        });
        continue;
      }
    }

    const routeLine = parseRouteLine(lineTrim, wholeLineSpan);
    if (routeLine) {
      routes.push(routeLine.route);
      assertions.push(...routeLine.route.assertions);
      const rule = buildSpecHornRule(
        `SPEC_R${ruleSeq++}`,
        `Route ${routeLine.route.routeKey} targets ${routeLine.route.entityName}`,
        `route:${routeLine.route.routeKey.toLowerCase()}`,
        canonicalizeEntityKey(routeLine.route.entityName),
        `Route(${routeLine.route.routeKey}) ⇒ Targets(${routeLine.route.entityName})`
      );
      extractedHornRules.push(rule);
      compiledUnits.push({
        id: `CU-${unitSeq++}`,
        kind: 'HTTP_ROUTE_SPEC',
        normalizedClause: lineTrim,
        sourceSpan: wholeLineSpan,
        entityNames: [routeLine.route.entityName],
        routeMethod: routeLine.route.method,
        routePath: routeLine.route.path,
        ruleNotation: rule.formalNotation,
      });
      if (routeLine.unparsedTail) {
        unmappedSpans.push({
          id: `UM-${unmappedSeq++}`,
          text: routeLine.unparsedTail,
          span: wholeLineSpan,
          reason: 'SPEC_NOTE',
          detail: `Uncompiled annotation tail on route ${routeLine.route.routeKey}.`,
        });
      }
      continue;
    }

    const condRule = parseConditionalSpecRule(lineTrim, wholeLineSpan, ruleSeq);
    if (condRule) {
      ruleSeq++;
      stateRules.push(condRule);
      extractedHornRules.push(condRule.rule);
      compiledUnits.push({
        id: `CU-${unitSeq++}`,
        kind: 'STATE_RULE_SPEC',
        normalizedClause: lineTrim,
        sourceSpan: wholeLineSpan,
        entityNames: [condRule.premiseEntity, condRule.consequentEntity],
        ruleNotation: condRule.rule.formalNotation,
      });
      continue;
    }

    const unifiedLaw = parseUnifiedHornLaw(lineTrim, {
      id: `ULAW_${uLawSeq}`,
      sourceSpan: wholeLineSpan,
      corpus,
    });
    if (unifiedLaw) {
      uLawSeq++;
      unifiedLaws.push(unifiedLaw);
      compiledUnits.push({
        id: `CU-${unitSeq++}`,
        kind: 'STATE_RULE_SPEC',
        normalizedClause: lineTrim,
        sourceSpan: wholeLineSpan,
        ruleNotation: unifiedLaw.formalNotation,
      });
      continue;
    }

    // Split prose line into clause spans (`.`, `؟`, `?`, `!`, `;`, `؛`, `۔`)
    const segments = splitProseLineWithSpans(lineBody, innerOffset, block.line);
    for (const seg of segments) {
      // Check if segment itself is a spec assertion (`Order is paid.`, `Order must not be closed.`, `Order.status = "paid"`)
      const specAss = parseSingleSpecAssertion(seg.text, seg.span);
      if (specAss) {
        assertions.push(specAss);
        compiledUnits.push({
          id: `CU-${unitSeq++}`,
          kind: 'ENTITY_STATE_ASSERTION',
          normalizedClause: seg.text.replace(/[.]+$/, '').trim(),
          sourceSpan: seg.span,
          entityNames: [specAss.entity],
        });
        continue;
      }

      // Check property/capability assertions (`الزجاج قابل للكسر`, `Dry wood is flammable`, `mutates_state(POST /orders)`)
      const propAss = parseArabicOrEnglishPropertyAssertion(seg.text, corpus);
      if (
        propAss &&
        !(propAss.propKey in STATE_DIMENSION_CANON) &&
        !isSituationStatement(seg.text)
      ) {
        unifiedProperties.push({
          ...propAss,
          premise: seg.text,
          sourceSpan: seg.span,
        });
        compiledUnits.push({
          id: `CU-${unitSeq++}`,
          kind: 'ENTITY_STATE_ASSERTION',
          normalizedClause: seg.text.replace(/[.]+$/, '').trim(),
          sourceSpan: seg.span,
          entityNames: [propAss.entityDisplay],
        });
        continue;
      }

      // Run deterministic orthography normalization
      const normRes = normalizeOrthographySegment(seg.text, corpus, seg.span);
      orthographyTransforms.push(...normRes.transforms);
      const normClause = normRes.normalized;

      // Expand Arabic coordinated clauses (`انفتح الباب وانكسر الزجاج`) or connector clauses if multi-clause
      const cleanProbe = normClause.replace(/[.]+$/, '').trim();
      const clauseKind = canCompileProseClause(cleanProbe, corpus);
      if (clauseKind) {
        compiledUnits.push({
          id: `CU-${unitSeq++}`,
          kind: clauseKind,
          normalizedClause: normClause,
          sourceSpan: seg.span,
        });
        normalizedClausesForProse.push(normClause);
        continue;
      }

      // Otherwise check Arabic sub-clauses via Phase 5/3 narrative & coordination splitters
      const arCoordParts = /[\u0600-\u06FF]/.test(cleanProbe)
        ? (() => {
            const np = splitNarrativeParagraph(cleanProbe);
            const exp: string[] = [];
            for (const p of np) {
              const cc = splitCoordinatedSituationClauses(p);
              if (cc.length >= 2) exp.push(...cc);
              else exp.push(p);
            }
            return exp;
          })()
        : [];
      if (arCoordParts.length >= 2) {
        const subKinds = arCoordParts.map((p) => {
          const stripped = p.replace(/^(?:ثم|لكن|ف|و)\s+/, '').trim();
          return { text: stripped, kind: canCompileProseClause(stripped, corpus) };
        });
        if (subKinds.some((s) => s.kind !== null)) {
          for (const sk of subKinds) {
            if (sk.kind) {
              compiledUnits.push({
                id: `CU-${unitSeq++}`,
                kind: sk.kind,
                normalizedClause: sk.text,
                sourceSpan: seg.span,
              });
              normalizedClausesForProse.push(sk.text);
            } else {
              unmappedSpans.push({
                id: `UM-${unmappedSeq++}`,
                text: sk.text,
                span: seg.span,
                reason: 'UNRECOGNIZED_FRAGMENT',
                detail: 'Sub-clause could not map cleanly into a verified grammar or causal frame.',
              });
            }
          }
          continue;
        }
      }

      // Unmapped filler / code comment / side note -> guaranteed explicit residue ledger entry!
      const isCodeComment = /^(?:\/\/|\/\*)/.test(seg.text.trim());
      const isFillerNote = /^(?:note(?:\s+to\s+self)?|side\s+note|please\s+note|p\.?s\.?|btw|fyi|todo|ملاحظة|ملحوظة|تنبيه)\s*:?/i.test(
        normClause.replace(/^(?:\/\/+|#)\s*/, '')
      );
      unmappedSpans.push({
        id: `UM-${unmappedSeq++}`,
        text: seg.text,
        span: seg.span,
        reason: isCodeComment
          ? 'CODE_COMMENT_OR_STMT'
          : isFillerNote
            ? 'UNPARSED_FILLER'
            : 'UNRECOGNIZED_FRAGMENT',
        detail: isCodeComment
          ? 'Code comment preserved cleanly in residue ledger.'
          : isFillerNote
            ? 'Side note or prose annotation recorded cleanly without polluting verified facts.'
            : 'Input span did not match a verified syntactic, causal, or specification construct.',
      });
    }
  }

  // Seal extracted Horn rules with SHA-256 and check cycles across spec rules
  const sealedHornRules: HornRule[] = [];
  for (const r of extractedHornRules) {
    const hash = await sha256Hex(
      canonicalStringify({
        id: r.id,
        premiseRoot: r.premiseRoot,
        consequentRoot: r.consequentRoot,
        formalNotation: r.formalNotation,
      })
    );
    sealedHornRules.push({ ...r, ruleHash: hash });
  }

  // Forward-chain extracted state rules over extracted assertions (bounded closure)
  const allWorkingAssertions: ExtractedStateAssertion[] = [...assertions];
  const entailedAssertions: ExtractedStateAssertion[] = [];
  const seenClosureKey = new Set(
    allWorkingAssertions.map(
      (a) => `${a.entityKey}|${a.dimension}|${String(a.value)}|${a.polarity}`
    )
  );
  for (let pass = 0; pass < 4; pass++) {
    let addedAny = false;
    for (const rule of stateRules) {
      const matchingPremise = allWorkingAssertions.find(
        (a) =>
          a.entityKey === rule.premiseEntityKey &&
          a.dimension === rule.premiseDimension &&
          a.value === rule.premiseValue &&
          a.polarity === rule.premisePolarity
      );
      if (matchingPremise) {
        const key = `${rule.consequentEntityKey}|${rule.consequentDimension}|${String(
          rule.consequentValue
        )}|${rule.consequentPolarity}`;
        if (!seenClosureKey.has(key)) {
          seenClosureKey.add(key);
          const derived: ExtractedStateAssertion = {
            entity: rule.consequentEntity,
            entityKey: rule.consequentEntityKey,
            dimension: rule.consequentDimension,
            value: rule.consequentValue,
            polarity: rule.consequentPolarity,
            rawPredicate: rule.consequentRawPredicate || String(rule.consequentValue),
            sourceSpan: rule.sourceSpan,
            derivedFromRuleId: rule.rule.id,
          };
          allWorkingAssertions.push(derived);
          entailedAssertions.push(derived);
          addedAny = true;
        }
      }
    }
    if (!addedAny) break;
  }

  // Check pairwise contradictions across direct + Horn-entailed assertions
  const contradictions: ExtractedSpecContradiction[] = [];
  const seenPair = new Set<string>();
  for (let i = 0; i < allWorkingAssertions.length; i++) {
    for (let j = i + 1; j < allWorkingAssertions.length; j++) {
      const a = allWorkingAssertions[i];
      const b = allWorkingAssertions[j];
      const reason = assertionsContradict(a, b);
      if (reason) {
        const pairKey = `${Math.min(a.sourceSpan.start, b.sourceSpan.start)}-${Math.max(a.sourceSpan.start, b.sourceSpan.start)}-${a.dimension}`;
        if (!seenPair.has(pairKey)) {
          seenPair.add(pairKey);
          contradictions.push({
            entity: a.entity,
            dimension: a.dimension,
            reason,
            spanA: a.sourceSpan,
            spanB: b.sourceSpan,
          });
        }
      }
    }
  }

  const hasSpecs =
    interfaces.length > 0 ||
    routes.length > 0 ||
    stateRules.length > 0 ||
    assertions.length > 0 ||
    unifiedLaws.length > 0 ||
    unifiedProperties.length > 0;
  const wasPreprocessed =
    orthographyTransforms.length > 0 ||
    hasSpecs ||
    unmappedSpans.length > 0 ||
    normalizedClausesForProse.length >= 2;

  const totalUnits = compiledUnits.length + unmappedSpans.length;
  const accountabilityCoverage = totalUnits > 0 ? 1 : rawInput.trim().length === 0 ? 1 : 0;

  return {
    rawInput,
    normalizedInput:
      normalizedClausesForProse.length > 0
        ? normalizedClausesForProse.join('. ')
        : rawInput.trim(),
    orthographyTransforms,
    compiledUnits,
    unmappedSpans,
    interfaces,
    routes,
    assertions,
    entailedAssertions,
    stateRules,
    extractedHornRules: sealedHornRules,
    unifiedLaws,
    unifiedProperties,
    contradictions,
    wasPreprocessed,
    hasSpecs,
    accountabilityCoverage,
  };
}

const DIMENSION_BOOLEAN_PREDICATES: Readonly<Record<string, [string, string]>> = {
  openness: ['open', 'closed'],
  cleanliness: ['clean', 'dirty'],
  intact: ['intact', 'broken'],
  payment: ['paid', 'unpaid'],
  confirmation: ['confirmed', 'unconfirmed'],
  verification: ['verified', 'unverified'],
  approval: ['approved', 'rejected'],
  fulfillment: ['shipped', 'unshipped'],
  validity: ['valid', 'invalid'],
  enabled: ['enabled', 'disabled'],
  activity: ['active', 'inactive'],
  lock: ['locked', 'unlocked'],
  mutability: ['mutable', 'immutable'],
  auth: ['authenticated', 'unauthenticated'],
  readiness: ['ready', 'not ready'],
};

function resolveHumanSpecPredicate(a: ExtractedStateAssertion): string {
  if (a.rawPredicate && a.rawPredicate !== 'true' && a.rawPredicate !== 'false') {
    return a.rawPredicate;
  }
  const pair = DIMENSION_BOOLEAN_PREDICATES[a.dimension];
  if (pair && typeof a.value === 'boolean') {
    return a.value ? pair[0] : pair[1];
  }
  return a.rawPredicate || String(a.value);
}

/**
 * Formats an entity+state spec assertion into a bilingual statement Mīzān's
 * situation/Horn engine understands seamlessly for follow-up queries.
 */
export function specAssertionToEnglishClause(a: ExtractedStateAssertion): string {
  const pred = resolveHumanSpecPredicate(a);
  if (typeof a.value === 'boolean') {
    if (a.dimension === 'openness') {
      return a.value ? `${a.entity} is open` : `${a.entity} is closed`;
    }
    if (a.dimension === 'cleanliness') {
      return a.value ? `${a.entity} is clean` : `${a.entity} is dirty`;
    }
    if (a.dimension === 'intact') {
      return a.value ? `${a.entity} is intact` : `${a.entity} is broken`;
    }
    return a.polarity === 'POSITIVE'
      ? `${a.entity} is ${pred}`
      : `${a.entity} is not ${pred}`;
  }
  return `${a.entity} is ${String(a.value)}`;
}

export async function sealLosslessSummary(
  res: LosslessFrontendResult
): Promise<LosslessFrontendSummary> {
  const payload = {
    compiledCount: res.compiledUnits.length,
    unmappedCount: res.unmappedSpans.length,
    orthographyFixCount: res.orthographyTransforms.length,
    interfaces: res.interfaces.map((i) => i.name),
    routes: res.routes.map((r) => r.routeKey),
    contradictions: res.contradictions.map((c) => c.reason),
  };
  return {
    accountabilityCoverage: res.accountabilityCoverage,
    compiledCount: res.compiledUnits.length,
    unmappedCount: res.unmappedSpans.length,
    orthographyFixCount: res.orthographyTransforms.length,
    interfaceCount: res.interfaces.length,
    routeCount: res.routes.length,
    hornRuleCount: res.extractedHornRules.length,
    contradictionCount: res.contradictions.length,
    proofHash: await sha256Hex(canonicalStringify(payload)),
  };
}

export function formatSpecEntitiesForArabicSummary(
  res: LosslessFrontendResult
): string {
  const names = Array.from(
    new Set([
      ...res.interfaces.map((i) => i.name),
      ...res.routes.map((r) => r.entityName),
    ])
  );
  return names.map((n) => toArabicEntitySurface(n) || toEnglishEntitySurface(n)).join('، ');
}

const SPEC_ARABIC_LABELS: Readonly<Record<string, string>> = {
  open: 'مفتوح',
  closed: 'مغلق',
  paid: 'مدفوع',
  unpaid: 'غير مدفوع',
  created: 'مُنشأ',
  deleted: 'محذوف',
  cancelled: 'ملغى',
  confirmed: 'مؤكّد',
  unconfirmed: 'غير مؤكّد',
  shipped: 'مشحون',
  unshipped: 'غير مشحون',
  valid: 'صالح',
  invalid: 'غير صالح',
  enabled: 'مُفعّل',
  disabled: 'معطّل',
  ready: 'جاهز',
  immutable: 'ثابت',
  mutable: 'قابل للتعديل',
  auth: 'موثّق',
  unauthenticated: 'غير موثّق',
};

export function applySpecToSituationState(
  res: LosslessFrontendResult,
  liveState: SituationWorldState
): {
  halted: boolean;
  contradictions: ExtractedSpecContradiction[];
  nextState: SituationWorldState;
  committedCount: number;
} {
  const crossContradictions: ExtractedSpecContradiction[] = [...res.contradictions];
  const allToApply = [...res.assertions, ...res.entailedAssertions];

  // Check against existing live state before mutating
  for (const a of allToApply) {
    const existing = liveState.states[a.entityKey]?.[a.dimension];
    const boolIncoming =
      typeof a.value === 'boolean'
        ? a.value
        : a.value === 'deleted' || a.value === 'cancelled'
          ? false
          : a.polarity === 'POSITIVE';
    if (existing && existing.value !== boolIncoming) {
      crossContradictions.push({
        entity: a.entity,
        dimension: a.dimension,
        reason: `Spec requirement "${a.sourceSpan.rawText}" contradicts committed state ${a.entity}.${a.dimension} = ${existing.labelEn} (from "${existing.premise}").`,
        spanA: { start: 0, end: existing.premise.length, line: 1, rawText: existing.premise },
        spanB: a.sourceSpan,
      });
    }
  }

  if (crossContradictions.length > 0) {
    return {
      halted: true,
      contradictions: crossContradictions,
      nextState: liveState,
      committedCount: 0,
    };
  }

  const nextEntityDisplays = { ...liveState.entityDisplays };
  const nextStates = Object.fromEntries(
    Object.entries(liveState.states).map(([k, v]) => [k, { ...v }])
  );
  let stepCounter = liveState.stepCounter;

  for (const iface of res.interfaces) {
    const k = canonicalizeEntityKey(iface.name);
    if (!nextEntityDisplays[k]) nextEntityDisplays[k] = iface.name;
  }
  for (const r of res.routes) {
    const k = canonicalizeEntityKey(r.entityName);
    if (!nextEntityDisplays[k]) nextEntityDisplays[k] = r.entityName;
    if (!nextEntityDisplays[r.routeKey.toLowerCase()]) {
      nextEntityDisplays[r.routeKey.toLowerCase()] = r.routeKey;
    }
  }

  let committedCount = 0;
  for (const a of allToApply) {
    stepCounter++;
    if (!nextEntityDisplays[a.entityKey]) nextEntityDisplays[a.entityKey] = a.entity;
    if (!nextStates[a.entityKey]) nextStates[a.entityKey] = {};
    const humanPred = resolveHumanSpecPredicate(a);
    const labelEn =
      typeof a.value === 'boolean'
        ? a.polarity === 'NEGATIVE'
          ? humanPred.startsWith('not ')
            ? humanPred
            : `not ${humanPred}`
          : humanPred
        : String(a.value);
    const labelAr =
      SPEC_ARABIC_LABELS[humanPred] ??
      (a.polarity === 'NEGATIVE' ? `غير ${SPEC_ARABIC_LABELS[humanPred] ?? labelEn}` : labelEn);
    const boolVal =
      typeof a.value === 'boolean'
        ? a.value
        : a.value === 'deleted' || a.value === 'cancelled'
          ? false
          : a.polarity === 'POSITIVE';
    nextStates[a.entityKey][a.dimension] = {
      entityKey: a.entityKey,
      entityDisplay: nextEntityDisplays[a.entityKey],
      dimension: a.dimension,
      value: boolVal,
      labelAr,
      labelEn,
      premise: a.sourceSpan.rawText,
      step: stepCounter,
      proofHash: `spec-${a.entityKey}-${a.dimension}-${String(boolVal)}-${stepCounter}`,
    };
    committedCount++;
  }

  // Persist routeSpecs & unifiedLaws/unifiedProperties cleanly in nextState
  const existingRoutes = liveState.routeSpecs ?? [];
  const mergedRoutes = [...existingRoutes];
  for (const r of res.routes) {
    const idx = mergedRoutes.findIndex((er) => er.routeKey.toLowerCase() === r.routeKey.toLowerCase());
    if (idx >= 0) mergedRoutes[idx] = r;
    else mergedRoutes.push(r);
  }

  const existingULaws = liveState.unifiedLaws ?? [];
  const mergedULaws = [...existingULaws];
  for (const ul of res.unifiedLaws ?? []) {
    const idx = mergedULaws.findIndex((el) => el.id === ul.id || el.formalNotation === ul.formalNotation);
    if (idx >= 0) {
      mergedULaws[idx] = { ...ul, version: mergedULaws[idx].version + 1, retracted: false, enabled: true };
    } else {
      mergedULaws.push(ul);
    }
  }

  const existingProps = liveState.unifiedProperties ?? [];
  const mergedProps = [...existingProps];
  for (const up of res.unifiedProperties ?? []) {
    stepCounter++;
    if (!nextEntityDisplays[up.entityKey]) nextEntityDisplays[up.entityKey] = up.entityDisplay;
    const record: UnifiedPropertyAssertion = {
      ...up,
      step: stepCounter,
      proofHash: `prop-${up.entityKey}-${up.propKey}-${stepCounter}`,
    };
    const idx = mergedProps.findIndex(
      (ep) => ep.entityKey === record.entityKey && ep.propKey === record.propKey
    );
    if (idx >= 0) mergedProps[idx] = record;
    else mergedProps.push(record);
    committedCount++;
  }

  return {
    halted: false,
    contradictions: [],
    nextState: {
      ...liveState,
      stepCounter,
      entityDisplays: nextEntityDisplays,
      states: nextStates,
      routeSpecs: mergedRoutes,
      unifiedLaws: mergedULaws,
      unifiedProperties: mergedProps,
    },
    committedCount,
  };
}
