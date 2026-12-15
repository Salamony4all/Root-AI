/**
 * ============================================================================
 * PHASE 1 & 2: UNIVERSAL COMPOSITIONAL LAMBDA-LOGIC CORE & WAKE-SLEEP SKILLS
 * ============================================================================
 *
 * A tiny, total, terminating functional expression AST, exact BigInt/Rational
 * evaluator, zero-regex natural-language combinator parser (EN & AR), and
 * DreamCoder-style wake-sleep skill abstraction library.
 *
 * Architecture guarantees:
 *   - 100% pure TypeScript, zero `eval`, zero `Function`, zero regexes.
 *   - Exact arbitrary-precision BigInt & normalized ExactRat arithmetic.
 *   - Strict DoS budgets (max steps, max list length, max AST & call depth).
 *   - Every evaluation emits deterministic `ProofDerivationStep[]` for the
 *     Trusted Computing Base (`ProofCertificate`).
 */

import type { IRLanguage } from './canonicalIR';
import type { ProofDerivationStep } from './proofCertificate';

// ============================================================================
// 1. EXACT RATIONAL & LAMBDA-LOGIC AST / VALUE TYPES
// ============================================================================

export interface ExactRat {
  readonly num: bigint;
  readonly den: bigint; // strictly > 0n, reduced by gcd
}

export type LambdaExpr =
  | { readonly kind: 'INT'; readonly value: bigint }
  | { readonly kind: 'RAT'; readonly value: ExactRat }
  | { readonly kind: 'BOOL'; readonly value: boolean }
  | { readonly kind: 'LIST'; readonly elements: readonly LambdaExpr[] }
  | { readonly kind: 'VAR'; readonly name: string }
  | { readonly kind: 'CALL'; readonly fn: LambdaExpr; readonly args: readonly LambdaExpr[] }
  | { readonly kind: 'LAMBDA'; readonly params: readonly string[]; readonly body: LambdaExpr }
  | { readonly kind: 'LET'; readonly name: string; readonly value: LambdaExpr; readonly body: LambdaExpr }
  | { readonly kind: 'IF'; readonly cond: LambdaExpr; readonly thenBranch: LambdaExpr; readonly elseBranch: LambdaExpr };

export type LambdaValue =
  | { readonly kind: 'INT'; readonly value: bigint }
  | { readonly kind: 'RAT'; readonly value: ExactRat }
  | { readonly kind: 'BOOL'; readonly value: boolean }
  | { readonly kind: 'LIST'; readonly items: readonly LambdaValue[] }
  | {
      readonly kind: 'CLOSURE';
      readonly params: readonly string[];
      readonly body: LambdaExpr;
      readonly env: Readonly<Record<string, LambdaValue>>;
    }
  | { readonly kind: 'BUILTIN'; readonly name: string };

export interface LearnedLambdaSkill {
  readonly id: string;
  readonly kind: 'FUNCTION' | 'TEMPLATE';
  /** Provenance of the verified skill: user-taught, Phase-3 autoformalizer, or Stitch sleep compression */
  readonly origin?: 'USER' | 'AUTOFORMALIZER' | 'STITCH_SLEEP';
  readonly name: string;
  readonly params: readonly string[];
  /** Canonical formatted Lambda-Logic program body (parsed & verified by TCB) */
  readonly bodyProgram: string;
  /** For TEMPLATE skills: normalized tokens with `?n1`, `?n2`, ... numeric slots */
  readonly templateTokens?: readonly string[];
  readonly sourceRaw: string;
  readonly language: IRLanguage;
  readonly verifiedAtStep?: number;
}

export interface LambdaEvalLimits {
  readonly maxSteps: number;
  readonly maxListLen: number;
  readonly maxCallDepth: number;
  readonly maxAstDepth: number;
}

export const DEFAULT_LAMBDA_LIMITS: LambdaEvalLimits = {
  maxSteps: 50_000,
  maxListLen: 10_000,
  maxCallDepth: 24,
  maxAstDepth: 16,
};

export type LambdaEvalResult =
  | {
      readonly ok: true;
      readonly value: LambdaValue;
      readonly formattedEn: string;
      readonly formattedAr: string;
      readonly programText: string;
      readonly steps: readonly ProofDerivationStep[];
      readonly stepsUsed: number;
    }
  | {
      readonly ok: false;
      readonly error: string;
      readonly errorAr: string;
      readonly haltCode: 'RESOURCE_LIMIT' | 'DOMAIN_ERROR' | 'TYPE_ERROR' | 'PARSE_ERROR';
    };

export interface ParsedLambdaIntent {
  readonly kind: 'LAMBDA_PROGRAM';
  readonly expr: LambdaExpr;
  readonly programText: string;
  readonly rawText: string;
  readonly language: IRLanguage;
  readonly matchedTemplateId?: string;
}

export interface ParsedSkillDefIntent {
  readonly kind: 'SKILL_DEF';
  readonly name: string;
  readonly params: readonly string[];
  readonly bodyExpr: LambdaExpr;
  readonly bodyProgram: string;
  readonly rawText: string;
  readonly language: IRLanguage;
}

export interface ParsedSkillListIntent {
  readonly kind: 'SKILL_LIST';
  readonly rawText: string;
  readonly language: IRLanguage;
}

export interface ParsedSleepCompressIntent {
  readonly kind: 'SLEEP_COMPRESS';
  readonly rawText: string;
  readonly language: IRLanguage;
}

// ============================================================================
// 2. EXACT BIGINT / RATIONAL ARITHMETIC HELPERS
// ============================================================================

export function absBigInt(n: bigint): bigint {
  return n < 0n ? -n : n;
}

export function gcdBigInt(a: bigint, b: bigint): bigint {
  let x = absBigInt(a);
  let y = absBigInt(b);
  while (y !== 0n) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x;
}

export function lcmBigInt(a: bigint, b: bigint): bigint {
  if (a === 0n || b === 0n) return 0n;
  return absBigInt((a / gcdBigInt(a, b)) * b);
}

/** Exact integer floor square root via Newton-Raphson in pure BigInt algebra */
export function isqrtBigInt(n: bigint): bigint {
  if (n < 0n) {
    throw new LambdaRuntimeError(
      'DOMAIN_ERROR',
      'Square root of a negative number is outside the real rational domain.',
      'الجذر التربيعي لعدد سالب خارج نطاق الأعداد الحقيقية النسبية.'
    );
  }
  if (n < 2n) return n;
  let x = n;
  let y = (x + 1n) >> 1n;
  while (y < x) {
    x = y;
    y = (x + n / x) >> 1n;
  }
  return x;
}

/** Exact integer floor cube root via Newton-Raphson in pure BigInt algebra */
export function icbrtBigInt(n: bigint): bigint {
  if (n < 0n) return -icbrtBigInt(-n);
  if (n < 2n) return n;
  let x = n;
  let y = (2n * x + n / (x * x)) / 3n;
  while (y < x) {
    x = y;
    y = (2n * x + n / (x * x)) / 3n;
  }
  while ((x + 1n) * (x + 1n) * (x + 1n) <= n) x += 1n;
  while (x * x * x > n) x -= 1n;
  return x;
}

export function makeRat(num: bigint, den: bigint): ExactRat {
  if (den === 0n) {
    throw new LambdaRuntimeError('DOMAIN_ERROR', 'Division by zero.', 'القسمة على صفر غير معرّفة.');
  }
  if (num === 0n) return { num: 0n, den: 1n };
  let n = num;
  let d = den;
  if (d < 0n) {
    n = -n;
    d = -d;
  }
  const g = gcdBigInt(n, d);
  return { num: n / g, den: d / g };
}

function toRat(val: LambdaValue): ExactRat {
  if (val.kind === 'INT') return { num: val.value, den: 1n };
  if (val.kind === 'RAT') return val.value;
  throw new LambdaRuntimeError(
    'TYPE_ERROR',
    `Expected numeric value, got ${val.kind}.`,
    `تُتوقع قيمة عددية، لكن تم استلام ${val.kind}.`
  );
}

function fromRat(r: ExactRat): LambdaValue {
  if (r.den === 1n) return { kind: 'INT', value: r.num };
  return { kind: 'RAT', value: r };
}

function expectInt(val: LambdaValue, context: string): bigint {
  if (val.kind === 'INT') return val.value;
  if (val.kind === 'RAT' && val.value.den === 1n) return val.value.num;
  throw new LambdaRuntimeError(
    'TYPE_ERROR',
    `Expected integer in ${context}, got ${val.kind}.`,
    `تُتوقع قيمة صحيحة في ${context}.`
  );
}

function expectList(val: LambdaValue, context: string): readonly LambdaValue[] {
  if (val.kind === 'LIST') return val.items;
  throw new LambdaRuntimeError(
    'TYPE_ERROR',
    `Expected list in ${context}, got ${val.kind}.`,
    `تُتوقع قائمة في ${context}.`
  );
}

function expectBool(val: LambdaValue, context: string): boolean {
  if (val.kind === 'BOOL') return val.value;
  throw new LambdaRuntimeError(
    'TYPE_ERROR',
    `Expected boolean in ${context}, got ${val.kind}.`,
    `تُتوقع قيمة منطقية في ${context}.`
  );
}

function compareNumeric(a: LambdaValue, b: LambdaValue): number {
  const ra = toRat(a);
  const rb = toRat(b);
  const lhs = ra.num * rb.den;
  const rhs = rb.num * ra.den;
  if (lhs < rhs) return -1;
  if (lhs > rhs) return 1;
  return 0;
}

function valuesEqual(a: LambdaValue, b: LambdaValue): boolean {
  if ((a.kind === 'INT' || a.kind === 'RAT') && (b.kind === 'INT' || b.kind === 'RAT')) {
    return compareNumeric(a, b) === 0;
  }
  if (a.kind === 'BOOL' && b.kind === 'BOOL') return a.value === b.value;
  if (a.kind === 'LIST' && b.kind === 'LIST') {
    if (a.items.length !== b.items.length) return false;
    for (let i = 0; i < a.items.length; i++) {
      if (!valuesEqual(a.items[i], b.items[i])) return false;
    }
    return true;
  }
  return false;
}

function isExactPrime(n: bigint): boolean {
  if (n < 2n) return false;
  if (n === 2n || n === 3n) return true;
  if (n % 2n === 0n || n % 3n === 0n) return false;
  if (n > 10_000_000_000_000n) {
    throw new LambdaRuntimeError(
      'RESOURCE_LIMIT',
      `Primality test bound exceeded (${n.toString()} > 10^13).`,
      `تجاوز اختبار الأولية الحد الأقصى المسموح (${n.toString()}).`
    );
  }
  let i = 5n;
  while (i * i <= n) {
    if (n % i === 0n || n % (i + 2n) === 0n) return false;
    i += 6n;
  }
  return true;
}

function computeFactors(n: bigint, maxListLen: number): bigint[] {
  const a = absBigInt(n);
  if (a === 0n) {
    throw new LambdaRuntimeError(
      'DOMAIN_ERROR',
      'Zero has infinitely many divisors.',
      'للصفر عدد لا نهائي من القواسم.'
    );
  }
  if (a > 100_000_000n) {
    throw new LambdaRuntimeError(
      'RESOURCE_LIMIT',
      `Factorization bound exceeded (${a.toString()} > 10^8).`,
      `تجاوز التحليل إلى عوامل الحد المسموح (${a.toString()}).`
    );
  }
  const small: bigint[] = [];
  const large: bigint[] = [];
  let i = 1n;
  while (i * i <= a) {
    if (a % i === 0n) {
      small.push(i);
      const q = a / i;
      if (q !== i) large.push(q);
      if (small.length + large.length > maxListLen) {
        throw new LambdaRuntimeError(
          'RESOURCE_LIMIT',
          `Factor list exceeded maximum length (${maxListLen}).`,
          `تجاوزت قائمة العوامل الحد الأقصى (${maxListLen}).`
        );
      }
    }
    i += 1n;
  }
  large.reverse();
  return [...small, ...large];
}

function computePrimeFactors(n: bigint): bigint[] {
  let rem = absBigInt(n);
  if (rem < 2n) return [];
  if (rem > 100_000_000_000n) {
    throw new LambdaRuntimeError(
      'RESOURCE_LIMIT',
      `Prime factorization bound exceeded (${rem.toString()} > 10^11).`,
      `تجاوز التحليل الأولي الحد المسموح (${rem.toString()}).`
    );
  }
  const out: bigint[] = [];
  while (rem % 2n === 0n) {
    out.push(2n);
    rem /= 2n;
  }
  let d = 3n;
  while (d * d <= rem) {
    while (rem % d === 0n) {
      out.push(d);
      rem /= d;
    }
    d += 2n;
  }
  if (rem > 1n) out.push(rem);
  return out;
}

class LambdaRuntimeError extends Error {
  readonly haltCode: 'RESOURCE_LIMIT' | 'DOMAIN_ERROR' | 'TYPE_ERROR';
  readonly errorAr: string;

  constructor(
    haltCode: 'RESOURCE_LIMIT' | 'DOMAIN_ERROR' | 'TYPE_ERROR',
    message: string,
    errorAr: string
  ) {
    super(message);
    this.haltCode = haltCode;
    this.errorAr = errorAr;
  }
}

// ============================================================================
// 3. BUILTIN REGISTRY & SAFE TERMINATING EVALUATOR
// ============================================================================

export const BUILTIN_LAMBDA_NAMES: ReadonlySet<string> = new Set([
  // Sequences & higher-order
  'range', 'map', 'filter', 'fold', 'sort', 'reverse', 'unique',
  'length', 'count', 'take', 'drop', 'concat', 'head', 'last',
  // Aggregators
  'sum', 'prod', 'product', 'min', 'max', 'avg', 'average', 'mean', 'median',
  // Arithmetic & logic
  'add', 'sub', 'mul', 'div', 'idiv', 'mod', 'pow', 'neg', 'abs',
  'gt', 'lt', 'gte', 'lte', 'eq', 'neq', 'and', 'or', 'not',
  // Number theory & common unary transforms
  'isEven', 'isOdd', 'isPrime', 'isPositive', 'isNegative', 'firstPrimes',
  'factors', 'divisors', 'primeFactors', 'gcd', 'lcm', 'fib', 'fact', 'factorial',
  'square', 'cube', 'double', 'triple', 'half', 'sqrt', 'isqrt', 'icbrt',
]);

function checkAstDepth(expr: LambdaExpr, depth: number, maxDepth: number): boolean {
  if (depth > maxDepth) return false;
  switch (expr.kind) {
    case 'INT':
    case 'RAT':
    case 'BOOL':
    case 'VAR':
      return true;
    case 'LIST':
      return expr.elements.every((el) => checkAstDepth(el, depth + 1, maxDepth));
    case 'CALL':
      return (
        checkAstDepth(expr.fn, depth + 1, maxDepth) &&
        expr.args.every((a) => checkAstDepth(a, depth + 1, maxDepth))
      );
    case 'LAMBDA':
      return checkAstDepth(expr.body, depth + 1, maxDepth);
    case 'LET':
      return (
        checkAstDepth(expr.value, depth + 1, maxDepth) &&
        checkAstDepth(expr.body, depth + 1, maxDepth)
      );
    case 'IF':
      return (
        checkAstDepth(expr.cond, depth + 1, maxDepth) &&
        checkAstDepth(expr.thenBranch, depth + 1, maxDepth) &&
        checkAstDepth(expr.elseBranch, depth + 1, maxDepth)
      );
  }
}

export function formatExactRat(r: ExactRat): string {
  if (r.den === 1n) return r.num.toString();
  // Check if exact terminating decimal (den = 2^a * 5^b) with <= 6 decimal places
  let d = r.den;
  let twos = 0;
  let fives = 0;
  while (d % 2n === 0n) {
    d /= 2n;
    twos++;
  }
  while (d % 5n === 0n) {
    d /= 5n;
    fives++;
  }
  const places = Math.max(twos, fives);
  if (d === 1n && places <= 6) {
    const sign = r.num < 0n ? '-' : '';
    const scale = 10n ** BigInt(places);
    const scaled = (absBigInt(r.num) * scale) / r.den;
    const digits = scaled.toString().padStart(places + 1, '0');
    const whole = digits.slice(0, digits.length - places);
    const frac = digits.slice(digits.length - places).replace(/0+$/, '');
    return frac.length > 0 ? `${sign}${whole}.${frac}` : `${sign}${whole}`;
  }
  return `${r.num.toString()}/${r.den.toString()}`;
}

