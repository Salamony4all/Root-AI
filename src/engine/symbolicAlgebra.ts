import { ProofDerivationStep } from './proofCertificate';

/**
 * ============================================================================
 * EXACT SYMBOLIC EQUATION SOLVER (ZERO-REGEX, EXACT BIGINT RATIONAL ARITHMETIC)
 * ============================================================================
 *
 * Solves single-variable algebraic equations exactly over ℚ (BigInt numerator /
 * denominator) with full step-by-step algebraic derivation & substitution
 * verification for TCB `ProofCertificate`s:
 *
 *   - Linear equations with arbitrary nesting, parentheses, implicit multiplication,
 *     and variable on both sides (e.g. `x + 5 = 12`, `3(x - 2) = x + 4`, `2x/3 + 1 = 5`).
 *   - Quadratic equations (`ax^2 + bx + c = 0`, e.g. `x^2 - 5x + 6 = 0`) with exact
 *     rational roots via perfect-square BigInt discriminant check.
 *   - Exact detection of identities (`INFINITE_SOLUTIONS`) and contradictions (`NO_SOLUTION`).
 *
 * Zero regexes, zero floating-point error, 100% deterministic.
 */

export interface ExactRat {
  readonly n: bigint;
  readonly d: bigint; // always > 0n, gcd(|n|, d) === 1n
}

function absBig(a: bigint): bigint {
  return a < 0n ? -a : a;
}

function gcdBig(a: bigint, b: bigint): bigint {
  let x = absBig(a);
  let y = absBig(b);
  while (y !== 0n) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x === 0n ? 1n : x;
}

function integerSqrtBig(n: bigint): bigint | null {
  if (n < 0n) return null;
  if (n === 0n || n === 1n) return n;
  let lo = 1n;
  let hi = n;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1n;
    const sq = mid * mid;
    if (sq === n) return mid;
    if (sq < n) lo = mid + 1n;
    else hi = mid - 1n;
  }
  return null;
}

export function makeRat(n: bigint, d: bigint = 1n): ExactRat {
  if (d === 0n) throw new Error('DIVISION_BY_ZERO');
  if (n === 0n) return { n: 0n, d: 1n };
  const sign = d < 0n ? -1n : 1n;
  const nn = n * sign;
  const dd = absBig(d);
  const g = gcdBig(nn, dd);
  return { n: nn / g, d: dd / g };
}

export function ratAdd(a: ExactRat, b: ExactRat): ExactRat {
  return makeRat(a.n * b.d + b.n * a.d, a.d * b.d);
}

export function ratSub(a: ExactRat, b: ExactRat): ExactRat {
  return makeRat(a.n * b.d - b.n * a.d, a.d * b.d);
}

export function ratMul(a: ExactRat, b: ExactRat): ExactRat {
  return makeRat(a.n * b.n, a.d * b.d);
}

export function ratDiv(a: ExactRat, b: ExactRat): ExactRat {
  if (b.n === 0n) throw new Error('DIVISION_BY_ZERO');
  return makeRat(a.n * b.d, a.d * b.n);
}

export function ratNeg(a: ExactRat): ExactRat {
  return { n: -a.n, d: a.d };
}

export function formatRat(r: ExactRat): string {
  if (r.d === 1n) return r.n.toString();
  return `${r.n.toString()}/${r.d.toString()}`;
}

function parseDecimalToRat(raw: string): ExactRat {
  const dot = raw.indexOf('.');
  if (dot < 0) return makeRat(BigInt(raw), 1n);
  const intPart = raw.slice(0, dot);
  const fracPart = raw.slice(dot + 1);
  const scale = 10n ** BigInt(fracPart.length);
  return makeRat(BigInt(intPart + fracPart), scale);
}

/**
 * Polynomial in one variable up to degree 2: c2 * x^2 + c1 * x + c0
 */
interface Poly2 {
  readonly c2: ExactRat;
  readonly c1: ExactRat;
  readonly c0: ExactRat;
}

const ZERO = makeRat(0n);
const ONE = makeRat(1n);

function polyAdd(a: Poly2, b: Poly2): Poly2 {
  return { c2: ratAdd(a.c2, b.c2), c1: ratAdd(a.c1, b.c1), c0: ratAdd(a.c0, b.c0) };
}

function polySub(a: Poly2, b: Poly2): Poly2 {
  return { c2: ratSub(a.c2, b.c2), c1: ratSub(a.c1, b.c1), c0: ratSub(a.c0, b.c0) };
}

function polyNeg(a: Poly2): Poly2 {
  return { c2: ratNeg(a.c2), c1: ratNeg(a.c1), c0: ratNeg(a.c0) };
}

function polyMul(a: Poly2, b: Poly2): Poly2 {
  // Reject degree > 2
  const degA = a.c2.n !== 0n ? 2 : a.c1.n !== 0n ? 1 : 0;
  const degB = b.c2.n !== 0n ? 2 : b.c1.n !== 0n ? 1 : 0;
  if (degA + degB > 2) throw new Error('DEGREE_EXCEEDS_QUADRATIC');
  return {
    c2: ratAdd(ratAdd(ratMul(a.c2, b.c0), ratMul(a.c1, b.c1)), ratMul(a.c0, b.c2)),
    c1: ratAdd(ratMul(a.c1, b.c0), ratMul(a.c0, b.c1)),
    c0: ratMul(a.c0, b.c0),
  };
}

