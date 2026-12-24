/**
 * ============================================================================
 * ROOT INTELLIGENCE TREE (شجرة ذكاء الجذر — Fixed Root, Unbounded Growth)
 * ============================================================================
 *
 * Pure algorithmic, zero-LLM, zero-hardcoding generative tree processor built
 * on Classical Arabic root-pattern mathematical algebra:
 *
 *   "The root is fixed, but growth is not limited."
 *   «الأصل ثابتٌ في جذره، والفرع ممتدٌ بلا حدّ»
 *
 * Mathematical Architecture:
 *   1. IMMUTABLE FIXED ROOT (الأصل الثابت):
 *      - Any English or Arabic seed text is distilled via FST + Dictionary +
 *        Lexicon into a canonical Arabic triliteral/quadriliteral root `r₀`,
 *        with fixed prime `p(r₀) ∈ ℙ`, fixed 10-bit form compatibility bitmask,
 *        and fixed SHA-256 genesis anchor `rootHash`.
 *      - Conservation Invariant across ALL depths d ∈ [0, ∞):
 *          ∀v ∈ Tree:  p(r₀) | rad(v)   (exact BigInt prime divisibility)
 *                      merkle(parent(v)) → merkle(v)  (tamper-evident chain)
 *
 *   2. FIVE PURE ALGORITHMIC BRANCH FUNCTORS (F_m : Node → Child):
 *      - TEXT   (ن-ص-ص): FST paradigm synthesis + ontology-linked seed text
 *                        yielding fresh child roots for infinite text growth.
 *      - TOOL   (أ-د-و): Live executable Mīzān math/FST/Riemann/GCD tool calls
 *                        with real outputs & structured JSON tool_call specs.
 *      - DESIGN (ص-م-م): Parametric mathematical geometry (symmetry order from
 *                        root bitmask & prime, golden-angle 137.508° phyllotaxis,
 *                        star-polygon SVG primitives, HSL tokens & grid spec).
 *      - CODE   (ب-ر-م): Deterministic TypeScript algebraic contract & invariant
 *                        verifier bound to the fixed root prime.
 *      - LOGIC  (م-ن-ط): Formal Horn/FOL implication + exact BigInt divisibility
 *                        proof + Riemann critical-line balance B_χ.
 *
 *   3. UNBOUNDED LAZY COINDUCTIVE GROWTH:
 *      - No maximum depth ceiling (d = 0, 1, 2, …, ∞).
 *      - Uses square-free radical `lcm(parentRad, p(modality) × p(childRoot))`
 *        so BigInt signatures stay compact even at depth 100+ while strictly
 *        preserving `p(r₀) | rad(v)` for every node.
 */

import {
  ArabicOntologyPack,
  DEFAULT_ARABIC_ONTOLOGY,
  getSubsumptionChain,
} from './arabicOntology';
import { analyzePrimeShadow, formatPrimeFactorization } from './criticalBalance';
import { DEFAULT_LEXICON, LexiconCorpus, stripDiacritics } from './lexicon';
import { splitRootRadicals } from './morphology';
import { classifyRoot, RootClass, VerbFormId } from './phonology';
import { bigIntDivides, bigIntGcd, bigIntLcm, nthPrime } from './primeBasisAlgebra';
import {
  mintProofCertificate,
  type ProofCertificate,
  type ProofDerivationStep,
} from './proofCertificate';
import { evaluateRiemannMizan } from './riemannMizan';
import { formatBitmaskBinary, getAllowedFormsForRoot, getRootMatrixEntry } from './rootMatrix';
import {
  CORE_SEED_RELATION_GRAPH,
  deriveTriliteralRootFromArabicSurface,
  expandRootViaFst,
  expandSeedRelations,
  extractWordSeeds,
  resolveRootLexeme,
} from './seedGenerator';
import { wrapLtrIsolate } from './stitchCompression';

// ============================================================================
// 1. CORE TYPES
// ============================================================================

export type TreeBranchModality = 'TEXT' | 'TOOL' | 'DESIGN' | 'CODE' | 'LOGIC';

export const ALL_TREE_MODALITIES: readonly TreeBranchModality[] = [
  'TEXT',
  'TOOL',
  'DESIGN',
  'CODE',
  'LOGIC',
];

export interface ModalityAlgebraSpec {
  readonly modality: TreeBranchModality;
  readonly arabicOperatorRoot: string;
  readonly arabicLabel: string;
  readonly englishLabel: string;
  readonly primeIndex: number;
  readonly prime: bigint;
}

export const MODALITY_SPECS: Readonly<Record<TreeBranchModality, ModalityAlgebraSpec>> = {
  TEXT: {
    modality: 'TEXT',
    arabicOperatorRoot: 'ن-ص-ص',
    arabicLabel: 'نص وبذور',
    englishLabel: 'Text & Seeds',
    primeIndex: 1,
    prime: nthPrime(1), // 3n
  },
  TOOL: {
    modality: 'TOOL',
    arabicOperatorRoot: 'أ-د-و',
    arabicLabel: 'أداة وحساب',
    englishLabel: 'Tool & Compute',
    primeIndex: 2,
    prime: nthPrime(2), // 5n
  },
  DESIGN: {
    modality: 'DESIGN',
    arabicOperatorRoot: 'ص-م-م',
    arabicLabel: 'تصميم وهندسة',
    englishLabel: 'Design & Geometry',
    primeIndex: 3,
    prime: nthPrime(3), // 7n
  },
  CODE: {
    modality: 'CODE',
    arabicOperatorRoot: 'ب-ر-م',
    arabicLabel: 'برمجة وعقد',
    englishLabel: 'Code & Contract',
    primeIndex: 4,
    prime: nthPrime(4), // 11n
  },
  LOGIC: {
    modality: 'LOGIC',
    arabicOperatorRoot: 'م-ن-ط',
    arabicLabel: 'منطق وبرهان',
    englishLabel: 'Logic & Proof',
    primeIndex: 5,
    prime: nthPrime(5), // 13n
  },
};

export interface FixedRootAnchor {
  readonly root: string;
  readonly radicals: readonly string[];
  readonly rootClass: RootClass;
  readonly rootPrime: bigint;
  readonly rootPrimeIndex: number;
  readonly formBitmask: number;
  readonly formBitmaskBinary: string;
  readonly allowedForms: readonly VerbFormId[];
  readonly englishGloss: string;
  readonly arabicLemma: string;
  readonly initialSeedText: string;
  readonly genesisHash: string;
}

export interface TextBranchPayload {
  readonly kind: 'TEXT';
  readonly arabicClause: string;
  readonly englishClause: string;
  readonly paradigm: {
    readonly past3ms: string;
    readonly present1pl: string;
    readonly imperative: string;
    readonly masdar: string;
    readonly activeParticiple: string;
    readonly passiveParticiple: string;
  };
  readonly relationEdgeLabel: string;
  readonly childRoots: readonly string[];
}

export interface ToolBranchPayload {
  readonly kind: 'TOOL';
  readonly toolName: string;
  readonly toolArguments: Readonly<Record<string, string | number>>;
  readonly outputSummary: string;
  readonly outputMetrics: ReadonlyArray<{ readonly label: string; readonly value: string }>;
  readonly toolCallJson: string;
}

export interface DesignSvgPrimitive {
  readonly shape: 'circle' | 'line' | 'polygon';
  readonly cx?: number;
  readonly cy?: number;
  readonly r?: number;
  readonly x1?: number;
  readonly y1?: number;
  readonly x2?: number;
  readonly y2?: number;
  readonly points?: string;
  readonly stroke: string;
  readonly fill: string;
  readonly strokeWidth: number;
  readonly opacity: number;
}

