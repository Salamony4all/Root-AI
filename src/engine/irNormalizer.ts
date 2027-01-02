import {
  AnaphoraRef,
  ComparatorOp,
  DiscourseEntityCandidate,
  IRAtom,
  IREquationNode,
  IRFactNode,
  IRLanguage,
  IRMathNode,
  IRCpmScheduleNode,
  IRLpOptimizeNode,
  IRMultiSourceTabayyunNode,
  IRNest2dNode,
  IRFinanceLedgerNode,
  IRBeamSimNode,
  IRAssignNode,
  IRQuantityClaimsNode,
  IRQueryNode,
  IRRuleNode,
  IRTerm,
  IRWordProblemNode,
  MizanIR,
  isNumericToken,
  mathExprHasOperator,
  parseMathExprAST,
  resolveAnaphoraInWindow,
} from './canonicalIR';
import { parseCompositionalCCGToIR } from './ccgSemanticParser';
import { parseCombinatorialRuleOrRelationIR } from './combinatorialRuleParser';
import {
  parseEntityCompareQueryIR,
  parseScientificComputeQueryIR,
} from './scientificReasoning';
import {
  LearnedLambdaSkill,
  parseNaturalToLambdaIR,
} from './lambdaLogicCore';
import { inspectLinearEquation, solveLinearSystem, solveSymbolicEquation } from './symbolicAlgebra';
import type { LearnedLexicalEntry } from './selfResearch';
import { detectInputLanguage } from './crossLingual';
import { LexiconCorpus, stripDiacritics } from './lexicon';
import { getOrBuildLexiconIndex } from './lexiconIndex';
import { normalizeSkeleton } from './morphology';
import { deriveTriliteralRootFromArabicSurface } from './seedGenerator';
import { ARABIC_FRACTIONS, normalizeNumerals } from './exactAlgebraSolver';
import { parseMessyQuantityClaims } from './clauseParser';

/**
 * ============================================================================
 * COMPOSITIONAL TOKEN-CHART IR NORMALIZER (ZERO REGEX ROUTING)
 * ============================================================================
 *
 * Maps structural English/Arabic token patterns—not memorized phrases or
 * ad-hoc regexes—into canonical `MizanIR` nodes:
 *   1. Exact arithmetic expressions (`MathExprNode`) independent of wrapper text
 *   2. Multi-clause rate/time word problems with intra-sentential anaphora
 *   3. Universal quantifier rules (`all/every/any/each/كل` + optional comparative
 *      restrictor `greater than N`, `less than N`, etc.)
 *   4. Grounded assertions with comparative restrictors (`17 is a prime greater than 2`)
 *   5. Copula & Arabic verbal queries (`Is 17 odd?`, `هل يعلم الطالب الدرس؟`)
 */

export type IRLexKind =
  | 'WORD'
  | 'NUMBER'
  | 'MATH_OP'
  | 'LPAREN'
  | 'RPAREN'
  | 'PUNCT';

export interface IRLexToken {
  readonly kind: IRLexKind;
  readonly raw: string;
  readonly lower: string;
  readonly start: number;
  readonly end: number;
}

const UNIVERSAL_QUANTIFIERS = new Set(['all', 'every', 'any', 'each', 'كل', 'جميع']);
const COPULAS = new Set(['is', 'are', 'was', 'were']);
const ARTICLES = new Set(['a', 'an', 'the']);
const RELATIVE_MARKERS = new Set(['that', 'which', 'who', 'الذي', 'التي']);
const NEGATIONS = new Set(['not', 'no', 'never', 'لا', 'ليس', 'ليست']);
const MATH_OP_CHARS = new Set(['+', '-', '*', '/', '%', '^', '!', '×', '÷', '−']);
const PUNCT_CHARS = new Set(['.', ',', ';', ':', '?', '؟', '،', '؛', '"', "'", '«', '»']);
const COMP_SYMBOL_OPS: Record<string, ComparatorOp> = {
  '>': 'gt',
  '<': 'lt',
  '>=': 'gte',
  '<=': 'lte',
  '≥': 'gte',
  '≤': 'lte',
  '=': 'eq',
};

function isDigitChar(ch: string): boolean {
  const c = ch.charCodeAt(0);
  return c >= 48 && c <= 57;
}

function isLetterChar(ch: string): boolean {
  if (PUNCT_CHARS.has(ch)) return false;
  const c = ch.charCodeAt(0);
  return (
    (c >= 65 && c <= 90) ||
    (c >= 97 && c <= 122) ||
    (c >= 0x0600 && c <= 0x06ff) ||
    ch === '_'
  );
}

/**
 * Pure character-class lexer (zero regexes) producing typed tokens for compositional IR parsing.
 */
export function tokenizeForIR(input: string): IRLexToken[] {
  const tokens: IRLexToken[] = [];
  let i = 0;
  const n = input.length;

  while (i < n) {
    const ch = input[i];
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      i++;
      continue;
    }

    // Two-char comparison operators >=, <=
    if ((ch === '>' || ch === '<') && input[i + 1] === '=') {
      tokens.push({ kind: 'WORD', raw: input.slice(i, i + 2), lower: input.slice(i, i + 2), start: i, end: i + 2 });
      i += 2;
      continue;
    }
    if (ch === '>' || ch === '<' || ch === '=' || ch === '≥' || ch === '≤') {
      tokens.push({ kind: 'WORD', raw: ch, lower: ch, start: i, end: i + 1 });
      i++;
      continue;
    }

    // Numbers (integers & decimals)
    if (isDigitChar(ch) || (ch === '.' && i + 1 < n && isDigitChar(input[i + 1]))) {
      const start = i;
      let seenDot = false;
      while (i < n) {
        const c = input[i];
        if (isDigitChar(c)) {
          i++;
        } else if (c === '.' && !seenDot && i + 1 < n && isDigitChar(input[i + 1])) {
          seenDot = true;
          i++;
        } else {
          break;
        }
      }
      const raw = input.slice(start, i);
      tokens.push({ kind: 'NUMBER', raw, lower: raw, start, end: i });
      continue;
    }

    // Words (English or Arabic letters + Arabic diacritics)
    if (isLetterChar(ch)) {
      const start = i;
      while (i < n && (isLetterChar(input[i]) || (input[i] === '-' && i + 1 < n && isLetterChar(input[i + 1])))) {
        i++;
      }
      const raw = input.slice(start, i);
      tokens.push({ kind: 'WORD', raw, lower: raw.toLowerCase(), start, end: i });
      continue;
    }

    if (ch === '(') {
      tokens.push({ kind: 'LPAREN', raw: ch, lower: ch, start: i, end: i + 1 });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ kind: 'RPAREN', raw: ch, lower: ch, start: i, end: i + 1 });
      i++;
      continue;
    }
    if (MATH_OP_CHARS.has(ch)) {
      // Distinguish trailing sentence exclamation mark from factorial operator (`15!`)
      const prev = tokens[tokens.length - 1];
      if (ch === '!' && (!prev || (prev.kind !== 'NUMBER' && prev.kind !== 'RPAREN' && prev.raw !== '!'))) {
        tokens.push({ kind: 'PUNCT', raw: ch, lower: ch, start: i, end: i + 1 });
      } else {
        tokens.push({ kind: 'MATH_OP', raw: ch, lower: ch, start: i, end: i + 1 });
      }
      i++;
      continue;
    }
    if (PUNCT_CHARS.has(ch)) {
      tokens.push({ kind: 'PUNCT', raw: ch, lower: ch, start: i, end: i + 1 });
      i++;
      continue;
    }
    i++;
  }

  return tokens;
}

function singularizeUnit(unit: string): string {
  const low = unit.toLowerCase();
  if (low === 'hrs' || low === 'hr' || low === 'hours' || low === 'hour' || low === 'h') return 'hour';
  if (low === 'mins' || low === 'min' || low === 'minutes' || low === 'minute') return 'minute';
  if (low === 'secs' || low === 'sec' || low === 'seconds' || low === 'second' || low === 's') return 'second';
  if (low === 'kms' || low === 'km' || low === 'kilometers' || low === 'kilometres' || low === 'kilometer') return 'km';
  if (low === 'miles' || low === 'mile' || low === 'mi') return 'mile';
  if (low === 'meters' || low === 'metres' || low === 'meter' || low === 'm') return 'meter';
  if (low.length > 3 && low.endsWith('s') && !low.endsWith('ss')) return low.slice(0, -1);
  return low;
}

function normalizeTypeKey(raw: string): string {
  const low = raw.toLowerCase().trim();
  if (low.length > 4 && low.endsWith('ies')) return `${low.slice(0, -3)}y`;
  if (low.length > 3 && low.endsWith('s') && !low.endsWith('ss') && !low.endsWith('us') && !low.endsWith('is')) {
    return low.slice(0, -1);
  }
  return low;
}

function makeConstTerm(raw: string): IRTerm {
  const clean = raw.trim();
  const num = isNumericToken(clean) ? Number(clean) : undefined;
  return {
    kind: 'CONST',
    key: num !== undefined ? String(num) : normalizeTypeKey(clean),
    display: clean,
    ...(num !== undefined && Number.isFinite(num) ? { numericValue: num } : {}),
  };
}

function toIRLanguage(raw: string): IRLanguage {
  const detected = detectInputLanguage(raw);
  if (detected === 'ar') return 'ar';
  if (detected === 'mixed') return 'mixed';
  return 'en';
}

function normalizeArabicIndicDigitsForIR(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    if (code >= 0x0660 && code <= 0x0669) {
      out += String(code - 0x0660);
    } else if (code >= 0x06f0 && code <= 0x06f9) {
      out += String(code - 0x06f0);
    } else {
      out += raw[i];
    }
  }
  return out;
}

/**
 * Pure zero-regex multi-sentence detector.
 * Returns true if `raw` contains 2+ sentences separated by sentence-ending
 * punctuation (`.`, `?`, `!`, `؟`, `۔`, `;`, `؛`, or newline), while ignoring
 * decimal dots (`0.917`), URL/domain dots (`example.org`), and factorials (`15!`).
 */
export function hasMultipleSentences(raw: string): boolean {
  const trimmed = raw.trim();
  const n = trimmed.length;
  let seenContentBeforeTerm = false;
  let seenTerminator = false;

  for (let i = 0; i < n; i++) {
    const ch = trimmed[i];
    if (ch === ' ' || ch === '\t' || ch === '\r') continue;

    if (ch === '\n' || ch === '؟' || ch === '?' || ch === '۔' || ch === '؛' || ch === ';') {
      if (seenContentBeforeTerm) seenTerminator = true;
      continue;
    }

    if (ch === '!') {
      const prev = i > 0 ? trimmed[i - 1] : '';
      const isFactorial = isDigitChar(prev) || prev === ')' || prev === '!';
      if (!isFactorial && seenContentBeforeTerm) {
        seenTerminator = true;
      }
      continue;
    }

    if (ch === '.') {
      const prev = i > 0 ? trimmed[i - 1] : '';
      const next = i + 1 < n ? trimmed[i + 1] : '';
      const isDecimal = isDigitChar(prev) && isDigitChar(next);
      const isUrlDot = (isLetterChar(prev) || isDigitChar(prev)) && (isLetterChar(next) || isDigitChar(next));
      if (!isDecimal && !isUrlDot && seenContentBeforeTerm) {
        seenTerminator = true;
      }
      continue;
    }

    if (isLetterChar(ch) || isDigitChar(ch)) {
      if (seenTerminator) return true;
      seenContentBeforeTerm = true;
    }
  }

  return false;
}

// ============================================================================
// 0B. COMPOSITIONAL SYMBOLIC EQUATION EXTRACTION (ZERO REGEX)
// ============================================================================

function isEquationSpanChar(ch: string): boolean {
  const c = ch.charCodeAt(0);
  return (
    (c >= 48 && c <= 57) ||
    (c >= 65 && c <= 90) ||
    (c >= 97 && c <= 122) ||
    ch === '.' ||
    ch === '+' ||
    ch === '-' ||
    ch === '−' ||
    ch === '*' ||
    ch === '×' ||
    ch === '/' ||
    ch === '÷' ||
    ch === '^' ||
    ch === '(' ||
    ch === ')' ||
    ch === '=' ||
    ch === ' '
  );
}

