/**
 * ============================================================================
 * BALANCED PRIME TREE MULTI-SUITE BENCHMARK (معيار الشجرة الموزونة — MRR / Hits@1 / F1)
 * ============================================================================
 *
 * Pure algorithmic, zero-LLM, zero-hardcoding evaluation of Al-Mīzān's
 * Tree-Structured Bidirectional Prime-Path Algebra (الشجرة الموزونة) across
 * three external-style relational reasoning suites:
 *
 *   1. Countries S1–S3 + Symmetry & LCA (`countries_s1_s3`)
 *      - Symmetry (`neighbor_of⁻¹ ⇒ neighbor_of`), fault-tolerant 2-hop ascent,
 *        shared 3-hop latent predicate (`latent_pi_1`), LCA fork (`same_state`),
 *        and negative counterexample trap.
 *   2. Classical Kinship Tree (`kinship_tree` — شجرة النسب)
 *      - 1-hop inverse mirror (`parent⁻¹ ⇒ child_of`), LCA fork (`parent ∘ parent⁻¹ ⇒ sibling`),
 *        2-hop ascent (`grandparent`), descent/inverse (`grandchild`), chained 3-hop
 *        (`uncle_aunt`), variable-depth root ascent (`parent⁺ ⇒ ancestor` across depths 1–3),
 *        and counterexample trap.
 *   3. Variable-Depth Wikidata Geo & Affiliation Tree (`wikidata_depth_tree`)
 *      - Mixed 1/2/3-hop hierarchy (`located_in⁺ ∘ in_continent ⇒ geo_continent`),
 *        1-hop inverse (`has_capital⁻¹ ⇒ capital_of`), LCA fork (`hq_in ∘ hq_in⁻¹ ⇒ same_hub_city`),
 *        chained affiliation (`org_continent`), and counterexample trap.
 *
 * Evaluates BOTH **Al-Mīzān Balanced Prime Tree** and an **Ungoverned Forward-Only Baseline**
 * using the standard Knowledge Base Completion **Filtered Ranking Protocol**:
 *   - Bidirectional Tail `(r, s, ?)` + Head `(r, ?, o)` Filtered MRR, Hits@1, Hits@3
 *   - Strict zero-credit for unentailed targets (no random-tie inflation!)
 *   - Set-level Precision, Recall, F1, False Positives, Closure Contradictions
 *   - Riemann–Al-Mīzān critical-line reflection `B_χ` & SHA-256 `CRITICAL_BALANCE_PROOF`.
 */

import type { IRAtom, IRFactNode } from './canonicalIR';
import {
  evaluateCriticalBalance,
  type CriticalBalanceReport,
} from './criticalBalance';
import { createEmptySituationState, type SituationWorldState } from './situationEngine';
import {
  computeRelational2HopClosure,
  extractExecutableTreeRulesFromIR,
  induceRelationalPrimeLawsByGcd,
  type ExecutableTreeRule,
  type RelationalClosureDeduction,
  type RelationalTriple,
  type TreeGeodesicMotif,
} from './relationalGcdInduction';
import {
  mintProofCertificate,
  type ProofCertificate,
  type ProofDerivationStep,
} from './proofCertificate';
import { wrapLtrIsolate } from './stitchCompression';

// ============================================================================
// 1. TYPES
// ============================================================================

export interface FilteredRankingMetrics {
  readonly queryCount: number;
  readonly mrr: number;
  readonly hitsAt1: number;
  readonly hitsAt3: number;
  readonly truePositives: number;
  readonly falsePositives: number;
  readonly falseNegatives: number;
  readonly precision: number;
  readonly recall: number;
  readonly f1: number;
  readonly closureContradictions: number;
}

export interface TreeMotifCounts {
  readonly ascentChain: number;
  readonly inverseMirror: number;
  readonly symmetry: number;
  readonly lcaFork: number;
  readonly descentChain: number;
  readonly treeTrunkAscent: number;
  readonly latent3Hop: number;
}

export interface TreeSuiteSystemMetrics {
  readonly systemName: string;
  readonly inducedRuleCount: number;
  readonly inventedLatentCount: number;
  readonly rejectedCounterexamples: number;
  readonly faultTolerantRecoveries: number;
  readonly ranking: FilteredRankingMetrics;
  readonly ruleCompressionRatio: number;
  readonly reflectionBalance: number;
  readonly motifCounts: TreeMotifCounts;
  readonly inducedFormalRules: readonly string[];
}

export interface TreeBenchmarkSuiteResult {
  readonly suiteId: 'countries_s1_s3' | 'kinship_tree' | 'wikidata_depth_tree';
  readonly title: string;
  readonly arabicTitle: string;
  readonly trainTripleCount: number;
  readonly testQueryCount: number;
  readonly entityCount: number;
  readonly governed: TreeSuiteSystemMetrics;
  readonly baseline: TreeSuiteSystemMetrics;
  readonly mrrGain: number;
  readonly hitsAt1Gain: number;
  readonly f1Gain: number;
}

export interface TreePrimeMultiSuiteBenchmarkReport {
  readonly benchmarkId: string;
  readonly generatedAtIso: string;
  readonly executionMs: number;
  readonly suites: readonly TreeBenchmarkSuiteResult[];
  readonly macroGoverned: {
    readonly mrr: number;
    readonly hitsAt1: number;
    readonly hitsAt3: number;
    readonly precision: number;
    readonly recall: number;
    readonly f1: number;
    readonly totalFalsePositives: number;
    readonly totalContradictions: number;
    readonly totalInducedRules: number;
    readonly totalInventedLatents: number;
    readonly totalCounterexamplesBlocked: number;
    readonly avgReflectionBalance: number;
  };
  readonly macroBaseline: {
    readonly mrr: number;
    readonly hitsAt1: number;
    readonly hitsAt3: number;
    readonly precision: number;
    readonly recall: number;
    readonly f1: number;
    readonly totalFalsePositives: number;
    readonly totalContradictions: number;
    readonly totalInducedRules: number;
  };
  readonly totalMotifCounts: TreeMotifCounts;
  readonly arabicAlgebraSummary: string;
  readonly formalCertificate: ProofCertificate;
}

// ============================================================================
// 2. HELPERS
// ============================================================================

function round4(x: number): number {
  return Math.round(x * 10000) / 10000;
}

function tripleKeyOf(rel: string, sub: string, obj: string): string {
  return `${rel.trim().toLowerCase()}\u001f${sub.trim().toLowerCase()}\u001f${obj.trim().toLowerCase()}`;
}

function pos(rel: string, sub: string, obj: string): RelationalTriple {
  return {
    relation: rel,
    relationDisplay: rel,
    arabicRoot: null,
    subject: sub,
    object: obj,
    polarity: 'POSITIVE',
  };
}

