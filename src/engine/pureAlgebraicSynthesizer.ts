/**
 * ============================================================================
 * ZERO-LLM PURE ALGORITHMIC ARABIC-ROOT PROGRAM SYNTHESIZER & AUTOFORMALIZER
 * (المُركِّب الجبري الخوارزمي الخالص بلا نماذج لغوية)
 * ============================================================================
 *
 * 100% pure deterministic mathematical algebra (ZERO LLM, ZERO regex, ZERO eval)
 * replacing external LLM autoformalization with three formal algorithmic pillars:
 *
 *   1. DIRECT ARABIC ROOT-ALGEBRA COMPILER:
 *      Bijectively compiles Classical Arabic root-operator expressions such as
 *        `ج-م-ع(ص-ف-ي(أ-و-ل, م-د-ى(1, 20)))`
 *      into verified `LambdaExpr` ASTs and executes them inside Mīzān's TCB.
 *
 *   2. BOTTOM-UP OBSERVATIONAL-EQUIVALENCE INDUCTIVE SYNTHESIZER (SyGuS/DreamCoder):
 *      Given input-output witnesses (e.g. `Synthesize f: f(1)=2, f(2)=5, f(3)=10, f(4)=17`
 *      or `استنتج دالة: f(2)=8، f(3)=27، f(4)=64`), performs exact BigInt/Rational
 *      bottom-up AST enumeration pruned by observational equivalence over the
 *      witness vector, discovering minimal-MDL closed-form functions & predicates,
 *      verifying them inside `lambdaLogicCore`, projecting them to Arabic Root
 *      Algebra, and promoting them to reusable `LearnedLambdaSkill`s!
 *
 *   3. ZERO-REGEX TYPED COMPOSITIONAL AUTOFORMALIZER (EN & AR):
 *      Algebraically composes `(Aggregator ∘ Transform ∘ Filter ∘ Generator)`
 *      pipelines from novel natural computational phrasing without calling any LLM.
 */

import type { IRLanguage } from './canonicalIR';
import {
  evaluateLambdaExpr,
  formatLambdaExpr,
  type LambdaExpr,
  type LambdaValue,
  type LearnedLambdaSkill,
  parseLambdaProgram,
  validateLambdaBindings,
} from './lambdaLogicCore';
import { mintProofCertificate, type ProofCertificate, type ProofDerivationStep } from './proofCertificate';
import {
  LAMBDA_TO_ARABIC_ROOT_MAP,
  projectLambdaToArabicRootAlgebra,
  wrapLtrIsolate,
} from './stitchCompression';

// ============================================================================
// 1. CHARACTER-LEVEL LEXING & BIJECTIVE ARABIC ROOT OPERATOR MAP (ZERO REGEX)
// ============================================================================

const ARABIC_ROOT_TO_LAMBDA_MAP: ReadonlyMap<string, string> = (() => {
  const map = new Map<string, string>();
  for (const [fnName, root] of Object.entries(LAMBDA_TO_ARABIC_ROOT_MAP)) {
    if (!map.has(root)) {
      map.set(root, fnName);
    }
  }
  map.set('د-ا-ل', 'lambda');
  map.set('ل-ي-ك-ن', 'let');
  map.set('ش-ر-ط', 'if');
  map.set('صواب', 'true');
  map.set('خطأ', 'false');
  map.set('خطا', 'false');
  return map;
})();

function normalizeArabicDigitsAndBidi(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    // Strip Unicode Bidi isolate controls (LRI, RLI, FSI, PDI)
    if (code === 0x2066 || code === 0x2067 || code === 0x2068 || code === 0x2069) continue;
    // Strip Arabic diacritics & tatweel
    if ((code >= 0x064b && code <= 0x065f) || code === 0x0670 || code === 0x0640) continue;
    // Convert Arabic-Indic digits (٠-٩) to ASCII 0-9
    if (code >= 0x0660 && code <= 0x0669) {
      out += String.fromCharCode(48 + (code - 0x0660));
      continue;
    }
    // Convert Eastern Arabic-Indic digits (۰-۹) to ASCII 0-9
    if (code >= 0x06f0 && code <= 0x06f9) {
      out += String.fromCharCode(48 + (code - 0x06f0));
      continue;
    }
    // Convert Arabic comma `،` and semicolon `؛` to ASCII `,` / `;`
    if (code === 0x060c) {
      out += ',';
      continue;
    }
    if (code === 0x061b) {
      out += ';';
      continue;
    }
    out += raw[i];
  }
  return out;
}

function isArabicLetter(code: number): boolean {
  return (code >= 0x0621 && code <= 0x064a) || (code >= 0x0671 && code <= 0x06d3);
}

function isAsciiLetter(code: number): boolean {
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
}

function isAsciiDigit(code: number): boolean {
  return code >= 48 && code <= 57;
}

function isIdentChar(code: number): boolean {
  return isAsciiLetter(code) || isAsciiDigit(code) || isArabicLetter(code) || code === 95;
}