function isAlgebraTokenAllowed(tok: string): boolean {
  if (!tok) return false;
  // Pure single Latin variable letter (e.g. x, y, n, t), single digit, or single operator/paren
  if (tok.length === 1) {
    const c = tok.charCodeAt(0);
    const ch = tok[0];
    return (
      (c >= 65 && c <= 90) ||
      (c >= 97 && c <= 122) ||
      (c >= 48 && c <= 57) ||
      ch === '+' ||
      ch === '-' ||
      ch === '−' ||
      ch === '*' ||
      ch === '×' ||
      ch === '/' ||
      ch === '÷' ||
      ch === '^' ||
      ch === '(' ||
      ch === ')'
    );
  }
  // Implicit coefficient+variable or variable^power like "2x", "3x^2", "x^2", "(x-2)"
  let hasDigitOrOp = false;
  let letterRun = 0;
  let maxLetterRun = 0;
  for (let i = 0; i < tok.length; i++) {
    const ch = tok[i];
    const c = ch.charCodeAt(0);
    const isLet = (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
    if (isLet) {
      letterRun++;
      if (letterRun > maxLetterRun) maxLetterRun = letterRun;
    } else {
      letterRun = 0;
      if (
        (c >= 48 && c <= 57) ||
        ch === '+' ||
        ch === '-' ||
        ch === '−' ||
        ch === '*' ||
        ch === '×' ||
        ch === '/' ||
        ch === '÷' ||
        ch === '^' ||
        ch === '(' ||
        ch === ')' ||
        ch === '=' ||
        ch === '.'
      ) {
        hasDigitOrOp = true;
      } else {
        return false;
      }
    }
  }
  return maxLetterRun <= 1 && hasDigitOrOp;
}

function extractTargetVariableFromQuery(rawText: string, tokens: readonly IRLexToken[]): string | undefined {
  const words = tokens.filter((t) => t.kind === 'WORD');
  for (let i = 0; i + 1 < words.length; i++) {
    const w = words[i].lower;
    const next = words[i + 1];
    // "what is x?", "find x", "solve for x", "قيمة x"
    if (
      (w === 'is' || w === 'find' || w === 'for' || stripDiacritics(words[i].raw) === 'قيمة') &&
      next.raw.length === 1
    ) {
      const c = next.lower.charCodeAt(0);
      if (c >= 97 && c <= 122) {
        // Ensure it's not immediately part of an '=' equation like "is x = 5"
        const afterEnd = next.end;
        const rest = rawText.slice(afterEnd).trimStart();
        if (!rest.startsWith('=') && !rest.startsWith('+') && !rest.startsWith('-')) {
          return next.lower;
        }
      }
    }
  }
  return undefined;
}

function cleanSingleEquationSpan(rawSpan: string): string | null {
  const eqIdxInSpan = rawSpan.indexOf('=');
  if (eqIdxInSpan <= 0) return null;

  const leftParts = rawSpan.slice(0, eqIdxInSpan).trim().split(' ').filter((p) => p.length > 0);
  const rightParts = rawSpan.slice(eqIdxInSpan + 1).trim().split(' ').filter((p) => p.length > 0);

  let lStart = leftParts.length;
  while (lStart > 0 && isAlgebraTokenAllowed(leftParts[lStart - 1])) {
    lStart--;
  }
  let rEnd = 0;
  while (rEnd < rightParts.length && isAlgebraTokenAllowed(rightParts[rEnd])) {
    rEnd++;
  }

  const cleanLhs = leftParts.slice(lStart).join(' ').trim();
  const cleanRhs = rightParts.slice(0, rEnd).join(' ').trim();
  if (!cleanLhs || !cleanRhs) return null;
  return `${cleanLhs} = ${cleanRhs}`;
}

/**
 * Extracts either a single-variable polynomial equation (degree ≤ 2) OR a multi-variable
 * system of linear equations (e.g. "If x + y = 10 and x - y = 2, what is x?",
 * "Solve 2x + y = 7; x - y = 2", "إذا كان x + y = 10 و x - y = 2 فما قيمة x؟")
 * using pure character-class scanning (zero regexes).
 */
function extractEquationIR(
  tokens: readonly IRLexToken[],
  rawText: string,
  language: IRLanguage
): IREquationNode | null {
  // Locate ALL standalone '=' positions (excluding '<=', '>=', '!=', '==')
  const eqPositions: number[] = [];
  for (let i = 0; i < rawText.length; i++) {
    if (rawText[i] === '=') {
      const prev = i > 0 ? rawText[i - 1] : '';
      const next = i + 1 < rawText.length ? rawText[i + 1] : '';
      if (prev === '<' || prev === '>' || prev === '!' || prev === '=' || next === '=') {
        continue;
      }
      eqPositions.push(i);
    }
  }
  if (eqPositions.length === 0) return null;

  const extractedEqs: string[] = [];
  let minLeft = 0;
  for (let idx = 0; idx < eqPositions.length; idx++) {
    const eqPos = eqPositions[idx];
    const nextEqPos = idx + 1 < eqPositions.length ? eqPositions[idx + 1] : rawText.length;

    let leftBound = eqPos;
    while (leftBound > minLeft && isEquationSpanChar(rawText[leftBound - 1])) {
      leftBound--;
    }
    let rightBound = eqPos + 1;
    while (rightBound < nextEqPos && isEquationSpanChar(rawText[rightBound])) {
      rightBound++;
    }

    const rawSpan = rawText.slice(leftBound, rightBound).trim();
    const cleaned = cleanSingleEquationSpan(rawSpan);
    if (cleaned) {
      extractedEqs.push(cleaned);
    }
    minLeft = eqPos + 1;
  }

  if (extractedEqs.length === 0) return null;

  // Multi-variable linear system (2+ equations)
  if (extractedEqs.length >= 2) {
    const targetVar = extractTargetVariableFromQuery(rawText, tokens);
    const sysProbe = solveLinearSystem(extractedEqs, targetVar);
    if (sysProbe.status !== 'UNSUPPORTED') {
      return {
        kind: 'EQUATION',
        mode: 'SOLVE',
        equationText: extractedEqs.join(' ; '),
        equations: extractedEqs,
        targetVariable: targetVar,
        rawText,
        language,
      };
    }
  }

  // Single-variable linear or quadratic equation
  const candidateEq = extractedEqs[0];
  const probe = solveSymbolicEquation(candidateEq);
  if (probe.status !== 'UNSUPPORTED') {
    return {
      kind: 'EQUATION',
      mode: 'SOLVE',
      equationText: candidateEq,
      rawText,
      language,
    };
  }

  // Single multi-variable linear constraint (e.g. "x + y = 10") for cross-turn stateful solving
  const linCheck = inspectLinearEquation(candidateEq);
  if (linCheck.valid && linCheck.variables.length >= 2) {
    return {
      kind: 'EQUATION',
      mode: 'ASSERT_CONSTRAINT',
      equationText: linCheck.normalized,
      rawText,
      language,
    };
  }

  return null;
}

function isAlgebraQueryVarLetter(tok: string, allowArticleLetters: boolean): boolean {
  if (tok.length !== 1) return false;
  const c = tok.charCodeAt(0);
  if (c < 97 || c > 122) return false;
  if (!allowArticleLetters && (tok === 'a' || tok === 'i')) return false;
  return true;
}

/**
 * Extracts standalone single-variable algebraic value queries (zero regexes):
 *   - "What is x?", "What is the value of x?", "Find x", "Solve for x"
 *   - "ما قيمة x؟", "ما هي قيمة x؟", "أوجد قيمة x", "احسب x", "كم قيمة x؟"
 */
function extractAlgebraVarQueryIR(
  tokens: readonly IRLexToken[],
  rawText: string,
  language: IRLanguage
): IREquationNode | null {
  const words = tokens.filter((t) => t.kind === 'WORD');
  if (words.length < 2 || words.length > 6) return null;
  // Never steal equations containing '='
  if (words.some((w) => w.raw === '=')) return null;

  const last = words[words.length - 1];
  const lowers = words.map((w) => w.lower);
  const arBares = words.map((w) => stripDiacritics(w.raw).replace(/[أإآٱ]/g, 'ا'));

  let matched = false;
  let allowArticle = false;

  // English forms
  if (lowers.length === 3 && lowers[0] === 'what' && lowers[1] === 'is') {
    matched = true;
  } else if (
    lowers.length === 6 &&
    lowers[0] === 'what' &&
    lowers[1] === 'is' &&
    lowers[2] === 'the' &&
    lowers[3] === 'value' &&
    lowers[4] === 'of'
  ) {
    matched = true;
    allowArticle = true;
  } else if (lowers.length === 2 && lowers[0] === 'find') {
    matched = true;
  } else if (
    lowers.length === 5 &&
    lowers[0] === 'find' &&
    lowers[1] === 'the' &&
    lowers[2] === 'value' &&
    lowers[3] === 'of'
  ) {
    matched = true;
    allowArticle = true;
  } else if (lowers.length === 3 && lowers[0] === 'solve' && lowers[1] === 'for') {
    matched = true;
    allowArticle = true;
  } else if (lowers.length === 3 && lowers[0] === 'value' && lowers[1] === 'of') {
    matched = true;
    allowArticle = true;
  }

  // Arabic forms
  if (!matched) {
    if (arBares.length === 3 && arBares[0] === 'ما' && arBares[1] === 'قيمة') {
      matched = true;
      allowArticle = true;
    } else if (
      arBares.length === 4 &&
      arBares[0] === 'ما' &&
      (arBares[1] === 'هي' || arBares[1] === 'هو') &&
      arBares[2] === 'قيمة'
    ) {
      matched = true;
      allowArticle = true;
    } else if (
      arBares.length === 2 &&
      (arBares[0] === 'اوجد' || arBares[0] === 'احسب' || arBares[0] === 'كم')
    ) {
      matched = true;
      allowArticle = true;
    } else if (
      arBares.length === 3 &&
      (arBares[0] === 'اوجد' || arBares[0] === 'احسب' || arBares[0] === 'كم') &&
      arBares[1] === 'قيمة'
    ) {
      matched = true;
      allowArticle = true;
    }
  }

  if (!matched || !isAlgebraQueryVarLetter(last.lower, allowArticle)) return null;

  return {
    kind: 'EQUATION',
    mode: 'QUERY_VAR',
    equationText: '',
    targetVariable: last.lower,
    rawText,
    language,
  };
}

// ============================================================================
// 0C. COMPOSITIONAL VERBAL ALGEBRA COMPILER (EN & AR, ZERO REGEX)
//     Compiles natural-language algebraic word problems without '=' signs into
//     canonical IREquationNode (single linear equation or 2×2 linear system).
// ============================================================================

const VERBAL_NUM_WORDS: Readonly<Record<string, string>> = {
  zero: '0',
  one: '1',
  two: '2',
  three: '3',
  four: '4',
  five: '5',
  six: '6',
  seven: '7',
  eight: '8',
  nine: '9',
  ten: '10',
  eleven: '11',
  twelve: '12',
  ثلاثة: '3',
  ثلاث: '3',
  اربع: '4',
  اربعة: '4',
  خمس: '5',
  خمسة: '5',
  ست: '6',
  ستة: '6',
  سبع: '7',
  سبعة: '7',
  ثمان: '8',
  ثمانية: '8',
  تسع: '9',
  تسعة: '9',
  عشر: '10',
  عشرة: '10',
};

function normalizeArBareWord(raw: string): string {
  const s = stripDiacritics(raw);
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === 'أ' || ch === 'إ' || ch === 'آ' || ch === 'ٱ') out += 'ا';
    else out += ch;
  }
  return out;
}

function readSignedNumberAt(
  toks: readonly IRLexToken[],
  idx: number
): { value: string; nextIdx: number } | null {
  if (idx >= toks.length) return null;
  if (toks[idx].kind === 'MATH_OP' && toks[idx].raw === '-' && idx + 1 < toks.length && toks[idx + 1].kind === 'NUMBER') {
    return { value: `-${toks[idx + 1].raw}`, nextIdx: idx + 2 };
  }
  if (toks[idx].kind === 'NUMBER') {
    return { value: toks[idx].raw, nextIdx: idx + 1 };
  }
  return null;
}

