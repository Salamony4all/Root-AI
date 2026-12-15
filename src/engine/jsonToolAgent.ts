/**
 * Mīzān Pure-Algebraic JSON Tool-Calling & Text Generation Agent (Zero-LLM)
 *
 * Implements an end-to-end equivalent of standard AI Structured JSON Output + Function Calling
 * powered strictly by Classical Arabic morphological & syntactic algebra:
 *   1. FINITE-WORDS vs. UNBOUNDED-KNOWLEDGE DECOMPOSITION:
 *      Separates finite triliteral roots, patterns (awzān), and syntactic roles
 *      (فِعْل / فَاعِل / مَفْعُول / أَدَاة / قِيمَة) from unbounded world constants (numbers, entities, facts).
 *   2. TROPICAL SEMIRING TOOL PLANNER & SCHEMA BINDER:
 *      Scores declarative JSON-Schema tools by Arabic-root resonance and structural operand fit
 *      to emit standard-AI `tool_calls` ({ id, type: 'function', function: { name, arguments } })
 *      with strict JSON-Schema validation prior to execution.
 *   3. SEQUENTIAL TOOL EXECUTION & OBSERVATION LOOP:
 *      Executes tools deterministically (math_eval, morph_inflect, syntax_verify, kb_assert,
 *      kb_query, kb_stats, web_sot, clause_generate), feeding committed facts forward to subsequent calls.
 *   4. PURE ALGEBRAIC TEXT & STRUCTURED JSON GENERATION:
 *      Realizes vocalized Classical Arabic and English prose via `fstGenerate` + `LogicalClauseAST`
 *      + grammatical case/gender agreement (zero canned sentence templates).
 */

import {
  ArabicOntologyPack,
  compileOntologyToHornRules,
  DEFAULT_ARABIC_ONTOLOGY,
  getSubsumptionChain,
} from './arabicOntology';
import {
  BILINGUAL_DICTIONARY_ENTRIES,
  buildDictionaryEnrichedCorpus,
  runDictionaryLookup,
} from './dictionary';
import { VerifiedFact, WebSotProvenance } from './factStore';
import { runExactMathSolver } from './frontierSolver';
import { fstAnalyze, fstGenerate } from './fstMorphology';
import { computeInferenceClosure, HornRule } from './generalReasoner';
import { Gender, LexiconCorpus, stripDiacritics } from './lexicon';
import { splitRootRadicals, synthesizeFormParadigm } from './morphology';
import { linearizeAllModes } from './nlg';
import { MorphSlot, VerbFormId } from './phonology';
import { PipelineRunResult, ProofCache, runVerificationPipeline } from './proof';
import { getAllowedFormsForRoot } from './rootMatrix';
import {
  createInitialSeedKnowledgeStore,
  deriveTriliteralRootFromArabicSurface,
  expandRootViaFst,
  extractGeneralizedOpenSeeds,
  extractWordSeeds,
  LogicalClauseAST,
  parseIterativeGrowthQuery,
  parseOpenSeedQuery,
  realizeClauseAST,
  SeedKnowledgeStore,
} from './seedGenerator';
import { runSymbolicQA } from './synthesizer';
import { runKbStats, runMathEval } from './tools';
import { disambiguateUnvoweledSentence, isUnvoweledOrPartiallyVoweled } from './unvoweledBeam';
import { compileEnglishToArabicIR } from './uxBridge';
import { verifySentence } from './verifier';
import {
  extractOpenWorldClaimsFromWebDoc,
  fetchWebSotLookup,
  WebSotFetchResponse,
} from './webSot';

export type JsonAgentToolName =
  | 'math_eval'
  | 'morph_inflect'
  | 'syntax_verify'
  | 'kb_assert'
  | 'kb_query'
  | 'kb_stats'
  | 'web_sot'
  | 'relational_bridge'
  | 'clause_generate';

export interface JsonSchemaPropertySpec {
  type: 'string' | 'number' | 'integer' | 'boolean';
  description: string;
  enum?: string[];
}

export interface JsonAgentToolDefinition {
  type: 'function';
  function: {
    name: JsonAgentToolName;
    description: string;
    strict: true;
    x_arabic_root: string;
    x_arabic_form: VerbFormId;
    x_action_roots: string[];
    parameters: {
      type: 'object';
      additionalProperties: false;
      required: string[];
      properties: Record<string, JsonSchemaPropertySpec>;
    };
  };
}

export interface JsonToolCall {
  id: string;
  type: 'function';
  function: {
    name: JsonAgentToolName;
    arguments: Record<string, unknown>;
  };
}

export interface JsonToolResult {
  tool_call_id: string;
  name: JsonAgentToolName;
  status: 'VERIFIED' | 'HALTED';
  arabic_root: string;
  output: Record<string, unknown>;
  error?: string;
  duration_ms: number;
}

export interface AlgebraicRoleSlot {
  token: string;
  role: 'فِعْل' | 'فَاعِل' | 'مَفْعُول' | 'أَدَاة' | 'قِيمَة';
  root?: string;
  pos?: string;
}

export interface ToolAffinityEntry {
  tool: JsonAgentToolName;
  root: string;
  tropical_cost: number;
  selected: boolean;
}

export interface AlgebraicSemanticIR {
  raw_input: string;
  language: 'AR' | 'EN' | 'BILINGUAL';
  finite_words: {
    roots: string[];
    forms_used: VerbFormId[];
    roles: AlgebraicRoleSlot[];
  };
  unbounded_knowledge: {
    expressions: string[];
    literals: string[];
    entities: string[];
    external_topics: string[];
  };
  tool_affinity_scores: ToolAffinityEntry[];
}

export interface GeneratedClauseStep {
  arabic: string;
  english: string;
  roots: string[];
  connective_ar?: string;
  connective_en?: string;
  tool_call_id?: string;
}

export interface CustomSchemaFieldSpec {
  key: string;
  expectedType?: 'string' | 'number' | 'boolean' | 'array' | 'object';
}

export interface CustomSchemaSpec {
  rawSpec: string;
  fields: CustomSchemaFieldSpec[];
}

export interface JsonAgentStructuredOutput {
  schema: 'mizan.structured_output.v1';
  status: 'VERIFIED' | 'HALTED';
  finite_morphology: {
    active_roots: string[];
    forms_used: VerbFormId[];
    word_count_finite: number;
  };
  unbounded_knowledge: {
    expressions: string[];
    entities: string[];
    facts_committed: string[];
    external_sources: string[];
  };
  tool_outcomes: Record<string, unknown>;
  answer: {
    ar: string;
    en: string;
  };
  custom_schema?: string[];
  custom_projection?: Record<string, unknown>;
}

export interface JsonAgentEnvelope {
  object: 'mizan.chat.completion';
  engine: 'zero-llm-arabic-algebra';
  status: 'VERIFIED' | 'HALTED';
  arabic_ir: AlgebraicSemanticIR;
  tool_calls: JsonToolCall[];
  tool_results: JsonToolResult[];
  structured_output: JsonAgentStructuredOutput;
  generated_text: {
    ar: string;
    en: string;
    clauses: GeneratedClauseStep[];
  };
  duration_ms: number;
}

export interface RunJsonAgentParams {
  userInput: string;
  corpus: LexiconCorpus;
  facts: VerifiedFact[];
  rules: HornRule[];
  proofCache?: ProofCache;
  ontology?: ArabicOntologyPack;
  seedStore?: SeedKnowledgeStore;
  customSchema?: CustomSchemaSpec | null;
  webSotFetcher?: (queryOrUrl: string) => Promise<WebSotFetchResponse>;
  onCommitVerifiedRun?: (
    run: PipelineRunResult,
    provenance?: WebSotProvenance
  ) => {
    committedFact?: VerifiedFact;
    duplicate?: boolean;
    updatedFacts: VerifiedFact[];
    contradiction?: boolean;
    contradictionReason?: string;
  };
}

export interface RunJsonAgentOutcome {
  envelope: JsonAgentEnvelope;
  updatedFacts: VerifiedFact[];
  committedFactIds: string[];
}

// ============================================================================
// 1. DECLARATIVE JSON-SCHEMA TOOL REGISTRY (Arabic Root Signatures)
// ============================================================================