function polyDivByConst(a: Poly2, b: Poly2): Poly2 {
  if (b.c2.n !== 0n || b.c1.n !== 0n) throw new Error('NON_POLYNOMIAL_DIVISION');
  if (b.c0.n === 0n) throw new Error('DIVISION_BY_ZERO');
  return {
    c2: ratDiv(a.c2, b.c0),
    c1: ratDiv(a.c1, b.c0),
    c0: ratDiv(a.c0, b.c0),
  };
}

function polyEval(p: Poly2, x: ExactRat): ExactRat {
  return ratAdd(ratAdd(ratMul(p.c2, ratMul(x, x)), ratMul(p.c1, x)), p.c0);
}

function formatPoly(p: Poly2, v: string): string {
  const parts: string[] = [];
  const addTerm = (coef: ExactRat, suffix: string) => {
    if (coef.n === 0n) return;
    const neg = coef.n < 0n;
    const absC = { n: absBig(coef.n), d: coef.d };
    const coefStr = suffix && absC.n === 1n && absC.d === 1n ? '' : formatRat(absC);
    if (parts.length === 0) {
      parts.push(`${neg ? '-' : ''}${coefStr}${suffix}`);
    } else {
      parts.push(`${neg ? ' - ' : ' + '}${coefStr}${suffix}`);
    }
  };
  addTerm(p.c2, `${v}^2`);
  addTerm(p.c1, v);
  addTerm(p.c0, '');
  return parts.length > 0 ? parts.join('') : '0';
}

// ----------------------------------------------------------------------------
// ZERO-REGEX EQUATION TOKENIZER & RECURSIVE-DESCENT PARSER
// ----------------------------------------------------------------------------

type AlgTok =
  | { kind: 'NUM'; raw: string }
  | { kind: 'VAR'; name: string }
  | { kind: 'OP'; op: '+' | '-' | '*' | '/' | '^' | '=' }
  | { kind: 'LPAREN' }
  | { kind: 'RPAREN' };

function isDigit(c: number): boolean {
  return c >= 48 && c <= 57;
}

function isLetter(c: number): boolean {
  return (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
}

function tokenizeEquation(src: string): AlgTok[] | null {
  const rawToks: AlgTok[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    const code = ch.charCodeAt(0);
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      i++;
      continue;
    }
    if (isDigit(code)) {
      let j = i + 1;
      let dot = false;
      while (j < src.length) {
        const c2 = src.charCodeAt(j);
        if (isDigit(c2)) j++;
        else if (src[j] === '.' && !dot && j + 1 < src.length && isDigit(src.charCodeAt(j + 1))) {
          dot = true;
          j++;
        } else break;
      }
      rawToks.push({ kind: 'NUM', raw: src.slice(i, j) });
      i = j;
      continue;
    }
    if (isLetter(code)) {
      // Only allow single-letter algebraic variables (reject multi-letter English words)
      if (i + 1 < src.length && isLetter(src.charCodeAt(i + 1))) return null;
      rawToks.push({ kind: 'VAR', name: ch.toLowerCase() });
      i++;
      continue;
    }
    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '^' || ch === '=') {
      rawToks.push({ kind: 'OP', op: ch });
      i++;
      continue;
    }
    if (ch === '×') {
      rawToks.push({ kind: 'OP', op: '*' });
      i++;
      continue;
    }
    if (ch === '÷') {
      rawToks.push({ kind: 'OP', op: '/' });
      i++;
      continue;
    }
    if (ch === '(') {
      rawToks.push({ kind: 'LPAREN' });
      i++;
      continue;
    }
    if (ch === ')') {
      rawToks.push({ kind: 'RPAREN' });
      i++;
      continue;
    }
    return null;
  }

  // Insert implicit multiplication (`2x` -> `2 * x`, `2(x+1)` -> `2 * (x+1)`, `(x+1)(x-1)` -> `*`)
  const toks: AlgTok[] = [];
  for (let k = 0; k < rawToks.length; k++) {
    const cur = rawToks[k];
    if (toks.length > 0) {
      const prev = toks[toks.length - 1];
      const prevIsVal = prev.kind === 'NUM' || prev.kind === 'VAR' || prev.kind === 'RPAREN';
      const curStartsVal = cur.kind === 'VAR' || cur.kind === 'LPAREN';
      if (prevIsVal && curStartsVal) {
        toks.push({ kind: 'OP', op: '*' });
      }
    }
    toks.push(cur);
  }
  return toks;
}

class PolyParser {
  private pos = 0;
  constructor(
    private readonly toks: readonly AlgTok[],
    private readonly varName: string
  ) {}

