/**
 * craftSolvers.ts — Drop 4 exact solvers: LP, CPM scheduling, 2D nesting.
 *
 * Pure deterministic TypeScript. All proof-bearing arithmetic is exact
 * BigInt rational arithmetic (see exactAlgebraSolver); there is no
 * randomness and no floating-point pivoting anywhere in the LP simplex,
 * the CPM forward/backward passes, or the nesting geometry. Floats appear
 * only in the explicitly numeric `utilizationPercent` reporting field.
 * SVG coordinates are exact rationals rendered as rounded decimal strings
 * via BigInt scaling, never via float division.
 *
 * Every result carries `verified: false` (the user is the verifier) and
 * `exactMathVerified`, which is true only when an independently recomputed
 * exact certificate (LP primal/dual/strong-duality, Farkas witness, or
 * unbounded ray; CPM float/critical-chain consistency; nest overlap /
 * containment / count) checks out in exact rationals.
 *
 * Malformed input never throws: it returns status 'HALT' with haltReason.
 */

import {
  Rational,
  rational,
  parseRational,
  addRational,
  subRational,
  mulRational,
  divRational,
  cmpRational,
  rationalToString,
  R_ZERO,
  R_ONE,
  ExactHalt,
} from './exactAlgebraSolver';
import { sha256HexSync } from './craftBrainBridge';

// ---------------------------------------------------------------------------
// Shared exact helpers
// ---------------------------------------------------------------------------

const neg = (a: Rational): Rational => subRational(R_ZERO, a);
const isZero = (a: Rational): boolean => a.num === 0n;
const isPos = (a: Rational): boolean => a.num > 0n;
const isNeg = (a: Rational): boolean => a.num < 0n;
const rMin = (a: Rational, b: Rational): Rational => (cmpRational(a, b) <= 0 ? a : b);
const rMax = (a: Rational, b: Rational): Rational => (cmpRational(a, b) >= 0 ? a : b);
const dot = (a: Rational[], b: Rational[]): Rational =>
  a.reduce((acc, v, i) => addRational(acc, mulRational(v, b[i])), R_ZERO);

/** Parse a user-supplied exact number; anything else is a HALT. */
function parseValue(v: unknown, what: string): Rational {
  if (typeof v !== 'string' && typeof v !== 'number') {
    throw new ExactHalt(`${what} must be a string or number, got ${v === null ? 'null' : typeof v} (HALT)`);
  }
  if (typeof v === 'string') {
    if (v.length > 10000) throw new ExactHalt(`${what} is unreasonably long (HALT)`);
    const exp = v.match(/[eE](-?\d+)\s*$/);
    if (exp && Math.abs(Number(exp[1])) > 9999) {
      throw new ExactHalt(`${what} exponent out of exact range (HALT)`);
    }
  }
  try {
    return parseRational(v);
  } catch (e) {
    if (e instanceof ExactHalt) throw new ExactHalt(`${what}: ${e.message}`);
    throw e;
  }
}

function escapeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** Exact rational -> decimal string rounded half-up at `places`, BigInt only. */
function ratDecimal(r: Rational, places = 2): string {
  const scale = 10n ** BigInt(places);
  const negSign = r.num < 0n;
  const absNum = negSign ? -r.num : r.num;
  let q = (absNum * scale) / r.den;
  const rem = (absNum * scale) % r.den;
  if (2n * rem >= r.den) q += 1n;
  const intPart = q / scale;
  const fracPart = (q % scale).toString().padStart(places, '0').replace(/0+$/, '');
  const body = fracPart ? `${intPart}.${fracPart}` : `${intPart}`;
  return negSign && q !== 0n ? `-${body}` : body;
}

function proofOf(payload: unknown): string {
  return sha256HexSync(JSON.stringify(payload));
}

function haltMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  return `unexpected solver failure: ${String(e)} (HALT)`;
}

// ---------------------------------------------------------------------------
// 1) Exact LP — two-phase simplex, Bland's rule, BigInt rationals
// ---------------------------------------------------------------------------

export interface LpConstraintInput {
  name?: string;
  coeffs: Record<string, string | number> | Array<string | number>;
  op: '<=' | '>=' | '==';
  rhs: string | number;
}

export interface LpInput {
  sense?: 'max' | 'min' | 'maximize' | 'minimize';
  variables?: string[];
  objective: Record<string, string | number> | Array<string | number>;
  constraints: LpConstraintInput[];
}

export interface LpCertificate {
  primalFeasible: boolean;
  dualFeasible: boolean;
  strongDualityExact: boolean;
  primalObjective: string;
  dualObjective: string;
}

export interface LpResult {
  status: 'OPTIMAL' | 'INFEASIBLE' | 'UNBOUNDED' | 'HALT';
  sense: 'max' | 'min';
  variables?: Record<string, string>;
  objective?: string;
  shadowPrices?: Record<string, string>;
  iterations: number;
  certificate?: LpCertificate;
  ray?: Record<string, string>;
  witness?: string;
  haltReason?: string;
  proofSha256: string;
  exactMathVerified: boolean;
  verified: false;
}

type LpOp = '<=' | '>=' | '==';

interface LpRow {
  name: string;
  a: Rational[]; // original coefficients
  op: LpOp;
  b: Rational; // original rhs
  /** Normalized row = sign * original row, normalized rhs >= 0. */
  sign: 1 | -1;
  normOp: LpOp;
  normA: Rational[];
  normB: Rational;
}

const flipOp = (op: LpOp): LpOp => (op === '<=' ? '>=' : op === '>=' ? '<=' : '==');

function lpHalt(sense: 'max' | 'min', reason: string, iterations = 0): LpResult {
  const base = {
    status: 'HALT' as const,
    sense,
    iterations,
    haltReason: reason,
    exactMathVerified: false,
    verified: false as const,
  };
  return { ...base, proofSha256: proofOf(base) };
}

/** Independent exact certificate check against the ORIGINAL problem. */
function verifyLpCertificate(
  sense: 'max' | 'min',
  c: Rational[],
  rows: LpRow[],
  x: Rational[],
  y: Rational[], // shadow prices in original sense/op
): LpCertificate {
  const primalFeasible =
    x.every((v) => !isNeg(v)) &&
    rows.every((row) => {
      const lhs = dot(row.a, x);
      const cmp = cmpRational(lhs, row.b);
      return row.op === '<=' ? cmp <= 0 : row.op === '>=' ? cmp >= 0 : cmp === 0;
    });
  // Dual sign pattern: max -> y>=0 for <=, y<=0 for >=; min mirrored; == free.
  const signOk = rows.every((row, i) => {
    if (row.op === '==') return true;
    const wantNonNeg = sense === 'max' ? row.op === '<=' : row.op === '>=';
    return wantNonNeg ? !isNeg(y[i]) : !isPos(y[i]);
  });
  const aty = c.map((_, j) =>
    rows.reduce((acc, row, i) => addRational(acc, mulRational(row.a[j], y[i])), R_ZERO),
  );
  const dualIneqOk = aty.every((v, j) =>
    sense === 'max' ? cmpRational(v, c[j]) >= 0 : cmpRational(v, c[j]) <= 0,
  );
  const primalObjective = dot(c, x);
  const dualObjective = rows.reduce(
    (acc, row, i) => addRational(acc, mulRational(row.b, y[i])),
    R_ZERO,
  );
  return {
    primalFeasible,
    dualFeasible: signOk && dualIneqOk,
    strongDualityExact: cmpRational(primalObjective, dualObjective) === 0,
    primalObjective: rationalToString(primalObjective),
    dualObjective: rationalToString(dualObjective),
  };
}