function extractVerbalAlgebraIR(
  tokens: readonly IRLexToken[],
  rawText: string,
  language: IRLanguage
): IREquationNode | null {
  // Skip inputs that already contain '=' (handled by extractEquationIR)
  if (tokens.some((t) => t.raw === '=')) return null;

  const contentToks = tokens.filter(
    (t) => t.kind === 'WORD' || t.kind === 'NUMBER' || (t.kind === 'MATH_OP' && t.raw === '-')
  );
  if (contentToks.length < 5) return null;

  // --------------------------------------------------------------------------
  // Pattern A: Two-number Linear System (Sum, Difference, Ratio, Comparative Offset — EN & AR)
  //   EN: "The sum of two numbers is 14 and their difference is 4. What are the numbers?"
  //       "The sum of two numbers is 24 and one number is twice the other. What are the numbers?"
  //       "The sum of two numbers is 26 and one number is 2 more than twice the other."
  //       "The difference of two numbers is 10 and one number is 3 times the other."
  //   AR: "مجموع عددين يساوي 14 والفرق بينهما 4، ما هما العددان؟"
  //       "مجموع عددين 24 وأحدهما ضعف الآخر، ما هما العددان؟"
  //       "مجموع عددين يساوي 20 وأحدهما أكبر من الآخر بمقدار 4"
  // --------------------------------------------------------------------------
  let sumVal: string | null = null;
  let diffVal: string | null = null;
  let relEq: string | null = null;
  let hasTwoNumberCue = false;

  for (let i = 0; i < contentToks.length; i++) {
    const low = contentToks[i].lower;
    const ar = normalizeArBareWord(contentToks[i].raw);
    if (
      (low === 'two' && i + 1 < contentToks.length && (contentToks[i + 1].lower === 'numbers' || contentToks[i + 1].lower === 'integers')) ||
      low === 'their' ||
      ar === 'عددين' ||
      ar === 'العددين' ||
      ar === 'بينهما' ||
      ar === 'مجموعهما' ||
      ar === 'ومجموعهما' ||
      ar === 'احدهما' ||
      ar === 'واحدهما'
    ) {
      hasTwoNumberCue = true;
    }

    const isSumAnchor =
      low === 'sum' || ar === 'مجموع' || ar === 'ومجموع' || ar === 'مجموعهما' || ar === 'ومجموعهما';
    if (isSumAnchor && sumVal === null) {
      for (let j = i + 1; j < Math.min(contentToks.length, i + 8); j++) {
        const jLow = contentToks[j].lower;
        const jAr = normalizeArBareWord(contentToks[j].raw);
        if (
          jLow === 'difference' ||
          jLow === 'one' ||
          jAr === 'فرق' ||
          jAr === 'الفرق' ||
          jAr === 'والفرق' ||
          jAr === 'احدهما' ||
          jAr === 'واحدهما'
        ) {
          break;
        }
        const numHit = readSignedNumberAt(contentToks, j);
        if (numHit) {
          sumVal = numHit.value;
          break;
        }
      }
    }

    const isDiffAnchor =
      low === 'difference' ||
      ar === 'فرق' ||
      ar === 'الفرق' ||
      ar === 'والفرق' ||
      ar === 'وفرق';
    if (isDiffAnchor && diffVal === null) {
      for (let j = i + 1; j < Math.min(contentToks.length, i + 8); j++) {
        const jLow = contentToks[j].lower;
        const jAr = normalizeArBareWord(contentToks[j].raw);
        if (
          jLow === 'sum' ||
          jLow === 'one' ||
          jAr === 'مجموع' ||
          jAr === 'مجموعهما' ||
          jAr === 'ومجموعهما' ||
          jAr === 'احدهما' ||
          jAr === 'واحدهما'
        ) {
          break;
        }
        const numHit = readSignedNumberAt(contentToks, j);
        if (numHit) {
          diffVal = numHit.value;
          break;
        }
      }
    }

    // English two-number relational clause:
    //   "one (number)? is [D more/less than] [twice | triple | half | K times] the other"
    //   "the first / larger is ..."
    if (
      relEq === null &&
      (low === 'one' || low === 'first' || low === 'larger' || low === 'greater')
    ) {
      let cur = i + 1;
      if (cur < contentToks.length && (contentToks[cur].lower === 'number' || contentToks[cur].lower === 'integer')) {
        cur++;
      }
      if (cur < contentToks.length && (contentToks[cur].lower === 'is' || contentToks[cur].lower === 'equals')) {
        cur++;
        // Find end of relational clause at "other" / "another" / "second" / "smaller"
        let endOther = -1;
        for (let k = cur; k < Math.min(contentToks.length, cur + 10); k++) {
          const kw = contentToks[k].lower;
          if (kw === 'other' || kw === 'another' || kw === 'second' || kw === 'smaller') {
            endOther = k;
            break;
          }
        }
        if (endOther > cur) {
          const span = contentToks.slice(cur, endOther);
          let offSign: '+' | '-' | null = null;
          let offVal: string | null = null;
          let mStart = 0;

          // Optional comparative offset: `<D> more than ...` / `<D> less than ...`
          const leadNum = readSignedNumberAt(span, 0);
          if (leadNum && leadNum.nextIdx + 1 < span.length) {
            const w1 = span[leadNum.nextIdx].lower;
            const w2 = span[leadNum.nextIdx + 1].lower;
            if ((w1 === 'more' || w1 === 'greater' || w1 === 'larger') && w2 === 'than') {
              offSign = '+';
              offVal = leadNum.value;
              mStart = leadNum.nextIdx + 2;
            } else if ((w1 === 'less' || w1 === 'smaller' || w1 === 'fewer') && w2 === 'than') {
              offSign = '-';
              offVal = leadNum.value;
              mStart = leadNum.nextIdx + 2;
            }
          }

          // Parse multiplier on `the other`
          const rem = span.slice(mStart).filter((t) => {
            const tl = t.lower;
            return !ARTICLES.has(tl) && tl !== 'of' && tl !== 'as' && tl !== 'large' && tl !== 'big';
          });
          let mult = '1';
          let validRel = false;
          if (rem.length === 0 && offSign && offVal !== null) {
            validRel = true;
          } else if (rem.length >= 1) {
            const r0 = rem[0].lower;
            const r1 = rem.length > 1 ? rem[1].lower : '';
            if (r0 === 'twice' || r0 === 'double') {
              mult = '2';
              validRel = true;
            } else if (r0 === 'triple' || r0 === 'thrice') {
              mult = '3';
              validRel = true;
            } else if (r0 === 'half') {
              mult = '(1/2)';
              validRel = true;
            } else if (r0 === 'quarter') {
              mult = '(1/4)';
              validRel = true;
            } else if (r0 === 'third') {
              mult = '(1/3)';
              validRel = true;
            } else if ((rem[0].kind === 'NUMBER' || VERBAL_NUM_WORDS[r0]) && r1 === 'times') {
              mult = rem[0].kind === 'NUMBER' ? rem[0].raw : VERBAL_NUM_WORDS[r0];
              validRel = true;
            }
          }

          if (validRel) {
            const yTerm = mult === '1' ? 'y' : `${mult}*y`;
            if (offSign === '+' && offVal !== null) {
              relEq = `x - ${yTerm} = ${offVal}`;
            } else if (offSign === '-' && offVal !== null) {
              relEq = `x - ${yTerm} = -${offVal}`;
            } else {
              relEq = `x - ${yTerm} = 0`;
            }
          }
        }
      }
    }

    // Arabic two-number relational clause:
    //   "أحدهما ضعف الآخر", "أحدهما ثلاثة أضعاف الآخر", "أحدهما نصف الآخر"
    //   "أحدهما أكبر من الآخر بمقدار 4", "أحدهما يزيد عن الآخر بـ 4", "أحدهما أصغر من الآخر بمقدار 4"
    if (
      relEq === null &&
      (ar === 'احدهما' || ar === 'واحدهما' || ar === 'احد' || ar === 'الاول' || ar === 'الاكبر')
    ) {
      let cur = i + 1;
      if (cur < contentToks.length && normalizeArBareWord(contentToks[cur].raw) === 'العددين') {
        cur++;
      }
      let endOther = -1;
      for (let k = cur; k < Math.min(contentToks.length, cur + 10); k++) {
        const kw = normalizeArBareWord(contentToks[k].raw);
        if (kw === 'الاخر' || kw === 'الثاني' || kw === 'الاصغر' || kw === 'بالاخر' || kw === 'للاخر') {
          endOther = k;
          break;
        }
      }
      if (endOther > cur) {
        const span = contentToks.slice(cur, endOther);
        const arWords = span.map((t) => normalizeArBareWord(t.raw));
        // Ratio: ضعف / نصف / ربع / <N|word> اضعاف|امثال
        if (arWords.includes('ضعف') || arWords.includes('ضعفا')) {
          relEq = 'x - 2*y = 0';
        } else if (arWords.includes('نصف')) {
          relEq = '2*x - y = 0';
        } else if (arWords.includes('ربع')) {
          relEq = '4*x - y = 0';
        } else if (arWords.includes('اضعاف') || arWords.includes('امثال')) {
          for (let k = 0; k < span.length; k++) {
            const w = arWords[k];
            if (span[k].kind === 'NUMBER') {
              relEq = `x - ${span[k].raw}*y = 0`;
              break;
            }
            if (VERBAL_NUM_WORDS[w]) {
              relEq = `x - ${VERBAL_NUM_WORDS[w]}*y = 0`;
              break;
            }
          }
        } else if (arWords.includes('اكبر') || arWords.includes('يزيد')) {
          // Look for offset number right after "الآخر" (e.g. "أكبر من الآخر بمقدار 4" or "يزيد عن الآخر بـ 4")
          for (let k = endOther + 1; k < Math.min(contentToks.length, endOther + 5); k++) {
            const numHit = readSignedNumberAt(contentToks, k);
            if (numHit) {
              relEq = `x - y = ${numHit.value}`;
              break;
            }
          }
        } else if (arWords.includes('اصغر') || arWords.includes('يقل')) {
          for (let k = endOther + 1; k < Math.min(contentToks.length, endOther + 5); k++) {
            const numHit = readSignedNumberAt(contentToks, k);
            if (numHit) {
              relEq = `y - x = ${numHit.value}`;
              break;
            }
          }
        }
      }
    }
  }

  const twoNumEqs: string[] = [];
  if (sumVal !== null) twoNumEqs.push(`x + y = ${sumVal}`);
  if (diffVal !== null) twoNumEqs.push(`x - y = ${diffVal}`);
  if (relEq !== null && twoNumEqs.length < 2) twoNumEqs.push(relEq);

  if (twoNumEqs.length >= 2 && hasTwoNumberCue) {
    const probe = solveLinearSystem(twoNumEqs);
    if (probe.status !== 'UNSUPPORTED') {
      return {
        kind: 'EQUATION',
        mode: 'SOLVE',
        equationText: twoNumEqs.join(' ; '),
        equations: twoNumEqs,
        rawText,
        language,
      };
    }
  }

  // --------------------------------------------------------------------------
  // Pattern B: Single-number Linear Verbal Equation (EN & AR)
  //   EN: "Twice a number plus 3 is 11, what is the number?"
  //       "Three times a number minus 5 is 10."
  //       "A number increased by 7 is 15."
  //       "5 more than twice a number is 17"
  //   AR: "ضعف عدد زائد 3 يساوي 11، ما هو العدد؟"
  //       "ثلاثة أضعاف عدد ناقص 5 يساوي 10"
  //       "عدد زائد 7 يساوي 15"
  // --------------------------------------------------------------------------
  // Extract the first statement clause (up to ',', '،', '.', ';', '؛', '?', '؟')
  const clauseToks: IRLexToken[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.kind === 'PUNCT') {
      if (clauseToks.length >= 4) break;
      continue;
    }
    if (t.kind === 'WORD' || t.kind === 'NUMBER' || (t.kind === 'MATH_OP' && (t.raw === '+' || t.raw === '-'))) {
      clauseToks.push(t);
    }
  }
  if (clauseToks.length < 5) return null;

  // Locate equality pivot (`is`, `equals`, `equal to`, `gives`, `يساوي`, `تساوي`) followed by a number
  let eqPivotIdx = -1;
  let rhsVal: string | null = null;
  for (let i = 2; i < clauseToks.length - 1; i++) {
    const low = clauseToks[i].lower;
    const ar = normalizeArBareWord(clauseToks[i].raw);
    let rhsStart = -1;
    if (low === 'is' || low === 'equals' || low === 'gives' || ar === 'يساوي' || ar === 'تساوي') {
      rhsStart = i + 1;
    } else if (low === 'equal' && i + 2 < clauseToks.length && clauseToks[i + 1].lower === 'to') {
      rhsStart = i + 2;
    }
    if (rhsStart !== -1) {
      const numHit = readSignedNumberAt(clauseToks, rhsStart);
      if (numHit && numHit.nextIdx === clauseToks.length) {
        eqPivotIdx = i;
        rhsVal = numHit.value;
        break;
      }
    }
  }
  if (eqPivotIdx === -1 || rhsVal === null) return null;

  const lhs = clauseToks.slice(0, eqPivotIdx);
  // Locate unknown anchor: `number` / `عدد` / `العدد` (reject `two numbers` / `عددين`)
  let anchorIdx = -1;
  for (let i = 0; i < lhs.length; i++) {
    const low = lhs[i].lower;
    const ar = normalizeArBareWord(lhs[i].raw);
    if (low === 'number' || ar === 'عدد' || ar === 'العدد') {
      anchorIdx = i;
      break;
    }
  }
  if (anchorIdx === -1) return null;

  // Parse multiplier & optional prefix additive offset from lhs[0..anchorIdx)
  let multExpr = '1';
  let addSign: '+' | '-' | null = null;
  let addVal: string | null = null;

  const before = lhs.slice(0, anchorIdx);
  let multStart = 0;

  // Check prefix additive form: `<N> more than ...` / `<N> less than ...`
  for (let i = 0; i + 2 < before.length; i++) {
    const numHit = readSignedNumberAt(before, i);
    if (numHit && numHit.nextIdx + 1 < before.length) {
      const w1 = before[numHit.nextIdx].lower;
      const w2 = before[numHit.nextIdx + 1].lower;
      if ((w1 === 'more' || w1 === 'greater') && w2 === 'than') {
        addSign = '+';
        addVal = numHit.value;
        multStart = numHit.nextIdx + 2;
        break;
      }
      if ((w1 === 'less' || w1 === 'fewer') && w2 === 'than') {
        addSign = '-';
        addVal = numHit.value;
        multStart = numHit.nextIdx + 2;
        break;
      }
    }
  }

  const multSlice = before.slice(multStart).filter((t) => {
    const low = t.lower;
    const ar = normalizeArBareWord(t.raw);
    return !ARTICLES.has(low) && low !== 'of' && low !== 'if' && ar !== 'اذا' && ar !== 'كان';
  });

  if (multSlice.length > 0) {
    const m0Low = multSlice[0].lower;
    const m0Ar = normalizeArBareWord(multSlice[0].raw);
    const m1Low = multSlice.length > 1 ? multSlice[1].lower : '';
    const m1Ar = multSlice.length > 1 ? normalizeArBareWord(multSlice[1].raw) : '';

    if (m0Low === 'twice' || m0Low === 'double' || m0Ar === 'ضعف' || m0Ar === 'ضعفا') {
      multExpr = '2';
    } else if (m0Low === 'triple' || m0Low === 'thrice') {
      multExpr = '3';
    } else if (m0Low === 'half' || m0Ar === 'نصف') {
      multExpr = '(1/2)';
    } else if (m0Low === 'quarter' || m0Ar === 'ربع') {
      multExpr = '(1/4)';
    } else if (m0Low === 'third' || m0Ar === 'ثلث') {
      multExpr = '(1/3)';
    } else if (
      (multSlice[0].kind === 'NUMBER' || VERBAL_NUM_WORDS[m0Low] || VERBAL_NUM_WORDS[m0Ar]) &&
      (m1Low === 'times' || m1Ar === 'اضعاف' || m1Ar === 'امثال')
    ) {
      multExpr = multSlice[0].kind === 'NUMBER' ? multSlice[0].raw : (VERBAL_NUM_WORDS[m0Low] ?? VERBAL_NUM_WORDS[m0Ar]);
    } else {
      return null;
    }
  }

  // Parse postfix additive offset from lhs[anchorIdx + 1 .. end)
  const after = lhs.slice(anchorIdx + 1);
  if (after.length > 0) {
    if (addVal !== null) return null; // ambiguous double additive offset
    const a0Low = after[0].lower;
    const a0Ar = normalizeArBareWord(after[0].raw);
    const a1Low = after.length > 1 ? after[1].lower : '';
    const a1Ar = after.length > 1 ? normalizeArBareWord(after[1].raw) : '';

    let numIdx = -1;
    if (a0Low === 'plus' || after[0].raw === '+' || a0Ar === 'زائد') {
      addSign = '+';
      numIdx = 1;
    } else if (a0Low === 'minus' || after[0].raw === '-' || a0Ar === 'ناقص') {
      addSign = '-';
      numIdx = 1;
    } else if (
      (a0Low === 'increased' && a1Low === 'by') ||
      (a0Low === 'added' && a1Low === 'to') ||
      ((a0Ar === 'مضافا' || a0Ar === 'مضاف') && (a1Ar === 'اليه' || a1Ar === 'له'))
    ) {
      addSign = '+';
      numIdx = 2;
    } else if (
      (a0Low === 'decreased' && a1Low === 'by') ||
      (a0Low === 'reduced' && a1Low === 'by') ||
      ((a0Ar === 'مطروحا' || a0Ar === 'مطروح') && a1Ar === 'منه')
    ) {
      addSign = '-';
      numIdx = 2;
    } else {
      return null;
    }

    const numHit = readSignedNumberAt(after, numIdx);
    if (!numHit || numHit.nextIdx !== after.length) return null;
    addVal = numHit.value;
  }

  // Must have either a non-trivial multiplier or an additive offset so plain "a number is 5" isn't over-eager
  if (multExpr === '1' && addVal === null) return null;

  const varTerm = multExpr === '1' ? 'x' : `${multExpr}*x`;
  const lhsExpr = addSign && addVal !== null ? `${varTerm} ${addSign} ${addVal}` : varTerm;
  const eqText = `${lhsExpr} = ${rhsVal}`;
  const probe = solveSymbolicEquation(eqText);
  if (probe.status === 'UNSUPPORTED') return null;

  return {
    kind: 'EQUATION',
    mode: 'SOLVE',
    equationText: eqText,
    rawText,
    language,
  };
}

// ============================================================================
// 1. COMPOSITIONAL FORMAL ARITHMETIC EXTRACTION
// ============================================================================

const MATH_LEAD_VERBS = new Set([
  'calculate', 'compute', 'evaluate', 'solve', 'simplify', 'what', 'whats',
  'find', 'احسب', 'ما', 'كم', 'ناتج', 'قيمة',
]);

