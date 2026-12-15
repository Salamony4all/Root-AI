/**
 * Mīzān Craft Legs — Pure AST-Interpreted JavaScript Subset Sandbox & Safe PDF Stream Inflater
 *
 * Security invariants:
 * - Zero `node:vm`, zero `eval`, zero `Function()`, zero `child_process`.
 * - Pure TypeScript lexer, recursive-descent parser, and tree-walking interpreter with
 *   null-prototype objects and closures; host prototypes (Object, Array, Function) are NEVER exposed.
 * - Structural blocks on `constructor`, `__proto__`, `prototype`, `process`, `require`, `import`,
 *   `global`, `globalThis`, `Function`, `eval`, `Proxy`, `Reflect`, and `this` (including runtime
 *   string-concatenated computed lookups like `Object['con'+'structor']`).
 * - Hard step cap (200,000 steps), call depth cap (64), CPU timeout (1200ms), code length cap (16 KB),
 *   and stdout/result size caps (16 KB).
 * - Decompression-bomb-safe PDF FlateDecode stream inflation (256 KB maxOutputLength per stream).
 */

import zlib from 'node:zlib';
import { computeServerSha256 } from './webSotGuard';

const MAX_CODE_CHARS = 16_384;
const MAX_STDOUT_LINES = 64;
const MAX_OUTPUT_CHARS = 16_384;
const EXEC_TIMEOUT_MS = 1_200;
const MAX_EXEC_STEPS = 200_000;
const MAX_CALL_DEPTH = 64;
const MAX_COLLECTION_ITEMS = 10_000;

const BLOCKED_IDENTIFIERS = new Set([
  'process',
  'require',
  'import',
  'child_process',
  'globalThis',
  'global',
  'Function',
  'eval',
  'Proxy',
  'Reflect',
  'vm',
  'Buffer',
  'Deno',
  'Bun',
  'window',
  'self',
  'this',
]);

const BLOCKED_PROPERTY_NAMES = new Set([
  'constructor',
  '__proto__',
  'prototype',
  '__defineGetter__',
  '__defineSetter__',
  '__lookupGetter__',
  '__lookupSetter__',
]);

export interface IsolatedExecOutcome {
  ok: boolean;
  stdout: string[];
  resultPreview: string;
  durationMs: number;
  sha256: string;
  error?: string;
}

class SandboxSecurityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SandboxSecurityError';
  }
}

class SandboxRuntimeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SandboxRuntimeError';
  }
}

// ============================================================================
// SAFE VALUE REPRESENTATION (ZERO HOST PROTOTYPE EXPOSURE)
// ============================================================================

interface SandboxFunction {
  readonly __mizanFn: true;
  readonly name: string;
  readonly params: string[];
  readonly body: Stmt[] | Expr;
  readonly env: EnvFrame;
}

interface SandboxBuiltinFn {
  readonly __mizanBuiltin: true;
  readonly name: string;
  readonly invoke: (args: unknown[], thisArg?: unknown) => unknown;
}

interface SandboxObject {
  readonly __mizanObj: true;
  readonly props: Map<string, unknown>;
}

function isSandboxFn(v: unknown): v is SandboxFunction {
  return Boolean(v && typeof v === 'object' && (v as SandboxFunction).__mizanFn === true);
}

function isSandboxBuiltin(v: unknown): v is SandboxBuiltinFn {
  return Boolean(v && typeof v === 'object' && (v as SandboxBuiltinFn).__mizanBuiltin === true);
}

function isSandboxObj(v: unknown): v is SandboxObject {
  return Boolean(v && typeof v === 'object' && (v as SandboxObject).__mizanObj === true);
}

function makeSandboxObj(entries?: Iterable<[string, unknown]>): SandboxObject {
  const props = new Map<string, unknown>();
  if (entries) {
    for (const [k, v] of entries) {
      if (BLOCKED_PROPERTY_NAMES.has(k)) {
        throw new SandboxSecurityError(`Blocked property name "${k}" in isolated sandbox.`);
      }
      props.set(k, v);
    }
  }
  return { __mizanObj: true, props };
}

function makeBuiltin(name: string, invoke: (args: unknown[], thisArg?: unknown) => unknown): SandboxBuiltinFn {
  return { __mizanBuiltin: true, name, invoke };
}

function toPrintablePlain(val: unknown, depth = 0): unknown {
  if (depth > 16) return '[MaxDepth]';
  if (val === null || val === undefined) return val;
  if (typeof val === 'number' || typeof val === 'boolean' || typeof val === 'string') return val;
  if (Array.isArray(val)) return val.map((item) => toPrintablePlain(item, depth + 1));
  if (isSandboxObj(val)) {
    const out = Object.create(null) as Record<string, unknown>;
    for (const [k, v] of val.props.entries()) {
      out[k] = toPrintablePlain(v, depth + 1);
    }
    return out;
  }
  if (isSandboxFn(val) || isSandboxBuiltin(val)) {
    return `[Function: ${val.name || 'anonymous'}]`;
  }
  return undefined;
}

function importPlainJson(val: unknown, depth = 0): unknown {
  if (depth > 24) return null;
  if (val === null || val === undefined) return val;
  if (typeof val === 'number' || typeof val === 'boolean' || typeof val === 'string') return val;
  if (Array.isArray(val)) {
    return val.slice(0, MAX_COLLECTION_ITEMS).map((x) => importPlainJson(x, depth + 1));
  }
  if (typeof val === 'object') {
    const out = makeSandboxObj();
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (BLOCKED_PROPERTY_NAMES.has(k)) continue;
      out.props.set(k, importPlainJson(v, depth + 1));
    }
    return out;
  }
  return null;
}

function safeFormatValue(val: unknown): string {
  if (val === undefined) return 'undefined';
  if (val === null) return 'null';
  if (typeof val === 'string') return val.slice(0, 4000);
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  try {
    const plain = toPrintablePlain(val);
    if (plain === undefined) return String(val).slice(0, 4000);
    return JSON.stringify(plain, null, 2).slice(0, 4000);
  } catch {
    return String(val).slice(0, 4000);
  }
}

// ============================================================================
// LEXER
// ============================================================================

type TokenKind =
  | 'num'
  | 'str'
  | 'tmpl'
  | 'ident'
  | 'kw'
  | 'op'
  | 'punc'
  | 'eof';

interface Token {
  kind: TokenKind;
  value: string;
}

const KEYWORDS = new Set([
  'const',
  'let',
  'var',
  'function',
  'return',
  'if',
  'else',
  'for',
  'of',
  'while',
  'break',
  'continue',
  'true',
  'false',
  'null',
  'undefined',
  'typeof',
  'try',
  'catch',
  'throw',
  'new',
]);

const MULTI_OPS = [
  '===', '!==', '>>>', '...',
  '==', '!=', '<=', '>=', '&&', '||', '??', '=>', '**', '++', '--', '+=', '-=', '*=', '/=', '%=',
];