export const JSON_AGENT_TOOL_REGISTRY: ReadonlyArray<JsonAgentToolDefinition> = [
  {
    type: 'function',
    function: {
      name: 'math_eval',
      description: 'Evaluate exact arithmetic expressions (+, -, *, /, ^, !, parentheses) with arbitrary precision.',
      strict: true,
      x_arabic_root: 'ح-س-ب',
      x_arabic_form: 'I',
      x_action_roots: ['ح-س-ب', 'ع-د-د', 'ق-ي-س'],
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['expression'],
        properties: {
          expression: {
            type: 'string',
            description: 'Arithmetic expression using digits and operators +, -, *, /, ^, !, ( ).',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'morph_inflect',
      description: 'Inflect a triliteral Arabic root across FST morphological slots (past, present, imperative, participles, masdar) and Forms I-X.',
      strict: true,
      x_arabic_root: 'ص-ر-ف',
      x_arabic_form: 'II',
      x_action_roots: ['ص-ر-ف', 'و-ز-ن', 'ش-ق-ق', 'ف-ع-ل'],
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['root'],
        properties: {
          root: {
            type: 'string',
            description: 'Hyphenated triliteral Arabic root (e.g. ك-ت-ب).',
          },
          form: {
            type: 'string',
            description: 'Arabic verbal form (Awzan I to X).',
            enum: ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'],
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'syntax_verify',
      description: 'Verify Classical/MSA Arabic syntactic agreement, case endings, and morphological parse.',
      strict: true,
      x_arabic_root: 'ف-ح-ص',
      x_arabic_form: 'I',
      x_action_roots: ['ف-ح-ص', 'د-ق-ق', 'ح-ق-ق', 'و-ز-ن'],
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['sentence'],
        properties: {
          sentence: {
            type: 'string',
            description: 'Arabic or compilable English declarative sentence to verify.',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'kb_assert',
      description: 'Verify a proposition via Arabic IR and commit it into the closed-world knowledge base.',
      strict: true,
      x_arabic_root: 'ث-ب-ت',
      x_arabic_form: 'IV',
      x_action_roots: ['ث-ب-ت', 'ح-ف-ظ', 'س-ج-ل', 'ع-ل-م'],
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['proposition'],
        properties: {
          proposition: {
            type: 'string',
            description: 'Verified statement to commit to the knowledge graph.',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'kb_query',
      description: 'Query the knowledge base and Horn-clause deductive closure for an Arabic or English question.',
      strict: true,
      x_arabic_root: 'س-أ-ل',
      x_arabic_form: 'I',
      x_action_roots: ['س-أ-ل', 'ج-و-ب', 'ع-ل-م', 'ف-ه-م'],
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['question'],
        properties: {
          question: {
            type: 'string',
            description: 'Question (Who/What/Where/Does/Is/هَلْ/مَنْ/أَيْنَ) to deduce from facts and Horn rules.',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'kb_stats',
      description: 'Inspect current verified facts, Horn rules, entailed facts, and consistency metrics.',
      strict: true,
      x_arabic_root: 'ح-ص-ي',
      x_arabic_form: 'IV',
      x_action_roots: ['ح-ص-ي', 'ع-د-د', 'ر-ق-ب'],
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: [],
        properties: {},
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'web_sot',
      description: 'Fetch open-world ground truth summary for an external topic from Wikipedia.',
      strict: true,
      x_arabic_root: 'ب-ح-ث',
      x_arabic_form: 'I',
      x_action_roots: ['ب-ح-ث', 'ن-ق-ل', 'ق-ر-أ'],
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['topic'],
        properties: {
          topic: {
            type: 'string',
            description: 'External concept, city, person, or topic to look up.',
          },
          lang: {
            type: 'string',
            description: 'Lookup language (en or ar).',
            enum: ['en', 'ar'],
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'relational_bridge',
      description: 'Connect two open-world concepts via ontology subsumption chains, Arabic root expansion, and Web SoT bridge discovery.',
      strict: true,
      x_arabic_root: 'ر-ب-ط',
      x_arabic_form: 'I',
      x_action_roots: ['ر-ب-ط', 'و-ص-ل', 'ج-م-ع', 'ق-ر-ن'],
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['concept_a', 'concept_b'],
        properties: {
          concept_a: {
            type: 'string',
            description: 'First concept or entity.',
          },
          concept_b: {
            type: 'string',
            description: 'Second concept or entity to relate.',
          },
          predicate: {
            type: 'string',
            description: 'Optional linking predicate or verb.',
          },
          bridge_query: {
            type: 'string',
            description: 'Optional Web SoT bridge query override.',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'clause_generate',
      description: 'Generate a vocalized, grammatically verified Classical Arabic sentence from an Arabic verb root, form, tense, and role arguments.',
      strict: true,
      x_arabic_root: 'أ-ل-ف',
      x_arabic_form: 'II',
      x_action_roots: ['أ-ل-ف', 'ك-ت-ب', 'ن-ش-أ', 'و-ل-د', 'ق-و-ل'],
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['verb_root'],
        properties: {
          verb_root: {
            type: 'string',
            description: 'Triliteral Arabic verb root (e.g. ك-ت-ب).',
          },
          form: {
            type: 'string',
            description: 'Arabic Awzan Form (I-X).',
            enum: ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'],
          },
          tense: {
            type: 'string',
            description: 'Grammatical tense/mood.',
            enum: ['past', 'present', 'imperative'],
          },
          person: {
            type: 'string',
            description: 'Grammatical person/gender.',
            enum: ['3ms', '3fs', '1sg', '1pl'],
          },
          subject: {
            type: 'string',
            description: 'Optional subject noun (Arabic surface or root).',
          },
          object: {
            type: 'string',
            description: 'Optional object noun (Arabic surface or root).',
          },
          location: {
            type: 'string',
            description: 'Optional locative noun governed by فِي.',
          },
          definite: {
            type: 'boolean',
            description: 'Whether common nouns take the definite article الـ.',
          },
        },
      },
    },
  },
];

// ============================================================================
// 2. PURE ALGEBRAIC HELPERS & MORPHOLOGICAL REALIZERS
// ============================================================================

const ARABIC_ROOT_RE = /[\u0621-\u064A](?:-[\u0621-\u064A]){2}/g;
const SUN_LETTERS = new Set(['ت', 'ث', 'د', 'ذ', 'ر', 'ز', 'س', 'ش', 'ص', 'ض', 'ط', 'ظ', 'ل', 'ن']);
const VERB_FORM_IDS: ReadonlyArray<VerbFormId> = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];

const FORM_LABEL_AR: Record<VerbFormId, string> = {
  I: 'الأوّل',
  II: 'الثّاني',
  III: 'الثّالث',
  IV: 'الرّابع',
  V: 'الخامس',
  VI: 'السّادس',
  VII: 'السّابع',
  VIII: 'الثّامن',
  IX: 'التّاسع',
  X: 'العاشر',
};

const TENSE_MASK_TOKENS = new Set(['past', 'present', 'imperative', 'future', 'ماض', 'ماضي', 'مضارع', 'أمر']);

function detectArabicPresence(text: string): boolean {
  return /[\u0600-\u06FF]/.test(text);
}

function resolveVerbFormFromText(text: string): VerbFormId | undefined {
  const formMatch = text.match(/(?:^|\s)(?:form|باب|وزن|صيغة)\s*(X|IX|VIII|VII|VI|IV|V|III|II|I|10|[1-9])(?=\s|$|[.,،])/i);
  if (formMatch?.[1]) {
    const raw = formMatch[1].toUpperCase();
    const numMap: Record<string, VerbFormId> = {
      '1': 'I',
      '2': 'II',
      '3': 'III',
      '4': 'IV',
      '5': 'V',
      '6': 'VI',
      '7': 'VII',
      '8': 'VIII',
      '9': 'IX',
      '10': 'X',
    };
    const mapped = numMap[raw] ?? (raw as VerbFormId);
    if (VERB_FORM_IDS.includes(mapped)) return mapped;
  }
  const arOrdinals: Array<[RegExp, VerbFormId]> = [
    [/(?:الباب|الوزن|الصيغة)\s*العاشر/u, 'X'],
    [/(?:الباب|الوزن|الصيغة)\s*التاسع/u, 'IX'],
    [/(?:الباب|الوزن|الصيغة)\s*الثامن/u, 'VIII'],
    [/(?:الباب|الوزن|الصيغة)\s*السابع/u, 'VII'],
    [/(?:الباب|الوزن|الصيغة)\s*السادس/u, 'VI'],
    [/(?:الباب|الوزن|الصيغة)\s*الخامس/u, 'V'],
    [/(?:الباب|الوزن|الصيغة)\s*الرابع/u, 'IV'],
    [/(?:الباب|الوزن|الصيغة)\s*الثالث/u, 'III'],
    [/(?:الباب|الوزن|الصيغة)\s*الثاني/u, 'II'],
    [/(?:الباب|الوزن|الصيغة)\s*الأول/u, 'I'],
  ];
  const bare = stripDiacritics(text);
  for (const [re, form] of arOrdinals) {
    if (re.test(bare)) return form;
  }
  return undefined;
}

/**
 * Strips hyphenated Arabic root tokens (ك-ت-ب) before scanning arithmetic expressions
 * so root hyphens are never mistaken for subtraction operators.
 */
function extractMathExpressions(segment: string): string[] {
  const masked = segment.replace(ARABIC_ROOT_RE, ' __ROOT__ ');
  const results: string[] = [];

  // Match compound arithmetic expressions or factorials like `50!`, `(18 + 2) * 3`, `2^10`
  const exprRe = /(?:(?:\(\s*)*-?\d+(?:\.\d+)?(?:\s*!\s*)?(?:\s*\))*\s*(?:[+\-*/^%]\s*(?:\(\s*)*-?\d+(?:\.\d+)?(?:\s*!\s*)?(?:\s*\))*\s*)+|\b\d+\s*!)/g;
  const matches = masked.match(exprRe) ?? [];
  for (const m of matches) {
    const cleaned = m.trim().replace(/^[+*%/^]+|[+\-*/^]+$/g, '').trim();
    if (cleaned && (/[+\-*/^%!]/.test(cleaned))) {
      results.push(cleaned);
    }
  }
  return Array.from(new Set(results));
}

function attachDefiniteAl(noun: string): string {
  const clean = noun.trim().replace(/[ًٌٍَُِ]+(ّ?)$/, '$1');
  if (!clean) return clean;
  if (stripDiacritics(clean).startsWith('ال')) return clean;
  const bareNoHamza = stripDiacritics(clean).replace(/[إأآٱ]/g, 'ا');
  if (bareNoHamza === 'امراة') return 'الْمَرْأَة';
  const firstLetter = stripDiacritics(clean)[0] ?? '';
  if (SUN_LETTERS.has(firstLetter)) {
    return `ال${clean[0]}ّ${clean.slice(1)}`;
  }
  return `الْ${clean}`;
}

function inflectArabicNounForCase(
  surface: string,
  gramCase: 'Nom' | 'Acc' | 'Gen',
  definite: boolean,
  diptote = false
): string {
  const trimmed = surface.trim().replace(/[ًٌٍَُِ]+(ّ?)$/, '$1');
  if (!trimmed) return trimmed;
  const bare = stripDiacritics(trimmed);
  const last = bare.slice(-1);

  const prepared = definite ? attachDefiniteAl(trimmed) : trimmed;
  // Maqṣūr / Mamdūd invariant ending
  if (last === 'ى' || last === 'ا') {
    return prepared.normalize('NFC');
  }
  if (definite || stripDiacritics(prepared).startsWith('ال')) {
    const ending = gramCase === 'Nom' ? 'ُ' : gramCase === 'Acc' ? 'َ' : 'ِ';
    return `${prepared}${ending}`.normalize('NFC');
  }
  if (diptote) {
    const ending = gramCase === 'Nom' ? 'ُ' : 'َ';
    return `${prepared}${ending}`.normalize('NFC');
  }
  if (gramCase === 'Nom') return `${prepared}ٌ`.normalize('NFC');
  if (gramCase === 'Acc') {
    return (last === 'ة' || last === 'ء' ? `${prepared}ً` : `${prepared}ًا`).normalize('NFC');
  }
  return `${prepared}ٍ`.normalize('NFC');
}

function resolveNounSurfaceFromToken(
  tokenOrRoot: string,
  corpus: LexiconCorpus
): {
  surface: string;
  gender: Gender;
  diptote: boolean;
  isProper: boolean;
  englishGloss: string;
  root?: string;
} {
  const clean = tokenOrRoot.trim();
  const normKey = stripDiacritics(clean).replace(/^ال/, '').toLowerCase();

  // 1. Explicit root (C1-C2-C3) -> derive verbal noun / active participle via FST
  if (splitRootRadicals(clean)) {
    const exp = expandRootViaFst(clean, corpus);
    return {
      surface: exp.arabicMasdar,
      gender: 'M',
      diptote: false,
      isProper: false,
      englishGloss: exp.englishNoun,
      root: clean,
    };
  }

  // 2. Exact Arabic surface match in proper_nouns (never substring-match Arabic against glosses)
  const exactPn = corpus.proper_nouns.find((pn) => stripDiacritics(pn.surface) === normKey);
  if (exactPn) {
    const isProper = exactPn.category === 'proper' || exactPn.category === 'location';
    return {
      surface: exactPn.surface,
      gender: exactPn.gender,
      diptote: Boolean(exactPn.diptote),
      isProper,
      englishGloss: exactPn.gloss?.split(/[/(]/)[0].trim() || exactPn.surface,
      root: exactPn.root,
    };
  }

  // 3. Bilingual dictionary exact lookup (Arabic surface or English gloss)
  const dictHit = BILINGUAL_DICTIONARY_ENTRIES.find(
    (d) =>
      stripDiacritics(d.arabicSurface).replace(/^ال/, '') === normKey ||
      d.englishGlosses.some((g) => g.toLowerCase() === normKey)
  );
  if (dictHit) {
    // Strip definite prefix + sun-letter shadda cleanly (e.g. الدَّرْس -> دَرْس)
    const stemSurface = dictHit.arabicSurface.replace(/^ال([^\u0651])\u0651?/, '$1');
    const bareSurface = stripDiacritics(stemSurface);
    return {
      surface: stemSurface,
      gender: bareSurface.endsWith('ة') ? 'F' : 'M',
      diptote: false,
      isProper: false,
      englishGloss: dictHit.englishGlosses[0]?.replace(/^the\s+/i, '') ?? stemSurface,
      root: dictHit.root,
    };
  }

  // 4. Proper-noun English gloss exact/word-boundary lookup (e.g., "Muscat", "Khalid", "Salma")
  if (!detectArabicPresence(clean)) {
    const escapedKey = normKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const wordRe = new RegExp(`(?:^|[^a-z0-9])${escapedKey}(?:$|[^a-z0-9])`, 'i');
    const pnGlossHit = corpus.proper_nouns.find((pn) => pn.gloss && wordRe.test(pn.gloss));
    if (pnGlossHit) {
      const isProper = pnGlossHit.category === 'proper' || pnGlossHit.category === 'location';
      return {
        surface: pnGlossHit.surface,
        gender: pnGlossHit.gender,
        diptote: Boolean(pnGlossHit.diptote),
        isProper,
        englishGloss: pnGlossHit.gloss?.split(/[/(]/)[0].trim() || pnGlossHit.surface,
        root: pnGlossHit.root,
      };
    }
  }

  // 4. Arabic token morphological analysis via FST
  if (detectArabicPresence(clean)) {
    const bare = stripDiacritics(clean);
    const analyses = fstAnalyze(clean, corpus);
    const root = analyses[0]?.root ?? deriveTriliteralRootFromArabicSurface(clean, corpus).root;
    const gender: Gender = bare.endsWith('ة') ? 'F' : analyses[0]?.features.gender ?? 'M';
    const rootEntry = root ? corpus.roots.find((r) => r.root === root) : undefined;
    const gloss = rootEntry?.core_meaning.split('/')[0].trim() ?? clean;
    return {
      surface: clean,
      gender,
      diptote: false,
      isProper: false,
      englishGloss: gloss,
      root,
    };
  }

  // 5. Open-world English/Latin proper constant fallback (finite grammar wraps unbounded constant)
  return {
    surface: clean,
    gender: 'M',
    diptote: true,
    isProper: true,
    englishGloss: clean,
  };
}

function getToolVerbSurface(
  root: string,
  form: VerbFormId,
  ok: boolean,
  corpus: LexiconCorpus
): string {
  const slot: MorphSlot = ok ? 'past_active_3ms' : 'present_active_jussive_3ms';
  try {
    const res = fstGenerate({
      root,
      form,
      slot,
      features: { pos: 'V', gender: 'M', number: 'SG', case: 'None' },
      corpus,
    });
    return ok ? res.surface : `لَمْ ${res.surface}`;
  } catch {
    const exp = expandRootViaFst(root, corpus, form);
    return ok ? exp.arabicPast3ms : `لَمْ ${exp.arabicPresent1sg}`;
  }
}

function getToolMasdarSurface(
  root: string,
  form: VerbFormId,
  gramCase: 'Nom' | 'Acc' | 'Gen',
  definite: boolean,
  corpus: LexiconCorpus
): string {
  try {
    const res = fstGenerate({
      root,
      form,
      slot: 'masdar',
      features: { pos: 'N', gender: 'M', number: 'SG', case: gramCase, definite },
      corpus,
    });
    return res.surface;
  } catch {
    const exp = expandRootViaFst(root, corpus, form);
    return inflectArabicNounForCase(exp.arabicMasdar, gramCase, definite);
  }
}

/**
 * Normalizes a space-less or mixed Arabic token boundary into readable Arabic clause prose
 * generated strictly from FST + LogicalClauseAST.
 */
function buildClauseFromToolOutcome(
  result: JsonToolResult,
  corpus: LexiconCorpus
): GeneratedClauseStep {
  const ok = result.status === 'VERIFIED';
  const def = JSON_AGENT_TOOL_REGISTRY.find((t) => t.function.name === result.name);
  const root = def?.function.x_arabic_root ?? result.arabic_root;
  const form = def?.function.x_arabic_form ?? 'I';
  const exp = expandRootViaFst(root, corpus, form);

  if (result.name === 'clause_generate' && ok && typeof result.output.arabic === 'string') {
    return {
      arabic: String(result.output.arabic),
      english: String(result.output.english ?? exp.englishVerb),
      roots: Array.isArray(result.output.roots)
        ? (result.output.roots as string[])
        : [root],
      tool_call_id: result.tool_call_id,
    };
  }

  const verbAr = getToolVerbSurface(root, form, ok, corpus);
  const agentAr = 'الْمِيزَانُ';
  const masdarAr = getToolMasdarSurface(root, form, 'Acc', true, corpus);

  if (!ok) {
    const failMasdar = getToolMasdarSurface('ف-ح-ص', 'I', 'Gen', true, corpus);
    const errText = result.error ?? 'validation constraint';
    return {
      arabic: `${verbAr} ${agentAr} ${masdarAr} عِنْدَ ${failMasdar} (${errText}).`,
      english: `Mīzān did not ${exp.englishVerb} (${errText}).`,
      roots: [root, 'ف-ح-ص'],
      tool_call_id: result.tool_call_id,
    };
  }

  if (result.name === 'math_eval') {
    const expr = String(result.output.expression ?? '');
    const val = String(result.output.result ?? '');
    return {
      arabic: `${verbAr} ${agentAr} ${masdarAr} لِـ (${expr}) بِالنَّتِيجَةِ ${val}.`,
      english: `Mīzān computed (${expr}) yielding ${val}.`,
      roots: [root, 'و-ز-ن'],
      tool_call_id: result.tool_call_id,
    };
  }

  if (result.name === 'morph_inflect') {
    const targetRoot = String(result.output.root ?? root);
    const targetForm = String(result.output.form ?? 'I') as VerbFormId;
    const past = String(result.output.past_3ms ?? '');
    const pres = String(result.output.present_3ms ?? '');
    const imp = String(result.output.imperative_2ms ?? '');
    const part = String(result.output.active_participle ?? '');
    const masdar = String(result.output.masdar ?? '');
    const formWord = FORM_LABEL_AR[targetForm] ?? targetForm;
    return {
      arabic: `${verbAr} ${agentAr} الْجَذْرَ (${targetRoot}) عَلَى الْبَابِ ${formWord}: ${past}، ${pres}، ${imp}، ${part}، ${masdar}.`,
      english: `Mīzān inflected root (${targetRoot}) in Form ${targetForm}: past ${past}, present ${pres}, imperative ${imp}, participle ${part}, masdar ${masdar}.`,
      roots: [root, targetRoot],
      tool_call_id: result.tool_call_id,
    };
  }

  if (result.name === 'syntax_verify') {
    const voweled = String(result.output.voweled_arabic ?? result.output.sentence ?? '');
    const patternCount = Array.isArray(result.output.roots) ? result.output.roots.length : 1;
    return {
      arabic: `${verbAr} ${agentAr} تَرْكِيبَ الْجُمْلَةِ «${voweled}» وَأَثْبَتَ صِحَّتَهَا النَّحْوِيَّةَ (${patternCount} جذور).`,
      english: `Mīzān verified the syntax and case agreement of "${voweled}".`,
      roots: [root, ...((result.output.roots as string[] | undefined) ?? [])].slice(0, 5),
      tool_call_id: result.tool_call_id,
    };
  }

  if (result.name === 'kb_assert') {
    const arStmt = String(result.output.arabic_sentence ?? '');
    const entailedCount = Number(result.output.entailed_count ?? 0);
    const totalFacts = Number(result.output.total_facts ?? 0);
    const astBridge: LogicalClauseAST = {
      id: `ast-${result.tool_call_id}`,
      speechAct: 'STATE',
      priority: 'CORE',
      person: '1pl',
      verb: { root: 'ن-ت-ج', form: 'I', tense: 'past' },
      object: { root: 'ع-ل-م', slot: 'masdar', definite: true, accusative: true },
      baseCost: 1.0,
    };
    const realized = realizeClauseAST(astBridge, corpus);
    const tailAr = entailedCount > 0 ? `، ${realized.arabicText.replace(/\.$/, '')} (${entailedCount} حقيقة مستنتجة)` : '';
    return {
      arabic: `${verbAr} ${agentAr} الْحَقِيقَةَ «${arStmt}» فِي مَعْرِفَةِ الْمِيزَانِ (${totalFacts} حقائق)${tailAr}.`,
      english: `Mīzān committed verified fact "${arStmt}" (${totalFacts} total facts, ${entailedCount} entailed).`,
      roots: [root, 'ن-ت-ج'],
      tool_call_id: result.tool_call_id,
    };
  }

  if (result.name === 'kb_query') {
    const ansAr = String(result.output.answer_ar ?? '');
    const ansEn = String(result.output.answer_en ?? '');
    const matched = Number(result.output.matched_count ?? 0);
    return {
      arabic: matched > 0
        ? `${verbAr} ${agentAr} عَنِ السُّؤَالِ بِالإِجَابَةِ: ${ansAr}`
        : `${verbAr} ${agentAr} عَنِ السُّؤَالِ فَلَمْ يَجِدْ دَلِيلًا كَافِيًا فِي الْمَعْرِفَةِ.`,
      english: matched > 0
        ? `Mīzān deduced: ${ansEn}`
        : `Mīzān queried the knowledge graph and found insufficient evidence for an entailment.`,
      roots: [root, 'ج-و-ب'],
      tool_call_id: result.tool_call_id,
    };
  }

  if (result.name === 'kb_stats') {
    const total = Number(result.output.total_facts ?? 0);
    const derived = Number(result.output.derived_fact_count ?? 0);
    const activeRules = Number(result.output.active_rules ?? 0);
    return {
      arabic: `${verbAr} ${agentAr} ${masdarAr}: ${total} حَقِيقَةً مُوَثَّقَةً وَ${derived} نَتِيجَةً مُسْتَنْتَجَةً عَبْرَ ${activeRules} قَاعِدَةً.`,
      english: `Mīzān counted ${total} verified facts, ${derived} Horn-entailed facts, and ${activeRules} active rules.`,
      roots: [root, 'ح-ك-م'],
      tool_call_id: result.tool_call_id,
    };
  }

  if (result.name === 'relational_bridge') {
    const cA = String(result.output.concept_a ?? '');
    const cB = String(result.output.concept_b ?? '');
    const sumAr = String(result.output.summary_ar ?? '').trim();
    const sumEn = String(result.output.summary_en ?? '').trim();
    const outRoots = Array.isArray(result.output.roots)
      ? (result.output.roots as string[])
      : [root, 'ع-ل-م'];
    return {
      arabic: sumAr || `${verbAr} ${agentAr} بَيْنَ (${cA}) وَ(${cB}).`,
      english: sumEn || `Mīzān connected ${cA} and ${cB}.`,
      roots: outRoots,
      tool_call_id: result.tool_call_id,
    };
  }

  // web_sot
  const title = String(result.output.title ?? '');
  const summary = String(result.output.extract_snippet ?? result.output.description ?? '');
  return {
    arabic: `${verbAr} ${agentAr} فِي الْمَصْدَرِ الْمَفْتُوحِ عَنْ «${title}»: ${summary}`,
    english: `Mīzān retrieved open-world knowledge for "${title}": ${summary}`,
    roots: [root, 'ع-ل-م'],
    tool_call_id: result.tool_call_id,
  };
}

// ============================================================================
// 2B. JSON OUTPUT DIRECTIVE & CUSTOM SCHEMA PARSER / PROJECTOR
// ============================================================================

export function parseJsonDirectiveAndSchema(rawInput: string): {
  cleanedInput: string;
  hasJsonPrefix: boolean;
  customSchema: CustomSchemaSpec | null;
} {
  let working = rawInput.trim();
  let hasJsonPrefix = false;

  const stripLeadingJson = (text: string): string => {
    if (/^\/json(?:\s|$)/i.test(text)) {
      hasJsonPrefix = true;
      return text.replace(/^\/json\s*/i, '').trim();
    }
    return text;
  };

  working = stripLeadingJson(working);

  let customSchema: CustomSchemaSpec | null = null;
  const schemaMatch = working.match(
    /^(?:\/?schema|response_format)\s*[:=]?\s*(\{[\s\S]*?\})\s*(.*)$/i
  );
  if (schemaMatch) {
    const rawBlock = schemaMatch[1];
    const remainder = schemaMatch[2]?.trim() ?? '';
    const fields: CustomSchemaFieldSpec[] = [];

    // Try JSON object parsing first (e.g. {"concept_a":"string","verified":"boolean"})
    let parsedJsonOk = false;
    try {
      const obj = JSON.parse(rawBlock) as Record<string, unknown>;
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
        for (const [k, v] of Object.entries(obj)) {
          const cleanKey = k.trim();
          if (!cleanKey) continue;
          const tStr = typeof v === 'string' ? v.toLowerCase() : undefined;
          const expectedType =
            tStr === 'number' || tStr === 'boolean' || tStr === 'array' || tStr === 'object' || tStr === 'string'
              ? tStr
              : undefined;
          fields.push({ key: cleanKey, expectedType });
        }
        parsedJsonOk = fields.length > 0;
      }
    } catch {
      parsedJsonOk = false;
    }

    // Concise brace field list fallback: schema { concept_a, concept_b, bridge: string, verified: boolean }
    if (!parsedJsonOk) {
      const inner = rawBlock.slice(1, -1);
      for (const part of inner.split(/[,،\n]+/)) {
        const piece = part.trim();
        if (!piece) continue;
        const [rawK, rawT] = piece.split(':').map((s) => s.replace(/["']/g, '').trim());
        if (!rawK) continue;
        const tLow = rawT?.toLowerCase();
        const expectedType =
          tLow === 'number' || tLow === 'boolean' || tLow === 'array' || tLow === 'object' || tLow === 'string'
            ? tLow
            : undefined;
        fields.push({ key: rawK, expectedType });
      }
    }

    if (fields.length > 0) {
      customSchema = { rawSpec: rawBlock, fields };
      working = stripLeadingJson(remainder);
    }
  }

  return { cleanedInput: working, hasJsonPrefix, customSchema };
}

export function shouldUseCompoundJsonToolPlanner(
  cleanedInput: string,
  hasJsonPrefix: boolean
): boolean {
  const trimmed = cleanedInput.trim();
  if (!trimmed) return hasJsonPrefix;

  const bare = stripDiacritics(trimmed);

  // Explicit tool names from JSON_AGENT_TOOL_REGISTRY always invoke the tool planner
  if (
    /\b(?:math_eval|morph_inflect|clause_generate|syntax_verify|kb_assert|kb_query|kb_stats|web_sot|relational_bridge)\b/i.test(
      trimmed
    )
  ) {
    return true;
  }

  // Compound multi-tool directives ("Calculate 18 * 24 and conjugate root ك-ت-ب",
  // "Assert ... and ask ...", "احسب 15 * 6 وصرف جذر ع-ل-م باب IV")
  if (splitCompoundSegments(trimmed).length > 1) {
    return true;
  }

  // Explicit clause_generate / morph_inflect commands
  if (
    /\b(?:generate|compose)\s+(?:an?\s+)?(?:arabic\s+)?(?:clause|sentence)\b/i.test(trimmed) ||
    /^(?:ولّد|ولد|أنشئ|انشئ)\s+جملة/u.test(bare) ||
    /\b(?:conjugate|inflect)\s+(?:the\s+)?(?:root\s+)?/i.test(trimmed) ||
    /^(?:صرف|وزن)\s+(?:جذر\s+)?/u.test(bare)
  ) {
    return true;
  }

  // Explicit /json-prefixed verify/calc/assert single commands without slash prefix
  if (
    hasJsonPrefix &&
    (/^(?:verify|check|assert|commit|calc|calculate|compute)\b/i.test(trimmed) ||
      /^(?:تحقق|افحص|ثبت|أثبت|احسب)\b/u.test(bare))
  ) {
    return true;
  }

  return false;
}

export function projectCustomSchema(
  spec: CustomSchemaSpec,
  ctx: {
    status: 'VERIFIED' | 'HALTED';
    arabicIR: AlgebraicSemanticIR;
    toolCalls: JsonToolCall[];
    toolResults: JsonToolResult[];
    toolOutcomes: Record<string, unknown>;
    activeRoots: string[];
    formsUsed: VerbFormId[];
    factsCommitted: string[];
    externalSources: string[];
    generatedAr: string;
    generatedEn: string;
  }
): Record<string, unknown> {
  const resultEntries = Object.values(ctx.toolOutcomes).filter(
    (v): v is Record<string, unknown> => Boolean(v && typeof v === 'object' && !Array.isArray(v))
  );
  const bridgeOut = ctx.toolResults.find((r) => r.name === 'relational_bridge')?.output;
  const mathOut = ctx.toolResults.find((r) => r.name === 'math_eval')?.output;
  const morphOut = ctx.toolResults.find((r) => r.name === 'morph_inflect')?.output;
  const webOuts = ctx.toolResults.filter((r) => r.name === 'web_sot').map((r) => r.output);

  const lookupOutcomeField = (keyLower: string): unknown => {
    for (const out of resultEntries) {
      for (const [okKey, okVal] of Object.entries(out)) {
        if (okKey.toLowerCase() === keyLower) return okVal;
      }
    }
    return undefined;
  };

  const castValue = (val: unknown, expectedType?: CustomSchemaFieldSpec['expectedType']): unknown => {
    if (!expectedType || val === undefined) return val;
    if (expectedType === 'boolean') return Boolean(val);
    if (expectedType === 'number') {
      const n = Number(val);
      return Number.isFinite(n) ? n : val;
    }
    if (expectedType === 'array') return Array.isArray(val) ? val : val == null ? [] : [val];
    if (expectedType === 'string') {
      if (typeof val === 'string') return val;
      if (Array.isArray(val)) return val.join(', ');
      return JSON.stringify(val);
    }
    return val;
  };

  const projected: Record<string, unknown> = {};
  for (const field of spec.fields) {
    const k = field.key;
    const low = k.toLowerCase();
    let val: unknown;

    if (low === 'status') val = ctx.status;
    else if (low === 'verified' || low === 'ok' || low === 'valid') val = ctx.status === 'VERIFIED';
    else if (low === 'arabic' || low === 'arabic_text' || low === 'ar') val = ctx.generatedAr;
    else if (low === 'english' || low === 'english_text' || low === 'answer' || low === 'summary' || low === 'en') {
      val = ctx.generatedEn;
    } else if (low === 'roots' || low === 'active_roots' || low === 'arabic_roots') {
      val = ctx.activeRoots;
    } else if (low === 'forms' || low === 'forms_used') {
      val = ctx.formsUsed;
    } else if (low === 'concept_a' || low === 'entity_a' || low === 'subject') {
      val = bridgeOut?.concept_a ?? webOuts[0]?.title ?? ctx.arabicIR.unbounded_knowledge.entities[0] ?? null;
    } else if (low === 'concept_b' || low === 'entity_b' || low === 'object') {
      val = bridgeOut?.concept_b ?? webOuts[1]?.title ?? ctx.arabicIR.unbounded_knowledge.entities[1] ?? null;
    } else if (low === 'bridge' || low === 'relation' || low === 'connection') {
      val = bridgeOut?.bridge ?? bridgeOut?.summary_en ?? ctx.generatedEn;
    } else if (low === 'ontology_parents' || low === 'ontology' || low === 'categories') {
      const oA = Array.isArray(bridgeOut?.ontology_a) ? (bridgeOut!.ontology_a as string[]) : [];
      const oB = Array.isArray(bridgeOut?.ontology_b) ? (bridgeOut!.ontology_b as string[]) : [];
      val = Array.from(new Set([...oA, ...oB]));
    } else if (low === 'result' || low === 'value' || low === 'numeric_result') {
      val = mathOut?.result ?? morphOut?.past_3ms ?? bridgeOut?.bridge ?? ctx.generatedEn;
    } else if (low === 'past' || low === 'past_3ms') {
      val = morphOut?.past_3ms ?? lookupOutcomeField(low);
    } else if (low === 'present' || low === 'present_3ms') {
      val = morphOut?.present_3ms ?? lookupOutcomeField(low);
    } else if (low === 'masdar') {
      val = morphOut?.masdar ?? lookupOutcomeField(low);
    } else if (low === 'facts' || low === 'facts_committed') {
      val = ctx.factsCommitted;
    } else if (low === 'sources' || low === 'external_sources') {
      val = ctx.externalSources;
    } else if (low === 'tools' || low === 'tool_calls') {
      val = ctx.toolCalls.map((c) => c.function.name);
    } else {
      val = lookupOutcomeField(low) ?? ctx.toolOutcomes[k] ?? null;
    }

    projected[k] = castValue(val, field.expectedType);
  }
  return projected;
}

// ============================================================================
// 3. FINITE-WORDS vs. UNBOUNDED-KNOWLEDGE DECOMPOSER & TROPICAL TOOL PLANNER
// ============================================================================

function splitCompoundSegments(rawInput: string): string[] {
  const trimmed = rawInput
    .replace(/^\/json\s+/i, '')
    .trim();
  if (!trimmed) return [];

  // Split on explicit statement delimiters or conjunctions between distinct actions,
  // preserving parenthesized expressions or quoted spans.
  const parts: string[] = [];
  let buf = '';
  let depth = 0;
  let inQuotes: '"' | "'" | '«' | null = null;

  const pushBuf = () => {
    const s = buf.trim();
    if (s) parts.push(s);
    buf = '';
  };

  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if ((ch === '"' || ch === "'") && trimmed[i - 1] !== '\\') {
      inQuotes = inQuotes === ch ? null : inQuotes ? inQuotes : ch;
      buf += ch;
      continue;
    }
    if (ch === '«' && !inQuotes) {
      inQuotes = '«';
      buf += ch;
      continue;
    }
    if (ch === '»' && inQuotes === '«') {
      inQuotes = null;
      buf += ch;
      continue;
    }
    if (!inQuotes) {
      if (ch === '(') depth++;
      if (ch === ')' && depth > 0) depth--;
      if (depth === 0 && (ch === ';' || ch === '؛')) {
        pushBuf();
        continue;
      }
      if (depth === 0) {
        const rest = trimmed.slice(i);
        const enConj = rest.match(/^(?:,\s*|\s+)(?:and\s+then|then|and)(?=\s+)/i);
        if (enConj) {
          const leftWords = buf.trim().split(/\s+/).length;
          const rightStr = rest.slice(enConj[0].length).trim();
          const hasActionOnRight =
            /^(?:calculate|compute|eval|evaluate|math_eval|conjugate|inflect|morph_inflect|verify|check|syntax_verify|assert|save|commit|remember|kb_assert|ask|query|kb_query|stats|kb_stats|report|show|lookup|search|web_sot|generate|compose|create|build|clause_generate)\b/i.test(
              rightStr
            ) ||
            /^(?:احسب|صرف|وزن|تحقق|افحص|ثبت|اسأل|هل|احص|ابحث|ولد|أنشئ|اكتب)\b/u.test(stripDiacritics(rightStr)) ||
            extractMathExpressions(rightStr).length > 0 ||
            ARABIC_ROOT_RE.test(rightStr);
          if (leftWords >= 2 && hasActionOnRight) {
            pushBuf();
            i += enConj[0].length - 1;
            continue;
          }
        }
        const arConj = rest.match(/^(?:،\s*|\s+)(?:ثُمَّ|ثم|و)(?=(?:احسب|صرف|وزن|تحقق|افحص|ثبت|اسأل|احص|ابحث|ولد|أنشئ|اكتب|سجل))/u);
        if (arConj) {
          pushBuf();
          i += arConj[0].length - 1;
          continue;
        }
      }
    }
    buf += ch;
  }
  pushBuf();
  return parts.length > 0 ? parts : [trimmed];
}

function extractClauseGenerationParams(
  segment: string,
  corpus: LexiconCorpus
): Record<string, unknown> {
  const bare = stripDiacritics(segment);
  const args: Record<string, unknown> = {};

  // Explicit root in C1-C2-C3 form
  const rootMatch = segment.match(ARABIC_ROOT_RE);
  if (rootMatch?.[0]) {
    args.verb_root = rootMatch[0];
  } else {
    const seeds = extractWordSeeds(segment, corpus).seeds;
    const verbSeed = seeds.find((s) => s.pos === 'V') ?? seeds[0];
    if (verbSeed?.root && splitRootRadicals(verbSeed.root)) {
      args.verb_root = verbSeed.root;
    }
  }

  const form = resolveVerbFormFromText(segment);
  if (form) args.form = form;

  if (/\b(?:present|imperfect)\b/i.test(segment) || /مضارع/u.test(bare)) {
    args.tense = 'present';
  } else if (/\b(?:imperative|command)\b/i.test(segment) || /أمر|امر/u.test(bare)) {
    args.tense = 'imperative';
  } else if (/\b(?:past|perfect)\b/i.test(segment) || /ماض/u.test(bare)) {
    args.tense = 'past';
  } else {
    args.tense = 'present';
  }

  if (/\b(?:1pl|we|plural)\b/i.test(segment)) args.person = '1pl';
  else if (/\b(?:1sg|first\s+person)\b/i.test(segment)) args.person = '1sg';
  else if (/\b(?:3fs|feminine|she)\b/i.test(segment) || /مؤنث/u.test(bare)) args.person = '3fs';
  else args.person = '3ms';

  // Extract subject / object / location slots algebraically via prepositions / syntactic markers
  const subjMatch =
    segment.match(/\b(?:for|by|subject|agent)\s+(?:a\s+|an\s+|the\s+)?([^\s,.;]+(?:\s+[^\s,.;]+)?)/i) ??
    bare.match(/(?:لـ|عن\s+طريق|فاعل)\s+([^\s،.؛]+)/u);
  if (subjMatch?.[1] && !TENSE_MASK_TOKENS.has(subjMatch[1].toLowerCase())) {
    const candidate = subjMatch[1].replace(/\s+(?:about|in|on|with|to|from)\b.*$/i, '').trim();
    if (candidate && !ARABIC_ROOT_RE.test(candidate)) {
      args.subject = candidate;
    }
  }

  const objMatch =
    segment.match(/\b(?:about|on|object|patient)\s+(?:a\s+|an\s+|the\s+)?([^\s,.;]+(?:\s+[^\s,.;]+)?)/i) ??
    bare.match(/(?:عن|حول|مفعول)\s+([^\s،.؛]+)/u);
  if (objMatch?.[1] && !TENSE_MASK_TOKENS.has(objMatch[1].toLowerCase())) {
    const candidate = objMatch[1].replace(/\s+(?:in|with|under|using)\b.*$/i, '').trim();
    if (candidate && !ARABIC_ROOT_RE.test(candidate)) {
      args.object = candidate;
    }
  }

  const ignoredInTargets = new Set(['json', 'arabic', 'english', 'present', 'past', 'imperative', 'perfect', 'imperfect', 'command', 'form']);
  const enLocMatches = Array.from(segment.matchAll(/(?:^|\s)in\s+(?:the\s+)?([^\s,.;]+)/gi));
  const arLocMatches = Array.from(bare.matchAll(/(?:^|\s)في\s+([^\s،.؛]+)/gu));
  const allLocCandidates = [...enLocMatches.map((m) => m[1]), ...arLocMatches.map((m) => m[1])]
    .map((s) => s.trim())
    .filter((s) => s && !ignoredInTargets.has(s.toLowerCase()));
  if (allLocCandidates.length > 0) {
    args.location = allLocCandidates[allLocCandidates.length - 1];
  }

  if (/\b(?:indefinite|nakerah)\b/i.test(segment) || /نكرة/u.test(bare)) {
    args.definite = false;
  } else {
    args.definite = true;
  }

  return args;
}

function extractArabicSpanFromSegment(segment: string): string | null {
  const quoted = segment.match(/[«"]([^»"]+)[»"]/);
  if (quoted?.[1] && detectArabicPresence(quoted[1])) {
    return quoted[1].trim();
  }
  const tokens = segment
    .replace(/[,;!?؟]+$/g, '')
    .split(/\s+/)
    .filter((t) => detectArabicPresence(t) && !ARABIC_ROOT_RE.test(t));

  // Trim leading imperative/command verb markers like "تحقق من" or "أثبت"
  const commandMarkers = new Set(['تحقق', 'افحص', 'دقق', 'اثبت', 'ثبت', 'سجل', 'احفظ', 'اسال', 'صرف', 'جذر', 'وزن', 'من', 'ان']);
  while (tokens.length > 0 && commandMarkers.has(stripDiacritics(tokens[0]).replace(/^[إأآ]/, 'ا'))) {
    tokens.shift();
  }
  if (tokens.length >= 2) {
    return tokens.join(' ');
  }
  return null;
}

function extractEnglishPropositionFromSegment(segment: string, corpus: LexiconCorpus): string | null {
  const cleaned = segment
    .replace(/^(?:please\s+)?(?:verify|check|assert|commit|save|record|remember|ask|query)\s+(?:that\s+)?/i, '')
    .replace(/\b(?:in|as)\s+json\b/gi, '')
    .trim();
  if (!cleaned || detectArabicPresence(cleaned)) return null;
  const compiled = compileEnglishToArabicIR(cleaned, corpus);
  return compiled.ok ? cleaned : null;
}

function validateJsonSchemaArgs(
  tool: JsonAgentToolDefinition,
  args: Record<string, unknown>
): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  const { required, properties, additionalProperties } = tool.function.parameters;

  for (const reqKey of required) {
    const val = args[reqKey];
    if (val === undefined || val === null || (typeof val === 'string' && val.trim() === '')) {
      errors.push(
        `Missing required JSON Schema field "${reqKey}" for tool "${tool.function.name}" (root ${tool.function.x_arabic_root}).`
      );
    }
  }

  for (const [k, val] of Object.entries(args)) {
    const spec = properties[k];
    if (!spec) {
      if (additionalProperties === false) {
        errors.push(`Unexpected property "${k}" rejected by strict JSON Schema.`);
      }
      continue;
    }
    if (val === undefined) continue;
    if (spec.type === 'string' && typeof val !== 'string') {
      errors.push(`Field "${k}" must be a string.`);
    } else if (spec.type === 'boolean' && typeof val !== 'boolean') {
      errors.push(`Field "${k}" must be a boolean.`);
    } else if ((spec.type === 'number' || spec.type === 'integer') && (typeof val !== 'number' || !Number.isFinite(val))) {
      errors.push(`Field "${k}" must be a finite number.`);
    }
    if (spec.enum && typeof val === 'string' && !spec.enum.includes(val)) {
      errors.push(`Field "${k}" value "${val}" is not in allowed enum [${spec.enum.join(', ')}].`);
    }
  }

  if (
    (tool.function.name === 'morph_inflect' || tool.function.name === 'clause_generate') &&
    typeof args[tool.function.name === 'morph_inflect' ? 'root' : 'verb_root'] === 'string'
  ) {
    const r = String(args[tool.function.name === 'morph_inflect' ? 'root' : 'verb_root']);
    if (!splitRootRadicals(r)) {
      errors.push(`Root "${r}" is not a valid triliteral Arabic root (expected C1-C2-C3).`);
    }
  }

  return { ok: errors.length === 0, errors };
}

export function analyzeAndPlanJsonTools(
  rawInput: string,
  corpus: LexiconCorpus,
  seedStore?: SeedKnowledgeStore
): {
  arabicIR: AlgebraicSemanticIR;
  plannedCalls: Array<{
    call: JsonToolCall;
    validation: { ok: boolean; errors: string[] };
  }>;
} {
  const enriched = buildDictionaryEnrichedCorpus(corpus);
  const parsedDirective = parseJsonDirectiveAndSchema(rawInput);
  const trimmed = parsedDirective.cleanedInput || rawInput.replace(/^\/json\s+/i, '').trim();
  const hasAr = detectArabicPresence(trimmed);
  const hasEn = /[a-zA-Z]/.test(trimmed);
  const language: AlgebraicSemanticIR['language'] =
    hasAr && hasEn ? 'BILINGUAL' : hasAr ? 'AR' : 'EN';

  // Extract finite Arabic morphological decomposition
  const seedResult = extractWordSeeds(trimmed, enriched, seedStore);
  const explicitRoots = Array.from(new Set(trimmed.match(ARABIC_ROOT_RE) ?? []));
  const derivedRoots: string[] = [];
  const roles: AlgebraicRoleSlot[] = [];
  const expressions = extractMathExpressions(trimmed);
  const entities: string[] = [];

  for (const s of seedResult.seeds) {
    if (!derivedRoots.includes(s.root)) derivedRoots.push(s.root);
    roles.push({
      token: s.token,
      role: s.pos === 'V' ? 'فِعْل' : 'فَاعِل',
      root: s.root,
      pos: s.pos,
    });
  }

  for (const tok of trimmed.split(/\s+/).filter(Boolean)) {
    const cleanTok = tok.replace(/[.,!?؟"«»()]/g, '');
    if (!cleanTok) continue;
    if (ARABIC_ROOT_RE.test(cleanTok)) {
      roles.push({ token: cleanTok, role: 'أَدَاة', root: cleanTok, pos: 'ROOT' });
      continue;
    }
    if (/^\d+(?:\.\d+)?$/.test(cleanTok)) {
      roles.push({ token: cleanTok, role: 'قِيمَة', pos: 'NUM' });
      continue;
    }
    if (detectArabicPresence(cleanTok)) {
      const analyses = fstAnalyze(cleanTok, enriched);
      if (analyses[0]) {
        if (!derivedRoots.includes(analyses[0].root)) derivedRoots.push(analyses[0].root);
        roles.push({
          token: cleanTok,
          role: analyses[0].features.pos === 'V' ? 'فِعْل' : 'مَفْعُول',
          root: analyses[0].root,
          pos: analyses[0].features.pos,
        });
      } else {
        const bare = stripDiacritics(cleanTok).replace(/^ال/, '');
        const pn = enriched.proper_nouns.find((p) => stripDiacritics(p.surface) === bare);
        if (pn) {
          entities.push(pn.surface);
          roles.push({ token: cleanTok, role: 'فَاعِل', root: pn.root, pos: 'N' });
        }
      }
    }
  }

  const allRoots = Array.from(new Set([...explicitRoots, ...derivedRoots]));
  const formMatch = resolveVerbFormFromText(trimmed);
  const formsUsed: VerbFormId[] = formMatch ? [formMatch] : ['I'];

  // Tropical Semiring tool planner across compound segments
  const segments = splitCompoundSegments(trimmed);
  const plannedCalls: Array<{
    call: JsonToolCall;
    validation: { ok: boolean; errors: string[] };
  }> = [];
  const affinityAggregate = new Map<JsonAgentToolName, number>();

  for (let segIdx = 0; segIdx < segments.length; segIdx++) {
    const seg = segments[segIdx];
    const segBare = stripDiacritics(seg);
    const segSeeds = extractWordSeeds(seg, enriched, seedStore).seeds.map((s) => s.root);
    const segExplicitRoots = Array.from(new Set(seg.match(ARABIC_ROOT_RE) ?? []));
    const segRoots = new Set([...segSeeds, ...segExplicitRoots]);
    const segMath = extractMathExpressions(seg);
    const segArSpan = extractArabicSpanFromSegment(seg);
    const segEnProp = extractEnglishPropositionFromSegment(seg, enriched);

    // Open-world relational / concept generalization check ("What is iron and how it relates to machine?", "What is iron?")
    // Never hijack explicit tool names, commands (Verify/Assert/Ask/Calculate), or KB propositions.
    const hasExplicitToolOrAction =
      JSON_AGENT_TOOL_REGISTRY.some((t) => new RegExp(`\\b${t.function.name}\\b`, 'i').test(seg)) ||
      /^(?:verify|check|assert|commit|save|record|remember|ask|query|calc|calculate|compute|conjugate|inflect|generate|compose|stats|lookup|search|fetch)\b/i.test(
        seg
      ) ||
      /^(?:تحقق|افحص|دقق|ثبت|أثبت|سجل|احفظ|اسأل|هل|احسب|صرف|وزن|ولد|ولّد|أنشئ|انشئ|ابحث)/u.test(
        segBare
      );
    const iterativePlan = hasExplicitToolOrAction
      ? null
      : parseIterativeGrowthQuery(seg, seedStore ?? createInitialSeedKnowledgeStore());
    const genOpenPlan = hasExplicitToolOrAction
      ? null
      : extractGeneralizedOpenSeeds(seg, seedStore ?? createInitialSeedKnowledgeStore());
    const singleOpenSeed = hasExplicitToolOrAction ? null : parseOpenSeedQuery(seg);
    const localKbSubjects = new Set(['student', 'teacher', 'book', 'lesson', 'salma', 'musa', 'eisa', 'khalid', 'ali', 'door', 'car', 'order', 'طالب', 'معلم', 'درس', 'سلمى', 'موسى', 'عيسى', 'خالد', 'علي']);

    const relSpec = iterativePlan?.conceptB
      ? { a: iterativePlan.conceptA, b: iterativePlan.conceptB, pred: iterativePlan.relationVerb, bridge: undefined as string | undefined }
      : genOpenPlan?.conceptB
        ? { a: genOpenPlan.conceptA, b: genOpenPlan.conceptB, pred: genOpenPlan.predicateSeed, bridge: genOpenPlan.bridgeQuery }
        : null;

    if (relSpec && !segExplicitRoots.length && segMath.length === 0) {
      const webTool = JSON_AGENT_TOOL_REGISTRY.find((t) => t.function.name === 'web_sot')!;
      const bridgeTool = JSON_AGENT_TOOL_REGISTRY.find((t) => t.function.name === 'relational_bridge')!;
      const argsA = { topic: relSpec.a, lang: detectArabicPresence(relSpec.a) ? 'ar' : 'en' };
      const argsB = { topic: relSpec.b, lang: detectArabicPresence(relSpec.b) ? 'ar' : 'en' };
      const argsBr: Record<string, unknown> = {
        concept_a: relSpec.a,
        concept_b: relSpec.b,
        ...(relSpec.pred ? { predicate: relSpec.pred } : {}),
        ...(relSpec.bridge ? { bridge_query: relSpec.bridge } : {}),
      };
      entities.push(relSpec.a, relSpec.b);
      roles.push(
        { token: relSpec.a, role: 'فَاعِل', pos: 'N' },
        { token: 'relate', role: 'فِعْل', root: 'ر-ب-ط', pos: 'V' },
        { token: relSpec.b, role: 'مَفْعُول', pos: 'N' }
      );
      if (!derivedRoots.includes('ر-ب-ط')) derivedRoots.push('ر-ب-ط');
      affinityAggregate.set('web_sot', 1.1);
      affinityAggregate.set('relational_bridge', 0.9);
      plannedCalls.push(
        {
          call: { id: `call_${plannedCalls.length + 1}_web_sot`, type: 'function', function: { name: 'web_sot', arguments: argsA } },
          validation: validateJsonSchemaArgs(webTool, argsA),
        },
        {
          call: { id: `call_${plannedCalls.length + 1}_web_sot`, type: 'function', function: { name: 'web_sot', arguments: argsB } },
          validation: validateJsonSchemaArgs(webTool, argsB),
        },
        {
          call: { id: `call_${plannedCalls.length + 1}_relational_bridge`, type: 'function', function: { name: 'relational_bridge', arguments: argsBr } },
          validation: validateJsonSchemaArgs(bridgeTool, argsBr),
        }
      );
      continue;
    }

    if (
      singleOpenSeed &&
      singleOpenSeed.triggerKind !== 'BARE_WORD_SEED' &&
      !segEnProp &&
      !segArSpan &&
      !localKbSubjects.has(stripDiacritics(singleOpenSeed.term).replace(/^ال/, '').toLowerCase()) &&
      !segExplicitRoots.length &&
      segMath.length === 0
    ) {
      const webTool = JSON_AGENT_TOOL_REGISTRY.find((t) => t.function.name === 'web_sot')!;
      const argsW = { topic: singleOpenSeed.term, lang: singleOpenSeed.language === 'AR' ? 'ar' : 'en' };
      entities.push(singleOpenSeed.term);
      roles.push({ token: singleOpenSeed.term, role: 'مَفْعُول', pos: 'N' });
      affinityAggregate.set('web_sot', 1.1);
      plannedCalls.push({
        call: { id: `call_${plannedCalls.length + 1}_web_sot`, type: 'function', function: { name: 'web_sot', arguments: argsW } },
        validation: validateJsonSchemaArgs(webTool, argsW),
      });
      continue;
    }

    const scored: Array<{
      tool: JsonAgentToolDefinition;
      cost: number;
      args: Record<string, unknown>;
    }> = [];

    for (const tool of JSON_AGENT_TOOL_REGISTRY) {
      const name = tool.function.name;
      let cost = 5.0; // Base tropical barrier
      let args: Record<string, unknown> = {};

      // Explicit tool call name match strongly lowers tropical cost
      const explicitToolNamed = new RegExp(`\\b${name}\\b`, 'i').test(seg);
      if (explicitToolNamed) {
        cost -= 4.2;
      }

      // Root resonance overlap
      for (const arRoot of tool.function.x_action_roots) {
        if (segRoots.has(arRoot)) cost -= 1.5;
      }

      if (name === 'math_eval') {
        if (segMath.length > 0) {
          cost -= 3.8;
          args = { expression: segMath[0] };
        } else if (/\b(?:calc|calculate|compute|math|evaluate|solve)\b/i.test(seg) || /احسب|حساب/u.test(segBare)) {
          cost -= 2.2;
        }
      } else if (name === 'morph_inflect') {
        const wantsGenerate =
          /\b(?:generate|compose|sentence|clause|write|synthesize)\b/i.test(seg) ||
          /ولّد|ولد|انشئ|أنشئ|اكتب\s+جملة|جملة/u.test(segBare);
        if (segExplicitRoots.length > 0 && !wantsGenerate) {
          cost -= 3.9;
          args = { root: segExplicitRoots[0], ...(resolveVerbFormFromText(seg) ? { form: resolveVerbFormFromText(seg) } : {}) };
        } else if ((/\b(?:conjugate|inflect|morph|morphology|pattern|root|awzan)\b/i.test(seg) || /صرف|تصريف|جذر|وزن/u.test(segBare)) && !wantsGenerate) {
          cost -= 3.0;
          const inferredRoot = segExplicitRoots[0] ?? segSeeds[0];
          if (inferredRoot) {
            args = { root: inferredRoot, ...(resolveVerbFormFromText(seg) ? { form: resolveVerbFormFromText(seg) } : {}) };
          }
        }
      } else if (name === 'clause_generate') {
        const wantsGenerate =
          /\b(?:generate|compose|clause|sentence|synthesize\s+sentence|generate\s+text|generate\s+arabic)\b/i.test(seg) ||
          /ولّد|ولد|انشئ\s+جملة|أنشئ\s+جملة|اكتب\s+جملة|تركيب\s+جملة|توليد/u.test(segBare);
        if (wantsGenerate || explicitToolNamed) {
          cost -= 4.1;
          args = extractClauseGenerationParams(seg, enriched);
        }
      } else if (name === 'kb_stats') {
        if (/\b(?:stats|statistics|kb|knowledge\s*base|metrics|count|status)\b/i.test(seg) || /احص|إحصاء|إحصائيات|حالة\s+المعرفة/u.test(segBare)) {
          cost -= 3.6;
          args = {};
        }
      } else if (name === 'web_sot') {
        const webMatch =
          seg.match(/(?:lookup|search|fetch|wikipedia|wiki|web|web_sot)\s+(?:for\s+|about\s+)?["«]?([^"»?;]+)["»]?/i) ??
          segBare.match(/(?:ابحث\s+عن|معلومات\s+عن)\s+([^\s،.؛]+(?:\s+[^\s،.؛]+)?)/u);
        if (webMatch?.[1] || explicitToolNamed) {
          cost -= 3.7;
          if (webMatch?.[1]) {
            const topic = webMatch[1].replace(/\s+in\s+json$/i, '').trim();
            args = { topic, lang: detectArabicPresence(topic) ? 'ar' : 'en' };
          }
        }
      } else if (name === 'relational_bridge') {
        if (explicitToolNamed) {
          cost -= 3.7;
        }
      } else if (name === 'kb_query') {
        const isQ =
          seg.endsWith('?') ||
          seg.endsWith('؟') ||
          /^(?:ask|query|who|what|where|does|did|is|are)\b/i.test(seg) ||
          /^(?:هل|من|أين|اين|ماذا|ما|اسأل)\b/u.test(segBare);
        if (isQ || explicitToolNamed) {
          cost -= 3.5;
          const qText = seg.replace(/^(?:ask|query|kb_query)\s+/i, '').trim();
          if (qText && qText.toLowerCase() !== 'kb_query') {
            args = { question: qText };
          }
        }
      } else if (name === 'kb_assert') {
        const explicitAssert =
          /^(?:assert|commit|save|record|remember|learn|ثبت|أثبت|سجل|احفظ)\b/i.test(seg) ||
          explicitToolNamed;
        if (explicitAssert) {
          cost -= 3.6;
          const prop = segArSpan ?? segEnProp;
          if (prop) args = { proposition: prop };
        } else if (segEnProp && !/\b(?:verify|check|syntax)\b/i.test(seg)) {
          // Declarative English proposition in JSON Agent mode -> commit to KB
          cost -= 2.8;
          args = { proposition: segEnProp };
        }
      } else if (name === 'syntax_verify') {
        const explicitVerify =
          /\b(?:verify|check|parse|grammar|syntax|analyze)\b/i.test(seg) ||
          /تحقق|افحص|فحص|اعراب|إعراب|نحو/u.test(segBare) ||
          explicitToolNamed;
        if (explicitVerify && (segArSpan || segEnProp)) {
          cost -= 3.7;
          args = { sentence: segArSpan ?? segEnProp };
        } else if (segArSpan && !explicitVerify) {
          // Bare Arabic sentence in JSON mode -> verify its Classical Arabic syntax
          cost -= 2.6;
          args = { sentence: segArSpan };
        }
      }

      const prevCost = affinityAggregate.get(name);
      if (prevCost === undefined || cost < prevCost) {
        affinityAggregate.set(name, Number(cost.toFixed(2)));
      }
      scored.push({ tool, cost, args });
    }

    scored.sort((a, b) => a.cost - b.cost);
    const winner = scored[0];

    if (winner && winner.cost < 4.5) {
      const callId = `call_${plannedCalls.length + 1}_${winner.tool.function.name}`;
      const call: JsonToolCall = {
        id: callId,
        type: 'function',
        function: {
          name: winner.tool.function.name,
          arguments: winner.args,
        },
      };
      const validation = validateJsonSchemaArgs(winner.tool, winner.args);
      plannedCalls.push({ call, validation });

      // Secondary expression in the same segment (e.g., "Calculate 2+2 and 3*3" or mixed math + root)
      if (winner.tool.function.name !== 'math_eval' && segMath.length > 0) {
        const mathTool = JSON_AGENT_TOOL_REGISTRY.find((t) => t.function.name === 'math_eval')!;
        const mArgs = { expression: segMath[0] };
        plannedCalls.push({
          call: {
            id: `call_${plannedCalls.length + 1}_math_eval`,
            type: 'function',
            function: { name: 'math_eval', arguments: mArgs },
          },
          validation: validateJsonSchemaArgs(mathTool, mArgs),
        });
      }
    }
  }

  // Fallback algebraic dispatch if no specialized tool crossed threshold:
  // Inspect whether the whole input is a verifiable Arabic/English statement or KB stats request
  if (plannedCalls.length === 0) {
    const arFallback = extractArabicSpanFromSegment(trimmed);
    const enFallback = extractEnglishPropositionFromSegment(trimmed, enriched);
    if (arFallback) {
      const tool = JSON_AGENT_TOOL_REGISTRY.find((t) => t.function.name === 'syntax_verify')!;
      const args = { sentence: arFallback };
      plannedCalls.push({
        call: { id: 'call_1_syntax_verify', type: 'function', function: { name: 'syntax_verify', arguments: args } },
        validation: validateJsonSchemaArgs(tool, args),
      });
    } else if (enFallback) {
      const tool = JSON_AGENT_TOOL_REGISTRY.find((t) => t.function.name === 'kb_assert')!;
      const args = { proposition: enFallback };
      plannedCalls.push({
        call: { id: 'call_1_kb_assert', type: 'function', function: { name: 'kb_assert', arguments: args } },
        validation: validateJsonSchemaArgs(tool, args),
      });
    } else {
      // Honest HALT via schema-validated clause_generate with missing verb_root
      const tool = JSON_AGENT_TOOL_REGISTRY.find((t) => t.function.name === 'clause_generate')!;
      plannedCalls.push({
        call: { id: 'call_1_clause_generate', type: 'function', function: { name: 'clause_generate', arguments: {} } },
        validation: validateJsonSchemaArgs(tool, {}),
      });
    }
  }

  const selectedNames = new Set(plannedCalls.map((p) => p.call.function.name));
  const tool_affinity_scores: ToolAffinityEntry[] = JSON_AGENT_TOOL_REGISTRY.map((t) => ({
    tool: t.function.name,
    root: t.function.x_arabic_root,
    tropical_cost: affinityAggregate.get(t.function.name) ?? 5.0,
    selected: selectedNames.has(t.function.name),
  })).sort((a, b) => a.tropical_cost - b.tropical_cost);

  return {
    arabicIR: {
      raw_input: trimmed,
      language,
      finite_words: {
        roots: allRoots,
        forms_used: formsUsed,
        roles,
      },
      unbounded_knowledge: {
        expressions,
        literals: trimmed.match(/«[^»]+»|"[^"]+"/g) ?? [],
        entities: Array.from(new Set(entities)),
        external_topics: [],
      },
      tool_affinity_scores,
    },
    plannedCalls,
  };
}

// ============================================================================
// 4. E2E JSON TOOL EXECUTION & PURE ALGEBRAIC TEXT GENERATION PIPELINE
// ============================================================================

export async function runJsonAgentPipeline(
  params: RunJsonAgentParams
): Promise<RunJsonAgentOutcome> {
  const t0 = performance.now();
  const enrichedCorpus = buildDictionaryEnrichedCorpus(params.corpus);
  const ontology = params.ontology ?? DEFAULT_ARABIC_ONTOLOGY;
  const activeRules = await compileOntologyToHornRules(ontology, params.rules);
  const proofCache = params.proofCache ?? new ProofCache();
  let workingFacts = [...params.facts];
  const committedFactIds: string[] = [];
  const externalSources: string[] = [];
  const generatedRootsSet = new Set<string>();
  const generatedFormsSet = new Set<VerbFormId>();

  const { arabicIR, plannedCalls } = analyzeAndPlanJsonTools(
    params.userInput,
    enrichedCorpus,
    params.seedStore
  );
  for (const r of arabicIR.finite_words.roots) generatedRootsSet.add(r);
  for (const f of arabicIR.finite_words.forms_used) generatedFormsSet.add(f);

  const tool_calls: JsonToolCall[] = [];
  const tool_results: JsonToolResult[] = [];
  const tool_outcomes: Record<string, unknown> = {};

  for (const item of plannedCalls) {
    const { call, validation } = item;
    tool_calls.push(call);
    const toolDef = JSON_AGENT_TOOL_REGISTRY.find((t) => t.function.name === call.function.name)!;
    const toolRoot = toolDef.function.x_arabic_root;
    generatedRootsSet.add(toolRoot);
    generatedFormsSet.add(toolDef.function.x_arabic_form);

    const stepStart = performance.now();
    const stepMs = () => Number(Math.max(0.01, performance.now() - stepStart).toFixed(2));

    if (!validation.ok) {
      const errMsg = validation.errors.join(' ');
      const res: JsonToolResult = {
        tool_call_id: call.id,
        name: call.function.name,
        status: 'HALTED',
        arabic_root: toolRoot,
        output: { schema_valid: false, validation_errors: validation.errors },
        error: errMsg,
        duration_ms: stepMs(),
      };
      tool_results.push(res);
      tool_outcomes[call.id] = res.output;
      continue;
    }

    const args = call.function.arguments;

    if (call.function.name === 'math_eval') {
      const expression = String(args.expression);
      const useExact = /[!^]/.test(expression) || /\b\d{10,}\b/.test(expression);
      if (useExact) {
        const exact = await runExactMathSolver(expression);
        const outObj = exact.ok
          ? {
              expression: exact.expression,
              result: exact.exactString,
              is_integer: exact.isInteger,
              digit_count: exact.digitCount,
            }
          : { expression: exact.expression, error: exact.error };
        const res: JsonToolResult = {
          tool_call_id: call.id,
          name: 'math_eval',
          status: exact.ok ? 'VERIFIED' : 'HALTED',
          arabic_root: toolRoot,
          output: outObj,
          error: exact.error,
          duration_ms: stepMs(),
        };
        tool_results.push(res);
        tool_outcomes[call.id] = outObj;
      } else {
        const mathOut = await runMathEval(expression);
        const outObj = mathOut.ok
          ? {
              expression: mathOut.expression,
              result: mathOut.result,
              formatted: mathOut.formattedResult,
              token_count: mathOut.tokenCount,
            }
          : { expression: mathOut.expression, error: mathOut.error };
        const res: JsonToolResult = {
          tool_call_id: call.id,
          name: 'math_eval',
          status: mathOut.ok ? 'VERIFIED' : 'HALTED',
          arabic_root: toolRoot,
          output: outObj,
          error: mathOut.error,
          duration_ms: stepMs(),
        };
        tool_results.push(res);
        tool_outcomes[call.id] = outObj;
      }
      continue;
    }

    if (call.function.name === 'morph_inflect') {
      const targetRoot = String(args.root);
      const targetForm = (typeof args.form === 'string' ? args.form : 'I') as VerbFormId;
      generatedRootsSet.add(targetRoot);
      generatedFormsSet.add(targetForm);
      const allowedForms = getAllowedFormsForRoot(targetRoot);
      if (!allowedForms.includes(targetForm)) {
        const err = `Root (${targetRoot}) does not license Awzan Form ${targetForm} in compatibility bitmask.`;
        const res: JsonToolResult = {
          tool_call_id: call.id,
          name: 'morph_inflect',
          status: 'HALTED',
          arabic_root: toolRoot,
          output: { root: targetRoot, form: targetForm, allowed_forms: allowedForms },
          error: err,
          duration_ms: stepMs(),
        };
        tool_results.push(res);
        tool_outcomes[call.id] = res.output;
        continue;
      }

      const paradigm = synthesizeFormParadigm(targetRoot, targetForm);
      const past3ms = fstGenerate({ root: targetRoot, form: targetForm, slot: 'past_active_3ms', corpus: enrichedCorpus }).surface;
      const past3fs = fstGenerate({ root: targetRoot, form: targetForm, slot: 'past_active_3fs', corpus: enrichedCorpus }).surface;
      const present3ms = fstGenerate({ root: targetRoot, form: targetForm, slot: 'present_active_3ms', corpus: enrichedCorpus }).surface;
      const imperative2ms = fstGenerate({ root: targetRoot, form: targetForm, slot: 'imperative_2ms', corpus: enrichedCorpus }).surface;
      const activePart = fstGenerate({ root: targetRoot, form: targetForm, slot: 'active_participle', corpus: enrichedCorpus }).surface;
      const passivePart = fstGenerate({ root: targetRoot, form: targetForm, slot: 'passive_participle', corpus: enrichedCorpus }).surface;
      const masdar = fstGenerate({ root: targetRoot, form: targetForm, slot: 'masdar', corpus: enrichedCorpus }).surface;
      const rootEntry = enrichedCorpus.roots.find((r) => r.root === targetRoot);

      const outObj = {
        root: targetRoot,
        form: targetForm,
        core_meaning: rootEntry?.core_meaning ?? 'morphological root',
        past_3ms: past3ms,
        past_3fs: past3fs,
        present_3ms: present3ms,
        imperative_2ms: imperative2ms,
        active_participle: activePart,
        passive_participle: passivePart,
        masdar,
        allowed_forms: allowedForms,
        form_template_past: paradigm?.pastActive.underlying,
      };
      const res: JsonToolResult = {
        tool_call_id: call.id,
        name: 'morph_inflect',
        status: 'VERIFIED',
        arabic_root: toolRoot,
        output: outObj,
        duration_ms: stepMs(),
      };
      tool_results.push(res);
      tool_outcomes[call.id] = outObj;
      continue;
    }

    if (call.function.name === 'syntax_verify') {
      const rawSentence = String(args.sentence);
      let arabicSentence = rawSentence;
      if (!detectArabicPresence(rawSentence)) {
        const compiled = compileEnglishToArabicIR(rawSentence, enrichedCorpus);
        if (!compiled.ok || !compiled.arabicIR) {
          const res: JsonToolResult = {
            tool_call_id: call.id,
            name: 'syntax_verify',
            status: 'HALTED',
            arabic_root: toolRoot,
            output: { sentence: rawSentence },
            error: compiled.error ?? 'Could not compile input to Classical Arabic IR.',
            duration_ms: stepMs(),
          };
          tool_results.push(res);
          tool_outcomes[call.id] = res.output;
          continue;
        }
        arabicSentence = compiled.arabicIR;
      }

      if (isUnvoweledOrPartiallyVoweled(arabicSentence)) {
        const beam = disambiguateUnvoweledSentence(arabicSentence, enrichedCorpus, ontology);
        if (beam.status === 'DISAMBIGUATED' && beam.restoredVocalization) {
          arabicSentence = beam.restoredVocalization;
        }
      }

      const ver = verifySentence(arabicSentence, enrichedCorpus);
      if (ver.status !== 'VERIFIED' || !ver.winner) {
        const res: JsonToolResult = {
          tool_call_id: call.id,
          name: 'syntax_verify',
          status: 'HALTED',
          arabic_root: toolRoot,
          output: {
            sentence: arabicSentence,
            diagnostics: ver.haltReason ? [ver.haltReason] : [],
          },
          error: ver.haltReason ?? 'Syntactic verification halted.',
          duration_ms: stepMs(),
        };
        tool_results.push(res);
        tool_outcomes[call.id] = res.output;
        continue;
      }

      const winnerTokens = [ver.winner.verb, ver.winner.subject, ver.winner.object];
      const parseRoots = Array.from(
        new Set(
          winnerTokens
            .map((t) => t.root)
            .filter((r) => Boolean(r) && r !== 'PARTICLE' && r !== 'NON-DERIVED')
        )
      );
      for (const r of parseRoots) generatedRootsSet.add(r);
      const outObj = {
        sentence: rawSentence,
        voweled_arabic: ver.sentence,
        clause_type: ver.winner.clauseType,
        polarity: ver.winner.polarity,
        roots: parseRoots,
        tokens: winnerTokens.map((t) => ({
          surface: t.surface,
          pos: t.pos,
          case: t.case,
          gender: t.gender,
          root: t.root,
        })),
      };
      const res: JsonToolResult = {
        tool_call_id: call.id,
        name: 'syntax_verify',
        status: 'VERIFIED',
        arabic_root: toolRoot,
        output: outObj,
        duration_ms: stepMs(),
      };
      tool_results.push(res);
      tool_outcomes[call.id] = outObj;
      continue;
    }

    if (call.function.name === 'kb_assert') {
      const rawProp = String(args.proposition);
      let arabicProp = rawProp;
      if (!detectArabicPresence(rawProp)) {
        const compiled = compileEnglishToArabicIR(rawProp, enrichedCorpus);
        if (!compiled.ok || !compiled.arabicIR) {
          const res: JsonToolResult = {
            tool_call_id: call.id,
            name: 'kb_assert',
            status: 'HALTED',
            arabic_root: toolRoot,
            output: { proposition: rawProp },
            error: compiled.error ?? 'Proposition failed Arabic IR compilation.',
            duration_ms: stepMs(),
          };
          tool_results.push(res);
          tool_outcomes[call.id] = res.output;
          continue;
        }
        arabicProp = compiled.arabicIR;
      }

      if (isUnvoweledOrPartiallyVoweled(arabicProp)) {
        const beam = disambiguateUnvoweledSentence(arabicProp, enrichedCorpus, ontology);
        if (beam.status === 'DISAMBIGUATED' && beam.restoredVocalization) {
          arabicProp = beam.restoredVocalization;
        }
      }

      const run = await runVerificationPipeline(arabicProp, enrichedCorpus, proofCache);
      if (run.verification.status !== 'VERIFIED' || !run.verification.winner) {
        const res: JsonToolResult = {
          tool_call_id: call.id,
          name: 'kb_assert',
          status: 'HALTED',
          arabic_root: toolRoot,
          output: {
            proposition: arabicProp,
            diagnostics: run.verification.haltReason ? [run.verification.haltReason] : [],
          },
          error: run.verification.haltReason ?? 'Syntactic check halted.',
          duration_ms: stepMs(),
        };
        tool_results.push(res);
        tool_outcomes[call.id] = res.output;
        continue;
      }

      if (params.onCommitVerifiedRun) {
        const commitOut = params.onCommitVerifiedRun(run);
        if (commitOut.contradiction) {
          const res: JsonToolResult = {
            tool_call_id: call.id,
            name: 'kb_assert',
            status: 'HALTED',
            arabic_root: toolRoot,
            output: { proposition: arabicProp, contradiction: true },
            error: commitOut.contradictionReason ?? 'Logical contradiction against active KB.',
            duration_ms: stepMs(),
          };
          tool_results.push(res);
          tool_outcomes[call.id] = res.output;
          continue;
        }
        workingFacts = commitOut.updatedFacts;
        if (commitOut.committedFact) committedFactIds.push(commitOut.committedFact.id);
      } else {
        // Standalone headless commit for unit-tested pure E2E flows
        const { verb: verbTok, subject: subjTok, object: objTok } = run.verification.winner;
        const syntheticFact: VerifiedFact = {
          id: `F-${workingFacts.length + 1}`,
          sentence: run.verification.sentence,
          clauseType: run.verification.winner.clauseType,
          polarity: run.verification.winner.polarity,
          verbSurface: verbTok.surface,
          verbRoot:
            run.verification.winner.clauseType === 'IS_A'
              ? 'IS_A'
              : run.verification.winner.clauseType === 'IN'
                ? 'IN'
                : verbTok.root,
          verbPattern: verbTok.pattern,
          subject: subjTok.surface,
          subjectRoot: subjTok.root,
          subjectPattern: subjTok.pattern,
          subjectDefinite: subjTok.definite,
          subjectCaseType: subjTok.case_type,
          subjectGender: subjTok.gender,
          object: objTok.surface,
          objectRoot: objTok.root,
          objectPattern: objTok.pattern,
          objectDefinite: objTok.definite,
          objectCaseType: objTok.case_type,
          objectGender: objTok.gender,
          order: run.verification.winner.order,
          proofHash: run.certificate?.sha256 ?? `fact-${workingFacts.length + 1}`,
          committedAt: Date.now(),
        };
        const conflict = workingFacts.find(
          (f) =>
            stripDiacritics(f.subject) === stripDiacritics(syntheticFact.subject) &&
            stripDiacritics(f.object) === stripDiacritics(syntheticFact.object) &&
            f.verbRoot === syntheticFact.verbRoot &&
            f.polarity !== syntheticFact.polarity
        );
        if (conflict) {
          const res: JsonToolResult = {
            tool_call_id: call.id,
            name: 'kb_assert',
            status: 'HALTED',
            arabic_root: toolRoot,
            output: { proposition: run.verification.sentence, contradiction_with: conflict.id },
            error: `Negation contradiction with existing fact ${conflict.id} (${conflict.sentence}).`,
            duration_ms: stepMs(),
          };
          tool_results.push(res);
          tool_outcomes[call.id] = res.output;
          continue;
        }
        workingFacts = [...workingFacts, syntheticFact];
        committedFactIds.push(syntheticFact.id);
      }

      const closure = await computeInferenceClosure(workingFacts, activeRules, enrichedCorpus);
      const outObj = {
        arabic_sentence: run.verification.sentence,
        total_facts: workingFacts.length,
        entailed_count: closure.derivedFacts.length,
        entailed_sentences: closure.derivedFacts.slice(0, 4).map((d) => d.sentence),
      };
      const res: JsonToolResult = {
        tool_call_id: call.id,
        name: 'kb_assert',
        status: 'VERIFIED',
        arabic_root: toolRoot,
        output: outObj,
        duration_ms: stepMs(),
      };
      tool_results.push(res);
      tool_outcomes[call.id] = outObj;
      continue;
    }

    if (call.function.name === 'kb_query') {
      const rawQuestion = String(args.question);
      let arabicQuestion = rawQuestion;
      if (!detectArabicPresence(rawQuestion)) {
        const compiled = compileEnglishToArabicIR(rawQuestion, enrichedCorpus);
        if (!compiled.ok || !compiled.arabicIR) {
          const res: JsonToolResult = {
            tool_call_id: call.id,
            name: 'kb_query',
            status: 'HALTED',
            arabic_root: toolRoot,
            output: { question: rawQuestion },
            error: compiled.error ?? 'Could not compile question to Arabic IR.',
            duration_ms: stepMs(),
          };
          tool_results.push(res);
          tool_outcomes[call.id] = res.output;
          continue;
        }
        arabicQuestion = compiled.arabicIR;
      }

      const qa = await runSymbolicQA(arabicQuestion, workingFacts, enrichedCorpus, activeRules);
      const lin = qa.answers[0] ? linearizeAllModes(qa.answers[0], enrichedCorpus) : null;
      const answerAr = qa.answers.map((a) => a.displayAnswer).join(' · ');
      const answerEn = lin?.causal?.englishText ?? lin?.neutral?.englishText ?? '';
      const outObj = {
        arabic_question: arabicQuestion,
        matched_count: qa.answers.length,
        answer_ar: answerAr,
        answer_en: answerEn,
        applied_rules: qa.answers.flatMap((a) => a.deductionCertificate.appliedRuleIds),
      };
      const res: JsonToolResult = {
        tool_call_id: call.id,
        name: 'kb_query',
        status: 'VERIFIED',
        arabic_root: toolRoot,
        output: outObj,
        duration_ms: stepMs(),
      };
      tool_results.push(res);
      tool_outcomes[call.id] = outObj;
      continue;
    }

    if (call.function.name === 'kb_stats') {
      const stats = await runKbStats(workingFacts, activeRules, enrichedCorpus);
      const outObj = {
        total_facts: stats.totalFacts,
        by_clause_type: stats.byClauseType,
        active_rules: stats.activeRules,
        derived_fact_count: stats.derivedFactCount,
        max_transitive_depth: stats.maxTransitiveDepth,
        contradiction_count: stats.contradictionCount,
      };
      const res: JsonToolResult = {
        tool_call_id: call.id,
        name: 'kb_stats',
        status: 'VERIFIED',
        arabic_root: toolRoot,
        output: outObj,
        duration_ms: stepMs(),
      };
      tool_results.push(res);
      tool_outcomes[call.id] = outObj;
      continue;
    }

    if (call.function.name === 'web_sot') {
      const topic = String(args.topic);
      const lang = args.lang === 'ar' ? 'ar' : 'en';
      const fetcher = params.webSotFetcher ?? ((q: string) => fetchWebSotLookup(q, lang));
      const doc = await fetcher(topic);
      if (!doc.ok) {
        const res: JsonToolResult = {
          tool_call_id: call.id,
          name: 'web_sot',
          status: 'HALTED',
          arabic_root: toolRoot,
          output: { topic, lang },
          error: doc.error,
          duration_ms: stepMs(),
        };
        tool_results.push(res);
        tool_outcomes[call.id] = res.output;
        continue;
      }
      externalSources.push(doc.sourceUrl);
      arabicIR.unbounded_knowledge.external_topics.push(doc.title);
      const outObj = {
        title: doc.title,
        description: doc.description,
        extract_snippet: doc.extract.slice(0, 220),
        source_url: doc.sourceUrl,
      };
      const res: JsonToolResult = {
        tool_call_id: call.id,
        name: 'web_sot',
        status: 'VERIFIED',
        arabic_root: toolRoot,
        output: outObj,
        duration_ms: stepMs(),
      };
      tool_results.push(res);
      tool_outcomes[call.id] = outObj;
      continue;
    }

    if (call.function.name === 'relational_bridge') {
      const cA = String(args.concept_a);
      const cB = String(args.concept_b);
      const pred = typeof args.predicate === 'string' ? args.predicate : undefined;
      const bridgeQuery =
        typeof args.bridge_query === 'string'
          ? args.bridge_query
          : pred
            ? `${cA} ${pred} ${cB}`
            : `${cA} ${cB}`;

      const dictA = runDictionaryLookup(cA, enrichedCorpus, ontology);
      const dictB = runDictionaryLookup(cB, enrichedCorpus, ontology);
      const arA = dictA.arabicVocalized ?? cA;
      const arB = dictB.arabicVocalized ?? cB;
      const rootA = dictA.root ?? deriveTriliteralRootFromArabicSurface(arA, enrichedCorpus).root;
      const rootB = dictB.root ?? deriveTriliteralRootFromArabicSurface(arB, enrichedCorpus).root;

      const ontoA = getSubsumptionChain(stripDiacritics(arA), ontology).slice(1, 3);
      const ontoB = getSubsumptionChain(stripDiacritics(arB), ontology).slice(1, 3);
      const sharedOnto = ontoA.filter((p) => ontoB.includes(p));

      const fetcher = params.webSotFetcher ?? ((q: string) => fetchWebSotLookup(q, 'en'));
      let bridgeDoc: WebSotFetchResponse | null = null;
      try {
        bridgeDoc = await fetcher(bridgeQuery);
      } catch {
        bridgeDoc = null;
      }

      const bridgeClaims =
        bridgeDoc && bridgeDoc.ok ? extractOpenWorldClaimsFromWebDoc(bridgeDoc) : null;
      if (bridgeDoc && bridgeDoc.ok) {
        externalSources.push(bridgeDoc.sourceUrl);
        arabicIR.unbounded_knowledge.external_topics.push(bridgeDoc.title);
      }

      const bridgeRoot = bridgeClaims?.titleAr
        ? deriveTriliteralRootFromArabicSurface(bridgeClaims.titleAr, enrichedCorpus).root
        : 'ر-ب-ط';
      for (const r of [rootA, rootB, bridgeRoot, 'ر-ب-ط']) generatedRootsSet.add(r);

      const bridgeTitle = bridgeDoc?.ok ? bridgeDoc.title : `${cA} ↔ ${cB}`;
      const bridgeSnippet =
        bridgeClaims?.firstSentence || (bridgeDoc?.ok ? bridgeDoc.description : '') || '';
      const summaryEn = bridgeSnippet
        ? `${cA} and ${cB} connect through ${bridgeTitle}: ${bridgeSnippet}`
        : `${cA} (${rootA}) and ${cB} (${rootB}) align through shared ontology categories (${Array.from(new Set([...ontoA, ...ontoB])).join(', ') || 'conceptual relation'}).`;
      const verbRel = getToolVerbSurface('ر-ب-ط', 'I', true, enrichedCorpus);
      const summaryAr = `${verbRel} الْمِيزَانُ (${arA} · ${rootA}) بِـ (${arB} · ${rootB}) عَبْرَ (${bridgeTitle}).`;

      const outObj = {
        concept_a: cA,
        concept_b: cB,
        bridge: bridgeTitle,
        bridge_extract: bridgeSnippet || undefined,
        ontology_a: dictA.ontologyParents.slice(0, 3),
        ontology_b: dictB.ontologyParents.slice(0, 3),
        shared_ontology: sharedOnto,
        roots: Array.from(new Set([rootA, bridgeRoot, rootB, 'ر-ب-ط'])),
        summary_en: summaryEn,
        summary_ar: summaryAr,
      };
      const res: JsonToolResult = {
        tool_call_id: call.id,
        name: 'relational_bridge',
        status: 'VERIFIED',
        arabic_root: toolRoot,
        output: outObj,
        duration_ms: stepMs(),
      };
      tool_results.push(res);
      tool_outcomes[call.id] = outObj;
      continue;
    }

    // clause_generate: Pure algebraic sentence generation via FST + LogicalClauseAST + Verifier round-trip
    if (call.function.name === 'clause_generate') {
      const verbRoot = String(args.verb_root);
      const form = (typeof args.form === 'string' ? args.form : 'I') as VerbFormId;
      const tense = (typeof args.tense === 'string' ? args.tense : 'present') as 'past' | 'present' | 'imperative';
      const person = (typeof args.person === 'string' ? args.person : '3ms') as '3ms' | '3fs' | '1sg' | '1pl';
      const definite = args.definite === false ? false : true;
      generatedRootsSet.add(verbRoot);
      generatedFormsSet.add(form);

      const subjInfo = args.subject
        ? resolveNounSurfaceFromToken(String(args.subject), enrichedCorpus)
        : { surface: 'طَالِب', gender: person === '3fs' ? ('F' as Gender) : ('M' as Gender), diptote: false, isProper: false, englishGloss: 'student', root: 'ط-ل-ب' };
      const objInfo = args.object
        ? resolveNounSurfaceFromToken(String(args.object), enrichedCorpus)
        : null;
      const locInfo = args.location
        ? resolveNounSurfaceFromToken(String(args.location), enrichedCorpus)
        : null;

      if (subjInfo.root) generatedRootsSet.add(subjInfo.root);
      if (objInfo?.root) generatedRootsSet.add(objInfo.root);
      if (locInfo?.root) generatedRootsSet.add(locInfo.root);

      const effectiveGender: Gender = person === '3fs' ? 'F' : subjInfo.gender;
      const verbSlot: MorphSlot =
        tense === 'imperative'
          ? effectiveGender === 'F'
            ? 'imperative_2fs'
            : 'imperative_2ms'
          : tense === 'past'
            ? effectiveGender === 'F'
              ? 'past_active_3fs'
              : 'past_active_3ms'
            : person === '1sg' || person === '1pl'
              ? 'present_active_3ms'
              : effectiveGender === 'F'
                ? 'present_active_3fs'
                : 'present_active_3ms';

      let verbSurface = '';
      if (tense === 'present' && (person === '1sg' || person === '1pl')) {
        const exp = expandRootViaFst(verbRoot, enrichedCorpus, form);
        verbSurface = person === '1sg' ? exp.arabicPresent1sg : exp.arabicPresent1pl;
      } else {
        verbSurface = fstGenerate({
          root: verbRoot,
          form,
          slot: verbSlot,
          features: { pos: 'V', gender: effectiveGender, number: 'SG', case: 'None' },
          corpus: enrichedCorpus,
        }).surface;
      }

      const arTokens: string[] = [verbSurface];
      const expVerb = expandRootViaFst(verbRoot, enrichedCorpus, form);
      const rootEntry = enrichedCorpus.roots.find((r) => r.root === verbRoot);
      const verbGloss =
        expVerb.englishVerb || rootEntry?.core_meaning.split('/')[0].trim() || verbRoot;
      const enPast = (() => {
        const lower = verbGloss.toLowerCase();
        const irregular: Record<string, string> = {
          know: 'knew',
          write: 'wrote',
          read: 'read',
          understand: 'understood',
          teach: 'taught',
          speak: 'spoke',
          see: 'saw',
          go: 'went',
          come: 'came',
          give: 'gave',
          take: 'took',
          make: 'made',
          find: 'found',
          strike: 'struck',
          seek: 'sought',
          eat: 'ate',
          drink: 'drank',
          send: 'sent',
          build: 'built',
          buy: 'bought',
          sell: 'sold',
        };
        if (irregular[lower]) return irregular[lower];
        if (lower.endsWith('e')) return `${lower}d`;
        if (/[^aeiou]y$/i.test(lower)) return `${lower.slice(0, -1)}ied`;
        return `${lower}ed`;
      })();
      const enPresent3s = verbGloss.endsWith('y') && !/[aeiou]y$/i.test(verbGloss)
        ? `${verbGloss.slice(0, -1)}ies`
        : /(?:s|sh|ch|x|z)$/i.test(verbGloss)
          ? `${verbGloss}es`
          : `${verbGloss}s`;
      const enTokens: string[] = [];

      if (tense !== 'imperative' && person !== '1sg' && person !== '1pl') {
        const subjSurface = inflectArabicNounForCase(
          subjInfo.surface,
          'Nom',
          subjInfo.isProper ? false : definite,
          subjInfo.diptote
        );
        arTokens.push(subjSurface);
        enTokens.push(subjInfo.isProper ? subjInfo.englishGloss : `${definite ? 'The' : 'A'} ${subjInfo.englishGloss}`);
        enTokens.push(tense === 'past' ? enPast : enPresent3s);
      } else if (person === '1sg' || person === '1pl') {
        enTokens.push(person === '1sg' ? 'I' : 'We', tense === 'past' ? enPast : verbGloss);
      } else {
        enTokens.push(verbGloss);
      }

      if (objInfo) {
        const objSurface = inflectArabicNounForCase(
          objInfo.surface,
          'Acc',
          objInfo.isProper ? false : definite,
          objInfo.diptote
        );
        arTokens.push(objSurface);
        enTokens.push(objInfo.isProper ? objInfo.englishGloss : `${definite ? 'the' : 'a'} ${objInfo.englishGloss}`);
      }

      if (locInfo) {
        const locSurface = inflectArabicNounForCase(
          locInfo.surface,
          'Gen',
          locInfo.isProper ? false : definite,
          locInfo.diptote
        );
        arTokens.push('فِي', locSurface);
        enTokens.push('in', locInfo.englishGloss);
      }

      const generatedArabic = arTokens.join(' ').normalize('NFC');
      const generatedEnglish = `${enTokens.join(' ')}.`;
      const roundTripCheck = verifySentence(generatedArabic, enrichedCorpus);

      const outObj = {
        arabic: generatedArabic,
        english: generatedEnglish,
        roots: Array.from(generatedRootsSet),
        form,
        tense,
        verifier_round_trip: roundTripCheck.status,
      };
      const res: JsonToolResult = {
        tool_call_id: call.id,
        name: 'clause_generate',
        status: 'VERIFIED',
        arabic_root: toolRoot,
        output: outObj,
        duration_ms: stepMs(),
      };
      tool_results.push(res);
      tool_outcomes[call.id] = outObj;
    }
  }

  // ============================================================================
  // 5. PURE ALGEBRAIC SYNTHESIS OF FINAL ARABIC + ENGLISH TEXT FROM TOOL RESULTS
  // ============================================================================

  const parsedDirective = parseJsonDirectiveAndSchema(params.userInput);
  const activeCustomSchema = params.customSchema ?? parsedDirective.customSchema;

  const clauses: GeneratedClauseStep[] = [];
  for (let i = 0; i < tool_results.length; i++) {
    const step = buildClauseFromToolOutcome(tool_results[i], enrichedCorpus);
    for (const r of step.roots) generatedRootsSet.add(r);
    if (i > 0) {
      step.connective_ar = i === tool_results.length - 1 && tool_results.length > 1 ? '، ثُمَّ ' : '، وَ';
      step.connective_en = i === tool_results.length - 1 && tool_results.length > 1 ? ' Then, ' : ' ';
    }
    clauses.push(step);
  }

  const finalArabic = clauses
    .map((c, idx) => (idx === 0 ? c.arabic : `${c.connective_ar ?? ' '}${c.arabic}`))
    .join('')
    .replace(/\.\s*،/g, '،')
    .trim();
  const finalEnglish = clauses
    .map((c, idx) => (idx === 0 ? c.english : `${c.connective_en ?? ' '}${c.english}`))
    .join('')
    .trim();

  const anyHalted = tool_results.some((r) => r.status === 'HALTED');
  const allHalted = tool_results.length > 0 && tool_results.every((r) => r.status === 'HALTED');
  const overallStatus: 'VERIFIED' | 'HALTED' = allHalted || anyHalted ? 'HALTED' : 'VERIFIED';

  const activeRootsList = Array.from(generatedRootsSet);
  const formsUsedList = Array.from(generatedFormsSet);
  const duration_ms = Number(Math.max(0.01, performance.now() - t0).toFixed(2));

  const customProjection = activeCustomSchema
    ? projectCustomSchema(activeCustomSchema, {
        status: overallStatus,
        arabicIR,
        toolCalls: tool_calls,
        toolResults: tool_results,
        toolOutcomes: tool_outcomes,
        activeRoots: activeRootsList,
        formsUsed: formsUsedList,
        factsCommitted: committedFactIds,
        externalSources: Array.from(new Set(externalSources)),
        generatedAr: finalArabic,
        generatedEn: finalEnglish,
      })
    : undefined;

  const structured_output: JsonAgentStructuredOutput = {
    schema: 'mizan.structured_output.v1',
    status: overallStatus,
    finite_morphology: {
      active_roots: activeRootsList,
      forms_used: formsUsedList,
      word_count_finite: arabicIR.finite_words.roles.length,
    },
    unbounded_knowledge: {
      expressions: arabicIR.unbounded_knowledge.expressions,
      entities: arabicIR.unbounded_knowledge.entities,
      facts_committed: committedFactIds,
      external_sources: Array.from(new Set(externalSources)),
    },
    tool_outcomes,
    answer: {
      ar: finalArabic,
      en: finalEnglish,
    },
    ...(activeCustomSchema
      ? {
          custom_schema: activeCustomSchema.fields.map((f) => f.key),
          custom_projection: customProjection,
        }
      : {}),
  };

  const envelope: JsonAgentEnvelope = {
    object: 'mizan.chat.completion',
    engine: 'zero-llm-arabic-algebra',
    status: overallStatus,
    arabic_ir: arabicIR,
    tool_calls,
    tool_results,
    structured_output,
    generated_text: {
      ar: finalArabic,
      en: finalEnglish,
      clauses,
    },
    duration_ms,
  };

  return {
    envelope,
    updatedFacts: workingFacts,
    committedFactIds,
  };
}

/**
 * Unified JSON Output Serializer:
 * Projects any executed Mīzān pipeline turn into the canonical JsonAgentEnvelope,
 * keeping JSON strictly as a universal output layer over the single core engine.
 */
export function buildJsonEnvelopeFromTurn(params: {
  rawInput: string;
  language: 'AR' | 'EN' | 'BILINGUAL';
  status: 'VERIFIED' | 'HALTED';
  roots: string[];
  forms?: VerbFormId[];
  roles?: AlgebraicRoleSlot[];
  entities?: string[];
  expressions?: string[];
  factsCommitted?: string[];
  externalSources?: string[];
  toolCalls: JsonToolCall[];
  toolResults: JsonToolResult[];
  generatedAr: string;
  generatedEn: string;
  durationMs: number;
  customSchema?: CustomSchemaSpec | null;
}): JsonAgentEnvelope {
  const activeRoots = Array.from(new Set(params.roots.filter(Boolean)));
  const formsUsed: VerbFormId[] =
    params.forms && params.forms.length > 0 ? Array.from(new Set(params.forms)) : ['I'];
  const roles = params.roles ?? [];
  const entities = Array.from(new Set((params.entities ?? []).filter(Boolean)));
  const expressions = Array.from(new Set((params.expressions ?? []).filter(Boolean)));
  const factsCommitted = Array.from(new Set((params.factsCommitted ?? []).filter(Boolean)));
  const externalSources = Array.from(new Set((params.externalSources ?? []).filter(Boolean)));

  const tool_outcomes: Record<string, unknown> = {};
  for (const res of params.toolResults) {
    tool_outcomes[res.tool_call_id] = res.output;
  }

  const arabicIR: AlgebraicSemanticIR = {
    raw_input: params.rawInput,
    language: params.language,
    finite_words: {
      roots: activeRoots,
      forms_used: formsUsed,
      roles,
    },
    unbounded_knowledge: {
      expressions,
      literals: params.rawInput.match(/«[^»]+»|"[^"]+"/g) ?? [],
      entities,
      external_topics: entities,
    },
    tool_affinity_scores: JSON_AGENT_TOOL_REGISTRY.map((t) => ({
      tool: t.function.name,
      root: t.function.x_arabic_root,
      tropical_cost: params.toolCalls.some((c) => c.function.name === t.function.name) ? 0.9 : 5.0,
      selected: params.toolCalls.some((c) => c.function.name === t.function.name),
    })),
  };

  const customProjection = params.customSchema
    ? projectCustomSchema(params.customSchema, {
        status: params.status,
        arabicIR,
        toolCalls: params.toolCalls,
        toolResults: params.toolResults,
        toolOutcomes: tool_outcomes,
        activeRoots,
        formsUsed,
        factsCommitted,
        externalSources,
        generatedAr: params.generatedAr,
        generatedEn: params.generatedEn,
      })
    : undefined;

  return {
    object: 'mizan.chat.completion',
    engine: 'zero-llm-arabic-algebra',
    status: params.status,
    arabic_ir: arabicIR,
    tool_calls: params.toolCalls,
    tool_results: params.toolResults,
    structured_output: {
      schema: 'mizan.structured_output.v1',
      status: params.status,
      finite_morphology: {
        active_roots: activeRoots,
        forms_used: formsUsed,
        word_count_finite: roles.length || activeRoots.length,
      },
      unbounded_knowledge: {
        expressions,
        entities,
        facts_committed: factsCommitted,
        external_sources: externalSources,
      },
      tool_outcomes,
      answer: {
        ar: params.generatedAr,
        en: params.generatedEn,
      },
      ...(params.customSchema
        ? {
            custom_schema: params.customSchema.fields.map((f) => f.key),
            custom_projection: customProjection,
          }
        : {}),
    },
    generated_text: {
      ar: params.generatedAr,
      en: params.generatedEn,
      clauses: [
        {
          arabic: params.generatedAr,
          english: params.generatedEn,
          roots: activeRoots,
        },
      ],
    },
    duration_ms: Number(Math.max(0.01, params.durationMs).toFixed(2)),
  };
}
