/**
 * ============================================================================
 * MULTI-HOP RELATIONAL GCD PRIME LAW INDUCTION & LATENT PREDICATE INVENTION
 * (استقراء القوانين العلائقية متعدد القفزات واختراع الأصول الكامنة)
 * ============================================================================
 *
 * Pure algorithmic BigInt Prime–Shadow algebra (zero regex, zero hardcoding,
 * zero LLM) for discovering:
 *   1. 2-Hop Chained & Transitive Laws:
 *        ∀x, y, z.  r1(x, y) ∧ r2(y, z) ⇒ C(x, z)
 *   2. Fault-Tolerant Prime-Factor Consensus (Pairwise/Subset BigInt GCD):
 *        When real-world knowledge graphs have missing links (e.g. 20% missing
 *        bridges), strict all-instance GCD collapses to 1. Pairwise BigInt GCDs
 *        g_ij = gcd(G_i, G_j) harvest candidate prime factors p and score exact
 *        BigInt divisibility consensus ρ(p) = |{i : p | G_i}| / m ≥ τ_consensus,
 *        recovering true laws under missing links while still canceling noise!
 *   3. 3-Hop Recursive Law Synthesis & Latent Prime Predicate Invention (π_k):
 *        When a target relation C is explained by a 3-hop path r1 ∘ r2 ∘ r3
 *        (and not already explained by a 2-hop law), the engine factorizes the
 *        3-hop composition into TWO strictly binary 2-hop prime laws by
 *        inventing a reusable latent prime predicate π_k = (r1 ∘ r2):
 *          (a) r1(x, y) ∧ r2(y, w) ⇒ π_k(x, w)
 *          (b) π_k(x, w) ∧ r3(w, z) ⇒ C(x, z)
 *        Multiple 3-hop laws sharing prefix (r1 ∘ r2) share the SAME π_k!
 *   4. Strict Counterexample Falsification (COUNTEREXAMPLE_HALT):
 *        Any candidate rule matching a verified negative fact ¬C(x, z) is
 *        immediately rejected.
 */

import type { IRFactNode, IRRuleNode } from './canonicalIR';
import type { VerifiedFact } from './factStore';
import type { HornRule } from './generalReasoner';
import { bigIntDivides, bigIntGcd, PrimeBasisSpace } from './primeBasisAlgebra';
import { wrapLtrIsolate } from './stitchCompression';

// ============================================================================
// 1. TYPES
// ============================================================================

export interface RelationalTriple {
  readonly relation: string;
  readonly relationDisplay: string;
  readonly arabicRoot: string | null;
  readonly subject: string;
  readonly object: string;
  readonly polarity: 'POSITIVE' | 'NEGATIVE';
}

export type TreeGeodesicMotif =
  | 'ASCENT_CHAIN'
  | 'TRANSITIVE_ASCENT'
  | 'INVERSE_MIRROR'
  | 'SYMMETRY'
  | 'LCA_FORK'
  | 'DESCENT_CHAIN'
  | 'TREE_TRUNK_ASCENT'
  | 'LATENT_3HOP_GEODESIC';

export interface InventedLatentPredicate {
  readonly symbol: string;
  readonly arabicSymbol: string;
  readonly track: 'HORN_CHAIN' | 'IR_CHAIN';
  readonly firstRelation: string;
  readonly secondRelation: string;
  readonly reusedByConsequents: readonly string[];
  readonly formalDefinition: string;
  readonly arabicDefinition: string;
  readonly isTrunkAscent?: boolean;
}

export interface RelationalGcdCandidate {
  readonly id: string;
  readonly track: 'HORN_CHAIN' | 'IR_CHAIN';
  readonly hopDepth: 1 | 2 | 3;
  readonly treeMotif?: TreeGeodesicMotif;
  readonly firstRelation: string;
  readonly secondRelation: string;
  readonly thirdRelation?: string;
  readonly inventedLatentPredicate?: string;
  readonly consequentRelation: string;
  readonly isTransitive: boolean;
  readonly supportCount: number;
  readonly totalConsequentInstances: number;
  readonly consensusRatio: number;
  readonly recoveredViaFaultTolerance: boolean;
  readonly matchedGraphPairs: number;
  readonly verifiedPositiveMatches: number;
  readonly counterexampleHits: number;
  readonly sharedPrimeGcd: string;
  readonly formalNotation: string;
  readonly arabicNotation: string;
  readonly accepted: boolean;
  readonly rejectionReason?: string;
}

export interface RelationalGcdInductionResult {
  readonly inducedHornChains: readonly HornRule[];
  readonly inducedIRChains: readonly IRRuleNode[];
  readonly inventedLatentPredicates: readonly InventedLatentPredicate[];
  readonly candidates: readonly RelationalGcdCandidate[];
  readonly totalObservedTriples: number;
  readonly totalObserved2HopPaths: number;
  readonly totalObserved3HopPaths: number;
  readonly faultTolerantRecoveries: number;
}

export interface RelationalClosureDeduction {
  readonly relation: string;
  readonly subject: string;
  readonly object: string;
  readonly viaBridge: string;
  readonly ruleId: string;
  readonly depth: number;
  readonly confidence?: number;
}

export interface ExecutableTreeRule {
  readonly id: string;
  readonly r1: string;
  /** Empty string '' denotes a 1-hop rule (inverse mirror, symmetry, or trunk base/projection). */
  readonly r2: string;
  readonly consequent: string;
  /** Optional algebraic rule confidence in (0, 1] used for deterministic ranking (Filtered MRR). */
  readonly confidence?: number;
}

// ============================================================================
// 2. PURE CHARACTER NORMALIZER (ZERO REGEX)
// ============================================================================

function normalizeRelToken(raw: string): string {
  const s = raw.trim().toLowerCase();
  let out = '';
  let prevSpace = false;
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    // Strip Arabic diacritics (0x064B..0x065F, 0x0670) & tatweel (0x0640)
    if ((code >= 0x064b && code <= 0x065f) || code === 0x0670 || code === 0x0640) {
      continue;
    }
    const ch = s[i];
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      if (!prevSpace && out.length > 0) {
        out += '_';
        prevSpace = true;
      }
      continue;
    }
    prevSpace = false;
    out += ch;
  }
  while (out.endsWith('_')) out = out.slice(0, -1);
  return out;
}

function round4(x: number): number {
  return Math.round(x * 10000) / 10000;
}

function pairKeyOf(sub: string, obj: string): string {
  return `${sub}\u001f${obj}`;
}

function splitPairKey(pk: string): [string, string] {
  const idx = pk.indexOf('\u001f');
  if (idx < 0) return [pk, ''];
  return [pk.slice(0, idx), pk.slice(idx + 1)];
}

const INV_STEP_PREFIX = 'inv:';

export function isInverseStep(step: string): boolean {
  return step.startsWith(INV_STEP_PREFIX);
}

export function baseRelationOfStep(step: string): string {
  return step.startsWith(INV_STEP_PREFIX) ? step.slice(INV_STEP_PREFIX.length) : step;
}

export function invertStep(rel: string): string {
  return rel.startsWith(INV_STEP_PREFIX)
    ? rel.slice(INV_STEP_PREFIX.length)
    : `${INV_STEP_PREFIX}${rel}`;
}

function formatStepDisplay(
  step: string,
  relMeta: ReadonlyMap<string, { display: string; arabicRoot: string | null }>
): string {
  const base = baseRelationOfStep(step);
  const disp = relMeta.get(base)?.display ?? base;
  return isInverseStep(step) ? `${disp}⁻¹` : disp;
}

function hop1SymbolOf(step: string): string {
  return `hop1:${step}`;
}

function parseHop1Symbol(sym: string): string | null {
  if (!sym.startsWith('hop1:')) return null;
  const body = sym.slice(5);
  return body.length > 0 ? body : null;
}

function hop2SymbolOf(r1: string, r2: string): string {
  return `hop2:${r1}\u2218${r2}`;
}

function parseHop2Symbol(sym: string): [string, string] | null {
  if (!sym.startsWith('hop2:')) return null;
  const body = sym.slice(5);
  const idx = body.indexOf('\u2218');
  if (idx <= 0 || idx >= body.length - 1) return null;
  return [body.slice(0, idx), body.slice(idx + 1)];
}

function hop3SymbolOf(r1: string, r2: string, r3: string): string {
  return `hop3:${r1}\u2218${r2}\u2218${r3}`;
}

function parseHop3Symbol(sym: string): [string, string, string] | null {
  if (!sym.startsWith('hop3:')) return null;
  const body = sym.slice(5);
  const idx1 = body.indexOf('\u2218');
  if (idx1 <= 0) return null;
  const idx2 = body.indexOf('\u2218', idx1 + 1);
  if (idx2 <= idx1 + 1 || idx2 >= body.length - 1) return null;
  return [body.slice(0, idx1), body.slice(idx1 + 1, idx2), body.slice(idx2 + 1)];
}

function trunkPureSymbolOf(baseRel: string): string {
  return `trunk:${baseRel}`;
}

function parseTrunkPureSymbol(sym: string): string | null {
  if (!sym.startsWith('trunk:')) return null;
  const body = sym.slice(6);
  return body.length > 0 ? body : null;
}

function trunkJoinSymbolOf(baseRel: string, secondStep: string): string {
  return `trunkjoin:${baseRel}\u2218${secondStep}`;
}

function parseTrunkJoinSymbol(sym: string): [string, string] | null {
  if (!sym.startsWith('trunkjoin:')) return null;
  const body = sym.slice(10);
  const idx = body.indexOf('\u2218');
  if (idx <= 0 || idx >= body.length - 1) return null;
  return [body.slice(0, idx), body.slice(idx + 1)];
}

// ============================================================================
// 3. GRAPH CONSTRUCTION & BIDIRECTIONAL TREE PATH ENUMERATION
// ============================================================================

interface TrackGraphAnalysis {
  readonly positiveTriples: RelationalTriple[];
  readonly negativeTripleKeys: Set<string>;
  readonly positiveTripleKeys: Set<string>;
  readonly outEdges: Map<string, Array<{ rel: string; to: string }>>;
  readonly inEdges: Map<string, Array<{ rel: string; from: string }>>;
  readonly allNodes: Set<string>;
  readonly pairsByRel: Map<string, Set<string>>;
  readonly relMeta: Map<string, { display: string; arabicRoot: string | null }>;
}

function buildRelationalGraph(triples: readonly RelationalTriple[]): TrackGraphAnalysis {
  const positiveTriples: RelationalTriple[] = [];
  const negativeTripleKeys = new Set<string>();
  const positiveTripleKeys = new Set<string>();
  const outEdges = new Map<string, Array<{ rel: string; to: string }>>();
  const inEdges = new Map<string, Array<{ rel: string; from: string }>>();
  const allNodes = new Set<string>();
  const pairsByRel = new Map<string, Set<string>>();
  const relMeta = new Map<string, { display: string; arabicRoot: string | null }>();

  for (const t of triples) {
    const rel = normalizeRelToken(t.relation);
    const sub = normalizeRelToken(t.subject);
    const obj = normalizeRelToken(t.object);
    if (!rel || !sub || !obj || sub === obj) continue;

    if (!relMeta.has(rel)) {
      relMeta.set(rel, {
        display: t.relationDisplay || rel,
        arabicRoot: t.arabicRoot,
      });
    }

    const tripleKey = `${rel}\u001f${sub}\u001f${obj}`;
    if (t.polarity === 'NEGATIVE') {
      negativeTripleKeys.add(tripleKey);
      continue;
    }

    if (positiveTripleKeys.has(tripleKey)) continue;
    positiveTripleKeys.add(tripleKey);
    allNodes.add(sub);
    allNodes.add(obj);
    positiveTriples.push({
      relation: rel,
      relationDisplay: t.relationDisplay || rel,
      arabicRoot: t.arabicRoot,
      subject: sub,
      object: obj,
      polarity: 'POSITIVE',
    });

    const edges = outEdges.get(sub) ?? [];
    edges.push({ rel, to: obj });
    outEdges.set(sub, edges);

    const revEdges = inEdges.get(obj) ?? [];
    revEdges.push({ rel, from: sub });
    inEdges.set(obj, revEdges);

    const pSet = pairsByRel.get(rel) ?? new Set<string>();
    pSet.add(pairKeyOf(sub, obj));
    pairsByRel.set(rel, pSet);
  }

  return {
    positiveTriples,
    negativeTripleKeys,
    positiveTripleKeys,
    outEdges,
    inEdges,
    allNodes,
    pairsByRel,
    relMeta,
  };
}

/**
 * Returns all outgoing neighbors from `node` via a directed Tree step:
 *   - forward ascent `r`: follows outEdges matching `r`
 *   - inverse descent `inv:r`: follows inEdges matching `r`
 */
function getBidirectionalNeighbors(
  outEdges: ReadonlyMap<string, Array<{ rel: string; to: string }>>,
  inEdges: ReadonlyMap<string, Array<{ rel: string; from: string }>>,
  node: string,
  step: string
): string[] {
  const result: string[] = [];
  if (isInverseStep(step)) {
    const base = baseRelationOfStep(step);
    const incoming = inEdges.get(node);
    if (!incoming) return result;
    for (const e of incoming) {
      if (e.rel === base) result.push(e.from);
    }
  } else {
    const outgoing = outEdges.get(node);
    if (!outgoing) return result;
    for (const e of outgoing) {
      if (e.rel === step) result.push(e.to);
    }
  }
  return result;
}

/**
 * Enumerates all directed steps (both ascent `r` and descent `inv:r`) leaving `node`.
 */
function getAllBidirectionalStepsFrom(
  graph: TrackGraphAnalysis,
  node: string
): Array<{ step: string; to: string }> {
  const out: Array<{ step: string; to: string }> = [];
  const forward = graph.outEdges.get(node);
  if (forward) {
    for (const e of forward) {
      out.push({ step: e.rel, to: e.to });
    }
  }
  const backward = graph.inEdges.get(node);
  if (backward) {
    for (const e of backward) {
      out.push({ step: invertStep(e.rel), to: e.from });
    }
  }
  return out;
}

/**
 * Enumerates all distinct 2-hop compositions (r1 ∘ r2) connecting x → y → z
 * with intermediate bridge y ≠ x and y ≠ z.
 */
function find2HopCompositionsBetween(
  graph: TrackGraphAnalysis,
  x: string,
  z: string
): Set<string> {
  const result = new Set<string>();
  const firstHop = graph.outEdges.get(x);
  if (!firstHop || firstHop.length === 0) return result;

  for (const e1 of firstHop) {
    const y = e1.to;
    if (y === x || y === z) continue;
    const secondHop = graph.outEdges.get(y);
    if (!secondHop) continue;
    for (const e2 of secondHop) {
      if (e2.to === z) {
        result.add(hop2SymbolOf(e1.rel, e2.rel));
      }
    }
  }
  return result;
}

/**
 * Enumerates all distinct simple 3-hop compositions (r1 ∘ r2 ∘ r3) connecting
 * x → y → w → z with distinct intermediate nodes y, w ∉ {x, z} and y ≠ w.
 */
function find3HopCompositionsBetween(
  graph: TrackGraphAnalysis,
  x: string,
  z: string,
  maxPathsPerPair = 32
): Set<string> {
  const result = new Set<string>();
  const hop1 = graph.outEdges.get(x);
  if (!hop1 || hop1.length === 0) return result;

  for (const e1 of hop1) {
    const y = e1.to;
    if (y === x || y === z) continue;
    const hop2 = graph.outEdges.get(y);
    if (!hop2) continue;
    for (const e2 of hop2) {
      const w = e2.to;
      if (w === x || w === y || w === z) continue;
      const hop3 = graph.outEdges.get(w);
      if (!hop3) continue;
      for (const e3 of hop3) {
        if (e3.to === z) {
          result.add(hop3SymbolOf(e1.rel, e2.rel, e3.rel));
          if (result.size >= maxPathsPerPair) return result;
        }
      }
    }
  }
  return result;
}

/**
 * Computes all distinct (x, z) pairs reached by a specific 2-hop composition r1 ∘ r2
 * across the entire graph, checking exact positive hits and negative counterexamples.
 */
function audit2HopCompositionOnGraph(
  graph: TrackGraphAnalysis,
  r1: string,
  r2: string,
  conseqRel: string
): {
  matchedPairs: number;
  verifiedPositives: number;
  counterexampleHits: number;
} {
  const seenPairs = new Set<string>();
  let verifiedPositives = 0;
  let counterexampleHits = 0;

  for (const [x, edges1] of graph.outEdges.entries()) {
    for (const e1 of edges1) {
      if (e1.rel !== r1) continue;
      const y = e1.to;
      if (y === x) continue;
      const edges2 = graph.outEdges.get(y);
      if (!edges2) continue;
      for (const e2 of edges2) {
        if (e2.rel !== r2) continue;
        const z = e2.to;
        if (z === x || z === y) continue;
        const pk = pairKeyOf(x, z);
        if (seenPairs.has(pk)) continue;
        seenPairs.add(pk);

        const posKey = `${conseqRel}\u001f${x}\u001f${z}`;
        if (graph.negativeTripleKeys.has(posKey)) {
          counterexampleHits++;
        } else if (graph.positiveTripleKeys.has(posKey)) {
          verifiedPositives++;
        }
      }
    }
  }

  return {
    matchedPairs: seenPairs.size,
    verifiedPositives,
    counterexampleHits,
  };
}

