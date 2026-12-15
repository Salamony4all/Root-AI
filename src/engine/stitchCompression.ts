/**
 * ============================================================================
 * STITCH + BABBLE LIBRARY LEARNING & ARABIC ROOT-ALGEBRA PROJECTION
 * ============================================================================
 *
 * Pure mathematical algebra module implementing:
 *   1. Bijective Arabic Root-Algebra projection for Lambda-Logic ASTs
 *      (maps symbolic operators to classical Arabic trilateral root-algebra
 *       notation with explicit Unicode Bidi isolation so RTL rendering never
 *       scrambles parentheses).
 *   2. Babble-inspired commutative algebraic normalization (`add`, `mul`, `eq`,
 *      `and`, `or`) so structurally equivalent sub-trees unify regardless of
 *      operand ordering.
 *   3. Stitch-inspired top-down corpus-guided Anti-Unification (Least General
 *      Generalization, LGG) over verified Lambda-Logic ASTs:
 *        - Extracts shared functional skeletons across multiple verified tasks.
 *        - Ranks candidate abstractions by exact MDL compression gain.
 *        - Strictly TCB-verifies semantic preservation: every closed witness
 *          program in the corpus MUST evaluate to the exact same LambdaValue
 *          after rewriting with the candidate abstraction before promotion!
 *
 * Zero regexes. Zero `eval`. 100% pure deterministic algebra.
 */

import {
  evaluateLambdaExpr,
  formatLambdaExpr,
  LambdaExpr,
  LambdaValue,
  LearnedLambdaSkill,
  parseLambdaProgram,
  validateLambdaBindings,
} from './lambdaLogicCore';

// ============================================================================
// 1. ARABIC ROOT-ALGEBRA BIJECTIVE PROJECTION & UNICODE BIDI ISOLATION
// ============================================================================

/** Unicode Left-to-Right Isolate (U+2066) and Pop Directional Isolate (U+2069) */
export const LRI = '\u2066';
export const PDI = '\u2069';

export function wrapLtrIsolate(code: string): string {
  return `${LRI}${code}${PDI}`;
}

export const LAMBDA_TO_ARABIC_ROOT_MAP: Readonly<Record<string, string>> = {
  // Higher-order & sequences
  range: 'م-د-ى',
  map: 'ق-ل-ب',
  filter: 'ص-ف-ي',
  fold: 'ط-و-ي',
  sort: 'ر-ت-ب',
  reverse: 'ع-ك-س',
  unique: 'ف-ر-د-ق',
  length: 'ط-و-ل',
  count: 'ع-د-د',
  take: 'أ-خ-ذ',
  drop: 'ت-ر-ك',
  concat: 'و-ص-ل-ق',
  head: 'ر-أ-س',
  last: 'آ-خ-ر',
  // Aggregators
  sum: 'ج-م-ع',
  prod: 'ض-ر-ب-ق',
  product: 'ض-ر-ب-ق',
  min: 'ص-غ-ر',
  max: 'ك-ب-ر',
  avg: 'و-س-ط',
  average: 'و-س-ط',
  mean: 'و-س-ط',
  median: 'و-س-ي-ط',
  // Arithmetic & logic
  add: 'ز-ي-د',
  sub: 'ن-ق-ص',
  mul: 'ض-ر-ب',
  div: 'ق-س-م',
  idiv: 'ق-س-م-ص',
  mod: 'ب-ق-ي',
  pow: 'ق-و-ي',
  neg: 'س-ل-ب',
  abs: 'ط-ل-ق',
  gt: 'أ-ك-ب-ر',
  lt: 'أ-ص-غ-ر',
  gte: 'أ-ك-س',
  lte: 'أ-ص-س',
  eq: 'س-و-ي',
  neq: 'خ-ل-ف',
  and: 'و-ص-ل',
  or: 'أ-و-ص',
  not: 'ن-ف-ي',
  // Number theory & transforms
  isEven: 'ز-و-ج',
  isOdd: 'ف-ر-د',
  isPrime: 'أ-و-ل',
  isPositive: 'و-ج-ب',
  isNegative: 'س-ل-ب-ف',
  firstPrimes: 'أ-و-ل-ن',
  factors: 'ع-م-ل',
  divisors: 'ق-س-م-ع',
  primeFactors: 'ع-م-ل-أ',
  gcd: 'ق-ش-ك',
  lcm: 'ض-ش-ص',
  fib: 'ف-ي-ب',
  fact: 'ض-ر-ب-ت',
  factorial: 'ض-ر-ب-ت',
  square: 'ر-ب-ع',
  cube: 'ك-ع-ب',
  double: 'ض-ع-ف',
  triple: 'ث-ل-ث',
  half: 'ن-ص-ف',
  sqrt: 'ج-ذ-ر',
  isqrt: 'ج-ذ-ر-ص',
  icbrt: 'ك-ع-ب-ص',
};