function tokenize(src: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const len = src.length;

  const readString = (quote: string): string => {
    i++; // skip opening quote
    let out = '';
    while (i < len) {
      const ch = src[i];
      if (ch === '\\') {
        i++;
        if (i >= len) throw new SandboxRuntimeError('Unterminated string escape.');
        const esc = src[i++];
        if (esc === 'n') out += '\n';
        else if (esc === 'r') out += '\r';
        else if (esc === 't') out += '\t';
        else if (esc === '\\') out += '\\';
        else if (esc === '\'' || esc === '"' || esc === '`') out += esc;
        else if (esc === 'u') {
          const hex = src.slice(i, i + 4);
          if (!/^[0-9a-fA-F]{4}$/.test(hex)) throw new SandboxRuntimeError('Invalid unicode escape.');
          out += String.fromCharCode(parseInt(hex, 16));
          i += 4;
        } else {
          out += esc;
        }
        continue;
      }
      if (ch === quote) {
        i++;
        return out;
      }
      out += ch;
      i++;
    }
    throw new SandboxRuntimeError('Unterminated string literal.');
  };

  while (i < len) {
    const ch = src[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '/' && src[i + 1] === '/') {
      i += 2;
      while (i < len && src[i] !== '\n') i++;
      continue;
    }
    if (ch === '/' && src[i + 1] === '*') {
      i += 2;
      while (i < len && !(src[i] === '*' && src[i + 1] === '/')) i++;
      if (i >= len) throw new SandboxRuntimeError('Unterminated block comment.');
      i += 2;
      continue;
    }

    if (ch === '\'' || ch === '"') {
      tokens.push({ kind: 'str', value: readString(ch) });
      continue;
    }
    if (ch === '`') {
      tokens.push({ kind: 'tmpl', value: readString('`') });
      continue;
    }

    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(src[i + 1] ?? ''))) {
      const start = i;
      if (ch === '0' && (src[i + 1] === 'x' || src[i + 1] === 'X')) {
        i += 2;
        while (i < len && /[0-9a-fA-F_]/.test(src[i])) i++;
      } else {
        while (i < len && /[0-9_]/.test(src[i])) i++;
        if (src[i] === '.' && /[0-9]/.test(src[i + 1] ?? '')) {
          i++;
          while (i < len && /[0-9_]/.test(src[i])) i++;
        }
        if ((src[i] === 'e' || src[i] === 'E') && /[0-9+-]/.test(src[i + 1] ?? '')) {
          i++;
          if (src[i] === '+' || src[i] === '-') i++;
          while (i < len && /[0-9]/.test(src[i])) i++;
        }
      }
      tokens.push({ kind: 'num', value: src.slice(start, i).replace(/_/g, '') });
      continue;
    }

    if (/[A-Za-z_$]/.test(ch)) {
      const start = i;
      i++;
      while (i < len && /[A-Za-z0-9_$]/.test(src[i])) i++;
      const word = src.slice(start, i);
      tokens.push({ kind: KEYWORDS.has(word) ? 'kw' : 'ident', value: word });
      continue;
    }

    let matchedOp: string | null = null;
    for (const op of MULTI_OPS) {
      if (src.startsWith(op, i)) {
        matchedOp = op;
        break;
      }
    }
    if (matchedOp) {
      tokens.push({ kind: matchedOp === '...' ? 'punc' : 'op', value: matchedOp });
      i += matchedOp.length;
      continue;
    }

    if ('+-*/%<>=!&|?:'.includes(ch)) {
      tokens.push({ kind: 'op', value: ch });
      i++;
      continue;
    }

    if ('(){}[];,.'.includes(ch)) {
      tokens.push({ kind: 'punc', value: ch });
      i++;
      continue;
    }

    throw new SandboxRuntimeError(`Unexpected character "${ch}" in sandbox code.`);
  }

  tokens.push({ kind: 'eof', value: '' });
  return tokens;
}

// ============================================================================
// AST TYPES & PARSER
// ============================================================================

type Expr =
  | { type: 'literal'; value: unknown }
  | { type: 'template'; raw: string }
  | { type: 'ident'; name: string }
  | { type: 'array'; items: Array<{ expr: Expr; spread: boolean }> }
  | { type: 'object'; entries: Array<{ key: Expr | string; computed: boolean; value: Expr; spread: boolean }> }
  | { type: 'unary'; op: string; arg: Expr }
  | { type: 'update'; op: '++' | '--'; prefix: boolean; arg: Expr }
  | { type: 'binary'; op: string; left: Expr; right: Expr }
  | { type: 'assign'; op: string; left: Expr; right: Expr }
  | { type: 'ternary'; cond: Expr; thenExpr: Expr; elseExpr: Expr }
  | { type: 'member'; obj: Expr; prop: string | Expr; computed: boolean }
  | { type: 'call'; callee: Expr; args: Array<{ expr: Expr; spread: boolean }> }
  | { type: 'fn'; name: string; params: string[]; body: Stmt[] | Expr };

type Stmt =
  | { type: 'block'; body: Stmt[] }
  | { type: 'var'; kind: 'const' | 'let' | 'var'; name: string; init: Expr | null }
  | { type: 'fnDecl'; name: string; params: string[]; body: Stmt[] }
  | { type: 'if'; cond: Expr; thenBranch: Stmt; elseBranch: Stmt | null }
  | { type: 'while'; cond: Expr; body: Stmt }
  | { type: 'for'; init: Stmt | null; cond: Expr | null; step: Expr | null; body: Stmt }
  | { type: 'forOf'; name: string; iterable: Expr; body: Stmt }
  | { type: 'return'; expr: Expr | null }
  | { type: 'break' }
  | { type: 'continue' }
  | { type: 'throw'; expr: Expr }
  | { type: 'try'; tryBlock: Stmt[]; catchParam: string | null; catchBlock: Stmt[] | null }
  | { type: 'expr'; expr: Expr }
  | { type: 'empty' };

