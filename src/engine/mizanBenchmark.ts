/**
 * ============================================================================
 * AL-MĪZĀN HEAD-TO-HEAD BENCHMARK (اختبار الميزان المقارن: محكوم مقابل غير محكوم)
 * ============================================================================
 *
 * Pure deterministic live experiment comparing:
 *   - Pipeline A (Ungoverned Baseline): Naive 2-hop co-occurrence expansion with
 *     no BigInt divisibility compression, no Fault-Tolerant BigInt GCD consensus,
 *     no 3-hop latent predicate invention, no counterexample falsification gate,
 *     and no critical-line σ* = 1/2 control.
 *   - Pipeline B (Al-Mīzān Governed): Unified Arabic-root Prime–Shadow algebra,
 *     exact BigInt divisibility pruning, Fault-Tolerant Pairwise-GCD Prime
 *     Consensus (tolerating 20%+ missing training links), 3-Hop Latent Prime
 *     Predicate Invention (π_k with shared prefix reuse), strict counterexample
 *     falsification, and Riemann reflection balance B_χ control.
 *
 * Stress tracks (inspired by Countries-S2/S3 & Incomplete Multi-Gen Kinship):
 *   1. Incomplete 2-hop Arabic Kinship & Containment (20% missing training links)
 *   2. 3-hop Arabic Multi-Generation Lineage (و-ل-د ∘ و-ل-د ∘ و-ل-د ⇒ س-ل-ف)
 *   3. 3-hop Countries-S3 Geopolitics with Shared Latent Prefix Reuse:
 *        city_in ∘ state_in ⇒ π_k  (reused for BOTH city_in_continent & city_language!)
 *   4. Adversarial distractor noise edges, negative counterexample traps, and
 *      duplicate/subsumed rule bloat.
 */

import type { IRFactNode, IRRuleNode } from './canonicalIR';
import {
  CriticalBalanceRegime,
  evaluateCriticalBalance,
  inducePrimeLawsByGcd,
  stabilizeTowardsCriticalLine,
} from './criticalBalance';
import type { VerifiedFact } from './factStore';
import type { HornRule } from './generalReasoner';
import { DEFAULT_LEXICON } from './lexicon';
import {
  mintProofCertificate,
  ProofCertificate,
  ProofDerivationStep,
} from './proofCertificate';
import {
  computeRelational2HopClosure,
  RelationalTriple,
} from './relationalGcdInduction';
import { createEmptySituationState, SituationWorldState } from './situationEngine';
import { wrapLtrIsolate } from './stitchCompression';

// ============================================================================
// 1. TYPES
// ============================================================================

export interface BenchmarkPipelineMetrics {
  readonly label: 'UNGOVERNED_BASELINE' | 'AL_MIZAN_GOVERNED';
  readonly totalRules: number;
  readonly prunedRedundantRules: number;
  readonly inducedMultiHopLaws: number;
  readonly inventedLatentPredicates: number;
  readonly faultTolerantRecoveries: number;
  readonly rejectedCounterexampleLaws: number;
  readonly truePositives: number;
  readonly falsePositives: number;
  readonly falseNegatives: number;
  readonly precision: number;
  readonly recall: number;
  readonly f1Score: number;
  readonly closureContradictions: number;
  readonly sigma: number;
  readonly sigmaDefect: number;
  readonly riemannReflectionBalance: number;
  readonly balanceScore: number;
  readonly regime: CriticalBalanceRegime;
}

export interface BenchmarkDeltaSummary {
  readonly f1Gain: number;
  readonly precisionGain: number;
  readonly recallGain: number;
  readonly falsePositivesEliminated: number;
  readonly contradictionsEliminated: number;
  readonly ruleCompressionRatio: number;
  readonly sigmaDefectReduction: number;
  readonly riemannBalanceGain: number;
  readonly mizanScoreGain: number;
  readonly governedWinsAllAxes: boolean;
}

export interface MizanBenchmarkReport {
  readonly executedAtMs: number;
  readonly durationMs: number;
  readonly datasetSummary: {
    readonly trainingArabicTriples: number;
    readonly trainingIRTriples: number;
    readonly missingTrainingLinks: number;
    readonly injectedNoiseEdges: number;
    readonly injectedCounterexamples: number;
    readonly injectedRedundantRules: number;
    readonly heldOutPositiveQueries: number;
    readonly heldOutNegativeTraps: number;
  };
  readonly ungoverned: BenchmarkPipelineMetrics;
  readonly governed: BenchmarkPipelineMetrics;
  readonly delta: BenchmarkDeltaSummary;
  readonly discoveredPrimeLaws: readonly string[];
  readonly inventedLatentDetails: readonly string[];
  readonly arabicAlgebraExpr: string;
  readonly certificate: ProofCertificate;
}

// ============================================================================
// 2. DETERMINISTIC INCOMPLETE MULTI-HOP + COUNTRIES-S3 BENCHMARK DATASET
// ============================================================================

interface HeldOutQuery {
  readonly track: 'HORN' | 'IR';
  readonly relation: string;
  readonly subject: string;
  readonly object: string;
  readonly expectedPositive: boolean;
}

interface BenchmarkDataset {
  readonly trainFacts: VerifiedFact[];
  readonly evalBaseHornTriples: RelationalTriple[];
  readonly trainIRFacts: IRFactNode[];
  readonly evalBaseIRTriples: RelationalTriple[];
  readonly initialHornRules: HornRule[];
  readonly initialIRRules: IRRuleNode[];
  readonly heldOutQueries: HeldOutQuery[];
  readonly missingLinkCount: number;
  readonly noiseEdgeCount: number;
  readonly counterexampleCount: number;
  readonly redundantRuleCount: number;
}

function round4(x: number): number {
  return Math.round(x * 10000) / 10000;
}