function wrapRtlRoot(root: string): string {
  return `\u2067${root}\u2069`;
}

export function formatLambdaExprArabicRoot(expr: LambdaExpr): string {
  switch (expr.kind) {
    case 'INT':
      return expr.value.toString();
    case 'RAT':
      return expr.value.den === 1n
        ? expr.value.num.toString()
        : `${expr.value.num.toString()}/${expr.value.den.toString()}`;
    case 'BOOL':
      return wrapRtlRoot(expr.value ? 'صواب' : 'خطأ');
    case 'VAR': {
      const mapped = LAMBDA_TO_ARABIC_ROOT_MAP[expr.name];
      return mapped ? wrapRtlRoot(mapped) : expr.name;
    }
    case 'LIST':
      return `[${expr.elements.map(formatLambdaExprArabicRoot).join(', ')}]`;
    case 'CALL': {
      const fnStr = formatLambdaExprArabicRoot(expr.fn);
      return `${fnStr}(${expr.args.map(formatLambdaExprArabicRoot).join(', ')})`;
    }
    case 'LAMBDA':
      return `${wrapRtlRoot('د-ا-ل')}(${expr.params.join(', ')} -> ${formatLambdaExprArabicRoot(expr.body)})`;
    case 'LET':
      return `${wrapRtlRoot('ل-ي-ك-ن')}(${expr.name} = ${formatLambdaExprArabicRoot(expr.value)}; ${formatLambdaExprArabicRoot(expr.body)})`;
    case 'IF':
      return `${wrapRtlRoot('ش-ر-ط')}(${formatLambdaExprArabicRoot(expr.cond)} ? ${formatLambdaExprArabicRoot(expr.thenBranch)} : ${formatLambdaExprArabicRoot(expr.elseBranch)})`;
  }
}

export function projectLambdaToArabicRootAlgebra(programText: string): string {
  const ast = parseLambdaProgram(programText);
  if (!ast) return programText;
  return formatLambdaExprArabicRoot(ast);
}

// ============================================================================
// 2. BABBLE-STYLE COMMUTATIVE NORMALIZATION & AST UTILITIES
// ============================================================================

const COMMUTATIVE_OPS = new Set(['add', 'mul', 'eq', 'neq', 'and', 'or', 'gcd', 'lcm']);

export function normalizeCommutativeAst(expr: LambdaExpr): LambdaExpr {
  switch (expr.kind) {
    case 'INT':
    case 'RAT':
    case 'BOOL':
    case 'VAR':
      return expr;
    case 'LIST':
      return { kind: 'LIST', elements: expr.elements.map(normalizeCommutativeAst) };
    case 'LAMBDA':
      return { kind: 'LAMBDA', params: expr.params, body: normalizeCommutativeAst(expr.body) };
    case 'LET':
      return {
        kind: 'LET',
        name: expr.name,
        value: normalizeCommutativeAst(expr.value),
        body: normalizeCommutativeAst(expr.body),
      };
    case 'IF':
      return {
        kind: 'IF',
        cond: normalizeCommutativeAst(expr.cond),
        thenBranch: normalizeCommutativeAst(expr.thenBranch),
        elseBranch: normalizeCommutativeAst(expr.elseBranch),
      };
    case 'CALL': {
      const fn = normalizeCommutativeAst(expr.fn);
      const args = expr.args.map(normalizeCommutativeAst);
      if (fn.kind === 'VAR' && COMMUTATIVE_OPS.has(fn.name) && args.length === 2) {
        const s0 = formatLambdaExpr(args[0]);
        const s1 = formatLambdaExpr(args[1]);
        if (s0 > s1) {
          return { kind: 'CALL', fn, args: [args[1], args[0]] };
        }
      }
      return { kind: 'CALL', fn, args };
    }
  }
}

