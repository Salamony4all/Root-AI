/**
 * ============================================================================
 * OPEN-SENTENCE CAUSAL & EXPLANATORY SYNTHESIS ENGINE
 * (التركيب السببي المفتوح المؤطَّر بالجذر العربي)
 * ============================================================================
 *
 * Pure algorithmic, zero-hardcoding, zero-LLM causal grounding engine for
 * open-world explanatory questions ("Explain why democracy sometimes fails",
 * "Why is the sky blue?", "How does photosynthesis work?", "لماذا تسقط الدول؟").
 *
 * Soundness Invariant:
 *   - Runs ONLY when authentic grounded evidence is retrieved from live web /
 *     broad knowledge search or an injected provider. Never fabricates offline.
 *   - Strips noise adverbs ("sometimes", "often", "really", "أحيانًا") before
 *     extracting core topic + focal mechanism terms.
 *   - Distills extracted topic & mechanism into Classical Arabic roots and
 *     selects the matching Arabic Verb-Form causal operator (Form IV causative,
 *     Form VII reactive collapse, Form V gradual shift, Form X mechanism),
 *     registering newly grounded concepts into the session RootAlgebraLattice.
 */

import { ArabicOntologyPack, DEFAULT_ARABIC_ONTOLOGY } from './arabicOntology';
import { DEFAULT_LEXICON, LexiconCorpus, stripDiacritics } from './lexicon';
import { splitRootRadicals, synthesizeFormParadigm } from './morphology';
import { VerbFormId } from './phonology';
import { deriveTriliteralRootFromArabicSurface, extractWordSeeds } from './seedGenerator';
import {
  MORPHOLOGICAL_OPERATORS,
  registerConceptInLattice,
  RootAlgebraLattice,
} from './selfComposingAlgebra';

export type OpenCausalKind = 'WHY' | 'HOW' | 'CAUSE';

export interface ParsedOpenCausalQuestion {
  readonly language: 'EN' | 'AR';
  readonly kind: OpenCausalKind;
  readonly rawClause: string;
  readonly primaryTerm: string;
  readonly aspectTerm: string;
  readonly contentTerms: readonly string[];
  readonly searchQuery: string;
  readonly topicLookupQuery: string;
}

const EN_CAUSAL_STOP_WORDS = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'do', 'does', 'did', 'can', 'could', 'would', 'should', 'will', 'may', 'might', 'must',
  'why', 'how', 'what', 'when', 'where', 'which', 'who', 'explain', 'tell', 'me', 'about',
  'sometimes', 'often', 'usually', 'always', 'never', 'rarely', 'really', 'actually',
  'frequently', 'occasionally', 'tend', 'tends', 'tended', 'seem', 'seems', 'to', 'of',
  'in', 'on', 'at', 'for', 'from', 'with', 'by', 'as', 'into', 'over', 'under', 'that',
  'this', 'these', 'those', 'it', 'its', 'they', 'them', 'their', 'we', 'our', 'you', 'your',
  'and', 'or', 'but', 'so', 'if', 'then', 'than', 'very', 'more', 'most', 'some', 'many',
  'much', 'work', 'works', 'working', 'happen', 'happens', 'happening', 'occur', 'occurs',
]);

const AR_CAUSAL_STOP_WORDS = new Set([
  'لماذا', 'كيف', 'ما', 'سبب', 'أسباب', 'اسباب', 'اشرح', 'فسر', 'فسّر', 'وضح', 'وضّح',
  'أحيانا', 'أحيانًا', 'غالبا', 'غالبًا', 'دائما', 'دائمًا', 'عادة', 'عادةً', 'قد',
  'في', 'من', 'على', 'إلى', 'عن', 'مع', 'بين', 'هو', 'هي', 'هم', 'هذا', 'هذه', 'ذلك',
  'تلك', 'التي', 'الذي', 'الذين', 'أن', 'إن', 'و', 'أو', 'ثم', 'بل', 'لا', 'لم', 'لن',
  'يعمل', 'تعمل', 'يحدث', 'تحدث',
]);

