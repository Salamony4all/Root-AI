/**
 * Mīzān Craft Legs — Isolated Server-Side JavaScript VM Sandbox & Safe PDF Stream Inflater
 *
 * Security invariants:
 * - Zero child_process / shell execution.
 * - Node vm.createContext with null-prototype sandbox and V8 codeGeneration: { strings: false, wasm: false }
 *   so Function/eval/WebAssembly escape vectors are disabled at the V8 engine level.
 * - Pre-execution static denylist blocking host escape patterns.
 * - Hard CPU timeout (1200ms), code length cap (16 KB), stdout/result size caps (16 KB).
 * - Decompression-bomb-safe PDF FlateDecode stream inflation (256 KB maxOutputLength per stream).
 */

import vm from 'node:vm';
import zlib from 'node:zlib';
import { computeServerSha256 } from './webSotGuard';

const MAX_CODE_CHARS = 16_384;
const MAX_STDOUT_LINES = 64;
const MAX_OUTPUT_CHARS = 16_384;
const EXEC_TIMEOUT_MS = 1_200;

const BLOCKED_SANDBOX_PATTERNS: ReadonlyArray<{ pattern: RegExp; reason: string }> = [
  { pattern: /\bprocess\b/, reason: 'Direct access to host "process" is forbidden in the Craft sandbox.' },
  { pattern: /\brequire\s*\(/, reason: 'Dynamic module loading via require() is forbidden in the Craft sandbox.' },
  { pattern: /\bimport\s*\(/, reason: 'Dynamic import() is forbidden in the Craft sandbox.' },
  { pattern: /\bchild_process\b/, reason: 'Shell or child_process references are forbidden in the Craft sandbox.' },
  { pattern: /\bglobalThis\b|\bglobal\b/, reason: 'Host global references are forbidden in the Craft sandbox.' },
  { pattern: /\b__proto__\b|\bsetPrototypeOf\b/, reason: 'Prototype mutation is forbidden in the Craft sandbox.' },
  { pattern: /\bconstructor\s*\.\s*constructor\b|\[\s*['"]constructor['"]\s*\]/, reason: 'Constructor chain escapes are blocked in the Craft sandbox.' },
  { pattern: /\bFunction\s*\(/, reason: 'Dynamic Function() construction is disabled in the Craft sandbox.' },
  { pattern: /\beval\s*\(/, reason: 'eval() is disabled in the Craft sandbox.' },
  { pattern: /\bProxy\b|\bReflect\b/, reason: 'Meta-programming proxies are disabled in the Craft sandbox.' },
];

export interface IsolatedExecOutcome {
  ok: boolean;
  stdout: string[];
  resultPreview: string;
  durationMs: number;
  sha256: string;
  error?: string;
}

function safeFormatValue(val: unknown): string {
  if (val === undefined) return 'undefined';
  if (val === null) return 'null';
  if (typeof val === 'string') return val.slice(0, 4000);
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  try {
    return JSON.stringify(val, null, 2).slice(0, 4000);
  } catch {
    return String(val).slice(0, 4000);
  }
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

  for (const rule of BLOCKED_SANDBOX_PATTERNS) {
    if (rule.pattern.test(code)) {
      return {
        ok: false,
        stdout: [],
        resultPreview: '',
        durationMs: Number((performance.now() - started).toFixed(2)),
        sha256: computeServerSha256(`blocked:${rule.reason}`),
        error: rule.reason,
      };
    }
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

  const sandbox = Object.create(null) as Record<string, unknown>;
  sandbox.console = Object.freeze({
    log: captureLog,
    info: captureLog,
    warn: captureLog,
    error: captureLog,
  });
  sandbox.INPUT = safeInput;
  sandbox.Math = Math;
  sandbox.JSON = JSON;
  sandbox.Date = Date;
  sandbox.Array = Array;
  sandbox.Object = Object;
  sandbox.String = String;
  sandbox.Number = Number;
  sandbox.Boolean = Boolean;
  sandbox.RegExp = RegExp;
  sandbox.Map = Map;
  sandbox.Set = Set;
  sandbox.Uint8Array = Uint8Array;
  sandbox.Int32Array = Int32Array;
  sandbox.Float64Array = Float64Array;
  sandbox.parseInt = parseInt;
  sandbox.parseFloat = parseFloat;
  sandbox.isNaN = isNaN;
  sandbox.isFinite = isFinite;

  const context = vm.createContext(sandbox, {
    name: 'mizan-craft-sandbox',
    codeGeneration: { strings: false, wasm: false },
  });

  try {
    const script = new vm.Script(`"use strict";\n${code}`, {
      filename: 'craft-sandbox.js',
    });
    const rawResult = script.runInContext(context, {
      timeout: EXEC_TIMEOUT_MS,
      displayErrors: true,
    });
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