/**
 * Computes all distinct (x, z) pairs reached by a specific 3-hop composition r1 ∘ r2 ∘ r3
 * across the entire graph, checking exact positive hits and negative counterexamples.
 */
function audit3HopCompositionOnGraph(
  graph: TrackGraphAnalysis,
  r1: string,
  r2: string,
  r3: string,
  conseqRel: string
): {
  matchedPairs: number;
  verifiedPositives: number;
  counterexampleHits: number;
} {
  const seenPairs = new Set<string>();
  let verifiedPositives = 0;
  let counterexampleHits = 0;

  for (const [x, edges1] of graph.outEdges.entries()) {
    for (const e1 of edges1) {
      if (e1.rel !== r1) continue;
      const y = e1.to;
      if (y === x) continue;
      const edges2 = graph.outEdges.get(y);
      if (!edges2) continue;
      for (const e2 of edges2) {
        if (e2.rel !== r2) continue;
        const w = e2.to;
        if (w === x || w === y) continue;
        const edges3 = graph.outEdges.get(w);
        if (!edges3) continue;
        for (const e3 of edges3) {
          if (e3.rel !== r3) continue;
          const z = e3.to;
          if (z === x || z === y || z === w) continue;
          const pk = pairKeyOf(x, z);
          if (seenPairs.has(pk)) continue;
          seenPairs.add(pk);

          const posKey = `${conseqRel}\u001f${x}\u001f${z}`;
          if (graph.negativeTripleKeys.has(posKey)) {
            counterexampleHits++;
          } else if (graph.positiveTripleKeys.has(posKey)) {
            verifiedPositives++;
          }
        }
      }
    }
  }

  return {
    matchedPairs: seenPairs.size,
    verifiedPositives,
    counterexampleHits,
  };
}

/**
 * Enumerates bidirectional 1-hop inverse steps `inv:r(x, z)` (i.e. `r(z, x)` holds).
 */
function find1HopInverseStepsBetween(
  graph: TrackGraphAnalysis,
  x: string,
  z: string
): Set<string> {
  const result = new Set<string>();
  const incomingX = graph.inEdges.get(x);
  if (!incomingX) return result;
  for (const e of incomingX) {
    if (e.from === z) {
      result.add(hop1SymbolOf(invertStep(e.rel)));
    }
  }
  return result;
}

/**
 * Audits a 1-hop step `step(x, z) ⇒ conseqRel(x, z)` across the entire graph.
 */
function audit1HopStepOnGraph(
  graph: TrackGraphAnalysis,
  step: string,
  conseqRel: string
): {
  matchedPairs: number;
  verifiedPositives: number;
  counterexampleHits: number;
} {
  const seenPairs = new Set<string>();
  let verifiedPositives = 0;
  let counterexampleHits = 0;

  for (const x of graph.allNodes) {
    const targets = getBidirectionalNeighbors(graph.outEdges, graph.inEdges, x, step);
    for (const z of targets) {
      if (z === x) continue;
      const pk = pairKeyOf(x, z);
      if (seenPairs.has(pk)) continue;
      seenPairs.add(pk);

      const posKey = `${conseqRel}\u001f${x}\u001f${z}`;
      if (graph.negativeTripleKeys.has(posKey)) {
        counterexampleHits++;
      } else if (graph.positiveTripleKeys.has(posKey)) {
        verifiedPositives++;
      }
    }
  }

  return {
    matchedPairs: seenPairs.size,
    verifiedPositives,
    counterexampleHits,
  };
}

/**
 * Enumerates bidirectional 2-hop Tree geodesics (at least one descent step `inv:`)
 * connecting x → y → z with y ≠ x, y ≠ z, x ≠ z (enforcing LCA irreflexivity).
 */
function findBidirectional2HopBetween(
  graph: TrackGraphAnalysis,
  x: string,
  z: string,
  forbiddenBaseRels: ReadonlySet<string>
): Set<string> {
  const result = new Set<string>();
  if (x === z) return result;
  const firstSteps = getAllBidirectionalStepsFrom(graph, x);
  for (const e1 of firstSteps) {
    const base1 = baseRelationOfStep(e1.step);
    if (forbiddenBaseRels.has(base1)) continue;
    const y = e1.to;
    if (y === x || y === z) continue;
    const secondSteps = getAllBidirectionalStepsFrom(graph, y);
    for (const e2 of secondSteps) {
      if (e2.to !== z) continue;
      const base2 = baseRelationOfStep(e2.step);
      if (forbiddenBaseRels.has(base2)) continue;
      // Only bidirectional paths (pure forward ↑∘↑ already handled in Pass A)
      if (!isInverseStep(e1.step) && !isInverseStep(e2.step)) continue;
      result.add(hop2SymbolOf(e1.step, e2.step));
    }
  }
  return result;
}

/**
 * Audits a bidirectional 2-hop geodesic `step1(x, y) ∧ step2(y, z) ∧ x ≠ z ⇒ conseqRel(x, z)`.
 */
function auditBidirectional2HopOnGraph(
  graph: TrackGraphAnalysis,
  step1: string,
  step2: string,
  conseqRel: string
): {
  matchedPairs: number;
  verifiedPositives: number;
  counterexampleHits: number;
} {
  const seenPairs = new Set<string>();
  let verifiedPositives = 0;
  let counterexampleHits = 0;

  for (const x of graph.allNodes) {
    const ys = getBidirectionalNeighbors(graph.outEdges, graph.inEdges, x, step1);
    for (const y of ys) {
      if (y === x) continue;
      const zs = getBidirectionalNeighbors(graph.outEdges, graph.inEdges, y, step2);
      for (const z of zs) {
        if (z === x || z === y) continue;
        const pk = pairKeyOf(x, z);
        if (seenPairs.has(pk)) continue;
        seenPairs.add(pk);

        const posKey = `${conseqRel}\u001f${x}\u001f${z}`;
        if (graph.negativeTripleKeys.has(posKey)) {
          counterexampleHits++;
        } else if (graph.positiveTripleKeys.has(posKey)) {
          verifiedPositives++;
        }
      }
    }
  }

  return {
    matchedPairs: seenPairs.size,
    verifiedPositives,
    counterexampleHits,
  };
}

/**
 * Enumerates simple bidirectional 3-hop Tree geodesics (at least one `inv:` step)
 * connecting x → y → w → z with all 4 nodes distinct (enforcing LCA non-overlap y ≠ z, x ≠ w).
 */
function findBidirectional3HopBetween(
  graph: TrackGraphAnalysis,
  x: string,
  z: string,
  forbiddenBaseRels: ReadonlySet<string>,
  maxPathsPerPair = 32
): Set<string> {
  const result = new Set<string>();
  if (x === z) return result;
  const s1List = getAllBidirectionalStepsFrom(graph, x);
  for (const e1 of s1List) {
    if (forbiddenBaseRels.has(baseRelationOfStep(e1.step))) continue;
    const y = e1.to;
    if (y === x || y === z) continue;
    const s2List = getAllBidirectionalStepsFrom(graph, y);
    for (const e2 of s2List) {
      if (forbiddenBaseRels.has(baseRelationOfStep(e2.step))) continue;
      const w = e2.to;
      if (w === x || w === y || w === z) continue;
      const s3List = getAllBidirectionalStepsFrom(graph, w);
      for (const e3 of s3List) {
        if (e3.to !== z) continue;
        if (forbiddenBaseRels.has(baseRelationOfStep(e3.step))) continue;
        if (!isInverseStep(e1.step) && !isInverseStep(e2.step) && !isInverseStep(e3.step)) {
          continue;
        }
        result.add(hop3SymbolOf(e1.step, e2.step, e3.step));
        if (result.size >= maxPathsPerPair) return result;
      }
    }
  }
  return result;
}

/**
 * Audits a simple bidirectional 3-hop geodesic `s1 ∘ s2 ∘ s3 ⇒ conseqRel` with all 4 nodes distinct.
 */
function auditBidirectional3HopOnGraph(
  graph: TrackGraphAnalysis,
  s1: string,
  s2: string,
  s3: string,
  conseqRel: string
): {
  matchedPairs: number;
  verifiedPositives: number;
  counterexampleHits: number;
} {
  const seenPairs = new Set<string>();
  let verifiedPositives = 0;
  let counterexampleHits = 0;

  for (const x of graph.allNodes) {
    const ys = getBidirectionalNeighbors(graph.outEdges, graph.inEdges, x, s1);
    for (const y of ys) {
      if (y === x) continue;
      const ws = getBidirectionalNeighbors(graph.outEdges, graph.inEdges, y, s2);
      for (const w of ws) {
        if (w === x || w === y) continue;
        const zs = getBidirectionalNeighbors(graph.outEdges, graph.inEdges, w, s3);
        for (const z of zs) {
          if (z === x || z === y || z === w) continue;
          const pk = pairKeyOf(x, z);
          if (seenPairs.has(pk)) continue;
          seenPairs.add(pk);

          const posKey = `${conseqRel}\u001f${x}\u001f${z}`;
          if (graph.negativeTripleKeys.has(posKey)) {
            counterexampleHits++;
          } else if (graph.positiveTripleKeys.has(posKey)) {
            verifiedPositives++;
          }
        }
      }
    }
  }

  return {
    matchedPairs: seenPairs.size,
    verifiedPositives,
    counterexampleHits,
  };
}

/**
 * Computes bounded positive transitive reachability depths `minDepth(x, y) ∈ [1..maxDepth]`
 * along every self-chaining hierarchical relation `r` (∃a,b,c: r(a,b) ∧ r(b,c)).
 * This models Variable-Depth Tree-Root Ascent (`r⁺`, الجذع الموزون).
 */
function computeSelfChainingTrunkReachability(
  graph: TrackGraphAnalysis,
  maxDepth = 6
): Map<string, Map<string, Map<string, number>>> {
  const trunkReach = new Map<string, Map<string, Map<string, number>>>();

  for (const rel of graph.pairsByRel.keys()) {
    // Check if `rel` genuinely self-chains at least once (a → b → c)
    let has2HopSelfChain = false;
    for (const [x, edges] of graph.outEdges.entries()) {
      for (const e1 of edges) {
        if (e1.rel !== rel || e1.to === x) continue;
        const nextEdges = graph.outEdges.get(e1.to);
        if (nextEdges?.some((e2) => e2.rel === rel && e2.to !== x && e2.to !== e1.to)) {
          has2HopSelfChain = true;
          break;
        }
      }
      if (has2HopSelfChain) break;
    }
    if (!has2HopSelfChain) continue;

    const bySource = new Map<string, Map<string, number>>();
    for (const [start, edges] of graph.outEdges.entries()) {
      const directTargets = edges
        .filter((e) => e.rel === rel && e.to !== start)
        .map((e) => e.to);
      if (directTargets.length === 0) continue;

      const distMap = new Map<string, number>();
      const queue: Array<{ node: string; depth: number }> = [];
      for (const t of directTargets) {
        if (!distMap.has(t)) {
          distMap.set(t, 1);
          queue.push({ node: t, depth: 1 });
        }
      }

      let head = 0;
      while (head < queue.length) {
        const cur = queue[head++];
        if (cur.depth >= maxDepth) continue;
        const out = graph.outEdges.get(cur.node);
        if (!out) continue;
        for (const e of out) {
          if (e.rel !== rel || e.to === start) continue;
          if (!distMap.has(e.to)) {
            distMap.set(e.to, cur.depth + 1);
            queue.push({ node: e.to, depth: cur.depth + 1 });
          }
        }
      }

      if (distMap.size > 0) {
        bySource.set(start, distMap);
      }
    }

    if (bySource.size > 0) {
      trunkReach.set(rel, bySource);
    }
  }

  return trunkReach;
}

/**
 * Audits either pure trunk ascent `r⁺(x, z) ⇒ C(x, z)` (when `secondStep === ''`)
 * or trunk-anchored join `r⁺(x, y) ∧ secondStep(y, z) ⇒ C(x, z)` across the graph.
 */
function auditTrunkAscentOnGraph(
  graph: TrackGraphAnalysis,
  reachMap: ReadonlyMap<string, ReadonlyMap<string, number>>,
  secondStep: string,
  conseqRel: string
): {
  matchedPairs: number;
  verifiedPositives: number;
  counterexampleHits: number;
} {
  const seenPairs = new Set<string>();
  let verifiedPositives = 0;
  let counterexampleHits = 0;

  for (const [x, targets] of reachMap.entries()) {
    for (const y of targets.keys()) {
      if (y === x) continue;
      if (secondStep === '') {
        const pk = pairKeyOf(x, y);
        if (seenPairs.has(pk)) continue;
        seenPairs.add(pk);
        const posKey = `${conseqRel}\u001f${x}\u001f${y}`;
        if (graph.negativeTripleKeys.has(posKey)) {
          counterexampleHits++;
        } else if (graph.positiveTripleKeys.has(posKey)) {
          verifiedPositives++;
        }
      } else {
        const zs = getBidirectionalNeighbors(graph.outEdges, graph.inEdges, y, secondStep);
        for (const z of zs) {
          if (z === x || z === y) continue;
          const pk = pairKeyOf(x, z);
          if (seenPairs.has(pk)) continue;
          seenPairs.add(pk);
          const posKey = `${conseqRel}\u001f${x}\u001f${z}`;
          if (graph.negativeTripleKeys.has(posKey)) {
            counterexampleHits++;
          } else if (graph.positiveTripleKeys.has(posKey)) {
            verifiedPositives++;
          }
        }
      }
    }
  }

  return {
    matchedPairs: seenPairs.size,
    verifiedPositives,
    counterexampleHits,
  };
}

// ============================================================================
// 4. FAULT-TOLERANT PAIRWISE BIGINT GCD PRIME CONSENSUS
// ============================================================================

interface PrimeConsensusFactor {
  readonly prime: bigint;
  readonly symbol: string;
  readonly exactSupportCount: number;
  readonly totalInstances: number;
  readonly consensusRatio: number;
  readonly recoveredViaFaultTolerance: boolean;
  readonly representativeGcd: bigint;
}

/**
 * Pure algorithmic Fault-Tolerant Prime-Factor Consensus:
 *   1. Encodes each instance's observed paths into an exact BigInt squarefree radical G_i.
 *   2. Computes exact global GCD G_all = gcd(G_1, ..., G_m).
 *   3. Also computes pairwise BigInt GCDs g_ij = gcd(G_i, G_j) to recover prime factors
 *      when up to (1 - minConsensusRatio) of real-world training instances have missing
 *      bridges (where G_all collapses to 1!).
 *   4. Scores each candidate prime p purely via exact BigInt divisibility (p | G_i) across
 *      all m instances and returns those passing both `minSupport` and `minConsensusRatio`.
 */
function extractFaultTolerantPrimeConsensus(params: {
  instanceRadicals: readonly bigint[];
  totalInstances: number;
  primeSpace: PrimeBasisSpace;
  minSupport: number;
  minConsensusRatio: number;
}): PrimeConsensusFactor[] {
  const { instanceRadicals, totalInstances, primeSpace, minSupport, minConsensusRatio } = params;
  if (instanceRadicals.length < minSupport || totalInstances < minSupport) return [];

  // Step 1: Exact global GCD across all instances (including missing-bridge instances => 1n)
  let globalGcd = totalInstances > instanceRadicals.length ? 1n : 0n;
  if (globalGcd === 0n) {
    for (const rad of instanceRadicals) {
      globalGcd = globalGcd === 0n ? rad : bigIntGcd(globalGcd, rad);
      if (globalGcd <= 1n) break;
    }
  }

  // Step 2: Harvest candidate primes from pairwise BigInt GCDs g_ij = gcd(G_i, G_j)
  const candidatePrimeMap = new Map<bigint, { symbol: string; repGcd: bigint }>();
  const n = instanceRadicals.length;
  for (let i = 0; i < n; i++) {
    if (instanceRadicals[i] <= 1n) continue;
    for (let j = i + 1; j < n; j++) {
      if (instanceRadicals[j] <= 1n) continue;
      const g = bigIntGcd(instanceRadicals[i], instanceRadicals[j]);
      if (g <= 1n) continue;
      const decoded = primeSpace.decodeProduct(g);
      for (const f of decoded) {
        if (!candidatePrimeMap.has(f.prime)) {
          candidatePrimeMap.set(f.prime, { symbol: f.symbol, repGcd: g });
        }
      }
    }
  }

  // Step 3: Exact BigInt divisibility consensus check p | G_i across ALL instances
  const results: PrimeConsensusFactor[] = [];
  for (const [prime, info] of candidatePrimeMap.entries()) {
    let supportCount = 0;
    for (const rad of instanceRadicals) {
      if (rad > 1n && bigIntDivides(prime, rad)) {
        supportCount++;
      }
    }
    const ratio = totalInstances > 0 ? supportCount / totalInstances : 0;
    if (supportCount >= minSupport && ratio >= minConsensusRatio) {
      const wasInGlobalGcd = globalGcd > 1n && bigIntDivides(prime, globalGcd);
      results.push({
        prime,
        symbol: info.symbol,
        exactSupportCount: supportCount,
        totalInstances,
        consensusRatio: round4(ratio),
        recoveredViaFaultTolerance: !wasInGlobalGcd,
        representativeGcd: wasInGlobalGcd ? globalGcd : info.repGcd,
      });
    }
  }

  // Deterministic ordering: highest consensus ratio first, then highest support, then symbol
  results.sort((a, b) => {
    if (b.consensusRatio !== a.consensusRatio) return b.consensusRatio - a.consensusRatio;
    if (b.exactSupportCount !== a.exactSupportCount) return b.exactSupportCount - a.exactSupportCount;
    return a.symbol < b.symbol ? -1 : a.symbol > b.symbol ? 1 : 0;
  });

  return results;
}

