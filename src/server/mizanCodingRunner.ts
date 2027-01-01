import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { compileSpec } from '../engine/specCompiler';
import {
  adaptExistingRepo,
  compileSystem,
  emitProjectTree,
  type AdaptedRepo,
  type EmittedFile,
} from '../engine/systemCompiler';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WORKSPACE_ROOT = path.resolve(__dirname, '../..');

const MAX_SPEC_CHARS = 64_000;
const MAX_EXISTING_FILES = 32;
const MAX_TOTAL_BYTES = 256_000;
const MAX_CONCURRENT_RUNS = 2;
const TSC_TIMEOUT_MS = 12_000;
const TEST_TIMEOUT_MS = 8_000;

let activeRuns = 0;

export type LiveVerifyRequest =
  | { kind: 'system'; spec: string }
  | { kind: 'spec'; spec: string }
  | { kind: 'adapt'; existingFiles: EmittedFile[]; rulesSpec: string };

export interface LiveTestCaseResult {
  name: string;
  ok: boolean;
}

export interface LiveVerifyReport {
  ok: boolean;
  verified: boolean;
  stage: 'validation' | 'audit' | 'compile' | 'test' | 'complete';
  passed: number;
  failed: number;
  total: number;
  durationMs: number;
  fileCount: number;
  tests: LiveTestCaseResult[];
  compilerErrors?: string;
  error?: string;
}

