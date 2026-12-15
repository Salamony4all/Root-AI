import {
  ComparatorOp,
  evaluateComparator,
  formatComparatorSymbol,
} from './canonicalIR';
import {
  evaluateSolverEquilibrium,
  SolverEquilibriumSnapshot,
} from './criticalBalance';
import { ProofDerivationStep } from './proofCertificate';

/**
 * ============================================================================
 * EGGLOG-LITE: UNIFIED E-GRAPH (EQUALITY SATURATION) + DATALOG FIXPOINT KERNEL
 * ============================================================================
 *
 * Unifies:
 *   1. Congruence-closure E-Graph with proof-producing union explanations
 *      (enabling cross-lingual EN↔AR equivalence, synonymy, morphological
 *      equivalence, and algebraic term identity as first-class e-classes).
 *   2. Multi-variable relational Datalog fixpoint saturation over e-classes
 *      (including numeric attribute comparisons such as density(X) < density(Y)).
 *   3. Exact minimal proof-step extraction combining Datalog derivations and
 *      E-Graph equivalence/congruence chains for TCB `ProofCertificate`s.
 *
 * Zero regexes, 100% deterministic, CPU-native.
 */

export type EClassId = number;

export interface ENode {
  readonly op: string;
  readonly args: readonly EClassId[];
}

export interface ProofEdge {
  readonly from: EClassId;
  readonly to: EClassId;
  readonly rule: string;
  readonly detail: string;
}

export interface EGraphFact {
  readonly id: string;
  readonly pred: string;
  readonly args: readonly EClassId[];
  readonly rawArgs: readonly EClassId[];
  readonly polarity: 'POSITIVE' | 'NEGATIVE';
  readonly rule: string;
  readonly inputs: readonly string[];
  readonly refs: readonly string[];
  readonly parentSteps: readonly ProofDerivationStep[];
}

export type DatalogTermPattern =
  | { readonly kind: 'VAR'; readonly name: string }
  | { readonly kind: 'CONST'; readonly key: string };

export type DatalogPremisePattern =
  | {
      readonly kind: 'REL';
      readonly pred: string;
      readonly args: readonly DatalogTermPattern[];
      readonly polarity?: 'POSITIVE' | 'NEGATIVE';
    }
  | {
      readonly kind: 'NUM_COMP';
      readonly op: ComparatorOp;
      readonly lhs: DatalogTermPattern;
      readonly rhs: number;
    }
  | {
      readonly kind: 'ATTR_COMP';
      readonly attr: string;
      readonly op: ComparatorOp;
      readonly lhs: DatalogTermPattern;
      readonly rhs: DatalogTermPattern;
    };

export interface DatalogRuleSpec {
  readonly id: string;
  readonly vars: readonly string[];
  readonly premises: readonly DatalogPremisePattern[];
  readonly conclusion: {
    readonly pred: string;
    readonly args: readonly DatalogTermPattern[];
    readonly polarity?: 'POSITIVE' | 'NEGATIVE';
  };
  readonly description?: string;
}

export interface RewriteRuleSpec {
  readonly id: string;
  readonly lhsOp: string;
  readonly rhsOp: string;
  readonly arity: number;
  readonly description?: string;
}

export interface EGraphQueryMatch {
  readonly found: boolean;
  readonly fact?: EGraphFact;
  readonly steps: readonly ProofDerivationStep[];
  readonly refs: readonly string[];
}

function eNodeKey(op: string, args: readonly EClassId[]): string {
  if (args.length === 0) return op;
  return `${op}(${args.join(',')})`;
}

/**
 * Pure algebraic exact BigInt mathematical theory predicates (finite mathematical alphabet).
 * Used as procedural attachments inside Datalog/IR rule premise matching so rules like
 * `Every prime > 2 is odd` or `If a number is even and > 10, it is special` evaluate
 * exact number-theoretic premises automatically with zero manual fact boilerplate.
 */