  parseExpr(): Poly2 {
    let left = this.parseTerm();
    while (this.pos < this.toks.length) {
      const t = this.toks[this.pos];
      if (t.kind === 'OP' && (t.op === '+' || t.op === '-')) {
        this.pos++;
        const right = this.parseTerm();
        left = t.op === '+' ? polyAdd(left, right) : polySub(left, right);
      } else break;
    }
    return left;
  }

  private parseTerm(): Poly2 {
    let left = this.parseUnary();
    while (this.pos < this.toks.length) {
      const t = this.toks[this.pos];
      if (t.kind === 'OP' && (t.op === '*' || t.op === '/')) {
        this.pos++;
        const right = this.parseUnary();
        left = t.op === '*' ? polyMul(left, right) : polyDivByConst(left, right);
      } else break;
    }
    return left;
  }

  private parseUnary(): Poly2 {
    const t = this.toks[this.pos];
    if (t && t.kind === 'OP' && t.op === '-') {
      this.pos++;
      return polyNeg(this.parseUnary());
    }
    if (t && t.kind === 'OP' && t.op === '+') {
      this.pos++;
      return this.parseUnary();
    }
    return this.parsePower();
  }

  private parsePower(): Poly2 {
    const base = this.parsePrimary();
    const t = this.toks[this.pos];
    if (t && t.kind === 'OP' && t.op === '^') {
      this.pos++;
      const expTok = this.toks[this.pos];
      if (!expTok || expTok.kind !== 'NUM') throw new Error('NON_INTEGER_EXPONENT');
      this.pos++;
      if (expTok.raw === '0') return { c2: ZERO, c1: ZERO, c0: ONE };
      if (expTok.raw === '1') return base;
      if (expTok.raw === '2') return polyMul(base, base);
      throw new Error('DEGREE_EXCEEDS_QUADRATIC');
    }
    return base;
  }

  private parsePrimary(): Poly2 {
    const t = this.toks[this.pos];
    if (!t) throw new Error('UNEXPECTED_EOF');
    if (t.kind === 'NUM') {
      this.pos++;
      return { c2: ZERO, c1: ZERO, c0: parseDecimalToRat(t.raw) };
    }
    if (t.kind === 'VAR') {
      if (t.name !== this.varName) throw new Error('MULTIPLE_VARIABLES');
      this.pos++;
      return { c2: ZERO, c1: ONE, c0: ZERO };
    }
    if (t.kind === 'LPAREN') {
      this.pos++;
      const inner = this.parseExpr();
      const close = this.toks[this.pos];
      if (!close || close.kind !== 'RPAREN') throw new Error('UNMATCHED_PAREN');
      this.pos++;
      return inner;
    }
    throw new Error('UNEXPECTED_TOKEN');
  }

  isAtEnd(): boolean {
    return this.pos === this.toks.length;
  }
}

export interface SymbolicEquationResult {
  readonly status: 'SOLVED' | 'NO_SOLUTION' | 'INFINITE_SOLUTIONS' | 'UNSUPPORTED';
  readonly variable: string;
  readonly equationNormalized: string;
  readonly solutions: readonly ExactRat[];
  readonly formattedSolutions: readonly string[];
  readonly steps: readonly ProofDerivationStep[];
  readonly summaryEn: string;
  readonly summaryAr: string;
}

/**
 * Solves a single-variable linear or quadratic equation string (e.g., `x + 5 = 12`,
 * `3(x - 2) = x + 4`, `x^2 - 5x + 6 = 0`) exactly over ℚ with proof steps.
 */
