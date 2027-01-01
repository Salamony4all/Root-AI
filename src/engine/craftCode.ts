/**
 * Craft Code — real verified code production / structural editing.
 *
 * Pipeline (zero mocks, every verdict from the existing engines):
 *   parseSystem (EN/AR, incl. Arabic idafa bare-field binding)
 *   -> auditSystem (contradictions halt, no ZIP)
 *   -> proveSafety (unbounded symbolic invariant prover + bounded
 *      reachability fallback; a counterexample halts unless a structured
 *      guard repair is applied and re-proven)
 *   -> emitProjectTree + createZipArchive (real STORE ZIP bytes)
 *   -> evaluateSystem on satisfyingArgs per action, forbidden-rule
 *      probes, verifyUnboundedCertificate, generated-test presence.
 *
 * Honesty contract:
 *   - `verified:true` ONLY when audit is clean AND safety is
 *     `proven_unbounded` AND the certificate re-verifies AND every
 *     evaluate/forbidden probe passes AND generated tests are present
 *     AND the files on hand match the proven IR emission exactly.
 *   - Bounded-safe-only (unknown unbounded status with a bounded depth)
 *     is named `bounded-only` and is verified:false.
 *   - Unknown safety still emits (named unknown, verified:false);
 *     contradictions and unrepaired counterexamples halt with no ZIP.
 *   - Sandbox execution is never faked: without an injected runner the
 *     check is reported `not-run`; with one, its real result gates.
 *   - Hand-patched files that diverge from the IR emission are named
 *     in `divergedPaths` and block `verified:true` until regenerated.
 * Mohamed remains the verifier; these are machine checks, not truth.
 */
import {
  parseSystem, auditSystem, emitProjectTree, evaluateSystem, satisfyingArgs,
  type SystemIR, type EmittedFile, type SysField, type SysCond,
} from './systemCompiler';
import {
  proveSafety, verifyUnboundedCertificate,
  type SymbolicInvariantReport, type ProveUnboundedOptions,
} from './symbolicInvariantProver';
import type { GuardRepair } from './reachabilityProver';
import type { SpecAudit } from './specCompiler';
import { createZipArchive } from './craftSynthesizers';
import { sha256Hex } from './proof';

/** Spec text shipped inside the tree so patch_file can edit the spec
 *  itself and be re-audited / re-proven before commit. */
export const CRAFT_CODE_SPEC_PATH = 'spec.mizan.txt';
export const CRAFT_CODE_IR_PATH = 'ir/spec.ir.json';
const HISTORY_CAP = 50;

// ------------------------------------------------------------------ types
export interface CraftCodeCheck {
  name: string;
  /** true = pass, false = fail/unknown, null = not run / not present. */
  ok: boolean | null;
  status: 'pass' | 'fail' | 'unknown' | 'bounded-only' | 'not-run' | 'not-present';
  detail: string;
}

export interface CraftCodeSnapshot {
  label: string;
  seq: number;
  spec: string;
  irJson: string | null;
  files: EmittedFile[];
  divergedPaths: string[];
}

/** Fully serializable (JSON round-trips; undo/redo survive it). */
export interface CraftCodeState {
  spec: string;
  irJson: string | null;
  files: EmittedFile[];
  label: string;
  seq: number;
  divergedPaths: string[];
  /** Past snapshots, oldest first. */
  history: CraftCodeSnapshot[];
  /** Redo stack, next-redo first. */
  future: CraftCodeSnapshot[];
}

export type CraftCodeEdit =
  | { kind: 'add_field'; entity: string; field: string }
  | { kind: 'remove_field'; entity: string; field: string }
  | { kind: 'edit_field'; entity: string; field: string; name?: string }
  | { kind: 'add_action'; spec: string }
  | { kind: 'apply_repair'; repair?: GuardRepair | null }
  | { kind: 'patch_file'; path: string; find: string; replace: string };

export interface CraftCodeDiff {
  added: string[];
  removed: string[];
  changed: { path: string; addedLines: number; removedLines: number }[];
  unchanged: number;
}

export interface CraftCodeEvaluateProbe {
  action: string;
  kind: 'transition' | 'forbidden';
  rule?: string;
  ok: boolean;
  detail: string;
}

/** Injected sandbox executor (e.g. craftRuntime's execFetcher shape). */
export type CraftCodeRunner = (code: string, input?: unknown) =>
  Promise<{ ok: boolean; stdout?: string[]; resultPreview?: string; error?: string } | boolean>;

export interface CraftCodeOptions {
  applyRepair?: boolean;
  proveOpts?: ProveUnboundedOptions;
  runner?: CraftCodeRunner;
  /** Alias matching craftRuntime's execFetcher naming. */
  execFetcher?: CraftCodeRunner;
  zipName?: string;
}

export interface CraftCodeGenerateResult {
  ok: boolean;
  verified: boolean;
  halted: boolean;
  reasons: string[];
  checks: CraftCodeCheck[];
  audit: SpecAudit | null;
  safety: SymbolicInvariantReport | null;
  repair: GuardRepair | null;
  repairApplied: boolean;
  /** Emitted files (empty when halted). */
  files: EmittedFile[];
  filePaths: string[];
  zipBytes: Uint8Array | null;
  zipName: string;
  /** SHA-256 hex of the ZIP bytes (null when halted / no WebCrypto). */
  sha256: string | null;
  zipSha256: string | null;
  /** sha256Hex (proof.ts) over the final spec text. */
  specSha256: string;
  evaluate: CraftCodeEvaluateProbe[];
  tests: { files: string[]; count: number };
  state: CraftCodeState;
  summary: string;
}

export interface CraftCodeEditResult {
  ok: boolean;
  committed: boolean;
  rolledBack: boolean;
  verified: boolean;
  reasons: string[];
  checks: CraftCodeCheck[];
  audit: SpecAudit | null;
  safety: SymbolicInvariantReport | null;
  diff: CraftCodeDiff;
  state: CraftCodeState;
  summary: string;
}

export interface CraftCodeVerifyResult {
  ok: boolean;
  verified: boolean;
  reasons: string[];
  checks: CraftCodeCheck[];
  audit: SpecAudit | null;
  safety: SymbolicInvariantReport | null;
  evaluate: CraftCodeEvaluateProbe[];
  tests: { files: string[]; count: number };
  sandbox: { status: 'pass' | 'fail' | 'not-run'; detail: string };
  divergedPaths: string[];
  summary: string;
}