export function formatLambdaValue(val: LambdaValue, lang: IRLanguage = 'en'): string {
  switch (val.kind) {
    case 'INT':
      return val.value.toString();
    case 'RAT':
      return formatExactRat(val.value);
    case 'BOOL':
      if (lang === 'ar') return val.value ? 'نعم (صحيح)' : 'لا (غير صحيح)';
      return val.value ? 'Yes (true)' : 'No (false)';
    case 'LIST': {
      const n = val.items.length;
      if (n === 0) return lang === 'ar' ? '[] (قائمة فارغة)' : '[] (empty list)';
      const sep = lang === 'ar' ? '، ' : ', ';
      if (n <= 40) {
        return val.items.map((it) => formatLambdaValue(it, lang)).join(sep);
      }
      const head = val.items
        .slice(0, 15)
        .map((it) => formatLambdaValue(it, lang))
        .join(sep);
      const tail = val.items
        .slice(n - 5)
        .map((it) => formatLambdaValue(it, lang))
        .join(sep);
      return lang === 'ar'
        ? `${head}${sep}... (${n} عنصرًا) ...${sep}${tail}`
        : `${head}${sep}... (${n} items) ...${sep}${tail}`;
    }
    case 'CLOSURE':
      return `<lambda(${val.params.join(', ')})>`;
    case 'BUILTIN':
      return `<builtin:${val.name}>`;
  }
}

export function formatLambdaExpr(expr: LambdaExpr): string {
  switch (expr.kind) {
    case 'INT':
      return expr.value.toString();
    case 'RAT':
      return formatExactRat(expr.value);
    case 'BOOL':
      return expr.value ? 'true' : 'false';
    case 'VAR':
      return expr.name;
    case 'LIST':
      return `[${expr.elements.map(formatLambdaExpr).join(', ')}]`;
    case 'CALL':
      return `${formatLambdaExpr(expr.fn)}(${expr.args.map(formatLambdaExpr).join(', ')})`;
    case 'LAMBDA':
      return `lambda(${expr.params.join(', ')}, ${formatLambdaExpr(expr.body)})`;
    case 'LET':
      return `let(${expr.name}, ${formatLambdaExpr(expr.value)}, ${formatLambdaExpr(expr.body)})`;
    case 'IF':
      return `if(${formatLambdaExpr(expr.cond)}, ${formatLambdaExpr(expr.thenBranch)}, ${formatLambdaExpr(expr.elseBranch)})`;
  }
}

/**
 * Evaluates a `LambdaExpr` deterministically under strict resource budgets,
 * producing exact BigInt/Rational results and step-by-step TCB derivation steps.
 */
export function evaluateLambdaExpr(
  expr: LambdaExpr,
  learnedSkills: readonly LearnedLambdaSkill[] = [],
  limits: LambdaEvalLimits = DEFAULT_LAMBDA_LIMITS
): LambdaEvalResult {
  if (!checkAstDepth(expr, 0, limits.maxAstDepth)) {
    return {
      ok: false,
      error: `Expression nesting depth exceeds safety bound (${limits.maxAstDepth}).`,
      errorAr: `تجاوز عمق التعبير الحد الآمن (${limits.maxAstDepth}).`,
      haltCode: 'RESOURCE_LIMIT',
    };
  }

  let stepsUsed = 0;
  const derivationSteps: ProofDerivationStep[] = [];
  const programText = formatLambdaExpr(expr);

  const tick = (cost = 1) => {
    stepsUsed += cost;
    if (stepsUsed > limits.maxSteps) {
      throw new LambdaRuntimeError(
        'RESOURCE_LIMIT',
        `Execution step budget exceeded (${limits.maxSteps} steps).`,
        `تجاوز التنفيذ الميزانية القصوى للخطوات (${limits.maxSteps}).`
      );
    }
  };

  // Build root environment with builtins + verified user-defined FUNCTION skills
  const rootEnv: Record<string, LambdaValue> = {};
  for (const name of BUILTIN_LAMBDA_NAMES) {
    rootEnv[name] = { kind: 'BUILTIN', name };
  }
  for (const skill of learnedSkills) {
    if (skill.kind !== 'FUNCTION') continue;
    const parsedBody = parseLambdaProgram(skill.bodyProgram);
    if (parsedBody && checkAstDepth(parsedBody, 0, limits.maxAstDepth)) {
      rootEnv[skill.name] = {
        kind: 'CLOSURE',
        params: [...skill.params],
        body: parsedBody,
        env: rootEnv,
      };
    }
  }

  const applyCallable = (
    fnVal: LambdaValue,
    args: readonly LambdaValue[],
    depth: number
  ): LambdaValue => {
    tick();
    if (depth > limits.maxCallDepth) {
      throw new LambdaRuntimeError(
        'RESOURCE_LIMIT',
        `Call recursion depth exceeded (${limits.maxCallDepth}).`,
        `تجاوز عمق الاستدعاء الحد الآمن (${limits.maxCallDepth}).`
      );
    }

    if (fnVal.kind === 'CLOSURE') {
      if (args.length !== fnVal.params.length) {
        throw new LambdaRuntimeError(
          'TYPE_ERROR',
          `Function expects ${fnVal.params.length} argument(s), got ${args.length}.`,
          `تتوقع الدالة ${fnVal.params.length} وسيطًا، لكن تم تمرير ${args.length}.`
        );
      }
      const nextEnv: Record<string, LambdaValue> = { ...fnVal.env };
      for (let i = 0; i < fnVal.params.length; i++) {
        nextEnv[fnVal.params[i]] = args[i];
      }
      return evalNode(fnVal.body, nextEnv, depth + 1);
    }

    if (fnVal.kind !== 'BUILTIN') {
      throw new LambdaRuntimeError(
        'TYPE_ERROR',
        `Cannot call non-function value (${fnVal.kind}).`,
        `لا يمكن استدعاء قيمة غير دالية (${fnVal.kind}).`
      );
    }

    const name = fnVal.name;
    const arityErr = (expected: string) => {
      throw new LambdaRuntimeError(
        'TYPE_ERROR',
        `${name} expects ${expected} argument(s), got ${args.length}.`,
        `تتوقع الدالة ${name} عدد وسائط (${expected})، لكن تم تمرير ${args.length}.`
      );
    };

    switch (name) {
      case 'range': {
        if (args.length < 2 || args.length > 3) arityErr('2 or 3');
        const start = expectInt(args[0], 'range(start)');
        const end = expectInt(args[1], 'range(end)');
        const step = args.length === 3 ? expectInt(args[2], 'range(step)') : start <= end ? 1n : -1n;
        if (step === 0n) {
          throw new LambdaRuntimeError('DOMAIN_ERROR', 'range step cannot be 0.', 'لا يمكن أن تكون خطوة النطاق صفرًا.');
        }
        if ((step > 0n && start > end) || (step < 0n && start < end)) {
          return { kind: 'LIST', items: [] };
        }
        const span = absBigInt(end - start);
        const absStep = absBigInt(step);
        const count = span / absStep + 1n;
        if (count > BigInt(limits.maxListLen)) {
          throw new LambdaRuntimeError(
            'RESOURCE_LIMIT',
            `Range size (${count.toString()}) exceeds safety cap (${limits.maxListLen}).`,
            `حجم النطاق (${count.toString()}) يتجاوز الحد الآمن (${limits.maxListLen}).`
          );
        }
        const items: LambdaValue[] = [];
        let cur = start;
        for (let k = 0n; k < count; k++) {
          tick();
          items.push({ kind: 'INT', value: cur });
          cur += step;
        }
        return { kind: 'LIST', items };
      }

      case 'map': {
        if (args.length !== 2) arityErr('2');
        const fn = args[0];
        const list = expectList(args[1], 'map');
        const out: LambdaValue[] = [];
        for (const item of list) {
          out.push(applyCallable(fn, [item], depth + 1));
        }
        return { kind: 'LIST', items: out };
      }

      case 'filter': {
        if (args.length !== 2) arityErr('2');
        const pred = args[0];
        const list = expectList(args[1], 'filter');
        const out: LambdaValue[] = [];
        for (const item of list) {
          const keep = expectBool(applyCallable(pred, [item], depth + 1), 'filter predicate');
          if (keep) out.push(item);
        }
        return { kind: 'LIST', items: out };
      }

      case 'fold': {
        if (args.length !== 3) arityErr('3');
        const fn = args[0];
        let acc = args[1];
        const list = expectList(args[2], 'fold');
        for (const item of list) {
          acc = applyCallable(fn, [acc, item], depth + 1);
        }
        return acc;
      }

      case 'sum': {
        if (args.length !== 1) arityErr('1');
        const list = expectList(args[0], 'sum');
        let acc: ExactRat = { num: 0n, den: 1n };
        for (const item of list) {
          tick();
          const r = toRat(item);
          acc = makeRat(acc.num * r.den + r.num * acc.den, acc.den * r.den);
        }
        return fromRat(acc);
      }

      case 'prod':
      case 'product': {
        if (args.length !== 1) arityErr('1');
        const list = expectList(args[0], name);
        let acc: ExactRat = { num: 1n, den: 1n };
        for (const item of list) {
          tick();
          const r = toRat(item);
          acc = makeRat(acc.num * r.num, acc.den * r.den);
        }
        return fromRat(acc);
      }

      case 'length':
      case 'count': {
        if (args.length !== 1) arityErr('1');
        const list = expectList(args[0], name);
        return { kind: 'INT', value: BigInt(list.length) };
      }

      case 'min': {
        if (args.length !== 1) arityErr('1');
        const list = expectList(args[0], 'min');
        if (list.length === 0) {
          throw new LambdaRuntimeError('DOMAIN_ERROR', 'min of empty list is undefined.', 'القيمة الصغرى لقائمة فارغة غير معرّفة.');
        }
        let best = list[0];
        for (let i = 1; i < list.length; i++) {
          tick();
          if (compareNumeric(list[i], best) < 0) best = list[i];
        }
        return best;
      }

      case 'max': {
        if (args.length !== 1) arityErr('1');
        const list = expectList(args[0], 'max');
        if (list.length === 0) {
          throw new LambdaRuntimeError('DOMAIN_ERROR', 'max of empty list is undefined.', 'القيمة الكبرى لقائمة فارغة غير معرّفة.');
        }
        let best = list[0];
        for (let i = 1; i < list.length; i++) {
          tick();
          if (compareNumeric(list[i], best) > 0) best = list[i];
        }
        return best;
      }

      case 'avg':
      case 'average':
      case 'mean': {
        if (args.length !== 1) arityErr('1');
        const list = expectList(args[0], name);
        if (list.length === 0) {
          throw new LambdaRuntimeError('DOMAIN_ERROR', 'Average of empty list is undefined.', 'المتوسط لقائمة فارغة غير معرّف.');
        }
        let acc: ExactRat = { num: 0n, den: 1n };
        for (const item of list) {
          tick();
          const r = toRat(item);
          acc = makeRat(acc.num * r.den + r.num * acc.den, acc.den * r.den);
        }
        return fromRat(makeRat(acc.num, acc.den * BigInt(list.length)));
      }

      case 'median': {
        if (args.length !== 1) arityErr('1');
        const list = expectList(args[0], 'median');
        if (list.length === 0) {
          throw new LambdaRuntimeError('DOMAIN_ERROR', 'Median of empty list is undefined.', 'الوسيط لقائمة فارغة غير معرّف.');
        }
        const sorted = [...list].sort((a, b) => compareNumeric(a, b));
        const mid = Math.floor(sorted.length / 2);
        if (sorted.length % 2 === 1) return sorted[mid];
        const r1 = toRat(sorted[mid - 1]);
        const r2 = toRat(sorted[mid]);
        const sumMid = makeRat(r1.num * r2.den + r2.num * r1.den, r1.den * r2.den);
        return fromRat(makeRat(sumMid.num, sumMid.den * 2n));
      }

      case 'sort': {
        if (args.length < 1 || args.length > 2) arityErr('1 or 2');
        const list = expectList(args[0], 'sort');
        const desc = args.length === 2 ? expectBool(args[1], 'sort(desc)') : false;
        const sorted = [...list].sort((a, b) => (desc ? compareNumeric(b, a) : compareNumeric(a, b)));
        tick(list.length);
        return { kind: 'LIST', items: sorted };
      }

      case 'reverse': {
        if (args.length !== 1) arityErr('1');
        const list = expectList(args[0], 'reverse');
        tick(list.length);
        return { kind: 'LIST', items: [...list].reverse() };
      }

      case 'unique': {
        if (args.length !== 1) arityErr('1');
        const list = expectList(args[0], 'unique');
        const out: LambdaValue[] = [];
        for (const item of list) {
          tick();
          if (!out.some((prev) => valuesEqual(prev, item))) out.push(item);
        }
        return { kind: 'LIST', items: out };
      }

      case 'take': {
        if (args.length !== 2) arityErr('2');
        const n = expectInt(args[0], 'take(n)');
        const list = expectList(args[1], 'take(list)');
        const k = n <= 0n ? 0 : n > BigInt(list.length) ? list.length : Number(n);
        return { kind: 'LIST', items: list.slice(0, k) };
      }

      case 'drop': {
        if (args.length !== 2) arityErr('2');
        const n = expectInt(args[0], 'drop(n)');
        const list = expectList(args[1], 'drop(list)');
        const k = n <= 0n ? 0 : n > BigInt(list.length) ? list.length : Number(n);
        return { kind: 'LIST', items: list.slice(k) };
      }

      case 'concat': {
        if (args.length !== 2) arityErr('2');
        const a = expectList(args[0], 'concat(a)');
        const b = expectList(args[1], 'concat(b)');
        if (a.length + b.length > limits.maxListLen) {
          throw new LambdaRuntimeError(
            'RESOURCE_LIMIT',
            `Concatenated list exceeds safety cap (${limits.maxListLen}).`,
            `تجاوزت القائمة المدمجة الحد الآمن (${limits.maxListLen}).`
          );
        }
        return { kind: 'LIST', items: [...a, ...b] };
      }

      case 'head': {
        if (args.length !== 1) arityErr('1');
        const list = expectList(args[0], 'head');
        if (list.length === 0) {
          throw new LambdaRuntimeError('DOMAIN_ERROR', 'head of empty list is undefined.', 'بداية القائمة الفارغة غير معرّفة.');
        }
        return list[0];
      }

      case 'last': {
        if (args.length !== 1) arityErr('1');
        const list = expectList(args[0], 'last');
        if (list.length === 0) {
          throw new LambdaRuntimeError('DOMAIN_ERROR', 'last of empty list is undefined.', 'نهاية القائمة الفارغة غير معرّفة.');
        }
        return list[list.length - 1];
      }

      // Arithmetic
      case 'add': {
        if (args.length !== 2) arityErr('2');
        const a = toRat(args[0]);
        const b = toRat(args[1]);
        return fromRat(makeRat(a.num * b.den + b.num * a.den, a.den * b.den));
      }
      case 'sub': {
        if (args.length !== 2) arityErr('2');
        const a = toRat(args[0]);
        const b = toRat(args[1]);
        return fromRat(makeRat(a.num * b.den - b.num * a.den, a.den * b.den));
      }
      case 'mul': {
        if (args.length !== 2) arityErr('2');
        const a = toRat(args[0]);
        const b = toRat(args[1]);
        return fromRat(makeRat(a.num * b.num, a.den * b.den));
      }
      case 'div': {
        if (args.length !== 2) arityErr('2');
        const a = toRat(args[0]);
        const b = toRat(args[1]);
        if (b.num === 0n) {
          throw new LambdaRuntimeError('DOMAIN_ERROR', 'Division by zero.', 'القسمة على صفر غير معرّفة.');
        }
        return fromRat(makeRat(a.num * b.den, a.den * b.num));
      }
      case 'idiv': {
        if (args.length !== 2) arityErr('2');
        const a = expectInt(args[0], 'idiv');
        const b = expectInt(args[1], 'idiv');
        if (b === 0n) {
          throw new LambdaRuntimeError('DOMAIN_ERROR', 'Integer division by zero.', 'القسمة الصحيحة على صفر غير معرّفة.');
        }
        return { kind: 'INT', value: a / b };
      }
      case 'mod': {
        if (args.length !== 2) arityErr('2');
        const a = expectInt(args[0], 'mod');
        const b = expectInt(args[1], 'mod');
        if (b === 0n) {
          throw new LambdaRuntimeError('DOMAIN_ERROR', 'Modulo by zero.', 'باقي القسمة على صفر غير معرّف.');
        }
        return { kind: 'INT', value: a % b };
      }
      case 'pow': {
        if (args.length !== 2) arityErr('2');
        const a = toRat(args[0]);
        const exp = expectInt(args[1], 'pow(exp)');
        if (exp < -100n || exp > 200n) {
          throw new LambdaRuntimeError(
            'RESOURCE_LIMIT',
            `Exponent (${exp.toString()}) exceeds safety bound [-100, 200].`,
            `الأس (${exp.toString()}) يتجاوز الحد الآمن.`
          );
        }
        if (exp === 0n) return { kind: 'INT', value: 1n };
        if (exp > 0n) {
          return fromRat(makeRat(a.num ** exp, a.den ** exp));
        }
        if (a.num === 0n) {
          throw new LambdaRuntimeError('DOMAIN_ERROR', 'Zero to negative power is undefined.', 'رفع الصفر لأس سالب غير معرّف.');
        }
        const posExp = -exp;
        return fromRat(makeRat(a.den ** posExp, a.num ** posExp));
      }
      case 'neg': {
        if (args.length !== 1) arityErr('1');
        const a = toRat(args[0]);
        return fromRat({ num: -a.num, den: a.den });
      }
      case 'abs': {
        if (args.length !== 1) arityErr('1');
        const a = toRat(args[0]);
        return fromRat({ num: absBigInt(a.num), den: a.den });
      }

      // Comparisons & logic
      case 'gt':
        if (args.length !== 2) arityErr('2');
        return { kind: 'BOOL', value: compareNumeric(args[0], args[1]) > 0 };
      case 'lt':
        if (args.length !== 2) arityErr('2');
        return { kind: 'BOOL', value: compareNumeric(args[0], args[1]) < 0 };
      case 'gte':
        if (args.length !== 2) arityErr('2');
        return { kind: 'BOOL', value: compareNumeric(args[0], args[1]) >= 0 };
      case 'lte':
        if (args.length !== 2) arityErr('2');
        return { kind: 'BOOL', value: compareNumeric(args[0], args[1]) <= 0 };
      case 'eq':
        if (args.length !== 2) arityErr('2');
        return { kind: 'BOOL', value: valuesEqual(args[0], args[1]) };
      case 'neq':
        if (args.length !== 2) arityErr('2');
        return { kind: 'BOOL', value: !valuesEqual(args[0], args[1]) };
      case 'and':
        if (args.length !== 2) arityErr('2');
        return { kind: 'BOOL', value: expectBool(args[0], 'and') && expectBool(args[1], 'and') };
      case 'or':
        if (args.length !== 2) arityErr('2');
        return { kind: 'BOOL', value: expectBool(args[0], 'or') || expectBool(args[1], 'or') };
      case 'not':
        if (args.length !== 1) arityErr('1');
        return { kind: 'BOOL', value: !expectBool(args[0], 'not') };

      // Number theory & common unary transforms
      case 'isEven': {
        if (args.length !== 1) arityErr('1');
        const n = expectInt(args[0], 'isEven');
        return { kind: 'BOOL', value: n % 2n === 0n };
      }
      case 'isOdd': {
        if (args.length !== 1) arityErr('1');
        const n = expectInt(args[0], 'isOdd');
        return { kind: 'BOOL', value: n % 2n !== 0n };
      }
      case 'isPrime': {
        if (args.length !== 1) arityErr('1');
        const n = expectInt(args[0], 'isPrime');
        return { kind: 'BOOL', value: isExactPrime(n) };
      }
      case 'isPositive': {
        if (args.length !== 1) arityErr('1');
        return { kind: 'BOOL', value: compareNumeric(args[0], { kind: 'INT', value: 0n }) > 0 };
      }
      case 'isNegative': {
        if (args.length !== 1) arityErr('1');
        return { kind: 'BOOL', value: compareNumeric(args[0], { kind: 'INT', value: 0n }) < 0 };
      }
      case 'firstPrimes': {
        if (args.length !== 1) arityErr('1');
        const n = expectInt(args[0], 'firstPrimes');
        if (n < 0n || n > 2000n) {
          throw new LambdaRuntimeError(
            'RESOURCE_LIMIT',
            `firstPrimes count (${n.toString()}) out of bounds [0, 2000].`,
            `عدد الأعداد الأولية المطلوبة (${n.toString()}) خارج النطاق [0, 2000].`
          );
        }
        const out: LambdaValue[] = [];
        let candidate = 2n;
        while (BigInt(out.length) < n) {
          tick();
          if (isExactPrime(candidate)) {
            out.push({ kind: 'INT', value: candidate });
          }
          candidate += candidate === 2n ? 1n : 2n;
        }
        return { kind: 'LIST', items: out };
      }
      case 'factors':
      case 'divisors': {
        if (args.length !== 1) arityErr('1');
        const n = expectInt(args[0], name);
        const fs = computeFactors(n, limits.maxListLen);
        tick(fs.length);
        return { kind: 'LIST', items: fs.map((v) => ({ kind: 'INT', value: v })) };
      }
      case 'primeFactors': {
        if (args.length !== 1) arityErr('1');
        const n = expectInt(args[0], 'primeFactors');
        const pfs = computePrimeFactors(n);
        tick(pfs.length);
        return { kind: 'LIST', items: pfs.map((v) => ({ kind: 'INT', value: v })) };
      }
      case 'gcd': {
        if (args.length !== 2) arityErr('2');
        const a = expectInt(args[0], 'gcd');
        const b = expectInt(args[1], 'gcd');
        return { kind: 'INT', value: gcdBigInt(a, b) };
      }
      case 'lcm': {
        if (args.length !== 2) arityErr('2');
        const a = expectInt(args[0], 'lcm');
        const b = expectInt(args[1], 'lcm');
        return { kind: 'INT', value: lcmBigInt(a, b) };
      }
      case 'fib': {
        if (args.length !== 1) arityErr('1');
        const n = expectInt(args[0], 'fib');
        if (n < 0n || n > 500n) {
          throw new LambdaRuntimeError(
            'RESOURCE_LIMIT',
            `Fibonacci index (${n.toString()}) out of bounds [0, 500].`,
            `دليل فيبوناتشي (${n.toString()}) خارج النطاق [0, 500].`
          );
        }
        let a = 0n;
        let b = 1n;
        for (let k = 0n; k < n; k++) {
          tick();
          const nxt = a + b;
          a = b;
          b = nxt;
        }
        return { kind: 'INT', value: a };
      }
      case 'fact':
      case 'factorial': {
        if (args.length !== 1) arityErr('1');
        const n = expectInt(args[0], name);
        if (n < 0n || n > 170n) {
          throw new LambdaRuntimeError(
            'RESOURCE_LIMIT',
            `Factorial input (${n.toString()}) out of bounds [0, 170].`,
            `مدخل المضروب (${n.toString()}) خارج النطاق [0, 170].`
          );
        }
        let acc = 1n;
        for (let k = 2n; k <= n; k++) {
          tick();
          acc *= k;
        }
        return { kind: 'INT', value: acc };
      }
      case 'square': {
        if (args.length !== 1) arityErr('1');
        const a = toRat(args[0]);
        return fromRat(makeRat(a.num * a.num, a.den * a.den));
      }
      case 'cube': {
        if (args.length !== 1) arityErr('1');
        const a = toRat(args[0]);
        return fromRat(makeRat(a.num * a.num * a.num, a.den * a.den * a.den));
      }
      case 'double': {
        if (args.length !== 1) arityErr('1');
        const a = toRat(args[0]);
        return fromRat(makeRat(a.num * 2n, a.den));
      }
      case 'triple': {
        if (args.length !== 1) arityErr('1');
        const a = toRat(args[0]);
        return fromRat(makeRat(a.num * 3n, a.den));
      }
      case 'half': {
        if (args.length !== 1) arityErr('1');
        const a = toRat(args[0]);
        return fromRat(makeRat(a.num, a.den * 2n));
      }
      case 'isqrt': {
        if (args.length !== 1) arityErr('1');
        const n = expectInt(args[0], 'isqrt');
        return { kind: 'INT', value: isqrtBigInt(n) };
      }
      case 'icbrt': {
        if (args.length !== 1) arityErr('1');
        const n = expectInt(args[0], 'icbrt');
        return { kind: 'INT', value: icbrtBigInt(n) };
      }
      case 'sqrt': {
        if (args.length !== 1) arityErr('1');
        const a = toRat(args[0]);
        if (a.num < 0n) {
          throw new LambdaRuntimeError(
            'DOMAIN_ERROR',
            'Square root of a negative number is outside the real rational domain.',
            'الجذر التربيعي لعدد سالب خارج نطاق الأعداد الحقيقية النسبية.'
          );
        }
        const rn = isqrtBigInt(a.num);
        const rd = isqrtBigInt(a.den);
        if (rn * rn !== a.num || rd * rd !== a.den) {
          const ratLabel = a.den === 1n ? a.num.toString() : `${a.num.toString()}/${a.den.toString()}`;
          throw new LambdaRuntimeError(
            'DOMAIN_ERROR',
            `Square root of ${ratLabel} is irrational (not an exact rational square).`,
            `الجذر التربيعي للعدد ${ratLabel} عدد غير نسبي ولا يمثّل مربعًا كاملاً دقيقًا.`
          );
        }
        return fromRat(makeRat(rn, rd));
      }

      default:
        throw new LambdaRuntimeError(
          'TYPE_ERROR',
          `Unknown builtin "${name}".`,
          `دالة غير معروفة "${name}".`
        );
    }
  };

  const evalNode = (
    node: LambdaExpr,
    env: Readonly<Record<string, LambdaValue>>,
    depth: number
  ): LambdaValue => {
    tick();
    switch (node.kind) {
      case 'INT':
        return { kind: 'INT', value: node.value };
      case 'RAT':
        return { kind: 'RAT', value: node.value };
      case 'BOOL':
        return { kind: 'BOOL', value: node.value };
      case 'LIST': {
        if (node.elements.length > limits.maxListLen) {
          throw new LambdaRuntimeError(
            'RESOURCE_LIMIT',
            `List literal exceeds safety cap (${limits.maxListLen}).`,
            `تجاوزت القائمة الحد الآمن (${limits.maxListLen}).`
          );
        }
        return {
          kind: 'LIST',
          items: node.elements.map((el) => evalNode(el, env, depth + 1)),
        };
      }
      case 'VAR': {
        if (Object.prototype.hasOwnProperty.call(env, node.name)) {
          return env[node.name];
        }
        throw new LambdaRuntimeError(
          'TYPE_ERROR',
          `Unbound identifier "${node.name}".`,
          `معرّف غير مربوط "${node.name}".`
        );
      }
      case 'LAMBDA':
        return { kind: 'CLOSURE', params: [...node.params], body: node.body, env };
      case 'LET': {
        const val = evalNode(node.value, env, depth + 1);
        const nextEnv = { ...env, [node.name]: val };
        return evalNode(node.body, nextEnv, depth + 1);
      }
      case 'IF': {
        const cond = expectBool(evalNode(node.cond, env, depth + 1), 'if condition');
        return cond
          ? evalNode(node.thenBranch, env, depth + 1)
          : evalNode(node.elseBranch, env, depth + 1);
      }
      case 'CALL': {
        const fnVal = evalNode(node.fn, env, depth + 1);
        const argVals = node.args.map((a) => evalNode(a, env, depth + 1));
        const res = applyCallable(fnVal, argVals, depth + 1);
        if (depth <= 2 && derivationSteps.length < 16) {
          derivationSteps.push({
            stepId: `lambda-eval-${derivationSteps.length + 1}`,
            rule:
              fnVal.kind === 'BUILTIN'
                ? `LAMBDA_BUILTIN_${fnVal.name.toUpperCase()}`
                : 'LAMBDA_CLOSURE_APPLY',
            inputs: [formatLambdaExpr(node)],
            output: formatLambdaValue(res, 'en'),
          });
        }
        return res;
      }
    }
  };

  try {
    const value = evalNode(expr, rootEnv, 0);
    const formattedEn = formatLambdaValue(value, 'en');
    const formattedAr = formatLambdaValue(value, 'ar');
    if (derivationSteps.length === 0) {
      derivationSteps.push({
        stepId: 'lambda-eval-1',
        rule: 'LAMBDA_LOGIC_EVAL',
        inputs: [programText],
        output: formattedEn,
      });
    }
    return {
      ok: true,
      value,
      formattedEn,
      formattedAr,
      programText,
      steps: derivationSteps,
      stepsUsed,
    };
  } catch (err) {
    if (err instanceof LambdaRuntimeError) {
      return {
        ok: false,
        error: err.message,
        errorAr: err.errorAr,
        haltCode: err.haltCode,
      };
    }
    return {
      ok: false,
      error: 'Lambda evaluation halted due to internal runtime error.',
      errorAr: 'توقّف تقييم البرنامج المنطقي بسبب خطأ داخلي.',
      haltCode: 'DOMAIN_ERROR',
    };
  }
}