/** Rejects path traversal, absolute paths, backslashes, and control characters. */
export function validateSafeRelativePath(rawPath: string): string | null {
  if (typeof rawPath !== 'string' || !rawPath.trim() || rawPath.length > 240) return null;
  if (rawPath.includes('\0') || rawPath.includes('\\') || path.isAbsolute(rawPath)) return null;
  const normalized = path.posix.normalize(rawPath).replace(/^\.\//, '');
  if (!normalized || normalized === '.' || normalized === '..' || normalized.startsWith('../')) {
    return null;
  }
  const segments = normalized.split('/');
  if (segments.some((s) => !s || s === '.' || s === '..')) return null;
  return normalized;
}

/** Parse Node TAP test reporter output into individual test outcomes and counts. */
export function parseTapOutput(tap: string): {
  passed: number;
  failed: number;
  tests: LiveTestCaseResult[];
} {
  const tests: LiveTestCaseResult[] = [];
  for (const line of tap.split('\n')) {
    const m = line.match(/^(ok|not ok)\s+\d+\s+-\s+(.+)$/);
    if (m) {
      tests.push({ ok: m[1] === 'ok', name: m[2].trim() });
    }
  }
  const passMatch = tap.match(/^# pass (\d+)/m);
  const failMatch = tap.match(/^# fail (\d+)/m);
  const passed = passMatch ? Number(passMatch[1]) : tests.filter((t) => t.ok).length;
  const failed = failMatch ? Number(failMatch[1]) : tests.filter((t) => !t.ok).length;
  return { passed, failed, tests };
}

function buildSanitizedEnv(): NodeJS.ProcessEnv {
  return {
    PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin',
    NODE_ENV: 'test',
    LANG: 'C.UTF-8',
  };
}

export function sanitizeExistingFilesInput(
  raw: unknown
): { ok: true; files: EmittedFile[] } | { ok: false; error: string } {
  if (!Array.isArray(raw)) return { ok: false, error: 'existingFiles must be an array.' };
  if (raw.length > MAX_EXISTING_FILES) {
    return { ok: false, error: `At most ${MAX_EXISTING_FILES} existing files are allowed.` };
  }
  let totalBytes = 0;
  const files: EmittedFile[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') {
      return { ok: false, error: 'Each file entry must be an object with path and content.' };
    }
    const rec = item as Record<string, unknown>;
    const safePath = validateSafeRelativePath(typeof rec.path === 'string' ? rec.path : '');
    const content = typeof rec.content === 'string' ? rec.content : null;
    if (!safePath || content === null) {
      return { ok: false, error: 'Invalid file path or content in existingFiles.' };
    }
    totalBytes += Buffer.byteLength(content, 'utf8');
    if (totalBytes > MAX_TOTAL_BYTES) {
      return { ok: false, error: 'Total schema payload exceeds 256 KB limit.' };
    }
    files.push({ path: safePath, content });
  }
  return { ok: true, files };
}

/** Deterministic server-side repo adaptation (no code execution). */
export function runAdaptExistingRepo(
  existingFiles: EmittedFile[],
  rulesSpec: string
): AdaptedRepo {
  return adaptExistingRepo(existingFiles, rulesSpec);
}

/**
 * Compile a spec or adapted repo strictly through Mīzān's deterministic compiler
 * on the server, materialize its pure generated TS files in an isolated temp dir,
 * run `tsc --strict` and `node --test`, and always clean up the temp dir.
 */
export async function runLiveSystemVerification(
  req: LiveVerifyRequest
): Promise<LiveVerifyReport> {
  const startedAt = Date.now();
  const elapsed = () => Date.now() - startedAt;

  if (activeRuns >= MAX_CONCURRENT_RUNS) {
    return {
      ok: false,
      verified: false,
      stage: 'validation',
      passed: 0,
      failed: 0,
      total: 0,
      durationMs: elapsed(),
      fileCount: 0,
      tests: [],
      error: 'Another live verification is currently running. Try again in a moment.',
    };
  }

  let filesToVerify: EmittedFile[] = [];
  let testEntrypoints: string[] = [];

  if (req.kind === 'system') {
    if (typeof req.spec !== 'string' || !req.spec.trim() || req.spec.length > MAX_SPEC_CHARS) {
      return {
        ok: false,
        verified: false,
        stage: 'validation',
        passed: 0,
        failed: 0,
        total: 0,
        durationMs: elapsed(),
        fileCount: 0,
        tests: [],
        error: 'Provide a non-empty system spec within the size limit.',
      };
    }
    const compiled = compileSystem(req.spec);
    if (!compiled.ir || compiled.audit.contradictions.length > 0) {
      return {
        ok: false,
        verified: false,
        stage: 'audit',
        passed: 0,
        failed: 0,
        total: 0,
        durationMs: elapsed(),
        fileCount: compiled.files.length,
        tests: [],
        error:
          compiled.error ??
          `Spec has ${compiled.audit.contradictions.length} contradiction(s): ${compiled.audit.contradictions.map((c) => c.detail).join('; ')}`,
      };
    }
    filesToVerify = compiled.files;
    testEntrypoints = ['dist/tests/unit.test.js', 'dist/tests/workflows.test.js'];
  } else if (req.kind === 'spec') {
    if (typeof req.spec !== 'string' || !req.spec.trim() || req.spec.length > MAX_SPEC_CHARS) {
      return {
        ok: false,
        verified: false,
        stage: 'validation',
        passed: 0,
        failed: 0,
        total: 0,
        durationMs: elapsed(),
        fileCount: 0,
        tests: [],
        error: 'Provide a non-empty spec within the size limit.',
      };
    }
    const compiled = compileSpec(req.spec);
    if (!compiled.ir || compiled.audit.contradictions.length > 0) {
      return {
        ok: false,
        verified: false,
        stage: 'audit',
        passed: 0,
        failed: 0,
        total: 0,
        durationMs: elapsed(),
        fileCount: 0,
        tests: [],
        error:
          compiled.error ??
          `Spec has ${compiled.audit.contradictions.length} contradiction(s): ${compiled.audit.contradictions.map((c) => c.detail).join('; ')}`,
      };
    }
    filesToVerify = [
      { path: 'spec.ts', content: compiled.code },
      { path: 'spec.test.ts', content: compiled.tests },
    ];
    testEntrypoints = ['dist/spec.test.js'];
  } else if (req.kind === 'adapt') {
    if (
      typeof req.rulesSpec !== 'string' ||
      !req.rulesSpec.trim() ||
      req.rulesSpec.length > MAX_SPEC_CHARS
    ) {
      return {
        ok: false,
        verified: false,
        stage: 'validation',
        passed: 0,
        failed: 0,
        total: 0,
        durationMs: elapsed(),
        fileCount: 0,
        tests: [],
        error: 'Provide non-empty behavioral rules to verify the adapted system.',
      };
    }
    const sanitized = sanitizeExistingFilesInput(req.existingFiles);
    if (!sanitized.ok) {
      return {
        ok: false,
        verified: false,
        stage: 'validation',
        passed: 0,
        failed: 0,
        total: 0,
        durationMs: elapsed(),
        fileCount: 0,
        tests: [],
        error: sanitized.error,
      };
    }
    const adapted = adaptExistingRepo(sanitized.files, req.rulesSpec);
    if (!adapted.ir || adapted.audit.contradictions.length > 0) {
      return {
        ok: false,
        verified: false,
        stage: 'audit',
        passed: 0,
        failed: 0,
        total: 0,
        durationMs: elapsed(),
        fileCount: adapted.files.length,
        tests: [],
        error:
          adapted.error ??
          `Adapted system has ${adapted.audit.contradictions.length} contradiction(s): ${adapted.audit.contradictions.map((c) => c.detail).join('; ')}`,
      };
    }
    // Execute strictly Mīzān-emitted pure TypeScript files (never executing untrusted user .ts files)
    filesToVerify = emitProjectTree(adapted.ir);
    testEntrypoints = ['dist/tests/unit.test.js', 'dist/tests/workflows.test.js'];
  } else {
    return {
      ok: false,
      verified: false,
      stage: 'validation',
      passed: 0,
      failed: 0,
      total: 0,
      durationMs: elapsed(),
      fileCount: 0,
      tests: [],
      error: 'Unsupported verification kind.',
    };
  }

  activeRuns += 1;
  let tempDir: string | null = null;
  try {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mizan-live-'));
    const tsPaths: string[] = [];

    for (const file of filesToVerify) {
      const safeRel = validateSafeRelativePath(file.path);
      if (!safeRel) continue;
      const targetPath = path.resolve(tempDir, safeRel);
      if (!targetPath.startsWith(tempDir + path.sep)) {
        throw new Error(`Unsafe generated file path rejected: ${file.path}`);
      }
      await fs.mkdir(path.dirname(targetPath), { recursive: true });
      await fs.writeFile(targetPath, file.content, 'utf8');
      if (safeRel.endsWith('.ts')) {
        tsPaths.push(safeRel);
      }
    }

    const tscBin = path.resolve(WORKSPACE_ROOT, 'node_modules/.bin/tsc');
    const typeRoots = path.resolve(WORKSPACE_ROOT, 'node_modules/@types');

    try {
      await execFileAsync(
        tscBin,
        [
          '--ignoreConfig',
          '--strict',
          '--target',
          'es2022',
          '--module',
          'nodenext',
          '--moduleResolution',
          'nodenext',
          '--types',
          'node',
          '--typeRoots',
          typeRoots,
          '--outDir',
          'dist',
          '--rootDir',
          '.',
          ...tsPaths,
        ],
        {
          cwd: tempDir,
          timeout: TSC_TIMEOUT_MS,
          maxBuffer: 1024 * 1024,
          env: buildSanitizedEnv(),
        }
      );
    } catch (err: unknown) {
      const execErr = err as { stdout?: string; stderr?: string; message?: string };
      const compilerErrors = String(execErr.stdout || execErr.stderr || execErr.message || 'tsc failed').slice(0, 2000);
      return {
        ok: false,
        verified: false,
        stage: 'compile',
        passed: 0,
        failed: 0,
        total: 0,
        durationMs: elapsed(),
        fileCount: filesToVerify.length,
        tests: [],
        compilerErrors,
        error: 'TypeScript strict compilation failed.',
      };
    }

    let tapOut = '';
    let testFailed = false;
    try {
      const run = await execFileAsync(
        process.execPath,
        ['--test', '--test-reporter=tap', ...testEntrypoints],
        {
          cwd: tempDir,
          timeout: TEST_TIMEOUT_MS,
          maxBuffer: 1024 * 1024,
          env: buildSanitizedEnv(),
        }
      );
      tapOut = run.stdout;
    } catch (err: unknown) {
      testFailed = true;
      const execErr = err as { stdout?: string; stderr?: string; message?: string };
      tapOut = String(execErr.stdout || execErr.stderr || execErr.message || '');
    }

    const parsed = parseTapOutput(tapOut);
    const total = parsed.passed + parsed.failed;
    const allGreen = !testFailed && parsed.failed === 0 && parsed.passed > 0;

    return {
      ok: allGreen,
      verified: allGreen,
      stage: allGreen ? 'complete' : 'test',
      passed: parsed.passed,
      failed: parsed.failed,
      total,
      durationMs: elapsed(),
      fileCount: filesToVerify.length,
      tests: parsed.tests.slice(0, 80),
      ...(allGreen ? {} : { error: `${parsed.failed || 1} generated test(s) failed.` }),
    };
  } finally {
    activeRuns = Math.max(0, activeRuns - 1);
    if (tempDir) {
      await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
    }
  }
}
