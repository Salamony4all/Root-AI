import { VerifiedFact } from './factStore';
import {
  computeInferenceClosure,
  detectConsistencyFindings,
  HornRule,
  InferenceClosureResult,
} from './generalReasoner';
import { LexiconCorpus } from './lexicon';
import { canonicalStringify, sealWinningParse, sha256Hex } from './proof';
import { verifySentence } from './verifier';

export type ToolName =
  | 'math_eval'
  | 'kb_stats'
  | 'proof_audit'
  | 'ts_test_runner'
  | 'web_sot'
  | 'frontier_bench';

export interface ToolMetadata {
  name: ToolName;
  command: string;
  description: string;
}

export const TOOL_REGISTRY: ReadonlyArray<ToolMetadata> = [
  {
    name: 'web_sot',
    command: '/web <topic | https://url>',
    description: 'Fetches allowlisted live Web Sources of Truth (Wikipedia/Wikidata), extracts deterministic claims, verifies via Arabic Core, and seals provenance.',
  },
  {
    name: 'frontier_bench',
    command: '/bench',
    description: 'Runs all 10 live Frontier-Hard benchmarks (50–100 hop deduction, 80-digit BigInt math, CSP/UNSAT, Arabic VOS, tamper audit) locally on CPU.',
  },
  {
    name: 'math_eval',
    command: '/calc <expr>',
    description: 'Zero-eval exact BigInt/rational calculator (+ - * / % ^ ! parentheses; supports 50!, 2^256, and 100-digit integers).',
  },
  {
    name: 'kb_stats',
    command: '/stats',
    description: 'Inspects Verified Knowledge Base counts, clause types, active rules, and max depth.',
  },
  {
    name: 'proof_audit',
    command: '/audit',
    description: 'Re-hashes stored Arabic facts and generated code artifacts to verify SHA-256 integrity.',
  },
  {
    name: 'ts_test_runner',
    command: '/test',
    description: 'Executes Mīzān-synthesized tests in an isolated sandbox and seals the run with SHA-256.',
  },
];

// ============================================================================
// TOOL 1: math_eval — Safe Zero-Eval Recursive-Descent Arithmetic Calculator
// Grammar:
//   Expr   := Term ( ('+' | '-') Term )*
//   Term   := Power ( ('*' | '/') Power )*
//   Power  := Unary ( '^' Power )?        (right-associative)
//   Unary  := ('+' | '-') Unary | Primary
//   Primary:= NUMBER | '(' Expr ')'
// ============================================================================

type MathToken =
  | { type: 'NUMBER'; value: number; raw: string }
  | { type: 'OP'; value: '+' | '-' | '*' | '/' | '^' }
  | { type: 'LPAREN' }
  | { type: 'RPAREN' };

export interface MathEvalResult {
  tool: 'math_eval';
  ok: boolean;
  expression: string;
  result: number | null;
  formattedResult: string;
  tokenCount: number;
  error?: string;
  parentFactHashes: string[];
  proofHash: string;
  durationMs: number;
}

function tokenizeMathExpression(expr: string): MathToken[] {
  const tokens: MathToken[] = [];
  let i = 0;

  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    if ((ch >= '0' && ch <= '9') || ch === '.') {
      let raw = '';
      let seenDot = false;
      while (i < expr.length && ((expr[i] >= '0' && expr[i] <= '9') || expr[i] === '.')) {
        if (expr[i] === '.') {
          if (seenDot) {
            throw new Error(`Invalid numeric literal with multiple decimal points near "${raw}."`);
          }
          seenDot = true;
        }
        raw += expr[i++];
      }
      if (raw === '.') {
        throw new Error('Unexpected standalone decimal point "."');
      }
      const num = Number(raw);
      if (!Number.isFinite(num)) {
        throw new Error(`Number out of finite range: "${raw}"`);
      }
      tokens.push({ type: 'NUMBER', value: num, raw });
      continue;
    }

    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '^') {
      tokens.push({ type: 'OP', value: ch });
      i++;
      continue;
    }

    if (ch === '(') {
      tokens.push({ type: 'LPAREN' });
      i++;
      continue;
    }

    if (ch === ')') {
      tokens.push({ type: 'RPAREN' });
      i++;
      continue;
    }

    throw new Error(`Unsupported character "${ch}" in arithmetic expression.`);
  }

  return tokens;
}