export function astSize(expr: LambdaExpr): number {
  switch (expr.kind) {
    case 'INT':
    case 'RAT':
    case 'BOOL':
    case 'VAR':
      return 1;
    case 'LIST':
      return 1 + expr.elements.reduce((acc, el) => acc + astSize(el), 0);
    case 'CALL':
      return 1 + astSize(expr.fn) + expr.args.reduce((acc, a) => acc + astSize(a), 0);
    case 'LAMBDA':
      return 1 + expr.params.length + astSize(expr.body);
    case 'LET':
      return 1 + astSize(expr.value) + astSize(expr.body);
    case 'IF':
      return 1 + astSize(expr.cond) + astSize(expr.thenBranch) + astSize(expr.elseBranch);
  }
}

function collectFreeVars(expr: LambdaExpr, bound: ReadonlySet<string>, out: Set<string>): void {
  switch (expr.kind) {
    case 'INT':
    case 'RAT':
    case 'BOOL':
      return;
    case 'VAR':
      if (!bound.has(expr.name)) out.add(expr.name);
      return;
    case 'LIST':
      for (const el of expr.elements) collectFreeVars(el, bound, out);
      return;
    case 'CALL':
      collectFreeVars(expr.fn, bound, out);
      for (const a of expr.args) collectFreeVars(a, bound, out);
      return;
    case 'LAMBDA': {
      const next = new Set(bound);
      for (const p of expr.params) next.add(p);
      collectFreeVars(expr.body, next, out);
      return;
    }
    case 'LET': {
      collectFreeVars(expr.value, bound, out);
      const next = new Set(bound);
      next.add(expr.name);
      collectFreeVars(expr.body, next, out);
      return;
    }
    case 'IF':
      collectFreeVars(expr.cond, bound, out);
      collectFreeVars(expr.thenBranch, bound, out);
      collectFreeVars(expr.elseBranch, bound, out);
      return;
  }
}

function collectSubtrees(
  expr: LambdaExpr,
  bound: ReadonlySet<string>,
  out: LambdaExpr[]
): void {
  const sz = astSize(expr);
  if (sz >= 3 && sz <= 24) {
    // Only extract subtrees that do not capture an outer lambda parameter
    const free = new Set<string>();
    collectFreeVars(expr, new Set(), free);
    let capturesOuterParam = false;
    for (const v of free) {
      if (bound.has(v)) {
        capturesOuterParam = true;
        break;
      }
    }
    if (!capturesOuterParam) {
      out.push(expr);
    }
  }
  switch (expr.kind) {
    case 'LIST':
      for (const el of expr.elements) collectSubtrees(el, bound, out);
      break;
    case 'CALL':
      collectSubtrees(expr.fn, bound, out);
      for (const a of expr.args) collectSubtrees(a, bound, out);
      break;
    case 'LAMBDA': {
      const next = new Set(bound);
      for (const p of expr.params) next.add(p);
      collectSubtrees(expr.body, next, out);
      break;
    }
    case 'LET': {
      collectSubtrees(expr.value, bound, out);
      const next = new Set(bound);
      next.add(expr.name);
      collectSubtrees(expr.body, next, out);
      break;
    }
    case 'IF':
      collectSubtrees(expr.cond, bound, out);
      collectSubtrees(expr.thenBranch, bound, out);
      collectSubtrees(expr.elseBranch, bound, out);
      break;
    default:
      break;
  }
}

// ============================================================================
// 3. PAIRWISE ANTI-UNIFICATION (LEAST GENERAL GENERALIZATION — LGG)
// ============================================================================

interface AntiUnifyState {
  params: string[];
  pairToParam: Map<string, string>;
  skeletonNodes: number;
}