export interface CraftCodeArtifact { fileName: string; mimeType: string; bytes: Uint8Array }

export interface CraftCodeCommandResult {
  ok: boolean;
  command: string;
  state: CraftCodeState | null;
  artifacts: CraftCodeArtifact[];
  report: unknown;
  summary: string;
}

// ---------------------------------------------------------------- helpers
const clone = <T,>(v: T): T => structuredClone(v);

function stableStringify(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'null';
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`;
  const entries = Object.entries(v as Record<string, unknown>)
    .filter(([, val]) => val !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([k, val]) => `${JSON.stringify(k)}:${stableStringify(val)}`).join(',')}}`;
}

async function sha256Bytes(bytes: Uint8Array): Promise<string | null> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return null; // named by caller; never a fake digest
  const digest = await subtle.digest('SHA-256', bytes as BufferSource);
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
}

function isSystemIR(v: unknown): v is SystemIR {
  if (!v || typeof v !== 'object') return false;
  const ir = v as Record<string, unknown>;
  return Array.isArray(ir.entities) && Array.isArray(ir.actions) &&
    Array.isArray(ir.relations) && Array.isArray(ir.forbidden) &&
    Array.isArray(ir.overrides);
}

function irFromState(state: CraftCodeState): SystemIR {
  if (state.irJson) {
    const parsed: unknown = JSON.parse(state.irJson);
    if (isSystemIR(parsed)) return parsed;
    throw new Error('state irJson is not a SystemIR');
  }
  return parseSystem(state.spec);
}

export function createCraftCodeState(spec: string, ir: SystemIR | null,
    files: EmittedFile[], label = 'generate'): CraftCodeState {
  return {
    spec, irJson: ir ? JSON.stringify(ir) : null, files: clone(files),
    label, seq: 1, divergedPaths: ir ? divergedPaths(spec, ir, files) : [],
    history: [], future: [],
  };
}

export function serializeCraftCodeState(state: CraftCodeState): string {
  return JSON.stringify(state);
}

export function parseCraftCodeState(json: string): CraftCodeState {
  const v: unknown = JSON.parse(json);
  if (!v || typeof v !== 'object') throw new Error('not a CraftCodeState');
  const s = v as Partial<CraftCodeState>;
  if (typeof s.spec !== 'string' || !Array.isArray(s.files) ||
      !Array.isArray(s.history) || !Array.isArray(s.future))
    throw new Error('not a CraftCodeState (spec/files/history/future required)');
  return {
    spec: s.spec, irJson: s.irJson ?? null, files: s.files,
    label: s.label ?? 'restored', seq: s.seq ?? 1,
    divergedPaths: s.divergedPaths ?? [], history: s.history, future: s.future,
  };
}

// ------------------------------------------------------- IR -> spec text
function serializeField(f: SysField): string {
  switch (f.type) {
    case 'number':
      return `${f.name}:number${f.min !== undefined && f.max !== undefined ? `[${f.min}..${f.max}]` : ''}`;
    case 'string': {
      const parts = [
        f.minLen !== undefined && f.maxLen !== undefined ? `${f.minLen}..${f.maxLen}` : '',
        f.pattern ? `pattern:${f.pattern}` : '',
      ].filter(Boolean);
      return `${f.name}:string${parts.length ? `[${parts.join(';')}]` : ''}`;
    }
    case 'date':
      return `${f.name}:date${f.dateMin && f.dateMax ? `[${f.dateMin}..${f.dateMax}]` : ''}`;
    case 'enum': return `${f.name}:enum[${(f.values ?? []).join(',')}]`;
    case 'ref': case 'collection': return `${f.name}:${f.type}[${f.target ?? ''}]`;
    default: return `${f.name}:${f.type}`;
  }
}

const serializeValue = (c: SysCond | { value: unknown; valueRef?: string }): string =>
  c.valueRef ?? (typeof c.value === 'string' ? JSON.stringify(c.value) : String(c.value));

/** Canonical structured spec for an IR. Round-trip is verified by the
 *  caller (re-parse + structural compare); lossy shapes halt instead of
 *  silently dropping constraints the grammar cannot express. */
export function serializeSystemIR(ir: SystemIR): string {
  const lines: string[] = [];
  for (const e of ir.entities)
    lines.push(`Entity ${e.name}: ${e.fields.map(serializeField).join(', ')}`);
  for (const r of ir.relations)
    lines.push(`Relation ${r.from}.${r.field} ${r.kind} ${r.to}`);
  for (const a of ir.actions) {
    const params = a.params.map(p => `${p.name}: ${p.type}`).join(', ');
    const form = ` (Form ${a.form}${a.root && a.root !== '—' ? `, root ${a.root}` : ''})`;
    const when = a.preconditions.length
      ? `when ${a.preconditions.map(c => `${c.path} ${c.op} ${serializeValue(c)}`).join(' and ')} `
      : '';
    const then = a.effects.map(e =>
      `${e.path} ${e.kind === 'set' ? '=' : e.kind === 'add' ? '+=' : '-='} ${serializeValue(e)}`).join(', ');
    lines.push(`Action ${a.name}(${params})${form}: ${when}then ${then}`);
  }
  for (const f of ir.forbidden)
    lines.push(`Forbidden ${f.name}: never ${f.action}` +
      (f.when.length ? ` when ${f.when.map(c => `${c.path} ${c.op} ${serializeValue(c)}`).join(' and ')}` : ''));
  for (const o of ir.overrides)
    lines.push(`Override ${o.name} precedence ${o.precedence}: ${o.action} when ` +
      `${o.when.map(c => `${c.path} ${c.op} ${serializeValue(c)}`).join(' and ')} bypass ${o.bypass.join(', ')}`);
  return lines.join('\n') + '\n';
}

function irShape(ir: SystemIR): string {
  return stableStringify({
    entities: ir.entities, actions: ir.actions, forbidden: ir.forbidden,
    overrides: ir.overrides,
    relations: [...ir.relations].sort((x, y) =>
      `${x.from}.${x.field}`.localeCompare(`${y.from}.${y.field}`)),
  });
}

/** Serialize + re-parse; throws (named) if the grammar cannot round-trip. */
function canonicalize(ir: SystemIR): { spec: string; ir: SystemIR } {
  const spec = serializeSystemIR(ir);
  const reparsed = parseSystem(spec);
  if (irShape(reparsed) !== irShape(ir))
    throw new Error('spec serialization round-trip mismatch — a constraint ' +
      'shape the structured grammar cannot express would be lost; halted');
  return { spec, ir: reparsed };
}