function extractMathIR(
  tokens: readonly IRLexToken[],
  rawText: string,
  language: IRLanguage
): IRMathNode | null {
  // Find maximal contiguous span of arithmetic tokens (NUMBER, MATH_OP, LPAREN, RPAREN)
  let bestStart = -1;
  let bestEnd = -1;

  let i = 0;
  while (i < tokens.length) {
    const t = tokens[i];
    if (t.kind === 'NUMBER' || t.kind === 'LPAREN' || (t.kind === 'MATH_OP' && t.raw === '-')) {
      const start = i;
      let j = i;
      let hasOp = false;
      let numCount = 0;
      while (j < tokens.length) {
        const cur = tokens[j];
        if (cur.kind === 'NUMBER') {
          numCount++;
          j++;
        } else if (cur.kind === 'MATH_OP') {
          hasOp = true;
          j++;
        } else if (cur.kind === 'LPAREN' || cur.kind === 'RPAREN') {
          j++;
        } else {
          break;
        }
      }
      // Reject rate expressions like "60 km / h" where '/' is adjacent to unit words
      const leftTok = start > 0 ? tokens[start - 1] : null;
      const rightTok = j < tokens.length ? tokens[j] : null;
      const isUnitSlash =
        j - start === 1 &&
        rightTok?.kind === 'WORD';

      if (hasOp && numCount >= 1 && !isUnitSlash && j - start > bestEnd - bestStart) {
        // Ensure surrounding words are either empty or math-command wrappers (not a full word problem)
        const outsideWords = [
          ...tokens.slice(0, start),
          ...tokens.slice(j),
        ].filter((tk) => tk.kind === 'WORD');
        const allowedOutside =
          outsideWords.length === 0 ||
          (outsideWords.length <= 4 &&
            outsideWords.some((w) => MATH_LEAD_VERBS.has(w.lower)) &&
            !outsideWords.some((w) => w.lower === 'per' || w.lower === 'for' || w.lower === 'if'));
        if (allowedOutside && !(leftTok?.kind === 'WORD' && leftTok.lower === 'than')) {
          bestStart = start;
          bestEnd = j;
        }
      }
      i = j;
    } else {
      i++;
    }
  }

  if (bestStart === -1) return null;
  const rawExpr = rawText.slice(tokens[bestStart].start, tokens[bestEnd - 1].end).trim();
  const ast = parseMathExprAST(rawExpr);
  if (!ast || !mathExprHasOperator(ast)) return null;

  return {
    kind: 'MATH',
    ast,
    expression: rawExpr,
    rawText,
    language,
  };
}

// ============================================================================
// 2. COMPOSITIONAL RATE × DURATION WORD PROBLEM PARSER + ANAPHORA
// ============================================================================

function extractWordProblemIR(
  tokens: readonly IRLexToken[],
  rawText: string,
  language: IRLanguage,
  discourseEntities: readonly DiscourseEntityCandidate[]
): IRWordProblemNode | null {
  const wordsAndNums = tokens.filter((t) => t.kind === 'WORD' || t.kind === 'NUMBER' || t.raw === '/');
  if (wordsAndNums.length < 8) return null;

  const wordStrings = tokens
    .filter((t) => t.kind === 'WORD' || t.kind === 'NUMBER')
    .map((t) => t.raw);
  const anaphora = resolveAnaphoraInWindow(wordStrings, discourseEntities);

  // Locate a rate specification: `<NUMBER> <Unit1> (per | /) <Unit2>`
  let rateIdx = -1;
  let rateValue = '';
  let rateNumUnit = '';
  let rateDenUnit = '';

  for (let i = 0; i + 3 < wordsAndNums.length; i++) {
    const t0 = wordsAndNums[i];
    const t1 = wordsAndNums[i + 1];
    const t2 = wordsAndNums[i + 2];
    const t3 = wordsAndNums[i + 3];
    if (
      t0.kind === 'NUMBER' &&
      t1.kind === 'WORD' &&
      (t2.lower === 'per' || t2.raw === '/') &&
      t3.kind === 'WORD'
    ) {
      rateIdx = i;
      rateValue = t0.raw;
      rateNumUnit = singularizeUnit(t1.raw);
      rateDenUnit = singularizeUnit(t3.raw);
      break;
    }
  }
  if (rateIdx === -1) return null;

  // Locate duration specification after rate: `for <NUMBER> <Unit>` or `in <NUMBER> <Unit>`
  let durationValue = '';
  let durationUnit = '';
  for (let i = rateIdx + 4; i + 2 < wordsAndNums.length; i++) {
    const prep = wordsAndNums[i];
    const num = wordsAndNums[i + 1];
    const unit = wordsAndNums[i + 2];
    if (
      (prep.lower === 'for' || prep.lower === 'in' || prep.lower === 'over') &&
      num.kind === 'NUMBER' &&
      unit.kind === 'WORD'
    ) {
      durationValue = num.raw;
      durationUnit = singularizeUnit(unit.raw);
      break;
    }
  }
  if (!durationValue || durationUnit !== rateDenUnit) return null;

  // Locate subject entity and verb before rateIdx (`[If] [a/the] <Entity> <Verb>`)
  let entity = '';
  let verb = 'travels';
  for (let i = 0; i < rateIdx; i++) {
    const t = wordsAndNums[i];
    if (t.lower === 'if' || ARTICLES.has(t.lower)) continue;
    if (t.kind === 'WORD' && !entity) {
      entity = t.raw;
      if (i + 1 < rateIdx && wordsAndNums[i + 1].kind === 'WORD') {
        verb = wordsAndNums[i + 1].raw;
      }
      break;
    }
  }
  if (!entity) return null;

  // Verify question clause (`how far ...` / `how much ...` / `what distance ...`)
  const hasHowQuestion = wordsAndNums.some(
    (t, idx) =>
      (t.lower === 'how' &&
        idx + 1 < wordsAndNums.length &&
        (wordsAndNums[idx + 1].lower === 'far' || wordsAndNums[idx + 1].lower === 'much' || wordsAndNums[idx + 1].lower === 'many')) ||
      t.lower === 'distance'
  );
  if (!hasHowQuestion) return null;

  // Ensure any pronoun in the question resolved to our entity (never silently bypass unresolved pronouns)
  const unresolvedRef = anaphora.find((a) => a.resolutionScope === 'UNRESOLVED');
  if (unresolvedRef) return null;

  const targetKind: 'DISTANCE' | 'TOTAL' =
    rateNumUnit === 'km' || rateNumUnit === 'mile' || rateNumUnit === 'meter'
      ? 'DISTANCE'
      : 'TOTAL';

  return {
    kind: 'WORD_PROBLEM',
    entity,
    verb,
    rateValue,
    rateNumeratorUnit: rateNumUnit,
    rateDenominatorUnit: rateDenUnit,
    durationValue,
    durationUnit,
    targetKind,
    anaphora,
    rawText,
    language,
  };
}

// ============================================================================
// 3. COMPOSITIONAL COMPARATIVE RESTRICTOR & QUANTIFIER PARSER
// ============================================================================

interface ParsedComparatorSpan {
  readonly op: ComparatorOp;
  readonly rhs: number;
  readonly rhsRaw: string;
  readonly nextIdx: number;
}

function parseComparativeRestrictor(
  words: readonly IRLexToken[],
  startIdx: number
): ParsedComparatorSpan | null {
  let i = startIdx;
  if (i >= words.length) return null;

  // Optional relative + copula prefix: `that is ...`, `which is ...`
  if (RELATIVE_MARKERS.has(words[i].lower)) {
    i++;
    if (i < words.length && COPULAS.has(words[i].lower)) {
      i++;
    }
  }

  if (i >= words.length) return null;
  const w0 = words[i].lower;
  const w1 = i + 1 < words.length ? words[i + 1].lower : '';
  const w2 = i + 2 < words.length ? words[i + 2] : null;

  // Symbolic form: `> 2`, `>= 10`, `< 0`
  if (w0 in COMP_SYMBOL_OPS && i + 1 < words.length && words[i + 1].kind === 'NUMBER') {
    const rhsRaw = words[i + 1].raw;
    return { op: COMP_SYMBOL_OPS[w0], rhs: Number(rhsRaw), rhsRaw, nextIdx: i + 2 };
  }

  // English 2-word comparatives: `greater than N`, `more than N`, `larger than N`, `less than N`, `smaller than N`, `equal to N`
  if (w2 && w2.kind === 'NUMBER') {
    if ((w0 === 'greater' || w0 === 'more' || w0 === 'larger' || w0 === 'bigger' || w0 === 'above') && w1 === 'than') {
      return { op: 'gt', rhs: Number(w2.raw), rhsRaw: w2.raw, nextIdx: i + 3 };
    }
    if ((w0 === 'less' || w0 === 'smaller' || w0 === 'fewer' || w0 === 'below') && w1 === 'than') {
      return { op: 'lt', rhs: Number(w2.raw), rhsRaw: w2.raw, nextIdx: i + 3 };
    }
    if (w0 === 'at' && w1 === 'least') {
      return { op: 'gte', rhs: Number(w2.raw), rhsRaw: w2.raw, nextIdx: i + 3 };
    }
    if (w0 === 'at' && w1 === 'most') {
      return { op: 'lte', rhs: Number(w2.raw), rhsRaw: w2.raw, nextIdx: i + 3 };
    }
    if (w0 === 'equal' && w1 === 'to') {
      return { op: 'eq', rhs: Number(w2.raw), rhsRaw: w2.raw, nextIdx: i + 3 };
    }
    // Arabic comparatives: `أكبر من N`, `أصغر من N`
    const bare0 = stripDiacritics(words[i].raw).replace(/[أإآ]/g, 'ا');
    const bare1 = stripDiacritics(words[i + 1].raw);
    if (bare0 === 'اكبر' && bare1 === 'من') {
      return { op: 'gt', rhs: Number(w2.raw), rhsRaw: w2.raw, nextIdx: i + 3 };
    }
    if (bare0 === 'اصغر' && bare1 === 'من') {
      return { op: 'lt', rhs: Number(w2.raw), rhsRaw: w2.raw, nextIdx: i + 3 };
    }
  }

  // Single-word comparative prepositions: `above N`, `over N`, `below N`, `under N`
  if (i + 1 < words.length && words[i + 1].kind === 'NUMBER') {
    if (w0 === 'above' || w0 === 'over' || w0 === 'exceeding') {
      return { op: 'gt', rhs: Number(words[i + 1].raw), rhsRaw: words[i + 1].raw, nextIdx: i + 2 };
    }
    if (w0 === 'below' || w0 === 'under') {
      return { op: 'lt', rhs: Number(words[i + 1].raw), rhsRaw: words[i + 1].raw, nextIdx: i + 2 };
    }
  }

  return null;
}

/**
 * Parses quantified rules with comparative restrictors:
 *   `Every prime greater than 2 is odd.`
 *   `Each integer greater than 10 is large.`
 *   `Any number less than 0 is negative.`
 *   `All scores at least 90 are passing.`
 * Note: Plain non-comparative rules (`All metals conduct electricity`) continue to flow
 * seamlessly through the unified rule compiler as well unless they carry a comparative restrictor.
 */
function parseComparativeUniversalRuleIR(
  tokens: readonly IRLexToken[],
  rawText: string,
  language: IRLanguage
): IRRuleNode | null {
  const words = tokens.filter((t) => t.kind === 'WORD' || t.kind === 'NUMBER');
  if (words.length < 6) return null;
  if (!UNIVERSAL_QUANTIFIERS.has(words[0].lower)) return null;

  let idx = 1;
  if (idx < words.length && ARTICLES.has(words[idx].lower)) idx++;
  if (idx >= words.length || words[idx].kind !== 'WORD') return null;

  const headTok = words[idx];
  idx++;

  // Require a comparative restrictor so plain rules stay on the existing bilingual pipeline while
  // any comparative quantified rule compiles compositionally into IRRuleNode!
  const comp = parseComparativeRestrictor(words, idx);
  if (!comp) return null;
  idx = comp.nextIdx;

  if (idx >= words.length) return null;

  // Expect copula (`is`/`are`) + optional negation + optional article + predicate
  if (!COPULAS.has(words[idx].lower)) return null;
  idx++;

  let polarity: 'POSITIVE' | 'NEGATIVE' = 'POSITIVE';
  if (idx < words.length && NEGATIONS.has(words[idx].lower)) {
    polarity = 'NEGATIVE';
    idx++;
  }
  let isNounType = false;
  if (idx < words.length && ARTICLES.has(words[idx].lower)) {
    isNounType = true;
    idx++;
  }
  if (idx >= words.length || words[idx].kind !== 'WORD') return null;
  const predTok = words[idx];

  const varX: IRTerm = { kind: 'VAR', name: '?x' };
  const headKey = normalizeTypeKey(headTok.raw);
  const premises: IRAtom[] = [
    {
      kind: 'IS_A',
      subject: varX,
      typeKey: headKey,
      typeDisplay: headTok.raw,
      polarity: 'POSITIVE',
    },
    {
      kind: 'COMP',
      op: comp.op,
      lhs: varX,
      rhs: comp.rhs,
      rhsRaw: comp.rhsRaw,
      polarity: 'POSITIVE',
    },
  ];

  const conclusion: IRAtom = isNounType
    ? {
        kind: 'IS_A',
        subject: varX,
        typeKey: normalizeTypeKey(predTok.raw),
        typeDisplay: predTok.raw,
        polarity,
      }
    : {
        kind: 'PRED',
        predKey: predTok.lower,
        predDisplay: predTok.raw,
        args: [varX],
        polarity,
        arabicRoot: null,
        grounded: true,
      };

  return {
    kind: 'RULE',
    forallVars: ['?x'],
    premises,
    conclusion,
    rawText,
    language,
  };
}

/**
 * Parses grounded assertions with comparative restrictors:
 *   `17 is a prime greater than 2.`
 *   `25 is an integer greater than 10.`
 *   `17 is odd.`
 */
function parseComparativeFactIR(
  tokens: readonly IRLexToken[],
  rawText: string,
  language: IRLanguage
): IRFactNode | null {
  const words = tokens.filter((t) => t.kind === 'WORD' || t.kind === 'NUMBER');
  if (words.length < 5) return null;
  // Must not be a question or quantified rule
  if (tokens.some((t) => t.raw === '?' || t.raw === '؟')) return null;
  if (UNIVERSAL_QUANTIFIERS.has(words[0].lower)) return null;

  let idx = 0;
  if (ARTICLES.has(words[idx].lower)) idx++;
  if (idx >= words.length) return null;
  const subjTok = words[idx];
  idx++;

  if (idx >= words.length || !COPULAS.has(words[idx].lower)) return null;
  idx++;

  let polarity: 'POSITIVE' | 'NEGATIVE' = 'POSITIVE';
  if (idx < words.length && NEGATIONS.has(words[idx].lower)) {
    polarity = 'NEGATIVE';
    idx++;
  }
  if (idx < words.length && ARTICLES.has(words[idx].lower)) idx++;
  if (idx >= words.length || words[idx].kind !== 'WORD') return null;

  const typeTok = words[idx];
  idx++;

  const comp = parseComparativeRestrictor(words, idx);
  if (!comp) return null;

  const subjTerm = makeConstTerm(subjTok.raw);
  const atoms: IRAtom[] = [
    {
      kind: 'IS_A',
      subject: subjTerm,
      typeKey: normalizeTypeKey(typeTok.raw),
      typeDisplay: typeTok.raw,
      polarity,
    },
    {
      kind: 'COMP',
      op: comp.op,
      lhs: subjTerm,
      rhs: comp.rhs,
      rhsRaw: comp.rhsRaw,
      polarity: 'POSITIVE',
    },
  ];

  return {
    kind: 'FACT',
    atoms,
    provenance: 'USER_ASSERTION',
    rawText,
    language,
    anaphora: [],
  };
}

