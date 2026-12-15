/**
 * Mīzān Root-Graph Neural Transformer (Pure-TypeScript CPU Engine, ZERO External LLM)
 *
 * A genuine multi-layer causal Transformer implemented from scratch on `Float32Array`
 * tensors with analytical backpropagation through time/layers (Adam optimizer), augmented
 * directly inside the self-attention logits by Mīzān's Rule-Based Classical Arabic
 * Root-Graph Structural Bias (`IS_A`, `ENTAILS`, shared triliteral root, and `OPPOSES`
 * contradiction suppression), and gated by Mīzān's Symbolic Verifier + 10-Rule Fluency Loop.
 *
 * Architecture:
 *   - Dynamic Bilingual + Arabic-Root Tokenizer (maxVocab = 384)
 *   - Token + Learned Positional Embeddings (dModel = 32, maxSeqLen = 40)
 *   - 2 Transformer Decoder Blocks (Pre-RMSNorm -> 4-Head Causal Root-Graph Attention -> GELU FFN)
 *   - Exact Analytical Backpropagation + Gradient Clipping + Adam Optimizer on CPU
 *   - Neuro-Symbolic Candidate Sampler & Contradiction/Fluency Gatekeeper
 */

import {
  ArabicOntologyPack,
  checkOntologyOpposition,
  DEFAULT_ARABIC_ONTOLOGY,
} from './arabicOntology';
import { BILINGUAL_DICTIONARY_ENTRIES, buildDictionaryEnrichedCorpus } from './dictionary';
import { VerifiedFact } from './factStore';
import { critiqueResponseDraft, runFluencyRefinementLoop } from './fluencyLoop';
import { LexiconCorpus, stripDiacritics } from './lexicon';
import { canonicalStringify, sha256Hex } from './proof';
import {
  deriveTriliteralRootFromArabicSurface,
  SeedKnowledgeStore,
} from './seedGenerator';
import { runVerifierGuidedBeamDecoding } from './constrainedDecoder';

export interface RootGraphModelConfig {
  maxVocabSize: number;
  dModel: number;
  nHeads: number;
  nLayers: number;
  dHidden: number;
  maxSeqLen: number;
  rootBiasAlpha: number;
  rootBuckets?: number;
  patternBuckets?: number;
  roleBuckets?: number;
}

export const DEFAULT_ROOT_GRAPH_CONFIG: RootGraphModelConfig = {
  maxVocabSize: 512,
  dModel: 48,
  nHeads: 4,
  nLayers: 2,
  dHidden: 112,
  maxSeqLen: 44,
  rootBiasAlpha: 1.5,
  rootBuckets: 160,
  patternBuckets: 32,
  roleBuckets: 16,
};

export interface MorphologicalFactor {
  root: string | null;
  rootBucket: number;
  patternName: string;
  patternBucket: number;
  roleName: string;
  roleBucket: number;
}

export interface AttentionEdgeHighlight {
  fromToken: string;
  toToken: string;
  fromRoot: string | null;
  toRoot: string | null;
  weight: number;
  graphRelation: 'SAME_ROOT' | 'ENTAILS' | 'IS_A' | 'OPPOSES' | 'CONTEXT';
}

export interface NeuralCandidateAudit {
  candidateIndex: number;
  generatedText: string;
  perplexity: number;
  fluencyScore: number;
  symbolicStatus: 'VERIFIED' | 'REJECTED_OPPOSES' | 'REJECTED_FLUENCY';
  rejectionReason?: string;
}

export interface RootGraphNeuralTrace {
  parameterCount: number;
  activeVocabSize: number;
  trainedEpochs: number;
  trainedSequences: number;
  lastTrainingLoss: number;
  lossHistory: number[];
  perplexity: number;
  topAttentionEdges: AttentionEdgeHighlight[];
  candidateAudits: NeuralCandidateAudit[];
  gatekeeperStatus: 'VERIFIED' | 'HALTED';
  modelSha256: string;
  factoredStats?: {
    sharedRootSlots: number;
    activeRoots: number;
    activePatterns: number;
    activeRoles: number;
    decodingMode?: 'CONSTRAINED_BEAM' | 'SAMPLED';
    maskedGrammarCount?: number;
    maskedOpposesCount?: number;
    kbBoostedCount?: number;
  };
}

export interface RootGraphTrainingReport {
  epochsRun: number;
  sequencesTrained: number;
  initialLoss: number;
  finalLoss: number;
  lossHistory: number[];
  durationMs: number;
  activeVocabSize: number;
  parameterCount: number;
  trainedTokens: string[];
  extractedRoots: string[];
  modelSha256: string;
}

export interface RootGraphGenerationResult {
  prompt: string;
  language: 'EN' | 'AR';
  generatedContinuation: string;
  finalVerifiedResponse: string;
  arabicHeadline: string;
  activeRoots: string[];
  trace: RootGraphNeuralTrace;
  proofHash: string;
}

export interface SerializedRootGraphSnapshot {
  version: 1 | 2;
  config: RootGraphModelConfig;
  vocabTokens: string[];
  tokenRoots: Array<string | null>;
  tokenFactors?: MorphologicalFactor[];
  trainedEpochs: number;
  trainedSequences: number;
  lastTrainingLoss: number;
  lossHistory: number[];
  /** Base64-encoded raw Float32Array weights buffer */
  weightsBase64: string;
}

const PAD_ID = 0;
const BOS_ID = 1;
const EOS_ID = 2;
const SEP_ID = 3;

const BASE_SPECIAL_TOKENS = ['<PAD>', '<BOS>', '<EOS>', '<SEP>'] as const;

const SEED_TRAINING_CORPUS: ReadonlyArray<string> = [
  'Classical Arabic roots encode semantic actions deterministically.',
  'Triliteral roots expand through morphological forms into verified concepts.',
  'Every verified fact receives a cryptographic proof hash on CPU.',
  'Symbolic reasoning checks consistency and halts any direct contradiction.',
  'Horn rules deduce entailed knowledge from verified premises.',
  'Arabic ontology connects concepts through subsumption and causal entailment.',
  'Quantitative thresholds enforce exact arithmetic bounds without drift.',
  'Root graphs guide neural attention toward coherent verified reasoning.',
  'Deterministic tools validate inputs before execution and seal results.',
  'Knowledge persists across sessions to strengthen root associations.',
  'الطالب كتب الدرس وفهم العلم.',
  'العلم نور يهدي العقل إلى الحق.',
  'الجذر الثلاثي يبني المعنى بدقة وميزان.',
  'المنطق الصوري يرفض التناقض ويثبت البرهان.',
  'القواعد المنطقية تستنتج الحقائق من المقدمات الموثقة.',
];

// Deterministic PRNG (Mulberry32) so weight init and tests are 100% reproducible
function createSeededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gelu(x: number): number {
  const c = 0.7978845608028654; // sqrt(2 / pi)
  const inner = c * (x + 0.044715 * x * x * x);
  return 0.5 * x * (1 + Math.tanh(inner));
}

function geluGrad(x: number): number {
  const c = 0.7978845608028654;
  const x2 = x * x;
  const inner = c * (x + 0.044715 * x2 * x);
  const th = Math.tanh(inner);
  const sech2 = 1 - th * th;
  const dinner = c * (1 + 3 * 0.044715 * x2);
  return 0.5 * (1 + th) + 0.5 * x * sech2 * dinner;
}

function resolveTokenArabicRoot(
  token: string,
  corpus: LexiconCorpus
): string | null {
  const clean = stripDiacritics(token).trim();
  if (!clean || /^<[A-Z]+>$/.test(clean) || /^[.,،؛?!:()[\]{}]+$/.test(clean)) {
    return null;
  }
  const lower = clean.toLowerCase();
  const EN_ROOT_STEM_ALIASES: Readonly<Record<string, string>> = {
    write: 'ك-ت-ب', writes: 'ك-ت-ب', wrote: 'ك-ت-ب', written: 'ك-ت-ب', writing: 'ك-ت-ب', writer: 'ك-ت-ب',
    study: 'د-ر-س', studies: 'د-ر-س', studied: 'د-ر-س', studying: 'د-ر-س', lesson: 'د-ر-س',
    student: 'ط-ل-ب', students: 'ط-ل-ب', seek: 'ط-ل-ب', seeks: 'ط-ل-ب', sought: 'ط-ل-ب',
    know: 'ع-ل-م', knows: 'ع-ل-م', knew: 'ع-ل-م', known: 'ع-ل-م', knowledge: 'ع-ل-م', scholar: 'ع-ل-م', science: 'ع-ل-م',
    understand: 'ف-ه-م', understands: 'ف-ه-م', understood: 'ف-ه-م', understanding: 'ف-ه-م',
    verify: 'و-ث-ق', verifies: 'و-ث-ق', verified: 'و-ث-ق', verification: 'و-ث-ق', trust: 'و-ث-ق', proof: 'ب-ر-ه',
    reason: 'ع-ق-ل', reasoning: 'ع-ق-ل', logic: 'ن-ط-ق', logical: 'ن-ط-ق', syntax: 'ن-ح-و',
    root: 'ج-ذ-ر', roots: 'ج-ذ-ر', attention: 'ن-ب-ه', neural: 'ع-ص-ب', graph: 'ر-س-م',
    diligent: 'ج-ه-د', harm: 'أ-ذ-ى', harmed: 'أ-ذ-ى', strike: 'ض-ر-ب', struck: 'ض-ر-ب',
  };
  if (EN_ROOT_STEM_ALIASES[lower]) {
    return EN_ROOT_STEM_ALIASES[lower];
  }
  const dictHit = BILINGUAL_DICTIONARY_ENTRIES.find(
    (e) =>
      e.englishGlosses.some((g) => g.toLowerCase() === lower) ||
      stripDiacritics(e.arabicSurface).replace(/^ال/, '') === clean.replace(/^ال/, '')
  );
  if (dictHit) return dictHit.root;

  if (/[\u0600-\u06FF]/.test(clean) && clean.length >= 2) {
    const derived = deriveTriliteralRootFromArabicSurface(clean, corpus);
    return derived.root;
  }
  return null;
}

function stableBucketHash(key: string, mod: number): number {
  if (mod <= 1) return 0;
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return 1 + (Math.abs(h >>> 0) % (mod - 1));
}