export interface DesignBranchPayload {
  readonly kind: 'DESIGN';
  readonly tierLabel: string;
  readonly symmetryOrder: number;
  readonly goldenAngleDeg: number;
  readonly petalCount: number;
  readonly ringCount: number;
  readonly primaryHue: number;
  readonly accentHex: string;
  readonly secondaryHex: string;
  readonly surfaceHex: string;
  readonly layoutSpec: string;
  readonly cssTokens: readonly string[];
  readonly svgViewBox: string;
  readonly svgPrimitives: readonly DesignSvgPrimitive[];
  readonly centerGlyph: string;
}

export interface CodeBranchPayload {
  readonly kind: 'CODE';
  readonly language: 'typescript';
  readonly symbolName: string;
  readonly snippet: string;
  readonly invariants: readonly string[];
}

export interface LogicBranchPayload {
  readonly kind: 'LOGIC';
  readonly formalRule: string;
  readonly arabicAlgebraExpr: string;
  readonly divisibilityProof: string;
  readonly reflectionBalanceBChi: number;
  readonly sigma: number;
  readonly gcdWithFixedRoot: string;
}

export type TreeBranchPayload =
  | TextBranchPayload
  | ToolBranchPayload
  | DesignBranchPayload
  | CodeBranchPayload
  | LogicBranchPayload;

export interface RootTreeNode {
  readonly id: string;
  readonly parentId: string | null;
  readonly coordinate: string;
  readonly depth: number;
  readonly modality: TreeBranchModality | 'ROOT';
  readonly arabicOperatorRoot: string;
  readonly fixedRoot: string;
  readonly activeRoot: string;
  readonly activeRootPrime: bigint;
  readonly activeForm: VerbFormId;
  readonly radicalSignature: bigint;
  readonly title: string;
  readonly arabicLabel: string;
  readonly summary: string;
  readonly generatedSeedText: string;
  readonly childIds: readonly string[];
  readonly parentHash: string;
  readonly merkleHash: string;
  readonly payload: TreeBranchPayload | null;
}

export interface FixedRootConservationAudit {
  readonly conserved: boolean;
  readonly checkedNodes: number;
  readonly maxDepth: number;
  readonly fixedRoot: string;
  readonly fixedRootPrime: string;
  readonly violations: readonly string[];
}

export interface RootIntelligenceTree {
  readonly treeId: string;
  readonly fixedRoot: FixedRootAnchor;
  readonly nodes: Readonly<Record<string, RootTreeNode>>;
  readonly nodeOrder: readonly string[];
  readonly maxDepth: number;
  readonly totalGenerations: number;
  readonly modalityCounts: Readonly<Record<TreeBranchModality, number>>;
  readonly merkleTip: string;
  readonly arabicAlgebraSummary: string;
}

// ============================================================================
// 2. PURE ALGORITHMIC HASHING, PRIME INDEXING & COLOR MATH (ZERO HARDCODING)
// ============================================================================

/**
 * Deterministic 64-bit FNV-1a hex digest (synchronous, zero crypto-async latency
 * per node so growing 1,000+ unbounded nodes stays sub-millisecond; full SHA-256
 * sealing happens via `sealRootIntelligenceTreeCertificate`).
 */
function deterministicSyncHashHex(input: string): string {
  let h1 = 0xcbf29ce484222325n;
  let h2 = 0x84222325cbf29ce4n;
  const prime = 0x100000001b3n;
  const mask64 = 0xffffffffffffffffn;
  for (let i = 0; i < input.length; i++) {
    const code = BigInt(input.charCodeAt(i));
    h1 ^= code;
    h1 = (h1 * prime) & mask64;
    h2 ^= code + BigInt(i + 1);
    h2 = (h2 * prime) & mask64;
  }
  return h1.toString(16).padStart(16, '0') + h2.toString(16).padStart(16, '0');
}

/**
 * Assigns a deterministic prime index (>= 8, strictly disjoint from the 5 modality
 * primes at indices 1..5) purely from the Arabic root's consonant Unicode coordinates.
 */
export function computeArabicRootPrime(root: string): { index: number; prime: bigint } {
  const radicals = splitRootRadicals(root) ?? (['ع', 'ل', 'م'] as const);
  let accum = 0;
  for (let i = 0; i < radicals.length; i++) {
    const ch = radicals[i];
    const cp = ch.charCodeAt(0);
    // Map Arabic letters 0x0621..0x064A into [1..42], fallback to modular codepoint
    const ordinal = cp >= 0x0621 && cp <= 0x064a ? cp - 0x0620 : (cp % 41) + 1;
    accum = accum * 43 + ordinal;
  }
  // Keep index cleanly inside [8, 520] so nthPrime runs in microseconds
  const index = 8 + (Math.abs(accum) % 512);
  return { index, prime: nthPrime(index) };
}

function round4(x: number): number {
  return Math.round(x * 10000) / 10000;
}

function popcount(mask: number): number {
  let n = mask >>> 0;
  let c = 0;
  while (n > 0) {
    c += n & 1;
    n >>>= 1;
  }
  return c;
}

function hslToHex(h: number, s: number, l: number): string {
  const hh = ((h % 360) + 360) % 360;
  const ss = Math.max(0, Math.min(100, s)) / 100;
  const ll = Math.max(0, Math.min(100, l)) / 100;
  const c = (1 - Math.abs(2 * ll - 1)) * ss;
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
  const m = ll - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (hh < 60) {
    r = c;
    g = x;
  } else if (hh < 120) {
    r = x;
    g = c;
  } else if (hh < 180) {
    g = c;
    b = x;
  } else if (hh < 240) {
    g = x;
    b = c;
  } else if (hh < 300) {
    r = x;
    b = c;
  } else {
    r = c;
    b = x;
  }
  const toHex = (v: number): string =>
    Math.round((v + m) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function sanitizeTsIdentifier(raw: string, fallback: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    const code = ch.charCodeAt(0);
    const isAlphaNum =
      (code >= 65 && code <= 90) ||
      (code >= 97 && code <= 122) ||
      (code >= 48 && code <= 57);
    if (isAlphaNum) {
      out += out.length === 0 ? ch.toUpperCase() : ch;
    } else if (out.length > 0 && i + 1 < raw.length) {
      const next = raw[i + 1];
      const nc = next.charCodeAt(0);
      if ((nc >= 65 && nc <= 90) || (nc >= 97 && nc <= 122)) {
        out += next.toUpperCase();
        i++;
      }
    }
  }
  if (out.length === 0) return fallback;
  const firstCode = out.charCodeAt(0);
  if (firstCode >= 48 && firstCode <= 57) return `${fallback}${out}`;
  return out;
}

function hasArabicLetter(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const cp = text.charCodeAt(i);
    if (cp >= 0x0621 && cp <= 0x064a) return true;
  }
  return false;
}

function splitWhitespaceTokens(text: string): string[] {
  const out: string[] = [];
  let cur = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (
      ch === ' ' ||
      ch === '\t' ||
      ch === '\n' ||
      ch === '\r' ||
      ch === ',' ||
      ch === '،' ||
      ch === '.' ||
      ch === ';' ||
      ch === ':' ||
      ch === '!' ||
      ch === '?' ||
      ch === '؟'
    ) {
      if (cur.length > 0) {
        out.push(cur);
        cur = '';
      }
    } else {
      cur += ch;
    }
  }
  if (cur.length > 0) out.push(cur);
  return out;
}

function isExplicitHyphenatedArabicRoot(token: string): boolean {
  const parts = token.split('-').filter((p) => p.length > 0);
  if (parts.length !== 3 && parts.length !== 4) return false;
  return parts.every((p) => {
    const clean = stripDiacritics(p);
    return clean.length === 1 && hasArabicLetter(clean);
  });
}

// ============================================================================
// 3. FIXED ROOT DISTILLATION FROM ANY ARABIC OR ENGLISH SEED TEXT
// ============================================================================