// ------------------------------------------------------------ file emission
function expectedFiles(spec: string, ir: SystemIR): EmittedFile[] {
  const files = emitProjectTree(ir);
  files.push({ path: CRAFT_CODE_SPEC_PATH, content: spec.endsWith('\n') ? spec : spec + '\n' });
  return files.sort((a, b) => a.path.localeCompare(b.path));
}

function divergedPaths(spec: string, ir: SystemIR, files: EmittedFile[]): string[] {
  const expected = new Map(expectedFiles(spec, ir).map(f => [f.path, f.content]));
  const have = new Map(files.map(f => [f.path, f.content]));
  const out: string[] = [];
  for (const [path, content] of expected) if (have.get(path) !== content) out.push(path);
  for (const path of have.keys()) if (!expected.has(path)) out.push(path);
  return out.sort();
}

function zipOf(files: EmittedFile[]): Uint8Array {
  const enc = new TextEncoder();
  return createZipArchive(files.map(f => ({ name: f.path, bytes: enc.encode(f.content) })));
}

function generatedTests(files: EmittedFile[]): { files: string[]; count: number } {
  const testFiles = files.filter(f => /(^|\/)tests\/[^/]+\.test\.ts$/.test(f.path));
  const count = testFiles.reduce((n, f) => n + (f.content.match(/\btest\s*\(/g)?.length ?? 0), 0);
  return { files: testFiles.map(f => f.path), count };
}

// ------------------------------------------------------------------- diff
function lineDiffCounts(a: string, b: string): { addedLines: number; removedLines: number } {
  const la = a.split('\n'), lb = b.split('\n');
  if (la.length * lb.length > 4_000_000) { // multiset fallback, still exact counts of unmatched lines
    const bag = new Map<string, number>();
    for (const l of la) bag.set(l, (bag.get(l) ?? 0) + 1);
    let added = 0;
    for (const l of lb) { const n = bag.get(l) ?? 0; if (n > 0) bag.set(l, n - 1); else added++; }
    let removed = 0; for (const n of bag.values()) removed += n;
    return { addedLines: added, removedLines: removed };
  }
  // LCS length via DP rows.
  let prev = new Uint32Array(lb.length + 1);
  for (let i = 1; i <= la.length; i++) {
    const cur = new Uint32Array(lb.length + 1);
    for (let j = 1; j <= lb.length; j++)
      cur[j] = la[i - 1] === lb[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], cur[j - 1]);
    prev = cur;
  }
  const lcs = prev[lb.length];
  return { addedLines: lb.length - lcs, removedLines: la.length - lcs };
}

export function diffCraftCodeFiles(before: EmittedFile[], after: EmittedFile[]): CraftCodeDiff {
  const a = new Map(before.map(f => [f.path, f.content]));
  const b = new Map(after.map(f => [f.path, f.content]));
  const added = [...b.keys()].filter(p => !a.has(p)).sort();
  const removed = [...a.keys()].filter(p => !b.has(p)).sort();
  const changed: CraftCodeDiff['changed'] = [];
  let unchanged = 0;
  for (const [path, content] of b) {
    const old = a.get(path);
    if (old === undefined) continue;
    if (old === content) unchanged++;
    else changed.push({ path, ...lineDiffCounts(old, content) });
  }
  changed.sort((x, y) => x.path.localeCompare(y.path));
  return { added, removed, changed, unchanged };
}

const EMPTY_DIFF: CraftCodeDiff = { added: [], removed: [], changed: [], unchanged: 0 };

// --------------------------------------------------------- verify core
function evaluateProbes(ir: SystemIR): CraftCodeEvaluateProbe[] {
  const probes: CraftCodeEvaluateProbe[] = [];
  for (const action of ir.actions) {
    try {
      const args = satisfyingArgs(ir, action);
      const r = evaluateSystem(ir, action.name, clone(args));
      probes.push({ action: action.name, kind: 'transition', ok: r.ok,
        detail: r.ok ? `${action.name} transition ok from satisfying args`
                     : `${action.name} transition rejected: ${r.reason}` });
    } catch (e) {
      probes.push({ action: action.name, kind: 'transition', ok: false,
        detail: `${action.name} probe threw: ${e instanceof Error ? e.message : String(e)}` });
    }
  }
  for (const f of ir.forbidden) {
    const action = ir.actions.find(a => a.name === f.action);
    if (!action) {
      probes.push({ action: f.action, kind: 'forbidden', rule: f.name, ok: false,
        detail: `forbidden ${f.name} targets unknown action ${f.action}` });
      continue;
    }
    try {
      const args = satisfyingArgs(ir, action, f.when);
      const r = evaluateSystem(ir, action.name, clone(args));
      probes.push({ action: f.action, kind: 'forbidden', rule: f.name, ok: !r.ok,
        detail: r.ok ? `forbidden ${f.name} VIOLATED: ${f.action} ran under its forbidden condition`
                     : `forbidden ${f.name} blocked (${r.reason})` });
    } catch (e) {
      probes.push({ action: f.action, kind: 'forbidden', rule: f.name, ok: false,
        detail: `forbidden ${f.name} probe threw: ${e instanceof Error ? e.message : String(e)}` });
    }
  }
  return probes;
}

interface CoreVerdict {
  verified: boolean; reasons: string[]; checks: CraftCodeCheck[];
  evaluate: CraftCodeEvaluateProbe[]; tests: { files: string[]; count: number };
  diverged: string[];
}