export function evaluateMathTheoryPredicate(
  predNameRaw: string,
  numericVal: number
): { recognized: boolean; holds: boolean; axiomLabel: string } {
  if (!Number.isFinite(numericVal)) {
    return { recognized: false, holds: false, axiomLabel: '' };
  }
  let key = predNameRaw.trim().toLowerCase();
  if (key.length >= 4 && key.endsWith('يا')) {
    key = key.slice(0, -1);
  }
  if (key === 'موجبا') key = 'موجب';
  else if (key === 'سالبا') key = 'سالب';
  else if (key === 'صحيحا') key = 'صحيح';
  else if (key === 'مركبا') key = 'مركب';

  if (key === 'number' || key === 'real' || key === 'عدد') {
    return { recognized: true, holds: true, axiomLabel: `THEORY_AXIOM(number(${numericVal}))` };
  }
  if (key === 'integer' || key === 'int' || key === 'whole' || key === 'صحيح') {
    return {
      recognized: true,
      holds: Number.isInteger(numericVal),
      axiomLabel: `THEORY_AXIOM(integer(${numericVal}))`,
    };
  }
  if (key === 'positive' || key === 'موجب') {
    return {
      recognized: true,
      holds: numericVal > 0,
      axiomLabel: `THEORY_AXIOM(positive(${numericVal}))`,
    };
  }
  if (key === 'negative' || key === 'سالب') {
    return {
      recognized: true,
      holds: numericVal < 0,
      axiomLabel: `THEORY_AXIOM(negative(${numericVal}))`,
    };
  }

  if (!Number.isInteger(numericVal) || !Number.isSafeInteger(numericVal)) {
    if (
      key === 'prime' ||
      key === 'أولي' ||
      key === 'اولي' ||
      key === 'composite' ||
      key === 'مركب' ||
      key === 'even' ||
      key === 'زوجي' ||
      key === 'odd' ||
      key === 'فردي' ||
      key === 'square'
    ) {
      return { recognized: true, holds: false, axiomLabel: `THEORY_AXIOM(${key}(${numericVal}))` };
    }
    return { recognized: false, holds: false, axiomLabel: '' };
  }

  const n = BigInt(numericVal);
  if (key === 'even' || key === 'زوجي') {
    return {
      recognized: true,
      holds: n % 2n === 0n,
      axiomLabel: `THEORY_AXIOM(isEven(${numericVal}))`,
    };
  }
  if (key === 'odd' || key === 'فردي') {
    return {
      recognized: true,
      holds: n % 2n !== 0n,
      axiomLabel: `THEORY_AXIOM(isOdd(${numericVal}))`,
    };
  }
  if (key === 'prime' || key === 'أولي' || key === 'اولي') {
    const isP = isExactBigIntPrime(n);
    return {
      recognized: true,
      holds: isP,
      axiomLabel: `THEORY_AXIOM(isPrime(${numericVal}))`,
    };
  }
  if (key === 'composite' || key === 'مركب') {
    const isComp = n > 1n && !isExactBigIntPrime(n);
    return {
      recognized: true,
      holds: isComp,
      axiomLabel: `THEORY_AXIOM(isComposite(${numericVal}))`,
    };
  }
  if (key === 'square') {
    if (n < 0n) {
      return { recognized: true, holds: false, axiomLabel: `THEORY_AXIOM(isSquare(${numericVal}))` };
    }
    const r = BigInt(Math.floor(Math.sqrt(numericVal)));
    const exactSq = r * r === n || (r + 1n) * (r + 1n) === n;
    return {
      recognized: true,
      holds: exactSq,
      axiomLabel: `THEORY_AXIOM(isSquare(${numericVal}))`,
    };
  }

  return { recognized: false, holds: false, axiomLabel: '' };
}

function isExactBigIntPrime(n: bigint): boolean {
  if (n < 2n) return false;
  if (n === 2n || n === 3n) return true;
  if (n % 2n === 0n || n % 3n === 0n) return false;
  for (let i = 5n; i * i <= n; i += 6n) {
    if (n % i === 0n || n % (i + 2n) === 0n) return false;
  }
  return true;
}

export class EgglogKernel {
  private parent: EClassId[] = [];
  private nodes: ENode[] = [];
  private hashcons = new Map<string, EClassId>();
  private classNodes = new Map<EClassId, ENode[]>();
  private classParents = new Map<EClassId, Array<{ node: ENode; id: EClassId }>>();
  private classLabel = new Map<EClassId, string>();
  private pendingWorklist: EClassId[] = [];

  // Proof forest for minimal equivalence explanations (undirected adjacency)
  private proofAdj = new Map<EClassId, ProofEdge[]>();

  // Numeric attributes attached to e-classes: attr -> (canonicalEClassId -> { value, unit, ref, raw })
  private numericAttrs = new Map<
    string,
    Map<EClassId, { value: number; unit: string; ref: string; raw: string }>
  >();

  // Datalog relation store: pred -> list of facts
  private factsByPred = new Map<string, EGraphFact[]>();
  private factDedup = new Set<string>();
  private factCounter = 0;

  // Ground numeric constants interned in the kernel (for procedural theory attachments)
  private numericConstants = new Map<EClassId, number>();
  // Reverse lookup from internal normalized predicate key (`p_12`) to human predicate name
  private predSymbolNames = new Map<string, string>();

  registerPredSymbolName(internalPred: string, symbolName: string): void {
    if (!this.predSymbolNames.has(internalPred)) {
      this.predSymbolNames.set(internalPred, symbolName);
    }
  }

  registerNumericConstant(id: EClassId, val: number): void {
    if (Number.isFinite(val)) {
      this.numericConstants.set(this.find(id), val);
    }
  }

  /**
   * Adds or retrieves the canonical e-class for `op(args...)`.
   */
  add(op: string, args: readonly EClassId[] = [], label?: string): EClassId {
    const canonArgs = args.map((a) => this.find(a));
    const key = eNodeKey(op, canonArgs);
    const existing = this.hashcons.get(key);
    if (existing !== undefined) {
      return existing;
    }

    const id = this.parent.length;
    this.parent.push(id);
    const node: ENode = { op, args: canonArgs };
    this.nodes.push(node);
    this.hashcons.set(key, id);
    this.classNodes.set(id, [node]);
    this.classParents.set(id, []);
    this.classLabel.set(id, label ?? key);

    for (const childId of canonArgs) {
      const pList = this.classParents.get(childId);
      if (pList) {
        pList.push({ node, id });
      }
    }
    return id;
  }

  /**
   * Interns an atomic constant symbol (entity, type, predicate name, or number).
   */
  internConst(key: string, display?: string): EClassId {
    const norm = key.trim().toLowerCase();
    const id = this.add(`sym:${norm}`, [], display ?? key);
    if (norm.length > 0) {
      const n = Number(norm);
      if (Number.isFinite(n) && String(n) === norm) {
        this.numericConstants.set(this.find(id), n);
      }
    }
    return id;
  }

  /**
   * Union-Find root with path compression.
   */
  find(id: EClassId): EClassId {
    let cur = id;
    while (this.parent[cur] !== cur) {
      this.parent[cur] = this.parent[this.parent[cur]];
      cur = this.parent[cur];
    }
    return cur;
  }

  areEquivalent(a: EClassId, b: EClassId): boolean {
    return this.find(a) === this.find(b);
  }