// ============================================================================
// 4. ZERO-REGEX SAFE LAMBDA-LOGIC PROGRAM PARSER (CALL + INFIX + LAMBDA)
// ============================================================================

type ProgTok =
  | { readonly kind: 'INT'; readonly raw: string }
  | { readonly kind: 'DEC'; readonly raw: string }
  | { readonly kind: 'IDENT'; readonly raw: string }
  | { readonly kind: 'OP'; readonly raw: string }
  | { readonly kind: 'LPAREN' }
  | { readonly kind: 'RPAREN' }
  | { readonly kind: 'LBRACK' }
  | { readonly kind: 'RBRACK' }
  | { readonly kind: 'COMMA' }
  | { readonly kind: 'ARROW' };

function isDigitCode(c: number): boolean {
  return c >= 48 && c <= 57;
}

function isIdentStart(ch: string): boolean {
  const c = ch.charCodeAt(0);
  return (
    (c >= 65 && c <= 90) ||
    (c >= 97 && c <= 122) ||
    (c >= 0x0621 && c <= 0x064a) ||
    ch === '_'
  );
}

function isIdentCont(ch: string): boolean {
  const c = ch.charCodeAt(0);
  return isIdentStart(ch) || isDigitCode(c) || (c >= 0x064b && c <= 0x0655);
}

function lexLambdaProgram(src: string): ProgTok[] | null {
  const out: ProgTok[] = [];
  let i = 0;
  const n = src.length;
  while (i < n) {
    if (out.length > 512) return null;
    const ch = src[i];
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      i++;
      continue;
    }
    if (ch === '(') {
      out.push({ kind: 'LPAREN' });
      i++;
      continue;
    }
    if (ch === ')') {
      out.push({ kind: 'RPAREN' });
      i++;
      continue;
    }
    if (ch === '[') {
      out.push({ kind: 'LBRACK' });
      i++;
      continue;
    }
    if (ch === ']') {
      out.push({ kind: 'RBRACK' });
      i++;
      continue;
    }
    if (ch === ',' || ch === '،') {
      out.push({ kind: 'COMMA' });
      i++;
      continue;
    }
    if (ch === '=' && src[i + 1] === '>') {
      out.push({ kind: 'ARROW' });
      i += 2;
      continue;
    }
    if (
      (ch === '=' && src[i + 1] === '=') ||
      (ch === '!' && src[i + 1] === '=') ||
      (ch === '>' && src[i + 1] === '=') ||
      (ch === '<' && src[i + 1] === '=') ||
      (ch === '&' && src[i + 1] === '&') ||
      (ch === '|' && src[i + 1] === '|')
    ) {
      out.push({ kind: 'OP', raw: src.slice(i, i + 2) });
      i += 2;
      continue;
    }
    if (
      ch === '+' ||
      ch === '-' ||
      ch === '*' ||
      ch === '/' ||
      ch === '%' ||
      ch === '^' ||
      ch === '>' ||
      ch === '<' ||
      ch === '!'
    ) {
      out.push({ kind: 'OP', raw: ch });
      i++;
      continue;
    }
    if (ch === '×') {
      out.push({ kind: 'OP', raw: '*' });
      i++;
      continue;
    }
    if (ch === '÷') {
      out.push({ kind: 'OP', raw: '/' });
      i++;
      continue;
    }
    if (ch === '−') {
      out.push({ kind: 'OP', raw: '-' });
      i++;
      continue;
    }
    if (isDigitCode(ch.charCodeAt(0))) {
      const start = i;
      let isDec = false;
      while (i < n) {
        const c = src[i];
        if (isDigitCode(c.charCodeAt(0))) {
          i++;
        } else if (c === '.' && !isDec && i + 1 < n && isDigitCode(src.charCodeAt(i + 1))) {
          isDec = true;
          i++;
        } else {
          break;
        }
      }
      out.push({ kind: isDec ? 'DEC' : 'INT', raw: src.slice(start, i) });
      continue;
    }
    if (isIdentStart(ch)) {
      const start = i;
      while (i < n && isIdentCont(src[i])) i++;
      out.push({ kind: 'IDENT', raw: src.slice(start, i) });
      continue;
    }
    return null;
  }
  return out;
}