// ============================================================================
// 4. COMPOSITIONAL QUERY PARSER (ENGLISH COPULA + ARABIC VERBAL HORN QUERIES)
// ============================================================================

function resolveArabicVerbRootFromLexicon(
  surface: string,
  corpus: LexiconCorpus
): string | null {
  const idx = getOrBuildLexiconIndex(corpus);
  const skel = normalizeSkeleton(surface);
  const verbHits = idx.morphIndex.verbMap.get(skel);
  if (verbHits && verbHits.length > 0) {
    return verbHits[0].root;
  }
  const derived = deriveTriliteralRootFromArabicSurface(surface, corpus);
  if (
    derived.method !== 'UNGROUNDED' &&
    derived.root.includes('-') &&
    corpus.roots.some((r) => r.root === derived.root)
  ) {
    return derived.root;
  }
  return null;
}

function parseQueryIR(
  tokens: readonly IRLexToken[],
  rawText: string,
  language: IRLanguage,
  corpus: LexiconCorpus,
  discourseEntities: readonly DiscourseEntityCandidate[]
): IRQueryNode | null {
  const words = tokens.filter((t) => t.kind === 'WORD' || t.kind === 'NUMBER');
  if (words.length < 3) return null;

  const anaphora = resolveAnaphoraInWindow(
    words.map((w) => w.raw),
    discourseEntities
  );

  // A. English Copula Unary / Type Query: `Is 17 odd?`, `Is 25 large?`, `Is 17 a prime?`
  if (COPULAS.has(words[0].lower)) {
    let idx = 1;
    if (idx < words.length && ARTICLES.has(words[idx].lower)) idx++;
    if (idx >= words.length) return null;
    const subjTok = words[idx];
    idx++;

    let isType = false;
    if (idx < words.length && ARTICLES.has(words[idx].lower)) {
      isType = true;
      idx++;
    }
    if (idx === words.length - 1 && words[idx].kind === 'WORD') {
      const predTok = words[idx];
      const subjTerm = makeConstTerm(subjTok.raw);
      const goal: IRAtom = isType
        ? {
            kind: 'IS_A',
            subject: subjTerm,
            typeKey: normalizeTypeKey(predTok.raw),
            typeDisplay: predTok.raw,
            polarity: 'POSITIVE',
          }
        : {
            kind: 'PRED',
            predKey: predTok.lower,
            predDisplay: predTok.raw,
            args: [subjTerm],
            polarity: 'POSITIVE',
            arabicRoot: null,
            grounded: true,
          };
      return {
        kind: 'QUERY',
        queryKind: 'YES_NO',
        isCopula: true,
        goal,
        rawText,
        language,
        anaphora,
      };
    }
  }

  // B. Arabic Yes/No Verbal Query: `هل <Verb> <Subject> [<Object>]؟`
  const bare0 = stripDiacritics(words[0].raw);
  if (bare0 === 'هل' && (words.length === 3 || words.length === 4)) {
    const verbTok = words[1];
    const subjTok = words[2];
    const objTok = words[3];
    const verbRoot = resolveArabicVerbRootFromLexicon(verbTok.raw, corpus);
    if (verbRoot) {
      const args: IRTerm[] = objTok
        ? [makeConstTerm(subjTok.raw), makeConstTerm(objTok.raw)]
        : [makeConstTerm(subjTok.raw)];
      return {
        kind: 'QUERY',
        goal: {
          kind: 'PRED',
          predKey: verbRoot,
          predDisplay: verbTok.raw,
          args,
          polarity: 'POSITIVE',
          arabicRoot: verbRoot,
          grounded: true,
        },
        rawText,
        language: 'ar',
        anaphora,
      };
    }
  }

  return null;
}

/**
 * Main compositional IR normalizer entry point.
 * Returns `null` when an input is outside the compositional IR fragments so the
 * remaining core Arabic syntactic verifier / situation calculus can process it cleanly.
 */
// ============================================================================
// 0A-SPINE-INTAKE. Open-ended multi-sentence EN/AR problems -> structured
// IR on the SAME spine (LP / CPM / nest / multi-source Tabayyun).
// Structural grammar only: item/resource/task/part nouns are read from
// the prose, never from a whitelist. Quantities stay exact rational
// strings; anything mentioned but unbounded lands in missingQuantities
// so execution abstains naming it. Arabic duals (ساعتين/يومين/مترين/
// قطعتين/لوحين) and Arabic-Indic numerals normalize before parsing.
// ============================================================================

const DUAL_FORMS: ReadonlyArray<readonly [RegExp, string]> = [
  [/ساعتين|ساعتان/g, '2 ساعة'],
  [/يومين|يومان/g, '2 يوم'],
  [/مترين|متران/g, '2 متر'],
  [/قطعتين|قطعتان/g, '2 قطعة'],
  [/لوحين|لوحان/g, '2 لوح'],
];

function spinePreprocess(raw: string): string {
  let s = normalizeNumerals(raw).replace(/[×✕]/g, 'x').replace(/٬/g, '');
  for (const [re, rep] of DUAL_FORMS) s = s.replace(re, rep);
  // Natural Arabic bare singular unit = quantity 1 ("وساعة خياطة" ->
  // "و1 ساعة خياطة"), but never when a numeral already precedes it
  // ("2 ساعة" from a dual must not become "2 1 ساعة").
  s = s.replace(/(^|\s|و)(ساعة|يوم|متر|كيلو|كجم|لتر|قطعة|لوح)(?=\s)/g,
    (m, pre: string, unit: string, offset: number, whole: string) => {
      // Never inject "1" after كل (item noun follows: "كل لوح شمسي"),
      // after قص before a sheet/piece noun ("قص لوح 120x80"), or after
      // an explicit numeral. قص as a resource name ("ساعتين قص وساعة
      // خياطة") must still let the following bare ساعة become 1.
      const before = whole.slice(0, offset);
      if (/\d\s*$/.test(before) || /كل\s*$/.test(before)) return m;
      if (/قص\s*$/.test(before) && (unit === 'لوح' || unit === 'قطعة')) return m;
      return `${pre}1 ${unit}`;
    });
  // Arabic fraction words in quantity position -> exact rational string.
  for (const [word, r] of Object.entries(ARABIC_FRACTIONS)) {
    if (word.length >= 3) {
      s = s.replace(new RegExp(`(^|\\s)${word}(?=\\s|$)`, 'g'),
        `$1${r.den === 1n ? `${r.num}` : `${r.num}/${r.den}`}`);
    }
  }
  return s.replace(/\s+/g, ' ').trim();
}

function spineSentences(s: string): string[] {
  return s.split(/(?<=[.!؟?؛;])\s+|\n+/).map((x) => x.trim().replace(/[.!؟?؛;]+$/, '')).filter(Boolean);
}

const NUM = String.raw`(-?\d+(?:\.\d+)?(?:\s*/\s*\d+)?)`;
const EN_UNIT_WORDS = new Set([
  'kg', 'g', 'mg', 'hour', 'hours', 'hr', 'hrs', 'minute', 'minutes', 'min',
  'day', 'days', 'unit', 'units', 'liter', 'liters', 'litre', 'litres', 'l',
  'm', 'cm', 'mm', 'km', 'ton', 'tons', 'dollar', 'dollars', 'usd',
]);
const AR_UNIT_WORDS = new Set([
  'ساعة', 'ساعات', 'يوم', 'أيام', 'ايام', 'متر', 'أمتار', 'امتار', 'كيلو', 'كجم',
  'غرام', 'جرام', 'لتر', 'قطعة', 'قطع', 'وحدة', 'وحدات', 'طن', 'دقيقة', 'دقائق',
]);

function canonResourceName(raw: string): string {
  let name = raw.toLowerCase().trim();
  // Strip leading articles/prepositions so "hours of assembly",
  // "hours assembly", "من الألمنيوم" share one canonical resource.
  for (;;) {
    const stripped = name.replace(/^(?:the|a|an|of)\s+/, '')
      .replace(/^من\s+/, '').replace(/^ال/, '');
    if (stripped === name) break;
    name = stripped;
  }
  name = name.replace(/\b(?:available|in total|total|per day|daily)\b/g, '').trim();
  name = name.replace(/\s+/g, ' ');
  return name;
}

/** Parse "2 kg flour", "1 hour oven time", "3 ساعات خشب" segments. */
function parseAmountSegments(
  tail: string,
): Array<{ amount: string; unit?: string; resource: string }> {
  const out: Array<{ amount: string; unit?: string; resource: string }> = [];
  const segments = tail
    .split(/\s*,\s*(?:and\s+)?|\s+and\s+(?=-?\d)|\s*و(?=-?\d)|\s+و\s+(?=-?\d)/)
    .map((x) => x.trim()).filter(Boolean);
  for (const seg of segments) {
    const m = seg.match(new RegExp(`^\\$?${NUM}\\s*(.*)$`));
    if (!m) continue;
    const rest = m[2].trim().replace(/\bavailable\b.*$/i, '').trim();
    if (!rest) continue;
    const words = rest.split(/\s+/);
    let unit: string | undefined;
    if (words.length >= 2 && (EN_UNIT_WORDS.has(words[0].toLowerCase()) || AR_UNIT_WORDS.has(words[0]))) {
      unit = words[0];
      words.shift();
    }
    const resource = canonResourceName(words.join(' '));
    if (resource) out.push({ amount: m[1].replace(/\s+/g, ''), unit, resource });
  }
  return out;
}

function extractLpIR(raw: string, language: IRLanguage): IRLpOptimizeNode | null {
  const s = spinePreprocess(raw);
  const hasObjective = /\b(?:profit|earn|earns|revenue|cost|objective)\b|ربح|يربح|تربح|تكلفة|يكلف|تكلف/i.test(s);
  const hasUse = /\b(?:uses?|needs?|requires?|consumes?)\b|يحتاج|تحتاج|يستهلك|تستهلك/.test(s);
  if (!hasObjective || !hasUse) return null;
  const sense: 'max' | 'min' =
    /\b(?:minimi[sz]e|minimum|least cost|cheapest)\b|تقليل|قلل|أقل تكلفة|اقل تكلفة/i.test(s) ? 'min' : 'max';
  const items = new Map<string, { name: string; objective?: string }>();
  const resources = new Map<string, { name: string; cap?: string; unit?: string }>();
  const consumption: Array<{ item: string; resource: string; amount: string }> = [];
  const ensureResource = (name: string, unit?: string) => {
    if (!resources.has(name)) resources.set(name, { name, unit });
    return resources.get(name)!;
  };
  for (const sent of spineSentences(s)) {
    const enItem = sent.match(new RegExp(
      String.raw`^(?:each|every)\s+([a-z][a-z ]*?)\s+(?:earns?|makes?|gives?|yields?|costs?|profits?)\s+\$?${NUM}(?:\s*(?:dollars?|usd|profit|cost))?\s*(?:and\s+)?(?:uses?|needs?|requires?|consumes?)\s+(.+)$`, 'i'));
    // Arabic item name = bare singular or multi-word idafa noun phrase
    // (كل باب / كل صندوق تمر / كل علبة عسل): 1–4 Arabic words, read
    // structurally up to the objective verb — no item-name whitelist.
    const arItem = sent.match(new RegExp(
      String.raw`^كل\s+([\u0621-\u064A\u066E-\u06D3]+(?:\s+[\u0621-\u064A\u066E-\u06D3]+){0,3}?)\s+(?:(?:يحقق|تحقق)\s+ربح|يربح|تربح|يكسب|تكسب|يكلف|تكلف)\s+${NUM}(?:\s*(?:ريال|دولار|ربح))?\s*(?:و)?(?:يحتاج|تحتاج|يستهلك|تستهلك)\s+(.+)$`));
    const itemMatch = enItem ?? arItem;
    if (itemMatch) {
      const name = canonResourceName(itemMatch[1]);
      items.set(name, { name, objective: itemMatch[2].replace(/\s+/g, '') });
      for (const seg of parseAmountSegments(itemMatch[3])) {
        ensureResource(seg.resource, seg.unit);
        consumption.push({ item: name, resource: seg.resource, amount: seg.amount });
      }
      continue;
    }
    // Resource cap sentences.
    const capTail = sent.match(
      /^(?:there (?:are|is)|we have|available(?:\s+capacity)?(?:\s+is)?|capacity(?:\s+is)?|المتاح|لدينا|السعة|الحد الأقصى(?:\s+هو)?)\s*:?\s*(.+)$/i);
    if (capTail) {
      for (const seg of parseAmountSegments(capTail[1].replace(/\bavailable\b.*$/i, ''))) {
        const r = ensureResource(seg.resource, seg.unit);
        r.cap = seg.amount;
        if (seg.unit) r.unit = seg.unit;
      }
      continue;
    }
    const limited = sent.match(new RegExp(
      String.raw`^([a-z][a-z ]*?)\s+(?:is\s+)?(?:limited to|at most|no more than|<=|≤)\s+${NUM}\s*([a-z]*)$`, 'i'));
    if (limited) {
      const name = canonResourceName(limited[1]);
      const r = ensureResource(name, limited[3] || undefined);
      r.cap = limited[2].replace(/\s+/g, '');
    }
  }
  if (items.size === 0 || consumption.length === 0) return null;
  const missing: string[] = [];
  for (const it of items.values()) {
    if (it.objective === undefined) missing.push(`objective coefficient for ${it.name}`);
  }
  for (const r of resources.values()) {
    if (r.cap === undefined) missing.push(`cap for resource ${r.name}`);
  }
  return {
    kind: 'LP_OPTIMIZE',
    rootAnchor: sense === 'max' ? 'ع-ظ-م' : 'ق-ل-ل',
    sense,
    items: [...items.values()],
    resources: [...resources.values()],
    consumption,
    missingQuantities: missing,
    rawText: raw,
    language,
  };
}