function neg(rel: string, sub: string, obj: string): RelationalTriple {
  return {
    relation: rel,
    relationDisplay: rel,
    arabicRoot: null,
    subject: sub,
    object: obj,
    polarity: 'NEGATIVE',
  };
}

function triplesToIRFacts(triples: readonly RelationalTriple[], prefix: string): IRFactNode[] {
  return triples.map((t, idx) => {
    const atom: IRAtom = {
      kind: 'PRED',
      predKey: t.relation,
      predDisplay: t.relationDisplay,
      arabicRoot: t.arabicRoot,
      grounded: true,
      polarity: t.polarity,
      args: [
        { kind: 'CONST', key: t.subject, display: t.subject },
        { kind: 'CONST', key: t.object, display: t.object },
      ],
    };
    return {
      kind: 'FACT',
      id: `${prefix}-${idx + 1}`,
      provenance: 'TREE_PRIME_BENCHMARK',
      anaphora: [],
      atoms: [atom],
      rawText: `${t.polarity === 'NEGATIVE' ? '¬' : ''}${t.relation}(${t.subject}, ${t.object})`,
      language: 'en',
    };
  });
}

function isInternalLatentRelation(rel: string): boolean {
  return (
    rel.startsWith('latent_pi_') ||
    rel.startsWith('trunk_') ||
    rel.startsWith('أ-ص-ل_') ||
    rel.startsWith('ج-ذ-ع_')
  );
}

// ============================================================================
// 3. STANDARD FILTERED RANKING EVALUATOR (MRR, HITS@1, HITS@3, F1)
// ============================================================================

/**
 * Evaluates derived triples under the standard Knowledge Base Completion
 * Filtered Ranking protocol (tail `(r, s, ?)` + head `(r, ?, o)` queries)
 * with strict zero-credit for unentailed triples (no random-tie inflation).
 */
export function evaluateFilteredRankingMetrics(params: {
  allEntities: readonly string[];
  targetRelations: ReadonlySet<string>;
  baseKnownKeys: ReadonlySet<string>;
  testPositives: ReadonlyArray<{ relation: string; subject: string; object: string }>;
  derived: readonly RelationalClosureDeduction[];
  contradictionCount: number;
}): FilteredRankingMetrics {
  const { allEntities, targetRelations, baseKnownKeys, testPositives, derived, contradictionCount } =
    params;

  // Build deterministic score map for every derived triple (max rule confidence + multi-proof bonus)
  const scoreMap = new Map<string, number>();
  const pathCountMap = new Map<string, number>();
  const derivedTargetKeys = new Set<string>();

  for (const d of derived) {
    if (isInternalLatentRelation(d.relation)) continue;
    if (!targetRelations.has(d.relation)) continue;
    const key = tripleKeyOf(d.relation, d.subject, d.object);
    if (baseKnownKeys.has(key)) continue;

    derivedTargetKeys.add(key);
    const prevCount = pathCountMap.get(key) ?? 0;
    const nextCount = prevCount + 1;
    pathCountMap.set(key, nextCount);

    const baseConf = d.confidence ?? 1.0;
    const scored = round4(baseConf + Math.min(10, nextCount) * 0.0005);
    const prevScore = scoreMap.get(key) ?? 0;
    if (scored > prevScore) {
      scoreMap.set(key, scored);
    }
  }

  // Union of base + test positives for Filtered ranking mask
  const allTrueKeys = new Set<string>(baseKnownKeys);
  const testGoldKeys = new Set<string>();
  for (const tp of testPositives) {
    const k = tripleKeyOf(tp.relation, tp.subject, tp.object);
    allTrueKeys.add(k);
    testGoldKeys.add(k);
  }

  // Filtered Bidirectional Tail + Head Ranking
  let totalQueries = 0;
  let sumRR = 0;
  let hits1 = 0;
  let hits3 = 0;

  const scoreQuery = (
    rel: string,
    fixedEntity: string,
    goldEntity: string,
    mode: 'TAIL' | 'HEAD'
  ): void => {
    totalQueries++;
    const goldKey =
      mode === 'TAIL'
        ? tripleKeyOf(rel, fixedEntity, goldEntity)
        : tripleKeyOf(rel, goldEntity, fixedEntity);
    const goldScore = scoreMap.get(goldKey) ?? 0;

    // Strict zero-credit: if the rule engine did not derive the gold fact at all, RR = 0!
    if (goldScore <= 0) return;

    let strictlyBetter = 0;
    let tied = 0;
    for (const cand of allEntities) {
      if (cand === fixedEntity || cand === goldEntity) continue;
      const candKey =
        mode === 'TAIL'
          ? tripleKeyOf(rel, fixedEntity, cand)
          : tripleKeyOf(rel, cand, fixedEntity);
      // Standard Filtered Protocol: ignore other known true triples
      if (allTrueKeys.has(candKey)) continue;

      const candScore = scoreMap.get(candKey) ?? 0;
      if (candScore > goldScore) {
        strictlyBetter++;
      } else if (candScore === goldScore) {
        tied++;
      }
    }

    // Realistic average tie rank (PyKEEN / LibKGE standard)
    const rank = strictlyBetter + 1 + tied / 2;
    sumRR += 1 / rank;
    if (rank <= 1.0) hits1++;
    if (rank <= 3.0) hits3++;
  };

  for (const tp of testPositives) {
    scoreQuery(tp.relation, tp.subject, tp.object, 'TAIL');
    scoreQuery(tp.relation, tp.object, tp.subject, 'HEAD');
  }

  // Exact Set-Level Precision / Recall / F1 on target relations
  let truePositives = 0;
  let falsePositives = 0;
  for (const dk of derivedTargetKeys) {
    if (testGoldKeys.has(dk)) {
      truePositives++;
    } else {
      falsePositives++;
    }
  }
  const falseNegatives = Math.max(0, testGoldKeys.size - truePositives);
  const precision =
    truePositives + falsePositives > 0 ? truePositives / (truePositives + falsePositives) : 0;
  const recall =
    truePositives + falseNegatives > 0 ? truePositives / (truePositives + falseNegatives) : 0;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;

  return {
    queryCount: totalQueries,
    mrr: totalQueries > 0 ? round4(sumRR / totalQueries) : 0,
    hitsAt1: totalQueries > 0 ? round4(hits1 / totalQueries) : 0,
    hitsAt3: totalQueries > 0 ? round4(hits3 / totalQueries) : 0,
    truePositives,
    falsePositives,
    falseNegatives,
    precision: round4(precision),
    recall: round4(recall),
    f1: round4(f1),
    closureContradictions: contradictionCount,
  };
}

// ============================================================================
// 4. UNGOVERNED FORWARD-ONLY BASELINE MINER (CONTRAST CONTROL)
// ============================================================================