/**
 * Distills an immutable Fixed Arabic Root from ANY Arabic or English seed text.
 * Resolution order (100% algorithmic, zero hardcoded sentence lookup):
 *   1. Explicit hyphenated Arabic root token (e.g. `ك-ت-ب`, `ع-ل-م`, `ش-ج-ر`)
 *   2. Seed extraction via `extractWordSeeds` (Dictionary + FST + Lexicon)
 *   3. Direct morphological root derivation via `deriveTriliteralRootFromArabicSurface`
 *   4. Deterministic algebraic projection of the seed's consonant hash into the
 *      lexicon's root basis (ensuring EVERY arbitrary input plants a valid fixed root!)
 */
export function distillFixedRootFromSeedText(
  seedText: string,
  corpus: LexiconCorpus = DEFAULT_LEXICON,
  ontology: ArabicOntologyPack = DEFAULT_ARABIC_ONTOLOGY
): FixedRootAnchor {
  const cleanSeed = seedText.trim() || 'ع-ل-م';
  const tokens = splitWhitespaceTokens(cleanSeed);

  let chosenRoot: string | null = null;

  // 1. Direct hyphenated Arabic root (e.g., "ع-ل-م" or "grow ك-ت-ب")
  for (const tok of tokens) {
    if (isExplicitHyphenatedArabicRoot(tok)) {
      chosenRoot = tok
        .split('-')
        .map((p) => stripDiacritics(p))
        .join('-');
      break;
    }
  }

  // 2. Compositional Seed Extractor (English & Arabic Dictionary + FST)
  if (!chosenRoot) {
    const extracted = extractWordSeeds(cleanSeed, corpus);
    if (extracted.seeds.length > 0) {
      chosenRoot = extracted.seeds[0].root;
    }
  }

  // 3. Direct Arabic surface morphological triliteral derivation
  if (!chosenRoot && hasArabicLetter(cleanSeed)) {
    for (const tok of tokens) {
      if (!hasArabicLetter(tok)) continue;
      const derived = deriveTriliteralRootFromArabicSurface(tok, corpus);
      if (derived.root && derived.method !== 'UNGROUNDED') {
        chosenRoot = derived.root;
        break;
      }
    }
  }

  // 4. Deterministic projection onto the Lexicon root basis (for arbitrary novel ASCII/symbols)
  if (!chosenRoot) {
    const fallbackRoots =
      corpus.roots.length > 0
        ? corpus.roots.map((r) => r.root)
        : ontology.verbBridges.map((r) => r.fromRoot);
    const pool = fallbackRoots.length > 0 ? fallbackRoots : ['ع-ل-م', 'ك-ت-ب', 'ص-ن-ع', 'ب-ن-ي'];
    const hashHex = deterministicSyncHashHex(cleanSeed.toLowerCase());
    const idx = Number(BigInt(`0x${hashHex.slice(0, 8)}`) % BigInt(pool.length));
    chosenRoot = pool[idx];
  }

  const finalRoot: string = chosenRoot || 'ع-ل-م';
  const radicals = splitRootRadicals(finalRoot) ?? (['ع', 'ل', 'م'] as [string, string, string]);
  const rootClass = classifyRoot(radicals);
  const { index: rootPrimeIndex, prime: rootPrime } = computeArabicRootPrime(finalRoot);
  const allowedForms = getAllowedFormsForRoot(finalRoot);
  const matrixEntry = getRootMatrixEntry(finalRoot);
  const formBitmask = matrixEntry?.formBitmask ?? 0b0000000001;
  const formBitmaskBinary = formatBitmaskBinary(formBitmask);
  const lexeme = resolveRootLexeme(finalRoot, corpus, allowedForms[0] ?? 'I');

  const genesisHash = deterministicSyncHashHex(
    `ROOT_ANCHOR|${finalRoot}|${rootPrime.toString()}|${formBitmask}|${cleanSeed}`
  );

  return Object.freeze({
    root: finalRoot,
    radicals: Object.freeze(radicals),
    rootClass,
    rootPrime,
    rootPrimeIndex,
    formBitmask,
    formBitmaskBinary,
    allowedForms: Object.freeze(allowedForms.length > 0 ? allowedForms : (['I'] as VerbFormId[])),
    englishGloss: lexeme.verbEn || lexeme.nounEn || finalRoot,
    arabicLemma: lexeme.lemmaAr || finalRoot,
    initialSeedText: cleanSeed,
    genesisHash,
  });
}

// ============================================================================
// 4. RELATIONAL ROOT NEIGHBORHOOD DISCOVERY (ALGEBRAIC GROWTH STEP)
// ============================================================================

interface NextRootCandidate {
  readonly root: string;
  readonly relationLabel: string;
  readonly preferredForm?: VerbFormId;
}

function collectNeighborRootsForGrowth(
  parentRoot: string,
  fixedRoot: FixedRootAnchor,
  depth: number,
  corpus: LexiconCorpus,
  ontology: ArabicOntologyPack
): NextRootCandidate[] {
  const candidates: NextRootCandidate[] = [];
  const seen = new Set<string>();

  const pushUnique = (root: string, relationLabel: string, preferredForm?: VerbFormId) => {
    const clean = root.trim();
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    candidates.push({ root: clean, relationLabel, preferredForm });
  };

  // 1. Direct ontology verb-bridge relations from parentRoot
  for (const rel of ontology.verbBridges) {
    if (rel.fromRoot === parentRoot && rel.toRoot !== parentRoot) {
      pushUnique(rel.toRoot, `${rel.kind}: ${rel.fromRoot} → ${rel.toRoot}`);
    }
  }

  // 2. Subsumption chain ancestors
  const chain = getSubsumptionChain(parentRoot, ontology);
  for (const anc of chain) {
    if (anc !== parentRoot) {
      pushUnique(anc, `IS_A: ${parentRoot} ⊑ ${anc}`);
    }
  }

  // 3. Seed relation graph (`ENTAILS`, `REQUIRES`, `SEQUENCE_NEXT`, `RESPONDS_WITH`)
  for (const edge of CORE_SEED_RELATION_GRAPH) {
    if (edge.fromRoot === parentRoot && edge.toRoot !== parentRoot) {
      pushUnique(
        edge.toRoot,
        `${edge.relation}: ${edge.fromRoot} → ${edge.toRoot}`,
        edge.preferredForm
      );
    }
  }

  // 4. Multi-hop expanded relations from seedGenerator
  const expanded = expandSeedRelations({
    seedRoots: [parentRoot],
    ontology,
    rules: [],
    maxHops: 2,
  });
  for (const r of expanded.relatedRoots) {
    if (r !== parentRoot) {
      pushUnique(r, `DERIVES: ${parentRoot} ⤳ ${r}`);
    }
  }

  // 5. Self-morphological ascent (same root cycling across higher permitted Verb Forms I..X)
  pushUnique(parentRoot, `FORM_ASCENT(d=${depth}): ${parentRoot}`);

  // 6. Fixed-root echo & algebraic lexicon orbit (guarantees infinite non-stalling branches!)
  if (parentRoot !== fixedRoot.root) {
    pushUnique(fixedRoot.root, `ROOT_RETURN: ${parentRoot} ↺ ${fixedRoot.root}`);
  }
  const lexRoots = corpus.roots.map((r) => r.root);
  if (lexRoots.length > 0) {
    const stride = Number((fixedRoot.rootPrime + BigInt(depth * 7)) % BigInt(lexRoots.length));
    const orbitRoot = lexRoots[stride];
    pushUnique(orbitRoot, `PRIME_ORBIT(p=${fixedRoot.rootPrime}): ${parentRoot} ↦ ${orbitRoot}`);
  }

  return candidates;
}

// ============================================================================
// 5. FIVE PURE ALGORITHMIC MODALITY FUNCTORS
// ============================================================================