function makeBenchHornFact(
  id: string,
  verbRoot: string,
  subject: string,
  object: string,
  polarity: 'POSITIVE' | 'NEGATIVE' = 'POSITIVE'
): VerifiedFact {
  return {
    id,
    clauseType: 'VERBAL',
    polarity,
    verbRoot,
    verbSurface: verbRoot,
    verbPattern: 'فعل',
    subject,
    subjectRoot: subject,
    subjectPattern: 'اسم',
    subjectGender: 'M',
    subjectDefinite: true,
    subjectCaseType: 'unmarked',
    object,
    objectRoot: object,
    objectPattern: 'اسم',
    objectGender: 'M',
    objectDefinite: true,
    objectCaseType: 'unmarked',
    order: 'VSO',
    sentence: `${verbRoot}(${subject}, ${object})`,
    proofHash: `bench-${id}`,
    committedAt: 1700000000000,
  };
}

function makeBenchBinaryIRFact(
  id: string,
  predKey: string,
  subject: string,
  object: string,
  polarity: 'POSITIVE' | 'NEGATIVE' = 'POSITIVE'
): IRFactNode {
  return {
    kind: 'FACT',
    id,
    provenance: 'BENCHMARK_CORPUS',
    anaphora: [],
    rawText: `${polarity === 'NEGATIVE' ? '¬' : ''}${predKey}(${subject}, ${object})`,
    language: 'en',
    atoms: [
      {
        kind: 'PRED',
        predKey,
        predDisplay: predKey,
        arabicRoot: null,
        grounded: true,
        polarity,
        args: [
          { kind: 'CONST', key: subject, display: subject },
          { kind: 'CONST', key: object, display: object },
        ],
      },
    ],
  };
}

function makeBenchIRSubsumedRule(
  id: string,
  premiseTypes: string[],
  conseqPred: string
): IRRuleNode {
  return {
    kind: 'RULE',
    id,
    modality: 'STRICT',
    forallVars: ['x'],
    premises: premiseTypes.map((t) => ({
      kind: 'IS_A' as const,
      polarity: 'POSITIVE' as const,
      subject: { kind: 'VAR' as const, name: 'x' },
      typeKey: t,
      typeDisplay: t,
    })),
    conclusion: {
      kind: 'PRED',
      polarity: 'POSITIVE',
      predKey: conseqPred,
      predDisplay: conseqPred,
      arabicRoot: null,
      grounded: true,
      args: [{ kind: 'VAR', name: 'x' }],
    },
    rawText: `∀x. (${premiseTypes.join(' ∧ ')}) ⇒ ${conseqPred}(x)`,
    language: 'en',
  };
}