  getLabel(id: EClassId): string {
    return this.classLabel.get(id) ?? this.classLabel.get(this.find(id)) ?? `e${id}`;
  }

  /**
   * Merges two e-classes with an explicit proof justification edge.
   */
  union(a: EClassId, b: EClassId, rule: string, detail?: string): EClassId {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra === rb) return ra;

    // Record exact proof-forest edge between the original node IDs (not just roots)
    const edgeDetail = detail ?? `${this.getLabel(a)} ≡ ${this.getLabel(b)}`;
    this.addProofEdge(a, b, rule, edgeDetail);

    // Deterministic root choice: smaller ID wins so canonicalization is stable
    const winner = ra < rb ? ra : rb;
    const loser = ra < rb ? rb : ra;
    this.parent[loser] = winner;

    // Merge class node lists
    const winNodes = this.classNodes.get(winner) ?? [];
    const loseNodes = this.classNodes.get(loser) ?? [];
    for (const n of loseNodes) winNodes.push(n);
    this.classNodes.set(winner, winNodes);
    this.classNodes.delete(loser);

    // Merge parent lists
    const winParents = this.classParents.get(winner) ?? [];
    const loseParents = this.classParents.get(loser) ?? [];
    for (const p of loseParents) winParents.push(p);
    this.classParents.set(winner, winParents);
    this.classParents.delete(loser);

    // Merge numeric attributes onto the surviving canonical class
    for (const attrMap of this.numericAttrs.values()) {
      const loseAttr = attrMap.get(loser);
      if (loseAttr !== undefined && !attrMap.has(winner)) {
        attrMap.set(winner, loseAttr);
      }
      if (loseAttr !== undefined) {
        attrMap.delete(loser);
      }
    }