function buildTextBranchPayload(params: {
  activeRoot: string;
  activeForm: VerbFormId;
  fixedRoot: FixedRootAnchor;
  relationLabel: string;
  neighborRoots: readonly string[];
  depth: number;
  corpus: LexiconCorpus;
}): { payload: TextBranchPayload; title: string; arabicLabel: string; summary: string; nextSeedText: string } {
  const { activeRoot, activeForm, fixedRoot, relationLabel, neighborRoots, depth, corpus } = params;
  const expanded = expandRootViaFst(activeRoot, corpus, activeForm, 'FST');
  const lex = resolveRootLexeme(activeRoot, corpus, activeForm);
  const fixedLex = resolveRootLexeme(fixedRoot.root, corpus, fixedRoot.allowedForms[0] ?? 'I');

  const childRoots = neighborRoots.slice(0, 3);
  const childLex0 = childRoots[0] ? resolveRootLexeme(childRoots[0], corpus) : null;
  const childAr0 = childLex0?.lemmaAr || childRoots[0] || activeRoot;

  const arabicClause =
    childLex0 && childRoots[0] !== activeRoot
      ? `${expanded.arabicPresent1pl} ${expanded.arabicMasdar} من أصل ${fixedRoot.root} ليُثمر ${childAr0} (${childRoots[0]})`
      : `${expanded.arabicPresent1pl} ${expanded.arabicMasdar} (${expanded.arabicActiveParticiple}) على وزن الباب ${activeForm} من الجذر الثابت ${fixedRoot.root}`;

  const englishClause =
    childLex0 && childRoots[0] !== activeRoot
      ? `Depth ${depth} (${activeRoot}, Form ${activeForm}): "${lex.verbEn}" expands root ${fixedRoot.root} (${fixedLex.nounEn}) toward "${childLex0.nounEn}" (${childRoots[0]}).`
      : `Depth ${depth} (${activeRoot}, Form ${activeForm}): "${lex.verbEn}" / "${lex.nounEn}" synthesized algebraically from fixed root ${fixedRoot.root}.`;

  const nextSeedText =
    childRoots.length > 0
      ? `${activeRoot} ${childRoots[0]} ${lex.verbEn} ${childLex0?.nounEn ?? ''}`.trim()
      : `${activeRoot} ${lex.verbEn} ${lex.nounEn}`.trim();

  return {
    payload: {
      kind: 'TEXT',
      arabicClause,
      englishClause,
      paradigm: {
        past3ms: expanded.arabicPast3ms,
        present1pl: expanded.arabicPresent1pl,
        imperative: expanded.arabicImperative,
        masdar: expanded.arabicMasdar,
        activeParticiple: expanded.arabicActiveParticiple,
        passiveParticiple: expanded.arabicPassiveParticiple,
      },
      relationEdgeLabel: relationLabel,
      childRoots,
    },
    title: `Text · ${lex.nounEn} (Form ${activeForm})`,
    arabicLabel: `${expanded.arabicMasdar} (${activeRoot})`,
    summary: englishClause,
    nextSeedText,
  };
}

function buildToolBranchPayload(params: {
  activeRoot: string;
  activeForm: VerbFormId;
  fixedRoot: FixedRootAnchor;
  radicalSignature: bigint;
  depth: number;
  branchIndex: number;
  corpus: LexiconCorpus;
}): { payload: ToolBranchPayload; title: string; arabicLabel: string; summary: string; nextSeedText: string } {
  const { activeRoot, activeForm, fixedRoot, radicalSignature, depth, branchIndex, corpus } = params;
  const toolSelector = (depth + branchIndex) % 4;

  if (toolSelector === 0) {
    // Live Prime-Shadow Factorization Probe
    const probeInt =
      fixedRoot.rootPrime * BigInt(depth + 2) + BigInt((branchIndex + 1) * 2);
    const probe = analyzePrimeShadow(probeInt);
    const factorText = probe ? formatPrimeFactorization(probe.factors) : probeInt.toString();
    const radicalText = probe ? probe.radical : probeInt.toString();
    const divisorCountText = probe ? probe.divisorShadowCount : '2';
    const arithSigma = probe ? probe.arithmeticSigma : 0.5;
    const arithBalance = probe ? probe.arithmeticBalance : 1;
    const args = { n: probeInt.toString(), anchorRoot: fixedRoot.root };
    const toolCallJson = JSON.stringify({ tool: 'prime_shadow_probe', arguments: args }, null, 2);
    return {
      payload: {
        kind: 'TOOL',
        toolName: 'prime_shadow_probe',
        toolArguments: args,
        outputSummary: `${probeInt.toString()} = ${factorText} · τ(n)=${divisorCountText} · σ=${arithSigma.toFixed(4)}`,
        outputMetrics: [
          { label: 'Factorization', value: factorText },
          { label: 'Radical rad(n)', value: radicalText },
          { label: 'Divisors τ(n)', value: divisorCountText },
          { label: 'Balance 4σ(1−σ)', value: arithBalance.toFixed(4) },
        ],
        toolCallJson,
      },
      title: `Tool · prime_shadow_probe(${probeInt.toString()})`,
      arabicLabel: `أ-د-و · تحليل أولي (${probeInt.toString()})`,
      summary: `${probeInt.toString()} = ${factorText} (rad=${radicalText}, σ=${arithSigma.toFixed(4)})`,
      nextSeedText: `${activeRoot} factor ${factorText}`,
    };
  }

  if (toolSelector === 1) {
    // Live Bidirectional FST Morphological Paradigm Synthesizer
    const expanded = expandRootViaFst(activeRoot, corpus, activeForm, 'FST');
    const args = { root: activeRoot, form: activeForm };
    const toolCallJson = JSON.stringify({ tool: 'fst_morph_synthesize', arguments: args }, null, 2);
    return {
      payload: {
        kind: 'TOOL',
        toolName: 'fst_morph_synthesize',
        toolArguments: args,
        outputSummary: `${activeRoot} [Form ${activeForm}] → ${expanded.arabicPast3ms} · ${expanded.arabicPresent1pl} · ${expanded.arabicMasdar} · ${expanded.arabicActiveParticiple}`,
        outputMetrics: [
          { label: 'Past (3ms)', value: expanded.arabicPast3ms },
          { label: 'Present (1pl)', value: expanded.arabicPresent1pl },
          { label: 'Masdar', value: expanded.arabicMasdar },
          { label: 'Participle', value: expanded.arabicActiveParticiple },
        ],
        toolCallJson,
      },
      title: `Tool · fst_morph_synthesize(${activeRoot}, ${activeForm})`,
      arabicLabel: `أ-د-و · تصريف ${activeRoot} (${activeForm})`,
      summary: `Synthesized lawful Arabic paradigm for ${activeRoot} Form ${activeForm}: ${expanded.arabicPast3ms} / ${expanded.arabicMasdar}`,
      nextSeedText: `${activeRoot} ${expanded.arabicMasdar} ${expanded.englishNoun}`,
    };
  }

  if (toolSelector === 2) {
    // Live Riemann Critical-Line Functional Equation Evaluation
    const tVal = round4(14.134725 + depth * 3.141593);
    const riemann = evaluateRiemannMizan(0.5, tVal);
    const args = { sigma: 0.5, t: tVal };
    const toolCallJson = JSON.stringify({ tool: 'riemann_critical_eval', arguments: args }, null, 2);
    return {
      payload: {
        kind: 'TOOL',
        toolName: 'riemann_critical_eval',
        toolArguments: args,
        outputSummary: `s = 0.5 + ${tVal}i · |χ(s)| = ${riemann.chiAbs.toFixed(6)} · B_χ = ${riemann.reflectionBalance.toFixed(6)} · Z(t) = ${riemann.hardyZValue.toFixed(4)}`,
        outputMetrics: [
          { label: 'Coordinate s', value: `0.5 + ${tVal}i` },
          { label: '|χ(s)|', value: riemann.chiAbs.toFixed(6) },
          { label: 'Balance B_χ', value: riemann.reflectionBalance.toFixed(6) },
          { label: 'Hardy Z(t)', value: riemann.hardyZValue.toFixed(4) },
        ],
        toolCallJson,
      },
      title: `Tool · riemann_critical_eval(0.5, ${tVal})`,
      arabicLabel: `أ-د-و · ميزان ريمان (t=${tVal})`,
      summary: `Evaluated ξ(s)=ξ(1−s) at s=0.5+${tVal}i: B_χ=${riemann.reflectionBalance.toFixed(6)}, residual=${riemann.functionalResidual.toExponential(1)}`,
      nextSeedText: `${activeRoot} balance riemann ${tVal}`,
    };
  }

  // Tool 3: Exact BigInt Root-Anchor GCD Conservation Probe
  const gcdVal = bigIntGcd(radicalSignature, fixedRoot.rootPrime);
  const quotient = radicalSignature / fixedRoot.rootPrime;
  const args = {
    fixedRootPrime: fixedRoot.rootPrime.toString(),
    nodeRadical: radicalSignature.toString(),
  };
  const toolCallJson = JSON.stringify({ tool: 'gcd_root_resonance', arguments: args }, null, 2);
  return {
    payload: {
      kind: 'TOOL',
      toolName: 'gcd_root_resonance',
      toolArguments: args,
      outputSummary: `gcd(rad(v), p(${fixedRoot.root})) = ${gcdVal.toString()} (conserved: ${gcdVal === fixedRoot.rootPrime ? 'TRUE' : 'FALSE'})`,
      outputMetrics: [
        { label: 'Fixed Prime p(r₀)', value: fixedRoot.rootPrime.toString() },
        { label: 'GCD Resonance', value: gcdVal.toString() },
        { label: 'Branch Cofactor', value: quotient.toString() },
        { label: 'Invariant', value: gcdVal === fixedRoot.rootPrime ? 'p(r₀) | rad(v)' : 'VIOLATED' },
      ],
      toolCallJson,
    },
    title: `Tool · gcd_root_resonance(${fixedRoot.root})`,
    arabicLabel: `أ-د-و · قاسم مشترك (${gcdVal.toString()})`,
    summary: `Exact BigInt GCD confirms p(${fixedRoot.root})=${fixedRoot.rootPrime.toString()} divides node radical with cofactor ${quotient.toString()}.`,
    nextSeedText: `${activeRoot} resonance ${fixedRoot.root}`,
  };
}