function buildBenchmarkDataset(): BenchmarkDataset {
  const trainFacts: VerifiedFact[] = [];
  const evalExtraHornTriples: RelationalTriple[] = [];
  const trainIRFacts: IRFactNode[] = [];
  const evalExtraIRTriples: RelationalTriple[] = [];
  const heldOutQueries: HeldOutQuery[] = [];

  let fSeq = 1;
  let missingLinkCount = 0;
  let noiseEdgeCount = 0;
  let counterexampleCount = 0;

  const pushHorn = (
    root: string,
    sub: string,
    obj: string,
    polarity: 'POSITIVE' | 'NEGATIVE' = 'POSITIVE'
  ) => {
    trainFacts.push(makeBenchHornFact(`BH-${fSeq++}`, root, sub, obj, polarity));
  };

  const pushIR = (
    pred: string,
    sub: string,
    obj: string,
    polarity: 'POSITIVE' | 'NEGATIVE' = 'POSITIVE'
  ) => {
    trainIRFacts.push(makeBenchBinaryIRFact(`BIR-${fSeq++}`, pred, sub, obj, polarity));
  };

  // --- LAW 1 (Incomplete 2-Hop Arabic Kinship with 20% missing bridge): و-ل-د ∘ و-ل-د ⇒ ج-د-د ---
  const kinshipTrain: Array<[string, string, string]> = [
    ['ابراهيم', 'اسحاق', 'يعقوب'],
    ['يعقوب', 'يوسف', 'افرايم'],
    ['هاشم', 'عبدالمطلب', 'عبدالله'],
    ['سالم', 'خالد', 'طارق'],
  ];
  for (let i = 0; i < kinshipTrain.length; i++) {
    const [a, b, c] = kinshipTrain[i];
    pushHorn('و-ل-د', a, b);
    pushHorn('و-ل-د', b, c);
    pushHorn('ج-د-د', a, c);
    // Uneven sporadic distractor noise paths (only 2/5 of pairs -> below 0.60 consensus!)
    if (i < 2) {
      pushHorn('ز-و-ر', a, b);
      pushHorn('س-ك-ن', b, c);
      noiseEdgeCount += 2;
    }
  }
  // Inject 1 incomplete training pair (missing intermediate و-ل-د bridge -> strict global GCD = 1!)
  pushHorn('ج-د-د', 'يونس', 'كريم');
  missingLinkCount++;

  // Held-out unseen kinship lineages
  const kinshipTest: Array<[string, string, string]> = [
    ['نوح', 'سام', 'ارفكشاد'],
    ['عمر', 'زيد', 'انس'],
  ];
  for (const [a, b, c] of kinshipTest) {
    evalExtraHornTriples.push(
      { relation: 'و-ل-د', relationDisplay: 'و-ل-د', arabicRoot: 'و-ل-د', subject: a, object: b, polarity: 'POSITIVE' },
      { relation: 'و-ل-د', relationDisplay: 'و-ل-د', arabicRoot: 'و-ل-د', subject: b, object: c, polarity: 'POSITIVE' }
    );
    heldOutQueries.push({
      track: 'HORN',
      relation: 'ج-د-د',
      subject: a,
      object: c,
      expectedPositive: true,
    });
  }

  // --- LAW 2 (Arabic Transitive Containment): ت-ب-ع ∘ ت-ب-ع ⇒ ت-ب-ع ---
  const containmentTrain: Array<[string, string, string]> = [
    ['الحي', 'المدينة', 'الاقليم'],
    ['القسم', 'الكلية', 'الجامعة'],
    ['الفصل', 'الكتاب', 'المكتبة'],
    ['الورقة', 'الغصن', 'الشجرة'],
  ];
  for (let i = 0; i < containmentTrain.length; i++) {
    const [a, b, c] = containmentTrain[i];
    pushHorn('ت-ب-ع', a, b);
    pushHorn('ت-ب-ع', b, c);
    pushHorn('ت-ب-ع', a, c);
    if (i < 2) {
      pushHorn('ق-ر-ب', a, b);
      pushHorn('ق-ر-ب', b, c);
      noiseEdgeCount += 2;
    }
  }
  const containmentTest: Array<[string, string, string]> = [
    ['الغرفة', 'البيت', 'القرية'],
    ['النواة', 'الخلية', 'النسيج'],
  ];
  for (const [a, b, c] of containmentTest) {
    evalExtraHornTriples.push(
      { relation: 'ت-ب-ع', relationDisplay: 'ت-ب-ع', arabicRoot: 'ت-ب-ع', subject: a, object: b, polarity: 'POSITIVE' },
      { relation: 'ت-ب-ع', relationDisplay: 'ت-ب-ع', arabicRoot: 'ت-ب-ع', subject: b, object: c, polarity: 'POSITIVE' }
    );
    heldOutQueries.push({
      track: 'HORN',
      relation: 'ت-ب-ع',
      subject: a,
      object: c,
      expectedPositive: true,
    });
  }

  // --- LAW 3 (3-Hop Arabic Multi-Generation Lineage with Missing Link -> Latent Prime Invention!):
  //     ن-س-ب ∘ ن-س-ب ∘ ن-س-ب ⇒ س-ل-ف  (uses distinct 3-hop chain so it invents أ-ص-ل_1 ≡ ن-س-ب ∘ ن-س-ب)
  const lineage3Train: Array<[string, string, string, string]> = [
    ['جد1', 'اب1', 'ابن1', 'حفيد1'],
    ['جد2', 'اب2', 'ابن2', 'حفيد2'],
    ['جد3', 'اب3', 'ابن3', 'حفيد3'],
  ];
  for (const [a, b, c, d] of lineage3Train) {
    pushHorn('ن-س-ب', a, b);
    pushHorn('ن-س-ب', b, c);
    pushHorn('ن-س-ب', c, d);
    pushHorn('س-ل-ف', a, d);
  }
  // 25% missing intermediate link on 4th lineage!
  pushHorn('س-ل-ف', 'جد_ناقص', 'حفيد_ناقص');
  missingLinkCount++;

  const lineage3Test: Array<[string, string, string, string]> = [
    ['جد4', 'اب4', 'ابن4', 'حفيد4'],
    ['جد5', 'اب5', 'ابن5', 'حفيد5'],
  ];
  for (const [a, b, c, d] of lineage3Test) {
    evalExtraHornTriples.push(
      { relation: 'ن-س-ب', relationDisplay: 'ن-س-ب', arabicRoot: 'ن-س-ب', subject: a, object: b, polarity: 'POSITIVE' },
      { relation: 'ن-س-ب', relationDisplay: 'ن-س-ب', arabicRoot: 'ن-س-ب', subject: b, object: c, polarity: 'POSITIVE' },
      { relation: 'ن-س-ب', relationDisplay: 'ن-س-ب', arabicRoot: 'ن-س-ب', subject: c, object: d, polarity: 'POSITIVE' }
    );
    heldOutQueries.push({
      track: 'HORN',
      relation: 'س-ل-ف',
      subject: a,
      object: d,
      expectedPositive: true,
    });
  }

  // --- ADVERSARIAL COUNTEREXAMPLE TRAP (Arabic):
  //     ع-ر-ف ∘ س-ك-ن appears alongside 3 positive ح-ل-ف pairs + 2 NEGATIVE ¬ح-ل-ف counterexamples!
  const trapPos: Array<[string, string, string]> = [
    ['تاجر1', 'سوق1', 'قبيلة1'],
    ['تاجر2', 'سوق2', 'قبيلة2'],
    ['تاجر3', 'سوق3', 'قبيلة3'],
  ];
  for (const [a, b, c] of trapPos) {
    pushHorn('ع-ر-ف', a, b);
    pushHorn('س-ك-ن', b, c);
    pushHorn('ح-ل-ف', a, c, 'POSITIVE');
  }
  const trapNeg: Array<[string, string, string]> = [
    ['خصم1', 'سوق4', 'قبيلة4'],
    ['خصم2', 'سوق5', 'قبيلة5'],
  ];
  for (const [a, b, c] of trapNeg) {
    pushHorn('ع-ر-ف', a, b);
    pushHorn('س-ك-ن', b, c);
    pushHorn('ح-ل-ف', a, c, 'NEGATIVE');
    counterexampleCount++;
  }
  // Held-out negative traps
  const trapTestNeg: Array<[string, string, string]> = [
    ['غريب1', 'سوق6', 'قبيلة6'],
    ['غريب2', 'سوق7', 'قبيلة7'],
    ['غريب3', 'سوق8', 'قبيلة8'],
  ];
  for (const [a, b, c] of trapTestNeg) {
    evalExtraHornTriples.push(
      { relation: 'ع-ر-ف', relationDisplay: 'ع-ر-ف', arabicRoot: 'ع-ر-ف', subject: a, object: b, polarity: 'POSITIVE' },
      { relation: 'س-ك-ن', relationDisplay: 'س-ك-ن', arabicRoot: 'س-ك-ن', subject: b, object: c, polarity: 'POSITIVE' }
    );
    heldOutQueries.push({
      track: 'HORN',
      relation: 'ح-ل-ف',
      subject: a,
      object: c,
      expectedPositive: false,
    });
  }
  // Noise trap for sporadic ز-و-ر ∘ س-ك-ن
  const noiseTrapPairs: Array<[string, string, string]> = [
    ['مسافر1', 'فندق1', 'مدينة1'],
    ['مسافر2', 'فندق2', 'مدينة2'],
  ];
  for (const [a, b, c] of noiseTrapPairs) {
    evalExtraHornTriples.push(
      { relation: 'ز-و-ر', relationDisplay: 'ز-و-ر', arabicRoot: 'ز-و-ر', subject: a, object: b, polarity: 'POSITIVE' },
      { relation: 'س-ك-ن', relationDisplay: 'س-ك-ن', arabicRoot: 'س-ك-ن', subject: b, object: c, polarity: 'POSITIVE' }
    );
    heldOutQueries.push({
      track: 'HORN',
      relation: 'ج-د-د',
      subject: a,
      object: c,
      expectedPositive: false,
    });
  }

  // --- LAW 4 & LAW 5 (Countries-S3 Style 3-Hop Geopolitical Hierarchy with SHARED Latent Prime π_k + Missing Links!):
  //     Law 4: city_in(x, y) ∧ state_in(y, w) ∧ country_in(w, z) ⇒ city_in_continent(x, z)
  //     Law 5: city_in(x, y) ∧ state_in(y, w) ∧ speaks_lang(w, z) ⇒ city_language(x, z)
  //     Both share ONE invented latent prime: latent_pi_k ≡ city_in ∘ state_in!
  const geoTrain: Array<[string, string, string, string, string]> = [
    ['alexandria', 'delta_region', 'egypt', 'africa', 'arabic'],
    ['muscat', 'batinah_region', 'oman', 'asia', 'arabic'],
    ['lyon', 'auvergne_region', 'france', 'europe', 'french'],
    ['osaka', 'kansai_region', 'japan', 'asia', 'japanese'],
  ];
  for (let i = 0; i < geoTrain.length; i++) {
    const [city, region, country, continent, lang] = geoTrain[i];
    pushIR('city_in', city, region);
    pushIR('state_in', region, country);
    pushIR('country_in', country, continent);
    pushIR('speaks_lang', country, lang);
    pushIR('city_in_continent', city, continent);
    pushIR('city_language', city, lang);
    // Inject sporadic 2-hop noise on only 2/5 pairs
    if (i < 2) {
      pushIR('trades_with', city, region);
      pushIR('borders', region, continent);
      noiseEdgeCount += 2;
    }
  }
  // Inject missing intermediate bridge on 5th city (20% missing training links!)
  pushIR('city_in_continent', 'tunis_city', 'africa');
  missingLinkCount++;

  // Held-out unseen Countries-S3 3-hop test cities
  const geoTest: Array<[string, string, string, string, string]> = [
    ['seville', 'andalusia', 'spain', 'europe', 'spanish'],
    ['jeddah', 'makkah_region', 'saudi_arabia', 'asia', 'arabic'],
  ];
  for (const [city, region, country, continent, lang] of geoTest) {
    evalExtraIRTriples.push(
      { relation: 'city_in', relationDisplay: 'city_in', arabicRoot: null, subject: city, object: region, polarity: 'POSITIVE' },
      { relation: 'state_in', relationDisplay: 'state_in', arabicRoot: null, subject: region, object: country, polarity: 'POSITIVE' },
      { relation: 'country_in', relationDisplay: 'country_in', arabicRoot: null, subject: country, object: continent, polarity: 'POSITIVE' },
      { relation: 'speaks_lang', relationDisplay: 'speaks_lang', arabicRoot: null, subject: country, object: lang, polarity: 'POSITIVE' }
    );
    heldOutQueries.push(
      {
        track: 'IR',
        relation: 'city_in_continent',
        subject: city,
        object: continent,
        expectedPositive: true,
      },
      {
        track: 'IR',
        relation: 'city_language',
        subject: city,
        object: lang,
        expectedPositive: true,
      }
    );
  }
  // Spurious IR 2-hop noise trap
  evalExtraIRTriples.push(
    { relation: 'trades_with', relationDisplay: 'trades_with', arabicRoot: null, subject: 'port_x', object: 'hub_y', polarity: 'POSITIVE' },
    { relation: 'borders', relationDisplay: 'borders', arabicRoot: null, subject: 'hub_y', object: 'europe', polarity: 'POSITIVE' }
  );
  heldOutQueries.push({
    track: 'IR',
    relation: 'city_in_continent',
    subject: 'port_x',
    object: 'europe',
    expectedPositive: false,
  });

  // --- INJECTED REDUNDANT & SUBSUMED RULE BLOAT (pushes ungoverned into EXPLOSION) ---
  const initialHornRules: HornRule[] = [
    {
      id: 'R-BASE-1',
      name: 'Base Implication',
      kind: 'implication',
      enabled: true,
      premiseRoot: 'ك-ت-ب',
      consequentRoot: 'د-ر-س',
      description: 'Canonical writing entails studying',
      formalNotation: 'ك-ت-ب(X,Y) ⇒ د-ر-س(X,Y)',
    },
    ...['R-DUP-1', 'R-DUP-2', 'R-DUP-3', 'R-DUP-4', 'R-DUP-5'].map((id) => ({
      id,
      name: `Duplicate ${id}`,
      kind: 'implication' as const,
      enabled: true,
      premiseRoot: 'ك-ت-ب',
      consequentRoot: 'د-ر-س',
      description: 'Redundant duplicate rule',
      formalNotation: 'ك-ت-ب(X,Y) ⇒ د-ر-س(X,Y)',
    })),
  ];

  const initialIRRules: IRRuleNode[] = [
    makeBenchIRSubsumedRule('IRR-LEAN', ['metal'], 'conducts'),
    makeBenchIRSubsumedRule('IRR-SUB-1', ['metal', 'solid'], 'conducts'),
    makeBenchIRSubsumedRule('IRR-SUB-2', ['metal', 'heavy'], 'conducts'),
    makeBenchIRSubsumedRule('IRR-SUB-3', ['metal', 'shiny', 'solid'], 'conducts'),
    makeBenchIRSubsumedRule('IRR-SUB-4', ['metal', 'ductile'], 'conducts'),
  ];
  const redundantRuleCount = 5 + 4;

  const evalBaseHornTriples: RelationalTriple[] = [
    ...trainFacts.map((f) => ({
      relation: f.verbRoot,
      relationDisplay: f.verbRoot,
      arabicRoot: f.verbRoot,
      subject: f.subject,
      object: f.object,
      polarity: ((f.polarity ?? 'POSITIVE') === 'NEGATIVE' ? 'NEGATIVE' : 'POSITIVE') as
        | 'POSITIVE'
        | 'NEGATIVE',
    })),
    ...evalExtraHornTriples,
  ];

  const evalBaseIRTriples: RelationalTriple[] = [
    ...trainIRFacts.flatMap((fact) =>
      fact.atoms
        .filter(
          (a) =>
            a.kind === 'PRED' &&
            a.args.length === 2 &&
            a.args[0].kind === 'CONST' &&
            a.args[1].kind === 'CONST'
        )
        .map((a) => {
          const p = a as Extract<typeof a, { kind: 'PRED' }>;
          return {
            relation: p.predKey,
            relationDisplay: p.predDisplay,
            arabicRoot: p.arabicRoot,
            subject: (p.args[0] as { kind: 'CONST'; key: string }).key,
            object: (p.args[1] as { kind: 'CONST'; key: string }).key,
            polarity: p.polarity,
          };
        })
    ),
    ...evalExtraIRTriples,
  ];

  return {
    trainFacts,
    evalBaseHornTriples,
    trainIRFacts,
    evalBaseIRTriples,
    initialHornRules,
    initialIRRules,
    heldOutQueries,
    missingLinkCount,
    noiseEdgeCount,
    counterexampleCount,
    redundantRuleCount,
  };
}