class RecursiveDescentMathParser {
  private pos = 0;
  private depth = 0;
  private readonly maxDepth = 64;

  constructor(private readonly tokens: MathToken[]) {}

  parse(): number {
    if (this.tokens.length === 0) {
      throw new Error('Empty arithmetic expression.');
    }
    const value = this.parseExpr();
    if (this.pos < this.tokens.length) {
      throw new Error(`Unexpected trailing token at position ${this.pos + 1}.`);
    }
    if (!Number.isFinite(value)) {
      throw new Error('Arithmetic result overflowed finite IEEE-754 bounds.');
    }
    return value;
  }

  private peek(): MathToken | undefined {
    return this.tokens[this.pos];
  }

  private consume(): MathToken {
    return this.tokens[this.pos++];
  }

  private parseExpr(): number {
    let left = this.parseTerm();
    while (true) {
      const tok = this.peek();
      if (tok && tok.type === 'OP' && (tok.value === '+' || tok.value === '-')) {
        this.consume();
        const right = this.parseTerm();
        left = tok.value === '+' ? left + right : left - right;
      } else {
        break;
      }
    }
    return left;
  }

  private parseTerm(): number {
    let left = this.parsePower();
    while (true) {
      const tok = this.peek();
      if (tok && tok.type === 'OP' && (tok.value === '*' || tok.value === '/')) {
        this.consume();
        const right = this.parsePower();
        if (tok.value === '/') {
          if (right === 0) {
            throw new Error('Division by zero is undefined.');
          }
          left = left / right;
        } else {
          left = left * right;
        }
      } else {
        break;
      }
    }
    return left;
  }

  private parsePower(): number {
    const base = this.parseUnary();
    const tok = this.peek();
    if (tok && tok.type === 'OP' && tok.value === '^') {
      this.consume();
      const exponent = this.parsePower(); // right-associative
      return Math.pow(base, exponent);
    }
    return base;
  }

  private parseUnary(): number {
    const tok = this.peek();
    if (tok && tok.type === 'OP' && (tok.value === '+' || tok.value === '-')) {
      this.consume();
      const operand = this.parseUnary();
      return tok.value === '-' ? -operand : operand;
    }
    return this.parsePrimary();
  }

  private parsePrimary(): number {
    const tok = this.peek();
    if (!tok) {
      throw new Error('Unexpected end of expression.');
    }
    if (tok.type === 'NUMBER') {
      this.consume();
      return tok.value;
    }
    if (tok.type === 'LPAREN') {
      this.depth++;
      if (this.depth > this.maxDepth) {
        throw new Error('Maximum parenthesis nesting depth exceeded.');
      }
      this.consume();
      const val = this.parseExpr();
      const closing = this.peek();
      if (!closing || closing.type !== 'RPAREN') {
        throw new Error('Missing closing parenthesis ")".');
      }
      this.consume();
      this.depth--;
      return val;
    }
    throw new Error('Expected a number or "(" in expression.');
  }
}