function mineUngovernedForwardOnlyRules(
  trainTriples: readonly RelationalTriple[],
  minSupport = 2
): ExecutableTreeRule[] {
  const outEdges = new Map<string, Array<{ rel: string; to: string }>>();
  const pairsByRel = new Map<string, Array<[string, string]>>();

  for (const t of trainTriples) {
    if (t.polarity !== 'POSITIVE') continue;
    const r = t.relation.trim().toLowerCase();
    const s = t.subject.trim().toLowerCase();
    const o = t.object.trim().toLowerCase();
    if (!r || !s || !o || s === o) continue;
    const list = outEdges.get(s) ?? [];
    list.push({ rel: r, to: o });
    outEdges.set(s, list);
    const pList = pairsByRel.get(r) ?? [];
    pList.push([s, o]);
    pairsByRel.set(r, pList);
  }

  const rules: ExecutableTreeRule[] = [];
  const seen = new Set<string>();
  let seq = 1;

  for (const [conseq, pairs] of pairsByRel.entries()) {
    const pathCounts = new Map<string, number>();
    for (const [x, z] of pairs) {
      const seenForPair = new Set<string>();
      for (const e1 of outEdges.get(x) ?? []) {
        if (e1.to === x || e1.to === z) continue;
        for (const e2 of outEdges.get(e1.to) ?? []) {
          if (e2.to === z) {
            seenForPair.add(`${e1.rel}\u2218${e2.rel}`);
          }
        }
      }
      for (const sym of seenForPair) {
        pathCounts.set(sym, (pathCounts.get(sym) ?? 0) + 1);
      }
    }

    for (const [sym, count] of pathCounts.entries()) {
      if (count < minSupport) continue;
      const idx = sym.indexOf('\u2218');
      if (idx <= 0) continue;
      const r1 = sym.slice(0, idx);
      const r2 = sym.slice(idx + 1);
      if (r1 === conseq || r2 === conseq) continue;
      const sig = `${r1}\u2218${r2}=>${conseq}`;
      if (seen.has(sig)) continue;
      seen.add(sig);
      rules.push({
        id: `BASE-FWD-${seq++}`,
        r1,
        r2,
        consequent: conseq,
        confidence: round4(Math.min(1, count / Math.max(1, pairs.length))),
      });
    }
  }

  return rules;
}

// ============================================================================
// 5. SUITE DEFINITIONS (COUNTRIES S1–S3, KINSHIP TREE, WIKIDATA DEPTH TREE)
// ============================================================================

interface TreeSuiteSpec {
  readonly suiteId: 'countries_s1_s3' | 'kinship_tree' | 'wikidata_depth_tree';
  readonly title: string;
  readonly arabicTitle: string;
  readonly trainTriples: readonly RelationalTriple[];
  readonly testBaseTriples: readonly RelationalTriple[];
  readonly testGoldTriples: ReadonlyArray<{ relation: string; subject: string; object: string }>;
  readonly targetRelations: readonly string[];
}

function buildCountriesS1S3Suite(): TreeSuiteSpec {
  const trainTriples: RelationalTriple[] = [
    // Geographic 3-hop trees (Training Countries: France, Germany, Spain, Italy, USA)
    pos('city_in', 'lyon', 'auvergne'),
    pos('city_in', 'grenoble', 'auvergne'),
    pos('state_in', 'auvergne', 'france'),
    pos('country_in', 'france', 'west_europe'),
    pos('country_in_bloc', 'france', 'eu_bloc'),

    pos('city_in', 'munich', 'bavaria'),
    pos('city_in', 'nuremberg', 'bavaria'),
    pos('state_in', 'bavaria', 'germany'),
    pos('country_in', 'germany', 'west_europe'),
    pos('country_in_bloc', 'germany', 'eu_bloc'),

    pos('city_in', 'seville', 'andalusia'),
    pos('city_in', 'malaga', 'andalusia'),
    pos('state_in', 'andalusia', 'spain'),
    pos('country_in', 'spain', 'south_europe'),
    pos('country_in_bloc', 'spain', 'eu_bloc'),

    pos('city_in', 'milan', 'lombardy'),
    pos('city_in', 'bergamo', 'lombardy'),
    pos('state_in', 'lombardy', 'italy'),
    pos('country_in', 'italy', 'south_europe'),
    pos('country_in_bloc', 'italy', 'eu_bloc'),

    // Missing bridge example for Fault-Tolerant GCD: `nice` lacks `city_in -> provence`
    pos('state_in', 'provence', 'france'),

    // Symmetric neighbor_of pairs
    pos('neighbor_of', 'france', 'germany'),
    pos('neighbor_of', 'germany', 'france'),
    pos('neighbor_of', 'france', 'spain'),
    pos('neighbor_of', 'spain', 'france'),
    pos('neighbor_of', 'france', 'italy'),
    pos('neighbor_of', 'italy', 'france'),

    // 2-hop target: city_country (sparsely observed on sibling cities + 1 missing bridge: nice -> france)
    // Keeping lyon/munich/seville/milan unobserved for city_country ensures city_subregion & city_bloc
    // genuinely invent the shared 3-hop latent predicate (latent_pi_1 ≡ city_in ∘ state_in).
    pos('city_country', 'grenoble', 'france'),
    pos('city_country', 'nuremberg', 'germany'),
    pos('city_country', 'malaga', 'spain'),
    pos('city_country', 'bergamo', 'italy'),
    pos('city_country', 'nice', 'france'),

    // 3-hop shared-latent targets: city_subregion & city_bloc (both reuse city_in ∘ state_in!)
    pos('city_subregion', 'lyon', 'west_europe'),
    pos('city_subregion', 'munich', 'west_europe'),
    pos('city_subregion', 'seville', 'south_europe'),
    pos('city_subregion', 'milan', 'south_europe'),

    pos('city_bloc', 'lyon', 'eu_bloc'),
    pos('city_bloc', 'munich', 'eu_bloc'),
    pos('city_bloc', 'seville', 'eu_bloc'),
    pos('city_bloc', 'milan', 'eu_bloc'),

    // LCA Fork target: same_state (city_in ∘ inv:city_in, x ≠ z)
    pos('same_state', 'lyon', 'grenoble'),
    pos('same_state', 'grenoble', 'lyon'),
    pos('same_state', 'munich', 'nuremberg'),
    pos('same_state', 'nuremberg', 'munich'),
    pos('same_state', 'seville', 'malaga'),
    pos('same_state', 'malaga', 'seville'),
    pos('same_state', 'milan', 'bergamo'),
    pos('same_state', 'bergamo', 'milan'),

    // Counterexample trap: coastal_twin happens to match 2 pairs of city_in ∘ state_in,
    // but falsified by ¬coastal_twin(munich, germany)
    pos('coastal_twin', 'seville', 'spain'),
    pos('coastal_twin', 'malaga', 'spain'),
    neg('coastal_twin', 'munich', 'germany'),
    neg('coastal_twin', 'lyon', 'france'),
  ];

  // Disjoint Test Graph (Japan, Brazil, Canada, Australia)
  const testBaseTriples: RelationalTriple[] = [
    pos('city_in', 'osaka', 'kansai'),
    pos('city_in', 'kyoto', 'kansai'),
    pos('state_in', 'kansai', 'japan'),
    pos('country_in', 'japan', 'east_asia'),
    pos('country_in_bloc', 'japan', 'apec_bloc'),

    pos('city_in', 'toronto', 'ontario'),
    pos('city_in', 'ottawa', 'ontario'),
    pos('state_in', 'ontario', 'canada'),
    pos('country_in', 'canada', 'north_america'),
    pos('country_in_bloc', 'canada', 'apec_bloc'),

    pos('city_in', 'sydney', 'nsw'),
    pos('city_in', 'newcastle', 'nsw'),
    pos('state_in', 'nsw', 'australia'),
    pos('country_in', 'australia', 'oceania'),
    pos('country_in_bloc', 'australia', 'apec_bloc'),

    // One-directional border edges (test symmetry inference!)
    pos('neighbor_of', 'canada', 'usa_test'),
    pos('neighbor_of', 'brazil_test', 'argentina_test'),

    // Negative counterexample probes on test graph
    neg('coastal_twin', 'ottawa', 'canada'),
    neg('coastal_twin', 'kyoto', 'japan'),
  ];

  const testGoldTriples = [
    // Symmetry
    { relation: 'neighbor_of', subject: 'usa_test', object: 'canada' },
    { relation: 'neighbor_of', subject: 'argentina_test', object: 'brazil_test' },
    // 2-hop ascent
    { relation: 'city_country', subject: 'osaka', object: 'japan' },
    { relation: 'city_country', subject: 'kyoto', object: 'japan' },
    { relation: 'city_country', subject: 'toronto', object: 'canada' },
    { relation: 'city_country', subject: 'ottawa', object: 'canada' },
    { relation: 'city_country', subject: 'sydney', object: 'australia' },
    { relation: 'city_country', subject: 'newcastle', object: 'australia' },
    // 3-hop shared latent
    { relation: 'city_subregion', subject: 'osaka', object: 'east_asia' },
    { relation: 'city_subregion', subject: 'kyoto', object: 'east_asia' },
    { relation: 'city_subregion', subject: 'toronto', object: 'north_america' },
    { relation: 'city_subregion', subject: 'ottawa', object: 'north_america' },
    { relation: 'city_subregion', subject: 'sydney', object: 'oceania' },
    { relation: 'city_subregion', subject: 'newcastle', object: 'oceania' },
    { relation: 'city_bloc', subject: 'osaka', object: 'apec_bloc' },
    { relation: 'city_bloc', subject: 'kyoto', object: 'apec_bloc' },
    { relation: 'city_bloc', subject: 'toronto', object: 'apec_bloc' },
    { relation: 'city_bloc', subject: 'ottawa', object: 'apec_bloc' },
    { relation: 'city_bloc', subject: 'sydney', object: 'apec_bloc' },
    { relation: 'city_bloc', subject: 'newcastle', object: 'apec_bloc' },
    // LCA Fork (irreflexive x ≠ z)
    { relation: 'same_state', subject: 'osaka', object: 'kyoto' },
    { relation: 'same_state', subject: 'kyoto', object: 'osaka' },
    { relation: 'same_state', subject: 'toronto', object: 'ottawa' },
    { relation: 'same_state', subject: 'ottawa', object: 'toronto' },
    { relation: 'same_state', subject: 'sydney', object: 'newcastle' },
    { relation: 'same_state', subject: 'newcastle', object: 'sydney' },
  ];

  return {
    suiteId: 'countries_s1_s3',
    title: 'Countries S1–S3 + Symmetry & LCA',
    arabicTitle: 'معيار الدول (س١–س٣) مع التماثل وأقرب أصل مشترك',
    trainTriples,
    testBaseTriples,
    testGoldTriples,
    targetRelations: [
      'neighbor_of',
      'city_country',
      'city_subregion',
      'city_bloc',
      'same_state',
      'coastal_twin',
    ],
  };
}