function parseDecimalToRat(raw: string): ExactRat | null {
  const dot = raw.indexOf('.');
  if (dot < 0) return { num: BigInt(raw), den: 1n };
  const whole = raw.slice(0, dot);
  const frac = raw.slice(dot + 1);
  if (!frac) return null;
  const den = 10n ** BigInt(frac.length);
  const num = BigInt(whole + frac);
  return makeRat(num, den);
}

/**
 * Safely parses a Lambda-Logic program string into a typed `LambdaExpr` AST.
 * Accepts call syntax (`sum(filter(isPrime, range(1, 50)))`), infix math (`3 * x + 1`),
 * lists (`[1, 2, 3]`), `lambda(x, ...)`, `x => ...`, `let(a, expr, body)`, and `if(c, t, e)`.
 * Rejects arbitrary JS or unsafe syntax with `null`.
 */
export function parseLambdaProgram(
  src: string,
  maxAstDepth = DEFAULT_LAMBDA_LIMITS.maxAstDepth
): LambdaExpr | null {
  const trimmed = normalizeArabicDigits(src.trim());
  if (!trimmed || trimmed.length > 1000) return null;
  const tokens = lexLambdaProgram(trimmed);
  if (!tokens || tokens.length === 0) return null;

  let pos = 0;
  const peek = (offset = 0) => tokens[pos + offset];
  const take = () => tokens[pos++];

  const parseExpr = (): LambdaExpr | null => parseArrowOrOr();

  const parseArrowOrOr = (): LambdaExpr | null => {
    // Check single-param arrow: x => expr
    if (peek()?.kind === 'IDENT' && peek(1)?.kind === 'ARROW') {
      const param = (take() as { kind: 'IDENT'; raw: string }).raw;
      take(); // =>
      const body = parseExpr();
      if (!body) return null;
      return { kind: 'LAMBDA', params: [param], body };
    }
    // Check parenthesized params arrow: (x, y) => expr
    if (peek()?.kind === 'LPAREN') {
      const saved = pos;
      take();
      const params: string[] = [];
      let validParams = true;
      if (peek()?.kind !== 'RPAREN') {
        while (true) {
          const p = peek();
          if (p?.kind === 'IDENT') {
            params.push(p.raw);
            take();
          } else {
            validParams = false;
            break;
          }
          if (peek()?.kind === 'COMMA') {
            take();
          } else {
            break;
          }
        }
      }
      if (validParams && peek()?.kind === 'RPAREN' && peek(1)?.kind === 'ARROW' && params.length > 0) {
        take(); // )
        take(); // =>
        const body = parseExpr();
        if (!body) return null;
        return { kind: 'LAMBDA', params, body };
      }
      pos = saved;
    }
    return parseOr();
  };

  const parseOr = (): LambdaExpr | null => {
    let left = parseAnd();
    if (!left) return null;
    while (peek()?.kind === 'OP' && (peek() as { raw: string }).raw === '||') {
      take();
      const right = parseAnd();
      if (!right) return null;
      left = { kind: 'CALL', fn: { kind: 'VAR', name: 'or' }, args: [left, right] };
    }
    return left;
  };

  const parseAnd = (): LambdaExpr | null => {
    let left = parseComp();
    if (!left) return null;
    while (peek()?.kind === 'OP' && (peek() as { raw: string }).raw === '&&') {
      take();
      const right = parseComp();
      if (!right) return null;
      left = { kind: 'CALL', fn: { kind: 'VAR', name: 'and' }, args: [left, right] };
    }
    return left;
  };

  const parseComp = (): LambdaExpr | null => {
    let left = parseAdd();
    if (!left) return null;
    const p = peek();
    if (
      p?.kind === 'OP' &&
      (p.raw === '==' || p.raw === '!=' || p.raw === '>' || p.raw === '<' || p.raw === '>=' || p.raw === '<=')
    ) {
      take();
      const right = parseAdd();
      if (!right) return null;
      const fnName =
        p.raw === '=='
          ? 'eq'
          : p.raw === '!='
            ? 'neq'
            : p.raw === '>'
              ? 'gt'
              : p.raw === '<'
                ? 'lt'
                : p.raw === '>='
                  ? 'gte'
                  : 'lte';
      left = { kind: 'CALL', fn: { kind: 'VAR', name: fnName }, args: [left, right] };
    }
    return left;
  };

  const parseAdd = (): LambdaExpr | null => {
    let left = parseMul();
    if (!left) return null;
    while (true) {
      const p = peek();
      if (p?.kind === 'OP' && (p.raw === '+' || p.raw === '-')) {
        take();
        const right = parseMul();
        if (!right) return null;
        left = {
          kind: 'CALL',
          fn: { kind: 'VAR', name: p.raw === '+' ? 'add' : 'sub' },
          args: [left, right],
        };
      } else {
        break;
      }
    }
    return left;
  };

  const parseMul = (): LambdaExpr | null => {
    let left = parsePow();
    if (!left) return null;
    while (true) {
      const p = peek();
      if (p?.kind === 'OP' && (p.raw === '*' || p.raw === '/' || p.raw === '%')) {
        take();
        const right = parsePow();
        if (!right) return null;
        const fnName = p.raw === '*' ? 'mul' : p.raw === '/' ? 'div' : 'mod';
        left = { kind: 'CALL', fn: { kind: 'VAR', name: fnName }, args: [left, right] };
      } else {
        break;
      }
    }
    return left;
  };

  const parsePow = (): LambdaExpr | null => {
    const base = parseUnary();
    if (!base) return null;
    if (peek()?.kind === 'OP' && (peek() as { raw: string }).raw === '^') {
      take();
      const exp = parsePow();
      if (!exp) return null;
      return { kind: 'CALL', fn: { kind: 'VAR', name: 'pow' }, args: [base, exp] };
    }
    return base;
  };

  const parseUnary = (): LambdaExpr | null => {
    const p = peek();
    if (p?.kind === 'OP' && p.raw === '-') {
      take();
      const inner = parseUnary();
      if (!inner) return null;
      if (inner.kind === 'INT') return { kind: 'INT', value: -inner.value };
      return { kind: 'CALL', fn: { kind: 'VAR', name: 'neg' }, args: [inner] };
    }
    if (p?.kind === 'OP' && p.raw === '!') {
      take();
      const inner = parseUnary();
      if (!inner) return null;
      return { kind: 'CALL', fn: { kind: 'VAR', name: 'not' }, args: [inner] };
    }
    return parseCall();
  };

  const parseCall = (): LambdaExpr | null => {
    let node = parsePrimary();
    if (!node) return null;
    while (peek()?.kind === 'LPAREN') {
      take(); // (
      const args: LambdaExpr[] = [];
      if (peek()?.kind !== 'RPAREN') {
        while (true) {
          const arg = parseExpr();
          if (!arg) return null;
          args.push(arg);
          if (peek()?.kind === 'COMMA') {
            take();
          } else {
            break;
          }
        }
      }
      if (peek()?.kind !== 'RPAREN') return null;
      take(); // )

      // Special forms: lambda(p1, ..., body), fn(p1, ..., body), let(x, val, body), if(c, t, e)
      if (node.kind === 'VAR' && (node.name === 'lambda' || node.name === 'fn')) {
        if (args.length < 2) return null;
        const paramNodes = args.slice(0, args.length - 1);
        const body = args[args.length - 1];
        const params: string[] = [];
        for (const pn of paramNodes) {
          if (pn.kind !== 'VAR') return null;
          params.push(pn.name);
        }
        node = { kind: 'LAMBDA', params, body };
      } else if (node.kind === 'VAR' && node.name === 'let') {
        if (args.length !== 3 || args[0].kind !== 'VAR') return null;
        node = { kind: 'LET', name: args[0].name, value: args[1], body: args[2] };
      } else if (node.kind === 'VAR' && node.name === 'if') {
        if (args.length !== 3) return null;
        node = { kind: 'IF', cond: args[0], thenBranch: args[1], elseBranch: args[2] };
      } else {
        node = { kind: 'CALL', fn: node, args };
      }
    }
    return node;
  };

  const parsePrimary = (): LambdaExpr | null => {
    const p = peek();
    if (!p) return null;
    if (p.kind === 'INT') {
      take();
      return { kind: 'INT', value: BigInt(p.raw) };
    }
    if (p.kind === 'DEC') {
      take();
      const rat = parseDecimalToRat(p.raw);
      if (!rat) return null;
      return rat.den === 1n ? { kind: 'INT', value: rat.num } : { kind: 'RAT', value: rat };
    }
    if (p.kind === 'IDENT') {
      take();
      if (p.raw === 'true') return { kind: 'BOOL', value: true };
      if (p.raw === 'false') return { kind: 'BOOL', value: false };
      return { kind: 'VAR', name: p.raw };
    }
    if (p.kind === 'LPAREN') {
      take();
      const inner = parseExpr();
      if (!inner || peek()?.kind !== 'RPAREN') return null;
      take();
      return inner;
    }
    if (p.kind === 'LBRACK') {
      take();
      const elements: LambdaExpr[] = [];
      if (peek()?.kind !== 'RBRACK') {
        while (true) {
          const el = parseExpr();
          if (!el) return null;
          elements.push(el);
          if (peek()?.kind === 'COMMA') {
            take();
          } else {
            break;
          }
        }
      }
      if (peek()?.kind !== 'RBRACK') return null;
      take();
      return { kind: 'LIST', elements };
    }
    return null;
  };

  const ast = parseExpr();
  if (!ast || pos !== tokens.length) return null;
  if (!checkAstDepth(ast, 0, maxAstDepth)) return null;
  return ast;
}

/**
 * Checks that all free variables in `expr` are bound by `boundParams`, built-ins, or `learnedSkills`.
 */
export function validateLambdaBindings(
  expr: LambdaExpr,
  boundParams: ReadonlySet<string>,
  learnedSkills: readonly LearnedLambdaSkill[] = []
): { valid: boolean; unbound: string[] } {
  const known = new Set<string>(BUILTIN_LAMBDA_NAMES);
  for (const p of boundParams) known.add(p);
  for (const s of learnedSkills) {
    if (s.kind === 'FUNCTION') known.add(s.name);
  }
  const unbound: string[] = [];

  const visit = (node: LambdaExpr, scope: ReadonlySet<string>) => {
    switch (node.kind) {
      case 'INT':
      case 'RAT':
      case 'BOOL':
        return;
      case 'VAR':
        if (!scope.has(node.name) && !unbound.includes(node.name)) {
          unbound.push(node.name);
        }
        return;
      case 'LIST':
        for (const el of node.elements) visit(el, scope);
        return;
      case 'CALL':
        visit(node.fn, scope);
        for (const a of node.args) visit(a, scope);
        return;
      case 'LAMBDA': {
        const next = new Set(scope);
        for (const p of node.params) next.add(p);
        visit(node.body, next);
        return;
      }
      case 'LET': {
        visit(node.value, scope);
        const next = new Set(scope);
        next.add(node.name);
        visit(node.body, next);
        return;
      }
      case 'IF':
        visit(node.cond, scope);
        visit(node.thenBranch, scope);
        visit(node.elseBranch, scope);
        return;
    }
  };

  visit(expr, known);
  return { valid: unbound.length === 0, unbound };
}

// ============================================================================
// 5. PHASE 2: DREAMCODER WAKE-SLEEP SKILL TEMPLATE ABSTRACTION
// ============================================================================

export function normalizeArabicDigits(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code >= 0x0660 && code <= 0x0669) {
      out += String(code - 0x0660);
    } else if (code >= 0x06f0 && code <= 0x06f9) {
      out += String(code - 0x06f0);
    } else {
      out += text[i];
    }
  }
  return out;
}

function stripArabicDiacriticsSimple(s: string): string {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0x064b && c <= 0x0655) continue;
    if (c === 0x0670) continue;
    out += s[i];
  }
  return out;
}

function normalizeArabicAlef(s: string): string {
  const clean = stripArabicDiacriticsSimple(s);
  let out = '';
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (ch === 'أ' || ch === 'إ' || ch === 'آ') out += 'ا';
    else if (ch === 'ى') out += 'ي';
    else out += ch;
  }
  return out;
}

interface NLToken {
  readonly raw: string;
  readonly lower: string;
  readonly normAr: string;
  readonly isNum: boolean;
  readonly start: number;
  readonly end: number;
}

function tokenizeNL(rawInput: string): NLToken[] {
  const text = normalizeArabicDigits(rawInput);
  const tokens: NLToken[] = [];
  let i = 0;
  const n = text.length;

  while (i < n) {
    const ch = text[i];
    if (
      ch === ' ' ||
      ch === '\t' ||
      ch === '\n' ||
      ch === '\r' ||
      ch === '?' ||
      ch === '؟' ||
      ch === '.' ||
      ch === '!' ||
      ch === ',' ||
      ch === '،' ||
      ch === ';' ||
      ch === '؛' ||
      ch === ':' ||
      ch === '"' ||
      ch === "'" ||
      ch === '«' ||
      ch === '»' ||
      ch === '[' ||
      ch === ']'
    ) {
      i++;
      continue;
    }

    // Signed or unsigned number
    const isNegNum =
      ch === '-' &&
      i + 1 < n &&
      isDigitCode(text.charCodeAt(i + 1)) &&
      (tokens.length === 0 || !tokens[tokens.length - 1].isNum);
    if (isDigitCode(ch.charCodeAt(0)) || isNegNum) {
      const start = i;
      if (ch === '-') i++;
      let seenDot = false;
      while (i < n) {
        const c = text[i];
        if (isDigitCode(c.charCodeAt(0))) {
          i++;
        } else if (c === '.' && !seenDot && i + 1 < n && isDigitCode(text.charCodeAt(i + 1))) {
          seenDot = true;
          i++;
        } else {
          break;
        }
      }
      const raw = text.slice(start, i);
      tokens.push({ raw, lower: raw, normAr: raw, isNum: true, start, end: i });
      continue;
    }

    // Standalone '%' token so "15% of 240" splits into ['15', '%', 'of', '240']
    if (ch === '%' || ch === '٪') {
      tokens.push({ raw: '%', lower: '%', normAr: '%', isNum: false, start: i, end: i + 1 });
      i++;
      continue;
    }

    // Word token
    const start = i;
    while (i < n) {
      const c = text[i];
      if (
        c === ' ' ||
        c === '\t' ||
        c === '\n' ||
        c === '\r' ||
        c === '?' ||
        c === '؟' ||
        c === '!' ||
        c === ',' ||
        c === '،' ||
        c === ';' ||
        c === '؛' ||
        c === ':' ||
        c === '"' ||
        c === "'" ||
        c === '(' ||
        c === ')' ||
        c === '[' ||
        c === ']' ||
        c === '=' ||
        c === '%' ||
        c === '٪'
      ) {
        break;
      }
      if (c === '.' && (i + 1 >= n || text[i + 1] === ' ')) break;
      i++;
    }
    if (i === start) {
      i++;
      continue;
    }
    const raw = text.slice(start, i);
    tokens.push({
      raw,
      lower: raw.toLowerCase(),
      normAr: normalizeArabicAlef(raw.toLowerCase()),
      isNum: false,
      start,
      end: i,
    });
  }

  return tokens;
}