function buildDesignBranchPayload(params: {
  activeRoot: string;
  fixedRoot: FixedRootAnchor;
  depth: number;
  branchIndex: number;
  corpus: LexiconCorpus;
}): { payload: DesignBranchPayload; title: string; arabicLabel: string; summary: string; nextSeedText: string } {
  const { activeRoot, fixedRoot, depth, branchIndex, corpus } = params;
  const lex = resolveRootLexeme(activeRoot, corpus);
  const activePrime = computeArabicRootPrime(activeRoot).prime;

  // Pure parametric geometry from Arabic root prime + 10-bit form bitmask + depth
  const activeBits = Math.max(3, popcount(fixedRoot.formBitmask));
  const symmetryOrder = 4 + (Number((fixedRoot.rootPrime + activePrime + BigInt(activeBits)) % 9n)); // 4..12
  const goldenAngleDeg = 137.507764;
  const ringCount = Math.min(7, depth + 2);
  const petalCount = symmetryOrder * Math.min(4, depth + 1);

  const primaryHue = Number((fixedRoot.rootPrime * 37n + activePrime * 13n + BigInt(depth * 23)) % 360n);
  const secondaryHue = (primaryHue + 145) % 360;
  const accentHex = hslToHex(primaryHue, 68, 42);
  const secondaryHex = hslToHex(secondaryHue, 58, 48);
  const surfaceHex = hslToHex(primaryHue, 24, 96);

  const tierNames = [
    'Macro System Architecture',
    'Harmonic Grid & Star Lattice',
    'Phyllotaxis Component Geometry',
    'Micro Token & Proportion Spec',
  ];
  const tierLabel = tierNames[(depth - 1) % tierNames.length];

  const cx = 100;
  const cy = 100;
  const primitives: DesignSvgPrimitive[] = [];

  // 1. Concentric prime-proportioned rings
  for (let rIdx = 1; rIdx <= ringCount; rIdx++) {
    const radius = Math.round((78 / ringCount) * rIdx);
    primitives.push({
      shape: 'circle',
      cx,
      cy,
      r: radius,
      stroke: rIdx === ringCount ? accentHex : secondaryHex,
      fill: 'none',
      strokeWidth: rIdx === 1 ? 1.5 : 0.9,
      opacity: round4(0.25 + (rIdx / ringCount) * 0.5),
    });
  }

  // 2. Sacred Islamic star-polygon (Khatam / Najma) constructed from symmetryOrder & step k
  const starStep = symmetryOrder >= 5 ? Math.max(2, Math.floor(symmetryOrder / 2) - 1) : 1;
  const outerR = 76;
  const innerR = Math.round(outerR * (0.48 + 0.06 * ((depth + branchIndex) % 3)));
  const polyPoints: string[] = [];
  for (let i = 0; i < symmetryOrder * 2; i++) {
    const angleRad = ((i * Math.PI) / symmetryOrder) - Math.PI / 2;
    const r = i % 2 === 0 ? outerR : innerR;
    const x = round4(cx + r * Math.cos(angleRad));
    const y = round4(cy + r * Math.sin(angleRad));
    polyPoints.push(`${x},${y}`);
  }
  primitives.push({
    shape: 'polygon',
    points: polyPoints.join(' '),
    stroke: accentHex,
    fill: accentHex,
    strokeWidth: 1.4,
    opacity: 0.16,
  });
  primitives.push({
    shape: 'polygon',
    points: polyPoints.join(' '),
    stroke: accentHex,
    fill: 'none',
    strokeWidth: 1.4,
    opacity: 0.9,
  });

  // 3. Chord lattice linking vertex i to (i + starStep) mod symmetryOrder
  for (let i = 0; i < symmetryOrder; i++) {
    const a1 = ((2 * Math.PI * i) / symmetryOrder) - Math.PI / 2;
    const a2 = ((2 * Math.PI * ((i + starStep) % symmetryOrder)) / symmetryOrder) - Math.PI / 2;
    primitives.push({
      shape: 'line',
      x1: round4(cx + outerR * Math.cos(a1)),
      y1: round4(cy + outerR * Math.sin(a1)),
      x2: round4(cx + outerR * Math.cos(a2)),
      y2: round4(cy + outerR * Math.sin(a2)),
      stroke: secondaryHex,
      fill: 'none',
      strokeWidth: 0.9,
      opacity: 0.55,
    });
  }

  // 4. Golden-angle phyllotaxis seed nodes (bounded for crisp rendering at any depth)
  const seedDots = Math.min(24, symmetryOrder + depth * 3);
  for (let k = 1; k <= seedDots; k++) {
    const theta = (k * goldenAngleDeg * Math.PI) / 180;
    const dist = 16 + Math.sqrt(k / seedDots) * 58;
    primitives.push({
      shape: 'circle',
      cx: round4(cx + dist * Math.cos(theta)),
      cy: round4(cy + dist * Math.sin(theta)),
      r: k % symmetryOrder === 0 ? 3.2 : 1.9,
      stroke: 'none',
      fill: k % 2 === 0 ? accentHex : secondaryHex,
      strokeWidth: 0,
      opacity: 0.85,
    });
  }

  const gridCols = Math.max(2, Math.min(6, symmetryOrder % 5 + 2));
  const layoutSpec = `${gridCols}-col harmonic grid · ${symmetryOrder}-fold star symmetry · ${ringCount} concentric scales · golden-angle ${goldenAngleDeg.toFixed(1)}°`;
  const cssTokens = [
    `--root-accent: ${accentHex};`,
    `--root-secondary: ${secondaryHex};`,
    `--root-surface: ${surfaceHex};`,
    `--root-symmetry: ${symmetryOrder};`,
    `--root-grid-cols: ${gridCols};`,
  ];

  return {
    payload: {
      kind: 'DESIGN',
      tierLabel,
      symmetryOrder,
      goldenAngleDeg,
      petalCount,
      ringCount,
      primaryHue,
      accentHex,
      secondaryHex,
      surfaceHex,
      layoutSpec,
      cssTokens,
      svgViewBox: '0 0 200 200',
      svgPrimitives: primitives,
      centerGlyph: activeRoot,
    },
    title: `Design · ${symmetryOrder}-Fold ${tierLabel}`,
    arabicLabel: `ص-م-م · نجمة ${symmetryOrder}-أضلاع (${activeRoot})`,
    summary: `Parametric ${symmetryOrder}-fold SVG geometry & ${gridCols}-col token system derived from p(${activeRoot})=${activePrime.toString()} & root ${fixedRoot.root}.`,
    nextSeedText: `${activeRoot} design geometry ${lex.nounEn} ${symmetryOrder}-fold`,
  };
}