/** Independent exact check of an unbounded ray against the ORIGINAL problem. */
function verifyLpRay(
  sense: 'max' | 'min',
  c: Rational[],
  rows: LpRow[],
  d: Rational[],
): boolean {
  if (!d.every((v) => !isNeg(v))) return false;
  const cd = dot(c, d);
  if (sense === 'max' ? !isPos(cd) : !isNeg(cd)) return false;
  return rows.every((row) => {
    const ad = dot(row.a, d);
    return row.op === '<=' ? !isPos(ad) : row.op === '>=' ? !isNeg(ad) : isZero(ad);
  });
}

/**
 * Independent exact check of a Farkas infeasibility witness y against the
 * ORIGINAL problem: y^T A >= 0 componentwise, y^T b < 0, with
 * y_i >= 0 for <= rows, y_i <= 0 for >= rows, free for == rows.
 */
function verifyFarkas(rows: LpRow[], n: number, y: Rational[]): boolean {
  const signOk = rows.every((row, i) =>
    row.op === '<=' ? !isNeg(y[i]) : row.op === '>=' ? !isPos(y[i]) : true,
  );
  if (!signOk) return false;
  for (let j = 0; j < n; j++) {
    const s = rows.reduce(
      (acc, row, i) => addRational(acc, mulRational(row.a[j], y[i])),
      R_ZERO,
    );
    if (isNeg(s)) return false;
  }
  const yb = rows.reduce((acc, row, i) => addRational(acc, mulRational(row.b, y[i])), R_ZERO);
  return isNeg(yb);
}