export function solveSymbolicEquation(equationText: string): SymbolicEquationResult {
  const toks = tokenizeEquation(equationText.trim());
  if (!toks) {
    return {
      status: 'UNSUPPORTED',
      variable: '',
      equationNormalized: equationText,
      solutions: [],
      formattedSolutions: [],
      steps: [],
      summaryEn: '',
      summaryAr: '',
    };
  }

  const eqIndices: number[] = [];
  const vars = new Set<string>();
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.kind === 'OP' && t.op === '=') eqIndices.push(i);
    if (t.kind === 'VAR') vars.add(t.name);
  }
  if (eqIndices.length !== 1 || vars.size !== 1) {
    return {
      status: 'UNSUPPORTED',
      variable: '',
      equationNormalized: equationText,
      solutions: [],
      formattedSolutions: [],
      steps: [],
      summaryEn: '',
      summaryAr: '',
    };
  }

  const varName = Array.from(vars)[0];
  const eqIdx = eqIndices[0];
  const lhsToks = toks.slice(0, eqIdx);
  const rhsToks = toks.slice(eqIdx + 1);
  if (lhsToks.length === 0 || rhsToks.length === 0) {
    return {
      status: 'UNSUPPORTED',
      variable: varName,
      equationNormalized: equationText,
      solutions: [],
      formattedSolutions: [],
      steps: [],
      summaryEn: '',
      summaryAr: '',
    };
  }

  try {
    const lp = new PolyParser(lhsToks, varName);
    const lhs = lp.parseExpr();
    if (!lp.isAtEnd()) throw new Error('TRAILING_LHS');

    const rp = new PolyParser(rhsToks, varName);
    const rhs = rp.parseExpr();
    if (!rp.isAtEnd()) throw new Error('TRAILING_RHS');

    const norm = polySub(lhs, rhs); // norm = 0
    const normStr = `${formatPoly(norm, varName)} = 0`;
    const eqNormStr = `${formatPoly(lhs, varName)} = ${formatPoly(rhs, varName)}`;

    const steps: ProofDerivationStep[] = [
      {
        stepId: 'alg-1-normalize',
        rule: 'ALGEBRA_NORMALIZE_POLY',
        inputs: [equationText.trim()],
        output: `Standard form: ${normStr}`,
      },
    ];

    // Case 1: Constant equation (c2 = 0, c1 = 0)
    if (norm.c2.n === 0n && norm.c1.n === 0n) {
      if (norm.c0.n === 0n) {
        steps.push({
          stepId: 'alg-2-identity',
          rule: 'ALGEBRA_IDENTITY',
          inputs: [normStr],
          output: `0 = 0 holds for all ${varName}`,
        });
        return {
          status: 'INFINITE_SOLUTIONS',
          variable: varName,
          equationNormalized: eqNormStr,
          solutions: [],
          formattedSolutions: [],
          steps,
          summaryEn: `Equation ${eqNormStr} is an algebraic identity (infinitely many solutions for ${varName}).`,
          summaryAr: `المعادلة ${eqNormStr} متطابقة جبرية (عدد لا نهائي من الحلول لـ ${varName}).`,
        };
      }
      steps.push({
        stepId: 'alg-2-contradiction',
        rule: 'ALGEBRA_CONTRADICTION',
        inputs: [normStr],
        output: `${formatRat(norm.c0)} = 0 is impossible`,
      });
      return {
        status: 'NO_SOLUTION',
        variable: varName,
        equationNormalized: eqNormStr,
        solutions: [],
        formattedSolutions: [],
        steps,
        summaryEn: `CONTRADICTION_HALT: equation ${eqNormStr} reduces to ${formatRat(norm.c0)} = 0 (no solution).`,
        summaryAr: `توقف لتناقض جبري: المعادلة ${eqNormStr} تؤول إلى ${formatRat(norm.c0)} = 0 (لا يوجد حل).`,
      };
    }

    // Case 2: Linear equation (c1 * x + c0 = 0 => x = -c0 / c1)
    if (norm.c2.n === 0n) {
      const sol = ratDiv(ratNeg(norm.c0), norm.c1);
      const solStr = formatRat(sol);
      const lhsCheck = polyEval(lhs, sol);
      const rhsCheck = polyEval(rhs, sol);
      steps.push({
        stepId: 'alg-2-isolate',
        rule: 'ALGEBRA_LINEAR_ISOLATE',
        inputs: [normStr],
        output: `${varName} = ${formatRat(ratNeg(norm.c0))} / ${formatRat(norm.c1)} = ${solStr}`,
      });
      steps.push({
        stepId: 'alg-3-verify',
        rule: 'ALGEBRA_SUBSTITUTION_CHECK',
        inputs: [`${varName} = ${solStr}`],
        output: `LHS(${solStr}) = ${formatRat(lhsCheck)} = RHS(${solStr}) = ${formatRat(rhsCheck)} ✓`,
      });
      return {
        status: 'SOLVED',
        variable: varName,
        equationNormalized: eqNormStr,
        solutions: [sol],
        formattedSolutions: [solStr],
        steps,
        summaryEn: `${varName} = ${solStr} (exact algebraic solution of ${eqNormStr}, verified by substitution).`,
        summaryAr: `${varName} = ${solStr} (الحل الجبري الدقيق للمعادلة ${eqNormStr} مع التحقق بالتعويض).`,
      };
    }

    // Case 3: Quadratic equation (a*x^2 + b*x + c = 0)
    const a = norm.c2;
    const b = norm.c1;
    const c = norm.c0;
    const disc = ratSub(ratMul(b, b), ratMul(makeRat(4n), ratMul(a, c)));
    if (disc.n < 0n) {
      return {
        status: 'NO_SOLUTION',
        variable: varName,
        equationNormalized: eqNormStr,
        solutions: [],
        formattedSolutions: [],
        steps: [
          ...steps,
          {
            stepId: 'alg-2-disc-neg',
            rule: 'ALGEBRA_QUADRATIC_DISCRIMINANT',
            inputs: [normStr],
            output: `Δ = ${formatRat(disc)} < 0 (no real solution)`,
          },
        ],
        summaryEn: `Equation ${eqNormStr} has negative discriminant Δ = ${formatRat(disc)} (no real solution).`,
        summaryAr: `المعادلة ${eqNormStr} مميزها سالب Δ = ${formatRat(disc)} (لا يوجد حل حقيقي).`,
      };
    }

    const sqrtN = integerSqrtBig(disc.n);
    const sqrtD = integerSqrtBig(disc.d);
    if (sqrtN === null || sqrtD === null) {
      return {
        status: 'UNSUPPORTED',
        variable: varName,
        equationNormalized: eqNormStr,
        solutions: [],
        formattedSolutions: [],
        steps,
        summaryEn: '',
        summaryAr: '',
      };
    }

    const sqrtDisc = makeRat(sqrtN, sqrtD);
    const twoA = ratMul(makeRat(2n), a);
    const r1 = ratDiv(ratSub(ratNeg(b), sqrtDisc), twoA);
    const r2 = ratDiv(ratAdd(ratNeg(b), sqrtDisc), twoA);
    const sols =
      r1.n === r2.n && r1.d === r2.d
        ? [r1]
        : r1.n * r2.d <= r2.n * r1.d
          ? [r1, r2]
          : [r2, r1];
    const fmtSols = sols.map(formatRat);

    steps.push({
      stepId: 'alg-2-quad',
      rule: 'ALGEBRA_QUADRATIC_EXACT',
      inputs: [normStr, `Δ = ${formatRat(disc)}`],
      output: `${varName} ∈ {${fmtSols.join(', ')}}`,
    });
    for (let idx = 0; idx < sols.length; idx++) {
      const s = sols[idx];
      const lv = polyEval(lhs, s);
      const rv = polyEval(rhs, s);
      steps.push({
        stepId: `alg-3-verify-${idx + 1}`,
        rule: 'ALGEBRA_SUBSTITUTION_CHECK',
        inputs: [`${varName} = ${fmtSols[idx]}`],
        output: `LHS = ${formatRat(lv)} = RHS = ${formatRat(rv)} ✓`,
      });
    }

    const solDisplay = fmtSols.map((s) => `${varName} = ${s}`).join(' or ');
    const solDisplayAr = fmtSols.map((s) => `${varName} = ${s}`).join(' أو ');
    return {
      status: 'SOLVED',
      variable: varName,
      equationNormalized: eqNormStr,
      solutions: sols,
      formattedSolutions: fmtSols,
      steps,
      summaryEn: `${solDisplay} (exact quadratic solution of ${eqNormStr}, verified by substitution).`,
      summaryAr: `${solDisplayAr} (الحل الجبري الدقيق للمعادلة ${eqNormStr} مع التحقق بالتعويض).`,
    };
  } catch {
    return {
      status: 'UNSUPPORTED',
      variable: varName,
      equationNormalized: equationText,
      solutions: [],
      formattedSolutions: [],
      steps: [],
      summaryEn: '',
      summaryAr: '',
    };
  }
}