function parseScript(src: string): Stmt[] {
  const tokens = tokenize(src);
  let pos = 0;

  const peek = (offset = 0): Token => tokens[pos + offset] ?? { kind: 'eof', value: '' };
  const next = (): Token => tokens[pos++] ?? { kind: 'eof', value: '' };
  const match = (kind: TokenKind, value?: string): boolean => {
    const t = peek();
    if (t.kind !== kind) return false;
    if (value !== undefined && t.value !== value) return false;
    pos++;
    return true;
  };
  const expect = (kind: TokenKind, value?: string): Token => {
    const t = peek();
    if (t.kind !== kind || (value !== undefined && t.value !== value)) {
      throw new SandboxRuntimeError(`Syntax error near "${t.value || t.kind}", expected "${value ?? kind}".`);
    }
    return next();
  };

  const tryParseArrow = (): Expr | null => {
    const saved = pos;
    try {
      let params: string[] = [];
      if (peek().kind === 'ident' && peek(1).value === '=>') {
        params = [next().value];
        next(); // =>
      } else if (match('punc', '(')) {
        if (!match('punc', ')')) {
          while (true) {
            const p = expect('ident');
            params.push(p.value);
            if (match('punc', ')')) break;
            expect('punc', ',');
          }
        }
        if (!match('op', '=>')) {
          pos = saved;
          return null;
        }
      } else {
        return null;
      }

      if (match('punc', '{')) {
        const body = parseBlockBody();
        return { type: 'fn', name: 'arrow', params, body };
      }
      const exprBody = parseAssignment();
      return { type: 'fn', name: 'arrow', params, body: exprBody };
    } catch {
      pos = saved;
      return null;
    }
  };

  const parsePrimary = (): Expr => {
    const arrow = tryParseArrow();
    if (arrow) return arrow;

    const t = peek();
    if (t.kind === 'num') {
      next();
      return { type: 'literal', value: Number(t.value) };
    }
    if (t.kind === 'str') {
      next();
      return { type: 'literal', value: t.value };
    }
    if (t.kind === 'tmpl') {
      next();
      return { type: 'template', raw: t.value };
    }
    if (t.kind === 'kw') {
      if (t.value === 'true') { next(); return { type: 'literal', value: true }; }
      if (t.value === 'false') { next(); return { type: 'literal', value: false }; }
      if (t.value === 'null') { next(); return { type: 'literal', value: null }; }
      if (t.value === 'undefined') { next(); return { type: 'literal', value: undefined }; }
      if (t.value === 'function') {
        next();
        const fnName = peek().kind === 'ident' ? next().value : 'anonymous';
        expect('punc', '(');
        const params: string[] = [];
        if (!match('punc', ')')) {
          while (true) {
            params.push(expect('ident').value);
            if (match('punc', ')')) break;
            expect('punc', ',');
          }
        }
        expect('punc', '{');
        const body = parseBlockBody();
        return { type: 'fn', name: fnName, params, body };
      }
      if (t.value === 'new') {
        throw new SandboxSecurityError('Constructing arbitrary classes with "new" is disabled in the Craft sandbox.');
      }
    }
    if (t.kind === 'ident') {
      next();
      if (BLOCKED_IDENTIFIERS.has(t.value)) {
        throw new SandboxSecurityError(`Access to "${t.value}" is forbidden in the Craft sandbox.`);
      }
      return { type: 'ident', name: t.value };
    }
    if (match('punc', '(')) {
      const inner = parseExpression();
      expect('punc', ')');
      return inner;
    }
    if (match('punc', '[')) {
      const items: Array<{ expr: Expr; spread: boolean }> = [];
      while (!match('punc', ']')) {
        const spread = match('punc', '...');
        items.push({ expr: parseAssignment(), spread });
        if (!match('punc', ',')) {
          expect('punc', ']');
          break;
        }
      }
      return { type: 'array', items };
    }
    if (match('punc', '{')) {
      const entries: Array<{ key: Expr | string; computed: boolean; value: Expr; spread: boolean }> = [];
      while (!match('punc', '}')) {
        if (match('punc', '...')) {
          entries.push({ key: '', computed: false, value: parseAssignment(), spread: true });
        } else if (match('punc', '[')) {
          const keyExpr = parseExpression();
          expect('punc', ']');
          expect('op', ':');
          entries.push({ key: keyExpr, computed: true, value: parseAssignment(), spread: false });
        } else {
          const kt = next();
          if (kt.kind !== 'ident' && kt.kind !== 'str' && kt.kind !== 'num' && kt.kind !== 'kw') {
            throw new SandboxRuntimeError(`Invalid object key "${kt.value}".`);
          }
          if (match('op', ':')) {
            entries.push({ key: kt.value, computed: false, value: parseAssignment(), spread: false });
          } else {
            entries.push({ key: kt.value, computed: false, value: { type: 'ident', name: kt.value }, spread: false });
          }
        }
        if (!match('punc', ',')) {
          expect('punc', '}');
          break;
        }
      }
      return { type: 'object', entries };
    }

    throw new SandboxRuntimeError(`Unexpected token "${t.value || t.kind}" in expression.`);
  };

  const parsePostfix = (): Expr => {
    let expr = parsePrimary();
    while (true) {
      if (match('punc', '.')) {
        const propTok = next();
        if (propTok.kind !== 'ident' && propTok.kind !== 'kw') {
          throw new SandboxRuntimeError(`Expected property name after ".", got "${propTok.value}".`);
        }
        if (BLOCKED_PROPERTY_NAMES.has(propTok.value)) {
          throw new SandboxSecurityError(`Property "${propTok.value}" is blocked in the Craft sandbox.`);
        }
        expr = { type: 'member', obj: expr, prop: propTok.value, computed: false };
      } else if (match('punc', '[')) {
        const indexExpr = parseExpression();
        expect('punc', ']');
        expr = { type: 'member', obj: expr, prop: indexExpr, computed: true };
      } else if (match('punc', '(')) {
        const args: Array<{ expr: Expr; spread: boolean }> = [];
        while (!match('punc', ')')) {
          const spread = match('punc', '...');
          args.push({ expr: parseAssignment(), spread });
          if (!match('punc', ',')) {
            expect('punc', ')');
            break;
          }
        }
        expr = { type: 'call', callee: expr, args };
      } else if (match('op', '++')) {
        expr = { type: 'update', op: '++', prefix: false, arg: expr };
      } else if (match('op', '--')) {
        expr = { type: 'update', op: '--', prefix: false, arg: expr };
      } else {
        break;
      }
    }
    return expr;
  };

  const parseUnary = (): Expr => {
    if (match('op', '++')) return { type: 'update', op: '++', prefix: true, arg: parseUnary() };
    if (match('op', '--')) return { type: 'update', op: '--', prefix: true, arg: parseUnary() };
    if (match('op', '!') || match('op', '-') || match('op', '+') || match('kw', 'typeof')) {
      const op = tokens[pos - 1].value;
      return { type: 'unary', op, arg: parseUnary() };
    }
    return parsePostfix();
  };

  const PRECEDENCE: Record<string, number> = {
    '??': 2,
    '||': 3,
    '&&': 4,
    '==': 5, '!=': 5, '===': 5, '!==': 5,
    '<': 6, '<=': 6, '>': 6, '>=': 6,
    '+': 7, '-': 7,
    '*': 8, '/': 8, '%': 8,
    '**': 9,
  };

  const parseBinary = (minPrec = 1): Expr => {
    let left = parseUnary();
    while (true) {
      const t = peek();
      const prec = t.kind === 'op' ? PRECEDENCE[t.value] ?? 0 : 0;
      if (prec < minPrec) break;
      const op = next().value;
      const nextMin = op === '**' ? prec : prec + 1;
      const right = parseBinary(nextMin);
      left = { type: 'binary', op, left, right };
    }
    return left;
  };

  const parseTernary = (): Expr => {
    const cond = parseBinary(1);
    if (match('op', '?')) {
      const thenExpr = parseAssignment();
      expect('op', ':');
      const elseExpr = parseAssignment();
      return { type: 'ternary', cond, thenExpr, elseExpr };
    }
    return cond;
  };

  const ASSIGN_OPS = new Set(['=', '+=', '-=', '*=', '/=', '%=']);
  const parseAssignment = (): Expr => {
    const left = parseTernary();
    if (peek().kind === 'op' && ASSIGN_OPS.has(peek().value)) {
      const op = next().value;
      const right = parseAssignment();
      return { type: 'assign', op, left, right };
    }
    return left;
  };

  const parseExpression = (): Expr => parseAssignment();

  const parseBlockBody = (): Stmt[] => {
    const stmts: Stmt[] = [];
    while (!match('punc', '}')) {
      if (peek().kind === 'eof') throw new SandboxRuntimeError('Unexpected end of block.');
      stmts.push(parseStatement());
    }
    return stmts;
  };

  const parseStatement = (): Stmt => {
    if (match('punc', ';')) return { type: 'empty' };
    if (match('punc', '{')) return { type: 'block', body: parseBlockBody() };

    const t = peek();
    if (t.kind === 'kw') {
      if (t.value === 'const' || t.value === 'let' || t.value === 'var') {
        const kind = next().value as 'const' | 'let' | 'var';
        const name = expect('ident').value;
        if (BLOCKED_IDENTIFIERS.has(name)) {
          throw new SandboxSecurityError(`Cannot declare protected identifier "${name}".`);
        }
        const init = match('op', '=') ? parseAssignment() : null;
        match('punc', ';');
        return { type: 'var', kind, name, init };
      }
      if (t.value === 'function') {
        next();
        const name = expect('ident').value;
        expect('punc', '(');
        const params: string[] = [];
        if (!match('punc', ')')) {
          while (true) {
            params.push(expect('ident').value);
            if (match('punc', ')')) break;
            expect('punc', ',');
          }
        }
        expect('punc', '{');
        return { type: 'fnDecl', name, params, body: parseBlockBody() };
      }
      if (t.value === 'if') {
        next();
        expect('punc', '(');
        const cond = parseExpression();
        expect('punc', ')');
        const thenBranch = parseStatement();
        const elseBranch = match('kw', 'else') ? parseStatement() : null;
        return { type: 'if', cond, thenBranch, elseBranch };
      }
      if (t.value === 'while') {
        next();
        expect('punc', '(');
        const cond = parseExpression();
        expect('punc', ')');
        return { type: 'while', cond, body: parseStatement() };
      }
      if (t.value === 'for') {
        next();
        expect('punc', '(');
        // Check `for (const x of expr)` / `for (let x of expr)`
        if (
          (peek().value === 'const' || peek().value === 'let' || peek().value === 'var') &&
          peek(1).kind === 'ident' &&
          peek(2).value === 'of'
        ) {
          next();
          const name = next().value;
          next(); // 'of'
          const iterable = parseExpression();
          expect('punc', ')');
          return { type: 'forOf', name, iterable, body: parseStatement() };
        }
        let init: Stmt | null = null;
        if (!match('punc', ';')) {
          if (peek().value === 'const' || peek().value === 'let' || peek().value === 'var') {
            const kind = next().value as 'const' | 'let' | 'var';
            const name = expect('ident').value;
            const val = match('op', '=') ? parseAssignment() : null;
            init = { type: 'var', kind, name, init: val };
            expect('punc', ';');
          } else {
            init = { type: 'expr', expr: parseExpression() };
            expect('punc', ';');
          }
        }
        const cond = peek().value === ';' ? null : parseExpression();
        expect('punc', ';');
        const step = peek().value === ')' ? null : parseExpression();
        expect('punc', ')');
        return { type: 'for', init, cond, step, body: parseStatement() };
      }
      if (t.value === 'return') {
        next();
        const expr = peek().value === ';' || peek().value === '}' || peek().kind === 'eof' ? null : parseExpression();
        match('punc', ';');
        return { type: 'return', expr };
      }
      if (t.value === 'break') { next(); match('punc', ';'); return { type: 'break' }; }
      if (t.value === 'continue') { next(); match('punc', ';'); return { type: 'continue' }; }
      if (t.value === 'throw') { next(); const expr = parseExpression(); match('punc', ';'); return { type: 'throw', expr }; }
      if (t.value === 'try') {
        next();
        expect('punc', '{');
        const tryBlock = parseBlockBody();
        let catchParam: string | null = null;
        let catchBlock: Stmt[] | null = null;
        if (match('kw', 'catch')) {
          if (match('punc', '(')) {
            catchParam = expect('ident').value;
            expect('punc', ')');
          }
          expect('punc', '{');
          catchBlock = parseBlockBody();
        }
        return { type: 'try', tryBlock, catchParam, catchBlock };
      }
      if (t.value === 'import') {
        throw new SandboxSecurityError('Dynamic or static module imports are forbidden in the Craft sandbox.');
      }
    }

    const expr = parseExpression();
    match('punc', ';');
    return { type: 'expr', expr };
  };

  const program: Stmt[] = [];
  while (peek().kind !== 'eof') {
    program.push(parseStatement());
  }
  return program;
}