export function solveLpExact(input: LpInput): LpResult {
  let sense: 'max' | 'min' = 'max';
  let iterations = 0;
  try {
    if (!input || typeof input !== 'object') throw new ExactHalt('LP input must be an object (HALT)');
    const rawSense = input.sense ?? 'max';
    if (rawSense === 'max' || rawSense === 'maximize') sense = 'max';
    else if (rawSense === 'min' || rawSense === 'minimize') sense = 'min';
    else throw new ExactHalt(`unknown LP sense "${String(rawSense)}" (HALT)`);
    if (!Array.isArray(input.constraints)) throw new ExactHalt('LP constraints must be an array (HALT)');
    if (input.objective === null || typeof input.objective !== 'object') {
      throw new ExactHalt('LP objective must be a record or array (HALT)');
    }

    // --- variables & objective ---
    let varNames: string[];
    if (input.variables !== undefined) {
      if (!Array.isArray(input.variables) || input.variables.some((v) => typeof v !== 'string' || v === '')) {
        throw new ExactHalt('LP variables must be non-empty strings (HALT)');
      }
      varNames = [...input.variables];
      if (new Set(varNames).size !== varNames.length) {
        throw new ExactHalt('LP variable names must be unique (HALT)');
      }
    } else if (Array.isArray(input.objective)) {
      varNames = input.objective.map((_, i) => `x${i + 1}`);
    } else {
      varNames = Object.keys(input.objective);
    }
    const n = varNames.length;
    const varIndex = new Map(varNames.map((v, i) => [v, i]));

    const coeffsToArray = (
      coeffs: Record<string, string | number> | Array<string | number>,
      what: string,
    ): Rational[] => {
      if (Array.isArray(coeffs)) {
        if (coeffs.length !== n) {
          throw new ExactHalt(`${what} has ${coeffs.length} coefficients for ${n} variables (HALT)`);
        }
        return coeffs.map((v, i) => parseValue(v, `${what}[${i}]`));
      }
      if (!coeffs || typeof coeffs !== 'object') {
        throw new ExactHalt(`${what} must be a record or array (HALT)`);
      }
      const out = varNames.map(() => R_ZERO);
      for (const [k, v] of Object.entries(coeffs)) {
        const idx = varIndex.get(k);
        if (idx === undefined) throw new ExactHalt(`${what} references unknown variable "${k}" (HALT)`);
        out[idx] = parseValue(v, `${what}.${k}`);
      }
      return out;
    };

    const c = coeffsToArray(input.objective, 'objective');
    // Internal problem is always maximization.
    const cMax = sense === 'max' ? c : c.map(neg);

    // --- constraints, normalized to rhs >= 0 (flip tracked for shadow prices) ---
    const rows: LpRow[] = input.constraints.map((con, i) => {
      if (!con || typeof con !== 'object') throw new ExactHalt(`constraint ${i + 1} must be an object (HALT)`);
      if (con.op !== '<=' && con.op !== '>=' && con.op !== '==') {
        throw new ExactHalt(`constraint ${i + 1} has unknown op "${String(con.op)}" (HALT)`);
      }
      const name =
        con.name !== undefined ? String(con.name) : `c${i + 1}`;
      if (name === '') throw new ExactHalt(`constraint ${i + 1} has an empty name (HALT)`);
      const a = coeffsToArray(con.coeffs, `constraint "${name}" coeffs`);
      const b = parseValue(con.rhs, `constraint "${name}" rhs`);
      const sign: 1 | -1 = isNeg(b) ? -1 : 1;
      return {
        name,
        a,
        op: con.op,
        b,
        sign,
        normOp: sign === 1 ? con.op : flipOp(con.op),
        normA: sign === 1 ? a : a.map(neg),
        normB: sign === 1 ? b : neg(b),
      };
    });
    if (new Set(rows.map((r) => r.name)).size !== rows.length) {
      throw new ExactHalt('LP constraint names must be unique (HALT)');
    }
    const m = rows.length;

    // --- tableau columns: structural, then slack/surplus, then artificials ---
    type ColKind = 'structural' | 'slack' | 'surplus' | 'artificial';
    const colKind: ColKind[] = varNames.map(() => 'structural' as ColKind);
    const slackCol: (number | null)[] = rows.map(() => null); // slack or surplus col per row
    const artCol: (number | null)[] = rows.map(() => null);
    rows.forEach((row, i) => {
      if (row.normOp === '<=') {
        slackCol[i] = colKind.length;
        colKind.push('slack');
      } else if (row.normOp === '>=') {
        slackCol[i] = colKind.length;
        colKind.push('surplus');
      }
    });
    rows.forEach((row, i) => {
      if (row.normOp !== '<=') {
        artCol[i] = colKind.length;
        colKind.push('artificial');
      }
    });
    const N = colKind.length;

    // Tableau: sum_j T[i][j] * x_j = rhs[i], basis columns form identity.
    const T: Rational[][] = rows.map((row, i) => {
      const t = new Array<Rational>(N).fill(R_ZERO);
      row.normA.forEach((v, j) => (t[j] = v));
      if (slackCol[i] !== null) t[slackCol[i] as number] = row.normOp === '<=' ? R_ONE : neg(R_ONE);
      if (artCol[i] !== null) t[artCol[i] as number] = R_ONE;
      return t;
    });
    const rhs: Rational[] = rows.map((r) => r.normB);
    const basis: number[] = rows.map((row, i) =>
      row.normOp === '<=' ? (slackCol[i] as number) : (artCol[i] as number),
    );

    const pivot = (r: number, enter: number): void => {
      const piv = T[r][enter];
      if (isZero(piv)) throw new ExactHalt('internal: zero pivot (HALT)');
      if (cmpRational(piv, R_ONE) !== 0) {
        for (let j = 0; j < N; j++) if (!isZero(T[r][j])) T[r][j] = divRational(T[r][j], piv);
        rhs[r] = divRational(rhs[r], piv);
      }
      for (let i = 0; i < m; i++) {
        if (i === r) continue;
        const factor = T[i][enter];
        if (isZero(factor)) continue;
        for (let j = 0; j < N; j++) {
          if (!isZero(T[r][j])) T[i][j] = subRational(T[i][j], mulRational(factor, T[r][j]));
        }
        rhs[i] = subRational(rhs[i], mulRational(factor, rhs[r]));
        T[i][enter] = R_ZERO;
      }
      T[r][enter] = R_ONE;
      basis[r] = enter;
      iterations++;
      if (iterations > 200000) throw new ExactHalt('LP iteration cap exceeded (HALT)');
    };

    const reducedCosts = (cost: Rational[]): Rational[] => {
      const rc = [...cost];
      for (let i = 0; i < m; i++) {
        const cb = cost[basis[i]];
        if (isZero(cb)) continue;
        for (let j = 0; j < N; j++) {
          if (!isZero(T[i][j])) rc[j] = subRational(rc[j], mulRational(cb, T[i][j]));
        }
      }
      return rc;
    };

    /**
     * Bland's rule maximization over the current tableau.
     * Entering: smallest index with positive reduced cost.
     * Leaving: minimum ratio, ties broken by smallest basis index.
     * Returns the entering column if unbounded, else null at optimality.
     */
    const runSimplex = (cost: Rational[], forbidden: Set<number>): number | null => {
      for (;;) {
        const rc = reducedCosts(cost);
        const inBasis = new Set(basis);
        let enter = -1;
        for (let j = 0; j < N; j++) {
          if (!inBasis.has(j) && !forbidden.has(j) && isPos(rc[j])) {
            enter = j;
            break;
          }
        }
        if (enter === -1) return null;
        let leave = -1;
        let bestRatio: Rational | null = null;
        for (let i = 0; i < m; i++) {
          if (!isPos(T[i][enter])) continue;
          const ratio = divRational(rhs[i], T[i][enter]);
          if (
            bestRatio === null ||
            cmpRational(ratio, bestRatio) < 0 ||
            (cmpRational(ratio, bestRatio) === 0 && basis[i] < basis[leave])
          ) {
            bestRatio = ratio;
            leave = i;
          }
        }
        if (leave === -1) return enter; // unbounded direction
        pivot(leave, enter);
      }
    };

    const artificialCols = new Set(colKind.flatMap((k, j) => (k === 'artificial' ? [j] : [])));

    // --- Phase 1: maximize -(sum of artificials) ---
    if (artificialCols.size > 0) {
      const cost1 = colKind.map((k) => (k === 'artificial' ? neg(R_ONE) : R_ZERO));
      const unbounded1 = runSimplex(cost1, new Set());
      if (unbounded1 !== null) throw new ExactHalt('internal: phase 1 unbounded (HALT)');
      const phase1Value = basis.reduce(
        (acc, bcol, i) => addRational(acc, mulRational(cost1[bcol], rhs[i])),
        R_ZERO,
      );
      if (isNeg(phase1Value)) {
        // Farkas witness from phase-1 dual multipliers pi (normalized rows):
        // rc_j = cost1_j - pi^T A_j, so pi is read off slack/surplus/artificial
        // columns; y_i = sign_i * pi_i maps back to the original rows.
        const rc = reducedCosts(cost1);
        const y = rows.map((row, i) => {
          let pi: Rational;
          if (row.normOp === '<=') pi = neg(rc[slackCol[i] as number]);
          else if (row.normOp === '>=') pi = rc[slackCol[i] as number];
          else pi = subRational(neg(R_ONE), rc[artCol[i] as number]);
          return row.sign === 1 ? pi : neg(pi);
        });
        const yb = rows.reduce((acc, row, i) => addRational(acc, mulRational(row.b, y[i])), R_ZERO);
        const witness =
          `Farkas y=(${rows.map((row, i) => `${row.name}:${rationalToString(y[i])}`).join(', ')}) ` +
          `with y^T A >= 0, y^T b = ${rationalToString(yb)} < 0, ` +
          `y>=0 on <= rows, y<=0 on >= rows`;
        const base = {
          status: 'INFEASIBLE' as const,
          sense,
          iterations,
          witness,
          exactMathVerified: verifyFarkas(rows, n, y),
          verified: false as const,
        };
        return { ...base, proofSha256: proofOf(base) };
      }
      // Drive any remaining (zero-valued) artificials out of the basis.
      for (let i = 0; i < m; i++) {
        if (colKind[basis[i]] !== 'artificial') continue;
        let enter = -1;
        for (let j = 0; j < N; j++) {
          if (colKind[j] !== 'artificial' && !isZero(T[i][j])) {
            enter = j;
            break;
          }
        }
        // No such column: the row is redundant (0 = 0 in structural/slack
        // variables); the artificial stays basic at zero and can never move,
        // because every entering column has a zero in this row.
        if (enter !== -1) pivot(i, enter);
      }
    }

    // --- Phase 2: maximize cMax, artificials forbidden from re-entering ---
    const cost2 = colKind.map((k, j) => (k === 'structural' ? cMax[j] : R_ZERO));
    const unboundedEnter = runSimplex(cost2, artificialCols);

    const currentX = (): Rational[] => {
      const x = varNames.map(() => R_ZERO);
      basis.forEach((bcol, i) => {
        if (bcol < n) x[bcol] = rhs[i];
      });
      return x;
    };

    if (unboundedEnter !== null) {
      const d = varNames.map(() => R_ZERO);
      if (unboundedEnter < n) d[unboundedEnter] = R_ONE;
      basis.forEach((bcol, i) => {
        if (bcol < n) d[bcol] = subRational(d[bcol], T[i][unboundedEnter]);
      });
      const x = currentX();
      const base = {
        status: 'UNBOUNDED' as const,
        sense,
        variables: Object.fromEntries(varNames.map((v, j) => [v, rationalToString(x[j])])),
        iterations,
        ray: Object.fromEntries(varNames.map((v, j) => [v, rationalToString(d[j])])),
        witness:
          `ray d=(${varNames.map((v, j) => `${v}:${rationalToString(d[j])}`).join(', ')}) ` +
          `with c^T d = ${rationalToString(dot(c, d))} (${sense === 'max' ? '> 0' : '< 0'})`,
        exactMathVerified: verifyLpRay(sense, c, rows, d),
        verified: false as const,
      };
      return { ...base, proofSha256: proofOf(base) };
    }

    // --- Optimal: read x and shadow prices off the final tableau ---
    const x = currentX();
    const rc = reducedCosts(cost2);
    // pi_i: dual multiplier of normalized row i in the max problem, via
    // rc_j = cost2_j - pi^T A_j on the row's slack/surplus/artificial column.
    // y_i = sign_i * pi_i is the max-problem dual for the original row;
    // for a min problem the shadow price negates with the objective.
    const y = rows.map((row, i) => {
      let pi: Rational;
      if (row.normOp === '<=') pi = neg(rc[slackCol[i] as number]);
      else if (row.normOp === '>=') pi = rc[slackCol[i] as number];
      else pi = neg(rc[artCol[i] as number]);
      const yMax = row.sign === 1 ? pi : neg(pi);
      return sense === 'max' ? yMax : neg(yMax);
    });
    const certificate = verifyLpCertificate(sense, c, rows, x, y);
    const base = {
      status: 'OPTIMAL' as const,
      sense,
      variables: Object.fromEntries(varNames.map((v, j) => [v, rationalToString(x[j])])),
      objective: rationalToString(dot(c, x)),
      shadowPrices: Object.fromEntries(rows.map((row, i) => [row.name, rationalToString(y[i])])),
      iterations,
      certificate,
      exactMathVerified:
        certificate.primalFeasible && certificate.dualFeasible && certificate.strongDualityExact,
      verified: false as const,
    };
    return { ...base, proofSha256: proofOf(base) };
  } catch (e) {
    return lpHalt(sense, haltMessage(e), iterations);
  }
}