function extractCpmIR(raw: string, language: IRLanguage): IRCpmScheduleNode | null {
  const s = spinePreprocess(raw);
  const tasks = new Map<string, { id: string; label: string; duration?: string; deps: string[] }>();
  const ensureTask = (rawName: string) => {
    const label = rawName.trim().replace(/^(?:task|المهمة)\s+/i, '').trim();
    const id = label;
    if (!tasks.has(id)) tasks.set(id, { id, label, deps: [] });
    return tasks.get(id)!;
  };
  let deadline: string | undefined;
  let unit = 'day';
  const parseDeps = (tail: string): string[] => tail
    .split(/\s*,\s*(?:and\s+)?|\s+and\s+|\s*و(?=\S)|\s+و\s+/)
    .map((x) => x.trim().replace(/^(?:task|المهمة)\s+/i, '').replace(/[.!؟?]+$/, '').trim())
    .filter((x) => x && !/^(?:then|بعد)$/i.test(x));
  for (const sentRaw of spineSentences(s)) {
    // Drop a leading schedule preamble: "Schedule project: Task P ..."
    const sent = sentRaw.replace(
      /^(?:schedule(?:\s+project)?|plan(?:\s+project)?|project schedule|جدولة(?:\s+المشروع)?|المشروع)\s*:\s*/i, '');
    const dl = sent.match(new RegExp(
      String.raw`(?:deadline(?:\s+is)?|due in|الموعد النهائي(?:\s+هو)?|المهلة)\s*:?\s*${NUM}\s*(days?|hours?|weeks?|يوم|أيام|ايام|ساعة|ساعات)?`, 'i'));
    if (dl) {
      deadline = dl[1].replace(/\s+/g, '');
      if (dl[2]) unit = /hour|ساعة|ساعات/i.test(dl[2]) ? 'hour' : /week/i.test(dl[2]) ? 'week' : 'day';
      continue;
    }
    const en = sent.match(new RegExp(
      String.raw`^(?:task\s+)?([A-Za-z][\w -]*?)\s+(?:takes|lasts|needs|duration(?:\s+is)?)\s+${NUM}\s*(days?|hours?|weeks?)?\b(.*)$`, 'i'));
    const ar = sent.match(new RegExp(
      String.raw`^(?:المهمة\s+)?(\S+)\s+(?:تستغرق|يحتاج|تحتاج|مدتها)\s+${NUM}\s*(يوم|أيام|ايام|ساعة|ساعات)?(.*)$`));
    const m = en ?? ar;
    if (m) {
      const t = ensureTask(m[1]);
      t.duration = m[2].replace(/\s+/g, '');
      if (m[3]) unit = /hour|ساعة|ساعات/i.test(m[3]) ? 'hour' : /week/i.test(m[3]) ? 'week' : 'day';
      const depTail = (m[4] ?? '').match(/(?:after|depends on|following|بعد|تعتمد على|يعتمد على)\s+(.+)$/i);
      if (depTail) {
        for (const d of parseDeps(depTail[1])) {
          const dep = ensureTask(d);
          if (!t.deps.includes(dep.id)) t.deps.push(dep.id);
        }
      }
      continue;
    }
    // Dependency-only mention: "Task D after C" / "المهمة د بعد ج"
    const depOnly = sent.match(/^(?:task\s+|المهمة\s+)?(\S+)\s+(?:after|depends on|بعد|تعتمد على)\s+(.+)$/i);
    if (depOnly && tasks.size > 0) {
      const t = ensureTask(depOnly[1]);
      for (const d of parseDeps(depOnly[2])) {
        const dep = ensureTask(d);
        if (!t.deps.includes(dep.id)) t.deps.push(dep.id);
      }
    }
  }
  const withDuration = [...tasks.values()].filter((t) => t.duration !== undefined);
  if (withDuration.length < 2) return null;
  const missing: string[] = [];
  for (const t of tasks.values()) {
    if (t.duration === undefined) missing.push(`duration for task ${t.label}`);
  }
  return {
    kind: 'CPM_SCHEDULE', rootAnchor: 'ز-م-ن',
    tasks: [...tasks.values()], deadline, unit,
    missingQuantities: missing, rawText: raw, language,
  };
}

function extractNestIR(raw: string, language: IRLanguage): IRNest2dNode | null {
  const s = spinePreprocess(raw);
  const dimRe = new RegExp(String.raw`${NUM}\s*x\s*${NUM}\s*(mm|cm|m|مم|سم|متر)?`, 'gi');
  const dims = [...s.matchAll(dimRe)];
  if (dims.length === 0) return null;
  const hasSheetWord = /\b(?:sheet|stock|panel|board|cut|nest)\b|لوح|ألواح|الواح|تقطيع/i.test(s);
  if (!hasSheetWord) return null;
  let sheet: IRNest2dNode['sheet'];
  const sheetMatch = s.match(new RegExp(
    String.raw`(?:sheet|stock|لوح|اللوح)[^.!؟?]*?${NUM}\s*x\s*${NUM}\s*(mm|cm|m|مم|سم|متر)?|${NUM}\s*x\s*${NUM}\s*(mm|cm|m|مم|سم|متر)?\s*(?:sheet|stock|لوح)`, 'i'));
  if (sheetMatch) {
    const g = sheetMatch.slice(1).filter((x) => x !== undefined);
    sheet = { width: g[0].replace(/\s+/g, ''), height: g[1].replace(/\s+/g, ''), unit: g[2] };
  }
  const kerfMatch = s.match(new RegExp(
    String.raw`${NUM}\s*(?:mm|مم)?\s*kerf|kerf\s*(?:of\s*)?${NUM}|سمك المنشار\s*${NUM}`, 'i'));
  const kerf = kerfMatch
    ? (kerfMatch.slice(1).find((x) => x !== undefined) ?? '').replace(/\s+/g, '') || undefined
    : undefined;
  const allowRotate = /\b(?:rotation (?:is )?allowed|allow rotation|can rotate)\b|يسمح بالتدوير|التدوير مسموح/i.test(s);
  const parts: Array<{ id: string; width: string; height: string; qty: number; allowRotate: boolean }> = [];
  const partReEn = new RegExp(
    String.raw`${NUM}\s+([a-z][a-z ]*?)\s+of\s+${NUM}\s*x\s*${NUM}`, 'gi');
  for (const m of s.matchAll(partReEn)) {
    const name = canonResourceName(m[2]);
    if (name === 'sheet' || name === 'stock') continue;
    parts.push({
      id: name, qty: Math.max(1, Math.round(Number(m[1]))),
      width: m[3].replace(/\s+/g, ''), height: m[4].replace(/\s+/g, ''), allowRotate,
    });
  }
  const partReAr = new RegExp(
    String.raw`${NUM}\s+(\S+)\s+بمقاس\s+${NUM}\s*x\s*${NUM}`, 'g');
  for (const m of s.matchAll(partReAr)) {
    parts.push({
      id: canonResourceName(m[2]), qty: Math.max(1, Math.round(Number(m[1]))),
      width: m[3].replace(/\s+/g, ''), height: m[4].replace(/\s+/g, ''), allowRotate,
    });
  }
  // Compact phrasing without بمقاس/of: "قص لوح 120x80: 4 قطع 50x35",
  // "4 pieces 50x35". Sheet nouns are excluded so the stock itself is
  // never double-counted as a part.
  const partReCompact = new RegExp(
    String.raw`${NUM}\s+([^\s:،,]+)\s+${NUM}\s*x\s*${NUM}`, 'gi');
  for (const m of s.matchAll(partReCompact)) {
    const name = canonResourceName(m[2]);
    if (['لوح', 'اللوح', 'sheet', 'sheets', 'stock', 'panel', 'board'].includes(name)) continue;
    if (parts.some((pt) => pt.id === name && pt.width === m[3].replace(/\s+/g, '')
      && pt.height === m[4].replace(/\s+/g, ''))) continue;
    parts.push({
      id: name, qty: Math.max(1, Math.round(Number(m[1]))),
      width: m[3].replace(/\s+/g, ''), height: m[4].replace(/\s+/g, ''), allowRotate,
    });
  }
  if (!sheet && parts.length === 0) return null;
  const missing: string[] = [];
  if (!sheet) missing.push('stock sheet dimensions');
  if (parts.length === 0) missing.push('piece quantities and dimensions');
  return {
    kind: 'NEST_2D', rootAnchor: 'ق-ط-ع', sheet, kerf, parts,
    missingQuantities: missing, rawText: raw, language,
  };
}

const EN_ATTR_WORDS = [
  'height', 'width', 'length', 'depth', 'area', 'volume', 'mass', 'weight',
  'count', 'price', 'diameter', 'thickness', 'radius', 'distance', 'total',
];
const AR_ATTR_WORDS = [
  'ارتفاع', 'عرض', 'طول', 'عمق', 'مساحة', 'حجم', 'وزن', 'عدد', 'سعر', 'سمك', 'قطر',
];

function canonicalizeSourceClaims(text: string): string {
  let t = spinePreprocess(text)
    .replace(/متر\s+مربع/g, 'متر_مربع')
    .replace(/متر\s+مكعب/g, 'متر_مكعب')
    .replace(/\bsays?\b/gi, ' ')
    .replace(/(^|\s)يقول(?=\s)/g, '$1');
  // Split coordinated claims: "... and slab area is ..." / "و مساحة ..."
  t = t.replace(new RegExp(
    String.raw`\s+and\s+(?=[a-z][a-z ]*?\s+(?:${EN_ATTR_WORDS.join('|')})\s+is\b)`, 'gi'), '. ');
  t = t.replace(new RegExp(
    String.raw`\s*و(?=(?:${AR_ATTR_WORDS.join('|')})\s)`, 'g'), '. ');
  const claims = spineSentences(t).map((claim) => {
    const m = claim.match(new RegExp(
      String.raw`^(?:the\s+)?([a-z][a-z ]*?)\s+(${EN_ATTR_WORDS.join('|')})\s+is\s+${NUM}\s*([a-z0-9/^%]*)$`, 'i'));
    if (m) return `${m[2].toLowerCase()} of ${m[1].trim()} is ${m[3]} ${m[4]}`.trim();
    return claim;
  });
  return claims.join('. ');
}

function extractMultiSourceIR(
  raw: string, language: IRLanguage,
): IRMultiSourceTabayyunNode | null {
  const s = spinePreprocess(raw);
  const markerRe = /(?:(?:source|report|document)\s+([A-Za-z0-9]+)|(?:first|second|third)\s+(?:source|report)|(?:المصدر|التقرير)\s+(الأول|الاول|الثاني|الثالث|\d+))/gi;
  const markers = [...s.matchAll(markerRe)];
  if (markers.length < 2) return null;
  const sources: Array<{ name: string; text: string }> = [];
  for (let i = 0; i < markers.length; i++) {
    const start = (markers[i].index ?? 0) + markers[i][0].length;
    const end = i + 1 < markers.length ? (markers[i + 1].index ?? s.length) : s.length;
    let segment = s.slice(start, end).trim();
    // Drop a trailing consistency question from the last source.
    segment = segment.replace(
      /(?:are they consistent|do they agree|reconcile|هل[^؟?]*[؟?]?)\s*[؟?.]?\s*$/i, '').trim();
    const name = (markers[i][1] ?? markers[i][2] ?? `${i + 1}`).trim();
    const text = canonicalizeSourceClaims(segment.replace(/^[:：]\s*/, ''));
    if (text) sources.push({ name: `source-${name}`, text });
  }
  if (sources.length < 2) return null;
  return {
    kind: 'MULTI_SOURCE_TABAYYUN', rootAnchor: 'ب-ي-ن', sources,
    missingQuantities: [], rawText: raw, language,
  };
}

/** Declarative "The <attr> of (the) <entity> is <num> <unit>" ->
 *  ATTR_FACT, identical to "<entity> has <attr> <num> <unit>". */
function extractAttrOfFactIR(raw: string, language: IRLanguage): MizanIR | null {
  const m = raw.trim().match(new RegExp(
    String.raw`^the\s+(${EN_ATTR_WORDS.join('|')})\s+of\s+(?:the\s+)?([a-z][a-z ]*?)\s+is\s+${NUM}\s*([a-z][a-z0-9/^%]*)?\.?$`, 'i'));
  if (!m) return null;
  const entity = m[2].trim().replace(/\s+/g, ' ');
  const value = m[3].includes('/')
    ? Number(m[3].split('/')[0]) / Number(m[3].split('/')[1])
    : Number(m[3]);
  if (!entity || !Number.isFinite(value)) return null;
  return {
    kind: 'ATTR_FACT',
    entity: { kind: 'CONST', key: entity.toLowerCase(), display: entity },
    attr: m[1].toLowerCase(),
    value,
    unit: (m[4] ?? '').toLowerCase(),
    rawText: raw,
    language,
  };
}

// ===========================================================================
// Part B spine intake: finance / beam / assignment / messy quantities.
// Same structural contract as LP/CPM/nest above: open-class nouns are
// read from the prose, quantities stay exact strings, informal
// connectors and mixed units/percentages normalize in messyPreprocess,
// and anything mentioned but unbounded lands in missingQuantities so
// the spine abstains naming it instead of fabricating a value.
// ===========================================================================

function messyPreprocess(raw: string): string {
  let s = spinePreprocess(raw)
    .replace(/(\d),(?=\d{3}\b)/g, '$1')
    .replace(/(\d+(?:\.\d+)?)\s*(?:percent|per cent|بالمئة|بالمائة)/gi, '$1%')
    .replace(/\b(?:btw|by the way|oh and|so basically|anyway)\b\s*,?/gi, '. ')
    .replace(/(?:وبعدين|بعدين|كمان|يعني|على فكرة)\s*،?/g, '. ')
    .replace(/(?:^|[,;،؛]\s*)(?:also|then|plus)\s+/gi, '. ')
    .replace(/\s+/g, ' ')
    .trim();
  return s;
}

const CUR = String.raw`(?:USD|OMR|EUR|SAR|AED|GBP|dollars?|rials?|euros?|دولار|ريال|يورو|درهم|\$)`;
const curCode = (raw: string | undefined): string | undefined => {
  if (!raw) return undefined;
  const t = raw.trim();
  if (t === '$' || /dollar|دولار/i.test(t)) return 'USD';
  if (/rial|ريال/i.test(t)) return 'OMR';
  if (/euro|يورو/i.test(t)) return 'EUR';
  if (/درهم/i.test(t)) return 'AED';
  return t.toUpperCase();
};