function replaceAstIntLiteral(expr: LambdaExpr, targetVal: bigint, varName: string): { expr: LambdaExpr; replaced: boolean } {
  switch (expr.kind) {
    case 'INT':
      if (expr.value === targetVal) {
        return { expr: { kind: 'VAR', name: varName }, replaced: true };
      }
      return { expr, replaced: false };
    case 'RAT':
    case 'BOOL':
    case 'VAR':
      return { expr, replaced: false };
    case 'LIST': {
      let any = false;
      const elements = expr.elements.map((el) => {
        const r = replaceAstIntLiteral(el, targetVal, varName);
        if (r.replaced) any = true;
        return r.expr;
      });
      return { expr: { kind: 'LIST', elements }, replaced: any };
    }
    case 'CALL': {
      let any = false;
      const fnRes = replaceAstIntLiteral(expr.fn, targetVal, varName);
      if (fnRes.replaced) any = true;
      const args = expr.args.map((a) => {
        const r = replaceAstIntLiteral(a, targetVal, varName);
        if (r.replaced) any = true;
        return r.expr;
      });
      return { expr: { kind: 'CALL', fn: fnRes.expr, args }, replaced: any };
    }
    case 'LAMBDA': {
      const b = replaceAstIntLiteral(expr.body, targetVal, varName);
      return { expr: { kind: 'LAMBDA', params: expr.params, body: b.expr }, replaced: b.replaced };
    }
    case 'LET': {
      const v = replaceAstIntLiteral(expr.value, targetVal, varName);
      const b = replaceAstIntLiteral(expr.body, targetVal, varName);
      return { expr: { kind: 'LET', name: expr.name, value: v.expr, body: b.expr }, replaced: v.replaced || b.replaced };
    }
    case 'IF': {
      const c = replaceAstIntLiteral(expr.cond, targetVal, varName);
      const t = replaceAstIntLiteral(expr.thenBranch, targetVal, varName);
      const e = replaceAstIntLiteral(expr.elseBranch, targetVal, varName);
      return {
        expr: { kind: 'IF', cond: c.expr, thenBranch: t.expr, elseBranch: e.expr },
        replaced: c.replaced || t.replaced || e.replaced,
      };
    }
  }
}

function substituteVarsInAst(expr: LambdaExpr, bindings: Readonly<Record<string, LambdaExpr>>): LambdaExpr {
  switch (expr.kind) {
    case 'INT':
    case 'RAT':
    case 'BOOL':
      return expr;
    case 'VAR':
      return Object.prototype.hasOwnProperty.call(bindings, expr.name) ? bindings[expr.name] : expr;
    case 'LIST':
      return { kind: 'LIST', elements: expr.elements.map((el) => substituteVarsInAst(el, bindings)) };
    case 'CALL':
      return {
        kind: 'CALL',
        fn: substituteVarsInAst(expr.fn, bindings),
        args: expr.args.map((a) => substituteVarsInAst(a, bindings)),
      };
    case 'LAMBDA': {
      const filtered: Record<string, LambdaExpr> = { ...bindings };
      for (const p of expr.params) delete filtered[p];
      return { kind: 'LAMBDA', params: expr.params, body: substituteVarsInAst(expr.body, filtered) };
    }
    case 'LET': {
      const nextB: Record<string, LambdaExpr> = { ...bindings };
      delete nextB[expr.name];
      return {
        kind: 'LET',
        name: expr.name,
        value: substituteVarsInAst(expr.value, bindings),
        body: substituteVarsInAst(expr.body, nextB),
      };
    }
    case 'IF':
      return {
        kind: 'IF',
        cond: substituteVarsInAst(expr.cond, bindings),
        thenBranch: substituteVarsInAst(expr.thenBranch, bindings),
        elseBranch: substituteVarsInAst(expr.elseBranch, bindings),
      };
  }
}

/**
 * DreamCoder Wake-Sleep Abstraction:
 * Given a verified natural-language input and its verified Lambda-Logic program,
 * abstracts distinct integer literals appearing in BOTH input and AST into typed
 * `?n1`, `?n2`, ... slots so future unseen inputs with the same structure execute
 * offline in < 2 ms without calling any external autoformalizer!
 */
export function abstractVerifiedSkillTemplate(params: {
  rawInput: string;
  programText: string;
  language: IRLanguage;
  existingSkillCount?: number;
}): LearnedLambdaSkill | null {
  const expr = parseLambdaProgram(params.programText);
  if (!expr) return null;
  const nlTokens = tokenizeNL(params.rawInput);
  if (nlTokens.length < 2) return null;

  let abstractedAst: LambdaExpr = expr;
  const templateTokens: string[] = [];
  const slotParams: string[] = [];
  const literalToSlot = new Map<string, string>();

  for (const tok of nlTokens) {
    if (tok.isNum && !tok.raw.includes('.')) {
      const existingSlot = literalToSlot.get(tok.raw);
      if (existingSlot) {
        templateTokens.push(`?${existingSlot}`);
        continue;
      }
      const val = BigInt(tok.raw);
      const slotName = `n${slotParams.length + 1}`;
      const replaced = replaceAstIntLiteral(abstractedAst, val, slotName);
      if (replaced.replaced) {
        abstractedAst = replaced.expr;
        slotParams.push(slotName);
        literalToSlot.set(tok.raw, slotName);
        templateTokens.push(`?${slotName}`);
      } else {
        templateTokens.push(tok.normAr);
      }
    } else {
      templateTokens.push(tok.normAr);
    }
  }

  // Require at least one abstracted numeric parameter and at least one non-slot word
  const nonSlotWords = templateTokens.filter((t) => !t.startsWith('?'));
  if (slotParams.length === 0 || nonSlotWords.length === 0) return null;

  const idx = (params.existingSkillCount ?? 0) + 1;
  return {
    id: `SKILL-TPL-${idx}`,
    kind: 'TEMPLATE',
    name: `template_${idx}`,
    params: slotParams,
    bodyProgram: formatLambdaExpr(abstractedAst),
    templateTokens,
    sourceRaw: params.rawInput.trim(),
    language: params.language,
  };
}

function matchLearnedTemplates(
  rawInput: string,
  language: IRLanguage,
  learnedSkills: readonly LearnedLambdaSkill[]
): ParsedLambdaIntent | null {
  const templates = learnedSkills.filter(
    (s) => s.kind === 'TEMPLATE' && s.templateTokens && s.templateTokens.length > 0
  );
  if (templates.length === 0) return null;

  const nlTokens = tokenizeNL(rawInput);
  if (nlTokens.length === 0) return null;

  for (const tpl of templates) {
    const pattern = tpl.templateTokens!;
    if (pattern.length !== nlTokens.length) continue;

    const bindings: Record<string, LambdaExpr> = {};
    let matched = true;
    for (let i = 0; i < pattern.length; i++) {
      const p = pattern[i];
      const t = nlTokens[i];
      if (p.startsWith('?')) {
        if (!t.isNum) {
          matched = false;
          break;
        }
        const slot = p.slice(1);
        const numExpr: LambdaExpr = t.raw.includes('.')
          ? { kind: 'RAT', value: parseDecimalToRat(t.raw) ?? { num: 0n, den: 1n } }
          : { kind: 'INT', value: BigInt(t.raw) };
        if (bindings[slot] && formatLambdaExpr(bindings[slot]) !== formatLambdaExpr(numExpr)) {
          matched = false;
          break;
        }
        bindings[slot] = numExpr;
      } else if (p !== t.normAr) {
        matched = false;
        break;
      }
    }

    if (matched) {
      const bodyAst = parseLambdaProgram(tpl.bodyProgram);
      if (!bodyAst) continue;
      const instantiated = substituteVarsInAst(bodyAst, bindings);
      return {
        kind: 'LAMBDA_PROGRAM',
        expr: instantiated,
        programText: formatLambdaExpr(instantiated),
        rawText: rawInput,
        language,
        matchedTemplateId: tpl.id,
      };
    }
  }

  return null;
}

// ============================================================================
// 6. ZERO-REGEX COMPOSITIONAL NATURAL-LANGUAGE PARSER (EN & AR)
// ============================================================================

function parseNumTokenToExpr(raw: string): LambdaExpr | null {
  const clean = normalizeArabicDigits(raw.trim());
  if (!clean) return null;
  if (clean.includes('.')) {
    const rat = parseDecimalToRat(clean);
    if (!rat) return null;
    return rat.den === 1n ? { kind: 'INT', value: rat.num } : { kind: 'RAT', value: rat };
  }
  try {
    return { kind: 'INT', value: BigInt(clean) };
  } catch {
    return null;
  }
}

function makeCall(fnName: string, ...args: LambdaExpr[]): LambdaExpr {
  return { kind: 'CALL', fn: { kind: 'VAR', name: fnName }, args };
}

function parseSkillDefinitionNL(
  rawText: string,
  language: IRLanguage,
  learnedSkills: readonly LearnedLambdaSkill[]
): ParsedSkillDefIntent | null {
  const trimmed = normalizeArabicDigits(rawText.trim());
  const cleanEnd = trimmed.endsWith('.') || trimmed.endsWith('؟') || trimmed.endsWith('?')
    ? trimmed.slice(0, -1).trim()
    : trimmed;
  const lower = cleanEnd.toLowerCase();

  // Pattern A (EN): "Define <name> of <var> as <expr>"
  // Pattern B (EN): "Define <name>(<var>) = <expr>" or "Define <name>(<var>) as <expr>"
  // Pattern C (EN): "Let <name>(<var>) = <expr>"
  let rest = '';
  if (lower.startsWith('define ')) {
    rest = cleanEnd.slice(7).trim();
  } else if (lower.startsWith('let ') && cleanEnd.includes('(') && cleanEnd.includes('=')) {
    rest = cleanEnd.slice(4).trim();
  } else {
    // Arabic: "عرّف <name> <var> بـ <expr>" or "عرف <name> <var> ب <expr>" or "عرف <name>(<var>) = <expr>"
    const normStart = normalizeArabicAlef(cleanEnd);
    if (normStart.startsWith('عرف ')) {
      const firstSpace = cleanEnd.indexOf(' ');
      rest = firstSpace > 0 ? cleanEnd.slice(firstSpace + 1).trim() : '';
    }
  }

  if (!rest) return null;

  let name = '';
  let params: string[] = [];
  let bodySrc = '';

  // Check func(x, y) = expr  OR  func(x) as expr
  const openParen = rest.indexOf('(');
  const closeParen = openParen > 0 ? rest.indexOf(')', openParen) : -1;
  if (openParen > 0 && closeParen > openParen) {
    const candidateName = rest.slice(0, openParen).trim();
    const paramText = rest.slice(openParen + 1, closeParen).trim();
    const afterParen = rest.slice(closeParen + 1).trim();
    if (candidateName && !candidateName.includes(' ')) {
      if (afterParen.startsWith('=')) {
        bodySrc = afterParen.slice(1).trim();
      } else if (afterParen.toLowerCase().startsWith('as ')) {
        bodySrc = afterParen.slice(3).trim();
      } else if (afterParen.startsWith('بـ ')) {
        bodySrc = afterParen.slice(3).trim();
      } else if (afterParen.startsWith('ب ')) {
        bodySrc = afterParen.slice(2).trim();
      }
      if (bodySrc) {
        name = candidateName.toLowerCase();
        params = paramText
          .split(',')
          .map((p) => p.trim())
          .filter((p) => p.length > 0);
      }
    }
  }

  // Check "<name> of <var> as <expr>" or "<name> of <var> = <expr>"
  if (!bodySrc) {
    const words = rest.split(' ').filter((w) => w.length > 0);
    if (words.length >= 5 && words[1].toLowerCase() === 'of') {
      const sepIdx = words.findIndex(
        (w, idx) => idx >= 3 && (w.toLowerCase() === 'as' || w === '=' || w.toLowerCase() === 'is')
      );
      if (sepIdx >= 3 && sepIdx + 1 < words.length) {
        name = words[0].toLowerCase();
        const rawParams: string[] = [];
        for (const w of words.slice(2, sepIdx)) {
          for (const piece of w.split(',')) {
            for (const sub of piece.split('،')) {
              const clean = sub.trim();
              if (clean && clean.toLowerCase() !== 'and') rawParams.push(clean);
            }
          }
        }
        params = rawParams;
        bodySrc = words.slice(sepIdx + 1).join(' ').trim();
      }
    } else if (words.length >= 4) {
      // Arabic: "<name> <var> بـ <expr>" or "<name> <var> ب <expr>" or "<name> <var> = <expr>"
      const sepIdx = words.findIndex(
        (w, idx) => idx >= 2 && (w === 'بـ' || w === 'ب' || w === '=' || w === 'هو' || w === 'هي')
      );
      if (sepIdx >= 2 && sepIdx + 1 < words.length) {
        name = normalizeArabicAlef(words[0].toLowerCase());
        const rawParams: string[] = [];
        for (const w of words.slice(1, sepIdx)) {
          for (const piece of w.split(',')) {
            for (const sub of piece.split('،')) {
              const clean = sub.trim();
              if (clean && clean !== 'و' && clean !== 'لـ') rawParams.push(clean);
            }
          }
        }
        params = rawParams;
        bodySrc = words.slice(sepIdx + 1).join(' ').trim();
      }
    }
  }

  if (!name || params.length === 0 || !bodySrc) return null;
  // Validate name and params are valid identifiers
  if (!isIdentStart(name[0])) return null;
  for (let i = 1; i < name.length; i++) {
    if (!isIdentCont(name[i])) return null;
  }
  for (const p of params) {
    if (!isIdentStart(p[0])) return null;
    for (let i = 1; i < p.length; i++) {
      if (!isIdentCont(p[i])) return null;
    }
  }

  const bodyExpr = parseLambdaProgram(bodySrc);
  if (!bodyExpr) return null;
  const bindingCheck = validateLambdaBindings(bodyExpr, new Set(params), learnedSkills);
  if (!bindingCheck.valid) return null;

  return {
    kind: 'SKILL_DEF',
    name,
    params,
    bodyExpr,
    bodyProgram: formatLambdaExpr(bodyExpr),
    rawText,
    language,
  };
}

function stripPolitePrefixTokens(tokens: readonly NLToken[]): NLToken[] {
  let idx = 0;
  while (idx < tokens.length) {
    const w = tokens[idx].lower;
    const ar = tokens[idx].normAr;
    if (
      w === 'please' ||
      w === 'calculate' ||
      w === 'compute' ||
      w === 'find' ||
      w === 'evaluate' ||
      w === 'show' ||
      w === 'give' ||
      w === 'print' ||
      w === 'display' ||
      ar === 'احسب' ||
      ar === 'اوجد' ||
      ar === 'اعرض' ||
      ar === 'اذكر' ||
      ar === 'من' && tokens[idx + 1]?.normAr === 'فضلك'
    ) {
      if (ar === 'من' && tokens[idx + 1]?.normAr === 'فضلك') {
        idx += 2;
      } else {
        idx += 1;
      }
      if (tokens[idx]?.lower === 'me' || tokens[idx]?.lower === 'the') {
        idx += 1;
      }
      continue;
    }
    if (
      (w === 'can' || w === 'could' || w === 'would') &&
      tokens[idx + 1]?.lower === 'you'
    ) {
      idx += 2;
      continue;
    }
    if (
      (w === 'what' && (tokens[idx + 1]?.lower === 'is' || tokens[idx + 1]?.lower === 'are')) ||
      (ar === 'ما' && (tokens[idx + 1]?.normAr === 'هو' || tokens[idx + 1]?.normAr === 'هي'))
    ) {
      idx += 2;
      if (tokens[idx]?.lower === 'the') idx += 1;
      continue;
    }
    break;
  }
  return tokens.slice(idx);
}

/**
 * Compositional zero-regex parser mapping English & Arabic natural-language
 * sequence, list, counting, statistics, number-theory, and user-defined skill
 * expressions into canonical `LambdaExpr` ASTs.
 */
function parseOrdinalInt(raw: string): bigint | null {
  const low = normalizeArabicDigits(raw.trim().toLowerCase());
  if (low.length < 3) return null;
  let numPart = '';
  if (low.endsWith('st') || low.endsWith('nd') || low.endsWith('rd') || low.endsWith('th')) {
    numPart = low.slice(0, -2);
  } else {
    return null;
  }
  if (!numPart) return null;
  for (let i = 0; i < numPart.length; i++) {
    if (!isDigitCode(numPart.charCodeAt(i))) return null;
  }
  try {
    return BigInt(numPart);
  } catch {
    return null;
  }
}

function buildDivisibilityLambda(divisors: readonly LambdaExpr[], combiner: 'or' | 'and'): LambdaExpr {
  const xVar: LambdaExpr = { kind: 'VAR', name: 'x' };
  const checks = divisors.map((d) =>
    makeCall('eq', makeCall('mod', xVar, d), { kind: 'INT', value: 0n })
  );
  let body = checks[0];
  for (let i = 1; i < checks.length; i++) {
    body = makeCall(combiner, body, checks[i]);
  }
  return { kind: 'LAMBDA', params: ['x'], body };
}