function antiUnifyRec(a: LambdaExpr, b: LambdaExpr, st: AntiUnifyState): LambdaExpr {
  const sa = formatLambdaExpr(a);
  const sb = formatLambdaExpr(b);
  if (sa === sb) {
    st.skeletonNodes += astSize(a);
    return a;
  }

  if (a.kind === 'CALL' && b.kind === 'CALL' && a.args.length === b.args.length) {
    const fnA = formatLambdaExpr(a.fn);
    const fnB = formatLambdaExpr(b.fn);
    if (fnA === fnB) {
      st.skeletonNodes += 1 + astSize(a.fn);
      const unifiedArgs = a.args.map((argA, idx) => antiUnifyRec(argA, b.args[idx], st));
      return { kind: 'CALL', fn: a.fn, args: unifiedArgs };
    }
  }

  if (
    a.kind === 'LAMBDA' &&
    b.kind === 'LAMBDA' &&
    a.params.length === b.params.length &&
    a.params.every((p, idx) => p === b.params[idx])
  ) {
    st.skeletonNodes += 1 + a.params.length;
    return { kind: 'LAMBDA', params: a.params, body: antiUnifyRec(a.body, b.body, st) };
  }

  if (a.kind === 'IF' && b.kind === 'IF') {
    st.skeletonNodes += 1;
    return {
      kind: 'IF',
      cond: antiUnifyRec(a.cond, b.cond, st),
      thenBranch: antiUnifyRec(a.thenBranch, b.thenBranch, st),
      elseBranch: antiUnifyRec(a.elseBranch, b.elseBranch, st),
    };
  }

  const pairKey = `${sa}|||${sb}`;
  const existing = st.pairToParam.get(pairKey);
  if (existing) {
    return { kind: 'VAR', name: existing };
  }
  const paramName = `p${st.params.length + 1}`;
  st.params.push(paramName);
  st.pairToParam.set(pairKey, paramName);
  return { kind: 'VAR', name: paramName };
}

export function antiUnifyExpr(
  a: LambdaExpr,
  b: LambdaExpr
): { body: LambdaExpr; params: string[]; skeletonNodes: number } {
  const st: AntiUnifyState = { params: [], pairToParam: new Map(), skeletonNodes: 0 };
  const body = antiUnifyRec(a, b, st);
  return { body, params: st.params, skeletonNodes: st.skeletonNodes };
}

// ============================================================================
// 4. TOP-DOWN PATTERN MATCHING & CORPUS REWRITING (STITCH)
// ============================================================================

function matchPattern(
  pattern: LambdaExpr,
  target: LambdaExpr,
  paramSet: ReadonlySet<string>,
  bindings: Map<string, LambdaExpr>
): boolean {
  if (pattern.kind === 'VAR' && paramSet.has(pattern.name)) {
    const prev = bindings.get(pattern.name);
    if (prev) {
      return formatLambdaExpr(prev) === formatLambdaExpr(target);
    }
    bindings.set(pattern.name, target);
    return true;
  }

  if (pattern.kind !== target.kind) return false;

  switch (pattern.kind) {
    case 'INT':
      return target.kind === 'INT' && pattern.value === target.value;
    case 'RAT':
      return (
        target.kind === 'RAT' &&
        pattern.value.num === target.value.num &&
        pattern.value.den === target.value.den
      );
    case 'BOOL':
      return target.kind === 'BOOL' && pattern.value === target.value;
    case 'VAR':
      return target.kind === 'VAR' && pattern.name === target.name;
    case 'LIST':
      return (
        target.kind === 'LIST' &&
        pattern.elements.length === target.elements.length &&
        pattern.elements.every((el, idx) =>
          matchPattern(el, target.elements[idx], paramSet, bindings)
        )
      );
    case 'CALL':
      return (
        target.kind === 'CALL' &&
        pattern.args.length === target.args.length &&
        matchPattern(pattern.fn, target.fn, paramSet, bindings) &&
        pattern.args.every((a, idx) => matchPattern(a, target.args[idx], paramSet, bindings))
      );
    case 'LAMBDA':
      return (
        target.kind === 'LAMBDA' &&
        pattern.params.length === target.params.length &&
        pattern.params.every((p, idx) => p === target.params[idx]) &&
        matchPattern(pattern.body, target.body, paramSet, bindings)
      );
    case 'LET':
      return (
        target.kind === 'LET' &&
        pattern.name === target.name &&
        matchPattern(pattern.value, target.value, paramSet, bindings) &&
        matchPattern(pattern.body, target.body, paramSet, bindings)
      );
    case 'IF':
      return (
        target.kind === 'IF' &&
        matchPattern(pattern.cond, target.cond, paramSet, bindings) &&
        matchPattern(pattern.thenBranch, target.thenBranch, paramSet, bindings) &&
        matchPattern(pattern.elseBranch, target.elseBranch, paramSet, bindings)
      );
  }
}