// ============================================================================
// 5. CORE MULTI-HOP TRACK RUNNER (2-HOP + 3-HOP LATENT PREDICATE INVENTION)
// ============================================================================

interface AcceptedTreeRuleSpec {
  readonly id: string;
  readonly r1: string;
  /** Empty string '' denotes a 1-hop rule (inverse mirror, symmetry, trunk base copy, or pure trunk projection). */
  readonly r2: string;
  readonly conseq: string;
  readonly r1Meta: { display: string; arabicRoot: string | null };
  readonly r2Meta: { display: string; arabicRoot: string | null };
  readonly conseqMeta: { display: string; arabicRoot: string | null };
  readonly hopDepth: 1 | 2 | 3;
  readonly treeMotif: TreeGeodesicMotif;
  readonly supportCount: number;
  readonly consensusRatio: number;
  readonly empiricalPrecision: number;
  readonly sharedGcd: bigint;
  readonly formalNotation: string;
  readonly arabicNotation: string;
  readonly isLatentDefinition?: boolean;
  readonly isTrunkInfrastructure?: boolean;
  readonly usesLatentPredicate?: string;
}

function formatStepAtomFormal(
  track: 'HORN_CHAIN' | 'IR_CHAIN',
  step: string,
  relMeta: ReadonlyMap<string, { display: string; arabicRoot: string | null }>,
  fromVar: string,
  toVar: string
): string {
  const base = baseRelationOfStep(step);
  const disp = relMeta.get(base)?.display ?? base;
  const inv = isInverseStep(step);
  if (track === 'HORN_CHAIN') {
    const v1 = inv ? `?${toVar.toUpperCase()}` : `?${fromVar.toUpperCase()}`;
    const v2 = inv ? `?${fromVar.toUpperCase()}` : `?${toVar.toUpperCase()}`;
    return `Fact(${base}, ${v1}, ${v2})`;
  }
  return inv ? `${disp}(${toVar}, ${fromVar})` : `${disp}(${fromVar}, ${toVar})`;
}