function containsArabicRootHyphenPattern(text: string): boolean {
  for (let i = 1; i < text.length - 1; i++) {
    if (
      text[i] === '-' &&
      isArabicLetter(text.charCodeAt(i - 1)) &&
      isArabicLetter(text.charCodeAt(i + 1))
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Compiles a direct Classical Arabic Root-Algebra expression such as:
 *   `ج-م-ع(ص-ف-ي(أ-و-ل, م-د-ى(1, 20)))`
 * into its canonical Lambda-Logic program string (`sum(filter(isPrime, range(1, 20)))`)
 * and verifies that it parses cleanly under Mīzān's zero-eval TCB AST parser.
 */
export function compileArabicRootAlgebraToLambda(rawInput: string): {
  readonly lambdaProgram: string;
  readonly arabicRootExpr: string;
  readonly ast: LambdaExpr;
} | null {
  const cleaned = normalizeArabicDigitsAndBidi(rawInput).trim();
  if (!cleaned || !containsArabicRootHyphenPattern(cleaned)) return null;

  // Strip optional leading Arabic/English command prefixes ("احسب ", "evaluate ", "eval ")
  let src = cleaned;
  const prefixes = ['احسب ', 'قيّم ', 'قيم ', 'نفذ ', 'نفّذ ', 'eval ', 'evaluate ', 'compute '];
  const lowerSrc = src.toLowerCase();
  for (const pref of prefixes) {
    if (lowerSrc.startsWith(pref)) {
      src = src.slice(pref.length).trim();
      break;
    }
  }

  let translated = '';
  let rootHitCount = 0;
  let i = 0;

  while (i < src.length) {
    const code = src.charCodeAt(i);
    if (isArabicLetter(code)) {
      // Read contiguous Arabic letters + hyphens (e.g. `ج-م-ع`, `ع-م-ل-أ`, `صواب`)
      let j = i;
      while (
        j < src.length &&
        (isArabicLetter(src.charCodeAt(j)) ||
          (src[j] === '-' && j + 1 < src.length && isArabicLetter(src.charCodeAt(j + 1))))
      ) {
        j++;
      }
      const token = src.slice(i, j);
      const mapped = ARABIC_ROOT_TO_LAMBDA_MAP.get(token);
      if (mapped) {
        translated += mapped;
        if (token.includes('-')) rootHitCount++;
      } else {
        translated += token;
      }
      i = j;
      continue;
    }
    translated += src[i];
    i++;
  }

  if (rootHitCount === 0) return null;

  const ast = parseLambdaProgram(translated);
  if (!ast) return null;

  const lambdaProgram = formatLambdaExpr(ast);
  return {
    lambdaProgram,
    arabicRootExpr: projectLambdaToArabicRootAlgebra(lambdaProgram),
    ast,
  };
}

// ============================================================================
// 2. BOTTOM-UP OBSERVATIONAL-EQUIVALENCE INDUCTIVE PROGRAM SYNTHESIZER
// ============================================================================

export type WitnessOutputValue =
  | { readonly kind: 'INT'; readonly value: bigint }
  | { readonly kind: 'BOOL'; readonly value: boolean };

export interface SynthesisWitness {
  readonly args: readonly bigint[];
  readonly output: WitnessOutputValue;
}

export interface ParsedInductiveSynthesisRequest {
  readonly fnName: string;
  readonly arity: number;
  readonly witnesses: readonly SynthesisWitness[];
  readonly language: IRLanguage;
  readonly rawInput: string;
}

export interface InductiveSynthesisResult {
  readonly status: 'SYNTHESIZED' | 'CONTRADICTION' | 'UNSOLVED';
  readonly fnName: string;
  readonly params: readonly string[];
  readonly programText?: string;
  readonly arabicRootExpr?: string;
  readonly ast?: LambdaExpr;
  readonly skill?: LearnedLambdaSkill;
  readonly certificate?: ProofCertificate;
  readonly evaluatedCandidates: number;
  readonly prunedByObsEquiv: number;
  readonly maxDepthReached: number;
  readonly proofSteps: readonly string[];
  readonly answerEn: string;
  readonly answerAr: string;
}

function parseStrictBigIntToken(raw: string): bigint | null {
  const s = raw.trim();
  if (!s || s.length > 18) return null;
  let start = 0;
  if (s[0] === '-' || s[0] === '+') {
    if (s.length === 1) return null;
    start = 1;
  }
  for (let i = start; i < s.length; i++) {
    if (!isAsciiDigit(s.charCodeAt(i))) return null;
  }
  try {
    return BigInt(s);
  } catch {
    return null;
  }
}

function parseWitnessOutput(raw: string): WitnessOutputValue | null {
  const norm = raw.trim().toLowerCase();
  if (norm === 'true' || norm === 'yes' || norm === 'صواب' || norm === 'نعم' || norm === 'صحيح') {
    return { kind: 'BOOL', value: true };
  }
  if (norm === 'false' || norm === 'no' || norm === 'خطأ' || norm === 'خطا' || norm === 'لا') {
    return { kind: 'BOOL', value: false };
  }
  const n = parseStrictBigIntToken(norm);
  if (n !== null) {
    return { kind: 'INT', value: n };
  }
  return null;
}

/**
 * Pure character-level parser for inductive synthesis requests (EN & AR, zero regex):
 *   - `Synthesize f: f(1)=2, f(2)=5, f(3)=10, f(4)=17`
 *   - `Induce g: g(1,2)=5, g(2,3)=13, g(3,4)=25`
 *   - `استنتج دالة: f(1)=3، f(2)=6، f(3)=9، f(4)=12`
 *   - `f(1)=2, f(2)=5, f(3)=10` (direct witness list with >= 2 examples)
 */
export function parseInductiveWitnessRequest(rawInput: string): ParsedInductiveSynthesisRequest | null {
  const normalized = normalizeArabicDigitsAndBidi(rawInput).trim();
  if (!normalized || !normalized.includes('(') || !normalized.includes('=')) return null;

  let hasArabic = false;
  for (let i = 0; i < normalized.length; i++) {
    if (isArabicLetter(normalized.charCodeAt(i))) {
      hasArabic = true;
      break;
    }
  }
  const language: IRLanguage = hasArabic ? 'ar' : 'en';

  // Scan all `ident(arg1, arg2, ...) = value` witness equations across the input
  const witnesses: SynthesisWitness[] = [];
  let detectedFnName = '';
  let detectedArity = -1;

  let i = 0;
  while (i < normalized.length) {
    if (isIdentChar(normalized.charCodeAt(i)) && !isAsciiDigit(normalized.charCodeAt(i))) {
      const nameStart = i;
      while (i < normalized.length && isIdentChar(normalized.charCodeAt(i))) i++;
      const ident = normalized.slice(nameStart, i);

      // Skip optional whitespace before '('
      let j = i;
      while (j < normalized.length && normalized[j] === ' ') j++;
      if (j < normalized.length && normalized[j] === '(') {
        // Find matching ')'
        const closeIdx = normalized.indexOf(')', j + 1);
        if (closeIdx > j + 1) {
          const argsRaw = normalized.slice(j + 1, closeIdx);
          // Skip whitespace after ')' and check for '=' or '->' or '=>'
          let k = closeIdx + 1;
          while (k < normalized.length && normalized[k] === ' ') k++;
          let eqLen = 0;
          if (normalized[k] === '=') {
            eqLen = normalized[k + 1] === '>' ? 2 : 1;
          } else if (normalized[k] === '-' && normalized[k + 1] === '>') {
            eqLen = 2;
          }

          if (eqLen > 0) {
            k += eqLen;
            while (k < normalized.length && normalized[k] === ' ') k++;
            const valStart = k;
            while (
              k < normalized.length &&
              normalized[k] !== ',' &&
              normalized[k] !== ';' &&
              normalized[k] !== ' ' &&
              normalized[k] !== '\n' &&
              normalized[k] !== '.'
            ) {
              k++;
            }
            const valRaw = normalized.slice(valStart, k);
            const argParts = argsRaw.split(',').map((p) => p.trim());
            const parsedArgs: bigint[] = [];
            let argsOk = argParts.length >= 1 && argParts.length <= 2;
            for (const part of argParts) {
              const bn = parseStrictBigIntToken(part);
              if (bn === null) {
                argsOk = false;
                break;
              }
              parsedArgs.push(bn);
            }
            const parsedOut = parseWitnessOutput(valRaw);
            if (argsOk && parsedOut) {
              if (!detectedFnName) {
                detectedFnName = ident;
                detectedArity = parsedArgs.length;
              }
              if (ident === detectedFnName && parsedArgs.length === detectedArity) {
                witnesses.push({ args: parsedArgs, output: parsedOut });
                i = k;
                continue;
              }
            }
          }
        }
      }
      continue;
    }
    i++;
  }

  // Require at least 2 witnesses so single equations like `f(3) = 9` aren't misread
  if (witnesses.length < 2 || !detectedFnName || detectedArity < 1) {
    return null;
  }

  // Ensure all witness outputs share the same type (INT or BOOL)
  const firstKind = witnesses[0].output.kind;
  if (!witnesses.every((w) => w.output.kind === firstKind)) {
    return null;
  }

  return {
    fnName: detectedFnName,
    arity: detectedArity,
    witnesses,
    language,
    rawInput,
  };
}

interface SynthIntCandidate {
  readonly code: string;
  readonly values: readonly bigint[];
  readonly cost: number;
}

interface SynthBoolCandidate {
  readonly code: string;
  readonly values: readonly boolean[];
  readonly cost: number;
}

function intSigKey(values: readonly bigint[]): string {
  let out = '';
  for (let i = 0; i < values.length; i++) {
    if (i > 0) out += '|';
    out += values[i].toString();
  }
  return out;
}

function boolSigKey(values: readonly boolean[]): string {
  let out = '';
  for (let i = 0; i < values.length; i++) {
    out += values[i] ? '1' : '0';
  }
  return out;
}

function isExactPrimeBigInt(n: bigint): boolean {
  if (n < 2n) return false;
  if (n === 2n || n === 3n) return true;
  if (n % 2n === 0n || n % 3n === 0n) return false;
  for (let d = 5n; d * d <= n; d += 6n) {
    if (n % d === 0n || n % (d + 2n) === 0n) return false;
  }
  return true;
}

function exactGcd(a: bigint, b: bigint): bigint {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  while (y !== 0n) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x;
}

function exactLcm(a: bigint, b: bigint): bigint {
  if (a === 0n || b === 0n) return 0n;
  const g = exactGcd(a, b);
  return ((a < 0n ? -a : a) / g) * (b < 0n ? -b : b);
}

function exactFib(n: bigint): bigint | null {
  if (n < 0n || n > 40n) return null;
  let a = 0n;
  let b = 1n;
  for (let k = 0n; k < n; k++) {
    const next = a + b;
    a = b;
    b = next;
  }
  return a;
}

function exactFact(n: bigint): bigint | null {
  if (n < 0n || n > 14n) return null;
  let acc = 1n;
  for (let k = 2n; k <= n; k++) acc *= k;
  return acc;
}

function exactIsqrt(n: bigint): bigint | null {
  if (n < 0n) return null;
  if (n < 2n) return n;
  let x = n;
  let y = (x + 1n) >> 1n;
  while (y < x) {
    x = y;
    y = (x + n / x) >> 1n;
  }
  return x;
}

const SYNTH_ABS_LIMIT = 10_000_000_000n;

function withinSynthBound(v: bigint): boolean {
  return v >= -SYNTH_ABS_LIMIT && v <= SYNTH_ABS_LIMIT;
}

/**
 * Pure algorithmic Bottom-Up Observational-Equivalence Inductive Program Synthesizer.
 * Discovers the minimal-MDL exact closed-form Lambda-Logic AST over Mīzān's
 * Arabic-Root algebraic basis matching 100% of witnesses, then verifies it inside
 * `lambdaLogicCore` TCB and seals it with a SHA-256 `ProofCertificate`.
 */
export async function synthesizeProgramFromWitnesses(params: {
  request: ParsedInductiveSynthesisRequest;
  existingSkills?: readonly LearnedLambdaSkill[];
  stepCounter?: number;
}): Promise<InductiveSynthesisResult> {
  const { request } = params;
  const existingSkills = params.existingSkills ?? [];
  const witnesses = request.witnesses;
  const isAr = request.language === 'ar';
  const paramNames = request.arity === 1 ? ['x'] : ['x', 'y'];

  // 1. Soundness Contradiction Check: identical inputs with conflicting outputs MUST HALT
  const inputToOutput = new Map<string, string>();
  for (const w of witnesses) {
    const inKey = w.args.map((a) => a.toString()).join(',');
    const outKey = w.output.kind === 'INT' ? `I:${w.output.value.toString()}` : `B:${w.output.value}`;
    const prev = inputToOutput.get(inKey);
    if (prev !== undefined && prev !== outKey) {
      return {
        status: 'CONTRADICTION',
        fnName: request.fnName,
        params: paramNames,
        evaluatedCandidates: 0,
        prunedByObsEquiv: 0,
        maxDepthReached: 0,
        proofSteps: [
          `Contradictory witness specification detected on input (${inKey}): ${prev} vs ${outKey}.`,
        ],
        answerEn: `HALT (CONTRADICTORY_WITNESSES): Input (${inKey}) cannot map to two different outputs. No function exists.`,
        answerAr: `توقّف (تعارض شواهد): المدخل (${inKey}) لا يمكن أن يرتبط بمخرجين مختلفين، فلا توجد دالة صالحة.`,
      };
    }
    inputToOutput.set(inKey, outKey);
  }

  const targetKind = witnesses[0].output.kind;
  const targetIntSig =
    targetKind === 'INT'
      ? intSigKey(witnesses.map((w) => (w.output as { kind: 'INT'; value: bigint }).value))
      : '';
  const targetBoolSig =
    targetKind === 'BOOL'
      ? boolSigKey(witnesses.map((w) => (w.output as { kind: 'BOOL'; value: boolean }).value))
      : '';

  const intBank: SynthIntCandidate[] = [];
  const intSeen = new Set<string>();
  const boolBank: SynthBoolCandidate[] = [];
  const boolSeen = new Set<string>();

  let evaluatedCandidates = 0;
  let prunedByObsEquiv = 0;
  let maxDepthReached = 0;
  let winnerCode: string | null = null;

  const MAX_INT_BANK = 650;
  const MAX_BOOL_BANK = 320;

  const registerInt = (code: string, values: bigint[], cost: number): boolean => {
    evaluatedCandidates++;
    for (const v of values) {
      if (!withinSynthBound(v)) return false;
    }
    const sig = intSigKey(values);
    if (targetKind === 'INT' && sig === targetIntSig) {
      winnerCode = code;
      return true;
    }
    if (intSeen.has(sig)) {
      prunedByObsEquiv++;
      return false;
    }
    intSeen.add(sig);
    if (intBank.length < MAX_INT_BANK) {
      intBank.push({ code, values, cost });
    }
    return false;
  };

  const registerBool = (code: string, values: boolean[], cost: number): boolean => {
    evaluatedCandidates++;
    const sig = boolSigKey(values);
    if (targetKind === 'BOOL' && sig === targetBoolSig) {
      winnerCode = code;
      return true;
    }
    if (boolSeen.has(sig)) {
      prunedByObsEquiv++;
      return false;
    }
    boolSeen.add(sig);
    if (boolBank.length < MAX_BOOL_BANK) {
      boolBank.push({ code, values, cost });
    }
    return false;
  };

  // --- LEVEL 0: Parameters & small algebraic constants ---
  const xVals = witnesses.map((w) => w.args[0]);
  registerInt('x', xVals, 1);
  if (request.arity === 2) {
    const yVals = witnesses.map((w) => w.args[1]);
    registerInt('y', yVals, 1);
  }

  // Derive informative small constants + witness-local constants (never hardcoded domain answers)
  const constSet = new Set<bigint>([0n, 1n, 2n, 3n, 4n, 5n, 7n, 10n]);
  if (targetKind === 'BOOL') {
    // Common modular bases (for parity/divisibility/calendar predicates)
    constSet.add(100n);
    constSet.add(400n);
  }
  if (targetKind === 'INT') {
    for (const w of witnesses) {
      const outVal = (w.output as { kind: 'INT'; value: bigint }).value;
      const diff = outVal - w.args[0];
      if (diff >= -20n && diff <= 20n) constSet.add(diff < 0n ? -diff : diff);
      if (w.args[0] !== 0n && outVal % w.args[0] === 0n) {
        const q = outVal / w.args[0];
        if (q >= 2n && q <= 25n) constSet.add(q);
      }
    }
  }
  for (const c of constSet) {
    if (winnerCode) break;
    registerInt(c.toString(), witnesses.map(() => c), 1);
  }

  // --- LEVEL 1: Unary Arabic-Root Algebraic Operators & Previously Learned Skills ---
  if (!winnerCode) {
    maxDepthReached = 1;
    const baseIntSnap = [...intBank];

    // Int -> Int unary operators on parameters (and small bases)
    const paramCandidates = baseIntSnap.filter((c) => c.code === 'x' || c.code === 'y');
    for (const c of paramCandidates) {
      if (winnerCode) break;
      if (registerInt(`square(${c.code})`, c.values.map((v) => v * v), c.cost + 1)) break;
      if (registerInt(`cube(${c.code})`, c.values.map((v) => v * v * v), c.cost + 1)) break;
      if (registerInt(`double(${c.code})`, c.values.map((v) => v * 2n), c.cost + 1)) break;
      if (registerInt(`triple(${c.code})`, c.values.map((v) => v * 3n), c.cost + 1)) break;
      if (registerInt(`neg(${c.code})`, c.values.map((v) => -v), c.cost + 1)) break;
      if (registerInt(`abs(${c.code})`, c.values.map((v) => (v < 0n ? -v : v)), c.cost + 1)) break;

      const fibs = c.values.map(exactFib);
      if (fibs.every((v): v is bigint => v !== null)) {
        if (registerInt(`fib(${c.code})`, fibs, c.cost + 1)) break;
      }
      const facts = c.values.map(exactFact);
      if (facts.every((v): v is bigint => v !== null)) {
        if (registerInt(`fact(${c.code})`, facts, c.cost + 1)) break;
      }
      const sqrts = c.values.map(exactIsqrt);
      if (sqrts.every((v): v is bigint => v !== null)) {
        if (registerInt(`isqrt(${c.code})`, sqrts, c.cost + 1)) break;
      }

      // Int -> Bool unary predicates
      if (registerBool(`isEven(${c.code})`, c.values.map((v) => v % 2n === 0n), c.cost + 1)) break;
      if (registerBool(`isOdd(${c.code})`, c.values.map((v) => v % 2n !== 0n), c.cost + 1)) break;
      if (registerBool(`isPrime(${c.code})`, c.values.map(isExactPrimeBigInt), c.cost + 1)) break;
      if (registerBool(`isPositive(${c.code})`, c.values.map((v) => v > 0n), c.cost + 1)) break;
      if (registerBool(`isNegative(${c.code})`, c.values.map((v) => v < 0n), c.cost + 1)) break;
    }

    // Reuse existing verified unary/binary Lambda skills in bottom-up search!
    for (const sk of existingSkills) {
      if (winnerCode) break;
      if (sk.kind !== 'FUNCTION' || sk.params.length !== request.arity) continue;
      if (sk.name === request.fnName) continue;
      const evalOutputs: LambdaValue[] = [];
      let allOk = true;
      for (const w of witnesses) {
        const callAst = parseLambdaProgram(`${sk.name}(${w.args.map((a) => a.toString()).join(', ')})`);
        if (!callAst) {
          allOk = false;
          break;
        }
        const ev = evaluateLambdaExpr(callAst, existingSkills);
        if (!ev.ok) {
          allOk = false;
          break;
        }
        evalOutputs.push(ev.value);
      }
      if (!allOk) continue;
      const callExpr = `${sk.name}(${paramNames.join(', ')})`;
      if (evalOutputs.every((v) => v.kind === 'INT')) {
        registerInt(
          callExpr,
          evalOutputs.map((v) => (v as { kind: 'INT'; value: bigint }).value),
          2
        );
      } else if (evalOutputs.every((v) => v.kind === 'BOOL')) {
        registerBool(
          callExpr,
          evalOutputs.map((v) => (v as { kind: 'BOOL'; value: boolean }).value),
          2
        );
      }
    }
  }

  // --- LEVEL 2: Binary Arabic-Root Algebraic Operators (add/sub/mul/mod/idiv/gcd/lcm & comparisons) ---
  if (!winnerCode) {
    maxDepthReached = 2;
    const snap2 = [...intBank];
    for (let i = 0; i < snap2.length && !winnerCode; i++) {
      const a = snap2[i];
      for (let j = i; j < snap2.length && !winnerCode; j++) {
        const b = snap2[j];
        // Skip constant-constant pairs
        if (a.cost === 1 && b.cost === 1 && a.code !== 'x' && a.code !== 'y' && b.code !== 'x' && b.code !== 'y') {
          continue;
        }
        const cCost = a.cost + b.cost + 1;

        // Commutative ops
        if (registerInt(`add(${a.code}, ${b.code})`, a.values.map((v, k) => v + b.values[k]), cCost)) break;
        if (registerInt(`mul(${a.code}, ${b.code})`, a.values.map((v, k) => v * b.values[k]), cCost)) break;
        if (a.code !== b.code) {
          if (registerInt(`gcd(${a.code}, ${b.code})`, a.values.map((v, k) => exactGcd(v, b.values[k])), cCost)) break;
          if (registerInt(`lcm(${a.code}, ${b.code})`, a.values.map((v, k) => exactLcm(v, b.values[k])), cCost)) break;
        }

        // Non-commutative ops (both directions)
        if (a.code !== b.code) {
          if (registerInt(`sub(${a.code}, ${b.code})`, a.values.map((v, k) => v - b.values[k]), cCost)) break;
          if (registerInt(`sub(${b.code}, ${a.code})`, a.values.map((v, k) => b.values[k] - v), cCost)) break;
        }

        // Modulo & integer division (guard non-zero divisors)
        if (b.values.every((v) => v > 1n)) {
          if (registerInt(`mod(${a.code}, ${b.code})`, a.values.map((v, k) => v % b.values[k]), cCost)) break;
          if (registerInt(`idiv(${a.code}, ${b.code})`, a.values.map((v, k) => v / b.values[k]), cCost)) break;
        }
        if (a.code !== b.code && a.values.every((v) => v > 1n)) {
          if (registerInt(`mod(${b.code}, ${a.code})`, a.values.map((v, k) => b.values[k] % v), cCost)) break;
          if (registerInt(`idiv(${b.code}, ${a.code})`, a.values.map((v, k) => b.values[k] / v), cCost)) break;
        }

        // Comparisons when synthesizing a BOOL predicate
        if (targetKind === 'BOOL') {
          if (registerBool(`eq(${a.code}, ${b.code})`, a.values.map((v, k) => v === b.values[k]), cCost)) break;
          if (registerBool(`neq(${a.code}, ${b.code})`, a.values.map((v, k) => v !== b.values[k]), cCost)) break;
          if (registerBool(`gt(${a.code}, ${b.code})`, a.values.map((v, k) => v > b.values[k]), cCost)) break;
          if (registerBool(`lt(${a.code}, ${b.code})`, a.values.map((v, k) => v < b.values[k]), cCost)) break;
          if (registerBool(`gte(${a.code}, ${b.code})`, a.values.map((v, k) => v >= b.values[k]), cCost)) break;
          if (registerBool(`lte(${a.code}, ${b.code})`, a.values.map((v, k) => v <= b.values[k]), cCost)) break;
        }
      }
    }
  }

  // --- LEVEL 3: Deep Compositional Closure (Int: polynomial/modular combos; Bool: eq(mod) + and/or/not) ---
  if (!winnerCode) {
    maxDepthReached = 3;
    if (targetKind === 'INT') {
      const snap3 = intBank.slice(0, 140);
      const smallAtoms = intBank.filter((c) => c.cost <= 2).slice(0, 32);
      for (let i = 0; i < snap3.length && !winnerCode; i++) {
        const a = snap3[i];
        // Also allow unary square/cube on Level-2 sums/differences like square(add(x, y))
        if (a.cost === 3) {
          if (registerInt(`square(${a.code})`, a.values.map((v) => v * v), a.cost + 1)) break;
          if (registerInt(`cube(${a.code})`, a.values.map((v) => v * v * v), a.cost + 1)) break;
        }
        for (let j = 0; j < smallAtoms.length && !winnerCode; j++) {
          const b = smallAtoms[j];
          const cCost = a.cost + b.cost + 1;
          if (registerInt(`add(${a.code}, ${b.code})`, a.values.map((v, k) => v + b.values[k]), cCost)) break;
          if (registerInt(`sub(${a.code}, ${b.code})`, a.values.map((v, k) => v - b.values[k]), cCost)) break;
          if (registerInt(`mul(${a.code}, ${b.code})`, a.values.map((v, k) => v * b.values[k]), cCost)) break;
        }
      }
    } else {
      // First synthesize `eq(mod(x, k), 0)` / `neq(mod(x, k), 0)` atoms from Level-2 mod terms
      const modTerms = intBank.filter((c) => c.code.startsWith('mod('));
      for (const m of modTerms) {
        if (winnerCode) break;
        if (registerBool(`eq(${m.code}, 0)`, m.values.map((v) => v === 0n), m.cost + 1)) break;
        if (registerBool(`neq(${m.code}, 0)`, m.values.map((v) => v !== 0n), m.cost + 1)) break;
      }
      // Boolean algebra combinations: not, and, or
      const bSnap = boolBank.slice(0, 80);
      for (const b of bSnap) {
        if (winnerCode) break;
        if (registerBool(`not(${b.code})`, b.values.map((v) => !v), b.cost + 1)) break;
      }
      const bSnap2 = boolBank.slice(0, 80);
      for (let i = 0; i < bSnap2.length && !winnerCode; i++) {
        const a = bSnap2[i];
        for (let j = i + 1; j < bSnap2.length && !winnerCode; j++) {
          const b = bSnap2[j];
          const cCost = a.cost + b.cost + 1;
          if (registerBool(`and(${a.code}, ${b.code})`, a.values.map((v, k) => v && b.values[k]), cCost)) break;
          if (registerBool(`or(${a.code}, ${b.code})`, a.values.map((v, k) => v || b.values[k]), cCost)) break;
        }
      }
      // Level 3B: Disjunction over conjunctions (DNF of depth 2 — e.g. leap years!)
      if (!winnerCode) {
        const bSnap3 = boolBank.slice(0, 60);
        const conjTerms = boolBank.filter((c) => c.code.startsWith('and(')).slice(0, 40);
        for (const a of bSnap3) {
          if (winnerCode) break;
          for (const b of conjTerms) {
            if (registerBool(`or(${a.code}, ${b.code})`, a.values.map((v, k) => v || b.values[k]), a.cost + b.cost + 1)) {
              break;
            }
          }
        }
      }
    }
  }

  if (!winnerCode) {
    return {
      status: 'UNSOLVED',
      fnName: request.fnName,
      params: paramNames,
      evaluatedCandidates,
      prunedByObsEquiv,
      maxDepthReached,
      proofSteps: [
        `Evaluated ${evaluatedCandidates} algebraic candidates (pruned ${prunedByObsEquiv} via observational equivalence) up to depth ${maxDepthReached}; no closed-form AST matched all ${witnesses.length} witnesses.`,
      ],
      answerEn: `HALT (NO_EXACT_ALGEBRAIC_FIT): Evaluated ${evaluatedCandidates} candidates (pruned ${prunedByObsEquiv} by observational equivalence) up to depth ${maxDepthReached} without finding an exact closed-form expression matching all ${witnesses.length} witnesses.`,
      answerAr: `توقّف (لا يوجد تعبير جبري مطابق): تمّ فحص ${evaluatedCandidates} مرشحًا جبريًّا (مع اختصار ${prunedByObsEquiv} بالتكافؤ الرصدي) حتى العمق ${maxDepthReached} دون العثور على صيغة مغلقة تطابق الشواهد الـ ${witnesses.length}.`,
    };
  }

  // 2. Strict TCB Verification: parse AST, validate bindings, re-evaluate EVERY witness inside lambdaLogicCore!
  const parsedAst = parseLambdaProgram(winnerCode);
  if (!parsedAst) {
    return {
      status: 'UNSOLVED',
      fnName: request.fnName,
      params: paramNames,
      evaluatedCandidates,
      prunedByObsEquiv,
      maxDepthReached,
      proofSteps: [`TCB parser rejected synthesized AST "${winnerCode}".`],
      answerEn: `HALT (TCB_PARSE_REJECTED): Synthesized candidate failed TCB AST verification.`,
      answerAr: `توقّف (رفض المحلل الموثوق): فشل المرشح المركَّب في التحقق النحوي.`,
    };
  }

  const bindCheck = validateLambdaBindings(parsedAst, new Set(paramNames), existingSkills);
  if (!bindCheck.valid) {
    return {
      status: 'UNSOLVED',
      fnName: request.fnName,
      params: paramNames,
      evaluatedCandidates,
      prunedByObsEquiv,
      maxDepthReached,
      proofSteps: [`TCB binding check rejected unbound identifiers: ${bindCheck.unbound.join(', ')}.`],
      answerEn: `HALT (TCB_BINDING_REJECTED): Synthesized candidate contained unbound identifiers.`,
      answerAr: `توقّف (رفض الربط الموثوق): يحتوي المرشح على رموز غير معرّفة.`,
    };
  }

  const canonicalProgram = formatLambdaExpr(parsedAst);
  const newSkill: LearnedLambdaSkill = {
    id: `SKILL-IND-${existingSkills.length + 1}`,
    kind: 'FUNCTION',
    origin: 'STITCH_SLEEP',
    name: request.fnName,
    params: paramNames,
    bodyProgram: canonicalProgram,
    sourceRaw: request.rawInput,
    language: request.language,
    verifiedAtStep: (params.stepCounter ?? 0) + 1,
  };

  const skillsWithNew = [
    ...existingSkills.filter((s) => !(s.kind === 'FUNCTION' && s.name === newSkill.name)),
    newSkill,
  ];

  const witnessSteps: ProofDerivationStep[] = [];
  for (let idx = 0; idx < witnesses.length; idx++) {
    const w = witnesses[idx];
    const callSrc = `${request.fnName}(${w.args.map((a) => a.toString()).join(', ')})`;
    const callAst = parseLambdaProgram(callSrc);
    if (!callAst) {
      return {
        status: 'UNSOLVED',
        fnName: request.fnName,
        params: paramNames,
        evaluatedCandidates,
        prunedByObsEquiv,
        maxDepthReached,
        proofSteps: [`Failed to parse witness call ${callSrc}.`],
        answerEn: `HALT: Failed TCB witness call verification.`,
        answerAr: `توقّف: فشل التحقق من شاهد الدالة.`,
      };
    }
    const ev = evaluateLambdaExpr(callAst, skillsWithNew);
    const matched =
      ev.ok &&
      ((w.output.kind === 'INT' && ev.value.kind === 'INT' && ev.value.value === w.output.value) ||
        (w.output.kind === 'BOOL' && ev.value.kind === 'BOOL' && ev.value.value === w.output.value));
    if (!matched) {
      return {
        status: 'UNSOLVED',
        fnName: request.fnName,
        params: paramNames,
        evaluatedCandidates,
        prunedByObsEquiv,
        maxDepthReached,
        proofSteps: [`TCB witness mismatch on ${callSrc}.`],
        answerEn: `HALT: Synthesized candidate failed independent TCB witness evaluation.`,
        answerAr: `توقّف: فشل المرشح في التحقق المستقل للشواهد.`,
      };
    }
    witnessSteps.push({
      stepId: `witness-verify-${idx + 1}`,
      rule: 'TCB_WITNESS_VERIFIED',
      inputs: [callSrc],
      output: ev.formattedEn,
    });
  }

  const arabicRootExpr = projectLambdaToArabicRootAlgebra(canonicalProgram);
  const cert = await mintProofCertificate({
    kind: 'EXACT_MATH_EVAL',
    derivationSteps: [
      {
        stepId: 'inductive-obs-equiv-search',
        rule: 'ALGEBRAIC_OBS_EQUIV_SYNTHESIS',
        inputs: [
          `${witnesses.length} witness(es)`,
          `candidates=${evaluatedCandidates}`,
          `pruned=${prunedByObsEquiv}`,
        ],
        output: `${request.fnName}(${paramNames.join(', ')}) = ${canonicalProgram}`,
      },
      ...witnessSteps,
    ],
    groundedReferences: [
      'PURE_ALGEBRAIC_SYNTHESIZER',
      'LAMBDA_LOGIC_CORE',
      `SKILL:${newSkill.id}`,
      `PROG:${canonicalProgram}`,
    ],
  });

  const sigEn = `${request.fnName}(${paramNames.join(', ')}) = ${canonicalProgram}`;
  const answerEn =
    `Synthesized & verified [${newSkill.id}]: ${sigEn}\n` +
    `Arabic Root-Algebra: ${wrapLtrIsolate(arabicRootExpr)} · ` +
    `Proved on ${witnesses.length}/${witnesses.length} witnesses ` +
    `(${evaluatedCandidates} candidates, ${prunedByObsEquiv} pruned by observational equivalence, zero LLM).`;

  const answerAr =
    `تمّ استنباط وتوثيق الدالة الجبرية [${newSkill.id}]: ${wrapLtrIsolate(sigEn)}\n` +
    `الجبر الجذري العربي: ${wrapLtrIsolate(arabicRootExpr)} · ` +
    `ثبتت على ${witnesses.length}/${witnesses.length} شواهد ` +
    `(فحص ${evaluatedCandidates} مرشحًا واختصار ${prunedByObsEquiv} بالتكافؤ الرصدي، بلا نماذج لغوية).`;

  return {
    status: 'SYNTHESIZED',
    fnName: request.fnName,
    params: paramNames,
    programText: canonicalProgram,
    arabicRootExpr,
    ast: parsedAst,
    skill: newSkill,
    certificate: cert,
    evaluatedCandidates,
    prunedByObsEquiv,
    maxDepthReached,
    proofSteps: [
      `Observational-Equivalence Bottom-Up Synthesis (depth ${maxDepthReached}): ${sigEn}`,
      `Arabic Root-Algebra: ${arabicRootExpr}`,
      `Verified ${witnesses.length}/${witnesses.length} witnesses inside Lambda-Logic TCB (${evaluatedCandidates} checked, ${prunedByObsEquiv} pruned).`,
      `Promoted reusable skill [${newSkill.id}] for immediate offline composition.`,
    ],
    answerEn: isAr ? answerAr : answerEn,
    answerAr,
  };
}

// ============================================================================
// 3. ZERO-LLM TYPED COMPOSITIONAL AUTOFORMALIZER (EN & AR, ZERO REGEX)
// ============================================================================

function tokenizeNaturalAlgebra(raw: string): string[] {
  const norm = normalizeArabicDigitsAndBidi(raw).toLowerCase();
  const tokens: string[] = [];
  let cur = '';
  for (let i = 0; i < norm.length; i++) {
    const code = norm.charCodeAt(i);
    if (isAsciiLetter(code) || isAsciiDigit(code) || isArabicLetter(code) || code === 95) {
      cur += norm[i];
    } else if (cur.length > 0) {
      tokens.push(cur);
      cur = '';
    }
  }
  if (cur.length > 0) tokens.push(cur);
  return tokens;
}

function stripArabicAl(token: string): string {
  if (token.startsWith('ال') && token.length > 3) return token.slice(2);
  if (token.startsWith('وال') && token.length > 4) return token.slice(3);
  if (token.startsWith('بال') && token.length > 4) return token.slice(3);
  return token;
}

/**
 * Pure algorithmic compositional translator (ZERO LLM, ZERO regex):
 * Maps novel EN/AR computational phrasing onto typed `(Aggregator ∘ Transform ∘ Filter ∘ Generator)`
 * Lambda-Logic programs verified by Mīzān's TCB.
 */
export function synthesizePureAlgebraicProposal(params: {
  prompt: string;
  language: IRLanguage;
}): { readonly kind: 'LAMBDA_PROGRAM' | 'UNSUPPORTED'; readonly program?: string; readonly rationale?: string } {
  const raw = params.prompt.trim();
  if (!raw) return { kind: 'UNSUPPORTED' };

  // 1. Direct Arabic Root-Algebra expression (`ج-م-ع(ص-ف-ي(أ-و-ل, م-د-ى(1, 20)))`)
  const directRoot = compileArabicRootAlgebraToLambda(raw);
  if (directRoot) {
    return {
      kind: 'LAMBDA_PROGRAM',
      program: directRoot.lambdaProgram,
      rationale: `Direct Classical Arabic root-algebra compilation (${directRoot.arabicRootExpr}).`,
    };
  }

  // 2. Typed Compositional Pipeline Algebra: Aggregator ∘ Transform ∘ Filter ∘ Generator
  const rawTokens = tokenizeNaturalAlgebra(raw);
  const tokens = rawTokens.map(stripArabicAl);
  if (tokens.length < 2) return { kind: 'UNSUPPORTED' };

  // Full-Span Faithfulness Guard: EVERY non-numeric token must belong to the closed
  // compositional math & bilingual connector vocabulary so unknown words (`flurbnatz`,
  // unknown constraints, or open prose) are NEVER silently dropped!
  const CLOSED_ALGEBRA_VOCAB = new Set([
    // EN aggregators & commands
    'sum', 'total', 'add', 'count', 'tally', 'product', 'prod', 'average', 'avg', 'mean',
    'median', 'maximum', 'max', 'largest', 'minimum', 'min', 'smallest', 'list', 'give',
    'find', 'compute', 'calculate', 'show', 'print', 'get', 'what', 'is', 'are', 'how', 'many',
    // EN transforms & predicates
    'square', 'squares', 'squared', 'cube', 'cubes', 'cubed', 'double', 'doubles', 'doubled',
    'triple', 'triples', 'tripled', 'multiple', 'multiples', 'divisible', 'prime', 'primes',
    'even', 'evens', 'odd', 'odds', 'number', 'numbers', 'integer', 'integers', 'positive',
    // EN range / structural connectors
    'of', 'the', 'all', 'me', 'a', 'an', 'first', 'from', 'to', 'through', 'until', 'up',
    'under', 'below', 'less', 'than', 'between', 'and', 'by', 'in', 'that', 'which',
    // AR aggregators, transforms, predicates & connectors
    'مجموع', 'اجمع', 'جمع', 'كم', 'عدد', 'عددا', 'أعداد', 'اعداد', 'أعدادا', 'اعدادا',
    'جداء', 'حاصل', 'متوسط', 'معدل', 'وسيط', 'اكبر', 'أكبر', 'اصغر', 'أصغر', 'احسب', 'أوجد', 'اوجد',
    'مربع', 'مربعات', 'مكعب', 'مكعبات', 'ضعف', 'أضعاف', 'اضعاف',
    'مضاعفات', 'مضاعف', 'قسمة', 'قسمه', 'تقبل', 'يقبل', 'تقبلها', 'التي', 'الذي',
    'أولي', 'اولي', 'أولية', 'اولية', 'اوليه', 'أوليا', 'اوليا',
    'زوجي', 'زوجية', 'زوجيه', 'فردي', 'فردية', 'فرديه',
    'أول', 'اول', 'من', 'إلى', 'الى', 'الي', 'حتى', 'حتي', 'تحت', 'أقل', 'اقل', 'بين', 'و', 'على', 'علي', 'في', 'ما', 'هو', 'هي',
  ]);
  for (const t of tokens) {
    if (parseStrictBigIntToken(t) !== null) continue;
    if (!CLOSED_ALGEBRA_VOCAB.has(t)) {
      return { kind: 'UNSUPPORTED' };
    }
  }

  const hasAny = (vocab: readonly string[]) => tokens.some((t) => vocab.includes(t));
  const numbers: number[] = [];
  for (const t of tokens) {
    const bn = parseStrictBigIntToken(t);
    if (bn !== null) numbers.push(Number(bn));
  }

  // Detect Aggregator
  let aggregator: string | null = null;
  if (hasAny(['sum', 'total', 'add', 'مجموع', 'اجمع', 'جمع'])) aggregator = 'sum';
  else if (
    hasAny(['count', 'tally', 'كم', 'عدد']) &&
    (hasAny(['how', 'many', 'count', 'tally', 'كم']) || tokens[0] === 'عدد')
  ) {
    aggregator = 'count';
  } else if (hasAny(['product', 'prod', 'جداء', 'حاصل'])) aggregator = 'prod';
  else if (hasAny(['average', 'avg', 'mean', 'متوسط', 'معدل'])) aggregator = 'avg';
  else if (hasAny(['median', 'وسيط'])) aggregator = 'median';
  else if (hasAny(['maximum', 'max', 'largest', 'اكبر', 'أكبر'])) aggregator = 'max';
  else if (hasAny(['minimum', 'min', 'smallest', 'اصغر', 'أصغر'])) aggregator = 'min';

  // Detect Transform (map)
  let transform: string | null = null;
  if (hasAny(['square', 'squares', 'squared', 'مربع', 'مربعات'])) transform = 'square';
  else if (hasAny(['cube', 'cubes', 'cubed', 'مكعب', 'مكعبات'])) transform = 'cube';
  else if (hasAny(['double', 'doubles', 'doubled', 'ضعف', 'أضعاف', 'اضعاف'])) transform = 'double';
  else if (hasAny(['triple', 'triples', 'tripled'])) transform = 'triple';

  // Detect Filter predicate (including divisibility / multiples of k)
  let filterExpr: string | null = null;
  let divisorK: number | null = null;
  for (let i = 0; i < tokens.length - 1; i++) {
    const t = tokens[i];
    if (
      t === 'multiple' ||
      t === 'multiples' ||
      t === 'divisible' ||
      t === 'مضاعفات' ||
      t === 'مضاعف' ||
      t === 'القسمه' ||
      t === 'القسمة' ||
      t === 'قسمة' ||
      t === 'قسمه'
    ) {
      // Look ahead up to 3 tokens for the divisor integer
      for (let j = i + 1; j <= Math.min(tokens.length - 1, i + 3); j++) {
        const bn = parseStrictBigIntToken(tokens[j]);
        if (bn !== null && bn > 0n) {
          divisorK = Number(bn);
          break;
        }
      }
      if (divisorK !== null) break;
    }
  }

  if (divisorK !== null) {
    filterExpr = `lambda(x, eq(mod(x, ${divisorK}), 0))`;
  } else if (hasAny(['prime', 'primes', 'أولي', 'اولي', 'أولية', 'اولية', 'اوليه'])) {
    filterExpr = 'isPrime';
  } else if (hasAny(['even', 'evens', 'زوجي', 'زوجية', 'زوجيه'])) {
    filterExpr = 'isEven';
  } else if (hasAny(['odd', 'odds', 'فردي', 'فردية', 'فرديه'])) {
    filterExpr = 'isOdd';
  }

  // Detect Generator: either `first N ...` OR `from A to B` OR `up to B` / `under B`
  let generatorExpr: string | null = null;
  let takeN: number | null = null;

  for (let i = 0; i < tokens.length - 1; i++) {
    if (tokens[i] === 'first' || tokens[i] === 'اول' || tokens[i] === 'أول') {
      const bn = parseStrictBigIntToken(tokens[i + 1]);
      if (bn !== null && bn >= 1n && bn <= 500n) {
        takeN = Number(bn);
        break;
      }
    }
  }

  if (takeN !== null && (filterExpr || transform)) {
    if (filterExpr === 'isPrime') {
      generatorExpr = `firstPrimes(${takeN})`;
      filterExpr = null; // already yields primes
    } else if (filterExpr) {
      // Bound upper range algorithmically: for odd/even need 2*N, for multiples of k need k*N
      const bound = divisorK !== null ? divisorK * takeN + divisorK : takeN * 3 + 5;
      generatorExpr = `take(${takeN}, filter(${filterExpr}, range(1, ${bound})))`;
      filterExpr = null;
    } else {
      generatorExpr = `range(1, ${takeN})`;
    }
  } else {
    // Look for explicit range bounds (`from A to B` / `between A and B` / `up to B` / `under B` / `من A إلى B` / `حتى B`)
    let startVal: number | null = null;
    let endVal: number | null = null;
    let strictUnder = false;

    for (let i = 0; i < tokens.length - 1; i++) {
      const t = tokens[i];
      const nextN = parseStrictBigIntToken(tokens[i + 1]);
      if (nextN === null) continue;
      if (t === 'from' || t === 'between' || t === 'من' || t === 'بين') {
        startVal = Number(nextN);
      } else if (t === 'to' || t === 'through' || t === 'until' || t === 'إلى' || t === 'الى' || t === 'حتى' || t === 'حتي') {
        endVal = Number(nextN);
      } else if (t === 'under' || t === 'below' || t === 'less' || t === 'تحت' || t === 'أقل' || t === 'اقل') {
        endVal = Number(nextN);
        strictUnder = true;
      } else if (t === 'and' && startVal !== null && endVal === null) {
        endVal = Number(nextN);
      }
    }

    if (endVal !== null) {
      const lo = startVal ?? 1;
      const hi = strictUnder ? endVal - 1 : endVal;
      if (hi >= lo && hi - lo <= 10_000) {
        generatorExpr = `range(${lo}, ${hi})`;
      }
    } else if (numbers.length === 1 && (filterExpr || transform) && hasAny(['up', 'to', 'حتى', 'حتي'])) {
      const hi = numbers[0];
      if (hi >= 1 && hi <= 10_000) {
        generatorExpr = `range(1, ${hi})`;
      }
    }
  }

  if (!generatorExpr) {
    return { kind: 'UNSUPPORTED' };
  }

  // Require at least one algebraic operator beyond a bare range so unrelated prose never triggers
  if (!aggregator && !transform && !filterExpr) {
    return { kind: 'UNSUPPORTED' };
  }

  let expr = generatorExpr;
  if (filterExpr) {
    expr = `filter(${filterExpr}, ${expr})`;
  }
  if (transform) {
    expr = `map(${transform}, ${expr})`;
  }
  if (aggregator) {
    expr = `${aggregator}(${expr})`;
  }

  const parsed = parseLambdaProgram(expr);
  if (!parsed) return { kind: 'UNSUPPORTED' };

  return {
    kind: 'LAMBDA_PROGRAM',
    program: formatLambdaExpr(parsed),
    rationale: 'Pure zero-LLM typed combinator synthesis over Arabic-root Lambda algebra.',
  };
}