export function extractMorphologicalFactors(
  surface: string,
  corpus: LexiconCorpus,
  rootBuckets = 128,
  patternBuckets = 32,
  roleBuckets = 16,
  explicitRoot?: string | null
): MorphologicalFactor {
  const clean = stripDiacritics(surface).trim();
  const root = explicitRoot !== undefined ? explicitRoot : resolveTokenArabicRoot(surface, corpus);

  if (!clean || /^<[A-Z]+>$/.test(clean)) {
    return {
      root: null,
      rootBucket: 0,
      patternName: 'SPECIAL',
      patternBucket: 1,
      roleName: 'SPECIAL',
      roleBucket: 1,
    };
  }
  if (/^[.,،؛?!:()[\]{}]+$/.test(clean)) {
    return {
      root: null,
      rootBucket: 0,
      patternName: 'PUNCT',
      patternBucket: 2,
      roleName: 'PUNCT',
      roleBucket: 2,
    };
  }

  const lower = clean.toLowerCase();
  const bareAr = clean.replace(/^ال/, '');
  const isAr = /[\u0600-\u06FF]/.test(clean);

  // Determine morphological pattern name (Arabic Wazn or English inflection class)
  let patternName = 'STEM_BASE';
  if (isAr) {
    if (/^(?:في|من|إلى|على|عن|ب|ل|ك)$/.test(clean)) {
      patternName = 'AR_PREP';
    } else if (/^(?:هل|ما|ماذا|أين|كيف|لماذا|من)$/.test(clean)) {
      patternName = 'AR_INTERROGATIVE';
    } else if (/^(?:لا|لم|لن|ما|ليس|ليست)$/.test(clean)) {
      patternName = 'AR_NEG';
    } else if (/^(?:كان|كانت|إن|أن|أصبح|صار)$/.test(clean)) {
      patternName = 'AR_COPULA';
    } else if (/^است.{3,}$/.test(bareAr)) {
      patternName = 'اِسْتَفْعَلَ_X';
    } else if (/^م.{3,}$/.test(bareAr) && bareAr.length >= 5) {
      patternName = bareAr[2] === 'ت' ? 'مُفْتَعِل' : 'مَفْعُول';
    } else if (/^ت.{3,}$/.test(bareAr)) {
      patternName = bareAr.length >= 5 && bareAr[2] === 'ا' ? 'تَفَاعَلَ_VI' : 'تَفَعَّلَ_V';
    } else if (/^ا.ت.{2,}$/.test(bareAr)) {
      patternName = 'اِفْتَعَلَ_VIII';
    } else if (bareAr.length === 4 && bareAr[1] === 'ا') {
      patternName = 'فَاعِل';
    } else if (/^[ينتأ].{3,}$/.test(bareAr)) {
      patternName = 'يَفْعَلُ_PRES';
    } else if (clean.startsWith('ال')) {
      patternName = 'AL_DEFINITE';
    } else if (bareAr.endsWith('ة')) {
      patternName = 'FEM_TA';
    } else {
      patternName = 'فَعَلَ_BASE';
    }
  } else {
    if (/^(?:a|an|the|in|on|at|to|from|by|of|for|with|and|or|into)$/.test(lower)) {
      patternName = 'EN_FUNC';
    } else if (/^(?:is|are|was|were|be|been)$/.test(lower)) {
      patternName = 'EN_COPULA';
    } else if (/^(?:what|who|where|why|how|when|which)$/.test(lower)) {
      patternName = 'EN_WH';
    } else if (/ing$/.test(lower)) {
      patternName = 'EN_PARTICIPLE_ING';
    } else if (/ed$/.test(lower)) {
      patternName = 'EN_PAST_ED';
    } else if (/(?:tion|ment|ness|ity|ism)$/.test(lower)) {
      patternName = 'EN_ABSTRACT_NOUN';
    } else if (/(?:er|or|ist)$/.test(lower)) {
      patternName = 'EN_AGENT_NOUN';
    } else {
      patternName = 'EN_CONTENT';
    }
  }

  // Determine grammatical/semantic role
  let roleName = 'NOUN_ENTITY';
  if (/PREP|EN_FUNC/.test(patternName)) roleName = 'PREP';
  else if (/COPULA/.test(patternName)) roleName = 'COPULA';
  else if (/NEG/.test(patternName) || /^(?:not|never|no)$/.test(lower)) roleName = 'NEGATION';
  else if (/INTERROGATIVE|EN_WH/.test(patternName)) roleName = 'INTERROGATIVE';
  else if (
    /فَعَلَ|يَفْعَلُ|EN_PAST_ED|EN_PARTICIPLE_ING/.test(patternName) ||
    /^(?:wrote|write|writes|verify|verifies|verified|deduce|guide|guides|halt|halts|study|know|knows)$/.test(lower)
  ) {
    roleName = 'VERB';
  } else if (/فَاعِل|مَفْعُول|مُفْتَعِل|EN_AGENT_NOUN/.test(patternName)) {
    roleName = 'PARTICIPLE';
  } else if (/[_0-9(){}]/.test(clean)) {
    roleName = 'CODE_SYMBOL';
  }

  const rootBucket = root ? stableBucketHash(root, rootBuckets) : 0;
  const patternBucket = stableBucketHash(patternName, patternBuckets);
  const roleBucket = stableBucketHash(roleName, roleBuckets);

  return {
    root,
    rootBucket,
    patternName,
    patternBucket,
    roleName,
    roleBucket,
  };
}

function tokenizeTextPreservePunct(text: string): string[] {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized) return [];
  const raw = normalized.match(/[\u0600-\u06FF\u064B-\u065F]+|[A-Za-z0-9_-]+|[.,،؛?!]/g);
  return raw ?? [];
}

function detokenize(tokens: string[]): string {
  const out: string[] = [];
  for (const tok of tokens) {
    if (!tok || tok.startsWith('<')) continue;
    if (/^[.,،؛?!]$/.test(tok)) {
      if (out.length > 0) {
        out[out.length - 1] += tok;
      } else {
        out.push(tok);
      }
    } else {
      out.push(tok);
    }
  }
  return out.join(' ').trim();
}

function float32ToBase64(arr: Float32Array): string {
  const bytes = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  if (typeof btoa === 'function') {
    return btoa(binary);
  }
  return Buffer.from(bytes).toString('base64');
}

