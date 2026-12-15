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

export interface InventedLatentPredicate {
  readonly symbol: string;
  readonly arabicSymbol: string;
  readonly track: 'HORN_CHAIN' | 'IR_CHAIN';
  readonly firstRelation: string;
  readonly secondRelation: string;
  readonly reusedByConsequents: readonly string[];
  readonly formalDefinition: string;
  readonly arabicDefinition: string;
}

export interface RelationalGcdCandidate {
  readonly id: string;
  readonly track: 'HORN_CHAIN' | 'IR_CHAIN';
  readonly hopDepth: 2 | 3;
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

// ============================================================================
// 3. GRAPH CONSTRUCTION & PATH ENUMERATION (2-HOP & 3-HOP)
// ============================================================================

interface TrackGraphAnalysis {
  readonly positiveTriples: RelationalTriple[];
  readonly negativeTripleKeys: Set<string>;
  readonly positiveTripleKeys: Set<string>;
  readonly outEdges: Map<string, Array<{ rel: string; to: string }>>;
  readonly pairsByRel: Map<string, Set<string>>;
  readonly relMeta: Map<string, { display: string; arabicRoot: string | null }>;
}

function buildRelationalGraph(triples: readonly RelationalTriple[]): TrackGraphAnalysis {
  const positiveTriples: RelationalTriple[] = [];
  const negativeTripleKeys = new Set<string>();
  const positiveTripleKeys = new Set<string>();
  const outEdges = new Map<string, Array<{ rel: string; to: string }>>();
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

    const pSet = pairsByRel.get(rel) ?? new Set<string>();
    pSet.add(pairKeyOf(sub, obj));
    pairsByRel.set(rel, pSet);
  }