// ============================================================================
// 3. NAIVE UNGOVERNED BASELINE MINER (2-HOP CO-OCCURRENCE, NO GCD/LATENT/GATE)
// ============================================================================

function mineNaiveCooccurrenceChains(
  triples: readonly RelationalTriple[],
  minCooccurrence = 2
): Array<{ id: string; r1: string; r2: string; consequent: string }> {
  const outEdges = new Map<string, Array<{ rel: string; to: string }>>();
  const pairsByRel = new Map<string, Array<[string, string]>>();

  for (const t of triples) {
    if (t.polarity === 'NEGATIVE') continue;
    const list = outEdges.get(t.subject) ?? [];
    list.push({ rel: t.relation, to: t.object });
    outEdges.set(t.subject, list);

    const pList = pairsByRel.get(t.relation) ?? [];
    pList.push([t.subject, t.object]);
    pairsByRel.set(t.relation, pList);
  }

  const rules: Array<{ id: string; r1: string; r2: string; consequent: string }> = [];
  let seq = 1;

  for (const [conseq, pairs] of pairsByRel.entries()) {
    if (pairs.length < minCooccurrence) continue;
    const pathCounts = new Map<string, number>();

    for (const [x, z] of pairs) {
      const seenForPair = new Set<string>();
      for (const e1 of outEdges.get(x) ?? []) {
        if (e1.to === x || e1.to === z) continue;
        for (const e2 of outEdges.get(e1.to) ?? []) {
          if (e2.to === z) {
            const pk = `${e1.rel}\u001f${e2.rel}`;
            if (!seenForPair.has(pk)) {
              seenForPair.add(pk);
              pathCounts.set(pk, (pathCounts.get(pk) ?? 0) + 1);
            }
          }
        }
      }
    }

    for (const [pk, count] of pathCounts.entries()) {
      if (count >= minCooccurrence) {
        const [r1, r2] = pk.split('\u001f');
        rules.push({
          id: `NAIVE-CHAIN-${seq++}`,
          r1,
          r2,
          consequent: conseq,
        });
      }
    }
  }

  return rules;
}