// ============================================================================
// INTERPRETER
// ============================================================================

interface Binding {
  value: unknown;
  isConst: boolean;
}

class EnvFrame {
  readonly bindings = new Map<string, Binding>();
  constructor(readonly parent: EnvFrame | null = null) {}

  declare(name: string, value: unknown, isConst: boolean) {
    this.bindings.set(name, { value, isConst });
  }

  get(name: string): unknown {
    if (BLOCKED_IDENTIFIERS.has(name)) {
      throw new SandboxSecurityError(`Access to "${name}" is forbidden in the Craft sandbox.`);
    }
    const local = this.bindings.get(name);
    if (local !== undefined) return local.value;
    if (this.parent) return this.parent.get(name);
    throw new SandboxRuntimeError(`${name} is not defined`);
  }

  set(name: string, value: unknown): unknown {
    if (BLOCKED_IDENTIFIERS.has(name)) {
      throw new SandboxSecurityError(`Cannot assign to "${name}" in the Craft sandbox.`);
    }
    const local = this.bindings.get(name);
    if (local !== undefined) {
      if (local.isConst) throw new SandboxRuntimeError(`Assignment to constant variable "${name}".`);
      local.value = value;
      return value;
    }
    if (this.parent) return this.parent.set(name, value);
    throw new SandboxRuntimeError(`${name} is not defined`);
  }
}

type Signal =
  | { kind: 'none'; value: unknown }
  | { kind: 'return'; value: unknown }
  | { kind: 'break' }
  | { kind: 'continue' };