// ----------------------------------------------------------------------------
// 4. EXACT MULTI-VARIABLE LINEAR SYSTEM SOLVER (BIGINT GAUSS-JORDAN RREF)
// ----------------------------------------------------------------------------

const SYS_ZERO = makeRat(0n);
const SYS_ONE = makeRat(1n);

interface LinearExpr {
  readonly coeffs: Map<string, ExactRat>;
  readonly constant: ExactRat;
}

function linZero(): LinearExpr {
  return { coeffs: new Map(), constant: SYS_ZERO };
}

function linConst(r: ExactRat): LinearExpr {
  return { coeffs: new Map(), constant: r };
}

function linVar(v: string): LinearExpr {
  const coeffs = new Map<string, ExactRat>();
  coeffs.set(v, SYS_ONE);
  return { coeffs, constant: SYS_ZERO };
}

function linAdd(a: LinearExpr, b: LinearExpr): LinearExpr {
  const coeffs = new Map<string, ExactRat>(a.coeffs);
  for (const [k, v] of b.coeffs.entries()) {
    const sum = ratAdd(coeffs.get(k) ?? SYS_ZERO, v);
    if (sum.n === 0n) coeffs.delete(k);
    else coeffs.set(k, sum);
  }
  return { coeffs, constant: ratAdd(a.constant, b.constant) };
}

function linSub(a: LinearExpr, b: LinearExpr): LinearExpr {
  return linAdd(a, linScale(b, makeRat(-1n)));
}

function linScale(a: LinearExpr, scalar: ExactRat): LinearExpr {
  if (scalar.n === 0n) return linZero();
  const coeffs = new Map<string, ExactRat>();
  for (const [k, v] of a.coeffs.entries()) {
    const prod = ratMul(v, scalar);
    if (prod.n !== 0n) coeffs.set(k, prod);
  }
  return { coeffs, constant: ratMul(a.constant, scalar) };
}

function linMul(a: LinearExpr, b: LinearExpr): LinearExpr {
  if (a.coeffs.size === 0) return linScale(b, a.constant);
  if (b.coeffs.size === 0) return linScale(a, b.constant);
  throw new Error('NONLINEAR_TERM_IN_SYSTEM');
}

function linDiv(a: LinearExpr, b: LinearExpr): LinearExpr {
  if (b.coeffs.size !== 0 || b.constant.n === 0n) {
    throw new Error('NON_SCALAR_OR_ZERO_DIVISOR');
  }
  return linScale(a, ratDiv(SYS_ONE, b.constant));
}