function verifyCore(spec: string, ir: SystemIR, files: EmittedFile[],
    audit: SpecAudit, safety: SymbolicInvariantReport): CoreVerdict {
  const checks: CraftCodeCheck[] = [];
  const reasons: string[] = [];

  const auditOk = audit.contradictions.length === 0;
  checks.push({ name: 'audit', ok: auditOk, status: auditOk ? 'pass' : 'fail',
    detail: auditOk
      ? `no contradictions (${audit.missing.length} missing/question item(s) named, not blocking)`
      : audit.contradictions.map(c => `${c.rule}: ${c.detail}`).join('; ') });
  if (!auditOk) reasons.push(`audit contradictions: ${audit.contradictions.map(c => c.detail).join('; ')}`);

  const boundedDepth = safety.boundedFallback?.provedSafeUpToDepth ?? null;
  const boundedOnly = safety.status === 'unknown' && boundedDepth !== null &&
    !safety.boundedFallback?.counterexample;
  if (safety.status === 'proven_unbounded') {
    checks.push({ name: 'safety', ok: true, status: 'pass',
      detail: `proven_unbounded — ${safety.summary}` });
  } else if (safety.status === 'counterexample') {
    const cx = safety.counterexample;
    checks.push({ name: 'safety', ok: false, status: 'fail',
      detail: `counterexample ${cx ? `${cx.kind}:${cx.rule} in ${cx.depth} step(s) — ${cx.detail}` : ''}` });
    reasons.push(`safety counterexample: ${cx ? `${cx.kind}:${cx.rule}` : 'unknown rule'}`);
  } else {
    checks.push({ name: 'safety', ok: false,
      status: boundedOnly ? 'bounded-only' : 'unknown',
      detail: boundedOnly
        ? `bounded-only: no counterexample up to depth ${boundedDepth}, but NO unbounded proof — not verified`
        : `unknown: no unbounded proof and no counterexample` +
          (safety.unknownReasons.length ? ` (${safety.unknownReasons.join('; ')})` : '') });
    reasons.push(boundedOnly
      ? `bounded-only safety (depth ${boundedDepth}); unbounded proof missing`
      : `safety unknown${safety.unknownReasons.length ? `: ${safety.unknownReasons.join('; ')}` : ''}`);
  }

  let certOk = false;
  if (safety.certificate) {
    certOk = verifyUnboundedCertificate(ir, safety.certificate);
    checks.push({ name: 'certificate', ok: certOk, status: certOk ? 'pass' : 'fail',
      detail: certOk
        ? `unbounded certificate re-verified (${safety.certificate.checks.length} checks, actions ${safety.certificate.actionsCovered.join(',')})`
        : 'certificate present but does NOT re-verify (incomplete or failing invariant checks)' });
    if (!certOk && safety.status === 'proven_unbounded')
      reasons.push('certificate failed re-verification despite proven_unbounded status');
    else if (!certOk && safety.status !== 'counterexample')
      reasons.push('certificate does not verify');
  } else {
    checks.push({ name: 'certificate', ok: null, status: 'not-present',
      detail: 'no unbounded certificate present (unsupported shape or not proven)' });
    if (safety.status === 'proven_unbounded')
      reasons.push('proven_unbounded without a certificate — not trusted');
  }

  const evaluate = evaluateProbes(ir);
  const evalOk = evaluate.length > 0 && evaluate.every(p => p.ok);
  checks.push({ name: 'evaluate', ok: evalOk, status: evalOk ? 'pass' : 'fail',
    detail: evaluate.map(p => p.detail).join('; ') || 'no actions to evaluate' });
  if (!evalOk)
    reasons.push(`evaluate probes failed: ${evaluate.filter(p => !p.ok).map(p => p.detail).join('; ')}`);

  const tests = generatedTests(files);
  const testsOk = tests.count > 0;
  checks.push({ name: 'generated-tests', ok: testsOk, status: testsOk ? 'pass' : 'fail',
    detail: testsOk ? `${tests.count} generated test(s) in ${tests.files.join(', ')} (presence counted; execution is the sandbox/runner check)`
                    : 'no generated tests present in files' });
  if (!testsOk) reasons.push('generated tests missing');

  const diverged = divergedPaths(spec, ir, files);
  const filesOk = diverged.length === 0;
  checks.push({ name: 'files-match-ir', ok: filesOk, status: filesOk ? 'pass' : 'fail',
    detail: filesOk ? 'files match the proven IR emission exactly'
                    : `files diverge from IR emission: ${diverged.join(', ')}` });
  if (!filesOk) reasons.push(`files diverge from IR emission: ${diverged.join(', ')}`);

  const verified = auditOk && safety.status === 'proven_unbounded' && certOk &&
    evalOk && testsOk && filesOk;
  return { verified, reasons, checks, evaluate, tests, diverged };
}

// ---------------------------------------------------------------- sandbox
function sandboxSnippet(files: EmittedFile[], ir: SystemIR): string {
  const irFile = files.find(f => f.path === CRAFT_CODE_IR_PATH);
  const irJson = irFile?.content ?? JSON.stringify(ir);
  return [
    `const ir = ${irJson.trim()};`,
    `if (!Array.isArray(ir.entities) || !Array.isArray(ir.actions)) throw new Error('bad IR');`,
    `return { entities: ir.entities.map(e => e.name), actions: ir.actions.map(a => a.name),`,
    `  forbidden: (ir.forbidden || []).map(f => f.name) };`,
  ].join('\n');
}

async function runSandbox(files: EmittedFile[], ir: SystemIR,
    runner: CraftCodeRunner | undefined): Promise<CraftCodeVerifyResult['sandbox']> {
  if (!runner)
    return { status: 'not-run',
      detail: 'sandbox execution not run (no runner injected) — never faked' };
  try {
    const r = await runner(sandboxSnippet(files, ir), { source: 'craftCode' });
    const ok = typeof r === 'boolean' ? r : r.ok === true;
    const detail = typeof r === 'boolean' ? `runner returned ${r}`
      : r.error ? `runner error: ${r.error}`
      : `runner ok=${r.ok}${r.resultPreview ? ` result=${r.resultPreview}` : ''}` +
        `${r.stdout?.length ? ` stdout=${r.stdout.join(' | ')}` : ''}`;
    return { status: ok ? 'pass' : 'fail', detail };
  } catch (e) {
    return { status: 'fail',
      detail: `runner threw: ${e instanceof Error ? e.message : String(e)}` };
  }
}