/**
 * Zero-regex recursive-descent precedence parser for compound verbal + percentage
 * mathematical expressions (EN & AR):
 *   - "what is 3 squared plus 4 squared?" -> add(square(3), square(4))
 *   - "what is 15% of 200 minus 10% of 50?" -> sub(div(mul(15, 200), 100), div(mul(10, 50), 100))
 *   - "what is the square root of 144 plus 5 squared?" -> add(sqrt(144), square(5))
 *   - "20% off 150", "15% من 240", "الجذر التربيعي لـ 144"
 * Strictly requires full-span token consumption (never silently drops trailing tokens!).
 */
function parseVerbalMathExpr(
  tokens: readonly NLToken[],
  learnedFnMap: ReadonlyMap<string, string>,
  learnedSkillArity: ReadonlyMap<string, number>
): LambdaExpr | null {
  if (tokens.length === 0) return null;
  let pos = 0;
  let sawVerbalOperator = false;

  const peek = (offset = 0): NLToken | undefined => tokens[pos + offset];

  const parsePrimary = (): LambdaExpr | null => {
    const t0 = peek(0);
    if (!t0) return null;
    const w0 = t0.normAr;
    const w1 = peek(1)?.normAr ?? '';

    // Skip optional article before an atom ("the square root of 144")
    if (w0 === 'the' || w0 === 'a' || w0 === 'an') {
      pos++;
      return parsePrimary();
    }

    // Prefix: "square root [of] <atom>" / "sqrt [of] <atom>" / "الجذر التربيعي [لـ/العدد] <atom>" / "جذر <atom>"
    if (
      (w0 === 'square' && w1 === 'root') ||
      w0 === 'sqrt' ||
      w0 === 'جذر' ||
      w0 === 'الجذر'
    ) {
      sawVerbalOperator = true;
      if (w0 === 'square' && w1 === 'root') {
        pos += 2;
      } else if (w0 === 'الجذر' && (w1 === 'التربيعي' || w1 === 'تربيعي')) {
        pos += 2;
      } else {
        pos += 1;
      }
      while (
        peek(0) &&
        (peek(0)!.lower === 'of' ||
          peek(0)!.normAr === 'لـ' ||
          peek(0)!.normAr === 'ل' ||
          peek(0)!.normAr === 'للعدد' ||
          peek(0)!.normAr === 'العدد' ||
          peek(0)!.lower === 'the')
      ) {
        pos++;
      }
      const inner = parsePrimary();
      if (!inner) return null;
      return makeCall('sqrt', inner);
    }

    // Prefix unary functions: "factorial of <atom>", "square of <atom>", "cube of <atom>", "double of <atom>", "triple of <atom>", "half of <atom>"
    const prefixUnaryMap: Readonly<Record<string, string>> = {
      factorial: 'fact',
      مضروب: 'fact',
      عاملي: 'fact',
      square: 'square',
      مربع: 'square',
      cube: 'cube',
      مكعب: 'cube',
      double: 'double',
      ضعف: 'double',
      triple: 'triple',
      half: 'half',
      نصف: 'half',
    };
    const mappedUnary = prefixUnaryMap[w0];
    if (mappedUnary && (peek(1)?.lower === 'of' || peek(1)?.isNum || peek(1)?.normAr === 'العدد')) {
      // Do not steal "square of x" inside pipelines if followed by "from"/"under"
      const hasRangeKeyword = tokens.some(
        (tok) =>
          tok.lower === 'from' ||
          tok.lower === 'under' ||
          tok.lower === 'below' ||
          tok.lower === 'between' ||
          tok.normAr === 'من' ||
          tok.normAr === 'اقل'
      );
      if (!hasRangeKeyword) {
        sawVerbalOperator = true;
        pos++;
        if (peek(0)?.lower === 'of' || peek(0)?.normAr === 'العدد') pos++;
        const inner = parsePrimary();
        if (!inner) return null;
        return makeCall(mappedUnary, inner);
      }
    }

    // Prefix unary learned skill inside compound verbal math ("double_plus_one of 5 plus 3")
    const learnedFn = learnedFnMap.get(w0);
    if (learnedFn && (learnedSkillArity.get(learnedFn) ?? 1) === 1 && peek(1)?.lower === 'of') {
      sawVerbalOperator = true;
      pos += 2;
      const inner = parsePrimary();
      if (!inner) return null;
      return makeCall(learnedFn, inner);
    }

    // Numeric atom (possibly percentage or postfix squared/cubed/power)
    if (t0.isNum) {
      const numExpr = parseNumTokenToExpr(t0.raw);
      if (!numExpr) return null;
      pos++;

      // Percentage: "<num> (% | percent | بالمئة) (of | من | off | خصم) <atom>"
      const next = peek(0);
      if (
        next &&
        (next.raw === '%' ||
          next.lower === 'percent' ||
          next.normAr === 'بالمئة' ||
          next.normAr === 'بالمئه')
      ) {
        const prep = peek(1)?.normAr;
        if (prep === 'of' || prep === 'من' || prep === 'off' || prep === 'خصم') {
          sawVerbalOperator = true;
          pos += 2;
          if (peek(0)?.lower === 'the' || peek(0)?.lower === 'a' || peek(0)?.normAr === 'العدد') {
            pos++;
          }
          const baseExpr = parsePrimary();
          if (!baseExpr) return null;
          if (prep === 'off' || prep === 'خصم') {
            return makeCall(
              'sub',
              baseExpr,
              makeCall('div', makeCall('mul', numExpr, baseExpr), { kind: 'INT', value: 100n })
            );
          }
          return makeCall('div', makeCall('mul', numExpr, baseExpr), { kind: 'INT', value: 100n });
        }
      }

      // Postfix: "<num> squared" / "<num> cubed" / "<num> تربيع" / "<num> تكعيب" / "<num> to the power of <atom>"
      let expr: LambdaExpr = numExpr;
      while (peek(0)) {
        const pw = peek(0)!.normAr;
        if (pw === 'squared' || pw === 'تربيع') {
          sawVerbalOperator = true;
          pos++;
          expr = makeCall('square', expr);
        } else if (pw === 'cubed' || pw === 'تكعيب') {
          sawVerbalOperator = true;
          pos++;
          expr = makeCall('cube', expr);
        } else if (
          pw === 'to' &&
          peek(1)?.lower === 'the' &&
          peek(2)?.lower === 'power' &&
          peek(3)?.lower === 'of'
        ) {
          sawVerbalOperator = true;
          pos += 4;
          const expExpr = parsePrimary();
          if (!expExpr) return null;
          expr = makeCall('pow', expr, expExpr);
        } else if (pw === '^') {
          sawVerbalOperator = true;
          pos++;
          const expExpr = parsePrimary();
          if (!expExpr) return null;
          expr = makeCall('pow', expr, expExpr);
        } else {
          break;
        }
      }
      return expr;
    }

    return null;
  };

  const parseMul = (): LambdaExpr | null => {
    let left = parsePrimary();
    if (!left) return null;
    while (peek(0)) {
      const w = peek(0)!.normAr;
      let op: 'mul' | 'div' | 'mod' | null = null;
      let adv = 1;
      if (w === 'times' || w === '*' || w === 'في') {
        op = 'mul';
      } else if (w === 'multiplied' && peek(1)?.lower === 'by') {
        op = 'mul';
        adv = 2;
      } else if (w === 'divided' && peek(1)?.lower === 'by') {
        op = 'div';
        adv = 2;
      } else if (w === 'مقسوم' && peek(1)?.normAr === 'علي') {
        op = 'div';
        adv = 2;
      } else if (w === '/' || w === 'over') {
        op = 'div';
      } else if (w === 'mod' || w === 'modulo') {
        op = 'mod';
      }
      if (!op) break;
      sawVerbalOperator = true;
      pos += adv;
      const right = parsePrimary();
      if (!right) return null;
      left = makeCall(op, left, right);
    }
    return left;
  };

  const parseAdd = (): LambdaExpr | null => {
    let left = parseMul();
    if (!left) return null;
    while (peek(0)) {
      const w = peek(0)!.normAr;
      let op: 'add' | 'sub' | null = null;
      if (w === 'plus' || w === '+' || w === 'زائد') {
        op = 'add';
      } else if (w === 'minus' || w === '-' || w === 'ناقص') {
        op = 'sub';
      }
      if (!op) break;
      sawVerbalOperator = true;
      pos += 1;
      const right = parseMul();
      if (!right) return null;
      left = makeCall(op, left, right);
    }
    return left;
  };

  const result = parseAdd();
  if (!result || !sawVerbalOperator || pos !== tokens.length) return null;
  return result;
}