function runRelationalTrackGcd(params: {
  track: 'HORN_CHAIN' | 'IR_CHAIN';
  triples: readonly RelationalTriple[];
  existingSignatures: Set<string>;
  minSupport: number;
  maxNewLaws: number;
  minConsensusRatio: number;
  idStartIndex: number;
  latentStartIndex: number;
}): {
  candidates: RelationalGcdCandidate[];
  acceptedSpecs: AcceptedTreeRuleSpec[];
  inventedLatents: InventedLatentPredicate[];
  total2HopObserved: number;
  total3HopObserved: number;
  faultTolerantRecoveries: number;
} {
  const graph = buildRelationalGraph(params.triples);
  const candidates: RelationalGcdCandidate[] = [];
  const acceptedSpecs: AcceptedTreeRuleSpec[] = [];
  const inventedLatents: InventedLatentPredicate[] = [];
  let faultTolerantRecoveries = 0;

  // Prime–Shadow Direction Sets (Al-Mīzān Theorem):
  //   - explainedRelations: targets already explained by an accepted law
  //   - passAPrimePremises: base prime generators used in Pass A forward laws
  //   - passAShadowRelations: composite shadow targets induced in Pass A (never inverted to explain a prime!)
  const explainedRelations = new Set<string>();
  const passAPrimePremises = new Set<string>();
  const passAShadowRelations = new Set<string>();

  // Precompute exact 1-hop mutual inverse dualities (e.g. parent ↔ child_of) so Stage 1
  // never mistakes a trivial inverse-backtrack cancellation (e.g. grandparent ∘ child_of ⇒ parent)
  // for a generative 2-hop ascent law.
  const inverseDualOf = new Map<string, Set<string>>();
  {
    const relList = Array.from(graph.pairsByRel.keys());
    for (const rA of relList) {
      const pairsA = graph.pairsByRel.get(rA)!;
      if (pairsA.size < params.minSupport) continue;
      for (const rB of relList) {
        if (rA === rB) continue;
        const pairsB = graph.pairsByRel.get(rB)!;
        if (pairsB.size < params.minSupport) continue;
        let overlap = 0;
        for (const pk of pairsA) {
          const [x, z] = splitPairKey(pk);
          if (pairsB.has(pairKeyOf(z, x))) overlap++;
        }
        if (
          overlap >= params.minSupport &&
          overlap / pairsA.size >= params.minConsensusRatio &&
          overlap / pairsB.size >= params.minConsensusRatio
        ) {
          const auditA = audit1HopStepOnGraph(graph, invertStep(rB), rA);
          const auditB = audit1HopStepOnGraph(graph, invertStep(rA), rB);
          if (auditA.counterexampleHits === 0 && auditB.counterexampleHits === 0) {
            const setA = inverseDualOf.get(rA) ?? new Set<string>();
            setA.add(rB);
            inverseDualOf.set(rA, setA);
          }
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // PASS A — STAGE 1: Forward 2-Hop Ascent (↑ ∘ ↑) Fault-Tolerant BigInt GCD
  // -------------------------------------------------------------------------
  const pair2HopByConseq = new Map<
    string,
    {
      totalPairs: number;
      rawPairCount: number;
      connectedInstances: Array<{ pk: string; paths: Set<string> }>;
    }
  >();
  const all2HopSymbols: string[] = [];
  let total2HopObserved = 0;

  for (const [conseqRel, pairSet] of graph.pairsByRel.entries()) {
    if (pairSet.size < params.minSupport) continue;
    const connected: Array<{ pk: string; paths: Set<string> }> = [];

    for (const pk of pairSet) {
      const [x, z] = splitPairKey(pk);
      const paths = find2HopCompositionsBetween(graph, x, z);
      if (paths.size > 0) {
        total2HopObserved += paths.size;
        for (const sym of paths) all2HopSymbols.push(sym);
        connected.push({ pk, paths });
      }
    }

    if (connected.length >= params.minSupport) {
      const isLikelyBaseRelation = Array.from(pairSet).some((pk) => {
        const [x, z] = splitPairKey(pk);
        const outZ = graph.outEdges.get(z);
        return (
          (outZ?.some((e) => e.rel === conseqRel) ?? false) &&
          find2HopCompositionsBetween(graph, x, z).size === 0
        );
      });
      pair2HopByConseq.set(conseqRel, {
        totalPairs: isLikelyBaseRelation ? connected.length : pairSet.size,
        rawPairCount: pairSet.size,
        connectedInstances: connected,
      });
    }
  }

  const primeSpace2 = new PrimeBasisSpace(all2HopSymbols);
  let seq = params.idStartIndex;
  const sortedConseqs2 = Array.from(pair2HopByConseq.keys()).sort();

  for (const conseqRel of sortedConseqs2) {
    if (acceptedSpecs.length >= params.maxNewLaws) break;
    const entry = pair2HopByConseq.get(conseqRel)!;
    const radicals = entry.connectedInstances.map(
      (inst) => primeSpace2.encodeSymbols(Array.from(inst.paths)).radical
    );

    const consensusFactors = extractFaultTolerantPrimeConsensus({
      instanceRadicals: radicals,
      totalInstances: entry.totalPairs,
      primeSpace: primeSpace2,
      minSupport: params.minSupport,
      minConsensusRatio: params.minConsensusRatio,
    });

    const hasExactConsensus = consensusFactors.some((f) => !f.recoveredViaFaultTolerance);
    const duals = inverseDualOf.get(conseqRel);

    interface Stage1ValidCandidate {
      factor: (typeof consensusFactors)[number];
      r1: string;
      r2: string;
      sig: string;
      isTransitive: boolean;
      motif: TreeGeodesicMotif;
      r1Meta: { display: string; arabicRoot: string | null };
      r2Meta: { display: string; arabicRoot: string | null };
      conseqMeta: { display: string; arabicRoot: string | null };
      audit: ReturnType<typeof audit2HopCompositionOnGraph>;
      empiricalPrecision: number;
      formalNotation: string;
      arabicNotation: string;
    }

    const validCandidates: Stage1ValidCandidate[] = [];
    let alreadyExplainedByExisting = false;

    for (const factor of consensusFactors) {
      if (hasExactConsensus && factor.recoveredViaFaultTolerance) continue;

      const parsed = parseHop2Symbol(factor.symbol);
      if (!parsed) continue;
      const [r1, r2] = parsed;

      // Algebraic cleanliness guards:
      //  1. Reject half-circular rules where exactly one premise equals the consequent
      //     (e.g. sibling ∘ ancestor ⇒ ancestor, same_state ∘ city_in ⇒ city_in).
      //  2. Reject inverse-backtrack cancellations where a premise is the exact 1-hop
      //     inverse dual of the consequent (e.g. grandparent ∘ child_of ⇒ parent).
      //  3. Route inverse-dual compositions (r1 ↔ r2, e.g. parent ∘ child_of) to Stage 5
      //     LCA Fork where irreflexivity (x ≠ z) is provably enforced.
      if ((r1 === conseqRel) !== (r2 === conseqRel)) continue;
      if (duals && (duals.has(r1) || duals.has(r2))) continue;
      if (inverseDualOf.get(r1)?.has(r2)) continue;

      const sig = `${r1}\u2218${r2}=>${conseqRel}`;
      if (params.existingSignatures.has(sig)) {
        explainedRelations.add(conseqRel);
        passAPrimePremises.add(r1);
        passAPrimePremises.add(r2);
        if (!(r1 === conseqRel && r2 === conseqRel)) {
          passAShadowRelations.add(conseqRel);
        }
        alreadyExplainedByExisting = true;
        break;
      }

      const isTransitive = r1 === conseqRel && r2 === conseqRel;
      // Only transitive self-compositions (r ∘ r ⇒ r) may use the connected subset denominator;
      // non-transitive rules MUST satisfy minConsensusRatio over ALL instances of conseqRel!
      // And if conseqRel already has an exact 1-hop inverse dual (e.g. parent ↔ child_of),
      // a partial 2-hop rule (like 60% uncle_aunt ∘ sibling ⇒ parent) must NEVER preempt it.
      const minStage1Consensus = duals && duals.size > 0 ? 0.9 : params.minConsensusRatio;
      if (!isTransitive && factor.exactSupportCount / entry.rawPairCount < minStage1Consensus) {
        continue;
      }

      const audit = audit2HopCompositionOnGraph(graph, r1, r2, conseqRel);
      const motif: TreeGeodesicMotif = isTransitive ? 'TRANSITIVE_ASCENT' : 'ASCENT_CHAIN';
      const r1Meta = graph.relMeta.get(r1) ?? { display: r1, arabicRoot: null };
      const r2Meta = graph.relMeta.get(r2) ?? { display: r2, arabicRoot: null };
      const conseqMeta = graph.relMeta.get(conseqRel) ?? { display: conseqRel, arabicRoot: null };

      const formalNotation =
        params.track === 'HORN_CHAIN'
          ? `Fact(${r1}, ?X, ?Y) ∧ Fact(${r2}, ?Y, ?Z) ⇒ Entails(${conseqRel}, ?X, ?Z)`
          : `∀x,y,z. (${r1Meta.display}(x, y) ∧ ${r2Meta.display}(y, z)) ⇒ ${conseqMeta.display}(x, z)`;

      const arabicNotation = `\u2067س-ل-س\u2069(${wrapLtrIsolate(`gcd=${factor.representativeGcd.toString()}, ρ=${factor.consensusRatio}`)}) : ${wrapLtrIsolate(`${r1} ∘ ${r2} ⇒ ${conseqRel}`)}`;

      if (audit.counterexampleHits > 0) {
        const id =
          params.track === 'HORN_CHAIN'
            ? `GCD-CHAIN-HORN-${seq}`
            : `GCD-CHAIN-IR-${seq}`;
        seq++;
        candidates.push({
          id,
          track: params.track,
          hopDepth: 2,
          treeMotif: motif,
          firstRelation: r1,
          secondRelation: r2,
          consequentRelation: conseqRel,
          isTransitive,
          supportCount: factor.exactSupportCount,
          totalConsequentInstances: factor.totalInstances,
          consensusRatio: factor.consensusRatio,
          recoveredViaFaultTolerance: factor.recoveredViaFaultTolerance,
          matchedGraphPairs: audit.matchedPairs,
          verifiedPositiveMatches: audit.verifiedPositives,
          counterexampleHits: audit.counterexampleHits,
          sharedPrimeGcd: factor.representativeGcd.toString(),
          formalNotation,
          arabicNotation,
          accepted: false,
          rejectionReason: `COUNTEREXAMPLE_HALT: ${audit.counterexampleHits} negative ground fact(s) falsify ${r1} ∘ ${r2} ⇒ ${conseqRel}.`,
        });
        continue;
      }

      const empiricalPrecision =
        audit.matchedPairs > 0 ? audit.verifiedPositives / audit.matchedPairs : 0;
      // If conseqRel already has an exact 1-hop inverse dual, only a near-exact (>= 0.90)
      // forward 2-hop composition (e.g. parent ∘ parent ⇒ grandparent) may supersede it.
      const minStage1Precision = duals && duals.size > 0 ? 0.9 : 0.5;
      if (audit.verifiedPositives < params.minSupport || empiricalPrecision < minStage1Precision) {
        const id =
          params.track === 'HORN_CHAIN'
            ? `GCD-CHAIN-HORN-${seq}`
            : `GCD-CHAIN-IR-${seq}`;
        seq++;
        candidates.push({
          id,
          track: params.track,
          hopDepth: 2,
          treeMotif: motif,
          firstRelation: r1,
          secondRelation: r2,
          consequentRelation: conseqRel,
          isTransitive,
          supportCount: factor.exactSupportCount,
          totalConsequentInstances: factor.totalInstances,
          consensusRatio: factor.consensusRatio,
          recoveredViaFaultTolerance: factor.recoveredViaFaultTolerance,
          matchedGraphPairs: audit.matchedPairs,
          verifiedPositiveMatches: audit.verifiedPositives,
          counterexampleHits: 0,
          sharedPrimeGcd: factor.representativeGcd.toString(),
          formalNotation,
          arabicNotation,
          accepted: false,
          rejectionReason: `LOW_PRECISION_REJECT: empirical precision ${empiricalPrecision.toFixed(2)} < ${minStage1Precision.toFixed(2)}.`,
        });
        continue;
      }

      validCandidates.push({
        factor,
        r1,
        r2,
        sig,
        isTransitive,
        motif,
        r1Meta,
        r2Meta,
        conseqMeta,
        audit,
        empiricalPrecision,
        formalNotation,
        arabicNotation,
      });
    }

    if (alreadyExplainedByExisting || validCandidates.length === 0) continue;

    // Select the single algebraically tightest prime law per target relation:
    //   1. Higher consensus ratio
    //   2. Higher empirical precision (1.00 strictly beats noisy compositions)
    //   3. Non-shadow base premises preferred over derived shadow premises
    //   4. Homogeneous composition (r ∘ r) preferred on tie
    //   5. Higher verified positive support
    validCandidates.sort((a, b) => {
      if (b.factor.consensusRatio !== a.factor.consensusRatio) {
        return b.factor.consensusRatio - a.factor.consensusRatio;
      }
      if (b.empiricalPrecision !== a.empiricalPrecision) {
        return b.empiricalPrecision - a.empiricalPrecision;
      }
      const aClean =
        !passAShadowRelations.has(a.r1) && !passAShadowRelations.has(a.r2) ? 1 : 0;
      const bClean =
        !passAShadowRelations.has(b.r1) && !passAShadowRelations.has(b.r2) ? 1 : 0;
      if (bClean !== aClean) return bClean - aClean;
      const aHom = a.r1 === a.r2 ? 1 : 0;
      const bHom = b.r1 === b.r2 ? 1 : 0;
      if (bHom !== aHom) return bHom - aHom;
      return b.audit.verifiedPositives - a.audit.verifiedPositives;
    });

    const best = validCandidates[0];
    const id =
      params.track === 'HORN_CHAIN'
        ? `GCD-CHAIN-HORN-${seq}`
        : `GCD-CHAIN-IR-${seq}`;
    seq++;

    params.existingSignatures.add(best.sig);
    explainedRelations.add(conseqRel);
    passAPrimePremises.add(best.r1);
    passAPrimePremises.add(best.r2);
    if (!best.isTransitive) {
      passAShadowRelations.add(conseqRel);
    }
    if (best.factor.recoveredViaFaultTolerance) faultTolerantRecoveries++;

    acceptedSpecs.push({
      id,
      r1: best.r1,
      r2: best.r2,
      conseq: conseqRel,
      r1Meta: best.r1Meta,
      r2Meta: best.r2Meta,
      conseqMeta: best.conseqMeta,
      hopDepth: 2,
      treeMotif: best.motif,
      supportCount: best.factor.exactSupportCount,
      consensusRatio: best.factor.consensusRatio,
      empiricalPrecision: round4(best.empiricalPrecision),
      sharedGcd: best.factor.representativeGcd,
      formalNotation: best.formalNotation,
      arabicNotation: best.arabicNotation,
    });
    candidates.push({
      id,
      track: params.track,
      hopDepth: 2,
      treeMotif: best.motif,
      firstRelation: best.r1,
      secondRelation: best.r2,
      consequentRelation: conseqRel,
      isTransitive: best.isTransitive,
      supportCount: best.factor.exactSupportCount,
      totalConsequentInstances: best.factor.totalInstances,
      consensusRatio: best.factor.consensusRatio,
      recoveredViaFaultTolerance: best.factor.recoveredViaFaultTolerance,
      matchedGraphPairs: best.audit.matchedPairs,
      verifiedPositiveMatches: best.audit.verifiedPositives,
      counterexampleHits: 0,
      sharedPrimeGcd: best.factor.representativeGcd.toString(),
      formalNotation: best.formalNotation,
      arabicNotation: best.arabicNotation,
      accepted: true,
    });
  }

  // -------------------------------------------------------------------------
  // PASS A — STAGE 2: Forward 3-Hop Ascent + Shared Latent Prime Invention (π_k)
  // -------------------------------------------------------------------------
  const pair3HopByConseq = new Map<
    string,
    { totalPairs: number; connectedInstances: Array<{ pk: string; paths: Set<string> }> }
  >();
  const all3HopSymbols: string[] = [];
  let total3HopObserved = 0;

  for (const [conseqRel, pairSet] of graph.pairsByRel.entries()) {
    if (explainedRelations.has(conseqRel)) continue;
    if (inverseDualOf.has(conseqRel)) continue;
    if (pairSet.size < params.minSupport) continue;

    const connected: Array<{ pk: string; paths: Set<string> }> = [];
    for (const pk of pairSet) {
      const [x, z] = splitPairKey(pk);
      const paths = find3HopCompositionsBetween(graph, x, z);
      if (paths.size > 0) {
        total3HopObserved += paths.size;
        for (const sym of paths) all3HopSymbols.push(sym);
        connected.push({ pk, paths });
      }
    }

    if (connected.length >= params.minSupport) {
      pair3HopByConseq.set(conseqRel, {
        totalPairs: pairSet.size,
        connectedInstances: connected,
      });
    }
  }

  const primeSpace3 = new PrimeBasisSpace(all3HopSymbols);
  const sortedConseqs3 = Array.from(pair3HopByConseq.keys()).sort();

  const latentByPrefix = new Map<
    string,
    {
      symbol: string;
      arabicSymbol: string;
      r1: string;
      r2: string;
      reusedBy: string[];
      emittedDefRule: boolean;
      isTrunkAscent?: boolean;
    }
  >();
  let latentSeq = params.latentStartIndex;

  for (const conseqRel of sortedConseqs3) {
    if (acceptedSpecs.length >= params.maxNewLaws) break;
    const entry = pair3HopByConseq.get(conseqRel)!;
    const radicals = entry.connectedInstances.map(
      (inst) => primeSpace3.encodeSymbols(Array.from(inst.paths)).radical
    );

    const consensusFactors = extractFaultTolerantPrimeConsensus({
      instanceRadicals: radicals,
      totalInstances: entry.totalPairs,
      primeSpace: primeSpace3,
      minSupport: params.minSupport,
      minConsensusRatio: params.minConsensusRatio,
    });

    const hasExactConsensus = consensusFactors.some((f) => !f.recoveredViaFaultTolerance);

    // Prefer non-shadow base prime premises over derived shadow shortcuts (e.g. city_in ∘ state_in over same_state ∘ city_country)
    consensusFactors.sort((a, b) => {
      if (b.consensusRatio !== a.consensusRatio) return b.consensusRatio - a.consensusRatio;
      const pa = parseHop3Symbol(a.symbol);
      const pb = parseHop3Symbol(b.symbol);
      const aClean =
        pa &&
        !passAShadowRelations.has(pa[0]) &&
        !passAShadowRelations.has(pa[1]) &&
        !passAShadowRelations.has(pa[2])
          ? 1
          : 0;
      const bClean =
        pb &&
        !passAShadowRelations.has(pb[0]) &&
        !passAShadowRelations.has(pb[1]) &&
        !passAShadowRelations.has(pb[2])
          ? 1
          : 0;
      if (bClean !== aClean) return bClean - aClean;
      return b.exactSupportCount - a.exactSupportCount;
    });

    for (const factor of consensusFactors) {
      if (acceptedSpecs.length >= params.maxNewLaws) break;
      if (hasExactConsensus && factor.recoveredViaFaultTolerance) continue;

      const parsed = parseHop3Symbol(factor.symbol);
      if (!parsed) continue;
      const [r1, r2, r3] = parsed;

      if (r1 === conseqRel || r2 === conseqRel || r3 === conseqRel) continue;
      // 3-hop latent prime invention must compose irreducible base relations, not derived 2-hop shadows.
      if (
        passAShadowRelations.has(r1) ||
        passAShadowRelations.has(r2) ||
        passAShadowRelations.has(r3)
      ) {
        continue;
      }

      // Reject non-geodesic backtrack prefixes where r2 reverses r1 (∃a,b: r1(a,b) ∧ r2(b,a),
      // e.g. child_of ∘ ancestor walking down an edge and climbing right back over it).
      const r1r2Backtracks = Array.from(graph.pairsByRel.get(r1) ?? []).some((pk) => {
        const [a, b] = splitPairKey(pk);
        return graph.positiveTripleKeys.has(`${r2}\u001f${b}\u001f${a}`);
      });
      if (r1r2Backtracks) continue;

      const audit = audit3HopCompositionOnGraph(graph, r1, r2, r3, conseqRel);
      const r1Meta = graph.relMeta.get(r1) ?? { display: r1, arabicRoot: null };
      const r2Meta = graph.relMeta.get(r2) ?? { display: r2, arabicRoot: null };
      const r3Meta = graph.relMeta.get(r3) ?? { display: r3, arabicRoot: null };
      const conseqMeta = graph.relMeta.get(conseqRel) ?? { display: conseqRel, arabicRoot: null };

      const id =
        params.track === 'HORN_CHAIN'
          ? `GCD-3HOP-HORN-${seq}`
          : `GCD-3HOP-IR-${seq}`;
      seq++;

      const raw3HopFormal =
        params.track === 'HORN_CHAIN'
          ? `Fact(${r1}, ?X, ?Y) ∧ Fact(${r2}, ?Y, ?W) ∧ Fact(${r3}, ?W, ?Z) ⇒ Entails(${conseqRel}, ?X, ?Z)`
          : `∀x,y,w,z. (${r1Meta.display}(x, y) ∧ ${r2Meta.display}(y, w) ∧ ${r3Meta.display}(w, z)) ⇒ ${conseqMeta.display}(x, z)`;

      if (audit.counterexampleHits > 0) {
        candidates.push({
          id,
          track: params.track,
          hopDepth: 3,
          treeMotif: 'LATENT_3HOP_GEODESIC',
          firstRelation: r1,
          secondRelation: r2,
          thirdRelation: r3,
          consequentRelation: conseqRel,
          isTransitive: false,
          supportCount: factor.exactSupportCount,
          totalConsequentInstances: factor.totalInstances,
          consensusRatio: factor.consensusRatio,
          recoveredViaFaultTolerance: factor.recoveredViaFaultTolerance,
          matchedGraphPairs: audit.matchedPairs,
          verifiedPositiveMatches: audit.verifiedPositives,
          counterexampleHits: audit.counterexampleHits,
          sharedPrimeGcd: factor.representativeGcd.toString(),
          formalNotation: raw3HopFormal,
          arabicNotation: `\u2067س-ل-س\u2069(${wrapLtrIsolate(`3hop, gcd=${factor.representativeGcd.toString()}`)}) : ${wrapLtrIsolate(`${r1} ∘ ${r2} ∘ ${r3} ⇒ ${conseqRel}`)}`,
          accepted: false,
          rejectionReason: `COUNTEREXAMPLE_HALT: ${audit.counterexampleHits} negative ground fact(s) falsify ${r1} ∘ ${r2} ∘ ${r3} ⇒ ${conseqRel}.`,
        });
        continue;
      }

      const empiricalPrecision =
        audit.matchedPairs > 0 ? audit.verifiedPositives / audit.matchedPairs : 0;
      if (audit.verifiedPositives < params.minSupport || empiricalPrecision < 0.5) {
        candidates.push({
          id,
          track: params.track,
          hopDepth: 3,
          treeMotif: 'LATENT_3HOP_GEODESIC',
          firstRelation: r1,
          secondRelation: r2,
          thirdRelation: r3,
          consequentRelation: conseqRel,
          isTransitive: false,
          supportCount: factor.exactSupportCount,
          totalConsequentInstances: factor.totalInstances,
          consensusRatio: factor.consensusRatio,
          recoveredViaFaultTolerance: factor.recoveredViaFaultTolerance,
          matchedGraphPairs: audit.matchedPairs,
          verifiedPositiveMatches: audit.verifiedPositives,
          counterexampleHits: 0,
          sharedPrimeGcd: factor.representativeGcd.toString(),
          formalNotation: raw3HopFormal,
          arabicNotation: `\u2067س-ل-س\u2069(${wrapLtrIsolate(`3hop, gcd=${factor.representativeGcd.toString()}`)}) : ${wrapLtrIsolate(`${r1} ∘ ${r2} ∘ ${r3} ⇒ ${conseqRel}`)}`,
          accepted: false,
          rejectionReason: `LOW_PRECISION_REJECT: 3-hop empirical precision ${empiricalPrecision.toFixed(2)} < 0.50.`,
        });
        continue;
      }

      // Backtrack-Aware LCA-Preserving Factorization Theorem:
      //   If `r3` backtracks `r2` on the graph (∃a,b: r2(a,b) ∧ r3(b,a), e.g. parent ∘ child_of),
      //   right-factorize as `r1 ∘ π_k` with `π_k(y,z) ≡ r2(y,w) ∧ r3(w,z) ∧ y ≠ z` so binary
      //   Datalog provably preserves `y ≠ z` (zero parent-leak false positives!).
      const r2r3Backtracks = Array.from(graph.pairsByRel.get(r2) ?? []).some((pk) => {
        const [a, b] = splitPairKey(pk);
        return graph.positiveTripleKeys.has(`${r3}\u001f${b}\u001f${a}`);
      });

      const latR1 = r2r3Backtracks ? r2 : r1;
      const latR2 = r2r3Backtracks ? r3 : r2;
      const latR1Meta = r2r3Backtracks ? r2Meta : r1Meta;
      const latR2Meta = r2r3Backtracks ? r3Meta : r2Meta;

      const prefixKey = `${latR1}\u2218${latR2}`;
      let latent = latentByPrefix.get(prefixKey);
      if (!latent) {
        const symbol =
          params.track === 'HORN_CHAIN'
            ? `أ-ص-ل_${latentSeq}`
            : `latent_pi_${latentSeq}`;
        const arabicSymbol = `أ-ص-ل_${latentSeq}`;
        latentSeq++;
        latent = {
          symbol,
          arabicSymbol,
          r1: latR1,
          r2: latR2,
          reusedBy: [],
          emittedDefRule: false,
        };
        latentByPrefix.set(prefixKey, latent);
      }

      const compR1 = r2r3Backtracks ? r1 : latent.symbol;
      const compR2 = r2r3Backtracks ? latent.symbol : r3;
      const composedSig = `${compR1}\u2218${compR2}=>${conseqRel}`;
      if (params.existingSignatures.has(composedSig)) continue;

      if (!latent.reusedBy.includes(conseqRel)) {
        latent.reusedBy.push(conseqRel);
      }

      const latentMeta = {
        display: latent.symbol,
        arabicRoot: params.track === 'HORN_CHAIN' ? latent.arabicSymbol : null,
      };
      const compR1Meta = r2r3Backtracks ? r1Meta : latentMeta;
      const compR2Meta = r2r3Backtracks ? latentMeta : r3Meta;

      const defSig = `${latR1}\u2218${latR2}=>${latent.symbol}`;
      if (!latent.emittedDefRule && !params.existingSignatures.has(defSig)) {
        latent.emittedDefRule = true;
        params.existingSignatures.add(defSig);
        const defId =
          params.track === 'HORN_CHAIN'
            ? `GCD-LATENT-DEF-HORN-${seq}`
            : `GCD-LATENT-DEF-IR-${seq}`;
        seq++;
        const defFormal =
          params.track === 'HORN_CHAIN'
            ? `Fact(${latR1}, ?X, ?Y) ∧ Fact(${latR2}, ?Y, ?W)${r2r3Backtracks ? ' ∧ (?X ≠ ?W)' : ''} ⇒ Entails(${latent.symbol}, ?X, ?W)`
            : `∀x,y,w. (${latR1Meta.display}(x, y) ∧ ${latR2Meta.display}(y, w)${r2r3Backtracks ? ' ∧ x ≠ w' : ''}) ⇒ ${latent.symbol}(x, w)`;
        const defArabic = `\u2067ا-خ-ت-ر-ع\u2069(${wrapLtrIsolate(`${latent.symbol} ≡ ${latR1} ∘ ${latR2}`)})`;

        acceptedSpecs.push({
          id: defId,
          r1: latR1,
          r2: latR2,
          conseq: latent.symbol,
          r1Meta: latR1Meta,
          r2Meta: latR2Meta,
          conseqMeta: latentMeta,
          hopDepth: 2,
          treeMotif: 'LATENT_3HOP_GEODESIC',
          supportCount: factor.exactSupportCount,
          consensusRatio: factor.consensusRatio,
          empiricalPrecision: round4(empiricalPrecision),
          sharedGcd: factor.representativeGcd,
          formalNotation: defFormal,
          arabicNotation: defArabic,
          isLatentDefinition: true,
        });
      }

      params.existingSignatures.add(composedSig);
      explainedRelations.add(conseqRel);
      passAPrimePremises.add(r1);
      passAPrimePremises.add(r2);
      passAPrimePremises.add(r3);
      passAShadowRelations.add(conseqRel);
      if (factor.recoveredViaFaultTolerance) faultTolerantRecoveries++;

      const composedFormal =
        params.track === 'HORN_CHAIN'
          ? `Fact(${compR1}, ?X, ?W) ∧ Fact(${compR2}, ?W, ?Z) ⇒ Entails(${conseqRel}, ?X, ?Z) [via ${latent.symbol} ≡ ${latR1}∘${latR2}]`
          : `∀x,w,z. (${compR1Meta.display}(x, w) ∧ ${compR2Meta.display}(w, z)) ⇒ ${conseqMeta.display}(x, z) [via ${latent.symbol} ≡ ${latR1Meta.display}∘${latR2Meta.display}]`;

      const composedArabic = `\u2067س-ل-س\u2069(${wrapLtrIsolate(`3hop, ρ=${factor.consensusRatio}`)}) : ${wrapLtrIsolate(`${compR1} ∘ ${compR2} ⇒ ${conseqRel}`)}`;

      acceptedSpecs.push({
        id,
        r1: compR1,
        r2: compR2,
        conseq: conseqRel,
        r1Meta: compR1Meta,
        r2Meta: compR2Meta,
        conseqMeta,
        hopDepth: 3,
        treeMotif: 'LATENT_3HOP_GEODESIC',
        supportCount: factor.exactSupportCount,
        consensusRatio: factor.consensusRatio,
        empiricalPrecision: round4(empiricalPrecision),
        sharedGcd: factor.representativeGcd,
        formalNotation: composedFormal,
        arabicNotation: composedArabic,
        usesLatentPredicate: latent.symbol,
      });

      candidates.push({
        id,
        track: params.track,
        hopDepth: 3,
        treeMotif: 'LATENT_3HOP_GEODESIC',
        firstRelation: r1,
        secondRelation: r2,
        thirdRelation: r3,
        inventedLatentPredicate: latent.symbol,
        consequentRelation: conseqRel,
        isTransitive: false,
        supportCount: factor.exactSupportCount,
        totalConsequentInstances: factor.totalInstances,
        consensusRatio: factor.consensusRatio,
        recoveredViaFaultTolerance: factor.recoveredViaFaultTolerance,
        matchedGraphPairs: audit.matchedPairs,
        verifiedPositiveMatches: audit.verifiedPositives,
        counterexampleHits: 0,
        sharedPrimeGcd: factor.representativeGcd.toString(),
        formalNotation: composedFormal,
        arabicNotation: composedArabic,
        accepted: true,
      });

      break;
    }
  }

  // -------------------------------------------------------------------------
  // PASS B — STAGE 3: 1-Hop Tree Inverse Mirror (r⁻¹ ⇒ C) & Symmetry (C⁻¹ ⇒ C)
  // -------------------------------------------------------------------------
  const pair1HopByConseq = new Map<
    string,
    { totalPairs: number; connectedInstances: Array<{ pk: string; paths: Set<string> }> }
  >();
  const all1HopSymbols: string[] = [];

  for (const [conseqRel, pairSet] of graph.pairsByRel.entries()) {
    if (explainedRelations.has(conseqRel)) continue;
    if (pairSet.size < params.minSupport) continue;

    const connected: Array<{ pk: string; paths: Set<string> }> = [];
    for (const pk of pairSet) {
      const [x, z] = splitPairKey(pk);
      const rawPaths = find1HopInverseStepsBetween(graph, x, z);
      const allowedPaths = new Set<string>();
      for (const sym of rawPaths) {
        const step = parseHop1Symbol(sym);
        if (!step) continue;
        const base = baseRelationOfStep(step);
        // Prime–Shadow Direction Theorem:
        //   - Symmetry (base === conseqRel) and 1-hop Prime Dualities (neither is a composite shadow)
        //     are ALWAYS allowed (e.g. parent⁻¹ ⇔ child_of, has_capital⁻¹ ⇔ capital_of).
        //   - Only forbid inverting a composite Pass-A shadow to re-explain a Pass-A prime premise.
        if (base !== conseqRel && passAShadowRelations.has(base) && passAPrimePremises.has(conseqRel)) {
          continue;
        }
        allowedPaths.add(sym);
      }
      if (allowedPaths.size > 0) {
        for (const sym of allowedPaths) all1HopSymbols.push(sym);
        connected.push({ pk, paths: allowedPaths });
      }
    }

    if (connected.length >= params.minSupport) {
      pair1HopByConseq.set(conseqRel, {
        totalPairs: pairSet.size,
        connectedInstances: connected,
      });
    }
  }

  const primeSpace1 = new PrimeBasisSpace(all1HopSymbols);
  const sortedConseqs1 = Array.from(pair1HopByConseq.keys()).sort();

  for (const conseqRel of sortedConseqs1) {
    if (acceptedSpecs.length >= params.maxNewLaws) break;
    const entry = pair1HopByConseq.get(conseqRel)!;
    const radicals = entry.connectedInstances.map(
      (inst) => primeSpace1.encodeSymbols(Array.from(inst.paths)).radical
    );

    const consensusFactors = extractFaultTolerantPrimeConsensus({
      instanceRadicals: radicals,
      totalInstances: entry.totalPairs,
      primeSpace: primeSpace1,
      minSupport: params.minSupport,
      minConsensusRatio: params.minConsensusRatio,
    });

    const hasExactConsensus = consensusFactors.some((f) => !f.recoveredViaFaultTolerance);

    for (const factor of consensusFactors) {
      if (acceptedSpecs.length >= params.maxNewLaws) break;
      if (hasExactConsensus && factor.recoveredViaFaultTolerance) continue;

      const step = parseHop1Symbol(factor.symbol);
      if (!step) continue;
      const base = baseRelationOfStep(step);
      const isSymmetry = base === conseqRel;
      const motif: TreeGeodesicMotif = isSymmetry ? 'SYMMETRY' : 'INVERSE_MIRROR';

      const sig = `${step}=>${conseqRel}`;
      if (params.existingSignatures.has(sig)) {
        if (!isSymmetry) explainedRelations.add(conseqRel);
        continue;
      }

      const audit = audit1HopStepOnGraph(graph, step, conseqRel);
      const stepMeta = graph.relMeta.get(base) ?? { display: base, arabicRoot: null };
      const conseqMeta = graph.relMeta.get(conseqRel) ?? { display: conseqRel, arabicRoot: null };

      const id =
        params.track === 'HORN_CHAIN'
          ? `GCD-MIRROR-HORN-${seq}`
          : `GCD-MIRROR-IR-${seq}`;
      seq++;

      const premFormal = formatStepAtomFormal(params.track, step, graph.relMeta, 'x', 'z');
      const formalNotation =
        params.track === 'HORN_CHAIN'
          ? `${premFormal} ⇒ Entails(${conseqRel}, ?X, ?Z)`
          : `∀x,z. ${premFormal} ⇒ ${conseqMeta.display}(x, z)`;

      const arabicRootLabel = isSymmetry ? 'ت-م-ث-ل' : 'ع-ك-س';
      const arabicNotation = `\u2067${arabicRootLabel}\u2069(${wrapLtrIsolate(`gcd=${factor.representativeGcd.toString()}, ρ=${factor.consensusRatio}`)}) : ${wrapLtrIsolate(`${formatStepDisplay(step, graph.relMeta)} ⇒ ${conseqRel}`)}`;

      if (audit.counterexampleHits > 0) {
        candidates.push({
          id,
          track: params.track,
          hopDepth: 1,
          treeMotif: motif,
          firstRelation: step,
          secondRelation: '',
          consequentRelation: conseqRel,
          isTransitive: false,
          supportCount: factor.exactSupportCount,
          totalConsequentInstances: factor.totalInstances,
          consensusRatio: factor.consensusRatio,
          recoveredViaFaultTolerance: factor.recoveredViaFaultTolerance,
          matchedGraphPairs: audit.matchedPairs,
          verifiedPositiveMatches: audit.verifiedPositives,
          counterexampleHits: audit.counterexampleHits,
          sharedPrimeGcd: factor.representativeGcd.toString(),
          formalNotation,
          arabicNotation,
          accepted: false,
          rejectionReason: `COUNTEREXAMPLE_HALT: ${audit.counterexampleHits} negative ground fact(s) falsify ${step} ⇒ ${conseqRel}.`,
        });
        continue;
      }

      const empiricalPrecision =
        audit.matchedPairs > 0 ? audit.verifiedPositives / audit.matchedPairs : 0;
      if (audit.verifiedPositives < params.minSupport || empiricalPrecision < 0.6) {
        candidates.push({
          id,
          track: params.track,
          hopDepth: 1,
          treeMotif: motif,
          firstRelation: step,
          secondRelation: '',
          consequentRelation: conseqRel,
          isTransitive: false,
          supportCount: factor.exactSupportCount,
          totalConsequentInstances: factor.totalInstances,
          consensusRatio: factor.consensusRatio,
          recoveredViaFaultTolerance: factor.recoveredViaFaultTolerance,
          matchedGraphPairs: audit.matchedPairs,
          verifiedPositiveMatches: audit.verifiedPositives,
          counterexampleHits: 0,
          sharedPrimeGcd: factor.representativeGcd.toString(),
          formalNotation,
          arabicNotation,
          accepted: false,
          rejectionReason: `LOW_PRECISION_REJECT: 1-hop empirical precision ${empiricalPrecision.toFixed(2)} < 0.60.`,
        });
        continue;
      }

      params.existingSignatures.add(sig);
      if (!isSymmetry) {
        explainedRelations.add(conseqRel);
      }
      if (factor.recoveredViaFaultTolerance) faultTolerantRecoveries++;

      acceptedSpecs.push({
        id,
        r1: step,
        r2: '',
        conseq: conseqRel,
        r1Meta: stepMeta,
        r2Meta: { display: '', arabicRoot: null },
        conseqMeta,
        hopDepth: 1,
        treeMotif: motif,
        supportCount: factor.exactSupportCount,
        consensusRatio: factor.consensusRatio,
        empiricalPrecision: round4(empiricalPrecision),
        sharedGcd: factor.representativeGcd,
        formalNotation,
        arabicNotation,
      });
      candidates.push({
        id,
        track: params.track,
        hopDepth: 1,
        treeMotif: motif,
        firstRelation: step,
        secondRelation: '',
        consequentRelation: conseqRel,
        isTransitive: false,
        supportCount: factor.exactSupportCount,
        totalConsequentInstances: factor.totalInstances,
        consensusRatio: factor.consensusRatio,
        recoveredViaFaultTolerance: factor.recoveredViaFaultTolerance,
        matchedGraphPairs: audit.matchedPairs,
        verifiedPositiveMatches: audit.verifiedPositives,
        counterexampleHits: 0,
        sharedPrimeGcd: factor.representativeGcd.toString(),
        formalNotation,
        arabicNotation,
        accepted: true,
      });

      break;
    }
  }

  // -------------------------------------------------------------------------
  // PASS B — STAGE 4: Variable-Depth Tree-Root Ascent (r⁺ and r⁺ ∘ s)
  //   Only triggers when target relation genuinely spans >= 2 distinct depths
  //   along a self-chaining hierarchical relation r (الجذع الموزون).
  // -------------------------------------------------------------------------
  const trunkReachByRel = computeSelfChainingTrunkReachability(graph, 6);
  const emittedTrunkBase = new Set<string>();

  if (trunkReachByRel.size > 0) {
    const trunkByConseq = new Map<
      string,
      { totalPairs: number; connectedInstances: Array<{ pk: string; paths: Set<string> }> }
    >();
    const allTrunkSymbols: string[] = [];

    for (const [conseqRel, pairSet] of graph.pairsByRel.entries()) {
      if (explainedRelations.has(conseqRel)) continue;
      if (pairSet.size < params.minSupport) continue;

      // Pass 1: count distinct ascent depths per candidate trunk symbol across pairSet
      const depthsBySym = new Map<string, Set<number>>();
      const rawPerPair: Array<{ pk: string; symDepths: Array<{ sym: string; depth: number }> }> = [];

      for (const pk of pairSet) {
        const [x, z] = splitPairKey(pk);
        const found: Array<{ sym: string; depth: number }> = [];

        for (const [baseRel, bySource] of trunkReachByRel.entries()) {
          if (baseRel === conseqRel) continue;
          const reachable = bySource.get(x);
          if (!reachable) continue;

          // Pure root ascent: r⁺(x, z) ⇒ C(x, z)
          const directDepth = reachable.get(z);
          if (directDepth !== undefined) {
            const sym = trunkPureSymbolOf(baseRel);
            found.push({ sym, depth: directDepth });
            const dSet = depthsBySym.get(sym) ?? new Set<number>();
            dSet.add(directDepth);
            depthsBySym.set(sym, dSet);
          }

          // Trunk-anchored join: r⁺(x, y) ∧ s(y, z) ⇒ C(x, z)
          for (const [y, d] of reachable.entries()) {
            if (y === x || y === z) continue;
            const stepsFromY = getAllBidirectionalStepsFrom(graph, y);
            for (const st of stepsFromY) {
              if (st.to !== z) continue;
              const sBase = baseRelationOfStep(st.step);
              if (sBase === conseqRel || sBase === baseRel) continue;
              if (passAShadowRelations.has(sBase)) continue;
              const sym = trunkJoinSymbolOf(baseRel, st.step);
              found.push({ sym, depth: d });
              const dSet = depthsBySym.get(sym) ?? new Set<number>();
              dSet.add(d);
              depthsBySym.set(sym, dSet);
            }
          }
        }

        if (found.length > 0) {
          rawPerPair.push({ pk, symDepths: found });
        }
      }

      // Keep ONLY symbols spanning >= 2 distinct ascent depths (true variable-depth hierarchy!)
      const connected: Array<{ pk: string; paths: Set<string> }> = [];
      for (const row of rawPerPair) {
        const multiDepthSyms = new Set<string>();
        for (const item of row.symDepths) {
          if ((depthsBySym.get(item.sym)?.size ?? 0) >= 2) {
            multiDepthSyms.add(item.sym);
          }
        }
        if (multiDepthSyms.size > 0) {
          for (const sym of multiDepthSyms) allTrunkSymbols.push(sym);
          connected.push({ pk: row.pk, paths: multiDepthSyms });
        }
      }

      if (connected.length >= params.minSupport) {
        trunkByConseq.set(conseqRel, {
          totalPairs: pairSet.size,
          connectedInstances: connected,
        });
      }
    }

    const primeSpaceTrunk = new PrimeBasisSpace(allTrunkSymbols);
    const sortedConseqsTrunk = Array.from(trunkByConseq.keys()).sort();

    for (const conseqRel of sortedConseqsTrunk) {
      if (acceptedSpecs.length >= params.maxNewLaws) break;
      const entry = trunkByConseq.get(conseqRel)!;
      const radicals = entry.connectedInstances.map(
        (inst) => primeSpaceTrunk.encodeSymbols(Array.from(inst.paths)).radical
      );

      const consensusFactors = extractFaultTolerantPrimeConsensus({
        instanceRadicals: radicals,
        totalInstances: entry.totalPairs,
        primeSpace: primeSpaceTrunk,
        minSupport: params.minSupport,
        minConsensusRatio: params.minConsensusRatio,
      });

      const hasExactConsensus = consensusFactors.some((f) => !f.recoveredViaFaultTolerance);

      for (const factor of consensusFactors) {
        if (acceptedSpecs.length >= params.maxNewLaws) break;
        if (hasExactConsensus && factor.recoveredViaFaultTolerance) continue;

        const pureBase = parseTrunkPureSymbol(factor.symbol);
        const joinParsed = pureBase ? null : parseTrunkJoinSymbol(factor.symbol);
        if (!pureBase && !joinParsed) continue;

        const baseRel = pureBase ?? joinParsed![0];
        const secondStep = pureBase ? '' : joinParsed![1];
        const reachMap = trunkReachByRel.get(baseRel);
        if (!reachMap) continue;

        const audit = auditTrunkAscentOnGraph(graph, reachMap, secondStep, conseqRel);
        const baseMeta = graph.relMeta.get(baseRel) ?? { display: baseRel, arabicRoot: null };
        const s2Base = secondStep ? baseRelationOfStep(secondStep) : '';
        const s2Meta = s2Base
          ? graph.relMeta.get(s2Base) ?? { display: s2Base, arabicRoot: null }
          : { display: '', arabicRoot: null };
        const conseqMeta = graph.relMeta.get(conseqRel) ?? { display: conseqRel, arabicRoot: null };

        const trunkSymbol =
          params.track === 'HORN_CHAIN' ? `ج-ذ-ع_${baseRel}` : `trunk_${baseRel}`;
        const trunkArabic = `ج-ذ-ع_${baseRel}`;
        const trunkMeta = {
          display: trunkSymbol,
          arabicRoot: params.track === 'HORN_CHAIN' ? trunkArabic : null,
        };

        const id =
          params.track === 'HORN_CHAIN'
            ? `GCD-TRUNK-HORN-${seq}`
            : `GCD-TRUNK-IR-${seq}`;
        seq++;

        const formalNotation =
          secondStep === ''
            ? params.track === 'HORN_CHAIN'
              ? `Fact(${trunkSymbol}, ?X, ?Z) ⇒ Entails(${conseqRel}, ?X, ?Z) [via ${trunkSymbol} ≡ ${baseRel}⁺]`
              : `∀x,z. ${trunkSymbol}(x, z) ⇒ ${conseqMeta.display}(x, z) [via ${trunkSymbol} ≡ ${baseMeta.display}⁺]`
            : params.track === 'HORN_CHAIN'
              ? `Fact(${trunkSymbol}, ?X, ?Y) ∧ ${formatStepAtomFormal('HORN_CHAIN', secondStep, graph.relMeta, 'y', 'z')} ⇒ Entails(${conseqRel}, ?X, ?Z) [via ${trunkSymbol} ≡ ${baseRel}⁺]`
              : `∀x,y,z. (${trunkSymbol}(x, y) ∧ ${formatStepAtomFormal('IR_CHAIN', secondStep, graph.relMeta, 'y', 'z')}) ⇒ ${conseqMeta.display}(x, z) [via ${trunkSymbol} ≡ ${baseMeta.display}⁺]`;

        const exprStr =
          secondStep === ''
            ? `${baseRel}⁺ ⇒ ${conseqRel}`
            : `${baseRel}⁺ ∘ ${formatStepDisplay(secondStep, graph.relMeta)} ⇒ ${conseqRel}`;
        const arabicNotation = `\u2067ج-ذ-ع\u2069(${wrapLtrIsolate(`gcd=${factor.representativeGcd.toString()}, ρ=${factor.consensusRatio}`)}) : ${wrapLtrIsolate(exprStr)}`;

        if (audit.counterexampleHits > 0) {
          candidates.push({
            id,
            track: params.track,
            hopDepth: secondStep === '' ? 1 : 2,
            treeMotif: 'TREE_TRUNK_ASCENT',
            firstRelation: `${baseRel}+`,
            secondRelation: secondStep,
            inventedLatentPredicate: trunkSymbol,
            consequentRelation: conseqRel,
            isTransitive: false,
            supportCount: factor.exactSupportCount,
            totalConsequentInstances: factor.totalInstances,
            consensusRatio: factor.consensusRatio,
            recoveredViaFaultTolerance: factor.recoveredViaFaultTolerance,
            matchedGraphPairs: audit.matchedPairs,
            verifiedPositiveMatches: audit.verifiedPositives,
            counterexampleHits: audit.counterexampleHits,
            sharedPrimeGcd: factor.representativeGcd.toString(),
            formalNotation,
            arabicNotation,
            accepted: false,
            rejectionReason: `COUNTEREXAMPLE_HALT: ${audit.counterexampleHits} negative ground fact(s) falsify ${exprStr}.`,
          });
          continue;
        }

        const empiricalPrecision =
          audit.matchedPairs > 0 ? audit.verifiedPositives / audit.matchedPairs : 0;
        if (audit.verifiedPositives < params.minSupport || empiricalPrecision < 0.5) {
          candidates.push({
            id,
            track: params.track,
            hopDepth: secondStep === '' ? 1 : 2,
            treeMotif: 'TREE_TRUNK_ASCENT',
            firstRelation: `${baseRel}+`,
            secondRelation: secondStep,
            inventedLatentPredicate: trunkSymbol,
            consequentRelation: conseqRel,
            isTransitive: false,
            supportCount: factor.exactSupportCount,
            totalConsequentInstances: factor.totalInstances,
            consensusRatio: factor.consensusRatio,
            recoveredViaFaultTolerance: factor.recoveredViaFaultTolerance,
            matchedGraphPairs: audit.matchedPairs,
            verifiedPositiveMatches: audit.verifiedPositives,
            counterexampleHits: 0,
            sharedPrimeGcd: factor.representativeGcd.toString(),
            formalNotation,
            arabicNotation,
            accepted: false,
            rejectionReason: `LOW_PRECISION_REJECT: trunk ascent empirical precision ${empiricalPrecision.toFixed(2)} < 0.50.`,
          });
          continue;
        }

        const projSig = secondStep === ''
          ? `${trunkSymbol}=>${conseqRel}`
          : `${trunkSymbol}\u2218${secondStep}=>${conseqRel}`;
        if (params.existingSignatures.has(projSig)) continue;

        // Emit canonical trunk infrastructure rules once per hierarchical base relation `baseRel`:
        //   (1) r(x, z) ⇒ trunk_r(x, z)
        //   (2) r(x, y) ∧ trunk_r(y, z) ⇒ trunk_r(x, z)
        if (!emittedTrunkBase.has(trunkSymbol)) {
          emittedTrunkBase.add(trunkSymbol);
          const baseCopySig = `${baseRel}=>${trunkSymbol}`;
          if (!params.existingSignatures.has(baseCopySig)) {
            params.existingSignatures.add(baseCopySig);
            const copyId =
              params.track === 'HORN_CHAIN'
                ? `GCD-TRUNK-BASE-HORN-${seq}`
                : `GCD-TRUNK-BASE-IR-${seq}`;
            seq++;
            acceptedSpecs.push({
              id: copyId,
              r1: baseRel,
              r2: '',
              conseq: trunkSymbol,
              r1Meta: baseMeta,
              r2Meta: { display: '', arabicRoot: null },
              conseqMeta: trunkMeta,
              hopDepth: 1,
              treeMotif: 'TREE_TRUNK_ASCENT',
              supportCount: factor.exactSupportCount,
              consensusRatio: 1.0,
              empiricalPrecision: 1.0,
              sharedGcd: factor.representativeGcd,
              formalNotation:
                params.track === 'HORN_CHAIN'
                  ? `Fact(${baseRel}, ?X, ?Z) ⇒ Entails(${trunkSymbol}, ?X, ?Z)`
                  : `∀x,z. ${baseMeta.display}(x, z) ⇒ ${trunkSymbol}(x, z)`,
              arabicNotation: `\u2067ج-ذ-ع\u2069(${wrapLtrIsolate(`${baseRel} ⇒ ${trunkSymbol}`)})`,
              isLatentDefinition: true,
              isTrunkInfrastructure: true,
            });
          }

          const climbSig = `${baseRel}\u2218${trunkSymbol}=>${trunkSymbol}`;
          if (!params.existingSignatures.has(climbSig)) {
            params.existingSignatures.add(climbSig);
            const climbId =
              params.track === 'HORN_CHAIN'
                ? `GCD-TRUNK-CLIMB-HORN-${seq}`
                : `GCD-TRUNK-CLIMB-IR-${seq}`;
            seq++;
            acceptedSpecs.push({
              id: climbId,
              r1: baseRel,
              r2: trunkSymbol,
              conseq: trunkSymbol,
              r1Meta: baseMeta,
              r2Meta: trunkMeta,
              conseqMeta: trunkMeta,
              hopDepth: 2,
              treeMotif: 'TREE_TRUNK_ASCENT',
              supportCount: factor.exactSupportCount,
              consensusRatio: 1.0,
              empiricalPrecision: 1.0,
              sharedGcd: factor.representativeGcd,
              formalNotation:
                params.track === 'HORN_CHAIN'
                  ? `Fact(${baseRel}, ?X, ?Y) ∧ Fact(${trunkSymbol}, ?Y, ?Z) ⇒ Entails(${trunkSymbol}, ?X, ?Z)`
                  : `∀x,y,z. (${baseMeta.display}(x, y) ∧ ${trunkSymbol}(y, z)) ⇒ ${trunkSymbol}(x, z)`,
              arabicNotation: `\u2067ص-ع-د\u2069(${wrapLtrIsolate(`${baseRel} ∘ ${trunkSymbol} ⇒ ${trunkSymbol}`)})`,
              isLatentDefinition: true,
              isTrunkInfrastructure: true,
            });
          }

          let trunkEntry = latentByPrefix.get(`trunk:${baseRel}`);
          if (!trunkEntry) {
            trunkEntry = {
              symbol: trunkSymbol,
              arabicSymbol: trunkArabic,
              r1: baseRel,
              r2: `${baseRel}+`,
              reusedBy: [],
              emittedDefRule: true,
              isTrunkAscent: true,
            };
            latentByPrefix.set(`trunk:${baseRel}`, trunkEntry);
          }
          if (!trunkEntry.reusedBy.includes(conseqRel)) {
            trunkEntry.reusedBy.push(conseqRel);
          }
        } else {
          const trunkEntry = latentByPrefix.get(`trunk:${baseRel}`);
          if (trunkEntry && !trunkEntry.reusedBy.includes(conseqRel)) {
            trunkEntry.reusedBy.push(conseqRel);
          }
        }

        params.existingSignatures.add(projSig);
        explainedRelations.add(conseqRel);
        passAShadowRelations.add(conseqRel);
        if (factor.recoveredViaFaultTolerance) faultTolerantRecoveries++;

        acceptedSpecs.push({
          id,
          r1: trunkSymbol,
          r2: secondStep,
          conseq: conseqRel,
          r1Meta: trunkMeta,
          r2Meta: s2Meta,
          conseqMeta,
          hopDepth: secondStep === '' ? 1 : 2,
          treeMotif: 'TREE_TRUNK_ASCENT',
          supportCount: factor.exactSupportCount,
          consensusRatio: factor.consensusRatio,
          empiricalPrecision: round4(empiricalPrecision),
          sharedGcd: factor.representativeGcd,
          formalNotation,
          arabicNotation,
          usesLatentPredicate: trunkSymbol,
        });

        candidates.push({
          id,
          track: params.track,
          hopDepth: secondStep === '' ? 1 : 2,
          treeMotif: 'TREE_TRUNK_ASCENT',
          firstRelation: `${baseRel}+`,
          secondRelation: secondStep,
          inventedLatentPredicate: trunkSymbol,
          consequentRelation: conseqRel,
          isTransitive: false,
          supportCount: factor.exactSupportCount,
          totalConsequentInstances: factor.totalInstances,
          consensusRatio: factor.consensusRatio,
          recoveredViaFaultTolerance: factor.recoveredViaFaultTolerance,
          matchedGraphPairs: audit.matchedPairs,
          verifiedPositiveMatches: audit.verifiedPositives,
          counterexampleHits: 0,
          sharedPrimeGcd: factor.representativeGcd.toString(),
          formalNotation,
          arabicNotation,
          accepted: true,
        });

        break;
      }
    }
  }

  // -------------------------------------------------------------------------
  // PASS B — STAGE 5: Bidirectional 2-Hop Tree Geodesics
  //   - LCA Fork (↑ ∘ ↓ with x ≠ z): parent(x,y) ∧ parent(z,y) ∧ x≠z ⇒ sibling(x,z)
  //   - Divergent Fork (↓ ∘ ↑ with x ≠ z): r1⁻¹ ∘ r2 ⇒ C
  //   - Descent Chain (↓ ∘ ↓): parent⁻¹ ∘ parent⁻¹ ⇒ grandchild
  // -------------------------------------------------------------------------
  const pairBi2ByConseq = new Map<
    string,
    { totalPairs: number; connectedInstances: Array<{ pk: string; paths: Set<string> }> }
  >();
  const allBi2Symbols: string[] = [];

  for (const [conseqRel, pairSet] of graph.pairsByRel.entries()) {
    if (explainedRelations.has(conseqRel)) continue;
    if (pairSet.size < params.minSupport) continue;

    const forbidden = new Set<string>([conseqRel, ...passAShadowRelations]);
    const connected: Array<{ pk: string; paths: Set<string> }> = [];

    for (const pk of pairSet) {
      const [x, z] = splitPairKey(pk);
      const paths = findBidirectional2HopBetween(graph, x, z, forbidden);
      if (paths.size > 0) {
        total2HopObserved += paths.size;
        for (const sym of paths) allBi2Symbols.push(sym);
        connected.push({ pk, paths });
      }
    }

    if (connected.length >= params.minSupport) {
      pairBi2ByConseq.set(conseqRel, {
        totalPairs: pairSet.size,
        connectedInstances: connected,
      });
    }
  }

  const primeSpaceBi2 = new PrimeBasisSpace(allBi2Symbols);
  const sortedConseqsBi2 = Array.from(pairBi2ByConseq.keys()).sort();

  for (const conseqRel of sortedConseqsBi2) {
    if (acceptedSpecs.length >= params.maxNewLaws) break;
    const entry = pairBi2ByConseq.get(conseqRel)!;
    const radicals = entry.connectedInstances.map(
      (inst) => primeSpaceBi2.encodeSymbols(Array.from(inst.paths)).radical
    );

    const consensusFactors = extractFaultTolerantPrimeConsensus({
      instanceRadicals: radicals,
      totalInstances: entry.totalPairs,
      primeSpace: primeSpaceBi2,
      minSupport: params.minSupport,
      minConsensusRatio: params.minConsensusRatio,
    });

    // Canonical Tree Geodesic tie-breaker: on equal consensus, prefer Ascent-then-Descent LCA (↑ ∘ ↓)
    consensusFactors.sort((a, b) => {
      if (b.consensusRatio !== a.consensusRatio) return b.consensusRatio - a.consensusRatio;
      const pa = parseHop2Symbol(a.symbol);
      const pb = parseHop2Symbol(b.symbol);
      const aLca = pa && !isInverseStep(pa[0]) && isInverseStep(pa[1]) ? 1 : 0;
      const bLca = pb && !isInverseStep(pb[0]) && isInverseStep(pb[1]) ? 1 : 0;
      if (bLca !== aLca) return bLca - aLca;
      return b.exactSupportCount - a.exactSupportCount;
    });

    const hasExactConsensus = consensusFactors.some((f) => !f.recoveredViaFaultTolerance);

    for (const factor of consensusFactors) {
      if (acceptedSpecs.length >= params.maxNewLaws) break;
      if (hasExactConsensus && factor.recoveredViaFaultTolerance) continue;

      const parsed = parseHop2Symbol(factor.symbol);
      if (!parsed) continue;
      const [s1, s2] = parsed;

      const sig = `${s1}\u2218${s2}=>${conseqRel}`;
      if (params.existingSignatures.has(sig)) {
        explainedRelations.add(conseqRel);
        continue;
      }

      const audit = auditBidirectional2HopOnGraph(graph, s1, s2, conseqRel);
      const motif: TreeGeodesicMotif =
        isInverseStep(s1) && isInverseStep(s2) ? 'DESCENT_CHAIN' : 'LCA_FORK';
      const b1 = baseRelationOfStep(s1);
      const b2 = baseRelationOfStep(s2);
      const r1Meta = graph.relMeta.get(b1) ?? { display: b1, arabicRoot: null };
      const r2Meta = graph.relMeta.get(b2) ?? { display: b2, arabicRoot: null };
      const conseqMeta = graph.relMeta.get(conseqRel) ?? { display: conseqRel, arabicRoot: null };

      const id =
        params.track === 'HORN_CHAIN'
          ? `GCD-TREE2-HORN-${seq}`
          : `GCD-TREE2-IR-${seq}`;
      seq++;

      const p1Formal = formatStepAtomFormal(params.track, s1, graph.relMeta, 'x', 'y');
      const p2Formal = formatStepAtomFormal(params.track, s2, graph.relMeta, 'y', 'z');
      const formalNotation =
        params.track === 'HORN_CHAIN'
          ? `${p1Formal} ∧ ${p2Formal} ∧ (?X ≠ ?Z) ⇒ Entails(${conseqRel}, ?X, ?Z)`
          : `∀x,y,z. (${p1Formal} ∧ ${p2Formal} ∧ x ≠ z) ⇒ ${conseqMeta.display}(x, z)`;

      const arabicTag = motif === 'LCA_FORK' ? 'ش-ج-ر' : 'ن-ز-ل';
      const arabicNotation = `\u2067${arabicTag}\u2069(${wrapLtrIsolate(`gcd=${factor.representativeGcd.toString()}, ρ=${factor.consensusRatio}`)}) : ${wrapLtrIsolate(`${formatStepDisplay(s1, graph.relMeta)} ∘ ${formatStepDisplay(s2, graph.relMeta)} ⇒ ${conseqRel}`)}`;

      if (audit.counterexampleHits > 0) {
        candidates.push({
          id,
          track: params.track,
          hopDepth: 2,
          treeMotif: motif,
          firstRelation: s1,
          secondRelation: s2,
          consequentRelation: conseqRel,
          isTransitive: false,
          supportCount: factor.exactSupportCount,
          totalConsequentInstances: factor.totalInstances,
          consensusRatio: factor.consensusRatio,
          recoveredViaFaultTolerance: factor.recoveredViaFaultTolerance,
          matchedGraphPairs: audit.matchedPairs,
          verifiedPositiveMatches: audit.verifiedPositives,
          counterexampleHits: audit.counterexampleHits,
          sharedPrimeGcd: factor.representativeGcd.toString(),
          formalNotation,
          arabicNotation,
          accepted: false,
          rejectionReason: `COUNTEREXAMPLE_HALT: ${audit.counterexampleHits} negative ground fact(s) falsify ${s1} ∘ ${s2} ⇒ ${conseqRel}.`,
        });
        continue;
      }

      const empiricalPrecision =
        audit.matchedPairs > 0 ? audit.verifiedPositives / audit.matchedPairs : 0;
      if (audit.verifiedPositives < params.minSupport || empiricalPrecision < 0.75) {
        candidates.push({
          id,
          track: params.track,
          hopDepth: 2,
          treeMotif: motif,
          firstRelation: s1,
          secondRelation: s2,
          consequentRelation: conseqRel,
          isTransitive: false,
          supportCount: factor.exactSupportCount,
          totalConsequentInstances: factor.totalInstances,
          consensusRatio: factor.consensusRatio,
          recoveredViaFaultTolerance: factor.recoveredViaFaultTolerance,
          matchedGraphPairs: audit.matchedPairs,
          verifiedPositiveMatches: audit.verifiedPositives,
          counterexampleHits: 0,
          sharedPrimeGcd: factor.representativeGcd.toString(),
          formalNotation,
          arabicNotation,
          accepted: false,
          rejectionReason: `LOW_PRECISION_REJECT: bidirectional 2-hop empirical precision ${empiricalPrecision.toFixed(2)} < 0.75.`,
        });
        continue;
      }

      params.existingSignatures.add(sig);
      explainedRelations.add(conseqRel);
      if (factor.recoveredViaFaultTolerance) faultTolerantRecoveries++;

      acceptedSpecs.push({
        id,
        r1: s1,
        r2: s2,
        conseq: conseqRel,
        r1Meta,
        r2Meta,
        conseqMeta,
        hopDepth: 2,
        treeMotif: motif,
        supportCount: factor.exactSupportCount,
        consensusRatio: factor.consensusRatio,
        empiricalPrecision: round4(empiricalPrecision),
        sharedGcd: factor.representativeGcd,
        formalNotation,
        arabicNotation,
      });
      candidates.push({
        id,
        track: params.track,
        hopDepth: 2,
        treeMotif: motif,
        firstRelation: s1,
        secondRelation: s2,
        consequentRelation: conseqRel,
        isTransitive: false,
        supportCount: factor.exactSupportCount,
        totalConsequentInstances: factor.totalInstances,
        consensusRatio: factor.consensusRatio,
        recoveredViaFaultTolerance: factor.recoveredViaFaultTolerance,
        matchedGraphPairs: audit.matchedPairs,
        verifiedPositiveMatches: audit.verifiedPositives,
        counterexampleHits: 0,
        sharedPrimeGcd: factor.representativeGcd.toString(),
        formalNotation,
        arabicNotation,
        accepted: true,
      });

      break;
    }
  }

  // -------------------------------------------------------------------------
  // PASS B — STAGE 6: Bidirectional 3-Hop Tree Geodesics + LCA-Preserving Factorization
  //   e.g. parent ∘ (parent ∘ inv:parent) ⇒ uncle_aunt
  //   Theorem: When (s2, s3) is an LCA fork (opposite directions) and (s1, s2)
  //   shares direction, Right-Factorization s1 ∘ π_lca (π_lca ≡ s2 ∘ s3) preserves
  //   irreflexivity y ≠ z in binary Datalog, preventing parent-leak false positives!
  // -------------------------------------------------------------------------
  const pairBi3ByConseq = new Map<
    string,
    { totalPairs: number; connectedInstances: Array<{ pk: string; paths: Set<string> }> }
  >();
  const allBi3Symbols: string[] = [];

  for (const [conseqRel, pairSet] of graph.pairsByRel.entries()) {
    if (explainedRelations.has(conseqRel)) continue;
    if (pairSet.size < params.minSupport) continue;

    const forbidden = new Set<string>([conseqRel, ...passAShadowRelations]);
    const connected: Array<{ pk: string; paths: Set<string> }> = [];

    for (const pk of pairSet) {
      const [x, z] = splitPairKey(pk);
      const paths = findBidirectional3HopBetween(graph, x, z, forbidden);
      if (paths.size > 0) {
        total3HopObserved += paths.size;
        for (const sym of paths) allBi3Symbols.push(sym);
        connected.push({ pk, paths });
      }
    }

    if (connected.length >= params.minSupport) {
      pairBi3ByConseq.set(conseqRel, {
        totalPairs: pairSet.size,
        connectedInstances: connected,
      });
    }
  }

  const primeSpaceBi3 = new PrimeBasisSpace(allBi3Symbols);
  const sortedConseqsBi3 = Array.from(pairBi3ByConseq.keys()).sort();

  for (const conseqRel of sortedConseqsBi3) {
    if (acceptedSpecs.length >= params.maxNewLaws) break;
    const entry = pairBi3ByConseq.get(conseqRel)!;
    const radicals = entry.connectedInstances.map(
      (inst) => primeSpaceBi3.encodeSymbols(Array.from(inst.paths)).radical
    );

    const consensusFactors = extractFaultTolerantPrimeConsensus({
      instanceRadicals: radicals,
      totalInstances: entry.totalPairs,
      primeSpace: primeSpaceBi3,
      minSupport: params.minSupport,
      minConsensusRatio: params.minConsensusRatio,
    });

    const hasExactConsensus = consensusFactors.some((f) => !f.recoveredViaFaultTolerance);

    for (const factor of consensusFactors) {
      if (acceptedSpecs.length >= params.maxNewLaws) break;
      if (hasExactConsensus && factor.recoveredViaFaultTolerance) continue;

      const parsed = parseHop3Symbol(factor.symbol);
      if (!parsed) continue;
      const [s1, s2, s3] = parsed;

      const audit = auditBidirectional3HopOnGraph(graph, s1, s2, s3, conseqRel);
      const b1 = baseRelationOfStep(s1);
      const b2 = baseRelationOfStep(s2);
      const b3 = baseRelationOfStep(s3);
      const s1Meta = graph.relMeta.get(b1) ?? { display: b1, arabicRoot: null };
      const s2Meta = graph.relMeta.get(b2) ?? { display: b2, arabicRoot: null };
      const s3Meta = graph.relMeta.get(b3) ?? { display: b3, arabicRoot: null };
      const conseqMeta = graph.relMeta.get(conseqRel) ?? { display: conseqRel, arabicRoot: null };

      const id =
        params.track === 'HORN_CHAIN'
          ? `GCD-TREE3-HORN-${seq}`
          : `GCD-TREE3-IR-${seq}`;
      seq++;

      const raw3Formal =
        `${formatStepDisplay(s1, graph.relMeta)} ∘ ${formatStepDisplay(s2, graph.relMeta)} ∘ ${formatStepDisplay(s3, graph.relMeta)} ⇒ ${conseqMeta.display}`;

      if (audit.counterexampleHits > 0) {
        candidates.push({
          id,
          track: params.track,
          hopDepth: 3,
          treeMotif: 'LATENT_3HOP_GEODESIC',
          firstRelation: s1,
          secondRelation: s2,
          thirdRelation: s3,
          consequentRelation: conseqRel,
          isTransitive: false,
          supportCount: factor.exactSupportCount,
          totalConsequentInstances: factor.totalInstances,
          consensusRatio: factor.consensusRatio,
          recoveredViaFaultTolerance: factor.recoveredViaFaultTolerance,
          matchedGraphPairs: audit.matchedPairs,
          verifiedPositiveMatches: audit.verifiedPositives,
          counterexampleHits: audit.counterexampleHits,
          sharedPrimeGcd: factor.representativeGcd.toString(),
          formalNotation: raw3Formal,
          arabicNotation: `\u2067ش-ج-ر\u2069(${wrapLtrIsolate(`3hop, gcd=${factor.representativeGcd.toString()}`)}) : ${wrapLtrIsolate(raw3Formal)}`,
          accepted: false,
          rejectionReason: `COUNTEREXAMPLE_HALT: ${audit.counterexampleHits} negative ground fact(s) falsify ${raw3Formal}.`,
        });
        continue;
      }

      const empiricalPrecision =
        audit.matchedPairs > 0 ? audit.verifiedPositives / audit.matchedPairs : 0;
      if (audit.verifiedPositives < params.minSupport || empiricalPrecision < 0.5) {
        candidates.push({
          id,
          track: params.track,
          hopDepth: 3,
          treeMotif: 'LATENT_3HOP_GEODESIC',
          firstRelation: s1,
          secondRelation: s2,
          thirdRelation: s3,
          consequentRelation: conseqRel,
          isTransitive: false,
          supportCount: factor.exactSupportCount,
          totalConsequentInstances: factor.totalInstances,
          consensusRatio: factor.consensusRatio,
          recoveredViaFaultTolerance: factor.recoveredViaFaultTolerance,
          matchedGraphPairs: audit.matchedPairs,
          verifiedPositiveMatches: audit.verifiedPositives,
          counterexampleHits: 0,
          sharedPrimeGcd: factor.representativeGcd.toString(),
          formalNotation: raw3Formal,
          arabicNotation: `\u2067ش-ج-ر\u2069(${wrapLtrIsolate(`3hop, gcd=${factor.representativeGcd.toString()}`)}) : ${wrapLtrIsolate(raw3Formal)}`,
          accepted: false,
          rejectionReason: `LOW_PRECISION_REJECT: bidirectional 3-hop empirical precision ${empiricalPrecision.toFixed(2)} < 0.50.`,
        });
        continue;
      }

      // LCA-Preserving Factorization Theorem:
      //   If (s2, s3) is a directional fork (e.g. parent ∘ inv:parent) and (s1, s2) is monotone,
      //   right-factorize as s1 ∘ π_k where π_k ≡ s2 ∘ s3 (preserving y ≠ z)!
      const useRightFactorization =
        isInverseStep(s2) !== isInverseStep(s3) && isInverseStep(s1) === isInverseStep(s2);
      const latR1 = useRightFactorization ? s2 : s1;
      const latR2 = useRightFactorization ? s3 : s2;
      const latR1Meta = useRightFactorization ? s2Meta : s1Meta;
      const latR2Meta = useRightFactorization ? s3Meta : s2Meta;

      const prefixKey = `${latR1}\u2218${latR2}`;
      let latent = latentByPrefix.get(prefixKey);
      if (!latent) {
        const symbol =
          params.track === 'HORN_CHAIN'
            ? `أ-ص-ل_${latentSeq}`
            : `latent_pi_${latentSeq}`;
        const arabicSymbol = `أ-ص-ل_${latentSeq}`;
        latentSeq++;
        latent = {
          symbol,
          arabicSymbol,
          r1: latR1,
          r2: latR2,
          reusedBy: [],
          emittedDefRule: false,
        };
        latentByPrefix.set(prefixKey, latent);
      }

      const compR1 = useRightFactorization ? s1 : latent.symbol;
      const compR2 = useRightFactorization ? latent.symbol : s3;
      const composedSig = `${compR1}\u2218${compR2}=>${conseqRel}`;
      if (params.existingSignatures.has(composedSig)) continue;

      if (!latent.reusedBy.includes(conseqRel)) {
        latent.reusedBy.push(conseqRel);
      }

      const latentMeta = {
        display: latent.symbol,
        arabicRoot: params.track === 'HORN_CHAIN' ? latent.arabicSymbol : null,
      };
      const compR1Meta = useRightFactorization ? s1Meta : latentMeta;
      const compR2Meta = useRightFactorization ? latentMeta : s3Meta;

      const defSig = `${latR1}\u2218${latR2}=>${latent.symbol}`;
      if (!latent.emittedDefRule && !params.existingSignatures.has(defSig)) {
        latent.emittedDefRule = true;
        params.existingSignatures.add(defSig);
        const defId =
          params.track === 'HORN_CHAIN'
            ? `GCD-LATENT-DEF-HORN-${seq}`
            : `GCD-LATENT-DEF-IR-${seq}`;
        seq++;
        const dp1 = formatStepAtomFormal(params.track, latR1, graph.relMeta, 'x', 'y');
        const dp2 = formatStepAtomFormal(params.track, latR2, graph.relMeta, 'y', 'z');
        const defFormal =
          params.track === 'HORN_CHAIN'
            ? `${dp1} ∧ ${dp2} ∧ (?X ≠ ?Z) ⇒ Entails(${latent.symbol}, ?X, ?Z)`
            : `∀x,y,z. (${dp1} ∧ ${dp2} ∧ x ≠ z) ⇒ ${latent.symbol}(x, z)`;
        const defArabic = `\u2067ا-خ-ت-ر-ع\u2069(${wrapLtrIsolate(`${latent.symbol} ≡ ${formatStepDisplay(latR1, graph.relMeta)} ∘ ${formatStepDisplay(latR2, graph.relMeta)}`)})`;

        acceptedSpecs.push({
          id: defId,
          r1: latR1,
          r2: latR2,
          conseq: latent.symbol,
          r1Meta: latR1Meta,
          r2Meta: latR2Meta,
          conseqMeta: latentMeta,
          hopDepth: 2,
          treeMotif: 'LATENT_3HOP_GEODESIC',
          supportCount: factor.exactSupportCount,
          consensusRatio: factor.consensusRatio,
          empiricalPrecision: round4(empiricalPrecision),
          sharedGcd: factor.representativeGcd,
          formalNotation: defFormal,
          arabicNotation: defArabic,
          isLatentDefinition: true,
        });
      }

      params.existingSignatures.add(composedSig);
      explainedRelations.add(conseqRel);
      if (factor.recoveredViaFaultTolerance) faultTolerantRecoveries++;

      const cp1 = formatStepAtomFormal(params.track, compR1, graph.relMeta, 'x', 'y');
      const cp2 = formatStepAtomFormal(params.track, compR2, graph.relMeta, 'y', 'z');
      const composedFormal =
        params.track === 'HORN_CHAIN'
          ? `${cp1} ∧ ${cp2} ⇒ Entails(${conseqRel}, ?X, ?Z) [via ${latent.symbol} ≡ ${formatStepDisplay(latR1, graph.relMeta)}∘${formatStepDisplay(latR2, graph.relMeta)}]`
          : `∀x,y,z. (${cp1} ∧ ${cp2}) ⇒ ${conseqMeta.display}(x, z) [via ${latent.symbol} ≡ ${formatStepDisplay(latR1, graph.relMeta)}∘${formatStepDisplay(latR2, graph.relMeta)}]`;

      const composedArabic = `\u2067ش-ج-ر\u2069(${wrapLtrIsolate(`3hop, ρ=${factor.consensusRatio}`)}) : ${wrapLtrIsolate(`${formatStepDisplay(compR1, graph.relMeta)} ∘ ${formatStepDisplay(compR2, graph.relMeta)} ⇒ ${conseqRel}`)}`;

      acceptedSpecs.push({
        id,
        r1: compR1,
        r2: compR2,
        conseq: conseqRel,
        r1Meta: compR1Meta,
        r2Meta: compR2Meta,
        conseqMeta,
        hopDepth: 3,
        treeMotif: 'LATENT_3HOP_GEODESIC',
        supportCount: factor.exactSupportCount,
        consensusRatio: factor.consensusRatio,
        empiricalPrecision: round4(empiricalPrecision),
        sharedGcd: factor.representativeGcd,
        formalNotation: composedFormal,
        arabicNotation: composedArabic,
        usesLatentPredicate: latent.symbol,
      });

      candidates.push({
        id,
        track: params.track,
        hopDepth: 3,
        treeMotif: 'LATENT_3HOP_GEODESIC',
        firstRelation: s1,
        secondRelation: s2,
        thirdRelation: s3,
        inventedLatentPredicate: latent.symbol,
        consequentRelation: conseqRel,
        isTransitive: false,
        supportCount: factor.exactSupportCount,
        totalConsequentInstances: factor.totalInstances,
        consensusRatio: factor.consensusRatio,
        recoveredViaFaultTolerance: factor.recoveredViaFaultTolerance,
        matchedGraphPairs: audit.matchedPairs,
        verifiedPositiveMatches: audit.verifiedPositives,
        counterexampleHits: 0,
        sharedPrimeGcd: factor.representativeGcd.toString(),
        formalNotation: composedFormal,
        arabicNotation: composedArabic,
        accepted: true,
      });

      break;
    }
  }

  for (const lat of latentByPrefix.values()) {
    if (lat.reusedBy.length === 0) continue;
    inventedLatents.push({
      symbol: lat.symbol,
      arabicSymbol: lat.arabicSymbol,
      track: params.track,
      firstRelation: lat.r1,
      secondRelation: lat.r2,
      reusedByConsequents: [...lat.reusedBy],
      formalDefinition: lat.isTrunkAscent
        ? `${lat.symbol}(x, z) ≡ ${lat.r1}⁺(x, z)`
        : `${lat.symbol}(x, w) ≡ ∃y. ${lat.r1}(x, y) ∧ ${lat.r2}(y, w)`,
      arabicDefinition: lat.isTrunkAscent
        ? `\u2067ج-ذ-ع\u2069(${wrapLtrIsolate(`${lat.symbol} ≡ ${lat.r1}⁺`)})`
        : `\u2067أ-ص-ل\u2069(${wrapLtrIsolate(`${lat.symbol} ≡ ${lat.r1} ∘ ${lat.r2}`)})`,
      isTrunkAscent: lat.isTrunkAscent,
    });
  }

  return {
    candidates,
    acceptedSpecs,
    inventedLatents,
    total2HopObserved,
    total3HopObserved,
    faultTolerantRecoveries,
  };
}

// ============================================================================
// 6. FIRST-ORDER IR & HORN RULE COMPILERS + EXECUTABLE TREE RULE EXTRACTORS
// ============================================================================

function buildIRPremiseAtomFromStep(
  step: string,
  meta: { display: string; arabicRoot: string | null },
  fromVar: string,
  toVar: string
): IRRuleNode['premises'][number] {
  const base = baseRelationOfStep(step);
  const inv = isInverseStep(step);
  return {
    kind: 'PRED',
    predKey: base,
    predDisplay: meta.display || base,
    arabicRoot: meta.arabicRoot,
    grounded: true,
    polarity: 'POSITIVE',
    args: inv
      ? [
          { kind: 'VAR', name: toVar },
          { kind: 'VAR', name: fromVar },
        ]
      : [
          { kind: 'VAR', name: fromVar },
          { kind: 'VAR', name: toVar },
        ],
  };
}

/**
 * Extracts executable 1-hop & 2-hop bidirectional Tree rules from First-Order `IRRuleNode[]`.
 * Correctly decodes swapped-variable inverse premises (`PRED(r, [VAR(z), VAR(x)])` → `inv:r`).
 */
export function extractExecutableTreeRulesFromIR(
  irRules: readonly IRRuleNode[],
  confidenceByRuleId?: ReadonlyMap<string, number>
): ExecutableTreeRule[] {
  const out: ExecutableTreeRule[] = [];

  for (const r of irRules) {
    if (r.conclusion.kind !== 'PRED' || r.conclusion.args.length !== 2) continue;
    const cArg0 = r.conclusion.args[0];
    const cArg1 = r.conclusion.args[1];
    if (cArg0.kind !== 'VAR' || cArg1.kind !== 'VAR') continue;
    const xVar = cArg0.name;
    const zVar = cArg1.name;
    const consequent = normalizeRelToken(r.conclusion.predKey);
    const ruleId = r.id ?? `ir-tree-rule-${out.length + 1}`;
    const confidence = confidenceByRuleId?.get(ruleId) ?? 1.0;

    if (r.premises.length === 1) {
      const p = r.premises[0];
      if (p.kind !== 'PRED' || p.args.length !== 2) continue;
      const a0 = p.args[0];
      const a1 = p.args[1];
      if (a0.kind !== 'VAR' || a1.kind !== 'VAR') continue;
      const base = normalizeRelToken(p.predKey);
      if (a0.name === xVar && a1.name === zVar) {
        out.push({ id: ruleId, r1: base, r2: '', consequent, confidence });
      } else if (a0.name === zVar && a1.name === xVar) {
        out.push({ id: ruleId, r1: invertStep(base), r2: '', consequent, confidence });
      }
      continue;
    }

    if (r.premises.length === 2) {
      const p1 = r.premises[0];
      const p2 = r.premises[1];
      if (
        p1.kind !== 'PRED' ||
        p2.kind !== 'PRED' ||
        p1.args.length !== 2 ||
        p2.args.length !== 2
      ) {
        continue;
      }
      const p1a = p1.args[0];
      const p1b = p1.args[1];
      const p2a = p2.args[0];
      const p2b = p2.args[1];
      if (
        p1a.kind !== 'VAR' ||
        p1b.kind !== 'VAR' ||
        p2a.kind !== 'VAR' ||
        p2b.kind !== 'VAR'
      ) {
        continue;
      }

      // Identify bridge variable `y` shared between p1 and p2
      const base1 = normalizeRelToken(p1.predKey);
      const base2 = normalizeRelToken(p2.predKey);

      let step1: string | null = null;
      let yVar = '';
      if (p1a.name === xVar) {
        step1 = base1;
        yVar = p1b.name;
      } else if (p1b.name === xVar) {
        step1 = invertStep(base1);
        yVar = p1a.name;
      }
      if (!step1 || !yVar) continue;

      let step2: string | null = null;
      if (p2a.name === yVar && p2b.name === zVar) {
        step2 = base2;
      } else if (p2b.name === yVar && p2a.name === zVar) {
        step2 = invertStep(base2);
      }
      if (!step2) continue;

      out.push({ id: ruleId, r1: step1, r2: step2, consequent, confidence });
    }
  }

  return out;
}

/**
 * Extracts executable 1-hop & 2-hop bidirectional Tree rules from Arabic `HornRule[]`.
 */
export function extractExecutableTreeRulesFromHorn(
  hornRules: readonly HornRule[],
  confidenceByRuleId?: ReadonlyMap<string, number>
): ExecutableTreeRule[] {
  const out: ExecutableTreeRule[] = [];
  for (const r of hornRules) {
    if (!r.enabled || r.retracted) continue;
    const confidence = confidenceByRuleId?.get(r.id) ?? 1.0;
    if (r.kind === 'implication') {
      out.push({
        id: r.id,
        r1: normalizeRelToken(r.premiseRoot),
        r2: '',
        consequent: normalizeRelToken(r.consequentRoot),
        confidence,
      });
    } else if (r.kind === 'transitive_chain') {
      out.push({
        id: r.id,
        r1: normalizeRelToken(r.premiseRoot),
        r2: normalizeRelToken(r.secondPremiseRoot ?? r.premiseRoot),
        consequent: normalizeRelToken(r.consequentRoot),
        confidence,
      });
    }
  }
  return out;
}

// ============================================================================
// 7. PUBLIC API: INDUCE TREE-STRUCTURED RELATIONAL PRIME LAWS (HORN + IR)
// ============================================================================

export function induceRelationalPrimeLawsByGcd(params: {
  facts: readonly VerifiedFact[];
  existingHornRules: readonly HornRule[];
  irFacts?: readonly IRFactNode[];
  existingIRRules?: readonly IRRuleNode[];
  minSupport?: number;
  maxNewLaws?: number;
  /** Minimum prime-divisibility consensus ratio ρ ∈ [0.5, 1.0] (default 0.60, tolerating up to 40% missing links) */
  minConsensusRatio?: number;
}): RelationalGcdInductionResult {
  const minSupport = Math.max(2, Math.floor(params.minSupport ?? 2));
  const maxNewLaws = Math.max(1, Math.min(48, Math.floor(params.maxNewLaws ?? 18)));
  const minConsensusRatio = Math.max(0.5, Math.min(1.0, params.minConsensusRatio ?? 0.6));

  // ---- Track 1: Arabic VerifiedFact Horn Tree Induction ----
  const hornTriples: RelationalTriple[] = [];
  for (const f of params.facts) {
    if (!f.verbRoot || !f.subject || !f.object) continue;
    hornTriples.push({
      relation: f.verbRoot,
      relationDisplay: f.verbRoot,
      arabicRoot: f.verbRoot,
      subject: f.subject,
      object: f.object,
      polarity: (f.polarity ?? 'POSITIVE') === 'NEGATIVE' ? 'NEGATIVE' : 'POSITIVE',
    });
  }

  const existingHornSigs = new Set<string>();
  for (const r of params.existingHornRules) {
    if (!r.enabled || r.retracted) continue;
    if (r.kind === 'transitive_chain') {
      const r1 = normalizeRelToken(r.premiseRoot);
      const r2 = normalizeRelToken(r.secondPremiseRoot ?? r.premiseRoot);
      const c = normalizeRelToken(r.consequentRoot);
      existingHornSigs.add(`${r1}\u2218${r2}=>${c}`);
    } else if (r.kind === 'implication') {
      const r1 = normalizeRelToken(r.premiseRoot);
      const c = normalizeRelToken(r.consequentRoot);
      existingHornSigs.add(`${r1}=>${c}`);
    }
  }

  const hornTrack = runRelationalTrackGcd({
    track: 'HORN_CHAIN',
    triples: hornTriples,
    existingSignatures: existingHornSigs,
    minSupport,
    maxNewLaws,
    minConsensusRatio,
    idStartIndex: params.existingHornRules.length + 1,
    latentStartIndex: 1,
  });

  const inducedHornChains: HornRule[] = hornTrack.acceptedSpecs.map((spec) => {
    const isOneHop = spec.r2 === '';
    const label = spec.isTrunkInfrastructure
      ? `Tree Trunk Infrastructure (${spec.r1}${isOneHop ? '' : ` ∘ ${spec.r2}`} ⇒ ${spec.conseq})`
      : spec.isLatentDefinition
        ? `Invented Latent Prime (${spec.conseq} ≡ ${spec.r1} ∘ ${spec.r2})`
        : spec.treeMotif === 'SYMMETRY'
          ? `GCD Tree Symmetry Law (${spec.conseq}⁻¹ ⇒ ${spec.conseq})`
          : spec.treeMotif === 'INVERSE_MIRROR'
            ? `GCD Tree Inverse Mirror (${spec.r1} ⇒ ${spec.conseq})`
            : spec.treeMotif === 'LCA_FORK'
              ? `GCD Tree LCA Fork (${spec.r1} ∘ ${spec.r2} ⇒ ${spec.conseq})`
              : spec.treeMotif === 'TREE_TRUNK_ASCENT'
                ? `GCD Tree Trunk Ascent (${spec.r1}${isOneHop ? '' : ` ∘ ${spec.r2}`} ⇒ ${spec.conseq})`
                : spec.r1 === spec.conseq && spec.r2 === spec.conseq
                  ? `GCD Transitive Prime Law (${spec.conseq})`
                  : `GCD Multi-Hop Prime Law (${spec.r1} ∘ ${spec.r2} ⇒ ${spec.conseq})`;

    return {
      id: spec.id,
      name: label,
      kind: isOneHop ? 'implication' : 'transitive_chain',
      enabled: true,
      premiseRoot: spec.r1,
      secondPremiseRoot: isOneHop ? undefined : spec.r2,
      consequentRoot: spec.conseq,
      description: `Factored via Balanced Prime Tree BigInt GCD [${spec.treeMotif}] (gcd=${spec.sharedGcd.toString()}, consensus=${(spec.consensusRatio * 100).toFixed(0)}%, support=${spec.supportCount}) with 0 counterexamples.`,
      formalNotation: spec.formalNotation,
      source: 'inductive_miner',
    };
  });

  // ---- Track 2: Binary IR Predicate Tree Induction ----
  const irTriples: RelationalTriple[] = [];
  for (const fact of params.irFacts ?? []) {
    for (const atom of fact.atoms ?? []) {
      if (
        atom.kind === 'PRED' &&
        atom.args.length === 2 &&
        atom.args[0].kind === 'CONST' &&
        atom.args[1].kind === 'CONST'
      ) {
        irTriples.push({
          relation: atom.predKey,
          relationDisplay: atom.predDisplay || atom.predKey,
          arabicRoot: atom.arabicRoot,
          subject: atom.args[0].key,
          object: atom.args[1].key,
          polarity: atom.polarity,
        });
      }
    }
  }

  const existingIRSigs = new Set<string>();
  for (const exRule of extractExecutableTreeRulesFromIR(params.existingIRRules ?? [])) {
    if (exRule.r2 === '') {
      existingIRSigs.add(`${exRule.r1}=>${exRule.consequent}`);
    } else {
      existingIRSigs.add(`${exRule.r1}\u2218${exRule.r2}=>${exRule.consequent}`);
    }
  }

  const irTrack = runRelationalTrackGcd({
    track: 'IR_CHAIN',
    triples: irTriples,
    existingSignatures: existingIRSigs,
    minSupport,
    maxNewLaws,
    minConsensusRatio,
    idStartIndex: (params.existingIRRules?.length ?? 0) + 1,
    latentStartIndex: hornTrack.inventedLatents.length + 1,
  });

  const inducedIRChains: IRRuleNode[] = irTrack.acceptedSpecs.map((spec) => {
    const isOneHop = spec.r2 === '';
    return {
      kind: 'RULE',
      id: spec.id,
      modality: 'STRICT',
      forallVars: isOneHop ? ['x', 'z'] : ['x', 'y', 'z'],
      premises: isOneHop
        ? [buildIRPremiseAtomFromStep(spec.r1, spec.r1Meta, 'x', 'z')]
        : [
            buildIRPremiseAtomFromStep(spec.r1, spec.r1Meta, 'x', 'y'),
            buildIRPremiseAtomFromStep(spec.r2, spec.r2Meta, 'y', 'z'),
          ],
      conclusion: {
        kind: 'PRED',
        predKey: spec.conseq,
        predDisplay: spec.conseqMeta.display,
        arabicRoot: spec.conseqMeta.arabicRoot,
        grounded: true,
        polarity: 'POSITIVE',
        args: [
          { kind: 'VAR', name: 'x' },
          { kind: 'VAR', name: 'z' },
        ],
      },
      rawText: spec.formalNotation,
      language: 'en',
    };
  });

  return {
    inducedHornChains,
    inducedIRChains,
    inventedLatentPredicates: [...hornTrack.inventedLatents, ...irTrack.inventedLatents],
    candidates: [...hornTrack.candidates, ...irTrack.candidates],
    totalObservedTriples: hornTriples.length + irTriples.length,
    totalObserved2HopPaths: hornTrack.total2HopObserved + irTrack.total2HopObserved,
    totalObserved3HopPaths: hornTrack.total3HopObserved + irTrack.total3HopObserved,
    faultTolerantRecoveries:
      hornTrack.faultTolerantRecoveries + irTrack.faultTolerantRecoveries,
  };
}

// ============================================================================
// 8. DETERMINISTIC BIDIRECTIONAL TREE CLOSURE EVALUATOR (SUPPORTS inv:, π_k, r⁺)
// ============================================================================

/**
 * Computes bounded fixed-point deductive closure of binary relational triples under
 * 1-hop & 2-hop bidirectional Tree rules (ascent `r`, descent `inv:r`, LCA forks `x ≠ z`,
 * variable-depth trunks `trunk_r`, and invented latent predicates `π_k`), recording
 * deterministic algebraic confidence scores for Filtered MRR ranking.
 */
export function computeRelational2HopClosure(params: {
  baseTriples: readonly RelationalTriple[];
  chainRules: ReadonlyArray<ExecutableTreeRule>;
  maxIterations?: number;
  maxDerived?: number;
}): {
  readonly derived: readonly RelationalClosureDeduction[];
  readonly allPositiveKeys: ReadonlySet<string>;
  readonly contradictionCount: number;
} {
  const maxIterations = Math.max(1, Math.min(10, params.maxIterations ?? 6));
  const maxDerived = Math.max(16, Math.min(8192, params.maxDerived ?? 2048));

  const positiveKeys = new Set<string>();
  const negativeKeys = new Set<string>();
  const outEdges = new Map<string, Array<{ rel: string; to: string }>>();
  const inEdges = new Map<string, Array<{ rel: string; from: string }>>();
  const allNodes = new Set<string>();

  const addPositiveEdge = (rel: string, sub: string, obj: string): boolean => {
    const key = `${rel}\u001f${sub}\u001f${obj}`;
    if (positiveKeys.has(key)) return false;
    positiveKeys.add(key);
    allNodes.add(sub);
    allNodes.add(obj);

    const outList = outEdges.get(sub) ?? [];
    outList.push({ rel, to: obj });
    outEdges.set(sub, outList);

    const inList = inEdges.get(obj) ?? [];
    inList.push({ rel, from: sub });
    inEdges.set(obj, inList);
    return true;
  };

  for (const t of params.baseTriples) {
    const rel = normalizeRelToken(t.relation);
    const sub = normalizeRelToken(t.subject);
    const obj = normalizeRelToken(t.object);
    if (!rel || !sub || !obj || sub === obj) continue;
    const key = `${rel}\u001f${sub}\u001f${obj}`;
    if (t.polarity === 'NEGATIVE') {
      negativeKeys.add(key);
    } else {
      addPositiveEdge(rel, sub, obj);
    }
  }

  const normalizedRules = params.chainRules.map((r) => ({
    id: r.id,
    r1: normalizeRelToken(r.r1),
    r2: normalizeRelToken(r.r2),
    consequent: normalizeRelToken(r.consequent),
    confidence: Math.max(0.05, Math.min(1.0, r.confidence ?? 1.0)),
  }));

  const derived: RelationalClosureDeduction[] = [];
  let contradictionCount = 0;

  for (let iter = 1; iter <= maxIterations; iter++) {
    let addedInIter = 0;
    const snapshotNodes = Array.from(allNodes);
    const depthDecay = Math.pow(0.96, iter - 1);

    for (const rule of normalizedRules) {
      if (derived.length >= maxDerived) break;
      const stepConf = round4(rule.confidence * depthDecay);

      if (rule.r2 === '') {
        // 1-Hop Rule (Inverse Mirror, Symmetry, Trunk Base Copy, or Pure Trunk Projection)
        for (const x of snapshotNodes) {
          const zs = getBidirectionalNeighbors(outEdges, inEdges, x, rule.r1);
          for (const z of zs) {
            if (z === x) continue;
            const key = `${rule.consequent}\u001f${x}\u001f${z}`;
            if (positiveKeys.has(key)) continue;

            if (negativeKeys.has(key)) {
              contradictionCount++;
            }
            addPositiveEdge(rule.consequent, x, z);
            derived.push({
              relation: rule.consequent,
              subject: x,
              object: z,
              viaBridge: x,
              ruleId: rule.id,
              depth: iter,
              confidence: stepConf,
            });
            addedInIter++;
            if (derived.length >= maxDerived) break;
          }
          if (derived.length >= maxDerived) break;
        }
        continue;
      }

      // 2-Hop Bidirectional Rule (Ascent, Descent, LCA Fork with x ≠ z, Trunk Climb, Latent Chain)
      for (const x of snapshotNodes) {
        const ys = getBidirectionalNeighbors(outEdges, inEdges, x, rule.r1);
        for (const y of ys) {
          if (y === x) continue;
          const zs = getBidirectionalNeighbors(outEdges, inEdges, y, rule.r2);
          for (const z of zs) {
            if (z === x || z === y) continue;
            const key = `${rule.consequent}\u001f${x}\u001f${z}`;
            if (positiveKeys.has(key)) continue;

            if (negativeKeys.has(key)) {
              contradictionCount++;
            }
            addPositiveEdge(rule.consequent, x, z);
            derived.push({
              relation: rule.consequent,
              subject: x,
              object: z,
              viaBridge: y,
              ruleId: rule.id,
              depth: iter,
              confidence: stepConf,
            });
            addedInIter++;
            if (derived.length >= maxDerived) break;
          }
          if (derived.length >= maxDerived) break;
        }
        if (derived.length >= maxDerived) break;
      }
    }

    if (addedInIter === 0 || derived.length >= maxDerived) break;
  }

  return {
    derived,
    allPositiveKeys: positiveKeys,
    contradictionCount,
  };
}