// --------------------------------------------------------------- generate
export async function codeGenerate(specText: string,
    opts: CraftCodeOptions = {}): Promise<CraftCodeGenerateResult> {
  const zipName = opts.zipName ?? 'mizan-system.zip';
  const specSha256 = await sha256Hex(specText);
  const halt = (partial: Partial<CraftCodeGenerateResult> & { summary: string }):
      CraftCodeGenerateResult => ({
    ok: false, verified: false, halted: true, reasons: [], checks: [],
    audit: null, safety: null, repair: null, repairApplied: false,
    files: [], filePaths: [], zipBytes: null, zipName, sha256: null,
    zipSha256: null, specSha256, evaluate: [], tests: { files: [], count: 0 },
    state: createCraftCodeState(specText, null, [], 'generate-halted'),
    ...partial,
  });

  let ir: SystemIR;
  try {
    ir = parseSystem(specText);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return halt({ reasons: [`parse failed: ${msg}`],
      checks: [{ name: 'parse', ok: false, status: 'fail', detail: msg }],
      summary: `Halted: spec did not parse — ${msg}. No code, no ZIP.` });
  }

  let spec = specText;
  let audit = auditSystem(ir);
  if (audit.contradictions.length) {
    return halt({ audit, reasons: audit.contradictions.map(c => `${c.rule}: ${c.detail}`),
      checks: [{ name: 'audit', ok: false, status: 'fail',
        detail: audit.contradictions.map(c => `${c.rule}: ${c.detail}`).join('; ') }],
      state: createCraftCodeState(spec, ir, [], 'generate-halted'),
      summary: `Halted: ${audit.contradictions.length} audit contradiction(s) — ` +
        `${audit.contradictions.map(c => c.detail).join('; ')}. No ZIP.` });
  }

  let safety = proveSafety(ir, opts.proveOpts);
  let repairApplied = false;
  const repair = safety.repair;

  if (safety.status !== 'proven_unbounded' && opts.applyRepair && repair) {
    if (!repair.cond) {
      return halt({ audit, safety, repair,
        reasons: [`counterexample present; repair guard "${repair.guard}" has no structured cond to apply`],
        checks: [{ name: 'safety', ok: false, status: 'fail', detail: safety.summary }],
        state: createCraftCodeState(spec, ir, [], 'generate-halted'),
        summary: `Halted: counterexample and the repair guard is not structured — cannot apply it. No ZIP.` });
    }
    const repaired = clone(ir);
    const action = repaired.actions.find(a => a.name === repair.action);
    if (!action) {
      return halt({ audit, safety, repair,
        reasons: [`repair targets unknown action ${repair.action}`],
        state: createCraftCodeState(spec, ir, [], 'generate-halted'),
        summary: `Halted: repair targets unknown action ${repair.action}. No ZIP.` });
    }
    action.preconditions = [...action.preconditions, clone(repair.cond)];
    try {
      const canon = canonicalize(repaired);
      spec = canon.spec; ir = canon.ir;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      return halt({ audit, safety, repair, reasons: [msg],
        state: createCraftCodeState(specText, ir, [], 'generate-halted'),
        summary: `Halted: applying the repair failed — ${msg}. No ZIP.` });
    }
    repairApplied = true;
    audit = auditSystem(ir);
    safety = proveSafety(ir, opts.proveOpts);
    if (audit.contradictions.length || safety.status === 'counterexample') {
      return halt({ audit, safety, repair, repairApplied,
        reasons: audit.contradictions.length
          ? audit.contradictions.map(c => `${c.rule}: ${c.detail}`)
          : [`still counterexample after repair: ${safety.counterexample?.kind}:${safety.counterexample?.rule}`],
        checks: [{ name: 'safety', ok: false, status: 'fail', detail: safety.summary }],
        state: createCraftCodeState(spec, ir, [], 'generate-halted'),
        summary: `Halted: guard repair applied (${repair.guard} on ${repair.action}) but re-proof still fails. No ZIP.` });
    }
  } else if (safety.status === 'counterexample') {
    const cx = safety.counterexample;
    return halt({ audit, safety, repair,
      reasons: [`counterexample ${cx ? `${cx.kind}:${cx.rule} in ${cx.depth} step(s)` : ''}` +
        (repair ? `; repair available (applyRepair to use it): add precondition ${repair.guard} to ${repair.action}` : '; no repair found')],
      checks: [{ name: 'safety', ok: false, status: 'fail', detail: safety.summary }],
      state: createCraftCodeState(spec, ir, [], 'generate-halted'),
      summary: `Halted: counterexample ${cx ? `${cx.kind}:${cx.rule}` : ''} — not safe, no ZIP.` +
        (repair ? ` Minimal guard repair: ${repair.guard} on ${repair.action} (pass applyRepair).` : '') });
  }

  const files = expectedFiles(spec, ir);
  const core = verifyCore(spec, ir, files, audit, safety);
  const checks = [...core.checks];
  const reasons = [...core.reasons];
  let verified = core.verified;

  const runner = opts.runner ?? opts.execFetcher;
  const sandbox = await runSandbox(files, ir, runner);
  checks.push({ name: 'sandbox', ok: sandbox.status === 'not-run' ? null : sandbox.status === 'pass',
    status: sandbox.status === 'not-run' ? 'not-run' : sandbox.status === 'pass' ? 'pass' : 'fail',
    detail: sandbox.detail });
  if (sandbox.status === 'fail') { verified = false; reasons.push(`sandbox: ${sandbox.detail}`); }

  const zipBytes = zipOf(files);
  const zipSha256 = await sha256Bytes(zipBytes);
  if (!zipSha256) reasons.push('zip sha256 unavailable (no WebCrypto subtle in this runtime)');
  const finalSpecSha256 = spec === specText ? specSha256 : await sha256Hex(spec);

  const state = createCraftCodeState(spec, ir, files,
    repairApplied ? 'generate+repair' : 'generate');
  return {
    ok: true, verified, halted: false, reasons, checks, audit, safety,
    repair, repairApplied, files, filePaths: files.map(f => f.path),
    zipBytes, zipName, sha256: zipSha256, zipSha256,
    specSha256: finalSpecSha256, evaluate: core.evaluate, tests: core.tests,
    state,
    summary: `Generated ${files.length}-file project (${ir.entities.map(e => e.name).join(' + ')})` +
      `${repairApplied ? ` with guard repair applied (${repair?.guard} on ${repair?.action}) and re-proven` : ''}. ` +
      `Safety: ${safety.status}. Verified: ${verified}` +
      `${verified ? ' (audit clean, proven_unbounded, certificate re-verified, evaluate probes pass)' :
        ` — ${reasons.join('; ') || 'checks incomplete'}`}. ZIP sha256 ${zipSha256 ?? 'unavailable'}.`,
  };
}

// ------------------------------------------------------------------- edit
function parseFieldSpec(fieldSpec: string): SysField {
  const text = fieldSpec.trim();
  if (!text) throw new Error('empty field spec');
  // Structured `name:type[...]` (EN/AR type words) via a probe system;
  // free-form EN `name number between 0 and 100` via `__Probe has ...`.
  const probe = text.includes(':')
    ? `Entity __Probe: ${text}\nEntity __Dummy: x:number[0..1]\n` +
      `Action __probe(d: __Dummy): when d.x >= 0 then d.x = 0`
    : `__Probe has ${text}\nEntity __Dummy: x:number[0..1]\n` +
      `Action __probe(d: __Dummy): when d.x >= 0 then d.x = 0`;
  const ir = parseSystem(probe);
  const fields = ir.entities.find(e => e.name === '__Probe')?.fields ?? [];
  if (fields.length !== 1)
    throw new Error(`field spec must declare exactly one field: ${fieldSpec}`);
  return fields[0];
}