function extractFinanceIR(raw: string, language: IRLanguage): IRFinanceLedgerNode | null {
  const s = messyPreprocess(raw);
  const hasFinanceWord = /\b(?:invoice|bill|ledger|discount|tax|vat|npv|net present value|cash ?flows?|subtotal|grand total)\b|فاتورة|خصم|ضريبة|قيمة حالية|تدفقات نقدية|المجموع الفرعي|الإجمالي/i.test(s);
  const lines: Array<{ label: string; qty: string; unitPrice: string }> = [];
  const missing: string[] = [];
  let currency: string | undefined;

  // EN line: "3 widgets at $10.00 each" / "2 chairs for 25 dollars each"
  //          "3 x widget @ 10 USD"
  const lineRes: RegExp[] = [
    new RegExp(String.raw`(?:^|[.;:,]\s*)${NUM}\s+([a-z][a-z ]*?)\s+(?:at|for|@)\s*(\$)?\s*${NUM}\s*(${CUR})?\s*(?:each|per unit|apiece)?(?=[.;,]|$)`, 'gi'),
    new RegExp(String.raw`(?:^|[.;:,]\s*)${NUM}\s*x\s+([a-z][a-z ]*?)\s*@\s*(\$)?\s*${NUM}\s*(${CUR})?(?=[.;,]|$)`, 'gi'),
    // AR line: "3 كراسي بسعر 25 دولار للواحد" / "3 كرسي × 25 ريال"
    new RegExp(String.raw`(?:^|[.;:،]\s*)${NUM}\s+([\u0621-\u064A][\u0621-\u064A ]*?)\s+(?:بسعر|بثمن|x)\s*${NUM}\s*(${CUR})?\s*(?:للواحد|للحبة)?(?=[.;،]|$)`, 'g'),
  ];
  lineRes.forEach((re, reIdx) => {
    for (const m of s.matchAll(re)) {
      const label = canonResourceName(m[2]);
      if (!label || /^(?:discount|tax|vat|total|subtotal)$/.test(label)) continue;
      if (lines.some((l) => l.label === label && l.qty === m[1])) continue;
      // Groups differ EN ($ capture: qty,label,$,price,cur) vs
      // AR (qty,label,price,cur).
      const isArLine = reIdx === 2;
      const price = isArLine ? m[3] : m[4];
      const cur = curCode(isArLine ? m[4] : (m[5] ?? (m[3] === '$' ? '$' : undefined)));
      if (cur) {
        if (currency && currency !== cur) {
          missing.push(`single currency (found ${currency} and ${cur} — distinct currencies are never added)`);
        } else currency = cur;
      }
      lines.push({ label, qty: m[1].replace(/\s+/g, ''), unitPrice: String(price).replace(/\s+/g, '') });
    }
  });
  // Range quantity/price on a line: named missing, never midpointed.
  if (/\b(?:between|from)\s+[\d.]+\s+(?:and|to|-)\s+[\d.]+\s+[a-z]/i.test(s)
    || /بين\s+[\d.]+\s+و\s*[\d.]+/.test(s)) {
    if (hasFinanceWord) missing.push('exact line quantity (a range was given, not an exact quantity)');
  }

  const pctNear = (words: string): string | undefined => {
    const m = s.match(new RegExp(
      String.raw`(?:${words})[^.;]*?${NUM}\s*%|${NUM}\s*%\s*(?:${words})`, 'i'));
    if (!m) return undefined;
    return (m[1] ?? m[2]).replace(/\s+/g, '');
  };
  const discountPercent = pctNear(String.raw`discount|خصم`);
  const taxPercent = pctNear(String.raw`tax|vat|ضريبة`);
  if (/\bdiscount\b|خصم/i.test(s) && discountPercent === undefined
    && !/discount\s*(?:is|=)?\s*\$?[\d.]+/i.test(s)) {
    missing.push('discount rate (discount mentioned without a percentage)');
  }
  if (/\b(?:tax|vat)\b|ضريبة/i.test(s) && taxPercent === undefined
    && !/(?:tax|vat)\s*(?:is|=)?\s*\$?[\d.]+/i.test(s)) {
    missing.push('tax rate (tax mentioned without a percentage)');
  }

  const claimedNear = (words: string): string | undefined => {
    const m = s.match(new RegExp(
      String.raw`(?:${words})\s*(?:is|says|=|:|هو|هي)?\s*(\$)?\s*${NUM}\s*(${CUR})?`, 'i'));
    if (!m) return undefined;
    const cur = curCode(m[3] ?? (m[1] === '$' ? '$' : undefined));
    if (cur && !currency) currency = cur;
    return m[2].replace(/\s+/g, '');
  };
  const claimedSubtotal = claimedNear(String.raw`subtotal|المجموع الفرعي`);
  const claimedTax = taxPercent === undefined
    ? claimedNear(String.raw`tax|vat|الضريبة`) : undefined;
  const claimedDiscount = discountPercent === undefined
    ? claimedNear(String.raw`discount|الخصم`) : undefined;
  const claimedTotal = claimedNear(
    String.raw`grand total|total|الإجمالي|الاجمالي|المجموع الكلي|المجموع`);

  // NPV cashflows: "cash flows -1000, 600, 600" (sequential periods),
  // "600 in year 1", "التدفقات -1000 ثم 600 ثم 600", rate near npv/discount.
  const cashflows: Array<{ period: number; amount: string }> = [];
  let npvPercent: string | undefined;
  const hasNpv = /\bnpv\b|net present value|القيمة الحالية|cash ?flows?|تدفقات/i.test(s);
  if (hasNpv) {
    npvPercent = pctNear(String.raw`npv|discount rate|rate|معدل الخصم|خصم`);
    const seq = s.match(/(?:cash ?flows?|تدفقات(?:\s+نقدية)?)\s*:?\s*([-\d.,\s]+?)(?=[.;]|$)/i);
    if (seq) {
      const amounts = seq[1].split(/[,\s]+/).map((x) => x.trim())
        .filter((x) => /^-?\d+(?:\.\d+)?$/.test(x));
      amounts.forEach((amount, period) => cashflows.push({ period, amount }));
    }
    for (const m of s.matchAll(new RegExp(
      String.raw`${NUM}\s*(?:${CUR})?\s+in year\s+(\d+)`, 'gi'))) {
      const period = Number(m[2]);
      if (!cashflows.some((c) => c.period === period)) {
        cashflows.push({ period, amount: m[1].replace(/\s+/g, '') });
      }
    }
    cashflows.sort((a, b) => a.period - b.period);
    if (cashflows.length === 0) missing.push('cashflow amounts');
    if (npvPercent === undefined) missing.push('NPV discount rate');
  }

  if (!hasFinanceWord && lines.length === 0) return null;
  if (lines.length === 0 && cashflows.length === 0 && !hasNpv) {
    if (/\binvoice\b|فاتورة/i.test(s)) {
      missing.push('invoice line quantities and unit prices');
    } else return null;
  }
  return {
    kind: 'FINANCE_LEDGER', rootAnchor: 'ح-س-ب', currency,
    lines, discountPercent, taxPercent,
    claimedSubtotal, claimedDiscount, claimedTax, claimedTotal,
    cashflows, npvPercent,
    missingQuantities: missing, rawText: raw, language,
  };
}

function extractBeamIR(raw: string, language: IRLanguage): IRBeamSimNode | null {
  const s = messyPreprocess(raw);
  const hasBeam = /\bbeam\b|كمرة|جسر|عارضة/i.test(s);
  if (!hasBeam) return null;
  const missing: string[] = [];
  const support = /\bcantilever\b|fixed[- ]free|كابولي|كانتليفر|مثبت من طرف/i.test(s)
    ? 'cantilever' as const
    : /simply supported|simple support|pin[- ]roller|بسيطة الارتكاز|بسيط الارتكاز|ارتكاز بسيط/i.test(s)
      ? 'simply-supported' as const : undefined;
  if (!support) missing.push('support type (simply-supported or cantilever)');

  const LEN = String.raw`(mm|cm|km|m|meters?|metres?|مم|سم|متر|أمتار|امتار)`;
  const FORCE = String.raw`(kN|MN|N|newtons?|كيلونيوتن|نيوتن)`;
  const lengthMatch = s.match(new RegExp(
    String.raw`(?:span|length|long|طولها|طوله|الطول|البحر)\s*(?:is|of|=|:)?\s*${NUM}\s*${LEN}`, 'i'))
    ?? s.match(new RegExp(String.raw`${NUM}\s*${LEN}\s*(?:span|beam|كمرة)`, 'i'));
  const length = lengthMatch
    ? `${lengthMatch[1].replace(/\s+/g, '')} ${lengthMatch[2]}` : undefined;
  if (!length) missing.push('beam span/length with unit');

  const pointLoads: Array<{ force: string; position?: string }> = [];
  const pointRe = new RegExp(
    String.raw`(?:point load|concentrated load|حمل مركز|حمل نقطي|قوة مركزة)\s*(?:of)?\s*${NUM}\s*${FORCE}([^.;]*)`, 'gi');
  for (const m of s.matchAll(pointRe)) {
    const tail = m[3] ?? '';
    let position: string | undefined;
    const atMatch = tail.match(new RegExp(
      String.raw`(?:at|على بعد|عند)\s*${NUM}\s*${LEN}`, 'i'));
    if (atMatch) position = `${atMatch[1]} ${atMatch[2]}`;
    else if (/midspan|midpoint|center|centre|المنتصف|منتصف/i.test(tail) && length) {
      const lm = length.match(/^([\d./]+)\s*(.+)$/)!;
      position = `${lm[1]}/2 ${lm[2]}`;
    } else if (/\btip\b|free end|الطرف الحر|عند الطرف/i.test(tail) && length) {
      position = length;
    } else if (support === 'cantilever' && /\bend\b/i.test(tail) && length) {
      position = length;
    }
    if (!position) missing.push(`position of point load ${m[1]} ${m[2]}`);
    pointLoads.push({ force: `${m[1].replace(/\s+/g, '')} ${m[2]}`, position });
  }
  // Bare "10 kN at midspan" / "10 kN at 2 m" without the words point load.
  if (pointLoads.length === 0) {
    for (const m of s.matchAll(new RegExp(
      String.raw`${NUM}\s*${FORCE}\s+(?:at|عند)\s+(?:${NUM}\s*${LEN}|(midspan|midpoint|tip|المنتصف|الطرف))`, 'gi'))) {
      let position: string | undefined;
      if (m[3] && m[4]) position = `${m[3]} ${m[4]}`;
      else if (m[5] && length) {
        position = /tip|الطرف/i.test(m[5]) ? length
          : `${length.match(/^([\d./]+)/)![1]}/2 ${length.match(/\s(.+)$/)![1]}`;
      }
      pointLoads.push({ force: `${m[1]} ${m[2]}`, position });
    }
  }

  const udls: Array<{ intensity: string; from?: string; to?: string }> = [];
  const udlRe = new RegExp(
    String.raw`(?:udl|uniformly distributed load|distributed load|حمل موزع|حمل منتظم)\s*(?:of)?\s*${NUM}\s*${FORCE}\s*/\s*${LEN}([^.;]*)`, 'gi');
  for (const m of s.matchAll(udlRe)) {
    const tail = m[4] ?? '';
    const range = tail.match(new RegExp(
      String.raw`(?:from|من)\s*${NUM}\s*${LEN}?\s*(?:to|إلى|الى)\s*${NUM}\s*${LEN}`, 'i'));
    udls.push({
      intensity: `${m[1].replace(/\s+/g, '')} ${m[2]}/${m[3]}`,
      ...(range ? {
        from: `${range[1]} ${range[2] ?? range[4]}`,
        to: `${range[3]} ${range[4]}`,
      } : {}),
    });
  }
  if (pointLoads.length === 0 && udls.length === 0) {
    missing.push('loads (point load and/or UDL with units)');
  }

  let section: IRBeamSimNode['section'];
  const secMatch = s.match(new RegExp(
    String.raw`(?:section|مقطع)\s*(?:is)?\s*${NUM}\s*${LEN}?\s*x\s*${NUM}\s*${LEN}`, 'i'))
    ?? s.match(new RegExp(String.raw`${NUM}\s*${LEN}\s*(?:wide|عرض)\s*(?:x|by|و)\s*${NUM}\s*${LEN}\s*(?:deep|depth|ارتفاع|عمق)`, 'i'));
  if (secMatch) {
    section = {
      width: `${secMatch[1]} ${secMatch[2] ?? secMatch[4]}`,
      height: `${secMatch[3]} ${secMatch[4]}`,
    };
  }
  const eMatch = s.match(new RegExp(
    String.raw`(?:E|youngs modulus|young's modulus|elastic modulus|معامل المرونة)\s*(?:is|=|:)?\s*${NUM}\s*(GPa|MPa|kPa|Pa|جيجاباسكال|ميجاباسكال)`, 'i'));
  const youngsModulus = eMatch ? `${eMatch[1]} ${eMatch[2]}` : undefined;
  const yieldMatch = s.match(new RegExp(
    String.raw`(?:yield(?: stress| strength)?|إجهاد الخضوع|اجهاد الخضوع)\s*(?:is|=|:)?\s*${NUM}\s*(GPa|MPa|kPa|Pa)`, 'i'));
  const wantsStress = /\bstress\b|إجهاد|اجهاد/i.test(s);
  const wantsDeflection = /\bdeflection\b|انحراف|ترخيم/i.test(s);
  if (wantsStress && !section) missing.push('section dimensions (for stress)');
  if (wantsDeflection && !section) missing.push('section dimensions (for deflection)');
  if (wantsDeflection && !youngsModulus) missing.push("Young's modulus E (for deflection)");

  return {
    kind: 'BEAM_SIM', rootAnchor: 'ج-ه-د', support, length,
    pointLoads, udls, section, youngsModulus,
    yieldStress: yieldMatch ? `${yieldMatch[1]} ${yieldMatch[2]}` : undefined,
    missingQuantities: missing, rawText: raw, language,
  };
}