function buildKinshipTreeSuite(): TreeSuiteSpec {
  // Training family trees (2 complete 4-generation trees)
  // Tree 1: ibrahim (root) <- {ismail, ishaq}; ismail <- {zaid, amr}; zaid <- {salim}
  // Tree 2: hasan (root)   <- {ali, omar};     ali    <- {tariq, khalid}; tariq <- {yusuf}
  const trainTriples: RelationalTriple[] = [
    // Base prime tree edges: parent(child, parent)
    pos('parent', 'ismail', 'ibrahim'),
    pos('parent', 'ishaq', 'ibrahim'),
    pos('parent', 'zaid', 'ismail'),
    pos('parent', 'amr', 'ismail'),
    pos('parent', 'salim', 'zaid'),

    pos('parent', 'ali', 'hasan'),
    pos('parent', 'omar', 'hasan'),
    pos('parent', 'tariq', 'ali'),
    pos('parent', 'khalid', 'ali'),
    pos('parent', 'yusuf', 'tariq'),

    // 1-hop Inverse Mirror: child_of(parent, child)
    pos('child_of', 'ibrahim', 'ismail'),
    pos('child_of', 'ibrahim', 'ishaq'),
    pos('child_of', 'ismail', 'zaid'),
    pos('child_of', 'ismail', 'amr'),
    pos('child_of', 'zaid', 'salim'),
    pos('child_of', 'hasan', 'ali'),
    pos('child_of', 'hasan', 'omar'),
    pos('child_of', 'ali', 'tariq'),
    pos('child_of', 'ali', 'khalid'),
    pos('child_of', 'tariq', 'yusuf'),

    // 2-hop Ascent: grandparent(x, z)
    pos('grandparent', 'zaid', 'ibrahim'),
    pos('grandparent', 'amr', 'ibrahim'),
    pos('grandparent', 'salim', 'ismail'),
    pos('grandparent', 'tariq', 'hasan'),
    pos('grandparent', 'khalid', 'hasan'),
    pos('grandparent', 'yusuf', 'ali'),

    // Inverse/Descent: grandchild(z, x)
    pos('grandchild', 'ibrahim', 'zaid'),
    pos('grandchild', 'ibrahim', 'amr'),
    pos('grandchild', 'ismail', 'salim'),
    pos('grandchild', 'hasan', 'tariq'),
    pos('grandchild', 'hasan', 'khalid'),
    pos('grandchild', 'ali', 'yusuf'),

    // 2-hop LCA Fork: sibling(x, z) = parent(x,y) ∧ parent(z,y) ∧ x ≠ z
    pos('sibling', 'ismail', 'ishaq'),
    pos('sibling', 'ishaq', 'ismail'),
    pos('sibling', 'zaid', 'amr'),
    pos('sibling', 'amr', 'zaid'),
    pos('sibling', 'ali', 'omar'),
    pos('sibling', 'omar', 'ali'),
    pos('sibling', 'tariq', 'khalid'),
    pos('sibling', 'khalid', 'tariq'),

    // 3-hop Asymmetric Tree Geodesic: uncle_aunt(x, z)
    // (parent ∘ sibling ⇒ uncle_aunt, or parent ∘ (parent ∘ inv:parent) ⇒ uncle_aunt!)
    pos('uncle_aunt', 'zaid', 'ishaq'),
    pos('uncle_aunt', 'amr', 'ishaq'),
    pos('uncle_aunt', 'salim', 'amr'),
    pos('uncle_aunt', 'tariq', 'omar'),
    pos('uncle_aunt', 'khalid', 'omar'),
    pos('uncle_aunt', 'yusuf', 'khalid'),

    // Variable-Depth Tree-Root Ascent: ancestor(x, z) = parent⁺(x, z) across depths 1, 2, AND 3!
    // Depth 1
    pos('ancestor', 'ismail', 'ibrahim'),
    pos('ancestor', 'ishaq', 'ibrahim'),
    pos('ancestor', 'zaid', 'ismail'),
    pos('ancestor', 'amr', 'ismail'),
    pos('ancestor', 'salim', 'zaid'),
    pos('ancestor', 'ali', 'hasan'),
    pos('ancestor', 'omar', 'hasan'),
    pos('ancestor', 'tariq', 'ali'),
    pos('ancestor', 'khalid', 'ali'),
    pos('ancestor', 'yusuf', 'tariq'),
    // Depth 2
    pos('ancestor', 'zaid', 'ibrahim'),
    pos('ancestor', 'amr', 'ibrahim'),
    pos('ancestor', 'salim', 'ismail'),
    pos('ancestor', 'tariq', 'hasan'),
    pos('ancestor', 'khalid', 'hasan'),
    pos('ancestor', 'yusuf', 'ali'),
    // Depth 3
    pos('ancestor', 'salim', 'ibrahim'),
    pos('ancestor', 'yusuf', 'hasan'),

    // Counterexample trap: inherits_title happens on 2 pairs of parent∘parent,
    // falsified by negative facts!
    pos('inherits_title', 'zaid', 'ibrahim'),
    pos('inherits_title', 'tariq', 'hasan'),
    neg('inherits_title', 'amr', 'ibrahim'),
    neg('inherits_title', 'khalid', 'hasan'),
  ];

  // Unseen 4-Generation Test Tree (ONLY base `parent` edges provided!)
  // root: malik <- {nasir, karim}; nasir <- {bilal, sami}; bilal <- {rami}
  const testBaseTriples: RelationalTriple[] = [
    pos('parent', 'nasir', 'malik'),
    pos('parent', 'karim', 'malik'),
    pos('parent', 'bilal', 'nasir'),
    pos('parent', 'sami', 'nasir'),
    pos('parent', 'rami', 'bilal'),
    // Negative falsification probes
    neg('inherits_title', 'sami', 'malik'),
    neg('uncle_aunt', 'bilal', 'nasir'), // own parent must NEVER be derived as uncle_aunt!
    neg('uncle_aunt', 'rami', 'bilal'),
  ];

  const testGoldTriples = [
    // child_of (1-hop inverse mirror)
    { relation: 'child_of', subject: 'malik', object: 'nasir' },
    { relation: 'child_of', subject: 'malik', object: 'karim' },
    { relation: 'child_of', subject: 'nasir', object: 'bilal' },
    { relation: 'child_of', subject: 'nasir', object: 'sami' },
    { relation: 'child_of', subject: 'bilal', object: 'rami' },
    // grandparent (2-hop ascent)
    { relation: 'grandparent', subject: 'bilal', object: 'malik' },
    { relation: 'grandparent', subject: 'sami', object: 'malik' },
    { relation: 'grandparent', subject: 'rami', object: 'nasir' },
    // grandchild (inverse/descent)
    { relation: 'grandchild', subject: 'malik', object: 'bilal' },
    { relation: 'grandchild', subject: 'malik', object: 'sami' },
    { relation: 'grandchild', subject: 'nasir', object: 'rami' },
    // sibling (LCA fork)
    { relation: 'sibling', subject: 'nasir', object: 'karim' },
    { relation: 'sibling', subject: 'karim', object: 'nasir' },
    { relation: 'sibling', subject: 'bilal', object: 'sami' },
    { relation: 'sibling', subject: 'sami', object: 'bilal' },
    // uncle_aunt (3-hop tree geodesic / LCA-chained)
    { relation: 'uncle_aunt', subject: 'bilal', object: 'karim' },
    { relation: 'uncle_aunt', subject: 'sami', object: 'karim' },
    { relation: 'uncle_aunt', subject: 'rami', object: 'sami' },
    // ancestor (Variable-Depth Tree-Root Ascent: depths 1, 2, AND 3!)
    { relation: 'ancestor', subject: 'nasir', object: 'malik' },
    { relation: 'ancestor', subject: 'karim', object: 'malik' },
    { relation: 'ancestor', subject: 'bilal', object: 'nasir' },
    { relation: 'ancestor', subject: 'sami', object: 'nasir' },
    { relation: 'ancestor', subject: 'rami', object: 'bilal' },
    { relation: 'ancestor', subject: 'bilal', object: 'malik' },
    { relation: 'ancestor', subject: 'sami', object: 'malik' },
    { relation: 'ancestor', subject: 'rami', object: 'nasir' },
    { relation: 'ancestor', subject: 'rami', object: 'malik' }, // depth 3!
  ];

  return {
    suiteId: 'kinship_tree',
    title: 'Kinship Tree (Inverse, LCA, 3-Hop & r⁺)',
    arabicTitle: 'شجرة النسب (العكس، أقرب أصل مشترك، ٣ قفزات، صعود الجذع)',
    trainTriples,
    testBaseTriples,
    testGoldTriples,
    targetRelations: [
      'child_of',
      'grandparent',
      'grandchild',
      'sibling',
      'uncle_aunt',
      'ancestor',
      'inherits_title',
    ],
  };
}