function executeAst(program: Stmt[], rootEnv: EnvFrame): unknown {
  const deadline = performance.now() + EXEC_TIMEOUT_MS;
  let steps = 0;
  let callDepth = 0;

  const tick = () => {
    steps++;
    if (steps > MAX_EXEC_STEPS) {
      throw new SandboxRuntimeError('Execution exceeded sandbox instruction budget (infinite loop prevented).');
    }
    if ((steps & 511) === 0 && performance.now() > deadline) {
      throw new SandboxRuntimeError('Script execution timed out in the Craft sandbox.');
    }
  };

  const assertSafeProp = (prop: unknown): string => {
    const key = String(prop);
    if (BLOCKED_PROPERTY_NAMES.has(key)) {
      throw new SandboxSecurityError(`Access to property "${key}" is blocked in the Craft sandbox.`);
    }
    return key;
  };

  const invokeCallable = (fn: unknown, args: unknown[], thisArg?: unknown): unknown => {
    if (isSandboxBuiltin(fn)) {
      return fn.invoke(args, thisArg);
    }
    if (isSandboxFn(fn)) {
      if (callDepth >= MAX_CALL_DEPTH) {
        throw new SandboxRuntimeError('Maximum call stack depth exceeded in Craft sandbox.');
      }
      callDepth++;
      try {
        const fnEnv = new EnvFrame(fn.env);
        for (let i = 0; i < fn.params.length; i++) {
          fnEnv.declare(fn.params[i], args[i], false);
        }
        if (Array.isArray(fn.body)) {
          const sig = execBlock(fn.body, fnEnv);
          return sig.kind === 'return' ? sig.value : undefined;
        }
        return evalExpr(fn.body, fnEnv);
      } finally {
        callDepth--;
      }
    }
    throw new SandboxRuntimeError('Attempted to call a non-function value.');
  };

  const getMember = (obj: unknown, propRaw: unknown): unknown => {
    const prop = assertSafeProp(propRaw);
    if (obj === null || obj === undefined) {
      throw new SandboxRuntimeError(`Cannot read properties of ${String(obj)} (reading '${prop}').`);
    }
    if (isSandboxObj(obj)) {
      return obj.props.get(prop);
    }
    if (Array.isArray(obj)) {
      if (prop === 'length') return obj.length;
      if (/^\d+$/.test(prop)) return obj[Number(prop)];
      switch (prop) {
        case 'map':
          return makeBuiltin('map', ([cb]) => obj.map((v, idx) => invokeCallable(cb, [v, idx, obj])));
        case 'filter':
          return makeBuiltin('filter', ([cb]) => obj.filter((v, idx) => Boolean(invokeCallable(cb, [v, idx, obj]))));
        case 'reduce':
          return makeBuiltin('reduce', (args) => {
            const cb = args[0];
            if (args.length >= 2) {
              let acc = args[1];
              for (let idx = 0; idx < obj.length; idx++) acc = invokeCallable(cb, [acc, obj[idx], idx, obj]);
              return acc;
            }
            if (obj.length === 0) throw new SandboxRuntimeError('Reduce of empty array with no initial value.');
            let acc = obj[0];
            for (let idx = 1; idx < obj.length; idx++) acc = invokeCallable(cb, [acc, obj[idx], idx, obj]);
            return acc;
          });
        case 'forEach':
          return makeBuiltin('forEach', ([cb]) => {
            for (let idx = 0; idx < obj.length; idx++) invokeCallable(cb, [obj[idx], idx, obj]);
            return undefined;
          });
        case 'find':
          return makeBuiltin('find', ([cb]) => obj.find((v, idx) => Boolean(invokeCallable(cb, [v, idx, obj]))));
        case 'findIndex':
          return makeBuiltin('findIndex', ([cb]) => obj.findIndex((v, idx) => Boolean(invokeCallable(cb, [v, idx, obj]))));
        case 'some':
          return makeBuiltin('some', ([cb]) => obj.some((v, idx) => Boolean(invokeCallable(cb, [v, idx, obj]))));
        case 'every':
          return makeBuiltin('every', ([cb]) => obj.every((v, idx) => Boolean(invokeCallable(cb, [v, idx, obj]))));
        case 'includes':
          return makeBuiltin('includes', ([v]) => obj.includes(v));
        case 'indexOf':
          return makeBuiltin('indexOf', ([v]) => obj.indexOf(v));
        case 'slice':
          return makeBuiltin('slice', ([s, e]) => obj.slice(s as number | undefined, e as number | undefined));
        case 'join':
          return makeBuiltin('join', ([sep]) => obj.map((x) => String(x)).join(sep === undefined ? ',' : String(sep)));
        case 'concat':
          return makeBuiltin('concat', (args) => obj.concat(...args));
        case 'push':
          return makeBuiltin('push', (args) => {
            if (obj.length + args.length > MAX_COLLECTION_ITEMS) {
              throw new SandboxRuntimeError('Array size exceeds sandbox limit.');
            }
            return obj.push(...args);
          });
        case 'pop':
          return makeBuiltin('pop', () => obj.pop());
        case 'shift':
          return makeBuiltin('shift', () => obj.shift());
        case 'unshift':
          return makeBuiltin('unshift', (args) => obj.unshift(...args));
        case 'reverse':
          return makeBuiltin('reverse', () => obj.reverse());
        case 'sort':
          return makeBuiltin('sort', ([cb]) =>
            cb ? obj.sort((a, b) => Number(invokeCallable(cb, [a, b]))) : obj.sort()
          );
        case 'flat':
          return makeBuiltin('flat', ([d]) => obj.flat(typeof d === 'number' ? d : 1));
        default:
          return undefined;
      }
    }
    if (typeof obj === 'string') {
      if (prop === 'length') return obj.length;
      if (/^\d+$/.test(prop)) return obj[Number(prop)];
      switch (prop) {
        case 'trim': return makeBuiltin('trim', () => obj.trim());
        case 'toLowerCase': return makeBuiltin('toLowerCase', () => obj.toLowerCase());
        case 'toUpperCase': return makeBuiltin('toUpperCase', () => obj.toUpperCase());
        case 'split': return makeBuiltin('split', ([sep]) => obj.split(sep === undefined ? '' : String(sep)));
        case 'slice': return makeBuiltin('slice', ([s, e]) => obj.slice(s as number | undefined, e as number | undefined));
        case 'substring': return makeBuiltin('substring', ([s, e]) => obj.substring(Number(s ?? 0), e as number | undefined));
        case 'includes': return makeBuiltin('includes', ([sub]) => obj.includes(String(sub)));
        case 'startsWith': return makeBuiltin('startsWith', ([sub]) => obj.startsWith(String(sub)));
        case 'endsWith': return makeBuiltin('endsWith', ([sub]) => obj.endsWith(String(sub)));
        case 'indexOf': return makeBuiltin('indexOf', ([sub]) => obj.indexOf(String(sub)));
        case 'replace': return makeBuiltin('replace', ([a, b]) => obj.replace(String(a), String(b)));
        case 'replaceAll': return makeBuiltin('replaceAll', ([a, b]) => obj.split(String(a)).join(String(b)));
        case 'charAt': return makeBuiltin('charAt', ([idx]) => obj.charAt(Number(idx ?? 0)));
        case 'repeat': return makeBuiltin('repeat', ([n]) => obj.repeat(Math.min(1024, Math.max(0, Number(n ?? 0)))));
        case 'padStart': return makeBuiltin('padStart', ([len, ch]) => obj.padStart(Math.min(1024, Number(len ?? 0)), ch === undefined ? undefined : String(ch)));
        case 'padEnd': return makeBuiltin('padEnd', ([len, ch]) => obj.padEnd(Math.min(1024, Number(len ?? 0)), ch === undefined ? undefined : String(ch)));
        default: return undefined;
      }
    }
    return undefined;
  };

  const setMember = (obj: unknown, propRaw: unknown, value: unknown): unknown => {
    const prop = assertSafeProp(propRaw);
    if (isSandboxObj(obj)) {
      if (!obj.props.has(prop) && obj.props.size >= MAX_COLLECTION_ITEMS) {
        throw new SandboxRuntimeError('Object key count exceeds sandbox limit.');
      }
      obj.props.set(prop, value);
      return value;
    }
    if (Array.isArray(obj) && /^\d+$/.test(prop)) {
      const idx = Number(prop);
      if (idx > MAX_COLLECTION_ITEMS) throw new SandboxRuntimeError('Array index exceeds sandbox limit.');
      obj[idx] = value;
      return value;
    }
    throw new SandboxRuntimeError(`Cannot set property "${prop}" on non-object.`);
  };

  const evalTemplate = (raw: string, env: EnvFrame): string => {
    let out = '';
    let idx = 0;
    while (idx < raw.length) {
      if (raw[idx] === '$' && raw[idx + 1] === '{') {
        idx += 2;
        let depth = 1;
        const start = idx;
        while (idx < raw.length && depth > 0) {
          if (raw[idx] === '{') depth++;
          else if (raw[idx] === '}') depth--;
          if (depth > 0) idx++;
        }
        const subSrc = raw.slice(start, idx);
        idx++; // skip closing }
        const subStmts = parseScript(subSrc);
        let subVal: unknown = undefined;
        for (const st of subStmts) {
          const s = execStmt(st, env);
          if (s.kind === 'none') subVal = s.value;
        }
        out += String(subVal);
      } else {
        out += raw[idx++];
      }
    }
    return out;
  };

  const applyBinaryOp = (op: string, a: unknown, b: unknown): unknown => {
    switch (op) {
      case '+':
        if (typeof a === 'string' || typeof b === 'string') return `${String(a)}${String(b)}`;
        return Number(a) + Number(b);
      case '-': return Number(a) - Number(b);
      case '*': return Number(a) * Number(b);
      case '/': return Number(a) / Number(b);
      case '%': return Number(a) % Number(b);
      case '**': return Number(a) ** Number(b);
      case '===': return a === b;
      case '!==': return a !== b;
      case '==': return a == b;
      case '!=': return a != b;
      case '<': return (a as number) < (b as number);
      case '<=': return (a as number) <= (b as number);
      case '>': return (a as number) > (b as number);
      case '>=': return (a as number) >= (b as number);
      default: throw new SandboxRuntimeError(`Unsupported operator "${op}".`);
    }
  };

  const evalExpr = (expr: Expr, env: EnvFrame): unknown => {
    tick();
    switch (expr.type) {
      case 'literal':
        return expr.value;
      case 'template':
        return evalTemplate(expr.raw, env);
      case 'ident':
        return env.get(expr.name);
      case 'array': {
        const out: unknown[] = [];
        for (const item of expr.items) {
          const val = evalExpr(item.expr, env);
          if (item.spread) {
            if (!Array.isArray(val)) throw new SandboxRuntimeError('Spread target must be an array.');
            out.push(...val);
          } else {
            out.push(val);
          }
          if (out.length > MAX_COLLECTION_ITEMS) throw new SandboxRuntimeError('Array size exceeds sandbox limit.');
        }
        return out;
      }
      case 'object': {
        const obj = makeSandboxObj();
        for (const entry of expr.entries) {
          if (entry.spread) {
            const val = evalExpr(entry.value, env);
            if (isSandboxObj(val)) {
              for (const [k, v] of val.props.entries()) obj.props.set(assertSafeProp(k), v);
            }
          } else {
            const key = entry.computed
              ? assertSafeProp(evalExpr(entry.key as Expr, env))
              : assertSafeProp(entry.key as string);
            obj.props.set(key, evalExpr(entry.value, env));
          }
        }
        return obj;
      }
      case 'unary': {
        const v = evalExpr(expr.arg, env);
        if (expr.op === '!') return !v;
        if (expr.op === '-') return -Number(v);
        if (expr.op === '+') return +Number(v);
        if (expr.op === 'typeof') {
          if (isSandboxFn(v) || isSandboxBuiltin(v)) return 'function';
          if (isSandboxObj(v)) return 'object';
          return typeof v;
        }
        throw new SandboxRuntimeError(`Unsupported unary operator "${expr.op}".`);
      }
      case 'update': {
        const delta = expr.op === '++' ? 1 : -1;
        if (expr.arg.type === 'ident') {
          const prev = Number(env.get(expr.arg.name));
          const nextVal = prev + delta;
          env.set(expr.arg.name, nextVal);
          return expr.prefix ? nextVal : prev;
        }
        if (expr.arg.type === 'member') {
          const target = evalExpr(expr.arg.obj, env);
          const propKey = expr.arg.computed ? evalExpr(expr.arg.prop as Expr, env) : expr.arg.prop;
          const prev = Number(getMember(target, propKey));
          const nextVal = prev + delta;
          setMember(target, propKey, nextVal);
          return expr.prefix ? nextVal : prev;
        }
        throw new SandboxRuntimeError('Invalid left-hand side expression in update.');
      }
      case 'binary': {
        if (expr.op === '&&') {
          const l = evalExpr(expr.left, env);
          return l ? evalExpr(expr.right, env) : l;
        }
        if (expr.op === '||') {
          const l = evalExpr(expr.left, env);
          return l ? l : evalExpr(expr.right, env);
        }
        if (expr.op === '??') {
          const l = evalExpr(expr.left, env);
          return l !== null && l !== undefined ? l : evalExpr(expr.right, env);
        }
        return applyBinaryOp(expr.op, evalExpr(expr.left, env), evalExpr(expr.right, env));
      }
      case 'ternary':
        return evalExpr(expr.cond, env)
          ? evalExpr(expr.thenExpr, env)
          : evalExpr(expr.elseExpr, env);
      case 'assign': {
        const val = evalExpr(expr.right, env);
        const computeNew = (cur: unknown) =>
          expr.op === '=' ? val : applyBinaryOp(expr.op[0], cur, val);
        if (expr.left.type === 'ident') {
          const nextVal = expr.op === '=' ? val : computeNew(env.get(expr.left.name));
          return env.set(expr.left.name, nextVal);
        }
        if (expr.left.type === 'member') {
          const target = evalExpr(expr.left.obj, env);
          const propKey = expr.left.computed ? evalExpr(expr.left.prop as Expr, env) : expr.left.prop;
          const nextVal = expr.op === '=' ? val : computeNew(getMember(target, propKey));
          return setMember(target, propKey, nextVal);
        }
        throw new SandboxRuntimeError('Invalid assignment target.');
      }
      case 'member': {
        const target = evalExpr(expr.obj, env);
        const propKey = expr.computed ? evalExpr(expr.prop as Expr, env) : expr.prop;
        return getMember(target, propKey);
      }
      case 'call': {
        let thisArg: unknown = undefined;
        let calleeVal: unknown;
        if (expr.callee.type === 'member') {
          thisArg = evalExpr(expr.callee.obj, env);
          const propKey = expr.callee.computed
            ? evalExpr(expr.callee.prop as Expr, env)
            : expr.callee.prop;
          calleeVal = getMember(thisArg, propKey);
        } else {
          calleeVal = evalExpr(expr.callee, env);
        }
        const args: unknown[] = [];
        for (const a of expr.args) {
          const v = evalExpr(a.expr, env);
          if (a.spread) {
            if (!Array.isArray(v)) throw new SandboxRuntimeError('Spread call argument must be an array.');
            args.push(...v);
          } else {
            args.push(v);
          }
        }
        return invokeCallable(calleeVal, args, thisArg);
      }
      case 'fn':
        return {
          __mizanFn: true,
          name: expr.name,
          params: expr.params,
          body: expr.body,
          env,
        } satisfies SandboxFunction;
    }
  };

  const execBlock = (stmts: Stmt[], env: EnvFrame): Signal => {
    // Hoist function declarations inside block
    for (const s of stmts) {
      if (s.type === 'fnDecl') {
        env.declare(
          s.name,
          { __mizanFn: true, name: s.name, params: s.params, body: s.body, env } satisfies SandboxFunction,
          false
        );
      }
    }
    let lastVal: unknown = undefined;
    for (const s of stmts) {
      if (s.type === 'fnDecl') continue;
      const sig = execStmt(s, env);
      if (sig.kind !== 'none') return sig;
      if (sig.value !== undefined || s.type === 'expr') {
        lastVal = sig.value;
      }
    }
    return { kind: 'none', value: lastVal };
  };

  const execStmt = (stmt: Stmt, env: EnvFrame): Signal => {
    tick();
    switch (stmt.type) {
      case 'empty':
        return { kind: 'none', value: undefined };
      case 'block':
        return execBlock(stmt.body, new EnvFrame(env));
      case 'var': {
        const val = stmt.init ? evalExpr(stmt.init, env) : undefined;
        env.declare(stmt.name, val, stmt.kind === 'const');
        return { kind: 'none', value: undefined };
      }
      case 'fnDecl': {
        env.declare(
          stmt.name,
          { __mizanFn: true, name: stmt.name, params: stmt.params, body: stmt.body, env } satisfies SandboxFunction,
          false
        );
        return { kind: 'none', value: undefined };
      }
      case 'expr':
        return { kind: 'none', value: evalExpr(stmt.expr, env) };
      case 'if': {
        if (evalExpr(stmt.cond, env)) return execStmt(stmt.thenBranch, env);
        if (stmt.elseBranch) return execStmt(stmt.elseBranch, env);
        return { kind: 'none', value: undefined };
      }
      case 'while': {
        while (evalExpr(stmt.cond, env)) {
          tick();
          const sig = execStmt(stmt.body, env);
          if (sig.kind === 'return') return sig;
          if (sig.kind === 'break') break;
        }
        return { kind: 'none', value: undefined };
      }
      case 'for': {
        const loopEnv = new EnvFrame(env);
        if (stmt.init) execStmt(stmt.init, loopEnv);
        while (stmt.cond === null || evalExpr(stmt.cond, loopEnv)) {
          tick();
          const sig = execStmt(stmt.body, loopEnv);
          if (sig.kind === 'return') return sig;
          if (sig.kind === 'break') break;
          if (stmt.step) evalExpr(stmt.step, loopEnv);
        }
        return { kind: 'none', value: undefined };
      }
      case 'forOf': {
        const iter = evalExpr(stmt.iterable, env);
        if (!Array.isArray(iter) && typeof iter !== 'string') {
          throw new SandboxRuntimeError('for..of target is not iterable.');
        }
        for (const item of iter) {
          tick();
          const iterEnv = new EnvFrame(env);
          iterEnv.declare(stmt.name, item, false);
          const sig = execStmt(stmt.body, iterEnv);
          if (sig.kind === 'return') return sig;
          if (sig.kind === 'break') break;
        }
        return { kind: 'none', value: undefined };
      }
      case 'return':
        return { kind: 'return', value: stmt.expr ? evalExpr(stmt.expr, env) : undefined };
      case 'break':
        return { kind: 'break' };
      case 'continue':
        return { kind: 'continue' };
      case 'throw': {
        const v = evalExpr(stmt.expr, env);
        throw new SandboxRuntimeError(safeFormatValue(v));
      }
      case 'try': {
        try {
          return execBlock(stmt.tryBlock, new EnvFrame(env));
        } catch (err) {
          if (err instanceof SandboxSecurityError) throw err;
          if (!stmt.catchBlock) return { kind: 'none', value: undefined };
          const catchEnv = new EnvFrame(env);
          if (stmt.catchParam) {
            catchEnv.declare(
              stmt.catchParam,
              err instanceof Error ? err.message : String(err),
              false
            );
          }
          return execBlock(stmt.catchBlock, catchEnv);
        }
      }
    }
  };

  const finalSig = execBlock(program, rootEnv);
  return finalSig.kind === 'none' || finalSig.kind === 'return' ? finalSig.value : undefined;
}