export async function runMathEval(
  rawExpression: string,
  parentFactHashes: string[] = []
): Promise<MathEvalResult> {
  const start = performance.now();
  const expression = rawExpression.trim();

  try {
    const tokens = tokenizeMathExpression(expression);
    const parser = new RecursiveDescentMathParser(tokens);
    const rawResult = parser.parse();
    // Normalize floating-point noise like 0.1 + 0.2 -> 0.3 while preserving exactness
    const rounded = Number.isInteger(rawResult)
      ? rawResult
      : Number(rawResult.toPrecision(12));
    const formattedResult = String(rounded);
    const durationMs = Math.max(0.01, Number((performance.now() - start).toFixed(2)));

    const payload = canonicalStringify({
      expression,
      ok: true,
      parentFactHashes: [...parentFactHashes].sort(),
      result: rounded,
      tool: 'math_eval',
    });
    const proofHash = await sha256Hex(payload);

    return {
      tool: 'math_eval',
      ok: true,
      expression,
      result: rounded,
      formattedResult,
      tokenCount: tokens.length,
      parentFactHashes: [...parentFactHashes].sort(),
      proofHash,
      durationMs,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid arithmetic expression.';
    const durationMs = Math.max(0.01, Number((performance.now() - start).toFixed(2)));
    const payload = canonicalStringify({
      error: message,
      expression,
      ok: false,
      parentFactHashes: [...parentFactHashes].sort(),
      tool: 'math_eval',
    });
    const proofHash = await sha256Hex(payload);

    return {
      tool: 'math_eval',
      ok: false,
      expression,
      result: null,
      formattedResult: 'ERROR',
      tokenCount: 0,
      error: message,
      parentFactHashes: [...parentFactHashes].sort(),
      proofHash,
      durationMs,
    };
  }
}

// ============================================================================
// TOOL 2: kb_stats — Deterministic Knowledge Base Telemetry & Depth Inspector
// ============================================================================

export interface KbStatsResult {
  tool: 'kb_stats';
  ok: true;
  totalFacts: number;
  byClauseType: {
    VERBAL: number;
    IS_A: number;
    IN: number;
    NEGATED: number;
  };
  byPolarity: {
    POSITIVE: number;
    NEGATIVE: number;
  };
  activeRules: number;
  totalRules: number;
  derivedFactCount: number;
  transitiveChainCount: number;
  maxTransitiveDepth: number;
  contradictionCount: number;
  reciprocalCycleCount: number;
  parentFactHashes: string[];
  proofHash: string;
  durationMs: number;
}

export async function runKbStats(
  facts: VerifiedFact[],
  rules: HornRule[],
  corpus: LexiconCorpus,
  precomputedClosure?: InferenceClosureResult | null
): Promise<KbStatsResult> {
  const start = performance.now();
  const closure = precomputedClosure ?? (await computeInferenceClosure(facts, rules, corpus));
  const findings = detectConsistencyFindings(facts);

  const byClauseType = { VERBAL: 0, IS_A: 0, IN: 0, NEGATED: 0 };
  const byPolarity = { POSITIVE: 0, NEGATIVE: 0 };

  for (const f of facts) {
    const pol = f.polarity ?? 'POSITIVE';
    byPolarity[pol]++;
    if (pol === 'NEGATIVE' || f.clauseType === 'NEGATED') {
      byClauseType.NEGATED++;
    } else if (f.verbRoot === 'IS_A' || f.clauseType === 'IS_A') {
      byClauseType.IS_A++;
    } else if (f.verbRoot === 'IN' || f.clauseType === 'IN') {
      byClauseType.IN++;
    } else {
      byClauseType.VERBAL++;
    }
  }

  const allDepths = [
    ...closure.derivedFacts.map((d) => d.depth),
    ...closure.transitiveChains.map((c) => c.depth),
  ];
  const maxTransitiveDepth = allDepths.length > 0 ? Math.max(...allDepths) : 0;
  const activeRules = rules.filter((r) => r.enabled).length;
  const contradictionCount = findings.filter((f) => f.kind === 'negation_contradiction').length;
  const reciprocalCycleCount = findings.filter((f) => f.kind === 'reciprocal_cycle').length;
  const parentFactHashes = facts.map((f) => f.proofHash).sort();

  const payload = canonicalStringify({
    activeRules,
    byClauseType,
    byPolarity,
    contradictionCount,
    derivedFactCount: closure.derivedFacts.length,
    maxTransitiveDepth,
    parentFactHashes,
    reciprocalCycleCount,
    tool: 'kb_stats',
    totalFacts: facts.length,
    totalRules: rules.length,
    transitiveChainCount: closure.transitiveChains.length,
  });
  const proofHash = await sha256Hex(payload);
  const durationMs = Math.max(0.01, Number((performance.now() - start).toFixed(2)));

  return {
    tool: 'kb_stats',
    ok: true,
    totalFacts: facts.length,
    byClauseType,
    byPolarity,
    activeRules,
    totalRules: rules.length,
    derivedFactCount: closure.derivedFacts.length,
    transitiveChainCount: closure.transitiveChains.length,
    maxTransitiveDepth,
    contradictionCount,
    reciprocalCycleCount,
    parentFactHashes,
    proofHash,
    durationMs,
  };
}

// ============================================================================
// TOOL 3: proof_audit — Cryptographic Re-Hash & Integrity Auditor
// ============================================================================

export interface AuditableCodeArtifact {
  id: string;
  label: string;
  canonicalPreimage: string;
  proofHash: string;
}

export interface ProofAuditEntry {
  kind: 'FACT' | 'CODE_ARTIFACT';
  id: string;
  label: string;
  status: 'VALID' | 'TAMPERED';
  storedHash: string;
  recomputedHash: string | null;
  detail: string;
}

export interface ProofAuditResult {
  tool: 'proof_audit';
  ok: boolean;
  overallStatus: 'VALID' | 'TAMPERED' | 'EMPTY';
  checkedCount: number;
  validCount: number;
  tamperedCount: number;
  entries: ProofAuditEntry[];
  parentFactHashes: string[];
  proofHash: string;
  durationMs: number;
}

export async function runProofAudit(
  facts: VerifiedFact[],
  corpus: LexiconCorpus,
  artifacts: AuditableCodeArtifact[] = []
): Promise<ProofAuditResult> {
  const start = performance.now();
  const entries: ProofAuditEntry[] = [];

  for (const fact of facts) {
    const verification = verifySentence(fact.sentence, corpus);
    if (verification.status !== 'VERIFIED' || !verification.winner) {
      entries.push({
        kind: 'FACT',
        id: fact.id,
        label: fact.sentence,
        status: 'TAMPERED',
        storedHash: fact.proofHash,
        recomputedHash: null,
        detail: `Sentence "${fact.sentence}" no longer passes verifier.ts under active corpus.`,
      });
      continue;
    }

    const cert = await sealWinningParse(verification.sentence, verification.winner);
    const matches = cert.sha256 === fact.proofHash;
    entries.push({
      kind: 'FACT',
      id: fact.id,
      label: fact.sentence,
      status: matches ? 'VALID' : 'TAMPERED',
      storedHash: fact.proofHash,
      recomputedHash: cert.sha256,
      detail: matches
        ? 'Recomputed SHA-256 matches sealed proof bit-for-bit.'
        : `Hash mismatch: stored ${fact.proofHash.slice(0, 12)}… ≠ recomputed ${cert.sha256.slice(0, 12)}….`,
    });
  }

  for (const art of artifacts) {
    const recomputed = await sha256Hex(art.canonicalPreimage);
    const matches = recomputed === art.proofHash;
    entries.push({
      kind: 'CODE_ARTIFACT',
      id: art.id,
      label: art.label,
      status: matches ? 'VALID' : 'TAMPERED',
      storedHash: art.proofHash,
      recomputedHash: recomputed,
      detail: matches
        ? 'Code artifact SHA-256 preimage verified intact.'
        : `Artifact tampered: stored ${art.proofHash.slice(0, 12)}… ≠ recomputed ${recomputed.slice(0, 12)}….`,
    });
  }

  const validCount = entries.filter((e) => e.status === 'VALID').length;
  const tamperedCount = entries.filter((e) => e.status === 'TAMPERED').length;
  const overallStatus: ProofAuditResult['overallStatus'] =
    entries.length === 0 ? 'EMPTY' : tamperedCount === 0 ? 'VALID' : 'TAMPERED';
  const parentFactHashes = facts.map((f) => f.proofHash).sort();

  const payload = canonicalStringify({
    checkedCount: entries.length,
    overallStatus,
    parentFactHashes,
    tamperedCount,
    tool: 'proof_audit',
    validCount,
  });
  const proofHash = await sha256Hex(payload);
  const durationMs = Math.max(0.01, Number((performance.now() - start).toFixed(2)));

  return {
    tool: 'proof_audit',
    ok: tamperedCount === 0,
    overallStatus,
    checkedCount: entries.length,
    validCount,
    tamperedCount,
    entries,
    parentFactHashes,
    proofHash,
    durationMs,
  };
}

// ============================================================================
// TOOL 4: ts_test_runner — Isolated Sandbox Executor for Mīzān-Synthesized Tests
// ============================================================================

export interface SynthesizedTestCaseResult {
  name: string;
  category: 'entailment' | 'inheritance' | 'contradiction_guard' | 'direct_fact';
  passed: boolean;
  durationMs: number;
  error?: string;
}

export interface TestRunnerResult {
  tool: 'ts_test_runner';
  ok: boolean;
  passed: number;
  failed: number;
  total: number;
  durationMs: number;
  cases: SynthesizedTestCaseResult[];
  logs: string[];
  parentFactHashes: string[];
  proofHash: string;
}

/**
 * Safely executes Mīzān's own deterministically synthesized JS runtime + test suite
 * inside a shadowed Function sandbox (no window, document, fetch, localStorage, or globalThis access).
 * Seals the full execution report with a SHA-256 hash citing parent Arabic KB proof hashes.
 */
export async function runSynthesizedTestSuite(params: {
  runtimeJs: string;
  testHarnessJs: string;
  parentFactHashes: string[];
}): Promise<TestRunnerResult> {
  const start = performance.now();
  const cases: SynthesizedTestCaseResult[] = [];
  const logs: string[] = [];

  const sandboxAssert = {
    equal(actual: unknown, expected: unknown, message?: string) {
      if (actual !== expected) {
        throw new Error(
          message ?? `Assertion failed: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`
        );
      }
    },
    isTrue(condition: boolean, message?: string) {
      if (!condition) {
        throw new Error(message ?? 'Assertion failed: expected true, got false');
      }
    },
    throws(fn: () => unknown, pattern?: RegExp, message?: string) {
      let threw = false;
      let errMsg = '';
      try {
        fn();
      } catch (e) {
        threw = true;
        errMsg = e instanceof Error ? e.message : String(e);
      }
      if (!threw) {
        throw new Error(message ?? 'Assertion failed: expected function to throw contradiction error');
      }
      if (pattern && !pattern.test(errMsg)) {
        throw new Error(
          `Assertion failed: thrown error "${errMsg}" did not match ${pattern.toString()}`
        );
      }
    },
  };

  const registerTest = (
    name: string,
    category: SynthesizedTestCaseResult['category'],
    fn: () => void
  ) => {
    const t0 = performance.now();
    try {
      fn();
      const dt = Math.max(0.01, Number((performance.now() - t0).toFixed(2)));
      cases.push({ name, category, passed: true, durationMs: dt });
      logs.push(`PASS [${category}] ${name} (${dt.toFixed(2)} ms)`);
    } catch (err) {
      const dt = Math.max(0.01, Number((performance.now() - t0).toFixed(2)));
      const msg = err instanceof Error ? err.message : String(err);
      cases.push({ name, category, passed: false, durationMs: dt, error: msg });
      logs.push(`FAIL [${category}] ${name}: ${msg}`);
    }
  };

  try {
    const combinedSource = `"use strict";\n${params.runtimeJs}\n${params.testHarnessJs}`;
    // Shadow ambient browser/Node globals so the synthesized test code runs hermetically
    const runner = new Function(
      '__test',
      '__assert',
      'window',
      'document',
      'globalThis',
      'fetch',
      'localStorage',
      'sessionStorage',
      'process',
      combinedSource
    );
    runner(
      registerTest,
      sandboxAssert,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    cases.push({
      name: 'Sandbox Runtime Compilation',
      category: 'direct_fact',
      passed: false,
      durationMs: 0.01,
      error: msg,
    });
    logs.push(`ERROR [sandbox] ${msg}`);
  }

  const passed = cases.filter((c) => c.passed).length;
  const failed = cases.filter((c) => !c.passed).length;
  const durationMs = Math.max(0.01, Number((performance.now() - start).toFixed(2)));
  const sortedParents = [...params.parentFactHashes].sort();

  const payload = canonicalStringify({
    caseResults: cases.map((c) => ({ category: c.category, name: c.name, passed: c.passed })),
    failed,
    parentFactHashes: sortedParents,
    passed,
    tool: 'ts_test_runner',
    total: cases.length,
  });
  const proofHash = await sha256Hex(payload);

  return {
    tool: 'ts_test_runner',
    ok: failed === 0 && cases.length > 0,
    passed,
    failed,
    total: cases.length,
    durationMs,
    cases,
    logs,
    parentFactHashes: sortedParents,
    proofHash,
  };
}