const fieldNameOf = (field: string): string => field.trim().split(/[:\s]/)[0];

interface Candidate { spec: string; ir: SystemIR; files: EmittedFile[]; label: string }

function candidateFromEdit(state: CraftCodeState, edit: CraftCodeEdit,
    opts: CraftCodeOptions): Candidate {
  const ir = irFromState(state);
  switch (edit.kind) {
    case 'add_field': case 'remove_field': case 'edit_field': {
      const next = clone(ir);
      const entity = next.entities.find(e => e.name === edit.entity);
      if (!entity) throw new Error(`unknown entity ${edit.entity}`);
      if (edit.kind === 'add_field') {
        const field = parseFieldSpec(edit.field);
        if (entity.fields.some(f => f.name === field.name))
          throw new Error(`field ${edit.entity}.${field.name} already exists`);
        entity.fields.push(field);
        if ((field.type === 'ref' || field.type === 'collection') && field.target)
          next.relations.push({ from: entity.name, field: field.name,
            kind: field.type === 'collection' ? 'contains' : 'references', to: field.target });
      } else if (edit.kind === 'remove_field') {
        const name = fieldNameOf(edit.field);
        if (!entity.fields.some(f => f.name === name))
          throw new Error(`unknown field ${edit.entity}.${name}`);
        entity.fields = entity.fields.filter(f => f.name !== name);
        next.relations = next.relations.filter(r => !(r.from === entity.name && r.field === name));
        if (!entity.fields.length)
          throw new Error(`removing ${edit.entity}.${name} would leave the entity fieldless`);
      } else {
        const field = parseFieldSpec(edit.field);
        const oldName = edit.name ?? field.name;
        const idx = entity.fields.findIndex(f => f.name === oldName);
        if (idx < 0) throw new Error(`unknown field ${edit.entity}.${oldName}`);
        entity.fields[idx] = field;
        next.relations = next.relations.filter(r => !(r.from === entity.name && r.field === oldName));
        if ((field.type === 'ref' || field.type === 'collection') && field.target)
          next.relations.push({ from: entity.name, field: field.name,
            kind: field.type === 'collection' ? 'contains' : 'references', to: field.target });
      }
      const canon = canonicalize(next);
      return { spec: canon.spec, ir: canon.ir,
        files: expectedFiles(canon.spec, canon.ir),
        label: `${edit.kind} ${edit.entity}.${fieldNameOf(edit.field)}` };
    }
    case 'add_action': {
      const line = edit.spec.trim();
      if (!line) throw new Error('empty action spec line');
      const spec = `${serializeSystemIR(ir)}${line}\n`;
      const next = parseSystem(spec);
      const canon = canonicalize(next);
      return { spec: canon.spec, ir: canon.ir,
        files: expectedFiles(canon.spec, canon.ir),
        label: `add_action ${next.actions[next.actions.length - 1]?.name ?? ''}`.trim() };
    }
    case 'apply_repair': {
      const safety = proveSafety(ir, opts.proveOpts);
      const repair = edit.repair ?? safety.repair;
      if (!repair) throw new Error(`no guard repair available (safety: ${safety.status})`);
      if (!repair.cond)
        throw new Error(`repair guard "${repair.guard}" has no structured cond to apply`);
      const next = clone(ir);
      const action = next.actions.find(a => a.name === repair.action);
      if (!action) throw new Error(`repair targets unknown action ${repair.action}`);
      if (action.preconditions.some(c => stableStringify(c) === stableStringify(repair.cond)))
        throw new Error(`repair guard already present on ${repair.action}`);
      action.preconditions = [...action.preconditions, clone(repair.cond)];
      const canon = canonicalize(next);
      return { spec: canon.spec, ir: canon.ir,
        files: expectedFiles(canon.spec, canon.ir),
        label: `apply_repair ${repair.action}: ${repair.guard}` };
    }
    case 'patch_file': {
      const file = state.files.find(f => f.path === edit.path);
      if (!file) throw new Error(`patch_file: no such file ${edit.path}`);
      if (!edit.find) throw new Error('patch_file: empty find string');
      const at = file.content.indexOf(edit.find);
      if (at < 0)
        throw new Error(`patch_file: find text absent in ${edit.path} — halted, nothing changed`);
      const patched = file.content.slice(0, at) + edit.replace +
        file.content.slice(at + edit.find.length);
      if (patched === file.content)
        throw new Error('patch_file: replacement is identical — no change');
      if (edit.path === CRAFT_CODE_SPEC_PATH) {
        const next = parseSystem(patched);
        return { spec: patched, ir: next, files: expectedFiles(patched, next),
          label: `patch_file ${edit.path}` };
      }
      if (edit.path === CRAFT_CODE_IR_PATH) {
        const parsed: unknown = JSON.parse(patched);
        if (!isSystemIR(parsed)) throw new Error('patched ir/spec.ir.json is not a SystemIR');
        const canon = canonicalize(parsed);
        return { spec: canon.spec, ir: canon.ir,
          files: expectedFiles(canon.spec, canon.ir), label: `patch_file ${edit.path}` };
      }
      // Hand patch to a generated file: spec/IR unchanged; the divergence
      // is recorded and blocks verified:true until regeneration.
      const files = state.files.map(f => f.path === edit.path ? { ...f, content: patched } : { ...f });
      return { spec: state.spec, ir, files, label: `patch_file ${edit.path}` };
    }
  }
}

function snapshotOf(state: CraftCodeState): CraftCodeSnapshot {
  return { label: state.label, seq: state.seq, spec: state.spec,
    irJson: state.irJson, files: clone(state.files),
    divergedPaths: [...state.divergedPaths] };
}

function commitState(state: CraftCodeState, cand: Candidate): CraftCodeState {
  const history = [...state.history, snapshotOf(state)].slice(-HISTORY_CAP);
  let ir: SystemIR | null = null;
  try { ir = cand.ir; } catch { ir = null; }
  return {
    spec: cand.spec, irJson: JSON.stringify(cand.ir), files: clone(cand.files),
    label: cand.label, seq: state.seq + 1,
    divergedPaths: ir ? divergedPaths(cand.spec, ir, cand.files) : [],
    history, future: [],
  };
}