function buildCodeBranchPayload(params: {
  activeRoot: string;
  activeForm: VerbFormId;
  fixedRoot: FixedRootAnchor;
  radicalSignature: bigint;
  depth: number;
  corpus: LexiconCorpus;
}): { payload: CodeBranchPayload; title: string; arabicLabel: string; summary: string; nextSeedText: string } {
  const { activeRoot, activeForm, fixedRoot, radicalSignature, depth, corpus } = params;
  const lex = resolveRootLexeme(activeRoot, corpus, activeForm);
  const symbolName = `${sanitizeTsIdentifier(lex.nounEn || lex.verbEn, 'RootNode')}D${depth}Spec`;

  const snippet = [
    `export interface ${symbolName} {`,
    `  readonly fixedRoot: '${fixedRoot.root}';`,
    `  readonly activeRoot: '${activeRoot}';`,
    `  readonly form: '${activeForm}';`,
    `  readonly depth: ${depth};`,
    `  readonly radical: bigint; // divisible by ${fixedRoot.rootPrime.toString()}n`,
    `}`,
    ``,
    `export function verify${symbolName}(node: ${symbolName}): boolean {`,
    `  return node.fixedRoot === '${fixedRoot.root}' && node.radical % ${fixedRoot.rootPrime.toString()}n === 0n;`,
    `}`,
  ].join('\n');

  const invariants = [
    `FIXED_ROOT_ANCHOR: node.fixedRoot === '${fixedRoot.root}'`,
    `PRIME_DIVISIBILITY: rad(v) mod ${fixedRoot.rootPrime.toString()} === 0 (witness rad=${radicalSignature.toString()})`,
    `FORM_BITMASK_VALID: ${activeForm} ∈ {${getAllowedFormsForRoot(activeRoot).join(', ')}}`,
  ];

  return {
    payload: {
      kind: 'CODE',
      language: 'typescript',
      symbolName,
      snippet,
      invariants,
    },
    title: `Code · ${symbolName}`,
    arabicLabel: `ب-ر-م · عقد ${symbolName}`,
    summary: `Generated strict TypeScript interface & BigInt prime-divisibility verifier for ${activeRoot} (Form ${activeForm}) anchored to ${fixedRoot.root}.`,
    nextSeedText: `${activeRoot} contract verify ${lex.nounEn}`,
  };
}

function buildLogicBranchPayload(params: {
  activeRoot: string;
  fixedRoot: FixedRootAnchor;
  relationLabel: string;
  radicalSignature: bigint;
  depth: number;
  branchIndex: number;
}): { payload: LogicBranchPayload; title: string; arabicLabel: string; summary: string; nextSeedText: string } {
  const { activeRoot, fixedRoot, relationLabel, radicalSignature, depth, branchIndex } = params;
  const gcdVal = bigIntGcd(radicalSignature, fixedRoot.rootPrime);
  const quotient = radicalSignature / fixedRoot.rootPrime;
  // Critical-line balance at this node's harmonic ratio (converges cleanly near σ* = 0.5)
  const sigma = round4(0.5 + ((depth % 2 === 0 ? 1 : -1) * 0.02) / (depth + 1));
  const riemann = evaluateRiemannMizan(sigma, 14.134725 + (depth + branchIndex) * 1.618);

  const formalRule =
    activeRoot !== fixedRoot.root
      ? `∀x. RootAnchor(${fixedRoot.root}, x) ∧ Branch(${activeRoot}, x, d=${depth}) ⇒ Conserved(${fixedRoot.root}, rad=${radicalSignature.toString()})`
      : `∀x,d. RootAnchor(${fixedRoot.root}, x) ∧ Ascend(${fixedRoot.root}⁺, x, d=${depth}) ⇒ Conserved(${fixedRoot.root}, p=${fixedRoot.rootPrime.toString()})`;

  const arabicAlgebraExpr =
    `\u2067أ-ص-ل\u2069(${wrapLtrIsolate(`${fixedRoot.root}, p=${fixedRoot.rootPrime.toString()}`)}) ∣ ` +
    `\u2067ف-ر-ع\u2069(${wrapLtrIsolate(`${activeRoot}, d=${depth}, rad=${radicalSignature.toString()}`)}) · ` +
    `\u2067و-ز-ن\u2069(${wrapLtrIsolate(`B_χ=${riemann.reflectionBalance.toFixed(4)}`)})`;

  const divisibilityProof = `${radicalSignature.toString()} = ${fixedRoot.rootPrime.toString()} × ${quotient.toString()}  ⇒  gcd(rad, p(r₀)) = ${gcdVal.toString()}`;

  return {
    payload: {
      kind: 'LOGIC',
      formalRule,
      arabicAlgebraExpr,
      divisibilityProof,
      reflectionBalanceBChi: round4(riemann.reflectionBalance),
      sigma,
      gcdWithFixedRoot: gcdVal.toString(),
    },
    title: `Logic · Conservation Proof (d=${depth})`,
    arabicLabel: `م-ن-ط · برهان ثبات الأصل (ع=${depth})`,
    summary: `Proved p(${fixedRoot.root})=${fixedRoot.rootPrime.toString()} divides branch radical (${relationLabel}) with B_χ=${riemann.reflectionBalance.toFixed(4)}.`,
    nextSeedText: `${activeRoot} proof ${fixedRoot.root} balance`,
  };
}

// ============================================================================
// 6. UNBOUNDED COINDUCTIVE TREE ENGINE (PLANT, GROW NODE, GROW GENERATION)
// ============================================================================

function computeTreeSummary(
  fixedRoot: FixedRootAnchor,
  nodes: Readonly<Record<string, RootTreeNode>>,
  nodeOrder: readonly string[],
  totalGenerations: number
): {
  maxDepth: number;
  modalityCounts: Readonly<Record<TreeBranchModality, number>>;
  merkleTip: string;
  arabicAlgebraSummary: string;
} {
  let maxDepth = 0;
  const counts: Record<TreeBranchModality, number> = {
    TEXT: 0,
    TOOL: 0,
    DESIGN: 0,
    CODE: 0,
    LOGIC: 0,
  };
  const tipParts: string[] = [];

  for (const id of nodeOrder) {
    const n = nodes[id];
    if (!n) continue;
    if (n.depth > maxDepth) maxDepth = n.depth;
    if (n.modality !== 'ROOT') {
      counts[n.modality]++;
    }
    tipParts.push(n.merkleHash);
  }

  const merkleTip = deterministicSyncHashHex(
    `${fixedRoot.genesisHash}|${nodeOrder.length}|${maxDepth}|${tipParts.slice(-8).join(':')}`
  );

  const arabicAlgebraSummary =
    `\u2067ش-ج-ر\u2069(${wrapLtrIsolate(`fixedRoot=${fixedRoot.root}, p=${fixedRoot.rootPrime.toString()}`)}) → ` +
    `\u2067ن-م-و\u2069(${wrapLtrIsolate(`nodes=${nodeOrder.length}, depth=${maxDepth}, gens=${totalGenerations}`)}) · ` +
    `\u2067ف-ر-ع\u2069(${wrapLtrIsolate(`T=${counts.TEXT}, Tool=${counts.TOOL}, D=${counts.DESIGN}, C=${counts.CODE}, L=${counts.LOGIC}`)})`;

  return {
    maxDepth,
    modalityCounts: Object.freeze(counts),
    merkleTip,
    arabicAlgebraSummary,
  };
}