function buildIsolatedRootEnv(captureLog: (...args: unknown[]) => void, safeInput: unknown): EnvFrame {
  const env = new EnvFrame(null);

  env.declare(
    'console',
    makeSandboxObj([
      ['log', makeBuiltin('log', (args) => { captureLog(...args); return undefined; })],
      ['info', makeBuiltin('info', (args) => { captureLog(...args); return undefined; })],
      ['warn', makeBuiltin('warn', (args) => { captureLog(...args); return undefined; })],
      ['error', makeBuiltin('error', (args) => { captureLog(...args); return undefined; })],
    ]),
    true
  );
  env.declare('INPUT', importPlainJson(safeInput), true);

  env.declare(
    'Math',
    makeSandboxObj([
      ['PI', Math.PI],
      ['E', Math.E],
      ['abs', makeBuiltin('abs', ([x]) => Math.abs(Number(x)))],
      ['floor', makeBuiltin('floor', ([x]) => Math.floor(Number(x)))],
      ['ceil', makeBuiltin('ceil', ([x]) => Math.ceil(Number(x)))],
      ['round', makeBuiltin('round', ([x]) => Math.round(Number(x)))],
      ['trunc', makeBuiltin('trunc', ([x]) => Math.trunc(Number(x)))],
      ['sign', makeBuiltin('sign', ([x]) => Math.sign(Number(x)))],
      ['sqrt', makeBuiltin('sqrt', ([x]) => Math.sqrt(Number(x)))],
      ['pow', makeBuiltin('pow', ([a, b]) => Math.pow(Number(a), Number(b)))],
      ['min', makeBuiltin('min', (args) => Math.min(...args.map(Number)))],
      ['max', makeBuiltin('max', (args) => Math.max(...args.map(Number)))],
      ['sin', makeBuiltin('sin', ([x]) => Math.sin(Number(x)))],
      ['cos', makeBuiltin('cos', ([x]) => Math.cos(Number(x)))],
      ['tan', makeBuiltin('tan', ([x]) => Math.tan(Number(x)))],
      ['log', makeBuiltin('log', ([x]) => Math.log(Number(x)))],
    ]),
    true
  );

  env.declare(
    'JSON',
    makeSandboxObj([
      ['stringify', makeBuiltin('stringify', ([val, _r, space]) =>
        JSON.stringify(toPrintablePlain(val), null, typeof space === 'number' || typeof space === 'string' ? space : undefined)
      )],
      ['parse', makeBuiltin('parse', ([raw]) => importPlainJson(JSON.parse(String(raw))))],
    ]),
    true
  );

  env.declare(
    'Object',
    makeSandboxObj([
      ['keys', makeBuiltin('keys', ([o]) => (isSandboxObj(o) ? Array.from(o.props.keys()) : []))],
      ['values', makeBuiltin('values', ([o]) => (isSandboxObj(o) ? Array.from(o.props.values()) : []))],
      ['entries', makeBuiltin('entries', ([o]) => (isSandboxObj(o) ? Array.from(o.props.entries()) : []))],
      ['fromEntries', makeBuiltin('fromEntries', ([arr]) => {
        const obj = makeSandboxObj();
        if (Array.isArray(arr)) {
          for (const pair of arr) {
            if (Array.isArray(pair) && pair.length >= 2) {
              const key = String(pair[0]);
              if (BLOCKED_PROPERTY_NAMES.has(key)) {
                throw new SandboxSecurityError(`Blocked property name "${key}" in Object.fromEntries.`);
              }
              obj.props.set(key, pair[1]);
            }
          }
        }
        return obj;
      })],
    ]),
    true
  );

  env.declare(
    'Array',
    makeSandboxObj([
      ['isArray', makeBuiltin('isArray', ([v]) => Array.isArray(v))],
      ['from', makeBuiltin('from', ([v]) => (Array.isArray(v) ? [...v] : typeof v === 'string' ? [...v] : []))],
    ]),
    true
  );

  env.declare(
    'Date',
    makeSandboxObj([['now', makeBuiltin('now', () => Date.now())]]),
    true
  );

  env.declare('Number', makeBuiltin('Number', ([x]) => Number(x)), true);
  env.declare('String', makeBuiltin('String', ([x]) => String(x)), true);
  env.declare('Boolean', makeBuiltin('Boolean', ([x]) => Boolean(x)), true);
  env.declare('parseInt', makeBuiltin('parseInt', ([s, r]) => parseInt(String(s), r === undefined ? undefined : Number(r))), true);
  env.declare('parseFloat', makeBuiltin('parseFloat', ([s]) => parseFloat(String(s))), true);
  env.declare('isNaN', makeBuiltin('isNaN', ([x]) => Number.isNaN(Number(x))), true);
  env.declare('isFinite', makeBuiltin('isFinite', ([x]) => Number.isFinite(Number(x))), true);

  return env;
}