/** Structural edit with preview: re-audit + proveSafety BEFORE commit;
 *  contradiction / counterexample auto-rolls-back (input state returned
 *  untouched). Unknown safety commits, named, verified:false. */
export function codeEdit(state: CraftCodeState, edit: CraftCodeEdit,
    opts: CraftCodeOptions = {}): CraftCodeEditResult {
  const rollback = (reasons: string[], audit: SpecAudit | null,
      safety: SymbolicInvariantReport | null, summary: string): CraftCodeEditResult => ({
    ok: false, committed: false, rolledBack: true, verified: false, reasons,
    checks: [], audit, safety, diff: EMPTY_DIFF, state, summary,
  });

  let cand: Candidate;
  try {
    cand = candidateFromEdit(state, edit, opts);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return rollback([msg], null, null, `Edit rolled back: ${msg}. State unchanged.`);
  }

  const audit = auditSystem(cand.ir);
  if (audit.contradictions.length)
    return rollback(audit.contradictions.map(c => `${c.rule}: ${c.detail}`), audit, null,
      `Edit rolled back: preview audit found contradiction(s) — ` +
      `${audit.contradictions.map(c => c.detail).join('; ')}. State unchanged.`);

  const safety = proveSafety(cand.ir, opts.proveOpts);
  if (safety.status === 'counterexample') {
    const cx = safety.counterexample;
    return rollback(
      [`counterexample ${cx ? `${cx.kind}:${cx.rule} in ${cx.depth} step(s)` : ''}` +
       (safety.repair ? `; repair: ${safety.repair.guard} on ${safety.repair.action}` : '')],
      audit, safety,
      `Edit rolled back: preview proveSafety found counterexample ` +
      `${cx ? `${cx.kind}:${cx.rule}` : ''}. State unchanged.`);
  }

  const next = commitState(state, cand);
  const diff = diffCraftCodeFiles(state.files, next.files);
  const core = verifyCore(cand.spec, cand.ir, cand.files, audit, safety);
  return {
    ok: true, committed: true, rolledBack: false, verified: core.verified,
    reasons: core.reasons, checks: core.checks, audit, safety, diff, state: next,
    summary: `Committed ${cand.label}. Safety: ${safety.status}; verified: ${core.verified}` +
      `${core.verified ? '' : ` (${core.reasons.join('; ')})`}. ` +
      `Diff: +${diff.added.length} -${diff.removed.length} ~${diff.changed.length} file(s).`,
  };
}

// -------------------------------------------------------------- undo/redo
export interface CraftCodeHistoryResult {
  ok: boolean; state: CraftCodeState; diff: CraftCodeDiff;
  verified: boolean; reasons: string[]; checks: CraftCodeCheck[]; summary: string;
}

function restore(state: CraftCodeState, snap: CraftCodeSnapshot,
    history: CraftCodeSnapshot[], future: CraftCodeSnapshot[],
    verb: string): CraftCodeHistoryResult {
  const next: CraftCodeState = {
    spec: snap.spec, irJson: snap.irJson, files: clone(snap.files),
    label: snap.label, seq: state.seq + 1,
    divergedPaths: [...snap.divergedPaths], history, future,
  };
  const diff = diffCraftCodeFiles(state.files, next.files);
  // Re-verify the restored state honestly rather than trusting the snapshot.
  let verified = false; let reasons: string[] = []; let checks: CraftCodeCheck[] = [];
  try {
    const ir = irFromState(next);
    const core = verifyCore(next.spec, ir, next.files, auditSystem(ir), proveSafety(ir));
    verified = core.verified; reasons = core.reasons; checks = core.checks;
  } catch (e) {
    reasons = [`restored state does not re-verify: ${e instanceof Error ? e.message : String(e)}`];
  }
  return { ok: true, state: next, diff, verified, reasons, checks,
    summary: `${verb} to "${snap.label}" (seq ${snap.seq}). Verified: ${verified}` +
      `${verified ? '' : ` (${reasons.join('; ')})`}.` };
}

export function codeUndo(state: CraftCodeState): CraftCodeHistoryResult {
  const prev = state.history[state.history.length - 1];
  if (!prev)
    return { ok: false, state, diff: EMPTY_DIFF, verified: false,
      reasons: ['nothing to undo'], checks: [], summary: 'Nothing to undo.' };
  return restore(state, prev, state.history.slice(0, -1),
    [snapshotOf(state), ...state.future], 'Undid');
}

export function codeRedo(state: CraftCodeState): CraftCodeHistoryResult {
  const next = state.future[0];
  if (!next)
    return { ok: false, state, diff: EMPTY_DIFF, verified: false,
      reasons: ['nothing to redo'], checks: [], summary: 'Nothing to redo.' };
  return restore(state, next, [...state.history, snapshotOf(state)],
    state.future.slice(1), 'Redid');
}

export function codeHistory(state: CraftCodeState): {
  entries: { label: string; seq: number; current: boolean }[];
  undoDepth: number; redoDepth: number; summary: string;
} {
  const entries = [
    ...state.history.map(s => ({ label: s.label, seq: s.seq, current: false })),
    { label: state.label, seq: state.seq, current: true },
    ...state.future.map(s => ({ label: s.label, seq: s.seq, current: false })),
  ];
  return { entries, undoDepth: state.history.length, redoDepth: state.future.length,
    summary: `History: ${entries.map(e => e.current ? `[${e.label}]` : e.label).join(' -> ')} ` +
      `(undo ${state.history.length}, redo ${state.future.length}).` };
}

export const craftUndo = codeUndo;
export const craftRedo = codeRedo;
export const craftHistory = codeHistory;