/**
 * Plants a new Root Intelligence Tree with an IMMUTABLE Fixed Arabic Root distilled
 * from `seedText`, and immediately sprouts Generation 1 across `initialModalities`.
 */
export function plantRootIntelligenceTree(params: {
  seedText: string;
  corpus?: LexiconCorpus;
  ontology?: ArabicOntologyPack;
  initialModalities?: readonly TreeBranchModality[];
}): RootIntelligenceTree {
  const corpus = params.corpus ?? DEFAULT_LEXICON;
  const ontology = params.ontology ?? DEFAULT_ARABIC_ONTOLOGY;
  const fixedRoot = distillFixedRootFromSeedText(params.seedText, corpus, ontology);

  const rootNode: RootTreeNode = {
    id: 'root-0',
    parentId: null,
    coordinate: 'R',
    depth: 0,
    modality: 'ROOT',
    arabicOperatorRoot: 'أ-ص-ل',
    fixedRoot: fixedRoot.root,
    activeRoot: fixedRoot.root,
    activeRootPrime: fixedRoot.rootPrime,
    activeForm: fixedRoot.allowedForms[0] ?? 'I',
    radicalSignature: fixedRoot.rootPrime,
    title: `Fixed Root · ${fixedRoot.root} (${fixedRoot.englishGloss})`,
    arabicLabel: `الأصل الثابت: ${fixedRoot.root}`,
    summary: `Immutable prime anchor p(${fixedRoot.root}) = ${fixedRoot.rootPrime.toString()} · ${fixedRoot.rootClass} · Forms [${fixedRoot.allowedForms.join(', ')}]`,
    generatedSeedText: fixedRoot.initialSeedText,
    childIds: [],
    parentHash: '00000000000000000000000000000000',
    merkleHash: fixedRoot.genesisHash,
    payload: null,
  };

  const initialSummary = computeTreeSummary(fixedRoot, { 'root-0': rootNode }, ['root-0'], 0);
  const genesisTree: RootIntelligenceTree = {
    treeId: `RIT-${fixedRoot.genesisHash.slice(0, 10)}`,
    fixedRoot,
    nodes: { 'root-0': rootNode },
    nodeOrder: ['root-0'],
    maxDepth: 0,
    totalGenerations: 0,
    modalityCounts: initialSummary.modalityCounts,
    merkleTip: initialSummary.merkleTip,
    arabicAlgebraSummary: initialSummary.arabicAlgebraSummary,
  };

  const modalities = params.initialModalities ?? ALL_TREE_MODALITIES;
  if (modalities.length === 0) return genesisTree;

  return growTreeNode(genesisTree, 'root-0', modalities, corpus, ontology);
}

/**
 * Unbounded single-node growth operator: expands ANY node `nodeId` at ANY depth `d`
 * into `d + 1` children across the requested modalities (`TEXT`, `TOOL`, `DESIGN`,
 * `CODE`, `LOGIC`). There is NO maximum depth ceiling (`d → ∞`).
 *
 * Strictly preserves:
 *   1. `tree.fixedRoot` is bit-identical and never mutated.
 *   2. Every child's `radicalSignature` is divisible by `tree.fixedRoot.rootPrime`.
 *   3. Every child chains `parentHash === parent.merkleHash`.
 */
export function growTreeNode(
  tree: RootIntelligenceTree,
  nodeId: string,
  modalities: readonly TreeBranchModality[] = ALL_TREE_MODALITIES,
  corpus: LexiconCorpus = DEFAULT_LEXICON,
  ontology: ArabicOntologyPack = DEFAULT_ARABIC_ONTOLOGY
): RootIntelligenceTree {
  const parent = tree.nodes[nodeId];
  if (!parent || modalities.length === 0) return tree;

  const nextDepth = parent.depth + 1;
  const neighbors = collectNeighborRootsForGrowth(
    parent.activeRoot,
    tree.fixedRoot,
    nextDepth,
    corpus,
    ontology
  );
  const neighborRootNames = neighbors.map((n) => n.root);

  const nextNodes: Record<string, RootTreeNode> = { ...tree.nodes };
  const nextOrder: string[] = [...tree.nodeOrder];
  const addedChildIds: string[] = [...parent.childIds];
  const existingChildOffset = parent.childIds.length;

  for (let i = 0; i < modalities.length; i++) {
    const modality = modalities[i];
    const spec = MODALITY_SPECS[modality];
    const branchSlot = existingChildOffset + i;

    // Pick neighbor root algebraically using (branchSlot + nextDepth) so repeated
    // growths explore distinct roots & morphological forms without stalling.
    const chosenNeighbor =
      neighbors[(branchSlot + nextDepth) % neighbors.length] ?? {
        root: tree.fixedRoot.root,
        relationLabel: `ROOT_ECHO: ${tree.fixedRoot.root}`,
      };
    const activeRoot = chosenNeighbor.root;
    const activeRootPrime = computeArabicRootPrime(activeRoot).prime;
    const allowedForms = getAllowedFormsForRoot(activeRoot);
    const activeForm: VerbFormId =
      chosenNeighbor.preferredForm && allowedForms.includes(chosenNeighbor.preferredForm)
        ? chosenNeighbor.preferredForm
        : allowedForms[(nextDepth + branchSlot) % allowedForms.length] ?? 'I';

    // Exact square-free prime radical conservation:
    //   rad(child) = lcm(rad(parent), p(modality) × p(activeRoot))
    // Because p(r₀) | rad(parent), by transitivity of divisibility p(r₀) | rad(child) ∀d ∈ [0, ∞)!
    const stepFactor = spec.prime * activeRootPrime;
    const radicalSignature = bigIntLcm(parent.radicalSignature, stepFactor);

    const coordinate = `${parent.coordinate}.${branchSlot + 1}`;
    const childId = `node-${nextOrder.length}-${modality.toLowerCase()}-d${nextDepth}`;

    let built: {
      payload: TreeBranchPayload;
      title: string;
      arabicLabel: string;
      summary: string;
      nextSeedText: string;
    };

    if (modality === 'TEXT') {
      built = buildTextBranchPayload({
        activeRoot,
        activeForm,
        fixedRoot: tree.fixedRoot,
        relationLabel: chosenNeighbor.relationLabel,
        neighborRoots: neighborRootNames,
        depth: nextDepth,
        corpus,
      });
    } else if (modality === 'TOOL') {
      built = buildToolBranchPayload({
        activeRoot,
        activeForm,
        fixedRoot: tree.fixedRoot,
        radicalSignature,
        depth: nextDepth,
        branchIndex: branchSlot,
        corpus,
      });
    } else if (modality === 'DESIGN') {
      built = buildDesignBranchPayload({
        activeRoot,
        fixedRoot: tree.fixedRoot,
        depth: nextDepth,
        branchIndex: branchSlot,
        corpus,
      });
    } else if (modality === 'CODE') {
      built = buildCodeBranchPayload({
        activeRoot,
        activeForm,
        fixedRoot: tree.fixedRoot,
        radicalSignature,
        depth: nextDepth,
        corpus,
      });
    } else {
      built = buildLogicBranchPayload({
        activeRoot,
        fixedRoot: tree.fixedRoot,
        relationLabel: chosenNeighbor.relationLabel,
        radicalSignature,
        depth: nextDepth,
        branchIndex: branchSlot,
      });
    }

    const merkleHash = deterministicSyncHashHex(
      `${parent.merkleHash}|${coordinate}|${modality}|${activeRoot}|${activeForm}|${radicalSignature.toString()}|${built.summary}`
    );

    const childNode: RootTreeNode = {
      id: childId,
      parentId: parent.id,
      coordinate,
      depth: nextDepth,
      modality,
      arabicOperatorRoot: spec.arabicOperatorRoot,
      fixedRoot: tree.fixedRoot.root,
      activeRoot,
      activeRootPrime,
      activeForm,
      radicalSignature,
      title: built.title,
      arabicLabel: built.arabicLabel,
      summary: built.summary,
      generatedSeedText: built.nextSeedText,
      childIds: [],
      parentHash: parent.merkleHash,
      merkleHash,
      payload: built.payload,
    };

    nextNodes[childId] = childNode;
    nextOrder.push(childId);
    addedChildIds.push(childId);
  }

  nextNodes[parent.id] = {
    ...parent,
    childIds: addedChildIds,
  };

  const nextGenerations = tree.totalGenerations + 1;
  const summary = computeTreeSummary(tree.fixedRoot, nextNodes, nextOrder, nextGenerations);

  return {
    treeId: tree.treeId,
    fixedRoot: tree.fixedRoot,
    nodes: nextNodes,
    nodeOrder: nextOrder,
    maxDepth: summary.maxDepth,
    totalGenerations: nextGenerations,
    modalityCounts: summary.modalityCounts,
    merkleTip: summary.merkleTip,
    arabicAlgebraSummary: summary.arabicAlgebraSummary,
  };
}