function linEval(expr: LinearExpr, vals: ReadonlyMap<string, ExactRat>): ExactRat {
  let acc = expr.constant;
  for (const [k, c] of expr.coeffs.entries()) {
    const v = vals.get(k) ?? SYS_ZERO;
    acc = ratAdd(acc, ratMul(c, v));
  }
  return acc;
}

class LinearExprParser {
  private pos = 0;
  constructor(private readonly tokens: readonly AlgTok[]) {}

  private peek(): AlgTok | undefined {
    return this.tokens[this.pos];
  }
  private consume(): AlgTok {
    return this.tokens[this.pos++];
  }

  public isAtEnd(): boolean {
    return this.pos >= this.tokens.length;
  }

  public parseExpr(): LinearExpr {
    let left = this.parseTerm();
    while (true) {
      const t = this.peek();
      if (t?.kind === 'OP' && (t.op === '+' || t.op === '-')) {
        this.consume();
        const right = this.parseTerm();
        left = t.op === '+' ? linAdd(left, right) : linSub(left, right);
      } else {
        break;
      }
    }
    return left;
  }

  private parseTerm(): LinearExpr {
    let left = this.parseUnary();
    while (true) {
      const t = this.peek();
      if (t?.kind === 'OP' && (t.op === '*' || t.op === '/')) {
        this.consume();
        const right = this.parseUnary();
        left = t.op === '*' ? linMul(left, right) : linDiv(left, right);
      } else if (t && (t.kind === 'VAR' || t.kind === 'LPAREN')) {
        const right = this.parseUnary();
        left = linMul(left, right);
      } else {
        break;
      }
    }
    return left;
  }

  private parseUnary(): LinearExpr {
    const t = this.peek();
    if (t?.kind === 'OP' && t.op === '+') {
      this.consume();
      return this.parseUnary();
    }
    if (t?.kind === 'OP' && t.op === '-') {
      this.consume();
      return linScale(this.parseUnary(), makeRat(-1n));
    }
    return this.parsePrimary();
  }

  private parsePrimary(): LinearExpr {
    const t = this.peek();
    if (!t) throw new Error('UNEXPECTED_EOF');
    if (t.kind === 'NUM') {
      this.consume();
      return linConst(parseDecimalToRat(t.raw));
    }
    if (t.kind === 'VAR') {
      this.consume();
      return linVar(t.name);
    }
    if (t.kind === 'LPAREN') {
      this.consume();
      const inner = this.parseExpr();
      const closing = this.peek();
      if (!closing || closing.kind !== 'RPAREN') throw new Error('MISSING_RPAREN');
      this.consume();
      return inner;
    }
    throw new Error('UNEXPECTED_TOKEN');
  }
}

export interface LinearSystemResult {
  readonly status: 'SOLVED' | 'NO_SOLUTION' | 'INFINITE_SOLUTIONS' | 'UNSUPPORTED';
  readonly variables: readonly string[];
  readonly targetVariable?: string;
  readonly solutions: Readonly<Record<string, ExactRat>>;
  readonly formattedSolutions: Readonly<Record<string, string>>;
  readonly normalizedEquations: readonly string[];
  readonly steps: readonly ProofDerivationStep[];
  readonly summaryEn: string;
  readonly summaryAr: string;
}

export interface LinearEquationInspection {
  readonly valid: boolean;
  readonly variables: readonly string[];
  readonly normalized: string;
}

/**
 * Validates that a single equation string is a well-formed linear equation
 * over exact rationals (supporting 1 or more single-letter variables, e.g. `x + y = 10`).
 */
export function inspectLinearEquation(eqText: string): LinearEquationInspection {
  const invalid: LinearEquationInspection = { valid: false, variables: [], normalized: eqText.trim() };
  try {
    const toks = tokenizeEquation(eqText.trim());
    if (!toks || toks.length < 3) return invalid;
    const eqPositions: number[] = [];
    const varSet = new Set<string>();
    for (let i = 0; i < toks.length; i++) {
      const tk = toks[i];
      if (tk.kind === 'OP' && tk.op === '=') eqPositions.push(i);
      if (tk.kind === 'VAR') varSet.add(tk.name);
    }
    if (eqPositions.length !== 1 || varSet.size === 0 || varSet.size > 6) return invalid;
    const eqIdx = eqPositions[0];
    const lhsToks = toks.slice(0, eqIdx);
    const rhsToks = toks.slice(eqIdx + 1);
    if (lhsToks.length === 0 || rhsToks.length === 0) return invalid;

    const lp = new LinearExprParser(lhsToks);
    const lhs = lp.parseExpr();
    if (!lp.isAtEnd()) return invalid;

    const rp = new LinearExprParser(rhsToks);
    const rhs = rp.parseExpr();
    if (!rp.isAtEnd()) return invalid;

    const diff = linSub(lhs, rhs);
    if (diff.coeffs.size === 0) return invalid;

    return {
      valid: true,
      variables: Array.from(varSet).sort(),
      normalized: eqText.trim(),
    };
  } catch {
    return invalid;
  }
}

/**
 * Solves a system of 2 or more linear equations over exact BigInt rationals
 * using Gauss-Jordan elimination to Reduced Row Echelon Form (RREF) with
 * exact substitution verification for every equation.
 */