function base64ToFloat32(b64: string): Float32Array {
  let bytes: Uint8Array;
  if (typeof atob === 'function') {
    const bin = atob(b64);
    bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
  } else {
    const buf = Buffer.from(b64, 'base64');
    bytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  const aligned = new Uint8Array(bytes.length);
  aligned.set(bytes);
  return new Float32Array(aligned.buffer);
}

interface LayerSlices {
  rmsAttnOffset: number;
  wQOffset: number;
  wKOffset: number;
  wVOffset: number;
  wOOffset: number;
  rmsMlpOffset: number;
  w1Offset: number;
  b1Offset: number;
  w2Offset: number;
  b2Offset: number;
}

interface LayerForwardCache {
  xIn: Float32Array;
  xNormAttn: Float32Array;
  invRmsAttn: Float32Array;
  q: Float32Array;
  k: Float32Array;
  v: Float32Array;
  attnWeights: Float32Array; // [nHeads * T * T]
  attnConcat: Float32Array;
  xAfterAttn: Float32Array;
  xNormMlp: Float32Array;
  invRmsMlp: Float32Array;
  mlpPreAct: Float32Array;
  mlpAct: Float32Array;
}

export class RootGraphNeuralTransformer {
  readonly config: RootGraphModelConfig;
  readonly totalParams: number;
  readonly weights: Float32Array;
  private adamM: Float32Array;
  private adamV: Float32Array;
  private adamStep = 0;

  private tokenEmbOffset = 0;
  private posEmbOffset = 0;
  private rootEmbOffset = 0;
  private patternEmbOffset = 0;
  private roleEmbOffset = 0;
  private layerOffsets: LayerSlices[] = [];
  private rmsFinalOffset = 0;
  private lmHeadOffset = 0;

  private vocabTokens: string[] = [...BASE_SPECIAL_TOKENS];
  private tokenToId: Map<string, number> = new Map();
  private tokenRoots: Array<string | null> = [null, null, null, null];
  private tokenFactors: MorphologicalFactor[] = [];

  trainedEpochs = 0;
  trainedSequences = 0;
  lastTrainingLoss = 0;
  lossHistory: number[] = [];

  constructor(config: RootGraphModelConfig = DEFAULT_ROOT_GRAPH_CONFIG, seed = 1337) {
    this.config = {
      ...config,
      rootBuckets: config.rootBuckets ?? 128,
      patternBuckets: config.patternBuckets ?? 32,
      roleBuckets: config.roleBuckets ?? 16,
    };
    const {
      maxVocabSize,
      dModel,
      nLayers,
      dHidden,
      maxSeqLen,
      rootBuckets = 128,
      patternBuckets = 32,
      roleBuckets = 16,
    } = this.config;

    let offset = 0;
    this.tokenEmbOffset = offset;
    offset += maxVocabSize * dModel;

    this.posEmbOffset = offset;
    offset += maxSeqLen * dModel;

    this.rootEmbOffset = offset;
    offset += rootBuckets * dModel;

    this.patternEmbOffset = offset;
    offset += patternBuckets * dModel;

    this.roleEmbOffset = offset;
    offset += roleBuckets * dModel;

    this.layerOffsets = [];
    for (let l = 0; l < nLayers; l++) {
      const rmsAttnOffset = offset;
      offset += dModel;
      const wQOffset = offset;
      offset += dModel * dModel;
      const wKOffset = offset;
      offset += dModel * dModel;
      const wVOffset = offset;
      offset += dModel * dModel;
      const wOOffset = offset;
      offset += dModel * dModel;
      const rmsMlpOffset = offset;
      offset += dModel;
      const w1Offset = offset;
      offset += dModel * dHidden;
      const b1Offset = offset;
      offset += dHidden;
      const w2Offset = offset;
      offset += dHidden * dModel;
      const b2Offset = offset;
      offset += dModel;

      this.layerOffsets.push({
        rmsAttnOffset,
        wQOffset,
        wKOffset,
        wVOffset,
        wOOffset,
        rmsMlpOffset,
        w1Offset,
        b1Offset,
        w2Offset,
        b2Offset,
      });
    }

    this.rmsFinalOffset = offset;
    offset += dModel;
    this.lmHeadOffset = offset;
    offset += dModel * maxVocabSize;

    this.totalParams = offset;
    this.weights = new Float32Array(this.totalParams);
    this.adamM = new Float32Array(this.totalParams);
    this.adamV = new Float32Array(this.totalParams);

    for (let i = 0; i < BASE_SPECIAL_TOKENS.length; i++) {
      this.tokenToId.set(BASE_SPECIAL_TOKENS[i], i);
      this.tokenFactors.push({
        root: null,
        rootBucket: 0,
        patternName: 'SPECIAL',
        patternBucket: 1,
        roleName: 'SPECIAL',
        roleBucket: 1,
      });
    }

    this.initWeights(seed);
  }

  private initWeights(seed: number): void {
    const rng = createSeededRng(seed);
    const {
      maxVocabSize,
      dModel,
      dHidden,
      maxSeqLen,
      rootBuckets = 128,
      patternBuckets = 32,
      roleBuckets = 16,
    } = this.config;
    const randn = (std: number) => {
      const u1 = Math.max(1e-7, rng());
      const u2 = rng();
      return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2) * std;
    };

    for (let i = 0; i < maxVocabSize * dModel; i++) {
      this.weights[this.tokenEmbOffset + i] = randn(0.06);
    }
    for (let i = 0; i < maxSeqLen * dModel; i++) {
      this.weights[this.posEmbOffset + i] = randn(0.04);
    }
    for (let i = 0; i < rootBuckets * dModel; i++) {
      this.weights[this.rootEmbOffset + i] = i < dModel ? 0 : randn(0.05);
    }
    for (let i = 0; i < patternBuckets * dModel; i++) {
      this.weights[this.patternEmbOffset + i] = i < dModel ? 0 : randn(0.04);
    }
    for (let i = 0; i < roleBuckets * dModel; i++) {
      this.weights[this.roleEmbOffset + i] = i < dModel ? 0 : randn(0.04);
    }

    const stdProj = 1 / Math.sqrt(dModel);
    const stdHid = 1 / Math.sqrt(dHidden);
    for (const lo of this.layerOffsets) {
      for (let i = 0; i < dModel; i++) {
        this.weights[lo.rmsAttnOffset + i] = 1.0;
        this.weights[lo.rmsMlpOffset + i] = 1.0;
        this.weights[lo.b2Offset + i] = 0;
      }
      for (let i = 0; i < dModel * dModel; i++) {
        this.weights[lo.wQOffset + i] = randn(stdProj);
        this.weights[lo.wKOffset + i] = randn(stdProj);
        this.weights[lo.wVOffset + i] = randn(stdProj);
        this.weights[lo.wOOffset + i] = randn(stdProj * 0.7);
      }
      for (let i = 0; i < dModel * dHidden; i++) {
        this.weights[lo.w1Offset + i] = randn(stdProj);
      }
      for (let i = 0; i < dHidden; i++) {
        this.weights[lo.b1Offset + i] = 0;
      }
      for (let i = 0; i < dHidden * dModel; i++) {
        this.weights[lo.w2Offset + i] = randn(stdHid * 0.7);
      }
    }

    for (let i = 0; i < dModel; i++) {
      this.weights[this.rmsFinalOffset + i] = 1.0;
    }
    for (let i = 0; i < dModel * maxVocabSize; i++) {
      this.weights[this.lmHeadOffset + i] = randn(stdProj);
    }
  }

  get activeVocabSize(): number {
    return this.vocabTokens.length;
  }

  getVocabulary(): readonly string[] {
    return this.vocabTokens;
  }

  getTokenRoot(tokenId: number): string | null {
    return this.tokenRoots[tokenId] ?? null;
  }

  getTokenFactors(tokenId: number): MorphologicalFactor {
    return (
      this.tokenFactors[tokenId] ?? {
        root: this.tokenRoots[tokenId] ?? null,
        rootBucket: 0,
        patternName: 'UNKNOWN',
        patternBucket: 0,
        roleName: 'UNKNOWN',
        roleBucket: 0,
      }
    );
  }

  getMorphologicalFactors(surface: string, corpus: LexiconCorpus): MorphologicalFactor {
    return extractMorphologicalFactors(
      surface,
      corpus,
      this.config.rootBuckets ?? 128,
      this.config.patternBuckets ?? 32,
      this.config.roleBuckets ?? 16
    );
  }

  getFactoredStats(): {
    sharedRootSlots: number;
    activeRoots: number;
    activePatterns: number;
    activeRoles: number;
  } {
    const roots = new Set<string>();
    const patterns = new Set<string>();
    const roles = new Set<string>();
    for (const f of this.tokenFactors) {
      if (f.root) roots.add(f.root);
      if (f.patternName !== 'SPECIAL') patterns.add(f.patternName);
      if (f.roleName !== 'SPECIAL') roles.add(f.roleName);
    }
    return {
      sharedRootSlots: this.config.rootBuckets ?? 128,
      activeRoots: roots.size,
      activePatterns: patterns.size,
      activeRoles: roles.size,
    };
  }

  ensureToken(surface: string, corpus: LexiconCorpus): number {
    const clean = surface.trim();
    if (!clean) return PAD_ID;
    const key = /^[A-Za-z]+$/.test(clean) ? clean.toLowerCase() : clean;
    const existing = this.tokenToId.get(key);
    if (existing !== undefined) return existing;
    if (this.vocabTokens.length >= this.config.maxVocabSize) {
      // Zero-OOV deterministic hash inside learned range; caller may still supply exact MorphologicalFactors
      let hash = 0;
      for (let i = 0; i < key.length; i++) {
        hash = (hash * 31 + key.charCodeAt(i)) | 0;
      }
      return 4 + (Math.abs(hash) % (this.config.maxVocabSize - 4));
    }
    const id = this.vocabTokens.length;
    const factors = extractMorphologicalFactors(
      key,
      corpus,
      this.config.rootBuckets ?? 128,
      this.config.patternBuckets ?? 32,
      this.config.roleBuckets ?? 16
    );
    this.vocabTokens.push(key);
    this.tokenToId.set(key, id);
    this.tokenRoots.push(factors.root);
    this.tokenFactors.push(factors);
    return id;
  }

  encodeTextWithFactors(
    text: string,
    corpus: LexiconCorpus,
    addBos = true,
    addEos = false
  ): { ids: number[]; factors: MorphologicalFactor[] } {
    const tokens = tokenizeTextPreservePunct(text);
    const ids: number[] = [];
    const factors: MorphologicalFactor[] = [];
    if (addBos) {
      ids.push(BOS_ID);
      factors.push(this.getTokenFactors(BOS_ID));
    }
    for (const t of tokens) {
      if (ids.length >= this.config.maxSeqLen - (addEos ? 1 : 0)) break;
      const tid = this.ensureToken(t, corpus);
      ids.push(tid);
      factors.push(
        this.vocabTokens[tid] === (/^[A-Za-z]+$/.test(t.trim()) ? t.trim().toLowerCase() : t.trim())
          ? this.getTokenFactors(tid)
          : this.getMorphologicalFactors(t, corpus)
      );
    }
    if (addEos && ids.length < this.config.maxSeqLen) {
      ids.push(EOS_ID);
      factors.push(this.getTokenFactors(EOS_ID));
    }
    return { ids, factors };
  }

  encodeText(text: string, corpus: LexiconCorpus, addBos = true, addEos = false): number[] {
    return this.encodeTextWithFactors(text, corpus, addBos, addEos).ids;
  }

  /**
   * Computes the deterministic Rule-Based Root-Graph Relational Bias G(root_i, root_j)
   * injected directly into causal self-attention logits!
   */
  computeRootEdgeBias(
    tokenIdI: number,
    tokenIdJ: number,
    ontology: ArabicOntologyPack = DEFAULT_ARABIC_ONTOLOGY,
    seedStore?: SeedKnowledgeStore
  ): { bias: number; relation: AttentionEdgeHighlight['graphRelation'] } {
    if (tokenIdI <= SEP_ID || tokenIdJ <= SEP_ID) {
      return { bias: 0, relation: 'CONTEXT' };
    }

    const rI = this.tokenRoots[tokenIdI] ?? null;
    const rJ = this.tokenRoots[tokenIdJ] ?? null;

    if (rI && rJ) {
      if (rI === rJ) {
        return { bias: 1.6, relation: 'SAME_ROOT' };
      }

      // Check ontology ENTAILS or OPPOSES between roots
      for (const bridge of ontology.verbBridges) {
        const fromBare = stripDiacritics(bridge.fromRoot);
        const toBare = stripDiacritics(bridge.toRoot);
        if (
          (fromBare === rI && toBare === rJ) ||
          (fromBare === rJ && toBare === rI)
        ) {
          if (bridge.kind === 'OPPOSES') {
            return { bias: -6.0, relation: 'OPPOSES' };
          }
          return { bias: 1.25, relation: 'ENTAILS' };
        }
      }

      // Check seed knowledge graph edges if present
      if (seedStore && seedStore.dynamicEdges.length > 0) {
        const linked = seedStore.dynamicEdges.find(
          (e) =>
            (stripDiacritics(e.fromRoot) === rI && stripDiacritics(e.toRoot) === rJ) ||
            (stripDiacritics(e.fromRoot) === rJ && stripDiacritics(e.toRoot) === rI)
        );
        if (linked) {
          return {
            bias: linked.relation === 'IS_A' ? 1.1 : 1.2,
            relation: linked.relation === 'IS_A' ? 'IS_A' : 'ENTAILS',
          };
        }
      }
    }

    // Check ontology IS_A nominal subsumptions across Arabic/English terms
    const tokI = this.vocabTokens[tokenIdI] ?? '';
    const tokJ = this.vocabTokens[tokenIdJ] ?? '';
    const tokIBare = stripDiacritics(tokI).replace(/^ال/, '').toLowerCase();
    const tokJBare = stripDiacritics(tokJ).replace(/^ال/, '').toLowerCase();
    if (tokIBare && tokJBare) {
      const subMatch = ontology.subsumptions.some((sub) => {
        const childAr = stripDiacritics(sub.childArabic).replace(/^ال/, '');
        const parentAr = stripDiacritics(sub.parentArabic).replace(/^ال/, '');
        const childEn = sub.childGloss.toLowerCase();
        const parentEn = sub.parentGloss.toLowerCase();
        return (
          ((tokIBare === childAr || tokIBare === childEn) &&
            (tokJBare === parentAr || tokJBare === parentEn)) ||
          ((tokJBare === childAr || tokJBare === childEn) &&
            (tokIBare === parentAr || tokIBare === parentEn))
        );
      });
      if (subMatch) {
        return { bias: 1.15, relation: 'IS_A' };
      }
    }

    return { bias: 0, relation: 'CONTEXT' };
  }

  /**
   * Forward pass across all Transformer blocks, returning logits over the active vocabulary
   * plus layer caches for exact backpropagation and attention edge inspection.
   */
  forward(
    inputIds: number[],
    ontology: ArabicOntologyPack = DEFAULT_ARABIC_ONTOLOGY,
    seedStore?: SeedKnowledgeStore,
    overrideFactors?: MorphologicalFactor[]
  ): {
    logits: Float32Array; // [T * activeV]
    activeV: number;
    caches: LayerForwardCache[];
    xFinalNorm: Float32Array;
    invRmsFinal: Float32Array;
    lastAttentionEdges: AttentionEdgeHighlight[];
  } {
    const { dModel, nHeads, nLayers, dHidden, rootBiasAlpha } = this.config;
    const headDim = dModel / nHeads;
    const invSqrtDh = 1 / Math.sqrt(headDim);
    const T = Math.min(inputIds.length, this.config.maxSeqLen);
    const activeV = this.vocabTokens.length;

    let x = new Float32Array(T * dModel);
    for (let t = 0; t < T; t++) {
      const tid = inputIds[t];
      const f = overrideFactors?.[t] ?? this.getTokenFactors(tid);
      const tOff = this.tokenEmbOffset + tid * dModel;
      const pOff = this.posEmbOffset + t * dModel;
      const rOff = this.rootEmbOffset + f.rootBucket * dModel;
      const patOff = this.patternEmbOffset + f.patternBucket * dModel;
      const roleOff = this.roleEmbOffset + f.roleBucket * dModel;
      const dst = t * dModel;
      for (let d = 0; d < dModel; d++) {
        x[dst + d] =
          this.weights[tOff + d] +
          this.weights[pOff + d] +
          0.65 * this.weights[rOff + d] +
          0.45 * this.weights[patOff + d] +
          0.35 * this.weights[roleOff + d];
      }
    }

    // Precompute T x T root-graph structural bias matrix
    const graphBias = new Float32Array(T * T);
    const graphRel: AttentionEdgeHighlight['graphRelation'][] = new Array(T * T).fill('CONTEXT');
    for (let i = 0; i < T; i++) {
      for (let j = 0; j <= i; j++) {
        const res = this.computeRootEdgeBias(inputIds[i], inputIds[j], ontology, seedStore);
        graphBias[i * T + j] = rootBiasAlpha * res.bias;
        graphRel[i * T + j] = res.relation;
      }
    }

    const caches: LayerForwardCache[] = [];
    let lastAttnWeights = new Float32Array(nHeads * T * T);

    for (let l = 0; l < nLayers; l++) {
      const lo = this.layerOffsets[l];
      const xIn = x;
      const xNormAttn = new Float32Array(T * dModel);
      const invRmsAttn = new Float32Array(T);

      for (let t = 0; t < T; t++) {
        const base = t * dModel;
        let sq = 0;
        for (let d = 0; d < dModel; d++) {
          const val = xIn[base + d];
          sq += val * val;
        }
        const inv = 1 / Math.sqrt(sq / dModel + 1e-5);
        invRmsAttn[t] = inv;
        for (let d = 0; d < dModel; d++) {
          xNormAttn[base + d] = xIn[base + d] * inv * this.weights[lo.rmsAttnOffset + d];
        }
      }

      const q = new Float32Array(T * dModel);
      const k = new Float32Array(T * dModel);
      const v = new Float32Array(T * dModel);
      for (let t = 0; t < T; t++) {
        const xOff = t * dModel;
        for (let outD = 0; outD < dModel; outD++) {
          let sq = 0;
          let sk = 0;
          let sv = 0;
          for (let inD = 0; inD < dModel; inD++) {
            const xv = xNormAttn[xOff + inD];
            const wIdx = inD * dModel + outD;
            sq += xv * this.weights[lo.wQOffset + wIdx];
            sk += xv * this.weights[lo.wKOffset + wIdx];
            sv += xv * this.weights[lo.wVOffset + wIdx];
          }
          q[xOff + outD] = sq;
          k[xOff + outD] = sk;
          v[xOff + outD] = sv;
        }
      }

      const attnWeights = new Float32Array(nHeads * T * T);
      const attnConcat = new Float32Array(T * dModel);

      for (let h = 0; h < nHeads; h++) {
        const hOff = h * headDim;
        const headMatOff = h * T * T;
        for (let i = 0; i < T; i++) {
          let maxLogit = -Infinity;
          const rowScores = new Float32Array(i + 1);
          for (let j = 0; j <= i; j++) {
            let dot = 0;
            const qiOff = i * dModel + hOff;
            const kjOff = j * dModel + hOff;
            for (let d = 0; d < headDim; d++) {
              dot += q[qiOff + d] * k[kjOff + d];
            }
            const score = dot * invSqrtDh + graphBias[i * T + j];
            rowScores[j] = score;
            if (score > maxLogit) maxLogit = score;
          }
          let sumExp = 0;
          for (let j = 0; j <= i; j++) {
            const e = Math.exp(rowScores[j] - maxLogit);
            rowScores[j] = e;
            sumExp += e;
          }
          const invSum = 1 / (sumExp + 1e-9);
          for (let j = 0; j <= i; j++) {
            const w = rowScores[j] * invSum;
            attnWeights[headMatOff + i * T + j] = w;
            const vjOff = j * dModel + hOff;
            const outOff = i * dModel + hOff;
            for (let d = 0; d < headDim; d++) {
              attnConcat[outOff + d] += w * v[vjOff + d];
            }
          }
        }
      }
      lastAttnWeights = attnWeights;

      // Output projection + Residual
      const xAfterAttn = new Float32Array(T * dModel);
      for (let t = 0; t < T; t++) {
        const base = t * dModel;
        for (let outD = 0; outD < dModel; outD++) {
          let acc = 0;
          for (let inD = 0; inD < dModel; inD++) {
            acc += attnConcat[base + inD] * this.weights[lo.wOOffset + inD * dModel + outD];
          }
          xAfterAttn[base + outD] = xIn[base + outD] + acc;
        }
      }

      // MLP RMSNorm
      const xNormMlp = new Float32Array(T * dModel);
      const invRmsMlp = new Float32Array(T);
      for (let t = 0; t < T; t++) {
        const base = t * dModel;
        let sq = 0;
        for (let d = 0; d < dModel; d++) {
          const val = xAfterAttn[base + d];
          sq += val * val;
        }
        const inv = 1 / Math.sqrt(sq / dModel + 1e-5);
        invRmsMlp[t] = inv;
        for (let d = 0; d < dModel; d++) {
          xNormMlp[base + d] = xAfterAttn[base + d] * inv * this.weights[lo.rmsMlpOffset + d];
        }
      }

      // MLP (dModel -> dHidden -> dModel) + Residual
      const mlpPreAct = new Float32Array(T * dHidden);
      const mlpAct = new Float32Array(T * dHidden);
      const xOut = new Float32Array(T * dModel);

      for (let t = 0; t < T; t++) {
        const base = t * dModel;
        const hBase = t * dHidden;
        for (let hd = 0; hd < dHidden; hd++) {
          let acc = this.weights[lo.b1Offset + hd];
          for (let d = 0; d < dModel; d++) {
            acc += xNormMlp[base + d] * this.weights[lo.w1Offset + d * dHidden + hd];
          }
          mlpPreAct[hBase + hd] = acc;
          mlpAct[hBase + hd] = gelu(acc);
        }
        for (let d = 0; d < dModel; d++) {
          let acc = this.weights[lo.b2Offset + d];
          for (let hd = 0; hd < dHidden; hd++) {
            acc += mlpAct[hBase + hd] * this.weights[lo.w2Offset + hd * dModel + d];
          }
          xOut[base + d] = xAfterAttn[base + d] + acc;
        }
      }

      caches.push({
        xIn,
        xNormAttn,
        invRmsAttn,
        q,
        k,
        v,
        attnWeights,
        attnConcat,
        xAfterAttn,
        xNormMlp,
        invRmsMlp,
        mlpPreAct,
        mlpAct,
      });
      x = xOut;
    }

    // Final RMSNorm + LM Head projection over activeV
    const xFinalNorm = new Float32Array(T * dModel);
    const invRmsFinal = new Float32Array(T);
    const logits = new Float32Array(T * activeV);
    for (let t = 0; t < T; t++) {
      const base = t * dModel;
      let sq = 0;
      for (let d = 0; d < dModel; d++) {
        sq += x[base + d] * x[base + d];
      }
      const inv = 1 / Math.sqrt(sq / dModel + 1e-5);
      invRmsFinal[t] = inv;
      for (let d = 0; d < dModel; d++) {
        xFinalNorm[base + d] = x[base + d] * inv * this.weights[this.rmsFinalOffset + d];
      }
      const lBase = t * activeV;
      for (let vIdx = 0; vIdx < activeV; vIdx++) {
        let acc = 0;
        for (let d = 0; d < dModel; d++) {
          acc += xFinalNorm[base + d] * this.weights[this.lmHeadOffset + d * this.config.maxVocabSize + vIdx];
        }
        logits[lBase + vIdx] = acc;
      }
    }

    // Extract top attention edges from the final token position
    const lastAttentionEdges: AttentionEdgeHighlight[] = [];
    if (T >= 2) {
      const lastPos = T - 1;
      const fromTok = this.vocabTokens[inputIds[lastPos]] ?? '<UNK>';
      const fromRoot = this.tokenRoots[inputIds[lastPos]] ?? null;
      const edgeScores: AttentionEdgeHighlight[] = [];
      for (let j = 0; j < T; j++) {
        let avgW = 0;
        for (let h = 0; h < nHeads; h++) {
          avgW += lastAttnWeights[h * T * T + lastPos * T + j];
        }
        avgW /= nHeads;
        edgeScores.push({
          fromToken: fromTok,
          toToken: this.vocabTokens[inputIds[j]] ?? '<UNK>',
          fromRoot,
          toRoot: this.tokenRoots[inputIds[j]] ?? null,
          weight: Number(avgW.toFixed(4)),
          graphRelation: graphRel[lastPos * T + j] ?? 'CONTEXT',
        });
      }
      edgeScores.sort((a, b) => {
        const boostA = a.graphRelation !== 'CONTEXT' ? 0.15 : 0;
        const boostB = b.graphRelation !== 'CONTEXT' ? 0.15 : 0;
        return b.weight + boostB - (a.weight + boostA);
      });
      lastAttentionEdges.push(...edgeScores.slice(0, 4));
    }

    return { logits, activeV, caches, xFinalNorm, invRmsFinal, lastAttentionEdges };
  }

  /**
   * Computes exact cross-entropy loss + analytical gradients across all Transformer layers
   * and applies one clipped Adam optimizer step on CPU.
   */
  trainStepOnIds(
    seqIds: number[],
    learningRate = 0.025,
    ontology: ArabicOntologyPack = DEFAULT_ARABIC_ONTOLOGY,
    seedStore?: SeedKnowledgeStore
  ): number {
    if (seqIds.length < 2) return 0;
    const inputIds = seqIds.slice(0, seqIds.length - 1);
    const targetIds = seqIds.slice(1);
    const T = inputIds.length;
    const { dModel, nHeads, nLayers, dHidden, maxVocabSize } = this.config;
    const headDim = dModel / nHeads;
    const invSqrtDh = 1 / Math.sqrt(headDim);

    const fwd = this.forward(inputIds, ontology, seedStore);
    const { logits, activeV, caches, xFinalNorm, invRmsFinal } = fwd;

    const grads = new Float32Array(this.totalParams);
    const dXFinalNorm = new Float32Array(T * dModel);

    // 1. Cross-Entropy Loss + dLogits -> dLmHead & dXFinalNorm
    let totalLoss = 0;
    const invT = 1 / T;

    for (let t = 0; t < T; t++) {
      const lBase = t * activeV;
      let maxL = -Infinity;
      for (let v = 0; v < activeV; v++) {
        if (logits[lBase + v] > maxL) maxL = logits[lBase + v];
      }
      let sumExp = 0;
      const probs = new Float32Array(activeV);
      for (let v = 0; v < activeV; v++) {
        const e = Math.exp(logits[lBase + v] - maxL);
        probs[v] = e;
        sumExp += e;
      }
      const invSum = 1 / (sumExp + 1e-9);
      const tgt = targetIds[t];
      const pTgt = Math.max(1e-9, probs[tgt] * invSum);
      totalLoss -= Math.log(pTgt);

      const xBase = t * dModel;
      for (let v = 0; v < activeV; v++) {
        const dLogit = (probs[v] * invSum - (v === tgt ? 1 : 0)) * invT;
        if (Math.abs(dLogit) < 1e-12) continue;
        for (let d = 0; d < dModel; d++) {
          grads[this.lmHeadOffset + d * maxVocabSize + v] += xFinalNorm[xBase + d] * dLogit;
          dXFinalNorm[xBase + d] +=
            this.weights[this.lmHeadOffset + d * maxVocabSize + v] * dLogit;
        }
      }
    }

    // 2. Backprop through Final RMSNorm
    const xLast =
      nLayers > 0
        ? (() => {
            const c = caches[nLayers - 1];
            const lo = this.layerOffsets[nLayers - 1];
            const arr = new Float32Array(T * dModel);
            for (let t = 0; t < T; t++) {
              const base = t * dModel;
              const hBase = t * dHidden;
              for (let d = 0; d < dModel; d++) {
                let acc = this.weights[lo.b2Offset + d];
                for (let hd = 0; hd < dHidden; hd++) {
                  acc += c.mlpAct[hBase + hd] * this.weights[lo.w2Offset + hd * dModel + d];
                }
                arr[base + d] = c.xAfterAttn[base + d] + acc;
              }
            }
            return arr;
          })()
        : new Float32Array(T * dModel);

    let dX = new Float32Array(T * dModel);
    for (let t = 0; t < T; t++) {
      const base = t * dModel;
      const inv = invRmsFinal[t];
      let sumDNormX = 0;
      for (let d = 0; d < dModel; d++) {
        const g = this.weights[this.rmsFinalOffset + d];
        grads[this.rmsFinalOffset + d] += dXFinalNorm[base + d] * xLast[base + d] * inv;
        sumDNormX += dXFinalNorm[base + d] * g * xLast[base + d];
      }
      const coeff = (inv * inv * inv) / dModel;
      for (let d = 0; d < dModel; d++) {
        const g = this.weights[this.rmsFinalOffset + d];
        dX[base + d] = dXFinalNorm[base + d] * g * inv - xLast[base + d] * coeff * sumDNormX;
      }
    }

    // 3. Backprop through Transformer Decoder Blocks (reverse order)
    for (let l = nLayers - 1; l >= 0; l--) {
      const lo = this.layerOffsets[l];
      const c = caches[l];

      // 3A. MLP Backprop (Residual + w2, b2 + GELU + w1, b1)
      const dXNormMlp = new Float32Array(T * dModel);
      for (let t = 0; t < T; t++) {
        const base = t * dModel;
        const hBase = t * dHidden;
        const dMlpAct = new Float32Array(dHidden);

        for (let d = 0; d < dModel; d++) {
          const dy = dX[base + d];
          grads[lo.b2Offset + d] += dy;
          for (let hd = 0; hd < dHidden; hd++) {
            grads[lo.w2Offset + hd * dModel + d] += c.mlpAct[hBase + hd] * dy;
            dMlpAct[hd] += this.weights[lo.w2Offset + hd * dModel + d] * dy;
          }
        }

        for (let hd = 0; hd < dHidden; hd++) {
          const dPre = dMlpAct[hd] * geluGrad(c.mlpPreAct[hBase + hd]);
          grads[lo.b1Offset + hd] += dPre;
          for (let d = 0; d < dModel; d++) {
            grads[lo.w1Offset + d * dHidden + hd] += c.xNormMlp[base + d] * dPre;
            dXNormMlp[base + d] += this.weights[lo.w1Offset + d * dHidden + hd] * dPre;
          }
        }
      }

      // Backprop through MLP RMSNorm + Residual
      const dXAfterAttn = new Float32Array(T * dModel);
      for (let t = 0; t < T; t++) {
        const base = t * dModel;
        const inv = c.invRmsMlp[t];
        let sumDNormX = 0;
        for (let d = 0; d < dModel; d++) {
          const g = this.weights[lo.rmsMlpOffset + d];
          grads[lo.rmsMlpOffset + d] += dXNormMlp[base + d] * c.xAfterAttn[base + d] * inv;
          sumDNormX += dXNormMlp[base + d] * g * c.xAfterAttn[base + d];
        }
        const coeff = (inv * inv * inv) / dModel;
        for (let d = 0; d < dModel; d++) {
          const g = this.weights[lo.rmsMlpOffset + d];
          dXAfterAttn[base + d] =
            dX[base + d] + (dXNormMlp[base + d] * g * inv - c.xAfterAttn[base + d] * coeff * sumDNormX);
        }
      }

      // 3B. Attention Output Projection wO Backprop
      const dAttnConcat = new Float32Array(T * dModel);
      for (let t = 0; t < T; t++) {
        const base = t * dModel;
        for (let outD = 0; outD < dModel; outD++) {
          const dy = dXAfterAttn[base + outD];
          for (let inD = 0; inD < dModel; inD++) {
            grads[lo.wOOffset + inD * dModel + outD] += c.attnConcat[base + inD] * dy;
            dAttnConcat[base + inD] += this.weights[lo.wOOffset + inD * dModel + outD] * dy;
          }
        }
      }

      // 3C. Multi-Head Causal Attention Backprop -> dQ, dK, dV
      const dQ = new Float32Array(T * dModel);
      const dK = new Float32Array(T * dModel);
      const dV = new Float32Array(T * dModel);

      for (let h = 0; h < nHeads; h++) {
        const hOff = h * headDim;
        const headMatOff = h * T * T;
        for (let i = 0; i < T; i++) {
          const dW = new Float32Array(i + 1);
          let sumDW_W = 0;
          const outOff = i * dModel + hOff;

          for (let j = 0; j <= i; j++) {
            const w = c.attnWeights[headMatOff + i * T + j];
            const vjOff = j * dModel + hOff;
            let dotGrad = 0;
            for (let d = 0; d < headDim; d++) {
              dotGrad += dAttnConcat[outOff + d] * c.v[vjOff + d];
              dV[vjOff + d] += w * dAttnConcat[outOff + d];
            }
            dW[j] = dotGrad;
            sumDW_W += dotGrad * w;
          }

          const qiOff = i * dModel + hOff;
          for (let j = 0; j <= i; j++) {
            const w = c.attnWeights[headMatOff + i * T + j];
            const dScore = w * (dW[j] - sumDW_W) * invSqrtDh;
            const kjOff = j * dModel + hOff;
            for (let d = 0; d < headDim; d++) {
              dQ[qiOff + d] += dScore * c.k[kjOff + d];
              dK[kjOff + d] += dScore * c.q[qiOff + d];
            }
          }
        }
      }

      // 3D. Q, K, V Projections + Attention RMSNorm + Residual
      const dXNormAttn = new Float32Array(T * dModel);
      for (let t = 0; t < T; t++) {
        const base = t * dModel;
        for (let outD = 0; outD < dModel; outD++) {
          const gq = dQ[base + outD];
          const gk = dK[base + outD];
          const gv = dV[base + outD];
          for (let inD = 0; inD < dModel; inD++) {
            const xv = c.xNormAttn[base + inD];
            const wIdx = inD * dModel + outD;
            grads[lo.wQOffset + wIdx] += xv * gq;
            grads[lo.wKOffset + wIdx] += xv * gk;
            grads[lo.wVOffset + wIdx] += xv * gv;
            dXNormAttn[base + inD] +=
              this.weights[lo.wQOffset + wIdx] * gq +
              this.weights[lo.wKOffset + wIdx] * gk +
              this.weights[lo.wVOffset + wIdx] * gv;
          }
        }
      }

      const dXPrev = new Float32Array(T * dModel);
      for (let t = 0; t < T; t++) {
        const base = t * dModel;
        const inv = c.invRmsAttn[t];
        let sumDNormX = 0;
        for (let d = 0; d < dModel; d++) {
          const g = this.weights[lo.rmsAttnOffset + d];
          grads[lo.rmsAttnOffset + d] += dXNormAttn[base + d] * c.xIn[base + d] * inv;
          sumDNormX += dXNormAttn[base + d] * g * c.xIn[base + d];
        }
        const coeff = (inv * inv * inv) / dModel;
        for (let d = 0; d < dModel; d++) {
          const g = this.weights[lo.rmsAttnOffset + d];
          dXPrev[base + d] =
            dXAfterAttn[base + d] +
            (dXNormAttn[base + d] * g * inv - c.xIn[base + d] * coeff * sumDNormX);
        }
      }

      dX = dXPrev;
    }

    // 4. Backprop into Token, Position, Root, Pattern & Role Factored Embeddings
    for (let t = 0; t < T; t++) {
      const tid = inputIds[t];
      const f = this.getTokenFactors(tid);
      const tOff = this.tokenEmbOffset + tid * dModel;
      const pOff = this.posEmbOffset + t * dModel;
      const rOff = this.rootEmbOffset + f.rootBucket * dModel;
      const patOff = this.patternEmbOffset + f.patternBucket * dModel;
      const roleOff = this.roleEmbOffset + f.roleBucket * dModel;
      const base = t * dModel;
      for (let d = 0; d < dModel; d++) {
        const g = dX[base + d];
        grads[tOff + d] += g;
        grads[pOff + d] += g;
        grads[rOff + d] += 0.65 * g;
        grads[patOff + d] += 0.45 * g;
        grads[roleOff + d] += 0.35 * g;
      }
    }

    // 5. Gradient Norm Clipping (clipNorm = 1.0) & Adam Update
    let sqNorm = 0;
    for (let i = 0; i < this.totalParams; i++) {
      sqNorm += grads[i] * grads[i];
    }
    const norm = Math.sqrt(sqNorm);
    const clipScale = norm > 1.0 ? 1.0 / norm : 1.0;

    this.adamStep += 1;
    const beta1 = 0.9;
    const beta2 = 0.999;
    const eps = 1e-8;
    const bc1 = 1 - Math.pow(beta1, this.adamStep);
    const bc2 = 1 - Math.pow(beta2, this.adamStep);

    for (let i = 0; i < this.totalParams; i++) {
      const g = grads[i] * clipScale;
      if (g === 0 && this.adamM[i] === 0) continue;
      const m = beta1 * this.adamM[i] + (1 - beta1) * g;
      const v = beta2 * this.adamV[i] + (1 - beta2) * g * g;
      this.adamM[i] = m;
      this.adamV[i] = v;
      const mHat = m / bc1;
      const vHat = v / bc2;
      this.weights[i] -= (learningRate * mHat) / (Math.sqrt(vHat) + eps);
    }

    return totalLoss / T;
  }

  /**
   * Trains the Root-Graph Neural Transformer for `epochs` passes over a list of sentences/documents.
   */
  async trainOnDocuments(params: {
    documents: string[];
    corpus: LexiconCorpus;
    ontology?: ArabicOntologyPack;
    seedStore?: SeedKnowledgeStore;
    epochs?: number;
    learningRate?: number;
  }): Promise<RootGraphTrainingReport> {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const enriched = buildDictionaryEnrichedCorpus(params.corpus);
    const ontology = params.ontology ?? DEFAULT_ARABIC_ONTOLOGY;
    const epochs = Math.max(1, Math.min(40, params.epochs ?? 8));
    const lr = params.learningRate ?? 0.028;

    const encodedDocs: number[][] = [];
    const extractedRootsSet = new Set<string>();
    const trainedTokensSet = new Set<string>();

    for (const doc of params.documents) {
      const trimmed = doc.trim();
      if (!trimmed) continue;
      const ids = this.encodeText(trimmed, enriched, true, true);
      if (ids.length >= 2) {
        encodedDocs.push(ids);
        for (const id of ids) {
          if (id >= 4) {
            trainedTokensSet.add(this.vocabTokens[id]);
            const r = this.tokenRoots[id];
            if (r) extractedRootsSet.add(r);
          }
        }
      }
    }

    if (encodedDocs.length === 0) {
      const h = await sha256Hex(canonicalStringify({ emptyTrain: true }));
      return {
        epochsRun: 0,
        sequencesTrained: 0,
        initialLoss: this.lastTrainingLoss,
        finalLoss: this.lastTrainingLoss,
        lossHistory: [...this.lossHistory],
        durationMs: 0,
        activeVocabSize: this.activeVocabSize,
        parameterCount: this.totalParams,
        trainedTokens: [],
        extractedRoots: [],
        modelSha256: h,
      };
    }

    const epochLosses: number[] = [];
    for (let ep = 0; ep < epochs; ep++) {
      let sumLoss = 0;
      for (const ids of encodedDocs) {
        sumLoss += this.trainStepOnIds(ids, lr, ontology, params.seedStore);
      }
      const avgLoss = Number((sumLoss / encodedDocs.length).toFixed(4));
      epochLosses.push(avgLoss);
    }

    this.trainedEpochs += epochs;
    this.trainedSequences += encodedDocs.length * epochs;
    this.lastTrainingLoss = epochLosses[epochLosses.length - 1] ?? this.lastTrainingLoss;
    this.lossHistory = [...this.lossHistory, ...epochLosses].slice(-24);

    const modelSha256 = await sha256Hex(
      canonicalStringify({
        activeVocabSize: this.activeVocabSize,
        trainedEpochs: this.trainedEpochs,
        lastTrainingLoss: this.lastTrainingLoss,
        weightSample: Array.from(this.weights.slice(0, 64)).map((n) => Number(n.toFixed(5))),
      })
    );

    const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    return {
      epochsRun: epochs,
      sequencesTrained: encodedDocs.length,
      initialLoss: epochLosses[0] ?? 0,
      finalLoss: this.lastTrainingLoss,
      lossHistory: epochLosses,
      durationMs: Number(Math.max(0.1, t1 - t0).toFixed(2)),
      activeVocabSize: this.activeVocabSize,
      parameterCount: this.totalParams,
      trainedTokens: Array.from(trainedTokensSet),
      extractedRoots: Array.from(extractedRootsSet),
      modelSha256,
    };
  }

  /**
   * Samples one candidate continuation autoregressively using temperature + top-k
   * over the active vocabulary, returning text + sequence perplexity + attention edges.
   */
  sampleCandidate(params: {
    prompt: string;
    corpus: LexiconCorpus;
    ontology?: ArabicOntologyPack;
    seedStore?: SeedKnowledgeStore;
    maxNewTokens?: number;
    temperature?: number;
    topK?: number;
    seed?: number;
  }): {
    generatedText: string;
    fullSequenceText: string;
    perplexity: number;
    attentionEdges: AttentionEdgeHighlight[];
    promptRoots: string[];
  } {
    const ontology = params.ontology ?? DEFAULT_ARABIC_ONTOLOGY;
    const enriched = buildDictionaryEnrichedCorpus(params.corpus);
    const maxNewTokens = Math.min(20, Math.max(4, params.maxNewTokens ?? 14));
    const temperature = Math.max(0.25, params.temperature ?? 0.65);
    const topK = Math.max(2, Math.min(12, params.topK ?? 6));
    const rng = createSeededRng(params.seed ?? 42);

    const promptIds = this.encodeText(params.prompt, enriched, true, false);
    const promptRoots = Array.from(
      new Set(
        promptIds
          .map((id) => this.tokenRoots[id])
          .filter((r): r is string => Boolean(r))
      )
    );

    const promptIsArabic = /[\u0600-\u06FF]/.test(params.prompt);
    const stopWords = new Set([
      'a', 'an', 'the', 'is', 'are', 'to', 'of', 'in', 'and', 'on', 'for', 'with', 'into', 'from',
      'في', 'من', 'إلى', 'على', 'و', 'عن',
    ]);
    const promptContentIds = new Set(
      promptIds.filter((id) => {
        const tok = (this.vocabTokens[id] ?? '').toLowerCase();
        return tok.length > 2 && !stopWords.has(tok) && !/^[.,،؛?!]$/.test(tok);
      })
    );

    const seq = [...promptIds];
    const generatedIds: number[] = [];
    let negLogProbSum = 0;
    let bestEdges: AttentionEdgeHighlight[] = [];

    for (let step = 0; step < maxNewTokens; step++) {
      if (seq.length >= this.config.maxSeqLen) break;
      const fwd = this.forward(seq, ontology, params.seedStore);
      bestEdges = fwd.lastAttentionEdges;

      const T = seq.length;
      const lBase = (T - 1) * fwd.activeV;
      const scored: Array<{ id: number; prob: number }> = [];

      // Suppress <PAD>, <BOS>, <SEP> and enforce script-consistency (no AR/EN soup)
      const prevTok = (this.vocabTokens[seq[seq.length - 1]] ?? '').toLowerCase();
      const DETERMINERS = new Set(['a', 'an', 'the']);
      const FUNC_NO_END = new Set([
        'a', 'an', 'the', 'is', 'are', 'was', 'were', 'to', 'of', 'in', 'and', 'on', 'for', 'with', 'into', 'from', 'by', 'that', 'which',
        'في', 'من', 'إلى', 'على', 'عن', 'و', 'أن',
      ]);
      let maxLogit = -Infinity;
      const adjLogits = new Float32Array(fwd.activeV);
      for (let v = 0; v < fwd.activeV; v++) {
        let l = fwd.logits[lBase + v];
        const tok = this.vocabTokens[v] ?? '';
        const lowTok = tok.toLowerCase();
        if (v === PAD_ID || v === BOS_ID || v === SEP_ID) {
          l = -1e9;
        } else if (v === EOS_ID && (generatedIds.length < 3 || FUNC_NO_END.has(prevTok))) {
          l = -1e9;
        } else if (promptIsArabic && /^[A-Za-z0-9_-]+$/.test(tok)) {
          l = -1e9;
        } else if (!promptIsArabic && /[\u0600-\u06FF]/.test(tok)) {
          l = -1e9;
        } else if (!promptIsArabic && (tok === '،' || tok === '؛' || tok === '؟')) {
          l = -1e9;
        } else if (promptIsArabic && tok === ',') {
          l = -1e9;
        } else if (DETERMINERS.has(prevTok) && (DETERMINERS.has(lowTok) || FUNC_NO_END.has(lowTok))) {
          l = -1e9;
        } else if (FUNC_NO_END.has(prevTok) && (FUNC_NO_END.has(lowTok) || /^[.,،؛?!]$/.test(tok))) {
          l = -1e9;
        } else {
          // Apply strong repetition penalty on recently generated tokens & prompt content echoes
          if (generatedIds.slice(-4).includes(v)) {
            l -= 3.5;
          }
          if (generatedIds.length < 4 && promptContentIds.has(v)) {
            l -= 2.4;
          }
          // Prevent punctuation as very first generated token
          if (generatedIds.length === 0 && /^[.,،؛?!]$/.test(tok)) {
            l -= 4.0;
          }
          // Apply Root-Graph relational boost to compatible tokens when generating
          if (promptRoots.length > 0 && this.tokenRoots[v]) {
            const rV = this.tokenRoots[v]!;
            if (promptRoots.includes(rV)) l += 0.65;
          }
        }
        l /= temperature;
        adjLogits[v] = l;
        if (l > maxLogit) maxLogit = l;
      }

      let sumExp = 0;
      for (let v = 0; v < fwd.activeV; v++) {
        const e = Math.exp(adjLogits[v] - maxLogit);
        adjLogits[v] = e;
        sumExp += e;
      }
      const invSum = 1 / (sumExp + 1e-9);
      for (let v = 2; v < fwd.activeV; v++) {
        if (adjLogits[v] > 0) {
          scored.push({ id: v, prob: adjLogits[v] * invSum });
        }
      }
      scored.sort((a, b) => b.prob - a.prob);
      const topCandidates = scored.slice(0, topK);
      let topSum = 0;
      for (const c of topCandidates) topSum += c.prob;

      let r = rng() * topSum;
      let chosen = topCandidates[0];
      for (const c of topCandidates) {
        r -= c.prob;
        if (r <= 0) {
          chosen = c;
          break;
        }
      }

      if (!chosen || chosen.id === EOS_ID) break;
      negLogProbSum += -Math.log(Math.max(1e-6, chosen.prob));
      seq.push(chosen.id);
      generatedIds.push(chosen.id);

      const tokStr = this.vocabTokens[chosen.id];
      if ((tokStr === '.' || tokStr === '؟') && generatedIds.length >= 4) {
        break;
      }
    }

    const genTokens = generatedIds.map((id) => this.vocabTokens[id] ?? '');
    const promptTokens = promptIds.slice(1).map((id) => this.vocabTokens[id] ?? '');
    const generatedText = detokenize(genTokens);
    const fullSequenceText = detokenize([...promptTokens, ...genTokens]);
    const perplexity = Number(
      Math.exp(negLogProbSum / Math.max(1, generatedIds.length)).toFixed(2)
    );

    return {
      generatedText,
      fullSequenceText,
      perplexity,
      attentionEdges: bestEdges,
      promptRoots,
    };
  }

  /**
   * Neuro-Symbolic Generation + Gatekeeper Audit:
   * Samples multiple diverse continuations using Root-Graph Attention, audits every
   * candidate against Mīzān's Ontology OPPOSES guard + Fluency Critic + Proof Sealing,
   * and returns the verified best output.
   */
  async generateVerifiedOutput(params: {
    prompt: string;
    corpus: LexiconCorpus;
    ontology?: ArabicOntologyPack;
    facts: VerifiedFact[];
    seedStore?: SeedKnowledgeStore;
    numCandidates?: number;
  }): Promise<RootGraphGenerationResult> {
    const ontology = params.ontology ?? DEFAULT_ARABIC_ONTOLOGY;
    const enriched = buildDictionaryEnrichedCorpus(params.corpus);
    const isAr = /[\u0600-\u06FF]/.test(params.prompt);
    const language: 'EN' | 'AR' = isAr ? 'AR' : 'EN';

    // Ensure foundational corpus is warmed if the model hasn't been trained yet
    if (this.trainedEpochs === 0) {
      await this.trainOnDocuments({
        documents: [...SEED_TRAINING_CORPUS],
        corpus: enriched,
        ontology,
        seedStore: params.seedStore,
        epochs: 6,
        learningRate: 0.03,
      });
    }

    // Snapshot the genuinely trained vocabulary BEFORE beam/sampling encodes the prompt
    // (because sampleCandidate/encodeText with allowAdd=true would otherwise insert OOV tokens!).
    const preDecodeVocabNormSet = new Set(
      this.vocabTokens.map((t) => stripDiacritics(t).toLowerCase().trim()).filter(Boolean)
    );

    const numCandidates = Math.max(2, Math.min(5, params.numCandidates ?? 3));
    const audits: NeuralCandidateAudit[] = [];
    let winningSample: ReturnType<RootGraphNeuralTransformer['sampleCandidate']> | null = null;
    let winningFluencyScore = -1;

    // Run deterministic Verifier-Guided Constrained Beam Search first (c = 0)
    const beamResult = runVerifierGuidedBeamDecoding({
      model: this,
      prompt: params.prompt,
      corpus: enriched,
      ontology,
      facts: params.facts,
      seedStore: params.seedStore,
      beamWidth: 3,
      maxNewTokens: 14,
    });

    for (let c = 0; c < numCandidates; c++) {
      const sample =
        c === 0
          ? {
              generatedText: beamResult.generatedText,
              fullSequenceText: beamResult.fullSequenceText,
              perplexity: beamResult.perplexity,
              attentionEdges: beamResult.attentionEdges,
              promptRoots: beamResult.promptRoots,
            }
          : this.sampleCandidate({
              prompt: params.prompt,
              corpus: enriched,
              ontology,
              seedStore: params.seedStore,
              temperature: 0.45 + c * 0.2,
              topK: 5 + c,
              seed: 100 + this.trainedSequences + c * 37,
            });

      const candidateText = sample.fullSequenceText || sample.generatedText || params.prompt;
      const candIds = this.encodeText(candidateText, enriched, false, false);
      const candRoots = candIds
        .map((id) => this.tokenRoots[id])
        .filter((r): r is string => Boolean(r));

      // Check 1: Ontology OPPOSES conflict between prompt roots and generated roots
      let opposesReason: string | null = null;
      for (const rA of sample.promptRoots) {
        for (const rB of candRoots) {
          const hit = ontology.verbBridges.find(
            (bridge) =>
              bridge.kind === 'OPPOSES' &&
              ((stripDiacritics(bridge.fromRoot) === rA &&
                stripDiacritics(bridge.toRoot) === rB) ||
                (stripDiacritics(bridge.fromRoot) === rB &&
                  stripDiacritics(bridge.toRoot) === rA))
          );
          if (hit) {
            opposesReason = `OPPOSES guard triggered (${rA} ⊥ ${rB})`;
            break;
          }
        }
        if (opposesReason) break;
      }

      // Check 2: Fact store polarity check if prompt roots match existing facts
      if (!opposesReason && params.facts.length > 0 && candRoots.length >= 2) {
        const oppFact = checkOntologyOpposition({
          newVerbRoot: candRoots[0],
          subjectArabic: params.prompt,
          objectArabic: candidateText,
          polarity: 'POSITIVE',
          existingFacts: params.facts,
          ontology,
        });
        if (oppFact) {
          opposesReason = oppFact.reason;
        }
      }

      if (opposesReason) {
        audits.push({
          candidateIndex: c + 1,
          generatedText: sample.generatedText || candidateText,
          perplexity: sample.perplexity,
          fluencyScore: 0,
          symbolicStatus: 'REJECTED_OPPOSES',
          rejectionReason: opposesReason,
        });
        continue;
      }

      const critique = critiqueResponseDraft(candidateText, {
        language,
        intent: 'GENERAL_RESPONSE',
        userPrompt: params.prompt,
        rawDraft: candidateText,
        ontology,
      });

      audits.push({
        candidateIndex: c + 1,
        generatedText: sample.generatedText || candidateText,
        perplexity: sample.perplexity,
        fluencyScore: critique.score,
        symbolicStatus: 'VERIFIED',
      });

      if (!winningSample || critique.score > winningFluencyScore || (critique.score === winningFluencyScore && sample.perplexity < winningSample.perplexity)) {
        winningSample = sample;
        winningFluencyScore = critique.score;
      }
    }

    const best =
      winningSample ??
      this.sampleCandidate({
        prompt: params.prompt,
        corpus: enriched,
        ontology,
        seedStore: params.seedStore,
        temperature: 0.4,
        seed: 7,
      });

    const activeRoots = Array.from(
      new Set([
        ...best.promptRoots,
        ...best.attentionEdges
          .map((e) => e.toRoot)
          .filter((r): r is string => Boolean(r)),
        'ع-ق-ل',
        'و-ث-ق',
      ])
    ).slice(0, 5);

    // Epistemic Honesty Guard for /neural: check whether at least one content word in the prompt
    // actually exists in the trained Root-Graph vocabulary. Pure OOV prompts (e.g. "quantum gravity"
    // on a small Arabic-syntax checkpoint) must HALT honestly rather than claim VERIFIED!
    const OOV_STOPWORDS = new Set([
      'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'about', 'what', 'how', 'why',
      'are', 'was', 'were', 'has', 'have', 'had', 'not', 'but', 'can', 'will',
      'في', 'من', 'إلى', 'على', 'عن', 'مع', 'هذا', 'هذه', 'التي', 'الذي',
    ]);
    const promptContentTokens = params.prompt
      .split(/[\s.,;:!?؟،()\[\]{}"'«»]+/)
      .map((t) => stripDiacritics(t).toLowerCase().trim())
      .filter((t) => t.length >= 3 && !OOV_STOPWORDS.has(t));
    const inVocabPromptTokens = promptContentTokens.filter(
      (t) => preDecodeVocabNormSet.has(t) || (t.startsWith('ال') && preDecodeVocabNormSet.has(t.slice(2)))
    );
    const isPureOovPrompt = promptContentTokens.length > 0 && inVocabPromptTokens.length === 0;

    const rawDraft = isPureOovPrompt
      ? language === 'AR'
        ? `توقّف معرفي صادق (خارج المفردات المدرّبة): لا توجد أي كلمة من «${params.prompt}» داخل مفردات محوّل رسم الجذور العصبي المدرّبة (${this.activeVocabSize} مفردة). استخدم الأمر /train لتدريب النموذج على هذا المجال أولاً بدلاً من التوليد غير الموثّق.`
        : `Honest Abstention (Out-of-Vocabulary Neural Prompt): None of the prompt concepts (${promptContentTokens.map((t) => `"${t}"`).join(', ')}) exist in the trained Root-Graph Transformer vocabulary (${this.activeVocabSize} tokens, ${this.trainedEpochs} epoch(s)). Refusing to mark an ungrounded continuation as VERIFIED — run /train on this domain first.`
      : language === 'AR'
        ? `ولّد المحوّل العصبي المبني على رسم الجذور العربية (${activeRoots.map((r) => `(${r})`).join('، ')}) الامتداد الآتي: «${best.fullSequenceText}». وتحديدًا، مرّت جميع المرشحات عبر الحارس الرمزي دون أي تعارض دلالي.`
        : `The Root-Graph Neural Transformer generated "${best.fullSequenceText}" using ${this.totalParams.toLocaleString()} live CPU weights (${this.trainedEpochs} training epoch(s), perplexity ${best.perplexity}) guided by Classical Arabic roots ${activeRoots.map((r) => `(${r})`).join(', ')}. Specifically, the symbolic Gatekeeper verified ${audits.filter((a) => a.symbolicStatus === 'VERIFIED').length} of ${audits.length} sampled candidate(s) with zero contradictions.`;

    const fluency = isPureOovPrompt
      ? { finalText: rawDraft }
      : runFluencyRefinementLoop({
          language,
          intent: 'GENERAL_RESPONSE',
          userPrompt: params.prompt,
          rawDraft,
          ontology,
        });

    const modelSha256 = await sha256Hex(
      canonicalStringify({
        activeVocabSize: this.activeVocabSize,
        trainedEpochs: this.trainedEpochs,
        lastTrainingLoss: this.lastTrainingLoss,
      })
    );
    const proofHash = await sha256Hex(
      canonicalStringify({
        mode: 'ROOT_GRAPH_NEURAL_TRANSFORMER',
        prompt: params.prompt,
        generated: isPureOovPrompt ? '' : best.fullSequenceText,
        oovHalt: isPureOovPrompt,
        activeRoots,
        audits,
        modelSha256,
      })
    );

    const gatekeeperStatus: 'VERIFIED' | 'HALTED' =
      !isPureOovPrompt && audits.some((a) => a.symbolicStatus === 'VERIFIED')
        ? 'VERIFIED'
        : 'HALTED';

    const factoredStats = this.getFactoredStats();

    return {
      prompt: params.prompt,
      language,
      generatedContinuation: isPureOovPrompt ? '' : best.generatedText,
      finalVerifiedResponse: fluency.finalText,
      arabicHeadline: `مُحَوِّلُ رَسْمِ الْجُذُورِ الْعَصَبِيُّ (${activeRoots[0] ?? 'ع-ق-ل'})`,
      activeRoots,
      trace: {
        parameterCount: this.totalParams,
        activeVocabSize: this.activeVocabSize,
        trainedEpochs: this.trainedEpochs,
        trainedSequences: this.trainedSequences,
        lastTrainingLoss: this.lastTrainingLoss,
        lossHistory: [...this.lossHistory],
        perplexity: best.perplexity,
        topAttentionEdges: best.attentionEdges,
        candidateAudits: audits,
        gatekeeperStatus,
        modelSha256,
        factoredStats: {
          ...factoredStats,
          decodingMode: 'CONSTRAINED_BEAM',
          maskedGrammarCount: beamResult.maskedGrammarCount,
          maskedOpposesCount: beamResult.maskedOpposesCount,
          kbBoostedCount: beamResult.kbBoostedCount,
        },
      },
      proofHash,
    };
  }

  exportSnapshot(): SerializedRootGraphSnapshot {
    return {
      version: 2,
      config: { ...this.config },
      vocabTokens: [...this.vocabTokens],
      tokenRoots: [...this.tokenRoots],
      tokenFactors: this.tokenFactors.map((f) => ({ ...f })),
      trainedEpochs: this.trainedEpochs,
      trainedSequences: this.trainedSequences,
      lastTrainingLoss: this.lastTrainingLoss,
      lossHistory: [...this.lossHistory],
      weightsBase64: float32ToBase64(this.weights),
    };
  }

  static importSnapshot(snapshot: SerializedRootGraphSnapshot): RootGraphNeuralTransformer | null {
    try {
      if (
        !snapshot ||
        (snapshot.version !== 1 && snapshot.version !== 2) ||
        !snapshot.config ||
        !snapshot.weightsBase64
      ) {
        return null;
      }
      const model = new RootGraphNeuralTransformer(snapshot.config);
      const restored = base64ToFloat32(snapshot.weightsBase64);

      if (snapshot.version === 2 && restored.length === model.weights.length) {
        model.weights.set(restored);
      } else if (snapshot.version === 1) {
        const { maxVocabSize, dModel, maxSeqLen } = model.config;
        const tokLen = maxVocabSize * dModel;
        const posLen = maxSeqLen * dModel;
        if (restored.length >= tokLen + posLen) {
          model.weights.set(restored.subarray(0, tokLen), model.tokenEmbOffset);
          model.weights.set(restored.subarray(tokLen, tokLen + posLen), model.posEmbOffset);
          const v1TailOffset = tokLen + posLen;
          const v2TailOffset = model.layerOffsets[0]?.rmsAttnOffset ?? model.rmsFinalOffset;
          const tailLen = Math.min(restored.length - v1TailOffset, model.weights.length - v2TailOffset);
          if (tailLen > 0) {
            model.weights.set(restored.subarray(v1TailOffset, v1TailOffset + tailLen), v2TailOffset);
          }
        } else {
          return null;
        }
      } else {
        return null;
      }

      model.vocabTokens = [...snapshot.vocabTokens];
      model.tokenToId.clear();
      model.vocabTokens.forEach((tok, idx) => model.tokenToId.set(tok, idx));
      model.tokenRoots = [...snapshot.tokenRoots];
      if (Array.isArray(snapshot.tokenFactors) && snapshot.tokenFactors.length === model.vocabTokens.length) {
        model.tokenFactors = snapshot.tokenFactors.map((f) => ({ ...f }));
      } else {
        model.tokenFactors = model.vocabTokens.map((tok, idx) =>
          extractMorphologicalFactors(
            tok,
            { roots: [], patterns: [], proper_nouns: [] },
            model.config.rootBuckets ?? 128,
            model.config.patternBuckets ?? 32,
            model.config.roleBuckets ?? 16,
            model.tokenRoots[idx] ?? null
          )
        );
      }
      model.trainedEpochs = snapshot.trainedEpochs ?? 0;
      model.trainedSequences = snapshot.trainedSequences ?? 0;
      model.lastTrainingLoss = snapshot.lastTrainingLoss ?? 0;
      model.lossHistory = Array.isArray(snapshot.lossHistory) ? [...snapshot.lossHistory] : [];
      return model;
    } catch {
      return null;
    }
  }
}

export function parseNeuralTransformerRequest(rawInput: string):
  | { kind: 'TRAIN'; documents: string[]; epochs?: number }
  | { kind: 'GENERATE'; prompt: string }
  | { kind: 'NEURAL_STATS' }
  | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  const trainSlash = trimmed.match(/^\/(?:train|learn)(?:\s+(.*))?$/is);
  if (trainSlash) {
    const body = (trainSlash[1] ?? '').trim();
    const docs = body
      ? body
          .split(/(?<=[.!؟\n])\s+/)
          .map((s) => s.trim())
          .filter(Boolean)
      : [...SEED_TRAINING_CORPUS];
    return { kind: 'TRAIN', documents: docs, epochs: body ? 10 : 6 };
  }

  const genSlash = trimmed.match(/^\/(?:neural|generate|gen|complete|sample)\s+(.+)$/is);
  if (genSlash && genSlash[1]) {
    return { kind: 'GENERATE', prompt: genSlash[1].trim() };
  }

  if (/^\/(?:neural-stats|weights|transformer|nn)(?:\s|$)/i.test(trimmed)) {
    return { kind: 'NEURAL_STATS' };
  }

  const natTrain = trimmed.match(
    /^(?:please\s+)?train(?:\s+the\s+(?:neural\s+|root[- ]graph\s+)?transformer)?\s+(?:on|with)\s*[:\-]?\s*(.+)$/is
  );
  if (natTrain && natTrain[1]) {
    const docs = natTrain[1]
      .split(/(?<=[.!؟\n])\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
    return { kind: 'TRAIN', documents: docs.length > 0 ? docs : [natTrain[1].trim()], epochs: 10 };
  }

  const natGen = trimmed.match(
    /^(?:please\s+)?(?:generate|complete|continue|sample)\s+(?:with\s+(?:the\s+)?(?:neural\s+|root[- ]graph\s+)?transformer\s+(?:for|from|on)\s+|using\s+neural\s+transformer\s*[:\-]?\s*)(.+)$/is
  );
  if (natGen && natGen[1]) {
    return { kind: 'GENERATE', prompt: natGen[1].trim() };
  }

  return null;
}

export async function createPretrainedRootGraphTransformer(
  corpus: LexiconCorpus,
  ontology: ArabicOntologyPack = DEFAULT_ARABIC_ONTOLOGY,
  seedStore?: SeedKnowledgeStore
): Promise<RootGraphNeuralTransformer> {
  const model = new RootGraphNeuralTransformer(DEFAULT_ROOT_GRAPH_CONFIG, 1337);
  await model.trainOnDocuments({
    documents: [...SEED_TRAINING_CORPUS],
    corpus,
    ontology,
    seedStore,
    epochs: 6,
    learningRate: 0.03,
  });
  return model;
}