    this.pendingWorklist.push(winner);
    return winner;
  }

  private addProofEdge(a: EClassId, b: EClassId, rule: string, detail: string): void {
    let adjA = this.proofAdj.get(a);
    if (!adjA) {
      adjA = [];
      this.proofAdj.set(a, adjA);
    }
    adjA.push({ from: a, to: b, rule, detail });

    let adjB = this.proofAdj.get(b);
    if (!adjB) {
      adjB = [];
      this.proofAdj.set(b, adjB);
    }
    adjB.push({ from: b, to: a, rule, detail });
  }

  /**
   * Restores the congruence invariant across the entire E-Graph:
   * if `f(a1..ak)` and `f(b1..bk)` have equivalent arguments, their e-classes merge.
   */
  rebuild(): number {
    let merges = 0;
    while (this.pendingWorklist.length > 0) {
      const todo = Array.from(new Set(this.pendingWorklist.map((id) => this.find(id))));
      this.pendingWorklist = [];

      for (const cid of todo) {
        const parents = this.classParents.get(cid);
        if (!parents || parents.length === 0) continue;

        const seen = new Map<string, EClassId>();
        const nextParents: Array<{ node: ENode; id: EClassId }> = [];

        for (const entry of parents) {
          const canonArgs = entry.node.args.map((arg) => this.find(arg));
          const key = eNodeKey(entry.node.op, canonArgs);
          const canonNode: ENode = { op: entry.node.op, args: canonArgs };
          const curId = this.find(entry.id);

          const prev = seen.get(key) ?? this.hashcons.get(key);
          if (prev !== undefined && this.find(prev) !== curId) {
            this.union(
              prev,
              curId,
              `CONGRUENCE(${entry.node.op})`,
              `${entry.node.op}(${canonArgs.map((x) => this.getLabel(x)).join(', ')})`
            );
            merges++;
          } else {
            this.hashcons.set(key, curId);
          }
          seen.set(key, this.find(curId));
          nextParents.push({ node: canonNode, id: this.find(curId) });
        }

        this.classParents.set(this.find(cid), nextParents);
      }
    }

    // Re-canonicalize stored fact dedup keys after merges
    this.rehashFactsAfterRebuild();
    return merges;
  }

  private rehashFactsAfterRebuild(): void {
    this.factDedup.clear();
    for (const [pred, list] of this.factsByPred.entries()) {
      const deduped: EGraphFact[] = [];
      for (const f of list) {
        const canonArgs = f.args.map((a) => this.find(a));
        const key = `${f.polarity}:${pred}(${canonArgs.join(',')})`;
        if (!this.factDedup.has(key)) {
          this.factDedup.add(key);
          deduped.push({ ...f, args: canonArgs });
        }
      }
      this.factsByPred.set(pred, deduped);
    }
  }

  /**
   * Computes the minimal proof chain explaining why `a` and `b` are in the same e-class.
   */
  explainEquivalence(a: EClassId, b: EClassId): ProofDerivationStep[] {
    if (a === b) return [];
    if (!this.areEquivalent(a, b)) return [];

    // BFS over the proof forest
    const queue: EClassId[] = [a];
    const visited = new Set<EClassId>([a]);
    const prevEdge = new Map<EClassId, ProofEdge>();

    while (queue.length > 0) {
      const cur = queue.shift()!;
      if (cur === b) break;
      const edges = this.proofAdj.get(cur) ?? [];
      for (const e of edges) {
        if (!visited.has(e.to)) {
          visited.add(e.to);
          prevEdge.set(e.to, e);
          queue.push(e.to);
        }
      }
    }

    if (!visited.has(b)) {
      return [
        {
          stepId: `egraph-eq-${a}-${b}`,
          rule: 'EGRAPH_EQUIV',
          inputs: [this.getLabel(a)],
          output: `${this.getLabel(a)} ≡ ${this.getLabel(b)}`,
        },
      ];
    }

    const path: ProofEdge[] = [];
    let cur = b;
    while (cur !== a) {
      const e = prevEdge.get(cur);
      if (!e) break;
      path.push(e);
      cur = e.from;
    }
    path.reverse();

    return path.map((edge, idx) => ({
      stepId: `egraph-step-${idx + 1}-${edge.from}-${edge.to}`,
      rule: edge.rule,
      inputs: [this.getLabel(edge.from)],
      output: `${this.getLabel(edge.from)} ≡ ${this.getLabel(edge.to)} (${edge.detail})`,
    }));
  }

  /**
   * Attaches a numeric physical/domain attribute to an e-class (e.g., density(ice) = 0.917 g/cm^3).
   */
  setNumericAttribute(
    attr: string,
    entityId: EClassId,
    value: number,
    unit: string,
    ref: string,
    raw: string
  ): void {
    const canon = this.find(entityId);
    let attrMap = this.numericAttrs.get(attr);
    if (!attrMap) {
      attrMap = new Map();
      this.numericAttrs.set(attr, attrMap);
    }
    attrMap.set(canon, { value, unit, ref, raw });
  }

  getNumericAttribute(
    attr: string,
    entityId: EClassId
  ): { value: number; unit: string; ref: string; raw: string } | undefined {
    return this.numericAttrs.get(attr)?.get(this.find(entityId));
  }

  /**
   * Asserts a ground relational fact into the unified Datalog-over-E-Graph store.
   */
  assertFact(params: {
    pred: string;
    args: readonly EClassId[];
    polarity?: 'POSITIVE' | 'NEGATIVE';
    rule: string;
    inputs: readonly string[];
    refs: readonly string[];
    parentSteps?: readonly ProofDerivationStep[];
  }): EGraphFact | null {
    const polarity = params.polarity ?? 'POSITIVE';
    const canonArgs = params.args.map((a) => this.find(a));
    const key = `${polarity}:${params.pred}(${canonArgs.join(',')})`;
    if (this.factDedup.has(key)) return null;

    this.factDedup.add(key);
    this.factCounter++;
    const fact: EGraphFact = {
      id: `EGF-${this.factCounter}`,
      pred: params.pred,
      args: canonArgs,
      rawArgs: [...params.args],
      polarity,
      rule: params.rule,
      inputs: [...params.inputs],
      refs: [...params.refs],
      parentSteps: params.parentSteps ? [...params.parentSteps] : [],
    };

    let list = this.factsByPred.get(params.pred);
    if (!list) {
      list = [];
      this.factsByPred.set(params.pred, list);
    }
    list.push(fact);
    return fact;
  }

  getFacts(pred?: string): readonly EGraphFact[] {
    if (pred !== undefined) {
      return this.factsByPred.get(pred) ?? [];
    }
    const all: EGraphFact[] = [];
    for (const list of this.factsByPred.values()) {
      for (const f of list) all.push(f);
    }
    return all;
  }

  /**
   * Queries a ground fact modulo E-Graph congruence closure and returns the full
   * combined Datalog + E-Graph equivalence derivation steps.
   */
  queryFact(
    pred: string,
    queryArgs: readonly EClassId[],
    polarity: 'POSITIVE' | 'NEGATIVE' = 'POSITIVE'
  ): EGraphQueryMatch {
    const canonQueryArgs = queryArgs.map((a) => this.find(a));
    const candidates = this.factsByPred.get(pred) ?? [];

    for (const f of candidates) {
      if (f.polarity !== polarity || f.args.length !== canonQueryArgs.length) continue;
      let match = true;
      for (let i = 0; i < canonQueryArgs.length; i++) {
        if (this.find(f.args[i]) !== canonQueryArgs[i]) {
          match = false;
          break;
        }
      }
      if (!match) continue;

      // Build complete proof trace: parent derivation steps + current fact + any E-Graph equivalence bridges
      const steps: ProofDerivationStep[] = [...f.parentSteps];
      const eqSteps: ProofDerivationStep[] = [];
      for (let i = 0; i < queryArgs.length; i++) {
        const factArg = f.rawArgs[i] ?? f.args[i];
        if (queryArgs[i] !== factArg) {
          eqSteps.push(...this.explainEquivalence(factArg, queryArgs[i]));
        }
      }

      const factOutput = `${f.polarity === 'NEGATIVE' ? '¬' : ''}${f.pred}(${f.args.map((a) => this.getLabel(a)).join(', ')})`;
      if (!steps.some((s) => s.output === factOutput && s.rule === f.rule)) {
        steps.push({
          stepId: `fact-${f.id}`,
          rule: f.rule,
          inputs: f.inputs,
          output: factOutput,
        });
      }
      for (const es of eqSteps) {
        steps.push(es);
      }

      const refs = Array.from(new Set([...f.refs, f.id]));
      return {
        found: true,
        fact: f,
        steps,
        refs,
      };
    }

    return { found: false, steps: [], refs: [] };
  }

  /**
   * Counts distinct canonical prime e-classes currently alive in the E-Graph.
   */
  countCanonicalClasses(): number {
    const roots = new Set<EClassId>();
    for (let id = 0; id < this.parent.length; id++) {
      roots.add(this.find(id));
    }
    return roots.size;
  }

  /**
   * Counts exact polarity contradictions (same predicate & canonical e-class arguments
   * asserted simultaneously POSITIVE and NEGATIVE).
   */
  countPolarityContradictions(): number {
    let conflicts = 0;
    for (const key of this.factDedup) {
      if (key.startsWith('POSITIVE:')) {
        const negKey = `NEGATIVE:${key.slice('POSITIVE:'.length)}`;
        if (this.factDedup.has(negKey)) conflicts++;
      }
    }
    return conflicts;
  }

  /**
   * Evaluates live Al-Mīzān critical-line equilibrium over this E-Graph + Datalog state.
   */
  evaluateEquilibrium(iteration: number, openGaps = 0): SolverEquilibriumSnapshot {
    const primeClasses = this.countCanonicalClasses();
    const totalENodes = this.nodes.length;
    const shadowFacts = this.factDedup.size;
    const contradictions = this.countPolarityContradictions();
    return evaluateSolverEquilibrium({
      primeClasses,
      totalENodes,
      shadowFacts,
      contradictions,
      openGaps,
      iteration,
    });
  }

  /**
   * Runs equality-saturation rewrites + multi-variable Datalog fixpoint saturation
   * governed by Al-Mīzān's Critical-Line equilibrium until fixpoint, `maxIterations`,
   * or automatic explosion compaction halt.
   */
  saturate(
    rules: readonly DatalogRuleSpec[],
    rewrites: readonly RewriteRuleSpec[] = [],
    maxIterations = 8
  ): {
    iterations: number;
    derivedFacts: number;
    egraphMerges: number;
    criticalBalance: SolverEquilibriumSnapshot;
  } {
    let derivedFacts = 0;
    let egraphMerges = this.rebuild();
    let iterations = 0;
    let criticalBalance = this.evaluateEquilibrium(0);

    for (let iter = 1; iter <= maxIterations; iter++) {
      iterations = iter;
      let changed = false;

      // 1. Apply equational rewrites over e-nodes
      for (const rw of rewrites) {
        for (let id = 0; id < this.nodes.length; id++) {
          const n = this.nodes[id];
          if (n.op === rw.lhsOp && n.args.length === rw.arity) {
            const rhsId = this.add(rw.rhsOp, n.args);
            if (!this.areEquivalent(id, rhsId)) {
              this.union(id, rhsId, rw.id, rw.description ?? `${rw.lhsOp} → ${rw.rhsOp}`);
              changed = true;
            }
          }
        }
      }

      const mergesNow = this.rebuild();
      if (mergesNow > 0) {
        egraphMerges += mergesNow;
        changed = true;
      }

      // 2. Apply multi-variable Datalog rules via backtracking join over relational premises
      for (const rule of rules) {
        const matches = this.matchRulePremises(rule.premises, 0, new Map(), [], [], []);
        for (const m of matches) {
          const conclArgs: EClassId[] = [];
          let resolvedAll = true;
          for (const pat of rule.conclusion.args) {
            const cid = this.resolvePatternTerm(pat, m.binding);
            if (cid === null) {
              resolvedAll = false;
              break;
            }
            conclArgs.push(cid);
          }
          if (!resolvedAll) continue;

          const inserted = this.assertFact({
            pred: rule.conclusion.pred,
            args: conclArgs,
            polarity: rule.conclusion.polarity ?? 'POSITIVE',
            rule: `EGGLOG_DATALOG(${rule.id})`,
            inputs: m.inputs,
            refs: [rule.id, ...m.refs],
            parentSteps: m.steps,
          });
          if (inserted) {
            derivedFacts++;
            changed = true;
          }
        }
      }

      // 3. Al-Mīzān Critical-Line Equilibrium Governor: compact & halt runaway EXPLOSION
      criticalBalance = this.evaluateEquilibrium(iter);
      if (criticalBalance.haltedByAlMizan) {
        const compactMerges = this.rebuild();
        egraphMerges += compactMerges;
        criticalBalance = this.evaluateEquilibrium(iter);
        break;
      }

      if (!changed) break;
    }

    return { iterations, derivedFacts, egraphMerges, criticalBalance };
  }

  private resolvePatternTerm(
    pat: DatalogTermPattern,
    binding: ReadonlyMap<string, EClassId>
  ): EClassId | null {
    if (pat.kind === 'VAR') {
      const bound = binding.get(pat.name);
      return bound !== undefined ? this.find(bound) : null;
    }
    return this.internConst(pat.key);
  }

  private matchRulePremises(
    premises: readonly DatalogPremisePattern[],
    idx: number,
    binding: Map<string, EClassId>,
    inputs: string[],
    refs: string[],
    steps: ProofDerivationStep[]
  ): Array<{
    binding: Map<string, EClassId>;
    inputs: string[];
    refs: string[];
    steps: ProofDerivationStep[];
  }> {
    if (idx >= premises.length) {
      return [
        {
          binding: new Map(binding),
          inputs: [...inputs],
          refs: [...refs],
          steps: [...steps],
        },
      ];
    }

    const prem = premises[idx];
    const results: Array<{
      binding: Map<string, EClassId>;
      inputs: string[];
      refs: string[];
      steps: ProofDerivationStep[];
    }> = [];

    if (prem.kind === 'REL') {
      const expectedPol = prem.polarity ?? 'POSITIVE';
      const candidates = this.factsByPred.get(prem.pred) ?? [];

      for (const f of candidates) {
        if (f.polarity !== expectedPol || f.args.length !== prem.args.length) continue;
        const nextBind = new Map(binding);
        let ok = true;

        for (let ai = 0; ai < prem.args.length; ai++) {
          const argPat = prem.args[ai];
          const factArg = this.find(f.args[ai]);
          if (argPat.kind === 'VAR') {
            const existing = nextBind.get(argPat.name);
            if (existing !== undefined && this.find(existing) !== factArg) {
              ok = false;
              break;
            }
            nextBind.set(argPat.name, factArg);
          } else {
            const constId = this.find(this.internConst(argPat.key));
            if (constId !== factArg) {
              ok = false;
              break;
            }
          }
        }
        if (!ok) continue;

        const factLabel = `${f.polarity === 'NEGATIVE' ? '¬' : ''}${f.pred}(${f.args.map((a) => this.getLabel(a)).join(', ')})`;
        const nextSteps = [...steps, ...f.parentSteps];
        if (!nextSteps.some((s) => s.output === factLabel && s.rule === f.rule)) {
          nextSteps.push({
            stepId: `prem-${f.id}`,
            rule: f.rule,
            inputs: f.inputs,
            output: factLabel,
          });
        }

        results.push(
          ...this.matchRulePremises(
            premises,
            idx + 1,
            nextBind,
            [...inputs, factLabel],
            [...refs, f.id, ...f.refs],
            nextSteps
          )
        );
      }

      // Procedural Mathematical Theory Attachment for REL premises:
      // Matches `is_a(?x, prime|even|odd|number|integer|positive|negative|composite)`
      // OR unary `even(?x)` / `odd(?x)` / `prime(?x)` over interned numeric constants!
      if (
        (prem.pred === 'is_a' && prem.args.length === 2 && prem.args[1].kind === 'CONST') ||
        (prem.pred !== 'is_a' && prem.args.length === 1)
      ) {
        const theoryPredName =
          prem.pred === 'is_a'
            ? (prem.args[1] as { kind: 'CONST'; key: string }).key
            : (this.predSymbolNames.get(prem.pred) ?? prem.pred);
        const subjPat = prem.args[0];
        const candidatePairs: Array<[EClassId, number]> = [];
        if (subjPat.kind === 'VAR') {
          const bound = binding.get(subjPat.name);
          if (bound !== undefined) {
            const canonB = this.find(bound);
            const numV = this.numericConstants.get(canonB);
            if (numV !== undefined) candidatePairs.push([canonB, numV]);
          } else {
            for (const [cid, numV] of this.numericConstants.entries()) {
              candidatePairs.push([this.find(cid), numV]);
            }
          }
        } else {
          const cid = this.find(this.internConst(subjPat.key));
          const numV = this.numericConstants.get(cid);
          if (numV !== undefined) candidatePairs.push([cid, numV]);
        }

        for (const [cid, numV] of candidatePairs) {
          const evalTheory = evaluateMathTheoryPredicate(theoryPredName, numV);
          if (!evalTheory.recognized) continue;
          const matchesPol = expectedPol === 'POSITIVE' ? evalTheory.holds : !evalTheory.holds;
          if (!matchesPol) continue;

          const nextBind = new Map(binding);
          if (subjPat.kind === 'VAR') {
            nextBind.set(subjPat.name, cid);
          }
          const theoryLabel =
            prem.pred === 'is_a'
              ? `${expectedPol === 'NEGATIVE' ? '¬' : ''}is_a(${numV}, ${theoryPredName})`
              : `${expectedPol === 'NEGATIVE' ? '¬' : ''}${theoryPredName}(${numV})`;
          const nextSteps: ProofDerivationStep[] = [
            ...steps,
            {
              stepId: `theory-${idx}-${theoryPredName}-${numV}`,
              rule: evalTheory.axiomLabel,
              inputs: [String(numV)],
              output: theoryLabel,
            },
          ];
          results.push(
            ...this.matchRulePremises(
              premises,
              idx + 1,
              nextBind,
              [...inputs, theoryLabel],
              [...refs, evalTheory.axiomLabel],
              nextSteps
            )
          );
        }
      }

      return results;
    }

    if (prem.kind === 'NUM_COMP') {
      const lhsId = this.resolvePatternTerm(prem.lhs, binding);
      if (lhsId === null) return [];
      const rawLabel = this.getLabel(lhsId);
      const parsedNum = Number(rawLabel);
      if (!Number.isFinite(parsedNum)) return [];
      if (!evaluateComparator(prem.op, parsedNum, prem.rhs)) return [];

      const compLabel = `${parsedNum} ${formatComparatorSymbol(prem.op)} ${prem.rhs}`;
      return this.matchRulePremises(
        premises,
        idx + 1,
        binding,
        [...inputs, compLabel],
        [...refs, `ARITH:${compLabel}`],
        [
          ...steps,
          {
            stepId: `arith-${idx}-${parsedNum}`,
            rule: 'ARITH_COMPARISON',
            inputs: [String(parsedNum), String(prem.rhs)],
            output: compLabel,
          },
        ]
      );
    }

    if (prem.kind === 'ATTR_COMP') {
      const attrMap = this.numericAttrs.get(prem.attr);
      if (!attrMap || attrMap.size === 0) return [];

      // Collect candidate bindings for lhs from attribute map if unbound
      const lhsBound = prem.lhs.kind === 'VAR' ? binding.get(prem.lhs.name) : this.internConst(prem.lhs.key);
      const lhsEntries =
        lhsBound !== undefined
          ? (() => {
              const v = attrMap.get(this.find(lhsBound));
              return v ? [[this.find(lhsBound), v] as const] : [];
            })()
          : Array.from(attrMap.entries());

      // Case A: Constant numeric threshold comparison (e.g. `density(?x) < 1`)
      if (prem.rhs.kind === 'CONST') {
        const rhsConstNum = Number(prem.rhs.key);
        if (Number.isFinite(rhsConstNum) && String(rhsConstNum) === prem.rhs.key.trim()) {
          for (const [lid, lAttr] of lhsEntries) {
            if (!evaluateComparator(prem.op, lAttr.value, rhsConstNum)) continue;
            const nextBind = new Map(binding);
            if (prem.lhs.kind === 'VAR') nextBind.set(prem.lhs.name, lid);
            const compText = `${prem.attr}(${this.getLabel(lid)})=${lAttr.value}${lAttr.unit ? ` ${lAttr.unit}` : ''} ${formatComparatorSymbol(prem.op)} ${rhsConstNum}`;
            results.push(
              ...this.matchRulePremises(
                premises,
                idx + 1,
                nextBind,
                [...inputs, compText],
                [...refs, lAttr.ref, `ATTR_CONST_COMP:${prem.attr}`],
                [
                  ...steps,
                  {
                    stepId: `attr-const-comp-${prem.attr}-${lid}-${rhsConstNum}`,
                    rule: `NUMERIC_ATTR_COMPARE(${prem.attr})`,
                    inputs: [lAttr.raw, String(rhsConstNum)],
                    output: compText,
                  },
                ]
              )
            );
          }
          return results;
        }
      }

      // Case B: Entity-to-entity attribute comparison (e.g. `density(?x) < density(?y)`)
      const rhsBound = prem.rhs.kind === 'VAR' ? binding.get(prem.rhs.name) : this.internConst(prem.rhs.key);
      const rhsEntries =
        rhsBound !== undefined
          ? (() => {
              const v = attrMap.get(this.find(rhsBound));
              return v ? [[this.find(rhsBound), v] as const] : [];
            })()
          : Array.from(attrMap.entries());

      for (const [lid, lAttr] of lhsEntries) {
        for (const [rid, rAttr] of rhsEntries) {
          if (lid === rid && (prem.op === 'lt' || prem.op === 'gt')) continue;
          if (!evaluateComparator(prem.op, lAttr.value, rAttr.value)) continue;

          const nextBind = new Map(binding);
          if (prem.lhs.kind === 'VAR') nextBind.set(prem.lhs.name, lid);
          if (prem.rhs.kind === 'VAR') nextBind.set(prem.rhs.name, rid);

          const compText = `${prem.attr}(${this.getLabel(lid)})=${lAttr.value}${lAttr.unit ? ` ${lAttr.unit}` : ''} ${formatComparatorSymbol(prem.op)} ${prem.attr}(${this.getLabel(rid)})=${rAttr.value}${rAttr.unit ? ` ${rAttr.unit}` : ''}`;
          results.push(
            ...this.matchRulePremises(
              premises,
              idx + 1,
              nextBind,
              [...inputs, compText],
              [...refs, lAttr.ref, rAttr.ref, `ATTR_COMP:${prem.attr}`],
              [
                ...steps,
                {
                  stepId: `attr-comp-${prem.attr}-${lid}-${rid}`,
                  rule: `NUMERIC_ATTR_COMPARE(${prem.attr})`,
                  inputs: [lAttr.raw, rAttr.raw],
                  output: compText,
                },
              ]
            )
          );
        }
      }
      return results;
    }

    return results;
  }
}