// ---------------------------------------------------------------------------
// 2) Exact CPM scheduling
// ---------------------------------------------------------------------------

export interface CpmTaskInput {
  id: string;
  label?: string;
  duration: number | string;
  deps?: string[];
  resource?: number;
}

export interface CpmInput {
  tasks: CpmTaskInput[];
  deadline?: number | string;
  unit?: string;
}

export interface CpmTaskResult {
  id: string;
  label: string;
  duration: string;
  es: string;
  ef: string;
  ls: string;
  lf: string;
  totalFloat: string;
  freeFloat: string;
  critical: boolean;
  deps: string[];
}

export interface CpmResult {
  status: 'OK' | 'HALT';
  unit: string;
  tasks: CpmTaskResult[];
  makespan: string;
  criticalPath: string[];
  deadlineCheck?: { deadline: string; slack: string; status: 'ON_TIME' | 'OVERDUE' };
  ganttSvg: string;
  haltReason?: string;
  cycle?: string[];
  proofSha256: string;
  exactMathVerified: boolean;
  verified: false;
}

function cpmHalt(unit: string, reason: string, cycle?: string[]): CpmResult {
  const base = {
    status: 'HALT' as const,
    unit,
    tasks: [] as CpmTaskResult[],
    makespan: '0',
    criticalPath: [] as string[],
    ganttSvg: '',
    haltReason: reason,
    ...(cycle ? { cycle } : {}),
    exactMathVerified: false,
    verified: false as const,
  };
  return { ...base, proofSha256: proofOf(base) };
}