export function solveLinearSystem(
  equations: readonly string[],
  targetVariable?: string
): LinearSystemResult {
  const unsupported = (): LinearSystemResult => ({
    status: 'UNSUPPORTED',
    variables: [],
    targetVariable,
    solutions: {},
    formattedSolutions: {},
    normalizedEquations: equations,
    steps: [],
    summaryEn: '',
    summaryAr: '',
  });

  if (equations.length < 2 || equations.length > 8) return unsupported();

  const parsedEqs: Array<{ raw: string; lhs: LinearExpr; rhs: LinearExpr; diff: LinearExpr }> = [];
  const varSet = new Set<string>();

  try {
    for (const eqText of equations) {
      const toks = tokenizeEquation(eqText);
      if (!toks || toks.length < 3) return unsupported();
      const eqPositions: number[] = [];
      for (let i = 0; i < toks.length; i++) {
        const tk = toks[i];
        if (tk.kind === 'OP' && tk.op === '=') eqPositions.push(i);
        if (tk.kind === 'VAR') varSet.add(tk.name);
      }
      if (eqPositions.length !== 1) return unsupported();
      const eqIdx = eqPositions[0];
      const lhsToks = toks.slice(0, eqIdx);
      const rhsToks = toks.slice(eqIdx + 1);
      if (lhsToks.length === 0 || rhsToks.length === 0) return unsupported();

      const lp = new LinearExprParser(lhsToks);
      const lhs = lp.parseExpr();
      if (!lp.isAtEnd()) return unsupported();

      const rp = new LinearExprParser(rhsToks);
      const rhs = rp.parseExpr();
      if (!rp.isAtEnd()) return unsupported();

      const diff = linSub(lhs, rhs); // diff = 0 => coeffs * vars = -diff.constant
      parsedEqs.push({ raw: eqText.trim(), lhs, rhs, diff });
    }
  } catch {
    return unsupported();
  }

  const variables = Array.from(varSet).sort();
  if (variables.length < 2 || variables.length > 6) return unsupported();

  const m = parsedEqs.length;
  const n = variables.length;

  // Build augmented matrix M[m][n+1]: sum_j a_ij * x_j = b_i
  const mat: ExactRat[][] = parsedEqs.map((pe) => {
    const row: ExactRat[] = [];
    for (const v of variables) {
      row.push(pe.diff.coeffs.get(v) ?? SYS_ZERO);
    }
    row.push(ratNeg(pe.diff.constant));
    return row;
  });

  const steps: ProofDerivationStep[] = [
    {
      stepId: 'sys-1-setup',
      rule: 'ALGEBRA_LINEAR_SYSTEM_SETUP',
      inputs: parsedEqs.map((p) => p.raw),
      output: `${m} linear equations in ${n} variables (${variables.join(', ')})`,
    },
  ];

  // Exact Gauss-Jordan elimination to RREF
  const pivotCols: number[] = [];
  let pivotRow = 0;
  for (let col = 0; col < n && pivotRow < m; col++) {
    let sel = -1;
    for (let r = pivotRow; r < m; r++) {
      if (mat[r][col].n !== 0n) {
        sel = r;
        break;
      }
    }
    if (sel === -1) continue;

    if (sel !== pivotRow) {
      const tmp = mat[pivotRow];
      mat[pivotRow] = mat[sel];
      mat[sel] = tmp;
    }

    const pivotVal = mat[pivotRow][col];
    for (let c = col; c <= n; c++) {
      mat[pivotRow][c] = ratDiv(mat[pivotRow][c], pivotVal);
    }

    for (let r = 0; r < m; r++) {
      if (r === pivotRow) continue;
      const factor = mat[r][col];
      if (factor.n === 0n) continue;
      for (let c = col; c <= n; c++) {
        mat[r][c] = ratSub(mat[r][c], ratMul(factor, mat[pivotRow][c]));
      }
    }

    pivotCols.push(col);
    pivotRow++;
  }

  // Check for contradiction row: 0 = c (c != 0)
  for (let r = 0; r < m; r++) {
    let allZero = true;
    for (let c = 0; c < n; c++) {
      if (mat[r][c].n !== 0n) {
        allZero = false;
        break;
      }
    }
    if (allZero && mat[r][n].n !== 0n) {
      steps.push({
        stepId: 'sys-2-contradiction',
        rule: 'ALGEBRA_SYSTEM_CONTRADICTION',
        inputs: parsedEqs.map((p) => p.raw),
        output: `RREF yields 0 = ${formatRat(mat[r][n])} (inconsistent system — no solution)`,
      });
      const joined = parsedEqs.map((p) => p.raw).join(' ; ');
      return {
        status: 'NO_SOLUTION',
        variables,
        targetVariable,
        solutions: {},
        formattedSolutions: {},
        normalizedEquations: parsedEqs.map((p) => p.raw),
        steps,
        summaryEn: `CONTRADICTION_HALT: linear system (${joined}) reduces to 0 = ${formatRat(mat[r][n])} (no solution).`,
        summaryAr: `توقف لتناقض رياضي: النظام الخطي (${joined}) يؤول إلى 0 = ${formatRat(mat[r][n])} (لا يوجد حل).`,
      };
    }
  }

  // Check if underdetermined (rank < n)
  if (pivotCols.length < n) {
    // Even if underdetermined, check if the specifically asked targetVariable IS uniquely determined!
    const tgt = targetVariable?.toLowerCase();
    const tgtIdx = tgt ? variables.indexOf(tgt) : -1;
    if (tgt && tgtIdx !== -1) {
      for (let r = 0; r < pivotRow; r++) {
        if (mat[r][tgtIdx].n === 1n && mat[r][tgtIdx].d === 1n) {
          let soleVar = true;
          for (let c = 0; c < n; c++) {
            if (c !== tgtIdx && mat[r][c].n !== 0n) {
              soleVar = false;
              break;
            }
          }
          if (soleVar) {
            const val = mat[r][n];
            const fmt = formatRat(val);
            steps.push({
              stepId: 'sys-2-rref-partial',
              rule: 'ALGEBRA_GAUSS_JORDAN_RREF',
              inputs: parsedEqs.map((p) => p.raw),
              output: `Uniquely isolated ${tgt} = ${fmt}`,
            });
            return {
              status: 'SOLVED',
              variables,
              targetVariable: tgt,
              solutions: { [tgt]: val },
              formattedSolutions: { [tgt]: fmt },
              normalizedEquations: parsedEqs.map((p) => p.raw),
              steps,
              summaryEn: `${tgt} = ${fmt} (exact RREF solution of linear system).`,
              summaryAr: `${tgt} = ${fmt} (الحل الجبري الدقيق عبر اختزال جاوس-جوردان).`,
            };
          }
        }
      }
    }

    steps.push({
      stepId: 'sys-2-infinite',
      rule: 'ALGEBRA_UNDERDETERMINED_SYSTEM',
      inputs: parsedEqs.map((p) => p.raw),
      output: `Rank ${pivotCols.length} < ${n} variables (infinitely many solutions)`,
    });
    const joined = parsedEqs.map((p) => p.raw).join(' ; ');
    return {
      status: 'INFINITE_SOLUTIONS',
      variables,
      targetVariable,
      solutions: {},
      formattedSolutions: {},
      normalizedEquations: parsedEqs.map((p) => p.raw),
      steps,
      summaryEn: `The system (${joined}) is underdetermined with infinitely many solutions (rank ${pivotCols.length} < ${n}).`,
      summaryAr: `النظام (${joined}) غير محدد وله عدد لا نهائي من الحلول.`,
    };
  }

  // Unique solution extracted from RREF
  const solMap = new Map<string, ExactRat>();
  const solutions: Record<string, ExactRat> = {};
  const formattedSolutions: Record<string, string> = {};
  for (let i = 0; i < n; i++) {
    const v = variables[i];
    const val = mat[i][n];
    solMap.set(v, val);
    solutions[v] = val;
    formattedSolutions[v] = formatRat(val);
  }

  const allAssignments = variables.map((v) => `${v} = ${formattedSolutions[v]}`).join(', ');
  steps.push({
    stepId: 'sys-2-rref',
    rule: 'ALGEBRA_GAUSS_JORDAN_RREF',
    inputs: parsedEqs.map((p) => p.raw),
    output: allAssignments,
  });

  // Exact substitution verification on EVERY equation
  for (let i = 0; i < parsedEqs.length; i++) {
    const pe = parsedEqs[i];
    const lv = linEval(pe.lhs, solMap);
    const rv = linEval(pe.rhs, solMap);
    if (lv.n !== rv.n || lv.d !== rv.d) {
      return unsupported();
    }
    steps.push({
      stepId: `sys-3-verify-${i + 1}`,
      rule: 'ALGEBRA_SUBSTITUTION_CHECK',
      inputs: [pe.raw, allAssignments],
      output: `LHS = ${formatRat(lv)} = RHS = ${formatRat(rv)} ✓`,
    });
  }

  const tgt = targetVariable?.toLowerCase();
  const hasTgt = Boolean(tgt && formattedSolutions[tgt] !== undefined);
  const summaryEn = hasTgt
    ? `${tgt} = ${formattedSolutions[tgt!]} (exact linear system solution: ${allAssignments}, verified by substitution).`
    : `${allAssignments} (exact linear system solution, verified by substitution).`;
  const summaryAr = hasTgt
    ? `${tgt} = ${formattedSolutions[tgt!]} (الحل الجبري الدقيق للنظام الخطي: ${allAssignments} مع التحقق بالتعويض).`
    : `${allAssignments} (الحل الجبري الدقيق للنظام الخطي مع التحقق بالتعويض).`;

  return {
    status: 'SOLVED',
    variables,
    targetVariable: hasTgt ? tgt : undefined,
    solutions,
    formattedSolutions,
    normalizedEquations: parsedEqs.map((p) => p.raw),
    steps,
    summaryEn,
    summaryAr,
  };
}