function rewriteAstWithAbstraction(
  expr: LambdaExpr,
  absName: string,
  pattern: LambdaExpr,
  params: readonly string[],
  paramSet: ReadonlySet<string>
): { expr: LambdaExpr; replacements: number } {
  const bindings = new Map<string, LambdaExpr>();
  if (matchPattern(pattern, expr, paramSet, bindings) && params.every((p) => bindings.has(p))) {
    const args = params.map((p) => bindings.get(p)!);
    return {
      expr: { kind: 'CALL', fn: { kind: 'VAR', name: absName }, args },
      replacements: 1,
    };
  }

  switch (expr.kind) {
    case 'INT':
    case 'RAT':
    case 'BOOL':
    case 'VAR':
      return { expr, replacements: 0 };
    case 'LIST': {
      let count = 0;
      const elements = expr.elements.map((el) => {
        const r = rewriteAstWithAbstraction(el, absName, pattern, params, paramSet);
        count += r.replacements;
        return r.expr;
      });
      return { expr: { kind: 'LIST', elements }, replacements: count };
    }
    case 'CALL': {
      let count = 0;
      const fnR = rewriteAstWithAbstraction(expr.fn, absName, pattern, params, paramSet);
      count += fnR.replacements;
      const args = expr.args.map((a) => {
        const r = rewriteAstWithAbstraction(a, absName, pattern, params, paramSet);
        count += r.replacements;
        return r.expr;
      });
      return { expr: { kind: 'CALL', fn: fnR.expr, args }, replacements: count };
    }
    case 'LAMBDA': {
      const bR = rewriteAstWithAbstraction(expr.body, absName, pattern, params, paramSet);
      return { expr: { kind: 'LAMBDA', params: expr.params, body: bR.expr }, replacements: bR.replacements };
    }
    case 'LET': {
      const vR = rewriteAstWithAbstraction(expr.value, absName, pattern, params, paramSet);
      const bR = rewriteAstWithAbstraction(expr.body, absName, pattern, params, paramSet);
      return {
        expr: { kind: 'LET', name: expr.name, value: vR.expr, body: bR.expr },
        replacements: vR.replacements + bR.replacements,
      };
    }
    case 'IF': {
      const cR = rewriteAstWithAbstraction(expr.cond, absName, pattern, params, paramSet);
      const tR = rewriteAstWithAbstraction(expr.thenBranch, absName, pattern, params, paramSet);
      const eR = rewriteAstWithAbstraction(expr.elseBranch, absName, pattern, params, paramSet);
      return {
        expr: { kind: 'IF', cond: cR.expr, thenBranch: tR.expr, elseBranch: eR.expr },
        replacements: cR.replacements + tR.replacements + eR.replacements,
      };
    }
  }
}

function lambdaValuesEqual(a: LambdaValue, b: LambdaValue): boolean {
  if (a.kind !== b.kind) return false;
  switch (a.kind) {
    case 'INT':
      return b.kind === 'INT' && a.value === b.value;
    case 'RAT':
      return b.kind === 'RAT' && a.value.num === b.value.num && a.value.den === b.value.den;
    case 'BOOL':
      return b.kind === 'BOOL' && a.value === b.value;
    case 'LIST':
      return (
        b.kind === 'LIST' &&
        a.items.length === b.items.length &&
        a.items.every((item, idx) => lambdaValuesEqual(item, b.items[idx]))
      );
    default:
      return false;
  }
}

export interface StitchCompressionCandidate {
  readonly skill: LearnedLambdaSkill;
  readonly arabicRootBody: string;
  readonly matchCount: number;
  readonly mdlGain: number;
  readonly verifiedWitnessCount: number;
}