function buildWikidataDepthTreeSuite(): TreeSuiteSpec {
  // Mimics messy variable-depth Wikidata P131 (located_in) trees (depth 1, 2, AND 3!)
  // + P36 (has_capital) inverse + P159 (hq_in) LCA fork + counterexample trap.
  const trainTriples: RelationalTriple[] = [
    // Depth-1 branches
    pos('located_in', 'paris', 'france'),
    pos('located_in', 'tokyo', 'japan'),
    // Depth-2 branches
    pos('located_in', 'lyon', 'auvergne'),
    pos('located_in', 'auvergne', 'france'),
    pos('located_in', 'munich', 'bavaria'),
    pos('located_in', 'bavaria', 'germany'),
    // Depth-3 branches
    pos('located_in', 'heidelberg', 'karlsruhe_dist'),
    pos('located_in', 'karlsruhe_dist', 'baden'),
    pos('located_in', 'baden', 'germany'),
    pos('located_in', 'palo_alto', 'santa_clara'),
    pos('located_in', 'santa_clara', 'california'),
    pos('located_in', 'california', 'usa'),

    // Top-level continent anchors
    pos('in_continent', 'france', 'europe'),
    pos('in_continent', 'germany', 'europe'),
    pos('in_continent', 'japan', 'asia'),
    pos('in_continent', 'usa', 'north_america'),

    // Target: geo_continent = located_in⁺ ∘ in_continent (spans depths 1, 2, AND 3!)
    pos('geo_continent', 'paris', 'europe'),
    pos('geo_continent', 'tokyo', 'asia'),
    pos('geo_continent', 'auvergne', 'europe'),
    pos('geo_continent', 'bavaria', 'europe'),
    pos('geo_continent', 'baden', 'europe'),
    pos('geo_continent', 'california', 'north_america'),
    pos('geo_continent', 'lyon', 'europe'),
    pos('geo_continent', 'munich', 'europe'),
    pos('geo_continent', 'karlsruhe_dist', 'europe'),
    pos('geo_continent', 'santa_clara', 'north_america'),
    pos('geo_continent', 'heidelberg', 'europe'),
    pos('geo_continent', 'palo_alto', 'north_america'),

    // 1-hop inverse mirror: has_capital⁻¹ ⇒ capital_of
    pos('has_capital', 'france', 'paris'),
    pos('has_capital', 'japan', 'tokyo'),
    pos('has_capital', 'germany', 'berlin'),
    pos('has_capital', 'usa', 'washington_dc'),
    pos('capital_of', 'paris', 'france'),
    pos('capital_of', 'tokyo', 'japan'),
    pos('capital_of', 'berlin', 'germany'),
    pos('capital_of', 'washington_dc', 'usa'),

    // 2-hop LCA Fork: hq_in ∘ inv:hq_in ⇒ same_hub_city (x ≠ z)
    pos('hq_in', 'airbus_fr', 'paris'),
    pos('hq_in', 'total_fr', 'paris'),
    pos('hq_in', 'sony_jp', 'tokyo'),
    pos('hq_in', 'honda_jp', 'tokyo'),
    pos('hq_in', 'bmw_de', 'munich'),
    pos('hq_in', 'siemens_de', 'munich'),
    pos('same_hub_city', 'airbus_fr', 'total_fr'),
    pos('same_hub_city', 'total_fr', 'airbus_fr'),
    pos('same_hub_city', 'sony_jp', 'honda_jp'),
    pos('same_hub_city', 'honda_jp', 'sony_jp'),
    pos('same_hub_city', 'bmw_de', 'siemens_de'),
    pos('same_hub_city', 'siemens_de', 'bmw_de'),

    // Chained 2-hop ascent into variable-depth trunk: org_continent = hq_in ∘ geo_continent
    pos('org_continent', 'airbus_fr', 'europe'),
    pos('org_continent', 'total_fr', 'europe'),
    pos('org_continent', 'sony_jp', 'asia'),
    pos('org_continent', 'honda_jp', 'asia'),
    pos('org_continent', 'bmw_de', 'europe'),
    pos('org_continent', 'siemens_de', 'europe'),

    // Counterexample trap: tax_haven on located_in ∘ in_continent falsified by negatives
    pos('tax_haven', 'paris', 'europe'),
    pos('tax_haven', 'lyon', 'europe'),
    neg('tax_haven', 'munich', 'europe'),
    neg('tax_haven', 'tokyo', 'asia'),
  ];

  // Unseen Variable-Depth Test Graph (depth 1, depth 2, AND depth 3!)
  const testBaseTriples: RelationalTriple[] = [
    // Depth 1
    pos('located_in', 'lisbon', 'portugal'),
    // Depth 2
    pos('located_in', 'milan_t', 'lombardy_t'),
    pos('located_in', 'lombardy_t', 'italy_t'),
    // Depth 3
    pos('located_in', 'cambridge_t', 'cambs_t'),
    pos('located_in', 'cambs_t', 'england_t'),
    pos('located_in', 'england_t', 'uk_t'),

    pos('in_continent', 'portugal', 'europe_t'),
    pos('in_continent', 'italy_t', 'europe_t'),
    pos('in_continent', 'uk_t', 'europe_t'),

    pos('has_capital', 'portugal', 'lisbon'),
    pos('has_capital', 'italy_t', 'rome_t'),
    pos('has_capital', 'uk_t', 'london_t'),

    pos('hq_in', 'arm_uk', 'cambridge_t'),
    pos('hq_in', 'astrazeneca_uk', 'cambridge_t'),
    pos('hq_in', 'prada_it', 'milan_t'),
    pos('hq_in', 'pirelli_it', 'milan_t'),

    // Counterexample probes
    neg('tax_haven', 'lisbon', 'europe_t'),
    neg('tax_haven', 'milan_t', 'europe_t'),
  ];

  const testGoldTriples = [
    // geo_continent across ALL 3 depths!
    { relation: 'geo_continent', subject: 'lisbon', object: 'europe_t' }, // depth 1
    { relation: 'geo_continent', subject: 'lombardy_t', object: 'europe_t' }, // depth 1
    { relation: 'geo_continent', subject: 'england_t', object: 'europe_t' }, // depth 1
    { relation: 'geo_continent', subject: 'milan_t', object: 'europe_t' }, // depth 2
    { relation: 'geo_continent', subject: 'cambs_t', object: 'europe_t' }, // depth 2
    { relation: 'geo_continent', subject: 'cambridge_t', object: 'europe_t' }, // depth 3!
    // capital_of (1-hop inverse mirror)
    { relation: 'capital_of', subject: 'lisbon', object: 'portugal' },
    { relation: 'capital_of', subject: 'rome_t', object: 'italy_t' },
    { relation: 'capital_of', subject: 'london_t', object: 'uk_t' },
    // same_hub_city (LCA fork)
    { relation: 'same_hub_city', subject: 'arm_uk', object: 'astrazeneca_uk' },
    { relation: 'same_hub_city', subject: 'astrazeneca_uk', object: 'arm_uk' },
    { relation: 'same_hub_city', subject: 'prada_it', object: 'pirelli_it' },
    { relation: 'same_hub_city', subject: 'pirelli_it', object: 'prada_it' },
    // org_continent (hq_in ∘ geo_continent chaining through depth-3 trunk!)
    { relation: 'org_continent', subject: 'arm_uk', object: 'europe_t' },
    { relation: 'org_continent', subject: 'astrazeneca_uk', object: 'europe_t' },
    { relation: 'org_continent', subject: 'prada_it', object: 'europe_t' },
    { relation: 'org_continent', subject: 'pirelli_it', object: 'europe_t' },
  ];

  return {
    suiteId: 'wikidata_depth_tree',
    title: 'Wikidata Variable-Depth Geo & Org Tree',
    arabicTitle: 'شجرة ويكيداتا الجغرافية والمؤسسية متعددة العمق (r⁺)',
    trainTriples,
    testBaseTriples,
    testGoldTriples,
    targetRelations: [
      'geo_continent',
      'capital_of',
      'same_hub_city',
      'org_continent',
      'tax_haven',
    ],
  };
}