/**
 * Curated bilingual EN↔AR concept equivalences seeded into the E-Graph so
 * assertions made in one language unify seamlessly with queries in the other
 * via pure congruence closure (zero ad-hoc translation branches).
 */
export const CORE_BILINGUAL_EQUIVALENCES: ReadonlyArray<readonly [string, string, string]> = [
  ['student', 'طالب', 'BILINGUAL_LEXICON(ط-ل-ب)'],
  ['student', 'الطالب', 'BILINGUAL_LEXICON(ط-ل-ب)'],
  ['teacher', 'معلم', 'BILINGUAL_LEXICON(ع-ل-م)'],
  ['teacher', 'المعلم', 'BILINGUAL_LEXICON(ع-ل-م)'],
  ['lesson', 'درس', 'BILINGUAL_LEXICON(د-ر-س)'],
  ['lesson', 'الدرس', 'BILINGUAL_LEXICON(د-ر-س)'],
  ['book', 'كتاب', 'BILINGUAL_LEXICON(ك-ت-ب)'],
  ['book', 'الكتاب', 'BILINGUAL_LEXICON(ك-ت-ب)'],
  ['prime', 'أولي', 'BILINGUAL_LEXICON(أ-و-ل)'],
  ['odd', 'فردي', 'BILINGUAL_LEXICON(ف-ر-د)'],
  ['even', 'زوجي', 'BILINGUAL_LEXICON(ز-و-ج)'],
  ['bird', 'طائر', 'BILINGUAL_LEXICON(ط-ي-ر)'],
  ['bird', 'الطائر', 'BILINGUAL_LEXICON(ط-ي-ر)'],
  ['bird', 'طيور', 'BILINGUAL_LEXICON(ط-ي-ر)'],
  ['bird', 'الطيور', 'BILINGUAL_LEXICON(ط-ي-ر)'],
  ['penguin', 'بطريق', 'BILINGUAL_LEXICON(ب-ط-ر-ق)'],
  ['penguin', 'البطريق', 'BILINGUAL_LEXICON(ب-ط-ر-ق)'],
  ['ostrich', 'نعامة', 'BILINGUAL_LEXICON(ن-ع-م)'],
  ['ostrich', 'النعامة', 'BILINGUAL_LEXICON(ن-ع-م)'],
  ['mammal', 'ثديي', 'BILINGUAL_LEXICON(ث-د-ي)'],
  ['mammal', 'الثدييات', 'BILINGUAL_LEXICON(ث-د-ي)'],
  ['whale', 'حوت', 'BILINGUAL_LEXICON(ح-و-ت)'],
  ['whale', 'الحوت', 'BILINGUAL_LEXICON(ح-و-ت)'],
  ['bat', 'خفاش', 'BILINGUAL_LEXICON(خ-ف-ش)'],
  ['bat', 'الخفاش', 'BILINGUAL_LEXICON(خ-ف-ش)'],
  ['fly', 'يطير', 'BILINGUAL_LEXICON(ط-ي-ر)'],
  ['fly', 'تطير', 'BILINGUAL_LEXICON(ط-ي-ر)'],
  ['fly', 'ط-ي-ر', 'BILINGUAL_LEXICON(ط-ي-ر)'],
  ['ice', 'جليد', 'BILINGUAL_LEXICON(ج-ل-د)'],
  ['ice', 'الجليد', 'BILINGUAL_LEXICON(ج-ل-د)'],
  ['ice', 'ثلج', 'BILINGUAL_LEXICON(ث-ل-ج)'],
  ['water', 'ماء', 'BILINGUAL_LEXICON(م-و-ه)'],
  ['water', 'الماء', 'BILINGUAL_LEXICON(م-و-ه)'],
  ['iron', 'حديد', 'BILINGUAL_LEXICON(ح-د-د)'],
  ['iron', 'الحديد', 'BILINGUAL_LEXICON(ح-د-د)'],
  ['wood', 'خشب', 'BILINGUAL_LEXICON(خ-ش-ب)'],
  ['wood', 'الخشب', 'BILINGUAL_LEXICON(خ-ش-ب)'],
  ['oil', 'زيت', 'BILINGUAL_LEXICON(ز-ي-ت)'],
  ['oil', 'الزيت', 'BILINGUAL_LEXICON(ز-ي-ت)'],
  ['float', 'يطفو', 'BILINGUAL_LEXICON(ط-ف-و)'],
  ['float', 'تطفو', 'BILINGUAL_LEXICON(ط-ف-و)'],
  ['float', 'ط-ف-و', 'BILINGUAL_LEXICON(ط-ف-و)'],
  ['sink', 'يغوص', 'BILINGUAL_LEXICON(غ-و-ص)'],
  ['swim', 'يسبح', 'BILINGUAL_LEXICON(س-ب-ح)'],
  ['conduct', 'يوصل', 'BILINGUAL_LEXICON(و-ص-ل)'],
  ['breathe', 'يتنفس', 'BILINGUAL_LEXICON(ن-ف-س)'],
  ['liquid', 'سائل', 'BILINGUAL_LEXICON(س-ي-ل)'],
  ['solid', 'صلب', 'BILINGUAL_LEXICON(ص-ل-ب)'],
  ['gas', 'غاز', 'BILINGUAL_LEXICON(غ-و-ز)'],
  ['square', 'مربع', 'BILINGUAL_LEXICON(ر-ب-ع)'],
  ['rectangle', 'مستطيل', 'BILINGUAL_LEXICON(ط-و-ل)'],
  ['triangle', 'مثلث', 'BILINGUAL_LEXICON(ث-ل-ث)'],
  ['circle', 'دائرة', 'BILINGUAL_LEXICON(د-و-ر)'],
  ['polygon', 'مضلع', 'BILINGUAL_LEXICON(ض-ل-ع)'],
  ['rhombus', 'معين', 'BILINGUAL_LEXICON(ع-ي-ن)'],
  ['side', 'ضلع', 'BILINGUAL_LEXICON(ض-ل-ع)'],
  ['angle', 'زاوية', 'BILINGUAL_LEXICON(ز-و-ي)'],
  ['corner', 'زاوية', 'BILINGUAL_LEXICON(ز-و-ي)'],
  ['leg', 'رجل', 'BILINGUAL_LEXICON(ر-ج-ل)'],
  ['wing', 'جناح', 'BILINGUAL_LEXICON(ج-ن-ح)'],
  ['wheel', 'عجلة', 'BILINGUAL_LEXICON(ع-ج-ل)'],
  ['letter', 'حرف', 'BILINGUAL_LEXICON(ح-ر-ف)'],
  ['metal', 'معدن', 'BILINGUAL_LEXICON(ع-د-ن)'],
  ['copper', 'نحاس', 'BILINGUAL_LEXICON(ن-ح-س)'],
  ['gold', 'ذهب', 'BILINGUAL_LEXICON(ذ-ه-ب)'],
  ['silver', 'فضة', 'BILINGUAL_LEXICON(ف-ض-ض)'],
  ['mercury', 'زئبق', 'BILINGUAL_LEXICON(ز-ئ-ب-ق)'],
  ['reptile', 'زاحف', 'BILINGUAL_LEXICON(ز-ح-ف)'],
  ['fish', 'سمك', 'BILINGUAL_LEXICON(س-م-ك)'],
  ['insect', 'حشرة', 'BILINGUAL_LEXICON(ح-ش-ر)'],
  ['spider', 'عنكبوت', 'BILINGUAL_LEXICON(ع-ن-ك-ب)'],
  ['animal', 'حيوان', 'BILINGUAL_LEXICON(ح-ي-ي)'],
  ['plant', 'نبات', 'BILINGUAL_LEXICON(ن-ب-ت)'],
  ['planet', 'كوكب', 'BILINGUAL_LEXICON(ك-و-ك-ب)'],
  ['star', 'نجم', 'BILINGUAL_LEXICON(ن-ج-م)'],
  ['electricity', 'كهرباء', 'BILINGUAL_LEXICON(ك-ه-ر-ب)'],
];

/**
 * Seeds verified bilingual equivalences into an `EgglogKernel` and runs congruence rebuild.
 */
export function seedCoreBilingualEquivalences(kernel: EgglogKernel): void {
  for (const [en, ar, rule] of CORE_BILINGUAL_EQUIVALENCES) {
    const idEn = kernel.internConst(en, en);
    const idAr = kernel.internConst(ar, ar);
    kernel.union(idEn, idAr, rule, `${en} ≡ ${ar}`);
  }
  kernel.rebuild();
}