export function runIsolatedJsSandbox(rawCode: string, rawInput?: unknown): IsolatedExecOutcome {
  const started = performance.now();
  const code = typeof rawCode === 'string' ? rawCode.trim() : '';

  if (!code) {
    return {
      ok: false,
      stdout: [],
      resultPreview: '',
      durationMs: 0,
      sha256: computeServerSha256('empty'),
      error: 'Provide JavaScript code to execute in the sandbox.',
    };
  }

  if (code.length > MAX_CODE_CHARS) {
    return {
      ok: false,
      stdout: [],
      resultPreview: '',
      durationMs: Number((performance.now() - started).toFixed(2)),
      sha256: computeServerSha256('oversize'),
      error: `Code exceeds sandbox limit (${MAX_CODE_CHARS} characters).`,
    };
  }

  const stdout: string[] = [];
  let totalChars = 0;
  const captureLog = (...args: unknown[]) => {
    if (stdout.length >= MAX_STDOUT_LINES || totalChars >= MAX_OUTPUT_CHARS) return;
    const line = args.map((a) => safeFormatValue(a)).join(' ').slice(0, 1024);
    stdout.push(line);
    totalChars += line.length;
  };

  let safeInput: unknown = null;
  if (rawInput !== undefined) {
    try {
      safeInput = JSON.parse(JSON.stringify(rawInput));
    } catch {
      safeInput = null;
    }
  }

  try {
    // Strip optional strict directive
    const cleanedCode = code.replace(/^["']use strict["'];?\s*/i, '');
    const ast = parseScript(cleanedCode);
    const rootEnv = buildIsolatedRootEnv(captureLog, safeInput);
    const rawResult = executeAst(ast, rootEnv);
    const resultPreview = safeFormatValue(rawResult).slice(0, MAX_OUTPUT_CHARS);
    const durationMs = Number((performance.now() - started).toFixed(2));
    const sha256 = computeServerSha256(JSON.stringify({ ok: true, code, stdout, resultPreview }));
    return {
      ok: true,
      stdout,
      resultPreview,
      durationMs,
      sha256,
    };
  } catch (err) {
    const durationMs = Number((performance.now() - started).toFixed(2));
    const message = err instanceof Error ? err.message : 'Sandbox execution failed.';
    const sha256 = computeServerSha256(JSON.stringify({ ok: false, code, error: message }));
    return {
      ok: false,
      stdout,
      resultPreview: '',
      durationMs,
      sha256,
      error: message,
    };
  }
}

/**
 * Safely decompress FlateDecode PDF content streams with a hard per-stream output cap
 * (prevents decompression bombs) and extract readable BT..ET text lines.
 */
export function extractTextFromCompressedPdf(pdfBytes: Uint8Array): {
  extractedText: string;
  inflatedStreams: number;
} {
  const MAX_STREAM_OUT = 256 * 1024;
  const MAX_STREAMS = 24;
  const latin1 = Buffer.from(pdfBytes).toString('latin1');
  const streamRe = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  const fragments: string[] = [];
  let inflatedStreams = 0;

  let match: RegExpExecArray | null;
  while ((match = streamRe.exec(latin1)) !== null && inflatedStreams < MAX_STREAMS) {
    const streamStr = match[1];
    if (!streamStr || streamStr.length > 512 * 1024) continue;
    const rawBuf = Buffer.from(streamStr, 'latin1');
    let textContent = '';
    try {
      const inflated = zlib.inflateSync(rawBuf, { maxOutputLength: MAX_STREAM_OUT });
      textContent = inflated.toString('latin1');
      inflatedStreams++;
    } catch {
      // Not a zlib stream (could be uncompressed or another filter)
      textContent = streamStr;
    }

    const btRe = /BT([\s\S]{1,20000}?)ET/g;
    let bt: RegExpExecArray | null;
    while ((bt = btRe.exec(textContent)) !== null && fragments.length < 400) {
      const litRe = /\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*(?:Tj|'|")/g;
      let lit: RegExpExecArray | null;
      while ((lit = litRe.exec(bt[1])) !== null) {
        const clean = lit[1]
          .replace(/\\n/g, '\n')
          .replace(/\\r/g, '')
          .replace(/\\([()\\])/g, '$1')
          .trim();
        if (clean) fragments.push(clean);
      }
      const tjRe = /\[([\s\S]*?)\]\s*TJ/g;
      let tj: RegExpExecArray | null;
      while ((tj = tjRe.exec(bt[1])) !== null) {
        const parts: string[] = [];
        const itemRe = /\(([^()\\]*(?:\\.[^()\\]*)*)\)/g;
        let item: RegExpExecArray | null;
        while ((item = itemRe.exec(tj[1])) !== null) {
          parts.push(item[1].replace(/\\([()\\])/g, '$1'));
        }
        const joined = parts.join('').trim();
        if (joined) fragments.push(joined);
      }
    }
  }

  return {
    extractedText: fragments.join('\n').slice(0, 4000),
    inflatedStreams,
  };
}