export function solveCpmSchedule(input: CpmInput): CpmResult {
  const unit = typeof input?.unit === 'string' && input.unit !== '' ? input.unit : 'days';
  try {
    if (!input || typeof input !== 'object') throw new ExactHalt('CPM input must be an object (HALT)');
    if (!Array.isArray(input.tasks)) throw new ExactHalt('CPM tasks must be an array (HALT)');

    interface Task {
      id: string;
      label: string;
      duration: Rational;
      deps: string[];
      inputIndex: number;
    }
    const tasks: Task[] = [];
    const byId = new Map<string, Task>();
    input.tasks.forEach((t, i) => {
      if (!t || typeof t !== 'object') throw new ExactHalt(`task ${i + 1} must be an object (HALT)`);
      if (typeof t.id !== 'string' || t.id === '') {
        throw new ExactHalt(`task ${i + 1} must have a non-empty string id (HALT)`);
      }
      if (byId.has(t.id)) throw new ExactHalt(`duplicate task id "${t.id}" (HALT)`);
      const duration = parseValue(t.duration, `task "${t.id}" duration`);
      if (isNeg(duration)) throw new ExactHalt(`task "${t.id}" has negative duration (HALT)`);
      const depsRaw = t.deps ?? [];
      if (!Array.isArray(depsRaw) || depsRaw.some((d) => typeof d !== 'string')) {
        throw new ExactHalt(`task "${t.id}" deps must be an array of strings (HALT)`);
      }
      const task: Task = {
        id: t.id,
        label: typeof t.label === 'string' && t.label !== '' ? t.label : t.id,
        duration,
        deps: [...new Set(depsRaw)],
        inputIndex: i,
      };
      tasks.push(task);
      byId.set(t.id, task);
    });
    for (const t of tasks) {
      for (const d of t.deps) {
        if (!byId.has(d)) throw new ExactHalt(`task "${t.id}" depends on unknown task "${d}" (HALT)`);
      }
    }
    const deadline =
      input.deadline !== undefined ? parseValue(input.deadline, 'deadline') : null;

    // Kahn topological sort; ready set drained smallest-id first (deterministic).
    const successors = new Map<string, string[]>(tasks.map((t) => [t.id, []]));
    const indegree = new Map<string, number>(tasks.map((t) => [t.id, t.deps.length]));
    for (const t of tasks) for (const d of t.deps) successors.get(d)!.push(t.id);
    for (const list of successors.values()) list.sort();

    const ready = tasks.filter((t) => t.deps.length === 0).map((t) => t.id).sort();
    const topo: string[] = [];
    while (ready.length > 0) {
      const id = ready.shift() as string;
      topo.push(id);
      for (const s of successors.get(id)!) {
        const deg = indegree.get(s)! - 1;
        indegree.set(s, deg);
        if (deg === 0) {
          // insert keeping `ready` sorted
          let k = ready.length;
          while (k > 0 && ready[k - 1] > s) k--;
          ready.splice(k, 0, s);
        }
      }
    }
    if (topo.length !== tasks.length) {
      // Extract one concrete cycle from the unscheduled remainder (DFS, sorted).
      const remaining = new Set(tasks.map((t) => t.id).filter((id) => !topo.includes(id)));
      const state = new Map<string, 'visiting' | 'done'>();
      const stack: string[] = [];
      let cycle: string[] = [...remaining].sort();
      const dfs = (id: string): boolean => {
        state.set(id, 'visiting');
        stack.push(id);
        for (const d of [...byId.get(id)!.deps].sort()) {
          if (!remaining.has(d)) continue;
          if (state.get(d) === 'visiting') {
            cycle = [...stack.slice(stack.indexOf(d)), d];
            return true;
          }
          if (!state.has(d) && dfs(d)) return true;
        }
        stack.pop();
        state.set(id, 'done');
        return false;
      };
      for (const id of [...remaining].sort()) {
        if (!state.has(id) && dfs(id)) break;
      }
      return cpmHalt(unit, `dependency cycle detected: ${cycle.join(' -> ')} (HALT)`, cycle);
    }

    // Forward pass.
    const es = new Map<string, Rational>();
    const ef = new Map<string, Rational>();
    for (const id of topo) {
      const t = byId.get(id)!;
      const start = t.deps.reduce((acc, d) => rMax(acc, ef.get(d)!), R_ZERO);
      es.set(id, start);
      ef.set(id, addRational(start, t.duration));
    }
    const makespan = tasks.reduce((acc, t) => rMax(acc, ef.get(t.id)!), R_ZERO);

    // Backward pass (floats measured against makespan, not the deadline).
    const lf = new Map<string, Rational>();
    const ls = new Map<string, Rational>();
    for (let k = topo.length - 1; k >= 0; k--) {
      const id = topo[k];
      const t = byId.get(id)!;
      const succ = successors.get(id)!;
      const finish = succ.length === 0
        ? makespan
        : succ.reduce((acc, s) => rMin(acc, ls.get(s)!), ls.get(succ[0])!);
      lf.set(id, finish);
      ls.set(id, subRational(finish, t.duration));
    }

    const taskResults: CpmTaskResult[] = tasks.map((t) => {
      const totalFloat = subRational(ls.get(t.id)!, es.get(t.id)!);
      const succ = successors.get(t.id)!;
      const freeFloat = subRational(
        succ.length === 0
          ? makespan
          : succ.reduce((acc, s) => rMin(acc, es.get(s)!), es.get(succ[0])!),
        ef.get(t.id)!,
      );
      return {
        id: t.id,
        label: t.label,
        duration: rationalToString(t.duration),
        es: rationalToString(es.get(t.id)!),
        ef: rationalToString(ef.get(t.id)!),
        ls: rationalToString(ls.get(t.id)!),
        lf: rationalToString(lf.get(t.id)!),
        totalFloat: rationalToString(totalFloat),
        freeFloat: rationalToString(freeFloat),
        critical: isZero(totalFloat),
        deps: [...t.deps],
      };
    });
    // All zero-total-float tasks, in topological order.
    const criticalPath = topo.filter((id) =>
      isZero(subRational(ls.get(id)!, es.get(id)!)),
    );

    // Exact verification, recomputed from scratch: floats non-negative,
    // ES/EF/LS/LF internally consistent, and a chain of critical tasks
    // linked finish-to-start sums exactly to the makespan. (With parallel
    // critical branches the zero-float set sums to more than the makespan,
    // so the chain — not the set — is the exact identity to check.)
    let verifiedMath = taskResults.every(
      (t) => !isNeg(parseRational(t.totalFloat)) && !isNeg(parseRational(t.freeFloat)),
    );
    if (verifiedMath) {
      // Longest critical chain ending at each task (DP over topo order).
      const chain = new Map<string, Rational>();
      let bestChain = R_ZERO;
      for (const id of topo) {
        const t = byId.get(id)!;
        if (!isZero(subRational(ls.get(id)!, es.get(id)!))) continue;
        let best = t.duration;
        for (const d of t.deps) {
          const prev = chain.get(d);
          if (prev !== undefined && cmpRational(ef.get(d)!, es.get(id)!) === 0) {
            best = rMax(best, addRational(prev, t.duration));
          }
        }
        chain.set(id, best);
        bestChain = rMax(bestChain, best);
      }
      verifiedMath = cmpRational(bestChain, makespan) === 0;
    }

    const deadlineCheck = deadline
      ? {
          deadline: rationalToString(deadline),
          slack: rationalToString(subRational(deadline, makespan)),
          status: (cmpRational(makespan, deadline) <= 0 ? 'ON_TIME' : 'OVERDUE') as
            | 'ON_TIME'
            | 'OVERDUE',
        }
      : undefined;

    // --- Deterministic Gantt SVG (exact-rational coordinates) ---
    const labelW = 150;
    const plotW = 560;
    const rowH = 24;
    const top = 34;
    const scaleDen = isZero(makespan) && (!deadline || isZero(deadline))
      ? R_ONE
      : rMax(makespan, deadline ?? R_ZERO);
    const xOf = (v: Rational): string =>
      ratDecimal(addRational(rational(labelW), divRational(mulRational(v, rational(plotW)), scaleDen)));
    const wOf = (v: Rational): string =>
      ratDecimal(divRational(mulRational(v, rational(plotW)), scaleDen));
    const height = top + topo.length * rowH + 26;
    const parts: string[] = [
      `<svg xmlns="http://www.w3.org/2000/svg" width="${labelW + plotW + 96}" height="${height}" viewBox="0 0 ${labelW + plotW + 96} ${height}" font-family="sans-serif" font-size="11">`,
      `<rect x="0" y="0" width="${labelW + plotW + 96}" height="${height}" fill="#ffffff"/>`,
      `<text x="8" y="20" font-size="13" font-weight="bold">CPM schedule — makespan ${escapeXml(rationalToString(makespan))} ${escapeXml(unit)}</text>`,
    ];
    topo.forEach((id, row) => {
      const t = byId.get(id)!;
      const y = top + row * rowH;
      const critical = isZero(subRational(ls.get(id)!, es.get(id)!));
      parts.push(
        `<text x="8" y="${y + 15}">${escapeXml(t.label)}</text>`,
      );
      // Total-float whisker: EF .. LF.
      if (cmpRational(lf.get(id)!, ef.get(id)!) > 0) {
        parts.push(
          `<line x1="${xOf(ef.get(id)!)}" y1="${y + 10}" x2="${xOf(lf.get(id)!)}" y2="${y + 10}" stroke="#9aa3ad" stroke-width="2" stroke-dasharray="3 2"/>`,
          `<line x1="${xOf(lf.get(id)!)}" y1="${y + 5}" x2="${xOf(lf.get(id)!)}" y2="${y + 15}" stroke="#9aa3ad" stroke-width="2"/>`,
        );
      }
      const barW = isZero(t.duration) ? '2' : wOf(t.duration);
      parts.push(
        `<rect x="${xOf(es.get(id)!)}" y="${y + 3}" width="${barW}" height="14" fill="${critical ? '#c0392b' : '#3a6ea5'}" rx="2"/>`,
        `<text x="${ratDecimal(addRational(parseRational(xOf(ef.get(id)!)), rational(4)))}" y="${y + 15}" fill="#555555">${escapeXml(rationalToString(es.get(id)!))}–${escapeXml(rationalToString(ef.get(id)!))}${critical ? ' ★' : ''}</text>`,
      );
    });
    if (deadline) {
      parts.push(
        `<line x1="${xOf(deadline)}" y1="${top - 6}" x2="${xOf(deadline)}" y2="${top + topo.length * rowH}" stroke="#c0392b" stroke-width="1.5" stroke-dasharray="5 3"/>`,
        `<text x="${xOf(deadline)}" y="${top + topo.length * rowH + 16}" fill="#c0392b" text-anchor="middle">deadline ${escapeXml(rationalToString(deadline))}</text>`,
      );
    }
    parts.push('</svg>');

    const base = {
      status: 'OK' as const,
      unit,
      tasks: taskResults,
      makespan: rationalToString(makespan),
      criticalPath,
      ...(deadlineCheck ? { deadlineCheck } : {}),
      ganttSvg: parts.join('\n'),
      exactMathVerified: verifiedMath,
      verified: false as const,
    };
    return { ...base, proofSha256: proofOf(base) };
  } catch (e) {
    return cpmHalt(unit, haltMessage(e));
  }
}