  return {
    positiveTriples,
    negativeTripleKeys,
    positiveTripleKeys,
    outEdges,
    pairsByRel,
    relMeta,
  };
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

interface Accepted2HopSpec {
  readonly id: string;
  readonly r1: string;
  readonly r2: string;
  readonly conseq: string;
  readonly r1Meta: { display: string; arabicRoot: string | null };
  readonly r2Meta: { display: string; arabicRoot: string | null };
  readonly conseqMeta: { display: string; arabicRoot: string | null };
  readonly supportCount: number;
  readonly consensusRatio: number;
  readonly sharedGcd: bigint;
  readonly formalNotation: string;
  readonly arabicNotation: string;
  readonly isLatentDefinition?: boolean;
  readonly usesLatentPredicate?: string;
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
  acceptedSpecs: Accepted2HopSpec[];
  inventedLatents: InventedLatentPredicate[];
  total2HopObserved: number;
  total3HopObserved: number;
  faultTolerantRecoveries: number;
} {
  const graph = buildRelationalGraph(params.triples);
  const candidates: RelationalGcdCandidate[] = [];
  const acceptedSpecs: Accepted2HopSpec[] = [];
  const inventedLatents: InventedLatentPredicate[] = [];
  let faultTolerantRecoveries = 0;

  // -------------------------------------------------------------------------
  // STAGE 1: 2-Hop Fault-Tolerant BigInt GCD Induction
  // -------------------------------------------------------------------------
  const pair2HopByConseq = new Map<
    string,
    { totalPairs: number; connectedInstances: Array<{ pk: string; paths: Set<string> }> }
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
      // For self-transitive relations (where base edges like A->B and B->C are ALSO
      // in pairSet without 2-hop bridges), denominator is connected 2-hop instances;
      // for non-base target relations (like grandparent where EVERY pair should have a 2-hop
      // bridge unless a link is missing!), denominator is the full pairSet.size!
      const isLikelyBaseRelation = Array.from(pairSet).some((pk) => {
        const [x, z] = splitPairKey(pk);
        const outZ = graph.outEdges.get(z);
        return (outZ?.some((e) => e.rel === conseqRel) ?? false) && find2HopCompositionsBetween(graph, x, z).size === 0;
      });
      pair2HopByConseq.set(conseqRel, {
        totalPairs: isLikelyBaseRelation ? connected.length : pairSet.size,
        connectedInstances: connected,
      });
    }
  }

  const primeSpace2 = new PrimeBasisSpace(all2HopSymbols);
  let seq = params.idStartIndex;
  const explainedBy2Hop = new Set<string>();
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

    // If strict exact-consensus factors (ratio === 1.0) exist and pass soundness,
    // prefer them over lower-consensus distractor noise paths on the same target!
    const hasExactConsensus = consensusFactors.some((f) => !f.recoveredViaFaultTolerance);

    for (const factor of consensusFactors) {
      if (acceptedSpecs.length >= params.maxNewLaws) break;
      // If a 100%-invariant exact GCD path already exists for this target, skip partial-ratio distractors!
      if (hasExactConsensus && factor.recoveredViaFaultTolerance) continue;

      const parsed = parseHop2Symbol(factor.symbol);
      if (!parsed) continue;
      const [r1, r2] = parsed;

      const sig = `${r1}\u2218${r2}=>${conseqRel}`;
      if (params.existingSignatures.has(sig)) {
        explainedBy2Hop.add(conseqRel);
        continue;
      }

      const audit = audit2HopCompositionOnGraph(graph, r1, r2, conseqRel);
      const isTransitive = r1 === conseqRel && r2 === conseqRel;
      const r1Meta = graph.relMeta.get(r1) ?? { display: r1, arabicRoot: null };
      const r2Meta = graph.relMeta.get(r2) ?? { display: r2, arabicRoot: null };
      const conseqMeta = graph.relMeta.get(conseqRel) ?? { display: conseqRel, arabicRoot: null };

      const id =
        params.track === 'HORN_CHAIN'
          ? `GCD-CHAIN-HORN-${seq}`
          : `GCD-CHAIN-IR-${seq}`;
      seq++;

      const formalNotation =
        params.track === 'HORN_CHAIN'
          ? `Fact(${r1}, ?X, ?Y) ∧ Fact(${r2}, ?Y, ?Z) ⇒ Entails(${conseqRel}, ?X, ?Z)`
          : `∀x,y,z. (${r1Meta.display}(x, y) ∧ ${r2Meta.display}(y, z)) ⇒ ${conseqMeta.display}(x, z)`;

      const arabicNotation = `\u2067س-ل-س\u2069(${wrapLtrIsolate(`gcd=${factor.representativeGcd.toString()}, ρ=${factor.consensusRatio}`)}) : ${wrapLtrIsolate(`${r1} ∘ ${r2} ⇒ ${conseqRel}`)}`;

      if (audit.counterexampleHits > 0) {
        candidates.push({
          id,
          track: params.track,
          hopDepth: 2,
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
      if (audit.verifiedPositives < params.minSupport || empiricalPrecision < 0.5) {
        candidates.push({
          id,
          track: params.track,
          hopDepth: 2,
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
          rejectionReason: `LOW_PRECISION_REJECT: empirical precision ${empiricalPrecision.toFixed(2)} < 0.50.`,
        });
        continue;
      }

      params.existingSignatures.add(sig);
      explainedBy2Hop.add(conseqRel);
      if (factor.recoveredViaFaultTolerance) faultTolerantRecoveries++;

      acceptedSpecs.push({
        id,
        r1,
        r2,
        conseq: conseqRel,
        r1Meta,
        r2Meta,
        conseqMeta,
        supportCount: factor.exactSupportCount,
        consensusRatio: factor.consensusRatio,
        sharedGcd: factor.representativeGcd,
        formalNotation,
        arabicNotation,
      });
      candidates.push({
        id,
        track: params.track,
        hopDepth: 2,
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
        accepted: true,
      });
    }
  }

  // -------------------------------------------------------------------------
  // STAGE 2: 3-Hop Fault-Tolerant BigInt GCD + Latent Prime Invention (π_k)
  //   Only runs on target relations NOT already explained by a 2-hop prime law!
  //   Factorizes r1 ∘ r2 ∘ r3 ⇒ C into:
  //     (a) r1 ∘ r2 ⇒ π_k   (reused across all targets sharing prefix r1 ∘ r2!)
  //     (b) π_k ∘ r3 ⇒ C
  // -------------------------------------------------------------------------
  const pair3HopByConseq = new Map<
    string,
    { totalPairs: number; connectedInstances: Array<{ pk: string; paths: Set<string> }> }
  >();
  const all3HopSymbols: string[] = [];
  let total3HopObserved = 0;

  for (const [conseqRel, pairSet] of graph.pairsByRel.entries()) {
    if (explainedBy2Hop.has(conseqRel)) continue;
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

  // Map from shared 2-hop prefix `r1∘r2` -> invented latent predicate descriptor
  const latentByPrefix = new Map<
    string,
    {
      symbol: string;
      arabicSymbol: string;
      r1: string;
      r2: string;
      reusedBy: string[];
      emittedDefRule: boolean;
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

    for (const factor of consensusFactors) {
      if (acceptedSpecs.length >= params.maxNewLaws) break;
      if (hasExactConsensus && factor.recoveredViaFaultTolerance) continue;

      const parsed = parseHop3Symbol(factor.symbol);
      if (!parsed) continue;
      const [r1, r2, r3] = parsed;

      // Skip degenerate self-loops where conseqRel itself appears in the 3-hop body
      if (r1 === conseqRel || r2 === conseqRel || r3 === conseqRel) continue;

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

      // Check if an existing 2-hop prefix already defines a latent prime predicate π_k,
      // otherwise invent a new canonical latent prime π_k for (r1 ∘ r2)!
      const prefixKey = `${r1}\u2218${r2}`;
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
          r1,
          r2,
          reusedBy: [],
          emittedDefRule: false,
        };
        latentByPrefix.set(prefixKey, latent);
      }

      const composedSig = `${latent.symbol}\u2218${r3}=>${conseqRel}`;
      if (params.existingSignatures.has(composedSig)) continue;

      if (!latent.reusedBy.includes(conseqRel)) {
        latent.reusedBy.push(conseqRel);
      }

      const latentMeta = {
        display: latent.symbol,
        arabicRoot: params.track === 'HORN_CHAIN' ? latent.arabicSymbol : null,
      };

      // Emit Law 1 (Latent Prime Definition: r1 ∘ r2 ⇒ π_k) once per shared prefix!
      const defSig = `${r1}\u2218${r2}=>${latent.symbol}`;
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
            ? `Fact(${r1}, ?X, ?Y) ∧ Fact(${r2}, ?Y, ?W) ⇒ Entails(${latent.symbol}, ?X, ?W)`
            : `∀x,y,w. (${r1Meta.display}(x, y) ∧ ${r2Meta.display}(y, w)) ⇒ ${latent.symbol}(x, w)`;
        const defArabic = `\u2067ا-خ-ت-ر-ع\u2069(${wrapLtrIsolate(`${latent.symbol} ≡ ${r1} ∘ ${r2}`)})`;

        acceptedSpecs.push({
          id: defId,
          r1,
          r2,
          conseq: latent.symbol,
          r1Meta,
          r2Meta,
          conseqMeta: latentMeta,
          supportCount: factor.exactSupportCount,
          consensusRatio: factor.consensusRatio,
          sharedGcd: factor.representativeGcd,
          formalNotation: defFormal,
          arabicNotation: defArabic,
          isLatentDefinition: true,
        });
      }

      // Emit Law 2 (Composed Target Law: π_k ∘ r3 ⇒ C)
      params.existingSignatures.add(composedSig);
      if (factor.recoveredViaFaultTolerance) faultTolerantRecoveries++;

      const composedFormal =
        params.track === 'HORN_CHAIN'
          ? `Fact(${latent.symbol}, ?X, ?W) ∧ Fact(${r3}, ?W, ?Z) ⇒ Entails(${conseqRel}, ?X, ?Z) [via ${latent.symbol} ≡ ${r1}∘${r2}]`
          : `∀x,w,z. (${latent.symbol}(x, w) ∧ ${r3Meta.display}(w, z)) ⇒ ${conseqMeta.display}(x, z) [via ${latent.symbol} ≡ ${r1Meta.display}∘${r2Meta.display}]`;

      const composedArabic = `\u2067س-ل-س\u2069(${wrapLtrIsolate(`3hop, ρ=${factor.consensusRatio}`)}) : ${wrapLtrIsolate(`${latent.symbol} ∘ ${r3} ⇒ ${conseqRel}`)}`;

      acceptedSpecs.push({
        id,
        r1: latent.symbol,
        r2: r3,
        conseq: conseqRel,
        r1Meta: latentMeta,
        r2Meta: r3Meta,
        conseqMeta,
        supportCount: factor.exactSupportCount,
        consensusRatio: factor.consensusRatio,
        sharedGcd: factor.representativeGcd,
        formalNotation: composedFormal,
        arabicNotation: composedArabic,
        usesLatentPredicate: latent.symbol,
      });

      candidates.push({
        id,
        track: params.track,
        hopDepth: 3,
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

      // Only accept the top-consensus 3-hop law per target relation to keep theory minimal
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
      formalDefinition: `${lat.symbol}(x, w) ≡ ∃y. ${lat.r1}(x, y) ∧ ${lat.r2}(y, w)`,
      arabicDefinition: `\u2067أ-ص-ل\u2069(${wrapLtrIsolate(`${lat.symbol} ≡ ${lat.r1} ∘ ${lat.r2}`)})`,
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
// 6. PUBLIC API: INDUCE MULTI-HOP RELATIONAL PRIME LAWS (HORN + IR)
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
  const maxNewLaws = Math.max(1, Math.min(24, Math.floor(params.maxNewLaws ?? 10)));
  const minConsensusRatio = Math.max(0.5, Math.min(1.0, params.minConsensusRatio ?? 0.6));

  // ---- Track 1: Arabic VerifiedFact Horn Chain Induction (2-Hop + 3-Hop Latent) ----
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
    if (!r.enabled || r.retracted || r.kind !== 'transitive_chain') continue;
    const r1 = normalizeRelToken(r.premiseRoot);
    const r2 = normalizeRelToken(r.secondPremiseRoot ?? r.premiseRoot);
    const c = normalizeRelToken(r.consequentRoot);
    existingHornSigs.add(`${r1}\u2218${r2}=>${c}`);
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

  const inducedHornChains: HornRule[] = hornTrack.acceptedSpecs.map((spec) => ({
    id: spec.id,
    name: spec.isLatentDefinition
      ? `Invented Latent Prime (${spec.conseq} ≡ ${spec.r1} ∘ ${spec.r2})`
      : spec.r1 === spec.conseq && spec.r2 === spec.conseq
        ? `GCD Transitive Prime Law (${spec.conseq})`
        : `GCD Multi-Hop Prime Law (${spec.r1} ∘ ${spec.r2} ⇒ ${spec.conseq})`,
    kind: 'transitive_chain',
    enabled: true,
    premiseRoot: spec.r1,
    secondPremiseRoot: spec.r2,
    consequentRoot: spec.conseq,
    description: `Factored via Fault-Tolerant BigInt GCD (gcd=${spec.sharedGcd.toString()}, consensus=${(spec.consensusRatio * 100).toFixed(0)}%, support=${spec.supportCount}) with 0 counterexamples.`,
    formalNotation: spec.formalNotation,
    source: 'inductive_miner',
  }));

  // ---- Track 2: Binary IR Predicate Chain Induction (2-Hop + 3-Hop Latent) ----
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
  for (const r of params.existingIRRules ?? []) {
    if (
      r.premises.length === 2 &&
      r.premises[0].kind === 'PRED' &&
      r.premises[1].kind === 'PRED' &&
      r.conclusion.kind === 'PRED' &&
      r.premises[0].args.length === 2 &&
      r.premises[1].args.length === 2 &&
      r.conclusion.args.length === 2
    ) {
      const r1 = normalizeRelToken(r.premises[0].predKey);
      const r2 = normalizeRelToken(r.premises[1].predKey);
      const c = normalizeRelToken(r.conclusion.predKey);
      existingIRSigs.add(`${r1}\u2218${r2}=>${c}`);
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

  const inducedIRChains: IRRuleNode[] = irTrack.acceptedSpecs.map((spec) => ({
    kind: 'RULE',
    id: spec.id,
    modality: 'STRICT',
    forallVars: ['x', 'y', 'z'],
    premises: [
      {
        kind: 'PRED',
        predKey: spec.r1,
        predDisplay: spec.r1Meta.display,
        arabicRoot: spec.r1Meta.arabicRoot,
        grounded: true,
        polarity: 'POSITIVE',
        args: [
          { kind: 'VAR', name: 'x' },
          { kind: 'VAR', name: 'y' },
        ],
      },
      {
        kind: 'PRED',
        predKey: spec.r2,
        predDisplay: spec.r2Meta.display,
        arabicRoot: spec.r2Meta.arabicRoot,
        grounded: true,
        polarity: 'POSITIVE',
        args: [
          { kind: 'VAR', name: 'y' },
          { kind: 'VAR', name: 'z' },
        ],
      },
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
  }));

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
// 7. DETERMINISTIC MULTI-HOP RELATIONAL CLOSURE EVALUATOR (SUPPORTS LATENT π_k)
// ============================================================================

/**
 * Computes bounded fixed-point deductive closure of binary relational triples under
 * a set of 2-hop chain rules (`r1(x,y) ∧ r2(y,z) ⇒ C(x,z)`), naturally chaining
 * invented latent predicates (`r1∘r2 ⇒ π_k`, then `π_k∘r3 ⇒ C`) across iterations!
 */
export function computeRelational2HopClosure(params: {
  baseTriples: readonly RelationalTriple[];
  chainRules: ReadonlyArray<{
    readonly id: string;
    readonly r1: string;
    readonly r2: string;
    readonly consequent: string;
  }>;
  maxIterations?: number;
  maxDerived?: number;
}): {
  readonly derived: readonly RelationalClosureDeduction[];
  readonly allPositiveKeys: ReadonlySet<string>;
  readonly contradictionCount: number;
} {
  const maxIterations = Math.max(1, Math.min(8, params.maxIterations ?? 5));
  const maxDerived = Math.max(16, Math.min(4096, params.maxDerived ?? 1024));

  const positiveKeys = new Set<string>();
  const negativeKeys = new Set<string>();
  const outEdges = new Map<string, Array<{ rel: string; to: string }>>();

  const addPositiveEdge = (rel: string, sub: string, obj: string): boolean => {
    const key = `${rel}\u001f${sub}\u001f${obj}`;
    if (positiveKeys.has(key)) return false;
    positiveKeys.add(key);
    const list = outEdges.get(sub) ?? [];
    list.push({ rel, to: obj });
    outEdges.set(sub, list);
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
  }));

  const derived: RelationalClosureDeduction[] = [];
  let contradictionCount = 0;

  for (let iter = 1; iter <= maxIterations; iter++) {
    let addedInIter = 0;
    const snapshotSubjects = Array.from(outEdges.keys());

    for (const rule of normalizedRules) {
      if (derived.length >= maxDerived) break;
      for (const x of snapshotSubjects) {
        const edges1 = outEdges.get(x);
        if (!edges1) continue;
        for (const e1 of edges1) {
          if (e1.rel !== rule.r1) continue;
          const y = e1.to;
          if (y === x) continue;
          const edges2 = outEdges.get(y);
          if (!edges2) continue;
          for (const e2 of edges2) {
            if (e2.rel !== rule.r2) continue;
            const z = e2.to;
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