function extractAssignIR(raw: string, language: IRLanguage): IRAssignNode | null {
  const s = messyPreprocess(raw);
  const hasAssign = /\bassign\b|\ball ?different\b|\bno two\b.*\b(?:same|share)\b|تعيين|عيّن|عين|كلها مختلفة|مختلفة كلها/i.test(s)
    || /\b[A-Za-z]\s+in\s*\{[^}]+\}/.test(s);
  if (!hasAssign) return null;
  const missing: string[] = [];
  const variables = new Map<string, Array<string | number>>();
  const constraints: Array<{
    id: string; type: string; vars: string[];
    value?: string | number; values?: Array<string | number>;
  }> = [];
  let cSeq = 0;
  const addConstraint = (
    type: string, vars: string[],
    extra?: { value?: string | number; values?: Array<string | number> },
  ) => constraints.push({ id: `c${++cSeq}`, type, vars, ...extra });
  const parseValueToken = (t: string): string | number => {
    const clean = t.trim().replace(/[.\u060C,;]+$/, '');
    return /^-?\d+(?:\.\d+)?$/.test(clean) ? Number(clean) : clean;
  };
  const splitList = (tail: string): string[] => tail
    .split(/\s*,\s*(?:and\s+)?|\s+and\s+|\s*،\s*|\s+و(?=[\u0621-\u064A0-9])|\s+و\s+/)
    .map((x) => x.trim().replace(/^(?:and|و)\s+/i, '').replace(/[.!?؟]+$/, '').trim())
    .filter(Boolean);

  // Explicit domains: "A in {1,2}; B in {2,3}" / "A: 1 or 2"
  for (const m of s.matchAll(/\b([A-Za-z][\w-]*)\s+in\s*\{([^}]+)\}/g)) {
    variables.set(m[1], splitList(m[2].replace(/\s+or\s+/gi, ',')).map(parseValueToken));
  }
  // "Assign A, B, C to slots 1, 2, 3" / "عيّن أ، ب، ج إلى الخانات 1،2،3"
  const assignMatch = s.match(
    /(?:assign|عيّن|عين|تعيين)\s+(.+?)\s+(?:to|into|إلى|الى)\s+(?:the\s+)?(?:slots?|shifts?|values?|rooms?|days?|الخانات|الورديات|القيم|الغرف)?\s*:?\s*(.+?)(?=\s+(?:where|such that|subject to|with constraints?)\b|\s+(?:حيث|بشرط)(?:\s|$)|[.;]|$)/i);
  if (assignMatch && variables.size === 0) {
    const varNames = splitList(assignMatch[1])
      .map((v) => v.replace(/^(?:each|كل)\s+/i, '').trim()).filter(Boolean);
    const domain = splitList(assignMatch[2]).map(parseValueToken);
    if (varNames.length >= 2 && domain.length >= 1) {
      for (const v of varNames) variables.set(v, [...domain]);
    }
  }
  if (variables.size === 0) {
    missing.push('variables and their finite domains');
    return {
      kind: 'ASSIGN_CSP', rootAnchor: 'ع-ي-ن', variables: [], constraints: [],
      missingQuantities: missing, rawText: raw, language,
    };
  }
  const varNames = [...variables.keys()];
  const knownVar = (name: string): string | undefined =>
    varNames.find((v) => v.toLowerCase() === name.trim().toLowerCase());

  if (/\ball ?different\b|\bno two\b[^.;]*\b(?:same|share)\b|كلها مختلفة|مختلفة كلها|لا يتشارك/i.test(s)) {
    addConstraint('allDifferent', varNames);
  }
  // Constraint clauses: whole sentences PLUS the tail after
  // where/such that/subject to/حيث/بشرط split on , ; ، and "and", so
  // comma-separated constraints are never silently dropped.
  const constraintClauses = [...spineSentences(s)];
  const whereTail = s.match(
    /(?:\bwhere\b|\bsuch that\b|\bsubject to\b|\bwith constraints?\b|حيث|بشرط)\s*:?\s*([^.;]+)/i);
  if (whereTail) {
    for (const clause of whereTail[1].split(/\s*[,;،]\s*(?:and\s+)?|\s+and\s+/i)) {
      const c = clause.trim().replace(/^(?:and|و)\s+/i, '').trim();
      if (c) constraintClauses.push(c);
    }
  }
  const seenConstraints = new Set<string>();
  const addUnique = (
    type: string, vars: string[],
    extra?: { value?: string | number; values?: Array<string | number> },
  ) => {
    const key = JSON.stringify([type, vars, extra?.value ?? null, extra?.values ?? null]);
    if (seenConstraints.has(key)) return;
    seenConstraints.add(key);
    addConstraint(type, vars, extra);
  };
  for (const sent of constraintClauses) {
    let m: RegExpMatchArray | null;
    if ((m = sent.match(/^([A-Za-z][\w-]*|[\u0621-\u064A]+)\s+(?:is\s+)?(?:not|never|cannot be|can't be|ليست|ليس|لا تكون|لا يكون)\s+(.+)$/i))) {
      const v = knownVar(m[1]);
      const other = knownVar(m[2].trim());
      if (v && other) addUnique('notEqual', [v, other]);
      else if (v) addUnique('notIn', [v], { values: splitList(m[2]).map(parseValueToken) });
      continue;
    }
    if ((m = sent.match(/^([A-Za-z][\w-]*|[\u0621-\u064A]+)\s+(?:before|قبل)\s+([A-Za-z][\w-]*|[\u0621-\u064A]+)$/i))) {
      const a = knownVar(m[1]), b = knownVar(m[2]);
      if (a && b) addUnique('before', [a, b]);
      continue;
    }
    if ((m = sent.match(/^([A-Za-z][\w-]*|[\u0621-\u064A]+)\s+(?:after|بعد)\s+([A-Za-z][\w-]*|[\u0621-\u064A]+)$/i))) {
      const a = knownVar(m[1]), b = knownVar(m[2]);
      if (a && b) addUnique('after', [a, b]);
      continue;
    }
    if ((m = sent.match(/^([A-Za-z][\w-]*|[\u0621-\u064A]+)\s*(?:!=|≠)\s*([A-Za-z][\w-]*|[\u0621-\u064A]+)$/))) {
      const a = knownVar(m[1]), b = knownVar(m[2]);
      if (a && b) addUnique('notEqual', [a, b]);
      continue;
    }
    if ((m = sent.match(/^([A-Za-z][\w-]*|[\u0621-\u064A]+)\s+(?:can be|may be|is either|يمكن أن تكون|يمكن ان تكون)\s+(.+)$/i))) {
      const v = knownVar(m[1]);
      if (v) {
        addUnique('in', [v], {
          values: splitList(m[2].replace(/\s+or\s+/gi, ',')).map(parseValueToken),
        });
      }
      continue;
    }
    if ((m = sent.match(/^([A-Za-z][\w-]*|[\u0621-\u064A]+)\s*(==|=|\bis\b|هي|هو)\s*([-\w\u0621-\u064A.]+)$/i))) {
      const v = knownVar(m[1]);
      const other = knownVar(m[3]);
      if (v && other && (m[2] === '=' || m[2] === '==')) {
        addUnique('equal', [v, other]);
      } else if (v && !/^(?:not|before|after)$/i.test(m[3])) {
        addUnique('fixed', [v], { value: parseValueToken(m[3]) });
      }
    }
  }
  return {
    kind: 'ASSIGN_CSP', rootAnchor: 'ع-ي-ن',
    variables: varNames.map((id) => ({ id, domain: variables.get(id)! })),
    constraints, missingQuantities: missing, rawText: raw, language,
  };
}

function extractQuantityClaimsIR(
  raw: string, language: IRLanguage,
): IRQuantityClaimsNode | null {
  const messy = parseMessyQuantityClaims(raw, 'spine-intake', 'USER');
  if (!messy.messy || messy.claims.length === 0) return null;
  // Only claim the turn when the prose is genuinely quantity-led:
  // 2+ claims, or one claim plus a named missing quantity.
  if (messy.claims.length < 2 && messy.missingQuantities.length === 0) return null;
  return {
    kind: 'QUANTITY_CLAIMS', rootAnchor: 'ق-د-ر',
    claims: messy.claims.map((c) => ({
      entity: c.entity, attr: c.attr, value: c.value,
      low: c.low, high: c.high, unit: c.unit, raw: c.raw,
    })),
    missingQuantities: messy.missingQuantities,
    rawText: raw, language,
  };
}

/** Single-spine intake: multi-sentence structured problems compile here,
 *  inside the existing normalizer — no parallel router. */
function extractSpineIntakeIR(raw: string, language: IRLanguage): MizanIR | null {
  return extractMultiSourceIR(raw, language)
    ?? extractFinanceIR(raw, language)
    ?? extractBeamIR(raw, language)
    ?? extractAssignIR(raw, language)
    ?? extractLpIR(raw, language)
    ?? extractNestIR(raw, language)
    ?? extractCpmIR(raw, language)
    ?? extractQuantityClaimsIR(raw, language);
}

export function normalizeToMizanIR(
  rawInput: string,
  corpus: LexiconCorpus,
  discourseEntities: readonly DiscourseEntityCandidate[] = [],
  learnedLexicon: readonly LearnedLexicalEntry[] = [],
  learnedSkills: readonly LearnedLambdaSkill[] = []
): MizanIR | null {
  const trimmed = normalizeArabicIndicDigitsForIR(rawInput.trim());
  if (!trimmed) return null;
  if (trimmed.toLowerCase() === '/sleep') {
    return {
      kind: 'SLEEP_COMPRESS',
      rawText: trimmed,
      language: 'en',
    };
  }
  if (trimmed.startsWith('/')) return null;

  const language = toIRLanguage(trimmed);
  const tokens = tokenizeForIR(trimmed);
  if (tokens.length === 0) return null;

  // 0. Single-spine intake: open-ended multi-sentence LP / CPM / nest /
  //    multi-source problems compile into structured MizanIR here and
  //    execute in unifiedSpine — before the multi-sentence guard below
  //    yields ordinary discourse paragraphs to sequential execution.
  const spineIntakeIR = extractSpineIntakeIR(trimmed, language);
  if (spineIntakeIR) return spineIntakeIR;

  // 1. Multi-clause quantitative word problems (before arithmetic so "60 km/h" isn't split)
  const wordProb = extractWordProblemIR(tokens, trimmed, language, discourseEntities);
  if (wordProb) return wordProb;

  // 1A. Compositional verbal algebra word problems without '=' signs (EN & AR)
  const verbalAlgIR = extractVerbalAlgebraIR(tokens, trimmed, language);
  if (verbalAlgIR) return verbalAlgIR;

  // Multi-sentence paragraph guard: never swallow a multi-sentence discourse paragraph
  // (e.g. "Birds normally fly. Penguins are birds that do not fly. Pingu is a penguin. Does Pingu fly?")
  // into a single-sentence IR/CCG/Lambda parse — yield to sequential paragraph execution!
  const isMultiSentence = hasMultipleSentences(trimmed);

  // 1A-LAMBDA. Phase 1 & 2 Compositional Lambda-Logic Programs, Counting/Sequence Pipelines,
  //            Number Theory, User-Defined Skills, and DreamCoder Wake-Sleep Templates
  if (!isMultiSentence) {
    const lambdaIntent = parseNaturalToLambdaIR(trimmed, language, learnedSkills);
    if (lambdaIntent) {
      if (lambdaIntent.kind === 'SLEEP_COMPRESS') {
        return {
          kind: 'SLEEP_COMPRESS',
          rawText: trimmed,
          language,
        };
      }
      if (lambdaIntent.kind === 'SKILL_LIST') {
        return {
          kind: 'SKILL_LIST',
          rawText: trimmed,
          language,
        };
      }
      if (lambdaIntent.kind === 'SKILL_DEF') {
        return {
          kind: 'SKILL_DEF',
          name: lambdaIntent.name,
          params: lambdaIntent.params,
          bodyProgram: lambdaIntent.bodyProgram,
          rawText: trimmed,
          language,
        };
      }
      return {
        kind: 'LAMBDA_PROGRAM',
        programText: lambdaIntent.programText,
        matchedTemplateId: lambdaIntent.matchedTemplateId,
        rawText: trimmed,
        language,
      };
    }
  }

  // 1B. Exact symbolic algebraic equations (single-var, N×N linear systems, stateful constraints)
  const eqIR = extractEquationIR(tokens, trimmed, language);
  if (eqIR) return eqIR;

  if (isMultiSentence) return null;

  // 1C. Standalone algebraic variable query ("What is x?", "Find x", "ما قيمة x؟")
  const algVarQueryIR = extractAlgebraVarQueryIR(tokens, trimmed, language);
  if (algVarQueryIR) return algVarQueryIR;

  // 1D. Cross-Entity Comparative / Superlative Queries & Unit-Aware Scientific Formula Composition (EN & AR)
  const sciComputeIR = parseScientificComputeQueryIR(trimmed, language);
  if (sciComputeIR) return sciComputeIR;

  const entCompareIR = parseEntityCompareQueryIR(trimmed, language);
  if (entCompareIR) return entCompareIR;

  // 1E. Declarative attribute fact: "The height of the mast is 14.5 m."
  const attrOfFactIR = extractAttrOfFactIR(trimmed, language);
  if (attrOfFactIR) return attrOfFactIR;

  // 2A. Combinatorial Multi-Variable Relational (Conjunctive/Disjunctive), Formula Laws, Attribute-Threshold, Numeric Attribute Facts & Defeasible Rules
  const combRuleIR = parseCombinatorialRuleOrRelationIR(trimmed, language, 'RULES_AND_ATTR');
  if (combRuleIR) return combRuleIR;

  // 2B. Formal exact arithmetic expressions (independent of natural wrapper phrasing)
  const mathIR = extractMathIR(tokens, trimmed, language);
  if (mathIR) return mathIR;

  // 3. Universal quantifier rules with comparative restrictors
  const ruleIR = parseComparativeUniversalRuleIR(tokens, trimmed, language);
  if (ruleIR) return ruleIR;

  // 4. Grounded assertions with comparative restrictors
  const factIR = parseComparativeFactIR(tokens, trimmed, language);
  if (factIR) return factIR;

  // 5. Queries (copula unary/type queries and Arabic verbal Horn queries)
  const queryIR = parseQueryIR(tokens, trimmed, language, corpus, discourseEntities);
  if (queryIR) return queryIR;

  // 5B. Attribute-Threshold Queries & English 2-Place Relational Facts/Queries
  const combRelQueryIR = parseCombinatorialRuleOrRelationIR(
    trimmed,
    language,
    'ATTR_AND_REL_QUERIES'
  );
  if (combRelQueryIR) return combRelQueryIR;

  // 6. Morphology-Driven Lexicalized CCG/ACCG Compositional Parser
  //    (defeasible defaults, taxonomy+exception relative clauses, numeric attributes, WHY/action queries)
  const ccgIR = parseCompositionalCCGToIR(trimmed, corpus, learnedLexicon);
  if (ccgIR) return ccgIR;

  // 7. Combinatorial Relational Fallback (Arabic relational queries/facts & singular negated action facts)
  const combFallbackIR = parseCombinatorialRuleOrRelationIR(
    trimmed,
    language,
    'RELATIONS_FALLBACK'
  );
  if (combFallbackIR) return combFallbackIR;

  return null;
}