// ---------------------------------------------------------------------------
// 3) Exact 2D nesting — deterministic MaxRects (BSSF / BLSF / BAF)
// ---------------------------------------------------------------------------

export interface NestPartInput {
  id: string;
  width: number | string;
  height: number | string;
  qty?: number;
  allowRotate?: boolean;
}

export interface NestInput {
  sheet: { width: number | string; height: number | string; kerf?: number | string };
  parts: NestPartInput[];
}

export interface NestPlacement {
  partId: string;
  sheet: number;
  x: string;
  y: string;
  width: string;
  height: string;
  rotated: boolean;
}

export interface NestCertificate {
  noOverlap: boolean;
  contained: boolean;
  countOk: boolean;
  exact: boolean;
}

export interface NestResult {
  status: 'OK' | 'HALT';
  sheets: number;
  placements: NestPlacement[];
  utilization: string;
  utilizationPercent: number;
  wasteArea: string;
  partArea: string;
  certificate: NestCertificate;
  cutPlanSvg: string;
  heuristic: string;
  haltReason?: string;
  proofSha256: string;
  exactMathVerified: boolean;
  verified: false;
}

function nestHalt(reason: string): NestResult {
  const base = {
    status: 'HALT' as const,
    sheets: 0,
    placements: [] as NestPlacement[],
    utilization: '0',
    utilizationPercent: 0,
    wasteArea: '0',
    partArea: '0',
    certificate: { noOverlap: false, contained: false, countOk: false, exact: false },
    cutPlanSvg: '',
    heuristic: '',
    haltReason: reason,
    exactMathVerified: false,
    verified: false as const,
  };
  return { ...base, proofSha256: proofOf(base) };
}

interface Rect {
  x: Rational;
  y: Rational;
  w: Rational;
  h: Rational;
}

interface ExpandedPart {
  partId: string;
  w: Rational;
  h: Rational;
  allowRotate: boolean;
  entryIndex: number;
  copyIndex: number;
}

interface PlacedRect {
  part: ExpandedPart;
  sheet: number;
  x: Rational;
  y: Rational;
  w: Rational; // as placed (actual, kerf not included)
  h: Rational;
  rotated: boolean;
}

type Heuristic = 'BSSF' | 'BLSF' | 'BAF';
const HEURISTICS: Heuristic[] = ['BSSF', 'BLSF', 'BAF'];