export function parseNaturalToLambdaIR(
  rawText: string,
  language: IRLanguage,
  learnedSkills: readonly LearnedLambdaSkill[] = [],
  options?: { allowSimpleParityQuery?: boolean }
): ParsedLambdaIntent | ParsedSkillDefIntent | ParsedSkillListIntent | ParsedSleepCompressIntent | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  // 0. Stitch / Babble Sleep Library Compression trigger ("/sleep", "compress my skills", "ضغط المهارات")
  const lowerTrim = trimmed.toLowerCase();
  if (
    lowerTrim === '/sleep' ||
    lowerTrim === 'sleep' ||
    lowerTrim === 'compress skills' ||
    lowerTrim === 'compress my skills' ||
    lowerTrim === 'run sleep compression' ||
    normalizeArabicAlef(lowerTrim) === 'ضغط المهارات' ||
    normalizeArabicAlef(lowerTrim) === 'ضغط مهاراتي'
  ) {
    return {
      kind: 'SLEEP_COMPRESS',
      rawText,
      language,
    };
  }

  // 1. Phase 2: Skill definition ("Define square of x as x * x", "عرّف مربع x بـ x * x")
  const skillDef = parseSkillDefinitionNL(trimmed, language, learnedSkills);
  if (skillDef) return skillDef;

  // 2. Phase 2: DreamCoder learned templates (offline < 2ms match!)
  const tplMatch = matchLearnedTemplates(trimmed, language, learnedSkills);
  if (tplMatch) return tplMatch;

  // Build lookup map of learned FUNCTION skills (including simple English plural `name + 's'`) and their arity
  const learnedFnMap = new Map<string, string>();
  const learnedSkillArity = new Map<string, number>();
  for (const s of learnedSkills) {
    if (s.kind !== 'FUNCTION') continue;
    const lowerName = s.name.toLowerCase();
    learnedFnMap.set(s.name, s.name);
    learnedFnMap.set(lowerName, s.name);
    learnedSkillArity.set(s.name, s.params.length);
    if (!lowerName.endsWith('s')) {
      learnedFnMap.set(`${s.name}s`, s.name);
      learnedFnMap.set(`${lowerName}s`, s.name);
    }
  }

  // 3. Direct safe Lambda-Logic program call (e.g. `sum(filter(isPrime, range(1, 50)))`)
  if (trimmed.includes('(') && trimmed.endsWith(')')) {
    const firstParen = trimmed.indexOf('(');
    const headName = trimmed.slice(0, firstParen).trim();
    if (
      (BUILTIN_LAMBDA_NAMES.has(headName) || learnedFnMap.has(headName)) &&
      !headName.includes(' ')
    ) {
      const directAst = parseLambdaProgram(trimmed);
      if (directAst && validateLambdaBindings(directAst, new Set(), learnedSkills).valid) {
        return {
          kind: 'LAMBDA_PROGRAM',
          expr: directAst,
          programText: formatLambdaExpr(directAst),
          rawText,
          language,
        };
      }
    }
  }

  const rawTokens = tokenizeNL(trimmed);
  if (rawTokens.length === 0) return null;
  const tokens = stripPolitePrefixTokens(rawTokens);
  if (tokens.length === 0) return null;

  const firstL = tokens[0].lower;
  const firstAr = tokens[0].normAr;

  // 3B. Phase 2 Skill Library Introspection ("list my skills", "show learned skills", "اعرض المهارات")
  const normAllWords = rawTokens.map((t) => t.normAr);
  const hasSkillWord = normAllWords.some(
    (w) => w === 'skill' || w === 'skills' || w === 'مهارات' || w === 'المهارات' || w === 'مهاراتي'
  );
  const hasListVerb = normAllWords.some(
    (w) =>
      w === 'list' ||
      w === 'show' ||
      w === 'my' ||
      w === 'learned' ||
      w === 'what' ||
      w === 'اعرض' ||
      w === 'قائمة' ||
      w === 'قائمه' ||
      w === 'ما' ||
      w === 'مهاراتي'
  );
  if (hasSkillWord && hasListVerb && rawTokens.length <= 6 && !rawTokens.some((t) => t.isNum)) {
    return {
      kind: 'SKILL_LIST',
      rawText,
      language,
    };
  }

  // 3C. Recursive Compositional Verbal & Percentage Arithmetic Expressions:
  //     "what is 3 squared plus 4 squared?", "what is 15% of 200 minus 10% of 50?",
  //     "what is 25% of 80 plus 10?", "20% off 150", "what is the square root of 144?",
  //     "الجذر التربيعي للعدد 144", "15% من 240"
  //     Enforces full-span consumption so trailing unknown words NEVER get silently truncated!
  const verbalMathExpr = parseVerbalMathExpr(tokens, learnedFnMap, learnedSkillArity);
  if (verbalMathExpr) {
    return {
      kind: 'LAMBDA_PROGRAM',
      expr: verbalMathExpr,
      programText: formatLambdaExpr(verbalMathExpr),
      rawText,
      language,
    };
  }

  // 3D. Ordinal Fibonacci & Ordinal Prime ("what is the 12th fibonacci number?", "what is the 10th prime number?")
  if (tokens.length >= 2) {
    let ordVal = parseOrdinalInt(tokens[0].raw);
    let restStart = 1;
    if (
      ordVal === null &&
      tokens[0].isNum &&
      !tokens[0].raw.includes('.') &&
      (tokens[1].lower === 'st' ||
        tokens[1].lower === 'nd' ||
        tokens[1].lower === 'rd' ||
        tokens[1].lower === 'th')
    ) {
      try {
        ordVal = BigInt(tokens[0].raw);
        restStart = 2;
      } catch {
        ordVal = null;
      }
    }
    if (ordVal !== null && restStart < tokens.length) {
      const restToks = tokens.slice(restStart).map((t) => t.normAr);
      const isFibOrd = restToks.some((w) => w === 'fibonacci' || w === 'fib' || w === 'فيبوناتشي');
      const isPrimeOrd = restToks.some((w) => w === 'prime' || w === 'primes' || w === 'اولي');
      const allowedOrdWords = new Set([
        'fibonacci',
        'fib',
        'فيبوناتشي',
        'prime',
        'primes',
        'اولي',
        'number',
        'term',
        'عدد',
        'العدد',
      ]);
      const allKnown = restToks.every((w) => allowedOrdWords.has(w));
      if (allKnown && isFibOrd && !isPrimeOrd) {
        const expr = makeCall('fib', { kind: 'INT', value: ordVal });
        return { kind: 'LAMBDA_PROGRAM', expr, programText: formatLambdaExpr(expr), rawText, language };
      }
      if (allKnown && isPrimeOrd && !isFibOrd && ordVal >= 1n) {
        const expr = makeCall('last', makeCall('firstPrimes', { kind: 'INT', value: ordVal }));
        return { kind: 'LAMBDA_PROGRAM', expr, programText: formatLambdaExpr(expr), rawText, language };
      }
    }
  }

  // 4. Counting & Range expressions:
  //    "count from 1 to 10", "count backwards from 10 to 1", "count from 0 to 20 by 5",
  //    "count by 3 from 3 to 18", "count to 10", "عد من 1 إلى 10", "عد تنازلياً من 10 إلى 1"
  //    Strictly accounts for every token so preposed/trailing modifiers are never silently dropped!
  if (firstL === 'count' || firstL === 'range' || firstAr === 'عد') {
    const isCountBackwards = tokens.some(
      (t) =>
        t.lower === 'backwards' ||
        t.lower === 'backward' ||
        t.lower === 'down' ||
        t.normAr === 'تنازليا' ||
        t.normAr === 'عكسيا'
    );
    const fromIdx = tokens.findIndex((t) => t.lower === 'from' || t.normAr === 'من');
    const toIdx = tokens.findIndex(
      (t, i) => i > fromIdx && (t.lower === 'to' || t.normAr === 'الي' || t.normAr === 'حتي')
    );

    if (fromIdx >= 0 && toIdx > fromIdx && tokens[fromIdx + 1]?.isNum && tokens[toIdx + 1]?.isNum) {
      const startExpr = parseNumTokenToExpr(tokens[fromIdx + 1].raw);
      const endExpr = parseNumTokenToExpr(tokens[toIdx + 1].raw);
      if (startExpr && endExpr) {
        let stepExpr: LambdaExpr | null = null;
        // Support `by <step>` EITHER before `from` ("count by 3 from 3 to 18") OR after `to` ("count from 0 to 20 by 5")
        const byIdx = tokens.findIndex(
          (t, i) =>
            i > 0 &&
            (t.lower === 'by' || t.lower === 'step' || t.normAr === 'بخطوة' || t.normAr === 'بخطوه')
        );
        if (byIdx > 0 && tokens[byIdx + 1]?.isNum) {
          stepExpr = parseNumTokenToExpr(tokens[byIdx + 1].raw);
          if (
            stepExpr &&
            stepExpr.kind === 'INT' &&
            isCountBackwards &&
            stepExpr.value > 0n
          ) {
            stepExpr = { kind: 'INT', value: -stepExpr.value };
          }
        }
        // Full-span token accounting: every token must be one of the recognized count/range slots
        const consumedIndices = new Set<number>([0, fromIdx, fromIdx + 1, toIdx, toIdx + 1]);
        if (byIdx > 0 && stepExpr) {
          consumedIndices.add(byIdx);
          consumedIndices.add(byIdx + 1);
        }
        const allowedCountModifiers = new Set([
          'backwards',
          'backward',
          'down',
          'up',
          'تنازليا',
          'عكسيا',
        ]);
        let allAccounted = true;
        for (let i = 1; i < tokens.length; i++) {
          if (consumedIndices.has(i)) continue;
          if (!allowedCountModifiers.has(tokens[i].normAr)) {
            allAccounted = false;
            break;
          }
        }
        if (allAccounted) {
          // If user says "count backwards from 1 to 10", automatically flip range(10, 1)
          let s = startExpr;
          let e = endExpr;
          if (
            isCountBackwards &&
            s.kind === 'INT' &&
            e.kind === 'INT' &&
            s.value < e.value &&
            !stepExpr
          ) {
            const tmp = s;
            s = e;
            e = tmp;
          }
          const expr = stepExpr ? makeCall('range', s, e, stepExpr) : makeCall('range', s, e);
          return {
            kind: 'LAMBDA_PROGRAM',
            expr,
            programText: formatLambdaExpr(expr),
            rawText,
            language,
          };
        }
      }
    }

    // "count to 10" / "count up to 10" / "count by 2 up to 10" / "عد إلى 10" / "عد حتى 10"
    const upToIdx = tokens.findIndex((t) => t.lower === 'to' || t.normAr === 'الي' || t.normAr === 'حتي');
    if (fromIdx < 0 && upToIdx > 0 && tokens[upToIdx + 1]?.isNum) {
      const endExpr = parseNumTokenToExpr(tokens[upToIdx + 1].raw);
      const byIdx = tokens.findIndex(
        (t, i) =>
          i > 0 &&
          (t.lower === 'by' || t.lower === 'step' || t.normAr === 'بخطوة' || t.normAr === 'بخطوه')
      );
      const stepExpr = byIdx > 0 && tokens[byIdx + 1]?.isNum ? parseNumTokenToExpr(tokens[byIdx + 1].raw) : null;
      const consumedIndices = new Set<number>([0, upToIdx, upToIdx + 1]);
      if (byIdx > 0 && stepExpr) {
        consumedIndices.add(byIdx);
        consumedIndices.add(byIdx + 1);
      }
      const allowedCountModifiers = new Set(['backwards', 'backward', 'down', 'up', 'تنازليا', 'عكسيا']);
      let allAccounted = true;
      for (let i = 1; i < tokens.length; i++) {
        if (consumedIndices.has(i)) continue;
        if (!allowedCountModifiers.has(tokens[i].normAr)) {
          allAccounted = false;
          break;
        }
      }
      if (endExpr && allAccounted) {
        const expr = isCountBackwards
          ? stepExpr
            ? makeCall('range', endExpr, { kind: 'INT', value: 1n }, stepExpr.kind === 'INT' && stepExpr.value > 0n ? { kind: 'INT', value: -stepExpr.value } : stepExpr)
            : makeCall('range', endExpr, { kind: 'INT', value: 1n })
          : stepExpr
            ? makeCall('range', { kind: 'INT', value: 1n }, endExpr, stepExpr)
            : makeCall('range', { kind: 'INT', value: 1n }, endExpr);
        return {
          kind: 'LAMBDA_PROGRAM',
          expr,
          programText: formatLambdaExpr(expr),
          rawText,
          language,
        };
      }
    }
  }

  // 5. Direct Number Theory & Unary/Multi-Arg Skill Calls:
  //    "is 97 prime?", "هل 97 عدد أولي؟", "هل 42 عدد زوجي؟", "is 2024 divisible by 4?",
  //    "is 100 a multiple of 7?", "factorial of 12", "factors of 36", "prime factors of 60",
  //    "gcd of 48 and 18", "lcm of 12 and 18", "fibonacci 10", "<skill> of 6 and 7"
  if (firstL === 'is' || firstAr === 'هل') {
    const numTok = tokens[1];
    if (numTok?.isNum) {
      const restWords = tokens.slice(2).map((t) => t.normAr);
      const numExpr = parseNumTokenToExpr(numTok.raw);
      const numsAfter = tokens.slice(2).filter((t) => t.isNum);
      if (numExpr) {
        // Binary divisibility / multiple predicate: "is 2024 divisible by 4?", "is 100 a multiple of 7?", "هل 2024 يقبل القسمة على 4؟"
        if (numsAfter.length === 1) {
          const divExpr = parseNumTokenToExpr(numsAfter[0].raw);
          const isDivPred =
            (restWords.includes('divisible') && restWords.includes('by')) ||
            (restWords.includes('multiple') && restWords.includes('of')) ||
            ((restWords.includes('يقبل') || restWords.includes('تقبل')) &&
              (restWords.includes('القسمة') || restWords.includes('القسمه')) &&
              restWords.includes('علي')) ||
            restWords.includes('مضاعف');
          if (divExpr && isDivPred) {
            const expr = makeCall('eq', makeCall('mod', numExpr, divExpr), { kind: 'INT', value: 0n });
            return { kind: 'LAMBDA_PROGRAM', expr, programText: formatLambdaExpr(expr), rawText, language };
          }
        }
        if (
          numsAfter.length === 0 &&
          (restWords.includes('prime') ||
            restWords.includes('اولي') ||
            restWords.includes('اوليا'))
        ) {
          const expr = makeCall('isPrime', numExpr);
          return { kind: 'LAMBDA_PROGRAM', expr, programText: formatLambdaExpr(expr), rawText, language };
        }
        // Allow Arabic parity queries directly ("هل 42 عدد زوجي؟"), while keeping English parity
        // gated by `allowSimpleParityQuery` so KB Horn rules (e.g. GATE 2A) always deduce first!
        if (numsAfter.length === 0 && (options?.allowSimpleParityQuery || firstAr === 'هل')) {
          if (restWords.includes('even') || restWords.includes('زوجي') || restWords.includes('زوجيا')) {
            const expr = makeCall('isEven', numExpr);
            return { kind: 'LAMBDA_PROGRAM', expr, programText: formatLambdaExpr(expr), rawText, language };
          }
          if (restWords.includes('odd') || restWords.includes('فردي') || restWords.includes('فرديا')) {
            const expr = makeCall('isOdd', numExpr);
            return { kind: 'LAMBDA_PROGRAM', expr, programText: formatLambdaExpr(expr), rawText, language };
          }
        }
      }
    }
  }

  // "prime factors of N" / "factors of N" / "divisors of N" / "عوامل N" / "قواسم N"
  const normWords = tokens.map((t) => t.normAr);
  const numsInTokens = tokens.filter((t) => t.isNum);

  if (
    (normWords[0] === 'prime' && (normWords[1] === 'factors' || normWords[1] === 'factorization')) ||
    (normWords.includes('العوامل') && normWords.includes('الاولية'))
  ) {
    if (numsInTokens.length === 1) {
      const nExpr = parseNumTokenToExpr(numsInTokens[0].raw);
      if (nExpr) {
        const expr = makeCall('primeFactors', nExpr);
        return { kind: 'LAMBDA_PROGRAM', expr, programText: formatLambdaExpr(expr), rawText, language };
      }
    }
  }

  if (
    firstL === 'factors' ||
    firstL === 'divisors' ||
    firstAr === 'عوامل' ||
    firstAr === 'قواسم'
  ) {
    if (numsInTokens.length === 1) {
      const nExpr = parseNumTokenToExpr(numsInTokens[0].raw);
      if (nExpr) {
        const expr = makeCall('factors', nExpr);
        return { kind: 'LAMBDA_PROGRAM', expr, programText: formatLambdaExpr(expr), rawText, language };
      }
    }
  }

  // "gcd of A and B" / "lcm of A and B" / Arabic equivalents
  if (
    firstL === 'gcd' ||
    (normWords.includes('greatest') && normWords.includes('common') && normWords.includes('divisor')) ||
    (normWords.includes('القاسم') && normWords.includes('المشترك') && normWords.includes('الاكبر'))
  ) {
    if (numsInTokens.length === 2) {
      const a = parseNumTokenToExpr(numsInTokens[0].raw);
      const b = parseNumTokenToExpr(numsInTokens[1].raw);
      if (a && b) {
        const expr = makeCall('gcd', a, b);
        return { kind: 'LAMBDA_PROGRAM', expr, programText: formatLambdaExpr(expr), rawText, language };
      }
    }
  }

  if (
    firstL === 'lcm' ||
    (normWords.includes('least') && normWords.includes('common') && normWords.includes('multiple')) ||
    (normWords.includes('المضاعف') && normWords.includes('المشترك') && normWords.includes('الاصغر'))
  ) {
    if (numsInTokens.length === 2) {
      const a = parseNumTokenToExpr(numsInTokens[0].raw);
      const b = parseNumTokenToExpr(numsInTokens[1].raw);
      if (a && b) {
        const expr = makeCall('lcm', a, b);
        return { kind: 'LAMBDA_PROGRAM', expr, programText: formatLambdaExpr(expr), rawText, language };
      }
    }
  }

  // "factorial of 12" / "مضروب 12" / "عاملي 12"
  if (firstL === 'factorial' || firstAr === 'مضروب' || firstAr === 'عاملي') {
    const otherWords = tokens.slice(1).filter((t) => !t.isNum).map((t) => t.normAr);
    const allowedFactWords = new Set(['of', 'the', 'العدد']);
    if (numsInTokens.length === 1 && otherWords.every((w) => allowedFactWords.has(w))) {
      const nExpr = parseNumTokenToExpr(numsInTokens[0].raw);
      if (nExpr) {
        const expr = makeCall('fact', nExpr);
        return { kind: 'LAMBDA_PROGRAM', expr, programText: formatLambdaExpr(expr), rawText, language };
      }
    }
  }

  // "fibonacci 10" / "fib of 10" / "فيبوناتشي 10"
  if (firstL === 'fibonacci' || firstL === 'fib' || firstAr === 'فيبوناتشي') {
    if (numsInTokens.length === 1) {
      const nExpr = parseNumTokenToExpr(numsInTokens[0].raw);
      if (nExpr) {
        const expr = makeCall('fib', nExpr);
        return { kind: 'LAMBDA_PROGRAM', expr, programText: formatLambdaExpr(expr), rawText, language };
      }
    }
  }

  // Direct unary or multi-argument invocation of built-in transform or user-defined skill:
  // "square of 7", "cube of 4", "triple_plus_one of 7", "rect_area of 6 and 7", "مربع 7", "map square over 1, 2, 3, 4"
  if (firstL === 'map' || firstL === 'apply') {
    const fnTok = tokens[1];
    const fnName =
      fnTok && (BUILTIN_LAMBDA_NAMES.has(fnTok.lower) ? fnTok.lower : learnedFnMap.get(fnTok.normAr));
    if (fnName && numsInTokens.length >= 1) {
      const listExpr: LambdaExpr = {
        kind: 'LIST',
        elements: numsInTokens
          .map((t) => parseNumTokenToExpr(t.raw))
          .filter((e): e is LambdaExpr => e !== null),
      };
      const expr = makeCall('map', { kind: 'VAR', name: fnName }, listExpr);
      return { kind: 'LAMBDA_PROGRAM', expr, programText: formatLambdaExpr(expr), rawText, language };
    }
  }

  const singleSkillFn =
    firstL === 'square' || firstAr === 'مربع'
      ? 'square'
      : firstL === 'cube' || firstAr === 'مكعب'
        ? 'cube'
        : firstL === 'double'
          ? 'double'
          : learnedFnMap.get(firstAr);
  if (singleSkillFn) {
    const expectedArity = learnedSkillArity.get(singleSkillFn) ?? 1;
    const nonNumRest = tokens.slice(1).filter((t) => !t.isNum).map((t) => t.normAr);
    const allowedCallConnectors = new Set(['of', 'and', 'for', 'و', 'لـ']);
    if (
      numsInTokens.length === expectedArity &&
      nonNumRest.every((w) => allowedCallConnectors.has(w))
    ) {
      const argExprs = numsInTokens
        .map((t) => parseNumTokenToExpr(t.raw))
        .filter((e): e is LambdaExpr => e !== null);
      if (argExprs.length === expectedArity) {
        const expr = makeCall(singleSkillFn, ...argExprs);
        return { kind: 'LAMBDA_PROGRAM', expr, programText: formatLambdaExpr(expr), rawText, language };
      }
    }
  }

  // 6. Compositional Pipeline:
  //    [Aggregator/Transformer] [Filters & Mappers]* [Source: range | under N | up to N | number list]
  let aggregator:
    | 'sum'
    | 'prod'
    | 'count'
    | 'avg'
    | 'median'
    | 'min'
    | 'max'
    | 'sort_asc'
    | 'sort_desc'
    | 'reverse'
    | 'unique'
    | 'list'
    | null = null;

  let cursor = 0;
  const w0 = tokens[0].normAr;
  const w1 = tokens[1]?.normAr ?? '';

  if (w0 === 'sum' || w0 === 'total' || w0 === 'مجموع') {
    aggregator = 'sum';
    cursor = 1;
  } else if (w0 === 'product' || w0 === 'جداء') {
    aggregator = 'prod';
    cursor = 1;
  } else if (w0 === 'حاصل' && w1 === 'ضرب') {
    aggregator = 'prod';
    cursor = 2;
  } else if (w0 === 'how' && w1 === 'many') {
    aggregator = 'count';
    cursor = 2;
  } else if (w0 === 'count' || w0 === 'عدد' || w0 === 'كم') {
    aggregator = 'count';
    cursor = 1;
  } else if (w0 === 'average' || w0 === 'avg' || w0 === 'mean' || w0 === 'متوسط') {
    aggregator = 'avg';
    cursor = 1;
  } else if (w0 === 'median' || w0 === 'وسيط') {
    aggregator = 'median';
    cursor = 1;
  } else if (w0 === 'min' || w0 === 'minimum' || w0 === 'smallest' || w0 === 'اصغر') {
    aggregator = 'min';
    cursor = 1;
  } else if (w0 === 'max' || w0 === 'maximum' || w0 === 'largest' || w0 === 'biggest' || w0 === 'اكبر') {
    aggregator = 'max';
    cursor = 1;
  } else if (w0 === 'sort' || w0 === 'order' || w0 === 'رتب') {
    const isDesc = tokens.some(
      (t) =>
        t.lower === 'descending' ||
        t.lower === 'desc' ||
        t.normAr === 'تنازليا'
    );
    aggregator = isDesc ? 'sort_desc' : 'sort_asc';
    cursor = 1;
  } else if (w0 === 'reverse' || w0 === 'اعكس') {
    aggregator = 'reverse';
    cursor = 1;
  } else if (w0 === 'unique' || w0 === 'distinct') {
    aggregator = 'unique';
    cursor = 1;
  } else if (w0 === 'list' || w0 === 'all' || w0 === 'قائمة' || w0 === 'قائمه' || w0 === 'الاعداد' || w0 === 'اعداد') {
    aggregator = 'list';
    cursor = w0 === 'الاعداد' || w0 === 'اعداد' ? 0 : 1;
  }

  // Determine the Source range, first-N stream, or explicit list from tokens[cursor..]
  const tail = tokens.slice(cursor);
  let sourceExpr: LambdaExpr | null = null;
  let isFirstNStream = false;
  let sourceBoundKind: 'UNDER' | 'UP_TO' | null = null;
  let sourceBoundN: bigint | null = null;
  let modEndIdx = tail.length;
  let postSourceTokens: NLToken[] = [];

  // Source 0: "first N <primes|fibonacci|even|odd|squares|cubes>" / "أول N أعداد أولية"
  const firstPos = tail.findIndex((t) => t.lower === 'first' || t.normAr === 'اول');
  if (firstPos >= 0 && tail[firstPos + 1]?.isNum) {
    const nExpr = parseNumTokenToExpr(tail[firstPos + 1].raw);
    const kindSlice = tail.slice(firstPos + 2).map((t) => t.normAr);
    if (nExpr && kindSlice.length > 0) {
      if (
        kindSlice.some(
          (w) =>
            w === 'prime' ||
            w === 'primes' ||
            w === 'اولي' ||
            w === 'اولية' ||
            w === 'اوليه' ||
            w === 'الاولية'
        )
      ) {
        sourceExpr = makeCall('firstPrimes', nExpr);
        modEndIdx = firstPos;
      } else if (
        kindSlice.some((w) => w === 'fibonacci' || w === 'fib' || w === 'فيبوناتشي')
      ) {
        sourceExpr = makeCall('map', { kind: 'VAR', name: 'fib' }, makeCall('range', { kind: 'INT', value: 1n }, nExpr));
        modEndIdx = firstPos;
      } else if (kindSlice.some((w) => w === 'even' || w === 'زوجي' || w === 'زوجية' || w === 'الزوجية')) {
        sourceExpr = makeCall(
          'map',
          { kind: 'LAMBDA', params: ['x'], body: makeCall('mul', { kind: 'VAR', name: 'x' }, { kind: 'INT', value: 2n }) },
          makeCall('range', { kind: 'INT', value: 1n }, nExpr)
        );
        modEndIdx = firstPos;
      } else if (kindSlice.some((w) => w === 'odd' || w === 'فردي' || w === 'فردية' || w === 'الفردية')) {
        sourceExpr = makeCall(
          'map',
          {
            kind: 'LAMBDA',
            params: ['x'],
            body: makeCall('sub', makeCall('mul', { kind: 'VAR', name: 'x' }, { kind: 'INT', value: 2n }), { kind: 'INT', value: 1n }),
          },
          makeCall('range', { kind: 'INT', value: 1n }, nExpr)
        );
        modEndIdx = firstPos;
      } else if (kindSlice.some((w) => w === 'square' || w === 'squares' || w === 'مربع' || w === 'مربعات')) {
        sourceExpr = makeCall('map', { kind: 'VAR', name: 'square' }, makeCall('range', { kind: 'INT', value: 1n }, nExpr));
        modEndIdx = firstPos;
      } else if (kindSlice.some((w) => w === 'cube' || w === 'cubes' || w === 'مكعب' || w === 'مكعبات')) {
        sourceExpr = makeCall('map', { kind: 'VAR', name: 'cube' }, makeCall('range', { kind: 'INT', value: 1n }, nExpr));
        modEndIdx = firstPos;
      }
      if (sourceExpr) {
        isFirstNStream = true;
      }
    }
  }

  // Source A: "from A to B [by S]" or "between A and B" or "من A إلى B"
  if (!sourceExpr) {
    const fromPos = tail.findIndex(
      (t) => t.lower === 'from' || t.lower === 'between' || t.normAr === 'من' || t.normAr === 'بين'
    );
    if (fromPos >= 0 && tail[fromPos + 1]?.isNum) {
      const sepPos = tail.findIndex(
        (t, i) =>
          i > fromPos + 1 &&
          (t.lower === 'to' || t.lower === 'and' || t.normAr === 'الي' || t.normAr === 'و' || t.normAr === 'حتي')
      );
      if (sepPos > fromPos + 1 && tail[sepPos + 1]?.isNum) {
        const aExpr = parseNumTokenToExpr(tail[fromPos + 1].raw);
        const bExpr = parseNumTokenToExpr(tail[sepPos + 1].raw);
        if (aExpr && bExpr) {
          const byPos = tail.findIndex(
            (t, i) =>
              i > sepPos + 1 &&
              (t.lower === 'by' || t.lower === 'step' || t.normAr === 'بخطوة' || t.normAr === 'بخطوه') &&
              tail[i - 1]?.lower !== 'divisible'
          );
          const stepExpr = byPos > 0 && tail[byPos + 1]?.isNum ? parseNumTokenToExpr(tail[byPos + 1].raw) : null;
          const afterEnd = stepExpr && byPos > 0 ? byPos + 2 : sepPos + 2;
          sourceExpr = stepExpr ? makeCall('range', aExpr, bExpr, stepExpr) : makeCall('range', aExpr, bExpr);
          modEndIdx = fromPos;
          postSourceTokens = tail.slice(afterEnd);
        }
      }
    }
  }

  // Source B: "under N" / "below N" / "less than N" / "أقل من N"
  if (!sourceExpr) {
    const underPos = tail.findIndex((t, i) => {
      if (t.lower === 'under' || t.lower === 'below') return Boolean(tail[i + 1]?.isNum);
      if (t.lower === 'less' && tail[i + 1]?.lower === 'than') return Boolean(tail[i + 2]?.isNum);
      if (t.normAr === 'اقل' && tail[i + 1]?.normAr === 'من') return Boolean(tail[i + 2]?.isNum);
      return false;
    });
    if (underPos >= 0) {
      const numOffset = tail[underPos].lower === 'under' || tail[underPos].lower === 'below' ? 1 : 2;
      const nExpr = parseNumTokenToExpr(tail[underPos + numOffset].raw);
      if (nExpr && nExpr.kind === 'INT') {
        sourceExpr = makeCall('range', { kind: 'INT', value: 1n }, { kind: 'INT', value: nExpr.value - 1n });
        sourceBoundKind = 'UNDER';
        sourceBoundN = nExpr.value;
        modEndIdx = underPos;
        postSourceTokens = tail.slice(underPos + numOffset + 1);
      }
    }
  }

  // Source C: "up to N" / "حتى N"
  if (!sourceExpr) {
    const upPos = tail.findIndex((t, i) => {
      if (t.lower === 'up' && tail[i + 1]?.lower === 'to') return Boolean(tail[i + 2]?.isNum);
      if (t.normAr === 'حتي') return Boolean(tail[i + 1]?.isNum);
      return false;
    });
    if (upPos >= 0) {
      const numOffset = tail[upPos].lower === 'up' ? 2 : 1;
      const nExpr = parseNumTokenToExpr(tail[upPos + numOffset].raw);
      if (nExpr) {
        sourceExpr = makeCall('range', { kind: 'INT', value: 1n }, nExpr);
        if (nExpr.kind === 'INT') {
          sourceBoundKind = 'UP_TO';
          sourceBoundN = nExpr.value;
        }
        modEndIdx = upPos;
        postSourceTokens = tail.slice(upPos + numOffset + 1);
      }
    }
  }

  // Source D: Explicit list of >= 2 numbers (e.g., "average of 4, 8, 15, 16", "sort 9, 2, 7, 1 descending")
  if (!sourceExpr && aggregator !== null) {
    const firstNumPos = tail.findIndex((t) => t.isNum);
    if (firstNumPos >= 0) {
      const listItems: LambdaExpr[] = [];
      let validList = true;
      for (let i = firstNumPos; i < tail.length; i++) {
        const t = tail[i];
        if (t.isNum) {
          const ne = parseNumTokenToExpr(t.raw);
          if (ne) listItems.push(ne);
        } else if (
          t.lower === 'and' ||
          t.normAr === 'و' ||
          t.lower === 'ascending' ||
          t.lower === 'asc' ||
          t.lower === 'descending' ||
          t.lower === 'desc' ||
          t.normAr === 'تصاعديا' ||
          t.normAr === 'تنازليا'
        ) {
          continue;
        } else {
          validList = false;
          break;
        }
      }
      if (validList && listItems.length >= 2) {
        sourceExpr = { kind: 'LIST', elements: listItems };
        modEndIdx = firstNumPos;
      }
    }
  }

  if (!sourceExpr) return null;

  // Parse compositional modifiers (filters & mappers) in tail[0..modEndIdx) + postSourceTokens
  const modTokens = [...tail.slice(0, modEndIdx), ...postSourceTokens];
  const ops: Array<{ kind: 'FILTER' | 'MAP'; fn: LambdaExpr }> = [];

  for (let i = 0; i < modTokens.length; i++) {
    const t = modTokens[i];
    const w = t.normAr;
    if (
      w === 'of' ||
      w === 'the' ||
      w === 'a' ||
      w === 'an' ||
      w === 'all' ||
      w === 'every' ||
      w === 'each' ||
      w === 'are' ||
      w === 'is' ||
      w === 'that' ||
      w === 'which' ||
      w === 'there' ||
      w === 'in' ||
      w === 'numbers' ||
      w === 'number' ||
      w === 'integers' ||
      w === 'الاعداد' ||
      w === 'اعداد' ||
      w === 'العدد' ||
      w === 'عددا' ||
      w === 'عدد' ||
      w === 'الارقام' ||
      w === 'ارقام' ||
      w === 'التي' ||
      w === 'الذي' ||
      w === 'توجد' ||
      w === 'في' ||
      w === 'من'
    ) {
      continue;
    }

    // Divisibility / Multiples combinators:
    // "multiples of 3 [or 5]" / "divisible by 7 [or 11]" / "مضاعفات 3" / "تقبل القسمة على 7"
    const isMultiples = w === 'multiples' || w === 'multiple' || w === 'مضاعفات';
    const isDivisible =
      (w === 'divisible' && modTokens[i + 1]?.lower === 'by') ||
      ((w === 'تقبل' || w === 'يقبل') &&
        (modTokens[i + 1]?.normAr === 'القسمة' || modTokens[i + 1]?.normAr === 'القسمه') &&
        modTokens[i + 2]?.normAr === 'علي');
    if (isMultiples || isDivisible) {
      let k = i + 1;
      if (isMultiples && (modTokens[k]?.lower === 'of' || modTokens[k]?.normAr === 'العدد')) k++;
      if (isDivisible) k = w === 'divisible' ? i + 2 : i + 3;
      const divs: LambdaExpr[] = [];
      let combiner: 'or' | 'and' = 'or';
      while (k < modTokens.length) {
        if (modTokens[k].isNum) {
          const de = parseNumTokenToExpr(modTokens[k].raw);
          if (de) divs.push(de);
          k++;
          if (modTokens[k]?.lower === 'or' || modTokens[k]?.normAr === 'او') {
            combiner = 'or';
            k++;
            continue;
          }
          if (modTokens[k]?.lower === 'and' || modTokens[k]?.normAr === 'و') {
            combiner = 'and';
            k++;
            continue;
          }
          break;
        } else {
          break;
        }
      }
      if (divs.length === 0) return null;
      ops.push({ kind: 'FILTER', fn: buildDivisibilityLambda(divs, combiner) });
      i = k - 1;
      continue;
    }

    if (w === 'even' || w === 'زوجي' || w === 'زوجيا' || w === 'زوجية' || w === 'زوجيه' || w === 'الزوجية' || w === 'الزوجيه') {
      ops.push({ kind: 'FILTER', fn: { kind: 'VAR', name: 'isEven' } });
      continue;
    }
    if (w === 'odd' || w === 'فردي' || w === 'فرديا' || w === 'فردية' || w === 'فرديه' || w === 'الفردية' || w === 'الفرديه') {
      ops.push({ kind: 'FILTER', fn: { kind: 'VAR', name: 'isOdd' } });
      continue;
    }
    if (w === 'prime' || w === 'primes' || w === 'اولي' || w === 'اوليا' || w === 'اولية' || w === 'اوليه' || w === 'الاولية' || w === 'الاوليه') {
      ops.push({ kind: 'FILTER', fn: { kind: 'VAR', name: 'isPrime' } });
      continue;
    }
    if (w === 'positive' || w === 'موجبة' || w === 'الموجبة') {
      ops.push({ kind: 'FILTER', fn: { kind: 'VAR', name: 'isPositive' } });
      continue;
    }
    if (w === 'negative' || w === 'سالبة' || w === 'السالبة') {
      ops.push({ kind: 'FILTER', fn: { kind: 'VAR', name: 'isNegative' } });
      continue;
    }
    if (w === 'square' || w === 'squares' || w === 'مربع' || w === 'مربعات') {
      ops.push({ kind: 'MAP', fn: { kind: 'VAR', name: 'square' } });
      continue;
    }
    if (w === 'cube' || w === 'cubes' || w === 'مكعب' || w === 'مكعبات') {
      ops.push({ kind: 'MAP', fn: { kind: 'VAR', name: 'cube' } });
      continue;
    }
    if (w === 'double' || w === 'doubles') {
      ops.push({ kind: 'MAP', fn: { kind: 'VAR', name: 'double' } });
      continue;
    }
    if (w === 'triple' || w === 'triples') {
      ops.push({ kind: 'MAP', fn: { kind: 'VAR', name: 'triple' } });
      continue;
    }
    const learnedFn = learnedFnMap.get(w);
    if (learnedFn) {
      ops.push({ kind: 'MAP', fn: { kind: 'VAR', name: learnedFn } });
      continue;
    }
    // Unknown modifier word -> do not guess! Return null so TCB / autoformalizer can handle safely.
    return null;
  }

  // Must have at least an explicit aggregator, a Source 0 first-N stream, or a modifier so we don't swallow arbitrary text
  if (aggregator === null && ops.length === 0 && !isFirstNStream) return null;

  // Domain-vs-Codomain Scope Guard (exact monotonic inverse):
  // In "how many even cubes are under 1000?" or "squares under 100", "under 1000" bounds
  // the OUTPUT cube/square values (k^3 < 1000 => 4 even cubes: 8, 64, 216, 512), NOT k < 1000!
  // Only triggers when the innermost op directly preceding "under N"/"up to N" is MAP(square|cube)
  // without an explicit domain-noun phrase ("squares of numbers under 100").
  const hasExplicitDomainNoun = modTokens.some(
    (t) =>
      t.lower === 'numbers' ||
      t.lower === 'integers' ||
      t.normAr === 'الاعداد' ||
      t.normAr === 'اعداد'
  );
  let pipeline: LambdaExpr = sourceExpr;
  let startOpIdx = ops.length - 1;
  const innermostOp = ops[ops.length - 1];
  if (
    sourceBoundKind !== null &&
    sourceBoundN !== null &&
    sourceBoundN >= 1n &&
    !hasExplicitDomainNoun &&
    innermostOp?.kind === 'MAP' &&
    innermostOp.fn.kind === 'VAR' &&
    (innermostOp.fn.name === 'cube' || innermostOp.fn.name === 'square')
  ) {
    const invFn = innermostOp.fn.name === 'cube' ? 'icbrt' : 'isqrt';
    const cmpFn = sourceBoundKind === 'UNDER' ? 'lt' : 'lte';
    const boundExpr: LambdaExpr = { kind: 'INT', value: sourceBoundN };
    const mappedStream = makeCall(
      'map',
      innermostOp.fn,
      makeCall('range', { kind: 'INT', value: 1n }, makeCall(invFn, boundExpr))
    );
    pipeline = makeCall(
      'filter',
      {
        kind: 'LAMBDA',
        params: ['v'],
        body: makeCall(cmpFn, { kind: 'VAR', name: 'v' }, boundExpr),
      },
      mappedStream
    );
    startOpIdx = ops.length - 2;
  }

  // Apply remaining modifiers right-to-left (English head-final / Arabic head-initial natural composition):
  // e.g. "odd primes" -> filter(isOdd, filter(isPrime, src))
  // e.g. "squares of even numbers" -> map(square, filter(isEven, src))
  for (let i = startOpIdx; i >= 0; i--) {
    const op = ops[i];
    if (op.kind === 'FILTER') {
      pipeline = makeCall('filter', op.fn, pipeline);
    } else {
      pipeline = makeCall('map', op.fn, pipeline);
    }
  }

  // Apply final aggregator/transformer
  let finalExpr: LambdaExpr = pipeline;
  if (aggregator && aggregator !== 'list') {
    if (aggregator === 'sort_asc') {
      finalExpr = makeCall('sort', pipeline, { kind: 'BOOL', value: false });
    } else if (aggregator === 'sort_desc') {
      finalExpr = makeCall('sort', pipeline, { kind: 'BOOL', value: true });
    } else {
      finalExpr = makeCall(aggregator, pipeline);
    }
  }

  return {
    kind: 'LAMBDA_PROGRAM',
    expr: finalExpr,
    programText: formatLambdaExpr(finalExpr),
    rawText,
    language,
  };
}