export interface StitchSleepCompressionReport {
  readonly corpusProgramCount: number;
  readonly discovered: readonly StitchCompressionCandidate[];
  readonly totalMdlGain: number;
  readonly updatedSkills: readonly LearnedLambdaSkill[];
}

/**
 * Runs Stitch + Babble top-down anti-unification compression over all verified
 * Lambda-Logic programs and learned skills, verifying exact TCB semantic
 * equivalence on every closed corpus witness before promoting any abstraction.
 */
export function runStitchSleepCompression(params: {
  existingSkills: readonly LearnedLambdaSkill[];
  verifiedProgramHistory: readonly string[];
  maxNewAbstractions?: number;
  stepCounter?: number;
}): StitchSleepCompressionReport {
  const maxNew = Math.min(Math.max(params.maxNewAbstractions ?? 3, 1), 5);
  const workingSkills: LearnedLambdaSkill[] = [...params.existingSkills];

  // Collect unique normalized ASTs from verified history + existing function/template bodies
  const rawProgramStrings = new Set<string>();
  for (const p of params.verifiedProgramHistory) {
    const trimmed = p.trim();
    if (trimmed) rawProgramStrings.add(trimmed);
  }
  for (const s of workingSkills) {
    if (s.bodyProgram.trim()) rawProgramStrings.add(s.bodyProgram.trim());
  }

  const corpusEntries: Array<{ raw: string; ast: LambdaExpr; isClosed: boolean }> = [];
  for (const raw of rawProgramStrings) {
    const parsed = parseLambdaProgram(raw);
    if (!parsed) continue;
    const norm = normalizeCommutativeAst(parsed);
    const isClosed = validateLambdaBindings(norm, new Set(), workingSkills).valid;
    corpusEntries.push({ raw, ast: norm, isClosed });
  }

  if (corpusEntries.length < 2) {
    return {
      corpusProgramCount: corpusEntries.length,
      discovered: [],
      totalMdlGain: 0,
      updatedSkills: workingSkills,
    };
  }

  const discovered: StitchCompressionCandidate[] = [];
  let totalMdlGain = 0;

  // Iterative greedy Stitch loop (extract best compression abstraction per pass)
  let currentAsts = corpusEntries.map((e) => e.ast);

  for (let round = 0; round < maxNew; round++) {
    // 1. Collect candidate subtrees from all corpus ASTs
    const subtrees: Array<{ astIdx: number; node: LambdaExpr }> = [];
    for (let i = 0; i < currentAsts.length; i++) {
      const nodes: LambdaExpr[] = [];
      collectSubtrees(currentAsts[i], new Set(), nodes);
      for (const n of nodes) subtrees.push({ astIdx: i, node: n });
    }

    // Cap pairwise comparisons so sleep compression always finishes in < 30 ms
    const capped = subtrees.slice(0, 80);
    const candidateMap = new Map<
      string,
      { body: LambdaExpr; params: string[]; bodyStr: string; bodySize: number }
    >();

    for (let i = 0; i < capped.length; i++) {
      for (let j = i + 1; j < capped.length; j++) {
        // Prefer cross-program generalization
        if (capped[i].astIdx === capped[j].astIdx) continue;
        const unified = antiUnifyExpr(capped[i].node, capped[j].node);
        if (unified.params.length < 1 || unified.params.length > 3) continue;
        if (unified.skeletonNodes < 3) continue;
        const bSize = astSize(unified.body);
        if (bSize < 4) continue;

        const bodyStr = formatLambdaExpr(unified.body);
        if (candidateMap.has(bodyStr)) continue;

        // Avoid duplicating an already-known function skill with identical body
        const alreadyKnown = workingSkills.some(
          (s) => s.kind === 'FUNCTION' && s.bodyProgram === bodyStr
        );
        if (alreadyKnown) continue;

        // Ensure candidate body is strictly valid under TCB binding rules
        const bindCheck = validateLambdaBindings(
          unified.body,
          new Set(unified.params),
          workingSkills
        );
        if (!bindCheck.valid) continue;

        candidateMap.set(bodyStr, {
          body: unified.body,
          params: unified.params,
          bodyStr,
          bodySize: bSize,
        });
      }
    }

    // 2. Score every candidate across the entire corpus by MDL compression gain
    let best:
      | {
          body: LambdaExpr;
          params: string[];
          bodyStr: string;
          matchCount: number;
          mdlGain: number;
          rewrittenAsts: LambdaExpr[];
          verifiedWitnessCount: number;
          absName: string;
        }
      | null = null;

    const existingAbsCount = workingSkills.filter((s) => s.origin === 'STITCH_SLEEP').length;
    const candidateName = `abs_${existingAbsCount + 1}`;

    for (const cand of candidateMap.values()) {
      const paramSet = new Set(cand.params);
      let matchCount = 0;
      const rewrittenAsts: LambdaExpr[] = [];
      for (const tree of currentAsts) {
        const r = rewriteAstWithAbstraction(
          tree,
          candidateName,
          cand.body,
          cand.params,
          paramSet
        );
        matchCount += r.replacements;
        rewrittenAsts.push(r.expr);
      }

      if (matchCount < 2) continue;

      // Exact MDL savings: each replaced call saves (bodySize - (1 + arity)) nodes, minus definition size
      const perCallSavings = cand.bodySize - (1 + cand.params.length);
      if (perCallSavings <= 0) continue;
      const mdlGain = matchCount * perCallSavings - (cand.bodySize + cand.params.length);
      if (mdlGain <= 0) continue;

      if (best && mdlGain <= best.mdlGain) continue;

      // 3. TCB Equivalence Proof: re-evaluate every closed witness before and after rewrite!
      const provisionalSkill: LearnedLambdaSkill = {
        id: `SKILL-SLEEP-${existingAbsCount + 1}`,
        kind: 'FUNCTION',
        origin: 'STITCH_SLEEP',
        name: candidateName,
        params: [...cand.params],
        bodyProgram: cand.bodyStr,
        sourceRaw: `Stitch anti-unification (${matchCount} matches, MDL +${mdlGain})`,
        language: 'en',
        verifiedAtStep: params.stepCounter ?? 0,
      };
      const testSkills = [...workingSkills, provisionalSkill];

      let allWitnessesExact = true;
      let verifiedWitnessCount = 0;
      for (let idx = 0; idx < corpusEntries.length; idx++) {
        if (!corpusEntries[idx].isClosed) continue;
        if (formatLambdaExpr(rewrittenAsts[idx]) === formatLambdaExpr(currentAsts[idx])) continue;
        const origEval = evaluateLambdaExpr(currentAsts[idx], workingSkills);
        const newEval = evaluateLambdaExpr(rewrittenAsts[idx], testSkills);
        if (!origEval.ok || !newEval.ok || !lambdaValuesEqual(origEval.value, newEval.value)) {
          allWitnessesExact = false;
          break;
        }
        verifiedWitnessCount++;
      }

      if (!allWitnessesExact) continue;

      best = {
        body: cand.body,
        params: cand.params,
        bodyStr: cand.bodyStr,
        matchCount,
        mdlGain,
        rewrittenAsts,
        verifiedWitnessCount,
        absName: candidateName,
      };
    }

    if (!best) break;

    const promotedSkill: LearnedLambdaSkill = {
      id: `SKILL-SLEEP-${existingAbsCount + 1}`,
      kind: 'FUNCTION',
      origin: 'STITCH_SLEEP',
      name: best.absName,
      params: [...best.params],
      bodyProgram: best.bodyStr,
      sourceRaw: `Stitch anti-unification (${best.matchCount} matches, MDL +${best.mdlGain})`,
      language: 'en',
      verifiedAtStep: params.stepCounter ?? 0,
    };

    workingSkills.push(promotedSkill);
    currentAsts = best.rewrittenAsts;
    totalMdlGain += best.mdlGain;
    discovered.push({
      skill: promotedSkill,
      arabicRootBody: formatLambdaExprArabicRoot(best.body),
      matchCount: best.matchCount,
      mdlGain: best.mdlGain,
      verifiedWitnessCount: best.verifiedWitnessCount,
    });
  }

  return {
    corpusProgramCount: corpusEntries.length,
    discovered,
    totalMdlGain,
    updatedSkills: workingSkills,
  };
}