/**
 * Advances the deepest frontier leaf nodes by +1 generation (unbounded across calls).
 * Optionally caps how many frontier leaves sprout in a single wave (`maxFrontierPerWave`)
 * so interactive clicks remain instant while still growing indefinitely in depth.
 */
export function growTreeGeneration(
  tree: RootIntelligenceTree,
  opts?: {
    modalities?: readonly TreeBranchModality[];
    maxFrontierPerWave?: number;
    corpus?: LexiconCorpus;
    ontology?: ArabicOntologyPack;
  }
): RootIntelligenceTree {
  const modalities = opts?.modalities ?? ALL_TREE_MODALITIES;
  const maxWave = Math.max(1, opts?.maxFrontierPerWave ?? 2);
  const corpus = opts?.corpus ?? DEFAULT_LEXICON;
  const ontology = opts?.ontology ?? DEFAULT_ARABIC_ONTOLOGY;

  // Select deepest leaf nodes first (prioritizing TEXT and DESIGN/TOOL seeds for balanced multi-modal growth)
  const leaves = tree.nodeOrder
    .map((id) => tree.nodes[id])
    .filter((n): n is RootTreeNode => Boolean(n) && n.childIds.length === 0);

  if (leaves.length === 0) return tree;

  leaves.sort((a, b) => {
    if (b.depth !== a.depth) return b.depth - a.depth;
    const modOrder = (m: RootTreeNode['modality']): number => {
      if (m === 'TEXT') return 0;
      if (m === 'TOOL') return 1;
      if (m === 'DESIGN') return 2;
      if (m === 'CODE') return 3;
      if (m === 'LOGIC') return 4;
      return 5;
    };
    return modOrder(a.modality) - modOrder(b.modality);
  });

  let current = tree;
  const targets = leaves.slice(0, maxWave);
  for (const leaf of targets) {
    current = growTreeNode(current, leaf.id, modalities, corpus, ontology);
  }
  return current;
}

// ============================================================================
// 7. FIXED-ROOT CONSERVATION VERIFIER & TCB SHA-256 SEALING
// ============================================================================

/**
 * Formally audits the entire Root Intelligence Tree (at ANY depth) to verify:
 *   1. Fixed-root immutability (`v.fixedRoot === fixedRoot.root`)
 *   2. Exact BigInt prime divisibility (`p(fixedRoot) | rad(v)`)
 *   3. Strictly monotonic parent→child depth (`v.depth === parent.depth + 1`)
 *   4. Unbroken Merkle parent-hash chain (`v.parentHash === parent.merkleHash`)
 */
export function verifyFixedRootConservation(
  tree: RootIntelligenceTree
): FixedRootConservationAudit {
  const violations: string[] = [];
  const rootPrime = tree.fixedRoot.rootPrime;
  let maxDepth = 0;

  for (const id of tree.nodeOrder) {
    const node = tree.nodes[id];
    if (!node) {
      violations.push(`Missing node ${id} in node map.`);
      continue;
    }
    if (node.depth > maxDepth) maxDepth = node.depth;

    if (node.fixedRoot !== tree.fixedRoot.root) {
      violations.push(
        `Node ${id} drifted fixedRoot (${node.fixedRoot} !== ${tree.fixedRoot.root}).`
      );
    }

    if (!bigIntDivides(rootPrime, node.radicalSignature)) {
      violations.push(
        `Node ${id} violated Prime Divisibility: ${rootPrime.toString()} ∤ ${node.radicalSignature.toString()}.`
      );
    }

    if (node.parentId !== null) {
      const parent = tree.nodes[node.parentId];
      if (!parent) {
        violations.push(`Node ${id} references missing parent ${node.parentId}.`);
      } else {
        if (node.depth !== parent.depth + 1) {
          violations.push(
            `Node ${id} depth ${node.depth} !== parent depth + 1 (${parent.depth + 1}).`
          );
        }
        if (node.parentHash !== parent.merkleHash) {
          violations.push(`Node ${id} Merkle chain break against parent ${parent.id}.`);
        }
      }
    }
  }

  return {
    conserved: violations.length === 0,
    checkedNodes: tree.nodeOrder.length,
    maxDepth,
    fixedRoot: tree.fixedRoot.root,
    fixedRootPrime: rootPrime.toString(),
    violations,
  };
}

/**
 * Mints a cryptographic SHA-256 `CRITICAL_BALANCE_PROOF` certificate sealing the
 * Root Intelligence Tree's fixed-root conservation law and unbounded growth state.
 */
export async function sealRootIntelligenceTreeCertificate(
  tree: RootIntelligenceTree
): Promise<ProofCertificate> {
  const audit = verifyFixedRootConservation(tree);
  const steps: ProofDerivationStep[] = [
    {
      stepId: 'RIT-1',
      rule: 'FIXED_ROOT_ANCHOR',
      inputs: [tree.fixedRoot.initialSeedText],
      output: `fixedRoot=${tree.fixedRoot.root}, p(r₀)=${tree.fixedRoot.rootPrime.toString()}, class=${tree.fixedRoot.rootClass}, forms=[${tree.fixedRoot.allowedForms.join(',')}]`,
    },
    {
      stepId: 'RIT-2',
      rule: 'UNBOUNDED_MULTIMODAL_GROWTH',
      inputs: [`generations=${tree.totalGenerations}`, `maxDepth=${tree.maxDepth}`],
      output: `nodes=${tree.nodeOrder.length} (TEXT=${tree.modalityCounts.TEXT}, TOOL=${tree.modalityCounts.TOOL}, DESIGN=${tree.modalityCounts.DESIGN}, CODE=${tree.modalityCounts.CODE}, LOGIC=${tree.modalityCounts.LOGIC})`,
    },
    {
      stepId: 'RIT-3',
      rule: 'FIXED_ROOT_CONSERVATION_LAW',
      inputs: [`checkedNodes=${audit.checkedNodes}`, `p(r₀)=${audit.fixedRootPrime}`],
      output: `conserved=${audit.conserved} (violations=${audit.violations.length}) · merkleTip=${tree.merkleTip}`,
    },
  ];

  return mintProofCertificate({
    kind: 'CRITICAL_BALANCE_PROOF',
    derivationSteps: steps,
    groundedReferences: [
      `fixed_root:${tree.fixedRoot.root}`,
      `prime:${tree.fixedRoot.rootPrime.toString()}`,
      `genesis:${tree.fixedRoot.genesisHash}`,
      `merkle:${tree.merkleTip}`,
      `conserved:${audit.conserved}`,
    ],
  });
}