// ============================================================================
// 6. SUITE EVALUATOR & MULTI-SUITE RUNNER
// ============================================================================

function countMotifs(
  motifs: ReadonlyArray<TreeGeodesicMotif | undefined>
): TreeMotifCounts {
  let ascentChain = 0;
  let inverseMirror = 0;
  let symmetry = 0;
  let lcaFork = 0;
  let descentChain = 0;
  let treeTrunkAscent = 0;
  let latent3Hop = 0;

  for (const m of motifs) {
    if (m === 'ASCENT_CHAIN' || m === 'TRANSITIVE_ASCENT') ascentChain++;
    else if (m === 'INVERSE_MIRROR') inverseMirror++;
    else if (m === 'SYMMETRY') symmetry++;
    else if (m === 'LCA_FORK') lcaFork++;
    else if (m === 'DESCENT_CHAIN') descentChain++;
    else if (m === 'TREE_TRUNK_ASCENT') treeTrunkAscent++;
    else if (m === 'LATENT_3HOP_GEODESIC') latent3Hop++;
  }

  return {
    ascentChain,
    inverseMirror,
    symmetry,
    lcaFork,
    descentChain,
    treeTrunkAscent,
    latent3Hop,
  };
}

function evaluateSingleSuite(spec: TreeSuiteSpec): TreeBenchmarkSuiteResult {
  const trainIR = triplesToIRFacts(spec.trainTriples, `${spec.suiteId}-tr`);
  const baseSit: SituationWorldState = {
    ...createEmptySituationState(),
    irFacts: trainIR,
    irRules: [],
  };

  // Collect test entity universe & known base keys
  const entitySet = new Set<string>();
  const baseKnownKeys = new Set<string>();
  for (const t of spec.testBaseTriples) {
    entitySet.add(t.subject.trim().toLowerCase());
    entitySet.add(t.object.trim().toLowerCase());
    if (t.polarity === 'POSITIVE') {
      baseKnownKeys.add(tripleKeyOf(t.relation, t.subject, t.object));
    }
  }
  for (const g of spec.testGoldTriples) {
    entitySet.add(g.subject.trim().toLowerCase());
    entitySet.add(g.object.trim().toLowerCase());
  }
  const allEntities = Array.from(entitySet).sort();
  const targetRelSet = new Set<string>(spec.targetRelations);

  // ---- 1. Al-Mīzān Governed Balanced Prime Tree ----
  const relationalOutcome = induceRelationalPrimeLawsByGcd({
    facts: [],
    existingHornRules: [],
    irFacts: trainIR,
    existingIRRules: [],
    minSupport: 2,
    maxNewLaws: 24,
  });

  // Build deterministic algebraic confidence per rule from consensus & empirical precision
  const confByRuleId = new Map<string, number>();
  for (const c of relationalOutcome.candidates) {
    if (!c.accepted) continue;
    const empPrec =
      c.matchedGraphPairs > 0 ? c.verifiedPositiveMatches / c.matchedGraphPairs : 1.0;
    const conf = round4(Math.max(0.1, Math.min(1.0, c.consensusRatio * empPrec)));
    confByRuleId.set(c.id, conf);
  }

  const governedExecRules = extractExecutableTreeRulesFromIR(
    relationalOutcome.inducedIRChains,
    confByRuleId
  );

  const governedClosure = computeRelational2HopClosure({
    baseTriples: spec.testBaseTriples,
    chainRules: governedExecRules,
    maxIterations: 7,
    maxDerived: 4096,
  });

  const governedRanking = evaluateFilteredRankingMetrics({
    allEntities,
    targetRelations: targetRelSet,
    baseKnownKeys,
    testPositives: spec.testGoldTriples,
    derived: governedClosure.derived,
    contradictionCount: governedClosure.contradictionCount,
  });

  const acceptedRelCands = relationalOutcome.candidates.filter((c) => c.accepted);
  const rejectedCounterexamples = relationalOutcome.candidates.filter(
    (c) => !c.accepted && c.counterexampleHits > 0
  ).length;
  const faultTolerantRecoveries = relationalOutcome.faultTolerantRecoveries;

  const governedSit: SituationWorldState = {
    ...baseSit,
    irRules: [...relationalOutcome.inducedIRChains],
  };
  const governedBalance: CriticalBalanceReport = evaluateCriticalBalance({
    facts: [],
    rules: [],
    situationState: governedSit,
    closure: null,
  });
  const governedMotifs = countMotifs(acceptedRelCands.map((c) => c.treeMotif));

  const governedMetrics: TreeSuiteSystemMetrics = {
    systemName: 'Al-Mīzān Balanced Prime Tree (الشجرة الموزونة)',
    inducedRuleCount: governedExecRules.length,
    inventedLatentCount: relationalOutcome.inventedLatentPredicates.length,
    rejectedCounterexamples,
    faultTolerantRecoveries,
    ranking: governedRanking,
    ruleCompressionRatio:
      governedExecRules.length > 0
        ? round4(governedRanking.truePositives / governedExecRules.length)
        : 0,
    reflectionBalance: governedBalance.riemannReflection.reflectionBalance,
    motifCounts: governedMotifs,
    inducedFormalRules: acceptedRelCands.map((c) => c.formalNotation),
  };

  // ---- 2. Ungoverned Forward-Only Baseline ----
  const baselineRules = mineUngovernedForwardOnlyRules(spec.trainTriples, 2);
  const baselineClosure = computeRelational2HopClosure({
    baseTriples: spec.testBaseTriples,
    chainRules: baselineRules,
    maxIterations: 4,
    maxDerived: 4096,
  });

  const baselineRanking = evaluateFilteredRankingMetrics({
    allEntities,
    targetRelations: targetRelSet,
    baseKnownKeys,
    testPositives: spec.testGoldTriples,
    derived: baselineClosure.derived,
    contradictionCount: baselineClosure.contradictionCount,
  });

  const baselineBalance = evaluateCriticalBalance({
    facts: [],
    rules: [],
    situationState: baseSit,
    closure: null,
  });

  const baselineMetrics: TreeSuiteSystemMetrics = {
    systemName: 'Ungoverned Forward-Only 2-Hop Baseline',
    inducedRuleCount: baselineRules.length,
    inventedLatentCount: 0,
    rejectedCounterexamples: 0,
    faultTolerantRecoveries: 0,
    ranking: baselineRanking,
    ruleCompressionRatio:
      baselineRules.length > 0
        ? round4(baselineRanking.truePositives / baselineRules.length)
        : 0,
    reflectionBalance: baselineBalance.riemannReflection.reflectionBalance,
    motifCounts: {
      ascentChain: baselineRules.length,
      inverseMirror: 0,
      symmetry: 0,
      lcaFork: 0,
      descentChain: 0,
      treeTrunkAscent: 0,
      latent3Hop: 0,
    },
    inducedFormalRules: baselineRules.map(
      (r) => `${r.r1} ∘ ${r.r2} ⇒ ${r.consequent}`
    ),
  };

  return {
    suiteId: spec.suiteId,
    title: spec.title,
    arabicTitle: spec.arabicTitle,
    trainTripleCount: spec.trainTriples.length,
    testQueryCount: governedRanking.queryCount,
    entityCount: allEntities.length,
    governed: governedMetrics,
    baseline: baselineMetrics,
    mrrGain: round4(governedRanking.mrr - baselineRanking.mrr),
    hitsAt1Gain: round4(governedRanking.hitsAt1 - baselineRanking.hitsAt1),
    f1Gain: round4(governedRanking.f1 - baselineRanking.f1),
  };
}