export function solveNest2d(input: NestInput): NestResult {
  try {
    if (!input || typeof input !== 'object') throw new ExactHalt('nest input must be an object (HALT)');
    if (!input.sheet || typeof input.sheet !== 'object') {
      throw new ExactHalt('nest sheet must be an object (HALT)');
    }
    if (!Array.isArray(input.parts)) throw new ExactHalt('nest parts must be an array (HALT)');
    const W = parseValue(input.sheet.width, 'sheet width');
    const H = parseValue(input.sheet.height, 'sheet height');
    const kerf = input.sheet.kerf !== undefined ? parseValue(input.sheet.kerf, 'kerf') : R_ZERO;
    if (!isPos(W) || !isPos(H)) throw new ExactHalt('sheet dimensions must be positive (HALT)');
    if (isNeg(kerf)) throw new ExactHalt('kerf must be non-negative (HALT)');

    const expanded: ExpandedPart[] = [];
    input.parts.forEach((p, entryIndex) => {
      if (!p || typeof p !== 'object') throw new ExactHalt(`part ${entryIndex + 1} must be an object (HALT)`);
      if (typeof p.id !== 'string' || p.id === '') {
        throw new ExactHalt(`part ${entryIndex + 1} must have a non-empty string id (HALT)`);
      }
      const w = parseValue(p.width, `part "${p.id}" width`);
      const h = parseValue(p.height, `part "${p.id}" height`);
      if (!isPos(w) || !isPos(h)) {
        throw new ExactHalt(`part "${p.id}" dimensions must be positive (HALT)`);
      }
      const qty = p.qty ?? 1;
      if (typeof qty !== 'number' || !Number.isInteger(qty) || qty < 1) {
        throw new ExactHalt(`part "${p.id}" qty must be a positive integer (HALT)`);
      }
      const allowRotate = p.allowRotate === true;
      const fits =
        (cmpRational(w, W) <= 0 && cmpRational(h, H) <= 0) ||
        (allowRotate && cmpRational(h, W) <= 0 && cmpRational(w, H) <= 0);
      if (!fits) {
        throw new ExactHalt(
          `part "${p.id}" (${rationalToString(w)}x${rationalToString(h)}) cannot fit one sheet ` +
            `${rationalToString(W)}x${rationalToString(H)}${allowRotate ? ' even rotated' : ''} (HALT)`,
        );
      }
      for (let copyIndex = 0; copyIndex < qty; copyIndex++) {
        expanded.push({ partId: p.id, w, h, allowRotate, entryIndex, copyIndex });
      }
    });
    if (expanded.length > 20000) throw new ExactHalt('too many part copies to nest exactly (HALT)');

    // Deterministic order: area desc, then id, then entry, then copy index.
    const ordered = [...expanded].sort((a, b) => {
      const byArea = cmpRational(mulRational(b.w, b.h), mulRational(a.w, a.h));
      if (byArea !== 0) return byArea;
      if (a.partId !== b.partId) return a.partId < b.partId ? -1 : 1;
      if (a.entryIndex !== b.entryIndex) return a.entryIndex - b.entryIndex;
      return a.copyIndex - b.copyIndex;
    });

    // Kerf model: place the kerf-inflated rect (w+kerf) x (h+kerf) inside a
    // virtual sheet (W+kerf) x (H+kerf). Inflated rects never overlap, so
    // actual rects keep a >= kerf gap; inflated containment in the virtual
    // sheet is exactly actual containment in [0,W] x [0,H].
    const VW = addRational(W, kerf);
    const VH = addRational(H, kerf);

    const intersects = (a: Rect, b: Rect): boolean =>
      cmpRational(a.x, addRational(b.x, b.w)) < 0 &&
      cmpRational(b.x, addRational(a.x, a.w)) < 0 &&
      cmpRational(a.y, addRational(b.y, b.h)) < 0 &&
      cmpRational(b.y, addRational(a.y, a.h)) < 0;

    const containsRect = (outer: Rect, inner: Rect): boolean =>
      cmpRational(inner.x, outer.x) >= 0 &&
      cmpRational(inner.y, outer.y) >= 0 &&
      cmpRational(addRational(inner.x, inner.w), addRational(outer.x, outer.w)) <= 0 &&
      cmpRational(addRational(inner.y, inner.h), addRational(outer.y, outer.h)) <= 0;

    /** MaxRects split: cut `placed` out of every free rect it intersects. */
    const splitFree = (free: Rect[], placed: Rect): Rect[] => {
      const out: Rect[] = [];
      for (const f of free) {
        if (!intersects(f, placed)) {
          out.push(f);
          continue;
        }
        const fx2 = addRational(f.x, f.w);
        const fy2 = addRational(f.y, f.h);
        const px2 = addRational(placed.x, placed.w);
        const py2 = addRational(placed.y, placed.h);
        if (cmpRational(placed.x, f.x) > 0) {
          out.push({ x: f.x, y: f.y, w: subRational(placed.x, f.x), h: f.h });
        }
        if (cmpRational(px2, fx2) < 0) {
          out.push({ x: px2, y: f.y, w: subRational(fx2, px2), h: f.h });
        }
        if (cmpRational(placed.y, f.y) > 0) {
          out.push({ x: f.x, y: f.y, w: f.w, h: subRational(placed.y, f.y) });
        }
        if (cmpRational(py2, fy2) < 0) {
          out.push({ x: f.x, y: py2, w: f.w, h: subRational(fy2, py2) });
        }
      }
      // Prune free rects contained in another (keep the first of equals).
      return out.filter(
        (r, i) => isPos(r.w) && isPos(r.h) && !out.some((o, j) => j !== i && containsRect(o, r) && (j < i || !containsRect(r, o))),
      );
    };

    interface Candidate {
      sheet: number;
      freeIndex: number;
      x: Rational;
      y: Rational;
      pw: Rational; // inflated placed width
      ph: Rational;
      rotated: boolean;
      score: Rational[]; // lexicographic, smaller is better
    }

    const runHeuristic = (heuristic: Heuristic): { sheets: number; placed: PlacedRect[] } => {
      const sheetFree: Rect[][] = [];
      const placed: PlacedRect[] = [];
      const orientations = (part: ExpandedPart): Array<{ pw: Rational; ph: Rational; rotated: boolean }> => {
        const list = [{ pw: addRational(part.w, kerf), ph: addRational(part.h, kerf), rotated: false }];
        if (part.allowRotate && cmpRational(part.w, part.h) !== 0) {
          list.push({ pw: addRational(part.h, kerf), ph: addRational(part.w, kerf), rotated: true });
        }
        return list;
      };
      for (const part of ordered) {
        let best: Candidate | null = null;
        const consider = (cand: Candidate): void => {
          if (best === null) {
            best = cand;
            return;
          }
          const b: Candidate = best;
          for (let k = 0; k < cand.score.length; k++) {
            const cmp = cmpRational(cand.score[k], b.score[k]);
            if (cmp < 0) {
              best = cand;
              return;
            }
            if (cmp > 0) return;
          }
          // Deterministic tie-breaks: earlier sheet, lower y, lower x,
          // unrotated first, earlier free rect.
          if (cand.sheet !== b.sheet) {
            if (cand.sheet < b.sheet) best = cand;
            return;
          }
          const cy = cmpRational(cand.y, b.y);
          if (cy !== 0) {
            if (cy < 0) best = cand;
            return;
          }
          const cx = cmpRational(cand.x, b.x);
          if (cx !== 0) {
            if (cx < 0) best = cand;
            return;
          }
          if (cand.rotated !== b.rotated) {
            if (!cand.rotated) best = cand;
            return;
          }
          if (cand.freeIndex < b.freeIndex) best = cand;
        };

        sheetFree.forEach((free, sheetIdx) => {
          free.forEach((f, freeIndex) => {
            for (const o of orientations(part)) {
              if (cmpRational(o.pw, f.w) > 0 || cmpRational(o.ph, f.h) > 0) continue;
              const leftoverW = subRational(f.w, o.pw);
              const leftoverH = subRational(f.h, o.ph);
              const shortSide = rMin(leftoverW, leftoverH);
              const longSide = rMax(leftoverW, leftoverH);
              const areaFit = subRational(mulRational(f.w, f.h), mulRational(o.pw, o.ph));
              const score =
                heuristic === 'BSSF'
                  ? [shortSide, longSide, areaFit]
                  : heuristic === 'BLSF'
                    ? [longSide, shortSide, areaFit]
                    : [areaFit, shortSide, longSide];
              consider({
                sheet: sheetIdx,
                freeIndex,
                x: f.x,
                y: f.y,
                pw: o.pw,
                ph: o.ph,
                rotated: o.rotated,
                score,
              });
            }
          });
        });

        if (best === null) {
          // Open a new sheet; the part is known to fit one sheet.
          sheetFree.push([{ x: R_ZERO, y: R_ZERO, w: VW, h: VH }]);
          const sheetIdx = sheetFree.length - 1;
          // Prefer unrotated on a fresh sheet if it fits, else rotated.
          const o = orientations(part).find(
            (cand) => cmpRational(cand.pw, VW) <= 0 && cmpRational(cand.ph, VH) <= 0,
          )!;
          best = {
            sheet: sheetIdx,
            freeIndex: 0,
            x: R_ZERO,
            y: R_ZERO,
            pw: o.pw,
            ph: o.ph,
            rotated: o.rotated,
            score: [],
          };
        }
        const chosen: Candidate = best;
        const inflated: Rect = { x: chosen.x, y: chosen.y, w: chosen.pw, h: chosen.ph };
        sheetFree[chosen.sheet] = splitFree(sheetFree[chosen.sheet], inflated);
        placed.push({
          part,
          sheet: chosen.sheet,
          x: chosen.x,
          y: chosen.y,
          w: chosen.rotated ? part.h : part.w,
          h: chosen.rotated ? part.w : part.h,
          rotated: chosen.rotated,
        });
      }
      return { sheets: sheetFree.length, placed };
    };

    const partArea = expanded.reduce(
      (acc, p) => addRational(acc, mulRational(p.w, p.h)),
      R_ZERO,
    );
    const sheetArea = mulRational(W, H);

    // Pick fewest sheets, then highest utilization, then BSSF < BLSF < BAF.
    let winner: { heuristic: Heuristic; sheets: number; placed: PlacedRect[] } | null = null;
    for (const heuristic of HEURISTICS) {
      const run = runHeuristic(heuristic);
      if (winner === null || run.sheets < winner.sheets) {
        winner = { heuristic, ...run };
      }
      // Utilization is partArea / (sheets * sheetArea): equal sheets means
      // equal utilization, so the earlier heuristic in HEURISTICS order wins.
    }
    const { heuristic, sheets, placed } = winner!;

    const utilization =
      sheets === 0 ? R_ZERO : divRational(partArea, mulRational(rational(sheets), sheetArea));
    const wasteArea = subRational(mulRational(rational(sheets), sheetArea), partArea);
    const utilizationPercent = Number(ratDecimal(mulRational(utilization, rational(100)), 6));

    // --- Independent exact certificate ---
    const contained = placed.every(
      (p) =>
        !isNeg(p.x) &&
        !isNeg(p.y) &&
        cmpRational(addRational(p.x, p.w), W) <= 0 &&
        cmpRational(addRational(p.y, p.h), H) <= 0 &&
        p.sheet >= 0 &&
        p.sheet < sheets,
    );
    let noOverlap = true;
    for (let i = 0; i < placed.length && noOverlap; i++) {
      for (let j = i + 1; j < placed.length; j++) {
        const a = placed[i];
        const b = placed[j];
        if (a.sheet !== b.sheet) continue;
        const aInf: Rect = { x: a.x, y: a.y, w: addRational(a.w, kerf), h: addRational(a.h, kerf) };
        const bInf: Rect = { x: b.x, y: b.y, w: addRational(b.w, kerf), h: addRational(b.h, kerf) };
        if (intersects(aInf, bInf)) {
          noOverlap = false;
          break;
        }
      }
    }
    // Count: multiset of (partId, placed w, placed h) must match the expanded
    // parts up to rotation where rotation was allowed.
    const keyOf = (id: string, w: Rational, h: Rational): string =>
      `${id}|${rationalToString(w)}|${rationalToString(h)}`;
    const want = new Map<string, number>();
    for (const p of expanded) {
      const k = keyOf(p.partId, p.w, p.h);
      want.set(k, (want.get(k) ?? 0) + 1);
    }
    let countOk = placed.length === expanded.length;
    if (countOk) {
      for (const p of placed) {
        const direct = keyOf(p.part.partId, p.w, p.h);
        const swapped = keyOf(p.part.partId, p.h, p.w);
        const key = (want.get(direct) ?? 0) > 0 ? direct : swapped;
        if ((want.get(key) ?? 0) <= 0) {
          countOk = false;
          break;
        }
        want.set(key, want.get(key)! - 1);
      }
      if (countOk && [...want.values()].some((v) => v !== 0)) countOk = false;
    }
    const placedArea = placed.reduce((acc, p) => addRational(acc, mulRational(p.w, p.h)), R_ZERO);
    const exact =
      cmpRational(placedArea, partArea) === 0 &&
      (sheets === 0
        ? isZero(utilization)
        : cmpRational(
            utilization,
            divRational(placedArea, mulRational(rational(sheets), sheetArea)),
          ) === 0);
    const certificate: NestCertificate = { noOverlap, contained, countOk, exact };

    const placements: NestPlacement[] = placed.map((p) => ({
      partId: p.part.partId,
      sheet: p.sheet,
      x: rationalToString(p.x),
      y: rationalToString(p.y),
      width: rationalToString(p.w),
      height: rationalToString(p.h),
      rotated: p.rotated,
    }));

    // --- Deterministic cut-plan SVG (all sheets stacked vertically) ---
    const palette = ['#3a6ea5', '#c0392b', '#2e7d5b', '#8e5ea2', '#b7791f', '#24707a', '#a03a5e', '#5b6abf'];
    const colorOf = (id: string): string => {
      let h = 0;
      for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
      return palette[h % palette.length];
    };
    const sheetPxW = 420;
    const scale = divRational(rational(sheetPxW), W);
    const sheetPxH = mulRational(H, scale);
    const headerH = 44;
    const gap = 18;
    const totalH = addRational(
      rational(headerH),
      sheets === 0
        ? rational(30)
        : addRational(mulRational(sheetPxH, rational(sheets)), rational(gap * (sheets - 1) + 12)),
    );
    const px = (v: Rational): string => ratDecimal(mulRational(v, scale));
    const svgParts: string[] = [
      `<svg xmlns="http://www.w3.org/2000/svg" width="${sheetPxW + 24}" height="${ratDecimal(totalH)}" viewBox="0 0 ${sheetPxW + 24} ${ratDecimal(totalH)}" font-family="sans-serif" font-size="11">`,
      `<rect x="0" y="0" width="${sheetPxW + 24}" height="${ratDecimal(totalH)}" fill="#ffffff"/>`,
      `<text x="12" y="20" font-size="13" font-weight="bold">Cut plan — ${sheets} sheet${sheets === 1 ? '' : 's'} ${escapeXml(rationalToString(W))}x${escapeXml(rationalToString(H))}, kerf ${escapeXml(rationalToString(kerf))}, ${heuristic}</text>`,
      `<text x="12" y="37" fill="#555555">utilization ${ratDecimal(mulRational(utilization, rational(100)))}% (${escapeXml(rationalToString(utilization))}), waste ${escapeXml(rationalToString(wasteArea))}</text>`,
    ];
    for (let s = 0; s < sheets; s++) {
      const yOff = addRational(
        rational(headerH),
        mulRational(addRational(sheetPxH, rational(gap)), rational(s)),
      );
      svgParts.push(
        `<rect x="12" y="${ratDecimal(yOff)}" width="${sheetPxW}" height="${ratDecimal(sheetPxH)}" fill="#f4f4f4" stroke="#333333"/>`,
        `<text x="12" y="${ratDecimal(subRational(yOff, rational(4)))}" fill="#333333">sheet ${s + 1}</text>`,
      );
      for (const p of placed.filter((pl) => pl.sheet === s)) {
        const rx = ratDecimal(addRational(rational(12), mulRational(p.x, scale)));
        const ry = ratDecimal(addRational(yOff, mulRational(p.y, scale)));
        svgParts.push(
          `<rect x="${rx}" y="${ry}" width="${px(p.w)}" height="${px(p.h)}" fill="${colorOf(p.part.partId)}" fill-opacity="0.75" stroke="#222222" stroke-width="0.75"/>`,
          `<text x="${ratDecimal(addRational(parseRational(rx), rational(3)))}" y="${ratDecimal(addRational(parseRational(ry), rational(13)))}" fill="#ffffff">${escapeXml(p.part.partId)} ${escapeXml(rationalToString(p.w))}x${escapeXml(rationalToString(p.h))}${p.rotated ? ' (rot)' : ''}</text>`,
        );
      }
    }
    svgParts.push('</svg>');

    const base = {
      status: 'OK' as const,
      sheets,
      placements,
      utilization: rationalToString(utilization),
      utilizationPercent,
      wasteArea: rationalToString(wasteArea),
      partArea: rationalToString(partArea),
      certificate,
      cutPlanSvg: svgParts.join('\n'),
      heuristic,
      exactMathVerified: noOverlap && contained && countOk && exact,
      verified: false as const,
    };
    return { ...base, proofSha256: proofOf(base) };
  } catch (e) {
    return nestHalt(haltMessage(e));
  }
}

// Part B branches (finance/assign) live in craftBranches.ts.
export { solveFinanceExact, solveFinance, solveAssignmentExact, solveAssign } from './craftBranches';
export type { FinanceInput, FinanceResult, AssignInput, AssignResult } from './craftBranches';