// ----------------------------------------------------------------- verify
export async function codeVerify(stateOrSpec: CraftCodeState | string,
    opts: CraftCodeOptions = {}): Promise<CraftCodeVerifyResult> {
  const fail = (reasons: string[], summary: string): CraftCodeVerifyResult => ({
    ok: false, verified: false, reasons,
    checks: [{ name: 'parse', ok: false, status: 'fail', detail: reasons.join('; ') }],
    audit: null, safety: null, evaluate: [], tests: { files: [], count: 0 },
    sandbox: { status: 'not-run', detail: 'sandbox execution not run (verification halted before it)' },
    divergedPaths: [], summary,
  });

  let spec: string; let ir: SystemIR; let files: EmittedFile[];
  try {
    if (typeof stateOrSpec === 'string') {
      spec = stateOrSpec; ir = parseSystem(spec); files = expectedFiles(spec, ir);
    } else {
      spec = stateOrSpec.spec; ir = irFromState(stateOrSpec);
      files = stateOrSpec.files.length ? stateOrSpec.files : expectedFiles(spec, ir);
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return fail([`parse failed: ${msg}`], `Not verified: spec did not parse — ${msg}.`);
  }

  const audit = auditSystem(ir);
  const safety = proveSafety(ir, opts.proveOpts);
  const core = verifyCore(spec, ir, files, audit, safety);
  const checks = [...core.checks];
  const reasons = [...core.reasons];
  let verified = core.verified;

  const sandbox = await runSandbox(files, ir, opts.runner ?? opts.execFetcher);
  checks.push({ name: 'sandbox',
    ok: sandbox.status === 'not-run' ? null : sandbox.status === 'pass',
    status: sandbox.status === 'not-run' ? 'not-run' : sandbox.status === 'pass' ? 'pass' : 'fail',
    detail: sandbox.detail });
  if (sandbox.status === 'fail') { verified = false; reasons.push(`sandbox: ${sandbox.detail}`); }

  return {
    ok: verified, verified, reasons, checks, audit, safety,
    evaluate: core.evaluate, tests: core.tests, sandbox,
    divergedPaths: core.diverged,
    summary: verified
      ? `Verified: audit clean, safety proven_unbounded, certificate re-verified, ` +
        `${core.evaluate.length} evaluate/forbidden probe(s) pass, ${core.tests.count} generated test(s) present` +
        `${sandbox.status === 'not-run' ? '; sandbox not-run (named, not faked)' : '; sandbox passed'}.`
      : `Not verified: ${reasons.join('; ') || 'checks incomplete'}.`,
  };
}

// --------------------------------------------------------------- dispatch
function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' ? v as Record<string, unknown> : {};
}

function normalizeEdit(raw: unknown): CraftCodeEdit {
  const e = asRecord(raw);
  const kind = (e.kind ?? e.type) as CraftCodeEdit['kind'];
  switch (kind) {
    case 'add_field': case 'remove_field': case 'edit_field':
      return { kind, entity: String(e.entity ?? ''),
        field: String(e.field ?? e.fieldSpec ?? e.name ?? ''),
        ...(typeof e.name === 'string' && kind === 'edit_field' ? { name: e.name } : {}) } as CraftCodeEdit;
    case 'add_action':
      return { kind, spec: String(e.spec ?? e.line ?? e.action ?? '') };
    case 'apply_repair':
      return { kind, repair: (e.repair as GuardRepair | undefined) ?? null };
    case 'patch_file':
      return { kind, path: String(e.path ?? ''), find: String(e.find ?? ''),
        replace: String(e.replace ?? '') };
    default:
      throw new Error(`unknown edit kind: ${String(kind)}`);
  }
}

function zipArtifact(state: CraftCodeState | null, zipName = 'mizan-system.zip'):
    CraftCodeArtifact[] {
  if (!state || !state.files.length) return [];
  return [{ fileName: zipName, mimeType: 'application/zip', bytes: zipOf(state.files) }];
}

/** Command dispatch: code.generate / code.edit / code.verify /
 *  craft.undo / craft.redo / craft.history. */
export async function executeCraftCodeCommand(command: string, args: unknown,
    state?: CraftCodeState | null): Promise<CraftCodeCommandResult> {
  const a = asRecord(args);
  const opts: CraftCodeOptions = {
    applyRepair: a.applyRepair === true,
    runner: typeof a.runner === 'function' ? a.runner as CraftCodeRunner : undefined,
    execFetcher: typeof a.execFetcher === 'function' ? a.execFetcher as CraftCodeRunner : undefined,
    zipName: typeof a.zipName === 'string' ? a.zipName : undefined,
  };
  try {
    switch (command) {
      case 'code.generate': {
        const spec = typeof args === 'string' ? args
          : String(a.spec ?? a.specText ?? a.text ?? '');
        if (!spec.trim()) throw new Error('code.generate needs args.spec');
        const r = await codeGenerate(spec, opts);
        const { zipBytes, state: genState, ...report } = r;
        // A halted generate never destroys a prior working state.
        const nextState = r.ok ? genState : (state ?? genState);
        return { ok: r.ok, command, state: nextState,
          artifacts: r.ok && zipBytes
            ? [{ fileName: r.zipName, mimeType: 'application/zip', bytes: zipBytes }] : [],
          report, summary: r.summary };
      }
      case 'code.edit': {
        if (!state) throw new Error('code.edit needs a CraftCodeState (run code.generate first)');
        const edit = normalizeEdit(a.edit ?? a);
        const r = codeEdit(state, edit, opts);
        const { state: nextState, ...report } = r;
        return { ok: r.ok, command, state: nextState,
          artifacts: r.committed ? zipArtifact(nextState, opts.zipName) : [],
          report, summary: r.summary };
      }
      case 'code.verify': {
        const target = typeof a.spec === 'string' ? a.spec : state;
        if (!target) throw new Error('code.verify needs args.spec or a state');
        const r = await codeVerify(target, opts);
        return { ok: r.ok, command, state: state ?? null, artifacts: [],
          report: r, summary: r.summary };
      }
      case 'craft.undo': case 'craft.redo': {
        if (!state) throw new Error(`${command} needs a CraftCodeState`);
        const r = command === 'craft.undo' ? codeUndo(state) : codeRedo(state);
        const { state: nextState, ...report } = r;
        return { ok: r.ok, command, state: nextState,
          artifacts: r.ok ? zipArtifact(nextState, opts.zipName) : [],
          report, summary: r.summary };
      }
      case 'craft.history': {
        if (!state) throw new Error('craft.history needs a CraftCodeState');
        const r = codeHistory(state);
        return { ok: true, command, state, artifacts: [], report: r, summary: r.summary };
      }
      default:
        return { ok: false, command, state: state ?? null, artifacts: [],
          report: { reasons: [`unknown command ${command}`] },
          summary: `Unknown command ${command}. Supported: code.generate, code.edit, ` +
            `code.verify, craft.undo, craft.redo, craft.history.` };
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { ok: false, command, state: state ?? null, artifacts: [],
      report: { reasons: [msg] }, summary: `${command} failed: ${msg}. State unchanged.` };
  }
}