export async function runTreePrimeMultiSuiteBenchmark(): Promise<TreePrimeMultiSuiteBenchmarkReport> {
  const t0 = Date.now();
  const specs: TreeSuiteSpec[] = [
    buildCountriesS1S3Suite(),
    buildKinshipTreeSuite(),
    buildWikidataDepthTreeSuite(),
  ];

  const suites = specs.map((s) => evaluateSingleSuite(s));
  const n = suites.length;

  const avg = (arr: number[]): number =>
    arr.length > 0 ? round4(arr.reduce((a, b) => a + b, 0) / arr.length) : 0;
  const sum = (arr: number[]): number => arr.reduce((a, b) => a + b, 0);

  const macroGoverned = {
    mrr: avg(suites.map((s) => s.governed.ranking.mrr)),
    hitsAt1: avg(suites.map((s) => s.governed.ranking.hitsAt1)),
    hitsAt3: avg(suites.map((s) => s.governed.ranking.hitsAt3)),
    precision: avg(suites.map((s) => s.governed.ranking.precision)),
    recall: avg(suites.map((s) => s.governed.ranking.recall)),
    f1: avg(suites.map((s) => s.governed.ranking.f1)),
    totalFalsePositives: sum(suites.map((s) => s.governed.ranking.falsePositives)),
    totalContradictions: sum(suites.map((s) => s.governed.ranking.closureContradictions)),
    totalInducedRules: sum(suites.map((s) => s.governed.inducedRuleCount)),
    totalInventedLatents: sum(suites.map((s) => s.governed.inventedLatentCount)),
    totalCounterexamplesBlocked: sum(suites.map((s) => s.governed.rejectedCounterexamples)),
    avgReflectionBalance: avg(suites.map((s) => s.governed.reflectionBalance)),
  };

  const macroBaseline = {
    mrr: avg(suites.map((s) => s.baseline.ranking.mrr)),
    hitsAt1: avg(suites.map((s) => s.baseline.ranking.hitsAt1)),
    hitsAt3: avg(suites.map((s) => s.baseline.ranking.hitsAt3)),
    precision: avg(suites.map((s) => s.baseline.ranking.precision)),
    recall: avg(suites.map((s) => s.baseline.ranking.recall)),
    f1: avg(suites.map((s) => s.baseline.ranking.f1)),
    totalFalsePositives: sum(suites.map((s) => s.baseline.ranking.falsePositives)),
    totalContradictions: sum(suites.map((s) => s.baseline.ranking.closureContradictions)),
    totalInducedRules: sum(suites.map((s) => s.baseline.inducedRuleCount)),
  };

  const totalMotifCounts: TreeMotifCounts = {
    ascentChain: sum(suites.map((s) => s.governed.motifCounts.ascentChain)),
    inverseMirror: sum(suites.map((s) => s.governed.motifCounts.inverseMirror)),
    symmetry: sum(suites.map((s) => s.governed.motifCounts.symmetry)),
    lcaFork: sum(suites.map((s) => s.governed.motifCounts.lcaFork)),
    descentChain: sum(suites.map((s) => s.governed.motifCounts.descentChain)),
    treeTrunkAscent: sum(suites.map((s) => s.governed.motifCounts.treeTrunkAscent)),
    latent3Hop: sum(suites.map((s) => s.governed.motifCounts.latent3Hop)),
  };

  const arabicAlgebraSummary =
    `\u2067ش-ج-ر\u2069(${wrapLtrIsolate(`suites=${n}, MRR=${macroGoverned.mrr}, H@1=${macroGoverned.hitsAt1}, F1=${macroGoverned.f1}`)}) ▷ ` +
    `\u2067ب-د-ا-ئ-ي\u2069(${wrapLtrIsolate(`MRR=${macroBaseline.mrr}, H@1=${macroBaseline.hitsAt1}, F1=${macroBaseline.f1}`)})`;

  const steps: ProofDerivationStep[] = suites.map((s) => ({
    stepId: `tree-suite-${s.suiteId}`,
    rule: 'TREE_PRIME_FILTERED_MRR',
    inputs: [`train=${s.trainTripleCount}`, `queries=${s.testQueryCount}`, `entities=${s.entityCount}`],
    output: `Gov[MRR=${s.governed.ranking.mrr},H@1=${s.governed.ranking.hitsAt1},F1=${s.governed.ranking.f1},C=${s.governed.ranking.closureContradictions}] vs Base[MRR=${s.baseline.ranking.mrr},H@1=${s.baseline.ranking.hitsAt1},F1=${s.baseline.ranking.f1},C=${s.baseline.ranking.closureContradictions}]`,
  }));

  const formalCertificate = await mintProofCertificate({
    kind: 'CRITICAL_BALANCE_PROOF',
    derivationSteps: steps,
    groundedReferences: [
      `MIZAN:TREE_BENCHMARK:SUITES=${n}`,
      `MIZAN:TREE_MRR:${macroGoverned.mrr}:BASE:${macroBaseline.mrr}`,
      `MIZAN:TREE_HITS1:${macroGoverned.hitsAt1}:BASE:${macroBaseline.hitsAt1}`,
      `MIZAN:TREE_F1:${macroGoverned.f1}:BASE:${macroBaseline.f1}`,
      `MIZAN:TREE_CONTRADICTIONS:${macroGoverned.totalContradictions}`,
    ],
  });

  return {
    benchmarkId: 'MIZAN-TREE-PRIME-MRR-V1',
    generatedAtIso: new Date().toISOString(),
    executionMs: Math.max(1, Date.now() - t0),
    suites,
    macroGoverned,
    macroBaseline,
    totalMotifCounts,
    arabicAlgebraSummary,
    formalCertificate,
  };
}