const BREAKDOWN_HINTS_EN = /\b(?:fail|fails|failure|collapse|collapses|break|breaks|decay|decline|erode|erodes|backslid|crisis|crash|die|dies|corrode|rust|rusts|lose|weakens?)\b/i;
const BREAKDOWN_HINTS_AR = /(?:تفشل|يفشل|فشل|تسقط|يسقط|سقوط|انهيار|تنهار|ينهار|تراجع|تتراجع|تصدأ|يصدأ|تضعف|يضعف)/;
const SHIFT_HINTS_EN = /\b(?:change|changes|evolve|evolves|adapt|adapts|grow|grows|shift|shifts|develop|develops|become|becomes|turn|turns)\b/i;
const SHIFT_HINTS_AR = /(?:تتغير|يتغير|تتطور|يتطور|تنمو|ينمو|تتحول|يتحول|تتكيف|يتكيف)/;

function isArabicTextSimple(s: string): boolean {
  return /[\u0600-\u06FF]/.test(s);
}

/**
 * Classifies open-world causal/explanatory questions ("Explain why ...", "Why does ...",
 * "How does ...", "What causes ...", "لماذا ...", "كيف ...") and extracts clean search
 * concepts while stripping temporal/frequency adverbs like "sometimes".
 */
export function parseOpenExplanatoryQuestion(rawInput: string): ParsedOpenCausalQuestion | null {
  const trimmed = rawInput.trim();
  if (!trimmed || trimmed.startsWith('/')) return null;

  const isAr = isArabicTextSimple(trimmed);

  if (isAr) {
    const arMatch = trimmed.match(
      /^(?:(?:اشرح|فسّر|فسر|وضّح|وضح)\s+)?(لماذا|كيف|ما\s+سبب|ما\s+أسباب|ما\s+اسباب)\s+(.+?)[\s؟?!.]*$/
    );
    if (!arMatch) return null;
    const marker = arMatch[1];
    const clause = arMatch[2].trim();
    if (clause.length < 4) return null;
    const kind: OpenCausalKind = marker.startsWith('كيف')
      ? 'HOW'
      : marker.startsWith('ما')
        ? 'CAUSE'
        : 'WHY';

    const tokens = clause
      .replace(/[؟?!.,،;:()«»"']/g, ' ')
      .split(/\s+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 2 && !AR_CAUSAL_STOP_WORDS.has(stripDiacritics(t)));
    if (tokens.length === 0) return null;

    // Prefer nominal (ال-prefixed or non-verb) token as primary topic
    const nounCandidate =
      tokens.find((t) => stripDiacritics(t).startsWith('ال')) ?? tokens[0];
    const aspectCandidate = tokens.find((t) => t !== nounCandidate) ?? '';
    const searchQuery = [nounCandidate, ...tokens.filter((t) => t !== nounCandidate).slice(0, 3)].join(' ');

    return {
      language: 'AR',
      kind,
      rawClause: clause,
      primaryTerm: nounCandidate,
      aspectTerm: aspectCandidate,
      contentTerms: tokens.slice(0, 5),
      searchQuery,
      topicLookupQuery: nounCandidate,
    };
  }

  const enMatch = trimmed.match(
    /^(?:(?:please\s+)?(?:explain|tell\s+me|describe)\s+)?(why|how|what\s+causes|what\s+makes)\s+(.+?)[\s?!.]*$/i
  );
  if (!enMatch) return null;

  const marker = enMatch[1].toLowerCase();
  const clause = enMatch[2].trim();
  if (clause.length < 4) return null;

  // Exclude terse pronoun follow-ups ("why is it important?", "how did he do that?")
  if (/^(?:is|are|was|were|did|does|do)\s+(?:it|he|she|they|this|that|there)\b/i.test(clause)) {
    return null;
  }

  const kind: OpenCausalKind = marker.startsWith('how')
    ? 'HOW'
    : marker.startsWith('what')
      ? 'CAUSE'
      : 'WHY';

  const tokens = clause
    .replace(/[?!.,;:"'()[\]]/g, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3 && !EN_CAUSAL_STOP_WORDS.has(t.toLowerCase()));

  if (tokens.length === 0) return null;

  const primaryTerm = tokens[0];
  const aspectTerm = tokens[1] ?? '';
  const searchQuery = tokens.slice(0, 4).join(' ');

  return {
    language: 'EN',
    kind,
    rawClause: clause,
    primaryTerm,
    aspectTerm,
    contentTerms: tokens.slice(0, 5),
    searchQuery,
    topicLookupQuery: primaryTerm,
  };
}

function stemLight(word: string): string {
  const low = stripDiacritics(word).toLowerCase().replace(/^ال/, '');
  if (low.length <= 4) return low;
  return low.replace(/(?:ing|tion|sion|ment|ness|ies|ied|ed|es|s)$/i, '');
}

const CAUSAL_MARKER_RE =
  /\b(?:because|due to|caused by|causes?|leads? to|results? in|driven by|occurs? when|happens? when|through|enables?|produces?|creates?|weakens?|erodes?|triggers?|when|whereas|therefore|consequently|factor|mechanism|process)\b|(?:بسبب|لأن|يؤدي|تؤدي|نتيجة|عندما|ينتج|تنتج|يُحدث|تُحدث|عوامل|آلية)/i;

function sanitizeEvidenceText(raw: string): string {
  return raw
    .replace(/https?:\/\/\S+/g, '')
    .replace(/\[[0-9]+\]/g, '')
    .replace(/\[(?:Wikipedia|Wikidata|OpenAlex|DuckDuckGo)[^\]]*\]/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractRankedCausalSentences(params: {
  rawTexts: readonly string[];
  contentTerms: readonly string[];
  maxSentences?: number;
}): string[] {
  const maxSentences = params.maxSentences ?? 3;
  const stems = params.contentTerms.map(stemLight).filter((s) => s.length >= 3);
  const candidates: Array<{ text: string; score: number }> = [];

  for (const block of params.rawTexts) {
    const cleaned = sanitizeEvidenceText(block);
    if (!cleaned || cleaned.length < 24) continue;
    const sentences = cleaned
      .split(/(?<=[.!?؟])\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 28 && s.length <= 360);

    for (let i = 0; i < sentences.length; i++) {
      const sent = sentences[i];
      if (/^(?:see also|further reading|references|may refer to|list of )/i.test(sent)) continue;
      if (/\bdisambiguation\b/i.test(sent)) continue;
      if (/\b(?:is|was)\s+(?:a|an)\s+(?:19|20)\d{2}\s+(?:book|novel|film|album|song|essay|documentary|movie|television|series)\b/i.test(sent)) {
        continue;
      }
      if (/\b\d+\s+citations?\b/i.test(sent) || /·\s*(?:19|20)\d{2}\b/.test(sent) || (sent.match(/·/g)?.length ?? 0) >= 2) {
        continue;
      }
      const low = stripDiacritics(sent).toLowerCase();

      let termHits = 0;
      for (const st of stems) {
        if (low.includes(st)) termHits += 1;
      }
      if (termHits === 0 && stems.length > 0) continue;

      const hasCausal = CAUSAL_MARKER_RE.test(sent);
      const posBonus = i === 0 ? 1.0 : i === 1 ? 0.6 : 0.2;
      const score = termHits * 3.0 + (hasCausal ? 2.5 : 0) + posBonus;
      candidates.push({ text: sent, score });
    }
  }

  candidates.sort((a, b) => b.score - a.score);

  const selected: string[] = [];
  for (const cand of candidates) {
    if (selected.length >= maxSentences) break;
    const prefix = cand.text.toLowerCase().slice(0, 42);
    const isDup = selected.some(
      (s) => s.toLowerCase().includes(prefix) || prefix.includes(s.toLowerCase().slice(0, 42))
    );
    if (!isDup) {
      selected.push(/[.!?؟]$/.test(cand.text) ? cand.text : `${cand.text}.`);
    }
  }

  return selected;
}

export interface OpenCausalSynthesisOutput {
  readonly prose: string;
  readonly primaryRoot: string;
  readonly operatorForm: VerbFormId;
  readonly operatorArabicLabel: string;
  readonly evidenceSentences: readonly string[];
  readonly nextLattice: RootAlgebraLattice;
}

/**
 * Synthesizes a grounded, multi-paragraph causal explanation framed through
 * Classical Arabic root-pattern operators and registers the grounded concept
 * into the live session RootAlgebraLattice.
 */
export function synthesizeOpenCausalResponse(params: {
  parsed: ParsedOpenCausalQuestion;
  rawEvidenceBlocks: readonly string[];
  topicArabicSurface?: string;
  topicExtract?: string;
  topicCategories?: ReadonlyArray<{ en: string; ar: string; root?: string }>;
  topicProperties?: readonly string[];
  lattice: RootAlgebraLattice;
  corpus?: LexiconCorpus;
  ontology?: ArabicOntologyPack;
}): OpenCausalSynthesisOutput | null {
  const corpus = params.corpus ?? DEFAULT_LEXICON;
  const ontology = params.ontology ?? DEFAULT_ARABIC_ONTOLOGY;
  const { parsed } = params;

  const allBlocks = [
    ...params.rawEvidenceBlocks,
    ...(params.topicExtract ? [params.topicExtract] : []),
  ];

  const evidenceSentences = extractRankedCausalSentences({
    rawTexts: allBlocks,
    contentTerms: parsed.contentTerms,
    maxSentences: 3,
  });

  if (evidenceSentences.length === 0) {
    return null;
  }

  // Derive Classical Arabic root for primary topic
  const seeds = extractWordSeeds(parsed.primaryTerm, corpus).seeds;
  const arabicSurface =
    params.topicArabicSurface && isArabicTextSimple(params.topicArabicSurface)
      ? params.topicArabicSurface
      : seeds[0]?.arabicLemma ?? parsed.primaryTerm;
  const primaryRoot =
    seeds[0]?.root && splitRootRadicals(seeds[0].root)
      ? seeds[0].root
      : deriveTriliteralRootFromArabicSurface(arabicSurface, corpus).root || 'ع-ل-م';

  // Select Classical Arabic Verb-Form causal operator algorithmically from clause semantics
  let operatorForm: VerbFormId = 'IV'; // Default: causative induction (أَفْعَلَ)
  if (BREAKDOWN_HINTS_EN.test(parsed.rawClause) || BREAKDOWN_HINTS_AR.test(parsed.rawClause)) {
    operatorForm = 'VII'; // Reactive phase breakdown / collapse (انْفَعَلَ)
  } else if (SHIFT_HINTS_EN.test(parsed.rawClause) || SHIFT_HINTS_AR.test(parsed.rawClause)) {
    operatorForm = 'V'; // Gradual structural adaptation / shift (تَفَعَّلَ)
  } else if (parsed.kind === 'HOW') {
    operatorForm = 'X'; // Functional mechanism / extraction (اسْتَفْعَلَ)
  }

  const operator = MORPHOLOGICAL_OPERATORS[operatorForm];
  const paradigm = synthesizeFormParadigm(primaryRoot, operatorForm);
  const masdar = paradigm?.masdar.surface ?? arabicSurface;

  // Register primary concept into the live RootAlgebraLattice so follow-up composition works!
  const reg = registerConceptInLattice({
    lattice: params.lattice,
    term: parsed.primaryTerm,
    arabicSurface,
    root: primaryRoot,
    categories: params.topicCategories,
    properties: params.topicProperties,
    extract: evidenceSentences.join(' '),
    corpus,
    ontology,
  });

  const body = evidenceSentences.join(' ');
  const topicCap =
    parsed.primaryTerm[0]?.toUpperCase() + parsed.primaryTerm.slice(1);

  const prose =
    parsed.language === 'AR'
      ? `${body}\n\nوعبر الجبر الجذري العربي، تتأطر هذه الظاهرة حول الجذر (${primaryRoot}) بصيغة ${operator.arabicName} (${operator.patternAr} ← «${masdar}»)، وقد أُضيف «${arabicSurface}» إلى شبكتك الجذرية لربطه بأي مفهوم لاحق في المحادثة.`
      : `${body}\n\nFramed through Arabic root algebra, ${topicCap} centers on the root (${primaryRoot}) under ${operator.operatorRoleEn} (${operator.patternAr} → ${masdar}), and is now seeded in your active lattice for cross-domain synthesis.`;

  return {
    prose,
    primaryRoot,
    operatorForm,
    operatorArabicLabel: `${operator.arabicName} (${operator.patternAr})`,
    evidenceSentences,
    nextLattice: reg.nextLattice,
  };
}