// ============================================================================
// 4. HEAD-TO-HEAD SCORING ENGINE
// ============================================================================

function scoreHeldOutPredictions(
  queries: readonly HeldOutQuery[],
  hornPositiveKeys: ReadonlySet<string>,
  irPositiveKeys: ReadonlySet<string>
): {
  tp: number;
  fp: number;
  fn: number;
  precision: number;
  recall: number;
  f1: number;
} {
  let tp = 0;
  let fp = 0;
  let fn = 0;

  for (const q of queries) {
    const key = `${q.relation}\u001f${q.subject}\u001f${q.object}`;
    const predicted = q.track === 'HORN' ? hornPositiveKeys.has(key) : irPositiveKeys.has(key);
    if (q.expectedPositive) {
      if (predicted) tp++;
      else fn++;
    } else {
      if (predicted) fp++;
    }
  }

  const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;

  return {
    tp,
    fp,
    fn,
    precision: round4(precision),
    recall: round4(recall),
    f1: round4(f1),
  };
}

// ============================================================================
// 5. PUBLIC API: LIVE HEAD-TO-HEAD BENCHMARK RUNNER
// ============================================================================

export async function runMizanVsUngovernedBenchmark(): Promise<MizanBenchmarkReport> {
  const startMs = Date.now();
  const ds = buildBenchmarkDataset();

  const baseSit: SituationWorldState = {
    ...createEmptySituationState(),
    irFacts: ds.trainIRFacts,
    irRules: ds.initialIRRules,
  };

  const makeBenchClosure = (derivedCount: number, contradictionCount: number, tag: string) => ({
    baseFacts: [...ds.trainFacts],
    derivedFacts: Array.from({ length: derivedCount }, (_, i) => ({
      id: `${tag}-DER-${i}`,
      kind: 'transitive_chain' as const,
      ruleId: tag,
      ruleName: `${tag} Multi-Hop Derivation`,
      verbRoot: 'س-ل-س',
      verbSurface: 'سَلْسَلَ',
      subject: '',
      subjectRoot: '',
      subjectPattern: '',
      subjectGender: 'M' as const,
      subjectDefinite: false,
      subjectCaseType: 'unmarked' as const,
      object: '',
      objectRoot: '',
      objectPattern: '',
      objectGender: 'M' as const,
      objectDefinite: false,
      objectCaseType: 'unmarked' as const,
      sentence: '',
      selfVerified: true,
      depth: 1,
      parentFactIds: [],
      parentFactHashes: [],
      derivationHash: '',
      explanation: `${tag} multi-hop closure deduction`,
    })),
    transitiveChains: [],
    consistencyFindings: Array.from({ length: contradictionCount }, (_, i) => ({
      kind: 'negation_contradiction' as const,
      verbRoot: 'ح-ل-ف',
      entities: [`e_${i}`],
      factIds: [`${tag}-CON-${i}`],
      detail: 'Derived positive triple contradicts verified negative ground fact.',
    })),
    iterations: 1,
    executionMs: 0,
  });

  // =========================================================================
  // PIPELINE A: UNGOVERNED BASELINE
  // =========================================================================
  const naiveHornChains = mineNaiveCooccurrenceChains(
    ds.trainFacts.map((f) => ({
      relation: f.verbRoot,
      relationDisplay: f.verbRoot,
      arabicRoot: f.verbRoot,
      subject: f.subject,
      object: f.object,
      polarity: (f.polarity ?? 'POSITIVE') === 'NEGATIVE' ? 'NEGATIVE' : 'POSITIVE',
    })),
    2
  );
  const naiveIRChains = mineNaiveCooccurrenceChains(
    ds.trainIRFacts.flatMap((fact) =>
      fact.atoms
        .filter(
          (a) =>
            a.kind === 'PRED' &&
            a.args.length === 2 &&
            a.args[0].kind === 'CONST' &&
            a.args[1].kind === 'CONST'
        )
        .map((a) => {
          const p = a as Extract<typeof a, { kind: 'PRED' }>;
          return {
            relation: p.predKey,
            relationDisplay: p.predDisplay,
            arabicRoot: p.arabicRoot,
            subject: (p.args[0] as { kind: 'CONST'; key: string }).key,
            object: (p.args[1] as { kind: 'CONST'; key: string }).key,
            polarity: p.polarity,
          };
        })
    ),
    2
  );

  const ungovernedHornRules: HornRule[] = [
    ...ds.initialHornRules,
    ...naiveHornChains.map((c) => ({
      id: c.id,
      name: `Naive (${c.r1}∘${c.r2}⇒${c.consequent})`,
      kind: 'transitive_chain' as const,
      enabled: true,
      premiseRoot: c.r1,
      secondPremiseRoot: c.r2,
      consequentRoot: c.consequent,
      description: 'Ungoverned co-occurrence rule',
      formalNotation: `${c.r1} ∧ ${c.r2} ⇒ ${c.consequent}`,
    })),
  ];

  const ungovernedHornClosure = computeRelational2HopClosure({
    baseTriples: ds.evalBaseHornTriples,
    chainRules: naiveHornChains,
  });
  const ungovernedIRClosure = computeRelational2HopClosure({
    baseTriples: ds.evalBaseIRTriples,
    chainRules: naiveIRChains,
  });
  const ungovernedScore = scoreHeldOutPredictions(
    ds.heldOutQueries,
    ungovernedHornClosure.allPositiveKeys,
    ungovernedIRClosure.allPositiveKeys
  );
  const ungovernedContradictions =
    ungovernedHornClosure.contradictionCount + ungovernedIRClosure.contradictionCount;
  const ungovernedTotalDerived =
    ungovernedHornClosure.derived.length + ungovernedIRClosure.derived.length;

  const ungovernedBalance = evaluateCriticalBalance({
    corpus: DEFAULT_LEXICON,
    facts: ds.trainFacts,
    rules: ungovernedHornRules,
    situationState: {
      ...baseSit,
      irRules: [
        ...ds.initialIRRules,
        ...naiveIRChains.map((c) => ({
          kind: 'RULE' as const,
          id: c.id,
          modality: 'STRICT' as const,
          forallVars: ['x', 'y', 'z'],
          premises: [
            {
              kind: 'PRED' as const,
              predKey: c.r1,
              predDisplay: c.r1,
              arabicRoot: null,
              grounded: true,
              polarity: 'POSITIVE' as const,
              args: [
                { kind: 'VAR' as const, name: 'x' },
                { kind: 'VAR' as const, name: 'y' },
              ],
            },
            {
              kind: 'PRED' as const,
              predKey: c.r2,
              predDisplay: c.r2,
              arabicRoot: null,
              grounded: true,
              polarity: 'POSITIVE' as const,
              args: [
                { kind: 'VAR' as const, name: 'y' },
                { kind: 'VAR' as const, name: 'z' },
              ],
            },
          ],
          conclusion: {
            kind: 'PRED' as const,
            predKey: c.consequent,
            predDisplay: c.consequent,
            arabicRoot: null,
            grounded: true,
            polarity: 'POSITIVE' as const,
            args: [
              { kind: 'VAR' as const, name: 'x' },
              { kind: 'VAR' as const, name: 'z' },
            ],
          },
          rawText: `${c.r1}(x,y) ∧ ${c.r2}(y,z) ⇒ ${c.consequent}(x,z)`,
          language: 'en' as const,
        })),
      ],
    },
    closure: makeBenchClosure(ungovernedTotalDerived, ungovernedContradictions, 'UNGOV'),
  });

  const ungovernedMetrics: BenchmarkPipelineMetrics = {
    label: 'UNGOVERNED_BASELINE',
    totalRules: ungovernedHornRules.length + ds.initialIRRules.length + naiveIRChains.length,
    prunedRedundantRules: 0,
    inducedMultiHopLaws: naiveHornChains.length + naiveIRChains.length,
    inventedLatentPredicates: 0,
    faultTolerantRecoveries: 0,
    rejectedCounterexampleLaws: 0,
    truePositives: ungovernedScore.tp,
    falsePositives: ungovernedScore.fp,
    falseNegatives: ungovernedScore.fn,
    precision: ungovernedScore.precision,
    recall: ungovernedScore.recall,
    f1Score: ungovernedScore.f1,
    closureContradictions: ungovernedContradictions,
    sigma: ungovernedBalance.sigma,
    sigmaDefect: ungovernedBalance.defect,
    riemannReflectionBalance: ungovernedBalance.riemannReflection.reflectionBalance,
    balanceScore: ungovernedBalance.balanceScore,
    regime: ungovernedBalance.regime,
  };

  // =========================================================================
  // PIPELINE B: AL-MĪZĀN GOVERNED ENGINE
  //   1. Exact BigInt Divisibility Subsumption & Duplicate Compression
  //   2. Fault-Tolerant Pairwise-GCD + 3-Hop Shared Latent Predicate Invention
  //   3. Fixed-Point Multi-Hop Closure (automatically chaining π_k!)
  // =========================================================================
  const stabilized = await stabilizeTowardsCriticalLine({
    corpus: DEFAULT_LEXICON,
    facts: ds.trainFacts,
    rules: ds.initialHornRules,
    situationState: baseSit,
  });

  const induced = await inducePrimeLawsByGcd({
    corpus: DEFAULT_LEXICON,
    facts: ds.trainFacts,
    rules: [...stabilized.nextRules],
    situationState: stabilized.nextSituationState,
    minSupport: 2,
    maxNewLaws: 12,
  });

  const governedHornChains = induced.inducedHornRules
    .filter((r) => r.kind === 'transitive_chain')
    .map((r) => ({
      id: r.id,
      r1: r.premiseRoot,
      r2: r.secondPremiseRoot ?? r.premiseRoot,
      consequent: r.consequentRoot,
    }));

  const governedIRChains = induced.inducedIRRules
    .filter(
      (r) =>
        r.premises.length === 2 &&
        r.premises[0].kind === 'PRED' &&
        r.premises[1].kind === 'PRED' &&
        r.conclusion.kind === 'PRED'
    )
    .map((r, idx) => ({
      id: r.id ?? `GOV-IR-${idx}`,
      r1: (r.premises[0] as Extract<typeof r.premises[0], { kind: 'PRED' }>).predKey,
      r2: (r.premises[1] as Extract<typeof r.premises[1], { kind: 'PRED' }>).predKey,
      consequent: (r.conclusion as Extract<typeof r.conclusion, { kind: 'PRED' }>).predKey,
    }));

  // 4-iteration fixed-point closure naturally derives π_k in iter 1, then C in iter 2!
  const governedHornClosure = computeRelational2HopClosure({
    baseTriples: ds.evalBaseHornTriples,
    chainRules: governedHornChains,
    maxIterations: 4,
  });
  const governedIRClosure = computeRelational2HopClosure({
    baseTriples: ds.evalBaseIRTriples,
    chainRules: governedIRChains,
    maxIterations: 4,
  });

  const governedScore = scoreHeldOutPredictions(
    ds.heldOutQueries,
    governedHornClosure.allPositiveKeys,
    governedIRClosure.allPositiveKeys
  );
  const governedContradictions =
    governedHornClosure.contradictionCount + governedIRClosure.contradictionCount;
  const governedTotalDerived =
    governedHornClosure.derived.length + governedIRClosure.derived.length;

  const governedBalance = evaluateCriticalBalance({
    corpus: DEFAULT_LEXICON,
    facts: ds.trainFacts,
    rules: [...induced.nextRules],
    situationState: induced.nextSituationState,
    closure: makeBenchClosure(governedTotalDerived, governedContradictions, 'GOV'),
  });

  const prunedTotal =
    stabilized.prunedHornRuleIds.length +
    stabilized.prunedIRRuleIds.length +
    stabilized.prunedFormulaLawIds.length;
  const rejectedCounterexamples = induced.candidates.filter(
    (c) => !c.accepted && (c.rejectionReason?.includes('COUNTEREXAMPLE_HALT') ?? false)
  ).length;
  const acceptedRelationalLaws = induced.candidates.filter(
    (c) =>
      c.accepted &&
      (c.kind === 'RELATIONAL_HORN_CHAIN' || c.kind === 'RELATIONAL_IR_CHAIN')
  );
  const governedTotalRules =
    induced.nextRules.length + (induced.nextSituationState?.irRules?.length ?? 0);

  const governedMetrics: BenchmarkPipelineMetrics = {
    label: 'AL_MIZAN_GOVERNED',
    totalRules: governedTotalRules,
    prunedRedundantRules: prunedTotal,
    inducedMultiHopLaws: acceptedRelationalLaws.length,
    inventedLatentPredicates: induced.inventedLatentPredicates.length,
    faultTolerantRecoveries: induced.faultTolerantRecoveries,
    rejectedCounterexampleLaws: rejectedCounterexamples,
    truePositives: governedScore.tp,
    falsePositives: governedScore.fp,
    falseNegatives: governedScore.fn,
    precision: governedScore.precision,
    recall: governedScore.recall,
    f1Score: governedScore.f1,
    closureContradictions: governedContradictions,
    sigma: governedBalance.sigma,
    sigmaDefect: governedBalance.defect,
    riemannReflectionBalance: governedBalance.riemannReflection.reflectionBalance,
    balanceScore: governedBalance.balanceScore,
    regime: governedBalance.regime,
  };

  // =========================================================================
  // DELTA & TCB PROOF CERTIFICATE
  // =========================================================================
  const f1Gain = round4(governedMetrics.f1Score - ungovernedMetrics.f1Score);
  const precisionGain = round4(governedMetrics.precision - ungovernedMetrics.precision);
  const recallGain = round4(governedMetrics.recall - ungovernedMetrics.recall);
  const falsePositivesEliminated = ungovernedMetrics.falsePositives - governedMetrics.falsePositives;
  const contradictionsEliminated =
    ungovernedMetrics.closureContradictions - governedMetrics.closureContradictions;
  const ruleCompressionRatio = round4(
    ungovernedMetrics.totalRules > 0
      ? governedMetrics.totalRules / ungovernedMetrics.totalRules
      : 1
  );
  const sigmaDefectReduction = round4(ungovernedMetrics.sigmaDefect - governedMetrics.sigmaDefect);
  const riemannBalanceGain = round4(
    governedMetrics.riemannReflectionBalance - ungovernedMetrics.riemannReflectionBalance
  );
  const mizanScoreGain = round4(governedMetrics.balanceScore - ungovernedMetrics.balanceScore);

  const governedWinsAllAxes =
    governedMetrics.f1Score > ungovernedMetrics.f1Score &&
    governedMetrics.falsePositives < ungovernedMetrics.falsePositives &&
    governedMetrics.totalRules < ungovernedMetrics.totalRules &&
    governedMetrics.sigmaDefect < ungovernedMetrics.sigmaDefect &&
    governedMetrics.riemannReflectionBalance > ungovernedMetrics.riemannReflectionBalance &&
    governedMetrics.balanceScore > ungovernedMetrics.balanceScore;

  const discoveredPrimeLaws = acceptedRelationalLaws.map(
    (c) => `${c.formalNotation} [gcd=${c.sharedPrimeGcd}, support=${c.supportCount}]`
  );
  const inventedLatentDetails = induced.inventedLatentPredicates.map(
    (lp) => `${lp.formalDefinition} → reused by [${lp.reusedByConsequents.join(', ')}]`
  );

  const arabicAlgebraExpr =
    `\u2067ق-ي-س\u2069(${wrapLtrIsolate(`F1:${ungovernedMetrics.f1Score}→${governedMetrics.f1Score}, FP:${ungovernedMetrics.falsePositives}→${governedMetrics.falsePositives}`)}) · ` +
    `\u2067ا-خ-ت-ر-ع\u2069(${wrapLtrIsolate(`π=${governedMetrics.inventedLatentPredicates}, ft=${governedMetrics.faultTolerantRecoveries}`)}) · ` +
    `\u2067و-ز-ن\u2069(${wrapLtrIsolate(`Δ:${ungovernedMetrics.sigmaDefect}→${governedMetrics.sigmaDefect}, B_χ:${ungovernedMetrics.riemannReflectionBalance}→${governedMetrics.riemannReflectionBalance}`)})`;

  const steps: ProofDerivationStep[] = [
    {
      stepId: 'bench-ungoverned',
      rule: 'UNGOVERNED_BASELINE_EVAL',
      inputs: [`rules=${ungovernedMetrics.totalRules}`, `queries=${ds.heldOutQueries.length}`],
      output: `F1=${ungovernedMetrics.f1Score}, R=${ungovernedMetrics.recall}, FP=${ungovernedMetrics.falsePositives}, contradictions=${ungovernedMetrics.closureContradictions}, σ=${ungovernedMetrics.sigma}, B_χ=${ungovernedMetrics.riemannReflectionBalance}`,
    },
    {
      stepId: 'bench-governed',
      rule: 'AL_MIZAN_GOVERNED_EVAL',
      inputs: [
        `pruned=${prunedTotal}`,
        `inducedLaws=${governedMetrics.inducedMultiHopLaws}`,
        `latentPrimes=${governedMetrics.inventedLatentPredicates}`,
        `ftRecoveries=${governedMetrics.faultTolerantRecoveries}`,
      ],
      output: `F1=${governedMetrics.f1Score}, R=${governedMetrics.recall}, FP=${governedMetrics.falsePositives}, contradictions=${governedMetrics.closureContradictions}, σ=${governedMetrics.sigma}, B_χ=${governedMetrics.riemannReflectionBalance}`,
    },
    {
      stepId: 'bench-verdict',
      rule: 'HEAD_TO_HEAD_DOMINANCE_CHECK',
      inputs: [`compression=${ruleCompressionRatio}x`, `f1Gain=+${f1Gain}`],
      output: `governedWinsAllAxes=${governedWinsAllAxes}, M_gain=+${mizanScoreGain}, B_χ_gain=+${riemannBalanceGain}`,
    },
  ];

  const certificate = await mintProofCertificate({
    kind: 'CRITICAL_BALANCE_PROOF',
    derivationSteps: steps,
    groundedReferences: [
      `MIZAN:BENCHMARK:F1:${ungovernedMetrics.f1Score}->${governedMetrics.f1Score}`,
      `MIZAN:BENCHMARK:FP:${ungovernedMetrics.falsePositives}->${governedMetrics.falsePositives}`,
      `MIZAN:BENCHMARK:LATENT_PRIMES:${governedMetrics.inventedLatentPredicates}`,
      `MIZAN:BENCHMARK:FT_RECOVERIES:${governedMetrics.faultTolerantRecoveries}`,
    ],
  });

  const endMs = Date.now();

  return {
    executedAtMs: endMs,
    durationMs: Math.max(1, endMs - startMs),
    datasetSummary: {
      trainingArabicTriples: ds.trainFacts.length,
      trainingIRTriples: ds.trainIRFacts.length,
      missingTrainingLinks: ds.missingLinkCount,
      injectedNoiseEdges: ds.noiseEdgeCount,
      injectedCounterexamples: ds.counterexampleCount,
      injectedRedundantRules: ds.redundantRuleCount,
      heldOutPositiveQueries: ds.heldOutQueries.filter((q) => q.expectedPositive).length,
      heldOutNegativeTraps: ds.heldOutQueries.filter((q) => !q.expectedPositive).length,
    },
    ungoverned: ungovernedMetrics,
    governed: governedMetrics,
    delta: {
      f1Gain,
      precisionGain,
      recallGain,
      falsePositivesEliminated,
      contradictionsEliminated,
      ruleCompressionRatio,
      sigmaDefectReduction,
      riemannBalanceGain,
      mizanScoreGain,
      governedWinsAllAxes,
    },
    discoveredPrimeLaws,
    inventedLatentDetails,
    arabicAlgebraExpr,
    certificate,
  };
}
